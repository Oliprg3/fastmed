import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Crosshair,
  ExternalLink,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  BleedingStatus,
  BreathingStatus,
  ConsciousnessLevel,
  Coordinates,
  Incident,
  PriorityLevel,
  SampleHistory,
  TriageProtocol,
  TriageRecord,
  UnitType,
  VitalsSnapshot,
} from '../types/eads.ts';
import {
  formatGpsCoords,
  getCompletenessScore,
  getMissingDataFlags,
  getPriorityColorClass,
  getPriorityLabel,
  getPriorityShortLabel,
  getUnitTypeLabel,
} from '../utils/dispatchUtils.ts';

interface TriageSupportProps {
  incidents: Incident[];
  protocols: TriageProtocol[];
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onUpdateTriage: (
    incidentId: string,
    triage: TriageRecord,
    callerPhone: string,
    landmark: string,
    overrideReason?: string,
    coords?: Coordinates | null
  ) => void;
  onAddProtocol: (protocol: Omit<TriageProtocol, 'id'>) => void;
  onDeleteProtocol: (protocolId: string) => void;
  onRequestDeviceLocation?: (onSuccess?: (coords: Coordinates) => void) => void;
}

export const TriageSupport: React.FC<TriageSupportProps> = ({
  incidents,
  protocols,
  selectedIncidentId,
  onSelectIncident,
  onUpdateTriage,
  onAddProtocol,
  onDeleteProtocol,
  onRequestDeviceLocation,
}) => {
  const activeIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'Closed' && i.status !== 'Cancelled'),
    [incidents]
  );

  const selectedIncident = useMemo(
    () =>
      activeIncidents.find((i) => i.id === selectedIncidentId) ??
      activeIncidents[0] ??
      null,
    [activeIncidents, selectedIncidentId]
  );

  const [protocolId, setProtocolId] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('P2');
  const [consciousness, setConsciousness] = useState<ConsciousnessLevel>('Unknown');
  const [breathing, setBreathing] = useState<BreathingStatus>('Unknown');
  const [bleeding, setBleeding] = useState<BleedingStatus>('Unknown');
  const [patientAge, setPatientAge] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [protocolVerified, setProtocolVerified] = useState(false);
  const [callerPhone, setCallerPhone] = useState('');
  const [landmark, setLandmark] = useState('');
  const [incidentCoords, setIncidentCoords] = useState<Coordinates | null>(null);
  const [showMoreMedical, setShowMoreMedical] = useState(false);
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
  const [overrideReason, setOverrideReason] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | TriageProtocol['category']>('All');
  const [savedBanner, setSavedBanner] = useState(false);

  // Add Care Guideline State
  const [showAddProt, setShowAddProt] = useState(false);
  const [pCode, setPCode] = useState('');
  const [pTitle, setPTitle] = useState('');
  const [pCategory, setPCategory] = useState<TriageProtocol['category']>('Medical');
  const [pPriority, setPPriority] = useState<PriorityLevel>('P1');
  const [pUnit, setPUnit] = useState<UnitType>('ALS');
  const [pTargetMin, setPTargetMin] = useState('8');
  const [pCriteria, setPCriteria] = useState('');
  const [pChecks, setPChecks] = useState('');
  const [pInstructions, setPInstructions] = useState('');

  useEffect(() => {
    if (!selectedIncident) return;
    setProtocolId(selectedIncident.triage.protocolId);
    setPriority(selectedIncident.triage.priority);
    setConsciousness(selectedIncident.triage.consciousness);
    setBreathing(selectedIncident.triage.breathing);
    setBleeding(selectedIncident.triage.bleeding);
    setPatientAge(selectedIncident.triage.patientAge);
    setClinicalNotes(selectedIncident.triage.clinicalNotes);
    setProtocolVerified(selectedIncident.triage.protocolVerified);
    setCallerPhone(selectedIncident.caller.phone);
    setLandmark(selectedIncident.location.landmark);
    setIncidentCoords(selectedIncident.location.coords);
    setVitals(selectedIncident.triage.vitals);
    setSample(selectedIncident.triage.sample);
    setOverrideReason('');
    setSavedBanner(false);
  }, [selectedIncident?.id, selectedIncident?.updatedAt]);

  const activeProtocol = protocols.find((p) => p.id === protocolId);
  const isPriorityOverridden = Boolean(activeProtocol && activeProtocol.defaultPriority !== priority);

  const filteredProtocols = useMemo(
    () =>
      categoryFilter === 'All'
        ? protocols
        : protocols.filter((p) => p.category === categoryFilter),
    [protocols, categoryFilter]
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;
    onUpdateTriage(
      selectedIncident.id,
      {
        ...selectedIncident.triage,
        protocolId,
        priority,
        consciousness,
        breathing,
        bleeding,
        patientAge: patientAge.trim(),
        clinicalNotes: clinicalNotes.trim(),
        protocolVerified,
        vitals,
        sample,
      },
      callerPhone.trim(),
      landmark.trim(),
      isPriorityOverridden ? overrideReason.trim() || 'Changed urgency manually' : undefined,
      incidentCoords
    );
    setSavedBanner(true);
  };

  const handleCreateProtocol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pCode.trim() || !pTitle.trim() || !pCriteria.trim()) return;
    onAddProtocol({
      code: pCode.trim().toUpperCase(),
      category: pCategory,
      title: pTitle.trim(),
      defaultPriority: pPriority,
      recommendedUnit: pUnit,
      targetResponseMin: Math.max(1, Number(pTargetMin) || 8),
      criteria: pCriteria.trim(),
      requiredChecks: pChecks
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      preArrivalInstructions: pInstructions
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setPCode('');
    setPTitle('');
    setPCriteria('');
    setPChecks('');
    setPInstructions('');
    setShowAddProt(false);
  };

  const categoryLabels: Record<TriageProtocol['category'], string> = {
    Cardiac: 'Heart / Chest',
    Trauma: 'Injury / Bleeding',
    Respiratory: 'Breathing',
    Neurological: 'Stroke / Brain',
    Obstetric: 'Pregnancy / Birth',
    Medical: 'General Medical',
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Active Calls Check Queue */}
      <div className="xl:col-span-4 border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Active Calls to Check
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activeIncidents.filter((i) => getMissingDataFlags(i).length > 0).length} need info
          </span>
        </div>

        {activeIncidents.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400 text-center">
            No active calls right now.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
            {activeIncidents.map((inc) => {
              const flags = getMissingDataFlags(inc);
              const score = getCompletenessScore(inc);
              const isSelected = selectedIncident?.id === inc.id;
              return (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => onSelectIncident(inc.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-slate-100/80 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.05]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {inc.caseNumber}
                    </span>
                    <span className={getPriorityColorClass(inc.triage.priority)}>
                      {getPriorityShortLabel(inc.triage.priority)} Urgency
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {inc.chiefComplaint}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px]">
                    {flags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                        <AlertTriangle className="w-3 h-3" />
                        {flags.length} missing
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        Complete
                      </span>
                    )}
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {score}% filled
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Center: Update Patient Checks */}
      <div className="xl:col-span-4 border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
        {!selectedIncident ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Select an active call on the left to update patient checks or urgency.
          </div>
        ) : (
          <form onSubmit={handleSave} className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            <div className="p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {selectedIncident.caseNumber} · {getCompletenessScore(selectedIncident)}% Filled
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                  {selectedIncident.location.address}
                </span>
              </div>
              <h3 className="mt-1 text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                {selectedIncident.chiefComplaint}
              </h3>

              {getMissingDataFlags(selectedIncident).length > 0 && (
                <div className="mt-3 p-3 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md">
                  <div className="text-xs font-medium text-amber-900 dark:text-amber-300">
                    Still Missing
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs text-amber-800 dark:text-amber-400">
                    {getMissingDataFlags(selectedIncident).map((flag) => (
                      <li key={flag}>· {flag}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Urgency Level
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                    className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                  >
                    <option value="P1">{getPriorityLabel('P1')}</option>
                    <option value="P2">{getPriorityLabel('P2')}</option>
                    <option value="P3">{getPriorityLabel('P3')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Care Guideline
                  </label>
                  <select
                    value={protocolId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setProtocolId(nextId);
                      const found = protocols.find((p) => p.id === nextId);
                      if (found) setPriority(found.defaultPriority);
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                  >
                    <option value="">Standard check</option>
                    {protocols.map((prot) => (
                      <option key={prot.id} value={prot.id}>
                        {prot.code} — {prot.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isPriorityOverridden && (
                <div>
                  <label className="block text-xs font-medium text-amber-800 dark:text-amber-300 mb-1">
                    Why did you change the urgency? (Guideline default:{' '}
                    {getPriorityShortLabel(activeProtocol!.defaultPriority)})
                  </label>
                  <input
                    type="text"
                    required
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Reason for changing urgency..."
                    className="w-full px-3 py-1.5 text-xs bg-amber-50/40 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-md"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Awake / Alert
                  </label>
                  <select
                    value={consciousness}
                    onChange={(e) => setConsciousness(e.target.value as ConsciousnessLevel)}
                    className={`w-full px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border rounded-md ${
                      consciousness === 'Unknown'
                        ? 'border-amber-400'
                        : 'border-slate-200/80 dark:border-white/10'
                    }`}
                  >
                    <option value="Unknown">Not checked</option>
                    <option value="Alert">Awake</option>
                    <option value="Verbal">Voice response</option>
                    <option value="Pain">Touch response</option>
                    <option value="Unresponsive">Unconscious</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Breathing
                  </label>
                  <select
                    value={breathing}
                    onChange={(e) => setBreathing(e.target.value as BreathingStatus)}
                    className={`w-full px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border rounded-md ${
                      breathing === 'Unknown'
                        ? 'border-amber-400'
                        : 'border-slate-200/80 dark:border-white/10'
                    }`}
                  >
                    <option value="Unknown">Not checked</option>
                    <option value="Normal">Normal</option>
                    <option value="Labored">Trouble</option>
                    <option value="Absent">Not breathing</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Bleeding
                  </label>
                  <select
                    value={bleeding}
                    onChange={(e) => setBleeding(e.target.value as BleedingStatus)}
                    className={`w-full px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border rounded-md ${
                      bleeding === 'Unknown'
                        ? 'border-amber-400'
                        : 'border-slate-200/80 dark:border-white/10'
                    }`}
                  >
                    <option value="Unknown">Not checked</option>
                    <option value="None">None</option>
                    <option value="Controlled">Mild</option>
                    <option value="Severe">Heavy</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Patient Age
                  </label>
                  <input
                    type="text"
                    value={patientAge}
                    onChange={(e) => setPatientAge(e.target.value)}
                    placeholder="e.g., 45"
                    className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border rounded-md ${
                      !patientAge.trim() ? 'border-amber-400' : 'border-slate-200/80 dark:border-white/10'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={callerPhone}
                    onChange={(e) => setCallerPhone(e.target.value)}
                    placeholder="Callback #"
                    className={`w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950/60 border rounded-md ${
                      !callerPhone.trim() ? 'border-amber-400' : 'border-slate-200/80 dark:border-white/10'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Landmark
                  </label>
                  <input
                    type="text"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                  />
                </div>
              </div>

              <div className="p-2.5 bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] rounded-md flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">GPS Pin: </span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {formatGpsCoords(incidentCoords)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {incidentCoords && (
                    <>
                      <a
                        href={`https://www.google.com/maps?q=${incidentCoords.lat},${incidentCoords.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[12px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        Maps
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setIncidentCoords(null)}
                        className="text-[12px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </>
                  )}
                  {onRequestDeviceLocation && (
                    <button
                      type="button"
                      onClick={() => onRequestDeviceLocation((c) => setIncidentCoords(c))}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Crosshair className="w-3 h-3" />
                      Use My Location
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="Any updates from caller or crew..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                />
              </div>

              {/* Optional Medical Vitals & History */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowMoreMedical((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  {showMoreMedical ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {showMoreMedical ? 'Hide vitals & history' : 'Add vitals & medical history (optional)'}
                  </span>
                </button>

                {showMoreMedical && (
                  <div className="mt-3 space-y-3">
                    <div className="grid grid-cols-5 gap-1.5">
                      {(
                        [
                          { key: 'bp', label: 'BP' },
                          { key: 'hr', label: 'HR' },
                          { key: 'rr', label: 'Breaths' },
                          { key: 'spo2', label: 'O2 %' },
                          { key: 'painScore', label: 'Pain' },
                        ] as const
                      ).map((v) => (
                        <div key={v.key}>
                          <label className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1">
                            {v.label}
                          </label>
                          <input
                            type="text"
                            value={vitals[v.key]}
                            onChange={(e) =>
                              setVitals((prev) => ({ ...prev, [v.key]: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={sample.allergies}
                        onChange={(e) => setSample((s) => ({ ...s, allergies: e.target.value }))}
                        placeholder="Allergies"
                        className="px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                      />
                      <input
                        type="text"
                        value={sample.medications}
                        onChange={(e) => setSample((s) => ({ ...s, medications: e.target.value }))}
                        placeholder="Medications"
                        className="px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                      />
                      <input
                        type="text"
                        value={sample.pastHistory}
                        onChange={(e) => setSample((s) => ({ ...s, pastHistory: e.target.value }))}
                        placeholder="Conditions"
                        className="px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                      />
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={protocolVerified}
                  onChange={(e) => setProtocolVerified(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Patient checks confirmed</span>
              </label>
            </div>

            <div className="px-5 py-4 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-3">
              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                {savedBanner && 'Saved!'}
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Right: Optional Care Guidelines */}
      <div className="xl:col-span-4 border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200/70 dark:border-white/[0.06] space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Care Guidelines
            </h2>
            <button
              type="button"
              onClick={() => setShowAddProt((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Guideline
            </button>
          </div>
          {protocols.length > 0 && (
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'All' | TriageProtocol['category'])
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] rounded"
            >
              <option value="All">All Types</option>
              <option value="Cardiac">Heart / Chest</option>
              <option value="Trauma">Injury / Bleeding</option>
              <option value="Respiratory">Breathing</option>
              <option value="Neurological">Stroke / Brain</option>
              <option value="Obstetric">Pregnancy / Birth</option>
              <option value="Medical">General Medical</option>
            </select>
          )}
        </div>

        {showAddProt && (
          <form
            onSubmit={handleCreateProtocol}
            className="p-4 border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={pCode}
                onChange={(e) => setPCode(e.target.value)}
                placeholder="Short Code (e.g. HEART-1)"
                className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
              />
              <select
                value={pCategory}
                onChange={(e) => setPCategory(e.target.value as TriageProtocol['category'])}
                className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
              >
                <option value="Cardiac">Heart / Chest</option>
                <option value="Trauma">Injury / Bleeding</option>
                <option value="Respiratory">Breathing</option>
                <option value="Neurological">Stroke / Brain</option>
                <option value="Obstetric">Pregnancy / Birth</option>
                <option value="Medical">General Medical</option>
              </select>
            </div>
            <input
              type="text"
              required
              value={pTitle}
              onChange={(e) => setPTitle(e.target.value)}
              placeholder="Guideline Name"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={pPriority}
                onChange={(e) => setPPriority(e.target.value as PriorityLevel)}
                className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
              >
                <option value="P1">High</option>
                <option value="P2">Medium</option>
                <option value="P3">Low</option>
              </select>
              <select
                value={pUnit}
                onChange={(e) => setPUnit(e.target.value as UnitType)}
                className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
              >
                <option value="ALS">Advanced Care</option>
                <option value="BLS">Standard</option>
                <option value="MICU">Intensive Care</option>
              </select>
              <input
                type="number"
                min={1}
                value={pTargetMin}
                onChange={(e) => setPTargetMin(e.target.value)}
                placeholder="Goal min"
                className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded font-mono"
              />
            </div>
            <textarea
              rows={2}
              required
              value={pCriteria}
              onChange={(e) => setPCriteria(e.target.value)}
              placeholder="When should dispatchers use this guideline?"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
            />
            <input
              type="text"
              value={pChecks}
              onChange={(e) => setPChecks(e.target.value)}
              placeholder="Questions to ask caller (comma-separated)"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
            />
            <textarea
              rows={2}
              value={pInstructions}
              onChange={(e) => setPInstructions(e.target.value)}
              placeholder="First-aid instructions for caller (one per line)"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddProt(false)}
                className="px-2.5 py-1 text-slate-600 dark:text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 rounded font-medium cursor-pointer"
              >
                Save Guideline
              </button>
            </div>
          </form>
        )}

        {filteredProtocols.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No care guidelines added yet. Add your team&apos;s instructions if you want quick checklists during calls.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
            {filteredProtocols.map((prot) => (
              <div key={prot.id} className="p-4 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {prot.code} · {categoryLabels[prot.category]}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className={`${getPriorityColorClass(prot.defaultPriority)} tabular-nums`}>
                      {getPriorityShortLabel(prot.defaultPriority)} · ≤ {prot.targetResponseMin}m
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteProtocol(prot.id)}
                      aria-label={`Remove ${prot.code}`}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{prot.title}</div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{prot.criteria}</p>
                <div className="pt-1 text-[12px] text-slate-600 dark:text-slate-400">
                  Best Ambulance: <span className="font-medium">{getUnitTypeLabel(prot.recommendedUnit)}</span>
                  {prot.requiredChecks.length > 0 && ` · ${prot.requiredChecks.join(', ')}`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
