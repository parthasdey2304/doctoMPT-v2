'use client';

import { DoorOpen } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import { isTyping, type MoveKey } from './FirstPersonControls';
import { createHospitalEngine, type HospitalEngine, type HospitalFrame, type HospitalPhase } from './HospitalEngine';
import { HospitalFloorPlanModal } from './HospitalFloorPlanModal';
import { HospitalHud } from './HospitalHud';
import { HospitalLiveConsultationModal } from './HospitalLiveConsultationModal';
import { HospitalLoadingScreen } from './HospitalLoadingScreen';
import { HospitalMinimap, clampToRadar } from './HospitalMinimap';
import type { TriggerZone, Vec2 } from './hospital-layout';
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

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [phase, setPhase] = useState<HospitalPhase>('outside');
  const [zone, setZone] = useState<TriggerZone | null>(null);
  const [doorHover, setDoorHover] = useState(false);
  const [staffTarget, setStaffTarget] = useState<StaffTarget | null>(null);
  const [overlay, setOverlay] = useState<'reception' | 'floorPlan' | null>(null);
  const [consulting, setConsulting] = useState<HospitalDoctor | null>(null);
  const [waypoint, setWaypoint] = useState<RoomCode | null>(null);
  const [patientIntake, setPatientIntake] = useState<PatientIntake | null>(null);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const engine = createHospitalEngine(canvas, {
      onReady: () => setStatus('ready'),
      onError: () => setStatus('error'),
      onPhase: setPhase,
      onZone: setZone,
      onDoorHover: setDoorHover,
      onArrive: () => {
        if (!checkedInRef.current) setOverlay((current) => current ?? 'reception');
      },
      onStaffTarget: setStaffTarget,
      onOpenReception: () => setOverlay('reception'),
      onOpenConsultation: (doctor) => {
        setOverlay(null);
        setConsulting(doctor);
        // They have arrived, so the path to this room has done its job.
        setWaypoint((current) => (current === doctor.roomCode ? null : current));
      },
      onFrame: handleFrame,
    });
    engineRef.current = engine;
    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [handleFrame]);

  const modalOpen = overlay !== null || consulting !== null;

  // Focused form fields outside these modals are covered by FirstPersonControls itself.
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
      // Stops this "e" from landing in the reception form's name field, which takes focus on open.
      event.preventDefault();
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
    else engineRef.current?.consultDoctor(target.room.code);
  }, []);

  const endConsultation = useCallback(() => {
    setConsulting(null);
    engineRef.current?.exitConsultation();
  }, []);

  const ready = status === 'ready';

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-200 font-sans select-none">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="3D view of the DoctoMPT Medical Center. Use W A S D or arrow keys to walk, drag to look around and E to talk to staff."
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
          staffTarget={modalOpen ? null : staffTarget}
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
      {consulting && (
        <HospitalLiveConsultationModal
          doctor={consulting}
          patientIntake={patientIntake ?? WALK_IN}
          onClose={endConsultation}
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
