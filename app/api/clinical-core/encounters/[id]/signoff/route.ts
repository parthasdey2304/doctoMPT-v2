import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AuthError,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import {
  ClinicalCoreClientError,
  signOffEncounterInClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import { SignOffDecisionSchema } from '@/lib/schemas/clinical-core';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req, {
      allowedRoles: ['doctor', 'admin'],
    });
    const { id } = await context.params;
    const encounterId = (id || '').trim();
    if (!encounterId) {
      return NextResponse.json({ error: 'Encounter ID is required' }, { status: 400 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = SignOffDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid sign-off payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const result = await signOffEncounterInClinicalCore(
      auth,
      encounterId,
      parsed.data,
      traceId
    );

    emitClinicalSpan('api.clinical_core.signoff', {
      traceId,
      encounterId,
      metadata: { decision: parsed.data.status, role: auth.role },
    });

    return NextResponse.json({
      status: 'success',
      encounter: result.encounter,
      auditRefId: result.auditRefId,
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
    const message = error instanceof Error ? error.message : 'Physician sign-off failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
