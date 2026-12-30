'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import type { ConsultationLanguage } from '@/lib/constants';
import { MouthPose, SpeechLipSync, TextLipSync } from '@/lib/lip-sync';
import type { LiveVisualStateSetter } from './types';

interface UseAudioPipelineOptions {
  consultationLanguage: ConsultationLanguage;
  setVisualState: LiveVisualStateSetter;
  setStatusText: (text: string) => void;
  setErrorText: (err: string | null) => void;
  isMutedRef: { current: boolean };
  sessionRef: { current: any };
  connectAttemptIdRef: { current: number };
  currentUserTurnRef: { current: string };
  currentUserMsgIdRef: { current: string | null };
  upsertPatientTranscript: (msgId: string, text: string, isInterim: boolean) => void;
  removeMessageById: (msgId: string) => void;
}

export function useAudioPipeline({
  consultationLanguage,
  setVisualState,
  setStatusText,
  setErrorText,
  isMutedRef,
  sessionRef,
  connectAttemptIdRef,
  currentUserTurnRef,
  currentUserMsgIdRef,
  upsertPatientTranscript,
  removeMessageById,
}: UseAudioPipelineOptions) {
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [speakRepliesInVisionMode, setSpeakRepliesInVisionMode] = useState(true);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [isDictating, setIsDictating] = useState(false);

  const localTtsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const pendingPcmByteRef = useRef<number | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const recognitionRef = useRef<any>(null);
  const recognitionActiveRef = useRef<boolean>(false);
  const speechWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDictatingRef = useRef<boolean>(false);
  const dictationTextRef = useRef<string>('');
  const dictationMsgIdRef = useRef<string | null>(null);
  const onDictationChangeRef = useRef<((text: string) => void) | undefined>(undefined);
  const restartRecTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextPlayTimeRef = useRef<number>(0);
  const isDoctorSpeakingRef = useRef(false);

  const [speechLipSync] = useState(() => new SpeechLipSync());
  const [textLipSync] = useState(() => new TextLipSync());

  const getMouthPose = useCallback((): MouthPose => {
    const ctx = audioContextRef.current;
    if (ctx && activeSourcesRef.current.length > 0) {
      const latency = ctx.outputLatency || ctx.baseLatency || 0;
      return speechLipSync.sample(ctx.currentTime - latency + 0.03);
    }
    return textLipSync.sample(performance.now() / 1000);
  }, [speechLipSync, textLipSync]);

  const speakTextLocal = useCallback(
    (text: string) => {
      if (
        !speakRepliesInVisionMode ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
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
        // Ignore TTS failures
      }
    },
    [setVisualState, speakRepliesInVisionMode, textLipSync]
  );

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

    recognitionActiveRef.current = false;
    stopRecognitionSafe();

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
  }, [speechLipSync, stopRecognitionSafe]);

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
  }, [isMutedRef, setVisualState, speechLipSync]);

  const ensurePlaybackAudioContext = useCallback(() => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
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

    if (micAudioContextRef.current && micAudioContextRef.current.state === 'suspended') {
      micAudioContextRef.current.resume().catch(() => {});
    }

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

          if (!currentUserMsgIdRef.current) {
            currentUserMsgIdRef.current = `ld_pat_live_${Date.now()}`;
          }
          currentUserTurnRef.current = fullLiveText;
          upsertPatientTranscript(currentUserMsgIdRef.current, fullLiveText, true);
        };

        recognition.onerror = () => {};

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
        // Ignore browser rejections
      }
    },
    [
      connectAttemptIdRef,
      consultationLanguage,
      currentUserMsgIdRef,
      currentUserTurnRef,
      isMutedRef,
      stopRecognitionSafe,
      upsertPatientTranscript,
    ]
  );

  const startDictation = useCallback(
    (onTextChange?: (text: string) => void): boolean => {
      if (typeof window === 'undefined') return false;
      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRec) {
        setErrorText(
          'Live word-by-word dictation is supported in Chrome, Edge, and Safari. You can still speak or type.'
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
    [consultationLanguage, setErrorText, stopRecognitionSafe, upsertPatientTranscript]
  );

  const stopDictation = useCallback(
    (clearPreview = false): { text: string; msgId: string | null } => {
      const finalText = dictationTextRef.current.trim();
      const finalMsgId = dictationMsgIdRef.current;
      isDictatingRef.current = false;
      setIsDictating(false);
      stopRecognitionSafe();
      dictationTextRef.current = '';
      dictationMsgIdRef.current = null;
      onDictationChangeRef.current = undefined;

      if (finalMsgId && (clearPreview || !finalText)) {
        removeMessageById(finalMsgId);
      } else if (finalMsgId && finalText) {
        upsertPatientTranscript(finalMsgId, finalText, false);
      }

      if (sessionRef.current && !isMutedRef.current && !isDoctorSpeakingRef.current) {
        restartRecTimerRef.current = setTimeout(() => {
          startHandsFreeRecognition(connectAttemptIdRef.current);
        }, 150);
      }

      return { text: finalText, msgId: finalMsgId };
    },
    [
      connectAttemptIdRef,
      isMutedRef,
      removeMessageById,
      sessionRef,
      startHandsFreeRecognition,
      stopRecognitionSafe,
      upsertPatientTranscript,
    ]
  );

  const finishDoctorSpeakingTurn = useCallback(() => {
    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    activeSourcesRef.current = [];
    setSpeakerLevel(0);
    isDoctorSpeakingRef.current = false;
    setVisualState((prev) => (prev === 'speaking' ? 'listening' : prev));
    setStatusText('AI Clinical Assistant is watching & listening...');
    if (micStreamRef.current && !isMutedRef.current) {
      micStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
    }
    if (recognitionActiveRef.current && !isDictatingRef.current && !isMutedRef.current) {
      startHandsFreeRecognition(connectAttemptIdRef.current);
    }
  }, [
    connectAttemptIdRef,
    isMutedRef,
    setStatusText,
    setVisualState,
    startHandsFreeRecognition,
  ]);

  const playPcmChunk = useCallback(
    (base64Data: string, mimeType?: string) => {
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
        const startTime = nextPlayTimeRef.current > now ? nextPlayTimeRef.current : now + 0.08;
        source.start(startTime);
        speechLipSync.push(float32Array, sampleRate, startTime);
        nextPlayTimeRef.current = startTime + audioBuffer.duration;
        activeSourcesRef.current.push(source);

        if (!isDoctorSpeakingRef.current) {
          isDoctorSpeakingRef.current = true;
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
    },
    [finishDoctorSpeakingTurn, setVisualState, speechLipSync]
  );

  const attachMicrophoneInput = useCallback(
    async (micStream: MediaStream, attemptId: number) => {
      if (attemptId !== connectAttemptIdRef.current) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = micStream;

      const micCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      micAudioContextRef.current = micCtx;
      if (micCtx.state === 'suspended') {
        await micCtx.resume().catch(() => {});
      }
      const sourceNode = micCtx.createMediaStreamSource(micStream);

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
        const silentSink = micCtx.createGain();
        silentSink.gain.value = 0;
        processor.connect(silentSink);
        silentSink.connect(micCtx.destination);
      }

      if (!isMutedRef.current) {
        startHandsFreeRecognition(attemptId);
      }
    },
    [connectAttemptIdRef, isMutedRef, sessionRef, startHandsFreeRecognition]
  );

  return {
    micLevel,
    speakerLevel,
    speakRepliesInVisionMode,
    setSpeakRepliesInVisionMode,
    audioPlaybackBlocked,
    isDictating,
    micStreamRef,
    recognitionRef,
    recognitionActiveRef,
    isDoctorSpeakingRef,
    getMouthPose,
    speakTextLocal,
    stopLocalSpeech,
    stopAudio,
    handleInterruption,
    ensurePlaybackAudioContext,
    startHandsFreeRecognition,
    startDictation,
    stopDictation,
    playPcmChunk,
    attachMicrophoneInput,
  };
}
