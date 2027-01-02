'use client';

import { FlaskConical, LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HospitalDialog } from './HospitalDialog';

type Step = 'instructions' | 'collecting' | 'sealed' | 'handedOff';

const COLLECTION_DURATION_MS = 4500;

function SpecimenContainer({ step, readyToSeal }: { step: Step; readyToSeal: boolean }) {
  const filling = step === 'collecting' && !readyToSeal;
  const capped = step === 'sealed' || step === 'handedOff';

  return (
    <figure className="flex flex-col items-center gap-2 rounded-xl bg-slate-100 px-4 pt-4 pb-3">
      <div aria-hidden className="relative h-28 w-24">
        <div className="absolute inset-x-1 top-2 bottom-0 overflow-hidden rounded-b-2xl border-2 border-slate-400 bg-slate-300/55 shadow-inner">
          <div
            className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-white to-stone-200 transition-[height] ease-linear motion-reduce:transition-none"
            style={{
              height: step === 'instructions' ? '0%' : '28%',
              transitionDuration: step === 'collecting' ? COLLECTION_DURATION_MS + 'ms' : '0ms',
            }}
          >
            <div className="absolute inset-x-0 top-0 h-2 rounded-[50%] bg-white" />
          </div>
          {filling && (
            <div className="absolute top-0 bottom-[12%] left-1/2 w-1 -translate-x-1/2 rounded-full bg-gradient-to-b from-white/90 to-white/55 motion-safe:animate-pulse" />
          )}
          <div className="absolute inset-y-2 left-2 w-1 rounded-full bg-white/65" />
          <div className="absolute top-5 right-2 grid gap-2">
            {[10, 6, 10, 6, 10].map((length, index) => (
              <span key={index} className="ml-auto h-px bg-slate-500/75" style={{ width: length }} />
            ))}
          </div>
        </div>
        <div className={`absolute inset-x-0 top-0 border-2 ${capped
          ? 'h-4 rounded-md border-teal-900 bg-teal-700 shadow-sm'
          : 'h-3 rounded-[50%] border-slate-400 bg-white/75'}`} />
      </div>
      <figcaption className="text-xs font-medium text-slate-600">
        {capped ? 'Sealed specimen container' : 'Sterile specimen container'}
      </figcaption>
    </figure>
  );
}

export function UrologySpecimenDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>('instructions');
  const [readyToSeal, setReadyToSeal] = useState(false);

  useEffect(() => {
    if (step !== 'collecting') return;
    // This short pause represents time passing in the simulation.
    const timer = window.setTimeout(() => setReadyToSeal(true), COLLECTION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  return (
    <HospitalDialog labelledBy="urology-specimen-title" onClose={onClose}
      className="sm:max-w-md backdrop:bg-slate-950">
      <section className="space-y-5 p-5 sm:p-6">
        <header className="flex items-center gap-3 pr-9">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
            <FlaskConical className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-xs font-medium text-teal-800">Room 302 ? Urology</p>
            <h2 id="urology-specimen-title" className="text-lg font-semibold">Semen sample</h2>
          </div>
        </header>
        <SpecimenContainer step={step} readyToSeal={readyToSeal} />
        <div aria-live="polite" className="space-y-3 text-sm leading-relaxed text-slate-700">
          {step === 'instructions' && (
            <p>
              The clinician provides a sterile specimen container and gives you privacy to collect the sample.
              Follow the lab?s instructions and avoid ordinary lubricant because it can affect the sample.
            </p>
          )}
          {step === 'collecting' && (
            <div className="flex items-start gap-2 rounded-xl bg-slate-100 p-3">
              <LockKeyhole className="mt-0.5 size-4 shrink-0 text-teal-800" aria-hidden />
              <p>{readyToSeal
                ? 'Private collection is ready to complete. Seal the container when you?re ready.'
                : 'Private collection in progress?'}</p>
            </div>
          )}
          {step === 'sealed' && <p>The specimen container is sealed and ready for the lab.</p>}
          {step === 'handedOff' && <p>Simulated lab handoff complete. No sample or test result was recorded.</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {step !== 'handedOff' && (
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={step === 'collecting' && !readyToSeal}
            onClick={() => {
              if (step === 'instructions') setStep('collecting');
              else if (step === 'collecting' && readyToSeal) setStep('sealed');
              else if (step === 'sealed') setStep('handedOff');
              else if (step === 'handedOff') onClose();
            }}
            className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-45"
          >
            {step === 'instructions' ? 'Begin private collection'
              : step === 'collecting' ? 'Seal container'
                : step === 'sealed' ? 'Hand off to lab' : 'Return to consultation'}
          </button>
        </div>
      </section>
    </HospitalDialog>
  );
}
