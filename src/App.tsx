import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  Activity,
  BarChart3,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  ExternalLink,
  FilePlus2,
  LayoutDashboard,
  MapPin,
  Moon,
  Search,
  Sun,
  Truck,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  AuditLogEntry,
  BleedingStatus,
  BreathingStatus,
  CallerRelation,
  ConsciousnessLevel,
  Coordinates,
  FacilityReadiness,
  HealthFacility,
  Incident,
  IncidentStatus,
  PreArrivalNotification,
  PriorityLevel,
  SampleHistory,
  SceneHazards,
  TriageProtocol,
  TriageRecord,
  UnitStatus,
  UnitType,
  VitalsSnapshot,
  WorkspaceTab,
} from './types/eads.ts';
import {
  calculateNearestAmbulanceAndHospital,
  getMissingDataFlags,
  getPriorityShortLabel,
  getStatusLabel,
  getUnitTypeLabel,
} from './utils/dispatchUtils.ts';
import { DispatchBoard } from './components/DispatchBoard.tsx';
import { EmergencyIntake } from './components/EmergencyIntake.tsx';
import { TriageSupport } from './components/TriageSupport.tsx';
import { FleetManagement } from './components/FleetManagement.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { PatientPortal } from './components/PatientPortal.tsx';
import { PWAInstallButton } from './hooks/usePWA.tsx';
import { BrandMark } from './components/BrandMark.tsx';

const THEME_KEY = 'eads_theme_mode';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OP';
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function isPatientPath(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return path.startsWith('/patient') || params.get('app') === 'patient';
}

function makeAuditEntry(
  actor: string,
  action: AuditLogEntry['action'],
  details: string,
  reason?: string
): AuditLogEntry {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: actor.trim() || 'Dispatcher',
    action,
    details,
    reason,
  };
}

export default function App() {
  const [appMode, setAppMode] = useState<'dispatcher' | 'patient'>(() =>
    isPatientPath() ? 'patient' : 'dispatcher'
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const [operatorName, setOperatorName] = useState<string>('');
  const [emergencyPhone, setEmergencyPhone] = useState<string>('');
  const [emergencySms, setEmergencySms] = useState<string>('');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [units, setUnits] = useState<AmbulanceUnit[]>([]);
  const [facilities, setFacilities] = useState<HealthFacility[]>([]);
  const [protocols, setProtocols] = useState<TriageProtocol[]>([]);
  const [loaded, setLoaded] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [geoError, setGeoError] = useState<string>('');
  const [deviceCoords, setDeviceCoords] = useState<Coordinates | null>(null);
  const [askDispatcherLocation, setAskDispatcherLocation] = useState<boolean>(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dispatch');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const skipNextSaveRef = useRef(true);
  const lastVersionRef = useRef<number>(0);

  useEffect(() => {
    const onPopState = () => {
      setAppMode(isPatientPath() ? 'patient' : 'dispatcher');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const switchMode = useCallback((nextMode: 'dispatcher' | 'patient') => {
    const nextPath = nextMode === 'patient' ? '/patient' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setAppMode(nextMode);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [isDark]);

  // Initial load + live server-sent sync for Dispatcher Console
  useEffect(() => {
    if (appMode !== 'dispatcher') return;
    let active = true;

    const applyServerState = (data: {
      version?: number;
      operatorName?: string;
      emergencyPhone?: string;
      emergencySms?: string;
      incidents?: Incident[];
      units?: AmbulanceUnit[];
      facilities?: HealthFacility[];
      protocols?: TriageProtocol[];
    }) => {
      if (!active) return;
      if (typeof data.version === 'number') {
        if (data.version <= lastVersionRef.current) return;
        lastVersionRef.current = data.version;
      }
      skipNextSaveRef.current = true;
      setOperatorName(typeof data.operatorName === 'string' ? data.operatorName : '');
      setEmergencyPhone(typeof data.emergencyPhone === 'string' ? data.emergencyPhone : '');
      setEmergencySms(typeof data.emergencySms === 'string' ? data.emergencySms : '');
      const nextIncidents: Incident[] = Array.isArray(data.incidents) ? data.incidents : [];
      setIncidents(nextIncidents);
      setUnits(Array.isArray(data.units) ? data.units : []);
      setFacilities(Array.isArray(data.facilities) ? data.facilities : []);
      setProtocols(Array.isArray(data.protocols) ? data.protocols : []);
      setSelectedIncidentId((prev) => prev ?? nextIncidents[0]?.id ?? null);
      setLoaded(true);
    };

    fetch('/api/state')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        applyServerState(data);
      })
      .catch(() => {
        if (!active) return;
        setLoadError('Could not connect to server storage.');
        setLoaded(true);
      });

    const events = new EventSource('/api/events');
    events.addEventListener('state', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        applyServerState(parsed);
      } catch {
        // Ignore malformed frame
      }
    });

    return () => {
      active = false;
      events.close();
    };
  }, [appMode]);

  // Save changes to server (/api/state)
  useEffect(() => {
    if (appMode !== 'dispatcher' || !loaded) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const controller = new AbortController();
    fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseVersion: lastVersionRef.current,
        operatorName,
        emergencyPhone,
        emergencySms,
        incidents,
        units,
        facilities,
        protocols,
      }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.version === 'number') {
          lastVersionRef.current = Math.max(lastVersionRef.current, data.version);
        }
      })
      .catch(() => {
        // Ignore transient abort
      });
    return () => controller.abort();
  }, [appMode, loaded, operatorName, emergencyPhone, emergencySms, incidents, units, facilities, protocols]);

  // Live timer clock
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleRequestDeviceLocation = useCallback(
    (onSuccess?: (coords: Coordinates) => void) => {
      if (!navigator.geolocation) {
        setGeoError('Location detection is not supported by this browser.');
        return;
      }
      setGeoError('');
      const onPos = (pos: GeolocationPosition) => {
        const coords: Coordinates = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        };
        setDeviceCoords(coords);
        setAskDispatcherLocation(false);
        onSuccess?.(coords);
      };
      navigator.geolocation.getCurrentPosition(
        onPos,
        (err) => {
          if (err.code === 3) {
            navigator.geolocation.getCurrentPosition(
              onPos,
              (fallbackErr) => {
                setAskDispatcherLocation(true);
                setGeoError(
                  fallbackErr.code === 1
                    ? 'Location is blocked. Allow location in your browser settings or open the app in a full tab.'
                    : fallbackErr.message || 'Could not detect location right now.'
                );
              },
              { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 }
            );
            return;
          }
          setAskDispatcherLocation(true);
          setGeoError(
            err.code === 1
              ? 'Location is blocked. Allow location in your browser settings or open the app in a full tab.'
              : err.message || 'Location permission was declined.'
          );
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
      );
    },
    []
  );

  // Ask dispatcher to turn on location automatically on startup
  useEffect(() => {
    if (appMode !== 'dispatcher' || typeof navigator === 'undefined' || !navigator.geolocation) return;
    let active = true;
    let permStatus: PermissionStatus | null = null;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!active) return;
          permStatus = status;
          if (status.state === 'granted') {
            handleRequestDeviceLocation();
          } else if (status.state === 'prompt') {
            setAskDispatcherLocation(true);
            handleRequestDeviceLocation();
          } else {
            setAskDispatcherLocation(true);
          }
          status.onchange = () => {
            if (!active) return;
            if (status.state === 'granted') {
              handleRequestDeviceLocation();
            } else {
              setAskDispatcherLocation(true);
            }
          };
        })
        .catch(() => {
          if (active) {
            setAskDispatcherLocation(true);
            handleRequestDeviceLocation();
          }
        });
    } else {
      setAskDispatcherLocation(true);
      handleRequestDeviceLocation();
    }
    return () => {
      active = false;
      if (permStatus) permStatus.onchange = null;
    };
  }, [appMode, handleRequestDeviceLocation]);

  const actorLabel = operatorName.trim() || 'Dispatcher';

  const activeIncidentCount = useMemo(
    () => incidents.filter((i) => i.status !== 'Closed' && i.status !== 'Cancelled').length,
    [incidents]
  );

  const highUrgencyCount = useMemo(
    () =>
      incidents.filter(
        (i) =>
          i.status !== 'Closed' &&
          i.status !== 'Cancelled' &&
          i.triage.priority === 'P1'
      ).length,
    [incidents]
  );

  const flaggedTriageCount = useMemo(
    () =>
      incidents.filter(
        (i) =>
          i.status !== 'Closed' &&
          i.status !== 'Cancelled' &&
          getMissingDataFlags(i).length > 0
      ).length,
    [incidents]
  );

  const availableUnitCount = useMemo(
    () => units.filter((u) => u.status === 'Available').length,
    [units]
  );

  const nextCaseNumber = useMemo(() => {
    const year = new Date().getFullYear().toString().slice(-2);
    const seq = 1001 + incidents.length;
    return `CALL-${year}-${seq}`;
  }, [incidents.length]);

  const handleCreateIncident = (
    payload: {
      callerName: string;
      callerPhone: string;
      callerRelation: CallerRelation;
      address: string;
      landmark: string;
      sector: string;
      coords: Coordinates | null;
      chiefComplaint: string;
      protocolId: string;
      priority: PriorityLevel;
      consciousness: ConsciousnessLevel;
      breathing: BreathingStatus;
      bleeding: BleedingStatus;
      patientAge: string;
      clinicalNotes: string;
      destinationFacilityId: string | null;
      protocolVerified: boolean;
      vitals: VitalsSnapshot;
      sample: SampleHistory;
      hazards: SceneHazards;
      preArrivalDone: string[];
    },
    autoDispatchUnitId: string | null = null
  ) => {
    const ts = new Date().toISOString();
    const newId = `inc-${Date.now()}`;
    const caseNumber = nextCaseNumber;
    const dispatchUnit = autoDispatchUnitId
      ? units.find((u) => u.id === autoDispatchUnitId && u.status === 'Available')
      : null;

    const auditTrail: AuditLogEntry[] = [
      makeAuditEntry(
        actorLabel,
        'INTAKE_CREATED',
        `Call ${caseNumber} logged for ${payload.address} (${getPriorityShortLabel(payload.priority)} urgency).`
      ),
    ];

    if (dispatchUnit) {
      auditTrail.push(
        makeAuditEntry(
          actorLabel,
          'UNIT_ASSIGNED',
          `Sent ambulance ${dispatchUnit.callsign} (${getUnitTypeLabel(dispatchUnit.type)}).`
        )
      );
    }

    let finalFacilityId = payload.destinationFacilityId;
    if (!finalFacilityId && payload.coords && facilities.length > 0) {
      const plan = calculateNearestAmbulanceAndHospital(
        payload.coords,
        units,
        facilities,
        payload.priority
      );
      if (plan.facility) {
        finalFacilityId = plan.facility.id;
        auditTrail.push(
          makeAuditEntry(
            actorLabel,
            'FACILITY_ASSIGNED',
            `Auto-assigned nearest receiving hospital ${plan.facility.name}${
              plan.facilityDistanceKm !== null ? ` (${plan.facilityDistanceKm} km away)` : ''
            }.`
          )
        );
      }
    }

    const newIncident: Incident = {
      id: newId,
      caseNumber,
      source: 'dispatcher',
      createdAt: ts,
      updatedAt: ts,
      status: dispatchUnit ? 'Dispatched' : 'New',
      chiefComplaint: payload.chiefComplaint,
      caller: {
        name: payload.callerName,
        phone: payload.callerPhone,
        relationship: payload.callerRelation,
      },
      location: {
        address: payload.address,
        landmark: payload.landmark,
        sector: payload.sector,
        coords: payload.coords,
      },
      triage: {
        protocolId: payload.protocolId,
        priority: payload.priority,
        consciousness: payload.consciousness,
        breathing: payload.breathing,
        bleeding: payload.bleeding,
        patientAge: payload.patientAge,
        clinicalNotes: payload.clinicalNotes,
        protocolVerified: payload.protocolVerified,
        vitals: payload.vitals,
        sample: payload.sample,
        hazards: payload.hazards,
        preArrivalDone: payload.preArrivalDone,
      },
      assignedUnitId: dispatchUnit ? dispatchUnit.id : null,
      backupUnitId: null,
      destinationFacilityId: finalFacilityId,
      preArrivalAlert: null,
      mdtMessages: [],
      escalated: false,
      auditTrail,
    };

    if (dispatchUnit) {
      setUnits((prev) =>
        prev.map((u) =>
          u.id === dispatchUnit.id
            ? {
                ...u,
                status: 'Dispatched',
                activeIncidentId: newId,
                lastGpsPing: ts,
              }
            : u
        )
      );
    }

    setIncidents((prev) => [newIncident, ...prev]);
    setSelectedIncidentId(newId);
    setActiveTab('dispatch');
  };

  const handleAssignUnit = (incidentId: string, unitId: string, reason?: string) => {
    const targetUnit = units.find((u) => u.id === unitId);
    const targetIncident = incidents.find((i) => i.id === incidentId);
    if (!targetUnit || !targetIncident) return;

    const previousUnitId = targetIncident.assignedUnitId;
    const isReassign = Boolean(previousUnitId && previousUnitId !== unitId);
    const prevUnit = previousUnitId ? units.find((u) => u.id === previousUnitId) : null;
    const nowIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        const nextStatus: IncidentStatus = inc.status === 'New' ? 'Dispatched' : inc.status;
        return {
          ...inc,
          status: nextStatus,
          assignedUnitId: unitId,
          updatedAt: nowIso,
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              isReassign ? 'UNIT_REASSIGNED' : 'UNIT_ASSIGNED',
              isReassign
                ? `Switched ambulance from ${prevUnit?.callsign ?? previousUnitId} to ${targetUnit.callsign}.`
                : `Sent ambulance ${targetUnit.callsign} (${getUnitTypeLabel(targetUnit.type)}).`,
              reason
            ),
          ],
        };
      })
    );

    setUnits((prev) =>
      prev.map((u) => {
        if (u.id === previousUnitId && isReassign) {
          return {
            ...u,
            status: 'Available',
            activeIncidentId: null,
            lastGpsPing: nowIso,
          };
        }
        if (u.id === unitId) {
          return {
            ...u,
            status:
              targetIncident.status === 'New'
                ? 'Dispatched'
                : (targetIncident.status as UnitStatus),
            activeIncidentId: incidentId,
            lastGpsPing: nowIso,
          };
        }
        return u;
      })
    );
  };

  const handleAssignBackupUnit = (incidentId: string, unitId: string) => {
    const targetUnit = units.find((u) => u.id === unitId);
    if (!targetUnit) return;
    const nowIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              backupUnitId: unitId,
              updatedAt: nowIso,
              auditTrail: [
                ...inc.auditTrail,
                makeAuditEntry(
                  actorLabel,
                  'BACKUP_ASSIGNED',
                  `Sent 2nd ambulance ${targetUnit.callsign} (${getUnitTypeLabel(targetUnit.type)}).`
                ),
              ],
            }
          : inc
      )
    );

    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              status: 'Dispatched',
              activeIncidentId: incidentId,
              lastGpsPing: nowIso,
            }
          : u
      )
    );
  };

  const handleAutoAssignNearest = (incidentId: string) => {
    const targetIncident = incidents.find((i) => i.id === incidentId);
    if (!targetIncident) return;

    const protocol = targetIncident.triage.protocolId
      ? protocols.find((p) => p.id === targetIncident.triage.protocolId)
      : undefined;

    const plan = calculateNearestAmbulanceAndHospital(
      targetIncident.location.coords,
      units,
      facilities,
      targetIncident.triage.priority,
      protocol?.recommendedUnit
    );

    if (!plan.unit && !plan.facility) return;

    const nowIso = new Date().toISOString();
    const prevUnitId = targetIncident.assignedUnitId;
    const isReassign = Boolean(prevUnitId && plan.unit && prevUnitId !== plan.unit.id);
    const assignedUnit = plan.unit;
    const assignedFacility = plan.facility;

    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        const nextStatus: IncidentStatus =
          assignedUnit && inc.status === 'New' ? 'Dispatched' : inc.status;

        const auditLines: string[] = [];
        if (assignedUnit) {
          auditLines.push(
            `Auto-assigned nearest ambulance ${assignedUnit.callsign} (${getUnitTypeLabel(assignedUnit.type)})${
              plan.unitDistanceKm !== null ? ` [${plan.unitDistanceKm} km away]` : ''
            }.`
          );
        }
        if (assignedFacility && inc.destinationFacilityId !== assignedFacility.id) {
          auditLines.push(
            `Auto-assigned nearest receiving hospital ${assignedFacility.name}${
              plan.facilityDistanceKm !== null ? ` [${plan.facilityDistanceKm} km away]` : ''
            }.`
          );
        }

        return {
          ...inc,
          status: nextStatus,
          assignedUnitId: assignedUnit ? assignedUnit.id : inc.assignedUnitId,
          destinationFacilityId: assignedFacility ? assignedFacility.id : inc.destinationFacilityId,
          updatedAt: nowIso,
          auditTrail: [
            ...inc.auditTrail,
            ...(auditLines.length > 0
              ? [
                  makeAuditEntry(
                    actorLabel,
                    'UNIT_ASSIGNED',
                    auditLines.join(' '),
                    'Automated nearest dispatch algorithm'
                  ),
                ]
              : []),
          ],
        };
      })
    );

    if (assignedUnit) {
      setUnits((prev) =>
        prev.map((u) => {
          if (u.id === prevUnitId && isReassign) {
            return {
              ...u,
              status: 'Available',
              activeIncidentId: null,
              lastGpsPing: nowIso,
            };
          }
          if (u.id === assignedUnit.id) {
            return {
              ...u,
              status: 'Dispatched',
              activeIncidentId: incidentId,
              lastGpsPing: nowIso,
            };
          }
          return u;
        })
      );
    }
  };

  const handleAdvanceStatus = (incidentId: string, nextStatus: IncidentStatus) => {
    const targetIncident = incidents.find((i) => i.id === incidentId);
    if (!targetIncident) return;
    const nowIso = new Date().toISOString();

    const isClosing = nextStatus === 'Closed';
    const assignedUnitId = targetIncident.assignedUnitId;
    const backupUnitId = targetIncident.backupUnitId;

    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        return {
          ...inc,
          status: nextStatus,
          assignedUnitId: isClosing ? null : inc.assignedUnitId,
          backupUnitId: isClosing ? null : inc.backupUnitId,
          updatedAt: nowIso,
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              isClosing ? 'CASE_CLOSED' : 'STATUS_UPDATED',
              isClosing
                ? 'Call completed. Ambulances are ready for the next call.'
                : `Status changed from ${getStatusLabel(inc.status)} to ${getStatusLabel(nextStatus)}.`
            ),
          ],
        };
      })
    );

    setUnits((prev) =>
      prev.map((u) => {
        if (u.id !== assignedUnitId && u.id !== backupUnitId) return u;
        if (isClosing) {
          return {
            ...u,
            status: 'Available',
            activeIncidentId: null,
            lastGpsPing: nowIso,
          };
        }
        const unitNextStatus: UnitStatus =
          nextStatus === 'Dispatched' ||
          nextStatus === 'En Route' ||
          nextStatus === 'On Scene' ||
          nextStatus === 'Transporting' ||
          nextStatus === 'At Facility'
            ? nextStatus
            : u.status;

        return {
          ...u,
          status: unitNextStatus,
          lastGpsPing: nowIso,
        };
      })
    );
  };

  const handleEscalateIncident = (incidentId: string, reason: string) => {
    const nowIso = new Date().toISOString();
    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        return {
          ...inc,
          escalated: true,
          updatedAt: nowIso,
          triage: { ...inc.triage, priority: 'P1' },
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              'ESCALATED',
              'Changed urgency to High (Immediate).',
              reason
            ),
          ],
        };
      })
    );
  };

  const handleCancelIncident = (incidentId: string, reason: string) => {
    const target = incidents.find((i) => i.id === incidentId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const releasedPrimary = target.assignedUnitId;
    const releasedBackup = target.backupUnitId;

    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        return {
          ...inc,
          status: 'Cancelled',
          assignedUnitId: null,
          backupUnitId: null,
          updatedAt: nowIso,
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              'CANCELLED',
              `Call cancelled${releasedPrimary ? ' and ambulance released' : ''}.`,
              reason
            ),
          ],
        };
      })
    );

    if (releasedPrimary || releasedBackup) {
      setUnits((prev) =>
        prev.map((u) =>
          u.id === releasedPrimary || u.id === releasedBackup
            ? {
                ...u,
                status: 'Available',
                activeIncidentId: null,
                lastGpsPing: nowIso,
              }
            : u
        )
      );
    }
  };

  const handleSetFacility = (incidentId: string, facilityId: string) => {
    const fac = facilities.find((f) => f.id === facilityId);
    const nowIso = new Date().toISOString();
    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        return {
          ...inc,
          destinationFacilityId: facilityId || null,
          preArrivalAlert: null,
          updatedAt: nowIso,
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              'FACILITY_ASSIGNED',
              fac ? `Destination hospital set to ${fac.name}.` : 'Destination hospital cleared.'
            ),
          ],
        };
      })
    );
  };

  const handleSendHospitalPreAlert = (
    incidentId: string,
    teamType: PreArrivalNotification['teamType']
  ) => {
    const target = incidents.find((i) => i.id === incidentId);
    if (!target || !target.destinationFacilityId) return;
    const fac = facilities.find((f) => f.id === target.destinationFacilityId);
    const nowIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              updatedAt: nowIso,
              preArrivalAlert: {
                facilityId: target.destinationFacilityId!,
                teamType,
                sentAt: nowIso,
                acknowledged: true,
              },
              auditTrail: [
                ...inc.auditTrail,
                makeAuditEntry(
                  actorLabel,
                  'HOSPITAL_PREALERT',
                  `Notified ${fac?.name ?? 'hospital'} (${teamType}).`
                ),
              ],
            }
          : inc
      )
    );

    setFacilities((prev) =>
      prev.map((f) =>
        f.id === target.destinationFacilityId && f.availableEdBays > 0
          ? { ...f, availableEdBays: f.availableEdBays - 1 }
          : f
      )
    );
  };

  const handleSendMdtMessage = (
    incidentId: string,
    text: string,
    direction: 'outbound' | 'inbound'
  ) => {
    const target = incidents.find((i) => i.id === incidentId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const unit = target.assignedUnitId
      ? units.find((u) => u.id === target.assignedUnitId)
      : null;

    const sender =
      direction === 'outbound'
        ? actorLabel
        : unit
        ? `${unit.callsign} (${unit.crew.leadParamedic})`
        : 'Ambulance Crew';

    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              updatedAt: nowIso,
              mdtMessages: [
                ...inc.mdtMessages,
                {
                  id: `mdt-${Date.now()}`,
                  timestamp: nowIso,
                  sender,
                  direction,
                  text,
                },
              ],
              auditTrail: [
                ...inc.auditTrail,
                makeAuditEntry(
                  actorLabel,
                  direction === 'outbound' ? 'MDT_DISPATCH' : 'MDT_CREW_REPORT',
                  `${sender}: "${text}"`
                ),
              ],
            }
          : inc
      )
    );
  };

  const handleUpdateTriage = (
    incidentId: string,
    triage: TriageRecord,
    callerPhone: string,
    landmark: string,
    overrideReason?: string,
    coords?: Coordinates | null
  ) => {
    const nowIso = new Date().toISOString();
    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.id !== incidentId) return inc;
        return {
          ...inc,
          updatedAt: nowIso,
          caller: { ...inc.caller, phone: callerPhone },
          location: {
            ...inc.location,
            landmark,
            ...(coords !== undefined ? { coords } : {}),
          },
          triage,
          auditTrail: [
            ...inc.auditTrail,
            makeAuditEntry(
              actorLabel,
              'TRIAGE_UPDATED',
              `Patient checks updated (${getPriorityShortLabel(triage.priority)} urgency).`,
              overrideReason
            ),
          ],
        };
      })
    );
  };

  const handleAddProtocol = (payload: Omit<TriageProtocol, 'id'>) => {
    setProtocols((prev) => [
      ...prev,
      {
        ...payload,
        id: `prot-${Date.now()}`,
      },
    ]);
  };

  const handleDeleteProtocol = (protocolId: string) => {
    setProtocols((prev) => prev.filter((p) => p.id !== protocolId));
  };

  const handleAddUnit = (payload: {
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
  }) => {
    const nowIso = new Date().toISOString();
    const newUnit: AmbulanceUnit = {
      id: `unit-${Date.now()}`,
      callsign: payload.callsign,
      type: payload.type,
      status: 'Available',
      homeStation: payload.homeStation,
      sector: payload.sector,
      coords: payload.coords,
      speedKmh: 0,
      headingDeg: 0,
      lastGpsPing: nowIso,
      equipmentReady: true,
      equipment: {
        defibReady: true,
        ventilatorReady: payload.type === 'MICU',
        narcoticsSeal: payload.type !== 'BLS',
        oxygenPct: payload.oxygenPct,
        fuelPct: payload.fuelPct,
        lastChecked: nowIso,
      },
      crew: {
        leadParamedic: payload.leadParamedic,
        leadCert: payload.leadCert,
        driverEmt: payload.driverEmt,
        driverCert: payload.driverCert,
        shiftWindow: payload.shiftWindow,
        hoursOnShift: 0,
      },
      activeIncidentId: null,
    };
    setUnits((prev) => [...prev, newUnit]);
  };

  const handleDeleteUnit = (unitId: string) => {
    setUnits((prev) => prev.filter((u) => u.id !== unitId || u.activeIncidentId !== null));
  };

  const handleUpdateUnitCrew = (
    unitId: string,
    leadParamedic: string,
    driverEmt: string,
    shiftWindow: string
  ) => {
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              crew: { ...u.crew, leadParamedic, driverEmt, shiftWindow },
            }
          : u
      )
    );
  };

  const handleUpdateUnitGps = (unitId: string, coords: Coordinates, sector?: string) => {
    const nowIso = new Date().toISOString();
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              coords,
              sector: sector ?? u.sector,
              lastGpsPing: nowIso,
            }
          : u
      )
    );
  };

  const handleStationUnitAtFacility = (unitId: string, facilityId: string) => {
    const facility = facilities.find((f) => f.id === facilityId);
    if (!facility) return;
    const nowIso = new Date().toISOString();
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              homeStation: facility.name,
              sector: facility.sector || u.sector,
              coords: facility.coords ? { ...facility.coords } : u.coords,
              lastGpsPing: nowIso,
            }
          : u
      )
    );
  };

  const handleVerifyEquipment = (unitId: string) => {
    const nowIso = new Date().toISOString();
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              equipmentReady: true,
              equipment: {
                ...u.equipment,
                defibReady: true,
                lastChecked: nowIso,
              },
            }
          : u
      )
    );
  };

  const handleToggleUnitReadiness = (unitId: string) => {
    const nowIso = new Date().toISOString();
    setUnits((prev) =>
      prev.map((u) => {
        if (u.id !== unitId || u.activeIncidentId !== null) return u;
        const becomingReady = u.status === 'Out of Service';
        return {
          ...u,
          status: becomingReady ? 'Available' : 'Out of Service',
          equipmentReady: becomingReady,
          lastGpsPing: nowIso,
        };
      })
    );
  };

  const handleAddFacility = (payload: {
    name: string;
    shortName: string;
    specialty: string;
    sector: string;
    totalEdBays: number;
    availableEdBays: number;
    readiness: FacilityReadiness;
    coords: Coordinates | null;
  }) => {
    const newFac: HealthFacility = {
      id: `fac-${Date.now()}`,
      ...payload,
    };
    setFacilities((prev) => [...prev, newFac]);
  };

  const handleDeleteFacility = (facilityId: string) => {
    setFacilities((prev) => prev.filter((f) => f.id !== facilityId));
  };

  const handleUpdateFacilityReadiness = (
    facilityId: string,
    readiness: FacilityReadiness
  ) => {
    setFacilities((prev) =>
      prev.map((f) => (f.id === facilityId ? { ...f, readiness } : f))
    );
  };

  const handleAdjustFacilityBays = (facilityId: string, delta: number) => {
    setFacilities((prev) =>
      prev.map((f) => {
        if (f.id !== facilityId) return f;
        const nextBays = Math.max(0, Math.min(f.totalEdBays, f.availableEdBays + delta));
        return { ...f, availableEdBays: nextBays };
      })
    );
  };

  const handleExportAuditJson = () => {
    const rows = incidents.flatMap((inc) =>
      inc.auditTrail.map((entry) => ({
        callNumber: inc.caseNumber,
        urgency: getPriorityShortLabel(inc.triage.priority),
        status: getStatusLabel(inc.status),
        timestamp: entry.timestamp,
        updatedBy: entry.actor,
        activity: entry.action,
        details: entry.details,
        reason: entry.reason ?? '',
      }))
    );
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dispatch-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAuditCsv = () => {
    const headers = [
      'CallNumber',
      'Urgency',
      'Status',
      'Time',
      'UpdatedBy',
      'Activity',
      'Details',
      'Reason',
    ];
    const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const rows = incidents.flatMap((inc) =>
      inc.auditTrail.map((entry) =>
        [
          inc.caseNumber,
          getPriorityShortLabel(inc.triage.priority),
          getStatusLabel(inc.status),
          entry.timestamp,
          entry.actor,
          entry.action,
          entry.details,
          entry.reason ?? '',
        ]
          .map(escape)
          .join(',')
      )
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dispatch-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyPatientLink = () => {
    const url = `${window.location.origin}/patient`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    });
  };

  if (appMode === 'patient') {
    return (
      <MotionConfig reducedMotion="user">
        <PatientPortal
          isDark={isDark}
          onToggleDark={() => setIsDark((d) => !d)}
          onOpenDispatcher={() => switchMode('dispatcher')}
        />
      </MotionConfig>
    );
  }

  const tabTitles: Record<WorkspaceTab, string> = {
    dispatch: 'Active Calls',
    intake: 'New Emergency Call',
    triage: 'Urgency & Checks',
    fleet: 'Ambulances & Hospitals',
    analytics: 'Reports & History',
  };

  const tabDescriptions: Record<WorkspaceTab, string> = {
    dispatch: 'Live emergency queue, unit assignment, and incident command.',
    intake: 'Capture the essentials and open a new emergency call.',
    triage: 'Assess urgency with protocol guidance and clinical checks.',
    fleet: 'Ambulance readiness, crew status, and hospital capacity.',
    analytics: 'Response performance, outcomes, and audit history.',
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-canvas flex min-h-screen flex-col text-slate-900 dark:text-slate-100 lg:flex-row">
        {/* Sidebar */}
        <aside className="sidebar-shell flex flex-col border-b border-white/10 text-slate-100 lg:sticky lg:top-0 lg:h-screen lg:w-[272px] lg:shrink-0 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between px-4 pb-4 pt-4 sm:px-5 lg:px-6 lg:pb-5 lg:pt-6">
            <button
              type="button"
              onClick={() => setActiveTab('dispatch')}
              className="rounded-xl text-left cursor-pointer"
              aria-label="FastMed home"
            >
              <BrandMark onDark />
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle dark mode"
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10 hover:text-white lg:hidden cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <div className="eyebrow hidden px-6 pb-2 pt-1 text-white/30 lg:block">Operations</div>

          <nav className="flex gap-1.5 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:px-4 lg:pb-0">
            {(
              [
                {
                  key: 'dispatch',
                  label: 'Active Calls',
                  icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
                  badge: activeIncidentCount,
                  badgeTone: 'neutral',
                },
                {
                  key: 'intake',
                  label: 'New Call',
                  icon: <FilePlus2 className="h-4 w-4 shrink-0" />,
                  badge: null,
                  badgeTone: 'neutral',
                },
                {
                  key: 'triage',
                  label: 'Urgency & Checks',
                  icon: <Activity className="h-4 w-4 shrink-0" />,
                  badge: flaggedTriageCount > 0 ? flaggedTriageCount : null,
                  badgeTone: 'amber',
                },
                {
                  key: 'fleet',
                  label: 'Ambulances & Hospitals',
                  icon: <Truck className="h-4 w-4 shrink-0" />,
                  badge: availableUnitCount,
                  badgeTone: 'emerald',
                },
                {
                  key: 'analytics',
                  label: 'Reports & History',
                  icon: <BarChart3 className="h-4 w-4 shrink-0" />,
                  badge: null,
                  badgeTone: 'neutral',
                },
              ] as const
            ).map((item) => {
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`group relative flex shrink-0 items-center justify-between gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-semibold transition-colors cursor-pointer lg:px-3 lg:py-2.5 ${
                    isActive
                      ? 'text-white'
                      : 'text-slate-400 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {isActive && (
                    <>
                      <motion.span
                        layoutId="dispatcherActiveNav"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-xl bg-white/[0.08] ring-1 ring-white/10"
                      />
                      <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-400" />
                    </>
                  )}
                  <span className="relative z-10 inline-flex items-center gap-2.5">
                    <span
                      className={`grid h-8 w-8 place-items-center rounded-lg border transition-colors ${
                        isActive
                          ? 'border-brand-400/30 bg-brand-400/15 text-brand-300'
                          : 'border-white/[0.06] bg-white/[0.04] text-slate-400 group-hover:text-white'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== null && (
                    <span
                      className={`relative z-10 rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                        isActive
                          ? item.badgeTone === 'amber'
                            ? 'bg-amber-400/15 text-amber-300'
                            : 'bg-white/10 text-slate-200'
                          : item.badgeTone === 'amber'
                            ? 'bg-amber-400/10 text-amber-300'
                            : item.badgeTone === 'emerald'
                              ? 'bg-emerald-400/10 text-emerald-300'
                              : 'bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-auto hidden flex-col gap-3 px-4 pb-5 pt-6 lg:flex">
            <div className="hidden rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 [@media(min-height:980px)]:block">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">
                  Shift snapshot
                </span>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-emerald-300/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Live
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2 py-1.5">
                  <div className="font-mono text-base font-semibold leading-none text-white tabular-nums">
                    {activeIncidentCount}
                  </div>
                  <div className="mt-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white/35">
                    Open
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2 py-1.5">
                  <div className="font-mono text-base font-semibold leading-none text-red-300 tabular-nums">
                    {highUrgencyCount}
                  </div>
                  <div className="mt-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white/35">
                    P1
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2 py-1.5">
                  <div className="font-mono text-base font-semibold leading-none text-emerald-300 tabular-nums">
                    {availableUnitCount}
                  </div>
                  <div className="mt-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white/35">
                    Ready
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                  <span className="live-dot" />
                  System online
                </span>
                <span className="rounded-md bg-emerald-400/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  24/7
                </span>
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <span className="font-display text-[26px] font-bold leading-none tracking-tight text-white tabular-nums">
                  {new Date(nowMs).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                  })}
                </span>
                <span className="pb-0.5 text-[11px] text-white/40">
                  {new Date(nowMs).toLocaleDateString([], {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.07] to-transparent p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-400/15 text-brand-300">
                  <ExternalLink className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-white">Patient request app</div>
                  <p className="mt-0.5 text-[11px] leading-snug text-white/45">
                    Share a public SOS link with callers.
                  </p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => switchMode('patient')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-ink-900 hover:bg-brand-50 cursor-pointer"
                >
                  Open app
                </button>
                <button
                  type="button"
                  onClick={handleCopyPatientLink}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-white/80 hover:bg-white/10 cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="h-3 w-3 text-emerald-300" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedLink ? 'Copied' : 'Copy link'}
                </button>
              </div>
            </div>

            <details className="group rounded-2xl border border-white/10 bg-white/[0.04]">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 p-3 [&::-webkit-details-marker]:hidden">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-400/30 to-brand-700/30 font-display text-[12px] font-bold text-brand-200 ring-1 ring-white/10">
                  {getInitials(operatorName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold text-white">
                    {operatorName.trim() || 'Set dispatcher name'}
                  </span>
                  <span className="block text-[11px] text-white/40">Dispatcher on duty</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-white/35 transition-transform group-open:rotate-180" />
              </summary>

              <div className="space-y-2.5 border-t border-white/10 px-3.5 pb-3.5 pt-3">
                <div>
                  <label
                    htmlFor="operator-name-input"
                    className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40"
                  >
                    Your name
                  </label>
                  <input
                    id="operator-name-input"
                    type="text"
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    placeholder="Enter your name..."
                    className="w-full rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white placeholder:text-white/30 focus:border-brand-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dispatch-phone-input"
                    className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40"
                  >
                    Dispatch phone
                  </label>
                  <input
                    id="dispatch-phone-input"
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    placeholder="e.g. 911 or desk #"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white placeholder:text-white/30 focus:border-brand-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dispatch-sms-input"
                    className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40"
                  >
                    Dispatch SMS
                  </label>
                  <input
                    id="dispatch-sms-input"
                    type="tel"
                    value={emergencySms}
                    onChange={(e) => setEmergencySms(e.target.value)}
                    placeholder="SMS # for no-Wi-Fi text"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white placeholder:text-white/30 focus:border-brand-400"
                  />
                </div>
              </div>
            </details>

            <div className="flex items-center justify-between px-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/20">
              <span>FastMed Console</span>
              <span>v2.0</span>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-white/[0.06] dark:bg-slate-950/75">
            <div className="mx-auto flex min-h-[76px] max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-7">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand-700 dark:text-brand-400">
                  <span className="live-dot" />
                  <span>Live operations</span>
                  <span className="text-slate-300 dark:text-slate-700">/</span>
                  <span className="font-mono text-[11px] font-medium normal-case tracking-normal text-slate-500 tabular-nums dark:text-slate-400">
                    {new Date(nowMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </span>
                </div>
                <h1 className="mt-0.5 truncate text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {tabTitles[activeTab]}
                </h1>
                <p className="hidden truncate text-[12px] text-slate-500 dark:text-slate-400 sm:block">
                  {tabDescriptions[activeTab]}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {activeTab === 'dispatch' && (
                  <div className="relative hidden md:block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search call #, address, caller..."
                      className="w-44 rounded-xl border border-slate-200/80 bg-white/80 py-2 pl-9 pr-3 text-[12px] text-slate-700 shadow-xs transition-all placeholder:text-slate-400 focus:w-64 focus:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:focus:bg-white/[0.07] xl:w-60"
                    />
                  </div>
                )}

                <PWAInstallButton />

                <button
                  type="button"
                  onClick={() => setIsDark((d) => !d)}
                  aria-label="Toggle dark mode"
                  className="hidden h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-500 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-brand-500/40 dark:hover:text-brand-300 lg:inline-flex cursor-pointer"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('patient')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[12px] font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-brand-500/40 dark:hover:text-brand-300 lg:hidden cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Patient app
                </button>

                {activeTab !== 'intake' ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('intake')}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-brand-700 to-brand-600 px-4 py-2.5 text-[12px] font-semibold text-white shadow-lg shadow-brand-900/20 transition-all hover:from-brand-600 hover:to-brand-500 hover:shadow-brand-900/30 cursor-pointer"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    <span>New Call</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('dispatch')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-[12px] font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-brand-500/40 dark:hover:text-brand-300 cursor-pointer"
                  >
                    <ClipboardList className="h-4 w-4" />
                    <span>Back to Active Calls</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 space-y-5 px-4 py-5 sm:px-7 sm:py-7">
          {loadError && (
            <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
              <span className="font-medium">{loadError}</span>
            </div>
          )}
          {askDispatcherLocation && !deviceCoords && !geoError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-100">
              <span className="inline-flex items-center gap-2.5">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                </span>
                <span>Turn on location to pinpoint calls and ambulances quickly from this device.</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRequestDeviceLocation()}
                  className="rounded-lg bg-sky-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-sky-600 cursor-pointer"
                >
                  Turn on location
                </button>
                <button
                  type="button"
                  onClick={() => setAskDispatcherLocation(false)}
                  className="px-2 py-1.5 text-[12px] opacity-70 hover:opacity-100 cursor-pointer"
                >
                  Not now
                </button>
              </div>
            </div>
          )}
          {geoError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="font-medium">Location notice: {geoError}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleRequestDeviceLocation()}
                  className="font-semibold underline underline-offset-2 cursor-pointer"
                >
                  Try again
                </button>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  Open in full tab
                </a>
                <button
                  type="button"
                  onClick={() => setGeoError('')}
                  className="opacity-70 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {!loaded ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80">
              <div className="flex items-center gap-3">
                <span className="h-8 w-8 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
                <div className="space-y-2">
                  <span className="block h-3 w-40 animate-pulse rounded-full bg-slate-100 dark:bg-white/[0.06]" />
                  <span className="block h-3 w-64 animate-pulse rounded-full bg-slate-100 dark:bg-white/[0.04]" />
                </div>
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {activeTab === 'dispatch' && (
                  <DispatchBoard
                    incidents={incidents}
                    units={units}
                    facilities={facilities}
                    protocols={protocols}
                    nowMs={nowMs}
                    searchQuery={searchQuery}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={setSelectedIncidentId}
                    onAssignUnit={handleAssignUnit}
                    onAssignBackupUnit={handleAssignBackupUnit}
                    onAutoAssignNearest={handleAutoAssignNearest}
                    onAdvanceStatus={handleAdvanceStatus}
                    onEscalateIncident={handleEscalateIncident}
                    onCancelIncident={handleCancelIncident}
                    onSetFacility={handleSetFacility}
                    onSendHospitalPreAlert={handleSendHospitalPreAlert}
                    onSendMdtMessage={handleSendMdtMessage}
                    onOpenTriageForIncident={(id) => {
                      setSelectedIncidentId(id);
                      setActiveTab('triage');
                    }}
                    onOpenIntake={() => setActiveTab('intake')}
                    onOpenFleet={() => setActiveTab('fleet')}
                    deviceCoords={deviceCoords}
                    onRequestDeviceLocation={() => handleRequestDeviceLocation()}
                  />
                )}

                {activeTab === 'intake' && (
                  <EmergencyIntake
                    incidents={incidents}
                    units={units}
                    facilities={facilities}
                    protocols={protocols}
                    deviceCoords={deviceCoords}
                    onRequestDeviceLocation={handleRequestDeviceLocation}
                    onCreateIncident={handleCreateIncident}
                  />
                )}

                {activeTab === 'triage' && (
                  <TriageSupport
                    incidents={incidents}
                    protocols={protocols}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={setSelectedIncidentId}
                    onUpdateTriage={handleUpdateTriage}
                    onAddProtocol={handleAddProtocol}
                    onDeleteProtocol={handleDeleteProtocol}
                    onRequestDeviceLocation={handleRequestDeviceLocation}
                  />
                )}

                {activeTab === 'fleet' && (
                  <FleetManagement
                    incidents={incidents}
                    units={units}
                    facilities={facilities}
                    deviceCoords={deviceCoords}
                    onRequestDeviceLocation={handleRequestDeviceLocation}
                    onAddUnit={handleAddUnit}
                    onDeleteUnit={handleDeleteUnit}
                    onUpdateUnitCrew={handleUpdateUnitCrew}
                    onUpdateUnitGps={handleUpdateUnitGps}
                    onStationUnitAtFacility={handleStationUnitAtFacility}
                    onToggleUnitReadiness={handleToggleUnitReadiness}
                    onVerifyEquipment={handleVerifyEquipment}
                    onAddFacility={handleAddFacility}
                    onDeleteFacility={handleDeleteFacility}
                    onUpdateFacilityReadiness={handleUpdateFacilityReadiness}
                    onAdjustFacilityBays={handleAdjustFacilityBays}
                  />
                )}

                {activeTab === 'analytics' && (
                  <AnalyticsView
                    incidents={incidents}
                    units={units}
                    facilities={facilities}
                    protocols={protocols}
                    nowMs={nowMs}
                    onExportAuditJson={handleExportAuditJson}
                    onExportAuditCsv={handleExportAuditCsv}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>
      </div>
    </MotionConfig>
  );
}
