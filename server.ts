import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AmbulanceUnit,
  Coordinates,
  HealthFacility,
  Incident,
  PatientTrackingView,
  PriorityLevel,
  TriageProtocol,
} from './src/types/eads.ts';
import { calculateNearestAmbulanceAndHospital } from './src/utils/dispatchUtils.ts';

interface EadsStore {
  version: number;
  operatorName: string;
  emergencyPhone: string;
  emergencySms: string;
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  protocols: TriageProtocol[];
  patientTokens: Record<string, string>;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'eads-store.json');

const EMPTY_STORE: EadsStore = {
  version: 1,
  operatorName: '',
  emergencyPhone: '',
  emergencySms: '',
  incidents: [],
  units: [],
  facilities: [],
  protocols: [],
  patientTokens: {},
};

function ensureStore(): EadsStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(EMPTY_STORE, null, 2), 'utf8');
    return { ...EMPTY_STORE, patientTokens: {} };
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<EadsStore>;
    return {
      version: typeof parsed.version === 'number' && parsed.version >= 1 ? parsed.version : 1,
      operatorName: typeof parsed.operatorName === 'string' ? parsed.operatorName : '',
      emergencyPhone: typeof parsed.emergencyPhone === 'string' ? parsed.emergencyPhone : '',
      emergencySms: typeof parsed.emergencySms === 'string' ? parsed.emergencySms : '',
      incidents: Array.isArray(parsed.incidents) ? parsed.incidents : [],
      units: Array.isArray(parsed.units) ? parsed.units : [],
      facilities: Array.isArray(parsed.facilities) ? parsed.facilities : [],
      protocols: Array.isArray(parsed.protocols) ? parsed.protocols : [],
      patientTokens:
        parsed.patientTokens && typeof parsed.patientTokens === 'object'
          ? parsed.patientTokens
          : {},
    };
  } catch {
    return { ...EMPTY_STORE, patientTokens: {} };
  }
}

function writeStore(next: EadsStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyToken(expectedHash: string | undefined, providedToken: string | undefined): boolean {
  if (!expectedHash || !providedToken) return false;
  const candidateHash = hashToken(providedToken);
  const a = Buffer.from(expectedHash, 'hex');
  const b = Buffer.from(candidateHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(req: express.Request): string | undefined {
  const auth = req.header('authorization');
  if (!auth) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : undefined;
}

function isValidCoords(val: unknown): val is Coordinates {
  if (!val || typeof val !== 'object') return false;
  const c = val as { lat?: unknown; lng?: unknown };
  return (
    typeof c.lat === 'number' &&
    typeof c.lng === 'number' &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lng) &&
    c.lat >= -90 &&
    c.lat <= 90 &&
    c.lng >= -180 &&
    c.lng <= 180
  );
}

function calcDistanceKm(a: Coordinates | null, b: Coordinates | null): number | null {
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

function estimateEtaMin(distanceKm: number | null, priority: PriorityLevel): number | null {
  if (distanceKm === null) return null;
  const avgSpeedKmh = priority === 'P1' ? 54 : priority === 'P2' ? 44 : 36;
  return Math.max(1, Math.ceil((distanceKm / avgSpeedKmh) * 60));
}

function sanitizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

function buildPublicDispatcherState(store: EadsStore) {
  return {
    version: store.version,
    operatorName: store.operatorName,
    emergencyPhone: store.emergencyPhone,
    emergencySms: store.emergencySms,
    incidents: store.incidents,
    units: store.units,
    facilities: store.facilities,
    protocols: store.protocols,
  };
}

function buildPatientTrackingView(incident: Incident, store: EadsStore): PatientTrackingView {
  const unit = incident.assignedUnitId
    ? store.units.find((u) => u.id === incident.assignedUnitId) ?? null
    : null;
  const facility = incident.destinationFacilityId
    ? store.facilities.find((f) => f.id === incident.destinationFacilityId) ?? null
    : null;

  const distanceKm = unit ? calcDistanceKm(unit.coords, incident.location.coords) : null;
  const etaMinutes = unit ? estimateEtaMin(distanceKm, incident.triage.priority) : null;

  return {
    id: incident.id,
    caseNumber: incident.caseNumber,
    sosUrgent: incident.sosUrgent,
    callSynced: incident.callSynced,
    dialedNumber: incident.dialedNumber,
    callStartedAt: incident.callStartedAt,
    createdAt: incident.createdAt,
    updatedAt: incident.updatedAt,
    status: incident.status,
    priority: incident.triage.priority,
    chiefComplaint: incident.chiefComplaint,
    callerName: incident.caller.name,
    callerPhone: incident.caller.phone,
    address: incident.location.address,
    landmark: incident.location.landmark,
    coords: incident.location.coords,
    assignedUnit: unit
      ? {
          callsign: unit.callsign,
          type: unit.type,
          status: unit.status,
          coords: unit.coords,
          leadParamedic: unit.crew.leadParamedic,
          distanceKm,
          etaMinutes,
        }
      : null,
    destinationFacility: facility
      ? {
          name: facility.name,
          sector: facility.sector,
        }
      : null,
    messages: incident.mdtMessages,
  };
}

// Connected SSE subscribers
const dispatcherClients = new Set<express.Response>();
const patientClients = new Map<string, Set<express.Response>>();

function broadcastUpdate(store: EadsStore, touchedIncidentIds?: string[]): void {
  const dispPayload = `event: state\ndata: ${JSON.stringify(buildPublicDispatcherState(store))}\n\n`;
  for (const res of dispatcherClients) {
    try {
      res.write(dispPayload);
    } catch {
      dispatcherClients.delete(res);
    }
  }

  for (const [incId, clients] of patientClients.entries()) {
    if (touchedIncidentIds && !touchedIncidentIds.includes(incId)) continue;
    const inc = store.incidents.find((i) => i.id === incId);
    if (!inc) continue;
    const payload = `event: update\ndata: ${JSON.stringify(buildPatientTrackingView(inc, store))}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Dispatcher real-time SSE stream
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const store = ensureStore();
    res.write(`event: state\ndata: ${JSON.stringify(buildPublicDispatcherState(store))}\n\n`);
    dispatcherClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        dispatcherClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      dispatcherClients.delete(res);
    });
  });

  app.get('/api/state', (_req, res) => {
    const store = ensureStore();
    res.json(buildPublicDispatcherState(store));
  });

  app.put('/api/state', (req, res) => {
    const body = req.body as
      | (Partial<EadsStore> & { baseVersion?: number })
      | undefined;
    if (
      !body ||
      !Array.isArray(body.incidents) ||
      !Array.isArray(body.units) ||
      !Array.isArray(body.facilities) ||
      !Array.isArray(body.protocols)
    ) {
      res.status(400).json({ error: 'Invalid dispatch state payload.' });
      return;
    }

    const current = ensureStore();

    // Preserve any newly submitted patient incidents if client state lagged behind
    const incomingIds = new Set(body.incidents.map((i) => i.id));
    const missingServerPatientIncidents = current.incidents.filter(
      (i) => i.source === 'patient' && !incomingIds.has(i.id)
    );

    const mergedIncidents = [...missingServerPatientIncidents, ...body.incidents];

    const nextStore: EadsStore = {
      version: current.version + 1,
      operatorName: typeof body.operatorName === 'string' ? body.operatorName : '',
      emergencyPhone:
        typeof body.emergencyPhone === 'string' ? body.emergencyPhone.trim().slice(0, 40) : '',
      emergencySms:
        typeof body.emergencySms === 'string' ? body.emergencySms.trim().slice(0, 40) : '',
      incidents: mergedIncidents,
      units: body.units,
      facilities: body.facilities,
      protocols: body.protocols,
      patientTokens: current.patientTokens,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore);
    res.json({ ok: true, version: nextStore.version });
  });

  // Public agency emergency call/SMS contact numbers for Patient App
  app.get('/api/patient/config', (_req, res) => {
    const store = ensureStore();
    res.json({
      emergencyPhone: store.emergencyPhone,
      emergencySms: store.emergencySms,
    });
  });

  // Patient App: Submit a new emergency request (supports 1-Tap SOS or detailed form)
  app.post('/api/patient/requests', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body) {
      res.status(400).json({ error: 'Request body is required.' });
      return;
    }

    const sosMode = body.sosMode === true;
    const viaCall = body.viaCall === true;
    const channel = body.channel === 'sms' ? 'sms' : 'voice_call';
    const dialedNumber =
      typeof body.dialedNumber === 'string' ? body.dialedNumber.trim().slice(0, 40) : '';
    const callStartedAt =
      typeof body.callStartedAt === 'string' && !Number.isNaN(Date.parse(body.callStartedAt))
        ? body.callStartedAt
        : undefined;
    const rawCallerName =
      typeof body.callerName === 'string' ? body.callerName.trim().slice(0, 120) : '';
    const rawCallerPhone =
      typeof body.callerPhone === 'string' ? body.callerPhone.trim().slice(0, 40) : '';
    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 300) : '';
    const landmark = typeof body.landmark === 'string' ? body.landmark.trim().slice(0, 200) : '';
    const sector = typeof body.sector === 'string' ? body.sector.trim().slice(0, 120) : '';
    const rawChiefComplaint =
      typeof body.chiefComplaint === 'string' ? body.chiefComplaint.trim().slice(0, 300) : '';
    const patientAge = typeof body.patientAge === 'string' ? body.patientAge.trim().slice(0, 40) : '';
    const clinicalNotes =
      typeof body.clinicalNotes === 'string' ? body.clinicalNotes.trim().slice(0, 500) : '';
    const allergies = typeof body.allergies === 'string' ? body.allergies.trim().slice(0, 200) : '';
    const pastHistory =
      typeof body.pastHistory === 'string' ? body.pastHistory.trim().slice(0, 300) : '';
    const coords = isValidCoords(body.coords)
      ? { lat: Number(body.coords.lat.toFixed(5)), lng: Number(body.coords.lng.toFixed(5)) }
      : null;

    if (!sosMode && !viaCall) {
      if (!rawCallerName || !rawCallerPhone) {
        res.status(400).json({ error: 'Your name and phone number are required.' });
        return;
      }
      if (!rawChiefComplaint) {
        res.status(400).json({ error: 'Please tell us what happened.' });
        return;
      }
      if (!address && !coords) {
        res.status(400).json({
          error: 'Please enter your street address or share your GPS location.',
        });
        return;
      }
    }

    const callerName = rawCallerName || (viaCall ? 'Phone Call Caller' : '1-Tap SOS Caller');
    const callerPhone = rawCallerPhone;
    const chiefComplaint =
      rawChiefComplaint ||
      (viaCall
        ? `${channel === 'sms' ? 'Offline SMS' : 'Cellular Call'} Sync — Dialed ${dialedNumber || 'Emergency'}`
        : '1-Tap SOS Emergency — Immediate Help Requested');

    const allowedRelations = ['Patient', 'Bystander', 'Family', 'Law Enforcement', 'Clinic Staff'] as const;
    const callerRelation = allowedRelations.includes(body.callerRelation as (typeof allowedRelations)[number])
      ? (body.callerRelation as (typeof allowedRelations)[number])
      : 'Patient';

    const allowedConscious = ['Alert', 'Verbal', 'Pain', 'Unresponsive', 'Unknown'] as const;
    const consciousness = allowedConscious.includes(body.consciousness as (typeof allowedConscious)[number])
      ? (body.consciousness as (typeof allowedConscious)[number])
      : 'Unknown';

    const allowedBreathing = ['Normal', 'Labored', 'Absent', 'Unknown'] as const;
    const breathing = allowedBreathing.includes(body.breathing as (typeof allowedBreathing)[number])
      ? (body.breathing as (typeof allowedBreathing)[number])
      : 'Unknown';

    const allowedBleeding = ['None', 'Controlled', 'Severe', 'Unknown'] as const;
    const bleeding = allowedBleeding.includes(body.bleeding as (typeof allowedBleeding)[number])
      ? (body.bleeding as (typeof allowedBleeding)[number])
      : 'Unknown';

    const autoPriority: PriorityLevel =
      sosMode ||
      viaCall ||
      consciousness === 'Unresponsive' ||
      consciousness === 'Pain' ||
      breathing === 'Absent' ||
      breathing === 'Labored' ||
      bleeding === 'Severe'
        ? 'P1'
        : 'P2';

    const store = ensureStore();
    const nowIso = new Date().toISOString();
    const year = new Date().getFullYear().toString().slice(-2);
    const caseNumber = `CALL-${year}-${1001 + store.incidents.length}`;
    const id = `inc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const trackingToken = crypto.randomBytes(16).toString('hex');

    const resolvedAddress =
      address ||
      (coords
        ? `GPS Pin (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`
        : 'Waiting for address or GPS');

    const auditTrail: Incident['auditTrail'] = [
      {
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actor: `${callerName} (Patient App)`,
        action: 'INTAKE_CREATED',
        details: `${
          viaCall ? (channel === 'sms' ? 'Offline SMS Sync' : 'Phone Call Sync') : sosMode ? '1-Tap SOS' : 'Request'
        } ${caseNumber} received at ${resolvedAddress}${coords ? ' with live GPS pin' : ''}.`,
      },
    ];

    if (viaCall) {
      auditTrail.push({
        id: `aud-${Date.now()}-call`,
        timestamp: callStartedAt ?? nowIso,
        actor: `${callerName} (Patient App)`,
        action: 'CALL_LOGGED',
        details: `Patient placed ${channel === 'sms' ? 'offline SMS' : 'cellular phone call'} to ${
          dialedNumber || 'Emergency'
        }${coords ? ` with GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})` : ''}.`,
      });
    }

    let assignedUnitId: string | null = null;
    let destinationFacilityId: string | null = null;
    let incidentStatus: Incident['status'] = 'New';
    let nextUnits = store.units;

    if (coords && store.units.length > 0) {
      const plan = calculateNearestAmbulanceAndHospital(
        coords,
        store.units,
        store.facilities,
        autoPriority
      );
      if (plan.unit) {
        assignedUnitId = plan.unit.id;
        incidentStatus = 'Dispatched';
        auditTrail.push({
          id: `aud-${Date.now()}-auto-unit`,
          timestamp: nowIso,
          actor: 'Emergency Dispatch Algorithm',
          action: 'UNIT_ASSIGNED',
          details: `Auto-dispatched nearest ambulance ${plan.unit.callsign}${
            plan.unitDistanceKm !== null ? ` [${plan.unitDistanceKm} km away]` : ''
          }.`,
          reason: 'Nearest available unit assignment',
        });
        nextUnits = nextUnits.map((u) =>
          u.id === plan.unit!.id
            ? {
                ...u,
                status: 'Dispatched' as const,
                activeIncidentId: id,
                lastGpsPing: nowIso,
              }
            : u
        );
      }
      if (plan.facility) {
        destinationFacilityId = plan.facility.id;
        auditTrail.push({
          id: `aud-${Date.now()}-auto-fac`,
          timestamp: nowIso,
          actor: 'Emergency Dispatch Algorithm',
          action: 'FACILITY_ASSIGNED',
          details: `Auto-assigned nearest receiving hospital ${plan.facility.name}${
            plan.facilityDistanceKm !== null ? ` [${plan.facilityDistanceKm} km away]` : ''
          }.`,
          reason: 'Nearest hospital bed capacity assignment',
        });
      }
    }

    const newIncident: Incident = {
      id,
      caseNumber,
      source: 'patient',
      sosUrgent: sosMode || viaCall,
      callSynced: viaCall,
      dialedNumber: dialedNumber || undefined,
      callStartedAt: viaCall ? callStartedAt ?? nowIso : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      status: incidentStatus,
      chiefComplaint,
      caller: {
        name: callerName,
        phone: callerPhone,
        relationship: callerRelation,
      },
      location: {
        address: resolvedAddress,
        landmark,
        sector,
        coords,
      },
      triage: {
        protocolId: '',
        priority: autoPriority,
        consciousness,
        breathing,
        bleeding,
        patientAge,
        clinicalNotes,
        protocolVerified: false,
        vitals: { bp: '', hr: '', rr: '', spo2: '', painScore: '' },
        sample: { allergies, medications: '', pastHistory },
        hazards: {
          hazmat: false,
          combative: false,
          trafficObstruction: false,
          infectionControl: false,
        },
        preArrivalDone: [],
      },
      assignedUnitId,
      backupUnitId: null,
      destinationFacilityId,
      preArrivalAlert: null,
      mdtMessages: [],
      escalated: sosMode || viaCall,
      auditTrail,
    };

    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: [newIncident, ...store.incidents],
      units: nextUnits,
      patientTokens: {
        ...store.patientTokens,
        [id]: hashToken(trackingToken),
      },
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);

    res.status(201).json({
      trackingToken,
      request: buildPatientTrackingView(newIncident, nextStore),
    });
  });

  // Patient App: Resume tracking using Call # + Phone Number
  app.post('/api/patient/lookup', (req, res) => {
    const body = req.body as { caseNumber?: unknown; phone?: unknown } | undefined;
    const caseNumber =
      typeof body?.caseNumber === 'string' ? body.caseNumber.trim().toUpperCase() : '';
    const phoneInput = typeof body?.phone === 'string' ? sanitizePhone(body.phone) : '';

    if (!caseNumber || !phoneInput) {
      res.status(400).json({ error: 'Enter both your call number and phone number.' });
      return;
    }

    const store = ensureStore();
    const match = store.incidents.find(
      (inc) =>
        inc.caseNumber.toUpperCase() === caseNumber &&
        sanitizePhone(inc.caller.phone) === phoneInput
    );

    if (!match) {
      res.status(404).json({
        error: 'No matching request found. Please check your call number and phone number.',
      });
      return;
    }

    const trackingToken = crypto.randomBytes(16).toString('hex');
    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      patientTokens: {
        ...store.patientTokens,
        [match.id]: hashToken(trackingToken),
      },
    };
    writeStore(nextStore);

    res.json({
      trackingToken,
      request: buildPatientTrackingView(match, nextStore),
    });
  });

  // Patient App: Fetch current tracking status
  app.get('/api/patient/requests/:id', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const inc = store.incidents.find((i) => i.id === id);
    if (!inc) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    res.json({ request: buildPatientTrackingView(inc, store) });
  });

  // Patient App: Real-time SSE stream for a single tracked request
  app.get('/api/patient/requests/:id/stream', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const inc = store.incidents.find((i) => i.id === id);
    if (!inc) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: update\ndata: ${JSON.stringify(buildPatientTrackingView(inc, store))}\n\n`);

    let set = patientClients.get(id);
    if (!set) {
      set = new Set();
      patientClients.set(id, set);
    }
    set.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        set?.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const currentSet = patientClients.get(id);
      if (currentSet) {
        currentSet.delete(res);
        if (currentSet.size === 0) patientClients.delete(id);
      }
    });
  });

  // Patient App: Share or update live GPS location
  app.post('/api/patient/requests/:id/location', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const body = req.body as { coords?: unknown; address?: unknown; landmark?: unknown } | undefined;
    if (!body || !isValidCoords(body.coords)) {
      res.status(400).json({ error: 'Valid GPS coordinates are required.' });
      return;
    }

    const coords: Coordinates = {
      lat: Number(body.coords.lat.toFixed(5)),
      lng: Number(body.coords.lng.toFixed(5)),
    };

    const idx = store.incidents.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    const inc = store.incidents[idx];
    if (inc.status === 'Closed' || inc.status === 'Cancelled') {
      res.status(400).json({ error: 'This request is already finished.' });
      return;
    }

    const nowIso = new Date().toISOString();
    let assignedUnitId = inc.assignedUnitId;
    let destinationFacilityId = inc.destinationFacilityId;
    let incidentStatus = inc.status;
    let nextUnits = store.units;
    const additionalAudit: Incident['auditTrail'] = [];

    if (!assignedUnitId || !destinationFacilityId) {
      const plan = calculateNearestAmbulanceAndHospital(
        coords,
        store.units,
        store.facilities,
        inc.triage.priority
      );
      if (!assignedUnitId && plan.unit) {
        assignedUnitId = plan.unit.id;
        if (incidentStatus === 'New') {
          incidentStatus = 'Dispatched';
        }
        additionalAudit.push({
          id: `aud-${Date.now()}-auto-unit`,
          timestamp: nowIso,
          actor: 'Emergency Dispatch Algorithm',
          action: 'UNIT_ASSIGNED',
          details: `Auto-dispatched nearest ambulance ${plan.unit.callsign} on location fix${
            plan.unitDistanceKm !== null ? ` [${plan.unitDistanceKm} km away]` : ''
          }.`,
          reason: 'Nearest available unit assignment',
        });
        nextUnits = nextUnits.map((u) =>
          u.id === plan.unit!.id
            ? {
                ...u,
                status: 'Dispatched' as const,
                activeIncidentId: id,
                lastGpsPing: nowIso,
              }
            : u
        );
      }
      if (!destinationFacilityId && plan.facility) {
        destinationFacilityId = plan.facility.id;
        additionalAudit.push({
          id: `aud-${Date.now()}-auto-fac`,
          timestamp: nowIso,
          actor: 'Emergency Dispatch Algorithm',
          action: 'FACILITY_ASSIGNED',
          details: `Auto-assigned nearest receiving hospital ${plan.facility.name}${
            plan.facilityDistanceKm !== null ? ` [${plan.facilityDistanceKm} km away]` : ''
          }.`,
          reason: 'Nearest hospital assignment on location fix',
        });
      }
    }

    const updatedInc: Incident = {
      ...inc,
      status: incidentStatus,
      assignedUnitId,
      destinationFacilityId,
      updatedAt: nowIso,
      location: {
        ...inc.location,
        address:
          typeof body.address === 'string' && body.address.trim()
            ? body.address.trim().slice(0, 300)
            : inc.location.address,
        landmark:
          typeof body.landmark === 'string' && body.landmark.trim()
            ? body.landmark.trim().slice(0, 200)
            : inc.location.landmark,
        coords,
      },
      auditTrail: [
        ...inc.auditTrail,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          actor: `${inc.caller.name} (Patient App)`,
          action: 'LOCATION_SHARED',
          details: `Patient updated live GPS pin (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}).`,
        },
        ...additionalAudit,
      ],
    };

    const nextIncidents = [...store.incidents];
    nextIncidents[idx] = updatedInc;
    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: nextIncidents,
      units: nextUnits,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);
    res.json({ request: buildPatientTrackingView(updatedInc, nextStore) });
  });

  // Patient App: Add or update details after an SOS was already sent
  app.patch('/api/patient/requests/:id/details', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const idx = store.incidents.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    const inc = store.incidents[idx];
    if (inc.status === 'Closed' || inc.status === 'Cancelled') {
      res.status(400).json({ error: 'This request is already finished.' });
      return;
    }

    const body = (req.body as Record<string, unknown> | undefined) ?? {};
    const callerName =
      typeof body.callerName === 'string' && body.callerName.trim()
        ? body.callerName.trim().slice(0, 120)
        : inc.caller.name;
    const callerPhone =
      typeof body.callerPhone === 'string' && body.callerPhone.trim()
        ? body.callerPhone.trim().slice(0, 40)
        : inc.caller.phone;
    const address =
      typeof body.address === 'string' && body.address.trim()
        ? body.address.trim().slice(0, 300)
        : inc.location.address;
    const landmark =
      typeof body.landmark === 'string' && body.landmark.trim()
        ? body.landmark.trim().slice(0, 200)
        : inc.location.landmark;
    const chiefComplaint =
      typeof body.chiefComplaint === 'string' && body.chiefComplaint.trim()
        ? body.chiefComplaint.trim().slice(0, 300)
        : inc.chiefComplaint;
    const patientAge =
      typeof body.patientAge === 'string' && body.patientAge.trim()
        ? body.patientAge.trim().slice(0, 40)
        : inc.triage.patientAge;

    const allowedConscious = ['Alert', 'Verbal', 'Pain', 'Unresponsive', 'Unknown'] as const;
    const consciousness = allowedConscious.includes(body.consciousness as (typeof allowedConscious)[number])
      ? (body.consciousness as (typeof allowedConscious)[number])
      : inc.triage.consciousness;

    const allowedBreathing = ['Normal', 'Labored', 'Absent', 'Unknown'] as const;
    const breathing = allowedBreathing.includes(body.breathing as (typeof allowedBreathing)[number])
      ? (body.breathing as (typeof allowedBreathing)[number])
      : inc.triage.breathing;

    const allowedBleeding = ['None', 'Controlled', 'Severe', 'Unknown'] as const;
    const bleeding = allowedBleeding.includes(body.bleeding as (typeof allowedBleeding)[number])
      ? (body.bleeding as (typeof allowedBleeding)[number])
      : inc.triage.bleeding;

    const nowIso = new Date().toISOString();
    const updatedInc: Incident = {
      ...inc,
      updatedAt: nowIso,
      chiefComplaint,
      caller: { ...inc.caller, name: callerName, phone: callerPhone },
      location: { ...inc.location, address, landmark },
      triage: {
        ...inc.triage,
        consciousness,
        breathing,
        bleeding,
        patientAge,
      },
      auditTrail: [
        ...inc.auditTrail,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          actor: `${callerName} (Patient App)`,
          action: 'TRIAGE_UPDATED',
          details: `Caller updated emergency details: ${chiefComplaint}${
            callerPhone ? ` · Phone: ${callerPhone}` : ''
          }.`,
        },
      ],
    };

    const nextIncidents = [...store.incidents];
    nextIncidents[idx] = updatedInc;
    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: nextIncidents,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);
    res.json({ request: buildPatientTrackingView(updatedInc, nextStore) });
  });

  // Patient App: Log a cellular voice call or offline SMS attempt onto an active request
  app.post('/api/patient/requests/:id/call-log', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const idx = store.incidents.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    const inc = store.incidents[idx];
    const body = (req.body as Record<string, unknown> | undefined) ?? {};
    const channel = body.channel === 'sms' ? 'sms' : 'voice_call';
    const dialedNumber =
      typeof body.dialedNumber === 'string' && body.dialedNumber.trim()
        ? body.dialedNumber.trim().slice(0, 40)
        : 'Emergency';
    const attemptedAt =
      typeof body.attemptedAt === 'string' && !Number.isNaN(Date.parse(body.attemptedAt))
        ? body.attemptedAt
        : new Date().toISOString();

    const nowIso = new Date().toISOString();
    const updatedInc: Incident = {
      ...inc,
      callSynced: true,
      dialedNumber,
      callStartedAt: inc.callStartedAt ?? attemptedAt,
      updatedAt: nowIso,
      auditTrail: [
        ...inc.auditTrail,
        {
          id: `aud-${Date.now()}`,
          timestamp: attemptedAt,
          actor: `${inc.caller.name} (Patient App)`,
          action: 'CALL_LOGGED',
          details: `Patient initiated ${channel === 'sms' ? 'SMS text' : 'cellular voice call'} to ${dialedNumber}.`,
        },
      ],
    };

    const nextIncidents = [...store.incidents];
    nextIncidents[idx] = updatedInc;
    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: nextIncidents,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);
    res.json({ request: buildPatientTrackingView(updatedInc, nextStore) });
  });

  // Patient App: Send message to dispatcher
  app.post('/api/patient/requests/:id/message', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const body = req.body as { text?: unknown } | undefined;
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 500) : '';
    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const idx = store.incidents.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    const inc = store.incidents[idx];
    if (inc.status === 'Closed' || inc.status === 'Cancelled') {
      res.status(400).json({ error: 'Cannot message on a finished request.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const sender = `${inc.caller.name} (Patient)`;
    const updatedInc: Incident = {
      ...inc,
      updatedAt: nowIso,
      mdtMessages: [
        ...inc.mdtMessages,
        {
          id: `mdt-${Date.now()}`,
          timestamp: nowIso,
          sender,
          direction: 'inbound',
          text,
        },
      ],
      auditTrail: [
        ...inc.auditTrail,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          actor: sender,
          action: 'PATIENT_MESSAGE',
          details: `Patient message: "${text}"`,
        },
      ],
    };

    const nextIncidents = [...store.incidents];
    nextIncidents[idx] = updatedInc;
    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: nextIncidents,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);
    res.json({ request: buildPatientTrackingView(updatedInc, nextStore) });
  });

  // Patient App: Cancel own request
  app.post('/api/patient/requests/:id/cancel', (req, res) => {
    const id = req.params.id;
    const token = extractBearerToken(req);
    const store = ensureStore();

    if (!verifyToken(store.patientTokens[id], token)) {
      res.status(401).json({ error: 'Unauthorized tracking session.' });
      return;
    }

    const body = req.body as { reason?: unknown } | undefined;
    const reason =
      typeof body?.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 300)
        : 'Cancelled by caller';

    const idx = store.incidents.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }

    const inc = store.incidents[idx];
    if (inc.status === 'Closed' || inc.status === 'Cancelled') {
      res.json({ request: buildPatientTrackingView(inc, store) });
      return;
    }

    const nowIso = new Date().toISOString();
    const releasedPrimary = inc.assignedUnitId;
    const releasedBackup = inc.backupUnitId;

    const updatedInc: Incident = {
      ...inc,
      status: 'Cancelled',
      assignedUnitId: null,
      backupUnitId: null,
      updatedAt: nowIso,
      auditTrail: [
        ...inc.auditTrail,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          actor: `${inc.caller.name} (Patient App)`,
          action: 'CANCELLED',
          details: 'Request cancelled by patient.',
          reason,
        },
      ],
    };

    const nextIncidents = [...store.incidents];
    nextIncidents[idx] = updatedInc;

    const nextUnits = store.units.map((u) =>
      u.id === releasedPrimary || u.id === releasedBackup
        ? {
            ...u,
            status: 'Available' as const,
            activeIncidentId: null,
            lastGpsPing: nowIso,
          }
        : u
    );

    const nextStore: EadsStore = {
      ...store,
      version: store.version + 1,
      incidents: nextIncidents,
      units: nextUnits,
    };

    writeStore(nextStore);
    broadcastUpdate(nextStore, [id]);
    res.json({ request: buildPatientTrackingView(updatedInc, nextStore) });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`EADS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start EADS server:', err);
  process.exit(1);
});
