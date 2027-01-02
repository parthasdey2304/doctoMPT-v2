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
  runClinicalTurn,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ChannelSchema,
  ConsultationLanguageSchema,
  PatientContextSchema,
} from '@/lib/schemas/clinical-core';

const TurnRequestSchema = z.object({
  encounterId: z.string().min(1).optional(),
  patientId: z.string().min(1).optional(),
  channel: ChannelSchema.default('live_doctor'),
  departmentId: z.string().nullable().optional(),
  specialistDoctorId: z.string().nullable().optional(),
  language: ConsultationLanguageSchema.default('auto'),
  message: z.string().min(1),
  patientContext: PatientContextSchema.optional(),
  generateDraft: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const rawBody = await req.json().catch(() => null);
    const parsed = TurnRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid clinical turn payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const scopedPatientId = assertPatientOwnership(
      auth,
      input.patientId || input.patientContext?.patientId
    );

    const normalizedContext = input.patientContext
      ? { ...input.patientContext, patientId: scopedPatientId }
      : undefined;

    const result = await runClinicalTurn(
      auth,
      {
        encounterId: input.encounterId,
        patientId: scopedPatientId,
        channel: input.channel,
        departmentId: input.departmentId ?? null,
        specialistDoctorId: input.specialistDoctorId ?? null,
        language: input.language,
        message: input.message,
        patientContext: normalizedContext,
        generateDraft: input.generateDraft,
      },
      traceId
    );

    emitClinicalSpan('api.clinical_core.turn', {
      traceId,
      encounterId: result.encounter.encounterId,
      channel: input.channel,
      metadata: {
        triageTier: result.triageTier,
        alertCount: result.safetyAlerts.length,
        hasDraft: Boolean(result.clinicalDraft),
      },
    });

    return NextResponse.json(result, { status: 200 });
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
    const message = error instanceof Error ? error.message : 'Clinical turn failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
