import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AuthError,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import {
  ClinicalCoreClientError,
  searchDrugMaster,
} from '@/lib/clinical-core-client';

export async function GET(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const { searchParams } = new URL(req.url);
    const query = (searchParams.get('q') || '').trim();
    if (!query) {
      return NextResponse.json({ status: 'success', query: '', results: [] });
    }
    const result = await searchDrugMaster(auth, query, traceId);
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
    const message = error instanceof Error ? error.message : 'Drug master search failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
