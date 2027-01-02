'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  PhoneOff,
  Send,
  Stethoscope,
  Volume2,
  X,
} from 'lucide-react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';
import {
  CitationsList,
  DraftConfirmationBanner,
  SafetyAlertsList,
  TriageTierBadge,
} from '@/components/live-doctor/ClinicalMetaBadges';
import type { LiveDoctorMessage, PendingDraftConfirmation } from '@/hooks/useLiveDoctor';
import {
  CONSULTATION_LANGUAGES,
  type ConsultationLanguage,
} from '@/lib/constants';
import type { Citation, SafetyAlert, TriageTier } from '@/lib/schemas/clinical-core';
import type { DoctorVisualState } from '@/types/consultation';
import type { HospitalDoctor } from './doctors-config';
import type { PatientIntake } from './useHospitalClinicalSession';

interface HospitalChatModalViewProps {
  doctor: HospitalDoctor;
  patientIntake: PatientIntake;
  lockedVoice: 'Charon' | 'Aoede';
  selectedLanguage: ConsultationLanguage;
  onChangeLanguage: (lang: ConsultationLanguage) => void;
  isConnected: boolean;
  isConnecting: boolean;
  isMuted: boolean;
  isDictating: boolean;
  isCameraActive: boolean;
  visualState: DoctorVisualState;
  statusText: string;
  errorText: string | null;
  audioPlaybackBlocked: boolean;
  messages: LiveDoctorMessage[];
  triageTier: TriageTier | null;
  safetyAlerts: SafetyAlert[];
  citations: Citation[];
  pendingDraftConfirmation: PendingDraftConfirmation | null;
  attachStreamToVideo: (el: HTMLVideoElement | null) => void;
  onUnlockAudio: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onToggleDictation: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onReconnect: () => void;
  onRequestDraftConfirmation: () => void;
  onConfirmDraftGeneration: () => void;
  onDismissDraftConfirmation: () => void;
  onOpenOcrModal: () => void;
  onOpenSpecimen?: () => void;
  isGeneratingRx: boolean;
  rxStatus: string | null;
  rxError: string | null;
  onBackTo3D: () => void;
  onEndConsultation: () => void;
}

export function HospitalChatModalView({
  doctor,
  patientIntake,
  lockedVoice,
  selectedLanguage,
  onChangeLanguage,
  isConnected,
  isConnecting,
  isMuted,
  isDictating,
  isCameraActive,
  visualState,
  statusText,
  errorText,
  audioPlaybackBlocked,
  messages,
  triageTier,
  safetyAlerts,
  citations,
  pendingDraftConfirmation,
  attachStreamToVideo,
  onUnlockAudio,
  onToggleMute,
  onToggleCamera,
  onToggleDictation,
  onSendMessage,
  onReconnect,
  onRequestDraftConfirmation,
  onConfirmDraftGeneration,
  onDismissDraftConfirmation,
  onOpenOcrModal,
  onOpenSpecimen,
  isGeneratingRx,
  rxStatus,
  rxError,
  onBackTo3D,
  onEndConsultation,
}: HospitalChatModalViewProps) {
  const [composerText, setComposerText] = useState('');
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if (!text) return;
    setComposerText('');
    await onSendMessage(text);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/78 backdrop-blur-md p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Live consultation chat with ${doctor.name}`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="relative w-full max-w-6xl h-[92vh] max-h-[820px] bg-white dark:bg-neutral-950 rounded-3xl overflow-hidden border border-slate-200/80 dark:border-neutral-800 shadow-2xl flex flex-col lg:flex-row">
        {/* Left: Specialist Portrait + Camera PiP */}
        <div className="relative flex-1 bg-gradient-to-br from-slate-900 via-teal-950 to-slate-950 flex flex-col justify-between min-h-[260px] lg:min-h-0 overflow-hidden">
          <div className="relative z-10 flex flex-wrap items-center justify-between p-4 gap-2">
            <div className="flex items-center gap-2.5 bg-black/45 backdrop-blur-md px-3.5 py-2 rounded-full border border-white/15">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isConnected
                    ? visualState === 'speaking'
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-teal-400'
                    : isConnecting
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
              <span className="text-xs font-semibold text-white">
                Room {doctor.roomCode} · {doctor.department}
              </span>
              <span className="text-[11px] text-white/70 hidden sm:inline">
                ({lockedVoice === 'Aoede' ? 'Female Voice' : 'Male Voice'})
              </span>
            </div>

            <div className="flex items-center gap-2">
              <AuthSessionBar compact />
              <select
                value={selectedLanguage}
                onChange={(e) => onChangeLanguage(e.target.value as ConsultationLanguage)}
                aria-label="Consultation language"
                className="text-xs font-medium bg-black/45 text-white border border-white/15 rounded-full px-3 py-1.5 backdrop-blur-md focus:outline-none"
              >
                {CONSULTATION_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id} className="bg-slate-900 text-white">
                    {lang.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={onBackTo3D}
                className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/15 cursor-pointer"
              >
                3D Room View
              </button>

              <button
                type="button"
                onClick={onBackTo3D}
                aria-label="Return to 3D room view"
                className="p-2 rounded-full bg-black/45 hover:bg-slate-700 text-white border border-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 flex items-end justify-center px-6 pt-2 overflow-hidden">
            <div
              className={`absolute inset-x-0 bottom-0 h-3/4 bg-teal-400/15 blur-3xl transition-opacity duration-300 ${
                visualState === 'speaking' ? 'opacity-100' : 'opacity-30'
              }`}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={doctor.avatarUrl}
              alt={doctor.name}
              className={`relative z-10 h-full max-h-[540px] w-auto object-contain object-bottom drop-shadow-[0_24px_48px_rgba(0,0,0,0.55)] transition-transform duration-300 ${
                visualState === 'speaking' ? 'scale-[1.015]' : 'scale-100'
              }`}
            />

            <div
              className={`absolute bottom-4 right-4 z-20 w-36 sm:w-44 aspect-[4/3] rounded-2xl overflow-hidden border-2 border-white/25 bg-black/70 shadow-xl transition-opacity ${
                isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <video
                ref={attachStreamToVideo}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-semibold text-white">
                You (Live)
              </div>
            </div>
          </div>

          <div className="relative z-10 p-4 bg-gradient-to-t from-black/85 via-black/55 to-transparent flex flex-col gap-3">
            {audioPlaybackBlocked && (
              <button
                type="button"
                onClick={onUnlockAudio}
                className="mx-auto flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold shadow-lg cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Tap to Enable Audio
              </button>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white leading-tight">{doctor.name}</h2>
                <p className="text-xs text-teal-200/90">
                  {doctor.specialty} AI Assistant · {statusText}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {!isConnected && !isConnecting && (
                  <button
                    type="button"
                    onClick={onReconnect}
                    className="px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Reconnect
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleMute}
                  className={`p-2.5 rounded-full border cursor-pointer ${
                    isMuted
                      ? 'bg-rose-500/90 border-rose-400 text-white'
                      : 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={onToggleCamera}
                  className={`p-2.5 rounded-full border cursor-pointer ${
                    isCameraActive
                      ? 'bg-teal-500 border-teal-400 text-white'
                      : 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                  }`}
                >
                  {isCameraActive ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={onEndConsultation}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-lg cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End &amp; Return</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Clinical Core Chat & Safety Panel */}
        <div className="w-full lg:w-[400px] flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 max-h-[45vh] lg:max-h-none">
          <div className="p-4 border-b border-slate-200 dark:border-neutral-800 space-y-2 max-h-60 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-sm">
                <Stethoscope className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Clinical Chat</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenOcrModal}
                  className="text-xs font-semibold px-2.5 py-1 rounded-full border border-slate-200 dark:border-neutral-700 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer flex items-center gap-1"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>OCR</span>
                </button>
                <button
                  type="button"
                  disabled={isGeneratingRx || messages.length === 0}
                  onClick={onRequestDraftConfirmation}
                  className="text-xs font-semibold px-2.5 py-1 rounded-full bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white cursor-pointer"
                >
                  {isGeneratingRx ? 'Generating...' : 'Draft Rx'}
                </button>
              </div>
            </div>

            {onOpenSpecimen && (
              <button
                type="button"
                onClick={onOpenSpecimen}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                <FlaskConical className="size-3.5" aria-hidden />
                Sample collection
              </button>
            )}

            {(patientIntake.name || patientIntake.symptoms) && (
              <div className="rounded-xl bg-teal-50 dark:bg-teal-500/10 border border-teal-200/70 dark:border-teal-500/30 px-3 py-2 text-[11px] text-teal-900 dark:text-teal-200 space-y-0.5">
                <div className="font-semibold">
                  Intake: {patientIntake.name || 'Guest'}
                  {patientIntake.age ? `, ${patientIntake.age}` : ''}
                  {patientIntake.allergies?.length
                    ? ` · Allergies: ${patientIntake.allergies.join(', ')}`
                    : ''}
                </div>
                {patientIntake.symptoms && (
                  <div className="line-clamp-2 opacity-90">{patientIntake.symptoms}</div>
                )}
              </div>
            )}

            {triageTier && <TriageTierBadge tier={triageTier} />}
            <SafetyAlertsList alerts={safetyAlerts} />
            <CitationsList citations={citations} />

            {pendingDraftConfirmation && (
              <DraftConfirmationBanner
                reason={pendingDraftConfirmation.reason}
                isGenerating={isGeneratingRx}
                onConfirm={onConfirmDraftGeneration}
                onDismiss={onDismissDraftConfirmation}
              />
            )}

            {rxStatus && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{rxStatus}</span>
              </div>
            )}
            {(errorText || rxError) && (
              <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorText || rxError}</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-neutral-400 gap-2 py-8">
                {isConnecting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                    <p>Connecting live with {doctor.name}...</p>
                  </>
                ) : (
                  <p>
                    Speak naturally, upload verified records via OCR, or type below.
                  </p>
                )}
              </div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'patient' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    msg.role === 'patient'
                      ? 'bg-teal-600 text-white rounded-br-sm'
                      : 'bg-slate-100 dark:bg-neutral-900 text-slate-900 dark:text-neutral-100 border border-slate-200 dark:border-neutral-800 rounded-bl-sm'
                  }`}
                >
                  {msg.imagePreview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={msg.imagePreview}
                      alt={msg.imageCaption || 'Clinical photo'}
                      className="w-full aspect-[4/3] object-cover rounded-lg mb-2"
                    />
                  )}
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>
                <span className="mt-0.5 px-1 text-[10px] text-slate-400 dark:text-neutral-500">
                  {msg.role === 'patient' ? 'You' : doctor.name} · {msg.timestamp}
                </span>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-slate-200 dark:border-neutral-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              placeholder={`Message ${doctor.name}...`}
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="button"
              onClick={onToggleDictation}
              className={`p-2 rounded-xl border cursor-pointer ${
                isDictating
                  ? 'bg-rose-500 border-rose-500 text-white'
                  : 'bg-slate-100 dark:bg-neutral-900 border-slate-200 dark:border-neutral-800 text-slate-700 dark:text-neutral-300'
              }`}
            >
              {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="submit"
              disabled={!composerText.trim()}
              className="p-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
