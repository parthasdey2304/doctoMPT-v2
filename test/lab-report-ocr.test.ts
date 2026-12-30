import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  OcrServiceError,
  processLabReportWithOcr,
  INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION,
  LAB_REPORT_SCHEMA,
} from '../lib/lab-report-ocr';
import { POST as labOcrRouteHandler } from '../app/api/ocr-lab-report/route';
import { createTestAuthHeader } from '../lib/auth';

describe('Laboratory Diagnostic Reports OCR Engine', () => {
  it('throws typed OcrServiceError (503) instead of synthesizing fake lab reports when API key is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const dummyBuffer = Buffer.from('%PDF-1.4 Mock PDF Content for Lab Report');
      await expect(
        processLabReportWithOcr({
          buffer: dummyBuffer,
          mimeType: 'application/pdf',
          fileName: 'lab-test-blood.pdf',
        })
      ).rejects.toThrow(OcrServiceError);
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });

  it('has a valid schema and system instruction for multimodal vision without fabrication', () => {
    expect(INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION).toContain('COMPLETE BLOOD COUNT');
    expect(INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION).toContain('LIVER FUNCTION');
    expect(INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION).toContain('RENAL / KIDNEY');
    expect(INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION).toContain('Never fabricate');
    expect(LAB_REPORT_SCHEMA.properties.tests).toBeDefined();
    expect(LAB_REPORT_SCHEMA.properties.abnormalFindings).toBeDefined();
  });

  it('POST /api/ocr-lab-report rejects SVG/HIEM and magic-byte mismatches with 400', async () => {
    const authHeaders = createTestAuthHeader({ role: 'patient', userId: 'pat-lab-1' });
    const svgForm = new FormData();
    svgForm.append('file', new Blob(['<svg></svg>'], { type: 'image/svg+xml' }), 'bad.svg');
    const svgRes = await labOcrRouteHandler(
      new NextRequest('http://localhost:3000/api/ocr-lab-report', {
        method: 'POST',
        headers: authHeaders,
        body: svgForm,
      })
    );
    expect(svgRes.status).toBe(400);

    const hiemForm = new FormData();
    hiemForm.append('file', new Blob(['abc'], { type: 'image/hiem' }), 'bad.hiem');
    const hiemRes = await labOcrRouteHandler(
      new NextRequest('http://localhost:3000/api/ocr-lab-report', {
        method: 'POST',
        headers: authHeaders,
        body: hiemForm,
      })
    );
    expect(hiemRes.status).toBe(400);

    const spoofReq = new NextRequest('http://localhost:3000/api/ocr-lab-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        fileBase64: Buffer.from('not-a-pdf').toString('base64'),
        mimeType: 'application/pdf',
        fileName: 'lab.pdf',
      }),
    });
    const spoofRes = await labOcrRouteHandler(spoofReq);
    expect(spoofRes.status).toBe(400);
  });

  it('POST /api/ocr-lab-report returns 503 OCR_UNAVAILABLE when GEMINI_API_KEY is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const req = new NextRequest('http://localhost:3000/api/ocr-lab-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat-lab-1' }),
        },
        body: JSON.stringify({
          fileBase64: Buffer.from('%PDF-1.4 valid header').toString('base64'),
          mimeType: 'application/pdf',
          fileName: 'cbc.pdf',
        }),
      });
      const res = await labOcrRouteHandler(req);
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.code).toBe('OCR_UNAVAILABLE');
      expect(data.retryable).toBe(true);
      expect(data.labReport).toBeUndefined();
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });
});
