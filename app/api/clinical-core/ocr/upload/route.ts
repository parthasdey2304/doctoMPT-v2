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
  uploadOcrToClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ALLOWED_OCR_MIME_TYPES,
  verifyOcrBufferMagicBytes,
} from '@/lib/prescription-ocr';

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

const JsonUploadSchema = z.object({
  encounterId: z.string().min(1).optional(),
  patientId: z.string().min(1).optional(),
  kind: z.enum(['prescription', 'lab_report']),
  mimeType: z.string().min(1),
  filename: z.string().optional(),
  base64Data: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const contentType = req.headers.get('content-type') || '';

    let encounterId: string | undefined;
    let requestedPatientId: string | undefined;
    let kind: 'prescription' | 'lab_report' = 'prescription';
    let mimeType = '';
    let filename = 'document.pdf';
    let base64Data = '';
    let buffer: Buffer;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      const rawKind = formData.get('kind');
      const rawPid = formData.get('patientId');
      const rawEid = formData.get('encounterId');

      if (rawKind === 'lab_report' || rawKind === 'prescription') {
        kind = rawKind;
      }
      if (typeof rawPid === 'string' && rawPid.trim()) {
        requestedPatientId = rawPid.trim();
      }
      if (typeof rawEid === 'string' && rawEid.trim()) {
        encounterId = rawEid.trim();
      }
      if (!file) {
        return NextResponse.json(
          { error: 'Document file is required' },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { error: 'File size exceeds 20MB limit' },
          { status: 400 }
        );
      }
      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      base64Data = buffer.toString('base64');
      filename = file.name || filename;
      mimeType = file.type || '';
    } else {
      const rawBody = await req.json().catch(() => null);
      const parsed = JsonUploadSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Invalid OCR upload payload', issues: parsed.error.issues },
          { status: 400 }
        );
      }
      encounterId = parsed.data.encounterId;
      requestedPatientId = parsed.data.patientId;
      kind = parsed.data.kind;
      mimeType = parsed.data.mimeType;
      filename = parsed.data.filename || filename;
      base64Data = parsed.data.base64Data.replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(base64Data, 'base64');
      if (buffer.length > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { error: 'File size exceeds 20MB limit' },
          { status: 400 }
        );
      }
    }

    const scopedPatientId = assertPatientOwnership(auth, requestedPatientId);
    const normalizedMime = mimeType.toLowerCase().trim();
    if (!ALLOWED_OCR_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        {
          error: `Unsupported file format (${mimeType}). Allowed: PDF, JPEG, PNG, WEBP, HEIC, HEIF, BMP, TIFF.`,
        },
        { status: 400 }
      );
    }

    if (!verifyOcrBufferMagicBytes(buffer, normalizedMime)) {
      return NextResponse.json(
        {
          error: `Uploaded file content does not match declared format (${normalizedMime}).`,
        },
        { status: 400 }
      );
    }

    const result = await uploadOcrToClinicalCore(
      auth,
      {
        encounterId,
        patientId: scopedPatientId,
        kind,
        mimeType: normalizedMime,
        filename,
        base64Data,
      },
      traceId
    );

    emitClinicalSpan('api.clinical_core.ocr_upload', {
      traceId,
      encounterId: encounterId ?? null,
      metadata: { kind, mimeType: normalizedMime },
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
    const message = error instanceof Error ? error.message : 'OCR upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
