'use client';

import React, { useRef } from 'react';
import {
  ArrowLeft,
  Camera,
  Download,
  FileText,
  FlaskConical,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Pill,
  Send,
  Stethoscope,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LiveDoctorMessage, PendingDraftConfirmation } from '@/hooks/useLiveDoctor';
import type {
  Citation,
  PatientContext,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';
import type { PrescriptionData } from '@/types/consultation';
import {
  CitationsList,
  DraftConfirmationBanner,
  SafetyAlertsList,
  TriageTierBadge,
} from './ClinicalMetaBadges';
import { PatientContextForm } from './PatientContextForm';
import type { LightboxImageData } from './PhotoLightbox';

const QUICK_PROMPTS = [
  'Check this skin rash or redness',
  'Does this swelling look concerning?',
  'Can you examine my throat / tongue?',
  'What is this medicine strip used for?',
];

interface DoctorChatPanelProps {
  isMobileOverlay?: boolean;
  messages: LiveDoctorMessage[];
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  isAnalyzingSnapshot: boolean;
  isCameraActive: boolean;
  isGeneratingPrescription: boolean;
  isDictating: boolean;
  speakRepliesInVisionMode: boolean;
  questionInput: string;
  scanningOcrTarget: 'prescription' | 'lab_report' | null;
  inlineOcrError: string | null;
  scannedRxCount: number;
  scannedLabCount: number;
  patientContext: PatientContext;
  triageTier: TriageTier | null;
  safetyAlerts: SafetyAlert[];
  citations: Citation[];
  pendingDraftConfirmation: PendingDraftConfirmation | null;
  onChangePatientContext: (next: PatientContext) => void;
  onHidePanel: () => void;
  onRequestDraftConfirmation: () => void;
  onConfirmDraftGeneration: () => void;
  onDismissDraftConfirmation: () => void;
  onToggleSpeakReplies: () => void;
  onClearMessages: () => void;
  onTriggerDirectOcrUpload: (target: 'prescription' | 'lab_report') => void;
  onOpenOcrModal: () => void;
  onChangeQuestionInput: (val: string) => void;
  onToggleDictation: () => void;
  onSnapAndShow: () => void;
  onSendQuestion: (e?: React.FormEvent) => void;
  onQuickPrompt: (prompt: string) => void;
  onTurnOnCamera: () => void;
  onOpenPrescription: (rx: PrescriptionData) => void;
  onDownloadPdf: (rx: PrescriptionData) => void;
  onOpenLightbox: (img: LightboxImageData) => void;
  onDownloadImage: (src: string, caption: string, format: string) => void;
}

export function DoctorChatPanel({
  isMobileOverlay = false,
  messages,
  messagesEndRef,
  isAnalyzingSnapshot,
  isCameraActive,
  isGeneratingPrescription,
  isDictating,
  speakRepliesInVisionMode,
  questionInput,
  scanningOcrTarget,
  inlineOcrError,
  scannedRxCount,
  scannedLabCount,
  patientContext,
  triageTier,
  safetyAlerts,
  citations,
  pendingDraftConfirmation,
  onChangePatientContext,
  onHidePanel,
  onRequestDraftConfirmation,
  onConfirmDraftGeneration,
  onDismissDraftConfirmation,
  onToggleSpeakReplies,
  onClearMessages,
  onTriggerDirectOcrUpload,
  onOpenOcrModal,
  onChangeQuestionInput,
  onToggleDictation,
  onSnapAndShow,
  onSendQuestion,
  onQuickPrompt,
  onTurnOnCamera,
  onOpenPrescription,
  onDownloadPdf,
  onOpenLightbox,
  onDownloadImage,
}: DoctorChatPanelProps) {
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="shrink-0">
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onHidePanel}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
              title="Hide Clinical Chat"
              aria-label="Back — hide Clinical Chat"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Back</span>
            </button>
            <Stethoscope className="hidden sm:block w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <h2 className="text-xs font-bold tracking-tight truncate">Clinical Chat</h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRequestDraftConfirmation}
              disabled={isGeneratingPrescription || messages.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-45 text-white text-[10px] font-bold transition-colors cursor-pointer"
              title="Prepare Draft Clinical Summary"
            >
              {isGeneratingPrescription ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Pill className="w-3 h-3" />
              )}
              <span>Draft Rx</span>
            </button>
            <button
              type="button"
              onClick={onToggleSpeakReplies}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              title={speakRepliesInVisionMode ? 'Mute spoken replies' : 'Enable spoken replies'}
            >
              {speakRepliesInVisionMode ? (
                <Volume2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onClearMessages}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-red-50 dark:hover:bg-red-950/30 text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
                title="Clear conversation"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            {isMobileOverlay && (
              <button
                type="button"
                onClick={onHidePanel}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 cursor-pointer"
                aria-label="Close Clinical Chat"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Verified OCR Upload Buttons + Structured Patient Context */}
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/80 dark:bg-neutral-950/60 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onTriggerDirectOcrUpload('prescription')}
              disabled={scanningOcrTarget !== null}
              className="group min-h-[52px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700/90 bg-white dark:bg-neutral-900 hover:border-teal-500/60 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 text-slate-800 dark:text-neutral-100 transition-all cursor-pointer disabled:opacity-60 flex items-center gap-2 text-left shadow-xs"
            >
              <span className="w-7 h-7 rounded-lg bg-teal-500/12 border border-teal-500/25 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400">
                {scanningOcrTarget === 'prescription' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="text-[11px] font-bold leading-tight truncate flex items-center gap-1">
                  <span>
                    {scanningOcrTarget === 'prescription' ? 'Reading Rx...' : 'Verified Rx OCR'}
                  </span>
                  {scannedRxCount > 0 && (
                    <span className="px-1.5 py-px rounded-full bg-teal-600 text-white text-[9px] font-bold">
                      {scannedRxCount}
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-neutral-400 truncate">
                  PDF or image
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onTriggerDirectOcrUpload('lab_report')}
              disabled={scanningOcrTarget !== null}
              className="group min-h-[52px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700/90 bg-white dark:bg-neutral-900 hover:border-teal-500/60 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 text-slate-800 dark:text-neutral-100 transition-all cursor-pointer disabled:opacity-60 flex items-center gap-2 text-left shadow-xs"
            >
              <span className="w-7 h-7 rounded-lg bg-teal-500/12 border border-teal-500/25 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400">
                {scanningOcrTarget === 'lab_report' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="text-[11px] font-bold leading-tight truncate flex items-center gap-1">
                  <span>
                    {scanningOcrTarget === 'lab_report' ? 'Reading Labs...' : 'Verified Lab OCR'}
                  </span>
                  {scannedLabCount > 0 && (
                    <span className="px-1.5 py-px rounded-full bg-teal-600 text-white text-[9px] font-bold">
                      {scannedLabCount}
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-neutral-400 truncate">
                  PDF or image
                </span>
              </span>
            </button>
          </div>

          <PatientContextForm
            value={patientContext}
            onChange={onChangePatientContext}
          />

          {inlineOcrError && (
            <p className="text-[10px] text-rose-600 dark:text-rose-400">{inlineOcrError}</p>
          )}
        </div>
      </div>

      {/* Clinical Triage / Alerts / Draft Confirmation */}
      {(triageTier || safetyAlerts.length > 0 || citations.length > 0 || pendingDraftConfirmation) && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-neutral-800 space-y-2 max-h-56 overflow-y-auto bg-slate-50/40 dark:bg-neutral-950/40">
          {triageTier && <TriageTierBadge tier={triageTier} />}
          <SafetyAlertsList alerts={safetyAlerts} />
          <CitationsList citations={citations} />
          {pendingDraftConfirmation && (
            <DraftConfirmationBanner
              reason={pendingDraftConfirmation.reason}
              isGenerating={isGeneratingPrescription}
              onConfirm={onConfirmDraftGeneration}
              onDismiss={onDismissDraftConfirmation}
            />
          )}
        </div>
      )}

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-6 px-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-neutral-200 mb-1">
              AI Clinical Pre-Consultation Chat
            </p>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 max-w-[260px] mb-3.5 leading-relaxed">
              Speak naturally, upload verified records, or turn on your camera to share visual symptoms.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onQuickPrompt(prompt)}
                  disabled={isAnalyzingSnapshot}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/80 hover:border-teal-500/50 text-[11px] font-medium text-slate-700 dark:text-neutral-300 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) =>
            msg.kind === 'prescription' && msg.prescription ? (
              <div key={msg.id} className="w-full py-1">
                <div className="rounded-2xl border border-emerald-300/80 dark:border-emerald-700/70 bg-gradient-to-br from-emerald-50 via-teal-50/80 to-white dark:from-emerald-950/50 dark:via-teal-950/40 dark:to-neutral-900 p-3.5 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center shrink-0">
                        <Pill className="w-4 h-4 text-white" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                          Draft Clinical Summary Ready
                        </p>
                        <p className="text-[10px] text-emerald-700/90 dark:text-emerald-300/80 truncate">
                          {msg.prescription.patientName} · {msg.prescription.medications?.length || 0} meds · {msg.timestamp}
                        </p>
                      </div>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-900 dark:text-amber-200 font-mono text-[9px] font-semibold shrink-0">
                      DRAFT
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPrescription(msg.prescription!)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>View Draft Summary</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadPdf(msg.prescription!)}
                      className="px-2.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-neutral-900 text-emerald-800 dark:text-emerald-200 text-xs font-semibold cursor-pointer"
                      title="Download Draft Summary PDF"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'patient' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`${
                    msg.imagePreview ? 'w-full max-w-[260px] p-1.5' : 'max-w-[90%] px-3 py-2'
                  } rounded-2xl text-xs leading-relaxed shadow-xs overflow-hidden ${
                    msg.role === 'patient'
                      ? 'bg-teal-600 text-white rounded-br-sm'
                      : 'bg-slate-100 dark:bg-neutral-800 text-slate-900 dark:text-neutral-100 rounded-bl-sm border border-slate-200/70 dark:border-neutral-700/70'
                  }`}
                >
                  {msg.imagePreview && (() => {
                    const fmt =
                      msg.imageFormat ||
                      (msg.imagePreview.startsWith('data:image/webp') ? 'webp' : 'jpeg');
                    const caption =
                      msg.imageCaption ||
                      (msg.role === 'doctor' ? 'Clinical examination photo' : 'Camera photo');
                    return (
                      <div className="relative group w-full rounded-xl overflow-hidden mb-1.5 bg-slate-900">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenLightbox({
                              src: msg.imagePreview!,
                              caption,
                              timestamp: msg.timestamp,
                              format: fmt,
                            })
                          }
                          className="block w-full text-left cursor-zoom-in"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={msg.imagePreview}
                            alt={caption}
                            className="block w-full aspect-[4/3] object-cover"
                          />
                        </button>
                        <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                          <span className="px-1.5 py-0.5 rounded-md bg-black/65 text-white font-mono text-[9px] font-bold uppercase">
                            .{fmt}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadImage(msg.imagePreview!, caption, fmt);
                            }}
                            className="pointer-events-auto p-1 rounded-md bg-black/65 text-white cursor-pointer"
                            aria-label={`Download .${fmt} photo`}
                          >
                            <Download className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  <p className={`${msg.imagePreview ? 'px-1.5 pb-1 pt-0.5' : ''} whitespace-pre-wrap break-words`}>
                    {msg.text}
                    {msg.isInterim && (
                      <span
                        className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-white/85 rounded-xs animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                  </p>
                </div>
                {!isCameraActive &&
                  msg.role === 'doctor' &&
                  /turn on (?:the |your )?camera/i.test(msg.text) && (
                    <button
                      type="button"
                      onClick={onTurnOnCamera}
                      className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Turn On Camera</span>
                    </button>
                  )}
                <span className="mt-0.5 px-1 text-[10px] text-slate-400 dark:text-neutral-500">
                  {msg.role === 'patient' ? 'You' : 'Clinical Assistant'} · {msg.timestamp}
                </span>
              </div>
            )
          )
        )}

        {isAnalyzingSnapshot && (
          <div className="flex items-start">
            <div className="px-3 py-2 rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-neutral-800 border border-slate-200/70 dark:border-neutral-700/70 flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-teal-400" />
              <span>Examining camera frame...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={onSendQuestion}
        className="p-2.5 border-t border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/50"
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenOcrModal}
            className="p-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-teal-50 text-slate-600 dark:text-neutral-300 cursor-pointer"
            title="Upload prescription or lab report (Verified OCR)"
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <textarea
            ref={composerRef}
            rows={1}
            value={questionInput}
            onChange={(e) => {
              onChangeQuestionInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSendQuestion();
                if (composerRef.current) composerRef.current.style.height = 'auto';
              }
            }}
            placeholder="Describe symptoms or ask a question..."
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs leading-relaxed resize-none max-h-28 overflow-y-auto focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          />
          <button
            type="button"
            onClick={onToggleDictation}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              isDictating
                ? 'border-red-500 bg-red-600 text-white animate-pulse'
                : 'border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300'
            }`}
            title={isDictating ? 'Stop recording & send' : 'Start voice dictation'}
          >
            {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onSnapAndShow}
            disabled={isAnalyzingSnapshot}
            className="p-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-teal-600 dark:text-teal-400 cursor-pointer disabled:opacity-50"
            title="Snap current camera frame & send"
          >
            <Camera className="w-4 h-4" />
          </button>
          <button
            type="submit"
            disabled={isAnalyzingSnapshot || (!questionInput.trim() && !isCameraActive)}
            className="p-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white shadow-sm cursor-pointer"
            title="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
