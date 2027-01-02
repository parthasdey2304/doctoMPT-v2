'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clinicalDraftToPrescriptionData } from '@/components/live-doctor/ClinicalMetaBadges';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import {
  type ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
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
import type { HospitalDoctor, RoomCode } from './doctors-config';
import {
  ROUTE_PATIENT_TO_DOCTOR_TOOL,
  type PriorDepartmentVisit,
  buildHospitalDoctorInstruction,
  buildHospitalGreetingPrompt,
  buildReceptionistGreetingPrompt,
  buildReceptionistInstruction,
  resolveHospitalDoctorVoice,
} from './hospital-consultation-helpers';
import { doctorByRoom, triageUrgencyTier } from './triage';

export interface PatientIntake {
  name: string;
  age?: string;
  gender?: 'male' | 'female';
  symptoms: string;
  notes?: string;
  allergies?: string[];
  pregnancyStatus?: PatientContext['pregnancyStatus'];
  chronicConditions?: string[];
  weightKg?: number | null;
}

export interface HospitalConsultationProps {
  doctor: HospitalDoctor;
  patientIntake: PatientIntake;
  onClose: () => void;
}

export type ActiveSpeaker = 'none' | 'reception' | HospitalDoctor;

const VALID_ROOMS: readonly RoomCode[] = ['101', '102', '103', '201', '202', '203', '301', '302', '303'];

export const WALK_IN_INTAKE: PatientIntake = {
  name: 'Guest Patient',
  symptoms: 'Not provided. The patient did not check in at reception.',
  allergies: [],
  pregnancyStatus: 'unknown',
  chronicConditions: [],
  weightKg: null,
};

function normalizeRoomCode(raw: unknown): RoomCode {
  const s = String(raw || '').trim();
  return (VALID_ROOMS as readonly string[]).includes(s) ? (s as RoomCode) : '101';
}

function createHospitalEncounterId(): string {
  return `enc_hosp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useHospitalClinicalSession(params: {
  onCheckedIn: (intake: PatientIntake, roomCode: RoomCode) => void;
  onCloseChatModal: () => void;
  onOpenRxModal: () => void;
  onExitSeat: () => void;
}) {
  const { user } = useAuthSession();
  const [encounterId, setEncounterId] = useState<string>('');

  useEffect(() => {
    setEncounterId((prev) => prev || createHospitalEncounterId());
  }, []);
  const [activeSpeaker, setActiveSpeaker] = useState<ActiveSpeaker>('none');
  const [sessionPersona, setSessionPersona] = useState<'reception' | HospitalDoctor>('reception');
  const [patientIntake, setPatientIntake] = useState<PatientIntake | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [isGeneratingRx, setIsGeneratingRx] = useState(false);
  const [rxStatus, setRxStatus] = useState<string | null>(null);
  const [rxError, setRxError] = useState<string | null>(null);
  const [prescription, setPrescription] = useState<PrescriptionData | null>(null);
  const [activeDraft, setActiveDraft] = useState<ClinicalDraft | null>(null);
  const [isSavingRxToDb, setIsSavingRxToDb] = useState(false);
  const [triageTier, setTriageTier] = useState<TriageTier | null>(null);
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlert[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [completedVisits, setCompletedVisits] = useState<PriorDepartmentVisit[]>([]);

  const completedVisitsRef = useRef<PriorDepartmentVisit[]>([]);
  const connectedPersonaRef = useRef<'reception' | RoomCode>('reception');
  const activeSpeakerRef = useRef<ActiveSpeaker>('none');
  const pendingConnection = useRef<RoomCode | 'reception' | null>(null);
  const pendingWakePromptRef = useRef<string | null>(null);
  const patientIntakeRef = useRef<PatientIntake | null>(null);
  const isConnectedRef = useRef(false);
  const generateRxRef = useRef<() => void>(() => {});
  const prewarmDoctorRef = useRef<(roomCode: RoomCode) => void>(() => {});

  useEffect(() => {
    patientIntakeRef.current = patientIntake;
  }, [patientIntake]);
  useEffect(() => {
    activeSpeakerRef.current = activeSpeaker;
  }, [activeSpeaker]);
  useEffect(() => {
    completedVisitsRef.current = completedVisits;
  }, [completedVisits]);

  const effectiveIntake = patientIntake ?? WALK_IN_INTAKE;
  const activeDoctor =
    activeSpeaker !== 'none' && activeSpeaker !== 'reception' ? activeSpeaker : null;

  const patientContext: PatientContext = useMemo(() => {
    const pid = user?.patientId || user?.userId || 'pat_demo_1';
    const parsedAge = effectiveIntake.age ? Number(effectiveIntake.age) : NaN;
    return {
      patientId: pid,
      displayName:
        effectiveIntake.name && effectiveIntake.name !== 'Guest Patient'
          ? effectiveIntake.name
          : null,
      ageYears:
        Number.isFinite(parsedAge) && parsedAge >= 0 && parsedAge <= 130
          ? parsedAge
          : null,
      sexAtBirth: effectiveIntake.gender || 'unknown',
      weightKg: effectiveIntake.weightKg ?? null,
      pregnancyStatus: effectiveIntake.pregnancyStatus || 'unknown',
      allergies: effectiveIntake.allergies || [],
      chronicConditions: effectiveIntake.chronicConditions || [],
      activeMedications: [],
      renalImpairment: null,
      hepaticImpairment: null,
    };
  }, [effectiveIntake, user]);

  const lockedVoice: 'Charon' | 'Aoede' =
    sessionPersona === 'reception'
      ? 'Aoede'
      : resolveHospitalDoctorVoice(sessionPersona.gender);

  const customSystemInstruction = useMemo(
    () =>
      sessionPersona === 'reception'
        ? buildReceptionistInstruction()
        : buildHospitalDoctorInstruction(sessionPersona, effectiveIntake, completedVisits),
    [sessionPersona, effectiveIntake, completedVisits]
  );

  const initialGreetingPrompt = useMemo(
    () =>
      sessionPersona === 'reception'
        ? buildReceptionistGreetingPrompt(patientIntake)
        : buildHospitalGreetingPrompt(sessionPersona, effectiveIntake, completedVisits),
    [sessionPersona, patientIntake, effectiveIntake, completedVisits]
  );

  const externalPatientContext = useMemo(() => {
    if (sessionPersona === 'reception') {
      return 'Role: Hospital Front-Desk AI Reception Assistant. Ask ONE question per turn to collect Name, Age, and Symptoms, then call route_patient_to_doctor.';
    }
    const priorRx = completedVisits
      .filter((v) => v.roomCode !== sessionPersona.roomCode && v.hasPrescription)
      .map((v) => v.department);
    return [
      `Active Specialist Room: ${sessionPersona.roomCode} — ${sessionPersona.department} (${sessionPersona.name})`,
      effectiveIntake.name ? `Patient Name: ${effectiveIntake.name}` : '',
      effectiveIntake.age ? `Patient Age: ${effectiveIntake.age}` : 'Patient Age: Unknown',
      priorRx.length > 0
        ? `ALREADY prescribed in earlier visit(s): ${priorRx.join(', ')}. Do NOT issue a duplicate prescription or call request_draft_summary unless the patient describes a NEW ${sessionPersona.department} issue.`
        : effectiveIntake.symptoms
        ? `Symptoms shared at Reception: ${effectiveIntake.symptoms}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [sessionPersona, effectiveIntake, completedVisits]);

  const extraTools = useMemo(() => [ROUTE_PATIENT_TO_DOCTOR_TOOL], []);

  const handleCustomToolCall = useCallback(
    (call: { id?: string; name: string; args?: Record<string, unknown> }) => {
      if (call.name !== 'route_patient_to_doctor') return;
      const args = call.args || {};
      const name = String(args.patient_name || '').trim() || 'Guest Patient';
      const age = String(args.patient_age || '').trim();
      const gender: 'male' | 'female' =
        String(args.patient_gender || '').trim().toLowerCase() === 'male' ? 'male' : 'female';
      const symptoms = String(args.symptoms || '').trim() || 'General consultation';
      const roomCode = normalizeRoomCode(args.room_code);
      const targetDoc = doctorByRoom(roomCode);

      const nextIntake: PatientIntake = {
        name,
        age,
        gender,
        symptoms,
        allergies: [],
        pregnancyStatus: 'unknown',
        chronicConditions: [],
        weightKg: null,
      };
      patientIntakeRef.current = nextIntake;
      setPatientIntake(nextIntake);
      setTriageTier(triageUrgencyTier(symptoms));
      params.onCheckedIn(nextIntake, roomCode);

      window.setTimeout(() => {
        if (activeSpeakerRef.current === 'reception' || activeSpeakerRef.current === 'none') {
          prewarmDoctorRef.current(roomCode);
        }
      }, 6500);

      return {
        handled: true,
        response: {
          status: 'routed',
          room_code: roomCode,
          department: targetDoc.department,
          doctor_name: targetDoc.name,
          message: `Floor path and minimap are guiding ${name} to Room ${roomCode} (${targetDoc.department}).`,
        },
      };
    },
    [params]
  );

  const live = useLiveDoctor({
    consultationLanguage: selectedLanguage,
    voiceName: lockedVoice,
    customSystemInstruction,
    initialGreetingPrompt,
    autoGreet: false,
    extraTools,
    onCustomToolCall: handleCustomToolCall,
    externalPatientContext,
    structuredPatientContext: patientContext,
    onPrescriptionRequested: () => generateRxRef.current(),
  });

  useEffect(() => {
    isConnectedRef.current = live.isConnected;
  }, [live.isConnected]);

  useEffect(() => {
    if (patientIntake?.name && patientIntake.name !== 'Guest Patient') {
      live.setPatientName(patientIntake.name);
    }
    if (patientIntake?.age) live.setPatientAge(patientIntake.age);
  }, [patientIntake?.name, patientIntake?.age, live]);

  // Connect only after useLiveDoctor has committed the selected Gemini voice and
  // system instruction. A timer could open Room 303 with the previous speaker.
  useEffect(() => {
    const persona = sessionPersona === 'reception' ? 'reception' : sessionPersona.roomCode;
    if (pendingConnection.current !== persona) return;
    pendingConnection.current = null;
    void live.connectLive();
  }, [sessionPersona, live]);

  useEffect(() => {
    if (!live.isConnected || !pendingWakePromptRef.current) return;
    if (activeSpeakerRef.current === 'none') return;
    const prompt = pendingWakePromptRef.current;
    live.setMutedState(false);
    if (live.sendLivePrompt(prompt)) pendingWakePromptRef.current = null;
  }, [live]);

  const prewarmDoctorStandby = useCallback(
    (roomCode: RoomCode) => {
      if (connectedPersonaRef.current === roomCode) return;
      const targetDoc = doctorByRoom(roomCode);
      if (activeSpeakerRef.current === 'reception') return;
      live.stopDictation();
      live.stopCamera();
      live.disconnectLive(true, true);
      live.setMessages([]);
      connectedPersonaRef.current = roomCode;
      setSessionPersona(targetDoc);
      live.setMutedState(true);
      pendingConnection.current = roomCode;
    },
    [live]
  );

  useEffect(() => {
    prewarmDoctorRef.current = prewarmDoctorStandby;
  }, [prewarmDoctorStandby]);

  const activateReceptionVoice = useCallback(
    (forceReconnect = false) => {
      const prompt = buildReceptionistGreetingPrompt(patientIntakeRef.current);
      setActiveSpeaker('reception');
      activeSpeakerRef.current = 'reception';
      setRxStatus(null);
      setRxError(null);

      if (!forceReconnect && connectedPersonaRef.current === 'reception' && isConnectedRef.current) {
        live.setMutedState(false);
        live.sendLivePrompt(prompt);
        return;
      }

      pendingWakePromptRef.current = prompt;
      if (connectedPersonaRef.current !== 'reception') {
        live.stopDictation();
        live.stopCamera();
        live.disconnectLive(true, true);
        live.setMessages([]);
        connectedPersonaRef.current = 'reception';
        setSessionPersona('reception');
        live.setMutedState(false);
        pendingConnection.current = 'reception';
      } else {
        live.setMutedState(false);
        void live.connectLive();
      }
    },
    [live]
  );

  const activateDoctorVoice = useCallback(
    (doctor: HospitalDoctor, forceReconnect = false) => {
      const sameActiveDoctor =
        activeSpeakerRef.current !== 'none' &&
        activeSpeakerRef.current !== 'reception' &&
        activeSpeakerRef.current.roomCode === doctor.roomCode;
      if (!forceReconnect && sameActiveDoctor && isConnectedRef.current) {
        live.setMutedState(false);
        return;
      }
      const intake = patientIntakeRef.current ?? WALK_IN_INTAKE;
      const prompt = buildHospitalGreetingPrompt(doctor, intake, completedVisitsRef.current);
      if (!sameActiveDoctor) {
        live.setMessages([]);
        setEncounterId(createHospitalEncounterId());
      }
      setRxStatus(null);
      setRxError(null);
      setActiveSpeaker(doctor);
      activeSpeakerRef.current = doctor;

      if (!forceReconnect && connectedPersonaRef.current === doctor.roomCode && isConnectedRef.current) {
        live.setMutedState(false);
        live.sendLivePrompt(prompt);
        return;
      }

      pendingWakePromptRef.current = prompt;
      if (connectedPersonaRef.current !== doctor.roomCode) {
        live.stopDictation();
        live.stopCamera();
        live.disconnectLive(true, true);
        connectedPersonaRef.current = doctor.roomCode;
        setSessionPersona(doctor);
        live.setMutedState(false);
        pendingConnection.current = doctor.roomCode;
      } else {
        live.setMutedState(false);
        void live.connectLive();
      }
    },
    [live]
  );

  const silenceToStandby = useCallback(
    (standUp = false) => {
      pendingWakePromptRef.current = null;
      live.stopDictation();
      live.stopCamera();
      live.setMutedState(true);
      live.silencePlayback();
      setActiveSpeaker('none');
      activeSpeakerRef.current = 'none';
      params.onCloseChatModal();
      if (standUp) params.onExitSeat();
    },
    [live, params]
  );

  const handleGenerateRx = useCallback(async () => {
    const doc =
      activeSpeakerRef.current !== 'none' && activeSpeakerRef.current !== 'reception'
        ? activeSpeakerRef.current
        : sessionPersona !== 'reception'
        ? sessionPersona
        : null;
    if (!doc || isGeneratingRx || live.messages.length === 0) return;

    // Never issue an unsolicited prescription in a room before the patient has actually spoken here.
    const hasPatientMessage = live.messages.some((m) => m.role === 'patient' && m.text.trim().length > 0);
    if (!hasPatientMessage) {
      setRxStatus(`No new ${doc.department} issue has been discussed yet — no prescription generated.`);
      return;
    }

    setIsGeneratingRx(true);
    setRxError(null);
    setRxStatus('Generating draft clinical summary via Clinical Core...');
    try {
      const transcriptSummary = live.messages
        .map((m) => `${m.role.toUpperCase()}: ${m.text}`)
        .join('\n');

      const res = await fetch('/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'hospital',
          departmentId: doc.department,
          specialistDoctorId: doc.id,
          language: selectedLanguage,
          message: `Generate draft clinical summary for ${doc.department} consultation:\n${transcriptSummary}`,
          patientContext,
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
        params.onOpenRxModal();
        setCompletedVisits((prev) => {
          const rest = prev.filter((v) => v.roomCode !== doc.roomCode);
          return [...rest, { roomCode: doc.roomCode, department: doc.department, hasPrescription: true }];
        });
        setRxStatus(`Draft summary (${rx.referenceCode || 'DRAFT'}) ready & saved to Clinical Core.`);
      }
      live.disconnectLive(true, true);
    } catch (err) {
      setRxError(formatErrorMessage(err));
      setRxStatus(null);
    } finally {
      setIsGeneratingRx(false);
    }
  }, [encounterId, isGeneratingRx, live, params, patientContext, selectedLanguage, sessionPersona]);

  const handleSaveEncounter = useCallback(async () => {
    const doc = activeDoctor || (sessionPersona !== 'reception' ? sessionPersona : null);
    if (live.messages.length === 0) return;
    setIsSavingRxToDb(true);
    setRxError(null);
    try {
      const res = await fetch('/api/clinical-core/encounters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId: patientContext.patientId,
          channel: 'hospital',
          departmentId: doc?.department ?? null,
          specialistDoctorId: doc?.id ?? null,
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
      if (!res.ok) throw new Error(data?.error || 'Failed to save hospital encounter');
      setRxStatus('Saved to Clinical Core EMR.');
    } catch (err) {
      setRxError(formatErrorMessage(err));
    } finally {
      setIsSavingRxToDb(false);
    }
  }, [activeDoctor, activeDraft, encounterId, live.messages, patientContext, selectedLanguage, sessionPersona]);

  const handleOcrConfirmed = useCallback(
    (ocrResult: OcrResult) => {
      if (ocrResult.kind === 'prescription') {
        const meds = ocrResult.medications.map((m) => m.name).join(', ');
        void live.askWithVision(
          `I verified and confirmed my uploaded prescription: ${meds || 'none'}.`
        );
      } else {
        const labs = ocrResult.tests
          .map((t) => `${t.testName}: ${t.observedValue} (${t.status})`)
          .join('; ');
        void live.askWithVision(
          `I verified and confirmed my uploaded lab results: ${labs || 'see report'}.`
        );
      }
    },
    [live]
  );

  useEffect(() => {
    generateRxRef.current = () => {
      void handleGenerateRx();
    };
  }, [handleGenerateRx]);

  return {
    encounterId,
    activeSpeaker,
    activeSpeakerRef,
    activeDoctor,
    sessionPersona,
    patientIntake,
    setPatientIntake,
    patientIntakeRef,
    effectiveIntake,
    patientContext,
    lockedVoice,
    selectedLanguage,
    setSelectedLanguage,
    isGeneratingRx,
    rxStatus,
    rxError,
    prescription,
    setPrescription,
    isSavingRxToDb,
    triageTier,
    setTriageTier,
    safetyAlerts,
    citations,
    live,
    activateReceptionVoice,
    activateDoctorVoice,
    prewarmDoctorStandby,
    silenceToStandby,
    handleGenerateRx,
    handleSaveEncounter,
    handleOcrConfirmed,
    connectedPersonaRef,
  };
}
