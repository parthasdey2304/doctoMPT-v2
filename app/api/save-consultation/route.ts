import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import {
  ClinicalCoreClientError,
  listEncountersFromClinicalCore,
  saveEncounterToClinicalCore,
} from '@/lib/clinical-core-client';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ConsultationLanguageSchema,
  type ClinicalChannel,
  type ClinicalDraft,
  type ClinicalLanguage,
  type Encounter,
  type PatientContext,
} from '@/lib/schemas/clinical-core';
import type { PrescriptionData, SavedConsultation, TranscriptItem } from '@/types/consultation';

function parseAgeYears(rawAge: unknown): number | null {
  if (typeof rawAge === 'number' && Number.isFinite(rawAge) && rawAge >= 0 && rawAge <= 130) {
    return rawAge;
  }
  if (typeof rawAge === 'string') {
    const match = rawAge.match(/\d{1,3}/);
    if (match) {
      const n = Number(match[0]);
      if (Number.isFinite(n) && n >= 0 && n <= 130) return n;
    }
  }
  return null;
}

function normalizeLanguage(raw?: string): ClinicalLanguage {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'en' || val === 'english') return 'en';
  if (val === 'hinglish') return 'hinglish';
  if (val === 'benglish') return 'benglish';
  const parsed = ConsultationLanguageSchema.safeParse(val);
  return parsed.success ? parsed.data : 'auto';
}

function normalizeChannel(raw?: string): ClinicalChannel {
  if (raw === 'hospital' || raw === 'old_doctor' || raw === 'live_doctor') {
    return raw;
  }
  return 'live_doctor';
}

function encounterToSavedConsultation(enc: Encounter): SavedConsultation {
  const draft = enc.clinicalDraft ?? undefined;
  const ageYears = enc.patientContext.ageYears;
  const patientAge =
    draft?.patientSummary.ageLabel ||
    (typeof ageYears === 'number' ? `${ageYears} years` : 'Unknown');
  const patientName =
    draft?.patientSummary.name || enc.patientContext.displayName || 'Unknown';

  const prescription: PrescriptionData | undefined = draft
    ? {
        patientId: enc.patientId,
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
        doctorName: draft.physicianSignOff.doctorName || undefined,
        clinicName: 'DoctoMPT Clinical Decision Support',
        referenceCode: draft.draftId,
        isDraft: draft.isDraft,
        triageTier: draft.triageTier,
        safetyAlerts: draft.safetyAlerts,
        citations: draft.citations,
        physicianSignOff: draft.physicianSignOff,
      }
    : undefined;

  const transcript: TranscriptItem[] = enc.transcript.map((t) => ({
    id: t.id,
    role: t.role,
    text: t.text,
    timestamp: t.timestamp,
    ...(t.imageFormat ? { imageFormat: t.imageFormat } : {}),
    ...(t.imageCaption ? { imageCaption: t.imageCaption } : {}),
    ...(t.mediaRef ? { mediaRef: t.mediaRef } : {}),
  }));

  const mediaRefs = enc.transcript
    .map((t) => t.mediaRef)
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  return {
    id: enc.encounterId,
    createdAt: enc.createdAt || new Date().toISOString(),
    patientId: enc.patientId,
    tenantId: enc.tenantId,
    channel: enc.channel,
    patientName,
    patientAge,
    primaryCondition: draft?.chiefComplaint || 'General Consultation',
    chiefComplaint: draft?.chiefComplaint || 'General Consultation',
    clinicalImpression: draft?.clinicalImpression,
    doctorNotes: draft?.clinicalImpression,
    language: enc.language,
    status: enc.status,
    isDraft: draft?.isDraft ?? true,
    triageTier: draft?.triageTier,
    safetyAlerts: draft?.safetyAlerts,
    citations: draft?.citations,
    physicianSignOff: draft?.physicianSignOff,
    mediaRefs: mediaRefs.length > 0 ? mediaRefs : undefined,
    auditRefId: enc.auditRefId ?? undefined,
    transcript,
    prescription,
  };
}

export async function GET(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const { searchParams } = new URL(req.url);
    const requestedPatientId = searchParams.get('patientId') || undefined;

    let scopedPatientId: string | undefined = undefined;
    if (auth.role === 'patient') {
      scopedPatientId = assertPatientOwnership(auth, requestedPatientId);
    } else if (requestedPatientId) {
      scopedPatientId = requestedPatientId;
    }

    const encounters = await listEncountersFromClinicalCore(
      auth,
      { patientId: scopedPatientId },
      traceId
    );
    const consultations = encounters.map(encounterToSavedConsultation);

    emitClinicalSpan('api.save_consultation.list', {
      traceId,
      metadata: { count: consultations.length, role: auth.role },
    });

    return NextResponse.json({
      consultations,
      encounters,
      source: 'clinical_core',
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
    const message = error instanceof Error ? error.message : 'Failed to retrieve consultations';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const body = await req.json();

    const {
      encounterId,
      patientId: rawPatientId,
      patientName,
      patientAge,
      transcript,
      prescription,
      primaryCondition,
      chiefComplaint,
      clinicalImpression,
      doctorNotes,
      language,
      channel,
      departmentId,
      specialistDoctorId,
      patientContext: rawPatientContext,
      clinicalDraft: rawClinicalDraft,
    } = body || {};

    const patientId = assertPatientOwnership(
      auth,
      rawPatientId || prescription?.patientId || rawPatientContext?.patientId
    );

    if (!transcript || !Array.isArray(transcript) || transcript.length === 0) {
      return NextResponse.json(
        { error: 'Consultation transcript is required' },
        { status: 400 }
      );
    }

    const resolvedName =
      (patientName || prescription?.patientName || rawPatientContext?.displayName || '').trim() ||
      'Unknown';
    const parsedAge = parseAgeYears(
      rawPatientContext?.ageYears ?? patientAge ?? prescription?.patientAge
    );
    const resolvedAgeLabel =
      parsedAge !== null
        ? `${parsedAge} years`
        : String(patientAge || prescription?.patientAge || '').trim() || 'Unknown';

    const resolvedChiefComplaint =
      chiefComplaint ||
      primaryCondition ||
      prescription?.chiefComplaint ||
      (typeof transcript[0]?.text === 'string' && transcript[0].text.trim()
        ? transcript[0].text.trim().slice(0, 120)
        : 'General Consultation');

    const resolvedImpression =
      clinicalImpression ||
      doctorNotes ||
      prescription?.assessmentNotes ||
      'Preliminary AI-assisted consultation summary pending physician review.';

    const canonicalPatientContext: PatientContext = {
      patientId,
      displayName: resolvedName === 'Unknown' ? null : resolvedName,
      ageYears: parsedAge,
      sexAtBirth: rawPatientContext?.sexAtBirth || 'unknown',
      weightKg: rawPatientContext?.weightKg ?? null,
      pregnancyStatus: rawPatientContext?.pregnancyStatus || 'unknown',
      allergies: Array.isArray(rawPatientContext?.allergies) ? rawPatientContext.allergies : [],
      chronicConditions: Array.isArray(rawPatientContext?.chronicConditions)
        ? rawPatientContext.chronicConditions
        : [],
      activeMedications: Array.isArray(rawPatientContext?.activeMedications)
        ? rawPatientContext.activeMedications
        : [],
      renalImpairment: rawPatientContext?.renalImpairment ?? null,
      hepaticImpairment: rawPatientContext?.hepaticImpairment ?? null,
    };

    const resolvedEncounterId =
      (typeof encounterId === 'string' && encounterId.trim()) ||
      `enc_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

    let canonicalDraft: ClinicalDraft | null = rawClinicalDraft || null;
    if (!canonicalDraft && prescription && typeof prescription === 'object') {
      const generatedAt = new Date().toISOString();
      const signOffStatus =
        prescription.physicianSignOff?.status === 'approved' ||
        prescription.physicianSignOff?.status === 'rejected'
          ? prescription.physicianSignOff.status
          : 'pending_review';
      canonicalDraft = {
        draftId:
          prescription.referenceCode ||
          `DRAFT-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
        encounterId: resolvedEncounterId,
        schemaVersion: '2.0.0',
        isDraft: signOffStatus !== 'approved',
        triageTier: prescription.triageTier || 'schedule_gp_48h',
        patientSummary: {
          patientId,
          name: resolvedName,
          ageLabel: resolvedAgeLabel,
        },
        chiefComplaint: resolvedChiefComplaint,
        clinicalImpression: resolvedImpression,
        differentialConsiderations: [],
        medications: Array.isArray(prescription.medications)
          ? prescription.medications.map((m: any) => ({
              brandName: String(m.brandName || m.name || 'Medication'),
              genericSalt: String(m.genericName || m.genericSalt || ''),
              activeSalts: [],
              dosage: String(m.dosage || ''),
              frequency: String(m.frequency || ''),
              timing: String(m.timing || ''),
              duration: String(m.duration || ''),
              reason: String(m.reason || ''),
              instructions: String(m.instructions || ''),
              verifiedInDrugMaster: false,
              citations: [],
            }))
          : [],
        recommendedTests: Array.isArray(prescription.recommendedTests)
          ? prescription.recommendedTests.map(String)
          : [],
        advice: Array.isArray(prescription.advice)
          ? prescription.advice.map(String)
          : [],
        followUp: String(prescription.followUp || ''),
        safetyAlerts: Array.isArray(prescription.safetyAlerts)
          ? prescription.safetyAlerts
          : [],
        citations: Array.isArray(prescription.citations)
          ? prescription.citations
          : [],
        physicianSignOff: {
          status: signOffStatus,
          doctorId: prescription.physicianSignOff?.doctorId ?? null,
          doctorName: prescription.physicianSignOff?.doctorName ?? null,
          regNo: prescription.physicianSignOff?.regNo ?? null,
          qualification: prescription.physicianSignOff?.qualification ?? null,
          signedAt: prescription.physicianSignOff?.signedAt ?? null,
          notes: prescription.physicianSignOff?.notes ?? null,
        },
        generatedAt,
        modelVersion: 'gemini-3.5-flash-lite',
        promptVersion: '2.0.0',
      };
    }

    const canonicalTranscript = transcript.map((item: any, idx: number) => ({
      id: String(item.id || `turn_${idx}`),
      role: (item.role === 'doctor' ? 'doctor' : 'patient') as 'doctor' | 'patient',
      text: typeof item.text === 'string' ? item.text : '',
      timestamp: typeof item.timestamp === 'string' ? item.timestamp : '',
      ...(item.imageFormat ? { imageFormat: item.imageFormat } : {}),
      ...(item.imageCaption ? { imageCaption: item.imageCaption } : {}),
      ...(item.mediaRef ? { mediaRef: item.mediaRef } : {}),
    }));

    const { encounter, auditRefId } = await saveEncounterToClinicalCore(
      auth,
      {
        encounterId: resolvedEncounterId,
        tenantId: auth.tenantId,
        patientId,
        channel: normalizeChannel(channel),
        departmentId: departmentId ?? null,
        specialistDoctorId: specialistDoctorId ?? null,
        language: normalizeLanguage(language),
        status: canonicalDraft ? 'draft_ready' : 'active',
        patientContext: canonicalPatientContext,
        transcript: canonicalTranscript,
        clinicalDraft: canonicalDraft,
      },
      traceId
    );

    const consultation = encounterToSavedConsultation(encounter);

    emitClinicalSpan('api.save_consultation.create', {
      traceId,
      encounterId: encounter.encounterId,
      channel: encounter.channel,
      metadata: { status: encounter.status },
    });

    return NextResponse.json({
      success: true,
      message: 'Consultation successfully saved to Clinical Core persistence',
      source: 'clinical_core',
      auditRefId,
      encounter,
      consultation,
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
    const message = error instanceof Error ? error.message : 'Failed to save consultation';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
