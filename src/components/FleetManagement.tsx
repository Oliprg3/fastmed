import React, { useState } from 'react';
import {
  Building2,
  Check,
  CheckSquare,
  Crosshair,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  Wrench,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  Coordinates,
  FacilityReadiness,
  HealthFacility,
  Incident,
  UnitType,
} from '../types/eads.ts';
import {
  formatGpsCoords,
  formatTimeClock,
  getFacilityReadinessLabel,
  getUnitStatusLabel,
  getUnitTypeLabel,
} from '../utils/dispatchUtils.ts';
import { LiveDispatchMap } from './LiveDispatchMap.tsx';

interface NominatimPlace {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    hospital?: string;
    amenity?: string;
    building?: string;
    road?: string;
    suburb?: string;
    city?: string;
    town?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

interface FleetManagementProps {
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  deviceCoords: Coordinates | null;
  onRequestDeviceLocation: (onSuccess?: (coords: Coordinates) => void) => void;
  onAddUnit: (payload: {
    callsign: string;
    type: UnitType;
    homeStation: string;
    sector: string;
    coords: Coordinates | null;
    leadParamedic: string;
    leadCert: string;
    driverEmt: string;
    driverCert: string;
    shiftWindow: string;
    oxygenPct: number;
    fuelPct: number;
  }) => void;
  onDeleteUnit: (unitId: string) => void;
  onUpdateUnitCrew: (
    unitId: string,
    leadParamedic: string,
    driverEmt: string,
    shiftWindow: string
  ) => void;
  onUpdateUnitGps: (unitId: string, coords: Coordinates, sector?: string) => void;
  onStationUnitAtFacility?: (unitId: string, facilityId: string) => void;
  onToggleUnitReadiness: (unitId: string) => void;
  onVerifyEquipment: (unitId: string) => void;
  onAddFacility: (payload: {
    name: string;
    shortName: string;
    specialty: string;
    sector: string;
    totalEdBays: number;
    availableEdBays: number;
    readiness: FacilityReadiness;
    coords: Coordinates | null;
  }) => void;
  onDeleteFacility: (facilityId: string) => void;
  onUpdateFacilityReadiness: (facilityId: string, readiness: FacilityReadiness) => void;
  onAdjustFacilityBays: (facilityId: string, delta: number) => void;
}

export const FleetManagement: React.FC<FleetManagementProps> = ({
  incidents,
  units,
  facilities,
  deviceCoords,
  onRequestDeviceLocation,
  onAddUnit,
  onDeleteUnit,
  onUpdateUnitCrew,
  onUpdateUnitGps,
  onStationUnitAtFacility,
  onToggleUnitReadiness,
  onVerifyEquipment,
  onAddFacility,
  onDeleteFacility,
  onUpdateFacilityReadiness,
  onAdjustFacilityBays,
}) => {
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(units[0]?.id ?? null);
  const [editingCrewUnitId, setEditingCrewUnitId] = useState<string | null>(null);
  const [leadInput, setLeadInput] = useState('');
  const [driverInput, setDriverInput] = useState('');
  const [shiftInput, setShiftInput] = useState('');
  const [stationNotice, setStationNotice] = useState<string>('');

  // Add Ambulance Form
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [uCallsign, setUCallsign] = useState('');
  const [uType, setUType] = useState<UnitType>('ALS');
  const [uStation, setUStation] = useState('');
  const [uSector, setUSector] = useState('');
  const [uCoords, setUCoords] = useState<Coordinates | null>(deviceCoords);
  const [uLead, setULead] = useState('');
  const [uDriver, setUDriver] = useState('');
  const [uShift, setUShift] = useState('08:00 – 20:00');
  const [uO2, setUO2] = useState('100');
  const [uFuel, setUFuel] = useState('100');
  const [stationHospitalPick, setStationHospitalPick] = useState<string>('');

  // Add Hospital Form (Real Hospital Search)
  const [showAddFacility, setShowAddFacility] = useState(false);
  const [fSearchQuery, setFSearchQuery] = useState('');
  const [isSearchingHospital, setIsSearchingHospital] = useState(false);
  const [hospitalSearchResults, setHospitalSearchResults] = useState<NominatimPlace[]>([]);
  const [hospitalSearchError, setHospitalSearchError] = useState('');
  const [fName, setFName] = useState('');
  const [fShort, setFShort] = useState('');
  const [fSpec, setFSpec] = useState('Emergency Department');
  const [fSector, setFSector] = useState('');
  const [fTotalBays, setFTotalBays] = useState('20');
  const [fAvailBays, setFAvailBays] = useState('8');
  const [fReadiness, setFReadiness] = useState<FacilityReadiness>('Accepting');
  const [fCoords, setFCoords] = useState<Coordinates | null>(deviceCoords);

  const startEditCrew = (unit: AmbulanceUnit) => {
    setEditingCrewUnitId(unit.id);
    setLeadInput(unit.crew.leadParamedic);
    setDriverInput(unit.crew.driverEmt);
    setShiftInput(unit.crew.shiftWindow);
  };

  const saveCrew = (unitId: string) => {
    if (!leadInput.trim() || !driverInput.trim()) return;
    onUpdateUnitCrew(
      unitId,
      leadInput.trim(),
      driverInput.trim(),
      shiftInput.trim() || '08:00 – 20:00'
    );
    setEditingCrewUnitId(null);
  };

  const handleStationAmbulance = (unitId: string, facilityId: string) => {
    const fac = facilities.find((f) => f.id === facilityId);
    const unit = units.find((u) => u.id === unitId);
    if (!fac || !unit) return;

    if (onStationUnitAtFacility) {
      onStationUnitAtFacility(unitId, facilityId);
    } else if (fac.coords) {
      onUpdateUnitGps(unitId, fac.coords, fac.sector);
    }

    setStationNotice(`Stationed ${unit.callsign} at ${fac.name} (${formatGpsCoords(fac.coords)})`);
    setTimeout(() => setStationNotice(''), 4500);
  };

  const handleCreateUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uCallsign.trim()) return;
    onAddUnit({
      callsign: uCallsign.trim().toUpperCase(),
      type: uType,
      homeStation: uStation.trim() || (stationHospitalPick ? facilities.find((f) => f.id === stationHospitalPick)?.name ?? 'Station' : 'Main Station'),
      sector: uSector.trim() || 'Local Area',
      coords: uCoords,
      leadParamedic: uLead.trim() || 'Not assigned',
      leadCert: uType === 'BLS' ? 'EMT' : 'Paramedic',
      driverEmt: uDriver.trim() || 'Not assigned',
      driverCert: 'Driver',
      shiftWindow: uShift.trim() || '08:00 – 20:00',
      oxygenPct: Math.min(100, Math.max(0, Number(uO2) || 100)),
      fuelPct: Math.min(100, Math.max(0, Number(uFuel) || 100)),
    });
    setUCallsign('');
    setUStation('');
    setUSector('');
    setULead('');
    setUDriver('');
    setStationHospitalPick('');
    setShowAddUnit(false);
  };

  // Search real hospital locations using OpenStreetMap Nominatim
  const handleSearchHospitalLocation = async () => {
    const q = fSearchQuery.trim() || fName.trim();
    if (!q) return;
    setIsSearchingHospital(true);
    setHospitalSearchError('');
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          q
        )}&limit=5&addressdetails=1`,
        {
          headers: {
            Accept: 'application/json',
          },
        }
      );
      if (!res.ok) throw new Error('Search failed');
      const data: NominatimPlace[] = await res.json();
      setHospitalSearchResults(data);
      if (data.length === 0) {
        setHospitalSearchError(
          'No real hospital matches found for this name. You can still set name and drop a pin on the map.'
        );
      }
    } catch {
      setHospitalSearchError('Could not connect to hospital directory. You can set coordinates directly on the map.');
    } finally {
      setIsSearchingHospital(false);
    }
  };

  const handleSelectHospitalSearchResult = (place: NominatimPlace) => {
    const parts = place.display_name.split(',');
    const primaryName = parts[0]?.trim() || place.address?.hospital || 'Hospital';
    const short = primaryName.slice(0, 18);
    const sector =
      place.address?.suburb ||
      place.address?.city ||
      place.address?.town ||
      parts[1]?.trim() ||
      'Medical District';
    const lat = Number(parseFloat(place.lat).toFixed(5));
    const lng = Number(parseFloat(place.lon).toFixed(5));

    setFName(primaryName);
    setFShort(short);
    setFSector(sector);
    setFCoords({ lat, lng });
    setHospitalSearchResults([]);
    setHospitalSearchError('');
  };

  const handleCreateFacility = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fName.trim()) return;
    const total = Math.max(1, Number(fTotalBays) || 10);
    const avail = Math.min(total, Math.max(0, Number(fAvailBays) || 0));
    onAddFacility({
      name: fName.trim(),
      shortName: fShort.trim() || fName.trim().slice(0, 18),
      specialty: fSpec.trim() || 'Emergency Department',
      sector: fSector.trim() || 'Local Area',
      totalEdBays: total,
      availableEdBays: avail,
      readiness: fReadiness,
      coords: fCoords,
    });
    setFName('');
    setFShort('');
    setFSpec('Emergency Department');
    setFSector('');
    setFSearchQuery('');
    setHospitalSearchResults([]);
    setShowAddFacility(false);
  };

  return (
    <div className="space-y-6">
      {/* Notice Banner when an ambulance is stationed at a hospital */}
      {stationNotice && (
        <div className="p-3 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center gap-2">
          <Building2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{stationNotice}</span>
        </div>
      )}

      {/* Ambulances Section */}
      <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Truck className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <span>Ambulances</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Place available ambulances at real hospital locations using hospital names. The dispatch algorithm uses these coordinates to assign the closest vehicle.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <span>
                Ready:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {units.filter((u) => u.status === 'Available').length}
                </strong>
              </span>
              <span>·</span>
              <span>
                On a Call:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {units.filter((u) => u.activeIncidentId !== null).length}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUnit((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Ambulance
            </button>
          </div>
        </div>

        {showAddUnit && (
          <form
            onSubmit={handleCreateUnit}
            className="p-5 border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                New Ambulance
              </span>
              <div className="flex items-center gap-2">
                {uCoords && (
                  <span className="text-[12px] font-mono text-slate-500 dark:text-slate-400">
                    Location: {formatGpsCoords(uCoords)}{' '}
                    <button
                      type="button"
                      onClick={() => setUCoords(null)}
                      className="ml-1 text-red-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onRequestDeviceLocation((c) => setUCoords(c))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  Pin My Location
                </button>
              </div>
            </div>

            {/* Quick hospital stationing for new ambulance */}
            {facilities.length > 0 && (
              <div className="p-3 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-md">
                <label className="block text-[12px] font-medium text-blue-900 dark:text-blue-200 mb-1">
                  Place this ambulance directly at a real hospital location:
                </label>
                <select
                  value={stationHospitalPick}
                  onChange={(e) => {
                    const pickedId = e.target.value;
                    setStationHospitalPick(pickedId);
                    const fac = facilities.find((f) => f.id === pickedId);
                    if (fac) {
                      setUStation(fac.name);
                      setUSector(fac.sector);
                      setUCoords(fac.coords);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 rounded font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="">-- Choose Hospital to Station At (optional) --</option>
                  {facilities.map((fac) => (
                    <option key={fac.id} value={fac.id}>
                      🏥 {fac.name} ({fac.sector} · {formatGpsCoords(fac.coords)})
                    </option>
                  ))}
                </select>
                {stationHospitalPick && (
                  <div className="mt-1.5 text-[12px] text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    <span>
                      Ambulance will be stationed at {facilities.find((f) => f.id === stationHospitalPick)?.name} with exact GPS coordinates.
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Ambulance Name / Callsign <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={uCallsign}
                  onChange={(e) => setUCallsign(e.target.value)}
                  placeholder="e.g., AMB-1"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Care Level
                </label>
                <select
                  value={uType}
                  onChange={(e) => setUType(e.target.value as UnitType)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                >
                  <option value="ALS">Advanced Care (ALS)</option>
                  <option value="BLS">Basic Care (BLS)</option>
                  <option value="MICU">Intensive Care (MICU)</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Station / Hospital Name
                </label>
                <input
                  type="text"
                  value={uStation}
                  onChange={(e) => setUStation(e.target.value)}
                  placeholder="e.g., St. Paul's Hospital"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Area / Sector
                </label>
                <input
                  type="text"
                  value={uSector}
                  onChange={(e) => setUSector(e.target.value)}
                  placeholder="e.g., Central District"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Lead Medic
                </label>
                <input
                  type="text"
                  value={uLead}
                  onChange={(e) => setULead(e.target.value)}
                  placeholder="Lead Paramedic"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Driver
                </label>
                <input
                  type="text"
                  value={uDriver}
                  onChange={(e) => setUDriver(e.target.value)}
                  placeholder="EMT Driver"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Shift Hours
                </label>
                <input
                  type="text"
                  value={uShift}
                  onChange={(e) => setUShift(e.target.value)}
                  placeholder="08:00 - 20:00"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Oxygen %
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={uO2}
                  onChange={(e) => setUO2(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Fuel %
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={uFuel}
                  onChange={(e) => setUFuel(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddUnit(false)}
                className="px-3 py-1.5 text-slate-600 dark:text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 rounded font-medium cursor-pointer"
              >
                Save Ambulance
              </button>
            </div>
          </form>
        )}

        {units.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No ambulances added yet. Click &ldquo;Add Ambulance&rdquo; above to place your first vehicle at a hospital.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500">
                  <th className="py-2.5 px-5">Ambulance &amp; Hospital Station</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Station at Hospital (Place Location)</th>
                  <th className="py-2.5 px-3">Supplies</th>
                  <th className="py-2.5 px-3">Crew &amp; Shift</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05] text-xs">
                {units.map((unit) => {
                  const isEditing = editingCrewUnitId === unit.id;
                  const activeIncident = unit.activeIncidentId
                    ? incidents.find((i) => i.id === unit.activeIncidentId)
                    : null;
                  const matchingHospital = facilities.find(
                    (f) =>
                      f.name.toLowerCase() === unit.homeStation.toLowerCase() ||
                      (f.coords &&
                        unit.coords &&
                        Math.abs(f.coords.lat - unit.coords.lat) < 0.0005 &&
                        Math.abs(f.coords.lng - unit.coords.lng) < 0.0005)
                  );

                  return (
                    <tr
                      key={unit.id}
                      onClick={() => setSelectedUnitId(unit.id)}
                      className={`transition-colors ${
                        selectedUnitId === unit.id
                          ? 'bg-slate-50 dark:bg-slate-800/60'
                          : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3.5 px-5 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {unit.callsign}{' '}
                          <span className="font-sans font-normal text-slate-500 dark:text-slate-400">
                            · {getUnitTypeLabel(unit.type)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="font-medium">{unit.homeStation || 'Unassigned Station'}</span>
                        </div>
                        <div className="mt-0.5 text-[12px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatGpsCoords(unit.coords)}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div
                          className={`font-medium ${
                            unit.status === 'Available'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : unit.status === 'Out of Service'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {getUnitStatusLabel(unit.status)}
                        </div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400 font-mono text-[12px] tabular-nums">
                          {activeIncident ? activeIncident.caseNumber : 'Ready for dispatch'}
                        </div>
                      </td>

                      {/* Station at Hospital Action */}
                      <td className="py-3.5 px-3 align-top min-w-[210px]" onClick={(e) => e.stopPropagation()}>
                        {facilities.length === 0 ? (
                          <span className="text-[12px] text-slate-400">No hospitals registered yet</span>
                        ) : (
                          <div className="space-y-1">
                            <select
                              value={matchingHospital ? matchingHospital.id : ''}
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleStationAmbulance(unit.id, e.target.value);
                                }
                              }}
                              disabled={unit.status !== 'Available' && unit.status !== 'Out of Service'}
                              aria-label={`Station ${unit.callsign} at hospital`}
                              className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                            >
                              <option value="">-- Place at Hospital Location --</option>
                              {facilities.map((fac) => (
                                <option key={fac.id} value={fac.id}>
                                  🏥 {fac.name} ({fac.sector})
                                </option>
                              ))}
                            </select>
                            {matchingHospital && (
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-medium">
                                <Check className="w-3 h-3" />
                                <span>Stationed at real location of {matchingHospital.shortName}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                          O2 {unit.equipment.oxygenPct}% · Fuel {unit.equipment.fuelPct}%
                        </div>
                        <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                          {unit.equipment.defibReady ? 'Equipment checked' : 'Needs check'}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top min-w-[190px]">
                        {isEditing ? (
                          <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={leadInput}
                              onChange={(e) => setLeadInput(e.target.value)}
                              placeholder="Lead medic"
                              className="w-full px-2 py-1 text-xs border border-slate-200/80 dark:border-white/10 rounded bg-white dark:bg-slate-950/60"
                            />
                            <input
                              type="text"
                              value={driverInput}
                              onChange={(e) => setDriverInput(e.target.value)}
                              placeholder="Driver"
                              className="w-full px-2 py-1 text-xs border border-slate-200/80 dark:border-white/10 rounded bg-white dark:bg-slate-950/60"
                            />
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={shiftInput}
                                onChange={(e) => setShiftInput(e.target.value)}
                                placeholder="Shift hours"
                                className="w-full px-2 py-1 text-xs font-mono border border-slate-200/80 dark:border-white/10 rounded bg-white dark:bg-slate-950/60"
                              />
                              <button
                                type="button"
                                onClick={() => saveCrew(unit.id)}
                                className="px-2.5 py-1 bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 rounded text-xs font-medium cursor-pointer inline-flex items-center gap-1 shrink-0"
                              >
                                <Check className="w-3 h-3" />
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {unit.crew.leadParamedic}
                            </div>
                            <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                              Driver: {unit.crew.driverEmt} ·{' '}
                              <span className="font-mono">{unit.crew.shiftWindow}</span>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                        <div
                          className="inline-flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onVerifyEquipment(unit.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
                          >
                            <CheckSquare className="w-3 h-3" />
                            Check
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditCrew(unit)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            Crew
                          </button>
                          {unit.activeIncidentId === null && (
                            <>
                              <button
                                type="button"
                                onClick={() => onToggleUnitReadiness(unit.id)}
                                className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                                  unit.status === 'Out of Service'
                                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                                    : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border-slate-200/80 dark:border-white/10'
                                }`}
                              >
                                {unit.status === 'Out of Service' ? (
                                  <>
                                    <ShieldCheck className="w-3 h-3" />
                                    Set Ready
                                  </>
                                ) : (
                                  <>
                                    <Wrench className="w-3 h-3" />
                                    Off Duty
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteUnit(unit.id)}
                                aria-label={`Delete ${unit.callsign}`}
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Hospitals Section */}
      <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <span>Hospitals &amp; Emergency Receiving Centers</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Search real hospitals by name to load authentic GPS coordinates. Station available ambulances here so the algorithm can compute exact proximity.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddFacility((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Hospital
          </button>
        </div>

        {showAddFacility && (
          <form
            onSubmit={handleCreateFacility}
            className="p-5 border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] space-y-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Add Real Hospital Location
              </span>
              <div className="flex items-center gap-2">
                {fCoords && (
                  <span className="text-[12px] font-mono text-slate-600 dark:text-slate-400">
                    GPS: {formatGpsCoords(fCoords)}{' '}
                    <button
                      type="button"
                      onClick={() => setFCoords(null)}
                      className="ml-1 text-red-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onRequestDeviceLocation((c) => setFCoords(c))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  Pin My Location
                </button>
              </div>
            </div>

            {/* Real Hospital Name Search */}
            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-white/[0.06] rounded-md space-y-2">
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300">
                Search Real Hospital Location by Name (Worldwide Directory):
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={fSearchQuery}
                    onChange={(e) => setFSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchHospitalLocation();
                      }
                    }}
                    placeholder="e.g. St. Paul's Hospital, Tikur Anbessa Hospital, Bellevue Hospital..."
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 rounded text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSearchHospitalLocation}
                  disabled={isSearchingHospital || !fSearchQuery.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded font-medium text-xs disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {isSearchingHospital ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Searching...
                    </>
                  ) : (
                    <>
                      <Search className="w-3 h-3" />
                      Find Real GPS
                    </>
                  )}
                </button>
              </div>

              {hospitalSearchError && (
                <div className="text-[12px] text-amber-700 dark:text-amber-400">
                  {hospitalSearchError}
                </div>
              )}

              {hospitalSearchResults.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-white/[0.05] border border-slate-200/70 dark:border-white/[0.06] rounded bg-slate-50/70 dark:bg-white/[0.03] max-h-48 overflow-y-auto">
                  {hospitalSearchResults.map((place) => (
                    <button
                      key={place.place_id}
                      type="button"
                      onClick={() => handleSelectHospitalSearchResult(place)}
                      className="w-full text-left p-2.5 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer flex items-start justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {place.display_name.split(',')[0]}
                        </div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-1">
                          {place.display_name}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 shrink-0 tabular-nums">
                        {parseFloat(place.lat).toFixed(4)}, {parseFloat(place.lon).toFixed(4)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Hospital Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  placeholder="e.g., St. Paul's Specialized Hospital"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Short Display Name
                </label>
                <input
                  type="text"
                  value={fShort}
                  onChange={(e) => setFShort(e.target.value)}
                  placeholder="e.g., St. Paul's"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Care Type
                </label>
                <input
                  type="text"
                  value={fSpec}
                  onChange={(e) => setFSpec(e.target.value)}
                  placeholder="Emergency Department"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Area / Neighborhood
                </label>
                <input
                  type="text"
                  value={fSector}
                  onChange={(e) => setFSector(e.target.value)}
                  placeholder="e.g., Gulele District"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Total ER Bays
                </label>
                <input
                  type="number"
                  min={1}
                  value={fTotalBays}
                  onChange={(e) => setFTotalBays(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Open Bays Now
                </label>
                <input
                  type="number"
                  min={0}
                  value={fAvailBays}
                  onChange={(e) => setFAvailBays(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                  Current Status
                </label>
                <select
                  value={fReadiness}
                  onChange={(e) => setFReadiness(e.target.value as FacilityReadiness)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                >
                  <option value="Accepting">Open (Accepting patients)</option>
                  <option value="Busy">Busy</option>
                  <option value="Divert">Full (Not accepting)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddFacility(false)}
                className="px-3 py-1.5 text-slate-600 dark:text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 rounded font-medium cursor-pointer"
              >
                Save Hospital
              </button>
            </div>
          </form>
        )}

        {facilities.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No hospitals added yet. Click &ldquo;Add Hospital&rdquo; above to find and register real hospital locations.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500">
                  <th className="py-2.5 px-5">Hospital</th>
                  <th className="py-2.5 px-3">Area &amp; Real Location</th>
                  <th className="py-2.5 px-3">Ambulances Stationed Here</th>
                  <th className="py-2.5 px-3 text-right">Open Beds</th>
                  <th className="py-2.5 px-5 text-right">Status &amp; Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05] text-xs">
                {facilities.map((fac) => {
                  const stationedUnits = units.filter(
                    (u) =>
                      u.homeStation.toLowerCase() === fac.name.toLowerCase() ||
                      (u.coords &&
                        fac.coords &&
                        Math.abs(u.coords.lat - fac.coords.lat) < 0.0005 &&
                        Math.abs(u.coords.lng - fac.coords.lng) < 0.0005)
                  );
                  const availableOtherUnits = units.filter(
                    (u) =>
                      (u.status === 'Available' || u.status === 'Out of Service') &&
                      !stationedUnits.some((su) => su.id === u.id)
                  );

                  return (
                    <tr key={fac.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                      <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>{fac.name}</span>
                        </div>
                        <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                          {fac.specialty}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 align-top">
                        <div>{fac.sector}</div>
                        <div className="mt-0.5 font-mono text-[12px] text-slate-500 dark:text-slate-400 tabular-nums flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-red-500" />
                          <span>{formatGpsCoords(fac.coords)}</span>
                        </div>
                      </td>

                      {/* Ambulances stationed at this hospital */}
                      <td className="py-3 px-3 align-top min-w-[200px]">
                        <div className="flex flex-wrap items-center gap-1">
                          {stationedUnits.length > 0 ? (
                            stationedUnits.map((u) => (
                              <span
                                key={u.id}
                                className={`px-2 py-0.5 font-mono text-[11px] rounded border ${
                                  u.status === 'Available'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                                    : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                                title={`${u.callsign} · ${u.status}`}
                              >
                                {u.callsign} ({getUnitStatusLabel(u.status)})
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 text-[12px]">No ambulances stationed</span>
                          )}
                        </div>
                        {availableOtherUnits.length > 0 && (
                          <div className="mt-1.5">
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleStationAmbulance(e.target.value, fac.id);
                                }
                              }}
                              className="text-[11px] px-2 py-0.5 border border-slate-200/80 dark:border-white/10 rounded bg-white dark:bg-slate-950/60 font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <option value="">+ Place Ambulance Here...</option>
                              {availableOtherUnits.map((u) => (
                                <option key={u.id} value={u.id}>
                                  Station {u.callsign} ({u.type})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right align-top">
                        <div className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() => onAdjustFacilityBays(fac.id, -1)}
                            className="w-5 h-5 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            -
                          </button>
                          <span className="w-12 text-center font-medium text-slate-900 dark:text-slate-100">
                            {fac.availableEdBays}/{fac.totalEdBays}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustFacilityBays(fac.id, 1)}
                            className="w-5 h-5 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-5 text-right align-top">
                        <div className="inline-flex items-center gap-2">
                          <select
                            value={fac.readiness}
                            onChange={(e) =>
                              onUpdateFacilityReadiness(fac.id, e.target.value as FacilityReadiness)
                            }
                            aria-label={`Set status for ${fac.name}`}
                            className={`px-2.5 py-1 text-xs font-medium border rounded bg-white dark:bg-slate-950/60 cursor-pointer ${
                              fac.readiness === 'Accepting'
                                ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                : fac.readiness === 'Busy'
                                ? 'text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                                : 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800'
                            }`}
                          >
                            <option value="Accepting">{getFacilityReadinessLabel('Accepting')}</option>
                            <option value="Busy">{getFacilityReadinessLabel('Busy')}</option>
                            <option value="Divert">{getFacilityReadinessLabel('Divert')}</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => onDeleteFacility(fac.id)}
                            aria-label={`Remove ${fac.name}`}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Location Map Overview */}
      <LiveDispatchMap
        title="Ambulances Stationed at Hospital Locations"
        incidents={incidents}
        units={units}
        facilities={facilities}
        selectedUnitId={selectedUnitId}
        onSelectUnit={(id) => setSelectedUnitId(id)}
        deviceCoords={deviceCoords}
        onRequestDeviceLocation={() => onRequestDeviceLocation()}
        heightClass="h-64"
      />
    </div>
  );
};
