'use client';

import { HelpCircle, LogOut, MapPin, MessageCircle, X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode, Ref } from 'react';
import type { HospitalDoctor } from './doctors-config';
import type { AutoWalkMode, MoveKey } from './FirstPersonControls';
import type { LockedDoorPrompt } from './HospitalEngine';
import { EXAM_SCENARIOS, type SeatSpot, type TriggerZone } from './hospital-layout';
import { MovementPad } from './MovementPad';
import { MobileJoystick } from './MobileJoystick';
import type { StaffTarget } from './StaffCast';

const PANEL = 'rounded-xl bg-white/95 text-slate-900 shadow-lg ring-1 ring-slate-900/10';

function promptText(target: StaffTarget): string {
  return target.kind === 'reception'
    ? 'Click Receptionist to Book a Doctor'
    : `Click ${target.room.doctor.name} to Start Consultation`;
}

interface HospitalHudProps {
  zone: TriggerZone | null;
  /** Doctor the floor path currently leads to. */
  destination: HospitalDoctor | null;
  staffTarget: StaffTarget | null;
  isLookActive?: boolean;
  /** Nearest unoccupied sofa, chair, or exam bed within reach. */
  seatPrompt?: SeatSpot | null;
  /** Locked room door in front of the player. */
  lockedDoorPrompt?: LockedDoorPrompt | null;
  /** Currently occupied seat or exam bed (shows Stand Up pill & exam status). */
  playerSeat?: SeatSpot | null;
  onSit?: (seat: SeatSpot) => void;
  onStandUp?: () => void;
  /** When true, lifts the phone joystick cleanly above the bottom voice bar. */
  hasLiveBar?: boolean;
  /** Opens the phone-only interactive controls tutorial. */
  onOpenTutorial?: () => void;
  /** Refs updated directly every frame by HospitalExperience for 60 FPS yellow directional arrow. */
  arrowSlotRef?: Ref<HTMLDivElement>;
  arrowRotRef?: Ref<HTMLDivElement>;
  arrowDistRef?: Ref<HTMLSpanElement>;
  minimap: ReactNode;
  onClearWaypoint: () => void;
  onInteract: (target: StaffTarget) => void;
  onMove: (key: MoveKey, down: boolean) => void;
  onJoystick?: (strafe: number, forward: number) => void;
  onWalkMode?: (mode: AutoWalkMode) => void;
}

export function HospitalHud({
  zone, destination, staffTarget, seatPrompt = null, lockedDoorPrompt = null,
  playerSeat = null,
  onSit, onStandUp, isLookActive = false, hasLiveBar = false, onOpenTutorial,
  arrowSlotRef, arrowRotRef, arrowDistRef,
  minimap, onClearWaypoint, onInteract, onMove, onJoystick, onWalkMode,
}: HospitalHudProps) {
  return (
    <>
      {isLookActive && (
        <div
          className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center"
          aria-hidden
        >
          <span className="block size-2 rounded-full bg-white shadow-[0_0_0_1.5px_rgba(15,23,42,0.85),0_0_10px_rgba(45,212,191,0.7)]" />
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3 sm:grid sm:grid-cols-[1fr_auto_1fr] lg:inset-x-5 lg:top-5">
        {minimap}
        <div className={`${PANEL} flex min-w-0 items-center gap-3 px-2.5 py-2 sm:px-4 sm:py-2.5`} role="status">
          <MapPin className="size-5 shrink-0 max-sm:hidden" style={{ color: zone?.accent }} aria-hidden />
          <div className="min-w-0">
            <p className="text-xs font-semibold leading-tight sm:text-sm">{zone?.label ?? 'DoctoMPT Medical Center'}</p>
            <p className="text-[11px] leading-tight text-slate-600 sm:text-xs">{zone?.detail ?? 'Reception · Main Entrance'}</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 justify-self-end sm:flex-row sm:items-start">
          <Link
            href="/"
            aria-label="Leave Hospital"
            className={`${PANEL} pointer-events-auto flex min-h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium hover:bg-white sm:px-4`}
          >
            <LogOut className="size-4" aria-hidden />
            <span className="max-sm:hidden">Leave Hospital</span>
          </Link>
          {onOpenTutorial && (
            <button
              type="button"
              onClick={onOpenTutorial}
              aria-label="Open controls tutorial"
              title="Controls guide"
              className={`${PANEL} pointer-events-auto grid size-11 shrink-0 cursor-pointer place-items-center text-teal-700 hover:bg-white md:hidden`}
            >
              <HelpCircle className="size-5" aria-hidden />
            </button>
          )}
        </div>
      </div>

      {destination && (
        <div
          className="pointer-events-none absolute inset-x-3 top-[114px] z-20 flex flex-col items-center gap-1 sm:top-[82px] lg:top-[84px]"
          role="status"
          aria-live="polite"
        >
          {/* Animated yellow directional arrow track (phone, tablet & laptop) */}
          <div className="relative h-12 w-full max-w-[240px] sm:max-w-[300px] lg:max-w-[380px]">
            <div
              ref={arrowSlotRef}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-none will-change-[left]"
              style={{ left: '50%' }}
            >
              <div
                ref={arrowRotRef}
                className="flex items-center justify-center will-change-transform"
              >
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 36 36"
                  fill="none"
                  className="animate-yellow-arrow drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] motion-reduce:animate-none"
                  aria-hidden
                >
                  <path
                    d="M18 4L30 26L18 20.5L6 26L18 4Z"
                    fill="#facc15"
                    stroke="#713f12"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          </div>

          <p className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full bg-slate-950/85 py-1 pr-1 pl-3 text-[11px] font-semibold text-white shadow-lg ring-1 ring-amber-400/40 backdrop-blur-sm sm:text-xs">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: destination.accent }}
            />
            <span className="truncate">
              Room {destination.roomCode} · {destination.department}
            </span>
            <span
              ref={arrowDistRef}
              className="shrink-0 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300"
            />
            <button
              type="button"
              onClick={onClearWaypoint}
              aria-label="Clear Waypoint"
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </p>
        </div>
      )}

      {playerSeat && onStandUp && (
        <div className="pointer-events-none absolute inset-x-3 top-24 z-30 flex flex-col items-center gap-2 sm:top-20 md:inset-x-auto md:top-20 md:right-5 md:items-end">
          {playerSeat.kind === 'bed' && playerSeat.roomCode && (
            <div className="hidden w-full max-w-[224px] rounded-2xl border border-teal-400/40 bg-slate-950/90 px-3.5 py-4 text-center text-xs leading-relaxed text-teal-50 shadow-xl backdrop-blur-md md:block">
              <span className="mb-1.5 block font-bold tracking-wide text-teal-300 uppercase">
                Privacy Curtains Closed · {EXAM_SCENARIOS[playerSeat.roomCode].title}
              </span>
              {EXAM_SCENARIOS[playerSeat.roomCode].detail}
            </div>
          )}
          <button
            type="button"
            onClick={onStandUp}
            className="pointer-events-auto cursor-pointer rounded-full bg-slate-950/90 px-4 py-2 text-xs font-semibold text-white shadow-lg ring-1 ring-white/20 hover:bg-slate-900"
          >
            Stand Up [E / Space]
          </button>
        </div>
      )}

      {!playerSeat && lockedDoorPrompt && (
        <div
          className={`pointer-events-none fixed inset-x-3 z-40 flex justify-center ${
            hasLiveBar ? 'bottom-28 md:bottom-24' : 'bottom-24 md:bottom-6'
          }`}
        >
          <div className="my-1 flex min-h-10 items-center gap-2 rounded-full bg-slate-950/90 px-4 py-2 text-xs font-semibold text-white shadow-xl ring-1 ring-white/20 backdrop-blur-sm">
            {lockedDoorPrompt.reason === 'checkin'
              ? `Please register at Reception before entering Room ${lockedDoorPrompt.room.code}`
              : `Room ${lockedDoorPrompt.room.code} — Exam in Progress (Please wait outside)`}
          </div>
        </div>
      )}

      {!playerSeat && !lockedDoorPrompt && seatPrompt && onSit && (
        <div
          className={`pointer-events-none fixed inset-x-3 z-40 flex justify-center ${
            hasLiveBar ? 'bottom-28 md:bottom-24' : 'bottom-24 md:bottom-6'
          }`}
        >
          <button
            type="button"
            onClick={() => onSit(seatPrompt)}
            className="pointer-events-auto my-1 flex min-h-10 cursor-pointer items-center gap-2 rounded-full bg-teal-700/95 px-4 py-2 text-xs font-semibold text-white shadow-xl ring-1 ring-white/25 backdrop-blur-sm hover:bg-teal-600"
          >
            {seatPrompt.label} [E]
          </button>
        </div>
      )}

      {staffTarget && (
        <div className="pointer-events-none absolute inset-x-3 bottom-44 flex justify-center md:bottom-34">
          <button
            type="button"
            onClick={() => onInteract(staffTarget)}
            className="pointer-events-auto flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-slate-950/85 px-5 py-2 text-sm font-semibold text-white shadow-lg backdrop-blur-sm hover:bg-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <MessageCircle className="size-4 shrink-0" aria-hidden />
            {promptText(staffTarget)}
          </button>
        </div>
      )}

      <p className={`${PANEL} pointer-events-none absolute bottom-5 left-5 hidden px-4 py-2.5 text-xs text-slate-700 md:pointer-fine:block`}>
        <b>W A S D</b> / arrows walk · <b>R</b> auto-walk · <b>Space</b> jump · <b>E</b> sit · <b>T</b> talk · <b>Left-Click</b> {isLookActive ? 'show cursor' : 'look mode'} · <b>Right-Click</b> select
      </p>

      {/* Phone-only PUBG/BGMI/FreeFire dual-circle virtual joystick + Walk / double-tap Fast button */}
      {onJoystick && <MobileJoystick onChange={onJoystick} onWalkMode={onWalkMode} lift={hasLiveBar} />}

      {/* Desktop-only 4-button directional pad */}
      <div className="hidden md:block absolute right-3 bottom-3 lg:right-5 lg:bottom-5">
        <MovementPad onPress={onMove} />
      </div>
    </>
  );
}
