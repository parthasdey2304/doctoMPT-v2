'use client';

import React, { useState } from 'react';
import { CheckCircle2, Loader2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import type { ClientAuthUser } from '@/hooks/useAuthSession';
import type { Encounter, PhysicianSignOff } from '@/lib/schemas/clinical-core';

interface ClinicianSignOffPanelProps {
  encounterId: string;
  currentSignOff?: PhysicianSignOff | null;
  authUser: ClientAuthUser | null;
  onSignedOff: (updatedEncounter: Encounter) => void;
}

export function ClinicianSignOffPanel({
  encounterId,
  currentSignOff,
  authUser,
  onSignedOff,
}: ClinicianSignOffPanelProps) {
  const [notes, setNotes] = useState(currentSignOff?.notes || '');
  const [submitting, setSubmitting] = useState<'approved' | 'rejected' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isClinician = authUser?.role === 'doctor' || authUser?.role === 'admin';
  const status = currentSignOff?.status || 'pending_review';

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    setError(null);
    setSubmitting(decision);
    try {
      const res = await fetch(
        `/api/clinical-core/encounters/${encodeURIComponent(encounterId)}/signoff`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: decision,
            notes: notes.trim() || null,
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Clinician sign-off failed');
      }
      if (data?.encounter) {
        onSignedOff(data.encounter as Encounter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clinician sign-off failed');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="p-4 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50/80 dark:bg-neutral-950 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {status === 'approved' ? (
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          )}
          <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
            Clinician Sign-Off Gate
          </h4>
        </div>

        <span
          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
            status === 'approved'
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : status === 'rejected'
              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
              : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
          }`}
        >
          {status.replace('_', ' ')}
        </span>
      </div>

      {currentSignOff?.status === 'approved' && currentSignOff.doctorName && (
        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-200">
          Signed by <strong>{currentSignOff.doctorName}</strong>
          {currentSignOff.regNo ? ` (Reg: ${currentSignOff.regNo})` : ''}
          {currentSignOff.signedAt ? ` · ${currentSignOff.signedAt}` : ''}
          {currentSignOff.notes ? ` — "${currentSignOff.notes}"` : ''}
        </div>
      )}

      {isClinician ? (
        <div className="space-y-2.5">
          <div className="text-[11px] text-slate-600 dark:text-neutral-400">
            Reviewing as <strong>{authUser.displayName || authUser.userId}</strong>
            {authUser.regNo ? ` · Reg: ${authUser.regNo}` : ''}
          </div>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Clinician verification notes / dosage adjustments (optional)..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          />
          {error && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">{error}</p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleDecision('approved')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {submitting === 'approved' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>Approve &amp; Sign Prescription</span>
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleDecision('rejected')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {submitting === 'rejected' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              <span>Reject Draft</span>
            </button>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
          Sign in with a <strong>Doctor</strong> role in the top session bar to approve or reject this draft clinical summary.
        </p>
      )}
    </div>
  );
}
