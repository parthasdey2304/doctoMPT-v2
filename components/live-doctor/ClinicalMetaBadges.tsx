'use client';

import React from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, FileText, ShieldAlert, X } from 'lucide-react';
import type {
  Citation,
  ClinicalDraft,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';
import type { PrescriptionData } from '@/types/consultation';

export function clinicalDraftToPrescriptionData(
  draft: ClinicalDraft
): PrescriptionData {
  return {
    patientId: draft.patientSummary.patientId,
    patientName: draft.patientSummary.name,
    patientAge: draft.patientSummary.ageLabel,
    date: draft.generatedAt.split('T')[0],
    chiefComplaint: draft.chiefComplaint,
    assessmentNotes: draft.clinicalImpression,
    medications: draft.medications.map((m) => ({
      name: m.brandName,
      brandName: m.brandName,
      genericName: m.genericSalt,
      dosage: m.dosage,
      frequency: m.frequency,
      timing: m.timing,
      duration: m.duration,
      reason: m.reason,
      instructions: m.instructions,
    })),
    recommendedTests: draft.recommendedTests,
    advice: draft.advice,
    followUp: draft.followUp,
    doctorName: draft.physicianSignOff.doctorName || undefined,
    clinicName: 'DoctoMPT Clinical Decision Support',
    referenceCode: draft.draftId,
    isDraft: draft.isDraft,
    triageTier: draft.triageTier,
    safetyAlerts: draft.safetyAlerts,
    citations: draft.citations,
    physicianSignOff: draft.physicianSignOff,
  };
}

const TRIAGE_LABELS: Record<TriageTier, { label: string; classes: string }> = {
  self_care: {
    label: 'Triage: Self-Care',
    classes:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700',
  },
  schedule_gp_48h: {
    label: 'Triage: Schedule GP (48h)',
    classes:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700',
  },
  urgent_clinic_today: {
    label: 'Triage: Urgent Clinic Today',
    classes:
      'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  },
  emergency_112_er: {
    label: 'EMERGENCY: Call 112 / ER Now',
    classes:
      'bg-rose-600 text-white border-rose-700 dark:bg-rose-700 dark:text-white',
  },
};

export function TriageTierBadge({ tier }: { tier?: TriageTier | null }) {
  if (!tier) return null;
  const meta = TRIAGE_LABELS[tier] || TRIAGE_LABELS.schedule_gp_48h;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${meta.classes}`}
    >
      {tier === 'emergency_112_er' && <ShieldAlert className="w-3.5 h-3.5" />}
      <span>{meta.label}</span>
    </span>
  );
}

export function SafetyAlertsList({ alerts }: { alerts?: SafetyAlert[] }) {
  if (!alerts || alerts.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {alerts.map((alert) => {
        const isCritical = alert.severity === 'critical' || alert.blocking;
        const isHigh = alert.severity === 'high';
        const style = isCritical
          ? 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/60 dark:border-rose-700 dark:text-rose-200'
          : isHigh
          ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-200'
          : 'bg-sky-50 border-sky-200 text-sky-900 dark:bg-sky-950/40 dark:border-sky-700 dark:text-sky-200';
        return (
          <div
            key={alert.id}
            className={`px-3 py-2 rounded-xl border text-[11px] flex items-start gap-2 ${style}`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap font-bold uppercase text-[10px]">
                <span>{alert.severity}</span>
                <span>·</span>
                <span>{alert.category.replace(/_/g, ' ')}</span>
                {alert.blocking && (
                  <span className="px-1.5 py-px rounded bg-rose-600 text-white text-[9px]">
                    BLOCKING
                  </span>
                )}
              </div>
              <p className="mt-0.5 leading-snug">{alert.message}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CitationsList({ citations }: { citations?: Citation[] }) {
  if (!citations || citations.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
        <BookOpen className="w-3 h-3 text-teal-600 dark:text-teal-400" />
        <span>Clinical Provenance ({citations.length})</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {citations.map((cit) => (
          <span
            key={cit.sourceId}
            title={cit.snippet}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-[10px] text-slate-700 dark:text-neutral-200"
          >
            <span className="font-bold text-teal-700 dark:text-teal-300">
              [{cit.sourceId}]
            </span>
            <span className="truncate max-w-[180px]">{cit.title}</span>
            <span className="text-slate-400">({cit.authority})</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function DraftConfirmationBanner({
  reason,
  isGenerating,
  onConfirm,
  onDismiss,
}: {
  reason: string;
  isGenerating: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="p-3 rounded-2xl border border-teal-400/60 bg-teal-50/95 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 text-xs shadow-md flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <FileText className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Draft Clinical Summary Ready for Confirmation</p>
            <p className="text-[11px] opacity-85">{reason}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-teal-200/50 dark:hover:bg-teal-900/50 cursor-pointer"
          aria-label="Dismiss draft confirmation"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isGenerating}
          onClick={onConfirm}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>
            {isGenerating ? 'Generating Draft...' : 'Confirm & Generate Draft Summary'}
          </span>
        </button>
      </div>
    </div>
  );
}
