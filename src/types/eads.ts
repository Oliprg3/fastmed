export type PriorityLevel = 'P1' | 'P2' | 'P3';

export type IncidentStatus =
  | 'New'
  | 'Dispatched'
  | 'En Route'
  | 'On Scene'
  | 'Transporting'
  | 'At Facility'
  | 'Closed'
  | 'Cancelled';

export type UnitType = 'ALS' | 'BLS' | 'MICU';

export type UnitStatus =
  | 'Available'
  | 'Dispatched'
  | 'En Route'
  | 'On Scene'
  | 'Transporting'
  | 'At Facility'
  | 'Out of Service';

export type ConsciousnessLevel = 'Alert' | 'Verbal' | 'Pain' | 'Unresponsive' | 'Unknown';
export type BreathingStatus = 'Normal' | 'Labored' | 'Absent' | 'Unknown';
export type BleedingStatus = 'None' | 'Controlled' | 'Severe' | 'Unknown';
export type CallerRelation = 'Patient' | 'Bystander' | 'Family' | 'Law Enforcement' | 'Clinic Staff';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface CallerInfo {
  name: string;
  phone: string;
  relationship: CallerRelation;
}

export interface IncidentLocation {
  address: string;
  landmark: string;
  sector: string;
  coords: Coordinates | null;
}

export interface VitalsSnapshot {
  bp: string;
  hr: string;
  rr: string;
  spo2: string;
  painScore: string;
}

export interface SampleHistory {
  allergies: string;
  medications: string;
  pastHistory: string;
}

export interface SceneHazards {
  hazmat: boolean;
  combative: boolean;
  trafficObstruction: boolean;
  infectionControl: boolean;
}

export interface TriageRecord {
  protocolId: string;
  priority: PriorityLevel;
  consciousness: ConsciousnessLevel;
  breathing: BreathingStatus;
  bleeding: BleedingStatus;
  patientAge: string;
  clinicalNotes: string;
  protocolVerified: boolean;
  vitals: VitalsSnapshot;
  sample: SampleHistory;
  hazards: SceneHazards;
  preArrivalDone: string[];
}

export interface MdtMessage {
  id: string;
  timestamp: string;
  sender: string;
  direction: 'outbound' | 'inbound';
  text: string;
}

export interface PreArrivalNotification {
  facilityId: string;
  teamType: 'Trauma' | 'STEMI' | 'Stroke' | 'OB' | 'General ED';
  sentAt: string;
  acknowledged: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action:
    | 'INTAKE_CREATED'
    | 'TRIAGE_UPDATED'
    | 'UNIT_ASSIGNED'
    | 'UNIT_REASSIGNED'
    | 'BACKUP_ASSIGNED'
    | 'STATUS_UPDATED'
    | 'ESCALATED'
    | 'FACILITY_ASSIGNED'
    | 'HOSPITAL_PREALERT'
    | 'MDT_DISPATCH'
    | 'MDT_CREW_REPORT'
    | 'PATIENT_MESSAGE'
    | 'LOCATION_SHARED'
    | 'CALL_LOGGED'
    | 'CANCELLED'
    | 'CASE_CLOSED';
  details: string;
  reason?: string;
}

export interface Incident {
  id: string;
  caseNumber: string;
  source?: 'dispatcher' | 'patient';
  sosUrgent?: boolean;
  callSynced?: boolean;
  dialedNumber?: string;
  callStartedAt?: string;
  createdAt: string;
  updatedAt: string;
  status: IncidentStatus;
  chiefComplaint: string;
  caller: CallerInfo;
  location: IncidentLocation;
  triage: TriageRecord;
  assignedUnitId: string | null;
  backupUnitId: string | null;
  destinationFacilityId: string | null;
  preArrivalAlert: PreArrivalNotification | null;
  mdtMessages: MdtMessage[];
  escalated: boolean;
  auditTrail: AuditLogEntry[];
}

export interface AgencyPublicConfig {
  emergencyPhone: string;
  emergencySms: string;
}

export interface PatientTrackingView {
  id: string;
  caseNumber: string;
  sosUrgent?: boolean;
  callSynced?: boolean;
  dialedNumber?: string;
  callStartedAt?: string;
  createdAt: string;
  updatedAt: string;
  status: IncidentStatus;
  priority: PriorityLevel;
  chiefComplaint: string;
  callerName: string;
  callerPhone: string;
  address: string;
  landmark: string;
  coords: Coordinates | null;
  assignedUnit: {
    callsign: string;
    type: UnitType;
    status: UnitStatus;
    coords: Coordinates | null;
    leadParamedic: string;
    distanceKm: number | null;
    etaMinutes: number | null;
  } | null;
  destinationFacility: {
    name: string;
    sector: string;
  } | null;
  messages: MdtMessage[];
}

export interface CrewAssignment {
  leadParamedic: string;
  leadCert: string;
  driverEmt: string;
  driverCert: string;
  shiftWindow: string;
  hoursOnShift: number;
}

export interface UnitEquipment {
  defibReady: boolean;
  ventilatorReady: boolean;
  narcoticsSeal: boolean;
  oxygenPct: number;
  fuelPct: number;
  lastChecked: string;
}

export interface AmbulanceUnit {
  id: string;
  callsign: string;
  type: UnitType;
  status: UnitStatus;
  homeStation: string;
  sector: string;
  coords: Coordinates | null;
  speedKmh: number;
  headingDeg: number;
  lastGpsPing: string;
  equipmentReady: boolean;
  equipment: UnitEquipment;
  crew: CrewAssignment;
  activeIncidentId: string | null;
}

export type FacilityReadiness = 'Accepting' | 'Busy' | 'Divert';

export interface HealthFacility {
  id: string;
  name: string;
  shortName: string;
  specialty: string;
  readiness: FacilityReadiness;
  availableEdBays: number;
  totalEdBays: number;
  coords: Coordinates | null;
  sector: string;
}

export interface TriageProtocol {
  id: string;
  code: string;
  category: 'Cardiac' | 'Trauma' | 'Respiratory' | 'Neurological' | 'Obstetric' | 'Medical';
  title: string;
  defaultPriority: PriorityLevel;
  recommendedUnit: UnitType;
  targetResponseMin: number;
  criteria: string;
  requiredChecks: string[];
  preArrivalInstructions: string[];
}

export type WorkspaceTab = 'dispatch' | 'intake' | 'triage' | 'fleet' | 'analytics';
