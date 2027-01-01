'use client';

import { DoorOpen } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import {
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import type { PrescriptionData } from '@/types/consultation';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import { isTyping, type AutoWalkMode, type MoveKey } from './FirstPersonControls';
import { createHospitalEngine, type HospitalEngine, type HospitalFrame, type HospitalPhase, type LockedDoorPrompt } from './HospitalEngine';
import { HospitalHud } from './HospitalHud';
import { HospitalLoadingScreen } from './HospitalLoadingScreen';
import { HospitalMinimap, clampToRadar } from './HospitalMinimap';
import {
  ROUTE_PATIENT_TO_DOCTOR_TOOL,
  type PriorDepartmentVisit,
  buildHospitalDoctorInstruction,
  buildHospitalGreetingPrompt,
  buildReceptionistGreetingPrompt,
  buildReceptionistInstruction,
  resolveHospitalDoctorVoice,
} from './hospital-consultation-helpers';
import { computeNavGuidance } from './FloorGuidePath';
import { RECEPTION, ROOMS, type SeatSpot, type TriggerZone, type Vec2 } from './hospital-layout';
import { pickGazeCalloutLine, pickTouchCalloutLine, type GazeTarget, type GazeZone } from './gaze-callout';
import { InRoomLiveBar } from './InRoomLiveBar';
import { MobileTutorial, MOBILE_TUTORIAL_STORAGE_KEY } from './MobileTutorial';
import type { PatientIntake } from './ReceptionModal';
import type { StaffTarget } from './StaffCast';
import { doctorByRoom } from './triage';
import { VISITOR_COUNT } from './VisitorCrowd';

const HospitalChatModalView = dynamic(
  () => import('./HospitalChatModalView').then((m) => m.HospitalChatModalView),
  { ssr: false }
);
const ReceptionModal = dynamic(
  () => import('./ReceptionModal').then((m) => m.ReceptionModal),
  { ssr: false }
);
const LivePrescriptionCard = dynamic(
  () => import('@/components/LivePrescriptionCard').then((m) => m.LivePrescriptionCard),
  { ssr: false }
);
const PharmacyModal = dynamic(
  () => import('./PharmacyModal').then((m) => m.PharmacyModal),
  { ssr: false }
);

type ActiveSpeaker = 'none' | 'reception' | HospitalDoctor;

const VALID_ROOMS: readonly RoomCode[] = ['101', '102', '103', '201', '202', '203', '301', '302', '303'];

const WALK_IN: PatientIntake = {
  name: 'Guest Patient',
  symptoms: 'Not provided. The patient did not check in at reception.',
};

function placeMarker(marker: SVGGElement | null, { x, z }: Vec2, yaw: number): void {
  marker?.setAttribute(
    'transform',
    `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${((-yaw * 180) / Math.PI).toFixed(1)})`,
  );
}

function extractRoutedRoomFromText(text: string): RoomCode | null {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  // Require a routing/room cue so casual mentions never trigger false navigation.
  const hasRoutingCue =
    /\b(room|head|go to|visit|proceed|see dr|meet dr|follow|yellow arrow|stairs|first floor|ground floor|directed|guiding|refer|department|chamber|suite)\b/.test(lower);
  if (!hasRoutingCue) return null;

  const roomMatch = cleaned.match(/\b(?:room|suite|chamber|no\.?)\s*(101|102|103|201|202|203|301|302)\b/i);
  if (roomMatch) return roomMatch[1] as RoomCode;

  const doctorMap: readonly [RegExp, RoomCode][] = [
    [/\bdr\.?\s*rohan\b|\brohan kulkarni\b/i, '101'],
    [/\bdr\.?\s*ananya\b|\bananya nair\b/i, '102'],
    [/\bdr\.?\s*kavita\b|\bkavita iyer\b/i, '103'],
    [/\bdr\.?\s*arjun\b|\barjun mehta\b/i, '201'],
    [/\bdr\.?\s*vikram\b|\bvikram rao\b/i, '202'],
    [/\bdr\.?\s*meera\b|\bmeera deshmukh\b/i, '203'],
    [/\bdr\.?\s*siddharth\b|\bsiddharth verma\b/i, '301'],
    [/\bdr\.?\s*nandini\b|\bnandini kulkarni\b/i, '302'],
  ];
  for (const [re, code] of doctorMap) {
    if (re.test(cleaned)) return code;
  }

  const deptMap: readonly [RegExp, RoomCode][] = [
    [/\bgeneral medicine\b/i, '101'],
    [/\bpediatrics?\b|\bpaediatrics?\b/i, '102'],
    [/\bgynecolog(?:y|ist)\b|\bgynaecolog(?:y|ist)\b|\bob-?gyn\b/i, '103'],
    [/\bcardiolog(?:y|ist)\b/i, '201'],
    [/\borthop(?:a)?edics?\b/i, '202'],
    [/\bneurolog(?:y|ist)\b/i, '203'],
    [/\bnutrition(?:ist)?\b/i, '301'],
    [/\burolog(?:y|ist)\b/i, '302'],
  ];
  for (const [re, code] of deptMap) {
    if (re.test(cleaned)) return code;
  }
  return null;
}

function normalizeRoomCode(raw: unknown): RoomCode {
  const s = String(raw || '').trim();
  return (VALID_ROOMS as readonly string[]).includes(s) ? (s as RoomCode) : '101';
}

export default function HospitalExperience() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<HospitalEngine | null>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<SVGGElement>(null);
  const visitorsRef = useRef<SVGGElement>(null);
  const arrowSlotRef = useRef<HTMLDivElement>(null);
  const arrowRotRef = useRef<HTMLDivElement>(null);
  const arrowDistRef = useRef<HTMLSpanElement>(null);

  // Refs for instant, zero-stale-closure standby <-> active speaker handoff
  const connectedPersonaRef = useRef<'reception' | RoomCode>('reception');
  const activeSpeakerRef = useRef<ActiveSpeaker>('none');
  const standbyStartedRef = useRef(false);
  const overlayRef = useRef<'reception' | 'chatModal' | 'rxModal' | null>(null);
  const seatedConsultationRef = useRef(false);
  const pendingWakePromptRef = useRef<string | null>(null);
  const patientIntakeRef = useRef<PatientIntake | null>(null);
  const isConnectedRef = useRef(false);
  const waypointRef = useRef<RoomCode | null>(null);
  const zoneRef = useRef<TriggerZone | null>(null);
  const playerFloorRef = useRef<0 | 1 | 2>(0);
  const phaseRef = useRef<HospitalPhase>('outside');
  const lastMinimapMsRef = useRef(0);
  const lastPlayerDrawRef = useRef({ x: NaN, z: NaN, yaw: NaN });
  // Tracks a room where the user explicitly tapped End so we don't instantly auto-re-dial until they leave and re-enter
  const endedRoomRef = useRef<RoomCode | null>(null);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [phase, setPhase] = useState<HospitalPhase>('outside');
  const [playerFloor, setPlayerFloor] = useState<0 | 1 | 2>(0);
  const [zone, setZone] = useState<TriggerZone | null>(null);
  const [doorHover, setDoorHover] = useState(false);
  const [isLookActive, setIsLookActive] = useState(false);
  const [staffTarget, setStaffTarget] = useState<StaffTarget | null>(null);
  const [seatPrompt, setSeatPrompt] = useState<SeatSpot | null>(null);
  const [hangerPrompt, setHangerPrompt] = useState<string | null>(null);
  const [lockedDoorPrompt, setLockedDoorPrompt] = useState<LockedDoorPrompt | null>(null);
  const [playerSeat, setPlayerSeat] = useState<SeatSpot | null>(null);
  const [overlay, setOverlay] = useState<'reception' | 'chatModal' | 'rxModal' | null>(null);
  const [pharmacyOpen, setPharmacyOpen] = useState(false);
  const pharmacyGreetedRef = useRef(false);

  useEffect(() => {
    if (zone?.id !== 'pharmacy' && zone?.id !== '2f-pharmacy') {
      pharmacyGreetedRef.current = false;
      return;
    }
    if (!pharmacyGreetedRef.current) {
      pharmacyGreetedRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(
          'Hi! Welcome to the Medicine Store. Press E to hand over your prescription and I will pack your medicines.'
        );
        const voices = window.speechSynthesis.getVoices();
        const female =
          voices.find((v) => /female|zira|samantha|aria|aoede|heera/i.test(v.name) && v.lang.startsWith('en')) ??
          voices.find((v) => v.lang.startsWith('en'));
        if (female) utter.voice = female;
        utter.rate = 1.0;
        utter.pitch = 1.05;
        window.speechSynthesis.speak(utter);
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || pharmacyOpen || overlay) return;
      if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setPharmacyOpen(true);
        engineRef.current?.setInputLocked(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zone?.id, pharmacyOpen, overlay]);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const tutorialCheckedRef = useRef(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  // Active speaker whose 3D voice/mouth is currently engaged (hidden when 'none' / in silent standby)
  const [activeSpeaker, setActiveSpeaker] = useState<ActiveSpeaker>('none');
  // Which persona the underlying Gemini 4 Live session is currently configured for
  const [sessionPersona, setSessionPersona] = useState<'reception' | HospitalDoctor>('reception');
  const [waypoint, setWaypoint] = useState<RoomCode | null>(null);
  const [patientIntake, setPatientIntake] = useState<PatientIntake | null>(null);
  const [receptionCheckedIn, setReceptionCheckedIn] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [isGeneratingRx, setIsGeneratingRx] = useState(false);
  const [rxStatus, setRxStatus] = useState<string | null>(null);
  const [rxError, setRxError] = useState<string | null>(null);
  const [prescription, setPrescription] = useState<PrescriptionData | null>(null);
  const [isSavingRxToDb, setIsSavingRxToDb] = useState(false);
  const [completedVisits, setCompletedVisits] = useState<PriorDepartmentVisit[]>([]);
  const completedVisitsRef = useRef<PriorDepartmentVisit[]>([]);
  const [gazeToast, setGazeToast] = useState<{ doctorName: string; line: string } | null>(null);
  const [nurseToast, setNurseToast] = useState<{ roomCode: RoomCode; line: string } | null>(null);
  const gazeToastTimerRef = useRef<number | null>(null);
  const nurseToastTimerRef = useRef<number | null>(null);
  const lockedDoorRef = useRef<LockedDoorPrompt | null>(null);
  const rxUploadRef = useRef<HTMLInputElement>(null);
  const sendLivePromptRef = useRef<(prompt: string) => void>(() => {});

  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);
  useEffect(() => {
    patientIntakeRef.current = patientIntake;
  }, [patientIntake]);
  useEffect(() => {
    activeSpeakerRef.current = activeSpeaker;
  }, [activeSpeaker]);
  useEffect(() => {
    waypointRef.current = waypoint;
  }, [waypoint]);
  useEffect(() => {
    zoneRef.current = zone;
  }, [zone]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    lockedDoorRef.current = lockedDoorPrompt;
  }, [lockedDoorPrompt]);
  useEffect(() => {
    completedVisitsRef.current = completedVisits;
  }, [completedVisits]);

  const effectiveIntake = patientIntake ?? WALK_IN;
  const activeDoctor =
    activeSpeaker !== 'none' && activeSpeaker !== 'reception' ? activeSpeaker : null;

  // Strict binary voice lock: Receptionist & Female doctors -> 'Aoede', Male doctors -> 'Charon'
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
      return 'Role: Hospital Front-Desk Receptionist (Indian female). Ask ONE question per turn to collect Name, Age, and Symptoms, then call route_patient_to_doctor.';
    }
    const priorRx = completedVisits
      .filter((v) => v.roomCode !== sessionPersona.roomCode && v.hasPrescription)
      .map((v) => v.department);
    return [
      `Active Specialist Room: ${sessionPersona.roomCode} — ${sessionPersona.department} (${sessionPersona.name})`,
      effectiveIntake.name ? `Patient Name: ${effectiveIntake.name}` : '',
      effectiveIntake.age ? `Patient Age: ${effectiveIntake.age}` : '',
      priorRx.length > 0
        ? `ALREADY prescribed in earlier visit(s): ${priorRx.join(', ')}. Do NOT issue a duplicate prescription or call generate_prescription unless the patient describes a NEW ${sessionPersona.department} issue.`
        : effectiveIntake.symptoms
        ? `Symptoms shared at Reception: ${effectiveIntake.symptoms}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [sessionPersona, effectiveIntake, completedVisits]);

  const extraTools = useMemo(() => [ROUTE_PATIENT_TO_DOCTOR_TOOL], []);

  const generateRxRef = useRef<() => void>(() => {});
  const prewarmDoctorRef = useRef<(roomCode: RoomCode) => void>(() => {});

  // Receptionist voice tool handler: saves intake, lights up 3D path + minimap, prepares target doctor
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

      const nextIntake: PatientIntake = { name, age, gender, symptoms };
      patientIntakeRef.current = nextIntake;
      setPatientIntake(nextIntake);
      setReceptionCheckedIn(true);
      engineRef.current?.setCheckedIn(true);
      setNurseToast(null);
      setWaypoint(roomCode);

      // Quietly schedule switching the muted standby connection to the recommended doctor
      // after the Receptionist finishes her spoken directions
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
          message: `Floor path and minimap are now guiding ${name} to Room ${roomCode} (${targetDoc.department}) to meet ${targetDoc.name}. Tell them warmly right now.`,
        },
      };
    },
    []
  );

  // Single shared Gemini 4 Live session:
  // - Connects IMMEDIATELY on /hospital load in silent muted standby (autoGreet: false)
  // - Wakes instantly with zero modal popup when arriving at Reception or entering a doctor room
  // - Switches cleanly to Male ('Charon') or Female ('Aoede') voice per speaker
  // - Mutes back to silent standby when walking away so it hears/replies to nothing
  const {
    attachStreamToVideo,
    isConnected,
    isConnecting,
    isMuted,
    isDictating,
    statusText,
    errorText,
    visualState,
    isCameraActive,
    audioPlaybackBlocked,
    ensurePlaybackAudioContext,
    getMouthPose,
    messages,
    setMessages,
    setPatientName,
    setPatientAge,
    startCamera,
    stopCamera,
    flipCamera,
    connectLive,
    disconnectLive,
    prefetchLiveToken,
    toggleMute,
    setMutedState,
    silencePlayback,
    sendLivePrompt,
    startDictation,
    stopDictation,
    askWithVision,
  } = useLiveDoctor({
    consultationLanguage: selectedLanguage,
    voiceName: lockedVoice,
    customSystemInstruction,
    initialGreetingPrompt,
    autoGreet: false,
    extraTools,
    onCustomToolCall: handleCustomToolCall,
    externalPatientContext,
    onPrescriptionRequested: () => {
      generateRxRef.current();
    },
  });

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  useEffect(() => {
    sendLivePromptRef.current = sendLivePrompt;
  }, [sendLivePrompt]);

  useEffect(
    () => () => {
      if (gazeToastTimerRef.current !== null) {
        window.clearTimeout(gazeToastTimerRef.current);
      }
      if (nurseToastTimerRef.current !== null) {
        window.clearTimeout(nurseToastTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore browser speech cancel errors
        }
      }
    },
    []
  );

  const announceNurseLine = useCallback((roomCode: RoomCode, line: string) => {
    setNurseToast({ roomCode, line });
    if (nurseToastTimerRef.current !== null) {
      window.clearTimeout(nurseToastTimerRef.current);
    }
    nurseToastTimerRef.current = window.setTimeout(() => {
      setNurseToast(null);
      nurseToastTimerRef.current = null;
    }, 5200);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(line);
        const voices = window.speechSynthesis.getVoices();
        const female = voices.find((v) =>
          /female|zira|heera|samantha|victoria|karen|veena|moira|aria|jenny|sonia|neerja/i.test(v.name)
        );
        if (female) utter.voice = female;
        utter.rate = 1.0;
        utter.pitch = 1.05;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore unavailable TTS engines
      }
    }
  }, []);

  const announceNurseLineRef = useRef(announceNurseLine);
  useEffect(() => {
    announceNurseLineRef.current = announceNurseLine;
  }, [announceNurseLine]);

  const announceDoctorBusy = useCallback((doctor: HospitalDoctor) => {
    const line = `The doctor is seeing another patient right now — please wait outside until they're finished.`;
    engineRef.current?.nurseSpeak(doctor.roomCode, 4.5);
    announceNurseLine(doctor.roomCode, line);
  }, [announceNurseLine]);
  const announceDoctorBusyRef = useRef(announceDoctorBusy);
  useEffect(() => {
    announceDoctorBusyRef.current = announceDoctorBusy;
  }, [announceDoctorBusy]);

  const announceCheckInBlocked = useCallback((doctor: HospitalDoctor) => {
    const line = `Please register your name and gender at Reception first before entering.`;
    announceNurseLine(doctor.roomCode, line);
  }, [announceNurseLine]);
  const announceCheckInBlockedRef = useRef(announceCheckInBlocked);
  useEffect(() => {
    announceCheckInBlockedRef.current = announceCheckInBlocked;
  }, [announceCheckInBlocked]);

  // If a speaker woke us before standby finished connecting, deliver the wake prompt immediately once connected
  useEffect(() => {
    if (!isConnected || !pendingWakePromptRef.current) return;
    if (activeSpeakerRef.current === 'none') return;
    const prompt = pendingWakePromptRef.current;
    pendingWakePromptRef.current = null;
    setMutedState(false);
    sendLivePrompt(prompt);
  }, [isConnected, sendLivePrompt, setMutedState]);

  // Ensure Gemini 4 Live silent standby starts without blocking initial paint / Lighthouse TBT
  const ensureStandbyStarted = useCallback(() => {
    if (standbyStartedRef.current) return;
    standbyStartedRef.current = true;
    connectedPersonaRef.current = 'reception';
    setMutedState(true);
    void connectLive();
  }, [connectLive, setMutedState]);

  useEffect(() => {
    // Defer Gemini 4 Live standby warmup until browser idle (or triggered immediately on first user interaction)
    // so Lighthouse paint/TBT stays crisp while real users connect instantaneously.
    const startNow = () => {
      void prefetchLiveToken();
      ensureStandbyStarted();
    };
    const onFirstAction = () => {
      window.removeEventListener('pointerdown', onFirstAction);
      window.removeEventListener('keydown', onFirstAction);
      startNow();
    };
    window.addEventListener('pointerdown', onFirstAction, { passive: true, once: true });
    window.addEventListener('keydown', onFirstAction, { passive: true, once: true });
    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let timerId: number | null = null;
    let idleId: number | null = null;
    if (idleApi.requestIdleCallback) {
      idleId = idleApi.requestIdleCallback(startNow, { timeout: 6500 });
    } else {
      timerId = window.setTimeout(startNow, 5500);
    }
    return () => {
      window.removeEventListener('pointerdown', onFirstAction);
      window.removeEventListener('keydown', onFirstAction);
      if (idleId !== null && idleApi.cancelIdleCallback) idleApi.cancelIdleCallback(idleId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [ensureStandbyStarted, prefetchLiveToken]);

  // Keep patient identity synced
  useEffect(() => {
    if (patientIntake?.name && patientIntake.name !== 'Guest Patient') {
      setPatientName(patientIntake.name);
    }
    if (patientIntake?.age) {
      setPatientAge(patientIntake.age);
    }
  }, [patientIntake?.name, patientIntake?.age, setPatientName, setPatientAge]);

  // 2. Drive 60 FPS real-time 3D mouth lip-sync on whichever 3D character is speaking (Receptionist OR Doctor!)
  useEffect(() => {
    if (activeSpeaker === 'none') return undefined;
    let rafId = 0;
    const zero = { open: 0, round: 0, energy: 0 };
    const pump = () => {
      const pose = getMouthPose();
      if (activeSpeaker === 'reception') {
        engineRef.current?.setReceptionistMouthPose(pose);
      } else {
        engineRef.current?.setDoctorMouthPose(activeSpeaker.roomCode, pose);
      }
      rafId = window.requestAnimationFrame(pump);
    };
    rafId = window.requestAnimationFrame(pump);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (activeSpeaker === 'reception') {
        engineRef.current?.setReceptionistMouthPose(zero);
      } else {
        engineRef.current?.setDoctorMouthPose(activeSpeaker.roomCode, zero);
      }
    };
  }, [activeSpeaker, getMouthPose]);

  // Pre-connect muted standby for a target doctor (so entering the room greets with 0ms lag!)
  const prewarmDoctorStandby = useCallback(
    (roomCode: RoomCode) => {
      if (connectedPersonaRef.current === roomCode) return;
      const targetDoc = doctorByRoom(roomCode);
      // Do not yank away while the user is actively speaking with Reception
      if (activeSpeakerRef.current === 'reception') {
        return;
      }
      stopDictation();
      stopCamera();
      disconnectLive(true, true);
      setMessages([]);
      connectedPersonaRef.current = roomCode;
      setSessionPersona(targetDoc);
      setMutedState(true);
      window.setTimeout(() => {
        if (connectedPersonaRef.current === roomCode) {
          void connectLive();
        }
      }, 60);
    },
    [connectLive, disconnectLive, setMessages, setMutedState, stopCamera, stopDictation]
  );

  useEffect(() => {
    prewarmDoctorRef.current = prewarmDoctorStandby;
  }, [prewarmDoctorStandby]);

  // Wake Receptionist right inside the 3D scene (NO modal popup!)
  const activateReceptionVoice = useCallback((forceReconnect = false) => {
    const prompt = buildReceptionistGreetingPrompt(patientIntakeRef.current);
    setActiveSpeaker('reception');
    activeSpeakerRef.current = 'reception';
    setRxStatus(null);
    setRxError(null);

    if (!forceReconnect && connectedPersonaRef.current === 'reception' && isConnectedRef.current) {
      setMutedState(false);
      sendLivePrompt(prompt);
      return;
    }

    pendingWakePromptRef.current = prompt;
    if (connectedPersonaRef.current !== 'reception') {
      stopDictation();
      stopCamera();
      disconnectLive(true, true);
      setMessages([]);
      connectedPersonaRef.current = 'reception';
      setSessionPersona('reception');
      setMutedState(false);
      window.setTimeout(() => {
        if (connectedPersonaRef.current === 'reception') {
          void connectLive();
        }
      }, 50);
    } else {
      // Already on the reception persona but disconnected / retrying -> reconnect now!
      setMutedState(false);
      void connectLive();
    }
  }, [connectLive, disconnectLive, sendLivePrompt, setMessages, setMutedState, stopCamera, stopDictation]);

  // Wake a specialist doctor inside their 3D room (NEVER asks name again after Reception!)
  const activateDoctorVoice = useCallback(
    (doctor: HospitalDoctor, forceReconnect = false) => {
      const sameActiveDoctor =
        activeSpeakerRef.current !== 'none' &&
        activeSpeakerRef.current !== 'reception' &&
        activeSpeakerRef.current.roomCode === doctor.roomCode;
      if (!forceReconnect && sameActiveDoctor && isConnectedRef.current) {
        setMutedState(false);
        return;
      }
      const intake = patientIntakeRef.current ?? WALK_IN;
      const prompt = buildHospitalGreetingPrompt(doctor, intake, completedVisitsRef.current);

      // Keep existing transcript on manual reconnect to the same doctor; reset when switching rooms.
      if (!sameActiveDoctor) {
        setMessages([]);
      }
      setRxStatus(null);
      setRxError(null);
      setActiveSpeaker(doctor);
      activeSpeakerRef.current = doctor;
      setWaypoint((current) => (current === doctor.roomCode ? null : current));

      if (!forceReconnect && connectedPersonaRef.current === doctor.roomCode && isConnectedRef.current) {
        setMutedState(false);
        sendLivePrompt(prompt);
        return;
      }

      pendingWakePromptRef.current = prompt;
      if (connectedPersonaRef.current !== doctor.roomCode) {
        stopDictation();
        stopCamera();
        disconnectLive(true, true);
        connectedPersonaRef.current = doctor.roomCode;
        setSessionPersona(doctor);
        setMutedState(false);
        window.setTimeout(() => {
          if (connectedPersonaRef.current === doctor.roomCode) {
            void connectLive();
          }
        }, 50);
      } else {
        // Same doctor persona, disconnected or user clicked Reconnect -> connect immediately!
        setMutedState(false);
        void connectLive();
      }
    },
    [connectLive, disconnectLive, sendLivePrompt, setMessages, setMutedState, stopCamera, stopDictation]
  );

  // Return to silent muted standby (Gemini stays connected, stops listening AND stops talking!)
  const silenceToStandby = useCallback(
    (standUp = false) => {
      pendingWakePromptRef.current = null;
      stopDictation();
      stopCamera();
      setMutedState(true);
      silencePlayback();
      setActiveSpeaker('none');
      activeSpeakerRef.current = 'none';
      if (overlayRef.current === 'chatModal') {
        setOverlay(null);
      }
      if (standUp && seatedConsultationRef.current) {
        seatedConsultationRef.current = false;
        engineRef.current?.exitConsultation();
      }
    },
    [setMutedState, silencePlayback, stopCamera, stopDictation]
  );

  const handleGenerateRx = useCallback(async () => {
    const doc =
      activeSpeakerRef.current !== 'none' && activeSpeakerRef.current !== 'reception'
        ? activeSpeakerRef.current
        : null;
    if (!doc || isGeneratingRx || messages.length === 0) return;

    // Never issue an unsolicited prescription in a room before the patient has actually spoken here.
    const hasPatientMessage = messages.some((m) => m.role === 'patient' && m.text.trim().length > 0);
    if (!hasPatientMessage) {
      setRxStatus(`No new ${doc.department} issue has been discussed yet — no prescription generated.`);
      return;
    }
    setIsGeneratingRx(true);
    setRxError(null);
    setRxStatus('Generating official prescription...');
    try {
      const intake = patientIntakeRef.current ?? WALK_IN;
      const res = await fetch('/api/generate-prescription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: messages.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            timestamp: m.timestamp,
          })),
          patientName: intake.name || 'Patient',
          patientAge: intake.age || 'Not specified',
          doctorName: doc.name,
          clinicName: `DoctoMPT Medical Center — ${doc.department}`,
        }),
      });
      const data = (await res.json()) as PrescriptionData & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to generate prescription.');

      setPrescription(data);
      setCompletedVisits((prev) => {
        const rest = prev.filter((v) => v.roomCode !== doc.roomCode);
        return [...rest, { roomCode: doc.roomCode, department: doc.department, hasPrescription: true }];
      });
      // Download exact same A4 portrait PDF as the / route
      const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
      generatePrescriptionPdf(data, true);

      // Show official prescription centered right on screen (phone & desktop)
      setOverlay('rxModal');

      try {
        setIsSavingRxToDb(true);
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
            prescription: data,
            patientName: intake.name || 'Patient',
            patientAge: intake.age || 'Not specified',
            chiefComplaint: intake.symptoms || data?.chiefComplaint,
            doctorNotes: data?.assessmentNotes,
            language: selectedLanguage,
            voiceProfile: resolveHospitalDoctorVoice(doc.gender),
            audioDevice: `Hospital Room ${doc.roomCode} (${doc.department})`,
          }),
        });
        if (saveRes.ok) {
          const saveResult = await saveRes.json();
          setRxStatus(
            saveResult.source === 'firebase'
              ? `Prescription saved to Firebase (${data?.referenceCode || 'Rx Ready'}) & PDF downloaded.`
              : `Prescription ready (${data?.referenceCode || 'Rx Ready'}) & PDF downloaded.`
          );
        } else {
          setRxStatus(`Prescription ready (${data?.referenceCode || 'Rx Ready'}) & PDF downloaded.`);
        }
      } catch {
        setRxStatus(`Prescription ready (${data?.referenceCode || 'Rx Ready'}) & PDF downloaded.`);
      } finally {
        setIsSavingRxToDb(false);
      }

      // Close active voice session so bottom bar shows Doctor Name + Department + single Reconnect button
      disconnectLive(true, true);
    } catch (err) {
      setRxError(formatErrorMessage(err));
      setRxStatus(null);
    } finally {
      setIsGeneratingRx(false);
    }
  }, [disconnectLive, isGeneratingRx, messages, selectedLanguage]);

  useEffect(() => {
    generateRxRef.current = () => {
      void handleGenerateRx();
    };
  }, [handleGenerateRx]);

  const handleFrame = useCallback((frame: HospitalFrame) => {
    const { player, floor, floorY, yaw, visitors, doorAnchor } = frame;
    if (floor !== playerFloorRef.current) {
      playerFloorRef.current = floor;
      setPlayerFloor(floor);
    }
    const prevDraw = lastPlayerDrawRef.current;
    if (
      !(Math.abs(player.x - prevDraw.x) < 0.025 &&
        Math.abs(player.z - prevDraw.z) < 0.025 &&
        Math.abs(yaw - prevDraw.yaw) < 0.012)
    ) {
      prevDraw.x = player.x;
      prevDraw.z = player.z;
      prevDraw.yaw = yaw;
      placeMarker(playerRef.current, clampToRadar(player), yaw);
    }
    const activeWp = waypointRef.current;
    const slotEl = arrowSlotRef.current;
    const rotEl = arrowRotRef.current;
    if (activeWp && slotEl && rotEl) {
      const targetRoom = ROOMS.find((r) => r.code === activeWp);
      if (targetRoom) {
        const nav = computeNavGuidance(player, floor === 2 ? 1 : floor, yaw, targetRoom);
        slotEl.style.left = `${(50 + nav.lateral * 40).toFixed(1)}%`;
        rotEl.style.transform = `rotate(${((nav.relAngle * 180) / Math.PI).toFixed(1)}deg)`;
        if (arrowDistRef.current) {
          arrowDistRef.current.textContent = nav.label;
        }
      }
    }
    // Throttle tiny minimap visitor SVG DOM mutations to ~15 Hz so desktop walking stays buttery-smooth.
    const nowMs = performance.now();
    const dots = visitorsRef.current?.children;
    if (dots && nowMs - lastMinimapMsRef.current >= 66) {
      lastMinimapMsRef.current = nowMs;
      const shownFloor = Number(visitorsRef.current?.getAttribute('data-shown-floor') ?? floor);
      visitors.forEach((visitor, i) => {
        const el = dots[i];
        if (!el) return;
        el.setAttribute('transform', `translate(${visitor.x.toFixed(2)} ${visitor.z.toFixed(2)})`);
        el.setAttribute('opacity', visitor.floor === shownFloor ? '0.78' : '0');
      });
    }
    if (phaseRef.current === 'outside') {
      const prompt = promptRef.current;
      if (prompt) {
        prompt.style.visibility = doorAnchor ? 'visible' : 'hidden';
        if (doorAnchor) {
          prompt.style.transform = `translate(${doorAnchor.x.toFixed(1)}px, ${doorAnchor.y.toFixed(1)}px) translate(-50%, -50%)`;
        }
      }
    }
    // Frame-accurate distance check for BOTH Receptionist AND Doctors:
    // Whenever you step ~2m+ away from the speaker (or leave their room/zone),
    // hide the bottom call bar, silence playback, and mute mic into silent Gemini 4 Live standby!
    const currentSpeaker = activeSpeakerRef.current;
    if (currentSpeaker === 'reception' && overlayRef.current !== 'reception') {
      const dist = Math.hypot(
        player.x - RECEPTION.receptionist.x,
        player.z - RECEPTION.receptionist.z
      );
      if (floorY > 1.8 || dist > 4.6) {
        silenceRef.current(false);
        const wp = waypointRef.current;
        if (wp) prewarmDoctorRef.current(wp);
      }
    } else if (
      currentSpeaker !== 'none' &&
      currentSpeaker !== 'reception' &&
      overlayRef.current !== 'chatModal' &&
      overlayRef.current !== 'rxModal'
    ) {
      const room = ROOMS.find((r) => r.code === currentSpeaker.roomCode);
      if (room) {
        const outsideBounds =
          Math.abs(floorY - room.floorY) > 1.8 ||
          player.x < room.bounds.minX - 0.15 ||
          player.x > room.bounds.maxX + 0.15 ||
          player.z < room.bounds.minZ - 0.15 ||
          player.z > room.bounds.maxZ + 0.15;
        // Silence immediately once the player actually steps back out of the doctor's chamber
        if (outsideBounds) {
          endedRoomRef.current = null;
          silenceRef.current(false);
        }
      }
    }
  }, []);

  const wakeReceptionRef = useRef(activateReceptionVoice);
  const wakeDoctorRef = useRef(activateDoctorVoice);
  const silenceRef = useRef(silenceToStandby);
  useEffect(() => {
    wakeReceptionRef.current = activateReceptionVoice;
    wakeDoctorRef.current = activateDoctorVoice;
    silenceRef.current = silenceToStandby;
  }, [activateReceptionVoice, activateDoctorVoice, silenceToStandby]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let disposed = false;
    let timerId: number | null = null;
    let engine: HospitalEngine | null = null;
    // Let the SSR HospitalLoadingScreen paint first before starting WebGL shader compile & scene setup.
    const rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (disposed) return;
        engine = createHospitalEngine(canvas, {
      onReady: () => setStatus('ready'),
      onError: () => setStatus('error'),
      onPhase: setPhase,
      onZone: setZone,
      onDoorHover: setDoorHover,
      onLookModeChange: setIsLookActive,
      // Arriving at Reception -> NO modal popup! Wake live 3D Receptionist voice directly!
      onArrive: () => {
        wakeReceptionRef.current();
      },
      // Entering a doctor's room -> if busy with another patient, Nurse speaks and asks you to wait outside!
      onEnterRoom: (doctor) => {
        if (overlayRef.current === 'reception') setOverlay(null);
        endedRoomRef.current = null;
        if (engineRef.current?.isDoctorBusy(doctor.roomCode)) {
          silenceRef.current(false);
          announceDoctorBusyRef.current(doctor);
          return;
        }
        setNurseToast(null);
        wakeDoctorRef.current(doctor);
      },
      onDoctorBusy: (doctor) => {
        silenceRef.current(false);
        announceDoctorBusyRef.current(doctor);
      },
      onCheckInBlocked: (doctor) => {
        announceCheckInBlockedRef.current(doctor);
      },
      // Leaving a doctor's room -> return Gemini 4 Live to silent muted standby!
      onLeaveRoom: (roomCode) => {
        if (endedRoomRef.current === roomCode) endedRoomRef.current = null;
        setGazeToast(null);
        setNurseToast((prev) => (prev?.roomCode === roomCode ? null : prev));
        engineRef.current?.nurseStopSpeaking(roomCode);
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore browser speech cancel errors
          }
        }
        if (overlayRef.current === 'chatModal') return;
        const current = activeSpeakerRef.current;
        if (current !== 'none' && current !== 'reception' && current.roomCode === roomCode) {
          silenceRef.current(false);
        }
      },
      onGazeCallout: (target: GazeTarget, gazeZone: GazeZone, isTouch?: boolean) => {
        const line = isTouch
          ? pickTouchCalloutLine(gazeZone, target.kind)
          : pickGazeCalloutLine(gazeZone, target.kind);
        if (target.kind === 'nurse' && target.roomCode) {
          announceNurseLineRef.current(target.roomCode as RoomCode, line);
          return;
        }
        setGazeToast({ doctorName: target.name, line });
        if (gazeToastTimerRef.current !== null) {
          window.clearTimeout(gazeToastTimerRef.current);
        }
        gazeToastTimerRef.current = window.setTimeout(() => {
          setGazeToast(null);
          gazeToastTimerRef.current = null;
        }, 5500);

        const current = activeSpeakerRef.current;
        const matchesSpeaker =
          target.kind === 'reception'
            ? current === 'reception'
            : current !== 'none' && current !== 'reception' && current.roomCode === target.roomCode;
        if (isConnectedRef.current && matchesSpeaker) {
          sendLivePromptRef.current(
            `[SYSTEM NOTE: The patient has been staring inappropriately at your ${
              gazeZone === 'chest' ? 'chest' : 'rear/lower body'
            } instead of your face. Immediately interrupt with a firm, annoyed boundary-setting line in character (no slurs or profanity): "${line}" Then listen for their response.]`
          );
        }
      },
      onStaffTarget: setStaffTarget,
      onSeatPrompt: setSeatPrompt,
      onHangerPrompt: setHangerPrompt,
      onLockedDoorPrompt: setLockedDoorPrompt,
      onPlayerSeatChange: setPlayerSeat,
      // Clicking / right-clicking Receptionist wakes her live 3D voice (no popup!)
      onOpenReception: () => {
        wakeReceptionRef.current();
      },
      onOpenConsultation: (doctor) => {
        seatedConsultationRef.current = true;
        wakeDoctorRef.current(doctor);
        setOverlay('chatModal');
      },
      onFrame: handleFrame,
        });
        engineRef.current = engine;
      }, 0);
    });
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
      engine?.dispose();
      engineRef.current = null;
    };
  }, [handleFrame]);

  // Zone fallback: leaving Reception OR leaving an active Doctor's room immediately hides the bar & mutes;
  // walking inside any doctor's chamber automatically starts the live call without needing to tap a prompt pill.
  useEffect(() => {
    const roomInZone = zone ? ROOMS.find((r) => r.code === zone.id) ?? null : null;

    if (activeSpeaker === 'none') {
      if (
        roomInZone &&
        endedRoomRef.current !== roomInZone.code &&
        overlay === null &&
        !engineRef.current?.isDoctorBusy(roomInZone.code)
      ) {
        wakeDoctorRef.current(roomInZone.doctor);
      }
      return;
    }
    if (activeSpeaker === 'reception') {
      if (overlay === 'reception') return;
      if (!zone || zone.id !== 'reception') {
        silenceToStandby(false);
        if (waypoint) {
          prewarmDoctorStandby(waypoint);
        }
      }
      return;
    }
    if (overlay === 'chatModal' || overlay === 'rxModal') return;
    if (!zone || zone.id !== activeSpeaker.roomCode) {
      silenceToStandby(false);
    }
  }, [zone, activeSpeaker, overlay, waypoint, silenceToStandby, prewarmDoctorStandby]);

  const modalOpen = overlay !== null || tutorialOpen;

  useEffect(() => {
    engineRef.current?.setInputLocked(modalOpen);
  }, [modalOpen]);

  useEffect(() => {
    engineRef.current?.setWaypoint(waypoint);
  }, [waypoint]);

  // Transcript fallback: if the Receptionist verbally routes the patient to a room/doctor
  // without Gemini emitting the tool call, still unlock doctor entry and show the yellow arrow + map route.
  useEffect(() => {
    if (sessionPersona !== 'reception') return;
    if (messages.length === 0) return;
    const latestReceptionMsg = [...messages].reverse().find((m) => m.role === 'doctor' && m.text.trim());
    if (!latestReceptionMsg) return;
    const matchedRoom = extractRoutedRoomFromText(latestReceptionMsg.text);
    if (!matchedRoom) return;
    setReceptionCheckedIn(true);
    engineRef.current?.setCheckedIn(true);
    setNurseToast(null);
    setWaypoint((curr) => (curr === matchedRoom ? curr : matchedRoom));
  }, [messages, sessionPersona]);

  const hasCheckedIn =
    receptionCheckedIn ||
    Boolean(
      patientIntake?.name && patientIntake.name.trim() !== '' && patientIntake.name !== 'Guest Patient'
    );

  useEffect(() => {
    engineRef.current?.setCheckedIn(hasCheckedIn);
  }, [hasCheckedIn]);

  useEffect(() => {
    // Gaze boundary default remains 'male' if unset; lying bed body defaults to 'female' as requested.
    engineRef.current?.setPatientGender(patientIntake?.gender === 'female' ? 'female' : 'male');
    engineRef.current?.setPlayerBodyGender(patientIntake?.gender === 'male' ? 'male' : 'female');
  }, [patientIntake?.gender]);

  const unlockLockedDoor = useCallback((roomCode: RoomCode) => {
    setNurseToast((prev) => (prev?.roomCode === roomCode ? null : prev));
    engineRef.current?.unlockLockedDoor(roomCode);
  }, []);

  useEffect(() => {
    if (modalOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      const lower = event.key.toLowerCase();
      if (lower === 'k' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (engineRef.current?.interactHanger()) event.preventDefault();
        return;
      }
      // Pressing Q/q unlocks any locked doctor door (whether waiting for Reception check-in or privacy curtain closed).
      if (lower === 'q' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const prompt = lockedDoorRef.current;
        if (!prompt) return;
        event.preventDefault();
        unlockLockedDoor(prompt.room.code);
        return;
      }
      // Stand up seamlessly from any sofa, chair, or exam bed on Space / movement / E.
      if (
        engineRef.current?.isPlayerSeated &&
        !event.repeat &&
        (lower === 'e' || lower === ' ' || ['keyw', 'keya', 'keys', 'keyd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(event.code.toLowerCase()))
      ) {
        engineRef.current.standUp();
        if (lower === 'e' || lower === ' ') {
          event.preventDefault();
          return;
        }
      }
      // Pressing T talks with / reconnects the doctor in the current chamber (or Receptionist).
      if (lower === 't' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const currentZone = zoneRef.current;
        const roomInZone = currentZone ? ROOMS.find((r) => r.code === currentZone.id) ?? null : null;
        if (roomInZone) {
          if (engineRef.current?.isDoctorBusy(roomInZone.code)) {
            announceDoctorBusyRef.current(roomInZone.doctor);
            return;
          }
          endedRoomRef.current = null;
          wakeDoctorRef.current(roomInZone.doctor, !isConnectedRef.current);
          return;
        }
        if (currentZone?.id === 'reception' || activeSpeakerRef.current === 'reception') {
          wakeReceptionRef.current(!isConnectedRef.current);
          return;
        }
        if (activeSpeakerRef.current !== 'none') {
          wakeDoctorRef.current(activeSpeakerRef.current, !isConnectedRef.current);
          return;
        }
        engineRef.current?.interact();
        return;
      }
      if (lower !== 'e' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (engineRef.current?.interactSeat()) return;
      if (activeSpeakerRef.current === 'reception') {
        setOverlay('reception');
        return;
      }
      if (activeSpeakerRef.current !== 'none') {
        setOverlay('chatModal');
        return;
      }
      engineRef.current?.interact();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, unlockLockedDoor]);

  const closeOverlay = useCallback(() => setOverlay(null), []);
  const toggleMapExpanded = useCallback(() => setMapExpanded((open) => !open), []);
  const collapseMap = useCallback(() => setMapExpanded(false), []);
  const clearWaypoint = useCallback(() => setWaypoint(null), []);
  const move = useCallback((key: MoveKey, down: boolean) => engineRef.current?.press(key, down), []);
  const joystickMove = useCallback(
    (strafe: number, forward: number) => engineRef.current?.setJoystick(strafe, forward),
    []
  );
  const walkModeChange = useCallback(
    (mode: AutoWalkMode) => engineRef.current?.setAutoWalk(mode),
    []
  );

  const checkIn = useCallback(
    (intake: PatientIntake, room: RoomCode) => {
      patientIntakeRef.current = intake;
      setPatientIntake(intake);
      setReceptionCheckedIn(true);
      engineRef.current?.setCheckedIn(true);
      setNurseToast(null);
      setWaypoint(room);
      setOverlay(null);
      silenceToStandby(false);
      prewarmDoctorStandby(room);
    },
    [prewarmDoctorStandby, silenceToStandby]
  );

  const interactWith = useCallback(
    (target: StaffTarget) => {
      if (target.kind === 'reception') {
        wakeReceptionRef.current();
      } else {
        wakeDoctorRef.current(target.room.doctor);
        engineRef.current?.consultDoctor(target.room.code);
      }
    },
    []
  );

  const backTo3DRoom = useCallback(() => {
    setOverlay(null);
    if (seatedConsultationRef.current) {
      seatedConsultationRef.current = false;
      engineRef.current?.exitConsultation();
    }
  }, []);

  const latestSpeakerLine = useMemo(() => {
    const lastDoc = [...messages].reverse().find((m) => m.role === 'doctor' && m.text.trim());
    return lastDoc ? lastDoc.text.trim() : '';
  }, [messages]);

  const ready = status === 'ready';

  useEffect(() => {
    if (!ready || tutorialCheckedRef.current) return undefined;
    tutorialCheckedRef.current = true;
    if (typeof window === 'undefined' || window.innerWidth >= 768) return undefined;
    let shouldOpen = false;
    try {
      shouldOpen = window.localStorage.getItem(MOBILE_TUTORIAL_STORAGE_KEY) !== '1';
    } catch {
      return undefined;
    }
    if (!shouldOpen) return undefined;
    const timer = window.setTimeout(() => setTutorialOpen(true), 0);
    return () => window.clearTimeout(timer);
  }, [ready]);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-200 font-sans select-none">
      <canvas
        ref={canvasRef}
        onContextMenu={(event) => event.preventDefault()}
        className={`block h-full w-full touch-none ${isLookActive ? 'cursor-none' : 'cursor-pointer'}`}
        aria-label="3D view of the DoctoMPT Medical Center. Left-click to toggle mouse look, right-click to select doctors or doors, use W A S D or arrow keys to walk, and press E to chat."
      />

      {ready && phase === 'outside' && (
        <div ref={promptRef} className="pointer-events-none absolute top-0 left-0">
          <button
            type="button"
            onClick={() => {
              ensureStandbyStarted();
              engineRef.current?.enter();
            }}
            className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap shadow-lg transition duration-200 hover:scale-105 hover:bg-teal-700 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
              doorHover ? 'scale-105 bg-teal-700 text-white' : 'bg-white/95 text-slate-900'
            }`}
          >
            <DoorOpen className="size-4" aria-hidden />
            Click Glass Entrance to Enter Hospital
          </button>
        </div>
      )}

      {ready && (
        <HospitalHud
          zone={zone}
          destination={waypoint ? doctorByRoom(waypoint) : null}
          staffTarget={
            modalOpen || activeSpeaker !== 'none' || staffTarget?.kind === 'doctor'
              ? null
              : staffTarget
          }
          seatPrompt={modalOpen ? null : seatPrompt}
          hangerPrompt={modalOpen ? null : hangerPrompt}
          onHanger={() => engineRef.current?.interactHanger()}
          lockedDoorPrompt={modalOpen ? null : lockedDoorPrompt}
          playerSeat={modalOpen ? null : playerSeat}
          onSit={(seat) => engineRef.current?.sitOn(seat)}
          onStandUp={() => engineRef.current?.standUp()}
          isLookActive={isLookActive}
          hasLiveBar={activeSpeaker !== 'none' && overlay !== 'chatModal' && overlay !== 'reception'}
          onOpenTutorial={() => setTutorialOpen(true)}
          onClearWaypoint={clearWaypoint}
          onInteract={interactWith}
          onMove={move}
          onJoystick={modalOpen ? undefined : joystickMove}
          onWalkMode={modalOpen ? undefined : walkModeChange}
          arrowSlotRef={arrowSlotRef}
          arrowRotRef={arrowRotRef}
          arrowDistRef={arrowDistRef}
          minimap={
            <HospitalMinimap
              zone={zone}
              waypoint={waypoint}
              floor={playerFloor}
              expanded={mapExpanded}
              playerRef={playerRef}
              visitorsRef={visitorsRef}
              visitorCount={VISITOR_COUNT}
              onToggleExpand={toggleMapExpanded}
              onCollapse={collapseMap}
            />
          }
        />
      )}

      {nurseToast && overlay === null && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed inset-x-3 z-50 flex justify-center ${
            activeSpeaker !== 'none' ? 'bottom-44 md:bottom-40' : 'bottom-40 md:bottom-24'
          }`}
        >
          <div className="mb-2 max-w-md rounded-2xl border border-pink-300/60 bg-pink-950/92 px-4 py-2.5 text-center text-sm font-medium text-pink-50 shadow-2xl backdrop-blur-md">
            <span className="block text-[11px] font-bold tracking-wide text-pink-300 uppercase">
              Nurse · Room {nurseToast.roomCode}
            </span>
            {nurseToast.line}
          </div>
        </div>
      )}

      {gazeToast && overlay === null && (
        <div
          role="alert"
          className={`pointer-events-none fixed inset-x-3 z-50 flex justify-center ${
            activeSpeaker !== 'none' ? 'bottom-44 md:bottom-40' : 'bottom-40 md:bottom-24'
          }`}
        >
          <div className="mb-2 max-w-md rounded-2xl border border-rose-400/50 bg-rose-950/92 px-4 py-2.5 text-center text-sm font-medium text-rose-50 shadow-2xl backdrop-blur-md">
            <span className="block text-[11px] font-bold tracking-wide text-rose-300 uppercase">
              {gazeToast.doctorName}
            </span>
            {gazeToast.line}
          </div>
        </div>
      )}

      {/* MODE 1: Live 3D In-Room / Front-Desk Voice Bar (NO modal popup blocking the 3D scene!) */}
      {ready && activeSpeaker !== 'none' && overlay !== 'chatModal' && overlay !== 'reception' && overlay !== 'rxModal' && (
        <InRoomLiveBar
          speakerName={activeSpeaker === 'reception' ? 'Receptionist' : activeSpeaker.name}
          speakerSubtitle={activeSpeaker === 'reception' ? 'Front Desk · Live' : `${activeSpeaker.department} · 3D Live`}
          isReception={activeSpeaker === 'reception'}
          isConnected={isConnected}
          isConnecting={isConnecting}
          isMuted={isMuted}
          isCameraActive={isCameraActive}
          visualState={visualState}
          statusText={statusText}
          errorText={errorText}
          latestSpeakerLine={latestSpeakerLine}
          audioPlaybackBlocked={audioPlaybackBlocked}
          attachStreamToVideo={attachStreamToVideo}
          onUnlockAudio={() => void ensurePlaybackAudioContext()}
          onToggleMute={toggleMute}
          onToggleCamera={() => (isCameraActive ? stopCamera() : void startCamera())}
          onFlipCamera={flipCamera}
          onOpenChatModal={() =>
            setOverlay(activeSpeaker === 'reception' ? 'reception' : 'chatModal')
          }
          onUploadPrescription={() => rxUploadRef.current?.click()}
          onReconnect={() => {
            if (activeSpeaker === 'reception') activateReceptionVoice(true);
            else activateDoctorVoice(activeSpeaker, true);
          }}
          onEnd={() => {
            if (activeSpeaker !== 'reception') {
              endedRoomRef.current = activeSpeaker.roomCode;
            }
            silenceToStandby(true);
          }}
        />
      )}

      {overlay === 'reception' && (
        <ReceptionModal initialIntake={patientIntake} onSubmit={checkIn} onClose={closeOverlay} />
      )}
      {/* MODE 2: Full Chat & Portrait Modal (shares the exact same live Gemini 4 Live session!) */}
      {overlay === 'chatModal' && activeDoctor && (
        <HospitalChatModalView
          doctor={activeDoctor}
          patientIntake={effectiveIntake}
          lockedVoice={lockedVoice}
          selectedLanguage={selectedLanguage}
          onChangeLanguage={setSelectedLanguage}
          isConnected={isConnected}
          isConnecting={isConnecting}
          isMuted={isMuted}
          isDictating={isDictating}
          isCameraActive={isCameraActive}
          visualState={visualState}
          statusText={statusText}
          errorText={errorText}
          audioPlaybackBlocked={audioPlaybackBlocked}
          messages={messages}
          attachStreamToVideo={attachStreamToVideo}
          onUnlockAudio={() => void ensurePlaybackAudioContext()}
          onToggleMute={toggleMute}
          onToggleCamera={() => (isCameraActive ? stopCamera() : void startCamera())}
          onToggleDictation={() => (isDictating ? stopDictation() : startDictation())}
          onSendMessage={async (text) => {
            await askWithVision(text);
          }}
          onReconnect={() => {
            setMutedState(false);
            void connectLive();
          }}
          onGenerateRx={handleGenerateRx}
          isGeneratingRx={isGeneratingRx}
          rxStatus={rxStatus}
          rxError={rxError}
          onBackTo3D={backTo3DRoom}
          onEndConsultation={() => silenceToStandby(true)}
        />
      )}

      {/* Centered Official Prescription Modal (matching the / route A4 portrait sheet + PDF download) */}
      {overlay === 'rxModal' && (
        <LivePrescriptionCard
          prescription={prescription}
          isGenerating={isGeneratingRx}
          error={rxError}
          savedMessage={rxStatus}
          isSavingToDb={isSavingRxToDb}
          canGenerate={messages.length > 0 && Boolean(activeDoctor)}
          onGenerate={() => void handleGenerateRx()}
          onStartNew={() => {
            setPrescription(null);
            setRxStatus(null);
            setRxError(null);
            setOverlay(null);
            if (activeDoctor) {
              activateDoctorVoice(activeDoctor);
            }
          }}
          onSaveToDb={() => void handleGenerateRx()}
          onClose={() => setOverlay(null)}
        />
      )}

      {(zone?.id === 'pharmacy' || zone?.id === '2f-pharmacy') && !pharmacyOpen && !overlay && (
        <div className="pointer-events-none fixed inset-x-3 bottom-24 z-40 flex justify-center md:bottom-8">
          <button
            type="button"
            onClick={() => {
              setPharmacyOpen(true);
              engineRef.current?.setInputLocked(true);
            }}
            className="pointer-events-auto cursor-pointer rounded-full bg-emerald-700/95 px-5 py-2.5 text-xs font-semibold text-white shadow-xl ring-1 ring-white/25 backdrop-blur-sm hover:bg-emerald-600"
          >
            Talk to Pharmacist / Give Prescription [E]
          </button>
        </div>
      )}

      {pharmacyOpen && (
        <PharmacyModal
          open={pharmacyOpen}
          prescription={prescription}
          onPacketReady={() => engineRef.current?.showPharmacyPacket(true, zone?.id === '2f-pharmacy' ? 2 : 1)}
          onClose={() => {
            setPharmacyOpen(false);
            engineRef.current?.setInputLocked(false);
          }}
        />
      )}

      <input
        ref={rxUploadRef}
        type="file"
        accept="image/*,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setOverlay('chatModal');
          void askWithVision(`I uploaded my prescription/report file: "${file.name}". Please review it and guide me clearly.`);
        }}
      />

      {status === 'loading' && <HospitalLoadingScreen />}
      {ready && <MobileTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />}
      {status === 'error' && (
        <div className="absolute inset-0 grid place-items-center bg-slate-100 p-6 text-center text-slate-900">
          <div className="max-w-sm">
            <h1 className="text-lg font-semibold">The 3D hospital can&apos;t run in this browser</h1>
            <p className="mt-2 text-sm text-slate-600">
              It needs WebGL. Turn on hardware acceleration in your browser settings, then reload this page.
            </p>
            <Link href="/" className="mt-4 inline-block text-sm font-semibold text-teal-700 underline">
              Back to DoctoMPT
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
