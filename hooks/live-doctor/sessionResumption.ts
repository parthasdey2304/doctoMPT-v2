'use client';

import { useRef, useCallback, useEffect } from 'react';
import {
  ConsultationLanguage,
  DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  buildSystemInstructionWithLanguage,
} from '@/lib/constants';
import { buildChatReconnectContext } from '@/lib/patient-memory';
import { requestLiveToken } from '@/lib/request-live-token';
import type { PatientContext } from '@/lib/schemas/clinical-core';
import type { PrescriptionData } from '@/types/consultation';
import { LIVE_DOCTOR_SYSTEM_AWARENESS, type LiveDoctorMessage } from './types';

export function formatStructuredPatientContext(
  ctx?: Partial<PatientContext>
): string {
  if (!ctx) return '';
  const lines: string[] = [];
  if (ctx.displayName) lines.push(`Patient Name: ${ctx.displayName}`);
  if (typeof ctx.ageYears === 'number') lines.push(`Age: ${ctx.ageYears} years`);
  if (ctx.sexAtBirth && ctx.sexAtBirth !== 'unknown')
    lines.push(`Sex at Birth: ${ctx.sexAtBirth}`);
  if (typeof ctx.weightKg === 'number') lines.push(`Weight: ${ctx.weightKg} kg`);
  if (ctx.pregnancyStatus && ctx.pregnancyStatus !== 'unknown')
    lines.push(`Pregnancy / Lactation Status: ${ctx.pregnancyStatus}`);
  if (ctx.allergies && ctx.allergies.length > 0)
    lines.push(`Known Allergies (CRITICAL): ${ctx.allergies.join(', ')}`);
  if (ctx.chronicConditions && ctx.chronicConditions.length > 0)
    lines.push(`Chronic Conditions: ${ctx.chronicConditions.join(', ')}`);
  if (ctx.activeMedications && ctx.activeMedications.length > 0)
    lines.push(`Active Medications: ${ctx.activeMedications.join(', ')}`);
  if (ctx.renalImpairment) lines.push('Renal Impairment: Yes');
  if (ctx.hepaticImpairment) lines.push('Hepatic Impairment: Yes');

  if (lines.length === 0) return '';
  return `STRUCTURED PATIENT CONTEXT (VERIFIED INTAKE):\n${lines.join('\n')}`;
}

export function buildLiveSystemPrompt(params: {
  customSystemInstruction?: string;
  consultationLanguage: ConsultationLanguage;
  externalPatientContext?: string;
  structuredPatientContext?: Partial<PatientContext>;
  loadedHistorySummary?: string;
  messages: LiveDoctorMessage[];
  patientName?: string;
  patientAge?: string;
  activePrescription?: PrescriptionData | null;
}): string {
  const reconnectMemory = buildChatReconnectContext(params.messages, {
    patientName: params.patientName || undefined,
    patientAge: params.patientAge || undefined,
    prescription: params.activePrescription,
    maxTurns: 40,
  });

  const memoryBlocks = [
    formatStructuredPatientContext(params.structuredPatientContext),
    params.externalPatientContext?.trim() || '',
    params.loadedHistorySummary?.trim() || '',
    reconnectMemory.trim(),
  ].filter(Boolean);

  const baseSystemInstruction =
    params.customSystemInstruction?.trim() || DEFAULT_DOCTOR_SYSTEM_INSTRUCTION;

  return `${buildSystemInstructionWithLanguage(
    baseSystemInstruction,
    params.consultationLanguage
  )}${LIVE_DOCTOR_SYSTEM_AWARENESS}${
    memoryBlocks.length > 0 ? `\n\n${memoryBlocks.join('\n\n')}` : ''
  }`;
}

export function useSessionResumption(customApiKey: string) {
  const prefetchedTokenRef = useRef<{
    token: string;
    expiresAt: number;
    apiKey: string;
  } | null>(null);
  const prefetchInFlightRef = useRef<Promise<string | null> | null>(null);
  const resumptionHandleRef = useRef<string | null>(null);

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

  const fetchFreshToken = useCallback(async (): Promise<string | null> => {
    prefetchedTokenRef.current = null;
    const keySnapshot = customApiKey.trim();
    const headers: Record<string, string> = {};
    if (keySnapshot) headers['x-gemini-api-key'] = keySnapshot;
    const res = await requestLiveToken(headers);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to obtain Gemini Live token.');
    }
    const data = await res.json().catch(() => ({}));
    return data?.token || null;
  }, [customApiKey]);

  const consumeOrFetchToken = useCallback(async (): Promise<string | null> => {
    const keySnapshot = customApiKey.trim();
    const cached = prefetchedTokenRef.current;
    if (cached && cached.apiKey === keySnapshot && cached.expiresAt > Date.now()) {
      prefetchedTokenRef.current = null;
      return cached.token;
    }
    const token = await prefetchLiveToken();
    if (token) {
      prefetchedTokenRef.current = null;
      return token;
    }
    return fetchFreshToken();
  }, [customApiKey, fetchFreshToken, prefetchLiveToken]);

  useEffect(() => {
    prefetchedTokenRef.current = null;
    void prefetchLiveToken();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const cached = prefetchedTokenRef.current;
        if (!cached || cached.expiresAt <= Date.now()) {
          void prefetchLiveToken();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [customApiKey, prefetchLiveToken]);

  const resetSessionResumption = useCallback(() => {
    resumptionHandleRef.current = null;
  }, []);

  return {
    resumptionHandleRef,
    prefetchLiveToken,
    fetchFreshToken,
    consumeOrFetchToken,
    resetSessionResumption,
  };
}
