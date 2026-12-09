import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  Activity,
  BarChart3,
  Check,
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

const THEME_KEY = 'eads_theme_mode';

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

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-60 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              Ambulance Dispatch
            </span>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle dark mode"
              className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {(
              [
                {
                  key: 'dispatch',
                  label: 'Active Calls',
                  icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
                  badge: activeIncidentCount,
                  badgeTone: 'neutral',
                },
                {
                  key: 'intake',
                  label: 'New Call',
                  icon: <FilePlus2 className="w-4 h-4 shrink-0" />,
                  badge: null,
                  badgeTone: 'neutral',
                },
                {
                  key: 'triage',
                  label: 'Urgency & Checks',
                  icon: <Activity className="w-4 h-4 shrink-0" />,
                  badge: flaggedTriageCount > 0 ? flaggedTriageCount : null,
                  badgeTone: 'amber',
                },
                {
                  key: 'fleet',
                  label: 'Ambulances & Hospitals',
                  icon: <Truck className="w-4 h-4 shrink-0" />,
                  badge: availableUnitCount,
                  badgeTone: 'emerald',
                },
                {
                  key: 'analytics',
                  label: 'Reports & History',
                  icon: <BarChart3 className="w-4 h-4 shrink-0" />,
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
                  className={`relative flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-white dark:text-slate-900'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="dispatcherActiveNav"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-slate-900 dark:bg-slate-100"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== null && (
                    <span
                      className={`relative z-10 font-mono text-[11px] tabular-nums ${
                        isActive
                          ? item.badgeTone === 'amber'
                            ? 'text-amber-300 dark:text-amber-700'
                            : 'text-slate-300 dark:text-slate-600'
                          : item.badgeTone === 'amber'
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : item.badgeTone === 'emerald'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Patient App Link + Dispatcher Name */}
        <div className="hidden lg:block p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
              Patient Request App
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Let patients register requests &amp; share GPS from <span className="font-mono">/patient</span>.
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => switchMode('patient')}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                Open
              </button>
              <button
                type="button"
                onClick={handleCopyPatientLink}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                {copiedLink ? 'Copied' : 'Link'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="operator-name-input"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Your Name
              </label>
              <input
                id="operator-name-input"
                type="text"
                value={operatorName}
                onChange={(e) => setOperatorName(e.target.value)}
                placeholder="Enter your name..."
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="dispatch-phone-input"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Dispatch Phone #
              </label>
              <input
                id="dispatch-phone-input"
                type="tel"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                placeholder="e.g. 911 or local desk #"
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="dispatch-sms-input"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Dispatch SMS #
              </label>
              <input
                id="dispatch-sms-input"
                type="tel"
                value={emergencySms}
                onChange={(e) => setEmergencySms(e.target.value)}
                placeholder="SMS # for no-Wi-Fi text"
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>Current Time</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
              {new Date(nowMs).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              })}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            {tabTitles[activeTab]}
          </h1>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeTab === 'dispatch' && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search call #, address, caller..."
                  className="w-40 sm:w-60 pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-slate-900 dark:focus:border-slate-400"
                />
              </div>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => switchMode('patient')}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Patient App
            </button>

            {activeTab !== 'intake' ? (
              <button
                type="button"
                onClick={() => setActiveTab('intake')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>New Call</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('dispatch')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Back to Active Calls</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1440px] w-full mx-auto space-y-4">
          {loadError && (
            <div className="px-4 py-2.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-md">
              {loadError}
            </div>
          )}
          {askDispatcherLocation && !deviceCoords && !geoError && (
            <div className="px-4 py-2.5 text-xs text-blue-950 dark:text-blue-100 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-md flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                <span>Turn on location to pinpoint calls and ambulances quickly from this device.</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRequestDeviceLocation()}
                  className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                >
                  Turn On Location
                </button>
                <button
                  type="button"
                  onClick={() => setAskDispatcherLocation(false)}
                  className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Not now
                </button>
              </div>
            </div>
          )}
          {geoError && (
            <div className="px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md flex flex-wrap items-center justify-between gap-2">
              <span>Location notice: {geoError}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleRequestDeviceLocation()}
                  className="font-semibold underline cursor-pointer"
                >
                  Try Again
                </button>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Open in Full Tab
                </a>
                <button
                  type="button"
                  onClick={() => setGeoError('')}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {!loaded ? (
            <div className="p-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg text-xs text-slate-500 dark:text-slate-400">
              Loading...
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
