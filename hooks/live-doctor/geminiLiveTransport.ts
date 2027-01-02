'use client';

import { useCallback, useRef } from 'react';
import { GoogleGenAI, Modality, type FunctionResponseScheduling } from '@google/genai';
import {
  type ConsultationLanguage,
  getGreetingPrompt,
} from '@/lib/constants';
import { formatErrorMessage } from '@/lib/error-utils';
import { buildChatReconnectContext } from '@/lib/patient-memory';
import type { PatientContext } from '@/lib/schemas/clinical-core';
import type { PrescriptionData } from '@/types/consultation';
import { buildLiveSystemPrompt } from './sessionResumption';
import {
  CAPTURE_PATIENT_PHOTO_TOOL,
  GET_PATIENT_HISTORY_TOOL,
  REQUEST_DRAFT_SUMMARY_TOOL,
  dispatchLiveToolCalls,
  sanitizeDoctorTranscript,
} from './toolDispatcher';
import type {
  LiveDoctorMessage,
  LiveVisualStateSetter,
  PendingDraftConfirmation,
} from './types';

interface UseGeminiLiveTransportParams {
  customApiKey: string;
  consultationLanguage: ConsultationLanguage;
  voiceNameRef: { current: 'Charon' | 'Aoede' };
  customSystemInstructionRef: { current: string | undefined };
  initialGreetingPromptRef: { current: string | undefined };
  autoGreetRef: { current: boolean };
  extraToolsRef: { current: unknown[] | undefined };
  onCustomToolCallRef: {
    current:
      | ((call: { id?: string; name: string; args?: Record<string, unknown> }) => {
          handled: boolean;
          response?: Record<string, unknown>;
          scheduling?: FunctionResponseScheduling;
        } | void)
      | undefined;
  };
  externalPatientContextRef: { current: string };
  structuredPatientContextRef: { current: Partial<PatientContext> | undefined };
  loadedHistorySummaryRef: { current: string };
  activePrescriptionRef: { current: PrescriptionData | null };
  patientIdRef: { current: string };
  patientNameRef: { current: string };
  patientAgeRef: { current: string };
  messagesRef: { current: LiveDoctorMessage[] };
  setMessages: React.Dispatch<React.SetStateAction<LiveDoctorMessage[]>>;
  setPatientName: (name: string) => void;
  setPatientAge: (age: string) => void;
  setLoadedHistorySummary: (summary: string) => void;
  setIsConnected: (val: boolean) => void;
  setIsConnecting: (val: boolean) => void;
  setIsAnalyzingSnapshot: (val: boolean) => void;
  setStatusText: (text: string) => void;
  setErrorText: (err: string | null) => void;
  setVisualState: LiveVisualStateSetter;
  setFramesSent: React.Dispatch<React.SetStateAction<number>>;
  isConnected: boolean;
  isMutedRef: { current: boolean };
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  sessionRef: { current: any };
  connectAttemptIdRef: { current: number };
  resumptionHandleRef: { current: string | null };
  consumeOrFetchToken: () => Promise<string | null>;
  fetchFreshToken: () => Promise<string | null>;
  prefetchLiveToken: () => Promise<string | null>;
  ensurePlaybackAudioContext: () => AudioContext | null;
  playPcmChunk: (base64Data: string, mimeType?: string) => void;
  attachMicrophoneInput: (micStream: MediaStream, attemptId: number) => Promise<void>;
  handleInterruption: () => void;
  stopAudio: () => void;
  stopLocalSpeech: () => void;
  speakTextLocal: (text: string) => void;
  micStreamRef: { current: MediaStream | null };
  recognitionRef: { current: any };
  recognitionActiveRef: { current: boolean };
  isDoctorSpeakingRef: { current: boolean };
  currentDoctorTurnRef: { current: string };
  currentDoctorMsgIdRef: { current: string | null };
  currentUserTurnRef: { current: string };
  currentUserMsgIdRef: { current: string | null };
  upsertPatientTranscript: (msgId: string, text: string, isInterim: boolean) => void;
  captureFrameBase64: (maxWidth?: number, quality?: number) => string | null;
  captureFrameWebp: (maxWidth?: number, quality?: number) => string | null;
  takeClinicalSnapshotRef: {
    current: (
      reason?: string,
      actor?: 'doctor' | 'patient'
    ) => { ok: boolean; caption?: string; dataUrl?: string; reason?: string };
  };
  onDraftRequested: (pending: PendingDraftConfirmation) => void;
}

export function useGeminiLiveTransport(p: UseGeminiLiveTransportParams) {
  const geminiHasUserDeltaRef = useRef<boolean>(false);

  const connectLive = useCallback(async () => {
    const attemptId = ++p.connectAttemptIdRef.current;
    p.setErrorText(null);
    p.stopLocalSpeech();

    if (p.sessionRef.current) {
      try {
        p.sessionRef.current.close();
      } catch {
        // Ignore
      }
      p.sessionRef.current = null;
    }
    p.stopAudio();

    try {
      p.setIsConnecting(true);
      p.setIsConnected(false);
      p.setStatusText('Connecting to Clinical Assistant...');
      p.setFramesSent(0);

      p.ensurePlaybackAudioContext();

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
          if (attemptId !== p.connectAttemptIdRef.current) {
            micStream.getTracks().forEach((t) => t.stop());
            return null;
          }
          return micStream;
        } catch {
          return null;
        }
      })();

      const token = await p.consumeOrFetchToken();
      if (attemptId !== p.connectAttemptIdRef.current) return;
      if (!token) throw new Error('No ephemeral token returned from server.');

      const ai = new GoogleGenAI({
        apiKey: token,
        httpOptions: { apiVersion: 'v1alpha' },
      });

      const systemPrompt = buildLiveSystemPrompt({
        customSystemInstruction: p.customSystemInstructionRef.current,
        consultationLanguage: p.consultationLanguage,
        externalPatientContext: p.externalPatientContextRef.current,
        structuredPatientContext: p.structuredPatientContextRef.current,
        loadedHistorySummary: p.loadedHistorySummaryRef.current,
        messages: p.messagesRef.current,
        patientName: p.patientNameRef.current,
        patientAge: p.patientAgeRef.current,
        activePrescription: p.activePrescriptionRef.current,
      });

      const existingHandle = p.resumptionHandleRef.current;
      const hasPriorConversation = p.messagesRef.current.length > 0;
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
                prebuiltVoiceConfig: { voiceName: p.voiceNameRef.current },
              },
            },
            systemInstruction: { parts: [{ text: systemPrompt }] },
            tools: [
              {
                functionDeclarations: [
                  CAPTURE_PATIENT_PHOTO_TOOL,
                  REQUEST_DRAFT_SUMMARY_TOOL,
                  GET_PATIENT_HISTORY_TOOL,
                  ...((p.extraToolsRef.current || []) as any[]),
                ],
              },
            ],
            sessionResumption: handle ? { handle } : {},
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
          callbacks: {
            onopen: () => {
              if (attemptId !== p.connectAttemptIdRef.current) return;
              p.setStatusText(
                handle
                  ? 'Resuming your consultation...'
                  : 'Finalizing connection...'
              );
            },
            onmessage: (msg: any) => {
              if (attemptId !== p.connectAttemptIdRef.current) return;

              if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate?.newHandle) {
                p.resumptionHandleRef.current = msg.sessionResumptionUpdate.newHandle;
              }

              const functionCalls = msg.toolCall?.functionCalls;
              if (Array.isArray(functionCalls) && functionCalls.length > 0) {
                dispatchLiveToolCalls(functionCalls, {
                  sessionRef: p.sessionRef,
                  patientIdRef: p.patientIdRef,
                  patientNameRef: p.patientNameRef,
                  patientAgeRef: p.patientAgeRef,
                  setPatientName: p.setPatientName,
                  setPatientAge: p.setPatientAge,
                  setLoadedHistorySummary: p.setLoadedHistorySummary,
                  loadedHistorySummaryRef: p.loadedHistorySummaryRef,
                  takeClinicalSnapshotRef: p.takeClinicalSnapshotRef,
                  onDraftRequested: p.onDraftRequested,
                  onCustomToolCallRef: p.onCustomToolCallRef,
                });
              }

              const content = msg.serverContent;
              if (!content) return;

              if (content.interrupted) {
                p.handleInterruption();
                if (p.currentDoctorTurnRef.current.trim()) {
                  const interruptedText = `${p.currentDoctorTurnRef.current.trim()} ... [interrupted]`;
                  const activeId = p.currentDoctorMsgIdRef.current;
                  p.setMessages((prev) => {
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
                  p.currentDoctorTurnRef.current = '';
                  p.currentDoctorMsgIdRef.current = null;
                }
              }

              let doctorDelta = '';
              if (content.outputTranscription?.text) {
                doctorDelta += content.outputTranscription.text;
              } else if (content.modelTurn?.parts) {
                for (const part of content.modelTurn.parts) {
                  if (part.text) doctorDelta += part.text;
                }
              }

              if (doctorDelta) {
                p.currentDoctorTurnRef.current += doctorDelta;
                const liveText = sanitizeDoctorTranscript(p.currentDoctorTurnRef.current);
                if (liveText) {
                  if (!p.currentDoctorMsgIdRef.current) {
                    p.currentDoctorMsgIdRef.current = `ld_doc_live_${Date.now()}`;
                  }
                  const activeId = p.currentDoctorMsgIdRef.current;
                  const ts = new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  p.setMessages((prev) => {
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
                    p.playPcmChunk(part.inlineData.data, part.inlineData.mimeType);
                  }
                }
              }

              if (content.inputTranscription?.text) {
                if (!geminiHasUserDeltaRef.current) {
                  geminiHasUserDeltaRef.current = true;
                  const incoming = content.inputTranscription.text;
                  if (
                    !p.currentUserTurnRef.current ||
                    incoming.trim().length >= p.currentUserTurnRef.current.trim().length
                  ) {
                    p.currentUserTurnRef.current = incoming;
                  }
                } else {
                  p.currentUserTurnRef.current =
                    (p.currentUserTurnRef.current ? `${p.currentUserTurnRef.current} ` : '') +
                    content.inputTranscription.text;
                }
                const liveUserText = p.currentUserTurnRef.current.replace(/\s+/g, ' ').trim();
                if (liveUserText) {
                  if (!p.currentUserMsgIdRef.current) {
                    p.currentUserMsgIdRef.current = `ld_pat_live_${Date.now()}`;
                  }
                  p.upsertPatientTranscript(p.currentUserMsgIdRef.current, liveUserText, false);
                }
              }

              if (content.turnComplete || content.generationComplete) {
                if (p.currentUserTurnRef.current.trim()) {
                  const userText = p.currentUserTurnRef.current.trim();
                  const userId = p.currentUserMsgIdRef.current;
                  const doctorId = p.currentDoctorMsgIdRef.current;
                  const nameMatch = userText.match(
                    /(?:my name is|i am|i'm|name:?)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)?)/i
                  );
                  if (
                    nameMatch?.[1] &&
                    !nameMatch[1].toLowerCase().includes('doctor')
                  ) {
                    p.setPatientName(nameMatch[1].trim());
                  }
                  const ageMatch = userText.match(/(\d{1,2})\s*(?:years|yrs|year old|yo|saal)/i);
                  if (ageMatch?.[1]) {
                    p.setPatientAge(ageMatch[1]);
                  }
                  p.setMessages((prev) => {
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
                  p.currentUserTurnRef.current = '';
                  p.currentUserMsgIdRef.current = null;
                  geminiHasUserDeltaRef.current = false;
                }

                if (p.currentDoctorTurnRef.current.trim()) {
                  const docText = sanitizeDoctorTranscript(p.currentDoctorTurnRef.current).trim();
                  const activeId = p.currentDoctorMsgIdRef.current;
                  p.setMessages((prev) => {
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
                  p.currentDoctorTurnRef.current = '';
                  p.currentDoctorMsgIdRef.current = null;
                }
              }
            },
            onerror: (err: any) => {
              if (attemptId !== p.connectAttemptIdRef.current) return;
              lastWsDetail = err?.message || 'WebSocket error';
              p.setErrorText(
                'Live stream encountered a connection issue. You can reconnect or use "Snap & Ask".'
              );
            },
            onclose: (ev: any) => {
              if (attemptId !== p.connectAttemptIdRef.current) return;
              if (ev?.code && ev.code !== 1000) {
                lastWsDetail = `code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}`;
              }
              p.setIsConnected(false);
              p.setIsConnecting(false);
              p.setVisualState('idle');
              p.setStatusText('Live session ended. Tap Reconnect or use Snap & Ask.');
              p.stopAudio();
              void p.prefetchLiveToken();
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
                  : 'Connection timed out. Please check your network and tap Reconnect.'
              )
            );
          }, timeoutMs);
        });

        connectPromise
          .then((lateSession) => {
            if (timedOut || attemptId !== p.connectAttemptIdRef.current) {
              try {
                lateSession?.close();
              } catch {
                // Ignore
              }
            }
          })
          .catch(() => {});

        try {
          return await Promise.race([connectPromise, timeoutPromise]);
        } finally {
          if (timeoutHandle) clearTimeout(timeoutHandle);
        }
      };

      let session: any;
      if (existingHandle) {
        try {
          session = await openSocket(ai, existingHandle, 6_000);
          resumedSession = true;
        } catch {
          if (attemptId !== p.connectAttemptIdRef.current) return;
          p.resumptionHandleRef.current = null;
          p.setStatusText('Starting a fresh live session...');
          const freshToken = await p.fetchFreshToken();
          if (attemptId !== p.connectAttemptIdRef.current) return;
          if (!freshToken) throw new Error('Could not obtain a fresh token to reconnect.');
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
          if (attemptId !== p.connectAttemptIdRef.current) return;
          p.setStatusText('Retrying connection with a fresh session...');
          const freshToken = await p.fetchFreshToken();
          if (attemptId !== p.connectAttemptIdRef.current) return;
          if (!freshToken) throw firstErr;
          const retryAi = new GoogleGenAI({
            apiKey: freshToken,
            httpOptions: { apiVersion: 'v1alpha' },
          });
          session = await openSocket(retryAi, null, 25_000);
        }
      }

      if (attemptId !== p.connectAttemptIdRef.current) {
        try {
          session.close();
        } catch {
          // Ignore
        }
        return;
      }

      p.sessionRef.current = session;
      p.setIsConnected(true);
      p.setIsConnecting(false);
      p.setVisualState(p.isMutedRef.current ? 'idle' : 'listening');
      p.setStatusText(
        resumedSession
          ? 'Reconnected — continuing your consultation...'
          : !p.autoGreetRef.current
          ? 'Clinical Assistant standing by...'
          : 'AI Clinical Assistant is watching & listening...'
      );

      if (!resumedSession && p.autoGreetRef.current) {
        try {
          if (hasPriorConversation) {
            const fullMemory = buildChatReconnectContext(p.messagesRef.current, {
              patientName: p.patientNameRef.current || undefined,
              patientAge: p.patientAgeRef.current || undefined,
              prescription: p.activePrescriptionRef.current,
              maxTurns: 40,
            });
            session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Our live audio reconnected. Do NOT re-introduce yourself. Acknowledge briefly and continue from our record below:\n\n${fullMemory}`,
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
                        p.initialGreetingPromptRef.current?.trim() ||
                        getGreetingPrompt(p.consultationLanguage),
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

      try {
        const micStream = await micSetupPromise;
        if (!micStream) {
          p.setStatusText('Live vision active (microphone unavailable — use text box below).');
          return;
        }
        await p.attachMicrophoneInput(micStream, attemptId);
      } catch {
        p.setStatusText('Live vision active (microphone unavailable — use text box below).');
      }
    } catch (err: unknown) {
      if (attemptId !== p.connectAttemptIdRef.current) return;
      p.setIsConnected(false);
      p.setIsConnecting(false);
      p.setVisualState('idle');
      p.setErrorText(
        formatErrorMessage(err) ||
          'Could not start Live session. Tap Reconnect or use "Snap & Ask".'
      );
      p.setStatusText('Connection failed — tap Reconnect to try again.');
      p.stopAudio();
      void p.prefetchLiveToken();
    }
  }, [p]);

  const disconnectLive = useCallback(
    (silent = false, clearResumption = false) => {
      p.connectAttemptIdRef.current += 1;
      if (clearResumption) p.resumptionHandleRef.current = null;
      const hadSession = Boolean(p.sessionRef.current);
      if (p.sessionRef.current) {
        try {
          p.sessionRef.current.close();
        } catch {
          // Ignore
        }
        p.sessionRef.current = null;
      }
      p.stopAudio();
      p.stopLocalSpeech();
      p.setIsConnected(false);
      p.setIsConnecting(false);
      p.setVisualState('idle');
      if (silent !== true || hadSession) {
        p.setStatusText('Live session ended.');
      }
      void p.prefetchLiveToken();
    },
    [p]
  );

  const silencePlayback = useCallback(() => {
    p.handleInterruption();
    p.stopLocalSpeech();
    p.setVisualState((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, [p]);

  const setMutedState = useCallback(
    (muted: boolean) => {
      p.setIsMuted(muted);
      p.isMutedRef.current = muted;
      if (p.micStreamRef.current) {
        p.micStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !muted;
        });
      }
      if (muted) {
        p.setVisualState((prev) => (prev === 'listening' ? 'idle' : prev));
        if (p.recognitionRef.current) {
          try {
            p.recognitionRef.current.stop();
          } catch {
            // Ignore
          }
        }
      } else if (p.sessionRef.current) {
        p.setVisualState((prev) => (prev === 'idle' ? 'listening' : prev));
        if (
          p.recognitionRef.current &&
          p.recognitionActiveRef.current &&
          !p.isDoctorSpeakingRef.current
        ) {
          try {
            p.recognitionRef.current.start();
          } catch {
            // Ignore
          }
        }
      }
    },
    [p]
  );

  const sendLivePrompt = useCallback(
    (promptText: string): boolean => {
      if (!p.sessionRef.current || !promptText.trim()) return false;
      try {
        p.sessionRef.current.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: promptText }] }],
          turnComplete: true,
        });
        return true;
      } catch {
        return false;
      }
    },
    [p.sessionRef]
  );

  const toggleMute = useCallback(() => {
    p.setIsMuted((prev) => {
      const next = !prev;
      p.isMutedRef.current = next;
      if (p.micStreamRef.current) {
        p.micStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      if (p.recognitionRef.current) {
        try {
          if (next) p.recognitionRef.current.stop();
          else if (p.recognitionActiveRef.current && !p.isDoctorSpeakingRef.current) {
            p.recognitionRef.current.start();
          }
        } catch {
          // Ignore
        }
      }
      return next;
    });
  }, [p]);

  const askWithVision = useCallback(
    async (
      question: string,
      overrideImageDataUrl?: string,
      overrideMimeType?: string
    ) => {
      const trimmedQuestion =
        question.trim() ||
        'Please examine what I am showing you and tell me what you notice.';

      p.setErrorText(null);
      const imageDataUrl =
        overrideImageDataUrl || p.captureFrameWebp(840, 0.85) || undefined;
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

      if (p.isConnected && p.sessionRef.current && !overrideImageDataUrl) {
        p.setMessages((prev) => [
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
          const liveJpegUrl = p.captureFrameBase64(768, 0.78);
          if (liveJpegUrl) {
            const base64Jpeg = liveJpegUrl.replace(/^data:image\/jpeg;base64,/, '');
            p.sessionRef.current.sendRealtimeInput({
              video: { data: base64Jpeg, mimeType: 'image/jpeg' },
            });
            p.setFramesSent((prev) => prev + 1);
          }
          p.sessionRef.current.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: trimmedQuestion }] }],
            turnComplete: true,
          });
          p.setVisualState('speaking');
          return;
        } catch {
          // Fall through to HTTP vision endpoint
        }
      }

      p.setMessages((prev) => [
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

      p.setIsAnalyzingSnapshot(true);
      p.setVisualState('writing');
      p.setStatusText('AI Clinical Assistant is examining your image...');

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (p.customApiKey.trim()) headers['x-gemini-api-key'] = p.customApiKey.trim();

        const res = await fetch('/api/live-doctor-vision', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            patientId: p.patientIdRef.current || undefined,
            imageBase64: imageDataUrl,
            mimeType,
            question: trimmedQuestion,
            history: p.messagesRef.current.slice(-6).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            language: p.consultationLanguage,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not analyze image.');

        const replyText =
          data.reply ||
          'I examined your image, please try again with better lighting.';

        p.setMessages((prev) => [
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

        p.setStatusText('Examination ready — ask a follow-up or snap another view.');
        p.speakTextLocal(replyText);
      } catch (err: unknown) {
        p.setErrorText(formatErrorMessage(err) || 'Failed to examine image.');
        p.setStatusText('Ready to retry.');
        p.setVisualState('idle');
      } finally {
        p.setIsAnalyzingSnapshot(false);
      }
    },
    [p]
  );

  return {
    connectLive,
    disconnectLive,
    silencePlayback,
    setMutedState,
    sendLivePrompt,
    toggleMute,
    askWithVision,
  };
}
