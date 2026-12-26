'use client';

import { ArrowRight, TriangleAlert } from 'lucide-react';
import { useRef, useState, type SubmitEvent } from 'react';
import { HOSPITAL_DOCTORS, RECEPTIONIST_AVATAR_URL, type RoomCode } from './doctors-config';
import { HospitalDialog } from './HospitalDialog';
import type { HospitalConsultationProps } from './HospitalLiveConsultationModal';
import { doctorByRoom, mayBeEmergency, triage } from './triage';

export type PatientIntake = HospitalConsultationProps['patientIntake'];

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-teal-700 focus:outline-2 focus:outline-teal-700/30 sm:text-sm';

interface ReceptionModalProps {
  /** Details from an earlier check-in, so returning patients don't retype them. */
  initialIntake: PatientIntake | null;
  onSubmit: (intake: PatientIntake, room: RoomCode) => void;
  onClose: () => void;
}

export function ReceptionModal({ initialIntake, onSubmit, onClose }: ReceptionModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialIntake?.name ?? '');
  const [age, setAge] = useState(initialIntake?.age ?? '');
  const [gender, setGender] = useState<'male' | 'female'>(initialIntake?.gender ?? 'female');
  const [symptoms, setSymptoms] = useState(initialIntake?.symptoms ?? '');
  const [override, setOverride] = useState<RoomCode | null>(null);

  const described = symptoms.trim() !== '';
  const recommended = triage(symptoms, age);
  const selected = override ? doctorByRoom(override) : described ? recommended : null;
  const isRecommended = selected?.id === recommended.id;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!name.trim() || !described || !selected) return;
    onSubmit(
      { name: name.trim(), age: age.trim(), gender, symptoms: symptoms.trim() },
      selected.roomCode,
    );
  };

  return (
    <HospitalDialog
      labelledBy="reception-title"
      onClose={onClose}
      initialFocusRef={nameRef}
      className="sm:max-w-3xl"
    >
      <div className="sm:grid sm:grid-cols-[15rem_1fr]">
        <div className="flex h-36 items-end justify-center overflow-hidden bg-teal-50 sm:h-auto">
          {/* The 3D scene has already downloaded this exact file, so an optimised copy would be a second request. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={RECEPTIONIST_AVATAR_URL}
            alt="Receptionist"
            width={768}
            height={1024}
            className="h-60 w-auto max-w-none translate-y-24 sm:h-96 sm:translate-y-0"
          />
        </div>

        <form onSubmit={submit} className="space-y-4 p-5 sm:p-6">
          <div className="pr-10">
            <h2 id="reception-title" className="text-xl font-semibold text-balance">Welcome to DoctoMPT Medical Center</h2>
            <p className="mt-1 text-sm text-slate-600">Tell me what&apos;s wrong and I&apos;ll direct you to the right doctor.</p>
          </div>

          <div className="grid grid-cols-[1fr_5.5rem] gap-3">
            <label className="text-sm font-medium">
              Patient Name
              <input
                ref={nameRef} className={FIELD} value={name} onChange={(event) => setName(event.target.value)}
                autoComplete="name" maxLength={80} required
              />
            </label>
            <label className="text-sm font-medium">
              Age
              <input
                className={FIELD} value={age} onChange={(event) => setAge(event.target.value)}
                type="number" inputMode="numeric" min={0} max={120} required
              />
            </label>
          </div>
          <fieldset className="flex items-center gap-3">
            <legend className="sr-only">Gender</legend>
            <span className="text-sm font-medium">Gender</span>
            <div className="flex gap-2">
              {(['male', 'female'] as const).map((option) => (
                <label
                  key={option}
                  className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium capitalize ring-1 ring-slate-300 hover:bg-slate-50 has-checked:bg-teal-50 has-checked:text-teal-900 has-checked:ring-2 has-checked:ring-teal-700"
                >
                  <input
                    type="radio"
                    name="patient-gender"
                    className="sr-only"
                    checked={gender === option}
                    onChange={() => setGender(option)}
                  />
                  {option}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium">
            Symptoms / Health Issue
            <textarea
              className={`${FIELD} resize-none`} rows={3} value={symptoms}
              onChange={(event) => setSymptoms(event.target.value)}
              placeholder="For example, knee pain after a fall two days ago" maxLength={600} required
            />
          </label>

          {mayBeEmergency(symptoms) && (
            <p className="flex gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              If this is sudden or severe, call 112 now. Don&apos;t wait for an online consultation.
            </p>
          )}

          <fieldset>
            <legend className="text-sm font-medium">Doctor</legend>
            <p className="mt-0.5 text-sm text-slate-600" aria-live="polite">
              {described
                ? <>Recommended: <b className="font-semibold text-slate-900">{recommended.department}</b>. You can pick anyone else.</>
                : 'Describe your symptoms for a recommendation, or pick a doctor.'}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-3">
              {HOSPITAL_DOCTORS.map((doctor) => (
                <label
                  key={doctor.id}
                  className="cursor-pointer rounded-lg p-2.5 ring-1 ring-slate-300 hover:bg-slate-50 has-checked:bg-teal-50 has-checked:ring-2 has-checked:ring-teal-700 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal-700"
                >
                  <input
                    type="radio" name="department" className="sr-only"
                    checked={selected?.id === doctor.id} onChange={() => setOverride(doctor.roomCode)}
                  />
                  <span className="block text-sm font-semibold">{doctor.department}</span>
                  <span className="block text-xs text-slate-600">{doctor.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            {selected && !isRecommended ? `Head to ${selected.name}` : 'Head to Recommended Doctor'}
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </form>
      </div>
    </HospitalDialog>
  );
}
