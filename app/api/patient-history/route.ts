import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import {
  ClinicalCoreClientError,
  getPatientHistoryFromClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import type { Encounter } from '@/lib/schemas/clinical-core';

function formatEncounterHistorySummary(encounters: Encounter[]): string {
  if (!encounters.length) return '';
  return encounters
    .map((enc, idx) => {
      const draft = enc.clinicalDraft;
      const meds = (draft?.medications || [])
        .map((m) => [m.brandName, m.dosage, m.frequency].filter(Boolean).join(' '))
        .filter(Boolean)
        .join('; ');
      return [
        `Visit #${idx + 1} (${enc.createdAt || 'Previous'}) — Channel: ${enc.channel}`,
        `Chief Complaint: ${draft?.chiefComplaint || 'General Consultation'}`,
        draft?.clinicalImpression ? `Impression: ${draft.clinicalImpression}` : null,
        meds ? `Prior Draft Medications: ${meds}` : null,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}

export async function GET(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const { searchParams } = new URL(req.url);
    const requestedPatientId = (searchParams.get('patientId') || '').trim();
    const excludeId = (searchParams.get('excludeId') || '').trim();
    const limitRaw = Number(searchParams.get('limit') || '5');
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.floor(limitRaw), 1), 10)
      : 5;

    const scopedPatientId = assertPatientOwnership(auth, requestedPatientId || undefined);

    const encounters = await getPatientHistoryFromClinicalCore(
      auth,
      scopedPatientId,
      limit,
      traceId
    );
    const filtered = excludeId
      ? encounters.filter((e) => e.encounterId !== excludeId)
      : encounters;

    const summary = formatEncounterHistorySummary(filtered);

    emitClinicalSpan('api.patient_history.read', {
      traceId,
      metadata: { count: filtered.length, role: auth.role },
    });

    return NextResponse.json({
      source: 'clinical_core',
      patientId: scopedPatientId,
      totalFound: filtered.length,
      matches: filtered.map((e) => ({
        id: e.encounterId,
        createdAt: e.createdAt,
        patientId: e.patientId,
        patientName: e.patientContext.displayName || 'Unknown',
        ageYears: e.patientContext.ageYears,
        channel: e.channel,
        chiefComplaint: e.clinicalDraft?.chiefComplaint || 'General Consultation',
        clinicalImpression: e.clinicalDraft?.clinicalImpression,
        hasPrescription: Boolean(e.clinicalDraft),
        triageTier: e.clinicalDraft?.triageTier,
        referenceCode: e.clinicalDraft?.draftId,
      })),
      summary,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (error instanceof ClinicalCoreClientError) {
      return NextResponse.json(
        { error: error.message, code: error.code, retryable: error.retryable },
        { status: error.status }
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to load patient history';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
