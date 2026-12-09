import type {
  AmbulanceUnit,
  BleedingStatus,
  BreathingStatus,
  ConsciousnessLevel,
  Coordinates,
  FacilityReadiness,
  HealthFacility,
  Incident,
  IncidentStatus,
  PriorityLevel,
  TriageProtocol,
  UnitStatus,
  UnitType,
} from '../types/eads.ts';

export function formatGpsCoords(coords: Coordinates | null): string {
  if (!coords) return 'No GPS pin';
  return `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
}

export function calculateDistanceKm(
  a: Coordinates | null,
  b: Coordinates | null
): number | null {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 10) / 10;
}

export function estimateEtaMinutes(
  distanceKm: number | null,
  priority: PriorityLevel
): number | null {
  if (distanceKm === null) return null;
  const avgSpeedKmh = priority === 'P1' ? 54 : priority === 'P2' ? 44 : 36;
  const minutes = Math.ceil((distanceKm / avgSpeedKmh) * 60);
  return Math.max(1, minutes);
}

export function getUnitSuitability(
  unit: AmbulanceUnit,
  priority: PriorityLevel,
  recommendedType?: UnitType
): { label: 'Best Match' | 'Good Match' | 'Backup'; rank: number } {
  if (recommendedType && unit.type === recommendedType) {
    return { label: 'Best Match', rank: 0 };
  }
  if (priority === 'P1') {
    if (unit.type === 'MICU' || unit.type === 'ALS') {
      return { label: 'Best Match', rank: 0 };
    }
    return { label: 'Backup', rank: 2 };
  }
  if (priority === 'P2') {
    if (unit.type === 'ALS') return { label: 'Best Match', rank: 0 };
    return { label: 'Good Match', rank: 1 };
  }
  if (unit.type === 'BLS') return { label: 'Best Match', rank: 0 };
  return { label: 'Good Match', rank: 1 };
}

export function recommendProtocolFromIndicators(
  consciousness: ConsciousnessLevel,
  breathing: BreathingStatus,
  bleeding: BleedingStatus,
  protocols: TriageProtocol[]
): { protocol: TriageProtocol | null; suggestedPriority: PriorityLevel; reason: string } | null {
  if (consciousness === 'Unresponsive' || breathing === 'Absent') {
    const match =
      protocols.find((p) => p.category === 'Cardiac') ??
      protocols.find((p) => p.defaultPriority === 'P1') ??
      null;
    return {
      protocol: match,
      suggestedPriority: 'P1',
      reason: 'Person is unresponsive or not breathing — High urgency recommended.',
    };
  }
  if (bleeding === 'Severe') {
    const match =
      protocols.find((p) => p.category === 'Trauma') ??
      protocols.find((p) => p.defaultPriority === 'P1') ??
      null;
    return {
      protocol: match,
      suggestedPriority: 'P1',
      reason: 'Heavy bleeding reported — High urgency recommended.',
    };
  }
  if (breathing === 'Labored') {
    const match =
      protocols.find((p) => p.category === 'Respiratory') ??
      protocols.find((p) => p.defaultPriority === 'P1') ??
      null;
    return {
      protocol: match,
      suggestedPriority: 'P1',
      reason: 'Trouble breathing reported — High urgency recommended.',
    };
  }
  return null;
}

export function getMissingDataFlags(incident: Incident): string[] {
  const flags: string[] = [];

  if (!incident.caller.phone.trim()) {
    flags.push('Phone number missing');
  }
  if (incident.triage.consciousness === 'Unknown') {
    flags.push('Awake / alert status not checked');
  }
  if (incident.triage.breathing === 'Unknown') {
    flags.push('Breathing not checked');
  }
  if (incident.triage.bleeding === 'Unknown') {
    flags.push('Bleeding not checked');
  }
  if (!incident.triage.patientAge.trim()) {
    flags.push('Patient age not added');
  }
  if (
    (incident.status === 'On Scene' || incident.status === 'Transporting') &&
    !incident.destinationFacilityId
  ) {
    flags.push('Hospital destination not selected');
  }

  return flags;
}

export function getCompletenessScore(incident: Incident): number {
  const totalChecks = 6;
  const missing = getMissingDataFlags(incident).length;
  return Math.max(0, Math.round(((totalChecks - missing) / totalChecks) * 100));
}

export function getSlaTargetMinutes(
  incident: Incident,
  protocols: TriageProtocol[]
): number {
  const prot = protocols.find((p) => p.id === incident.triage.protocolId);
  if (prot) return prot.targetResponseMin;
  return incident.triage.priority === 'P1' ? 8 : incident.triage.priority === 'P2' ? 15 : 25;
}

export function getSlaStatus(
  incident: Incident,
  nowMs: number,
  protocols: TriageProtocol[]
): { label: 'On Target' | 'At Risk' | 'Breached'; ratio: number; elapsedMin: number; targetMin: number } {
  const targetMin = getSlaTargetMinutes(incident, protocols);
  const endMs =
    incident.status === 'Closed' || incident.status === 'Cancelled'
      ? new Date(incident.updatedAt).getTime()
      : nowMs;
  const elapsedMin = Math.max(0, (endMs - new Date(incident.createdAt).getTime()) / 60_000);
  const ratio = Math.min(1, elapsedMin / targetMin);

  if (
    incident.status === 'On Scene' ||
    incident.status === 'Transporting' ||
    incident.status === 'At Facility' ||
    incident.status === 'Closed'
  ) {
    return { label: 'On Target', ratio, elapsedMin, targetMin };
  }

  if (elapsedMin >= targetMin) {
    return { label: 'Breached', ratio: 1, elapsedMin, targetMin };
  }
  if (elapsedMin >= targetMin * 0.75) {
    return { label: 'At Risk', ratio, elapsedMin, targetMin };
  }
  return { label: 'On Target', ratio, elapsedMin, targetMin };
}

export function formatTimeClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatElapsed(createdAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAtIso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${String(remMins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export const INCIDENT_WORKFLOW_STEPS: IncidentStatus[] = [
  'New',
  'Dispatched',
  'En Route',
  'On Scene',
  'Transporting',
  'At Facility',
  'Closed',
];

export function getNextWorkflowStatus(current: IncidentStatus): IncidentStatus | null {
  const idx = INCIDENT_WORKFLOW_STEPS.indexOf(current);
  if (idx === -1 || idx >= INCIDENT_WORKFLOW_STEPS.length - 1) return null;
  return INCIDENT_WORKFLOW_STEPS[idx + 1];
}

export function getPriorityLabel(priority: PriorityLevel): string {
  switch (priority) {
    case 'P1':
      return 'High (Immediate)';
    case 'P2':
      return 'Medium (Urgent)';
    case 'P3':
      return 'Low (Routine)';
  }
}

export function getPriorityShortLabel(priority: PriorityLevel): string {
  switch (priority) {
    case 'P1':
      return 'High';
    case 'P2':
      return 'Medium';
    case 'P3':
      return 'Low';
  }
}

export function getStatusLabel(status: IncidentStatus): string {
  switch (status) {
    case 'New':
      return 'Waiting';
    case 'Dispatched':
      return 'Assigned';
    case 'En Route':
      return 'On the Way';
    case 'On Scene':
      return 'At Scene';
    case 'Transporting':
      return 'Going to Hospital';
    case 'At Facility':
      return 'At Hospital';
    case 'Closed':
      return 'Completed';
    case 'Cancelled':
      return 'Cancelled';
  }
}

export function getUnitStatusLabel(status: UnitStatus): string {
  switch (status) {
    case 'Available':
      return 'Ready';
    case 'Dispatched':
      return 'Assigned';
    case 'En Route':
      return 'On the Way';
    case 'On Scene':
      return 'At Scene';
    case 'Transporting':
      return 'Going to Hospital';
    case 'At Facility':
      return 'At Hospital';
    case 'Out of Service':
      return 'Off Duty';
  }
}

export function getUnitTypeLabel(type: UnitType): string {
  switch (type) {
    case 'ALS':
      return 'Advanced Care';
    case 'BLS':
      return 'Standard';
    case 'MICU':
      return 'Intensive Care';
  }
}

export function getFacilityReadinessLabel(readiness: FacilityReadiness): string {
  switch (readiness) {
    case 'Accepting':
      return 'Open';
    case 'Busy':
      return 'Busy';
    case 'Divert':
      return 'Full';
  }
}

export function getPriorityColorClass(priority: PriorityLevel): string {
  switch (priority) {
    case 'P1':
      return 'text-red-700 dark:text-red-400 font-semibold';
    case 'P2':
      return 'text-amber-700 dark:text-amber-400 font-semibold';
    case 'P3':
      return 'text-blue-700 dark:text-blue-400 font-medium';
  }
}

export function getPriorityDotClass(priority: PriorityLevel): string {
  switch (priority) {
    case 'P1':
      return 'bg-red-600 dark:bg-red-500';
    case 'P2':
      return 'bg-amber-600 dark:bg-amber-500';
    case 'P3':
      return 'bg-blue-600 dark:bg-blue-500';
  }
}

export function getStatusTextClass(status: IncidentStatus): string {
  switch (status) {
    case 'New':
      return 'text-red-700 dark:text-red-400 font-medium';
    case 'Dispatched':
    case 'En Route':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'On Scene':
    case 'Transporting':
      return 'text-blue-700 dark:text-blue-400 font-medium';
    case 'At Facility':
    case 'Closed':
      return 'text-emerald-700 dark:text-emerald-400 font-medium';
    case 'Cancelled':
      return 'text-slate-500 dark:text-slate-400 font-normal';
  }
}

export interface AutoDispatchAssignment {
  unit: AmbulanceUnit | null;
  facility: HealthFacility | null;
  unitDistanceKm: number | null;
  unitEtaMin: number | null;
  facilityDistanceKm: number | null;
  reason: string;
}

export function calculateNearestAmbulanceAndHospital(
  patientCoords: Coordinates | null,
  units: AmbulanceUnit[],
  facilities: HealthFacility[],
  priority: PriorityLevel = 'P1',
  recommendedUnitType?: UnitType
): AutoDispatchAssignment {
  if (!patientCoords) {
    const fallbackUnit = units.find((u) => u.status === 'Available') ?? null;
    const fallbackFac =
      facilities.find((f) => f.readiness === 'Accepting' && f.availableEdBays > 0) ??
      facilities.find((f) => f.readiness !== 'Divert') ??
      facilities[0] ??
      null;
    return {
      unit: fallbackUnit,
      facility: fallbackFac,
      unitDistanceKm: null,
      unitEtaMin: null,
      facilityDistanceKm: null,
      reason: 'No GPS pin provided; defaulted to available unit and hospital.',
    };
  }

  // 1. Calculate nearest available ambulance
  const availableUnits = units.filter((u) => u.status === 'Available' && u.coords !== null);
  let bestUnit: AmbulanceUnit | null = null;
  let bestUnitDist: number | null = null;
  let bestUnitEta: number | null = null;

  if (availableUnits.length > 0) {
    const scoredUnits = availableUnits
      .map((u) => {
        const dist = calculateDistanceKm(u.coords, patientCoords)!;
        const eta = estimateEtaMinutes(dist, priority)!;
        const suitability = getUnitSuitability(u, priority, recommendedUnitType);
        return { unit: u, dist, eta, rank: suitability.rank };
      })
      .sort((a, b) => {
        // If distance difference is small (<3km), suitability rank breaks tie; otherwise closest distance wins
        if (Math.abs(a.dist - b.dist) > 3) {
          return a.dist - b.dist;
        }
        if (a.rank !== b.rank) {
          return a.rank - b.rank;
        }
        return a.dist - b.dist;
      });

    bestUnit = scoredUnits[0].unit;
    bestUnitDist = scoredUnits[0].dist;
    bestUnitEta = scoredUnits[0].eta;
  }

  // 2. Calculate nearest receiving hospital
  const mappedFacilities = facilities.filter((f) => f.coords !== null);
  let bestFacility: HealthFacility | null = null;
  let bestFacilityDist: number | null = null;

  if (mappedFacilities.length > 0) {
    const scoredFacilities = mappedFacilities
      .map((f) => {
        const dist = calculateDistanceKm(f.coords, patientCoords)!;
        const divertPenalty = f.readiness === 'Divert' ? 1000 : 0;
        const fullPenalty = f.availableEdBays <= 0 ? 50 : 0;
        const busyPenalty = f.readiness === 'Busy' ? 10 : 0;
        const effectiveScore = dist + divertPenalty + fullPenalty + busyPenalty;
        return { facility: f, dist, effectiveScore };
      })
      .sort((a, b) => a.effectiveScore - b.effectiveScore);

    bestFacility = scoredFacilities[0].facility;
    bestFacilityDist = scoredFacilities[0].dist;
  }

  let reason = '';
  if (bestUnit && bestFacility) {
    reason = `Nearest available ambulance: ${bestUnit.callsign} (${bestUnitDist} km, ~${bestUnitEta}m ETA). Nearest hospital: ${bestFacility.name} (${bestFacilityDist} km).`;
  } else if (bestUnit) {
    reason = `Nearest available ambulance: ${bestUnit.callsign} (${bestUnitDist} km, ~${bestUnitEta}m ETA). No hospital with GPS found.`;
  } else if (bestFacility) {
    reason = `Nearest receiving hospital: ${bestFacility.name} (${bestFacilityDist} km). No available ambulance with GPS found.`;
  } else {
    reason = 'No ready ambulances or hospitals with GPS coordinates available.';
  }

  return {
    unit: bestUnit,
    facility: bestFacility,
    unitDistanceKm: bestUnitDist,
    unitEtaMin: bestUnitEta,
    facilityDistanceKm: bestFacilityDist,
    reason,
  };
}

