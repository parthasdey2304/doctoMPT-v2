import { test, expect, describe } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION,
  PHYSICAL_PRESCRIPTION_SCHEMA,
  OcrServiceError,
  processPrescriptionWithOcr,
  verifyOcrBufferMagicBytes,
} from '../lib/prescription-ocr';
import { POST as ocrRouteHandler } from '../app/api/ocr-prescription/route';
import { createTestAuthHeader } from '../lib/auth';

describe('Physical Doctor Prescription & Indian Handwriting OCR Integration', () => {
  test('INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION specifies Indian medical handwriting abbreviations and prohibits fabrication', () => {
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('Rx');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('c/o');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('O/E');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('1-0-1');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('1-1-1');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('SOS');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('Dolo 650');
    expect(INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION).toContain('Never invent missing registration numbers');
  });

  test('PHYSICAL_PRESCRIPTION_SCHEMA enforces structured medication, vitals, and handwriting analysis', () => {
    expect(PHYSICAL_PRESCRIPTION_SCHEMA.type).toBeDefined();
    const props = PHYSICAL_PRESCRIPTION_SCHEMA.properties;
    expect(props.doctorName).toBeDefined();
    expect(props.clinicOrHospital).toBeDefined();
    expect(props.diagnosis).toBeDefined();
    expect(props.medications).toBeDefined();
    expect(props.vitals).toBeDefined();
    expect(props.handwritingAnalysisSummary).toBeDefined();
    expect(PHYSICAL_PRESCRIPTION_SCHEMA.required).toContain('medications');
    expect(PHYSICAL_PRESCRIPTION_SCHEMA.required).toContain('handwritingAnalysisSummary');
  });

  test('processPrescriptionWithOcr throws typed OcrServiceError (503) when API key is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const dummyPdf = Buffer.from('%PDF-1.4 mock content for OCR testing');
      await expect(
        processPrescriptionWithOcr({
          buffer: dummyPdf,
          mimeType: 'application/pdf',
          fileName: 'doctor-slip.pdf',
          apiKey: '',
        })
      ).rejects.toThrow(OcrServiceError);
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });

  test('verifyOcrBufferMagicBytes validates PDF, PNG, JPEG headers and rejects mismatched payloads', () => {
    expect(verifyOcrBufferMagicBytes(Buffer.from('%PDF-1.4 test'), 'application/pdf')).toBe(true);
    expect(verifyOcrBufferMagicBytes(Buffer.from('plain text'), 'application/pdf')).toBe(false);
    expect(
      verifyOcrBufferMagicBytes(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        'image/png'
      )
    ).toBe(true);
    expect(verifyOcrBufferMagicBytes(Buffer.from('<svg></svg>'), 'image/png')).toBe(false);
    expect(verifyOcrBufferMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg')).toBe(true);
  });
});

describe('POST /api/ocr-prescription Route Handler', () => {
  test('returns 400 when file is missing in multipart upload', async () => {
    const formData = new FormData();
    const req = new NextRequest('http://localhost:3000/api/ocr-prescription', {
      method: 'POST',
      headers: createTestAuthHeader({ role: 'patient', userId: 'pat-ocr-1' }),
      body: formData,
    });

    const res = await ocrRouteHandler(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('No prescription file provided');
  });

  test('returns 400 for unsupported or disallowed MIME types (including image/svg+xml and image/hiem)', async () => {
    for (const badMime of ['text/plain', 'image/svg+xml', 'image/hiem']) {
      const formData = new FormData();
      const blob = new Blob(['<svg></svg>'], { type: badMime });
      formData.append('file', blob, 'slip.dat');

      const req = new NextRequest('http://localhost:3000/api/ocr-prescription', {
        method: 'POST',
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-ocr-1' }),
        body: formData,
      });

      const res = await ocrRouteHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('Unsupported file format');
    }
  });

  test('returns 400 when file magic bytes do not match declared MIME type', async () => {
    const spoofedBase64 = Buffer.from('not really a pdf').toString('base64');
    const req = new NextRequest('http://localhost:3000/api/ocr-prescription', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...createTestAuthHeader({ role: 'patient', userId: 'pat-ocr-1' }),
      },
      body: JSON.stringify({
        fileBase64: spoofedBase64,
        mimeType: 'application/pdf',
        fileName: 'spoof.pdf',
      }),
    });

    const res = await ocrRouteHandler(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('does not match declared format');
  });

  test('returns 503 OCR_UNAVAILABLE instead of fake fallback when GEMINI_API_KEY is unconfigured', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const dummyBase64 = Buffer.from('%PDF-1.4 dummy prescription').toString('base64');
      const req = new NextRequest('http://localhost:3000/api/ocr-prescription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat-ocr-1' }),
        },
        body: JSON.stringify({
          fileBase64: dummyBase64,
          mimeType: 'application/pdf',
          fileName: 'prescription-page-1.pdf',
        }),
      });

      const res = await ocrRouteHandler(req);
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.code).toBe('OCR_UNAVAILABLE');
      expect(data.retryable).toBe(true);
      expect(data.prescription).toBeUndefined();
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });
});
