'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { DEFAULT_CONSULTATION_LANGUAGE } from '@/lib/constants';
import type { DoctorVisualState, PrescriptionData } from '@/types/consultation';
import { useAudioPipeline } from './live-doctor/audioPipeline';
import { useCameraStream } from './live-doctor/cameraStream';
import { useGeminiLiveTransport } from './live-doctor/geminiLiveTransport';
import { useSessionResumption } from './live-doctor/sessionResumption';
import { createDraftConfirmationState } from './live-doctor/toolDispatcher';
import type {
  LiveDoctorMessage,
  PendingDraftConfirmation,
  UseLiveDoctorOptions,
} from './live-doctor/types';

export type { LiveDoctorMessage, PendingDraftConfirmation, UseLiveDoctorOptions };

export function useLiveDoctor({
  customApiKey = '',
  consultationLanguage = DEFAULT_CONSULTATION_LANGUAGE,
  frameIntervalMs = 1000,
  voiceName = 'Charon',
  customSystemInstruction,
  initialGreetingPrompt,
  autoGreet = true,
  extraTools,
  onCustomToolCall,
  externalPatientContext = '',
  structuredPatientContext,
  activePrescription = null,
  onPrescriptionRequested,
  onDraftConfirmationRequested,
}: UseLiveDoctorOptions = {}) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isAnalyzingSnapshot, setIsAnalyzingSnapshot] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [statusText, setStatusText] = useState(
    'Ready — turn on your camera or start Live Consultation'
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [visualState, setVisualState] = useState<DoctorVisualState>('idle');

  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [loadedHistorySummary, setLoadedHistorySummary] = useState('');
  const [messages, setMessages] = useState<LiveDoctorMessage[]>([]);
  const [pendingDraftConfirmation, setPendingDraftConfirmation] =
    useState<PendingDraftConfirmation | null>(null);

  const messagesRef = useRef<LiveDoctorMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const patientIdRef = useRef(structuredPatientContext?.patientId || '');
  const patientNameRef = useRef('');
  const patientAgeRef = useRef('');
  const voiceNameRef = useRef<'Charon' | 'Aoede'>(voiceName);
  const customSystemInstructionRef = useRef(customSystemInstruction);
  const initialGreetingPromptRef = useRef(initialGreetingPrompt);
  const autoGreetRef = useRef(autoGreet);
  const extraToolsRef = useRef(extraTools);
  const onCustomToolCallRef = useRef(onCustomToolCall);
  const externalPatientContextRef = useRef(externalPatientContext);
  const structuredPatientContextRef = useRef(structuredPatientContext);
  const activePrescriptionRef = useRef<PrescriptionData | null>(activePrescription);
  const loadedHistorySummaryRef = useRef('');
  const onPrescriptionRequestedRef = useRef(onPrescriptionRequested);
  const onDraftConfirmationRequestedRef = useRef(onDraftConfirmationRequested);

  useEffect(() => {
    patientIdRef.current = structuredPatientContext?.patientId || '';
    structuredPatientContextRef.current = structuredPatientContext;
  }, [structuredPatientContext]);
  useEffect(() => {
    voiceNameRef.current = voiceName;
  }, [voiceName]);
  useEffect(() => {
    customSystemInstructionRef.current = customSystemInstruction;
  }, [customSystemInstruction]);
  useEffect(() => {
    initialGreetingPromptRef.current = initialGreetingPrompt;
  }, [initialGreetingPrompt]);
  useEffect(() => {
    autoGreetRef.current = autoGreet;
  }, [autoGreet]);
  useEffect(() => {
    extraToolsRef.current = extraTools;
  }, [extraTools]);
  useEffect(() => {
    onCustomToolCallRef.current = onCustomToolCall;
  }, [onCustomToolCall]);
  useEffect(() => {
    patientNameRef.current = patientName;
  }, [patientName]);
  useEffect(() => {
    patientAgeRef.current = patientAge;
  }, [patientAge]);
  useEffect(() => {
    externalPatientContextRef.current = externalPatientContext;
  }, [externalPatientContext]);
  useEffect(() => {
    activePrescriptionRef.current = activePrescription;
  }, [activePrescription]);
  useEffect(() => {
    loadedHistorySummaryRef.current = loadedHistorySummary;
  }, [loadedHistorySummary]);
  useEffect(() => {
    onPrescriptionRequestedRef.current = onPrescriptionRequested;
  }, [onPrescriptionRequested]);
  useEffect(() => {
    onDraftConfirmationRequestedRef.current = onDraftConfirmationRequested;
  }, [onDraftConfirmationRequested]);

  const sessionRef = useRef<any>(null);
  const connectAttemptIdRef = useRef<number>(0);
  const isMutedRef = useRef(isMuted);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const currentDoctorTurnRef = useRef('');
  const currentDoctorMsgIdRef = useRef<string | null>(null);
  const currentUserTurnRef = useRef('');
  const currentUserMsgIdRef = useRef<string | null>(null);

  const upsertPatientTranscript = useCallback(
    (msgId: string, text: string, isInterim: boolean) => {
      const doctorId = currentDoctorMsgIdRef.current;
      const ts = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === msgId)) {
          return prev.map((m) => (m.id === msgId ? { ...m, text, isInterim } : m));
        }
        const newItem: LiveDoctorMessage = {
          id: msgId,
          role: 'patient',
          text,
          timestamp: ts,
          source: 'live',
          isInterim,
        };
        if (doctorId) {
          const docIdx = prev.findIndex((m) => m.id === doctorId);
          if (docIdx !== -1) {
            return [...prev.slice(0, docIdx), newItem, ...prev.slice(docIdx)];
          }
        }
        return [...prev, newItem];
      });
    },
    []
  );

  const removeMessageById = useCallback((msgId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  }, []);

  const appendMessage = useCallback((msg: LiveDoctorMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const audio = useAudioPipeline({
    consultationLanguage,
    setVisualState,
    setStatusText,
    setErrorText,
    isMutedRef,
    sessionRef,
    connectAttemptIdRef,
    currentUserTurnRef,
    currentUserMsgIdRef,
    upsertPatientTranscript,
    removeMessageById,
  });

  const camera = useCameraStream({
    isConnected,
    frameIntervalMs,
    sessionRef,
    appendMessage,
  });

  const resumption = useSessionResumption(customApiKey);

  const takeClinicalSnapshotRef = useRef(camera.takeClinicalSnapshot);
  useEffect(() => {
    takeClinicalSnapshotRef.current = camera.takeClinicalSnapshot;
  }, [camera.takeClinicalSnapshot]);

  const handleDraftRequested = useCallback((pending: PendingDraftConfirmation) => {
    setPendingDraftConfirmation(pending);
    onDraftConfirmationRequestedRef.current?.(pending);
  }, []);

  const requestDraftConfirmation = useCallback(
    (reason = 'Ready to generate draft clinical summary', source: 'tool' | 'manual' = 'manual') => {
      const pending = createDraftConfirmationState(reason, source);
      handleDraftRequested(pending);
    },
    [handleDraftRequested]
  );

  const confirmDraftGeneration = useCallback(() => {
    const reason = pendingDraftConfirmation?.reason;
    setPendingDraftConfirmation(null);
    onPrescriptionRequestedRef.current?.(reason);
  }, [pendingDraftConfirmation]);

  const dismissDraftConfirmation = useCallback(() => {
    setPendingDraftConfirmation(null);
  }, []);

  const transport = useGeminiLiveTransport({
    customApiKey,
    consultationLanguage,
    voiceNameRef,
    customSystemInstructionRef,
    initialGreetingPromptRef,
    autoGreetRef,
    extraToolsRef,
    onCustomToolCallRef,
    externalPatientContextRef,
    structuredPatientContextRef,
    loadedHistorySummaryRef,
    activePrescriptionRef,
    patientIdRef,
    patientNameRef,
    patientAgeRef,
    messagesRef,
    setMessages,
    setPatientName,
    setPatientAge,
    setLoadedHistorySummary,
    setIsConnected,
    setIsConnecting,
    setIsAnalyzingSnapshot,
    setStatusText,
    setErrorText,
    setVisualState,
    setFramesSent: camera.setFramesSent,
    isConnected,
    isMutedRef,
    setIsMuted,
    sessionRef,
    connectAttemptIdRef,
    resumptionHandleRef: resumption.resumptionHandleRef,
    consumeOrFetchToken: resumption.consumeOrFetchToken,
    fetchFreshToken: resumption.fetchFreshToken,
    prefetchLiveToken: resumption.prefetchLiveToken,
    ensurePlaybackAudioContext: audio.ensurePlaybackAudioContext,
    playPcmChunk: audio.playPcmChunk,
    attachMicrophoneInput: audio.attachMicrophoneInput,
    handleInterruption: audio.handleInterruption,
    stopAudio: audio.stopAudio,
    stopLocalSpeech: audio.stopLocalSpeech,
    speakTextLocal: audio.speakTextLocal,
    micStreamRef: audio.micStreamRef,
    recognitionRef: audio.recognitionRef,
    recognitionActiveRef: audio.recognitionActiveRef,
    isDoctorSpeakingRef: audio.isDoctorSpeakingRef,
    currentDoctorTurnRef,
    currentDoctorMsgIdRef,
    currentUserTurnRef,
    currentUserMsgIdRef,
    upsertPatientTranscript,
    captureFrameBase64: camera.captureFrameBase64,
    captureFrameWebp: camera.captureFrameWebp,
    takeClinicalSnapshotRef,
    onDraftRequested: handleDraftRequested,
  });

  const disconnectRef = useRef(transport.disconnectLive);
  const stopCameraRef = useRef(camera.stopCamera);
  useEffect(() => {
    disconnectRef.current = transport.disconnectLive;
    stopCameraRef.current = camera.stopCamera;
  }, [transport.disconnectLive, camera.stopCamera]);

  useEffect(() => {
    return () => {
      disconnectRef.current(true);
      stopCameraRef.current();
    };
  }, []);

  return {
    videoRef: camera.videoRef,
    attachStreamToVideo: camera.attachStreamToVideo,
    isConnected,
    isConnecting,
    isAnalyzingSnapshot,
    isMuted,
    isDictating: audio.isDictating,
    statusText,
    errorText,
    setErrorText,
    visualState,
    setVisualState,
    setStatusText,
    patientName,
    patientAge,
    isCameraActive: camera.isCameraActive,
    cameraFacingMode: camera.cameraFacingMode,
    videoDevices: camera.videoDevices,
    selectedVideoDeviceId: camera.selectedVideoDeviceId,
    activeCameraLabel: camera.activeCameraLabel,
    cameraSignalState: camera.cameraSignalState,
    cameraError: camera.cameraError,
    isStreamingFrames: camera.isStreamingFrames,
    setIsStreamingFrames: camera.setIsStreamingFrames,
    framesSent: camera.framesSent,
    micLevel: audio.micLevel,
    speakerLevel: audio.speakerLevel,
    getMouthPose: audio.getMouthPose,
    audioPlaybackBlocked: audio.audioPlaybackBlocked,
    ensurePlaybackAudioContext: audio.ensurePlaybackAudioContext,
    speakRepliesInVisionMode: audio.speakRepliesInVisionMode,
    setSpeakRepliesInVisionMode: audio.setSpeakRepliesInVisionMode,
    messages,
    setMessages,
    setPatientName,
    setPatientAge,
    loadedHistorySummary,
    setLoadedHistorySummary,
    pendingDraftConfirmation,
    requestDraftConfirmation,
    confirmDraftGeneration,
    dismissDraftConfirmation,
    startCamera: camera.startCamera,
    stopCamera: camera.stopCamera,
    flipCamera: camera.flipCamera,
    selectCamera: camera.selectCamera,
    tryNextCamera: camera.tryNextCamera,
    refreshVideoDevices: camera.refreshVideoDevices,
    connectLive: transport.connectLive,
    disconnectLive: transport.disconnectLive,
    prefetchLiveToken: resumption.prefetchLiveToken,
    resetSessionResumption: resumption.resetSessionResumption,
    toggleMute: transport.toggleMute,
    setMutedState: transport.setMutedState,
    silencePlayback: transport.silencePlayback,
    sendLivePrompt: transport.sendLivePrompt,
    startDictation: audio.startDictation,
    stopDictation: audio.stopDictation,
    askWithVision: transport.askWithVision,
    captureFrameBase64: camera.captureFrameBase64,
    captureFrameWebp: camera.captureFrameWebp,
    takeClinicalSnapshot: camera.takeClinicalSnapshot,
    stopLocalSpeech: audio.stopLocalSpeech,
  };
}
