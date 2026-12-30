import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import {
  ClinicalCoreClientError,
  listEncountersFromClinicalCore,
  saveEncounterToClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ChannelSchema,
  ClinicalDraftSchema,
  ConsultationLanguageSchema,
  EncounterStatusSchema,
  EncounterTranscriptItemSchema,
  PatientContextSchema,
} from '@/lib/schemas/clinical-core';

const SaveEncounterRequestSchema = z.object({
  encounterId: z.string().min(1).optional(),
  tenantId: z.string().min(1).optional(),
  patientId: z.string().min(1).optional(),
  channel: ChannelSchema.default('live_doctor'),
  departmentId: z.string().nullable().optional(),
  specialistDoctorId: z.string().nullable().optional(),
  language: ConsultationLanguageSchema.default('auto'),
  status: EncounterStatusSchema.default('draft_ready'),
  patientContext: PatientContextSchema.optional(),
  transcript: z.array(EncounterTranscriptItemSchema).default([]),
  clinicalDraft: ClinicalDraftSchema.nullable().optional(),
});

export async function GET(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const { searchParams } = new URL(req.url);
    const requestedPatientId = searchParams.get('patientId') || undefined;
    const limitRaw = searchParams.get('limit');
    const offsetRaw = searchParams.get('offset');

    const scopedPatientId =
      auth.role === 'patient'
        ? assertPatientOwnership(auth, requestedPatientId)
        : requestedPatientId;

    const encounters = await listEncountersFromClinicalCore(
      auth,
      {
        patientId: scopedPatientId,
        limit: limitRaw ? Number(limitRaw) : undefined,
        offset: offsetRaw ? Number(offsetRaw) : undefined,
      },
      traceId
    );

    emitClinicalSpan('api.clinical_core.encounters.list', {
      traceId,
      metadata: { count: encounters.length, role: auth.role },
    });

    return NextResponse.json({
      status: 'success',
      encounters,
      count: encounters.length,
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
    const message = error instanceof Error ? error.message : 'Failed to list encounters';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const rawBody = await req.json().catch(() => null);
    const parsed = SaveEncounterRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid encounter payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const scopedPatientId = assertPatientOwnership(
      auth,
      input.patientId || input.patientContext?.patientId
    );

    const saved = await saveEncounterToClinicalCore(
      auth,
      {
        encounterId: input.encounterId,
        tenantId: input.tenantId || auth.tenantId,
        patientId: scopedPatientId,
        channel: input.channel,
        departmentId: input.departmentId ?? null,
        specialistDoctorId: input.specialistDoctorId ?? null,
        language: input.language,
        status: input.status,
        patientContext: input.patientContext
          ? { ...input.patientContext, patientId: scopedPatientId }
          : {
              patientId: scopedPatientId,
              displayName: null,
              ageYears: null,
              sexAtBirth: 'unknown',
              weightKg: null,
              pregnancyStatus: 'unknown',
              allergies: [],
              chronicConditions: [],
              activeMedications: [],
              renalImpairment: null,
              hepaticImpairment: null,
            },
        transcript: input.transcript,
        clinicalDraft: input.clinicalDraft ?? null,
      },
      traceId
    );

    emitClinicalSpan('api.clinical_core.encounters.save', {
      traceId,
      encounterId: saved.encounter.encounterId,
      channel: saved.encounter.channel,
      metadata: { status: saved.encounter.status },
    });

    return NextResponse.json({
      status: 'success',
      encounter: saved.encounter,
      auditRefId: saved.auditRefId,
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
    const message = error instanceof Error ? error.message : 'Failed to save encounter';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
