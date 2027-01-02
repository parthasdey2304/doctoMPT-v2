import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';
import { GET as healthGet } from '../app/api/clinical-core/health/route';
import { POST as turnPost } from '../app/api/clinical-core/turn/route';
import {
  GET as encountersGet,
  POST as encountersPost,
} from '../app/api/clinical-core/encounters/route';
import { POST as signoffPost } from '../app/api/clinical-core/encounters/[id]/signoff/route';
import { POST as ocrUploadPost } from '../app/api/clinical-core/ocr/upload/route';
import { POST as ocrConfirmPost } from '../app/api/clinical-core/ocr/confirm/route';
import { POST as safetyValidatePost } from '../app/api/clinical-core/safety/validate/route';
import { GET as drugSearchGet } from '../app/api/clinical-core/drug-master/search/route';
import { createTestAuthHeader } from '../lib/auth';
import {
  setClinicalCoreTransportForTest,
  type ClinicalCoreTransportRequest,
} from '../lib/clinical-core-client';

describe('M3 Clinical Core BFF Proxy (/api/clinical-core/*)', () => {
  const sampleEncounter = {
    encounterId: 'enc_m3_1',
    tenantId: 'default',
    patientId: 'pat_m3_1',
    channel: 'hospital',
    departmentId: 'General Medicine',
    specialistDoctorId: 'doc-general',
    language: 'en',
    status: 'draft_ready',
    patientContext: {
      patientId: 'pat_m3_1',
      displayName: 'Test Patient',
      ageYears: 30,
      sexAtBirth: 'female',
      weightKg: 60,
      pregnancyStatus: 'not_pregnant',
      allergies: ['Penicillin'],
      chronicConditions: [],
      activeMedications: [],
      renalImpairment: null,
      hepaticImpairment: null,
    },
    transcript: [],
    confirmedOcrArtifacts: [],
    pendingOcrArtifacts: [],
    clinicalDraft: {
      draftId: 'DRAFT-M3-1',
      encounterId: 'enc_m3_1',
      schemaVersion: '2.0.0',
      isDraft: true,
      triageTier: 'schedule_gp_48h',
      patientSummary: {
        patientId: 'pat_m3_1',
        name: 'Test Patient',
        ageLabel: '30 years',
      },
      chiefComplaint: 'Fever for 2 days',
      clinicalImpression: 'Suspected viral febrile illness',
      differentialConsiderations: ['Viral fever'],
      medications: [],
      recommendedTests: ['CBC'],
      advice: ['Hydrate well'],
      followUp: 'Reassess in 48h',
      safetyAlerts: [],
      citations: [],
      physicianSignOff: {
        status: 'pending_review',
        doctorId: null,
        doctorName: null,
        regNo: null,
        qualification: null,
        signedAt: null,
        notes: null,
      },
      generatedAt: new Date().toISOString(),
      modelVersion: 'gemini-3.5-flash-lite',
      promptVersion: '2.0.0',
    },
    auditRefId: 'aud_m3_1',
  };

  beforeEach(() => {
    setClinicalCoreTransportForTest(async (req: ClinicalCoreTransportRequest) => {
      if (req.method === 'GET' && req.path === '/health') {
        return { status: 200, body: { status: 'online', dependencies: { store: 'memory' } } };
      }
      if (req.method === 'POST' && req.path === '/api/v1/clinical/turn') {
        return {
          status: 200,
          body: {
            status: 'success',
            encounter: sampleEncounter,
            responseText: 'Please monitor temperature and stay hydrated.',
            triageTier: 'schedule_gp_48h',
            safetyAlerts: [],
            citations: [],
            clinicalDraft: sampleEncounter.clinicalDraft,
            auditRefId: 'aud_turn_1',
          },
        };
      }
      if (req.method === 'GET' && req.path === '/api/v1/clinical/encounters/enc_m3_1') {
        return { status: 200, body: { status: 'success', encounter: sampleEncounter } };
      }
      if (req.method === 'GET' && req.path.startsWith('/api/v1/clinical/encounters')) {
        return { status: 200, body: { status: 'success', encounters: [sampleEncounter] } };
      }
      if (req.method === 'POST' && req.path === '/api/v1/clinical/encounters') {
        return { status: 200, body: { status: 'success', encounter: sampleEncounter, auditRefId: 'aud_enc_1' } };
      }
      if (req.method === 'POST' && req.path.endsWith('/signoff')) {
        const body = req.body as { status: 'approved' | 'rejected'; notes?: string | null };
        const signedDraft = {
          ...sampleEncounter.clinicalDraft,
          isDraft: body.status !== 'approved',
          physicianSignOff: {
            status: body.status,
            doctorId: 'dr_demo_1',
            doctorName: 'dr_demo_1',
            regNo: 'WBMC-48210',
            signedAt: new Date().toISOString(),
            notes: body.notes ?? null,
          },
        };
        return {
          status: 200,
          body: {
            status: 'success',
            encounter: { ...sampleEncounter, status: 'signed', clinicalDraft: signedDraft },
            auditRefId: 'aud_sign_1',
          },
        };
      }
      if (req.method === 'POST' && req.path === '/api/v1/clinical/ocr/upload') {
        return {
          status: 200,
          body: {
            status: 'success',
            ocrResult: {
              kind: 'prescription',
              artifactId: 'art_1',
              objectKey: 'ocr/art_1.png',
              sha256: 'deadbeef',
              mimeType: 'image/png',
              pageCount: 1,
              verificationStatus: 'pending_verification',
              overallConfidence: 0.91,
              fields: {},
              medications: [{ name: 'Dolo 650', confidence: 0.92 }],
            },
            mediaUrl: null,
            auditRefId: 'aud_ocr_up_1',
          },
        };
      }
      if (req.method === 'POST' && req.path === '/api/v1/clinical/ocr/confirm') {
        return {
          status: 200,
          body: {
            status: 'success',
            ocrResult: {
              kind: 'prescription',
              artifactId: 'art_1',
              objectKey: 'ocr/art_1.png',
              sha256: 'deadbeef',
              mimeType: 'image/png',
              pageCount: 1,
              verificationStatus: 'confirmed',
              overallConfidence: 0.91,
              fields: {},
              medications: [{ name: 'Dolo 650', confidence: 0.92 }],
            },
            encounter: sampleEncounter,
            auditRefId: 'aud_ocr_conf_1',
          },
        };
      }
      if (req.method === 'POST' && req.path === '/api/v1/clinical/safety/validate') {
        return {
          status: 200,
          body: {
            status: 'success',
            safe: true,
            alerts: [],
            validatedDraft: sampleEncounter.clinicalDraft,
          },
        };
      }
      if (req.method === 'GET' && req.path.startsWith('/api/v1/clinical/drug-master/search')) {
        return {
          status: 200,
          body: { status: 'success', query: 'dolo', results: [{ brand: 'Dolo 650' }] },
        };
      }
      return { status: 404, body: { detail: 'Unhandled' } };
    });
  });

  afterAll(() => {
    setClinicalCoreTransportForTest(null);
  });

  test('GET /api/clinical-core/health returns non-PHI online status', async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('online');
  });

  test('POST /api/clinical-core/turn requires auth and enforces patient ownership', async () => {
    const unauth = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Fever', channel: 'hospital' }),
      })
    );
    expect(unauth.status).toBe(401);

    const crossPatient = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
        },
        body: JSON.stringify({ patientId: 'pat_other', message: 'Fever', channel: 'hospital' }),
      })
    );
    expect(crossPatient.status).toBe(403);

    const valid = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
        },
        body: JSON.stringify({
          patientId: 'pat_m3_1',
          channel: 'hospital',
          departmentId: 'General Medicine',
          specialistDoctorId: 'doc-general',
          message: 'Fever for 2 days',
          generateDraft: true,
        }),
      })
    );
    expect(valid.status).toBe(200);
    const data = await valid.json();
    expect(data.triageTier).toBe('schedule_gp_48h');
    expect(data.clinicalDraft.isDraft).toBe(true);
  });

  test('POST /api/clinical-core/encounters/[id]/signoff returns 403 for patient and 200 for doctor', async () => {
    const patientAttempt = await signoffPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters/enc_m3_1/signoff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
        },
        body: JSON.stringify({ status: 'approved' }),
      }),
      { params: Promise.resolve({ id: 'enc_m3_1' }) }
    );
    expect(patientAttempt.status).toBe(403);

    const doctorAttempt = await signoffPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters/enc_m3_1/signoff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({
            role: 'doctor',
            userId: 'dr_demo_1',
            doctorId: 'dr_demo_1',
            regNo: 'WBMC-48210',
          }),
        },
        body: JSON.stringify({ status: 'approved', notes: 'Clinically reviewed' }),
      }),
      { params: Promise.resolve({ id: 'enc_m3_1' }) }
    );
    expect(doctorAttempt.status).toBe(200);
    const data = await doctorAttempt.json();
    expect(data.encounter.clinicalDraft.isDraft).toBe(false);
    expect(data.encounter.clinicalDraft.physicianSignOff.status).toBe('approved');
  });

  test('OCR upload & confirm, encounters, safety validate, and drug-master search proxy cleanly', async () => {
    const headers = {
      'Content-Type': 'application/json',
      ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
    };

    const encList = await encountersGet(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters', { headers })
    );
    expect(encList.status).toBe(200);

    const encSave = await encountersPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters', {
        method: 'POST',
        headers,
        body: JSON.stringify({ patientId: 'pat_m3_1', channel: 'old_doctor', transcript: [] }),
      })
    );
    expect(encSave.status).toBe(200);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const uploadRes = await ocrUploadPost(
      new NextRequest('http://localhost:3000/api/clinical-core/ocr/upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: 'pat_m3_1',
          kind: 'prescription',
          mimeType: 'image/png',
          filename: 'rx.png',
          base64Data: pngHeader.toString('base64'),
        }),
      })
    );
    expect(uploadRes.status).toBe(200);
    const uploadJson = await uploadRes.json();
    expect(uploadJson.ocrResult.verificationStatus).toBe('pending_verification');

    const confirmRes = await ocrConfirmPost(
      new NextRequest('http://localhost:3000/api/clinical-core/ocr/confirm', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          encounterId: 'enc_m3_1',
          artifactId: 'art_1',
          decision: 'confirmed',
          editedMedications: [{ name: 'Dolo 650', confidence: 0.95 }],
        }),
      })
    );
    expect(confirmRes.status).toBe(200);
    expect((await confirmRes.json()).ocrResult.verificationStatus).toBe('confirmed');

    const safetyRes = await safetyValidatePost(
      new NextRequest('http://localhost:3000/api/clinical-core/safety/validate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientContext: sampleEncounter.patientContext,
          draft: sampleEncounter.clinicalDraft,
        }),
      })
    );
    expect(safetyRes.status).toBe(200);

    const drugRes = await drugSearchGet(
      new NextRequest('http://localhost:3000/api/clinical-core/drug-master/search?q=dolo', { headers })
    );
    expect(drugRes.status).toBe(200);
  });

  test('POST /api/clinical-core/turn returns explicit 503 when FastAPI backend is unreachable', async () => {
    setClinicalCoreTransportForTest(null);
    const prevUrl = process.env.CLINICAL_CORE_URL;
    process.env.CLINICAL_CORE_URL = 'http://127.0.0.1:59998';
    try {
      const res = await turnPost(
        new NextRequest('http://localhost:3000/api/clinical-core/turn', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
          },
          body: JSON.stringify({ patientId: 'pat_m3_1', message: 'Fever', channel: 'live_doctor' }),
        })
      );
      expect(res.status).toBe(503);
    } finally {
      if (prevUrl === undefined) delete process.env.CLINICAL_CORE_URL;
      else process.env.CLINICAL_CORE_URL = prevUrl;
    }
  });

  test('formats FastAPI 422 Pydantic validation detail arrays cleanly (never [object Object])', async () => {
    setClinicalCoreTransportForTest(async () => ({
      status: 422,
      body: {
        detail: [
          {
            type: 'extra_forbidden',
            loc: ['body', 'generateDraft'],
            msg: 'Extra inputs are not permitted',
          },
        ],
      },
    }));

    const res = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...createTestAuthHeader({ role: 'patient', userId: 'pat_m3_1', patientId: 'pat_m3_1' }),
        },
        body: JSON.stringify({ patientId: 'pat_m3_1', message: 'Chest pain', channel: 'old_doctor' }),
      })
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).not.toContain('[object Object]');
    expect(body.error).toContain('generateDraft');
    expect(body.error).toContain('Extra inputs are not permitted');
  });
});
