import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  DELETE as sessionDelete,
  GET as sessionGet,
  POST as sessionPost,
} from '../app/api/auth/session/route';
import { POST as elevenlabsPost } from '../app/api/elevenlabs-tts/route';
import { POST as generatePrescriptionPost } from '../app/api/generate-prescription/route';
import { POST as liveDoctorVisionPost } from '../app/api/live-doctor-vision/route';
import {
  GET as liveTokenGet,
  POST as liveTokenPost,
} from '../app/api/live-token/route';
import { POST as ocrLabReportPost } from '../app/api/ocr-lab-report/route';
import { POST as ocrPrescriptionPost } from '../app/api/ocr-prescription/route';
import { GET as patientHistoryGet } from '../app/api/patient-history/route';
import {
  GET as saveConsultationGet,
  POST as saveConsultationPost,
} from '../app/api/save-consultation/route';
import { createTestAuthHeader } from '../lib/auth';
import {
  setClinicalCoreTransportForTest,
  type ClinicalCoreTransportRequest,
} from '../lib/clinical-core-client';
import {
  clearRecordedSpansForTest,
  emitClinicalSpan,
  getRecordedSpansForTest,
  redactPhi,
} from '../lib/observability';
import {
  ClinicalDraftSchema,
  EncounterSchema,
} from '../lib/schemas/clinical-core';

describe('M1 Auth/RBAC, Next.js API Lockdown, Canonical Contracts & Clinical Core Transport', () => {
  const inMemoryEncounters = new Map<string, any>();

  beforeEach(() => {
    inMemoryEncounters.clear();
    clearRecordedSpansForTest();

    setClinicalCoreTransportForTest(async (req: ClinicalCoreTransportRequest) => {
      if (req.method === 'POST' && req.path === '/api/v1/clinical/encounters') {
        const body = req.body as any;
        const encounterId = body.encounterId || `enc_${inMemoryEncounters.size + 1}`;
        const now = new Date().toISOString();
        const encounter = {
          encounterId,
          tenantId: body.tenantId || 'default',
          patientId: body.patientId,
          channel: body.channel || 'live_doctor',
          departmentId: body.departmentId ?? null,
          specialistDoctorId: body.specialistDoctorId ?? null,
          language: body.language || 'auto',
          status: body.status || 'draft_ready',
          patientContext: body.patientContext || { patientId: body.patientId },
          transcript: body.transcript || [],
          confirmedOcrArtifacts: [],
          pendingOcrArtifacts: [],
          clinicalDraft: body.clinicalDraft ?? null,
          auditRefId: `aud_test_${inMemoryEncounters.size + 1}`,
          createdAt: now,
          updatedAt: now,
        };
        inMemoryEncounters.set(encounterId, encounter);
        return {
          status: 200,
          body: { status: 'success', encounter, auditRefId: encounter.auditRefId },
        };
      }

      if (req.method === 'GET' && req.path.startsWith('/api/v1/clinical/encounters')) {
        const url = new URL(`http://localhost${req.path}`);
        const pid = url.searchParams.get('patient_id');
        let list = Array.from(inMemoryEncounters.values());
        if (pid) list = list.filter((e) => e.patientId === pid);
        return { status: 200, body: { status: 'success', encounters: list, count: list.length } };
      }

      if (req.method === 'GET' && req.path.includes('/history')) {
        const match = req.path.match(/\/patients\/([^/]+)\/history/);
        const pid = match ? decodeURIComponent(match[1]) : '';
        const list = Array.from(inMemoryEncounters.values()).filter((e) => e.patientId === pid);
        return { status: 200, body: { status: 'success', patientId: pid, encounters: list, count: list.length } };
      }

      return { status: 404, body: { detail: 'Not found in test transport' } };
    });
  });

  afterAll(() => {
    setClinicalCoreTransportForTest(null);
  });

  test('rejects unauthenticated requests with 401 across ALL protected Next.js API routes', async () => {
    const checks: Array<{ name: string; res: Promise<Response> }> = [
      {
        name: 'GET /api/save-consultation',
        res: saveConsultationGet(new NextRequest('http://localhost:3000/api/save-consultation')),
      },
      {
        name: 'POST /api/save-consultation',
        res: saveConsultationPost(
          new NextRequest('http://localhost:3000/api/save-consultation', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ transcript: [{ id: '1', role: 'patient', text: 'hi', timestamp: '' }] }),
          })
        ),
      },
      {
        name: 'GET /api/patient-history',
        res: patientHistoryGet(new NextRequest('http://localhost:3000/api/patient-history?patientId=pat-1')),
      },
      {
        name: 'GET /api/live-token',
        res: liveTokenGet(new NextRequest('http://localhost:3000/api/live-token')),
      },
      {
        name: 'POST /api/live-token',
        res: liveTokenPost(new NextRequest('http://localhost:3000/api/live-token', { method: 'POST' })),
      },
      {
        name: 'POST /api/live-doctor-vision',
        res: liveDoctorVisionPost(
          new NextRequest('http://localhost:3000/api/live-doctor-vision', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ question: 'Check rash' }),
          })
        ),
      },
      {
        name: 'POST /api/generate-prescription',
        res: generatePrescriptionPost(
          new NextRequest('http://localhost:3000/api/generate-prescription', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ transcript: [{ role: 'patient', text: 'fever' }] }),
          })
        ),
      },
      {
        name: 'POST /api/ocr-prescription',
        res: ocrPrescriptionPost(
          new NextRequest('http://localhost:3000/api/ocr-prescription', {
            method: 'POST',
            body: new FormData(),
          })
        ),
      },
      {
        name: 'POST /api/ocr-lab-report',
        res: ocrLabReportPost(
          new NextRequest('http://localhost:3000/api/ocr-lab-report', {
            method: 'POST',
            body: new FormData(),
          })
        ),
      },
      {
        name: 'POST /api/elevenlabs-tts',
        res: elevenlabsPost(
          new NextRequest('http://localhost:3000/api/elevenlabs-tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'Hello' }),
          })
        ),
      },
    ];

    for (const check of checks) {
      const response = await check.res;
      expect(response.status, `${check.name} should return 401`).toBe(401);
    }
  });

  test('rejects cross-patient access with 403 Forbidden on patient-scoped routes', async () => {
    const patientAHeaders = {
      'Content-Type': 'application/json',
      ...createTestAuthHeader({ role: 'patient', userId: 'pat-a', patientId: 'pat-a' }),
    };

    const crossSave = await saveConsultationPost(
      new NextRequest('http://localhost:3000/api/save-consultation', {
        method: 'POST',
        headers: patientAHeaders,
        body: JSON.stringify({
          patientId: 'pat-b',
          transcript: [{ id: '1', role: 'patient', text: 'headache', timestamp: '10:00' }],
        }),
      })
    );
    expect(crossSave.status).toBe(403);

    const crossList = await saveConsultationGet(
      new NextRequest('http://localhost:3000/api/save-consultation?patientId=pat-b', {
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-a', patientId: 'pat-a' }),
      })
    );
    expect(crossList.status).toBe(403);

    const crossHistory = await patientHistoryGet(
      new NextRequest('http://localhost:3000/api/patient-history?patientId=pat-b', {
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-a', patientId: 'pat-a' }),
      })
    );
    expect(crossHistory.status).toBe(403);

    const crossRx = await generatePrescriptionPost(
      new NextRequest('http://localhost:3000/api/generate-prescription', {
        method: 'POST',
        headers: patientAHeaders,
        body: JSON.stringify({
          patientId: 'pat-b',
          transcript: [{ role: 'patient', text: 'fever' }],
        }),
      })
    );
    expect(crossRx.status).toBe(403);

    const crossOcrRx = await ocrPrescriptionPost(
      new NextRequest('http://localhost:3000/api/ocr-prescription', {
        method: 'POST',
        headers: patientAHeaders,
        body: JSON.stringify({
          patientId: 'pat-b',
          fileBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
          mimeType: 'application/pdf',
        }),
      })
    );
    expect(crossOcrRx.status).toBe(403);

    const crossVision = await liveDoctorVisionPost(
      new NextRequest('http://localhost:3000/api/live-doctor-vision', {
        method: 'POST',
        headers: patientAHeaders,
        body: JSON.stringify({
          patientId: 'pat-b',
          question: 'Examine this',
        }),
      })
    );
    expect(crossVision.status).toBe(403);
  });

  test('POST /api/auth/session sets HttpOnly session cookie in dev/test and rejects demo escalation with 403 in production', async () => {
    const loginRes = await sessionPost(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'doctor', userId: 'doc-99', regNo: 'WBMC-9911' }),
      })
    );
    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.json();
    expect(loginBody.authenticated).toBe(true);
    expect(loginBody.user.role).toBe('doctor');
    const cookieHeader = loginRes.headers.get('set-cookie') || '';
    expect(cookieHeader).toContain('doctompt_session=');
    expect(cookieHeader.toLowerCase()).toContain('httponly');

    // Verify GET /api/auth/session reads the signed cookie
    const cookiePair = cookieHeader.split(';')[0];
    const whoamiRes = await sessionGet(
      new NextRequest('http://localhost:3000/api/auth/session', {
        headers: { cookie: cookiePair },
      })
    );
    expect(whoamiRes.status).toBe(200);
    const whoami = await whoamiRes.json();
    expect(whoami.authenticated).toBe(true);
    expect(whoami.user.userId).toBe('doc-99');

    // Verify unauthenticated GET /api/auth/session returns 200 { authenticated: false, user: null }
    const anonWhoami = await sessionGet(new NextRequest('http://localhost:3000/api/auth/session'));
    expect(anonWhoami.status).toBe(200);
    expect(await anonWhoami.json()).toEqual({ authenticated: false, user: null });

    // Verify DELETE clears cookie
    const logoutRes = await sessionDelete();
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie') || '').toContain('Max-Age=0');

    // Verify production guard rejects passwordless demo role escalation with 403
    const prevAppEnv = process.env.APP_ENV;
    process.env.APP_ENV = 'production';
    try {
      const prodAttempt = await sessionPost(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'doctor', userId: 'attacker' }),
        })
      );
      expect(prodAttempt.status).toBe(403);
      const prodJson = await prodAttempt.json();
      expect(prodJson.code).toBe('DEMO_AUTH_DISABLED');
    } finally {
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
    }
  });

  test('save-consultation & patient-history delegate through Clinical Core without clientIp, userAgent, or .data writes', async () => {
    const patHeaders = {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.195',
      'user-agent': 'DoctoMPT-Test-Agent/1.0',
      ...createTestAuthHeader({ role: 'patient', userId: 'pat-alice', patientId: 'pat-alice' }),
    };

    const saveRes = await saveConsultationPost(
      new NextRequest('http://localhost:3000/api/save-consultation', {
        method: 'POST',
        headers: patHeaders,
        body: JSON.stringify({
          patientId: 'pat-alice',
          patientName: 'Alice Smith',
          patientAge: '30 years',
          channel: 'hospital',
          language: 'en',
          transcript: [
            { id: '1', role: 'patient', text: 'Hello, I have a mild fever.', timestamp: '10:00' },
            { id: '2', role: 'doctor', text: 'How high is the temperature?', timestamp: '10:01' },
          ],
          prescription: {
            patientName: 'Alice Smith',
            patientAge: '30 years',
            date: '2026-12-30',
            chiefComplaint: 'Mild fever',
            assessmentNotes: 'Viral prodrome likely',
            triageTier: 'schedule_gp_48h',
            advice: ['Rest and hydrate'],
            followUp: '48 hours if persistent',
            medications: [
              {
                name: 'Dolo 650',
                brandName: 'Dolo 650',
                genericName: 'Paracetamol',
                dosage: '650mg',
                frequency: 'SOS',
                timing: 'After meals',
                duration: '3 days',
                reason: 'Fever',
                instructions: 'Max 3 per day',
              },
            ],
          },
        }),
      })
    );
    expect(saveRes.status).toBe(200);
    const saveData = await saveRes.json();
    expect(saveData.success).toBe(true);
    expect(saveData.source).toBe('clinical_core');
    expect(saveData.consultation.patientId).toBe('pat-alice');
    expect(saveData.consultation.channel).toBe('hospital');
    expect(saveData.consultation.isDraft).toBe(true);
    expect((saveData.consultation as any).clientIp).toBeUndefined();
    expect((saveData.consultation as any).userAgent).toBeUndefined();

    const listRes = await saveConsultationGet(
      new NextRequest('http://localhost:3000/api/save-consultation', {
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-alice', patientId: 'pat-alice' }),
      })
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.consultations.length).toBe(1);
    expect(listData.consultations[0].patientId).toBe('pat-alice');

    const historyRes = await patientHistoryGet(
      new NextRequest('http://localhost:3000/api/patient-history?patientId=pat-alice', {
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-alice', patientId: 'pat-alice' }),
      })
    );
    expect(historyRes.status).toBe(200);
    const historyData = await historyRes.json();
    expect(historyData.source).toBe('clinical_core');
    expect(historyData.totalFound).toBe(1);
    expect(historyData.matches[0].patientId).toBe('pat-alice');
  });

  test('save-consultation returns 503 when Clinical Core backend is unreachable (no silent .data fallback)', async () => {
    setClinicalCoreTransportForTest(null);
    const prevUrl = process.env.CLINICAL_CORE_URL;
    process.env.CLINICAL_CORE_URL = 'http://127.0.0.1:59999';

    try {
      const res = await saveConsultationPost(
        new NextRequest('http://localhost:3000/api/save-consultation', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...createTestAuthHeader({ role: 'patient', userId: 'pat-1', patientId: 'pat-1' }),
          },
          body: JSON.stringify({
            patientId: 'pat-1',
            transcript: [{ id: '1', role: 'patient', text: 'Fever', timestamp: '10:00' }],
          }),
        })
      );
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.code).toBe('CLINICAL_CORE_UNAVAILABLE');
    } finally {
      if (prevUrl === undefined) delete process.env.CLINICAL_CORE_URL;
      else process.env.CLINICAL_CORE_URL = prevUrl;
    }
  });

  test('save-consultation returns 400 when transcript is missing', async () => {
    const req = new NextRequest('http://localhost:3000/api/save-consultation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...createTestAuthHeader({ role: 'patient', userId: 'pat-1', patientId: 'pat-1' }),
      },
      body: JSON.stringify({ patientName: 'No Transcript' }),
    });

    const res = await saveConsultationPost(req);
    expect(res.status).toBe(400);
  });

  test('live-token returns 400 when GEMINI_API_KEY is not configured (authenticated)', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const req = new NextRequest('http://localhost:3000/api/live-token', {
        method: 'POST',
        headers: createTestAuthHeader({ role: 'patient', userId: 'pat-1' }),
      });

      const res = await liveTokenPost(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('GEMINI_API_KEY');
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });

  test('PHI redaction strips names, emails, phones, IPs, transcripts, and base64 blobs from observability spans', () => {
    const redacted = redactPhi({
      patientName: 'Khushi Kumari',
      transcript: 'I have chest pain since morning',
      note: 'Contact patient@example.com or +91-9876543210 from 103.21.244.15',
      image: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
      encounterId: 'enc-123',
    }) as Record<string, unknown>;

    expect(redacted.patientName).toBe('[REDACTED_PHI]');
    expect(redacted.transcript).toBe('[REDACTED_PHI]');
    expect(redacted.note).not.toContain('patient@example.com');
    expect(redacted.note).not.toContain('9876543210');
    expect(redacted.note).not.toContain('103.21.244.15');
    expect(redacted.image).toBe('[REDACTED_BASE64]');
    expect(redacted.encounterId).toBe('enc-123');

    emitClinicalSpan('test.span', {
      traceId: 'trace-1',
      encounterId: 'enc-123',
      channel: 'live_doctor',
      modelVersion: 'gemini-3.5-flash-lite',
      promptVersion: '2.0.0',
      ragDocIds: ['icmr-fever-01'],
      latencyMs: 42,
      metadata: { patientName: 'Secret Name', statusCode: 200 },
    });

    const spans = getRecordedSpansForTest();
    expect(spans.length).toBe(1);
    expect(spans[0].attributes.metadata.patientName).toBe('[REDACTED_PHI]');
    expect(spans[0].attributes.rag_doc_ids).toEqual(['icmr-fever-01']);
  });

  test('Canonical Zod schemas enforce draft safety and OCR verification invariants', () => {
    const invalidDraft = ClinicalDraftSchema.safeParse({
      draftId: 'd-1',
      encounterId: 'e-1',
      schemaVersion: '2.0.0',
      isDraft: false,
      triageTier: 'schedule_gp_48h',
      patientSummary: { patientId: 'p-1', name: 'Test', ageLabel: 'Unknown' },
      chiefComplaint: 'Fever',
      clinicalImpression: 'Viral fever',
      physicianSignOff: { status: 'pending_review' },
      generatedAt: new Date().toISOString(),
      modelVersion: 'gemini-3.5-flash-lite',
      promptVersion: '2.0.0',
    });
    expect(invalidDraft.success).toBe(false);

    const invalidEncounter = EncounterSchema.safeParse({
      encounterId: 'e-1',
      tenantId: 'default',
      patientId: 'p-1',
      channel: 'hospital',
      language: 'en',
      status: 'active',
      patientContext: { patientId: 'p-1' },
      confirmedOcrArtifacts: [
        {
          kind: 'prescription',
          artifactId: 'art-1',
          objectKey: 'ocr/1.png',
          sha256: 'abc123',
          mimeType: 'image/png',
          pageCount: 1,
          verificationStatus: 'pending_verification',
          overallConfidence: 0.9,
          fields: {},
          medications: [],
        },
      ],
    });
    expect(invalidEncounter.success).toBe(false);
  });
});
