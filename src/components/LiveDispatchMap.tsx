import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  LocateFixed,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  Coordinates,
  HealthFacility,
  Incident,
} from '../types/eads.ts';
import {
  calculateDistanceKm,
  estimateEtaMinutes,
  formatGpsCoords,
  getPriorityShortLabel,
} from '../utils/dispatchUtils.ts';

interface LiveDispatchMapProps {
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  selectedIncidentId?: string | null;
  selectedUnitId?: string | null;
  onSelectIncident?: (incidentId: string) => void;
  onSelectUnit?: (unitId: string) => void;
  pickerCoords?: Coordinates | null;
  onPickCoords?: (coords: Coordinates) => void;
  deviceCoords?: Coordinates | null;
  onRequestDeviceLocation?: () => void;
  heightClass?: string;
  title?: string;
  incidentLabelFormatter?: (incident: Incident) => string;
}

function buildHospitalMarkerEl(readiness: HealthFacility['readiness'], shortName: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-col items-center pointer-events-auto';

  const box = document.createElement('div');
  const tone =
    readiness === 'Accepting'
      ? 'border-emerald-600 text-emerald-700'
      : readiness === 'Busy'
      ? 'border-amber-600 text-amber-700'
      : 'border-red-600 text-red-700';
  box.className = `w-6 h-6 rounded flex items-center justify-center text-[12px] font-mono font-bold border-2 bg-white shadow-sm ${tone}`;
  box.textContent = 'H';

  const label = document.createElement('span');
  label.className =
    'mt-0.5 px-1.5 py-0.5 bg-white/95 text-[11px] font-medium text-slate-800 whitespace-nowrap border border-slate-300 rounded shadow-xs';
  label.textContent = shortName;

  wrap.appendChild(box);
  wrap.appendChild(label);
  return wrap;
}

function buildIncidentMarkerEl(
  priority: Incident['triage']['priority'],
  isSelected: boolean,
  labelText: string,
  clickable: boolean
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `flex flex-col items-center ${clickable ? 'cursor-pointer' : 'cursor-default'}`;

  const dot = document.createElement('span');
  const dotBg =
    priority === 'P1' ? 'bg-red-600' : priority === 'P2' ? 'bg-amber-600' : 'bg-blue-600';
  dot.className = `w-4 h-4 rounded-full border-2 border-white shadow-md ${dotBg} ${
    isSelected ? 'scale-125 ring-2 ring-slate-900' : ''
  }`;

  const label = document.createElement('span');
  label.className = `mt-1 px-1.5 py-0.5 text-[11px] font-mono rounded border whitespace-nowrap shadow-xs ${
    isSelected
      ? 'bg-slate-900 text-white border-slate-900 font-semibold'
      : 'bg-white/95 text-slate-900 border-slate-300 font-medium'
  }`;
  label.textContent = labelText;

  wrap.appendChild(dot);
  wrap.appendChild(label);
  return wrap;
}

function buildUnitMarkerEl(
  unit: AmbulanceUnit,
  isSelected: boolean,
  clickable: boolean
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `flex flex-col items-center ${clickable ? 'cursor-pointer' : 'cursor-default'}`;

  const pill = document.createElement('span');
  const isUnavailable = unit.status === 'Out of Service';
  const isAvailable = unit.status === 'Available';
  const colorCls = isSelected
    ? 'bg-blue-700 text-white border-blue-900'
    : isUnavailable
    ? 'bg-slate-200 text-slate-600 border-slate-400'
    : isAvailable
    ? 'bg-emerald-700 text-white border-emerald-900'
    : 'bg-slate-900 text-white border-slate-950';
  pill.className = `px-2 py-0.5 text-[11px] font-mono font-semibold rounded border whitespace-nowrap shadow-sm ${colorCls}`;
  pill.textContent = unit.callsign;

  wrap.appendChild(pill);
  return wrap;
}

function buildPinMarkerEl(labelText: string, tone: 'picked' | 'device'): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-col items-center pointer-events-none';

  const dot = document.createElement('div');
  dot.className =
    tone === 'picked'
      ? 'w-4 h-4 rounded-full bg-blue-700 border-2 border-white shadow-md ring-2 ring-blue-700/40'
      : 'w-3.5 h-3.5 rounded-full bg-sky-600 border-2 border-white shadow-sm ring-2 ring-sky-500/35';

  const label = document.createElement('span');
  label.className =
    tone === 'picked'
      ? 'mt-1 px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-blue-700 text-white rounded whitespace-nowrap shadow-xs'
      : 'mt-1 px-1.5 py-0.5 text-[11px] font-medium bg-white/95 text-sky-800 border border-sky-300 rounded whitespace-nowrap shadow-xs';
  label.textContent = labelText;

  wrap.appendChild(dot);
  wrap.appendChild(label);
  return wrap;
}

export const LiveDispatchMap: React.FC<LiveDispatchMapProps> = ({
  incidents,
  units,
  facilities,
  selectedIncidentId,
  selectedUnitId,
  onSelectIncident,
  onSelectUnit,
  pickerCoords,
  onPickCoords,
  deviceCoords,
  onRequestDeviceLocation,
  heightClass = 'h-72',
  title = 'Location Map',
  incidentLabelFormatter,
}) => {
  const [showRoutes, setShowRoutes] = useState<boolean>(true);
  const [expanded, setExpanded] = useState<boolean>(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const lastCameraSigRef = useRef<string>('');

  const onSelectIncidentRef = useRef(onSelectIncident);
  const onSelectUnitRef = useRef(onSelectUnit);
  const onPickCoordsRef = useRef(onPickCoords);
  const incidentLabelFormatterRef = useRef(incidentLabelFormatter);

  onSelectIncidentRef.current = onSelectIncident;
  onSelectUnitRef.current = onSelectUnit;
  onPickCoordsRef.current = onPickCoords;
  incidentLabelFormatterRef.current = incidentLabelFormatter;

  const activeIncidents = useMemo(
    () =>
      incidents.filter(
        (inc) => inc.status !== 'Closed' && inc.status !== 'Cancelled' && inc.location.coords !== null
      ),
    [incidents]
  );

  const unpinnedActiveIncidents = useMemo(
    () =>
      incidents.filter(
        (inc) => inc.status !== 'Closed' && inc.status !== 'Cancelled' && inc.location.coords === null
      ),
    [incidents]
  );

  const selectedUnpinnedIncident = useMemo(
    () =>
      selectedIncidentId
        ? unpinnedActiveIncidents.find((inc) => inc.id === selectedIncidentId) ?? null
        : null,
    [selectedIncidentId, unpinnedActiveIncidents]
  );

  const mappedUnits = useMemo(() => units.filter((u) => u.coords !== null), [units]);
  const mappedFacilities = useMemo(() => facilities.filter((f) => f.coords !== null), [facilities]);

  const hasAnyPins =
    activeIncidents.length > 0 ||
    mappedUnits.length > 0 ||
    mappedFacilities.length > 0 ||
    Boolean(pickerCoords) ||
    Boolean(deviceCoords);

  const focusCoords = useMemo<Coordinates | null>(() => {
    const selectedInc = activeIncidents.find((i) => i.id === selectedIncidentId);
    if (selectedInc?.location.coords) return selectedInc.location.coords;
    if (pickerCoords) return pickerCoords;
    const selectedUn = mappedUnits.find((u) => u.id === selectedUnitId);
    if (selectedUn?.coords) return selectedUn.coords;
    if (activeIncidents.length === 1 && activeIncidents[0].location.coords) {
      return activeIncidents[0].location.coords;
    }
    if (deviceCoords) return deviceCoords;
    return null;
  }, [activeIncidents, mappedUnits, selectedIncidentId, selectedUnitId, pickerCoords, deviceCoords]);

  const fitCamera = useCallback(
    (force = false) => {
      const map = mapRef.current;
      if (!map) return;

      const selectedInc = activeIncidents.find((i) => i.id === selectedIncidentId);
      const selectedUn = mappedUnits.find((u) => u.id === selectedUnitId);

      const sigParts: string[] = [
        selectedIncidentId ?? '',
        selectedUnitId ?? '',
        pickerCoords ? `${pickerCoords.lat},${pickerCoords.lng}` : '',
        activeIncidents.map((i) => `${i.id}:${i.location.coords?.lat},${i.location.coords?.lng}`).join('|'),
        mappedUnits.map((u) => `${u.id}:${u.coords?.lat},${u.coords?.lng}`).join('|'),
        mappedFacilities.map((f) => `${f.id}:${f.coords?.lat},${f.coords?.lng}`).join('|'),
        deviceCoords ? `${deviceCoords.lat},${deviceCoords.lng}` : '',
      ];
      const nextSig = sigParts.join('::');

      if (!force && lastCameraSigRef.current === nextSig) return;
      lastCameraSigRef.current = nextSig;

      // 1. Selected call (+ assigned unit / destination hospital if present)
      if (selectedInc?.location.coords) {
        const focusPts: [number, number][] = [
          [selectedInc.location.coords.lat, selectedInc.location.coords.lng],
        ];
        const unit = selectedInc.assignedUnitId
          ? mappedUnits.find((u) => u.id === selectedInc.assignedUnitId)
          : null;
        if (unit?.coords) {
          focusPts.push([unit.coords.lat, unit.coords.lng]);
        }
        const fac =
          selectedInc.destinationFacilityId && selectedInc.status === 'Transporting'
            ? mappedFacilities.find((f) => f.id === selectedInc.destinationFacilityId)
            : null;
        if (fac?.coords) {
          focusPts.push([fac.coords.lat, fac.coords.lng]);
        }

        if (focusPts.length === 1) {
          map.setView(focusPts[0], Math.max(map.getZoom(), 15), { animate: true });
        } else {
          map.fitBounds(L.latLngBounds(focusPts), { padding: [46, 46], maxZoom: 15, animate: true });
        }
        return;
      }

      // 2. Selected ambulance
      if (selectedUn?.coords) {
        map.setView([selectedUn.coords.lat, selectedUn.coords.lng], 14, { animate: true });
        return;
      }

      // 3. Dropped picker pin
      if (pickerCoords && activeIncidents.length === 0) {
        map.setView([pickerCoords.lat, pickerCoords.lng], 15, { animate: true });
        return;
      }

      // 4. Fit all available pins
      const allPts: [number, number][] = [];
      activeIncidents.forEach((i) => {
        if (i.location.coords) allPts.push([i.location.coords.lat, i.location.coords.lng]);
      });
      mappedUnits.forEach((u) => {
        if (u.coords) allPts.push([u.coords.lat, u.coords.lng]);
      });
      mappedFacilities.forEach((f) => {
        if (f.coords) allPts.push([f.coords.lat, f.coords.lng]);
      });
      if (pickerCoords) allPts.push([pickerCoords.lat, pickerCoords.lng]);
      if (deviceCoords) allPts.push([deviceCoords.lat, deviceCoords.lng]);

      if (allPts.length === 0) {
        map.setView([20, 0], 2, { animate: false });
      } else if (allPts.length === 1) {
        map.setView(allPts[0], 14, { animate: true });
      } else {
        map.fitBounds(L.latLngBounds(allPts), { padding: [44, 44], maxZoom: 15, animate: true });
      }
    },
    [
      activeIncidents,
      mappedUnits,
      mappedFacilities,
      pickerCoords,
      deviceCoords,
      selectedIncidentId,
      selectedUnitId,
    ]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [20, 0],
      zoom: 2,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!onPickCoordsRef.current) return;
      onPickCoordsRef.current({
        lat: Number(e.latlng.lat.toFixed(5)),
        lng: Number(e.latlng.lng.toFixed(5)),
      });
    });

    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    // Ensure Leaflet recalculates size inside animated/collapsible containers
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);
    const initTimer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 260);

    return () => {
      window.clearTimeout(initTimer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      lastCameraSigRef.current = '';
    };
  }, []);

  // Re-measure map when expanded state changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
      fitCamera(true);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [expanded, fitCamera]);

  // Render markers and routes
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. Dispatch / transport routes
    if (showRoutes) {
      mappedUnits.forEach((unit) => {
        if (!unit.activeIncidentId || !unit.coords) return;
        const inc = activeIncidents.find((i) => i.id === unit.activeIncidentId);
        if (!inc || !inc.location.coords) return;

        const destFac = inc.destinationFacilityId
          ? mappedFacilities.find((f) => f.id === inc.destinationFacilityId)
          : null;
        const targetCoords =
          unit.status === 'Transporting' && destFac?.coords
            ? destFac.coords
            : inc.location.coords;

        L.polyline(
          [
            [unit.coords.lat, unit.coords.lng],
            [targetCoords.lat, targetCoords.lng],
          ],
          {
            color: unit.status === 'Transporting' ? '#2563EB' : '#DC2626',
            weight: 3,
            dashArray: '6 5',
            opacity: 0.85,
          }
        ).addTo(group);
      });
    }

    // 2. Hospitals
    mappedFacilities.forEach((fac) => {
      if (!fac.coords) return;
      const el = buildHospitalMarkerEl(fac.readiness, fac.shortName);
      const icon = L.divIcon({
        html: el,
        className: '',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([fac.coords.lat, fac.coords.lng], {
        icon,
        interactive: false,
        zIndexOffset: 100,
      }).addTo(group);
    });

    // 3. My Device Location (if available and not identical to dropped pin)
    if (
      deviceCoords &&
      (!pickerCoords ||
        deviceCoords.lat !== pickerCoords.lat ||
        deviceCoords.lng !== pickerCoords.lng)
    ) {
      const el = buildPinMarkerEl('My Device', 'device');
      const icon = L.divIcon({
        html: el,
        className: '',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });
      L.marker([deviceCoords.lat, deviceCoords.lng], {
        icon,
        interactive: false,
        zIndexOffset: 50,
      }).addTo(group);
    }

    // 4. Ambulances
    mappedUnits.forEach((unit) => {
      if (!unit.coords) return;
      const isSelected = selectedUnitId === unit.id;
      const clickable = Boolean(onSelectUnitRef.current);
      const el = buildUnitMarkerEl(unit, isSelected, clickable);
      const icon = L.divIcon({
        html: el,
        className: '',
        iconSize: [60, 22],
        iconAnchor: [30, 11],
      });
      const marker = L.marker([unit.coords.lat, unit.coords.lng], {
        icon,
        interactive: clickable,
        zIndexOffset: isSelected ? 450 : 250,
      });
      if (clickable) {
        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelectUnitRef.current?.(unit.id);
        });
      }
      marker.addTo(group);
    });

    // 5. Patient / Active Call Pins
    activeIncidents.forEach((inc) => {
      if (!inc.location.coords) return;
      const isSelected = selectedIncidentId === inc.id;
      const assignedUnit = inc.assignedUnitId
        ? mappedUnits.find((u) => u.id === inc.assignedUnitId)
        : null;
      const etaMin =
        assignedUnit?.coords && inc.location.coords
          ? estimateEtaMinutes(
              calculateDistanceKm(assignedUnit.coords, inc.location.coords),
              inc.triage.priority
            )
          : null;

      const labelText = incidentLabelFormatterRef.current
        ? incidentLabelFormatterRef.current(inc)
        : `${inc.caseNumber.slice(-4)} · ${getPriorityShortLabel(inc.triage.priority)}${
            etaMin !== null && inc.status === 'En Route' ? ` (${etaMin}m)` : ''
          }`;

      const clickable = Boolean(onSelectIncidentRef.current);
      const el = buildIncidentMarkerEl(inc.triage.priority, isSelected, labelText, clickable);
      const icon = L.divIcon({
        html: el,
        className: '',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      const marker = L.marker([inc.location.coords.lat, inc.location.coords.lng], {
        icon,
        interactive: clickable,
        zIndexOffset: isSelected ? 600 : 400,
      });
      if (clickable) {
        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelectIncidentRef.current?.(inc.id);
        });
      }
      marker.addTo(group);
    });

    // 6. Dropped Pin (Call Intake / Location Picker)
    if (pickerCoords) {
      const el = buildPinMarkerEl(`Pinned (${formatGpsCoords(pickerCoords)})`, 'picked');
      const icon = L.divIcon({
        html: el,
        className: '',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([pickerCoords.lat, pickerCoords.lng], {
        icon,
        interactive: false,
        zIndexOffset: 650,
      }).addTo(group);
    }

    fitCamera(false);
  }, [
    activeIncidents,
    mappedUnits,
    mappedFacilities,
    pickerCoords,
    deviceCoords,
    selectedIncidentId,
    selectedUnitId,
    showRoutes,
    fitCamera,
  ]);

  const resolvedHeight = expanded ? 'h-[460px]' : heightClass;

  return (
    <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span>
            {onPickCoords
              ? 'Click anywhere on the street map to drop a pin'
              : `${activeIncidents.length} mapped calls · ${mappedUnits.length} ambulances · ${mappedFacilities.length} hospitals`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {focusCoords && (
            <a
              href={`https://www.google.com/maps?q=${focusCoords.lat},${focusCoords.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-blue-700 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-50/80 dark:hover:bg-white/[0.05] whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" />
              Open in Maps
            </a>
          )}

          {onRequestDeviceLocation && (
            <button
              type="button"
              onClick={onRequestDeviceLocation}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
            >
              <Crosshair className="w-3 h-3" />
              Use My Location
            </button>
          )}

          {!onPickCoords && (
            <button
              type="button"
              onClick={() => setShowRoutes((v) => !v)}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                showRoutes
                  ? 'bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-white/10'
              }`}
            >
              Routes
            </button>
          )}

          <button
            type="button"
            onClick={() => fitCamera(true)}
            disabled={!hasAnyPins}
            title="Center map on pins"
            aria-label="Center map on pins"
            className="p-1.5 border border-slate-200/80 dark:border-white/10 rounded-md bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50/80 dark:hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center border border-slate-200/80 dark:border-white/10 rounded-md bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="Zoom out map"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="Zoom in map"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer border-l border-slate-200/80 dark:border-white/10"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {!onPickCoords && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Shrink map' : 'Expand map'}
              className="p-1.5 border border-slate-200/80 dark:border-white/10 rounded-md bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {selectedUnpinnedIncident ? (
        <div className="px-4 py-2 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>
            Call <strong className="font-mono">{selectedUnpinnedIncident.caseNumber}</strong> has no GPS pin yet (only street text: &ldquo;{selectedUnpinnedIncident.location.address}&rdquo;). Ask the caller to tap <strong>Update My GPS Pin</strong> or set GPS in <strong>Patient Info</strong>.
          </span>
        </div>
      ) : (
        unpinnedActiveIncidents.length > 0 && (
          <div className="px-4 py-1.5 text-[12px] text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/70 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {unpinnedActiveIncidents.length} active call(s) do not have GPS coordinates yet and cannot be pinned on the map until GPS is shared or added.
            </span>
          </div>
        )
      )}

      <div
        className={`relative isolate z-0 w-full ${resolvedHeight} overflow-hidden bg-[#F1F5F9] dark:bg-[#0B1220]`}
      >
        <div
          ref={mapContainerRef}
          className={`w-full h-full ${onPickCoords ? '[&_.leaflet-grab]:cursor-crosshair' : ''}`}
        />

        {!hasAnyPins && (
          <div className="pointer-events-none absolute inset-0 z-[500] flex items-center justify-center p-6">
            <div className="max-w-sm text-center px-4 py-3 bg-white/95 dark:bg-slate-900/95 border border-slate-200/70 dark:border-white/[0.06] rounded-md shadow-sm">
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                No map pins yet
              </div>
              <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">
                {onPickCoords
                  ? 'Click "Use My Location" or click anywhere on the street map to mark the spot.'
                  : 'Turn on location or wait for a call with GPS coordinates to see patient and ambulance pins here.'}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
