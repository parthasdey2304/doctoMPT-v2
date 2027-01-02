import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  DELETE as sessionDelete,
  GET as sessionGet,
  POST as sessionPost,
} from '../app/api/auth/session/route';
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
import { GET as patientHistoryGet } from '../app/api/patient-history/route';
import { POST as saveConsultationPost } from '../app/api/save-consultation/route';
import { verifyAuthToken } from '../lib/auth';
import {
  setClinicalCoreTransportForTest,
  type ClinicalCoreTransportRequest,
} from '../lib/clinical-core-client';
import {
  generatePrescriptionPdf,
} from '../lib/prescription-pdf';
import type {
  ClinicalDraft,
  Encounter,
  OcrResult,
  SafetyAlert,
} from '../lib/schemas/clinical-core';
import type { PrescriptionData } from '../types/consultation';

function draftToPrescriptionData(draft: ClinicalDraft): PrescriptionData {
  return {
    patientId: draft.patientSummary.patientId,
    patientName: draft.patientSummary.name,
    patientAge: draft.patientSummary.ageLabel,
    date: draft.generatedAt.split('T')[0],
    chiefComplaint: draft.chiefComplaint,
    assessmentNotes: draft.clinicalImpression,
    medications: draft.medications.map((m) => ({
      name: m.brandName,
      brandName: m.brandName,
      genericName: m.genericSalt,
      dosage: m.dosage,
      frequency: m.frequency,
      timing: m.timing,
      duration: m.duration,
      reason: m.reason,
      instructions: m.instructions,
    })),
    recommendedTests: draft.recommendedTests,
    advice: draft.advice,
    followUp: draft.followUp,
    referenceCode: draft.draftId,
    isDraft: draft.isDraft,
    triageTier: draft.triageTier,
    safetyAlerts: draft.safetyAlerts,
    citations: draft.citations,
    physicianSignOff: draft.physicianSignOff,
  };
}

describe('M4 E2E Contract Tests (Auth + Clinical Core BFF + Channels + OCR + SignOff + Draft PDF)', () => {
  const encountersStore = new Map<string, Encounter>();
  let seq = 0;

  beforeEach(() => {
    encountersStore.clear();
    seq = 0;

    setClinicalCoreTransportForTest(async (req: ClinicalCoreTransportRequest) => {
      if (req.method === 'GET' && req.path === '/health') {
        return {
          status: 200,
          body: {
            status: 'online',
            dependencies: {
              postgres: { mode: 'memory', ready: true },
              neo4j: { configured: false },
              storage: { mode: 'local', ready: true },
            },
          },
        };
      }

      // Every non-/health endpoint requires valid signed actor JWT
      const token =
        req.headers['X-Actor-Token'] ||
        req.headers['Authorization']?.replace(/^Bearer\s+/i, '') ||
        '';
      const actor = verifyAuthToken(token);

      if (req.method === 'POST' && req.path === '/api/v1/clinical/turn') {
        const body = req.body as any;
        const encounterId = body.encounterId || `enc_e2e_${++seq}`;
        const existing = encountersStore.get(encounterId);
        const now = new Date().toISOString();

        const patientCtx = body.patientContext ||
          existing?.patientContext || {
            patientId: body.patientId,
            displayName: 'E2E Patient',
            ageYears: 29,
            sexAtBirth: 'female',
            weightKg: 58,
            pregnancyStatus: 'not_pregnant',
            allergies: [],
            chronicConditions: [],
            activeMedications: [],
            renalImpairment: null,
            hepaticImpairment: null,
          };

        const alerts: SafetyAlert[] = [];
        const hasDengue = (patientCtx.chronicConditions || []).some((c: string) =>
          c.toLowerCase().includes('dengue')
        );
        if (hasDengue) {
          alerts.push({
            id: `alert_dengue_${seq}`,
            severity: 'critical',
            category: 'contraindication',
            message: 'NSAIDs are strictly contraindicated in suspected dengue.',
            blocking: true,
            ruleId: 'CONTRA_DENGUE_NSAID',
            medicationsAffected: ['Combiflam Tablet'],
            citations: [
              {
                sourceId: 'ICMR-STW-FEVER-2024',
                title: 'ICMR STW Acute Febrile Illness & Dengue',
                authority: 'ICMR STW',
                effectiveDate: '2024-06-01',
                section: 'Antipyretic Safety',
                snippet: 'Use Paracetamol only; avoid NSAIDs in suspected dengue.',
                url: null,
              },
            ],
          });
        }

        const draft: ClinicalDraft | null = body.requestDraft
          ? {
              draftId: `DRAFT-E2E-${seq}`,
              encounterId,
              schemaVersion: '2.0.0',
              isDraft: true,
              triageTier: hasDengue ? 'urgent_clinic_today' : 'schedule_gp_48h',
              patientSummary: {
                patientId: body.patientId,
                name: patientCtx.displayName || 'Unknown',
                ageLabel:
                  typeof patientCtx.ageYears === 'number'
                    ? `${patientCtx.ageYears} years`
                    : 'Unknown',
              },
              chiefComplaint: body.message,
              clinicalImpression: `AI-assisted pre-consultation assessment (${body.channel}).`,
              differentialConsiderations: ['Viral febrile illness'],
              medications: [
                {
                  brandName: 'Dolo 650 Tablet',
                  genericSalt: 'Paracetamol 650mg',
                  activeSalts: [{ saltName: 'Paracetamol', strengthMg: 650 }],
                  dosage: '650mg',
                  frequency: 'BD',
                  timing: 'After food',
                  duration: '3 days',
                  reason: 'Fever',
                  instructions: 'Max 3000 mg/day',
                  verifiedInDrugMaster: true,
                  citations: [],
                },
              ],
              recommendedTests: hasDengue ? ['CBC with Platelets', 'Dengue NS1'] : ['CBC'],
              advice: ['Stay hydrated', 'Await licensed physician sign-off'],
              followUp: 'Follow up with physician in 24-48h or ER if red flags appear.',
              safetyAlerts: alerts,
              citations: [
                {
                  sourceId: 'ICMR-STW-FEVER-2024',
                  title: 'ICMR STW Acute Febrile Illness & Dengue',
                  authority: 'ICMR STW',
                  effectiveDate: '2024-06-01',
                  section: 'Antipyretic Safety',
                  snippet: 'Paracetamol is first-line antipyretic.',
                  url: null,
                },
              ],
              physicianSignOff: {
                status: 'pending_review',
                doctorId: null,
                doctorName: null,
                regNo: null,
                qualification: null,
                signedAt: null,
                notes: null,
              },
              generatedAt: now,
              modelVersion: 'gemini-3.5-flash-lite',
              promptVersion: '2.0.0',
            }
          : existing?.clinicalDraft ?? null;

        const encounter: Encounter = {
          encounterId,
          tenantId: actor.tenantId,
          patientId: body.patientId,
          channel: body.channel || 'live_doctor',
          departmentId: body.departmentId ?? null,
          specialistDoctorId: body.specialistDoctorId ?? null,
          language: body.language || 'auto',
          status: draft ? 'pending_signoff' : 'active',
          patientContext: patientCtx,
          transcript: [
            ...(existing?.transcript || []),
            {
              id: `t_p_${seq}`,
              role: 'patient',
              text: body.message,
              timestamp: now,
            },
            {
              id: `t_d_${seq}`,
              role: 'doctor',
              text: 'Preliminary clinical guidance recorded.',
              timestamp: now,
            },
          ],
          confirmedOcrArtifacts: existing?.confirmedOcrArtifacts || [],
          pendingOcrArtifacts: existing?.pendingOcrArtifacts || [],
          clinicalDraft: draft,
          auditRefId: `aud_turn_${seq}`,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        encountersStore.set(encounterId, encounter);

        return {
          status: 200,
          body: {
            status: 'success',
            encounter,
            responseText: 'Preliminary clinical guidance recorded.',
            triageTier: draft?.triageTier || 'schedule_gp_48h',
            safetyAlerts: alerts,
            citations: draft?.citations || [],
            clinicalDraft: draft,
            auditRefId: encounter.auditRefId,
          },
        };
      }

      if (req.method === 'POST' && req.path === '/api/v1/clinical/encounters') {
        const body = req.body as any;
        const encounterId = body.encounterId || `enc_e2e_${++seq}`;
        const existing = encountersStore.get(encounterId);
        const now = new Date().toISOString();
        const encounter: Encounter = {
          encounterId,
          tenantId: body.tenantId || actor.tenantId,
          patientId: body.patientId,
          channel: body.channel || 'live_doctor',
          departmentId: body.departmentId ?? null,
          specialistDoctorId: body.specialistDoctorId ?? null,
          language: body.language || 'auto',
          status: body.status || 'draft_ready',
          patientContext: body.patientContext || { patientId: body.patientId },
          transcript: body.transcript || [],
          confirmedOcrArtifacts: existing?.confirmedOcrArtifacts || [],
          pendingOcrArtifacts: existing?.pendingOcrArtifacts || [],
          clinicalDraft: body.clinicalDraft ?? existing?.clinicalDraft ?? null,
          auditRefId: `aud_save_${seq}`,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        encountersStore.set(encounterId, encounter);
        return {
          status: 200,
          body: { status: 'success', encounter, auditRefId: encounter.auditRefId },
        };
      }

      if (req.method === 'GET' && req.path.startsWith('/api/v1/clinical/encounters/')) {
        const eid = decodeURIComponent(req.path.split('/').pop() || '');
        const enc = encountersStore.get(eid);
        if (!enc) return { status: 404, body: { detail: 'Encounter not found' } };
        return { status: 200, body: { status: 'success', encounter: enc } };
      }

      if (req.method === 'GET' && req.path.startsWith('/api/v1/clinical/encounters')) {
        const url = new URL(`http://localhost${req.path}`);
        const pid = url.searchParams.get('patient_id');
        let items = Array.from(encountersStore.values());
        if (pid) items = items.filter((e) => e.patientId === pid);
        return { status: 200, body: { status: 'success', encounters: items, count: items.length } };
      }

      if (req.method === 'GET' && req.path.includes('/history')) {
        const match = req.path.match(/\/patients\/([^/]+)\/history/);
        const pid = match ? decodeURIComponent(match[1]) : '';
        const items = Array.from(encountersStore.values()).filter((e) => e.patientId === pid);
        return {
          status: 200,
          body: { status: 'success', patientId: pid, encounters: items, count: items.length },
        };
      }

      if (req.method === 'POST' && req.path === '/api/v1/clinical/ocr/upload') {
        const body = req.body as any;
        const encounterId = body.encounterId || `enc_e2e_${++seq}`;
        const existing = encountersStore.get(encounterId);
        const now = new Date().toISOString();
        const ocrResult: OcrResult =
          body.kind === 'lab_report'
            ? {
                kind: 'lab_report',
                artifactId: `art_lab_${++seq}`,
                objectKey: `ocr/${body.patientId}/${encounterId}/lab.png`,
                sha256: 'e2esha256',
                mimeType: body.mimeType,
                pageCount: 1,
                verificationStatus: 'pending_verification',
                confirmedByUserId: null,
                confirmedAt: null,
                overallConfidence: 0.94,
                fields: {},
                tests: [
                  {
                    testName: 'Platelet Count',
                    category: 'Hematology',
                    observedValue: '25000',
                    unit: '/cu.mm',
                    referenceRange: '150000 - 450000',
                    status: 'critical',
                    clinicalSignificance: 'Severe thrombocytopenia',
                  },
                ],
                criticalAlerts: ['Critical thrombocytopenia'],
              }
            : {
                kind: 'prescription',
                artifactId: `art_rx_${++seq}`,
                objectKey: `ocr/${body.patientId}/${encounterId}/rx.png`,
                sha256: 'e2esha256',
                mimeType: body.mimeType,
                pageCount: 1,
                verificationStatus: 'pending_verification',
                confirmedByUserId: null,
                confirmedAt: null,
                overallConfidence: 0.9,
                fields: {},
                medications: [
                  {
                    name: 'Dolo 650',
                    genericName: 'Paracetamol',
                    dosage: '650mg',
                    form: 'Tablet',
                    frequency: 'BD',
                    timing: null,
                    duration: null,
                    instructions: null,
                    matchedSaltId: 'SALT_PARACETAMOL',
                    matchScore: 0.96,
                    confidence: 0.91,
                  },
                ],
              };

        const enc: Encounter = existing || {
          encounterId,
          tenantId: actor.tenantId,
          patientId: body.patientId,
          channel: 'hospital',
          departmentId: null,
          specialistDoctorId: null,
          language: 'en',
          status: 'intake',
          patientContext: {
            patientId: body.patientId,
            displayName: null,
            ageYears: null,
            sexAtBirth: 'unknown',
            weightKg: null,
            pregnancyStatus: 'unknown',
            allergies: [],
            chronicConditions: [],
            activeMedications: [],
            renalImpairment: null,
            hepaticImpairment: null,
          },
          transcript: [],
          confirmedOcrArtifacts: [],
          pendingOcrArtifacts: [],
          clinicalDraft: null,
          auditRefId: null,
          createdAt: now,
          updatedAt: now,
        };
        const updatedEnc: Encounter = {
          ...enc,
          pendingOcrArtifacts: [...enc.pendingOcrArtifacts, ocrResult],
          updatedAt: now,
        };
        encountersStore.set(encounterId, updatedEnc);
        return {
          status: 200,
          body: {
            status: 'success',
            ocrResult,
            mediaUrl: null,
            auditRefId: `aud_ocr_up_${seq}`,
          },
        };
      }

      if (req.method === 'POST' && req.path === '/api/v1/clinical/ocr/confirm') {
        const body = req.body as any;
        const enc = encountersStore.get(body.encounterId);
        if (!enc) return { status: 404, body: { detail: 'Encounter not found' } };
        const pending = enc.pendingOcrArtifacts.find(
          (a) => a.artifactId === body.artifactId
        );
        if (!pending) return { status: 404, body: { detail: 'Pending artifact not found' } };

        const confirmed: OcrResult = {
          ...pending,
          verificationStatus: body.decision,
          confirmedByUserId: actor.userId,
          confirmedAt: new Date().toISOString(),
        };
        const updatedEnc: Encounter = {
          ...enc,
          pendingOcrArtifacts: enc.pendingOcrArtifacts.filter(
            (a) => a.artifactId !== body.artifactId
          ),
          confirmedOcrArtifacts:
            body.decision === 'confirmed'
              ? [...enc.confirmedOcrArtifacts, confirmed]
              : enc.confirmedOcrArtifacts,
        };
        encountersStore.set(enc.encounterId, updatedEnc);
        return {
          status: 200,
          body: {
            status: 'success',
            ocrResult: confirmed,
            encounter: updatedEnc,
            auditRefId: `aud_ocr_conf_${++seq}`,
          },
        };
      }

      if (req.method === 'POST' && req.path === '/api/v1/clinical/safety/validate') {
        const body = req.body as { patientContext: any; draft: ClinicalDraft };
        const hasPenicillinAllergy = (body.patientContext.allergies || []).some(
          (a: string) => a.toLowerCase().includes('penicillin')
        );
        const hasAmox = (body.draft.medications || []).some((m) =>
          `${m.brandName} ${m.genericSalt}`.toLowerCase().includes('amoxicillin')
        );
        const alerts: SafetyAlert[] = [...(body.draft.safetyAlerts || [])];
        let meds = [...(body.draft.medications || [])];
        if (hasPenicillinAllergy && hasAmox) {
          meds = meds.filter(
            (m) => !`${m.brandName} ${m.genericSalt}`.toLowerCase().includes('amoxicillin')
          );
          alerts.push({
            id: `alert_allergy_${++seq}`,
            severity: 'critical',
            category: 'allergy_cross_reaction',
            message: 'Penicillin allergy cross-reacts with Amoxicillin.',
            blocking: true,
            ruleId: 'ALLERGY_PENICILLIN',
            medicationsAffected: ['Mox 500 Capsule'],
            citations: [],
          });
        }
        const safe = !alerts.some((a) => a.blocking);
        return {
          status: 200,
          body: {
            status: 'success',
            safe,
            alerts,
            validatedDraft: { ...body.draft, medications: meds, safetyAlerts: alerts },
          },
        };
      }

      if (req.method === 'POST' && req.path.endsWith('/signoff')) {
        if (actor.role !== 'doctor' && actor.role !== 'admin') {
          return { status: 403, body: { detail: 'Forbidden: doctor role required' } };
        }
        const parts = req.path.split('/');
        const encounterId = parts[parts.length - 2];
        const enc = encountersStore.get(encounterId);
        if (!enc || !enc.clinicalDraft) {
          return { status: 404, body: { detail: 'Encounter or draft not found' } };
        }
        const body = req.body as { status: 'approved' | 'rejected'; notes?: string | null };
        const updatedDraft: ClinicalDraft = {
          ...enc.clinicalDraft,
          isDraft: body.status !== 'approved',
          physicianSignOff: {
            status: body.status,
            doctorId: actor.doctorId || actor.userId,
            doctorName: actor.displayName || actor.userId,
            regNo: actor.regNo ?? null,
            qualification: 'MBBS, MD',
            signedAt: new Date().toISOString(),
            notes: body.notes ?? null,
          },
        };
        const updatedEnc: Encounter = {
          ...enc,
          status: body.status === 'approved' ? 'signed' : 'rejected',
          clinicalDraft: updatedDraft,
        };
        encountersStore.set(encounterId, updatedEnc);
        return {
          status: 200,
          body: {
            status: 'success',
            encounter: updatedEnc,
            auditRefId: `aud_signoff_${++seq}`,
          },
        };
      }

      return { status: 404, body: { detail: `Unhandled E2E path ${req.method} ${req.path}` } };
    });
  });

  afterAll(() => {
    setClinicalCoreTransportForTest(null);
  });

  async function loginAs(payload: Record<string, unknown>): Promise<string> {
    const res = await sessionPost(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
    expect(res.status).toBe(200);
    const cookieHeader = res.headers.get('set-cookie') || '';
    const cookiePair = cookieHeader.split(';')[0];
    expect(cookiePair).toContain('doctompt_session=');
    return cookiePair;
  }

  test('/ (live_doctor) cookie auth -> turn -> draft -> Draft-Only PDF generation', async () => {
    const patientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-live',
      displayName: 'Ananya Sen',
    });

    const whoami = await sessionGet(
      new NextRequest('http://localhost:3000/api/auth/session', {
        headers: { cookie: patientCookie },
      })
    );
    expect((await whoami.json()).user.patientId).toBe('pat-e2e-live');

    const turnRes = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: patientCookie,
        },
        body: JSON.stringify({
          encounterId: 'enc-live-1',
          patientId: 'pat-e2e-live',
          channel: 'live_doctor',
          language: 'en',
          message: 'I have mild fever for 2 days.',
          generateDraft: true,
        }),
      })
    );
    expect(turnRes.status).toBe(200);
    const turnBody = await turnRes.json();
    expect(turnBody.encounter.channel).toBe('live_doctor');
    expect(turnBody.clinicalDraft.isDraft).toBe(true);
    expect(turnBody.clinicalDraft.physicianSignOff.status).toBe('pending_review');

    // Generate Draft-Only PDF from the ClinicalDraft
    const pdfRes = generatePrescriptionPdf(
      draftToPrescriptionData(turnBody.clinicalDraft),
      false
    );
    const pdfBytes = pdfRes.doc.output();
    expect(pdfBytes).toContain('%PDF');
    expect(pdfBytes).toContain('AI-ASSISTED CLINICAL SUMMARY');
    expect(pdfBytes).toContain('NOT A VALID PRESCRIPTION UNTIL SIGNED BY A LICENSED PHYSICIAN');
    expect(pdfBytes).toContain('UNSIGNED DRAFT');
    expect(pdfBytes).not.toContain('MED-2026-DOCMPT');

    const logoutRes = await sessionDelete();
    expect(logoutRes.status).toBe(200);
  });

  test('/hospital channel forwards departmentId, doctorId, structured PatientContext, and safety validation', async () => {
    const patientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-hosp',
      displayName: 'Rohan Das',
    });

    const hospTurn = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-hosp-1',
          patientId: 'pat-e2e-hosp',
          channel: 'hospital',
          departmentId: 'General Medicine',
          specialistDoctorId: 'doc-gm-01',
          language: 'en',
          message: 'High fever and retro-orbital pain, suspected dengue.',
          patientContext: {
            patientId: 'pat-e2e-hosp',
            displayName: 'Rohan Das',
            ageYears: 28,
            sexAtBirth: 'male',
            weightKg: 68,
            pregnancyStatus: 'not_pregnant',
            allergies: ['Penicillin'],
            chronicConditions: ['Dengue'],
            activeMedications: [],
          },
          generateDraft: true,
        }),
      })
    );
    expect(hospTurn.status).toBe(200);
    const hospData = await hospTurn.json();
    expect(hospData.encounter.channel).toBe('hospital');
    expect(hospData.encounter.departmentId).toBe('General Medicine');
    expect(hospData.encounter.specialistDoctorId).toBe('doc-gm-01');
    expect(hospData.triageTier).toBe('urgent_clinic_today');
    expect(hospData.safetyAlerts.some((a: SafetyAlert) => a.blocking)).toBe(true);

    // Direct safety/validate blocks Penicillin-allergic Amoxicillin draft
    const unsafeDraft: ClinicalDraft = {
      ...hospData.clinicalDraft,
      medications: [
        {
          brandName: 'Mox 500 Capsule',
          genericSalt: 'Amoxicillin 500mg',
          activeSalts: [{ saltName: 'Amoxicillin', strengthMg: 500 }],
          dosage: '500mg',
          frequency: 'TDS',
          timing: 'After meals',
          duration: '5 days',
          reason: 'Infection',
          instructions: 'Take with water',
          verifiedInDrugMaster: true,
          citations: [],
        },
      ],
    };

    const valRes = await safetyValidatePost(
      new NextRequest('http://localhost:3000/api/clinical-core/safety/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          patientContext: hospData.encounter.patientContext,
          draft: unsafeDraft,
        }),
      })
    );
    expect(valRes.status).toBe(200);
    const valBody = await valRes.json();
    expect(valBody.safe).toBe(false);
    expect(valBody.validatedDraft.medications).toHaveLength(0);
    expect(
      valBody.alerts.some((a: SafetyAlert) => a.category === 'allergy_cross_reaction')
    ).toBe(true);
  });

  test('/old-doctor channel health check, audio turn, encounter persistence, and history retrieval', async () => {
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
    expect((await healthRes.json()).status).toBe('online');

    const patientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-old',
      displayName: 'Vikram Singh',
    });

    const oldTurn = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-old-1',
          patientId: 'pat-e2e-old',
          channel: 'old_doctor',
          language: 'hinglish',
          message: 'Mujhe halka bukhar aur gala kharab hai.',
          generateDraft: true,
        }),
      })
    );
    expect(oldTurn.status).toBe(200);
    const oldData = await oldTurn.json();
    expect(oldData.encounter.channel).toBe('old_doctor');
    expect(oldData.encounter.language).toBe('hinglish');

    // Save consultation & read patient history via Clinical Core BFF
    const saveRes = await saveConsultationPost(
      new NextRequest('http://localhost:3000/api/save-consultation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-old-1',
          patientId: 'pat-e2e-old',
          channel: 'old_doctor',
          language: 'hinglish',
          transcript: oldData.encounter.transcript,
          clinicalDraft: oldData.clinicalDraft,
        }),
      })
    );
    expect(saveRes.status).toBe(200);

    const histRes = await patientHistoryGet(
      new NextRequest('http://localhost:3000/api/patient-history?patientId=pat-e2e-old', {
        headers: { cookie: patientCookie },
      })
    );
    expect(histRes.status).toBe(200);
    const histBody = await histRes.json();
    expect(histBody.totalFound).toBe(1);
    expect(histBody.matches[0].channel).toBe('old_doctor');
  });

  test('Verified OCR gating: pending upload cannot leak into confirmed context until explicitly confirmed', async () => {
    const patientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-ocr',
      displayName: 'Meenakshi',
    });
    const otherPatientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-other',
    });

    // Seed encounter
    await encountersPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-ocr-e2e',
          patientId: 'pat-e2e-ocr',
          channel: 'hospital',
          transcript: [],
        }),
      })
    );

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const uploadRes = await ocrUploadPost(
      new NextRequest('http://localhost:3000/api/clinical-core/ocr/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-ocr-e2e',
          patientId: 'pat-e2e-ocr',
          kind: 'lab_report',
          mimeType: 'image/png',
          filename: 'cbc.png',
          base64Data: validPng.toString('base64'),
        }),
      })
    );
    expect(uploadRes.status).toBe(200);
    const uploadBody = await uploadRes.json();
    expect(uploadBody.ocrResult.verificationStatus).toBe('pending_verification');

    // Before confirmation: confirmedOcrArtifacts is empty
    const listBefore = await encountersGet(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters?patientId=pat-e2e-ocr', {
        headers: { cookie: patientCookie },
      })
    );
    const encBefore = (await listBefore.json()).encounters[0] as Encounter;
    expect(encBefore.pendingOcrArtifacts).toHaveLength(1);
    expect(encBefore.confirmedOcrArtifacts).toHaveLength(0);

    // Cross-patient confirmation is rejected with 403
    const crossConfirm = await ocrConfirmPost(
      new NextRequest('http://localhost:3000/api/clinical-core/ocr/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: otherPatientCookie },
        body: JSON.stringify({
          encounterId: 'enc-ocr-e2e',
          artifactId: uploadBody.ocrResult.artifactId,
          decision: 'confirmed',
        }),
      })
    );
    expect(crossConfirm.status).toBe(403);

    // Owner confirms OCR artifact
    const confirmRes = await ocrConfirmPost(
      new NextRequest('http://localhost:3000/api/clinical-core/ocr/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-ocr-e2e',
          artifactId: uploadBody.ocrResult.artifactId,
          decision: 'confirmed',
        }),
      })
    );
    expect(confirmRes.status).toBe(200);
    const confirmBody = await confirmRes.json();
    expect(confirmBody.ocrResult.verificationStatus).toBe('confirmed');
    expect(confirmBody.encounter.confirmedOcrArtifacts).toHaveLength(1);
    expect(confirmBody.encounter.pendingOcrArtifacts).toHaveLength(0);
  });

  test('/records physicianSignOff RBAC (patient -> 403, doctor -> 200) & signed PDF unlocks', async () => {
    const patientCookie = await loginAs({
      role: 'patient',
      userId: 'pat-e2e-sign',
      displayName: 'Suresh Iyer',
    });

    const turnRes = await turnPost(
      new NextRequest('http://localhost:3000/api/clinical-core/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({
          encounterId: 'enc-sign-1',
          patientId: 'pat-e2e-sign',
          channel: 'live_doctor',
          message: 'Fever and body ache since yesterday.',
          generateDraft: true,
        }),
      })
    );
    expect(turnRes.status).toBe(200);

    // 1. Patient cannot self-approve their own draft (403)
    const patSignAttempt = await signoffPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters/enc-sign-1/signoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: patientCookie },
        body: JSON.stringify({ status: 'approved' }),
      }),
      { params: Promise.resolve({ id: 'enc-sign-1' }) }
    );
    expect(patSignAttempt.status).toBe(403);

    // 2. Licensed doctor signs in and approves the draft (200)
    const doctorCookie = await loginAs({
      role: 'doctor',
      userId: 'dr-meera-rao',
      doctorId: 'dr-meera-rao',
      regNo: 'KMC-90412',
      displayName: 'Dr. Meera Rao',
    });

    const docSignRes = await signoffPost(
      new NextRequest('http://localhost:3000/api/clinical-core/encounters/enc-sign-1/signoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: doctorCookie },
        body: JSON.stringify({
          status: 'approved',
          notes: 'Reviewed symptoms and allergies; approved for 3 days.',
        }),
      }),
      { params: Promise.resolve({ id: 'enc-sign-1' }) }
    );
    expect(docSignRes.status).toBe(200);
    const docSignBody = await docSignRes.json();
    expect(docSignBody.encounter.status).toBe('signed');
    expect(docSignBody.encounter.clinicalDraft.isDraft).toBe(false);
    expect(docSignBody.encounter.clinicalDraft.physicianSignOff.status).toBe('approved');
    expect(docSignBody.encounter.clinicalDraft.physicianSignOff.regNo).toBe('KMC-90412');

    // 3. Approved PDF renders signing clinician & NMC/State registration without Draft banner
    const signedPdf = generatePrescriptionPdf(
      draftToPrescriptionData(docSignBody.encounter.clinicalDraft),
      false
    );
    const signedPdfBytes = signedPdf.doc.output();
    expect(signedPdfBytes).toContain('Dr. Meera Rao');
    expect(signedPdfBytes).toContain('KMC-90412');
    expect(signedPdfBytes).not.toContain('NOT A VALID PRESCRIPTION UNTIL SIGNED BY A LICENSED PHYSICIAN');
    expect(signedPdfBytes).not.toContain('MED-2026-DOCMPT');
  });
});
