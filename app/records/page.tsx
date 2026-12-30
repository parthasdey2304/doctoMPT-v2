'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, FileText, Lock, X } from 'lucide-react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';
import { PhotoLightbox, type LightboxImageData } from '@/components/live-doctor/PhotoLightbox';
import { RecordDetailPanel } from '@/components/records/RecordDetailPanel';
import { RecordsListSidebar } from '@/components/records/RecordsListSidebar';
import { RecordsStatsHeader } from '@/components/records/RecordsStatsHeader';
import { useAuthSession } from '@/hooks/useAuthSession';
import {
  type RecordsFilterMode,
  filterConsultations,
  getConsultationStats,
  resolveSelectedConsultation,
  triggerPrescriptionDownload,
} from '@/lib/records-utils';
import type { Encounter } from '@/lib/schemas/clinical-core';
import type { PrescriptionData, SavedConsultation } from '@/types/consultation';

function encounterToRecord(enc: Encounter): SavedConsultation {
  const draft = enc.clinicalDraft ?? undefined;
  const ageYears = enc.patientContext.ageYears;
  const patientAge =
    draft?.patientSummary.ageLabel ||
    (typeof ageYears === 'number' ? `${ageYears} years` : 'Unknown');
  const patientName =
    draft?.patientSummary.name || enc.patientContext.displayName || 'Unknown';

  const prescription: PrescriptionData | undefined = draft
    ? {
        patientId: enc.patientId,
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
      }
    : undefined;

  return {
    id: enc.encounterId,
    createdAt: enc.createdAt || new Date().toISOString(),
    patientId: enc.patientId,
    tenantId: enc.tenantId,
    channel: enc.channel,
    patientName,
    patientAge,
    primaryCondition: draft?.chiefComplaint || 'General Consultation',
    chiefComplaint: draft?.chiefComplaint || 'General Consultation',
    clinicalImpression: draft?.clinicalImpression,
    doctorNotes: draft?.clinicalImpression,
    language: enc.language,
    status: enc.status,
    isDraft: draft?.isDraft ?? true,
    triageTier: draft?.triageTier,
    safetyAlerts: draft?.safetyAlerts,
    citations: draft?.citations,
    physicianSignOff: draft?.physicianSignOff,
    auditRefId: enc.auditRefId ?? undefined,
    transcript: enc.transcript.map((t) => ({
      id: t.id,
      role: t.role,
      text: t.text,
      timestamp: t.timestamp,
      ...(t.imageFormat ? { imageFormat: t.imageFormat } : {}),
      ...(t.imageCaption ? { imageCaption: t.imageCaption } : {}),
      ...(t.mediaRef ? { mediaRef: t.mediaRef } : {}),
    })),
    prescription,
  };
}

export default function RecordsPage() {
  const router = useRouter();
  const { user, authenticated, loading: authLoading } = useAuthSession();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [records, setRecords] = useState<SavedConsultation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<RecordsFilterMode>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageData | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('doctompt_theme') === 'dark' ? 'dark' : 'light';
      setTheme(saved);
      document.documentElement.classList.toggle('dark', saved === 'dark');
    } catch {}
  }, []);

  const fetchRecords = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    setAuthRequired(false);
    try {
      const res = await fetch('/api/clinical-core/encounters', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthRequired(true);
        setRecords([]);
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load Clinical Core encounters');
      }
      const list = Array.isArray(data?.encounters)
        ? (data.encounters as Encounter[]).map(encounterToRecord)
        : [];
      setRecords(list);
      if (list.length > 0) {
        setSelectedId((prev) => prev || list[0].id);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load records');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading) {
      void fetchRecords();
    }
  }, [authLoading, authenticated, user?.userId, user?.role, fetchRecords]);

  const filteredRecords = useMemo(
    () => filterConsultations(records, searchQuery, filterMode),
    [records, searchQuery, filterMode]
  );
  const stats = useMemo(() => getConsultationStats(records), [records]);
  const selectedRecord = useMemo(
    () => resolveSelectedConsultation(filteredRecords, selectedId),
    [filteredRecords, selectedId]
  );

  const handleDownloadPdf = (rx: PrescriptionData | undefined, fallbackId: string) => {
    if (!rx) return;
    const resolved: PrescriptionData = {
      ...rx,
      referenceCode: rx.referenceCode || `DRAFT-${fallbackId.slice(0, 8).toUpperCase()}`,
    };
    const res = triggerPrescriptionDownload(resolved, true);
    setToast({
      message: res.success
        ? `PDF (${res.fileName}) downloaded.`
        : res.error || 'PDF download failed.',
      isError: !res.success,
    });
    setTimeout(() => setToast(null), 4000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#09090b] text-slate-900 dark:text-neutral-100">
      <div className="max-w-7xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5">
        <RecordsStatsHeader
          theme={theme}
          isLoading={isLoading}
          totalCount={records.length}
          filteredCount={filteredRecords.length}
          stats={stats}
          searchQuery={searchQuery}
          filterMode={filterMode}
          onToggleTheme={() => {
            const next = theme === 'light' ? 'dark' : 'light';
            setTheme(next);
            document.documentElement.classList.toggle('dark', next === 'dark');
            try {
              localStorage.setItem('doctompt_theme', next);
            } catch {}
          }}
          onRefresh={() => void fetchRecords()}
          onChangeSearch={setSearchQuery}
          onChangeFilter={setFilterMode}
        />

        {authRequired ? (
          <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-8 text-center flex flex-col items-center gap-3">
            <Lock className="w-8 h-8 text-amber-600" />
            <h3 className="text-base font-bold">Authentication Required to View Clinical Records</h3>
            <p className="text-xs text-slate-600 dark:text-neutral-300 max-w-md">
              Patient records and clinician sign-off require an active authenticated session. Use the session bar below to sign in as a Demo Patient or Demo Doctor.
            </p>
            <AuthSessionBar />
          </div>
        ) : isLoading ? (
          <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-12 text-center flex flex-col items-center gap-3">
            <span className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-semibold">Loading Clinical Core Records...</p>
          </div>
        ) : errorMessage ? (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => void fetchRecords()}
              className="ml-auto px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-12 text-center flex flex-col items-center gap-2">
            <FileText className="w-8 h-8 text-slate-400" />
            <h3 className="text-sm font-bold">No matching clinical encounters found</h3>
            <p className="text-xs text-slate-500">
              Start a consultation on /, /hospital, or /old-doctor and save it to Clinical Core.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5">
              <RecordsListSidebar
                records={filteredRecords}
                selectedId={selectedRecord?.id ?? null}
                onSelect={setSelectedId}
              />
            </div>
            <div className="lg:col-span-7">
              {selectedRecord && (
                <RecordDetailPanel
                  record={selectedRecord}
                  authUser={user}
                  onContinueConversation={(rec) => {
                    try {
                      localStorage.setItem('doctompt_resumed_consultation', JSON.stringify(rec));
                    } catch {}
                    router.push(`/?resumeId=${encodeURIComponent(rec.id)}`);
                  }}
                  onDownloadPdf={handleDownloadPdf}
                  onSignedOff={(updatedEncounter) => {
                    const mapped = encounterToRecord(updatedEncounter);
                    setRecords((prev) =>
                      prev.map((r) => (r.id === mapped.id ? mapped : r))
                    );
                    setToast({
                      message: `Encounter ${mapped.id} sign-off updated (${mapped.physicianSignOff?.status}).`,
                    });
                    setTimeout(() => setToast(null), 4000);
                  }}
                  onOpenLightbox={setLightboxImage}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md p-4 rounded-xl shadow-xl border flex items-center gap-3 text-xs font-medium ${
            toast.isError
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {toast.isError ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-auto cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <PhotoLightbox
        image={lightboxImage}
        onDownload={(src, caption, format) => {
          const link = document.createElement('a');
          link.href = src;
          link.download = `${caption.replace(/\s+/g, '-').toLowerCase()}.${format}`;
          link.click();
        }}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
}
