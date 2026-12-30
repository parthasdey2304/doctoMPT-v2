'use client';

import React, { useRef, useState, useEffect } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Compass,
  Download,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneCall,
  Play,
  RefreshCw,
  SwitchCamera,
  Upload,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { ThreeDoctorAvatar } from '@/components/ThreeDoctorAvatar';
import type { MouthPose } from '@/lib/lip-sync';

interface LiveDoctorStageProps {
  uiStage: 'landing' | 'conversation' | 'camera';
  isMobileViewport: boolean;
  showDesktopLogs: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  isAnalyzingSnapshot: boolean;
  isMuted: boolean;
  isCameraActive: boolean;
  isDoctorSpeaking: boolean;
  isDoctorListening: boolean;
  statusText: string;
  cameraFacingMode: 'environment' | 'user';
  videoDevices: MediaDeviceInfo[];
  selectedVideoDeviceId: string;
  activeCameraLabel: string;
  cameraSignalState: 'off' | 'checking' | 'live' | 'blank';
  isStreamingFrames: boolean;
  frameIntervalMs: number;
  micLevel: number;
  speakerLevel: number;
  audioPlaybackBlocked: boolean;
  latestDoctorCaption: string;
  gyroTilt: { x: number; y: number };
  gyroActive: boolean;
  needsIosMotionPermission: boolean;
  getMouthPose: () => MouthPose;
  attachStreamToVideo: (el: HTMLVideoElement | null) => void;
  onStartConversation: () => void;
  onRequestIosMotionPermission: () => void;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onFlipCamera: () => void;
  onSelectCamera: (deviceId: string) => Promise<void>;
  onTryNextCamera: () => void;
  onRefreshVideoDevices: () => void;
  onToggleMute: () => void;
  onToggleStreamingFrames: () => void;
  onConnectLive: () => void;
  onDisconnectLive: () => void;
  onEnsureAudio: () => void;
  onSnapAndShow: () => void;
  onSaveManualSnapshot: () => void;
  onTriggerFileUpload: () => void;
  desktopPanelSlot: React.ReactNode;
}

export function LiveDoctorStage(p: LiveDoctorStageProps) {
  const [showCameraPicker, setShowCameraPicker] = useState(false);
  const cameraPickerRef = useRef<HTMLDivElement | null>(null);
  const mobileCaptionEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mobileCaptionEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [p.latestDoctorCaption]);

  useEffect(() => {
    if (!showCameraPicker) return;
    const handleOutside = (ev: MouseEvent) => {
      if (cameraPickerRef.current && !cameraPickerRef.current.contains(ev.target as Node)) {
        setShowCameraPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showCameraPicker]);

  const sharedCameraVideo = (
    <video
      ref={p.attachStreamToVideo}
      autoPlay
      playsInline
      muted
      className={`w-full h-full object-cover transition-opacity duration-200 ${
        p.cameraFacingMode === 'user' &&
        !/obs|virtual|phone link|link to windows/i.test(p.activeCameraLabel)
          ? 'scale-x-[-1]'
          : ''
      } ${p.isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
    />
  );

  const renderDoctorOverlayBadges = () => (
    <>
      <div className="absolute top-4 left-4 flex items-center gap-2 pointer-events-none z-10">
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase backdrop-blur-md border shadow-sm ${
            p.isConnected
              ? 'bg-emerald-600/85 text-white border-emerald-400/50'
              : p.isConnecting || p.isAnalyzingSnapshot
              ? 'bg-amber-600/85 text-white border-amber-400/50'
              : 'bg-black/50 text-white border-white/20'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              p.isConnected
                ? 'bg-white animate-pulse'
                : p.isConnecting || p.isAnalyzingSnapshot
                ? 'bg-white animate-ping'
                : 'bg-emerald-400'
            }`}
          />
          {p.isConnected ? 'LIVE' : p.isConnecting ? 'CONNECTING...' : 'AI ASSISTANT · 3D'}
        </span>
      </div>

      {p.needsIosMotionPermission && !p.gyroActive && p.isMobileViewport && (
        <button
          type="button"
          onClick={p.onRequestIosMotionPermission}
          className="absolute top-4 right-4 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-white text-[11px] font-semibold border border-white/20 cursor-pointer"
        >
          <Compass className="w-3.5 h-3.5" />
          3D Tilt
        </button>
      )}

      {p.isDoctorSpeaking && (
        <div className="absolute top-4 right-4 z-10 flex items-end gap-0.5 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-emerald-400/40 pointer-events-none">
          <span className="w-1 h-2 bg-emerald-400 rounded-full animate-pulse" />
          <span
            className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
            style={{ height: `${Math.max(8, Math.round(p.speakerLevel * 20))}px` }}
          />
          <span className="w-1 h-3.5 bg-emerald-300 rounded-full animate-pulse" />
          <span
            className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
            style={{ height: `${Math.max(6, Math.round(p.speakerLevel * 15))}px` }}
          />
        </div>
      )}
    </>
  );

  const renderCameraSourcePicker = () => (
    <div className="relative" ref={cameraPickerRef}>
      <button
        type="button"
        onClick={() => {
          p.onRefreshVideoDevices();
          setShowCameraPicker((prev) => !prev);
        }}
        className={`flex items-center gap-1.5 px-2.5 py-2.5 rounded-xl border transition-all cursor-pointer text-xs font-semibold ${
          showCameraPicker
            ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
            : 'border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 text-slate-700 dark:text-neutral-200'
        }`}
      >
        <Video className="w-4 h-4 text-teal-600 dark:text-teal-400" />
        <span className="hidden md:inline">Switch Camera</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${showCameraPicker ? 'rotate-180' : ''}`}
        />
      </button>

      {showCameraPicker && (
        <div className="absolute right-0 bottom-full mb-2 w-72 sm:w-80 rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-2xl p-2 z-40">
          <div className="flex items-center justify-between px-2.5 py-1.5 mb-1 border-b border-slate-100 dark:border-neutral-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              Select Camera Source
            </span>
            <button
              type="button"
              onClick={p.onRefreshVideoDevices}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh
            </button>
          </div>
          {p.videoDevices.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-neutral-400">
              No cameras detected yet. Turn on your camera first, then click Refresh.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1">
              {p.videoDevices.map((device, index) => {
                const isSelected = device.deviceId === p.selectedVideoDeviceId;
                const label = device.label || `Camera ${index + 1}`;
                return (
                  <button
                    key={device.deviceId || `cam-${index}`}
                    type="button"
                    onClick={async () => {
                      setShowCameraPicker(false);
                      await p.onSelectCamera(device.deviceId);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200 font-semibold border border-teal-500/30'
                        : 'hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      {(p.uiStage === 'landing' || (p.uiStage === 'conversation' && p.isMobileViewport)) && (
        <div className="hidden" aria-hidden="true">
          {sharedCameraVideo}
        </div>
      )}

      {/* STAGE 1: FULL-SCREEN LANDING */}
      {p.uiStage === 'landing' && (
        <div className="absolute inset-0 bg-slate-950">
          <picture className="pointer-events-none select-none absolute inset-0 block w-full h-full z-0">
            <source media="(min-width: 1024px)" srcSet="/dr-doctompt-live.jpg" />
            <img
              src="/dr-doctompt-phone.jpg"
              alt="DoctoMPT AI Clinical Assistant"
              fetchPriority="high"
              decoding="sync"
              className="w-full h-full object-cover object-center"
            />
          </picture>
          <div className="relative z-[1] w-full h-full">
            <ThreeDoctorAvatar
              variant={p.isMobileViewport ? 'phone' : 'desktop'}
              getMouthPose={p.getMouthPose}
              isListening={p.isDoctorListening}
              gyroTilt={p.gyroTilt}
            />
          </div>

          <div className="absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />
          {renderDoctorOverlayBadges()}

          <div className="absolute bottom-7 sm:bottom-10 inset-x-4 flex flex-col items-center text-center gap-3.5 z-10">
            <div className="relative overflow-hidden px-6 py-3.5 sm:px-8 sm:py-4 rounded-[26px] bg-gradient-to-b from-slate-900/45 via-slate-950/55 to-slate-950/65 backdrop-blur-2xl border border-white/25 shadow-2xl">
              <h2 className="relative text-xl sm:text-3xl font-bold text-white tracking-tight">
                DoctoMPT Clinical Assistant
              </h2>
              <p className="relative text-xs sm:text-sm text-white/90 mt-0.5">
                AI Pre-Consultation Triage · Draft Summaries Pending Licensed Physician Review
              </p>
            </div>

            <button
              type="button"
              onClick={p.onStartConversation}
              disabled={p.isConnecting}
              className="flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-teal-600 to-emerald-500 hover:from-teal-500 hover:to-emerald-400 disabled:opacity-60 text-white text-sm sm:text-base font-bold shadow-2xl transition-all hover:scale-[1.02] cursor-pointer"
            >
              {p.isConnecting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <PhoneCall className="w-5 h-5" />
              )}
              <span>{p.isConnecting ? 'Connecting...' : 'Start Conversation'}</span>
            </button>
          </div>
        </div>
      )}

      {/* DESKTOP STAGES 2 & 3 */}
      {p.uiStage !== 'landing' && !p.isMobileViewport && (
        <div
          className="absolute inset-0 bg-slate-50 dark:bg-[#09090b] overflow-hidden"
          style={
            {
              '--doc-col': 'clamp(320px, 31vw, 420px)',
              '--doc-h': 'calc(var(--doc-col) * 9 / 16)',
            } as React.CSSProperties
          }
        >
          <div
            className={`absolute overflow-hidden bg-slate-950 shadow-xl will-change-[left,top,width,height,border-radius] transition-[left,top,width,height,border-radius,border-color,box-shadow] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-20 ${
              p.isCameraActive
                ? p.isDoctorSpeaking
                  ? 'border border-emerald-400 ring-2 ring-emerald-500/40'
                  : 'border border-slate-200 dark:border-neutral-800'
                : 'border-0'
            }`}
            style={
              p.isCameraActive
                ? {
                    left: '20px',
                    top: '16px',
                    width: 'var(--doc-col)',
                    height: 'var(--doc-h)',
                    borderRadius: '24px',
                  }
                : {
                    left: '0px',
                    top: '0px',
                    width: p.showDesktopLogs ? 'calc(100% - var(--doc-col))' : '100%',
                    height: '100%',
                    borderRadius: '0px',
                  }
            }
          >
            <ThreeDoctorAvatar
              variant="desktop"
              getMouthPose={p.getMouthPose}
              isListening={p.isDoctorListening}
              gyroTilt={p.gyroTilt}
            />
            <div
              className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none transition-[height] duration-[520ms] ${
                p.isCameraActive ? 'h-20' : 'h-36'
              }`}
            />
            {renderDoctorOverlayBadges()}

            <div
              className={`absolute left-4 right-4 pointer-events-none transition-[bottom] duration-[520ms] ${
                p.isCameraActive ? 'bottom-3' : 'bottom-20 sm:bottom-24 left-5 right-5'
              }`}
            >
              <h2
                className={`font-bold text-white drop-shadow-md leading-tight ${
                  p.isCameraActive ? 'text-sm' : 'text-lg sm:text-xl'
                }`}
              >
                DoctoMPT AI Clinical Assistant
              </h2>
              <p className="text-[11px] text-white/80 drop-shadow-sm leading-tight truncate">
                {p.isCameraActive ? 'Pre-Consultation Decision Support' : p.statusText}
              </p>
            </div>

            <div
              className={`absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-full bg-black/65 backdrop-blur-xl border border-white/15 shadow-2xl max-w-[calc(100%-1.5rem)] transition-all duration-300 ${
                p.isCameraActive
                  ? 'opacity-0 translate-y-4 pointer-events-none'
                  : 'opacity-100 translate-y-0 pointer-events-auto'
              }`}
            >
              <button
                type="button"
                onClick={p.onStartCamera}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Turn On Camera</span>
              </button>

              {p.audioPlaybackBlocked && (
                <button
                  type="button"
                  onClick={p.onEnsureAudio}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-amber-500 text-slate-950 text-xs font-bold whitespace-nowrap cursor-pointer animate-pulse"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Enable Audio</span>
                </button>
              )}

              {p.isConnected && (
                <button
                  type="button"
                  onClick={p.onToggleMute}
                  className={`p-2 rounded-full border cursor-pointer ${
                    p.isMuted
                      ? 'bg-red-600 border-red-400 text-white'
                      : 'bg-white/15 border-white/20 text-white'
                  }`}
                >
                  {p.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}

              {p.isConnected ? (
                <button
                  type="button"
                  onClick={p.onDisconnectLive}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <VideoOff className="w-4 h-4" />
                  <span>End</span>
                </button>
              ) : p.isConnecting ? (
                <button
                  type="button"
                  onClick={p.onDisconnectLive}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-amber-600 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={p.onConnectLive}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>Reconnect</span>
                </button>
              )}
            </div>
          </div>

          {/* Desktop Chat Panel */}
          <aside
            className={`absolute flex flex-col bg-white dark:bg-[#0c0c0f] overflow-hidden min-h-0 transition-[left,top,width,height,border-radius,opacity,transform] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-30 ${
              p.isCameraActive
                ? 'border border-slate-200 dark:border-neutral-800 shadow-sm'
                : 'border-l border-slate-200 dark:border-neutral-800 shadow-2xl'
            } ${
              p.showDesktopLogs
                ? 'opacity-100 translate-x-0 pointer-events-auto'
                : 'opacity-0 -translate-x-8 pointer-events-none'
            }`}
            style={
              p.isCameraActive
                ? {
                    left: '20px',
                    top: 'calc(16px + var(--doc-h) + 16px)',
                    width: 'var(--doc-col)',
                    height: 'calc(100% - 32px - var(--doc-h) - 16px)',
                    borderRadius: '24px',
                  }
                : {
                    left: 'calc(100% - var(--doc-col))',
                    top: '0px',
                    width: 'var(--doc-col)',
                    height: '100%',
                    borderRadius: '0px',
                  }
            }
          >
            {p.desktopPanelSlot}
          </aside>

          {/* Desktop Camera Stage */}
          <section
            className={`absolute flex flex-col gap-3 min-h-0 transition-[opacity,transform] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-10 ${
              p.isCameraActive
                ? 'opacity-100 scale-100 pointer-events-auto'
                : 'opacity-0 scale-95 pointer-events-none'
            }`}
            style={{
              left: 'calc(20px + var(--doc-col) + 16px)',
              right: '20px',
              top: '16px',
              bottom: '16px',
            }}
          >
            <div className="relative flex-1 rounded-3xl overflow-hidden border border-slate-200 dark:border-neutral-800 bg-slate-950 shadow-xl min-h-0">
              <div className="absolute inset-0">{sharedCameraVideo}</div>

              <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] font-bold border border-white/15 max-w-[75%]">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      p.cameraSignalState === 'blank'
                        ? 'bg-amber-400'
                        : p.cameraSignalState === 'checking'
                        ? 'bg-amber-300 animate-ping'
                        : p.isConnected && p.isStreamingFrames
                        ? 'bg-red-500 animate-pulse'
                        : 'bg-teal-400'
                    }`}
                  />
                  <span className="truncate">
                    {p.cameraSignalState === 'checking'
                      ? 'CHECKING CAMERA...'
                      : p.cameraSignalState === 'blank'
                      ? `NO SIGNAL · ${p.activeCameraLabel || 'Camera'}`
                      : p.isConnected
                      ? p.isStreamingFrames
                        ? `LIVE · ${p.activeCameraLabel || 'Your Camera'}`
                        : 'STREAM PAUSED'
                      : `READY · ${p.activeCameraLabel || 'Your Camera'}`}
                  </span>
                </span>
              </div>

              {p.cameraSignalState === 'blank' && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-slate-950/85 backdrop-blur-sm">
                  <AlertCircle className="w-10 h-10 text-amber-400 mb-3" />
                  <h3 className="text-base font-bold text-white mb-1">
                    No live video signal detected
                  </h3>
                  <p className="text-xs text-slate-300 max-w-md mb-4">
                    <strong>{p.activeCameraLabel || 'Selected camera'}</strong> is sending a blank frame.
                  </p>
                  <button
                    type="button"
                    onClick={p.onTryNextCamera}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <SwitchCamera className="w-4 h-4" />
                    <span>Try Another Camera</span>
                  </button>
                </div>
              )}

              {p.isConnected && (
                <div className="absolute bottom-3.5 left-3.5 z-20 flex items-center gap-3 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 pointer-events-none">
                  <div className="flex items-center gap-1.5">
                    <Mic className="w-3 h-3 text-emerald-400" />
                    <div className="w-12 h-1.5 rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${Math.min(100, Math.round(p.micLevel * 100))}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Volume2 className="w-3 h-3 text-teal-400" />
                    <div className="w-12 h-1.5 rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full bg-teal-400"
                        style={{ width: `${Math.min(100, Math.round(p.speakerLevel * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {!p.isConnected ? (
                  <button
                    type="button"
                    onClick={p.onConnectLive}
                    disabled={p.isConnecting}
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
                  >
                    {p.isConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4" />}
                    {p.isConnecting ? 'Connecting...' : 'Start Live'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={p.onDisconnectLive}
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-red-600 text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
                  >
                    <VideoOff className="w-4 h-4" />
                    End Live
                  </button>
                )}

                <button
                  type="button"
                  onClick={p.onSnapAndShow}
                  disabled={p.isAnalyzingSnapshot}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {p.isAnalyzingSnapshot ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  <span>Snap &amp; Ask</span>
                </button>

                <button
                  type="button"
                  onClick={p.onSaveManualSnapshot}
                  disabled={p.cameraSignalState === 'blank'}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>Save .webp</span>
                </button>

                <button
                  type="button"
                  onClick={p.onTriggerFileUpload}
                  disabled={p.isAnalyzingSnapshot}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {p.isConnected && (
                  <>
                    <button
                      type="button"
                      onClick={p.onToggleMute}
                      className={`p-2.5 rounded-xl border cursor-pointer ${
                        p.isMuted
                          ? 'border-red-300 bg-red-50 text-red-600'
                          : 'border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800'
                      }`}
                    >
                      {p.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={p.onToggleStreamingFrames}
                      className="inline-flex p-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 cursor-pointer"
                    >
                      {p.isStreamingFrames ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                  </>
                )}

                {renderCameraSourcePicker()}

                <button
                  type="button"
                  onClick={p.onFlipCamera}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 cursor-pointer"
                  title="Flip front / rear camera"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={p.onStopCamera}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  title="Turn off camera"
                >
                  <CameraOff className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* MOBILE / TABLET (<1024px) STAGES 2 & 3 */}
      {p.uiStage !== 'landing' && p.isMobileViewport && (
        <div className="absolute inset-0 bg-slate-950 animate-live-stage">
          {!p.isCameraActive ? (
            <>
              <ThreeDoctorAvatar
                variant="phone"
                getMouthPose={p.getMouthPose}
                isListening={p.isDoctorListening}
                gyroTilt={p.gyroTilt}
              />
              <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />
              {renderDoctorOverlayBadges()}

              {p.latestDoctorCaption && (
                <div className="absolute top-14 inset-x-3 z-20 pointer-events-auto">
                  <div className="rounded-2xl bg-slate-950/75 backdrop-blur-xl border border-white/20 px-3.5 py-2.5 max-h-32 overflow-y-auto">
                    <p className="text-xs leading-relaxed text-white/95 font-medium">
                      {p.latestDoctorCaption}
                    </p>
                    <div ref={mobileCaptionEndRef} />
                  </div>
                </div>
              )}

              <div className="absolute bottom-20 left-5 right-5 pointer-events-none">
                <h2 className="text-lg font-bold text-white drop-shadow-md">
                  DoctoMPT AI Clinical Assistant
                </h2>
                <p className="text-xs text-white/80 drop-shadow-sm">{p.statusText}</p>
              </div>
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-full bg-black/65 backdrop-blur-xl border border-white/15 shadow-2xl">
                <button
                  type="button"
                  onClick={p.onStartCamera}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-600 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Turn On Camera</span>
                </button>
                {p.isConnected ? (
                  <button
                    type="button"
                    onClick={p.onDisconnectLive}
                    className="p-2 rounded-full bg-red-600 text-white cursor-pointer"
                  >
                    <VideoOff className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={p.onConnectLive}
                    className="p-2 rounded-full bg-emerald-600 text-white cursor-pointer"
                  >
                    <PhoneCall className="w-4 h-4" />
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="absolute inset-0 flex flex-col p-3 gap-2.5">
              <div className="relative flex-1 rounded-3xl overflow-hidden border border-neutral-800 bg-slate-950 shadow-xl">
                <div className="absolute inset-0">{sharedCameraVideo}</div>
                <div
                  className={`absolute bottom-3.5 right-3.5 z-20 w-24 aspect-[3/4] rounded-2xl overflow-hidden border-2 shadow-xl bg-slate-900 pointer-events-none ${
                    p.isDoctorSpeaking ? 'border-emerald-400' : 'border-white/40'
                  }`}
                >
                  <ThreeDoctorAvatar
                    variant="phone"
                    getMouthPose={p.getMouthPose}
                    isListening={p.isDoctorListening}
                    gyroTilt={p.gyroTilt}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl border border-neutral-800 bg-white dark:bg-neutral-900 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={p.onSnapAndShow}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 text-xs font-semibold cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Snap</span>
                  </button>
                  <button
                    type="button"
                    onClick={p.onSaveManualSnapshot}
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-teal-600" />
                    <span>.webp</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={p.onFlipCamera}
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                  >
                    <SwitchCamera className="w-4 h-4" />
                    <span>{p.cameraFacingMode === 'environment' ? 'Rear' : 'Front'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={p.onStopCamera}
                    className="p-2 rounded-xl border border-slate-200 dark:border-neutral-700 cursor-pointer"
                  >
                    <CameraOff className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
