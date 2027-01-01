'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, PackageCheck, Pill, Upload, X } from 'lucide-react';
import type { PrescriptionData } from '@/types/consultation';

interface PharmacyModalProps {
  open: boolean;
  floor: 1 | 2;
  playful: boolean;
  prescription: PrescriptionData | null;
  onClose: () => void;
  onPacketReady: () => void;
}

function speakLine(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const female =
    voices.find((v) => /female|zira|samantha|aria|aoede|heera/i.test(v.name) && v.lang.startsWith('en')) ??
    voices.find((v) => v.lang.startsWith('en'));
  if (female) utter.voice = female;
  utter.rate = 1.0;
  utter.pitch = 1.05;
  window.speechSynthesis.speak(utter);
}

export function PharmacyModal({
  open,
  floor,
  playful,
  prescription,
  onClose,
  onPacketReady,
}: PharmacyModalProps) {
  const [smiled, setSmiled] = useState(false);
  const packingTimer = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<'idle' | 'packing' | 'ready'>('idle');
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [pharmacistLine, setPharmacistLine] = useState(
    'Hi! Welcome to the Medicine Store. Hand over your prescription and I will pack your medicines into a sealed packet.'
  );

  useEffect(() => {
    if (!open) return;
    setSmiled(false);
    setStage('idle');
    setUploadedName(null);
    const line = prescription
      ? `Hi! I see your prescription (${prescription.referenceCode || 'ready'}). Click below and I will pack your medicines right away.`
      : 'Hi! Welcome to the Medicine Store. Upload or hand over your prescription and I will pack your medicines for you.';
    setPharmacistLine(line);
    speakLine(line);
    return () => {
      if (packingTimer.current !== null) window.clearTimeout(packingTimer.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [open, prescription]);

  if (!open) return null;

  const hasRx = Boolean(prescription || uploadedName);
  const meds = prescription?.medications ?? [];

  const handlePack = () => {
    if (!hasRx || stage !== 'idle') return;
    setStage('packing');
    const packingLine = 'Got your prescription! Packing your medicines into a sealed packet now.';
    setPharmacistLine(packingLine);
    speakLine(packingLine);
    packingTimer.current = window.setTimeout(() => {
      setStage('ready');
      onPacketReady();
      const doneLine = playful && smiled
        ? 'All packed! Your packet’s on the counter. And yes, I’m still smiling. Take care!'
        : 'All packed! Here is your medicine packet on the counter. Take care and get well soon!';
      setPharmacistLine(doneLine);
      speakLine(doneLine);
    }, 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 text-white shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Pharmacy"
          className="absolute top-3.5 right-3.5 rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" />
        </button>

        <div className="mb-3 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-emerald-600/20 text-emerald-400 ring-1 ring-emerald-500/40">
            <Pill className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Medicine Store · Pharmacy</h2>
            <p className="text-xs text-emerald-300">Intern Pharmacist · {floor === 1 ? 'First' : 'Second'} Floor</p>
          </div>
        </div>

        <div className="mb-4 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm leading-relaxed text-slate-100">
          <p aria-live="polite">{pharmacistLine}</p>
          {playful && !smiled && stage === 'idle' && (
            <button
              type="button"
              className="mt-2 rounded-full border border-emerald-300/40 px-3 py-1 text-xs text-emerald-200 hover:bg-emerald-500/15"
              onClick={() => {
                setSmiled(true);
                const line = 'Oh, that smile is contagious. Now we’re both grinning! Ready to hand over your prescription?';
                setPharmacistLine(line);
                speakLine(line);
              }}
            >
              Smile back
            </button>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setUploadedName(f.name);
              const line = `Received ${f.name}. Click Pack Medicines and I will put everything in a packet for you.`;
              setPharmacistLine(line);
              speakLine(line);
            }
          }}
        />

        {prescription && (
          <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-100">
            <p className="font-semibold text-emerald-300">
              Active Prescription {prescription.referenceCode ? `· ${prescription.referenceCode}` : ''}
            </p>
            {meds.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-emerald-50/90">
                {meds.slice(0, 6).map((m, i) => (
                  <li key={i}>
                    {m.name} {m.dosage ? `— ${m.dosage}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-emerald-100/80">Ready to dispense into your sealed medicine packet.</p>
            )}
          </div>
        )}

        {uploadedName && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
            <span className="truncate">Attached: {uploadedName}</span>
          </div>
        )}

        {stage === 'ready' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-400/40 bg-emerald-600/20 px-3.5 py-3 text-sm font-semibold text-emerald-200">
              <PackageCheck className="size-5 shrink-0 text-emerald-300" />
              Medicine packet placed on the counter!
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full cursor-pointer rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              Collect Packet &amp; Close
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
            >
              <Upload className="size-4" />
              {uploadedName ? 'Change Prescription File' : 'Upload Prescription (Image / PDF)'}
            </button>
            <button
              type="button"
              disabled={!hasRx || stage === 'packing'}
              onClick={handlePack}
              className="w-full cursor-pointer rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {stage === 'packing'
                ? 'Packing Medicines into Packet...'
                : 'Hand Prescription & Pack Medicines'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
