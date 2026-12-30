'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import {
  CONSULTATION_LANGUAGES,
  type ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
} from '@/lib/constants';
import { detectDevice, type DeviceInfo } from '@/lib/device-detect';
import { formatErrorMessage } from '@/lib/error-utils';
import { buildResumedRecordContext, normalizeResumedTranscript } from '@/lib/patient-memory';
import type {
  Citation,
  ClinicalDraft,
  OcrResult,
  PatientContext,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';
import type { PrescriptionData, SavedConsultation } from '@/types/consultation';
import { clinicalDraftToPrescriptionData } from './ClinicalMetaBadges';
import type { LightboxImageData } from './PhotoLightbox';

function createEncounterId(): string {
  return `enc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useLiveDoctorWorkspace() {
  const { user } = useAuthSession();
  const [encounterId, setEncounterId] = useState<string>('');

  useEffect(() => {
    setEncounterId((prev) => prev || createEncounterId());
  }, []);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [apiKey, setApiKey] = useState('');
  const [draftApiKey, setDraftApiKey] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [frameIntervalMs, setFrameIntervalMs] = useState<number>(1000);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [questionInput, setQuestionInput] = useState('');
  const [scanningOcrTarget, setScanningOcrTarget] = useState<'prescription' | 'lab_report' | null>(null);
  const [inlineOcrError, setInlineOcrError] = useState<string | null>(null);
  const [pendingOcrReview, setPendingOcrReview] = useState<{
    result: OcrResult;
    previewUrl: string;
    filename: string;
  } | null>(null);
  const [scannedRxCount, setScannedRxCount] = useState(0);
  const [scannedLabCount, setScannedLabCount] = useState(0);
  const inlineOcrTargetRef = useRef<'prescription' | 'lab_report'>('prescription');
  const inlineOcrInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [hasStartedConversation, setHasStartedConversation] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>(() => detectDevice());
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [showMobileLogs, setShowMobileLogs] = useState(false);
  const [showDesktopLogs, setShowDesktopLogs] = useState(true);
  const [showPrescriptionModal, setShowPrescriptionModal] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageData | null>(null);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [gyroTilt, setGyroTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [gyroActive, setGyroActive] = useState(false);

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

  const [triageTier, setTriageTier] = useState<TriageTier | null>(null);
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlert[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [prescription, setPrescription] = useState<PrescriptionData | null>(null);
  const [activeDraft, setActiveDraft] = useState<ClinicalDraft | null>(null);
  const [isGeneratingPrescription, setIsGeneratingPrescription] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState<string | null>(null);
  const [savedSuccessMessage, setSavedSuccessMessage] = useState<string | null>(null);
  const [isSavingToDb, setIsSavingToDb] = useState(false);
  const [resumedContext, setResumedContext] = useState('');
  const resumedHydratedRef = useRef(false);
  const desktopMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const mobileMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const generateDraftRef = useRef<() => void>(() => {});

  useEffect(() => {
    const pid = user?.patientId || user?.userId || 'pat_demo_1';
    setPatientContext((prev) => (prev.patientId === pid ? prev : { ...prev, patientId: pid }));
  }, [user]);

  const live = useLiveDoctor({
    customApiKey: apiKey,
    consultationLanguage: selectedLanguage,
    frameIntervalMs,
    externalPatientContext: resumedContext,
    structuredPatientContext: patientContext,
    activePrescription: prescription,
    onPrescriptionRequested: () => generateDraftRef.current(),
  });

  const uiStage: 'landing' | 'conversation' | 'camera' = live.isCameraActive
    ? 'camera'
    : hasStartedConversation || live.isConnected || live.isConnecting || live.messages.length > 0
    ? 'conversation'
    : 'landing';

  useEffect(() => {
    setDeviceInfo(detectDevice());
    const checkViewport = () => setIsMobileViewport(window.innerWidth < 1024);
    checkViewport();
    window.addEventListener('resize', checkViewport);
    try {
      const savedTheme = localStorage.getItem('doctompt_theme') === 'dark' ? 'dark' : 'light';
      setTheme(savedTheme);
      document.documentElement.classList.toggle('dark', savedTheme === 'dark');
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
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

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

  useEffect(() => {
    desktopMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    mobileMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [live.messages, live.isAnalyzingSnapshot, showMobileLogs]);

  useEffect(() => {
    if (resumedHydratedRef.current || typeof window === 'undefined') return;
    const resumeId = new URLSearchParams(window.location.search).get('resumeId');
    if (!resumeId) return;
    resumedHydratedRef.current = true;
    try {
      const raw = localStorage.getItem('doctompt_resumed_consultation');
      if (!raw) return;
      const record = JSON.parse(raw) as SavedConsultation;
      if (!record || (record.id && record.id !== resumeId)) return;
      const restored = normalizeResumedTranscript(record.transcript || []);
      if (restored.length > 0) live.setMessages(restored);
      if (record.patientName) live.setPatientName(record.patientName);
      if (record.patientAge) live.setPatientAge(record.patientAge);
      if (record.prescription) setPrescription(record.prescription);
      setEncounterId(record.id || createEncounterId());
      setResumedContext(buildResumedRecordContext(record));
      setHasStartedConversation(true);
      localStorage.removeItem('doctompt_resumed_consultation');
    } catch {
      // Ignore
    }
  }, [live]);

  const handleGenerateDraftSummary = useCallback(async () => {
    if (live.messages.length === 0) {
      setPrescriptionError('Please conduct at least one conversational exchange first.');
      return;
    }
    try {
      setIsGeneratingPrescription(true);
      setPrescriptionError(null);
      live.setVisualState('writing');
      live.setStatusText('Generating Clinical Core draft summary...');

      const summaryTranscript = live.messages
        .map((m) => `${m.role.toUpperCase()}: ${m.text}`)
        .join('\n');

      const res = await fetch('/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'live_doctor',
          language: selectedLanguage,
          message: `Generate draft clinical summary from consultation transcript:\n${summaryTranscript}`,
          patientContext: {
            ...patientContext,
            displayName: live.patientName || patientContext.displayName || null,
          },
          generateDraft: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error ||
            (res.status === 401
              ? 'Please sign in via the session bar before generating a draft summary.'
              : 'Clinical Core draft service unavailable.')
        );
      }

      if (data.triageTier) setTriageTier(data.triageTier);
      if (Array.isArray(data.safetyAlerts)) setSafetyAlerts(data.safetyAlerts);
      if (Array.isArray(data.citations)) setCitations(data.citations);

      const draft = data.clinicalDraft as ClinicalDraft | null | undefined;
      if (draft) {
        setActiveDraft(draft);
        const rx = clinicalDraftToPrescriptionData(draft);
        setPrescription(rx);
        const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
        generatePrescriptionPdf(rx, true);
        live.setMessages((curr) => [
          ...curr,
          {
            id: `ld_rx_card_${Date.now()}`,
            role: 'doctor',
            text: `Draft clinical summary prepared for ${rx.patientName}. Pending licensed physician sign-off.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            kind: 'prescription',
            prescription: rx,
          },
        ]);
        setShowMobileLogs(false);
        setShowPrescriptionModal(true);
      }
      live.disconnectLive(true);
      live.setStatusText('Draft summary ready.');
    } catch (err) {
      setPrescriptionError(formatErrorMessage(err));
    } finally {
      setIsGeneratingPrescription(false);
      live.setVisualState('idle');
    }
  }, [encounterId, live, patientContext, selectedLanguage]);

  useEffect(() => {
    generateDraftRef.current = () => {
      void handleGenerateDraftSummary();
    };
  }, [handleGenerateDraftSummary]);

  const handleSaveToDatabase = useCallback(async () => {
    if (live.messages.length === 0) return;
    setIsSavingToDb(true);
    try {
      const res = await fetch('/api/clinical-core/encounters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'live_doctor',
          language: selectedLanguage,
          status: activeDraft ? 'draft_ready' : 'active',
          patientContext,
          transcript: live.messages.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            timestamp: m.timestamp,
          })),
          clinicalDraft: activeDraft,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Failed to save encounter.');
      setSavedSuccessMessage('Consultation saved to Clinical Core!');
      setTimeout(() => setSavedSuccessMessage(null), 4000);
    } catch (err) {
      setPrescriptionError(formatErrorMessage(err));
    } finally {
      setIsSavingToDb(false);
    }
  }, [activeDraft, encounterId, live.messages, patientContext, selectedLanguage]);

  const handleInlineOcrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const target = inlineOcrTargetRef.current;
    setInlineOcrError(null);
    setScanningOcrTarget(target);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
        r.onerror = () => reject(new Error('Failed to read file'));
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/clinical-core/ocr/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          kind: target,
          mimeType: file.type || 'application/pdf',
          filename: file.name,
          base64Data: dataUrl.replace(/^data:[^;]+;base64,/, ''),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not process document.');
      if (data.ocrResult) {
        setPendingOcrReview({
          result: data.ocrResult as OcrResult,
          previewUrl: data.mediaUrl || dataUrl,
          filename: file.name,
        });
      }
    } catch (err) {
      setInlineOcrError(err instanceof Error ? err.message : 'OCR upload failed.');
    } finally {
      setScanningOcrTarget(null);
    }
  };

  const handleOcrConfirmed = (confirmed: OcrResult) => {
    setPendingOcrReview(null);
    setShowOcrModal(false);
    setHasStartedConversation(true);
    if (confirmed.kind === 'prescription') {
      setScannedRxCount((c) => c + 1);
      const meds = confirmed.medications
        .map((m) => `${m.name}${m.dosage ? ` (${m.dosage})` : ''}`)
        .join(', ');
      void live.askWithVision(
        `I verified and confirmed my uploaded prescription: ${meds || 'no medications listed'}.`
      );
    } else {
      setScannedLabCount((c) => c + 1);
      const summary = confirmed.tests
        .map((t) => `${t.testName}: ${t.observedValue} (${t.status})`)
        .slice(0, 6)
        .join('; ');
      void live.askWithVision(
        `I verified and confirmed my uploaded lab report results: ${summary || 'see report'}.`
      );
    }
  };

  let latestDoctorCaption = '';
  for (let i = live.messages.length - 1; i >= 0; i--) {
    const m = live.messages[i];
    if (m.role === 'doctor' && m.kind !== 'snapshot' && m.kind !== 'prescription' && m.text.trim()) {
      latestDoctorCaption = m.text.trim();
      break;
    }
  }

  return {
    encounterId,
    setEncounterId,
    createEncounterId,
    theme,
    setTheme,
    draftApiKey,
    setDraftApiKey,
    setApiKey,
    selectedLanguage,
    setSelectedLanguage,
    frameIntervalMs,
    setFrameIntervalMs,
    showSettingsModal,
    setShowSettingsModal,
    showOcrModal,
    setShowOcrModal,
    questionInput,
    setQuestionInput,
    scanningOcrTarget,
    inlineOcrError,
    setInlineOcrError,
    pendingOcrReview,
    setPendingOcrReview,
    scannedRxCount,
    scannedLabCount,
    inlineOcrTargetRef,
    inlineOcrInputRef,
    fileInputRef,
    hasStartedConversation,
    setHasStartedConversation,
    deviceInfo,
    isMobileViewport,
    showMobileLogs,
    setShowMobileLogs,
    showDesktopLogs,
    setShowDesktopLogs,
    showPrescriptionModal,
    setShowPrescriptionModal,
    lightboxImage,
    setLightboxImage,
    snapshotNotice,
    setSnapshotNotice,
    gyroTilt,
    gyroActive,
    attachGyroListener,
    patientContext,
    setPatientContext,
    triageTier,
    safetyAlerts,
    citations,
    prescription,
    setPrescription,
    setActiveDraft,
    isGeneratingPrescription,
    prescriptionError,
    savedSuccessMessage,
    isSavingToDb,
    desktopMessagesEndRef,
    mobileMessagesEndRef,
    live,
    uiStage,
    latestDoctorCaption,
    handleGenerateDraftSummary,
    handleSaveToDatabase,
    handleInlineOcrUpload,
    handleOcrConfirmed,
  };
}
