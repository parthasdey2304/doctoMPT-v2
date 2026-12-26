'use client';

import { Footprints, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AutoWalkMode } from './FirstPersonControls';

interface MobileJoystickProps {
  /** Called continuously while dragging (strafe -1..1 right, forward -1..1 up) and (0,0) on release. */
  onChange: (strafe: number, forward: number) => void;
  /** Optional phone-only auto-walk / double-tap fast walk handler. */
  onWalkMode?: (mode: AutoWalkMode) => void;
  /** Lift above the compact bottom live bar when talking to Receptionist or a Doctor. */
  lift?: boolean;
}

const OUTER_SIZE = 112;
const INNER_SIZE = 48;
const MAX_RADIUS = (OUTER_SIZE - INNER_SIZE) / 2 + 8;
const DOUBLE_TAP_MS = 400;

/**
 * Translucent dual-circle movement pad on the bottom-left for phone screens (< md),
 * plus a Walk / double-tap Fast Walk button above the circle on its left-hand side.
 * Works simultaneously via multi-touch with the right-side camera-look drag area.
 */
export function MobileJoystick({ onChange, onWalkMode, lift = false }: MobileJoystickProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const [thumb, setThumb] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const [walkMode, setWalkMode] = useState<AutoWalkMode>('off');

  useEffect(() => {
    onWalkMode?.(walkMode);
  }, [walkMode, onWalkMode]);

  useEffect(
    () => () => {
      onWalkMode?.('off');
    },
    [onWalkMode]
  );

  const handleWalkTap = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const now = performance.now();
    const isDoubleTap = now - lastTapRef.current <= DOUBLE_TAP_MS;
    lastTapRef.current = now;
    setWalkMode((prev) => (
      isDoubleTap && prev === 'walk'
        ? 'fast'
        : prev === 'off'
          ? 'walk'
          : 'off'
    ));
  };

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const origin = originRef.current;
      if (!origin) return;
      const dx = clientX - origin.x;
      const dy = clientY - origin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, MAX_RADIUS);
      const nx = dist > 1e-4 ? (dx / dist) * clamped : 0;
      const ny = dist > 1e-4 ? (dy / dist) * clamped : 0;
      setThumb({ x: nx, y: ny });
      // Normalized -1..1 axes: right is +strafe, up (-ny) is +forward
      onChange(nx / MAX_RADIUS, -ny / MAX_RADIUS);
    },
    [onChange]
  );

  const reset = useCallback(() => {
    pointerIdRef.current = null;
    originRef.current = null;
    setActive(false);
    setThumb({ x: 0, y: 0 });
    onChange(0, 0);
  }, [onChange]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    e.stopPropagation();
    const rect = outerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setWalkMode((prev) => (prev === 'off' ? prev : 'off'));
    pointerIdRef.current = e.pointerId;
    originRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    setActive(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    reset();
  };

  return (
    <>
      {onWalkMode && (
        <button
          type="button"
          onPointerDown={handleWalkTap}
          onTouchStart={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={
            walkMode === 'fast'
              ? 'Fast walk active. Tap to stop.'
              : walkMode === 'walk'
                ? 'Auto-walk active. Tap again fast for sprint, or tap to stop.'
                : 'Walk button. Tap to walk, double-tap for faster walking.'
          }
          aria-pressed={walkMode !== 'off'}
          className={`pointer-events-auto fixed left-5 z-30 md:hidden touch-none select-none flex size-12 cursor-pointer flex-col items-center justify-center rounded-full border-2 shadow-[0_4px_18px_rgba(15,23,42,0.28)] backdrop-blur-[2px] transition-[bottom,background-color,border-color,transform] duration-200 active:scale-95 ${
            lift ? 'bottom-[234px]' : 'bottom-[162px]'
          } ${
            walkMode === 'fast'
              ? 'border-amber-300 bg-amber-400/90 text-slate-950'
              : walkMode === 'walk'
                ? 'border-teal-300 bg-teal-500/85 text-slate-950'
                : 'border-slate-200/65 bg-slate-900/55 text-white'
          }`}
        >
          {walkMode === 'fast' ? (
            <>
              <Zap className="size-4 fill-current" aria-hidden />
              <span className="text-[9px] font-extrabold leading-none">2x</span>
            </>
          ) : (
            <>
              <Footprints className="size-4" aria-hidden />
              <span className="text-[8px] font-bold leading-none uppercase">
                {walkMode === 'walk' ? 'On' : 'Walk'}
              </span>
            </>
          )}
        </button>
      )}

      <div
        ref={outerRef}
        role="application"
        aria-label="Movement joystick"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
        style={{ width: OUTER_SIZE, height: OUTER_SIZE }}
        className={`pointer-events-auto fixed left-5 z-30 md:hidden touch-none select-none rounded-full border-2 transition-[bottom,opacity,background-color] duration-200 flex items-center justify-center ${
          lift ? 'bottom-28' : 'bottom-10'
        } ${
          active
            ? 'border-slate-200/80 bg-slate-200/25'
            : 'border-slate-200/55 bg-slate-200/15'
        } backdrop-blur-[2px] shadow-[0_4px_20px_rgba(15,23,42,0.22)]`}
      >
        {/* Subtle directional ticks inside outer ring */}
        <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 size-1 rounded-full bg-slate-200/60" />
        <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 size-1 rounded-full bg-slate-200/60" />
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-1 rounded-full bg-slate-200/60" />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 size-1 rounded-full bg-slate-200/60" />

        {/* Inner light-gray thumb circle */}
        <div
          style={{
            width: INNER_SIZE,
            height: INNER_SIZE,
            transform: `translate(${thumb.x}px, ${thumb.y}px)`,
          }}
          className={`pointer-events-none rounded-full border border-white/70 bg-slate-300/75 shadow-lg ${
            active ? 'transition-none scale-95' : 'transition-transform duration-150'
          }`}
        />
      </div>
    </>
  );
}
