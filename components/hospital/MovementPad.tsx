'use client';

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import type { MoveKey } from './FirstPersonControls';

const getNow = () => performance.now();

const PAD: { key: MoveKey; label: string; Icon: typeof ArrowUp; cell: string }[] = [
  { key: 'forward', label: 'Walk forward', Icon: ArrowUp, cell: 'col-start-2 row-start-1' },
  { key: 'left', label: 'Step left', Icon: ArrowLeft, cell: 'col-start-1 row-start-2' },
  { key: 'back', label: 'Walk back', Icon: ArrowDown, cell: 'col-start-2 row-start-2' },
  { key: 'right', label: 'Step right', Icon: ArrowRight, cell: 'col-start-3 row-start-2' },
];

/** A quick click still walks for this long, which is roughly one step. */
const STEP_MS = 280;

/** On-screen arrows: hold to keep walking, click or press Enter for a single step. */
export function MovementPad({ onPress }: { onPress: (key: MoveKey, down: boolean) => void }) {
  const pressedAt = useRef(new Map<MoveKey, number>());
  const timers = useRef(new Map<MoveKey, number>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const start = useCallback((key: MoveKey) => {
    window.clearTimeout(timers.current.get(key));
    pressedAt.current.set(key, getNow());
    onPress(key, true);
  }, [onPress]);

  const stop = useCallback((key: MoveKey) => {
    const since = pressedAt.current.get(key);
    if (since === undefined) return;
    pressedAt.current.delete(key);
    const remaining = Math.max(0, STEP_MS - (getNow() - since));
    timers.current.set(key, window.setTimeout(() => onPress(key, false), remaining));
  }, [onPress]);

  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Movement">
      {PAD.map(({ key, label, Icon, cell }) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          className={`${cell} grid size-12 cursor-pointer touch-none place-items-center rounded-xl bg-white/90 text-slate-900 shadow-lg ring-1 ring-slate-900/10 backdrop-blur-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-teal-700 active:bg-teal-100 lg:size-11`}
          onPointerDown={() => start(key)}
          onPointerUp={() => stop(key)}
          onPointerCancel={() => stop(key)}
          onPointerLeave={() => stop(key)}
          onClick={(event) => {
            // Keyboard activation has no pointer events of its own.
            if (event.detail !== 0) return;
            start(key);
            stop(key);
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <Icon className="size-5" aria-hidden />
        </button>
      ))}
    </div>
  );
}
