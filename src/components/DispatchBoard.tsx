import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Navigation,
  RefreshCw,
  Send,
  ShieldAlert,
  Truck,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  Coordinates,
  HealthFacility,
  Incident,
  IncidentStatus,
  PreArrivalNotification,
  TriageProtocol,
} from '../types/eads.ts';
import {
  calculateDistanceKm,
  calculateNearestAmbulanceAndHospital,
  estimateEtaMinutes,
  formatElapsed,
  formatGpsCoords,
  formatTimeClock,
  getMissingDataFlags,
  getNextWorkflowStatus,
  getPriorityColorClass,
  getPriorityDotClass,
  getPriorityShortLabel,
  getStatusLabel,
  getStatusTextClass,
  getUnitStatusLabel,
  getUnitSuitability,
  getUnitTypeLabel,
} from '../utils/dispatchUtils.ts';
import { LiveDispatchMap } from './LiveDispatchMap.tsx';

interface DispatchBoardProps {
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  protocols: TriageProtocol[];
  nowMs: number;
  searchQuery: string;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onAssignUnit: (incidentId: string, unitId: string, reason?: string) => void;
  onAssignBackupUnit: (incidentId: string, unitId: string) => void;
  onAutoAssignNearest?: (incidentId: string) => void;
  onAdvanceStatus: (incidentId: string, nextStatus: IncidentStatus) => void;
  onEscalateIncident: (incidentId: string, reason: string) => void;
  onCancelIncident: (incidentId: string, reason: string) => void;
  onSetFacility: (incidentId: string, facilityId: string) => void;
  onSendHospitalPreAlert: (
    incidentId: string,
    teamType: PreArrivalNotification['teamType']
  ) => void;
  onSendMdtMessage: (
    incidentId: string,
    text: string,
    direction: 'outbound' | 'inbound'
  ) => void;
  onOpenTriageForIncident: (incidentId: string) => void;
  onOpenIntake: () => void;
  onOpenFleet: () => void;
  deviceCoords?: Coordinates | null;
  onRequestDeviceLocation?: () => void;
}

type FilterMode = 'active' | 'unassigned' | 'flagged' | 'closed';
type InspectorTab = 'dispatch' | 'clinical' | 'updates';

export const DispatchBoard: React.FC<DispatchBoardProps> = ({
  incidents,
  units,
  facilities,
  protocols,
  nowMs,
  searchQuery,
  selectedIncidentId,
  onSelectIncident,
  onAssignUnit,
  onAssignBackupUnit,
  onAutoAssignNearest,
  onAdvanceStatus,
  onEscalateIncident,
  onCancelIncident,
  onSetFacility,
  onSendHospitalPreAlert,
  onSendMdtMessage,
  onOpenTriageForIncident,
  onOpenIntake,
  onOpenFleet,
  deviceCoords,
  onRequestDeviceLocation,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('active');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('dispatch');
  const [showMap, setShowMap] = useState<boolean>(true);
  const [actionMode, setActionMode] = useState<'none' | 'reassign' | 'backup' | 'escalate' | 'cancel'>('none');
  const [actionReason, setActionReason] = useState('');
  const [pendingUnitId, setPendingUnitId] = useState<string>('');
  const [preAlertTeam, setPreAlertTeam] = useState<PreArrivalNotification['teamType']>('General ED');
  const [noteInput, setNoteInput] = useState('');
  const [noteDirection, setNoteDirection] = useState<'outbound' | 'inbound'>('outbound');

  const activeIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'Closed' && i.status !== 'Cancelled'),
    [incidents]
  );

  const waitingCount = useMemo(
    () => activeIncidents.filter((i) => !i.assignedUnitId).length,
    [activeIncidents]
  );

  const missingInfoCount = useMemo(
    () => activeIncidents.filter((i) => getMissingDataFlags(i).length > 0).length,
    [activeIncidents]
  );

  const readyAmbulancesCount = useMemo(
    () => units.filter((u) => u.status === 'Available').length,
    [units]
  );

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents
      .filter((inc) => {
        if (filterMode === 'active') {
          return inc.status !== 'Closed' && inc.status !== 'Cancelled';
        }
        if (filterMode === 'unassigned') {
          return inc.status !== 'Closed' && inc.status !== 'Cancelled' && !inc.assignedUnitId;
        }
        if (filterMode === 'flagged') {
          return (
            inc.status !== 'Closed' &&
            inc.status !== 'Cancelled' &&
            getMissingDataFlags(inc).length > 0
          );
        }
        return inc.status === 'Closed' || inc.status === 'Cancelled';
      })
      .filter((inc) => {
        if (!q) return true;
        return (
          inc.caseNumber.toLowerCase().includes(q) ||
          inc.chiefComplaint.toLowerCase().includes(q) ||
          inc.location.address.toLowerCase().includes(q) ||
          inc.location.sector.toLowerCase().includes(q) ||
          inc.caller.name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pOrder = { P1: 0, P2: 1, P3: 2 };
        if (pOrder[a.triage.priority] !== pOrder[b.triage.priority]) {
          return pOrder[a.triage.priority] - pOrder[b.triage.priority];
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [incidents, filterMode, searchQuery]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? filteredIncidents[0] ?? null,
    [incidents, selectedIncidentId, filteredIncidents]
  );

  const assignedUnit = useMemo(
    () =>
      selectedIncident?.assignedUnitId
        ? units.find((u) => u.id === selectedIncident.assignedUnitId) ?? null
        : null,
    [selectedIncident, units]
  );

  const backupUnit = useMemo(
    () =>
      selectedIncident?.backupUnitId
        ? units.find((u) => u.id === selectedIncident.backupUnitId) ?? null
        : null,
    [selectedIncident, units]
  );

  const selectedProtocol = useMemo(
    () =>
      selectedIncident && selectedIncident.triage.protocolId
        ? protocols.find((p) => p.id === selectedIncident.triage.protocolId) ?? null
        : null,
    [selectedIncident, protocols]
  );

  const candidateUnits = useMemo(() => {
    if (!selectedIncident) return [];
    return units
      .filter(
        (u) =>
          u.status === 'Available' &&
          u.id !== selectedIncident.assignedUnitId &&
          u.id !== selectedIncident.backupUnitId
      )
      .map((u) => {
        const distanceKm = calculateDistanceKm(u.coords, selectedIncident.location.coords);
        const etaMin = estimateEtaMinutes(distanceKm, selectedIncident.triage.priority);
        const suitability = getUnitSuitability(
          u,
          selectedIncident.triage.priority,
          selectedProtocol?.recommendedUnit
        );
        return { unit: u, distanceKm, etaMin, suitability };
      })
      .sort((a, b) => {
        if (a.suitability.rank !== b.suitability.rank) {
          return a.suitability.rank - b.suitability.rank;
        }
        if (a.distanceKm !== null && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm;
        }
        return 0;
      });
  }, [selectedIncident, units, selectedProtocol]);

  const autoDispatchPlan = useMemo(() => {
    if (!selectedIncident) return null;
    return calculateNearestAmbulanceAndHospital(
      selectedIncident.location.coords,
      units,
      facilities,
      selectedIncident.triage.priority,
      selectedProtocol?.recommendedUnit
    );
  }, [selectedIncident, units, facilities, selectedProtocol]);

  const missingFlags = useMemo(
    () => (selectedIncident ? getMissingDataFlags(selectedIncident) : []),
    [selectedIncident]
  );

  const nextStatus = selectedIncident ? getNextWorkflowStatus(selectedIncident.status) : null;

  const submitAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;
    const reason = actionReason.trim();

    if (actionMode === 'escalate' && reason) {
      onEscalateIncident(selectedIncident.id, reason);
    } else if (actionMode === 'cancel' && reason) {
      onCancelIncident(selectedIncident.id, reason);
    } else if (actionMode === 'reassign' && pendingUnitId && reason) {
      onAssignUnit(selectedIncident.id, pendingUnitId, reason);
    } else if (actionMode === 'backup' && pendingUnitId) {
      onAssignBackupUnit(selectedIncident.id, pendingUnitId);
    }
    setActionMode('none');
    setActionReason('');
    setPendingUnitId('');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident || !noteInput.trim()) return;
    onSendMdtMessage(selectedIncident.id, noteInput.trim(), noteDirection);
    setNoteInput('');
  };

  return (
    <div className="space-y-5">
      {/* Live operations overview */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-brand-500/10 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Active calls
              </div>
              <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 tabular-nums dark:text-white">
                {activeIncidents.length}
              </div>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 dark:bg-brand-400/10 dark:text-brand-300 dark:ring-brand-400/15">
              <Zap className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`relative mt-3 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium ${
              activeIncidents.filter((i) => i.triage.priority === 'P1').length > 0
                ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                activeIncidents.filter((i) => i.triage.priority === 'P1').length > 0
                  ? 'bg-red-500'
                  : 'bg-emerald-500'
              }`}
            />
            {activeIncidents.filter((i) => i.triage.priority === 'P1').length} high urgency
          </div>
        </div>

        <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-amber-500/10 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Waiting for ambulance
              </div>
              <div
                className={`mt-2 font-display text-3xl font-bold leading-none tracking-tight tabular-nums ${
                  waitingCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {waitingCount}
              </div>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/15">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`relative mt-3 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium ${
              waitingCount > 0
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                waitingCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
            />
            {waitingCount > 0 ? 'Need assignment' : 'All calls assigned'}
          </div>
        </div>

        <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-emerald-500/10 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Available ambulances
              </div>
              <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-emerald-700 tabular-nums dark:text-emerald-400">
                {readyAmbulancesCount}
              </div>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/15">
              <Truck className="h-4 w-4" />
            </span>
          </div>
          <div className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-100/80 px-2 py-1 text-[11px] font-medium text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            of {units.length} total units
          </div>
        </div>

        <div className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-sky-500/10 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Missing details
              </div>
              <div
                className={`mt-2 font-display text-3xl font-bold leading-none tracking-tight tabular-nums ${
                  missingInfoCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {missingInfoCount}
              </div>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-100 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/15">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`relative mt-3 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium ${
              missingInfoCount > 0
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                missingInfoCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
            />
            {missingInfoCount > 0 ? 'Calls to check' : 'All details complete'}
          </div>
        </div>
      </div>

      {/* Friendly Quick-Start Guide when system is fresh/empty */}
      {incidents.length === 0 && (units.length === 0 || facilities.length === 0) && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-white">
                Get started in 3 quick steps
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Set up your ambulances and hospitals once, then log and track real emergency calls as they come in.
              </p>
            </div>
            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-brand-700 ring-1 ring-brand-100 dark:bg-brand-400/10 dark:text-brand-300 dark:ring-brand-400/15">
              Setup checklist
            </span>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col justify-between rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 dark:border-white/[0.06] dark:bg-white/[0.03]">
              <div>
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 font-mono text-[12px] font-semibold text-white shadow-sm">
                  1
                </span>
                <div className="mt-3 text-xs font-semibold text-slate-900 dark:text-white">
                  Add an ambulance
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {units.length > 0
                    ? `${units.length} ambulance(s) added.`
                    : 'Enter vehicle name, care level, and crew members.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenFleet}
                className="mt-3 self-start rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:text-brand-300 cursor-pointer"
              >
                {units.length > 0 ? 'Manage ambulances' : 'Add ambulance'}
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 dark:border-white/[0.06] dark:bg-white/[0.03]">
              <div>
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 font-mono text-[12px] font-semibold text-white shadow-sm">
                  2
                </span>
                <div className="mt-3 text-xs font-semibold text-slate-900 dark:text-white">
                  Add a hospital
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {facilities.length > 0
                    ? `${facilities.length} hospital(s) added.`
                    : 'Add nearby hospitals or clinics where patients are taken.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenFleet}
                className="mt-3 self-start rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:text-brand-300 cursor-pointer"
              >
                {facilities.length > 0 ? 'Manage hospitals' : 'Add hospital'}
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-brand-200/70 bg-brand-50/60 p-4 dark:border-brand-500/20 dark:bg-brand-400/[0.06]">
              <div>
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 font-mono text-[12px] font-semibold text-white shadow-sm">
                  3
                </span>
                <div className="mt-3 text-xs font-semibold text-slate-900 dark:text-white">
                  Log an emergency call
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Record what happened, where they are, and send the nearest ambulance.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenIntake}
                className="mt-3 self-start rounded-lg bg-gradient-to-br from-brand-700 to-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-brand-950/20 hover:from-brand-600 hover:to-brand-500 cursor-pointer"
              >
                New emergency call
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar & Optional Map Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200/70 bg-slate-100/70 p-1 dark:border-white/[0.06] dark:bg-white/[0.04]">
          {(
            [
              { key: 'active', label: `Active (${activeIncidents.length})` },
              { key: 'unassigned', label: `Waiting (${waitingCount})` },
              { key: 'flagged', label: `Needs Info (${missingInfoCount})` },
              {
                key: 'closed',
                label: `Finished (${incidents.filter((i) => i.status === 'Closed' || i.status === 'Cancelled').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterMode(tab.key)}
              className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-all cursor-pointer sm:px-3 sm:text-xs ${
                filterMode === tab.key
                  ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200/60 dark:bg-white/10 dark:text-brand-300 dark:ring-white/10'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-brand-500/40 dark:hover:text-brand-300 cursor-pointer"
        >
          <MapIcon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {showMap && (
          <motion.div
            key="live-map-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <LiveDispatchMap
              incidents={incidents}
              units={units}
              facilities={facilities}
              selectedIncidentId={selectedIncident?.id ?? null}
              selectedUnitId={assignedUnit?.id ?? null}
              onSelectIncident={(id) => onSelectIncident(id)}
              deviceCoords={deviceCoords}
              onRequestDeviceLocation={onRequestDeviceLocation}
              heightClass="h-72"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Split View */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Call List */}
        <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 xl:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-3.5 dark:border-white/[0.06]">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 dark:bg-brand-400/10 dark:text-brand-300 dark:ring-brand-400/15">
                <BellRing className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Emergency calls
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Sorted by urgency, then most recent
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-slate-100/80 px-2.5 py-1 font-mono text-[11px] text-slate-500 tabular-nums dark:bg-white/[0.06] dark:text-slate-300">
              {filteredIncidents.length} shown
            </span>
          </div>

          {filteredIncidents.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {incidents.length === 0
                  ? 'No emergency calls yet.'
                  : 'No calls match this filter.'}
              </p>
              <button
                type="button"
                onClick={onOpenIntake}
                className="px-4 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 transition-colors cursor-pointer"
              >
                Log New Emergency Call
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500">
                    <th className="py-2.5 px-4">Call # & Urgency</th>
                    <th className="py-2.5 px-3">Emergency & Address</th>
                    <th className="py-2.5 px-3">Ambulance & Hospital</th>
                    <th className="py-2.5 px-4 text-right">Status & Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05] text-xs">
                  {filteredIncidents.map((inc) => {
                    const isSelected = selectedIncident?.id === inc.id;
                    const unit = inc.assignedUnitId
                      ? units.find((u) => u.id === inc.assignedUnitId)
                      : null;
                    const backup = inc.backupUnitId
                      ? units.find((u) => u.id === inc.backupUnitId)
                      : null;
                    const fac = inc.destinationFacilityId
                      ? facilities.find((f) => f.id === inc.destinationFacilityId)
                      : null;
                    const flags = getMissingDataFlags(inc);

                    return (
                      <motion.tr
                        key={inc.id}
                        layout="position"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18 }}
                        onClick={() => {
                          onSelectIncident(inc.id);
                          setActionMode('none');
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-brand-50/70 shadow-[inset_3px_0_0_0_var(--color-brand-500)] dark:bg-brand-400/[0.07]'
                            : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                            {inc.caseNumber}
                          </div>
                          <div
                            className={`mt-1 inline-flex items-center gap-1.5 text-xs ${getPriorityColorClass(
                              inc.triage.priority
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${getPriorityDotClass(
                                inc.triage.priority
                              )}`}
                            />
                            <span>{getPriorityShortLabel(inc.triage.priority)}</span>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top max-w-[260px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {inc.chiefComplaint}
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400 truncate">
                            {inc.location.address}
                            {inc.location.sector ? ` · ${inc.location.sector}` : ''}
                            {inc.source === 'patient' ? ' · Patient App' : ''}
                            {inc.callSynced && (
                              <span className="text-blue-700 dark:text-blue-400 font-medium">
                                {' '}· Phone Call
                              </span>
                            )}
                            {inc.sosUrgent && (
                              <span className="text-red-700 dark:text-red-400 font-semibold">
                                {' '}· 1-Tap SOS
                              </span>
                            )}
                          </div>
                          {flags.length > 0 &&
                            inc.status !== 'Closed' &&
                            inc.status !== 'Cancelled' && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-amber-700 dark:text-amber-400 font-medium">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>{flags.length} details missing</span>
                              </div>
                            )}
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {unit ? (
                              <span>
                                {unit.callsign}
                                {backup ? ` + ${backup.callsign}` : ''}
                              </span>
                            ) : (
                              <span className="text-red-700 dark:text-red-400">
                                Needs ambulance
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
                            {fac ? fac.shortName : 'Hospital not set'}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className={getStatusTextClass(inc.status)}>
                            {getStatusLabel(inc.status)}
                          </div>
                          <div className="mt-0.5 font-mono text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatElapsed(inc.createdAt, nowMs)}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Simple Call Action Panel */}
        <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 xl:col-span-5">
          {!selectedIncident ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/[0.06] dark:text-slate-500">
                <BellRing className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No call selected</p>
              <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">
                Pick any call from the queue to assign an ambulance, update its status, or review notes.
              </p>
            </div>
          ) : (
            <motion.div
              key={selectedIncident.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.16 }}
            >
              <div className="p-5 border-b border-slate-200/70 dark:border-white/[0.06]">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {selectedIncident.caseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={getPriorityColorClass(selectedIncident.triage.priority)}>
                        {getPriorityShortLabel(selectedIncident.triage.priority)} Urgency
                      </span>
                      {selectedIncident.source === 'patient' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-700 dark:text-blue-400 font-medium">
                            From Patient App
                          </span>
                        </>
                      )}
                      {selectedIncident.callSynced && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-700 dark:text-blue-400 font-medium">
                            Phone Call Synced
                          </span>
                        </>
                      )}
                      {selectedIncident.sosUrgent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-700 dark:text-red-400 font-semibold">
                            1-Tap SOS
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                      {selectedIncident.chiefComplaint}
                    </h3>
                  </div>

                  <span
                    className={`text-xs whitespace-nowrap shrink-0 ${getStatusTextClass(
                      selectedIncident.status
                    )}`}
                  >
                    {getStatusLabel(selectedIncident.status)}
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Caller</div>
                    <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {selectedIncident.caller.name}
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                      {selectedIncident.caller.phone || 'No phone given'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Address &amp; GPS</div>
                    <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {selectedIncident.location.address}
                    </div>
                    {selectedIncident.location.sector && (
                      <div className="text-slate-600 dark:text-slate-400">
                        {selectedIncident.location.sector}
                      </div>
                    )}
                    {selectedIncident.location.coords ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
                        <span className="inline-flex items-center gap-1 font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {formatGpsCoords(selectedIncident.location.coords)}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${selectedIncident.location.coords.lat},${selectedIncident.location.coords.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-400 hover:underline font-medium"
                        >
                          Open in Maps
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-amber-700 dark:text-amber-400">
                        <span>No GPS pin yet</span>
                        <button
                          type="button"
                          onClick={() => onOpenTriageForIncident(selectedIncident.id)}
                          className="font-medium underline cursor-pointer"
                        >
                          Add GPS Pin
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] px-3 overflow-x-auto">
                {(
                  [
                    { key: 'dispatch', label: 'Assign & Track' },
                    {
                      key: 'clinical',
                      label: `Patient Info${missingFlags.length > 0 ? ` (${missingFlags.length})` : ''}`,
                    },
                    {
                      key: 'updates',
                      label: `Updates & History (${selectedIncident.auditTrail.length})`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setInspectorTab(t.key)}
                    className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      inspectorTab === t.key
                        ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {inspectorTab === 'dispatch' && (
                <div className="p-5 space-y-4">
                  {selectedIncident.status !== 'Closed' &&
                  selectedIncident.status !== 'Cancelled' ? (
                    <>
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Ambulance Assigned
                        </div>
                        {assignedUnit && !backupUnit && candidateUnits.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionMode(actionMode === 'backup' ? 'none' : 'backup');
                              setPendingUnitId('');
                            }}
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            + Add 2nd Ambulance
                          </button>
                        )}
                      </div>

                      {assignedUnit ? (
                        <div className="space-y-2">
                          <div className="p-3 bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] rounded-md flex items-center justify-between gap-3">
                            <div className="text-xs">
                              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                <Truck className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                                <span>{assignedUnit.callsign}</span>
                                <span className="text-slate-400">·</span>
                                <span>{assignedUnit.crew.leadParamedic}</span>
                              </div>
                              <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                                {getUnitTypeLabel(assignedUnit.type)} · {getUnitStatusLabel(assignedUnit.status)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setActionMode(actionMode === 'reassign' ? 'none' : 'reassign')
                              }
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-100/80 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3 inline mr-1" />
                              Switch
                            </button>
                          </div>

                          {backupUnit && (
                            <div className="px-3 py-2 bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] rounded-md flex items-center justify-between text-xs">
                              <span>
                                2nd Ambulance: <strong>{backupUnit.callsign}</strong> ({backupUnit.crew.leadParamedic})
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {getUnitStatusLabel(backupUnit.status)}
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {autoDispatchPlan?.unit && (
                            <div className="p-3 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-md flex flex-wrap items-center justify-between gap-3">
                              <div className="min-w-0 text-xs">
                                <div className="font-semibold text-blue-950 dark:text-blue-100 flex items-center gap-1.5">
                                  <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                  Auto-Assign Nearest (Ambulance + Hospital)
                                </div>
                                <div className="mt-0.5 text-blue-800 dark:text-blue-300">
                                  Ambulance: <strong>{autoDispatchPlan.unit.callsign}</strong> ({autoDispatchPlan.unitDistanceKm !== null ? `${autoDispatchPlan.unitDistanceKm} km` : 'stationed'} away)
                                  {autoDispatchPlan.facility && (
                                    <> → Hospital: <strong>{autoDispatchPlan.facility.name}</strong>
                                      {autoDispatchPlan.facilityDistanceKm !== null ? ` (${autoDispatchPlan.facilityDistanceKm} km)` : ''}
                                    </>
                                  )}
                                </div>
                              </div>
                              {onAutoAssignNearest && (
                                <button
                                  type="button"
                                  onClick={() => onAutoAssignNearest(selectedIncident.id)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                                >
                                  Auto-Assign Both
                                </button>
                              )}
                            </div>
                          )}

                          {candidateUnits.length === 0 ? (
                            <div className="p-3 border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/40 rounded text-xs text-amber-900 dark:text-amber-300 flex items-center justify-between gap-3">
                              <span>No ready ambulances available.</span>
                              <button
                                type="button"
                                onClick={onOpenFleet}
                                className="px-2.5 py-1 text-xs font-medium bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 rounded whitespace-nowrap cursor-pointer"
                              >
                                Add Ambulance
                              </button>
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06] border border-slate-200/70 dark:border-white/[0.06] rounded-md overflow-hidden">
                              {candidateUnits
                                .slice(0, 4)
                                .map(({ unit, distanceKm, etaMin, suitability }) => {
                                  const isAutoNearest = autoDispatchPlan?.unit?.id === unit.id;
                                  return (
                                    <div
                                      key={unit.id}
                                      className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-white/[0.05]/50"
                                    >
                                      <div className="min-w-0 text-xs">
                                        <div className="flex items-center gap-2">
                                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                                            {unit.callsign}
                                          </span>
                                          {isAutoNearest && (
                                            <span className="px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200 rounded">
                                              Nearest
                                            </span>
                                          )}
                                          <span className="text-slate-500 dark:text-slate-400">
                                            {getUnitTypeLabel(unit.type)}
                                          </span>
                                          <span className="text-slate-300 dark:text-slate-700">·</span>
                                          <span
                                            className={
                                              suitability.label === 'Best Match'
                                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                                : 'text-slate-600 dark:text-slate-400'
                                            }
                                          >
                                            {suitability.label}
                                          </span>
                                        </div>
                                        <div className="mt-0.5 text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                          {distanceKm !== null
                                            ? `${distanceKm} km away (~${etaMin} min) · `
                                            : ''}
                                          Crew: {unit.crew.leadParamedic}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => onAssignUnit(selectedIncident.id, unit.id)}
                                        className="px-3 py-1.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded hover:from-brand-600 hover:to-brand-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        Send
                                      </button>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      )}

                      {(actionMode === 'reassign' || actionMode === 'backup') && (
                        <form
                          onSubmit={submitAction}
                          className="p-3 border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.05] rounded-md space-y-2.5"
                        >
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {actionMode === 'reassign'
                              ? 'Switch to Another Ambulance'
                              : 'Send a 2nd Ambulance'}
                          </div>
                          <select
                            value={pendingUnitId}
                            onChange={(e) => setPendingUnitId(e.target.value)}
                            required
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                          >
                            <option value="">Choose an available ambulance...</option>
                            {candidateUnits.map(({ unit, distanceKm }) => (
                              <option key={unit.id} value={unit.id}>
                                {unit.callsign} ({getUnitTypeLabel(unit.type)})
                                {distanceKm !== null ? ` — ${distanceKm} km away` : ''}
                              </option>
                            ))}
                          </select>
                          {actionMode === 'reassign' && (
                            <input
                              type="text"
                              value={actionReason}
                              onChange={(e) => setActionReason(e.target.value)}
                              placeholder="Why are you switching ambulances?"
                              required
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                            />
                          )}
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setActionMode('none')}
                              className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                            >
                              Back
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded cursor-pointer"
                            >
                              Confirm
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Hospital Selection */}
                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Destination Hospital
                          </label>
                          <div className="flex items-center gap-2">
                            {autoDispatchPlan?.facility &&
                              selectedIncident.destinationFacilityId !== autoDispatchPlan.facility.id && (
                                <button
                                  type="button"
                                  onClick={() => onSetFacility(selectedIncident.id, autoDispatchPlan.facility!.id)}
                                  className="whitespace-nowrap text-[12px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  Use nearest{autoDispatchPlan.facilityDistanceKm !== null ? ` · ${autoDispatchPlan.facilityDistanceKm} km` : ''}
                                </button>
                              )}
                            {facilities.length === 0 && (
                              <button
                                type="button"
                                onClick={onOpenFleet}
                                className="text-[12px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                + Add Hospitals
                              </button>
                            )}
                          </div>
                        </div>
                        <select
                          value={selectedIncident.destinationFacilityId ?? ''}
                          onChange={(e) => onSetFacility(selectedIncident.id, e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md"
                        >
                          <option value="">
                            {facilities.length === 0
                              ? 'No hospitals added yet'
                              : autoDispatchPlan?.facility
                              ? `Auto: Nearest Hospital (${autoDispatchPlan.facility.name}${
                                  autoDispatchPlan.facilityDistanceKm !== null
                                    ? ` · ${autoDispatchPlan.facilityDistanceKm} km`
                                    : ''
                                })`
                              : 'Choose destination hospital...'}
                          </option>
                          {facilities.map((fac) => {
                            const isNearest = autoDispatchPlan?.facility?.id === fac.id;
                            const dist = calculateDistanceKm(
                              selectedIncident.location.coords,
                              fac.coords
                            );
                            return (
                              <option
                                key={fac.id}
                                value={fac.id}
                                disabled={fac.readiness === 'Divert'}
                              >
                                {isNearest ? '★ [Nearest] ' : ''}
                                {fac.name} ({fac.availableEdBays} open beds
                                {dist !== null ? ` · ${dist} km` : ''})
                              </option>
                            );
                          })}
                        </select>

                        {selectedIncident.destinationFacilityId && (
                          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] rounded-md">
                            {selectedIncident.preArrivalAlert ? (
                              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                                <BellRing className="w-3.5 h-3.5" />
                                <span>
                                  Hospital notified ({selectedIncident.preArrivalAlert.teamType}) at{' '}
                                  {formatTimeClock(selectedIncident.preArrivalAlert.sentAt)}
                                </span>
                              </div>
                            ) : (
                              <>
                                <select
                                  value={preAlertTeam}
                                  onChange={(e) =>
                                    setPreAlertTeam(
                                      e.target.value as PreArrivalNotification['teamType']
                                    )
                                  }
                                  className="px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                                >
                                  <option value="General ED">General Emergency</option>
                                  <option value="Trauma">Trauma Care</option>
                                  <option value="STEMI">Heart / Cardiac</option>
                                  <option value="Stroke">Stroke Care</option>
                                  <option value="OB">Maternity / Birth</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSendHospitalPreAlert(selectedIncident.id, preAlertTeam)
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                                >
                                  <BellRing className="w-3 h-3" />
                                  Notify Hospital
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Step-by-Step Status Buttons */}
                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          {nextStatus &&
                            (selectedIncident.assignedUnitId || nextStatus === 'Closed') && (
                              <button
                                type="button"
                                onClick={() => onAdvanceStatus(selectedIncident.id, nextStatus)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {nextStatus === 'Closed' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Navigation className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {nextStatus === 'Closed'
                                    ? 'Complete Call'
                                    : `Mark ${getStatusLabel(nextStatus)}`}
                                </span>
                              </button>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                          {selectedIncident.triage.priority !== 'P1' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActionMode(actionMode === 'escalate' ? 'none' : 'escalate');
                                setActionReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-md hover:bg-amber-100 dark:hover:bg-amber-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>Make High Urgency</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setActionMode(actionMode === 'cancel' ? 'none' : 'cancel');
                              setActionReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Cancel Call</span>
                          </button>
                        </div>
                      </div>

                      {(actionMode === 'escalate' || actionMode === 'cancel') && (
                        <form
                          onSubmit={submitAction}
                          className="p-3 border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.05] rounded-md space-y-2"
                        >
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {actionMode === 'escalate'
                              ? 'Upgrade Call to High Urgency'
                              : 'Cancel Call & Free Up Ambulance'}
                          </div>
                          <input
                            type="text"
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            placeholder="Write a brief reason..."
                            required
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setActionMode('none')}
                              className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                            >
                              Back
                            </button>
                            <button
                              type="submit"
                              className={`px-3 py-1.5 text-xs font-medium text-white rounded cursor-pointer ${
                                actionMode === 'escalate'
                                  ? 'bg-amber-700 hover:bg-amber-800'
                                  : 'bg-red-700 hover:bg-red-800'
                              }`}
                            >
                              Confirm
                            </button>
                          </div>
                        </form>
                      )}
                    </>
                  ) : (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      This call is {getStatusLabel(selectedIncident.status).toLowerCase()}.
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'clinical' && (
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Patient Checks
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenTriageForIncident(selectedIncident.id)}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Update Patient Details</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2">
                    <div>
                      Awake/Alert:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {selectedIncident.triage.consciousness}
                      </strong>{' '}
                      · Breathing:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {selectedIncident.triage.breathing}
                      </strong>{' '}
                      · Bleeding:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {selectedIncident.triage.bleeding}
                      </strong>
                    </div>
                    <div>
                      Age:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {selectedIncident.triage.patientAge || 'Not added'}
                      </strong>
                      {selectedIncident.triage.sample.allergies && (
                        <>
                          {' '}
                          · Allergies:{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {selectedIncident.triage.sample.allergies}
                          </strong>
                        </>
                      )}
                    </div>
                    {(selectedIncident.triage.vitals.bp ||
                      selectedIncident.triage.vitals.hr ||
                      selectedIncident.triage.vitals.spo2) && (
                      <div className="font-mono text-[12px] pt-1 text-slate-700 dark:text-slate-300">
                        Vitals: BP {selectedIncident.triage.vitals.bp || '--'} · HR{' '}
                        {selectedIncident.triage.vitals.hr || '--'} · Oxygen{' '}
                        {selectedIncident.triage.vitals.spo2 || '--'}
                      </div>
                    )}
                    {selectedIncident.triage.clinicalNotes && (
                      <p className="pt-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                        Notes: {selectedIncident.triage.clinicalNotes}
                      </p>
                    )}
                  </div>

                  {missingFlags.length > 0 && (
                    <div className="p-3 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-amber-900 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Missing Info ({missingFlags.length})</span>
                      </div>
                      <ul className="mt-1.5 space-y-0.5 text-xs text-amber-800 dark:text-amber-400">
                        {missingFlags.map((flag) => (
                          <li key={flag}>· {flag}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'updates' && (
                <div className="p-5 space-y-4">
                  {/* Crew Messages */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                      Crew & Dispatch Notes
                    </div>
                    {selectedIncident.status !== 'Closed' &&
                      selectedIncident.status !== 'Cancelled' && (
                        <form onSubmit={handleNoteSubmit} className="space-y-2">
                          <div className="flex items-center gap-2">
                            <select
                              value={noteDirection}
                              onChange={(e) =>
                                setNoteDirection(e.target.value as 'outbound' | 'inbound')
                              }
                              className="px-2 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="outbound">Message to Patient / Crew</option>
                              <option value="inbound">Update from Crew</option>
                            </select>
                            <input
                              type="text"
                              value={noteInput}
                              onChange={(e) => setNoteInput(e.target.value)}
                              placeholder="Type message or update..."
                              className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              Add
                            </button>
                          </div>
                        </form>
                      )}
                  </div>

                  {/* Combined Timeline */}
                  <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-2.5 max-h-64 overflow-y-auto">
                    {[...selectedIncident.auditTrail].reverse().map((entry) => (
                      <div
                        key={entry.id}
                        className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2 last:border-b-0"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {entry.actor}
                          </span>
                          <span className="font-mono tabular-nums inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatTimeClock(entry.timestamp)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-700 dark:text-slate-300">{entry.details}</p>
                        {entry.reason && (
                          <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                            Reason: {entry.reason}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
};
