'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Camera,
  CameraOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  SwitchCamera,
  Send,
  Settings,
  Sun,
  Moon,
  Stethoscope,
  FileText,
  ArrowLeft,
  Upload,
  Pause,
  Play,
  AlertCircle,
  X,
  Volume2,
  VolumeX,
  Trash2,
  Eye,
  Loader2,
  ChevronDown,
  Check,
  RefreshCw,
  MessageSquareText,
  Pill,
  Compass,
  Download,
  PhoneCall,
  Paperclip,
  FlaskConical,
} from 'lucide-react';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import { ThreeDoctorAvatar } from '@/components/ThreeDoctorAvatar';
const LivePrescriptionCard = dynamic(
  () => import('@/components/LivePrescriptionCard').then((m) => m.LivePrescriptionCard),
  { ssr: false }
);
const LiveOcrModal = dynamic(
  () => import('@/components/LiveOcrModal').then((m) => m.LiveOcrModal),
  { ssr: false }
);
import {
  CONSULTATION_LANGUAGES,
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
  shouldAutoTriggerRx,
} from '@/lib/constants';
import { detectDevice, DeviceInfo } from '@/lib/device-detect';
import {
  PrescriptionData,
  PhysicalPrescriptionOCR,
  LabReportOCR,
  SavedConsultation,
} from '@/types/consultation';
import { formatErrorMessage } from '@/lib/error-utils';
import { buildResumedRecordContext, normalizeResumedTranscript } from '@/lib/patient-memory';

const QUICK_PROMPTS = [
  'Check this skin rash or redness',
  'Does this swelling look concerning?',
  'Can you examine my throat / tongue?',
  'What is this medicine strip used for?',
];

export default function LiveDoctorPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [apiKey, setApiKey] = useState('');
  const [draftApiKey, setDraftApiKey] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [frameIntervalMs, setFrameIntervalMs] = useState<number>(1000);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCameraPicker, setShowCameraPicker] = useState(false);
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [questionInput, setQuestionInput] = useState('');

  // Inline OCR bar state (directly below Doctor Chat header — 2 two-line upload buttons)
  const [scanningOcrTarget, setScanningOcrTarget] = useState<'prescription' | 'lab' | null>(null);
  const [inlineOcrError, setInlineOcrError] = useState<string | null>(null);
  const [scannedRxCount, setScannedRxCount] = useState(0);
  const [scannedLabCount, setScannedLabCount] = useState(0);
  const inlineOcrTargetRef = useRef<'prescription' | 'lab'>('prescription');
  const inlineOcrInputRef = useRef<HTMLInputElement | null>(null);

  // Tracks whether the conversation stage has begun (Stage 1 -> Stage 2 -> Stage 3)
  const [hasStartedConversation, setHasStartedConversation] = useState(false);

  // Device / OS & Gyroscope state for Phone & Tablet UI
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>(() => detectDevice());
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [showMobileLogs, setShowMobileLogs] = useState(false);
  const [showDesktopLogs, setShowDesktopLogs] = useState(true);
  const [showPrescriptionModal, setShowPrescriptionModal] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption: string;
    timestamp: string;
    format: string;
  } | null>(null);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [gyroTilt, setGyroTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [gyroActive, setGyroActive] = useState(false);

  // Prescription (Rx) state — gemini-3.5-flash-lite
  const [prescription, setPrescription] = useState<PrescriptionData | null>(null);
  const [isGeneratingPrescription, setIsGeneratingPrescription] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState<string | null>(null);
  const [savedSuccessMessage, setSavedSuccessMessage] = useState<string | null>(null);
  const [isSavingToDb, setIsSavingToDb] = useState(false);
  const [resumedContext, setResumedContext] = useState('');
  const resumedHydratedRef = useRef(false);
  const lastAutoTriggeredMsgIdRef = useRef<string | null>(null);
  const generateRxCallbackRef = useRef<() => void>(() => {});
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const desktopMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const mobileMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const cameraPickerRef = useRef<HTMLDivElement | null>(null);

  const {
    videoRef,
    attachStreamToVideo,
    isConnected,
    isConnecting,
    isAnalyzingSnapshot,
    isMuted,
    isDictating,
    statusText,
    errorText,
    setErrorText,
    visualState,
    setVisualState,
    setStatusText,
    patientName,
    patientAge,
    isCameraActive,
    cameraFacingMode,
    videoDevices,
    selectedVideoDeviceId,
    activeCameraLabel,
    cameraSignalState,
    cameraError,
    isStreamingFrames,
    setIsStreamingFrames,
    framesSent,
    micLevel,
    speakerLevel,
    getMouthPose,
    audioPlaybackBlocked,
    ensurePlaybackAudioContext,
    speakRepliesInVisionMode,
    setSpeakRepliesInVisionMode,
    messages,
    setMessages,
    setPatientName,
    setPatientAge,
    startCamera,
    stopCamera,
    flipCamera,
    selectCamera,
    tryNextCamera,
    refreshVideoDevices,
    connectLive,
    disconnectLive,
    resetSessionResumption,
    toggleMute,
    startDictation,
    stopDictation,
    askWithVision,
    takeClinicalSnapshot,
    stopLocalSpeech,
  } = useLiveDoctor({
    customApiKey: apiKey,
    consultationLanguage: selectedLanguage,
    frameIntervalMs,
    externalPatientContext: resumedContext,
    activePrescription: prescription,
    onPrescriptionRequested: () => {
      generateRxCallbackRef.current();
    },
  });

  // Determine the 3 clean progressive stages
  const uiStage: 'landing' | 'conversation' | 'camera' = isCameraActive
    ? 'camera'
    : hasStartedConversation || isConnected || isConnecting || messages.length > 0
    ? 'conversation'
    : 'landing';

  // Detect OS / viewport / theme / saved key
  useEffect(() => {
    setDeviceInfo(detectDevice());

    const checkViewport = () => setIsMobileViewport(window.innerWidth < 1024);
    checkViewport();
    window.addEventListener('resize', checkViewport);

    try {
      const savedTheme = localStorage.getItem('doctompt_theme') as 'light' | 'dark' | null;
      const initialTheme = savedTheme === 'dark' ? 'dark' : 'light';
      setTheme(initialTheme);
      document.documentElement.classList.toggle('dark', initialTheme === 'dark');

      const storedKey = localStorage.getItem('gemini_api_key') || '';
      setApiKey(storedKey);
      setDraftApiKey(storedKey);

      const storedLang = localStorage.getItem('doctor_language') as ConsultationLanguage | null;
      if (storedLang && CONSULTATION_LANGUAGES.some((l) => l.id === storedLang)) {
        setSelectedLanguage(storedLang);
      }
    } catch {
      // Ignore storage errors
    }

    return () => {
      window.removeEventListener('resize', checkViewport);
    };
  }, []);

  // Phone/tablet tilt tracking so turning the device turns the 3D doctor
  const attachGyroListener = useCallback(() => {
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const gamma = typeof event.gamma === 'number' ? event.gamma : 0;
      const beta = typeof event.beta === 'number' ? event.beta : 60;
      setGyroTilt({
        x: Math.max(-1, Math.min(1, gamma / 30)),
        y: Math.max(-1, Math.min(1, (beta - 60) / 30)),
      });
    };
    window.addEventListener('deviceorientation', handleOrientation, true);
    setGyroActive(true);
    return () => window.removeEventListener('deviceorientation', handleOrientation, true);
  }, []);

  useEffect(() => {
    if (!deviceInfo.supportsGyro || deviceInfo.needsIosMotionPermission) return;
    return attachGyroListener();
  }, [deviceInfo.supportsGyro, deviceInfo.needsIosMotionPermission, attachGyroListener]);

  const requestIosMotionPermission = async () => {
    try {
      const orientationEvent = window.DeviceOrientationEvent as
        | (typeof DeviceOrientationEvent & {
            requestPermission?: () => Promise<'granted' | 'denied'>;
          })
        | undefined;
      if (orientationEvent?.requestPermission) {
        const res = await orientationEvent.requestPermission();
        if (res === 'granted') attachGyroListener();
      }
    } catch {
      // Ignore denied
    }
  };

  // Auto-scroll conversation logs
  useEffect(() => {
    desktopMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    mobileMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isAnalyzingSnapshot, showMobileLogs]);

  // Close camera picker popover on outside click
  useEffect(() => {
    if (!showCameraPicker) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (cameraPickerRef.current && !cameraPickerRef.current.contains(event.target as Node)) {
        setShowCameraPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showCameraPicker]);

  // Close WhatsApp-style image lightbox on Escape
  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxImage]);

  const handleDownloadChatImage = (src: string, caption: string, format: string) => {
    const slug = (caption || 'clinical-photo')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const ext = format === 'png' ? 'png' : format === 'jpeg' ? 'jpg' : 'webp';
    const link = document.createElement('a');
    link.href = src;
    link.download = `doctor-${slug || 'photo'}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSaveManualSnapshot = () => {
    const res = takeClinicalSnapshot('Camera snapshot saved', 'patient');
    if (res.ok) {
      setSnapshotNotice('Saved .webp photo to Doctor Chat');
      setTimeout(() => setSnapshotNotice(null), 2400);
    }
  };

  // Start Conversation (transitions smoothly from Stage 1 full-screen Doctor -> Stage 2 Doctor + Log)
  const handleStartConversation = async () => {
    setHasStartedConversation(true);
    setShowDesktopLogs(true);
    await connectLive();
  };

  // Generate Prescription via /api/generate-prescription (gemini-3.5-flash-lite)
  const handleGeneratePrescription = useCallback(async () => {
    if (messages.length === 0) {
      setPrescriptionError('Please conduct at least one conversational exchange first.');
      return;
    }

    try {
      setIsGeneratingPrescription(true);
      setPrescriptionError(null);
      setVisualState('writing');
      setStatusText('Dr. DoctoMPT is preparing your prescription...');

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey.trim()) headers['x-gemini-api-key'] = apiKey.trim();

      const transcriptForRx = messages.map((m) => ({ role: m.role, text: m.text }));
      const transcriptWithPhotos = messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        timestamp: m.timestamp,
        ...(m.imagePreview ? { imagePreview: m.imagePreview } : {}),
        ...(m.imageFormat ? { imageFormat: m.imageFormat } : {}),
        ...(m.imageCaption ? { imageCaption: m.imageCaption } : {}),
      }));
      const res = await fetch('/api/generate-prescription', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          transcript: transcriptForRx,
          patientName: patientName || undefined,
          patientAge: patientAge || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate prescription');

      setPrescription(data);
      const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
      generatePrescriptionPdf(data, true);

      // Distinct card inside Doctor Examination Log across ALL devices
      setMessages((curr) => [
        ...curr,
        {
          id: `ld_rx_card_${Date.now()}`,
          role: 'doctor',
          text: `Your official medical prescription for ${data?.patientName || patientName || 'Patient'} has been generated and downloaded.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          kind: 'prescription',
          prescription: data,
        },
      ]);

      // Bring portrait multi-page prescription straight to the front on ALL devices
      setShowMobileLogs(false);
      setShowPrescriptionModal(true);

      // Auto-save to Supabase
      try {
        const activeCamLabel =
          videoDevices.find((d) => d.deviceId === selectedVideoDeviceId)?.label ||
          deviceInfo.label ||
          'Live Doctor';

        const saveRes = await fetch('/api/save-consultation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: transcriptWithPhotos,
            prescription: data,
            patientName: data?.patientName || patientName || 'Demo Patient',
            patientAge: data?.patientAge || patientAge || 'Not specified',
            primaryCondition: data?.chiefComplaint,
            chiefComplaint: data?.chiefComplaint,
            clinicalImpression: data?.assessmentNotes,
            doctorNotes: data?.assessmentNotes,
            language: selectedLanguage,
            audioDevice: `Live Doctor (${activeCamLabel})`,
          }),
        });

        if (saveRes.ok) {
          const saveResult = await saveRes.json();
          setSavedSuccessMessage(
            saveResult.source === 'firebase'
              ? 'Consultation and prescription saved to Firebase!'
              : saveResult.source === 'supabase'
              ? 'Consultation and prescription automatically saved to Supabase!'
              : 'Consultation and prescription saved to database!'
          );
          setTimeout(() => setSavedSuccessMessage(null), 4000);
        }
      } catch (autoSaveErr) {
        console.warn('Auto-save to Supabase failed:', autoSaveErr);
      }

      disconnectLive(true);
      setStatusText('Prescription ready & downloaded.');
    } catch (err: unknown) {
      setPrescriptionError(formatErrorMessage(err));
      lastAutoTriggeredMsgIdRef.current = null;
    } finally {
      setIsGeneratingPrescription(false);
      setVisualState('idle');
    }
  }, [
    messages,
    apiKey,
    patientName,
    patientAge,
    setVisualState,
    setStatusText,
    videoDevices,
    selectedVideoDeviceId,
    deviceInfo.label,
    selectedLanguage,
    disconnectLive,
    setMessages,
  ]);

  const handleSaveToDatabase = useCallback(async () => {
    if (messages.length === 0) return;
    try {
      setIsSavingToDb(true);
      const saveRes = await fetch('/api/save-consultation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: messages.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            timestamp: m.timestamp,
            ...(m.imagePreview ? { imagePreview: m.imagePreview } : {}),
            ...(m.imageFormat ? { imageFormat: m.imageFormat } : {}),
            ...(m.imageCaption ? { imageCaption: m.imageCaption } : {}),
          })),
          prescription: prescription || undefined,
          patientName: prescription?.patientName || patientName || 'Demo Patient',
          patientAge: prescription?.patientAge || patientAge || 'Not specified',
          primaryCondition: prescription?.chiefComplaint,
          chiefComplaint: prescription?.chiefComplaint,
          clinicalImpression: prescription?.assessmentNotes,
          doctorNotes: prescription?.assessmentNotes,
          language: selectedLanguage,
          audioDevice: `Live Doctor (${deviceInfo.label})`,
        }),
      });
      if (saveRes.ok) {
        const result = await saveRes.json();
        setSavedSuccessMessage(
          result.source === 'firebase'
            ? 'Consultation and prescription saved to Firebase!'
            : result.source === 'supabase'
            ? 'Consultation and prescription saved to Supabase!'
            : 'Consultation and prescription saved to database!'
        );
        setTimeout(() => setSavedSuccessMessage(null), 4000);
      }
    } finally {
      setIsSavingToDb(false);
    }
  }, [messages, prescription, patientName, patientAge, selectedLanguage, deviceInfo.label]);

  // Hydrate resumed consultation from /records (?resumeId=...) including .webp photos & Firebase history
  useEffect(() => {
    if (resumedHydratedRef.current) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const resumeId = params.get('resumeId');
    if (!resumeId) return;

    resumedHydratedRef.current = true;
    try {
      const raw = localStorage.getItem('doctompt_resumed_consultation');
      if (!raw) return;
      const record = JSON.parse(raw) as SavedConsultation;
      if (!record || (record.id && record.id !== resumeId)) return;

      const restoredMessages = normalizeResumedTranscript(record.transcript || []);
      if (restoredMessages.length > 0) {
        setMessages(restoredMessages);
      }
      if (record.patientName && record.patientName !== 'Demo Patient') {
        setPatientName(record.patientName);
      }
      if (record.patientAge && record.patientAge !== 'Not specified') {
        setPatientAge(record.patientAge);
      }
      if (record.prescription) {
        setPrescription(record.prescription);
      }

      const baseCtx = buildResumedRecordContext(record);
      setResumedContext(baseCtx);
      setHasStartedConversation(true);
      setStatusText(`Continuing consultation for ${record.patientName || 'patient'} — tap Reconnect to talk.`);
      localStorage.removeItem('doctompt_resumed_consultation');

      // Also fetch any OTHER past Firebase Firestore visits for this same patient
      if (record.patientName && record.patientName !== 'Demo Patient') {
        const q = new URLSearchParams({
          name: record.patientName,
          excludeId: record.id,
        });
        if (record.patientAge && record.patientAge !== 'Not specified') {
          q.set('age', record.patientAge);
        }
        fetch(`/api/patient-history?${q.toString()}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.summary) {
              setResumedContext(`${baseCtx}\n\n${data.summary}`);
            }
          })
          .catch(() => {});
      }
    } catch {
      // Ignore invalid localStorage payload
    }
  }, [setMessages, setPatientName, setPatientAge, setStatusText]);

  // Keep latest handleGeneratePrescription wired for Gemini Live generate_prescription tool calls
  useEffect(() => {
    generateRxCallbackRef.current = () => {
      if (!isGeneratingPrescription && messages.length > 0) {
        handleGeneratePrescription();
      }
    };
  }, [handleGeneratePrescription, isGeneratingPrescription, messages.length]);

  // Auto-trigger prescription on wrap-up confirmation or direct patient request
  useEffect(() => {
    if (messages.length === 0) {
      lastAutoTriggeredMsgIdRef.current = null;
      return;
    }
    const lastMsg = messages[messages.length - 1];
    if (
      isGeneratingPrescription ||
      !lastMsg ||
      lastMsg.kind === 'prescription' ||
      lastMsg.isInterim ||
      lastAutoTriggeredMsgIdRef.current === lastMsg.id ||
      messages.length < 2
    ) {
      return;
    }
    const textTurns = messages
      .filter((m) => m.kind !== 'prescription' && m.kind !== 'snapshot')
      .map((m) => ({ role: m.role, text: m.text }));
    if (shouldAutoTriggerRx(textTurns)) {
      lastAutoTriggeredMsgIdRef.current = lastMsg.id;
      handleGeneratePrescription();
    }
  }, [messages, isGeneratingPrescription, handleGeneratePrescription]);

  // OCR handlers (shared by both inline top OCR bar and modal)
  const handlePrescriptionScanned = (rx: PhysicalPrescriptionOCR) => {
    setScannedRxCount((c) => c + 1);
    const meds = (rx.medications || [])
      .map((m) => `${m.name}${m.dosage ? ` (${m.dosage})` : ''}`)
      .join(', ');
    const summary = `I uploaded my previous physical doctor's prescription.${
      rx.diagnosis ? ` Diagnosis: ${rx.diagnosis}.` : ''
    }${meds ? ` Prescribed medicines: ${meds}.` : ''} Please review it with me.`;
    setHasStartedConversation(true);
    setShowOcrModal(false);
    askWithVision(summary);
  };

  const handleLabReportScanned = (report: LabReportOCR) => {
    setScannedLabCount((c) => c + 1);
    const abnormal = report.abnormalFindings?.length
      ? ` Abnormal findings: ${report.abnormalFindings.slice(0, 4).join('; ')}.`
      : '';
    const summary = `I uploaded my laboratory test report. Impression: ${report.overallImpression}.${abnormal} Please review these results with me.`;
    setHasStartedConversation(true);
    setShowOcrModal(false);
    askWithVision(summary);
  };

  const triggerDirectOcrUpload = (target: 'prescription' | 'lab') => {
    inlineOcrTargetRef.current = target;
    setInlineOcrError(null);
    inlineOcrInputRef.current?.click();
  };

  const handleInlineOcrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const target = inlineOcrTargetRef.current;
    setInlineOcrError(null);
    setScanningOcrTarget(target);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const headers: Record<string, string> = {};
      if (apiKey.trim()) headers['x-gemini-api-key'] = apiKey.trim();
      const endpoint =
        target === 'prescription' ? '/api/ocr-prescription' : '/api/ocr-lab-report';
      const res = await fetch(endpoint, { method: 'POST', headers, body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not process document.');
      if (target === 'prescription' && data.prescription) {
        handlePrescriptionScanned(data.prescription);
      } else if (target === 'lab' && data.labReport) {
        handleLabReportScanned(data.labReport);
      }
    } catch (err: unknown) {
      setInlineOcrError(err instanceof Error ? err.message : 'OCR scan failed.');
    } finally {
      setScanningOcrTarget(null);
    }
  };

  const handleStartNewConsultation = () => {
    setPrescription(null);
    lastAutoTriggeredMsgIdRef.current = null;
    setMessages([]);
    setShowPrescriptionModal(false);
    setPrescriptionError(null);
    stopCamera();
    resetSessionResumption();
    disconnectLive(true, true);
    setHasStartedConversation(false);
    setStatusText('Ready for a new consultation.');
  };

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('doctompt_theme', next);
    } catch {
      // Ignore
    }
  };

  const handleSaveSettings = () => {
    const trimmed = draftApiKey.trim();
    setApiKey(trimmed);
    try {
      if (trimmed) localStorage.setItem('gemini_api_key', trimmed);
      else localStorage.removeItem('gemini_api_key');
    } catch {
      // Ignore
    }
    setShowSettingsModal(false);
  };

  const handleToggleDictation = async () => {
    if (isDictating) {
      const { text } = stopDictation(true);
      setQuestionInput('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
      if (text) {
        setHasStartedConversation(true);
        await askWithVision(text);
      }
      return;
    }
    setHasStartedConversation(true);
    startDictation((liveText) => {
      setQuestionInput(liveText);
      if (composerRef.current) {
        composerRef.current.style.height = 'auto';
        composerRef.current.style.height = `${Math.min(composerRef.current.scrollHeight, 112)}px`;
      }
    });
  };

  const handleSendQuestion = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isDictating) {
      const { text } = stopDictation(true);
      const q = (questionInput.trim() || text).trim();
      if (!q && !isCameraActive) return;
      setHasStartedConversation(true);
      setQuestionInput('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
      await askWithVision(
        q || 'Please examine what I am showing you right now and tell me what you notice.'
      );
      return;
    }
    const q = questionInput.trim();
    if (!q && !isCameraActive) return;
    setHasStartedConversation(true);
    setQuestionInput('');
    if (composerRef.current) composerRef.current.style.height = 'auto';
    await askWithVision(
      q || 'Please examine what I am showing you right now and tell me what you notice.'
    );
  };

  const handleSnapAndShow = async () => {
    setHasStartedConversation(true);
    if (!isCameraActive) {
      const ok = await startCamera(cameraFacingMode);
      if (!ok) return;
      setTimeout(() => {
        askWithVision(
          questionInput.trim() ||
            'Please examine what I am showing you on camera right now and tell me what you notice.'
        );
        setQuestionInput('');
      }, 450);
      return;
    }
    await askWithVision(
      questionInput.trim() ||
        'Please examine what I am showing you on camera right now and tell me what you notice.'
    );
    setQuestionInput('');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setHasStartedConversation(true);
      await askWithVision(
        questionInput.trim() ||
          'Please examine this photo and tell me what you notice and what I should do next.',
        dataUrl,
        file.type || 'image/jpeg'
      );
      setQuestionInput('');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const isDoctorSpeaking = visualState === 'speaking';
  const isDoctorListening = visualState === 'listening';


  // Live caption text showing what the doctor is saying in real time on phone screens
  const latestDoctorCaption = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'doctor' && m.kind !== 'snapshot' && m.kind !== 'prescription' && m.text.trim()) {
        return m.text.trim();
      }
    }
    return '';
  }, [messages]);

  const mobileCaptionEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    mobileCaptionEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [latestDoctorCaption]);

  // Reusable clean conversation stream (NO language pills!)
  const renderConversationMessages = (endRef: React.RefObject<HTMLDivElement | null>) => (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
      {messages.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center py-6 px-3">
          <p className="text-xs font-semibold text-slate-700 dark:text-neutral-200 mb-1">
            Doctor Chat
          </p>
          <p className="text-[11px] text-slate-500 dark:text-neutral-400 max-w-[260px] mb-3.5 leading-relaxed">
            Speak naturally with Dr. DoctoMPT or turn on your camera whenever you want to show
            something in real time.
          </p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  setHasStartedConversation(true);
                  askWithVision(prompt);
                }}
                disabled={isAnalyzingSnapshot}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/80 hover:border-teal-500/50 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 text-[11px] font-medium text-slate-700 dark:text-neutral-300 transition-colors cursor-pointer"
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
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center shrink-0 shadow-xs">
                      <Pill className="w-4 h-4 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                        Prescription Generated
                      </p>
                      <p className="text-[10px] text-emerald-700/90 dark:text-emerald-300/80 truncate">
                        {msg.prescription.patientName} · {msg.prescription.medications?.length || 0}{' '}
                        meds · {msg.timestamp}
                      </p>
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-mono text-[9px] font-semibold shrink-0">
                    PDF Ready
                  </span>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPrescription(msg.prescription || null);
                      setShowMobileLogs(false);
                      setShowPrescriptionModal(true);
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Show Prescription</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
                      generatePrescriptionPdf(msg.prescription!, true);
                    }}
                    className="px-2.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-neutral-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                    title="Download Prescription PDF"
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
                    : msg.kind === 'snapshot'
                    ? 'bg-slate-100 dark:bg-neutral-800/95 text-slate-900 dark:text-neutral-100 rounded-bl-sm border border-teal-500/35'
                    : 'bg-slate-100 dark:bg-neutral-800 text-slate-900 dark:text-neutral-100 rounded-bl-sm border border-slate-200/70 dark:border-neutral-700/70'
                }`}
              >
                {msg.imagePreview && (() => {
                  const fmt = msg.imageFormat || (msg.imagePreview.startsWith('data:image/webp') ? 'webp' : 'jpeg');
                  const caption = msg.imageCaption || (msg.role === 'doctor' ? 'Clinical examination photo' : 'Camera photo');
                  return (
                    <div className="relative group w-full rounded-xl overflow-hidden mb-1.5 bg-slate-900">
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: msg.imagePreview!,
                            caption,
                            timestamp: msg.timestamp,
                            format: fmt,
                          })
                        }
                        className="block w-full text-left cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-teal-400"
                        title="Click to view full photo"
                      >
                        <img
                          src={msg.imagePreview}
                          alt={caption}
                          className="block w-full aspect-[4/3] object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                          <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 rounded-full bg-black/65 text-white text-[10px] font-semibold backdrop-blur-sm">
                            Tap to view
                          </span>
                        </div>
                      </button>
                      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                        <span className="px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-sm text-white font-mono text-[9px] font-bold uppercase">
                          .{fmt}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadChatImage(msg.imagePreview!, caption, fmt);
                          }}
                          className="pointer-events-auto p-1 rounded-md bg-black/65 hover:bg-black/85 text-white backdrop-blur-sm transition-colors cursor-pointer"
                          title={`Download .${fmt}`}
                          aria-label={`Download .${fmt} photo`}
                        >
                          <Download className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })()}
                <p
                  className={`${
                    msg.imagePreview ? 'px-1.5 pb-1 pt-0.5' : ''
                  } whitespace-pre-wrap break-words`}
                >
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
                /turn on (?:the |your )?camera|show (?:me|it) (?:on|using|via) (?:the |your )?camera|hold it up to (?:the |your )?camera/i.test(
                  msg.text
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileLogs(false);
                      startCamera(cameraFacingMode);
                    }}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Turn On Camera</span>
                  </button>
                )}
              <span className="mt-0.5 px-1 text-[10px] text-slate-400 dark:text-neutral-500">
                {msg.role === 'patient' ? 'You' : 'Dr. DoctoMPT'} · {msg.timestamp}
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

      <div ref={endRef} />
    </div>
  );

  // Reusable message composer
  const renderComposer = () => (
    <form
      onSubmit={handleSendQuestion}
      className="p-2.5 border-t border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/50"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowOcrModal(true)}
          className="p-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-600 dark:text-neutral-300 hover:text-teal-600 transition-colors cursor-pointer"
          title="Upload previous doctor prescription or lab test report"
        >
          <Paperclip className="w-4 h-4" />
        </button>
        <textarea
          ref={composerRef}
          rows={1}
          value={questionInput}
          onChange={(e) => {
            setQuestionInput(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSendQuestion();
              if (composerRef.current) composerRef.current.style.height = 'auto';
            }
          }}
          placeholder="Ask Dr. DoctoMPT..."
          className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs leading-relaxed resize-none max-h-28 overflow-y-auto focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
        />
        <button
          type="button"
          onClick={handleToggleDictation}
          className={`p-2 rounded-xl border transition-all cursor-pointer ${
            isDictating
              ? 'border-red-500 bg-red-600 hover:bg-red-500 text-white shadow-md animate-pulse'
              : 'border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-600 dark:text-neutral-300 hover:text-teal-600'
          }`}
          title={isDictating ? 'Stop recording & send' : 'Start real-time voice recording'}
          aria-label={isDictating ? 'Stop recording' : 'Start recording'}
        >
          {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={handleSnapAndShow}
          disabled={isAnalyzingSnapshot}
          className="p-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-600 dark:text-teal-400 transition-colors cursor-pointer disabled:opacity-50"
          title="Snap current camera frame & send"
        >
          <Camera className="w-4 h-4" />
        </button>
        <button
          type="submit"
          disabled={isAnalyzingSnapshot || (!questionInput.trim() && !isCameraActive)}
          className="p-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white shadow-sm transition-colors cursor-pointer"
          title="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </form>
  );

  // Reusable Doctor Chat header with LEFT-SIDE Back button + EXACTLY 2 two-line upload buttons below it
  const renderLogHeader = (isMobileOverlay = false) => (
    <div className="shrink-0">
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (isMobileOverlay) {
                setShowMobileLogs(false);
              } else {
                setShowDesktopLogs(false);
              }
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
            title="Hide Doctor Chat"
            aria-label="Back — hide Doctor Chat"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Back</span>
          </button>
          <Stethoscope className="hidden sm:block w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
          <h2 className="text-xs font-bold tracking-tight truncate">
            Doctor Chat
          </h2>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleGeneratePrescription}
            disabled={isGeneratingPrescription || messages.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-45 text-white text-[10px] font-bold transition-colors cursor-pointer"
            title="Generate Medical Prescription"
          >
            {isGeneratingPrescription ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Pill className="w-3 h-3" />
            )}
            <span>Rx</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (speakRepliesInVisionMode) stopLocalSpeech();
              setSpeakRepliesInVisionMode((prev) => !prev);
            }}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            title={speakRepliesInVisionMode ? 'Mute spoken replies' : 'Enable spoken replies'}
            aria-label={speakRepliesInVisionMode ? 'Mute spoken replies' : 'Enable spoken replies'}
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
              onClick={() => setMessages([])}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-red-50 dark:hover:bg-red-950/30 text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
              title="Clear conversation"
              aria-label="Clear conversation"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {isMobileOverlay && (
            <button
              type="button"
              onClick={() => setShowMobileLogs(false)}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 cursor-pointer"
              aria-label="Close Doctor Chat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Two balanced, practical 2-line upload cards (PDF or any image: JPG, JPEG, PNG, SVG, WEBP, HEIC/HEIF/HIEM, etc.) */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/80 dark:bg-neutral-950/60 space-y-1.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => triggerDirectOcrUpload('prescription')}
            disabled={scanningOcrTarget !== null}
            className="group min-h-[56px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700/90 bg-white dark:bg-neutral-900 hover:border-teal-500/60 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 text-slate-800 dark:text-neutral-100 transition-all cursor-pointer disabled:opacity-60 flex items-center gap-2.5 text-left shadow-xs"
            title="Upload Doctor Prescription (PDF or Image)"
          >
            <span className="w-8 h-8 rounded-lg bg-teal-500/12 dark:bg-teal-500/15 border border-teal-500/25 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400 group-hover:bg-teal-600 group-hover:text-white transition-colors">
              {scanningOcrTarget === 'prescription' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
            </span>
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="text-[11px] font-bold leading-tight truncate flex items-center gap-1">
                <span>
                  {scanningOcrTarget === 'prescription' ? 'Reading Rx...' : 'Upload Doctor Rx'}
                </span>
                {scannedRxCount > 0 && scanningOcrTarget !== 'prescription' && (
                  <span className="px-1.5 py-px rounded-full bg-teal-600 text-white text-[9px] font-bold">
                    {scannedRxCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-neutral-400 leading-tight truncate mt-0.5">
                PDF or image
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => triggerDirectOcrUpload('lab')}
            disabled={scanningOcrTarget !== null}
            className="group min-h-[56px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700/90 bg-white dark:bg-neutral-900 hover:border-teal-500/60 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 text-slate-800 dark:text-neutral-100 transition-all cursor-pointer disabled:opacity-60 flex items-center gap-2.5 text-left shadow-xs"
            title="Upload Lab and Tests (PDF or Image)"
          >
            <span className="w-8 h-8 rounded-lg bg-teal-500/12 dark:bg-teal-500/15 border border-teal-500/25 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400 group-hover:bg-teal-600 group-hover:text-white transition-colors">
              {scanningOcrTarget === 'lab' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FlaskConical className="w-4 h-4" />
              )}
            </span>
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="text-[11px] font-bold leading-tight truncate flex items-center gap-1">
                <span>
                  {scanningOcrTarget === 'lab' ? 'Reading Labs...' : 'Upload Lab & Tests'}
                </span>
                {scannedLabCount > 0 && scanningOcrTarget !== 'lab' && (
                  <span className="px-1.5 py-px rounded-full bg-teal-600 text-white text-[9px] font-bold">
                    {scannedLabCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-neutral-400 leading-tight truncate mt-0.5">
                PDF or image
              </span>
            </span>
          </button>
        </div>

        {inlineOcrError && (
          <p className="text-[10px] text-rose-600 dark:text-rose-400">{inlineOcrError}</p>
        )}
      </div>
    </div>
  );

  // Google Meet-style camera source picker (Desktop, OBS, Phone Link, USB)
  const renderCameraSourcePicker = () => (
    <div className="relative" ref={cameraPickerRef}>
      <button
        type="button"
        onClick={() => {
          refreshVideoDevices();
          setShowCameraPicker((prev) => !prev);
        }}
        className={`flex items-center gap-1.5 px-2.5 py-2.5 rounded-xl border transition-all cursor-pointer text-xs font-semibold ${
          showCameraPicker
            ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
            : 'border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200'
        }`}
        title="Switch camera device (internal webcam, OBS Virtual Camera, Phone Link, USB cam)"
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
              onClick={() => refreshVideoDevices()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh
            </button>
          </div>
          {videoDevices.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-neutral-400">
              No cameras detected yet. Turn on your camera first, then click Refresh.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1">
              {videoDevices.map((device, index) => {
                const isSelected = device.deviceId === selectedVideoDeviceId;
                const label =
                  device.label || `Camera ${index + 1} (grant permission to show name)`;
                return (
                  <button
                    key={device.deviceId || `cam-${index}`}
                    type="button"
                    onClick={async () => {
                      setShowCameraPicker(false);
                      await selectCamera(device.deviceId);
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

  // Reusable Doctor speaking overlay pills
  const renderDoctorOverlayBadges = () => (
    <>
      <div className="absolute top-4 left-4 flex items-center gap-2 pointer-events-none z-10">
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase backdrop-blur-md border shadow-sm ${
            isConnected
              ? 'bg-emerald-600/85 text-white border-emerald-400/50'
              : isConnecting || isAnalyzingSnapshot
              ? 'bg-amber-600/85 text-white border-amber-400/50'
              : 'bg-black/50 text-white border-white/20'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected
                ? 'bg-white animate-pulse'
                : isConnecting || isAnalyzingSnapshot
                ? 'bg-white animate-ping'
                : 'bg-emerald-400'
            }`}
          />
          {isConnected ? 'LIVE' : isConnecting ? 'CONNECTING...' : 'DR. DOCTOMPT · 3D'}
        </span>
      </div>

      {deviceInfo.needsIosMotionPermission && !gyroActive && isMobileViewport && (
        <button
          type="button"
          onClick={requestIosMotionPermission}
          className="absolute top-4 right-4 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-white text-[11px] font-semibold border border-white/20 cursor-pointer"
        >
          <Compass className="w-3.5 h-3.5" />
          3D Tilt
        </button>
      )}

      {isDoctorSpeaking && (
        <div className="absolute top-4 right-4 z-10 flex items-end gap-0.5 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-emerald-400/40 pointer-events-none">
          <span className="w-1 h-2 bg-emerald-400 rounded-full animate-pulse" />
          <span
            className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
            style={{ height: `${Math.max(8, Math.round(speakerLevel * 20))}px` }}
          />
          <span className="w-1 h-3.5 bg-emerald-300 rounded-full animate-pulse" />
          <span
            className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
            style={{ height: `${Math.max(6, Math.round(speakerLevel * 15))}px` }}
          />
        </div>
      )}
    </>
  );

  // Single shared <video> node keeps stream uninterrupted and ALWAYS re-attaches srcObject on mount
  const sharedCameraVideo = (
    <video
      ref={attachStreamToVideo}
      autoPlay
      playsInline
      muted
      className={`w-full h-full object-cover transition-opacity duration-200 ${
        cameraFacingMode === 'user' && !/obs|virtual|phone link|link to windows/i.test(activeCameraLabel)
          ? 'scale-x-[-1]'
          : ''
      } ${isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
    />
  );

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden flex flex-col bg-slate-50 dark:bg-[#09090b] text-slate-900 dark:text-neutral-100 transition-colors duration-200">
      {/* Hidden photo upload input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileUpload}
      />
      {/* Hidden inline OCR upload input (accepts PDF & all image formats: JPG, JPEG, PNG, SVG, WEBP, HEIC/HEIF/HIEM, etc.) */}
      <input
        ref={inlineOcrInputRef}
        type="file"
        accept="application/pdf,.pdf,image/*,.jpg,.jpeg,.png,.svg,.webp,.heic,.heif,.hiem,.avif,.bmp,.tiff,.tif"
        className="hidden"
        onChange={handleInlineOcrUpload}
      />

      {/* CLEAN TOP NAVBAR */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-slate-200/80 dark:border-neutral-800/80 bg-white/90 dark:bg-[#09090b]/90 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          {/* Left: Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="hidden min-[420px]:flex w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 items-center justify-center shadow-md shadow-teal-500/20 shrink-0">
                <Eye className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap">
                  Live Doctor
                </h1>
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Logs button: always on mobile during Stage 2/3, and on desktop when user clicked Back to hide the log */}
            {uiStage !== 'landing' && (
              <button
                type="button"
                onClick={() => {
                  if (isMobileViewport) {
                    setShowMobileLogs(true);
                  } else {
                    setShowDesktopLogs(true);
                  }
                }}
                className={`${
                  showDesktopLogs ? 'lg:hidden' : 'inline-flex'
                } relative flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 text-xs font-semibold cursor-pointer`}
                title="Show Doctor Chat"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                <span>Chat</span>
                {messages.length > 0 && (
                  <span className="px-1.5 rounded-full bg-teal-600 text-white text-[10px] font-bold">
                    {messages.length}
                  </span>
                )}
              </button>
            )}

            <Link
              href="/old-doctor"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/40 transition-all cursor-pointer shadow-xs text-xs font-semibold"
              title="Open Classic Voice Consultation (/old-doctor)"
            >
              <Stethoscope className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span className="hidden sm:inline">Old Doctor</span>
            </Link>

            <button
              type="button"
              onClick={() => setShowPrescriptionModal(true)}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-emerald-300/70 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-xs font-semibold transition-colors cursor-pointer"
              title="Open Medical Prescription (Rx)"
            >
              <Pill className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prescription</span>
              <span className="sm:hidden">Rx</span>
            </button>

            <Link
              href="/records"
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 text-xs font-semibold transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Records</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setDraftApiKey(apiKey);
                setShowSettingsModal(true);
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Settings"
              aria-label="Open Live Doctor Settings"
            >
              <Settings className="w-4 h-4 text-slate-600 dark:text-neutral-300" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Toggle Light / Dark mode"
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4 text-slate-600" />
              ) : (
                <Sun className="w-4 h-4 text-amber-400" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Global cross-browser audio unlock banner (Edge / Chrome / Firefox / Safari) */}
      {audioPlaybackBlocked && (
        <button
          type="button"
          onClick={ensurePlaybackAudioContext}
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-2xl border border-amber-300 transition-colors cursor-pointer animate-pulse"
        >
          <Volume2 className="w-4 h-4" />
          <span>Tap to enable doctor voice audio</span>
        </button>
      )}

      {/* Optional compact error toast */}
      {(errorText || cameraError) && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 max-w-md w-[calc(100%-2rem)] flex items-start justify-between gap-3 px-4 py-2.5 rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/95 dark:bg-amber-950/95 backdrop-blur-md text-amber-900 dark:text-amber-100 text-xs shadow-lg">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{cameraError || errorText}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorText(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =====================================================================
          3-STAGE PROGRESSIVE WORKSPACE
          ===================================================================== */}
      <main className="flex-1 min-h-0 w-full relative overflow-hidden">
        {/* Keep camera <video> element mounted invisibly only when the desktop/mobile Camera Stage is not mounted */}
        {(uiStage === 'landing' || (uiStage === 'conversation' && isMobileViewport)) && (
          <div className="hidden" aria-hidden="true">
            {sharedCameraVideo}
          </div>
        )}

        {/* STAGE 1: FULL-SCREEN DOCTOR ONLY (before conversation starts) */}
        {uiStage === 'landing' && (
          <div className="absolute inset-0 bg-slate-950">
            {/* Instant zero-JS LCP backdrop so the portrait paints immediately while Three.js initializes */}
            <picture className="pointer-events-none select-none absolute inset-0 block w-full h-full z-0">
              <source media="(min-width: 1024px)" srcSet="/dr-doctompt-live.jpg" />
              <img
                src="/dr-doctompt-phone.jpg"
                alt="Dr. DoctoMPT, AI MBBS"
                fetchPriority="high"
                decoding="sync"
                className="w-full h-full object-cover object-center"
              />
            </picture>
            <div className="relative z-[1] w-full h-full">
              <ThreeDoctorAvatar
                variant={isMobileViewport ? 'phone' : 'desktop'}
                getMouthPose={getMouthPose}
                isListening={isDoctorListening}
                gyroTilt={gyroTilt}
              />
            </div>

            {/* Subtle top/bottom vignette for readability */}
            <div className="absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />
            {renderDoctorOverlayBadges()}

            {/* Floating minimal Start Conversation dock */}
            <div className="absolute bottom-7 sm:bottom-10 inset-x-4 flex flex-col items-center text-center gap-3.5 z-10">
              <div className="relative overflow-hidden px-6 py-3.5 sm:px-8 sm:py-4 rounded-[26px] bg-gradient-to-b from-slate-900/38 via-slate-950/46 to-slate-950/56 backdrop-blur-2xl backdrop-saturate-[180%] border border-white/25 shadow-[0_18px_48px_rgba(0,0,0,0.36),0_4px_14px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.42),inset_0_-1px_0_rgba(255,255,255,0.08)]">
                {/* Subtle Xiaomi HyperOS flagship specular glass highlight */}
                <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/14 via-transparent to-transparent" />
                <h2 className="relative text-xl sm:text-3xl font-bold text-white tracking-tight drop-shadow-[0_1px_8px_rgba(0,0,0,0.35)]">
                  Dr. DoctoMPT, AI MBBS
                </h2>
                <p className="relative text-xs sm:text-sm text-white/90 mt-0.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]">
                  General Medicine · Real-Time Video &amp; Voice Consultation
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleStartConversation}
                  disabled={isConnecting}
                  className="flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-teal-600 to-emerald-500 hover:from-teal-500 hover:to-emerald-400 disabled:opacity-60 text-white text-sm sm:text-base font-bold shadow-2xl shadow-emerald-950/50 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                >
                  {isConnecting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <PhoneCall className="w-5 h-5" />
                  )}
                  <span>{isConnecting ? 'Connecting...' : 'Start Conversation'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* UNIFIED STAGES 2 & 3 (Simultaneous 60fps morph when clicking Turn On Camera!) */}
        {uiStage !== 'landing' && !isMobileViewport && (
          <div
            className="absolute inset-0 bg-slate-50 dark:bg-[#09090b] overflow-hidden"
            style={
              {
                '--doc-col': 'clamp(320px, 31vw, 420px)',
                '--doc-h': 'calc(var(--doc-col) * 9 / 16)',
              } as React.CSSProperties
            }
          >
            {/* 1. DOCTOR PANEL: Big Left (Stage 2) -> Shrinks keeping 16:9 aspect ratio to Top-Left (Stage 3) */}
            <div
              className={`absolute overflow-hidden bg-slate-950 shadow-xl will-change-[left,top,width,height,border-radius] transition-[left,top,width,height,border-radius,border-color,box-shadow] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-20 ${
                isCameraActive
                  ? isDoctorSpeaking
                    ? 'border border-emerald-400 ring-2 ring-emerald-500/40'
                    : 'border border-slate-200 dark:border-neutral-800'
                  : 'border-0'
              }`}
              style={
                isCameraActive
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
                      width: showDesktopLogs ? 'calc(100% - var(--doc-col))' : '100%',
                      height: '100%',
                      borderRadius: '0px',
                    }
              }
            >
              <ThreeDoctorAvatar
                variant="desktop"
                getMouthPose={getMouthPose}
                isListening={isDoctorListening}
                gyroTilt={gyroTilt}
              />

              <div
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none transition-[height] duration-[520ms] ${
                  isCameraActive ? 'h-20' : 'h-36'
                }`}
              />
              {renderDoctorOverlayBadges()}

              {/* Doctor Label & Status */}
              <div
                className={`absolute left-4 right-4 pointer-events-none transition-[bottom] duration-[520ms] ${
                  isCameraActive ? 'bottom-3' : 'bottom-20 sm:bottom-24 left-5 right-5'
                }`}
              >
                <h2
                  className={`font-bold text-white drop-shadow-md leading-tight transition-all duration-[520ms] ${
                    isCameraActive ? 'text-sm' : 'text-lg sm:text-xl'
                  }`}
                >
                  Dr. DoctoMPT, AI MBBS
                </h2>
                <p className="text-[11px] text-white/80 drop-shadow-sm leading-tight truncate">
                  {isCameraActive ? 'General Medicine · Attending Physician' : statusText}
                </p>
              </div>

              {/* Stage 2 Floating Conversation Controls Dock (fades away once Camera turns on) */}
              <div
                className={`absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-full bg-black/65 backdrop-blur-xl border border-white/15 shadow-2xl max-w-[calc(100%-1.5rem)] overflow-x-auto no-scrollbar transition-all duration-300 ${
                  isCameraActive
                    ? 'opacity-0 translate-y-4 pointer-events-none'
                    : 'opacity-100 translate-y-0 pointer-events-auto'
                }`}
              >
                <button
                  type="button"
                  onClick={() => startCamera(cameraFacingMode)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Turn On Camera</span>
                </button>

                {audioPlaybackBlocked && (
                  <button
                    type="button"
                    onClick={ensurePlaybackAudioContext}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer animate-pulse"
                    title="Click to enable doctor voice audio"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Enable Audio</span>
                  </button>
                )}

                {isConnected && (
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={`p-2 rounded-full border transition-colors cursor-pointer ${
                      isMuted
                        ? 'bg-red-600 border-red-400 text-white'
                        : 'bg-white/15 border-white/20 text-white hover:bg-white/25'
                    }`}
                    title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
                  >
                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}

                {isConnected ? (
                  <button
                    type="button"
                    onClick={() => disconnectLive()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                    title="End Conversation"
                  >
                    <VideoOff className="w-4 h-4" />
                    <span>End</span>
                  </button>
                ) : isConnecting ? (
                  <button
                    type="button"
                    onClick={() => disconnectLive()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                    title="Cancel connection attempt"
                  >
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Cancel</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={connectLive}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Reconnect</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2. DOCTOR CHAT PANEL: Right (Stage 2) -> Simultaneously glides to Left beneath Doctor (Stage 3)! */}
            <aside
              className={`absolute flex flex-col bg-white dark:bg-[#0c0c0f] overflow-hidden min-h-0 will-change-[left,top,width,height,border-radius,opacity] transition-[left,top,width,height,border-radius,opacity,transform] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-30 ${
                isCameraActive
                  ? 'border border-slate-200 dark:border-neutral-800 shadow-sm'
                  : 'border-l border-slate-200 dark:border-neutral-800 shadow-2xl'
              } ${
                showDesktopLogs
                  ? 'opacity-100 translate-x-0 pointer-events-auto'
                  : 'opacity-0 -translate-x-8 pointer-events-none'
              }`}
              style={
                isCameraActive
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
              {renderLogHeader(false)}
              {renderConversationMessages(desktopMessagesEndRef)}
              {renderComposer()}
            </aside>

            {/* 3. RIGHT CAMERA STAGE: Smoothly fades & scales in simultaneously when Camera turns on */}
            <section
              className={`absolute flex flex-col gap-3 min-h-0 transition-[opacity,transform] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] z-10 ${
                isCameraActive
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

                {/* Live Overlay Pills — honestly verifies live video signal & shows active camera name */}
                <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] font-bold tracking-wide border border-white/15 max-w-[75%]">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        cameraSignalState === 'blank'
                          ? 'bg-amber-400'
                          : cameraSignalState === 'checking'
                          ? 'bg-amber-300 animate-ping'
                          : isConnected && isStreamingFrames
                          ? 'bg-red-500 animate-pulse'
                          : 'bg-teal-400'
                      }`}
                    />
                    <span className="truncate">
                      {cameraSignalState === 'checking'
                        ? 'CHECKING CAMERA...'
                        : cameraSignalState === 'blank'
                        ? `NO SIGNAL · ${activeCameraLabel || 'Camera'}`
                        : isConnected
                        ? isStreamingFrames
                          ? `LIVE · ${activeCameraLabel || 'Your Camera'}`
                          : 'STREAM PAUSED'
                        : `READY · ${activeCameraLabel || 'Your Camera'}`}
                    </span>
                  </span>
                  {isConnected && cameraSignalState === 'live' && (
                    <span className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white/90 text-[11px] font-medium border border-white/15 shrink-0">
                      {frameIntervalMs < 1000
                        ? `${Math.round(1000 / frameIntervalMs)} fps`
                        : `1 frame / ${(frameIntervalMs / 1000).toFixed(0)}s`}
                    </span>
                  )}
                </div>

                {/* Diagnostic overlay if active camera outputs no live pixels (blank/virtual/covered) */}
                {cameraSignalState === 'blank' && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-slate-950/85 backdrop-blur-sm">
                    <AlertCircle className="w-10 h-10 text-amber-400 mb-3" />
                    <h3 className="text-base font-bold text-white mb-1">
                      No live video signal detected
                    </h3>
                    <p className="text-xs text-slate-300 max-w-md mb-4 leading-relaxed">
                      <strong>{activeCameraLabel || 'Selected camera'}</strong> is connected, but
                      it is sending a blank/black frame. Check if the camera shutter is closed,
                      another app is using it, or switch to your laptop webcam below.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={tryNextCamera}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
                      >
                        <SwitchCamera className="w-4 h-4" />
                        <span>Try Another Camera</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          refreshVideoDevices();
                          setShowCameraPicker(true);
                        }}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/20 cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        <span>Choose Camera</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Focus Reticle when Live Streaming */}
                {isConnected && isStreamingFrames && (
                  <div className="absolute inset-8 sm:inset-12 z-10 border-2 border-teal-400/35 rounded-3xl pointer-events-none">
                    <div className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-2 border-l-2 border-teal-400 rounded-tl-xl" />
                    <div className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-2 border-r-2 border-teal-400 rounded-tr-xl" />
                    <div className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-2 border-l-2 border-teal-400 rounded-bl-xl" />
                    <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-2 border-r-2 border-teal-400 rounded-br-xl" />
                  </div>
                )}

                {/* Audio Level Meters */}
                {isConnected && (
                  <div className="absolute bottom-3.5 left-3.5 z-20 flex items-center gap-3 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 pointer-events-none">
                    <div className="flex items-center gap-1.5">
                      <Mic className="w-3 h-3 text-emerald-400" />
                      <div className="w-12 h-1.5 rounded-full bg-white/20 overflow-hidden">
                        <div
                          className="h-full bg-emerald-400 transition-all duration-75"
                          style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Volume2 className="w-3 h-3 text-teal-400" />
                      <div className="w-12 h-1.5 rounded-full bg-white/20 overflow-hidden">
                        <div
                          className="h-full bg-teal-400 transition-all duration-75"
                          style={{ width: `${Math.min(100, Math.round(speakerLevel * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Camera Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs shrink-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  {!isConnected ? (
                    <button
                      type="button"
                      onClick={connectLive}
                      disabled={isConnecting}
                      className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
                    >
                      {isConnecting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Video className="w-4 h-4" />
                      )}
                      {isConnecting ? 'Connecting...' : 'Start Live'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => disconnectLive()}
                      className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
                    >
                      <VideoOff className="w-4 h-4" />
                      End Live
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSnapAndShow}
                    disabled={isAnalyzingSnapshot}
                    className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 text-teal-800 dark:text-teal-200 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {isAnalyzingSnapshot ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                    <span>Snap &amp; Ask</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveManualSnapshot}
                    disabled={cameraSignalState === 'blank'}
                    className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:border-teal-500/40 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    title="Save a .webp photo directly to Doctor Chat"
                  >
                    <Download className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>Save .webp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isAnalyzingSnapshot}
                    className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {isConnected && (
                    <>
                      <button
                        type="button"
                        onClick={toggleMute}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                          isMuted
                            ? 'border-red-300 bg-red-50 dark:bg-red-950/40 text-red-600'
                            : 'border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800'
                        }`}
                        title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
                      >
                        {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsStreamingFrames((prev) => !prev)}
                        className="inline-flex p-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 cursor-pointer"
                        title={isStreamingFrames ? 'Pause frame stream' : 'Resume frame stream'}
                      >
                        {isStreamingFrames ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4" />
                        )}
                      </button>
                    </>
                  )}

                  {renderCameraSourcePicker()}

                  <button
                    type="button"
                    onClick={flipCamera}
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 cursor-pointer"
                    title="Flip front / rear camera"
                  >
                    <SwitchCamera className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={stopCamera}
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
        {uiStage !== 'landing' && isMobileViewport && (
          <div className="absolute inset-0 bg-slate-950 animate-live-stage">
            {!isCameraActive ? (
              <>
                <ThreeDoctorAvatar
                  variant="phone"
                  getMouthPose={getMouthPose}
                  isListening={isDoctorListening}
                  gyroTilt={gyroTilt}
                />
                <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />
                {renderDoctorOverlayBadges()}

                {/* Real-time doctor speech caption box on top of the doctor (phone screen) */}
                {latestDoctorCaption && (
                  <div className="absolute top-14 inset-x-3 z-20 pointer-events-auto">
                    <div className="rounded-2xl bg-slate-950/72 backdrop-blur-xl border border-white/20 shadow-[0_12px_32px_rgba(0,0,0,0.35)] px-3.5 py-2.5 max-h-32 overflow-y-auto">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isDoctorSpeaking ? 'bg-emerald-400 animate-pulse' : 'bg-teal-400'
                          }`}
                        />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          {isDoctorSpeaking ? 'Doctor is speaking' : 'Doctor said'}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-white/95 font-medium">
                        {latestDoctorCaption}
                      </p>
                      <div ref={mobileCaptionEndRef} />
                    </div>
                  </div>
                )}

                <div className="absolute bottom-20 left-5 right-5 pointer-events-none">
                  <h2 className="text-lg font-bold text-white drop-shadow-md">Dr. DoctoMPT, AI MBBS</h2>
                  <p className="text-xs text-white/80 drop-shadow-sm">{statusText}</p>
                </div>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-full bg-black/65 backdrop-blur-xl border border-white/15 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => startCamera(cameraFacingMode)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Turn On Camera</span>
                  </button>
                  {isConnected && (
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={`p-2 rounded-full border cursor-pointer ${
                        isMuted
                          ? 'bg-red-600 border-red-400 text-white'
                          : 'bg-white/15 border-white/20 text-white'
                      }`}
                      title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
                    >
                      {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                  )}
                  {isConnected ? (
                    <button
                      type="button"
                      onClick={() => disconnectLive()}
                      className="p-2 rounded-full bg-red-600 text-white cursor-pointer"
                      title="End"
                    >
                      <VideoOff className="w-4 h-4" />
                    </button>
                  ) : isConnecting ? (
                    <button
                      type="button"
                      onClick={() => disconnectLive()}
                      className="p-2 rounded-full bg-amber-600 text-white cursor-pointer"
                      title="Cancel connecting"
                    >
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={connectLive}
                      className="p-2 rounded-full bg-emerald-600 text-white cursor-pointer"
                      title="Reconnect"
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

                  {/* Real-time doctor speech caption box on top of mobile camera view */}
                  {latestDoctorCaption && (
                    <div className="absolute top-3 inset-x-3 z-20 pointer-events-auto">
                      <div className="rounded-2xl bg-slate-950/75 backdrop-blur-xl border border-white/20 shadow-xl px-3 py-2 max-h-24 overflow-y-auto">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isDoctorSpeaking ? 'bg-emerald-400 animate-pulse' : 'bg-teal-400'
                            }`}
                          />
                          <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                            {isDoctorSpeaking ? 'Doctor is speaking' : 'Doctor said'}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-white/95 font-medium">
                          {latestDoctorCaption}
                        </p>
                      </div>
                    </div>
                  )}

                  <div
                    className={`absolute bottom-3.5 right-3.5 z-20 w-24 aspect-[3/4] rounded-2xl overflow-hidden border-2 shadow-xl bg-slate-900 pointer-events-none ${
                      isDoctorSpeaking ? 'border-emerald-400' : 'border-white/40'
                    }`}
                  >
                    <ThreeDoctorAvatar
                      variant="phone"
                      getMouthPose={getMouthPose}
                      isListening={isDoctorListening}
                      gyroTilt={gyroTilt}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl border border-neutral-800 bg-white dark:bg-neutral-900 shrink-0">
                  <div className="flex items-center gap-1.5">
                    {!isConnected ? (
                      <button
                        type="button"
                        onClick={connectLive}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        <span>Live</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => disconnectLive()}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer"
                      >
                        <VideoOff className="w-4 h-4" />
                        <span>End</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSnapAndShow}
                      className="flex items-center gap-1 px-3 py-2 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Snap</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveManualSnapshot}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                      title="Save .webp snapshot to Doctor Chat"
                    >
                      <Download className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <span>.webp</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={flipCamera}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                    >
                      <SwitchCamera className="w-4 h-4" />
                      <span>{cameraFacingMode === 'environment' ? 'Rear' : 'Front'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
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
      </main>

      {/* Subtle toast when a .webp camera photo is saved */}
      {snapshotNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-slate-900/90 dark:bg-white/95 text-white dark:text-slate-900 text-xs font-semibold shadow-xl border border-white/10 flex items-center gap-1.5 pointer-events-none">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
          <span>{snapshotNotice}</span>
        </div>
      )}

      {/* PHONE FULL-HEIGHT DOCTOR CHAT OVERLAY */}
      {showMobileLogs && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col w-full h-full max-h-[100dvh] bg-white dark:bg-[#0c0c0f] overflow-hidden animate-live-stage">
          {renderLogHeader(true)}
          {renderConversationMessages(mobileMessagesEndRef)}
          {renderComposer()}
        </div>
      )}

      {/* WHATSAPP-STYLE CENTERED IMAGE LIGHTBOX MODAL */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center p-4 bg-black/88 backdrop-blur-md"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Clinical photo preview"
        >
          <div
            className="w-full max-w-3xl flex items-center justify-between gap-3 mb-3 px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{lightboxImage.caption}</p>
              <p className="text-[11px] text-white/65">
                {lightboxImage.timestamp} · .{lightboxImage.format.toUpperCase()} image
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleDownloadChatImage(
                    lightboxImage.src,
                    lightboxImage.caption,
                    lightboxImage.format
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .{lightboxImage.format}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors cursor-pointer"
                aria-label="Close image preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <img
            src={lightboxImage.src}
            alt={lightboxImage.caption}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78dvh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/15 bg-slate-950"
          />
        </div>
      )}

      {/* HIDDEN-BY-DEFAULT PAST PRESCRIPTION & LAB REPORT OCR MODAL */}
      {showOcrModal && (
        <LiveOcrModal
          apiKey={apiKey}
          onPrescriptionScanned={handlePrescriptionScanned}
          onLabReportScanned={handleLabReportScanned}
          onClose={() => setShowOcrModal(false)}
        />
      )}

      {/* PORTRAIT MULTI-PAGE PRESCRIPTION MODAL (front overlay on ALL devices) */}
      {showPrescriptionModal && (
        <LivePrescriptionCard
          prescription={prescription}
          isGenerating={isGeneratingPrescription}
          error={prescriptionError}
          savedMessage={savedSuccessMessage}
          isSavingToDb={isSavingToDb}
          canGenerate={messages.length > 0}
          onGenerate={handleGeneratePrescription}
          onStartNew={handleStartNewConsultation}
          onSaveToDb={handleSaveToDatabase}
          onClose={() => setShowPrescriptionModal(false)}
        />
      )}

      {/* SETTINGS MODAL */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Live Doctor Settings</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-neutral-300 mb-1.5">
                  Google AI Studio Gemini API Key (optional if set in .env.local)
                </label>
                <input
                  type="password"
                  value={draftApiKey}
                  onChange={(e) => setDraftApiKey(e.target.value)}
                  placeholder="AIza..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-neutral-300 mb-1.5">
                  Live Frame Capture Interval
                </label>
                <select
                  value={frameIntervalMs}
                  onChange={(e) => setFrameIntervalMs(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                >
                  <option value={500}>Every 0.5 seconds (Ultra-fluid real-time movement)</option>
                  <option value={1000}>Every 1 second (Recommended)</option>
                  <option value={2000}>Every 2 seconds (Lower quota usage)</option>
                </select>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
