import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  AmbulanceUnit,
  AuditLogEntry,
  HealthFacility,
  Incident,
  TriageProtocol,
} from '../types/eads.ts';
import {
  formatTimeClock,
  getCompletenessScore,
  getPriorityShortLabel,
  getSlaStatus,
} from '../utils/dispatchUtils.ts';

interface AnalyticsViewProps {
  incidents: Incident[];
  units: AmbulanceUnit[];
  facilities: HealthFacility[];
  protocols: TriageProtocol[];
  nowMs: number;
  onExportAuditJson: () => void;
  onExportAuditCsv: () => void;
}

const ACTION_LABELS: Record<AuditLogEntry['action'], string> = {
  INTAKE_CREATED: 'Call Logged',
  TRIAGE_UPDATED: 'Checks Updated',
  UNIT_ASSIGNED: 'Ambulance Sent',
  UNIT_REASSIGNED: 'Ambulance Switched',
  BACKUP_ASSIGNED: 'Backup Sent',
  STATUS_UPDATED: 'Status Updated',
  ESCALATED: 'Marked High Urgency',
  FACILITY_ASSIGNED: 'Hospital Chosen',
  HOSPITAL_PREALERT: 'Hospital Notified',
  MDT_DISPATCH: 'Note to Crew',
  MDT_CREW_REPORT: 'Crew Update',
  PATIENT_MESSAGE: 'Patient Message',
  LOCATION_SHARED: 'GPS Location Shared',
  CALL_LOGGED: 'Phone Call Logged',
  CANCELLED: 'Call Cancelled',
  CASE_CLOSED: 'Call Completed',
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  incidents,
  units,
  facilities,
  protocols,
  nowMs,
  onExportAuditJson,
  onExportAuditCsv,
}) => {
  const [auditFilter, setAuditFilter] = useState<'ALL' | AuditLogEntry['action']>('ALL');

  const priorityBreakdown = useMemo(() => {
    return (['P1', 'P2', 'P3'] as const).map((lvl) => {
      const list = incidents.filter((i) => i.triage.priority === lvl);
      const compliant = list.filter(
        (i) => getSlaStatus(i, nowMs, protocols).label !== 'Breached'
      ).length;
      return {
        level: lvl,
        label: getPriorityShortLabel(lvl),
        count: list.length,
        compliantPct: list.length > 0 ? Math.round((compliant / list.length) * 100) : null,
      };
    });
  }, [incidents, nowMs, protocols]);

  const sectorLoad = useMemo(() => {
    const counts = new Map<string, number>();
    incidents.forEach((inc) => {
      const key = inc.location.sector.trim() || 'Other / Unspecified Area';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    const list = Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
    const maxCount = Math.max(1, ...list.map((s) => s.count));
    return list
      .map((s) => ({ ...s, widthPct: Math.round((s.count / maxCount) * 100) }))
      .sort((a, b) => b.count - a.count);
  }, [incidents]);

  const avgCompleteness = useMemo(() => {
    if (incidents.length === 0) return null;
    const sum = incidents.reduce((acc, inc) => acc + getCompletenessScore(inc), 0);
    return Math.round(sum / incidents.length);
  }, [incidents]);

  const utilizationPct = useMemo(() => {
    const inService = units.filter((u) => u.status !== 'Out of Service');
    if (inService.length === 0) return null;
    const busy = inService.filter((u) => u.activeIncidentId !== null).length;
    return Math.round((busy / inService.length) * 100);
  }, [units]);

  const totalAvailableEdBays = useMemo(
    () => facilities.reduce((acc, f) => acc + f.availableEdBays, 0),
    [facilities]
  );

  const masterAuditLedger = useMemo(() => {
    const entries = incidents.flatMap((inc) =>
      inc.auditTrail.map((entry) => ({
        ...entry,
        caseNumber: inc.caseNumber,
        priority: inc.triage.priority,
      }))
    );
    return entries
      .filter((e) => (auditFilter === 'ALL' ? true : e.action === auditFilter))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [incidents, auditFilter]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
            Total calls
          </div>
          <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 tabular-nums dark:text-white">
            {incidents.length}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-100/80 px-2 py-1 text-[11px] font-medium text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
            Across all history
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
            Fleet utilisation
          </div>
          <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 tabular-nums dark:text-white">
            {utilizationPct === null ? '--' : `${utilizationPct}%`}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
            Ambulances busy
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
            Details complete
          </div>
          <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-emerald-700 tabular-nums dark:text-emerald-400">
            {avgCompleteness === null ? '--' : `${avgCompleteness}%`}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Intake quality
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-white/[0.07] dark:bg-slate-900/80 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
            Open hospital beds
          </div>
          <div className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 tabular-nums dark:text-white">
            {facilities.length === 0 ? '--' : totalAvailableEdBays}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 dark:bg-brand-400/10 dark:text-brand-300">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
            Ready to receive
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Calls by Urgency
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              How many calls were logged at each urgency level and met response times.
            </p>
          </div>
          <div className="space-y-3.5">
            {priorityBreakdown.map((item) => (
              <div key={item.level} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {item.label} Urgency ({item.count} {item.count === 1 ? 'call' : 'calls'})
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {item.compliantPct === null ? '--' : `${item.compliantPct}% on time`}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100/80 dark:bg-white/[0.06] rounded-full overflow-hidden">
                  <div
                    style={{ width: `${item.compliantPct ?? 0}%` }}
                    className={`h-full rounded-full ${
                      item.level === 'P1'
                        ? 'bg-gradient-to-r from-red-600 to-rose-400'
                        : item.level === 'P2'
                        ? 'bg-gradient-to-r from-amber-500 to-amber-400'
                        : 'bg-gradient-to-r from-sky-600 to-blue-400'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>

          {protocols.length > 0 && (
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/[0.06]">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Care Guidelines Used
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {protocols.map((prot) => {
                  const count = incidents.filter((i) => i.triage.protocolId === prot.id).length;
                  return (
                    <div
                      key={prot.id}
                      className="flex items-center justify-between py-1 px-2 bg-slate-50/70 dark:bg-white/[0.04] rounded border border-slate-200/70 dark:border-white/[0.06]"
                    >
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {prot.code}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Calls by Area
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Number of emergency calls logged in each neighborhood or area.
            </p>
          </div>
          {sectorLoad.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No calls logged yet.
            </div>
          ) : (
            <div className="space-y-3">
              {sectorLoad.map((sec) => (
                <div key={sec.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300">{sec.name}</span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {sec.count}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100/80 dark:bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${sec.widthPct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Activity History */}
      <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Activity History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete log of everything done across all calls.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value as 'ALL' | AuditLogEntry['action'])}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
            >
              <option value="ALL">All Activities</option>
              {(Object.keys(ACTION_LABELS) as AuditLogEntry['action'][]).map((key) => (
                <option key={key} value={key}>
                  {ACTION_LABELS[key]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onExportAuditCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download CSV
            </button>
            <button
              type="button"
              onClick={onExportAuditJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON
            </button>
          </div>
        </div>

        {masterAuditLedger.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No activity recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-white/[0.06] bg-slate-50/80 dark:bg-white/[0.02] text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500">
                  <th className="py-2.5 px-5">Time</th>
                  <th className="py-2.5 px-3">Call #</th>
                  <th className="py-2.5 px-3">Activity</th>
                  <th className="py-2.5 px-3">What Happened</th>
                  <th className="py-2.5 px-5 text-right">Updated By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05] text-xs">
                {masterAuditLedger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                    <td className="py-2.5 px-5 font-mono text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {formatTimeClock(entry.timestamp)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap tabular-nums">
                      {entry.caseNumber}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {ACTION_LABELS[entry.action] ?? entry.action}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                      <div>{entry.details}</div>
                      {entry.reason && (
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">
                          Reason: {entry.reason}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-5 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {entry.actor}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
