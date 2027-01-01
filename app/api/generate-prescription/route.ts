import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import { emitClinicalSpan } from '@/lib/observability';
import { PrescriptionData, TriageTier } from '@/types/consultation';
import { formatErrorMessage } from '@/lib/error-utils';
import { normalizeMedication } from '@/lib/medication-utils';
import {
  filterMedicationsBySpecialty,
  resolveSpecialtyProfile,
} from '@/lib/specialty-formulary';

const VALID_TRIAGE_TIERS = new Set<TriageTier>([
  'self_care',
  'schedule_gp_48h',
  'urgent_clinic_today',
  'emergency_112_er',
]);

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const body = await req.json();
    const parsedBody = body as {
      patientId?: string;
      encounterId?: string;
      transcript?: Array<{ role: 'patient' | 'doctor'; text: string }>;
      patientName?: string;
      patientAge?: string | number;
      doctorName?: string;
      clinicName?: string;
      department?: string;
      historyContext?: string;
    };

    const scopedPatientId = assertPatientOwnership(auth, parsedBody.patientId);
    const transcript = parsedBody.transcript || [];
    const patientName = parsedBody.patientName;
    const patientAge = parsedBody.patientAge;
    const doctorName = parsedBody.doctorName;
    const clinicName = parsedBody.clinicName;
    const specialtyProfile = resolveSpecialtyProfile(
      clinicName,
      doctorName,
      parsedBody.department
    );
    const historyContext = parsedBody.historyContext || '';

    if (!transcript || !Array.isArray(transcript) || transcript.length === 0) {
      return NextResponse.json(
        { error: 'A conversation transcript is required to generate a draft clinical summary.' },
        { status: 400 }
      );
    }

    const apiKey =
      req.headers.get('x-gemini-api-key') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error: 'Draft clinical summary service is unavailable: GEMINI_API_KEY is not configured.',
          code: 'PRESCRIPTION_SERVICE_UNAVAILABLE',
          retryable: true,
        },
        { status: 503 }
      );
    }

    const formattedTranscript = transcript
      .map((turn) => `${turn.role.toUpperCase()}: ${turn.text.trim()}`)
      .join('\n');

    const todayStr = new Date().toISOString().split('T')[0];
    const resolvedPatientName = patientName?.trim() || 'Unknown';
    const resolvedPatientAge =
      patientAge !== undefined && patientAge !== null && String(patientAge).trim() !== ''
        ? String(patientAge).trim()
        : 'Unknown';

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `You are an AI Clinical Pre-Consultation Assistant preparing a DRAFT clinical summary for review by a licensed physician.
Your task is to review the consultation transcript, extract only explicitly stated patient details, and generate a structured DRAFT clinical summary JSON.

RULES:
- STRICT LANGUAGE REQUIREMENT: Regardless of the language spoken in the consultation (Hinglish, Benglish, Hindi, Bengali, or English), the ENTIRE JSON—including chiefComplaint, assessmentNotes, medication reasons, instructions, recommendedTests, advice, and followUp—MUST BE WRITTEN IN CLEAR CLINICAL ENGLISH.
- PATIENT IDENTITY & AGE HONESTY: Extract patientName and patientAge ONLY if explicitly stated in the transcript or provided ("${resolvedPatientName}", "${resolvedPatientAge}"). NEVER guess or invent an age; if not stated, output "Unknown".
- TRIAGE URGENCY TIER: Classify triageTier strictly as one of:
  * "self_care": Mild self-limiting symptoms appropriate for home care and observation.
  * "schedule_gp_48h": Symptoms requiring a licensed physician / GP evaluation within 48 hours.
  * "urgent_clinic_today": Acute symptoms warranting same-day in-person clinic evaluation.
  * "emergency_112_er": Any red-flag signs (chest pain, severe dyspnea, stroke signs, anaphylaxis, altered consciousness, severe bleeding, suicidal ideation) requiring immediate 112 / Emergency Room care.
- RECOMMENDED DIAGNOSTIC TESTS: Suggest clinically appropriate laboratory or diagnostic investigations to discuss with the reviewing physician when relevant.
- MEDICATIONS: Only include suggested draft medications if clinically appropriate and clearly discussed, and leave empty [] if non-pharmacological or emergency escalation is indicated.
- ${specialtyProfile.promptRules}
- Include uncertainty disclosure in assessmentNotes and clear red-flag follow-up instructions in followUp.
- Return ONLY valid JSON conforming to the schema.`;

    const prescriptionSchema = {
      type: Type.OBJECT,
      properties: {
        patientName: { type: Type.STRING },
        patientAge: { type: Type.STRING },
        date: { type: Type.STRING },
        triageTier: { type: Type.STRING },
        chiefComplaint: { type: Type.STRING },
        assessmentNotes: { type: Type.STRING },
        medications: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              brandName: { type: Type.STRING },
              genericName: { type: Type.STRING },
              name: { type: Type.STRING },
              dosage: { type: Type.STRING },
              frequency: { type: Type.STRING },
              timing: { type: Type.STRING },
              duration: { type: Type.STRING },
              reason: { type: Type.STRING },
              instructions: { type: Type.STRING },
            },
            required: [
              'brandName',
              'genericName',
              'name',
              'dosage',
              'frequency',
              'timing',
              'duration',
              'reason',
              'instructions',
            ],
          },
        },
        recommendedTests: { type: Type.ARRAY, items: { type: Type.STRING } },
        advice: { type: Type.ARRAY, items: { type: Type.STRING } },
        followUp: { type: Type.STRING },
      },
      required: [
        'patientName',
        'patientAge',
        'date',
        'triageTier',
        'chiefComplaint',
        'assessmentNotes',
        'medications',
        'recommendedTests',
        'advice',
        'followUp',
      ],
    };

    const promptText = `Please generate the structured DRAFT clinical summary in professional English based on this consultation transcript:\n\n${formattedTranscript}\n\nToday's date is ${todayStr}.${
      historyContext ? `\n\nPatient Prior Medical History:\n${historyContext}` : ''
    }`;

    const startedAt = Date.now();
    const modelVersion = 'gemini-3.5-flash-lite';
    const response = await ai.models.generateContent({
      model: modelVersion,
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      config: {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        responseMimeType: 'application/json',
        responseSchema: prescriptionSchema,
      },
    });

    const responseText = response.text;
    if (!responseText) {
      return NextResponse.json(
        {
          error: 'Empty response received from upstream clinical summary model.',
          code: 'PRESCRIPTION_SERVICE_UNAVAILABLE',
          retryable: true,
        },
        { status: 502 }
      );
    }

    const prescription: PrescriptionData = JSON.parse(responseText);
    prescription.patientId = scopedPatientId;
    prescription.patientName = prescription.patientName?.trim() || resolvedPatientName;
    prescription.patientAge = prescription.patientAge?.trim() || resolvedPatientAge;
    prescription.date = prescription.date || todayStr;
    prescription.clinicName = 'DoctoMPT Clinical Decision Support';
    prescription.isDraft = true;
    prescription.triageTier = VALID_TRIAGE_TIERS.has(prescription.triageTier as TriageTier)
      ? (prescription.triageTier as TriageTier)
      : 'schedule_gp_48h';
    prescription.safetyAlerts = prescription.safetyAlerts || [];
    prescription.citations = prescription.citations || [];
    prescription.physicianSignOff = {
      status: 'pending_review',
      doctorId: null,
      doctorName: null,
      regNo: null,
      qualification: null,
      signedAt: null,
      notes: null,
    };

    if (Array.isArray(prescription.medications)) {
      const normalized = prescription.medications.map(normalizeMedication);
      prescription.medications = filterMedicationsBySpecialty(normalized, specialtyProfile);
    } else {
      prescription.medications = [];
    }

    emitClinicalSpan('api.generate_prescription', {
      traceId,
      encounterId: parsedBody.encounterId ?? null,
      modelVersion,
      promptVersion: '2.0.0',
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json(prescription);
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    console.error('Error in /api/generate-prescription:', error);
    const cleanMessage = formatErrorMessage(error);
    return NextResponse.json(
      {
        error: `Draft clinical summary generation failed: ${cleanMessage}`,
        code: 'PRESCRIPTION_SERVICE_UNAVAILABLE',
        retryable: true,
      },
      { status: 502 }
    );
  }
}
