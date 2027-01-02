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
  confirmOcrInClinicalCore,
  getEncounterFromClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  OcrExtractedMedicationSchema,
  OcrLabTestItemSchema,
} from '@/lib/schemas/clinical-core';

const ConfirmOcrSchema = z.object({
  encounterId: z.string().min(1),
  artifactId: z.string().min(1),
  decision: z.enum(['confirmed', 'rejected']),
  editedMedications: z.array(OcrExtractedMedicationSchema).optional(),
  editedTests: z.array(OcrLabTestItemSchema).optional(),
  editedCriticalAlerts: z.array(z.string()).optional(),
});

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const rawBody = await req.json().catch(() => null);
    const parsed = ConfirmOcrSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid OCR confirmation payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    if (auth.role === 'patient') {
      const encounter = await getEncounterFromClinicalCore(
        auth,
        parsed.data.encounterId,
        traceId
      ).catch((err) => {
        if (err instanceof ClinicalCoreClientError && err.status === 404) {
          return null;
        }
        throw err;
      });
      if (encounter) {
        assertPatientOwnership(auth, encounter.patientId);
      }
    }

    const result = await confirmOcrInClinicalCore(auth, parsed.data, traceId);

    emitClinicalSpan('api.clinical_core.ocr_confirm', {
      traceId,
      encounterId: parsed.data.encounterId,
      metadata: {
        artifactId: parsed.data.artifactId,
        decision: parsed.data.decision,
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
    const message = error instanceof Error ? error.message : 'OCR confirmation failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
