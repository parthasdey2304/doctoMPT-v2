'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Behavior,
  FunctionResponseScheduling,
  GoogleGenAI,
  Modality,
  Type,
} from '@google/genai';
import { DoctorVisualState, PrescriptionData } from '@/types/consultation';
import {
  DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  buildSystemInstructionWithLanguage,
  getGreetingPrompt,
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import { MouthPose, SpeechLipSync, TextLipSync } from '@/lib/lip-sync';
import { buildChatReconnectContext } from '@/lib/patient-memory';

export interface LiveDoctorMessage {
  id: string;
  role: 'doctor' | 'patient';
  text: string;
  timestamp: string;
  imagePreview?: string;
  imageFormat?: 'webp' | 'jpeg' | 'png';
  imageCaption?: string;
  source?: 'live' | 'vision';
  kind?: 'text' | 'prescription' | 'snapshot';
  prescription?: PrescriptionData;
  isInterim?: boolean;
}

interface UseLiveDoctorOptions {
  customApiKey?: string;
  consultationLanguage?: ConsultationLanguage;
  frameIntervalMs?: number;
  voiceName?: 'Charon' | 'Aoede';
  customSystemInstruction?: string;
  initialGreetingPrompt?: string;
  /** When false, connects silently in standby without auto-greeting or unmuting mic. */
  autoGreet?: boolean;
  /** Optional additional function declarations (e.g., receptionist routing tool). */
  extraTools?: any[];
  /** Optional handler for extraTools calls. Return { handled: true, response } to reply. */
  onCustomToolCall?: (call: {
    id?: string;
    name: string;
    args?: Record<string, any>;
  }) => { handled: boolean; response?: Record<string, any>; scheduling?: FunctionResponseScheduling } | void;
  externalPatientContext?: string;
  activePrescription?: PrescriptionData | null;
  onPrescriptionRequested?: (reason?: string) => void;
}

const LIVE_DOCTOR_SYSTEM_INSTRUCTION = `You are the Doctor conducting a real-time LIVE video and voice medical consultation, just like a live visual attending physician. Always introduce yourself by saying "Hi, I am the Doctor" and never pronounce "DoctoMPT" out loud.
The patient is showing you what is going on with themselves through their camera right now (e.g., skin rash, redness, cut, wound, swelling, eye, throat, medicine strip, or prescription).

Follow these clinical consultation guidelines:
1. When the session starts, greet the patient warmly in 1-2 short sentences, ask for their name and age if not yet known, and invite them to turn on their camera and show you what is going on.
2. Actively look at the video frames being sent to you and respond directly to what you see in real time. If the view is blurry, dark, or too far away, kindly ask them to move closer or hold steady in better lighting.
3. Ask focused follow-up questions one at a time (duration, pain/itching, fever, allergies, medications).
4. Keep spoken responses concise (2 to 3 natural sentences). Avoid markdown or long lists.
5. Mention clear warning signs requiring urgent in-person care when relevant.
6. WRAP-UP & PRESCRIPTION PROTOCOL (MANDATORY):
   - Once you have examined their issue and answered their questions, ask: "Do you have any other symptoms or health issues you'd like to discuss?"
   - If the patient says no / nothing else, immediately ask: "Would you like me to prepare your medical prescription now?"
   - When the patient confirms (e.g., "yes", "sure", "haan", "bana do"), warmly reply: "Certainly, I am preparing and downloading your medical prescription right now." so the clinical system generates and downloads their PDF prescription immediately.`;

const LIVE_DOCTOR_SYSTEM_AWARENESS = `

LIVE DOCTOR PLATFORM CAPABILITIES & RULES (YOU ARE FULLY AWARE OF THESE ON-SCREEN TOOLS):
1. You run in real time on the Live Doctor workspace (gemini-4-live for voice + live video vision, paired with gemini-3.5-flash-lite for official PDF prescription generation).
2. TURN ON CAMERA BUTTON: Whenever the patient mentions ANY visible, physical, or external issue (such as a scratch, cut, wound, scar, rash, redness, swelling, boil, bite, burn, eye, throat, tongue, skin mark, joint swelling, bruise, medicine strip, bottle, or printed paper), you MUST explicitly ask them to click the "Turn On Camera" button on screen and hold it up clearly so you can examine it live right now.
3. REAL-TIME VISION & SCREEN INSPECTION: Once their camera is turned on, you continuously receive live video frames showing what is happening on their side (or on their screen if they show it). Actively describe what you observe and guide them to adjust angle, distance, or lighting if unclear.
4. PHOTO CAPTURE TOOL (capture_patient_photo): When the patient's camera is ON and you want to save a clear clinical photo of what they are showing (for example, a wound, scratch, rash, swelling, eye, throat, or medicine strip), call the \`capture_patient_photo\` tool with a short clinical \`reason\` caption. It silently saves the image in .webp format inside Doctor Chat in the background where both of you can tap to zoom in and view it. Keep speaking your current sentence smoothly without stopping, pausing, or restarting to announce the capture separately; weave in a brief natural mention only if helpful. If the camera is not on yet, do NOT call the tool — ask them to click "Turn On Camera" first.
5. ON-SCREEN DOCUMENT UPLOAD BUTTONS (TOP OF DOCTOR CHAT):
   - "Upload Doctor Rx": Ask patients who visited a physical doctor or clinic before to upload their previous handwritten prescription (PDF or image) here for OCR review.
   - "Upload Lab & Tests": Ask patients who have blood tests, X-rays, scans, or lab reports to upload them (PDF or image) here for clinical review.
6. STRICT PRESCRIPTION CONFIRMATION GATE & TOOL (generate_prescription):
   - Do NOT prepare, generate, or call \`generate_prescription\` until EITHER:
     (a) you explicitly asked "Would you like me to prepare your medical prescription now?" AND the patient explicitly replied YES (e.g., "yes", "yes please", "sure", "haan", "bana do"), OR
     (b) the patient directly asks you to make, create, generate, give, or download their prescription right now.
   - When confirmed or directly requested, call the \`generate_prescription\` tool immediately and warmly reply: "Certainly, I am preparing and downloading your medical prescription right now."
   - If the patient says "no", "no, it's okay", "not yet", "maybe later", or declines in any way, do NOT call \`generate_prescription\` and respect their decision immediately.
   - Never say "DoctoMPT" out loud; always refer to yourself as "the Doctor" ("Hi, I am the Doctor").
7. PATIENT MEMORY, RECONNECT CONTINUITY & FIREBASE HISTORY TOOL (get_patient_history):
   - As soon as a patient shares their name (and optionally age), OR asks whether you remember their earlier conversation/visit, OR says you reconnected, call the \`get_patient_history\` tool with their \`patient_name\` and \`patient_age\` to fetch their past consultations, Doctor Chat history, saved .webp clinical photos, symptoms, and prescriptions from Firebase Firestore.
   - If the patient has previous consultations matching their name/age, greet them warmly as a returning patient, summarize relevant prior details accurately, and connect anything common or recurring between their past visit and today's complaint (including asking how they responded to earlier medicines or photos).
   - If your system instructions already include CURRENT CONSULTATION MEMORY or PATIENT PAST MEDICAL HISTORY, use it directly and accurately — NEVER claim that you lost their previous symptoms or record when it is available above.`;

const CAPTURE_PATIENT_PHOTO_TOOL = {
  name: 'capture_patient_photo',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Silently captures a still clinical photo in .webp format from the patient live camera feed in the background and shows it inside Doctor Chat as a clickable image card without interrupting your speech. Only call this when the patient camera is currently on and displaying a symptom, wound, scratch, rash, swelling, eye, throat, or medicine strip.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description:
          'Short clinical caption describing what is being captured (e.g., Scratch on right hand, Throat redness, Medicine strip).',
      },
    },
    required: ['reason'],
  },
};

const GENERATE_PRESCRIPTION_TOOL = {
  name: 'generate_prescription',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Triggers generation and automatic PDF download of the patient official medical prescription from the consultation transcript. Call ONLY when the patient explicitly confirms YES to preparing the prescription OR directly asks you to make/generate/give their prescription right now. Never call if the patient declined or said not yet.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description:
          'Brief note of patient confirmation (e.g., Patient confirmed yes to prescription offer, or Patient directly requested prescription).',
      },
    },
  },
};

const GET_PATIENT_HISTORY_TOOL = {
  name: 'get_patient_history',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Looks up the patient previous consultations, Doctor Chat notes, saved .webp clinical photo captions, symptoms, and prescriptions from Firebase Firestore using their name and optional age. Call immediately once the patient gives their name/age or asks whether you remember a previous visit or earlier symptoms.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      patient_name: {
        type: Type.STRING,
        description: 'The patient full name or first name (e.g., Parth, Rahul Sharma).',
      },
      patient_age: {
        type: Type.STRING,
        description: 'Optional patient age (e.g., 22, 34 years).',
      },
    },
    required: ['patient_name'],
  },
};

const RX_CONFIRM_PHRASE_RE =
  /\b(?:preparing|generating|creating|putting\s+together|issuing)\s+(?:and\s+downloading\s+)?your\s+(?:official\s+)?(?:medical\s+)?prescription\b/i;

/** Strips leaked malformed UI/tool JSON fragments (e.g. `focusable": false}], "type": "Button"}`) from live output text. */
function sanitizeDoctorTranscript(raw: string): string {
  return raw
    // Cut at leaked JSON property suffixes appended to a spoken sentence (no opening brace)
    .replace(/\s*[a-zA-Z_][a-zA-Z0-9_]*":\s*(?:true|false|null|-?\d+|"[^"]*"|\[|\{)[\s\S]*$/g, '')
    // Remove stray inline JSON object/array blocks mentioning UI/tool keys
    .replace(/\s*[\[{][^\]\}]*"(?:type|focusable|button|tool|action|name)"\s*:[\s\S]*$/gi, '')
    // Remove trailing unmatched JSON bracket/brace junk
    .replace(/\s*[}\]]+\s*$/g, '')
    .trimStart();
}

export function useLiveDoctor({
  customApiKey = '',
  consultationLanguage = DEFAULT_CONSULTATION_LANGUAGE,
  frameIntervalMs = 1000,
  voiceName = 'Charon',
  customSystemInstruction,
  initialGreetingPrompt,
  autoGreet = true,
  extraTools,
  onCustomToolCall,
  externalPatientContext = '',
  activePrescription = null,
  onPrescriptionRequested,
}: UseLiveDoctorOptions = {}) {
  // Connection & session state
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isAnalyzingSnapshot, setIsAnalyzingSnapshot] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [statusText, setStatusText] = useState('Ready — turn on your camera or start Live Doctor');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [visualState, setVisualState] = useState<DoctorVisualState>('idle');

  // Camera state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('user');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>('');
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>('');
  const [cameraSignalState, setCameraSignalState] = useState<'off' | 'checking' | 'live' | 'blank'>('off');
  const [isStreamingFrames, setIsStreamingFrames] = useState(true);
  const [framesSent, setFramesSent] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Audio levels
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [speakRepliesInVisionMode, setSpeakRepliesInVisionMode] = useState(true);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const localTtsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const pendingPcmByteRef = useRef<number | null>(null);
  const disconnectRef = useRef<(silent?: boolean, clearResumption?: boolean) => void>(() => {});
  const stopCameraRef = useRef<() => void>(() => {});
  const prefetchedTokenRef = useRef<{ token: string; expiresAt: number; apiKey: string } | null>(
    null
  );
  const prefetchInFlightRef = useRef<Promise<string | null> | null>(null);
  const connectAttemptIdRef = useRef<number>(0);
  const resumptionHandleRef = useRef<string | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const recognitionRef = useRef<any>(null);
  const recognitionActiveRef = useRef<boolean>(false);
  const speechWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geminiHasUserDeltaRef = useRef<boolean>(false);
  const [isDictating, setIsDictating] = useState(false);
  const isDictatingRef = useRef<boolean>(false);
  const dictationTextRef = useRef<string>('');
  const dictationMsgIdRef = useRef<string | null>(null);
  const onDictationChangeRef = useRef<((text: string) => void) | undefined>(undefined);
  const restartRecTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPrescriptionRequestedRef = useRef<((reason?: string) => void) | undefined>(
    onPrescriptionRequested
  );
  useEffect(() => {
    onPrescriptionRequestedRef.current = onPrescriptionRequested;
  }, [onPrescriptionRequested]);
  const takeClinicalSnapshotRef = useRef<
    (
      reason?: string,
      actor?: 'doctor' | 'patient'
    ) => { ok: boolean; caption?: string; dataUrl?: string; reason?: string }
  >(() => ({ ok: false, reason: 'camera_off' }));

  // Lip sync: Gemini Live audio is analysed directly, browser TTS is derived from its text
  const [speechLipSync] = useState(() => new SpeechLipSync());
  const [textLipSync] = useState(() => new TextLipSync());

  /** Mouth shape for the sound leaving the speakers right now (polled by the avatar every frame) */
  const getMouthPose = useCallback((): MouthPose => {
    const ctx = audioContextRef.current;
    if (ctx && activeSourcesRef.current.length > 0) {
      // Subtract device latency (large on Bluetooth); lips lead the sound slightly, as in real speech
      const latency = ctx.outputLatency || ctx.baseLatency || 0;
      return speechLipSync.sample(ctx.currentTime - latency + 0.03);
    }
    return textLipSync.sample(performance.now() / 1000);
  }, [speechLipSync, textLipSync]);

  // Conversation transcript
  const [messages, setMessages] = useState<LiveDoctorMessage[]>([]);
  const messagesRef = useRef<LiveDoctorMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const patientNameRef = useRef('');
  const patientAgeRef = useRef('');
  const voiceNameRef = useRef<'Charon' | 'Aoede'>(voiceName);
  const customSystemInstructionRef = useRef(customSystemInstruction);
  const initialGreetingPromptRef = useRef(initialGreetingPrompt);
  const autoGreetRef = useRef(autoGreet);
  const extraToolsRef = useRef(extraTools);
  const onCustomToolCallRef = useRef(onCustomToolCall);
  const externalPatientContextRef = useRef(externalPatientContext);
  const activePrescriptionRef = useRef<PrescriptionData | null>(activePrescription);
  const [loadedHistorySummary, setLoadedHistorySummary] = useState('');
  const loadedHistorySummaryRef = useRef('');
  useEffect(() => {
    voiceNameRef.current = voiceName;
  }, [voiceName]);
  useEffect(() => {
    customSystemInstructionRef.current = customSystemInstruction;
  }, [customSystemInstruction]);
  useEffect(() => {
    initialGreetingPromptRef.current = initialGreetingPrompt;
  }, [initialGreetingPrompt]);
  useEffect(() => {
    autoGreetRef.current = autoGreet;
  }, [autoGreet]);
  useEffect(() => {
    extraToolsRef.current = extraTools;
  }, [extraTools]);
  useEffect(() => {
    onCustomToolCallRef.current = onCustomToolCall;
  }, [onCustomToolCall]);
  useEffect(() => {
    patientNameRef.current = patientName;
  }, [patientName]);
  useEffect(() => {
    patientAgeRef.current = patientAge;
  }, [patientAge]);
  useEffect(() => {
    externalPatientContextRef.current = externalPatientContext;
  }, [externalPatientContext]);
  useEffect(() => {
    activePrescriptionRef.current = activePrescription;
  }, [activePrescription]);
  useEffect(() => {
    loadedHistorySummaryRef.current = loadedHistorySummary;
  }, [loadedHistorySummary]);

  // DOM & WebRTC/Audio refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const signalCheckTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const triedDeviceIdsRef = useRef<Set<string>>(new Set());
  const isFlippingCameraRef = useRef(false);
  const rxTriggeredForTurnRef = useRef(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const frameTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Always attach the live MediaStream whenever a <video> node mounts or swaps
  const attachStreamToVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (!el) return;
    const stream = cameraStreamRef.current;
    if (stream && stream.active) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = true;
      el.playsInline = true;
      el.play().catch(() => {});
    } else if (!stream && el.srcObject) {
      el.srcObject = null;
    }
  }, []);

  const clearSignalTimers = useCallback(() => {
    signalCheckTimersRef.current.forEach((t) => clearTimeout(t));
    signalCheckTimersRef.current = [];
  }, []);

  // Re-attach live stream whenever camera state changes or layout transitions
  useEffect(() => {
    if (isCameraActive && videoRef.current && cameraStreamRef.current) {
      attachStreamToVideo(videoRef.current);
    }
  }, [isCameraActive, selectedVideoDeviceId, cameraFacingMode, attachStreamToVideo]);

  const sessionRef = useRef<any>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextPlayTimeRef = useRef<number>(0);

  const isMutedRef = useRef(isMuted);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const isDoctorSpeakingRef = useRef(false);
  const isStreamingFramesRef = useRef(isStreamingFrames);
  useEffect(() => {
    isStreamingFramesRef.current = isStreamingFrames;
  }, [isStreamingFrames]);

  const currentDoctorTurnRef = useRef('');
  const currentDoctorMsgIdRef = useRef<string | null>(null);
  const currentUserTurnRef = useRef('');
  const currentUserMsgIdRef = useRef<string | null>(null);

  // Speak short reply via browser SpeechSynthesis in Snapshot / Vision Q&A mode (drives Three.js mouth level!)
  const speakTextLocal = useCallback(
    (text: string) => {
      if (!speakRepliesInVisionMode || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        if (localTtsIntervalRef.current) {
          clearInterval(localTtsIntervalRef.current);
          localTtsIntervalRef.current = null;
        }
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.onstart = () => {
          setVisualState('speaking');
          textLipSync.start(text, performance.now() / 1000);
          localTtsIntervalRef.current = setInterval(() => {
            setSpeakerLevel(textLipSync.sample(performance.now() / 1000).energy);
          }, 90);
        };
        utterance.onboundary = (e) => {
          if (e.name !== 'sentence') textLipSync.boundary(e.charIndex, performance.now() / 1000);
        };
        const finishTts = () => {
          if (localTtsIntervalRef.current) {
            clearInterval(localTtsIntervalRef.current);
            localTtsIntervalRef.current = null;
          }
          textLipSync.stop();
          setSpeakerLevel(0);
          setVisualState('idle');
        };
        utterance.onend = finishTts;
        utterance.onerror = finishTts;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS failures silently
      }
    },
    [speakRepliesInVisionMode, textLipSync]
  );

  // Stop local TTS
  const stopLocalSpeech = useCallback(() => {
    if (localTtsIntervalRef.current) {
      clearInterval(localTtsIntervalRef.current);
      localTtsIntervalRef.current = null;
    }
    textLipSync.stop();
    setSpeakerLevel(0);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }, [textLipSync]);

  // Capture current video frame as resized JPEG base64 (used for fast Gemini Live WebSocket video frames)
  const captureFrameBase64 = useCallback((maxWidth = 640, quality = 0.72): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }

    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return dataUrl;
  }, []);

  // Capture current video frame as high-clarity .webp data URL for Doctor Chat storage & lightbox preview
  const captureFrameWebp = useCallback((maxWidth = 960, quality = 0.85): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }

    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl && webpUrl.startsWith('data:image/webp')) {
      return webpUrl;
    }
    return canvas.toDataURL('image/jpeg', quality);
  }, []);

  // Capture & save a .webp clinical photo directly into Doctor Chat (used by Gemini Live tool call or manual button)
  const takeClinicalSnapshot = useCallback(
    (
      reason?: string,
      actor: 'doctor' | 'patient' = 'doctor'
    ): { ok: boolean; caption?: string; dataUrl?: string; reason?: string } => {
      if (!cameraStreamRef.current || !cameraStreamRef.current.active) {
        return { ok: false, reason: 'camera_off' };
      }

      const webpDataUrl = captureFrameWebp(960, 0.85);
      if (!webpDataUrl) {
        return { ok: false, reason: 'no_frame' };
      }

      const caption =
        (reason || '').trim() ||
        (actor === 'doctor' ? 'Clinical examination photo' : 'Camera snapshot');
      const isWebp = webpDataUrl.startsWith('data:image/webp');
      const ts = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `ld_snap_${Date.now()}`,
          role: actor,
          kind: 'snapshot',
          text:
            actor === 'doctor'
              ? `Saved photo for examination: ${caption}`
              : caption,
          timestamp: ts,
          imagePreview: webpDataUrl,
          imageFormat: isWebp ? 'webp' : 'jpeg',
          imageCaption: caption,
          source: 'live',
        },
      ]);

      // Only push an extra frame when the patient explicitly clicks Save .webp;
      // during a doctor tool call the live loop is already streaming frames, so sending another mid-turn interrupts speech.
      if (actor === 'patient' && sessionRef.current) {
        try {
          const jpegFrame = captureFrameBase64(768, 0.78);
          if (jpegFrame) {
            const base64Jpeg = jpegFrame.replace(/^data:image\/jpeg;base64,/, '');
            sessionRef.current.sendRealtimeInput({
              video: { data: base64Jpeg, mimeType: 'image/jpeg' },
            });
            setFramesSent((prev) => prev + 1);
          }
        } catch {
          // Socket may be closing
        }
      }

      return { ok: true, caption, dataUrl: webpDataUrl };
    },
    [captureFrameBase64, captureFrameWebp]
  );

  useEffect(() => {
    takeClinicalSnapshotRef.current = takeClinicalSnapshot;
  }, [takeClinicalSnapshot]);

  // Enumerate all available video input devices (internal webcam, OBS Virtual Camera, Phone Link, USB cams, etc.)
  const refreshVideoDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cameras);
      return cameras;
    } catch {
      return [];
    }
  }, []);

  // Load saved camera preference, pick laptop default ('user') vs mobile ('environment'), and watch hot-plugs
  useEffect(() => {
    const isPhoneOrTablet =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');
    setCameraFacingMode(isPhoneOrTablet ? 'environment' : 'user');

    try {
      const savedCameraId = localStorage.getItem('doctompt_live_camera_id');
      if (savedCameraId) {
        setSelectedVideoDeviceId(savedCameraId);
      }
    } catch {
      // Ignore
    }

    refreshVideoDevices();

    const handleDeviceChange = () => {
      refreshVideoDevices();
    };
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    }
  }, [refreshVideoDevices]);

  // Helper: check if the current <video> element is actually outputting visible non-black frames
  const sampleVideoHasLiveSignal = useCallback((): boolean => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return false;
    }
    try {
      const probe = document.createElement('canvas');
      probe.width = 32;
      probe.height = 18;
      const pCtx = probe.getContext('2d', { willReadFrequently: true });
      if (!pCtx) return true;
      pCtx.drawImage(video, 0, 0, 32, 18);
      const data = pCtx.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      let min = 255;
      let max = 0;
      for (let i = 0; i < data.length; i += 4) {
        const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        sum += luma;
        if (luma < min) min = luma;
        if (luma > max) max = luma;
      }
      const avg = sum / (32 * 18);
      return avg > 2.5 || max - min > 6;
    } catch {
      return true;
    }
  }, []);

  // Helper: pick the best built-in laptop webcam when no explicit device is selected
  const pickPreferredDesktopCamera = useCallback(
    (cameras: MediaDeviceInfo[], excludeIds: Set<string>): MediaDeviceInfo | undefined => {
      const available = cameras.filter((c) => c.deviceId && !excludeIds.has(c.deviceId));
      if (available.length === 0) return undefined;
      const isVirtual = (label: string) =>
        /obs|virtual|snap|manycam|broadcast|droidcam|iriun|phone link|link to windows|camo/i.test(
          label
        );
      const isBuiltIn = (label: string) =>
        /integrated|internal|built-?in|facetime|webcam|hd camera|hp |dell |lenovo |asus |acer |surface |front/i.test(
          label
        );

      return (
        available.find((c) => isBuiltIn(c.label) && !isVirtual(c.label)) ||
        available.find((c) => c.label && !isVirtual(c.label)) ||
        available[0]
      );
    },
    []
  );

  // Start camera stream (prefers laptop webcam on desktop, re-attaches stream reliably, and verifies live pixels!)
  const startCamera = useCallback(
    async (
      facing: 'environment' | 'user' = cameraFacingMode,
      explicitDeviceId?: string,
      isAutoFallback = false
    ): Promise<boolean> => {
      setCameraError(null);
      clearSignalTimers();

      if (!isAutoFallback) {
        triedDeviceIdsRef.current.clear();
      }

      try {
        const hadStream = Boolean(cameraStreamRef.current);
        if (cameraStreamRef.current) {
          cameraStreamRef.current.getTracks().forEach((t) => t.stop());
          cameraStreamRef.current = null;
        }
        // On Android/iOS, give camera HAL a brief moment to release the previous sensor before opening the opposite lens
        if (hadStream) {
          await new Promise((resolve) => setTimeout(resolve, 220));
        }

        const isDesktop =
          typeof navigator !== 'undefined' &&
          !/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');

        let deviceIdToUse =
          explicitDeviceId !== undefined ? explicitDeviceId : selectedVideoDeviceId;

        // On desktop, when no explicit device is chosen, prefer the built-in laptop webcam over idle virtual cameras
        if (isDesktop && !deviceIdToUse && explicitDeviceId === undefined) {
          const existingCams = await refreshVideoDevices();
          const preferred = pickPreferredDesktopCamera(existingCams, triedDeviceIdsRef.current);
          if (preferred?.deviceId) {
            deviceIdToUse = preferred.deviceId;
          }
        }

        const buildConstraints = (
          useExactFacing: boolean,
          devId: string
        ): MediaTrackConstraints => {
          const c: MediaTrackConstraints = isDesktop
            ? { width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 720 }, height: { ideal: 1280 } };
          if (devId) {
            c.deviceId = { exact: devId };
          } else if (isDesktop) {
            c.facingMode = { ideal: 'user' };
          } else {
            c.facingMode = useExactFacing ? { exact: facing } : { ideal: facing };
          }
          return c;
        };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: buildConstraints(!isDesktop && !deviceIdToUse, deviceIdToUse),
            audio: false,
          });
        } catch (firstErr) {
          // Fallback chain for mobile browsers:
          // - with explicit deviceId: retry plain deviceId without resolution constraints
          // - without deviceId: exact facingMode -> ideal facingMode -> plain facingMode without resolution
          if (!isDesktop && deviceIdToUse) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: deviceIdToUse } },
              audio: false,
            });
          } else if (!isDesktop && !deviceIdToUse) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facing } },
                audio: false,
              });
            } catch {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: facing },
                audio: false,
              });
            }
          } else {
            throw firstErr;
          }
        }

        cameraStreamRef.current = stream;

        const activeTrack = stream.getVideoTracks()[0];
        const settings = activeTrack?.getSettings?.();
        const activeDeviceId = settings?.deviceId || deviceIdToUse || '';
        const label = activeTrack?.label || (isDesktop ? 'Laptop Camera' : 'Camera');
        const reportedFacing =
          settings?.facingMode === 'user' || settings?.facingMode === 'environment'
            ? settings.facingMode
            : /front|user|selfie/i.test(label)
            ? 'user'
            : /back|rear|environment/i.test(label)
            ? 'environment'
            : facing;

        if (activeDeviceId) {
          triedDeviceIdsRef.current.add(activeDeviceId);
          setSelectedVideoDeviceId(activeDeviceId);
        }
        setActiveCameraLabel(label);
        setCameraSignalState('checking');
        setIsCameraActive(true);
        setCameraFacingMode(reportedFacing);

        // Attach stream immediately to current <video> if mounted
        attachStreamToVideo(videoRef.current);

        // Re-enumerate so browsers populate full device labels after permission is granted
        const updatedCams = await refreshVideoDevices();

        // Schedule live-pixel verification so we never silently show a black camera box
        const verifySignal = async (attempt: number) => {
          if (cameraStreamRef.current !== stream) return;
          // Ensure playback stays attached after any Stage 2 -> Stage 3 transition
          attachStreamToVideo(videoRef.current);

          if (sampleVideoHasLiveSignal()) {
            setCameraSignalState('live');
            return;
          }

          if (attempt < 3) {
            const nextTimer = setTimeout(() => verifySignal(attempt + 1), 650);
            signalCheckTimersRef.current.push(nextTimer);
            return;
          }

          // After ~2s still no visible frame: on desktop automatically try another real camera if available
          // (Skip auto-switching on mobile so a slow-warming front lens never jumps back to the rear camera)
          if (isDesktop) {
            const nextCam = pickPreferredDesktopCamera(updatedCams, triedDeviceIdsRef.current);
            if (nextCam?.deviceId && !triedDeviceIdsRef.current.has(nextCam.deviceId)) {
              await startCamera(facing, nextCam.deviceId, true);
              return;
            }
          }

          setCameraSignalState('blank');
        };

        const firstTimer = setTimeout(() => verifySignal(1), 500);
        signalCheckTimersRef.current.push(firstTimer);

        return true;
      } catch (err: unknown) {
        // If a saved deviceId is no longer available, automatically fall back to default webcam
        if (explicitDeviceId === undefined && selectedVideoDeviceId) {
          setSelectedVideoDeviceId('');
          try {
            localStorage.removeItem('doctompt_live_camera_id');
          } catch {
            // Ignore
          }
          return startCamera(facing, '', true);
        }
        const message = formatErrorMessage(err);
        setCameraError(
          message || 'Could not access camera. Please allow camera permission in your browser.'
        );
        setCameraSignalState('off');
        setIsCameraActive(false);
        return false;
      }
    },
    [
      attachStreamToVideo,
      cameraFacingMode,
      clearSignalTimers,
      pickPreferredDesktopCamera,
      refreshVideoDevices,
      sampleVideoHasLiveSignal,
      selectedVideoDeviceId,
    ]
  );

  // Stop camera stream
  const stopCamera = useCallback(() => {
    clearSignalTimers();
    if (frameTimerRef.current) {
      clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setActiveCameraLabel('');
    setCameraSignalState('off');
    setIsCameraActive(false);
  }, [clearSignalTimers]);

  // Cycle directly to the next available camera device (handy when current feed is blank/virtual)
  const tryNextCamera = useCallback(async () => {
    const cams = await refreshVideoDevices();
    if (cams.length <= 1) {
      await startCamera(cameraFacingMode, '');
      return;
    }
    const currentIdx = cams.findIndex((c) => c.deviceId === selectedVideoDeviceId);
    const nextCam = cams[(currentIdx + 1) % cams.length];
    if (nextCam?.deviceId) {
      setSelectedVideoDeviceId(nextCam.deviceId);
      try {
        localStorage.setItem('doctompt_live_camera_id', nextCam.deviceId);
      } catch {
        // Ignore
      }
      await startCamera(cameraFacingMode, nextCam.deviceId);
    }
  }, [cameraFacingMode, refreshVideoDevices, selectedVideoDeviceId, startCamera]);

  // Flip between front and rear camera reliably on Android & iOS (matches device labels + exact facingMode fallback + restore on failure)
  const flipCamera = useCallback(async () => {
    if (isFlippingCameraRef.current) return;
    isFlippingCameraRef.current = true;
    try {
      const currentTrack = cameraStreamRef.current?.getVideoTracks?.()[0];
      const currentSettings = currentTrack?.getSettings?.();
      const currentLabel = currentTrack?.label || '';
      const prevDeviceId = currentSettings?.deviceId || selectedVideoDeviceId || '';
      const prevFacing: 'user' | 'environment' =
        currentSettings?.facingMode === 'user' || currentSettings?.facingMode === 'environment'
          ? currentSettings.facingMode
          : /front|user|selfie|face/i.test(currentLabel)
          ? 'user'
          : /back|rear|environment|world|main/i.test(currentLabel)
          ? 'environment'
          : cameraFacingMode;

      const nextFacing: 'user' | 'environment' =
        prevFacing === 'environment' ? 'user' : 'environment';

      // Enumerate available video inputs so we can pick the true opposite physical lens when browsers ignore facingMode
      const cams = await refreshVideoDevices();
      const targetPattern =
        nextFacing === 'user'
          ? /front|user|selfie|face/i
          : /back|rear|environment|world|main/i;

      const matchingByLabel = cams.find(
        (c) =>
          c.deviceId &&
          c.deviceId !== prevDeviceId &&
          targetPattern.test(c.label || '')
      );
      const otherCam = cams.find(
        (c) =>
          c.deviceId &&
          c.deviceId !== prevDeviceId &&
          c.deviceId !== matchingByLabel?.deviceId
      );

      setSelectedVideoDeviceId('');
      try {
        localStorage.removeItem('doctompt_live_camera_id');
      } catch {
        // Ignore
      }

      // Deduplicated candidate order: label-matched opposite lens -> facingMode (exact->ideal->plain) -> any other lens
      const candidates: string[] = [];
      const seen = new Set<string>();
      const pushCandidate = (id: string) => {
        if (seen.has(id)) return;
        seen.add(id);
        candidates.push(id);
      };
      if (matchingByLabel?.deviceId) pushCandidate(matchingByLabel.deviceId);
      pushCandidate('');
      if (otherCam?.deviceId) pushCandidate(otherCam.deviceId);

      for (const candidateId of candidates) {
        const ok = await startCamera(nextFacing, candidateId, candidateId !== candidates[0]);
        if (ok) return;
      }

      // If every opposite-lens attempt failed, restore the previous working camera instead of leaving the feed off
      if (prevDeviceId || prevFacing) {
        await startCamera(prevFacing, prevDeviceId, true);
      }
    } finally {
      isFlippingCameraRef.current = false;
    }
  }, [cameraFacingMode, refreshVideoDevices, selectedVideoDeviceId, startCamera]);

  // Switch to a specific camera device (Google Meet style: internal, OBS, Windows Phone Link, USB cam)
  const selectCamera = useCallback(
    async (deviceId: string) => {
      setSelectedVideoDeviceId(deviceId);
      try {
        if (deviceId) {
          localStorage.setItem('doctompt_live_camera_id', deviceId);
        } else {
          localStorage.removeItem('doctompt_live_camera_id');
        }
      } catch {
        // Ignore
      }
      await startCamera(cameraFacingMode, deviceId);
    },
    [cameraFacingMode, startCamera]
  );

  // Stop audio contexts and streams
  const stopAudio = useCallback(() => {
    activeSourcesRef.current.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore
      }
    });
    activeSourcesRef.current = [];
    speechLipSync.clear();

    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }

    if (restartRecTimerRef.current) {
      clearTimeout(restartRecTimerRef.current);
      restartRecTimerRef.current = null;
    }

    if (recognitionRef.current) {
      recognitionActiveRef.current = false;
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    isDictatingRef.current = false;
    setIsDictating(false);
    dictationTextRef.current = '';
    dictationMsgIdRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      workletNodeRef.current = null;
    }

    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
        scriptProcessorRef.current.onaudioprocess = null;
      } catch {
        // Ignore
      }
      scriptProcessorRef.current = null;
    }

    if (masterGainRef.current) {
      try {
        masterGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      masterGainRef.current = null;
    }
    pendingPcmByteRef.current = null;

    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    if (micAudioContextRef.current && micAudioContextRef.current.state !== 'closed') {
      micAudioContextRef.current.close().catch(() => {});
      micAudioContextRef.current = null;
    }

    isDoctorSpeakingRef.current = false;
    setMicLevel(0);
    setSpeakerLevel(0);
  }, [speechLipSync]);

  // Handle Gemini Live barge-in interruption
  const handleInterruption = useCallback(() => {
    activeSourcesRef.current.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore
      }
    });
    activeSourcesRef.current = [];
    speechLipSync.clear();
    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    isDoctorSpeakingRef.current = false;
    if (micStreamRef.current && !isMutedRef.current) {
      micStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
    }
    if (recognitionActiveRef.current && recognitionRef.current && !isMutedRef.current) {
      try {
        recognitionRef.current.start();
      } catch {
        // Already running
      }
    }
    if (audioContextRef.current) {
      nextPlayTimeRef.current = audioContextRef.current.currentTime;
    }
    setSpeakerLevel(0);
    setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
  }, [speechLipSync]);

  // Explicitly unlock AudioContext on user click so Edge/Chrome/Firefox/Safari never mute doctor audio
  const ensurePlaybackAudioContext = useCallback(() => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      // Use native hardware sample rate — Web Audio resamples our 24kHz PCM buffer cleanly
      const ctx = new AudioCtx();
      const gainNode = ctx.createGain();
      gainNode.gain.value = 1.0;
      gainNode.connect(ctx.destination);
      ctx.onstatechange = () => {
        setAudioPlaybackBlocked(ctx.state === 'suspended');
      };
      audioContextRef.current = ctx;
      masterGainRef.current = gainNode;
      nextPlayTimeRef.current = ctx.currentTime;
    }

    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => setAudioPlaybackBlocked(ctx.state !== 'running'))
        .catch(() => setAudioPlaybackBlocked(true));
    } else {
      setAudioPlaybackBlocked(false);
    }

    // Also wake microphone AudioContext if present
    if (micAudioContextRef.current && micAudioContextRef.current.state === 'suspended') {
      micAudioContextRef.current.resume().catch(() => {});
    }

    // Prime with a tiny silent buffer right inside the click gesture
    try {
      const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const silentSrc = ctx.createBufferSource();
      silentSrc.buffer = silentBuf;
      silentSrc.connect(masterGainRef.current || ctx.destination);
      silentSrc.start(0);
    } catch {
      // Ignore
    }

    return ctx;
  }, []);

  // Automatically unlock suspended AudioContext on the very next tap/key anywhere on the page
  useEffect(() => {
    if (!audioPlaybackBlocked) return;
    const unlock = () => {
      ensurePlaybackAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [audioPlaybackBlocked, ensurePlaybackAudioContext]);

  // Live word-by-word patient bubble upsert helper (keeps patient turn strictly before active doctor turn)
  const upsertPatientTranscript = useCallback(
    (msgId: string, text: string, isInterim: boolean) => {
      const doctorId = currentDoctorMsgIdRef.current;
      const ts = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === msgId)) {
          return prev.map((m) => (m.id === msgId ? { ...m, text, isInterim } : m));
        }
        const newItem: LiveDoctorMessage = {
          id: msgId,
          role: 'patient',
          text,
          timestamp: ts,
          source: 'live',
          isInterim,
        };
        if (doctorId) {
          const docIdx = prev.findIndex((m) => m.id === doctorId);
          if (docIdx !== -1) {
            return [...prev.slice(0, docIdx), newItem, ...prev.slice(docIdx)];
          }
        }
        return [...prev, newItem];
      });
    },
    []
  );

  // Stop any running SpeechRecognition cleanly
  const stopRecognitionSafe = useCallback(() => {
    if (restartRecTimerRef.current) {
      clearTimeout(restartRecTimerRef.current);
      restartRecTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  // Helper: start hands-free live SpeechRecognition for instant word-by-word patient bubbles
  const startHandsFreeRecognition = useCallback(
    (attemptId: number) => {
      if (typeof window === 'undefined') return;
      if (isDictatingRef.current || isDoctorSpeakingRef.current || isMutedRef.current) return;
      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRec) return;

      stopRecognitionSafe();

      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = consultationLanguage === 'benglish' ? 'bn-IN' : 'en-IN';
        recognitionActiveRef.current = true;
        recognitionRef.current = recognition;

        recognition.onresult = (event: any) => {
          if (
            attemptId !== connectAttemptIdRef.current ||
            isDoctorSpeakingRef.current ||
            isMutedRef.current ||
            isDictatingRef.current
          ) {
            return;
          }
          const parts: string[] = [];
          for (let i = 0; i < event.results.length; i++) {
            const chunk = event.results[i][0]?.transcript || '';
            if (chunk) parts.push(chunk.trim());
          }
          const fullLiveText = parts.join(' ').replace(/\s+/g, ' ').trim();
          if (!fullLiveText) return;

          // Keep updating the green patient bubble word-by-word throughout the entire sentence!
          if (!currentUserMsgIdRef.current) {
            currentUserMsgIdRef.current = `ld_pat_live_${Date.now()}`;
          }
          currentUserTurnRef.current = fullLiveText;
          upsertPatientTranscript(currentUserMsgIdRef.current, fullLiveText, true);
        };

        recognition.onerror = () => {
          // Ignore transient no-speech / aborted errors silently
        };

        recognition.onend = () => {
          if (
            recognitionActiveRef.current &&
            attemptId === connectAttemptIdRef.current &&
            !isDoctorSpeakingRef.current &&
            !isMutedRef.current &&
            !isDictatingRef.current
          ) {
            restartRecTimerRef.current = setTimeout(() => {
              if (
                recognitionActiveRef.current &&
                attemptId === connectAttemptIdRef.current &&
                !isDoctorSpeakingRef.current &&
                !isMutedRef.current &&
                !isDictatingRef.current
              ) {
                startHandsFreeRecognition(attemptId);
              }
            }, 120);
          }
        };

        recognition.start();
      } catch {
        // Gracefully skip if browser rejects SpeechRecognition
      }
    },
    [consultationLanguage, stopRecognitionSafe, upsertPatientTranscript]
  );

  // Explicit Start/Stop Recording mic button in Doctor Chat composer (works synchronously inside click gesture!)
  const startDictation = useCallback(
    (onTextChange?: (text: string) => void): boolean => {
      if (typeof window === 'undefined') return false;
      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRec) {
        setErrorText(
          'Live word-by-word dictation is supported in Chrome, Edge, and Safari. You can still speak on the call or type here.'
        );
        return false;
      }

      onDictationChangeRef.current = onTextChange;
      stopRecognitionSafe();
      isDictatingRef.current = true;
      setIsDictating(true);
      dictationTextRef.current = '';
      const msgId = `ld_pat_dict_${Date.now()}`;
      dictationMsgIdRef.current = msgId;

      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = consultationLanguage === 'benglish' ? 'bn-IN' : 'en-IN';
        recognitionRef.current = recognition;

        recognition.onresult = (event: any) => {
          if (!isDictatingRef.current) return;
          const parts: string[] = [];
          for (let i = 0; i < event.results.length; i++) {
            const chunk = event.results[i][0]?.transcript || '';
            if (chunk) parts.push(chunk.trim());
          }
          const fullText = parts.join(' ').replace(/\s+/g, ' ').trim();
          if (!fullText) return;
          dictationTextRef.current = fullText;
          onDictationChangeRef.current?.(fullText);
          if (dictationMsgIdRef.current) {
            upsertPatientTranscript(dictationMsgIdRef.current, fullText, true);
          }
        };

        recognition.onerror = (ev: any) => {
          if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
            isDictatingRef.current = false;
            setIsDictating(false);
            setErrorText('Microphone permission denied. Please allow mic access in your browser.');
          }
        };

        recognition.onend = () => {
          // Keep dictating until user explicitly taps Stop
          if (isDictatingRef.current) {
            restartRecTimerRef.current = setTimeout(() => {
              if (isDictatingRef.current) {
                try {
                  recognition.start();
                } catch {
                  // Ignore
                }
              }
            }, 120);
          }
        };

        recognition.start();
        return true;
      } catch {
        isDictatingRef.current = false;
        setIsDictating(false);
        return false;
      }
    },
    [consultationLanguage, stopRecognitionSafe, upsertPatientTranscript]
  );

  // Stop Recording mic button — returns captured text and finalizes (or clears preview before sending)
  const stopDictation = useCallback((clearPreview = false): { text: string; msgId: string | null } => {
    const finalText = dictationTextRef.current.trim();
    const finalMsgId = dictationMsgIdRef.current;
    isDictatingRef.current = false;
    setIsDictating(false);
    stopRecognitionSafe();
    dictationTextRef.current = '';
    dictationMsgIdRef.current = null;
    onDictationChangeRef.current = undefined;

    if (finalMsgId && (clearPreview || !finalText)) {
      setMessages((prev) => prev.filter((m) => m.id !== finalMsgId));
    } else if (finalMsgId && finalText) {
      upsertPatientTranscript(finalMsgId, finalText, false);
    }

    // Resume hands-free recognition automatically if still in a live call
    if (sessionRef.current && !isMutedRef.current && !isDoctorSpeakingRef.current) {
      restartRecTimerRef.current = setTimeout(() => {
        startHandsFreeRecognition(connectAttemptIdRef.current);
      }, 150);
    }

    return { text: finalText, msgId: finalMsgId };
  }, [startHandsFreeRecognition, stopRecognitionSafe, upsertPatientTranscript]);

  // Helper: release doctor-speaking gate & re-enable patient mic / live speech recognition
  const finishDoctorSpeakingTurn = useCallback(() => {
    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    activeSourcesRef.current = [];
    setSpeakerLevel(0);
    isDoctorSpeakingRef.current = false;
    setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
    setStatusText((prev) =>
      prev.includes('speaking') || prev.includes('Live Doctor')
        ? 'Live Doctor is watching & listening...'
        : prev
    );
    if (micStreamRef.current && !isMutedRef.current) {
      micStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
    }
    if (recognitionActiveRef.current && !isDictatingRef.current && !isMutedRef.current) {
      startHandsFreeRecognition(connectAttemptIdRef.current);
    }
  }, [startHandsFreeRecognition]);

  // Play PCM chunk from Gemini 4 Live (cross-browser Edge/Chrome/Firefox/Safari with resampling & watchdog)
  const playPcmChunk = useCallback((base64Data: string, mimeType?: string) => {
    if (!base64Data) return;
    let ctx = audioContextRef.current;
    if (!ctx || ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      ctx = new AudioCtx();
      const gainNode = ctx.createGain();
      gainNode.gain.value = 1.0;
      gainNode.connect(ctx.destination);
      const createdCtx = ctx;
      createdCtx.onstatechange = () => {
        setAudioPlaybackBlocked(createdCtx.state === 'suspended');
      };
      audioContextRef.current = ctx;
      masterGainRef.current = gainNode;
      nextPlayTimeRef.current = ctx.currentTime;
    }

    if (ctx.state === 'suspended') {
      setAudioPlaybackBlocked(true);
      ctx
        .resume()
        .then(() => {
          if (ctx && ctx.state === 'running') {
            setAudioPlaybackBlocked(false);
          }
        })
        .catch(() => setAudioPlaybackBlocked(true));
    }

    try {
      const binaryString = atob(base64Data);
      const incomingLen = binaryString.length;
      if (incomingLen === 0) return;

      const hasCarry = pendingPcmByteRef.current !== null;
      const totalLen = incomingLen + (hasCarry ? 1 : 0);
      const bytes = new Uint8Array(totalLen);
      let offset = 0;
      if (hasCarry && pendingPcmByteRef.current !== null) {
        bytes[0] = pendingPcmByteRef.current;
        offset = 1;
        pendingPcmByteRef.current = null;
      }
      for (let i = 0; i < incomingLen; i++) {
        bytes[i + offset] = binaryString.charCodeAt(i);
      }

      if (totalLen % 2 === 1) {
        pendingPcmByteRef.current = bytes[totalLen - 1];
      }

      const sampleCount = Math.floor(totalLen / 2);
      if (sampleCount === 0) return;

      const rateMatch = mimeType?.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;

      const float32Array = new Float32Array(sampleCount);
      let sumSquares = 0;

      for (let i = 0; i < sampleCount; i++) {
        const low = bytes[i * 2];
        const high = bytes[i * 2 + 1];
        let val = (high << 8) | low;
        if (val >= 0x8000) val -= 0x10000;
        const norm = val / 32768.0;
        float32Array[i] = norm;
        sumSquares += norm * norm;
      }

      const rms = Math.min(1, Math.sqrt(sumSquares / sampleCount) * 2.8);
      setSpeakerLevel(rms);
      setVisualState('speaking');

      // Safari <14.5 / strict hardware fallback: resample manually if createBuffer rejects 24kHz
      let audioBuffer: AudioBuffer;
      try {
        audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
        audioBuffer.getChannelData(0).set(float32Array);
      } catch {
        const targetRate = ctx.sampleRate || 48000;
        const ratio = sampleRate / targetRate;
        const resampledLen = Math.max(1, Math.round(sampleCount / ratio));
        audioBuffer = ctx.createBuffer(1, resampledLen, targetRate);
        const out = audioBuffer.getChannelData(0);
        for (let i = 0; i < resampledLen; i++) {
          const srcIdx = i * ratio;
          const lo = Math.floor(srcIdx);
          const hi = Math.min(sampleCount - 1, lo + 1);
          const frac = srcIdx - lo;
          out[i] = float32Array[lo] * (1 - frac) + float32Array[hi] * frac;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(masterGainRef.current || ctx.destination);

      const now = ctx.currentTime;
      // A short lead-in when speech (re)starts absorbs network jitter that would cause audible gaps
      const startTime = nextPlayTimeRef.current > now ? nextPlayTimeRef.current : now + 0.08;
      source.start(startTime);
      speechLipSync.push(float32Array, sampleRate, startTime);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;
      activeSourcesRef.current.push(source);

      if (!isDoctorSpeakingRef.current) {
        isDoctorSpeakingRef.current = true;
        // Pause browser SpeechRecognition while doctor speaks so speaker output is never transcribed as the patient
        if (recognitionRef.current) {
          try {
            recognitionRef.current.stop();
          } catch {
            // Ignore
          }
        }
        if (micStreamRef.current) {
          micStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
      }

      // Watchdog: if AudioContext is suspended and source.onended never fires, release mic/UI cleanly
      const remainingMs = Math.max(800, (nextPlayTimeRef.current - now) * 1000 + 900);
      if (speechWatchdogRef.current) {
        clearTimeout(speechWatchdogRef.current);
      }
      speechWatchdogRef.current = setTimeout(() => {
        if (
          !audioContextRef.current ||
          audioContextRef.current.state !== 'running' ||
          activeSourcesRef.current.length > 0
        ) {
          finishDoctorSpeakingTurn();
        }
      }, remainingMs);

      source.onended = () => {
        const idx = activeSourcesRef.current.indexOf(source);
        if (idx > -1) activeSourcesRef.current.splice(idx, 1);

        if (activeSourcesRef.current.length === 0) {
          setSpeakerLevel(0);
          setTimeout(() => {
            if (activeSourcesRef.current.length === 0) {
              finishDoctorSpeakingTurn();
            }
          }, 220);
        }
      };
    } catch (err) {
      console.error('[Live Doctor] Audio playback error:', err);
    }
  }, [finishDoctorSpeakingTurn, speechLipSync]);

  // Periodic video frame sender while connected to Gemini Live
  useEffect(() => {
    if (frameTimerRef.current) {
      clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }

    if (!isConnected || !isCameraActive) return;

    const sendFrame = () => {
      if (!isStreamingFramesRef.current || !sessionRef.current) return;
      const dataUrl = captureFrameBase64(512, 0.65);
      if (!dataUrl) return;
      const base64Jpeg = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

      try {
        sessionRef.current.sendRealtimeInput({
          video: {
            data: base64Jpeg,
            mimeType: 'image/jpeg',
          },
        });
        setFramesSent((prev) => prev + 1);
      } catch {
        // Socket may be closing
      }
    };

    // Send one frame shortly after starting, then on interval (supports down to 500ms for smooth real-time movement)
    const initialTimeout = setTimeout(sendFrame, 350);
    frameTimerRef.current = setInterval(sendFrame, Math.max(500, frameIntervalMs));

    return () => {
      clearTimeout(initialTimeout);
      if (frameTimerRef.current) {
        clearInterval(frameTimerRef.current);
        frameTimerRef.current = null;
      }
    };
  }, [isConnected, isCameraActive, frameIntervalMs, captureFrameBase64]);

  // Prefetch an ephemeral token quietly so Start Conversation / Reconnect avoids the /api/live-token round-trip
  const prefetchLiveToken = useCallback(async (): Promise<string | null> => {
    const keySnapshot = customApiKey.trim();
    const cached = prefetchedTokenRef.current;
    if (cached && cached.apiKey === keySnapshot && cached.expiresAt > Date.now()) {
      return cached.token;
    }
    if (prefetchInFlightRef.current) {
      return prefetchInFlightRef.current;
    }

    const reqPromise = (async () => {
      try {
        const headers: Record<string, string> = {};
        if (keySnapshot) {
          headers['x-gemini-api-key'] = keySnapshot;
        }
        const res = await fetch('/api/live-token', { method: 'POST', headers });
        if (!res.ok) return null;
        const data = await res.json().catch(() => ({}));
        if (!data?.token) return null;
        // Cache for 60s (tight margin inside the server's 2-minute newSessionExpireTime window)
        prefetchedTokenRef.current = {
          token: data.token,
          expiresAt: Date.now() + 60_000,
          apiKey: keySnapshot,
        };
        return data.token as string;
      } catch {
        return null;
      } finally {
        prefetchInFlightRef.current = null;
      }
    })();

    prefetchInFlightRef.current = reqPromise;
    return reqPromise;
  }, [customApiKey]);

  // Warm a fresh token on mount, when customApiKey changes, and whenever the tab returns to foreground
  useEffect(() => {
    prefetchedTokenRef.current = null;
    prefetchLiveToken();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const cached = prefetchedTokenRef.current;
        if (!cached || cached.expiresAt <= Date.now()) {
          prefetchLiveToken();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [customApiKey, prefetchLiveToken]);

  // Clear Gemini Live session resumption handle when starting a brand-new consultation
  const resetSessionResumption = useCallback(() => {
    resumptionHandleRef.current = null;
  }, []);

  // Connect to Live Doctor (Gemini Live WebSocket with video + audio)
  const connectLive = useCallback(async () => {
    const attemptId = ++connectAttemptIdRef.current;
    setErrorText(null);
    stopLocalSpeech();

    // Clean up any stale/in-flight socket before starting a new attempt
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {
        // Ignore
      }
      sessionRef.current = null;
    }
    stopAudio();

    try {
      setIsConnecting(true);
      setIsConnected(false);
      setStatusText('Connecting to Dr. DoctoMPT...');
      setFramesSent(0);

      // Unlock AudioContext SYNCHRONOUSLY inside click handler (before any await!) so browser allows audio playback
      ensurePlaybackAudioContext();

      // Start microphone permission + AudioWorklet prep IN PARALLEL with token/WebSocket handshake
      const micSetupPromise = (async () => {
        try {
          if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            return null;
          }
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          });
          if (attemptId !== connectAttemptIdRef.current) {
            micStream.getTracks().forEach((t) => t.stop());
            return null;
          }
          return micStream;
        } catch {
          return null;
        }
      })();

      // 1. Consume prefetched ephemeral token (0ms when warm) or fetch immediately
      let token: string | null = null;
      const keySnapshot = customApiKey.trim();
      const cached = prefetchedTokenRef.current;
      if (cached && cached.apiKey === keySnapshot && cached.expiresAt > Date.now()) {
        token = cached.token;
        prefetchedTokenRef.current = null;
      } else {
        token = await prefetchLiveToken();
        if (token) prefetchedTokenRef.current = null;
      }

      if (attemptId !== connectAttemptIdRef.current) return;

      if (!token) {
        const headers: Record<string, string> = {};
        if (keySnapshot) headers['x-gemini-api-key'] = keySnapshot;
        const tokenRes = await fetch('/api/live-token', { method: 'POST', headers });
        if (!tokenRes.ok) {
          const data = await tokenRes.json().catch(() => ({}));
          throw new Error(data.error || 'Failed to obtain Gemini Live token.');
        }
        const data = await tokenRes.json();
        token = data.token || null;
      }

      if (attemptId !== connectAttemptIdRef.current) return;
      if (!token) throw new Error('No ephemeral token returned from server.');

      // 2. Connect via @google/genai with timeout guard & session resumption support
      const ai = new GoogleGenAI({
        apiKey: token,
        httpOptions: { apiVersion: 'v1alpha' },
      });

      const reconnectMemory = buildChatReconnectContext(messagesRef.current, {
        patientName: patientNameRef.current || undefined,
        patientAge: patientAgeRef.current || undefined,
        prescription: activePrescriptionRef.current,
        maxTurns: 40,
      });

      const memoryBlocks = [
        externalPatientContextRef.current?.trim() || '',
        loadedHistorySummaryRef.current?.trim() || '',
        reconnectMemory.trim(),
      ].filter(Boolean);

      const baseSystemInstruction =
        customSystemInstructionRef.current?.trim() || DEFAULT_DOCTOR_SYSTEM_INSTRUCTION;

      const systemPrompt = `${buildSystemInstructionWithLanguage(
        baseSystemInstruction,
        consultationLanguage
      )}${LIVE_DOCTOR_SYSTEM_AWARENESS}${
        memoryBlocks.length > 0 ? `\n\n${memoryBlocks.join('\n\n')}` : ''
      }`;

      const existingHandle = resumptionHandleRef.current;
      const hasPriorConversation = messagesRef.current.length > 0;
      let resumedSession = false;

      const openSocket = async (
        client: GoogleGenAI,
        handle: string | null,
        timeoutMs = 25_000
      ) => {
        let lastWsDetail = '';
        const connectPromise = client.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voiceNameRef.current,
                },
              },
            },
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            tools: [
              {
                functionDeclarations: [
                  CAPTURE_PATIENT_PHOTO_TOOL,
                  GENERATE_PRESCRIPTION_TOOL,
                  GET_PATIENT_HISTORY_TOOL,
                  ...(extraToolsRef.current || []),
                ],
              },
            ],
            sessionResumption: handle ? { handle } : {},
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
          callbacks: {
            onopen: () => {
              if (attemptId !== connectAttemptIdRef.current) return;
              // TCP/WebSocket is open; final LIVE state flips once setupComplete resolves below
              setStatusText(
                handle
                  ? 'Resuming your consultation...'
                  : 'Finalizing connection with Dr. DoctoMPT...'
              );
            },
            onmessage: (msg: any) => {
              if (attemptId !== connectAttemptIdRef.current) return;

              // Save Gemini Live session resumption handle for fast, context-preserving reconnects
              if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate?.newHandle) {
                resumptionHandleRef.current = msg.sessionResumptionUpdate.newHandle;
              }

              // Handle Gemini 4 Live tool calls (e.g., doctor captures a .webp photo from live camera)
            const functionCalls = msg.toolCall?.functionCalls;
            if (Array.isArray(functionCalls) && functionCalls.length > 0) {
              const syncResponses: any[] = [];
              for (const call of functionCalls) {
                if (call.name === 'get_patient_history') {
                  const queryName =
                    typeof call.args?.patient_name === 'string' && call.args.patient_name.trim()
                      ? call.args.patient_name.trim()
                      : patientNameRef.current;
                  const queryAge =
                    typeof call.args?.patient_age === 'string' && call.args.patient_age.trim()
                      ? call.args.patient_age.trim()
                      : patientAgeRef.current;
                  if (queryName) {
                    setPatientName(queryName);
                  }
                  if (queryAge) {
                    setPatientAge(queryAge);
                  }
                  void (async () => {
                    try {
                      const params = new URLSearchParams();
                      if (queryName) params.set('name', queryName);
                      if (queryAge) params.set('age', queryAge);
                      const res = await fetch(`/api/patient-history?${params.toString()}`);
                      const data = await res.json();
                      const summary = typeof data?.summary === 'string' ? data.summary : '';
                      if (summary) {
                        setLoadedHistorySummary(summary);
                        loadedHistorySummaryRef.current = summary;
                      }
                      sessionRef.current?.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            scheduling: FunctionResponseScheduling.WHEN_IDLE,
                            response: {
                              status: 'ok',
                              source: data?.source || 'firebase',
                              totalFound: data?.totalFound ?? 0,
                              summary:
                                summary ||
                                `No previous consultations found in Firebase Firestore for ${queryName || 'this patient'}. Proceed as a new visit.`,
                            },
                          },
                        ],
                      });
                    } catch {
                      try {
                        sessionRef.current?.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              scheduling: FunctionResponseScheduling.WHEN_IDLE,
                              response: {
                                status: 'unavailable',
                                summary: 'Could not query previous records right now. Continue with the current Doctor Chat.',
                              },
                            },
                          ],
                        });
                      } catch {
                        // Socket may be closing
                      }
                    }
                  })();
                  continue;
                }
                if (call.name === 'capture_patient_photo') {
                  const reason =
                    typeof call.args?.reason === 'string'
                      ? call.args.reason
                      : 'Clinical examination photo';
                  const snap = takeClinicalSnapshotRef.current(reason, 'doctor');
                  if (snap.ok) {
                    syncResponses.push({
                      id: call.id,
                      name: call.name,
                      scheduling: FunctionResponseScheduling.SILENT,
                      response: {
                        status: 'captured',
                        format: 'webp',
                        caption: snap.caption,
                        message:
                          'Saved silently as .webp inside Doctor Chat. Do NOT interrupt or restart your current sentence to announce this photo; continue naturally.',
                      },
                    });
                    continue;
                  }
                  syncResponses.push({
                    id: call.id,
                    name: call.name,
                    scheduling: FunctionResponseScheduling.WHEN_IDLE,
                    response: {
                      status: 'camera_off',
                      message:
                        'The patient camera is not turned on yet. Politely ask the patient to click the Turn On Camera button first so you can examine it live and capture a photo.',
                    },
                  });
                  continue;
                }
                if (call.name === 'generate_prescription') {
                  const reason =
                    typeof call.args?.reason === 'string'
                      ? call.args.reason
                      : 'Patient requested prescription';
                  if (onPrescriptionRequestedRef.current) {
                    if (!rxTriggeredForTurnRef.current) {
                      rxTriggeredForTurnRef.current = true;
                      setTimeout(() => {
                        onPrescriptionRequestedRef.current?.(reason);
                      }, 0);
                    }
                    syncResponses.push({
                      id: call.id,
                      name: call.name,
                      scheduling: FunctionResponseScheduling.SILENT,
                      response: {
                        status: 'generating',
                        message:
                          'Official medical prescription generation and PDF download has started. Finish your brief warm confirmation naturally.',
                      },
                    });
                    continue;
                  }
                  syncResponses.push({
                    id: call.id,
                    name: call.name,
                    scheduling: FunctionResponseScheduling.SILENT,
                    response: { status: 'unavailable' },
                  });
                  continue;
                }
                if (onCustomToolCallRef.current) {
                  const customResult = onCustomToolCallRef.current({
                    id: call.id,
                    name: call.name,
                    args: call.args,
                  });
                  if (customResult?.handled) {
                    syncResponses.push({
                      id: call.id,
                      name: call.name,
                      scheduling: customResult.scheduling ?? FunctionResponseScheduling.WHEN_IDLE,
                      response: customResult.response ?? { status: 'ok' },
                    });
                    continue;
                  }
                }
                syncResponses.push({
                  id: call.id,
                  name: call.name,
                  response: { status: 'unknown_tool' },
                });
              }

              if (syncResponses.length > 0) {
                try {
                  sessionRef.current?.sendToolResponse({
                    functionResponses: syncResponses,
                  });
                } catch {
                  // Socket may be closing
                }
              }
            }

            const content = msg.serverContent;
            if (!content) return;

            if (content.interrupted) {
              handleInterruption();
              if (currentDoctorTurnRef.current.trim()) {
                const interruptedText = `${currentDoctorTurnRef.current.trim()} ... [interrupted]`;
                const activeId = currentDoctorMsgIdRef.current;
                setMessages((prev) => {
                  if (activeId && prev.some((m) => m.id === activeId)) {
                    return prev.map((m) =>
                      m.id === activeId ? { ...m, text: interruptedText } : m
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId || `ld_doc_int_${Date.now()}`,
                      role: 'doctor',
                      text: interruptedText,
                      timestamp: new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                      source: 'live',
                    },
                  ];
                });
                currentDoctorTurnRef.current = '';
                currentDoctorMsgIdRef.current = null;
              }
            }

            // Stream doctor text into the Doctor Examination Log FIRST (before scheduling audio)
            let doctorDelta = '';
            if (content.outputTranscription?.text) {
              doctorDelta += content.outputTranscription.text;
            } else if (content.modelTurn?.parts) {
              for (const part of content.modelTurn.parts) {
                if (part.text) {
                  doctorDelta += part.text;
                }
              }
            }

            if (doctorDelta) {
              currentDoctorTurnRef.current += doctorDelta;
              const liveText = sanitizeDoctorTranscript(currentDoctorTurnRef.current);
              if (liveText) {
                // Safety net: if Gemini speaks the prescription confirmation phrase without emitting the toolCall,
                // automatically trigger prescription generation once for this turn so the user never has to click Rx manually.
                if (
                  !rxTriggeredForTurnRef.current &&
                  onPrescriptionRequestedRef.current &&
                  RX_CONFIRM_PHRASE_RE.test(liveText)
                ) {
                  rxTriggeredForTurnRef.current = true;
                  setTimeout(() => {
                    onPrescriptionRequestedRef.current?.('Doctor confirmed prescription generation');
                  }, 300);
                }
                if (!currentDoctorMsgIdRef.current) {
                  currentDoctorMsgIdRef.current = `ld_doc_live_${Date.now()}`;
                }
                const activeId = currentDoctorMsgIdRef.current;
                const ts = new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                setMessages((prev) => {
                  if (prev.some((m) => m.id === activeId)) {
                    return prev.map((m) =>
                      m.id === activeId ? { ...m, text: liveText } : m
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId,
                      role: 'doctor',
                      text: liveText,
                      timestamp: ts,
                      source: 'live',
                    },
                  ];
                });
              }
            }

            if (content.modelTurn?.parts) {
              for (const part of content.modelTurn.parts) {
                if (part.inlineData?.data) {
                  playPcmChunk(part.inlineData.data, part.inlineData.mimeType);
                }
              }
            }

            // Stream patient speech immediately and ALWAYS insert BEFORE the active doctor reply
            if (content.inputTranscription?.text) {
              if (!geminiHasUserDeltaRef.current) {
                geminiHasUserDeltaRef.current = true;
                const incoming = content.inputTranscription.text;
                // Keep live word-by-word browser transcript if it is already longer than Gemini's first partial chunk
                if (
                  !currentUserTurnRef.current ||
                  incoming.trim().length >= currentUserTurnRef.current.trim().length
                ) {
                  currentUserTurnRef.current = incoming;
                }
              } else {
                currentUserTurnRef.current =
                  (currentUserTurnRef.current ? currentUserTurnRef.current + ' ' : '') +
                  content.inputTranscription.text;
              }
              const liveUserText = currentUserTurnRef.current.replace(/\s+/g, ' ').trim();
              if (liveUserText) {
                if (!currentUserMsgIdRef.current) {
                  currentUserMsgIdRef.current = `ld_pat_live_${Date.now()}`;
                }
                upsertPatientTranscript(currentUserMsgIdRef.current, liveUserText, false);
              }
            }

            if (content.turnComplete || content.generationComplete) {
              rxTriggeredForTurnRef.current = false;
              if (currentUserTurnRef.current.trim()) {
                const userText = currentUserTurnRef.current.trim();
                const userId = currentUserMsgIdRef.current;
                const doctorId = currentDoctorMsgIdRef.current;
                const nameMatch = userText.match(
                  /(?:my name is|i am|i'm|name:?)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)?)/i
                );
                if (
                  nameMatch &&
                  nameMatch[1] &&
                  !nameMatch[1].toLowerCase().includes('doctor')
                ) {
                  setPatientName(nameMatch[1].trim());
                }
                const ageMatch = userText.match(/(\d{1,2})\s*(?:years|yrs|year old|yo|saal)/i);
                if (ageMatch && ageMatch[1]) {
                  setPatientAge(ageMatch[1]);
                }
                setMessages((prev) => {
                  if (userId && prev.some((m) => m.id === userId)) {
                    return prev.map((m) =>
                      m.id === userId ? { ...m, text: userText, isInterim: false } : m
                    );
                  }
                  const newItem: LiveDoctorMessage = {
                    id: userId || `ld_pat_${Date.now()}`,
                    role: 'patient',
                    text: userText,
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    source: 'live',
                    isInterim: false,
                  };
                  if (doctorId) {
                    const docIdx = prev.findIndex((m) => m.id === doctorId);
                    if (docIdx !== -1) {
                      return [...prev.slice(0, docIdx), newItem, ...prev.slice(docIdx)];
                    }
                  }
                  return [...prev, newItem];
                });
                currentUserTurnRef.current = '';
                currentUserMsgIdRef.current = null;
                geminiHasUserDeltaRef.current = false;
              }

              if (currentDoctorTurnRef.current.trim()) {
                const docText = sanitizeDoctorTranscript(currentDoctorTurnRef.current).trim();
                const activeId = currentDoctorMsgIdRef.current;
                setMessages((prev) => {
                  if (activeId && prev.some((m) => m.id === activeId)) {
                    return prev.map((m) =>
                      m.id === activeId ? { ...m, text: docText } : m
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId || `ld_doc_${Date.now()}`,
                      role: 'doctor',
                      text: docText,
                      timestamp: new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                      source: 'live',
                    },
                  ];
                });
                currentDoctorTurnRef.current = '';
                currentDoctorMsgIdRef.current = null;
              }
            }
          },
            onerror: (err: any) => {
              if (attemptId !== connectAttemptIdRef.current) return;
              lastWsDetail = err?.message || 'WebSocket error';
              console.warn('[Live Doctor] WebSocket notice:', err);
              setErrorText(
                'Live stream encountered a connection issue. You can reconnect or use "Snap & Ask".'
              );
            },
            onclose: (ev: any) => {
              if (attemptId !== connectAttemptIdRef.current) return;
              if (ev?.code && ev.code !== 1000) {
                lastWsDetail = `code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}`;
              }
              setIsConnected(false);
              setIsConnecting(false);
              setVisualState('idle');
              setStatusText('Live session ended. Tap Reconnect or use Snap & Ask.');
              stopAudio();
              // Pre-warm the next ephemeral token quietly so Reconnect is instant
              prefetchLiveToken();
            },
          },
        });

        let timedOut = false;
        let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            timedOut = true;
            reject(
              new Error(
                lastWsDetail
                  ? `Connection stalled (${lastWsDetail}). Please tap Reconnect.`
                  : 'Live Doctor is taking longer than expected to respond. Please check your network and tap Reconnect.'
              )
            );
          }, timeoutMs);
        });

        // Prevent zombie WebSockets if connectPromise resolves after a timeout/cancel
        connectPromise
          .then((lateSession) => {
            if (timedOut || attemptId !== connectAttemptIdRef.current) {
              try {
                lateSession?.close();
              } catch {
                // Ignore
              }
            }
          })
          .catch(() => {
            // Handled by Promise.race below
          });

        try {
          return await Promise.race([connectPromise, timeoutPromise]);
        } finally {
          if (timeoutHandle) clearTimeout(timeoutHandle);
        }
      };

      const fetchFreshToken = async (): Promise<string | null> => {
        prefetchedTokenRef.current = null;
        const headers: Record<string, string> = {};
        if (keySnapshot) headers['x-gemini-api-key'] = keySnapshot;
        const res = await fetch('/api/live-token', { method: 'POST', headers });
        if (!res.ok) return null;
        const data = await res.json().catch(() => ({}));
        return data?.token || null;
      };

      let session: any;
      if (existingHandle) {
        try {
          // Fast 6s cap when resuming a handle; if slow or expired, immediately fall back to fresh session
          session = await openSocket(ai, existingHandle, 6_000);
          resumedSession = true;
        } catch {
          if (attemptId !== connectAttemptIdRef.current) return;
          resumptionHandleRef.current = null;
          setStatusText('Starting a fresh live session...');
          const freshToken = await fetchFreshToken();
          if (attemptId !== connectAttemptIdRef.current) return;
          if (!freshToken) {
            throw new Error('Could not obtain a fresh token to reconnect.');
          }
          const retryAi = new GoogleGenAI({
            apiKey: freshToken,
            httpOptions: { apiVersion: 'v1alpha' },
          });
          session = await openSocket(retryAi, null, 25_000);
        }
      } else {
        try {
          session = await openSocket(ai, null, 20_000);
        } catch (firstErr) {
          if (attemptId !== connectAttemptIdRef.current) return;
          // Auto-retry once with a brand-new token (handles expired prefetched token or transient hiccup)
          setStatusText('Retrying connection with a fresh session...');
          const freshToken = await fetchFreshToken();
          if (attemptId !== connectAttemptIdRef.current) return;
          if (!freshToken) throw firstErr;
          const retryAi = new GoogleGenAI({
            apiKey: freshToken,
            httpOptions: { apiVersion: 'v1alpha' },
          });
          session = await openSocket(retryAi, null, 25_000);
        }
      }

      if (attemptId !== connectAttemptIdRef.current) {
        try {
          session.close();
        } catch {
          // Ignore
        }
        return;
      }

      sessionRef.current = session;
      setIsConnected(true);
      setIsConnecting(false);
      setVisualState(isMutedRef.current ? 'idle' : 'listening');
      setStatusText(
        resumedSession
          ? 'Reconnected — continuing your consultation...'
          : !autoGreetRef.current
          ? 'Gemini 4 Live standing by...'
          : 'Live Doctor is watching & listening...'
      );

      // Only send a greeting on brand-new active sessions (skip when autoGreet=false standby!)
      if (!resumedSession && autoGreetRef.current) {
        try {
          if (hasPriorConversation) {
            const fullMemory = buildChatReconnectContext(messagesRef.current, {
              patientName: patientNameRef.current || undefined,
              patientAge: patientAgeRef.current || undefined,
              prescription: activePrescriptionRef.current,
              maxTurns: 40,
            });
            session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Our live audio just reconnected or resumed. Do NOT re-introduce yourself or ask for language/name/age again. You have our full conversation memory below — acknowledge briefly that we are back online and continue naturally (and if the patient asks what they already told you, list their exact symptoms from this record accurately):\n\n${fullMemory}`,
                    },
                  ],
                },
              ],
              turnComplete: true,
            });
          } else {
            session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text:
                        initialGreetingPromptRef.current?.trim() ||
                        getGreetingPrompt(consultationLanguage),
                    },
                  ],
                },
              ],
              turnComplete: true,
            });
          }
        } catch {
          // Ignore
        }
      }

      // 4. Attach microphone stream that was already requested in parallel
      try {
        const micStream = await micSetupPromise;
        if (attemptId !== connectAttemptIdRef.current) {
          micStream?.getTracks().forEach((t) => t.stop());
          return;
        }
        if (!micStream) {
          setStatusText('Live vision active (microphone unavailable — use text box below).');
          return;
        }
        micStreamRef.current = micStream;

        const micCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        micAudioContextRef.current = micCtx;
        if (micCtx.state === 'suspended') {
          await micCtx.resume().catch(() => {});
        }
        const sourceNode = micCtx.createMediaStreamSource(micStream);

        // Shared 16kHz PCM chunk sender used by both AudioWorklet and ScriptProcessorNode fallback
        const sendFloat32Pcm = (samples: Float32Array) => {
          if (isMutedRef.current || isDoctorSpeakingRef.current || !sessionRef.current) return;
          if (!samples || samples.length === 0) return;

          const pcm = new Int16Array(samples.length);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i++) {
            const s = Math.max(-1, Math.min(1, samples[i]));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            sumSq += s * s;
          }
          setMicLevel(Math.min(1, Math.sqrt(sumSq / samples.length) * 3));

          const bytes = new Uint8Array(pcm.buffer);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const base64Pcm = btoa(binary);

          try {
            sessionRef.current.sendRealtimeInput({
              audio: { data: base64Pcm, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch {
            // Socket closing
          }
        };

        try {
          if (!micCtx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
            throw new Error('AudioWorklet unavailable');
          }
          const workletCode = `
            class LiveDocPcmProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this.inputSampleRate = sampleRate;
                this.targetSampleRate = 16000;
                this.chunkSize = 1600;
                this.buffer = new Float32Array(this.chunkSize);
                this.bufferIndex = 0;
              }
              process(inputs) {
                const input = inputs[0];
                if (!input || !input[0]) return true;
                const channel = input[0];
                const ratio = this.inputSampleRate / this.targetSampleRate;
                const newLen = Math.floor(channel.length / ratio);
                for (let i = 0; i < newLen; i++) {
                  const origIdx = Math.floor(i * ratio);
                  this.buffer[this.bufferIndex++] = channel[origIdx];
                  if (this.bufferIndex >= this.chunkSize) {
                    this.port.postMessage(this.buffer.slice(0, this.chunkSize));
                    this.bufferIndex = 0;
                  }
                }
                return true;
              }
            }
            registerProcessor('live-doc-pcm-processor', LiveDocPcmProcessor);
          `;

          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const url = URL.createObjectURL(blob);
          await micCtx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);

          const workletNode = new AudioWorkletNode(micCtx, 'live-doc-pcm-processor');
          workletNodeRef.current = workletNode;
          workletNode.port.onmessage = (e) => sendFloat32Pcm(e.data);
          sourceNode.connect(workletNode);
        } catch {
          // Cross-browser fallback for Firefox / older Safari / CSP-restricted browsers
          const processor = micCtx.createScriptProcessor(4096, 1, 1);
          const ratio = (micCtx.sampleRate || 48000) / 16000;
          scriptProcessorRef.current = processor;
          processor.onaudioprocess = (ev) => {
            const input = ev.inputBuffer.getChannelData(0);
            const newLen = Math.floor(input.length / ratio);
            const downsampled = new Float32Array(newLen);
            for (let i = 0; i < newLen; i++) {
              downsampled[i] = input[Math.floor(i * ratio)];
            }
            sendFloat32Pcm(downsampled);
          };
          sourceNode.connect(processor);
          // Connect through a silent gain node so browsers actually invoke onaudioprocess without feedback
          const silentSink = micCtx.createGain();
          silentSink.gain.value = 0;
          processor.connect(silentSink);
          silentSink.connect(micCtx.destination);
        }

        // Start instant browser SpeechRecognition only when not in silent standby mute
        if (!isMutedRef.current) {
          startHandsFreeRecognition(attemptId);
        }
      } catch {
        setStatusText('Live vision active (microphone unavailable — use text box below).');
      }
    } catch (err: unknown) {
      if (attemptId !== connectAttemptIdRef.current) return;
      const cleanMsg = formatErrorMessage(err);
      setIsConnected(false);
      setIsConnecting(false);
      setVisualState('idle');
      setErrorText(
        cleanMsg ||
          'Could not start Live Doctor session. Tap Reconnect or use "Snap & Ask".'
      );
      setStatusText('Connection failed — tap Reconnect to try again.');
      stopAudio();
      prefetchLiveToken();
    }
  }, [
    consultationLanguage,
    customApiKey,
    ensurePlaybackAudioContext,
    handleInterruption,
    playPcmChunk,
    prefetchLiveToken,
    stopAudio,
    stopLocalSpeech,
  ]);

  // Disconnect Live session (and invalidate any in-flight connection attempt)
  const disconnectLive = useCallback((silent = false, clearResumption = false) => {
    connectAttemptIdRef.current += 1;
    if (clearResumption) {
      resumptionHandleRef.current = null;
    }
    if (frameTimerRef.current) {
      clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    const hadSession = Boolean(sessionRef.current);
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {
        // Ignore
      }
      sessionRef.current = null;
    }
    stopAudio();
    stopLocalSpeech();
    setIsConnected(false);
    setIsConnecting(false);
    setVisualState('idle');
    if (silent !== true || hadSession) {
      setStatusText('Live session ended.');
    }
    prefetchLiveToken();
  }, [prefetchLiveToken, stopAudio, stopLocalSpeech]);

  // Cancel any currently playing doctor/receptionist audio without closing the live WebSocket
  const silencePlayback = useCallback(() => {
    handleInterruption();
    stopLocalSpeech();
    setVisualState((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, [handleInterruption, stopLocalSpeech]);

  // Explicit mute/unmute setter (used for instant standby <-> active speaker switching)
  const setMutedState = useCallback((muted: boolean) => {
    setIsMuted(muted);
    isMutedRef.current = muted;
    if (micStreamRef.current) {
      micStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
    }
    if (muted) {
      setVisualState((prev) => (prev === 'listening' ? 'idle' : prev));
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
    } else if (sessionRef.current) {
      setVisualState((prev) => (prev === 'idle' ? 'listening' : prev));
      if (recognitionRef.current && recognitionActiveRef.current && !isDoctorSpeakingRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          // Ignore
        }
      }
    }
  }, []);

  // Send a silent wake-up / handoff prompt straight onto an already-open Gemini 4 Live session (0ms!)
  const sendLivePrompt = useCallback((promptText: string): boolean => {
    if (!sessionRef.current || !promptText.trim()) return false;
    try {
      sessionRef.current.sendClientContent({
        turns: [{ role: 'user', parts: [{ text: promptText }] }],
        turnComplete: true,
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  // Toggle mic mute
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (micStreamRef.current) {
        micStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      if (recognitionRef.current) {
        try {
          if (next) {
            recognitionRef.current.stop();
          } else if (recognitionActiveRef.current && !isDoctorSpeakingRef.current) {
            recognitionRef.current.start();
          }
        } catch {
          // Ignore browser state exceptions
        }
      }
      return next;
    });
  }, []);

  // Ask a question with a live camera snapshot or uploaded image (free-tier Gemini 2.5 Flash)
  const askWithVision = useCallback(
    async (question: string, overrideImageDataUrl?: string, overrideMimeType?: string) => {
      const trimmedQuestion =
        question.trim() || 'Please examine what I am showing you and tell me what you notice.';

      setErrorText(null);
      const imageDataUrl = overrideImageDataUrl || captureFrameWebp(840, 0.85) || undefined;
      const imageFormat: 'webp' | 'jpeg' | 'png' | undefined = imageDataUrl
        ? imageDataUrl.startsWith('data:image/webp')
          ? 'webp'
          : imageDataUrl.startsWith('data:image/png')
          ? 'png'
          : 'jpeg'
        : undefined;
      const mimeType =
        overrideMimeType ||
        (imageFormat === 'webp'
          ? 'image/webp'
          : imageFormat === 'png'
          ? 'image/png'
          : 'image/jpeg');

      // If connected to Gemini Live and no override image is provided, send text + frame right into the live session
      if (isConnected && sessionRef.current && !overrideImageDataUrl) {
        setMessages((prev) => [
          ...prev,
          {
            id: `ld_pat_txt_${Date.now()}`,
            role: 'patient',
            text: trimmedQuestion,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            imagePreview: imageDataUrl,
            imageFormat,
            imageCaption: imageDataUrl ? 'Patient camera photo' : undefined,
            source: 'live',
          },
        ]);

        try {
          const liveJpegUrl = captureFrameBase64(768, 0.78);
          if (liveJpegUrl) {
            const base64Jpeg = liveJpegUrl.replace(/^data:image\/jpeg;base64,/, '');
            sessionRef.current.sendRealtimeInput({
              video: { data: base64Jpeg, mimeType: 'image/jpeg' },
            });
            setFramesSent((prev) => prev + 1);
          }

          sessionRef.current.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: trimmedQuestion }] }],
            turnComplete: true,
          });
          setVisualState('speaking');
          return;
        } catch {
          // Fall through to HTTP vision endpoint
        }
      }

      // Free-tier HTTP Vision endpoint (/api/live-doctor-vision -> gemini-2.5-flash)
      setMessages((prev) => [
        ...prev,
        {
          id: `ld_pat_vis_${Date.now()}`,
          role: 'patient',
          text: trimmedQuestion,
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          imagePreview: imageDataUrl,
          imageFormat,
          imageCaption: imageDataUrl ? 'Uploaded / snapped photo' : undefined,
          source: 'vision',
        },
      ]);

      setIsAnalyzingSnapshot(true);
      setVisualState('writing');
      setStatusText('Dr. DoctoMPT is examining your image...');

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (customApiKey.trim()) {
          headers['x-gemini-api-key'] = customApiKey.trim();
        }

        const res = await fetch('/api/live-doctor-vision', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            imageBase64: imageDataUrl,
            mimeType,
            question: trimmedQuestion,
            history: messagesRef.current.slice(-6).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            language: consultationLanguage,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not analyze image.');
        }

        const replyText =
          data.reply || 'I examined your image, please try again with better lighting.';

        setMessages((prev) => [
          ...prev,
          {
            id: `ld_doc_vis_${Date.now()}`,
            role: 'doctor',
            text: replyText,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            source: 'vision',
          },
        ]);

        setStatusText('Examination ready — ask a follow-up or snap another view.');
        speakTextLocal(replyText);
      } catch (err: unknown) {
        const cleanMsg = formatErrorMessage(err);
        setErrorText(cleanMsg || 'Failed to examine image.');
        setStatusText('Ready to retry.');
        setVisualState('idle');
      } finally {
        setIsAnalyzingSnapshot(false);
      }
    },
    [captureFrameBase64, captureFrameWebp, consultationLanguage, customApiKey, isConnected, speakTextLocal]
  );

  // Keep latest cleanup callbacks in refs so re-renders never tear down an active live session
  useEffect(() => {
    disconnectRef.current = disconnectLive;
    stopCameraRef.current = stopCamera;
  }, [disconnectLive, stopCamera]);

  useEffect(() => {
    return () => {
      disconnectRef.current(true);
      stopCameraRef.current();
    };
  }, []);

  return {
    // Refs
    videoRef,
    attachStreamToVideo,
    // Connection state
    isConnected,
    isConnecting,
    isAnalyzingSnapshot,
    isMuted,
    isDictating,
    statusText,
    errorText,
    setErrorText,
    visualState,
    setVisualState,
    setStatusText,
    // Patient info
    patientName,
    patientAge,
    // Camera state
    isCameraActive,
    cameraFacingMode,
    videoDevices,
    selectedVideoDeviceId,
    activeCameraLabel,
    cameraSignalState,
    cameraError,
    isStreamingFrames,
    setIsStreamingFrames,
    framesSent,
    // Audio state
    micLevel,
    speakerLevel,
    getMouthPose,
    audioPlaybackBlocked,
    ensurePlaybackAudioContext,
    speakRepliesInVisionMode,
    setSpeakRepliesInVisionMode,
    // Messages
    messages,
    setMessages,
    setPatientName,
    setPatientAge,
    loadedHistorySummary,
    setLoadedHistorySummary,
    // Actions
    startCamera,
    stopCamera,
    flipCamera,
    selectCamera,
    tryNextCamera,
    refreshVideoDevices,
    connectLive,
    disconnectLive,
    prefetchLiveToken,
    resetSessionResumption,
    toggleMute,
    setMutedState,
    silencePlayback,
    sendLivePrompt,
    startDictation,
    stopDictation,
    askWithVision,
    captureFrameBase64,
    captureFrameWebp,
    takeClinicalSnapshot,
    stopLocalSpeech,
  };
}
