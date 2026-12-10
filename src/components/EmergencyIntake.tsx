import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  BleedingStatus,
  BreathingStatus,
  CallerRelation,
  ConsciousnessLevel,
  Coordinates,
  HealthFacility,
  Incident,
  PriorityLevel,
  SampleHistory,
  SceneHazards,
  TriageProtocol,
  VitalsSnapshot,
} from '../types/eads.ts';
import {
  calculateDistanceKm,
  calculateNearestAmbulanceAndHospital,
  formatGpsCoords,
  getFacilityReadinessLabel,
  getPriorityLabel,
  getPriorityShortLabel,
  getUnitSuitability,
  getUnitTypeLabel,
  recommendProtocolFromIndicators,
} from '../utils/dispatchUtils.ts';
import { LiveDispatchMap } from './LiveDispatchMap.tsx';

interface EmergencyIntakeProps {
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  protocols: TriageProtocol[];
  deviceCoords: Coordinates | null;
  onRequestDeviceLocation: (onSuccess?: (coords: Coordinates) => void) => void;
  onCreateIncident: (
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
    autoDispatchUnitId?: string | null
  ) => void;
}

export const EmergencyIntake: React.FC<EmergencyIntakeProps> = ({
  incidents,
  units,
  facilities,
  protocols,
  deviceCoords,
  onRequestDeviceLocation,
  onCreateIncident,
}) => {
  const [callerName, setCallerName] = useState('');
  const [callerPhone, setCallerPhone] = useState('');
  const [callerRelation, setCallerRelation] = useState<CallerRelation>('Bystander');

  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [sector, setSector] = useState('');
  const [pinnedCoords, setPinnedCoords] = useState<Coordinates | null>(deviceCoords);

  const [chiefComplaint, setChiefComplaint] = useState('');
  const [protocolId, setProtocolId] = useState(protocols[0]?.id ?? '');
  const [priority, setPriority] = useState<PriorityLevel>(
    protocols[0]?.defaultPriority ?? 'P1'
  );
  const [consciousness, setConsciousness] = useState<ConsciousnessLevel>('Unknown');
  const [breathing, setBreathing] = useState<BreathingStatus>('Unknown');
  const [bleeding, setBleeding] = useState<BleedingStatus>('Unknown');
  const [patientAge, setPatientAge] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [destinationFacilityId, setDestinationFacilityId] = useState<string>('');
  const [protocolVerified, setProtocolVerified] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [vitals, setVitals] = useState<VitalsSnapshot>({
    bp: '',
    hr: '',
    rr: '',
    spo2: '',
    painScore: '',
  });
  const [sample, setSample] = useState<SampleHistory>({
    allergies: '',
    medications: '',
    pastHistory: '',
  });
  const [hazards, setHazards] = useState<SceneHazards>({
    hazmat: false,
    combative: false,
    trafficObstruction: false,
    infectionControl: false,
  });
  const [preArrivalDone, setPreArrivalDone] = useState<string[]>([]);

  const selectedProtocol = protocols.find((p) => p.id === protocolId) ?? null;

  const recommendation = useMemo(
    () => recommendProtocolFromIndicators(consciousness, breathing, bleeding, protocols),
    [consciousness, breathing, bleeding, protocols]
  );

  const autoAssignPlan = useMemo(
    () =>
      calculateNearestAmbulanceAndHospital(
        pinnedCoords,
        units,
        facilities,
        priority,
        selectedProtocol?.recommendedUnit
      ),
    [pinnedCoords, units, facilities, priority, selectedProtocol]
  );

  const bestAutoUnit = autoAssignPlan.unit
    ? {
        unit: autoAssignPlan.unit,
        dist: autoAssignPlan.unitDistanceKm,
        eta: autoAssignPlan.unitEtaMin,
      }
    : null;

  const handleProtocolChange = (newProtId: string) => {
    setProtocolId(newProtId);
    setPreArrivalDone([]);
    const prot = protocols.find((p) => p.id === newProtId);
    if (prot) setPriority(prot.defaultPriority);
  };

  const togglePreArrival = (step: string) => {
    setPreArrivalDone((prev) =>
      prev.includes(step) ? prev.filter((s) => s !== step) : [...prev, step]
    );
  };

  const liveMissingFlags = useMemo(() => {
    const flags: string[] = [];
    if (!callerPhone.trim()) flags.push('Phone number missing');
    if (consciousness === 'Unknown') flags.push('Awake / alert status not checked');
    if (breathing === 'Unknown') flags.push('Breathing not checked');
    if (bleeding === 'Unknown') flags.push('Bleeding not checked');
    if (!patientAge.trim()) flags.push('Patient age not added');
    return flags;
  }, [callerPhone, consciousness, breathing, bleeding, patientAge]);

  const submitForm = (autoDispatchId: string | null, forceFacilityId?: string | null) => {
    if (!address.trim() || !chiefComplaint.trim()) return;
    const resolvedFacilityId =
      forceFacilityId !== undefined
        ? forceFacilityId
        : destinationFacilityId || autoAssignPlan.facility?.id || null;

    onCreateIncident(
      {
        callerName: callerName.trim() || 'Caller',
        callerPhone: callerPhone.trim(),
        callerRelation,
        address: address.trim(),
        landmark: landmark.trim(),
        sector: sector.trim(),
        coords: pinnedCoords,
        chiefComplaint: chiefComplaint.trim(),
        protocolId,
        priority,
        consciousness,
        breathing,
        bleeding,
        patientAge: patientAge.trim(),
        clinicalNotes: clinicalNotes.trim(),
        destinationFacilityId: resolvedFacilityId,
        protocolVerified,
        vitals,
        sample,
        hazards,
        preArrivalDone,
      },
      autoDispatchId
    );
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submitForm(null);
      }}
      className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start"
    >
      {/* Left Column: Simple Call Intake Form */}
      <div className="xl:col-span-7 border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg divide-y divide-slate-200/70 dark:divide-white/[0.06]">
        <div className="p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Log an Emergency Call
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Enter what happened, where help is needed, and how urgent it is.
          </p>
        </div>

        {/* 1. Caller Details */}
        <div className="p-5 space-y-4">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            1. Who is calling?
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Caller Name
              </label>
              <input
                type="text"
                value={callerName}
                onChange={(e) => setCallerName(e.target.value)}
                placeholder="Full name"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                value={callerPhone}
                onChange={(e) => setCallerPhone(e.target.value)}
                placeholder="Callback phone"
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Who are they?
              </label>
              <select
                value={callerRelation}
                onChange={(e) => setCallerRelation(e.target.value as CallerRelation)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              >
                <option value="Bystander">Bystander</option>
                <option value="Patient">Patient themselves</option>
                <option value="Family">Family member</option>
                <option value="Law Enforcement">Police / Security</option>
                <option value="Clinic Staff">Clinic / Doctor</option>
              </select>
            </div>
          </div>
        </div>

        {/* 2. Location */}
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              2. Where is the emergency?
            </div>
            <div className="flex items-center gap-2">
              {pinnedCoords && (
                <span className="text-[12px] font-mono text-slate-500 dark:text-slate-400">
                  Pin: {formatGpsCoords(pinnedCoords)}{' '}
                  <button
                    type="button"
                    onClick={() => setPinnedCoords(null)}
                    className="ml-1 text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </span>
              )}
              <button
                type="button"
                onClick={() => onRequestDeviceLocation((c) => setPinnedCoords(c))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Use My Location
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Street Address or Place <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g., 42 Oak Street, Apt 3B"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Neighborhood / Area
              </label>
              <input
                type="text"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                placeholder="Area or district name"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Helpful Landmark or Gate Code (optional)
            </label>
            <input
              type="text"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              placeholder="e.g., Next to the red pharmacy, back entrance"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
            />
          </div>
        </div>

        {/* 3. What happened & Quick Checks */}
        <div className="p-5 space-y-4">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            3. What happened &amp; how urgent is it?
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              What happened? <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={chiefComplaint}
              onChange={(e) => setChiefComplaint(e.target.value)}
              placeholder="e.g., Chest pain, fall from ladder, trouble breathing"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
            />
          </div>

          {recommendation && (
            <div className="p-3 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-md flex items-center justify-between gap-3">
              <div className="text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-blue-700 dark:text-blue-400" />
                <span>{recommendation.reason}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (recommendation.protocol) setProtocolId(recommendation.protocol.id);
                  setPriority(recommendation.suggestedPriority);
                }}
                className="px-2.5 py-1 text-xs font-medium bg-blue-700 text-white rounded hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Set {getPriorityShortLabel(recommendation.suggestedPriority)}
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              How urgent is this call?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['P1', 'P2', 'P3'] as PriorityLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setPriority(lvl)}
                  className={`py-2.5 px-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                    priority === lvl
                      ? lvl === 'P1'
                        ? 'bg-gradient-to-br from-red-600 to-red-700 text-white border-red-600/70 shadow-md shadow-red-950/25'
                        : lvl === 'P2'
                        ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-white border-amber-500/70 shadow-md shadow-amber-950/25'
                        : 'bg-gradient-to-br from-sky-600 to-blue-700 text-white border-blue-600/70 shadow-md shadow-blue-950/25'
                      : 'bg-white dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-white/10 hover:border-slate-300 hover:bg-slate-50/80 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  {getPriorityLabel(lvl)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Awake / Alert?
              </label>
              <select
                value={consciousness}
                onChange={(e) => setConsciousness(e.target.value as ConsciousnessLevel)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              >
                <option value="Unknown">Not checked</option>
                <option value="Alert">Awake &amp; talking</option>
                <option value="Verbal">Responds to voice</option>
                <option value="Pain">Only reacts to touch</option>
                <option value="Unresponsive">Unconscious</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Breathing?
              </label>
              <select
                value={breathing}
                onChange={(e) => setBreathing(e.target.value as BreathingStatus)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              >
                <option value="Unknown">Not checked</option>
                <option value="Normal">Normal</option>
                <option value="Labored">Trouble breathing</option>
                <option value="Absent">Not breathing</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bleeding?
              </label>
              <select
                value={bleeding}
                onChange={(e) => setBleeding(e.target.value as BleedingStatus)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              >
                <option value="Unknown">Not checked</option>
                <option value="None">None</option>
                <option value="Controlled">Mild / controlled</option>
                <option value="Severe">Heavy bleeding</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Patient Age
              </label>
              <input
                type="text"
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                placeholder="e.g., 45"
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Destination Hospital (optional)
                </label>
                {autoAssignPlan.facility && destinationFacilityId !== autoAssignPlan.facility.id && (
                  <button
                    type="button"
                    onClick={() => setDestinationFacilityId(autoAssignPlan.facility!.id)}
                    className="whitespace-nowrap text-[12px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Use nearest{autoAssignPlan.facilityDistanceKm !== null ? ` · ${autoAssignPlan.facilityDistanceKm} km` : ''}
                  </button>
                )}
              </div>
              <select
                value={destinationFacilityId}
                onChange={(e) => setDestinationFacilityId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              >
                <option value="">
                  {autoAssignPlan.facility
                    ? `Auto: Nearest Hospital (${autoAssignPlan.facility.name}${
                        autoAssignPlan.facilityDistanceKm !== null
                          ? ` · ${autoAssignPlan.facilityDistanceKm} km`
                          : ''
                      })`
                    : 'Choose later'}
                </option>
                {facilities.map((fac) => {
                  const isNearest = autoAssignPlan.facility?.id === fac.id;
                  return (
                    <option key={fac.id} value={fac.id} disabled={fac.readiness === 'Divert'}>
                      {isNearest ? '★ [Nearest] ' : ''}
                      {fac.name} ({getFacilityReadinessLabel(fac.readiness)} · {fac.availableEdBays} open beds)
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes for Crew (optional)
              </label>
              <input
                type="text"
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                placeholder="Anything else the crew should know..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
              />
            </div>
          </div>

          {/* Collapsible Optional Medical Details */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                {showAdvanced
                  ? 'Hide extra medical details'
                  : 'Add extra medical details, vitals & safety notes (optional)'}
              </span>
            </button>

            {showAdvanced && (
              <div className="mt-4 space-y-4">
                {protocols.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Care Guideline
                    </label>
                    <select
                      value={protocolId}
                      onChange={(e) => handleProtocolChange(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                    >
                      <option value="">None selected</option>
                      {protocols.map((prot) => (
                        <option key={prot.id} value={prot.id}>
                          {prot.code} — {prot.title} ({getPriorityShortLabel(prot.defaultPriority)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Vital Signs (if known)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(
                      [
                        { key: 'bp', label: 'Blood Pressure', ph: '120/80' },
                        { key: 'hr', label: 'Heart Rate', ph: '88' },
                        { key: 'rr', label: 'Breaths/min', ph: '18' },
                        { key: 'spo2', label: 'Oxygen %', ph: '98%' },
                        { key: 'painScore', label: 'Pain (0-10)', ph: '5' },
                      ] as const
                    ).map((f) => (
                      <div key={f.key}>
                        <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                          {f.label}
                        </label>
                        <input
                          type="text"
                          value={vitals[f.key]}
                          onChange={(e) => setVitals((v) => ({ ...v, [f.key]: e.target.value }))}
                          placeholder={f.ph}
                          className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={sample.allergies}
                    onChange={(e) => setSample((s) => ({ ...s, allergies: e.target.value }))}
                    placeholder="Allergies"
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                  />
                  <input
                    type="text"
                    value={sample.medications}
                    onChange={(e) => setSample((s) => ({ ...s, medications: e.target.value }))}
                    placeholder="Medications"
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                  />
                  <input
                    type="text"
                    value={sample.pastHistory}
                    onChange={(e) => setSample((s) => ({ ...s, pastHistory: e.target.value }))}
                    placeholder="Medical conditions"
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                  <span className="font-medium text-slate-500 dark:text-slate-400">
                    Safety Notes:
                  </span>
                  {(
                    [
                      { key: 'trafficObstruction', label: 'Road blocked / heavy traffic' },
                      { key: 'combative', label: 'Unsafe / police needed' },
                      { key: 'infectionControl', label: 'Contagious illness' },
                      { key: 'hazmat', label: 'Fire / chemical hazard' },
                    ] as const
                  ).map((h) => (
                    <label key={h.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hazards[h.key]}
                        onChange={(e) =>
                          setHazards((prev) => ({ ...prev, [h.key]: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-slate-900"
                      />
                      <span>{h.label}</span>
                    </label>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={protocolVerified}
                    onChange={(e) => setProtocolVerified(e.target.checked)}
                    className="rounded border-slate-300 text-slate-900"
                  />
                  <span>All patient checks confirmed</span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Submit Bar */}
        <div className="px-5 py-4 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {autoAssignPlan.unit ? (
              <span>
                Nearest ready ambulance: <strong className="font-semibold text-slate-900 dark:text-slate-100">{autoAssignPlan.unit.callsign}</strong> ({getUnitTypeLabel(autoAssignPlan.unit.type)}{autoAssignPlan.unitDistanceKm !== null ? ` · ${autoAssignPlan.unitDistanceKm} km away` : ''})
                {autoAssignPlan.facility && (
                  <> → Nearest hospital: <strong className="font-semibold text-slate-900 dark:text-slate-100">{autoAssignPlan.facility.name}</strong>
                    {autoAssignPlan.facilityDistanceKm !== null ? ` (${autoAssignPlan.facilityDistanceKm} km)` : ''}
                  </>
                )}
              </span>
            ) : (
              'No ready ambulances yet — you can save this call and assign one later'
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-100/80 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save Call Only
            </button>
            {autoAssignPlan.unit && (
              <button
                type="button"
                onClick={() => submitForm(autoAssignPlan.unit!.id, destinationFacilityId || autoAssignPlan.facility?.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>
                  Auto-Assign Nearest ({autoAssignPlan.unit.callsign}{autoAssignPlan.facility ? ` + ${autoAssignPlan.facility.name.split(' ')[0]}` : ''})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Optional Map Pin + Checklist + Quick Check */}
      <div className="xl:col-span-5 space-y-5">
        <LiveDispatchMap
          incidents={incidents}
          units={units}
          facilities={facilities}
          pickerCoords={pinnedCoords}
          deviceCoords={deviceCoords}
          onRequestDeviceLocation={() => onRequestDeviceLocation((c) => setPinnedCoords(c))}
          onPickCoords={(c) => setPinnedCoords(c)}
          heightClass="h-64"
        />

        {selectedProtocol && (
          <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedProtocol.title} — Caller Instructions
              </span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                Goal ≤ {selectedProtocol.targetResponseMin}m
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedProtocol.criteria}
            </p>
            {selectedProtocol.preArrivalInstructions.length > 0 && (
              <div className="space-y-2 pt-1">
                {selectedProtocol.preArrivalInstructions.map((instr) => (
                  <label
                    key={instr}
                    className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={preArrivalDone.includes(instr)}
                      onChange={() => togglePreArrival(instr)}
                      className="mt-0.5 rounded border-slate-300 text-slate-900"
                    />
                    <span>{instr}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Quick Check
            </span>
            {liveMissingFlags.length === 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Ready
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                <AlertTriangle className="w-3.5 h-3.5" />
                {liveMissingFlags.length} helpful items missing
              </span>
            )}
          </div>
          {liveMissingFlags.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Phone number, patient checks, and age are all filled in.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-1 text-xs text-amber-800 dark:text-amber-400">
              {liveMissingFlags.map((flag) => (
                <li key={flag}>· {flag}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </form>
  );
};
