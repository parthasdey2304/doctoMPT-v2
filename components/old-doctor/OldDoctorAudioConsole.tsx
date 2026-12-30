'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileText,
  Hospital,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Pill,
  Send,
  Server,
  Sparkles,
  Stethoscope,
  UploadCloud,
} from 'lucide-react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';
import { DoctorAvatar } from '@/components/DoctorAvatar';
import {
  CitationsList,
  DraftConfirmationBanner,
  SafetyAlertsList,
  TriageTierBadge,
  clinicalDraftToPrescriptionData,
} from '@/components/live-doctor/ClinicalMetaBadges';
import { PatientContextForm } from '@/components/live-doctor/PatientContextForm';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useGeminiLive } from '@/hooks/useGeminiLive';
import {
  AVAILABLE_VOICES,
  CONSULTATION_LANGUAGES,
  type ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
  DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  DEFAULT_ELEVENLABS_VOICE,
  type VoiceName,
  buildSystemInstructionWithLanguage,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import type {
  Citation,
  ClinicalDraft,
  OcrResult,
  PatientContext,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';
import type { PrescriptionData } from '@/types/consultation';

const LivePrescriptionCard = dynamic(
  () => import('@/components/LivePrescriptionCard').then((m) => m.LivePrescriptionCard),
  { ssr: false }
);
const LiveOcrModal = dynamic(
  () => import('@/components/LiveOcrModal').then((m) => m.LiveOcrModal),
  { ssr: false }
);

function createEncounterId(): string {
  return `enc_old_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function OldDoctorAudioConsole() {
  const { user } = useAuthSession();
  const [encounterId, setEncounterId] = useState<string>('');

  useEffect(() => {
    setEncounterId((prev) => prev || createEncounterId());
  }, []);
  const [selectedVoice, setSelectedVoice] = useState<VoiceName>(DEFAULT_ELEVENLABS_VOICE);
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [backendStatus, setBackendStatus] = useState<'checking' | 'online' | 'degraded' | 'offline'>('checking');
  const [textInput, setTextInput] = useState('');
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [pendingDraftConfirm, setPendingDraftConfirm] = useState(false);
  const [isGeneratingDraft, setIsGeneratingDraft] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [triageTier, setTriageTier] = useState<TriageTier | null>(null);
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlert[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [activeDraft, setActiveDraft] = useState<ClinicalDraft | null>(null);
  const [prescription, setPrescription] = useState<PrescriptionData | null>(null);

  const [patientContext, setPatientContext] = useState<PatientContext>({
    patientId: 'pat_demo_1',
    displayName: null,
    ageYears: null,
    sexAtBirth: 'unknown',
    weightKg: null,
    pregnancyStatus: 'unknown',
    allergies: [],
    chronicConditions: [],
    activeMedications: [],
    renalImpairment: null,
    hepaticImpairment: null,
  });

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const pid = user?.patientId || user?.userId || 'pat_demo_1';
    setPatientContext((prev) => (prev.patientId === pid ? prev : { ...prev, patientId: pid }));
  }, [user]);

  useEffect(() => {
    let active = true;
    fetch('/api/clinical-core/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setBackendStatus('offline');
          return;
        }
        const data = await res.json().catch(() => null);
        setBackendStatus(data?.status === 'online' ? 'online' : 'degraded');
      })
      .catch(() => {
        if (active) setBackendStatus('offline');
      });
    return () => {
      active = false;
    };
  }, []);

  const effectiveSystemInstruction = buildSystemInstructionWithLanguage(
    DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
    selectedLanguage
  );

  const gemini = useGeminiLive({
    customSystemInstruction: effectiveSystemInstruction,
    voiceName: selectedVoice,
    consultationLanguage: selectedLanguage,
    patientId: patientContext.patientId,
    encounterId,
    patientContext,
    onClinicalTurnResult: (result) => {
      setEncounterId(result.encounter.encounterId);
      setTriageTier(result.triageTier);
      setSafetyAlerts(result.safetyAlerts);
      setCitations(result.citations);
      if (result.clinicalDraft) {
        setActiveDraft(result.clinicalDraft);
        setPrescription(clinicalDraftToPrescriptionData(result.clinicalDraft));
      }
    },
  });

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [gemini.transcript]);

  const handleGenerateDraft = useCallback(async () => {
    if (gemini.transcript.length === 0) return;
    setIsGeneratingDraft(true);
    setDraftError(null);
    gemini.setWritingState(true);
    try {
      const summaryText = gemini.transcript
        .map((t) => `${t.role.toUpperCase()}: ${t.text}`)
        .join('\n');
      const res = await fetch('/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'old_doctor',
          language: selectedLanguage,
          message: `Generate draft clinical summary for audio consultation:\n${summaryText}`,
          patientContext: {
            ...patientContext,
            displayName: gemini.patientName || patientContext.displayName || null,
          },
          generateDraft: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error ||
            (res.status === 401
              ? 'Please sign in via the session bar to generate a draft summary.'
              : 'Clinical Core draft service unavailable.')
        );
      }

      setTriageTier(data.triageTier || null);
      setSafetyAlerts(Array.isArray(data.safetyAlerts) ? data.safetyAlerts : []);
      setCitations(Array.isArray(data.citations) ? data.citations : []);
      if (data.clinicalDraft) {
        const draft = data.clinicalDraft as ClinicalDraft;
        setActiveDraft(draft);
        const rx = clinicalDraftToPrescriptionData(draft);
        setPrescription(rx);
        setPendingDraftConfirm(false);
        setShowDraftModal(true);
      }
    } catch (err) {
      setDraftError(formatErrorMessage(err));
    } finally {
      setIsGeneratingDraft(false);
      gemini.setWritingState(false);
    }
  }, [encounterId, gemini, patientContext, selectedLanguage]);

  const handleSaveEncounter = useCallback(async () => {
    if (gemini.transcript.length === 0) return;
    setIsSaving(true);
    setDraftError(null);
    try {
      const res = await fetch('/api/clinical-core/encounters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'old_doctor',
          language: selectedLanguage,
          status: activeDraft ? 'draft_ready' : 'active',
          patientContext,
          transcript: gemini.transcript.map((t) => ({
            id: t.id,
            role: t.role,
            text: t.text,
            timestamp: t.timestamp,
          })),
          clinicalDraft: activeDraft,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Failed to save encounter.');
      setSavedMessage('Saved to Clinical Core EMR');
      setTimeout(() => setSavedMessage(null), 4000);
    } catch (err) {
      setDraftError(formatErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  }, [activeDraft, encounterId, gemini.transcript, patientContext, selectedLanguage]);

  const handleOcrConfirmed = (ocrResult: OcrResult) => {
    setShowOcrModal(false);
    if (ocrResult.kind === 'prescription') {
      const meds = ocrResult.medications.map((m) => m.name).join(', ');
      void gemini.sendTextMessage(`Verified uploaded prescription medications: ${meds || 'none'}.`);
    } else {
      const labs = ocrResult.tests
        .map((t) => `${t.testName}: ${t.observedValue} (${t.status})`)
        .join('; ');
      void gemini.sendTextMessage(`Verified uploaded lab results: ${labs || 'see report'}.`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#09090b] text-slate-900 dark:text-neutral-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-neutral-800 bg-white/95 dark:bg-[#09090b]/95 backdrop-blur-md px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 flex items-center justify-center shadow-sm">
              <Stethoscope className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold">Classic Audio Consultation</h1>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                Audio-Only Clinical Core Adapter · Draft Pending Physician Review
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AuthSessionBar compact />
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                backendStatus === 'online'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700'
                  : backendStatus === 'checking'
                  ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-neutral-800 dark:text-neutral-300'
                  : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-700'
              }`}
            >
              <Server className="w-3 h-3" />
              <span>Core: {backendStatus}</span>
            </span>
            <Link href="/" className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-neutral-800 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-teal-600" />
              <span>Live</span>
            </Link>
            <Link href="/hospital" className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-neutral-800 flex items-center gap-1">
              <Hospital className="w-3.5 h-3.5 text-teal-600" />
              <span>3D Hospital</span>
            </Link>
            <Link href="/records" className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-neutral-800 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-teal-600" />
              <span>Records</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Audio Avatar & Controls */}
        <section className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 flex flex-col gap-4 shadow-sm">
          <DoctorAvatar
            state={gemini.visualState}
            speakerLevel={gemini.speakerLevel}
            micLevel={gemini.micLevel}
            isMuted={gemini.isMuted}
            onToggleMute={gemini.toggleMute}
            statusText={gemini.statusText}
          />

          <div className="flex flex-wrap items-center justify-center gap-2">
            {!gemini.isConnected ? (
              <button
                type="button"
                onClick={() => void gemini.connect()}
                disabled={gemini.isConnecting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-md cursor-pointer disabled:opacity-50"
              >
                {gemini.isConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <PhoneCall className="w-4 h-4" />}
                <span>{gemini.isConnecting ? 'Connecting...' : 'Start Voice Call'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={gemini.toggleMute}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold border cursor-pointer ${
                    gemini.isMuted ? 'bg-rose-600 text-white border-rose-500' : 'bg-slate-100 dark:bg-neutral-800 border-slate-200 dark:border-neutral-700'
                  }`}
                >
                  {gemini.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{gemini.isMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={gemini.disconnect}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Call</span>
                </button>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-neutral-800 text-xs">
            <label className="block">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">Language</span>
              <select
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value as ConsultationLanguage)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
              >
                {CONSULTATION_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">Voice Profile</span>
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value as VoiceName)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
              >
                {AVAILABLE_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <PatientContextForm value={patientContext} onChange={setPatientContext} />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowOcrModal(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-teal-50 text-xs font-semibold cursor-pointer"
            >
              <UploadCloud className="w-4 h-4 text-teal-600" />
              <span>Verified OCR Upload</span>
            </button>
            <button
              type="button"
              disabled={gemini.transcript.length === 0 || isSaving}
              onClick={() => void handleSaveEncounter()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Database className="w-4 h-4 text-blue-600" />
              <span>{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              type="button"
              disabled={gemini.transcript.length === 0}
              onClick={() => setPendingDraftConfirm(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              <Pill className="w-4 h-4" />
              <span>Prepare Draft Summary</span>
            </button>
          </div>
        </section>

        {/* Right: Clinical Core Transcript, Safety Alerts & Composer */}
        <section className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col min-h-[520px] max-h-[calc(100vh-120px)] shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Clinical Core Transcript &amp; Safety Telemetry</h2>
              {prescription && (
                <button
                  type="button"
                  onClick={() => setShowDraftModal(true)}
                  className="px-3 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-700 text-teal-800 dark:text-teal-200 text-xs font-bold cursor-pointer"
                >
                  Open Draft PDF
                </button>
              )}
            </div>
            {triageTier && <TriageTierBadge tier={triageTier} />}
            <SafetyAlertsList alerts={safetyAlerts} />
            <CitationsList citations={citations} />
            {pendingDraftConfirm && (
              <DraftConfirmationBanner
                reason="Confirm to generate an AI-assisted draft clinical summary via Clinical Core."
                isGenerating={isGeneratingDraft}
                onConfirm={() => void handleGenerateDraft()}
                onDismiss={() => setPendingDraftConfirm(false)}
              />
            )}
            {draftError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{draftError}</span>
              </div>
            )}
            {savedMessage && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{savedMessage}</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {gemini.transcript.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-neutral-400 py-10">
                <p className="font-semibold text-slate-700 dark:text-neutral-200">
                  Start a voice call or type symptoms below
                </p>
                <p className="mt-1 max-w-md">
                  Typed turns route directly through Clinical Core (/api/clinical-core/turn) with deterministic red-flag and drug safety checks.
                </p>
              </div>
            ) : (
              gemini.transcript.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex flex-col ${turn.role === 'patient' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      turn.role === 'patient'
                        ? 'bg-teal-600 text-white rounded-br-sm'
                        : 'bg-slate-100 dark:bg-neutral-800 text-slate-900 dark:text-neutral-100 border border-slate-200 dark:border-neutral-700 rounded-bl-sm'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{turn.text}</p>
                  </div>
                  <span className="mt-0.5 px-1 text-[10px] text-slate-400">
                    {turn.role === 'patient' ? 'You' : 'Clinical Assistant'} · {turn.timestamp}
                  </span>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!textInput.trim()) return;
              const msg = textInput.trim();
              setTextInput('');
              void gemini.sendTextMessage(msg);
            }}
            className="p-3 border-t border-slate-200 dark:border-neutral-800 flex items-center gap-2 bg-slate-50/70 dark:bg-neutral-950/60"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Type your symptoms or follow-up..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              className="p-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-45 text-white cursor-pointer"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </main>

      {showOcrModal && (
        <LiveOcrModal
          encounterId={encounterId}
          patientId={patientContext.patientId}
          onOcrConfirmed={handleOcrConfirmed}
          onClose={() => setShowOcrModal(false)}
        />
      )}

      {showDraftModal && (
        <LivePrescriptionCard
          prescription={prescription}
          isGenerating={isGeneratingDraft}
          error={draftError}
          savedMessage={savedMessage}
          isSavingToDb={isSaving}
          canGenerate={gemini.transcript.length > 0}
          onGenerate={() => void handleGenerateDraft()}
          onStartNew={() => {
            setPrescription(null);
            setActiveDraft(null);
            setEncounterId(createEncounterId());
            gemini.setTranscript([]);
            setShowDraftModal(false);
          }}
          onSaveToDb={() => void handleSaveEncounter()}
          onClose={() => setShowDraftModal(false)}
        />
      )}
    </div>
  );
}
