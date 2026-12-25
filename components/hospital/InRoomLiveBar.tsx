'use client';

import {
  Camera,
  CameraOff,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  AlertCircle,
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
  onOpenChatModal: () => void;
  onReconnect: () => void;
  onEnd: () => void;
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
  onOpenChatModal,
  onReconnect,
  onEnd,
}: InRoomLiveBarProps) {
  return (
    <>
      {/* Live Camera PiP (only visible when camera is turned on during Mode 1 3D consultation) */}
      <div
        className={`pointer-events-auto fixed bottom-28 right-4 z-40 w-40 aspect-[4/3] rounded-2xl overflow-hidden border-2 border-white/30 bg-slate-950/90 shadow-2xl transition-opacity lg:right-6 ${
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
        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-semibold text-white">
          You (Live)
        </span>
      </div>

      {/* Mode 1: In-Room Live 3D Consultation Floating Dock */}
      <div className="pointer-events-none fixed inset-x-3 bottom-20 z-40 flex flex-col items-center gap-2 lg:bottom-5">
        {audioPlaybackBlocked && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 shadow-lg cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Tap to Enable {speakerName}&apos;s Voice
          </button>
        )}

        {(latestSpeakerLine || errorText) && (
          <div className="pointer-events-auto max-w-xl rounded-2xl bg-slate-950/85 px-4 py-2 text-center text-xs leading-relaxed text-white shadow-xl ring-1 ring-white/15 backdrop-blur-md">
            {errorText ? (
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorText}</span>
                <button
                  type="button"
                  onClick={onReconnect}
                  className="ml-2 underline font-semibold text-white cursor-pointer"
                >
                  Retry
                </button>
              </span>
            ) : (
              <span>
                <span className="font-semibold text-teal-300">{speakerName}: </span>
                {latestSpeakerLine}
              </span>
            )}
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-full bg-slate-950/88 px-3 py-2 text-white shadow-2xl ring-1 ring-white/15 backdrop-blur-md">
          <div className="flex items-center gap-2 px-2">
            {isConnecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
            ) : (
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isConnected
                    ? visualState === 'speaking'
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-teal-400'
                    : 'bg-slate-400'
                }`}
              />
            )}
            <div className="text-left leading-tight">
              <div className="text-[11px] font-semibold">
                {speakerName} · {speakerSubtitle || '3D Live'}
              </div>
              <div className="text-[10px] text-slate-300 max-w-[175px] truncate">
                {isConnecting
                  ? 'Connecting Gemini 4 Live...'
                  : visualState === 'speaking'
                  ? 'Speaking...'
                  : isConnected && !isMuted
                  ? 'Listening live'
                  : isConnected && isMuted
                  ? 'Standby (muted)'
                  : statusText}
              </div>
            </div>
          </div>

          <div className="h-5 w-px bg-white/15" />

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`p-2 rounded-full border transition-colors cursor-pointer ${
              isMuted
                ? 'bg-rose-500 border-rose-400 text-white'
                : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
            }`}
          >
            {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {!isReception && (
            <button
              type="button"
              onClick={onToggleCamera}
              title={isCameraActive ? 'Turn off camera' : 'Show camera to doctor'}
              className={`p-2 rounded-full border transition-colors cursor-pointer ${
                isCameraActive
                  ? 'bg-teal-500 border-teal-400 text-white'
                  : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
              }`}
            >
              {isCameraActive ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenChatModal}
            className="flex items-center gap-1.5 rounded-full bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>{isReception ? 'Type Form [E]' : 'Chat & Rx [E]'}</span>
          </button>

          <button
            type="button"
            onClick={onEnd}
            title="End live consultation"
            className="p-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
