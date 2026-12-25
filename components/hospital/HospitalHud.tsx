'use client';

import { LogOut, MapPin, MessageCircle, Navigation, X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { HospitalDoctor } from './doctors-config';
import type { MoveKey } from './FirstPersonControls';
import type { TriggerZone } from './hospital-layout';
import { MovementPad } from './MovementPad';
import { MobileJoystick } from './MobileJoystick';
import type { StaffTarget } from './StaffCast';

const PANEL = 'rounded-xl bg-white/90 text-slate-900 shadow-lg ring-1 ring-slate-900/10 backdrop-blur-sm';

function promptText(target: StaffTarget): string {
  return target.kind === 'reception'
    ? 'Press E or Click Receptionist to Check In'
    : `Press E or Click ${target.room.doctor.name} to Start Live Consultation`;
}

interface HospitalHudProps {
  zone: TriggerZone | null;
  /** Doctor the floor path currently leads to. */
  destination: HospitalDoctor | null;
  staffTarget: StaffTarget | null;
  isLookActive?: boolean;
  /** When true, lifts the phone joystick cleanly above the bottom voice bar. */
  hasLiveBar?: boolean;
  minimap: ReactNode;
  onClearWaypoint: () => void;
  onInteract: (target: StaffTarget) => void;
  onMove: (key: MoveKey, down: boolean) => void;
  onJoystick?: (strafe: number, forward: number) => void;
}

export function HospitalHud({
  zone, destination, staffTarget, isLookActive = false, hasLiveBar = false, minimap, onClearWaypoint, onInteract, onMove, onJoystick,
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
        <div className={`${PANEL} flex min-w-0 items-center gap-3 px-3 py-2.5 sm:px-4`} role="status">
          <MapPin className="size-5 shrink-0 max-sm:hidden" style={{ color: zone?.accent }} aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{zone?.label ?? 'DoctoMPT Medical Center'}</p>
            <p className="text-xs text-slate-600">{zone?.detail ?? 'Main entrance'}</p>
          </div>
        </div>
        <Link
          href="/"
          aria-label="Leave Hospital"
          className={`${PANEL} pointer-events-auto flex min-h-11 shrink-0 items-center gap-2 justify-self-end px-3 text-sm font-medium hover:bg-white sm:px-4`}
        >
          <LogOut className="size-4" aria-hidden />
          <span className="max-sm:hidden">Leave Hospital</span>
        </Link>
      </div>

      {destination && (
        <div className="pointer-events-none absolute inset-x-3 top-34 flex justify-center lg:top-22">
          <p
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-slate-950/85 py-1 pr-1 pl-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-sm"
            role="status"
          >
            <span
              className="grid size-8 shrink-0 place-items-center rounded-full"
              style={{ backgroundColor: destination.accent }}
            >
              <Navigation className="size-4" aria-hidden />
            </span>
            Follow the path to Room {destination.roomCode} — {destination.department} ({destination.name})
            <button
              type="button"
              onClick={onClearWaypoint}
              aria-label="Clear Waypoint"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
            >
              <X className="size-4" aria-hidden />
            </button>
          </p>
        </div>
      )}

      {staffTarget && (
        <div className="pointer-events-none absolute inset-x-3 bottom-34 flex justify-center">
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
        <b>W A S D</b> / arrows walk · <b>Left-Click</b> {isLookActive ? 'show cursor' : 'look mode'} · <b>Right-Click</b> select · <b>E</b> chat
      </p>

      {/* Phone-only PUBG/BGMI/FreeFire dual-circle virtual joystick (replaces the 4 arrows) */}
      {onJoystick && <MobileJoystick onChange={onJoystick} lift={hasLiveBar} />}

      {/* Desktop-only 4-button directional pad */}
      <div className="hidden md:block absolute right-3 bottom-3 lg:right-5 lg:bottom-5">
        <MovementPad onPress={onMove} />
      </div>
    </>
  );
}
