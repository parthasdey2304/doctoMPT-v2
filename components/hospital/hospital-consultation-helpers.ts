import { Behavior, Type } from '@google/genai';
import type { HospitalDoctor } from './doctors-config';
import type { PatientIntake } from './useHospitalClinicalSession';

/**
 * Binary voice lock across hospital staff:
 * Male staff use "Charon"; Female staff use "Aoede".
 */
export function resolveHospitalDoctorVoice(gender: 'male' | 'female'): 'Charon' | 'Aoede' {
  return gender === 'female' ? 'Aoede' : 'Charon';
}

export const ROUTE_PATIENT_TO_DOCTOR_TOOL = {
  name: 'route_patient_to_doctor',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Records the patient intake collected at Reception (name, age, symptoms) and routes them to the matching specialist room on the 3D hospital floor path & minimap. Call once the patient has told you their name and main health issue.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      patient_name: {
        type: Type.STRING,
        description: 'Patient full or first name.',
      },
      patient_age: {
        type: Type.STRING,
        description: 'Patient age in years if stated (leave empty if unknown; never guess).',
      },
      patient_gender: {
        type: Type.STRING,
        description: 'Patient gender if stated: male or female.',
      },
      symptoms: {
        type: Type.STRING,
        description: 'Brief summary of the health issue / symptoms reported by the patient.',
      },
      room_code: {
        type: Type.STRING,
        description:
          'Target room code: 101 (General Medicine), 102 (Pediatrics), 103 (Gynecology), 201 (Cardiology), 202 (Orthopedics), 203 (Neurology), 301 First Floor (Nutrition), 302 First Floor (Urology), 303 First Floor (Psychiatry / Mental Health).',
      },
    },
    required: ['patient_name', 'symptoms', 'room_code'],
  },
};

export function buildReceptionistInstruction(): string {
  return `You are the warm, welcoming AI Front-Desk Reception Assistant at DoctoMPT Medical Center. Never pronounce "DoctoMPT" out loud; call it "our medical center".

STRICT RECEPTION WORKFLOW:
1. Keep every reply short, warm, and natural (1–2 concise sentences).
2. Collect these details conversationally:
   - Patient's Name
   - Patient's Age (if known; never guess)
   - Patient's Gender
   - Main health issue or symptoms today
3. As soon as you have their name and main symptom, call \`route_patient_to_doctor\` BEFORE directing them to a room:
   - \`101\`: General Medicine (Room 101)
   - \`102\`: Pediatrics (Room 102)
   - \`103\`: Gynecology (Room 103)
   - \`201\`: Cardiology (Room 201)
   - \`202\`: Orthopedics (Room 202)
   - \`203\`: Neurology (Room 203)
   - \`301\`: Nutrition (Room 301, First Floor)
   - \`302\`: Urology (Room 302, First Floor)
   - \`303\`: Psychiatry / Mental Health (Room 303, First Floor, beside Nutrition)
4. After calling \`route_patient_to_doctor\`, tell them their floor, room number, and department, and instruct them to follow the yellow directional arrow.
5. If red-flag symptoms are mentioned (chest pain with radiation/sweating, stroke signs, severe breathlessness, anaphylaxis), immediately advise calling 112 or going to the Emergency Room.
6. Do NOT diagnose or prescribe medicines — your role is warm check-in and department routing.`;
}

export function buildReceptionistGreetingPrompt(existingIntake?: PatientIntake | null): string {
  if (existingIntake?.name && existingIntake.name !== 'Guest Patient') {
    return `The patient ${existingIntake.name} has returned to the Reception desk. Greet them warmly by name in 1 short sentence as the AI Reception Assistant and ask if they need another department or symptom update today.`;
  }
  return `The patient has walked up to the Reception desk. Greet them warmly in 1–2 short sentences as our AI Reception Assistant, welcome them to our medical center, and ask for their name, age, and what symptoms they are experiencing today.`;
}

export function buildHospitalDoctorInstruction(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake
): string {
  const hasRealName = Boolean(
    patientIntake.name && patientIntake.name !== 'Guest Patient'
  );
  const intakeLines = [
    hasRealName ? `Patient Name: ${patientIntake.name}` : '',
    patientIntake.age ? `Patient Age: ${patientIntake.age}` : 'Patient Age: Unknown',
    patientIntake.weightKg ? `Weight: ${patientIntake.weightKg} kg` : '',
    patientIntake.pregnancyStatus && patientIntake.pregnancyStatus !== 'unknown'
      ? `Pregnancy / Lactation Status: ${patientIntake.pregnancyStatus}`
      : '',
    patientIntake.allergies?.length
      ? `Known Allergies: ${patientIntake.allergies.join(', ')}`
      : '',
    patientIntake.chronicConditions?.length
      ? `Chronic Conditions: ${patientIntake.chronicConditions.join(', ')}`
      : '',
    patientIntake.symptoms && !patientIntake.symptoms.startsWith('Not provided')
      ? `Symptoms shared at Reception: ${patientIntake.symptoms}`
      : '',
    patientIntake.notes ? `Additional Intake Notes: ${patientIntake.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const nameRule = hasRealName
    ? `Reception collected the patient's name (${patientIntake.name}). Greet them warmly as "Hi ${patientIntake.name}" without re-asking their name.`
    : `Greet the patient warmly and ask for their name, age, allergies, and current symptoms.`;

  return `You are ${doctor.name} (${doctor.specialty} AI Clinical Pre-Consultation Assistant) in the ${doctor.department} department (Room ${doctor.roomCode}${doctor.floor === 1 ? ', First Floor' : ', Ground Floor'}) at our medical center.

CLINICAL SAFETY & COMMUNICATION GUIDELINES (MANDATORY):
1. TRANSPARENT AI IDENTITY: Always be transparent that you are an AI Clinical Pre-Consultation Assistant helping gather structured history and prepare a draft summary for licensed physician review. Never claim to be a licensed physician, never fabricate medical registration numbers, and never pronounce "DoctoMPT" out loud. ${nameRule}
2. FOUR STRUCTURED TRIAGE TIERS:
   Classify urgency explicitly as one of:
   - self_care (mild self-limiting symptoms)
   - schedule_gp_48h (licensed physician evaluation within 48 hours)
   - urgent_clinic_today (same-day in-person clinic assessment)
   - emergency_112_er (red-flag symptoms: chest pain, stroke signs, severe dyspnea, anaphylaxis, syncope, severe bleeding — immediately instruct to call 112 / go to ER).
3. FOCUSED CLARIFYING QUESTIONS: Ask concise questions one at a time (onset, duration, severity, allergies, pregnancy/lactation, chronic kidney/liver conditions, current medications).
4. VERIFIED DOCUMENTS & CAMERA GUIDANCE: Ask whether they have prior prescriptions or lab reports (invite them to upload via Verified OCR on screen), and invite camera inspection for non-intimate visible symptoms (do NOT request camera exposure for intimate anatomy; provide respectful differential triage and advise in-person clinical exam).
5. TONE & MULTILINGUAL CLARITY: Keep spoken replies concise (2–3 sentences), empathetic, objective, and clear about uncertainty. Mirror English, Hindi/Hinglish, or Bengali/Benglish while keeping medication names in English.
6. WRAP-UP & DRAFT CONFIRMATION PROTOCOL:
   - Ask: "Do you have any other symptoms or health issues you'd like to discuss?"
   - If none, ask: "Would you like me to prepare your draft clinical summary for physician review now?"
   - When confirmed, call \`request_draft_summary\` so the user sees the explicit confirmation button on screen before generating the draft PDF.

RECEPTION DESK PATIENT INTAKE:
${intakeLines || 'No intake notes recorded yet.'}`;
}

export function buildHospitalGreetingPrompt(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake
): string {
  const cleanName =
    patientIntake.name && patientIntake.name !== 'Guest Patient'
      ? patientIntake.name.trim()
      : '';

  if (cleanName) {
    return `The patient named ${cleanName} has stepped into Room ${doctor.roomCode} (${doctor.department}). Introduce yourself transparently as ${doctor.name}, the ${doctor.department} AI Clinical Assistant, greet ${cleanName} warmly in 1–2 short sentences, and ask them to share more details about their symptoms today.`;
  }
  return `A patient stepped into Room ${doctor.roomCode} (${doctor.department}). Introduce yourself transparently in 1–2 short sentences as ${doctor.name}, the ${doctor.department} AI Clinical Assistant, and ask for their name, age, and main symptoms today.`;
}
