import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';
import { PrescriptionData } from '@/types/consultation';
import { formatErrorMessage } from '@/lib/error-utils';
import { synthesizeFallbackPrescription } from '@/lib/prescription-fallback';
import { normalizeMedication } from '@/lib/medication-utils';
import {
  filterMedicationsBySpecialty,
  resolveSpecialtyProfile,
  type SpecialtyProfile,
} from '@/lib/specialty-formulary';
import * as fs from 'fs';
import * as path from 'path';

function formattedTranscriptSnippet(transcript: Array<{ role: 'patient' | 'doctor'; text: string }>): string {
  return transcript.map((t) => t.text.toLowerCase()).join(' ');
}

function buildSpecialtyFallback(
  profile: SpecialtyProfile,
  transcript: Array<{ role: 'patient' | 'doctor'; text: string }>,
  patientName?: string,
  patientAge?: string | number,
  doctorName?: string,
  clinicName?: string,
): PrescriptionData {
  if (profile.key === 'general') {
    const base = synthesizeFallbackPrescription(transcript, patientName, patientAge);
    base.doctorName = doctorName || 'Dr. Rohan Kulkarni';
    base.clinicName = clinicName || 'DoctoMPT Medical Center — General Medicine';
    return base;
  }
  const todayStr = new Date().toISOString().split('T')[0];
  return {
    patientName: patientName?.trim() || 'Patient',
    patientAge: patientAge ? String(patientAge).trim() : 'Not specified',
    date: todayStr,
    doctorName: doctorName || `Dr. (${profile.label})`,
    clinicName: clinicName || `DoctoMPT Medical Center — ${profile.label}`,
    referenceCode: `RX-${profile.key.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
    chiefComplaint: profile.fallbackChiefComplaint,
    assessmentNotes: profile.fallbackAssessment,
    medications: profile.fallbackMedications.map(normalizeMedication),
    recommendedTests: [...profile.fallbackTests],
    advice: [...profile.fallbackAdvice],
    followUp: profile.fallbackFollowUp,
  };
}

export async function POST(req: NextRequest) {
  let transcript: Array<{ role: 'patient' | 'doctor'; text: string }> = [];
  let patientName: string | undefined;
  let patientAge: string | number | undefined;
  let doctorName: string | undefined;
  let clinicName: string | undefined;
  let specialtyProfile: SpecialtyProfile = resolveSpecialtyProfile();

  try {
    const body = await req.json();
    const parsedBody = body as {
      transcript?: Array<{ role: 'patient' | 'doctor'; text: string }>;
      patientName?: string;
      patientAge?: string | number;
      doctorName?: string;
      clinicName?: string;
      department?: string;
      historyContext?: string;
    };
    transcript = parsedBody.transcript || [];
    patientName = parsedBody.patientName;
    patientAge = parsedBody.patientAge;
    doctorName = parsedBody.doctorName;
    clinicName = parsedBody.clinicName;
    specialtyProfile = resolveSpecialtyProfile(clinicName, doctorName, parsedBody.department);
    let historyContext = parsedBody.historyContext || '';

    // Database access: Retrieve prior consultations for returning patients (e.g. Alex) from the clinic database
    if (!historyContext) {
      try {
        const dbPath = path.join(process.cwd(), '.data', 'consultations.json');
        if (fs.existsSync(dbPath)) {
          const raw = fs.readFileSync(dbPath, 'utf8');
          const allConsultations = JSON.parse(raw || '[]');
          const patientNameLower = (patientName || '').toLowerCase().trim();
          const matches = allConsultations.filter((c: any) => {
            if (!c.patientName) return false;
            const cName = c.patientName.toLowerCase().trim();
            return (
              (patientNameLower && patientNameLower !== 'patient' && cName.includes(patientNameLower)) ||
              (cName.length > 2 && formattedTranscriptSnippet(transcript).includes(cName))
            );
          });

          if (matches.length > 0) {
            historyContext = matches
              .slice(-3)
              .map(
                (m: any) =>
                  `- Past Visit (${m.createdAt || 'Previous'}): Condition "${m.chiefComplaint || m.primaryCondition}", Diagnosis "${m.clinicalImpression || m.doctorNotes}", Previous Meds: [${m.prescription?.medications?.map((x: any) => x.brandName || x.name).join(', ') || 'None'}], Previous Tests: [${m.prescription?.recommendedTests?.join(', ') || 'None'}]`
              )
              .join('\n');
          }
        }
      } catch (dbErr) {
        // Fallback silently if db not ready
      }
    }

    if (!transcript || !Array.isArray(transcript) || transcript.length === 0) {
      return NextResponse.json(
        { error: 'A conversation transcript is required to generate a prescription.' },
        { status: 400 }
      );
    }

    const apiKey =
      req.headers.get('x-gemini-api-key') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;

    // Fast path when no API key is configured: return specialty-accurate plan (never generic fever meds for Nutrition/Psychiatry)
    if (!apiKey) {
      return NextResponse.json(
        buildSpecialtyFallback(specialtyProfile, transcript, patientName, patientAge, doctorName, clinicName)
      );
    }

    const formattedTranscript = transcript
      .map(
        (turn) =>
          `${turn.role.toUpperCase()}: ${turn.text.trim()}`
      )
      .join('\n');

    const todayStr = new Date().toISOString().split('T')[0];

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `You are ${doctorName || 'a specialist consultant'} practicing in the ${specialtyProfile.label} department (${clinicName || 'DoctoMPT Medical Center'}).
Your task is to review the doctor-patient consultation transcript, extract patient details, and generate a precise, structured ${specialtyProfile.label} care plan / prescription JSON.

RULES:
- STRICT SPECIALTY FORMULARY RULE (HIGHEST PRIORITY): ${specialtyProfile.promptRules}
- STRICT LANGUAGE REQUIREMENT: Regardless of the language spoken in the consultation (whether Hinglish, Benglish, Hindi, or English), the ENTIRE prescription JSON—including chiefComplaint, assessmentNotes, medication reasons, instructions, recommendedTests, advice, and followUp—MUST BE WRITTEN EXCLUSIVELY IN PROFESSIONAL CLINICAL ENGLISH.
- Extract or deduce the patient's name and age from the transcript. If not mentioned, use "${patientName || 'Patient'}" and "${patientAge ? String(patientAge) : 'Not specified'}".
- RECOMMENDED DIAGNOSTIC TESTS: Suggest 1 to 3 tests relevant specifically to ${specialtyProfile.label} and the symptoms discussed.
- MEDICATIONS / REGIMEN: Only include items appropriate for ${specialtyProfile.label} and the specific issues discussed. For Nutrition, list whole-food meal/diet plan items and indicated supplements ONLY. For Psychiatry, list sleep/therapy/stress-regulation items and NEVER add general painkillers or fever drugs.
- For EVERY item, explicitly provide: brandName, genericName, name, dosage, frequency, timing, duration, reason, instructions.
- Provide 3 to 4 practical ${specialtyProfile.label}-focused advice items and a clear follow-up timeline.
- Return ONLY valid JSON conforming to the schema.`;

    const prescriptionSchema = {
      type: Type.OBJECT,
      properties: {
        patientName: {
          type: Type.STRING,
          description: "Patient's name",
        },
        patientAge: {
          type: Type.STRING,
          description: "Patient's age (e.g. '28 years', '45 years old')",
        },
        date: {
          type: Type.STRING,
          description: 'Consultation date in YYYY-MM-DD format',
        },
        chiefComplaint: {
          type: Type.STRING,
          description: 'Concise summary of patient symptoms and complaints in English',
        },
        assessmentNotes: {
          type: Type.STRING,
          description: 'Brief clinical diagnosis and triage impression in English',
        },
        medications: {
          type: Type.ARRAY,
          description: 'List of prescribed medications with brand name, generic chemical drug name, and strength',
          items: {
            type: Type.OBJECT,
            properties: {
              brandName: {
                type: Type.STRING,
                description: 'Specialty-appropriate item/supplement/medicine name (for Nutrition use whole-food/diet plan items)',
              },
              genericName: {
                type: Type.STRING,
                description: 'Active pharmaceutical chemical drug name (e.g. Paracetamol, Pantoprazole, Cetirizine Hydrochloride)',
              },
              name: {
                type: Type.STRING,
                description: 'Commercial brand medicine name (same as brandName)',
              },
              dosage: { type: Type.STRING, description: 'Strength/dosage (e.g., 650mg, 40mg, 10mg)' },
              frequency: { type: Type.STRING, description: 'Frequency (e.g., 2 times a day)' },
              timing: { type: Type.STRING, description: 'Timing (e.g., After meals)' },
              duration: { type: Type.STRING, description: 'Duration (e.g., 5 days)' },
              reason: { type: Type.STRING, description: 'Clinical reason for prescription in English' },
              instructions: { type: Type.STRING, description: 'Special instructions in English' },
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
        recommendedTests: {
          type: Type.ARRAY,
          description: '2 to 4 recommended laboratory diagnostic tests and medical investigations in English',
          items: { type: Type.STRING },
        },
        advice: {
          type: Type.ARRAY,
          description: '3-4 practical recovery/care recommendations in English',
          items: { type: Type.STRING },
        },
        followUp: {
          type: Type.STRING,
          description: 'Follow-up timeline and clinical guidance in English',
        },
      },
      required: [
        'patientName',
        'patientAge',
        'date',
        'chiefComplaint',
        'assessmentNotes',
        'medications',
        'recommendedTests',
        'advice',
        'followUp',
      ],
    };

    // Millisecond generation with 3.5s timeout: if model takes longer, immediately use local synthesizer
    const promptText = `Please generate the structured prescription in professional English based on this consultation transcript:\n\n${formattedTranscript}\n\nToday's date is ${todayStr}.${
      historyContext ? `\n\nPatient Prior Medical History from Database:\n${historyContext}` : ''
    }`;

    const generatePromise = ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: promptText,
            },
          ],
        },
      ],
      config: {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        responseMimeType: 'application/json',
        responseSchema: prescriptionSchema,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Prescription generation timed out after 12s')), 12000)
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);

    const responseText = response.text;
    if (!responseText) {
      throw new Error('Empty response received from Gemini Flash Lite');
    }

    const prescription: PrescriptionData = JSON.parse(responseText);
    prescription.doctorName = doctorName || prescription.doctorName || 'Dr. DoctoMPT';
    prescription.clinicName = clinicName || prescription.clinicName || `DoctoMPT Medical Center — ${specialtyProfile.label}`;
    if (Array.isArray(prescription.medications)) {
      const normalized = prescription.medications.map(normalizeMedication);
      const filtered = filterMedicationsBySpecialty(normalized, specialtyProfile);
      prescription.medications =
        filtered.length > 0 || specialtyProfile.fallbackMedications.length === 0
          ? filtered
          : specialtyProfile.fallbackMedications.map(normalizeMedication);
    }

    return NextResponse.json(prescription);
  } catch (error: any) {
    console.warn('Gemini Flash Lite API unavailable or timed out, using specialty-scoped fallback:', error?.message);
    try {
      return NextResponse.json(
        buildSpecialtyFallback(specialtyProfile, transcript, patientName, patientAge, doctorName, clinicName)
      );
    } catch {
      const cleanMessage = formatErrorMessage(error);
      return NextResponse.json(
        {
          error: cleanMessage,
        },
        { status: 500 }
      );
    }
  }
}
