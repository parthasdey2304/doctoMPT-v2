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
  validateClinicalSafety,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ClinicalDraftSchema,
  PatientContextSchema,
} from '@/lib/schemas/clinical-core';

const SafetyValidateRequestSchema = z.object({
  patientContext: PatientContextSchema,
  draft: ClinicalDraftSchema,
});

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const rawBody = await req.json().catch(() => null);
    const parsed = SafetyValidateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid safety validation payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const scopedPatientId = assertPatientOwnership(
      auth,
      parsed.data.patientContext.patientId
    );

    const result = await validateClinicalSafety(
      auth,
      {
        patientContext: { ...parsed.data.patientContext, patientId: scopedPatientId },
        draft: parsed.data.draft,
      },
      traceId
    );

    emitClinicalSpan('api.clinical_core.safety_validate', {
      traceId,
      encounterId: parsed.data.draft.encounterId,
      metadata: {
        safe: result.safe,
        alertCount: result.alerts.length,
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
    const message = error instanceof Error ? error.message : 'Safety validation failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
