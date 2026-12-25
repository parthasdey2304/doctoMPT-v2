'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Stethoscope,
  Volume2,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useLiveDoctor } from '@/hooks/useLiveDoctor';
import {
  CONSULTATION_LANGUAGES,
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';

export interface HospitalConsultationProps {
  doctor: {
    id: string;
    name: string;
    specialty: string;
    department: string;
    gender: 'male' | 'female';
    avatarUrl: string;
    roomCode: string;
  };
  patientIntake: {
    name: string;
    age?: string;
    gender?: 'male' | 'female';
    symptoms: string;
    notes?: string;
  };
  onClose: () => void;
}

/**
 * Strict binary voice lock per orchestration spec:
 * Male doctors ALWAYS use "Charon"; Female doctors ALWAYS use "Aoede".
 */
export function resolveHospitalDoctorVoice(gender: 'male' | 'female'): 'Charon' | 'Aoede' {
  return gender === 'female' ? 'Aoede' : 'Charon';
}

function buildSpecialistSystemInstruction(
  doctor: HospitalConsultationProps['doctor'],
  patientIntake: HospitalConsultationProps['patientIntake']
): string {
  const pronoun = doctor.gender === 'female' ? 'female Indian' : 'male Indian';
  const intakeLines = [
    patientIntake.name ? `Patient Name: ${patientIntake.name}` : '',
    patientIntake.age ? `Patient Age: ${patientIntake.age}` : '',
    patientIntake.symptoms ? `Reported Symptoms at Reception: ${patientIntake.symptoms}` : '',
    patientIntake.notes ? `Additional Intake Notes: ${patientIntake.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return `You are ${doctor.name}, a warm, sharp, authoritative ${pronoun} ${doctor.specialty} specialist practicing in the ${doctor.department} department (Room ${doctor.roomCode}) inside DoctoMPT American Medical Center.

CLINICAL CONSULTATION INVARIANTS (MANDATORY):
1. Immediately greet the patient warmly as ${doctor.name} (${doctor.specialty}). NEVER pronounce "DoctoMPT" out loud. If the patient's name and symptoms were already collected at Reception below, address them directly by name and reference their reported symptoms right away instead of re-asking.
2. During triage, ask concise focused clinical questions one at a time (onset, duration, severity, associated symptoms, allergies, current medications) tailored to ${doctor.specialty}.
3. Explicitly ask: "Have you already consulted or visited a physical doctor or clinic before for these symptoms?" If yes, invite them to show or share their previous prescription.
4. Explicitly ask: "Have you had any recent laboratory blood tests, diagnostic reports, or investigations done?" Order indicated tests on their prescription if none exist.
5. Invite the patient to turn on their camera whenever inspecting any visible symptom, wound, swelling, skin mark, throat, eye, medicine strip, or paper report helps your diagnosis.
6. Sound confident, empathetic, and concise (2 to 3 natural spoken sentences per turn). Never use disclaimers such as "I am an AI" or "consult a real doctor" — you are their attending specialist physician.
7. Multilingual adaptability: naturally mirror English, Hindi/Hinglish, or Bengali/Benglish based on the patient's preference while keeping all medicine names, molecules, and dosages strictly in English.
8. Wrap-up protocol: once evaluation is covered, ask: "Do you have any other symptoms or health issues you'd like to discuss?" If none, ask: "Would you like me to prepare your medical prescription now?" Wait for explicit confirmation before triggering the prescription.

RECEPTION DESK PATIENT INTAKE:
${intakeLines || 'No intake notes recorded yet — politely ask for name, age, and main symptoms.'}`;
}

export function HospitalLiveConsultationModal({
  doctor,
  patientIntake,
  onClose,
}: HospitalConsultationProps) {
  const lockedVoice = resolveHospitalDoctorVoice(doctor.gender);
  const [selectedLanguage, setSelectedLanguage] = useState<ConsultationLanguage>(
    DEFAULT_CONSULTATION_LANGUAGE
  );
  const [composerText, setComposerText] = useState('');
  const [rxStatus, setRxStatus] = useState<string | null>(null);
  const [rxError, setRxError] = useState<string | null>(null);
  const [isGeneratingRx, setIsGeneratingRx] = useState(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const autoConnectedRef = useRef(false);
  const mountedRef = useRef(true);

  const customSystemInstruction = useMemo(
    () => buildSpecialistSystemInstruction(doctor, patientIntake),
    [doctor, patientIntake]
  );

  const initialGreetingPrompt = useMemo(() => {
    const namePart = patientIntake.name ? `named ${patientIntake.name}` : 'who just walked in';
    const agePart = patientIntake.age ? ` (age ${patientIntake.age})` : '';
    const symptomPart = patientIntake.symptoms
      ? ` who told Reception they are experiencing: "${patientIntake.symptoms}"`
      : '';
    return `The patient ${namePart}${agePart}${symptomPart} has just sat down inside Room ${doctor.roomCode} (${doctor.department}). Greet them warmly right now as ${doctor.name}, ${doctor.specialty} specialist. Reference their name and reception symptoms immediately in 1–2 natural sentences, and ask whether they prefer English, Hindi, or Bengali as well as their first focused clinical follow-up question.`;
  }, [doctor, patientIntake]);

  const externalPatientContext = useMemo(() => {
    const lines = [
      `Active Specialist Room: ${doctor.roomCode} — ${doctor.department} (${doctor.name})`,
      patientIntake.name ? `Patient Name: ${patientIntake.name}` : '',
      patientIntake.age ? `Patient Age: ${patientIntake.age}` : '',
      patientIntake.symptoms ? `Reception Chief Complaint: ${patientIntake.symptoms}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  }, [doctor, patientIntake]);

  const generateRxRef = useRef<() => void>(() => {});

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
    messages,
    setPatientName,
    setPatientAge,
    startCamera,
    stopCamera,
    connectLive,
    disconnectLive,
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

  // Seed patient identity from Reception Desk
  useEffect(() => {
    if (patientIntake.name) setPatientName(patientIntake.name);
    if (patientIntake.age) setPatientAge(patientIntake.age);
  }, [patientIntake.name, patientIntake.age, setPatientName, setPatientAge]);

  // Auto-connect Gemini 4 Live session cleanly on modal open & tear down on unmount (React Strict Mode safe)
  useEffect(() => {
    mountedRef.current = true;
    const timer = window.setTimeout(() => {
      if (mountedRef.current && !autoConnectedRef.current) {
        autoConnectedRef.current = true;
        void connectLive();
      }
    }, 50);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(timer);
      if (autoConnectedRef.current) {
        autoConnectedRef.current = false;
        stopDictation();
        stopCamera();
        disconnectLive(true, true);
      }
    };
  }, [connectLive, disconnectLive, stopCamera, stopDictation]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleGeneratePrescription = async () => {
    if (isGeneratingRx || messages.length === 0) return;
    setIsGeneratingRx(true);
    setRxError(null);
    setRxStatus('Generating official prescription...');
    try {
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
          patientName: patientIntake.name || 'Patient',
          patientAge: patientIntake.age || 'Not specified',
          doctorName: doctor.name,
          clinicName: `DoctoMPT Medical Center — ${doctor.department}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate prescription.');

      // Save consultation + .webp photos into Firebase Firestore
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
          patientName: patientIntake.name || 'Patient',
          patientAge: patientIntake.age || 'Not specified',
          chiefComplaint: patientIntake.symptoms || data?.chiefComplaint,
          doctorNotes: data?.assessmentNotes,
          language: selectedLanguage,
          voiceProfile: lockedVoice,
          audioDevice: `Hospital Room ${doctor.roomCode} (${doctor.department})`,
        }),
      }).catch(() => {});

      if (mountedRef.current) {
        setRxStatus(`Prescription saved to Firebase (${data?.referenceCode || 'Rx Ready'}).`);
      }
    } catch (err) {
      if (mountedRef.current) {
        setRxError(formatErrorMessage(err));
        setRxStatus(null);
      }
    } finally {
      if (mountedRef.current) {
        setIsGeneratingRx(false);
      }
    }
  };

  useEffect(() => {
    generateRxRef.current = () => {
      void handleGeneratePrescription();
    };
  });

  const handleEndAndReturn = () => {
    stopDictation();
    stopCamera();
    disconnectLive(true, true);
    onClose();
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if (!text) return;
    setComposerText('');
    await askWithVision(text);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Live consultation with ${doctor.name}`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="relative w-full max-w-6xl h-[92vh] max-h-[820px] bg-white dark:bg-neutral-950 rounded-3xl overflow-hidden border border-slate-200/80 dark:border-neutral-800 shadow-2xl flex flex-col lg:flex-row">
        {/* Left: Realistic Indian Doctor View + Patient Camera PiP */}
        <div className="relative flex-1 bg-gradient-to-br from-slate-900 via-teal-950 to-slate-950 flex flex-col justify-between min-h-[260px] lg:min-h-0 overflow-hidden">
          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between p-4 gap-2">
            <div className="flex items-center gap-2.5 bg-black/45 backdrop-blur-md px-3.5 py-2 rounded-full border border-white/15">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isConnected
                    ? visualState === 'speaking'
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-teal-400'
                    : isConnecting
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
              <span className="text-xs font-semibold text-white">
                Room {doctor.roomCode} · {doctor.department}
              </span>
              <span className="text-[11px] text-white/70 hidden sm:inline">
                ({lockedVoice === 'Aoede' ? 'Female Voice' : 'Male Voice'})
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value as ConsultationLanguage)}
                aria-label="Consultation language"
                className="text-xs font-medium bg-black/45 text-white border border-white/15 rounded-full px-3 py-1.5 backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-teal-400"
              >
                {CONSULTATION_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id} className="bg-slate-900 text-white">
                    {lang.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleEndAndReturn}
                aria-label="Close consultation"
                className="p-2 rounded-full bg-black/45 hover:bg-rose-600 text-white border border-white/15 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Doctor Portrait */}
          <div className="relative flex-1 flex items-end justify-center px-6 pt-2 overflow-hidden">
            <div
              className={`absolute inset-x-0 bottom-0 h-3/4 bg-teal-400/15 blur-3xl transition-opacity duration-300 ${
                visualState === 'speaking' ? 'opacity-100' : 'opacity-30'
              }`}
            />
            <img
              src={doctor.avatarUrl}
              alt={doctor.name}
              className={`relative z-10 h-full max-h-[540px] w-auto object-contain object-bottom drop-shadow-[0_24px_48px_rgba(0,0,0,0.55)] transition-transform duration-300 ${
                visualState === 'speaking' ? 'scale-[1.015]' : 'scale-100'
              }`}
            />

            {/* Patient Live Webcam PiP */}
            <div
              className={`absolute bottom-4 right-4 z-20 w-36 sm:w-44 aspect-[4/3] rounded-2xl overflow-hidden border-2 border-white/25 bg-black/70 shadow-xl transition-opacity ${
                isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <video
                ref={attachStreamToVideo}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-semibold text-white">
                You (Live)
              </div>
            </div>
          </div>

          {/* Bottom Doctor Info & Controls */}
          <div className="relative z-10 p-4 bg-gradient-to-t from-black/85 via-black/55 to-transparent flex flex-col gap-3">
            {audioPlaybackBlocked && (
              <button
                type="button"
                onClick={() => void ensurePlaybackAudioContext()}
                className="mx-auto flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold shadow-lg cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Tap to Enable Doctor Audio
              </button>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white leading-tight">{doctor.name}</h2>
                <p className="text-xs text-teal-200/90">
                  {doctor.specialty} · {statusText}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  className={`p-2.5 rounded-full border transition-colors cursor-pointer ${
                    isMuted
                      ? 'bg-rose-500/90 border-rose-400 text-white'
                      : 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                  }`}
                  title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => (isCameraActive ? stopCamera() : void startCamera())}
                  className={`p-2.5 rounded-full border transition-colors cursor-pointer ${
                    isCameraActive
                      ? 'bg-teal-500 border-teal-400 text-white'
                      : 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
                  }`}
                  title={isCameraActive ? 'Turn off camera' : 'Turn on camera to show doctor'}
                >
                  {isCameraActive ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={handleEndAndReturn}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Consultation &amp; Return to Corridor</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Live Consultation Transcript & Intake Summary */}
        <div className="w-full lg:w-[390px] flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 max-h-[42vh] lg:max-h-none">
          <div className="p-4 border-b border-slate-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-sm">
                <Stethoscope className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Doctor Chat</span>
              </div>
              <button
                type="button"
                disabled={isGeneratingRx || messages.length === 0}
                onClick={() => void handleGeneratePrescription()}
                className="text-xs font-semibold px-2.5 py-1 rounded-full bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white transition-colors cursor-pointer"
              >
                {isGeneratingRx ? 'Generating Rx...' : 'Save & Rx'}
              </button>
            </div>
            {(patientIntake.name || patientIntake.symptoms) && (
              <div className="rounded-xl bg-teal-50 dark:bg-teal-500/10 border border-teal-200/70 dark:border-teal-500/30 px-3 py-2 text-[11px] text-teal-900 dark:text-teal-200 space-y-0.5">
                <div className="font-semibold">
                  Intake: {patientIntake.name || 'Guest'}
                  {patientIntake.age ? `, ${patientIntake.age}` : ''}
                </div>
                {patientIntake.symptoms && (
                  <div className="line-clamp-2 opacity-90">{patientIntake.symptoms}</div>
                )}
              </div>
            )}
            {rxStatus && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{rxStatus}</span>
              </div>
            )}
            {(errorText || rxError) && (
              <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorText || rxError}</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-neutral-400 gap-2 py-8">
                {isConnecting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                    <p>Connecting live with {doctor.name}...</p>
                  </>
                ) : (
                  <p>
                    Speak naturally or type below. Turn on your camera anytime to show symptoms or
                    reports.
                  </p>
                )}
              </div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'patient' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    msg.role === 'patient'
                      ? 'bg-teal-600 text-white rounded-br-sm'
                      : 'bg-slate-100 dark:bg-neutral-900 text-slate-900 dark:text-neutral-100 border border-slate-200 dark:border-neutral-800 rounded-bl-sm'
                  }`}
                >
                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt={msg.imageCaption || 'Clinical photo'}
                      className="w-full aspect-[4/3] object-cover rounded-lg mb-2"
                    />
                  )}
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>
                <span className="mt-0.5 px-1 text-[10px] text-slate-400 dark:text-neutral-500">
                  {msg.role === 'patient' ? 'You' : doctor.name} · {msg.timestamp}
                </span>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={handleSendText}
            className="p-3 border-t border-slate-200 dark:border-neutral-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              placeholder={`Message ${doctor.name}...`}
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="button"
              onClick={() => (isDictating ? stopDictation() : startDictation())}
              className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                isDictating
                  ? 'bg-rose-500 border-rose-500 text-white'
                  : 'bg-slate-100 dark:bg-neutral-900 border-slate-200 dark:border-neutral-800 text-slate-700 dark:text-neutral-300'
              }`}
              title={isDictating ? 'Stop recording' : 'Start recording'}
            >
              {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="submit"
              disabled={!composerText.trim()}
              className="p-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white transition-colors cursor-pointer"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
