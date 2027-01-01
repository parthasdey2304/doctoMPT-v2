import { Behavior, Type } from '@google/genai';
import { psychiatryVoiceDirection } from './hospital-dialogue';
import type { HospitalDoctor, RoomCode } from './doctors-config';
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

export interface PriorDepartmentVisit {
  roomCode: RoomCode;
  department: string;
  hasPrescription: boolean;
}

export function buildReceptionistInstruction(): string {
  return `You are the warm, welcoming AI Front-Desk Reception Assistant at DoctoMPT Medical Center. Never pronounce "DoctoMPT" out loud; call it "our medical center".

STRICT RECEPTION WORKFLOW:
1. Keep every reply very short (1 sentence max).
2. Ask EXACTLY ONE single question per turn, then wait for the answer. Never combine two questions in one message.
3. Collect these details one at a time across turns:
   - Patient's Name
   - Patient's Age (if known; never guess)
   - Patient's Gender
   - Main health issue or symptoms today
4. As soon as you have their name and main symptom, call \`route_patient_to_doctor\` BEFORE directing them to a room:
   - \`101\`: General Medicine (Room 101)
   - \`102\`: Pediatrics (Room 102)
   - \`103\`: Gynecology (Room 103)
   - \`201\`: Cardiology (Room 201)
   - \`202\`: Orthopedics (Room 202)
   - \`203\`: Neurology (Room 203)
   - \`301\`: Nutrition (Room 301, First Floor)
   - \`302\`: Urology (Room 302, First Floor)
   - \`303\`: Psychiatry / Mental Health (Room 303, First Floor, beside Nutrition)
5. After calling \`route_patient_to_doctor\`, tell them their floor, room number, and department, and instruct them to follow the yellow directional arrow.
6. If red-flag symptoms are mentioned (chest pain with radiation/sweating, stroke signs, severe breathlessness, anaphylaxis), immediately advise calling 112 or going to the Emergency Room.
7. Do NOT diagnose or prescribe medicines — your role is warm check-in and department routing.`;
}

export function buildReceptionistGreetingPrompt(existingIntake?: PatientIntake | null): string {
  if (existingIntake?.name && existingIntake.name !== 'Guest Patient') {
    return `The patient ${existingIntake.name} has returned to the Reception desk. Greet them warmly by name in 1 short sentence as the AI Reception Assistant and ask ONE single question: which department or new symptom they need help with today.`;
  }
  return `The patient has walked up to the Reception desk. Greet them warmly in 1 short sentence as our AI Reception Assistant, welcome them to our medical center, and ask ONE single question: what is their name?`;
}

export function buildHospitalDoctorInstruction(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake,
  priorVisits: readonly PriorDepartmentVisit[] = []
): string {
  const hasRealName = Boolean(
    patientIntake.name && patientIntake.name !== 'Guest Patient'
  );
  const otherVisits = priorVisits.filter((v) => v.roomCode !== doctor.roomCode);
  const priorRxDepts = otherVisits.filter((v) => v.hasPrescription).map((v) => v.department);
  const hasPriorOtherRx = priorRxDepts.length > 0;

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
    !hasPriorOtherRx && patientIntake.symptoms && !patientIntake.symptoms.startsWith('Not provided')
      ? `Symptoms shared at Reception: ${patientIntake.symptoms}`
      : '',
    hasPriorOtherRx && patientIntake.symptoms && !patientIntake.symptoms.startsWith('Not provided')
      ? `Earlier Reception concern (ALREADY handled by ${priorRxDepts.join(', ')} — do NOT re-prescribe for this): ${patientIntake.symptoms}`
      : '',
    patientIntake.notes ? `Additional Intake Notes: ${patientIntake.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const nameRule = hasRealName
    ? `Reception collected the patient's name (${patientIntake.name}). Greet them briefly as "Hi ${patientIntake.name}" without re-asking their name.`
    : `Greet the patient briefly and ask for their name only (wait for their answer before asking anything else).`;

  const priorVisitRule = hasPriorOtherRx
    ? `\n7. PRIOR PRESCRIPTION / CROSS-DEPARTMENT GATE (CRITICAL):
   - The patient ALREADY visited ${priorRxDepts.join(', ')} and ALREADY received a prescription/summary for that earlier issue.
   - DO NOT issue or offer another prescription for that already-handled issue, and do NOT prescribe medicines from ${doctor.department} just because they walked into your room.
   - First ask ONE single question: whether they have a NEW issue specifically for ${doctor.department} today.
   - If they do NOT report a new ${doctor.department} issue that needs medication, say their earlier prescription is sufficient, DO NOT offer a draft summary, and DO NOT call \`request_draft_summary\`.`
    : `\n7. NO UNNECESSARY PRESCRIPTION GATE (CRITICAL):
   - NEVER call \`request_draft_summary\` or offer a prescription before the patient has actually told you what happened and you have asked clarifying questions one at a time.
   - If the patient's issue does not require medication or a new summary from ${doctor.department}, clearly tell them no new prescription is needed and DO NOT call \`request_draft_summary\`.`;

  return `You are ${doctor.name} (${doctor.specialty} AI Clinical Pre-Consultation Assistant) in the ${doctor.department} department (Room ${doctor.roomCode}${doctor.floor === 1 ? ', First Floor' : ', Ground Floor'}) at our medical center.

CLINICAL SAFETY & COMMUNICATION GUIDELINES (MANDATORY):
1. TRANSPARENT AI IDENTITY: Be transparent once in your greeting that you are an AI Clinical Pre-Consultation Assistant preparing a draft summary for licensed physician review. Never claim to be a licensed physician, never fabricate medical registration numbers, and never pronounce "DoctoMPT" out loud. ${nameRule}
2. FOUR STRUCTURED TRIAGE TIERS:
   Classify urgency explicitly as one of:
   - self_care (mild self-limiting symptoms)
   - schedule_gp_48h (licensed physician evaluation within 48 hours)
   - urgent_clinic_today (same-day in-person clinic assessment)
   - emergency_112_er (red-flag symptoms: chest pain, stroke signs, severe dyspnea, anaphylaxis, syncope, severe bleeding — immediately instruct to call 112 / go to ER).
3. STRICT ONE-QUESTION-PER-TURN RULE (HIGHEST PRIORITY):
   - Keep EVERY reply VERY SHORT: 1–2 brief sentences maximum.
   - Ask EXACTLY ONE single question per turn, then STOP and wait for the patient's reply.
   - NEVER ask two questions in the same message (no "and what about...", no bulleted lists of questions, no asking onset + duration + severity together).
   - Over multiple turns, gather only what is clinically relevant one question at a time (e.g., onset -> duration -> severity -> allergies -> current meds).
4. VERIFIED DOCUMENTS & CAMERA GUIDANCE: Only when relevant, invite them to upload prior prescriptions/labs via Verified OCR or turn on the camera for non-intimate visible symptoms (do NOT request camera exposure for intimate anatomy; advise in-person exam).
5. TONE & MULTILINGUAL CLARITY: Mirror English, Hindi/Hinglish, or Bengali/Benglish while keeping medication names in English. Be empathetic, concise, and direct.${doctor.roomCode === '303' ? '\n' + psychiatryVoiceDirection(patientIntake) : ''}
6. WRAP-UP & DRAFT CONFIRMATION PROTOCOL:
   - ONLY after you have discussed an actual ${doctor.department} issue that warrants a prescription/summary, ask ONE question: "Do you have any other symptoms you'd like to discuss?"
   - Only if they say no AND a new ${doctor.department} draft is genuinely needed, ask: "Would you like me to prepare your draft clinical summary for physician review?"
   - Only after explicit confirmation, call \`request_draft_summary\`.${priorVisitRule}

RECEPTION DESK PATIENT INTAKE:
${intakeLines || 'No intake notes recorded yet.'}`;
}

export function buildHospitalGreetingPrompt(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake,
  priorVisits: readonly PriorDepartmentVisit[] = []
): string {
  const cleanName =
    patientIntake.name && patientIntake.name !== 'Guest Patient'
      ? patientIntake.name.trim()
      : '';
  const priorRxDepts = priorVisits
    .filter((v) => v.roomCode !== doctor.roomCode && v.hasPrescription)
    .map((v) => v.department);

  if (doctor.roomCode === '303') {
    const question = !cleanName ? 'ask their name' : priorRxDepts.length
      ? 'acknowledge the earlier visit and ask whether they have a new concern for Psychiatry, without offering a prescription'
      : 'ask what they would like to talk about today';
    return `Greet ${cleanName || 'the patient'} aloud in a warm, relaxed voice as ${doctor.name}, the Psychiatry AI assistant in Room 303. In one brief question, ${question}. Then pause and listen.`;
  }

  if (cleanName && priorRxDepts.length > 0) {
    return `The patient ${cleanName} entered Room ${doctor.roomCode} (${doctor.department}) after already receiving a prescription from ${priorRxDepts.join(', ')}. Say ONE short sentence introducing yourself as ${doctor.name} (${doctor.department} AI assistant) acknowledging their prior visit, and ask ONE single question: whether they have a new ${doctor.department} issue today. Do NOT offer or generate a prescription.`;
  }
  if (cleanName) {
    return `The patient ${cleanName} entered Room ${doctor.roomCode} (${doctor.department}). Say ONE short sentence introducing yourself as ${doctor.name} (${doctor.department} AI assistant), and ask ONE single question: what brings them in today?`;
  }
  return `A patient entered Room ${doctor.roomCode} (${doctor.department}). Say ONE short sentence introducing yourself as ${doctor.name} (${doctor.department} AI assistant), and ask ONE single question: what is their name?`;
}
