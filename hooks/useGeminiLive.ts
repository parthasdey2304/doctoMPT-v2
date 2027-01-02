'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { GoogleGenAI, Modality } from '@google/genai';
import { TranscriptItem, DoctorVisualState } from '@/types/consultation';
import {
  DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  DEFAULT_DOCTOR_VOICE,
  VoiceName,
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
  getGreetingPrompt,
  getSimulatedGreeting,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import { requestLiveToken } from '@/lib/request-live-token';
import type {
  Citation,
  ClinicalDraft,
  Encounter,
  PatientContext,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';

export interface ClinicalTurnResponseState {
  encounter: Encounter;
  responseText: string;
  triageTier: TriageTier;
  safetyAlerts: SafetyAlert[];
  citations: Citation[];
  clinicalDraft?: ClinicalDraft | null;
}

interface UseGeminiLiveOptions {
  customSystemInstruction?: string;
  voiceName?: VoiceName;
  customApiKey?: string;
  audioDeviceId?: string;
  consultationLanguage?: ConsultationLanguage;
  patientId?: string;
  encounterId?: string;
  patientContext?: PatientContext;
  onClinicalTurnResult?: (result: ClinicalTurnResponseState) => void;
}

export function useGeminiLive({
  customSystemInstruction = DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  voiceName = DEFAULT_DOCTOR_VOICE,
  customApiKey = '',
  audioDeviceId = '',
  consultationLanguage = DEFAULT_CONSULTATION_LANGUAGE,
  patientId,
  encounterId,
  patientContext,
  onClinicalTurnResult,
}: UseGeminiLiveOptions = {}) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [statusText, setStatusText] = useState('Click "Start Consultation" to begin');
  const [visualState, setVisualState] = useState<DoctorVisualState>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const transcriptRef = useRef<TranscriptItem[]>(transcript);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');

  // Audio Context and Streams refs
  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const isMutedRef = useRef(isMuted);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Speech recognition ref
  const recognitionRef = useRef<any>(null);

  // Playback queue & scheduled nodes refs
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isDoctorSpeakingRef = useRef<boolean>(false);
  const nextPlayTimeRef = useRef<number>(0);
  const speakerRmsIntervalRef = useRef<any>(null);

  // Buffer & active live bubble id for streaming doctor speech transcription ahead of audio
  const currentDoctorTurnRef = useRef<string>('');
  const currentDoctorMsgIdRef = useRef<string | null>(null);
  const currentUserTurnRef = useRef<string>('');
  const currentUserMsgIdRef = useRef<string | null>(null);
  const currentSpeechIdRef = useRef<number>(0);

  // Playback decoded AudioBuffer (e.g. from ElevenLabs TTS)
  const playAudioBuffer = useCallback((audioBuffer: AudioBuffer) => {
    if (!audioContextRef.current) return;
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    try {
      const channelData = audioBuffer.getChannelData(0);
      let sumSquares = 0;
      const step = Math.max(1, Math.floor(channelData.length / 1000));
      let count = 0;
      for (let i = 0; i < channelData.length; i += step) {
        sumSquares += channelData[i] * channelData[i];
        count++;
      }
      const rms = Math.min(1, Math.sqrt(sumSquares / (count || 1)) * 2.8);
      setSpeakerLevel(rms);
      setVisualState('speaking');

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startTime = Math.max(now, nextPlayTimeRef.current);
      source.start(startTime);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;

      activeSourcesRef.current.push(source);

      // Mute hardware mic & pause recognition while speaking to prevent speaker bleed
      if (!isDoctorSpeakingRef.current) {
        isDoctorSpeakingRef.current = true;
        if (micStreamRef.current) {
          micStreamRef.current.getAudioTracks().forEach((track) => {
            track.enabled = false;
          });
        }
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch (e) {}
        }
      }

      source.onended = () => {
        const index = activeSourcesRef.current.indexOf(source);
        if (index > -1) {
          activeSourcesRef.current.splice(index, 1);
        }
        if (activeSourcesRef.current.length === 0) {
          setSpeakerLevel(0);
          setTimeout(() => {
            if (activeSourcesRef.current.length === 0) {
              isDoctorSpeakingRef.current = false;
              setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
              setStatusText('Dr. DoctoMPT is listening...');

              if (micStreamRef.current && !isMutedRef.current) {
                micStreamRef.current.getAudioTracks().forEach((track) => {
                  track.enabled = true;
                });
              }

              if (recognitionRef.current && !isMutedRef.current) {
                try {
                  recognitionRef.current.start();
                } catch (e) {}
              }
            }
          }, 300);
        }
      };
    } catch (err) {
      console.error('[ElevenLabs Playback] Error scheduling audio buffer:', err);
    }
  }, []);

  // Fetch ElevenLabs speech and play it through Web AudioContext
  const playElevenLabsSpeech = useCallback(
    async (textToSpeak: string, voiceIdentifier?: string) => {
      if (!textToSpeak.trim()) return;
      const speechId = ++currentSpeechIdRef.current;

      try {
        setVisualState('speaking');
        setStatusText('Dr. DoctoMPT is speaking...');

        // Ayush M = HqRQSXEwwdjbY3dgUSzb, Bill = pqHfZKP75CvOlQylNhV4
        const targetVoiceId =
          voiceIdentifier === 'ElevenLabs-Bill'
            ? 'pqHfZKP75CvOlQylNhV4'
            : 'HqRQSXEwwdjbY3dgUSzb';

        const res = await fetch('/api/elevenlabs-tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToSpeak,
            voiceId: targetVoiceId,
            modelId: 'eleven_v3',
            stability: 0.0, // Creative
            similarityBoost: 0.75,
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          console.warn('[ElevenLabs TTS] API returned error:', errText);
          setSpeakerLevel(0);
          setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
          if (errText.includes('quota_exceeded')) {
            setStatusText('ElevenLabs quota exceeded (0 credits left). Switch voice or update key.');
          } else {
            setStatusText('ElevenLabs audio unavailable.');
          }
          return;
        }

        const arrayBuf = await res.arrayBuffer();
        if (speechId !== currentSpeechIdRef.current) {
          // Interrupted while downloading
          return;
        }

        if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          audioContextRef.current = new AudioCtx();
          nextPlayTimeRef.current = 0;
        }
        if (audioContextRef.current.state === 'suspended') {
          await audioContextRef.current.resume().catch(() => {});
        }
        const audioBuf = await audioContextRef.current.decodeAudioData(arrayBuf);
        if (speechId !== currentSpeechIdRef.current) {
          // Interrupted while decoding
          return;
        }

        playAudioBuffer(audioBuf);
      } catch (err) {
        console.error('[ElevenLabs TTS] Synthesis failed:', err);
      }
    },
    [playAudioBuffer]
  );

  // Clean up all audio nodes and audio streams
  const stopAudio = useCallback(() => {
    // Stop all playing audio sources
    activeSourcesRef.current.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch (e) {
        // Ignore already stopped
      }
    });
    activeSourcesRef.current = [];

    // Stop mic stream
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    // Stop speech recognition
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch (e) {}
      recognitionRef.current = null;
    }

    // Stop worklet node
    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }

    // Close AudioContexts
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (micAudioContextRef.current && micAudioContextRef.current.state !== 'closed') {
      micAudioContextRef.current.close().catch(() => {});
      micAudioContextRef.current = null;
    }

    if (speakerRmsIntervalRef.current) {
      clearInterval(speakerRmsIntervalRef.current);
      speakerRmsIntervalRef.current = null;
    }

    setMicLevel(0);
    setSpeakerLevel(0);
  }, []);

  // Handle interruption (Barge-in)
  const handleInterruption = useCallback(() => {
    console.log('[Gemini Live] Interruption signal received. Halting audio playback.');
    currentSpeechIdRef.current++;
    activeSourcesRef.current.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch (e) {
        // Ignore
      }
    });
    activeSourcesRef.current = [];
    isDoctorSpeakingRef.current = false;
    if (micStreamRef.current && !isMutedRef.current) {
      micStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
    }
    if (audioContextRef.current) {
      nextPlayTimeRef.current = audioContextRef.current.currentTime;
    }
    setSpeakerLevel(0);
    setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
  }, []);

  // Playback raw 24kHz 16-bit PCM chunk
  const playPcmChunk = useCallback((base64Data: string) => {
    if (!audioContextRef.current) return;
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    try {
      // Decode base64 to binary
      const binaryString = atob(base64Data);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const sampleCount = Math.floor(len / 2);
      if (sampleCount === 0) return;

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

      // Calculate output RMS
      const rms = Math.min(1, Math.sqrt(sumSquares / sampleCount) * 2.8);
      setSpeakerLevel(rms);
      setVisualState('speaking');

      // Create AudioBuffer at 24000 Hz
      const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
      audioBuffer.getChannelData(0).set(float32Array);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startTime = Math.max(now, nextPlayTimeRef.current);
      source.start(startTime);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;

      activeSourcesRef.current.push(source);

      // Mute hardware mic and pause speech recognition while doctor speaks to completely eliminate speaker bleed
      if (!isDoctorSpeakingRef.current) {
        isDoctorSpeakingRef.current = true;
        if (micStreamRef.current) {
          micStreamRef.current.getAudioTracks().forEach((track) => {
            track.enabled = false;
          });
        }
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch (e) {}
        }
      }

      source.onended = () => {
        const index = activeSourcesRef.current.indexOf(source);
        if (index > -1) {
          activeSourcesRef.current.splice(index, 1);
        }
        if (activeSourcesRef.current.length === 0) {
          setSpeakerLevel(0);
          // 300ms acoustic room reverb protection before un-muting mic
          setTimeout(() => {
            if (activeSourcesRef.current.length === 0) {
              isDoctorSpeakingRef.current = false;
              setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
              setStatusText('Dr. DoctoMPT is listening...');

              // Unmute mic hardware track
              if (micStreamRef.current && !isMutedRef.current) {
                micStreamRef.current.getAudioTracks().forEach((track) => {
                  track.enabled = true;
                });
              }

              // Restart speech recognition cleanly
              if (recognitionRef.current && !isMutedRef.current) {
                try {
                  recognitionRef.current.start();
                } catch (e) {}
              }
            }
          }, 300);
        }
      };
    } catch (err) {
      console.error('[Gemini Live] Error decoding PCM playback:', err);
    }
  }, []);

  // Connect to Gemini Live
  const connect = useCallback(async () => {
    try {
      setIsConnecting(true);
      setStatusText('Connecting to Dr. DoctoMPT...');
      setVisualState('idle');

      // 1. Fetch Ephemeral Token
      const headers: Record<string, string> = {};
      if (customApiKey.trim()) {
        headers['x-gemini-api-key'] = customApiKey.trim();
      }

      const res = await requestLiveToken(headers);

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to authenticate with live server');
      }

      const { token } = await res.json();
      if (!token) throw new Error('No token returned from server');

      // 2. Initialize AudioContext
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx({ sampleRate: 24000 });
      audioContextRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      nextPlayTimeRef.current = audioCtx.currentTime;

      // 3. Initialize GoogleGenAI with ephemeral token
      const ai = new GoogleGenAI({
        apiKey: token,
        httpOptions: { apiVersion: 'v1alpha' },
      });

      // 4. Pre-fetch Clinic Clinical Core EMR History for returning patients
      let databaseHistoryContext = '';
      try {
        const histRes = await fetch('/api/clinical-core/encounters?limit=5');
        if (histRes.ok) {
          const histData = await histRes.json();
          const encounters = Array.isArray(histData.encounters) ? histData.encounters : [];
          if (encounters.length > 0) {
            const recordsSummary = encounters
              .slice(0, 5)
              .map((enc: Encounter) => {
                const draft = enc.clinicalDraft;
                const rxMeds = draft?.medications
                  ? draft.medications.map((m) => `${m.brandName} (${m.dosage || ''})`).join(', ')
                  : 'None';
                const rxTests = draft?.recommendedTests
                  ? draft.recommendedTests.join(', ')
                  : 'None';
                return `- Patient: "${enc.patientContext.displayName || 'Unknown'}" (Age: ${enc.patientContext.ageYears ?? 'Unknown'}), Date: ${enc.createdAt?.split('T')[0] || 'Previous'}. Chief Complaint: ${draft?.chiefComplaint || 'General Consultation'}. Impression: ${draft?.clinicalImpression || 'Assessed'}. Draft Medications: [${rxMeds}]. Tests: [${rxTests}].`;
              })
              .join('\n');
            databaseHistoryContext = `\n\n[CLINICAL CORE ELECTRONIC HEALTH RECORDS]:\n${recordsSummary}`;
          }
        }
      } catch (histErr) {
        console.warn('[Gemini Live] Prior database history notice:', histErr);
      }

      // 5. Connect to Live Session (Gemini 3.8 Live)
      const isElevenLabs = voiceName?.startsWith('ElevenLabs');
      const geminiVoice = isElevenLabs ? 'Charon' : (voiceName || 'Charon');

      const session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: geminiVoice,
              },
            },
          },
          systemInstruction: {
            parts: [{ text: `${customSystemInstruction}${databaseHistoryContext}` }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            console.log('[Gemini Live] WebSocket opened');
            setIsConnected(true);
            setIsConnecting(false);
            setStatusText('Connecting to Dr. DoctoMPT...');
            setVisualState('listening');
          },
          onmessage: (msg: any) => {
            const content = msg.serverContent;
            if (!content) return;

            // Interruption handling (barge-in)
            if (content.interrupted) {
              handleInterruption();
              if (currentDoctorTurnRef.current.trim()) {
                const interruptedText = currentDoctorTurnRef.current.trim() + ' ... [interrupted]';
                const activeId = currentDoctorMsgIdRef.current;
                setTranscript((prev) => {
                  if (activeId && prev.some((t) => t.id === activeId)) {
                    return prev.map((t) =>
                      t.id === activeId ? { ...t, text: interruptedText } : t
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId || `turn_${Date.now()}_doctor_interrupted`,
                      role: 'doctor',
                      text: interruptedText,
                      timestamp: new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    },
                  ];
                });
                currentDoctorTurnRef.current = '';
                currentDoctorMsgIdRef.current = null;
              }
            }

            // Stream doctor text into the consultation log FIRST (before scheduling audio playback)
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
              const liveText = currentDoctorTurnRef.current.trimStart();
              if (liveText) {
                if (!currentDoctorMsgIdRef.current) {
                  currentDoctorMsgIdRef.current = `turn_${Date.now()}_doctor_live`;
                }
                const activeId = currentDoctorMsgIdRef.current;
                const ts = new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                setTranscript((prev) => {
                  if (prev.some((t) => t.id === activeId)) {
                    return prev.map((t) =>
                      t.id === activeId ? { ...t, text: liveText } : t
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId,
                      role: 'doctor',
                      text: liveText,
                      timestamp: ts,
                    },
                  ];
                });
              }
            }

            // Audio output chunks (play after transcript text is queued in the log)
            if (content.modelTurn?.parts) {
              for (const part of content.modelTurn.parts) {
                if (part.inlineData && part.inlineData.data) {
                  if (!isElevenLabs) {
                    playPcmChunk(part.inlineData.data);
                  }
                }
              }
            }

            // Spoken input transcription (Patient) — stream immediately and ALWAYS place BEFORE the active doctor reply
            if (content.inputTranscription?.text) {
              currentUserTurnRef.current += content.inputTranscription.text;
              const liveUserText = currentUserTurnRef.current.trimStart();
              if (liveUserText) {
                if (!currentUserMsgIdRef.current) {
                  currentUserMsgIdRef.current = `turn_${Date.now()}_patient_live`;
                }
                const userId = currentUserMsgIdRef.current;
                const doctorId = currentDoctorMsgIdRef.current;
                const ts = new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                setTranscript((prev) => {
                  if (prev.some((t) => t.id === userId)) {
                    return prev.map((t) =>
                      t.id === userId ? { ...t, text: liveUserText } : t
                    );
                  }
                  const newItem = { id: userId, role: 'patient' as const, text: liveUserText, timestamp: ts };
                  if (doctorId) {
                    const docIdx = prev.findIndex((t) => t.id === doctorId);
                    if (docIdx !== -1) {
                      return [...prev.slice(0, docIdx), newItem, ...prev.slice(docIdx)];
                    }
                  }
                  return [...prev, newItem];
                });
              }
            }

            // Turn completion — finalize both bubbles cleanly in chronological order (Patient -> Doctor)
            if (content.turnComplete || content.generationComplete) {
              if (currentUserTurnRef.current.trim()) {
                const userTurnText = currentUserTurnRef.current.trim();
                const userId = currentUserMsgIdRef.current;
                const doctorId = currentDoctorMsgIdRef.current;

                // Extract patient name & age if spoken during consultation
                const nameMatch = userTurnText.match(
                  /(?:my name is|i am|i'm|name:?)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)?)/i
                );
                if (
                  nameMatch &&
                  nameMatch[1] &&
                  !nameMatch[1].toLowerCase().includes('doctor')
                ) {
                  setPatientName(nameMatch[1].trim());
                }

                const ageMatch = userTurnText.match(/(\d{1,2})\s*(?:years|yrs|year old|yo)/i);
                if (ageMatch && ageMatch[1]) {
                  setPatientAge(ageMatch[1]);
                }

                setTranscript((prev) => {
                  if (userId && prev.some((t) => t.id === userId)) {
                    return prev.map((t) =>
                      t.id === userId ? { ...t, text: userTurnText } : t
                    );
                  }
                  const last = prev[prev.length - 1];
                  if (last && last.role === 'patient') {
                    const normLast = last.text.trim().toLowerCase();
                    const normUser = userTurnText.toLowerCase();
                    if (normLast === normUser || normLast.includes(normUser) || normUser.includes(normLast)) {
                      return prev;
                    }
                  }
                  const newItem = {
                    id: userId || `turn_${Date.now()}_patient`,
                    role: 'patient' as const,
                    text: userTurnText,
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  };
                  if (doctorId) {
                    const docIdx = prev.findIndex((t) => t.id === doctorId);
                    if (docIdx !== -1) {
                      return [...prev.slice(0, docIdx), newItem, ...prev.slice(docIdx)];
                    }
                  }
                  return [...prev, newItem];
                });
                currentUserTurnRef.current = '';
                currentUserMsgIdRef.current = null;
              }

              if (currentDoctorTurnRef.current.trim()) {
                const docTurnText = currentDoctorTurnRef.current.trim();
                const activeId = currentDoctorMsgIdRef.current;
                setTranscript((prev) => {
                  if (activeId && prev.some((t) => t.id === activeId)) {
                    return prev.map((t) =>
                      t.id === activeId ? { ...t, text: docTurnText } : t
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: activeId || `turn_${Date.now()}_doctor`,
                      role: 'doctor',
                      text: docTurnText,
                      timestamp: new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    },
                  ];
                });
                if (isElevenLabs) {
                  playElevenLabsSpeech(docTurnText, voiceName);
                }
                currentDoctorTurnRef.current = '';
                currentDoctorMsgIdRef.current = null;
              }
            }
          },
          onerror: (err: any) => {
            console.warn('[Gemini Live] Socket notice:', err);
            setStatusText('Connection notice encountered.');
          },
          onclose: () => {
            console.log('[Gemini Live] WebSocket closed');
            setIsConnected(false);
            setIsConnecting(false);
            setStatusText('Consultation ended.');
            setVisualState('idle');
            stopAudio();
          },
        },
      });

      sessionRef.current = session;

      // 5. Send opening turn prompt or resume ongoing consultation context
      try {
        let initialPromptText = getGreetingPrompt(consultationLanguage);
        if (transcriptRef.current && transcriptRef.current.length > 0) {
          const recentDialogue = transcriptRef.current
            .slice(-6)
            .map((t) => `${t.role.toUpperCase()}: ${t.text}`)
            .join('\n');
          initialPromptText = `You are continuing an ongoing clinical consultation with the patient. Here is the recent conversation transcript:\n${recentDialogue}\n\nPlease smoothly continue from the last clinical point without introducing yourself from scratch.`;
        }

        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: initialPromptText,
                },
              ],
            },
          ],
          turnComplete: true,
        });
        setVisualState('speaking');
        setStatusText('Dr. DoctoMPT is speaking...');
      } catch (introErr) {
        console.warn('[Gemini Live] Error sending intro greeting prompt:', introErr);
      }

      // 6. Setup Microphone & AudioWorklet for 16kHz PCM streaming
      try {
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        };
        if (audioDeviceId) {
          audioConstraints.deviceId = { exact: audioDeviceId };
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
        });
        micStreamRef.current = stream;

        // Create mic capture audio context
        const micCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        micAudioContextRef.current = micCtx;
        const sourceNode = micCtx.createMediaStreamSource(stream);

        // Inline AudioWorklet code to downsample to 16kHz and buffer 100ms PCM chunks (1600 samples)
        const workletCode = `
          class PcmDownsamplerProcessor extends AudioWorkletProcessor {
            constructor() {
              super();
              this.inputSampleRate = sampleRate;
              this.targetSampleRate = 16000;
              this.chunkSize = 1600; // 100ms at 16kHz
              this.buffer = new Float32Array(this.chunkSize);
              this.bufferIndex = 0;
            }

            process(inputs) {
              const input = inputs[0];
              if (!input || !input[0]) return true;
              const inputChannel = input[0];

              const ratio = this.inputSampleRate / this.targetSampleRate;
              const newLength = Math.floor(inputChannel.length / ratio);

              for (let i = 0; i < newLength; i++) {
                const origIndex = Math.floor(i * ratio);
                this.buffer[this.bufferIndex++] = inputChannel[origIndex];

                if (this.bufferIndex >= this.chunkSize) {
                  this.port.postMessage(this.buffer.slice(0, this.chunkSize));
                  this.bufferIndex = 0;
                }
              }

              return true;
            }
          }
          registerProcessor('pcm-downsampler-processor', PcmDownsamplerProcessor);
        `;

        const workletBlob = new Blob([workletCode], {
          type: 'application/javascript',
        });
        const workletUrl = URL.createObjectURL(workletBlob);

        await micCtx.audioWorklet.addModule(workletUrl);
        URL.revokeObjectURL(workletUrl);

        const workletNode = new AudioWorkletNode(
          micCtx,
          'pcm-downsampler-processor'
        );
        workletNodeRef.current = workletNode;

        workletNode.port.onmessage = (e) => {
          // Gating: If muted, doctor is speaking, or session closed, do not send audio to avoid acoustic echo loops
          if (isMutedRef.current || isDoctorSpeakingRef.current || !sessionRef.current) return;
          const floatSamples: Float32Array = e.data;
          if (!floatSamples || floatSamples.length === 0) return;

          // Convert Float32 to 16-bit signed PCM little-endian
          const numSamples = floatSamples.length;
          const pcmBuffer = new Int16Array(numSamples);
          let sumSq = 0;

          for (let i = 0; i < numSamples; i++) {
            const s = Math.max(-1, Math.min(1, floatSamples[i]));
            pcmBuffer[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            sumSq += s * s;
          }

          // Calculate Mic RMS
          const currentRms = Math.min(1, Math.sqrt(sumSq / numSamples) * 3);
          setMicLevel(currentRms);

          // Convert Int16Array to base64
          const uint8 = new Uint8Array(pcmBuffer.buffer);
          let binary = '';
          const len = uint8.byteLength;
          for (let i = 0; i < len; i++) {
            binary += String.fromCharCode(uint8[i]);
          }
          const base64Pcm = btoa(binary);

          // Send to Gemini Live Session with both media and audio keys
          try {
            sessionRef.current.sendRealtimeInput({
              media: {
                data: base64Pcm,
                mimeType: 'audio/pcm;rate=16000',
              },
              audio: {
                data: base64Pcm,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch (err) {
            // Socket might be closing
          }
        };

        sourceNode.connect(workletNode);

        // Native WebSocket Input Transcription:
        // Gemini Live directly receives 16kHz PCM audio via workletNode and transcribes patient speech natively
        // via inputAudioTranscription with server-side echo cancellation, avoiding laptop speaker audio loopback.
      } catch (micErr: any) {
        console.warn(
          '[Gemini Live] Microphone access could not be acquired:',
          micErr
        );
        setStatusText('Microphone unavailable. You can use the text input below.');
      }
    } catch (error: any) {
      console.warn('[Gemini Live] Connection notice:', error);
      setIsConnected(false);
      setIsConnecting(false);
      const cleanMsg = formatErrorMessage(error);
      setStatusText(cleanMsg || 'Failed to start consultation.');
      setVisualState('idle');
      stopAudio();
    }
  }, [
    audioDeviceId,
    consultationLanguage,
    customApiKey,
    customSystemInstruction,
    handleInterruption,
    playPcmChunk,
    stopAudio,
    voiceName,
  ]);

  // Disconnect session
  const disconnect = useCallback(() => {
    setStatusText('Ending consultation...');
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch (e) {
        // Ignore
      }
      sessionRef.current = null;
    }
    stopAudio();
    setIsConnected(false);
    setIsConnecting(false);
    setVisualState('idle');
    setStatusText('Consultation ended.');
  }, [stopAudio]);

  // Toggle Mute
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      // Toggle physical mic tracks immediately
      if (micStreamRef.current) {
        micStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = !next;
        });
      }
      if (recognitionRef.current) {
        try {
          if (next) {
            recognitionRef.current.abort();
          } else {
            recognitionRef.current.start();
          }
        } catch (e) {}
      }
      if (next && sessionRef.current) {
        try {
          sessionRef.current.sendRealtimeInput({ audioStreamEnd: true });
        } catch (e) {}
      }
      return next;
    });
  }, []);

  // Speak text using the configured ElevenLabs doctor voice (never harsh OS speechSynthesis)
  const speakDoctorText = useCallback(
    (text: string, onComplete?: () => void) => {
      if (typeof window === 'undefined' || !text.trim()) return;

      // Cancel any lingering browser speech synthesis just in case
      if (window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch (e) {}
      }

      // Add to transcript
      setTranscript((prev) => [
        ...prev,
        {
          id: `sim_doc_${Date.now()}`,
          role: 'doctor',
          text,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);

      const targetVoice = voiceName.startsWith('ElevenLabs-') ? voiceName : 'ElevenLabs-Ayush';
      playElevenLabsSpeech(text, targetVoice).finally(() => {
        if (onComplete) onComplete();
      });
    },
    [playElevenLabsSpeech, voiceName]
  );

  // Send text turn through Gemini Live when connected, or Clinical Core (/api/clinical-core/turn)
  const sendTextMessage = useCallback(
    async (text: string) => {
      if (!text.trim()) return;

      const userText = text.trim();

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

      const ageMatch = userText.match(/(\d{1,2})\s*(?:years|yrs|year old|yo)/i);
      if (ageMatch && ageMatch[1]) {
        setPatientAge(ageMatch[1]);
      }

      const newTurn: TranscriptItem = {
        id: `turn_${Date.now()}_patient_manual`,
        role: 'patient',
        text: userText,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      setTranscript((prev) => [...prev, newTurn]);

      if (sessionRef.current && isConnected) {
        try {
          sessionRef.current.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: userText }],
              },
            ],
            turnComplete: true,
          });
          setVisualState('speaking');
          return;
        } catch (e) {
          console.warn('[Gemini Live] Error sending live text turn:', e);
        }
      }

      // Route through Clinical Core BFF (/api/clinical-core/turn) — zero simulated fake medical advice
      setVisualState('writing');
      setStatusText('Consulting Clinical Core...');
      try {
        const res = await fetch('/api/clinical-core/turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            encounterId,
            patientId,
            channel: 'old_doctor',
            language: consultationLanguage,
            message: userText,
            patientContext,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            data?.error ||
              (res.status === 401
                ? 'Please sign in using the session bar before sending clinical messages.'
                : 'Clinical Core service is unavailable (503).')
          );
        }
        const replyText =
          typeof data?.responseText === 'string' && data.responseText.trim()
            ? data.responseText.trim()
            : 'Clinical Core processed your message.';

        if (onClinicalTurnResult && data?.encounter) {
          onClinicalTurnResult(data as ClinicalTurnResponseState);
        }
        speakDoctorText(replyText);
      } catch (err) {
        const errMessage =
          err instanceof Error ? err.message : 'Clinical Core request failed.';
        setStatusText(errMessage);
        setVisualState('idle');
        setTranscript((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'doctor',
            text: `⚠️ ${errMessage}`,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ]);
      }
    },
    [
      consultationLanguage,
      encounterId,
      isConnected,
      onClinicalTurnResult,
      patientContext,
      patientId,
      speakDoctorText,
    ]
  );

  // Simulated Doctor Walkthrough for Offline / Quota-depleted Demo
  const startSimulatedConsultation = useCallback(() => {
    setIsConnected(true);
    setIsConnecting(false);
    setStatusText('Dr. DoctoMPT is speaking...');

    // First greeting turn in selected consultation language
    const greeting = getSimulatedGreeting(consultationLanguage);
    speakDoctorText(greeting);
  }, [consultationLanguage, speakDoctorText]);

  // Set visual state to 'writing' when generating prescription
  const setWritingState = useCallback((isWriting: boolean) => {
    setVisualState(isWriting ? 'writing' : 'idle');
    if (isWriting) {
      setStatusText('Dr. DoctoMPT is preparing your prescription...');
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAudio();
      if (sessionRef.current) {
        try {
          sessionRef.current.close();
        } catch (e) {}
      }
    };
  }, [stopAudio]);

  return {
    isConnected,
    isConnecting,
    isMuted,
    statusText,
    setStatusText,
    visualState,
    micLevel,
    speakerLevel,
    transcript,
    setTranscript,
    patientName,
    setPatientName,
    patientAge,
    setPatientAge,
    connect,
    disconnect,
    toggleMute,
    sendTextMessage,
    setWritingState,
    startSimulatedConsultation,
    speakDoctorText,
  };
}
