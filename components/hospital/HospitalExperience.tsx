'use client';

import { DoorOpen } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import {
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import { isTyping, type MoveKey } from './FirstPersonControls';
import { HospitalChatModalView } from './HospitalChatModalView';
import { createHospitalEngine, type HospitalEngine, type HospitalFrame, type HospitalPhase } from './HospitalEngine';
import { HospitalFloorPlanModal } from './HospitalFloorPlanModal';
import { HospitalHud } from './HospitalHud';
import { HospitalLoadingScreen } from './HospitalLoadingScreen';
import { HospitalMinimap, clampToRadar } from './HospitalMinimap';
import {
  buildHospitalDoctorInstruction,
  buildHospitalGreetingPrompt,
  resolveHospitalDoctorVoice,
} from './hospital-consultation-helpers';
import type { TriggerZone, Vec2 } from './hospital-layout';
import { InRoomLiveBar } from './InRoomLiveBar';
import { ReceptionModal, type PatientIntake } from './ReceptionModal';
import type { StaffTarget } from './StaffCast';
import { doctorByRoom } from './triage';
import { VISITOR_COUNT } from './VisitorCrowd';

/** Used when the patient walks straight to a doctor without checking in. */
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

export default function HospitalExperience() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<HospitalEngine | null>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<SVGGElement>(null);
  const planPlayerRef = useRef<SVGGElement>(null);
  const visitorsRef = useRef<SVGGElement>(null);
  const checkedInRef = useRef(false);
  const activeDoctorRef = useRef<HospitalDoctor | null>(null);
  const overlayRef = useRef<'reception' | 'floorPlan' | 'chatModal' | null>(null);
  const liveSessionRoomRef = useRef<RoomCode | null>(null);
  const seatedConsultationRef = useRef(false);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [phase, setPhase] = useState<HospitalPhase>('outside');
  const [zone, setZone] = useState<TriggerZone | null>(null);
  const [doorHover, setDoorHover] = useState(false);
  const [isLookActive, setIsLookActive] = useState(false);
  const [staffTarget, setStaffTarget] = useState<StaffTarget | null>(null);
  const [overlay, setOverlay] = useState<'reception' | 'floorPlan' | 'chatModal' | null>(null);
  const [activeDoctor, setActiveDoctor] = useState<HospitalDoctor | null>(null);
  const [waypoint, setWaypoint] = useState<RoomCode | null>(null);
  const [patientIntake, setPatientIntake] = useState<PatientIntake | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [isGeneratingRx, setIsGeneratingRx] = useState(false);
  const [rxStatus, setRxStatus] = useState<string | null>(null);
  const [rxError, setRxError] = useState<string | null>(null);

  useEffect(() => {
    activeDoctorRef.current = activeDoctor;
  }, [activeDoctor]);
  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);

  const effectiveIntake = patientIntake ?? WALK_IN;
  const lockedVoice: 'Charon' | 'Aoede' = activeDoctor
    ? resolveHospitalDoctorVoice(activeDoctor.gender)
    : 'Charon';

  const customSystemInstruction = useMemo(
    () =>
      activeDoctor
        ? buildHospitalDoctorInstruction(activeDoctor, effectiveIntake)
        : undefined,
    [activeDoctor, effectiveIntake]
  );

  const initialGreetingPrompt = useMemo(
    () =>
      activeDoctor
        ? buildHospitalGreetingPrompt(activeDoctor, effectiveIntake)
        : undefined,
    [activeDoctor, effectiveIntake]
  );

  const externalPatientContext = useMemo(() => {
    if (!activeDoctor) return '';
    return [
      `Active Specialist Room: ${activeDoctor.roomCode} — ${activeDoctor.department} (${activeDoctor.name})`,
      effectiveIntake.name ? `Patient Name: ${effectiveIntake.name}` : '',
      effectiveIntake.age ? `Patient Age: ${effectiveIntake.age}` : '',
      effectiveIntake.symptoms ? `Reception Chief Complaint: ${effectiveIntake.symptoms}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [activeDoctor, effectiveIntake]);

  const generateRxRef = useRef<() => void>(() => {});

  // Single shared Gemini 4 Live session powering BOTH Mode 1 (in-room 3D live + mouth lip-sync)
  // AND Mode 2 (full chat & portrait modal toggled via E or button) with zero reconnect delay.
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
    connectLive,
    disconnectLive,
    prefetchLiveToken,
    toggleMute,
    startDictation,
    stopDictation,
    askWithVision,
  } = useLiveDoctor({
    consultationLanguage: selectedLanguage,
    voiceName: lockedVoice,
    customSystemInstruction,
    initialGreetingPrompt,
    externalPatientContext,
    onPrescriptionRequested: () => {
      generateRxRef.current();
    },
  });

  // Pre-warm ephemeral Gemini Live token immediately on /hospital load so room entry connects fast!
  useEffect(() => {
    void prefetchLiveToken();
  }, [prefetchLiveToken]);

  // Keep patient identity synced from Reception Desk
  useEffect(() => {
    if (patientIntake?.name) setPatientName(patientIntake.name);
    if (patientIntake?.age) setPatientAge(patientIntake.age);
  }, [patientIntake?.name, patientIntake?.age, setPatientName, setPatientAge]);

  // Drive 60 FPS real-time 3D mouth lip-sync directly on the active room doctor rig
  useEffect(() => {
    if (!activeDoctor) return undefined;
    let rafId = 0;
    const roomCode = activeDoctor.roomCode;
    const pump = () => {
      engineRef.current?.setDoctorMouthPose(roomCode, getMouthPose());
      rafId = window.requestAnimationFrame(pump);
    };
    rafId = window.requestAnimationFrame(pump);
    return () => {
      window.cancelAnimationFrame(rafId);
      engineRef.current?.setDoctorMouthPose(roomCode, { open: 0, round: 0, energy: 0 });
    };
  }, [activeDoctor, getMouthPose]);

  const startDoctorSession = useCallback(
    (doctor: HospitalDoctor) => {
      // Already connected/connecting to this exact doctor — never double-connect!
      if (liveSessionRoomRef.current === doctor.roomCode) return;
      if (liveSessionRoomRef.current && liveSessionRoomRef.current !== doctor.roomCode) {
        stopDictation();
        stopCamera();
        disconnectLive(true, true);
      }
      liveSessionRoomRef.current = doctor.roomCode;
      setMessages([]);
      setRxStatus(null);
      setRxError(null);
      setActiveDoctor(doctor);
      activeDoctorRef.current = doctor;
      setWaypoint((current) => (current === doctor.roomCode ? null : current));
      // Defer connect by one tick so ref-backed doctor persona, voice & greeting settle first
      window.setTimeout(() => {
        if (liveSessionRoomRef.current === doctor.roomCode) {
          void connectLive();
        }
      }, 30);
    },
    [connectLive, disconnectLive, setMessages, stopCamera, stopDictation]
  );

  const endDoctorSession = useCallback(
    (standUp = false) => {
      liveSessionRoomRef.current = null;
      stopDictation();
      stopCamera();
      disconnectLive(true, true);
      setMessages([]);
      setActiveDoctor(null);
      activeDoctorRef.current = null;
      setRxStatus(null);
      setRxError(null);
      if (overlayRef.current === 'chatModal') {
        setOverlay(null);
      }
      if (standUp && seatedConsultationRef.current) {
        seatedConsultationRef.current = false;
        engineRef.current?.exitConsultation();
      }
    },
    [disconnectLive, setMessages, stopCamera, stopDictation]
  );

  const handleGenerateRx = useCallback(async () => {
    const doc = activeDoctorRef.current;
    if (!doc || isGeneratingRx || messages.length === 0) return;
    setIsGeneratingRx(true);
    setRxError(null);
    setRxStatus('Generating official prescription...');
    try {
      const intake = patientIntake ?? WALK_IN;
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
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate prescription.');

      await fetch('/api/save-consultation', {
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
      }).catch(() => {});

      setRxStatus(`Prescription saved to Firebase (${data?.referenceCode || 'Rx Ready'}).`);
    } catch (err) {
      setRxError(formatErrorMessage(err));
      setRxStatus(null);
    } finally {
      setIsGeneratingRx(false);
    }
  }, [isGeneratingRx, messages, patientIntake, selectedLanguage]);

  useEffect(() => {
    generateRxRef.current = () => {
      void handleGenerateRx();
    };
  }, [handleGenerateRx]);

  const handleFrame = useCallback((frame: HospitalFrame) => {
    const { player, yaw, visitors, doorAnchor } = frame;
    placeMarker(playerRef.current, clampToRadar(player), yaw);
    placeMarker(planPlayerRef.current, player, yaw);
    const dots = visitorsRef.current?.children;
    if (dots) {
      visitors.forEach((visitor, i) => {
        dots[i]?.setAttribute('transform', `translate(${visitor.x.toFixed(2)} ${visitor.z.toFixed(2)})`);
      });
    }
    const prompt = promptRef.current;
    if (prompt) {
      prompt.style.visibility = doorAnchor ? 'visible' : 'hidden';
      if (doorAnchor) {
        prompt.style.transform = `translate(${doorAnchor.x.toFixed(1)}px, ${doorAnchor.y.toFixed(1)}px) translate(-50%, -50%)`;
      }
    }
  }, []);

  const startSessionRef = useRef(startDoctorSession);
  const endSessionRef = useRef(endDoctorSession);
  useEffect(() => {
    startSessionRef.current = startDoctorSession;
    endSessionRef.current = endDoctorSession;
  }, [startDoctorSession, endDoctorSession]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const engine = createHospitalEngine(canvas, {
      onReady: () => setStatus('ready'),
      onError: () => setStatus('error'),
      onPhase: setPhase,
      onZone: setZone,
      onDoorHover: setDoorHover,
      onLookModeChange: setIsLookActive,
      onArrive: () => {
        if (!checkedInRef.current) setOverlay((current) => current ?? 'reception');
      },
      // MODE 1: Walk through the doctor's door -> auto-connect & greet right inside the 3D room!
      onEnterRoom: (doctor) => {
        if (overlayRef.current === 'reception') setOverlay(null);
        startSessionRef.current(doctor);
      },
      onLeaveRoom: (roomCode) => {
        if (overlayRef.current === 'chatModal') return;
        if (liveSessionRoomRef.current === roomCode) {
          endSessionRef.current(false);
        }
      },
      onStaffTarget: setStaffTarget,
      onOpenReception: () => setOverlay('reception'),
      // MODE 2: Clicking doctor or pressing E seats the camera and opens the full Chat & Rx modal
      onOpenConsultation: (doctor) => {
        seatedConsultationRef.current = true;
        startSessionRef.current(doctor);
        setOverlay('chatModal');
      },
      onFrame: handleFrame,
    });
    engineRef.current = engine;
    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [handleFrame]);

  const modalOpen = overlay !== null;

  useEffect(() => {
    engineRef.current?.setInputLocked(modalOpen);
  }, [modalOpen]);

  useEffect(() => {
    engineRef.current?.setWaypoint(waypoint);
  }, [waypoint]);

  useEffect(() => {
    if (modalOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'e' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      if (activeDoctorRef.current) {
        setOverlay('chatModal');
        return;
      }
      engineRef.current?.interact();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const closeOverlay = useCallback(() => setOverlay(null), []);
  const openFloorPlan = useCallback(() => setOverlay('floorPlan'), []);
  const clearWaypoint = useCallback(() => setWaypoint(null), []);
  const move = useCallback((key: MoveKey, down: boolean) => engineRef.current?.press(key, down), []);

  const checkIn = useCallback((intake: PatientIntake, room: RoomCode) => {
    checkedInRef.current = true;
    setPatientIntake(intake);
    setWaypoint(room);
    setOverlay(null);
  }, []);

  const interactWith = useCallback((target: StaffTarget) => {
    if (target.kind === 'reception') setOverlay('reception');
    else {
      startSessionRef.current(target.room.doctor);
      engineRef.current?.consultDoctor(target.room.code);
    }
  }, []);

  // Returning from Mode 2 modal -> keeps live 3D voice & mouth running in Mode 1!
  const backTo3DRoom = useCallback(() => {
    setOverlay(null);
    if (seatedConsultationRef.current) {
      seatedConsultationRef.current = false;
      engineRef.current?.exitConsultation();
    }
  }, []);

  const latestDoctorLine = useMemo(() => {
    const lastDoc = [...messages].reverse().find((m) => m.role === 'doctor' && m.text.trim());
    return lastDoc ? lastDoc.text.trim() : '';
  }, [messages]);

  const ready = status === 'ready';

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
            onClick={() => engineRef.current?.enter()}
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
          staffTarget={modalOpen || activeDoctor ? null : staffTarget}
          isLookActive={isLookActive}
          onClearWaypoint={clearWaypoint}
          onInteract={interactWith}
          onMove={move}
          minimap={
            <HospitalMinimap
              zone={zone}
              waypoint={waypoint}
              playerRef={playerRef}
              visitorsRef={visitorsRef}
              visitorCount={VISITOR_COUNT}
              onExpand={openFloorPlan}
            />
          }
        />
      )}

      {/* MODE 1: Live 3D In-Room Consultation Bar (auto-starts upon entering the doctor's room) */}
      {ready && activeDoctor && overlay !== 'chatModal' && (
        <InRoomLiveBar
          doctor={activeDoctor}
          isConnected={isConnected}
          isConnecting={isConnecting}
          isMuted={isMuted}
          isCameraActive={isCameraActive}
          visualState={visualState}
          statusText={statusText}
          errorText={errorText}
          latestDoctorLine={latestDoctorLine}
          audioPlaybackBlocked={audioPlaybackBlocked}
          attachStreamToVideo={attachStreamToVideo}
          onUnlockAudio={() => void ensurePlaybackAudioContext()}
          onToggleMute={toggleMute}
          onToggleCamera={() => (isCameraActive ? stopCamera() : void startCamera())}
          onOpenChatModal={() => setOverlay('chatModal')}
          onReconnect={() => void connectLive()}
          onEnd={() => endDoctorSession(true)}
        />
      )}

      {overlay === 'reception' && (
        <ReceptionModal initialIntake={patientIntake} onSubmit={checkIn} onClose={closeOverlay} />
      )}
      {overlay === 'floorPlan' && (
        <HospitalFloorPlanModal
          zone={zone}
          waypoint={waypoint}
          playerRef={planPlayerRef}
          onSetWaypoint={setWaypoint}
          onClose={closeOverlay}
        />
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
          onReconnect={() => void connectLive()}
          onGenerateRx={handleGenerateRx}
          isGeneratingRx={isGeneratingRx}
          rxStatus={rxStatus}
          rxError={rxError}
          onBackTo3D={backTo3DRoom}
          onEndConsultation={() => endDoctorSession(true)}
        />
      )}

      {status === 'loading' && <HospitalLoadingScreen />}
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
