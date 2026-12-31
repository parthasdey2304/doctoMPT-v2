'use client';

import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  DoorOpen,
  Hand,
  Map as MapIcon,
  Move,
  Navigation,
  SwitchCamera,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

export const MOBILE_TUTORIAL_STORAGE_KEY = 'doctompt-hospital-mobile-tutorial-done';

interface TutorialStep {
  title: string;
  body: string;
  badge: string;
  icon: ReactNode;
  /** Optional pulsing highlight region matching the real phone UI control. */
  spotlight?: 'joystick' | 'look' | 'arrow' | 'map' | 'livebar';
}

const STEPS: readonly TutorialStep[] = [
  {
    badge: 'Welcome',
    title: 'Your 3D Hospital Guide',
    body: 'Quick walkthrough of all phone controls so you can walk, look around, check in, and visit any specialist effortlessly.',
    icon: <DoorOpen className="size-6 text-teal-300" aria-hidden />,
  },
  {
    badge: 'Step 1 · Move',
    title: 'Walk with the Left Pad',
    body: 'Use the dual-circle pad on the bottom-left. Drag up to walk forward, down to go back, or left and right to strafe. Tap the Walk button above-left of the circle to auto-walk — double-tap it to walk faster!',
    icon: <Move className="size-6 text-sky-300" aria-hidden />,
    spotlight: 'joystick',
  },
  {
    badge: 'Step 2 · Look',
    title: 'Change Viewpoint on the Right',
    body: 'Swipe anywhere across the right side of the screen to rotate your camera view left, right, up, or down. You can move and look at the same time with both thumbs!',
    icon: <Hand className="size-6 text-amber-300" aria-hidden />,
    spotlight: 'look',
  },
  {
    badge: 'Step 3 · Follow',
    title: 'Follow the Yellow Arrow',
    body: 'After checking in at Reception (name, age, gender, symptoms), follow the yellow directional arrow at the top straight to your doctor — including up the stairs for 1F rooms (301, 302 & 303).',
    icon: <Navigation className="size-6 text-yellow-300" aria-hidden />,
    spotlight: 'arrow',
  },
  {
    badge: 'Step 4 · Map',
    title: 'Open the Live Hospital Map',
    body: 'Tap the circular minimap in the top-left corner anytime to view the full floor plan, locate all 9 specialist rooms, and switch between Ground & First Floor.',
    icon: <MapIcon className="size-6 text-emerald-300" aria-hidden />,
    spotlight: 'map',
  },
  {
    badge: 'Step 5 · Camera',
    title: 'Show the Doctor Live',
    body: 'Walk inside a free doctor chamber to start talking automatically. Tap the Camera button to show visible symptoms or reports, tap the Rotate icon to flip front/back, or tap your video to enlarge it.',
    icon: (
      <div className="flex items-center gap-1.5 text-teal-300" aria-hidden>
        <Camera className="size-5" />
        <SwitchCamera className="size-5" />
      </div>
    ),
    spotlight: 'livebar',
  },
  {
    badge: 'Step 6 · Visits',
    title: 'Seats, Beds & Prescriptions',
    body: 'Tap the bottom button whenever near a sofa, chair, or exam bed to sit or lie down. When your checkup finishes, ask the doctor for your prescription PDF anytime. Tap ? at the top-right to replay this guide.',
    icon: <Compass className="size-6 text-pink-300" aria-hidden />,
  },
];

interface MobileTutorialProps {
  open: boolean;
  onClose: () => void;
}

/** Phone-only step-by-step interactive control tutorial (hidden on md+ laptops/desktops). */
export function MobileTutorial({ open, onClose }: MobileTutorialProps) {
  const [stepIndex, setStepIndex] = useState(0);
  if (!open) return null;

  const step = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;

  const finish = () => {
    try {
      window.localStorage.setItem(MOBILE_TUTORIAL_STORAGE_KEY, '1');
    } catch {
      // Ignore storage quota/privacy mode errors
    }
    setStepIndex(0);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-tutorial-title"
      className="fixed inset-0 z-[70] md:hidden"
    >
      {/* Dim backdrop keeping highlighted region easy to spot */}
      <div className="absolute inset-0 bg-slate-950/65 backdrop-blur-[2px]" />

      {/* Pulsing visual control spotlights matching real phone UI layout */}
      {step.spotlight === 'joystick' && (
        <div
          className="pointer-events-none absolute left-4 bottom-9 size-[120px] rounded-full border-4 border-sky-400 bg-sky-400/15 shadow-[0_0_0_6px_rgba(56,189,248,0.28)] animate-pulse"
          aria-hidden
        />
      )}
      {step.spotlight === 'look' && (
        <div
          className="pointer-events-none absolute inset-y-24 left-[44%] right-3 flex flex-col items-center justify-start pt-6 rounded-3xl border-2 border-dashed border-amber-300/90 bg-amber-300/10"
          aria-hidden
        >
          <span className="rounded-full bg-slate-950/85 px-3 py-1 text-[11px] font-semibold text-amber-200 shadow">
            ← Swipe here to look →
          </span>
        </div>
      )}
      {step.spotlight === 'arrow' && (
        <div
          className="pointer-events-none absolute top-[108px] left-1/2 -translate-x-1/2 h-14 w-56 rounded-2xl border-3 border-yellow-300 bg-yellow-300/15 shadow-[0_0_24px_rgba(253,224,71,0.45)] animate-pulse"
          aria-hidden
        />
      )}
      {step.spotlight === 'map' && (
        <div
          className="pointer-events-none absolute top-2 left-2 size-[104px] rounded-full border-4 border-emerald-400 bg-emerald-400/15 shadow-[0_0_24px_rgba(52,211,153,0.45)] animate-pulse"
          aria-hidden
        />
      )}
      {step.spotlight === 'livebar' && (
        <div
          className="pointer-events-none absolute inset-x-3 bottom-3 h-16 rounded-2xl border-3 border-teal-300 bg-teal-300/15 shadow-[0_0_24px_rgba(94,234,212,0.4)] animate-pulse"
          aria-hidden
        />
      )}

      {/* Tutorial instruction card centered cleanly clear of spotlights */}
      <div
        className={`absolute inset-x-4 flex justify-center ${
          step.spotlight === 'arrow' || step.spotlight === 'map'
            ? 'bottom-8'
            : step.spotlight === 'joystick' || step.spotlight === 'livebar'
              ? 'top-20'
              : 'top-1/2 -translate-y-1/2'
        }`}
      >
        <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900/95 p-5 text-white shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                {step.icon}
              </div>
              <div>
                <p className="text-[11px] font-bold tracking-wider text-teal-300 uppercase">
                  {step.badge}
                </p>
                <h2 id="mobile-tutorial-title" className="text-base font-bold leading-snug">
                  {step.title}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={finish}
              aria-label="Skip tutorial"
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-slate-200">{step.body}</p>

          {/* Progress dots */}
          <div className="mt-4 flex items-center justify-center gap-1.5" aria-hidden>
            {STEPS.map((s, i) => (
              <span
                key={s.title}
                className={`h-1.5 rounded-full transition-all ${
                  i === stepIndex ? 'w-6 bg-teal-400' : 'w-1.5 bg-white/25'
                }`}
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            {isFirst ? (
              <button
                type="button"
                onClick={finish}
                className="min-h-10 cursor-pointer rounded-xl px-3.5 text-xs font-semibold text-slate-300 hover:bg-white/10"
              >
                Skip
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="flex min-h-10 cursor-pointer items-center gap-1 rounded-xl bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Back
              </button>
            )}

            <button
              type="button"
              onClick={() => (isLast ? finish() : setStepIndex((i) => i + 1))}
              className="flex min-h-10 cursor-pointer items-center gap-1 rounded-xl bg-teal-500 px-4 text-xs font-bold text-slate-950 shadow hover:bg-teal-400"
            >
              {isLast ? 'Got It — Start!' : 'Next'}
              {!isLast && <ChevronRight className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
