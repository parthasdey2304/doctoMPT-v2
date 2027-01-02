'use client';

import { DoorOpen } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';
import type { RoomCode } from './doctors-config';
import { isTyping, type AutoWalkMode, type MoveKey } from './FirstPersonControls';
import { pickGazeCalloutLine, pickTouchCalloutLine, type GazeTarget, type GazeZone } from './gaze-callout';
import { createHospitalEngine, type HospitalEngine, type HospitalFrame, type HospitalPhase, type LockedDoorPrompt } from './HospitalEngine';
import { HospitalHud } from './HospitalHud';
import { HospitalLoadingScreen } from './HospitalLoadingScreen';
import { HospitalMinimap, clampToRadar } from './HospitalMinimap';
import { computeNavGuidance } from './FloorGuidePath';
import { RECEPTION, ROOMS, type SeatSpot, type TriggerZone, type Vec2 } from './hospital-layout';
import { InRoomLiveBar } from './InRoomLiveBar';
import { MobileTutorial, MOBILE_TUTORIAL_STORAGE_KEY } from './MobileTutorial';
import type { StaffTarget } from './StaffCast';
import { canOfferBanter, extractRoutedRoomFromText, pharmacyGreeting } from './hospital-dialogue';
import { doctorByRoom } from './triage';
import { useHospitalClinicalSession, type PatientIntake } from './useHospitalClinicalSession';
import { VISITOR_COUNT } from './VisitorCrowd';
import { UrologySpecimenDialog } from './UrologySpecimenDialog';

type HospitalOverlay = 'reception' | 'chatModal' | 'rxModal' | 'specimen';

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
const LiveOcrModal = dynamic(
  () => import('@/components/LiveOcrModal').then((m) => m.LiveOcrModal),
  { ssr: false }
);
const PharmacyModal = dynamic(
  () => import('./PharmacyModal').then((m) => m.PharmacyModal),
  { ssr: false }
);

function placeMarker(marker: SVGGElement | null, { x, z }: Vec2, yaw: number): void {
  marker?.setAttribute(
    'transform',
    `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${((-yaw * 180) / Math.PI).toFixed(1)})`
  );
}

function syncPlayer(engine: HospitalEngine, intake: PatientIntake | null) {
  const ageText = intake?.age?.trim();
  const age = Number(ageText);
  // The default guest avatar is an adult. Respect any age supplied at intake.
  engine.setAdultPlayer(!ageText || (Number.isInteger(age) && age >= 18 && age <= 130));
  if (!intake?.gender) return;
  engine.setPatientGender(intake.gender === 'female' ? 'female' : 'male');
  engine.setPlayerBodyGender(intake.gender === 'male' ? 'male' : 'female');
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

  const standbyStartedRef = useRef(false);
  const overlayRef = useRef<HospitalOverlay | null>(null);
  const seatedConsultationRef = useRef(false);
  const isConnectedRef = useRef(false);
  const waypointRef = useRef<RoomCode | null>(null);
  const zoneRef = useRef<TriggerZone | null>(null);
  const playerFloorRef = useRef<0 | 1 | 2>(0);
  const phaseRef = useRef<HospitalPhase>('outside');
  const lastMinimapMsRef = useRef(0);
  const lastPlayerDrawRef = useRef({ x: NaN, z: NaN, yaw: NaN });
  const endedRoomRef = useRef<RoomCode | null>(null);
  const lastRoutedTextRef = useRef<string | null>(null);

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
  const [collectionPrompt, setCollectionPrompt] = useState(false);
  const [playerSeat, setPlayerSeat] = useState<SeatSpot | null>(null);
  const [overlay, setOverlay] = useState<HospitalOverlay | null>(null);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [pharmacyOpen, setPharmacyOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const tutorialCheckedRef = useRef(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [waypoint, setWaypoint] = useState<RoomCode | null>(null);
  const [receptionCheckedIn, setReceptionCheckedIn] = useState(false);
  const [gazeToast, setGazeToast] = useState<{ doctorName: string; line: string } | null>(null);
  const [urologyReassurance, setUrologyReassurance] = useState('');
  const [nurseToast, setNurseToast] = useState<{ roomCode: RoomCode; line: string } | null>(null);
  const gazeToastTimerRef = useRef<number | null>(null);
  const nurseToastTimerRef = useRef<number | null>(null);
  const lockedDoorRef = useRef<LockedDoorPrompt | null>(null);
  const sendLivePromptRef = useRef<(prompt: string) => void>(() => {});

  const session = useHospitalClinicalSession({
    onCheckedIn: (_intake, roomCode) => {
      setReceptionCheckedIn(true);
      engineRef.current?.setCheckedIn(true);
      setNurseToast(null);
      setWaypoint(roomCode);
    },
    onCloseChatModal: () => {
      if (overlayRef.current === 'chatModal') setOverlay(null);
    },
    onOpenRxModal: () => setOverlay('rxModal'),
    onExitSeat: () => {
      if (seatedConsultationRef.current) {
        seatedConsultationRef.current = false;
        engineRef.current?.exitConsultation();
      }
    },
  });

  const { live, activeSpeaker, activeSpeakerRef, activeDoctor, patientIntakeRef } = session;
  const playfulPharmacy = zone?.id === 'pharmacy' && canOfferBanter(session.effectiveIntake);
  const pharmacyGreetedRef = useRef<string | null>(null);

  useEffect(() => {
    if (zone?.id !== 'pharmacy' && zone?.id !== '2f-pharmacy') {
      pharmacyGreetedRef.current = null;
      return;
    }
    if (pharmacyGreetedRef.current !== zone.id) {
      pharmacyGreetedRef.current = zone.id;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(pharmacyGreeting(playfulPharmacy));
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
  }, [zone?.id, pharmacyOpen, overlay, playfulPharmacy]);

  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);
  useEffect(() => {
    isConnectedRef.current = live.isConnected;
  }, [live.isConnected]);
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
    sendLivePromptRef.current = live.sendLivePrompt;
  }, [live.sendLivePrompt]);

  const announceNurseLine = useCallback((roomCode: RoomCode, line: string) => {
    setNurseToast({ roomCode, line });
    if (nurseToastTimerRef.current !== null) window.clearTimeout(nurseToastTimerRef.current);
    nurseToastTimerRef.current = window.setTimeout(() => {
      setNurseToast(null);
      nurseToastTimerRef.current = null;
    }, 5200);
  }, []);

  const announceDoctorBusy = useCallback(
    (doctor: (typeof ROOMS)[number]['doctor']) => {
      const line = `The doctor is seeing another patient right now — please wait outside until they're finished.`;
      engineRef.current?.nurseSpeak(doctor.roomCode, 4.5);
      announceNurseLine(doctor.roomCode, line);
    },
    [announceNurseLine]
  );

  const announceCheckInBlocked = useCallback(
    (doctor: (typeof ROOMS)[number]['doctor']) => {
      announceNurseLine(
        doctor.roomCode,
        'Please register your name and gender at Reception first before entering.'
      );
    },
    [announceNurseLine]
  );

  const announceDoctorBusyRef = useRef(announceDoctorBusy);
  const announceCheckInBlockedRef = useRef(announceCheckInBlocked);
  const announceNurseLineRef = useRef(announceNurseLine);
  useEffect(() => {
    announceDoctorBusyRef.current = announceDoctorBusy;
    announceCheckInBlockedRef.current = announceCheckInBlocked;
    announceNurseLineRef.current = announceNurseLine;
  }, [announceDoctorBusy, announceCheckInBlocked, announceNurseLine]);

  const ensureStandbyStarted = useCallback(() => {
    if (standbyStartedRef.current) return;
    standbyStartedRef.current = true;
    session.connectedPersonaRef.current = 'reception';
    live.setMutedState(true);
    void live.connectLive();
  }, [live, session.connectedPersonaRef]);

  useEffect(() => {
    const startNow = () => {
      void live.prefetchLiveToken();
      ensureStandbyStarted();
    };
    const onFirstAction = () => {
      window.removeEventListener('pointerdown', onFirstAction);
      window.removeEventListener('keydown', onFirstAction);
      startNow();
    };
    window.addEventListener('pointerdown', onFirstAction, { passive: true, once: true });
    window.addEventListener('keydown', onFirstAction, { passive: true, once: true });
    const timerId = window.setTimeout(startNow, 5500);
    return () => {
      window.removeEventListener('pointerdown', onFirstAction);
      window.removeEventListener('keydown', onFirstAction);
      window.clearTimeout(timerId);
    };
  }, [ensureStandbyStarted, live]);

  // Drive 3D mouth lip-sync on Receptionist or Doctor
  useEffect(() => {
    if (activeSpeaker === 'none') return undefined;
    let rafId = 0;
    const zero = { open: 0, round: 0, energy: 0 };
    const pump = () => {
      const pose = live.getMouthPose();
      if (activeSpeaker === 'reception') engineRef.current?.setReceptionistMouthPose(pose);
      else engineRef.current?.setDoctorMouthPose(activeSpeaker.roomCode, pose);
      rafId = window.requestAnimationFrame(pump);
    };
    rafId = window.requestAnimationFrame(pump);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (activeSpeaker === 'reception') engineRef.current?.setReceptionistMouthPose(zero);
      else engineRef.current?.setDoctorMouthPose(activeSpeaker.roomCode, zero);
    };
  }, [activeSpeaker, live]);

  const wakeReceptionRef = useRef(session.activateReceptionVoice);
  const wakeDoctorRef = useRef(session.activateDoctorVoice);
  const silenceRef = useRef(session.silenceToStandby);
  const prewarmRef = useRef(session.prewarmDoctorStandby);
  useEffect(() => {
    wakeReceptionRef.current = session.activateReceptionVoice;
    wakeDoctorRef.current = session.activateDoctorVoice;
    silenceRef.current = session.silenceToStandby;
    prewarmRef.current = session.prewarmDoctorStandby;
  }, [session]);

  const handleFrame = useCallback((frame: HospitalFrame) => {
    const { player, floor, floorY, yaw, visitors, doorAnchor } = frame;
    if (floor !== playerFloorRef.current) {
      playerFloorRef.current = floor;
      setPlayerFloor(floor);
    }
    const prevDraw = lastPlayerDrawRef.current;
    if (
      !(
        Math.abs(player.x - prevDraw.x) < 0.025 &&
        Math.abs(player.z - prevDraw.z) < 0.025 &&
        Math.abs(yaw - prevDraw.yaw) < 0.012
      )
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

    if (phaseRef.current === 'outside' && promptRef.current) {
      promptRef.current.style.visibility = doorAnchor ? 'visible' : 'hidden';
      if (doorAnchor) {
        promptRef.current.style.transform = `translate(${doorAnchor.x.toFixed(1)}px, ${doorAnchor.y.toFixed(1)}px) translate(-50%, -50%)`;
      }
    }

    const currentSpeaker = activeSpeakerRef.current;
    if (currentSpeaker === 'reception' && overlayRef.current !== 'reception') {
      const dist = Math.hypot(player.x - RECEPTION.receptionist.x, player.z - RECEPTION.receptionist.z);
      if (floorY > 1.8 || dist > 4.6) {
        silenceRef.current(false);
        if (waypointRef.current) prewarmRef.current(waypointRef.current);
      }
    } else if (
      currentSpeaker !== 'none' &&
      currentSpeaker !== 'reception' &&
      overlayRef.current !== 'chatModal' &&
      overlayRef.current !== 'rxModal'
    ) {
      const room = ROOMS.find((r) => r.code === currentSpeaker.roomCode);
      if (
        room &&
        (Math.abs(floorY - room.floorY) > 1.8 ||
          player.x < room.bounds.minX - 0.15 ||
          player.x > room.bounds.maxX + 0.15 ||
          player.z < room.bounds.minZ - 0.15 ||
          player.z > room.bounds.maxZ + 0.15)
      ) {
        endedRoomRef.current = null;
        silenceRef.current(false);
      }
    }
  }, [activeSpeakerRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let disposed = false;
    let timerId: number | null = null;
    let engine: HospitalEngine | null = null;
    const rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (disposed) return;
        engine = createHospitalEngine(canvas, {
          onResumeCheckIn: () => setReceptionCheckedIn(true),
          onReady: () => setStatus('ready'),
          onError: () => setStatus('error'),
          onPhase: setPhase,
          onZone: setZone,
          onDoorHover: setDoorHover,
          onLookModeChange: setIsLookActive,
          onArrive: () => wakeReceptionRef.current(),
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
          onCheckInBlocked: (doctor) => announceCheckInBlockedRef.current(doctor),
          onLeaveRoom: (roomCode) => {
            if (endedRoomRef.current === roomCode) endedRoomRef.current = null;
            setGazeToast(null);
            setNurseToast((prev) => (prev?.roomCode === roomCode ? null : prev));
            engineRef.current?.nurseStopSpeaking(roomCode);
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
            if (gazeToastTimerRef.current !== null) window.clearTimeout(gazeToastTimerRef.current);
            gazeToastTimerRef.current = window.setTimeout(() => setGazeToast(null), 5500);
          },
          onStaffTarget: setStaffTarget,
          onSeatPrompt: setSeatPrompt,
          onHangerPrompt: setHangerPrompt,
          onLockedDoorPrompt: setLockedDoorPrompt,
          onPlayerSeatChange: (seat) => {
            setPlayerSeat(seat);
            setUrologyReassurance('');
          },
          onCollectionPrompt: setCollectionPrompt,
          onUrologyReassurance: () => {
            const line = "You're getting an erection. That can happen during an exam, and it's okay.";
            setUrologyReassurance(line);
            if ('speechSynthesis' in window) {
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(line));
            }
          },
          onOpenReception: () => wakeReceptionRef.current(),
          onOpenConsultation: (doctor) => {
            seatedConsultationRef.current = true;
            setWaypoint((curr) => (curr === doctor.roomCode ? null : curr));
            wakeDoctorRef.current(doctor);
            setOverlay('chatModal');
          },
          onFrame: handleFrame,
        });
        engineRef.current = engine;
        // Fast Refresh can replace the engine while status is already "ready".
        if (engine) syncPlayer(engine, patientIntakeRef.current);
      }, 0);
    });
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
      engine?.dispose();
      engineRef.current = null;
    };
  }, [activeSpeakerRef, handleFrame, patientIntakeRef]);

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
      if (overlay !== 'reception' && (!zone || zone.id !== 'reception')) {
        session.silenceToStandby(false);
        if (waypoint) session.prewarmDoctorStandby(waypoint);
      }
      return;
    }
    if (overlay === 'chatModal' || overlay === 'rxModal') return;
    if (!zone || zone.id !== activeSpeaker.roomCode) {
      session.silenceToStandby(false);
    }
  }, [zone, activeSpeaker, overlay, waypoint, session]);

  const modalOpen = overlay !== null || tutorialOpen || ocrModalOpen;
  const inUrologySeat = playerSeat?.roomCode === '302';

  useEffect(() => {
    engineRef.current?.setInputLocked(modalOpen);
  }, [modalOpen]);
  useEffect(() => {
    engineRef.current?.setWaypoint(waypoint);
  }, [waypoint]);

  useEffect(() => {
    if (waypoint && zone?.id === waypoint) {
      setWaypoint(null);
    }
  }, [zone, waypoint]);

  useEffect(() => {
    if (session.sessionPersona !== 'reception' || live.messages.length === 0) return;
    const latest = [...live.messages].reverse().find((m) => m.role === 'doctor' && m.text.trim());
    if (!latest) return;
    if (lastRoutedTextRef.current === latest.text) return;
    const matched = extractRoutedRoomFromText(latest.text);
    if (!matched) return;
    lastRoutedTextRef.current = latest.text;
    setReceptionCheckedIn(true);
    engineRef.current?.setCheckedIn(true);
    setNurseToast(null);
    setWaypoint((curr) => (curr === matched ? curr : matched));
  }, [live.messages, session.sessionPersona]);

  const hasCheckedIn =
    receptionCheckedIn ||
    Boolean(
      session.patientIntake?.name &&
        session.patientIntake.name.trim() !== '' &&
        session.patientIntake.name !== 'Guest Patient'
    );

  useEffect(() => {
    engineRef.current?.setCheckedIn(hasCheckedIn);
  }, [hasCheckedIn]);

  useEffect(() => {
    if (engineRef.current) syncPlayer(engineRef.current, session.patientIntake);
  }, [session.patientIntake]);

  useEffect(() => {
    if (modalOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      const lower = event.key.toLowerCase();
      if (lower === 'k' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (engineRef.current?.interactHanger()) event.preventDefault();
        return;
      }
      if (lower === 'q' && !event.repeat && lockedDoorRef.current) {
        event.preventDefault();
        setNurseToast((prev) =>
          prev?.roomCode === lockedDoorRef.current?.room.code ? null : prev
        );
        engineRef.current?.unlockLockedDoor(lockedDoorRef.current.room.code);
        return;
      }
      if (lower !== 'e' || event.repeat) return;
      event.preventDefault();
      if (engineRef.current?.interactSeat()) return;
      if (activeSpeakerRef.current === 'reception') setOverlay('reception');
      else if (activeSpeakerRef.current !== 'none') setOverlay('chatModal');
      else engineRef.current?.interact();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSpeakerRef, modalOpen]);

  const checkIn = useCallback(
    (intake: PatientIntake, room: RoomCode) => {
      session.patientIntakeRef.current = intake;
      session.setPatientIntake(intake);
      setReceptionCheckedIn(true);
      engineRef.current?.setCheckedIn(true);
      setNurseToast(null);
      setWaypoint(room);
      setOverlay(null);
      session.silenceToStandby(false);
      session.prewarmDoctorStandby(room);
    },
    [session]
  );

  const latestSpeakerLine = useMemo(() => {
    if ((activeDoctor?.roomCode === '302' || activeDoctor?.roomCode === '103') && urologyReassurance) return urologyReassurance;
    const lastDoc = [...live.messages].reverse().find((m) => m.role === 'doctor' && m.text.trim());
    return lastDoc ? lastDoc.text.trim() : '';
  }, [activeDoctor?.roomCode, live.messages, urologyReassurance]);

  useEffect(() => {
    if (!urologyReassurance) return;
    const timer = window.setTimeout(() => setUrologyReassurance(''), 6500);
    return () => window.clearTimeout(timer);
  }, [urologyReassurance]);

  const ready = status === 'ready';
  useEffect(() => {
    if (!ready || tutorialCheckedRef.current) return undefined;
    tutorialCheckedRef.current = true;
    if (typeof window === 'undefined' || window.innerWidth >= 768) return undefined;
    try {
      if (window.localStorage.getItem(MOBILE_TUTORIAL_STORAGE_KEY) !== '1') {
        window.setTimeout(() => setTutorialOpen(true), 0);
      }
    } catch {}
  }, [ready]);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-200 font-sans select-none">
      <canvas
        ref={canvasRef}
        onContextMenu={(event) => event.preventDefault()}
        className={`block h-full w-full touch-none ${isLookActive ? 'cursor-none' : 'cursor-pointer'}`}
        aria-label="3D view of the DoctoMPT Medical Center."
      />

      {ready && (
        <div className="pointer-events-auto fixed top-16 right-3 z-30 lg:right-5">
          <AuthSessionBar compact />
        </div>
      )}

      {ready && phase === 'outside' && (
        <div ref={promptRef} className="pointer-events-none absolute top-0 left-0">
          <button
            type="button"
            onClick={() => {
              ensureStandbyStarted();
              engineRef.current?.enter();
            }}
            className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap shadow-lg ${
              doorHover ? 'scale-105 bg-teal-700 text-white' : 'bg-white/95 text-slate-900'
            }`}
          >
            <DoorOpen className="size-4" aria-hidden />
            Click Glass Entrance to Enter Hospital
          </button>
        </div>
      )}

      {ready && collectionPrompt && !modalOpen && inUrologySeat && (
        <div role="group" aria-label="Collection status"
          className="pointer-events-auto absolute bottom-36 right-3 z-30 grid gap-2 rounded-2xl bg-slate-950/90 p-3 text-sm text-white shadow-lg lg:bottom-32 lg:right-5"
          onPointerDown={event => event.stopPropagation()}>
          <span className="text-center font-medium">Is it done?</span>
          <button type="button" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold hover:bg-teal-600"
            onClick={() => engineRef.current?.answerCollection(true)}>It&rsquo;s Done</button>
          <button type="button" className="rounded-xl bg-slate-700 px-4 py-2 font-semibold hover:bg-slate-600"
            onClick={() => engineRef.current?.answerCollection(false)}>It&rsquo;s Not Done<span className="block text-xs text-slate-200">Request oral assistance</span></button>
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
          onClearWaypoint={() => setWaypoint(null)}
          onInteract={(target) => {
            if (target.kind === 'reception') session.activateReceptionVoice();
            else {
              session.activateDoctorVoice(target.room.doctor);
              engineRef.current?.consultDoctor(target.room.code);
            }
          }}
          onMove={(k: MoveKey, d: boolean) => engineRef.current?.press(k, d)}
          onJoystick={modalOpen ? undefined : (s, f) => engineRef.current?.setJoystick(s, f)}
          onWalkMode={modalOpen ? undefined : (m: AutoWalkMode) => engineRef.current?.setAutoWalk(m)}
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
              onToggleExpand={() => setMapExpanded((o) => !o)}
              onCollapse={() => setMapExpanded(false)}
            />
          }
        />
      )}

      {nurseToast && overlay === null && (
        <div role="status" className="pointer-events-none fixed inset-x-3 bottom-40 z-50 flex justify-center">
          <div className="max-w-md rounded-2xl border border-pink-300/60 bg-pink-950/92 px-4 py-2.5 text-center text-sm font-medium text-pink-50 shadow-2xl">
            <span className="block text-[11px] font-bold uppercase text-pink-300">
              Nurse · Room {nurseToast.roomCode}
            </span>
            {nurseToast.line}
          </div>
        </div>
      )}

      {gazeToast && overlay === null && (
        <div role="alert" className="pointer-events-none fixed inset-x-3 bottom-40 z-50 flex justify-center">
          <div className="max-w-md rounded-2xl border border-rose-400/50 bg-rose-950/92 px-4 py-2.5 text-center text-sm font-medium text-rose-50 shadow-2xl">
            <span className="block text-[11px] font-bold uppercase text-rose-300">
              {gazeToast.doctorName}
            </span>
            {gazeToast.line}
          </div>
        </div>
      )}

      {overlay === 'specimen' && <UrologySpecimenDialog onClose={() => setOverlay('chatModal')} />}

      {ready && activeSpeaker !== 'none' && overlay === null && (
          <InRoomLiveBar
            speakerName={activeSpeaker === 'reception' ? 'Receptionist' : activeSpeaker.name}
            speakerSubtitle={
              activeSpeaker === 'reception'
                ? 'Front Desk · Live'
                : `${activeSpeaker.department} · 3D Live`
            }
            isReception={activeSpeaker === 'reception'}
            isConnected={live.isConnected}
            isConnecting={live.isConnecting}
            isMuted={live.isMuted}
            isCameraActive={live.isCameraActive}
            visualState={live.visualState}
            statusText={live.statusText}
            errorText={live.errorText}
            latestSpeakerLine={latestSpeakerLine}
            audioPlaybackBlocked={live.audioPlaybackBlocked}
            attachStreamToVideo={live.attachStreamToVideo}
            onUnlockAudio={() => void live.ensurePlaybackAudioContext()}
            onToggleMute={live.toggleMute}
            onToggleCamera={() =>
              live.isCameraActive ? live.stopCamera() : void live.startCamera()
            }
            onFlipCamera={live.flipCamera}
            onOpenChatModal={() =>
              setOverlay(activeSpeaker === 'reception' ? 'reception' : 'chatModal')
            }
            onUploadPrescription={() => setOcrModalOpen(true)}
            onReconnect={() => {
              if (activeSpeaker === 'reception') session.activateReceptionVoice(true);
              else session.activateDoctorVoice(activeSpeaker, true);
            }}
            onEnd={() => {
              if (activeSpeaker !== 'reception') {
                endedRoomRef.current = activeSpeaker.roomCode;
                setWaypoint((curr) => (curr === activeSpeaker.roomCode ? null : curr));
              }
              session.silenceToStandby(true);
            }}
          />
        )}

      {overlay === 'reception' && (
        <ReceptionModal
          initialIntake={session.patientIntake}
          onSubmit={checkIn}
          onClose={() => setOverlay(null)}
        />
      )}

      {overlay === 'chatModal' && activeDoctor && (
        <HospitalChatModalView
          doctor={activeDoctor}
          patientIntake={session.effectiveIntake}
          lockedVoice={session.lockedVoice}
          selectedLanguage={session.selectedLanguage}
          onChangeLanguage={session.setSelectedLanguage}
          isConnected={live.isConnected}
          isConnecting={live.isConnecting}
          isMuted={live.isMuted}
          isDictating={live.isDictating}
          isCameraActive={live.isCameraActive}
          visualState={live.visualState}
          statusText={live.statusText}
          errorText={live.errorText}
          audioPlaybackBlocked={live.audioPlaybackBlocked}
          messages={live.messages}
          triageTier={session.triageTier}
          safetyAlerts={session.safetyAlerts}
          citations={session.citations}
          pendingDraftConfirmation={live.pendingDraftConfirmation}
          attachStreamToVideo={live.attachStreamToVideo}
          onUnlockAudio={() => void live.ensurePlaybackAudioContext()}
          onToggleMute={live.toggleMute}
          onToggleCamera={() =>
            live.isCameraActive ? live.stopCamera() : void live.startCamera()
          }
          onToggleDictation={() => (live.isDictating ? live.stopDictation() : live.startDictation())}
          onSendMessage={async (text) => {
            await live.askWithVision(text);
          }}
          onReconnect={() => {
            live.setMutedState(false);
            void live.connectLive();
          }}
          onRequestDraftConfirmation={() =>
            live.requestDraftConfirmation(
              `Prepare draft clinical summary for ${activeDoctor.department}`
            )
          }
          onConfirmDraftGeneration={live.confirmDraftGeneration}
          onDismissDraftConfirmation={live.dismissDraftConfirmation}
          onOpenOcrModal={() => setOcrModalOpen(true)}
          onOpenSpecimen={inUrologySeat && activeDoctor.roomCode === '302' ? () => {
            live.stopDictation();
            live.stopCamera();
            live.setMutedState(true);
            live.silencePlayback();
            setOverlay('specimen');
          } : undefined}
          isGeneratingRx={session.isGeneratingRx}
          rxStatus={session.rxStatus}
          rxError={session.rxError}
          onBackTo3D={() => {
            setOverlay(null);
            if (seatedConsultationRef.current) {
              seatedConsultationRef.current = false;
              engineRef.current?.exitConsultation();
            }
          }}
          onEndConsultation={() => session.silenceToStandby(true)}
        />
      )}

      {ocrModalOpen && (
        <LiveOcrModal
          encounterId={session.encounterId}
          patientId={session.patientContext.patientId}
          onOcrConfirmed={(res) => {
            setOcrModalOpen(false);
            session.handleOcrConfirmed(res);
          }}
          onClose={() => setOcrModalOpen(false)}
        />
      )}

      {overlay === 'rxModal' && (
        <LivePrescriptionCard
          prescription={session.prescription}
          isGenerating={session.isGeneratingRx}
          error={session.rxError}
          savedMessage={session.rxStatus}
          isSavingToDb={session.isSavingRxToDb}
          canGenerate={live.messages.length > 0 && Boolean(activeDoctor)}
          onGenerate={() => void session.handleGenerateRx()}
          onStartNew={() => {
            session.setPrescription(null);
            setOverlay(null);
            if (activeDoctor) session.activateDoctorVoice(activeDoctor);
          }}
          onSaveToDb={() => void session.handleSaveEncounter()}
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
          floor={zone?.id === '2f-pharmacy' ? 2 : 1}
          playful={playfulPharmacy}
          prescription={session.prescription}
          onPacketReady={() => engineRef.current?.showPharmacyPacket(true, zone?.id === '2f-pharmacy' ? 2 : 1)}
          onClose={() => {
            setPharmacyOpen(false);
            engineRef.current?.setInputLocked(false);
          }}
        />
      )}

      {status === 'loading' && <HospitalLoadingScreen />}
      {ready && <MobileTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />}
      {status === 'error' && (
        <div className="absolute inset-0 grid place-items-center bg-slate-100 p-6 text-center text-slate-900">
          <div className="max-w-sm">
            <h1 className="text-lg font-semibold">The 3D hospital can&apos;t run in this browser</h1>
            <p className="mt-2 text-sm text-slate-600">
              It needs WebGL. Turn on hardware acceleration in your browser settings, then reload.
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
