import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ALLOWED_OCR_MIME_TYPES,
  OcrServiceError,
  processPrescriptionWithOcr,
  verifyOcrBufferMagicBytes,
} from '@/lib/prescription-ocr';
import { formatErrorMessage } from '@/lib/error-utils';

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const apiKey =
      req.headers.get('x-gemini-api-key') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;

    let buffer: Buffer;
    let mimeType = '';
    let fileName = 'prescription.pdf';
    let requestedPatientId: string | undefined;

    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      const pidField = formData.get('patientId');
      if (typeof pidField === 'string' && pidField.trim()) {
        requestedPatientId = pidField.trim();
      }

      if (!file) {
        return NextResponse.json(
          { error: 'No prescription file provided. Please upload an image (JPG, PNG) or PDF document.' },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { error: 'File size exceeds maximum limit of 20MB. Please upload a smaller document.' },
          { status: 400 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      fileName = file.name || fileName;
      mimeType = file.type || '';

      if (mimeType === 'application/octet-stream' || !mimeType) {
        const lowerName = fileName.toLowerCase();
        if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
        else if (lowerName.match(/\.(jpe?g)$/)) mimeType = 'image/jpeg';
        else if (lowerName.endsWith('.png')) mimeType = 'image/png';
        else if (lowerName.endsWith('.webp')) mimeType = 'image/webp';
        else if (lowerName.endsWith('.heic')) mimeType = 'image/heic';
        else if (lowerName.endsWith('.heif')) mimeType = 'image/heif';
        else if (lowerName.endsWith('.bmp')) mimeType = 'image/bmp';
        else if (lowerName.match(/\.(tiff?)$/)) mimeType = 'image/tiff';
      }
    } else if (contentType.includes('application/json')) {
      const body = await req.json();
      const { fileBase64, mimeType: declaredMime, fileName: declaredName, patientId } = body || {};
      if (typeof patientId === 'string' && patientId.trim()) {
        requestedPatientId = patientId.trim();
      }

      if (!fileBase64) {
        return NextResponse.json(
          { error: 'fileBase64 data is required for JSON prescription payload.' },
          { status: 400 }
        );
      }

      const cleanBase64 = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { error: 'File size exceeds maximum limit of 20MB. Please upload a smaller document.' },
          { status: 400 }
        );
      }
      mimeType = declaredMime || 'application/pdf';
      if (declaredName) fileName = declaredName;
    } else {
      return NextResponse.json(
        { error: 'Unsupported Content-Type. Please send multipart/form-data or application/json.' },
        { status: 400 }
      );
    }

    if (requestedPatientId) {
      assertPatientOwnership(auth, requestedPatientId);
    }

    const normalizedMime = mimeType.toLowerCase().trim();
    if (!ALLOWED_OCR_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        {
          error: `Unsupported file format (${mimeType}). Please upload a PDF or image file (JPEG, PNG, WEBP, HEIC, HEIF, BMP, TIFF).`,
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

    const startedAt = Date.now();
    const prescription = await processPrescriptionWithOcr({
      buffer,
      mimeType: normalizedMime,
      fileName,
      apiKey: apiKey || undefined,
    });

    emitClinicalSpan('api.ocr_prescription', {
      traceId,
      latencyMs: Date.now() - startedAt,
      metadata: { mimeType: normalizedMime },
    });

    return NextResponse.json({
      success: true,
      prescription,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (error instanceof OcrServiceError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          retryable: error.retryable,
        },
        { status: error.status }
      );
    }
    console.error('OCR API error:', error);
    const cleanMessage = formatErrorMessage(error);
    return NextResponse.json(
      {
        error: `Failed to process prescription OCR: ${cleanMessage}`,
        code: 'OCR_UNAVAILABLE',
        retryable: true,
      },
      { status: 502 }
    );
  }
}
