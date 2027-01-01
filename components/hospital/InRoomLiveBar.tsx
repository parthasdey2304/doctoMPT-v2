'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Loader2,
  Maximize2,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  SwitchCamera,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { DoctorVisualState } from '@/types/consultation';

interface InRoomLiveBarProps {
  speakerName: string;
  speakerSubtitle?: string;
  isReception?: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  isMuted: boolean;
  isCameraActive: boolean;
  visualState: DoctorVisualState;
  statusText: string;
  errorText: string | null;
  latestSpeakerLine: string;
  audioPlaybackBlocked: boolean;
  attachStreamToVideo: (el: HTMLVideoElement | null) => void;
  onUnlockAudio: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onFlipCamera?: () => void;
  onOpenChatModal: () => void;
  onUploadPrescription?: () => void;
  onReconnect: () => void;
  onEnd: () => void;
}

/** Keeps the phone caption strictly to 1 crisp sentence. */
function latestOneSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const parts = cleaned.match(/[^.!?]+[.!?]*/g);
  if (!parts || parts.length === 0) return cleaned;
  // Pick the last non-empty sentence so the phone caption shows what's being said right now
  for (let i = parts.length - 1; i >= 0; i--) {
    const s = parts[i].trim();
    if (s.length > 0) return s;
  }
  return cleaned;
}

export function InRoomLiveBar({
  speakerName,
  speakerSubtitle,
  isReception = false,
  isConnected,
  isConnecting,
  isMuted,
  isCameraActive,
  visualState,
  statusText,
  errorText,
  latestSpeakerLine,
  audioPlaybackBlocked,
  attachStreamToVideo,
  onUnlockAudio,
  onToggleMute,
  onToggleCamera,
  onFlipCamera,
  onOpenChatModal,
  onUploadPrescription,
  onReconnect,
  onEnd,
}: InRoomLiveBarProps) {
  const [camExpanded, setCamExpanded] = useState(false);

  useEffect(() => {
    if (isReception || !onUploadPrescription) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'u' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onUploadPrescription();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isReception, onUploadPrescription]);
  const shortLine = latestOneSentence(latestSpeakerLine);
  const isDisconnected = !isConnected && !isConnecting;
  const roleLabel = isReception
    ? 'Front Desk'
    : (speakerSubtitle || '').replace(/\s*·\s*3D Live$/i, '').trim() || 'Doctor';

  return (
    <>
      {/* Expanded centered camera view (when tapping the vertical phone PiP) */}
      {isCameraActive && camExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setCamExpanded(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Expanded camera view"
        >
          <div
            className="relative w-[86vw] max-w-sm aspect-[3/4] md:max-w-xl md:aspect-[4/3] overflow-hidden rounded-3xl border-2 border-white/30 bg-black shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <video
              ref={attachStreamToVideo}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
              You (Live)
            </span>
            <div className="absolute top-3 right-3 flex items-center gap-2">
              {onFlipCamera && (
                <button
                  type="button"
                  onClick={onFlipCamera}
                  aria-label="Rotate camera"
                  title="Switch front / rear camera"
                  className="grid size-9 place-items-center rounded-full bg-black/65 text-white border border-white/25 hover:bg-black/85 cursor-pointer"
                >
                  <SwitchCamera className="size-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setCamExpanded(false)}
                aria-label="Minimize camera view"
                className="grid size-9 place-items-center rounded-full bg-black/65 text-white border border-white/25 hover:bg-black/85 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Live Camera PiP: vertical 3:4 & 30% larger (168px) on phone, 4:3 on desktop */}
      {!camExpanded && (
        <div
          onClick={() => {
            if (isCameraActive) setCamExpanded(true);
          }}
          role={isCameraActive ? 'button' : undefined}
          tabIndex={isCameraActive ? 0 : undefined}
          aria-label={isCameraActive ? 'Tap to expand camera view' : undefined}
          className={`pointer-events-auto fixed bottom-[132px] right-3 z-40 w-[168px] aspect-[3/4] rounded-2xl overflow-hidden border-2 border-white/35 bg-slate-950/90 shadow-2xl transition-opacity md:bottom-28 md:w-40 md:aspect-[4/3] lg:right-6 ${
            isCameraActive ? 'opacity-100 cursor-pointer' : 'opacity-0 pointer-events-none'
          }`}
        >
          <video
            ref={attachStreamToVideo}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-semibold text-white">
            You (Live)
          </span>
          {isCameraActive && onFlipCamera && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFlipCamera();
              }}
              aria-label="Rotate camera"
              title="Switch front / rear camera"
              className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-black/65 text-white border border-white/25 hover:bg-black/85 cursor-pointer"
            >
              <SwitchCamera className="size-3.5" />
            </button>
          )}
          {isCameraActive && (
            <span className="pointer-events-none absolute bottom-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/55 text-white/90">
              <Maximize2 className="size-3" />
            </span>
          )}
        </div>
      )}

      {/* Mode 1: Phone = full-width compact bottom bar; Desktop = centered floating pill */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-1.5 md:inset-x-3 md:bottom-5 md:gap-2">
        {audioPlaybackBlocked && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className="pointer-events-auto mx-3 flex items-center gap-2 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 shadow-lg cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Tap to Enable {speakerName}&apos;s Voice
          </button>
        )}

        {(latestSpeakerLine || errorText) && (
          <div className="pointer-events-auto mx-3 max-w-[calc(100vw-24px)] rounded-full bg-slate-950/88 px-3.5 py-1.5 text-center text-[11px] leading-snug text-white shadow-xl ring-1 ring-white/15 backdrop-blur-md md:max-w-xl md:rounded-2xl md:px-4 md:py-2 md:text-xs">
            {errorText ? (
              <span className="inline-flex items-center gap-1.5 text-rose-300 truncate max-w-full">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{errorText}</span>
                <button
                  type="button"
                  onClick={onReconnect}
                  className="ml-1 shrink-0 underline font-semibold text-white cursor-pointer"
                >
                  Retry
                </button>
              </span>
            ) : (
              <>
                {/* Phone: strictly 1 sentence in 1 crisp line */}
                <p className="truncate whitespace-nowrap md:hidden">
                  <span className="font-semibold text-teal-300">{speakerName}: </span>
                  {shortLine}
                </p>
                {/* Desktop: full readable caption */}
                <p className="hidden md:block">
                  <span className="font-semibold text-teal-300">{speakerName}: </span>
                  {latestSpeakerLine}
                </p>
              </>
            )}
          </div>
        )}

        <div className="pointer-events-auto w-full flex items-center justify-between gap-2 bg-slate-950/92 px-3.5 py-2.5 text-white shadow-2xl border-t border-white/15 backdrop-blur-md md:w-auto md:justify-center md:rounded-full md:border-t-0 md:ring-1 md:ring-white/15 md:px-3 md:py-2">
          <div className="flex items-center gap-2.5 min-w-0 md:px-2">
            {isConnecting ? (
              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-amber-300" />
            ) : (
              <span
                className={`size-2.5 shrink-0 rounded-full ${
                  isConnected
                    ? visualState === 'speaking'
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-teal-400'
                    : 'bg-slate-400'
                }`}
              />
            )}
            <div className="text-left leading-tight min-w-0">
              <div className="text-sm font-bold truncate md:text-xs md:font-semibold">
                {speakerName}
              </div>
              {isDisconnected ? (
                <div className="text-[11px] text-teal-200/90 truncate">
                  {roleLabel}
                </div>
              ) : (
                <>
                  <div className="text-[11px] text-teal-200/90 truncate md:text-[10px] md:text-slate-300 md:max-w-[175px]">
                    {isConnecting
                      ? 'Connecting Gemini 4 Live...'
                      : visualState === 'speaking'
                      ? 'Speaking...'
                      : !isMuted
                      ? 'Listening live'
                      : 'Standby (muted)'}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate md:hidden">
                    {roleLabel}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="hidden md:block h-5 w-px bg-white/15" />

          {isDisconnected ? (
            <button
              type="button"
              onClick={onReconnect}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-teal-600 hover:bg-teal-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0 md:gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`p-2 rounded-full border transition-colors cursor-pointer ${
                  isMuted
                    ? 'bg-rose-500 border-rose-400 text-white'
                    : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
                }`}
              >
                {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onToggleCamera}
                title={
                  isCameraActive
                    ? 'Turn off camera'
                    : isReception
                    ? 'Show camera to receptionist'
                    : 'Show camera to doctor'
                }
                aria-label={
                  isCameraActive
                    ? 'Turn off camera'
                    : isReception
                    ? 'Show camera to receptionist'
                    : 'Show camera to doctor'
                }
                className={`p-2 rounded-full border transition-colors cursor-pointer ${
                  isCameraActive
                    ? 'bg-teal-500 border-teal-400 text-white'
                    : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
                }`}
              >
                {isCameraActive ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
              </button>

              {!isReception && onUploadPrescription && (
                <button
                  type="button"
                  onClick={onUploadPrescription}
                  title="Upload prescription or lab report"
                  aria-label="Upload prescription or lab report"
                  className="flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 px-2.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer md:px-3 md:py-1.5"
                >
                  <Upload className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  <span className="hidden sm:inline">Upload [U]</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenChatModal}
                title={isReception ? 'Open check-in form' : 'Open chat'}
                className="flex items-center gap-1.5 rounded-full bg-teal-600 hover:bg-teal-500 px-2.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer md:px-3 md:py-1.5"
              >
                <MessageSquareText className="w-4 h-4 md:w-3.5 md:h-3.5" />
                <span className="hidden sm:inline">{isReception ? 'Type Form [E]' : 'Chat'}</span>
              </button>

              <button
                type="button"
                onClick={onEnd}
                title="End live consultation"
                aria-label="End live consultation"
                className="p-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
