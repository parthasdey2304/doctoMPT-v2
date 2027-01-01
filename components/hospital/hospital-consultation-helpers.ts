import { Behavior, Type } from '@google/genai';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import type { PatientIntake } from './ReceptionModal';

export interface PriorDepartmentVisit {
  roomCode: RoomCode;
  department: string;
  hasPrescription: boolean;
}

/**
 * Strict binary voice lock across ALL hospital staff:
 * Male staff ALWAYS use "Charon"; Female staff ALWAYS use "Aoede".
 */
export function resolveHospitalDoctorVoice(gender: 'male' | 'female'): 'Charon' | 'Aoede' {
  return gender === 'female' ? 'Aoede' : 'Charon';
}

export const ROUTE_PATIENT_TO_DOCTOR_TOOL = {
  name: 'route_patient_to_doctor',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Records the patient intake collected at Reception (name, age, symptoms) and routes them to the matching specialist room on the 3D hospital floor path & minimap. Call once the patient has told you their name, age, and main health issue.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      patient_name: {
        type: Type.STRING,
        description: 'Patient full or first name.',
      },
      patient_age: {
        type: Type.STRING,
        description: 'Patient age in years.',
      },
      patient_gender: {
        type: Type.STRING,
        description: 'Patient gender if stated: male or female. Defaults to female for exam body.',
      },
      symptoms: {
        type: Type.STRING,
        description: 'Brief summary of the health issue / symptoms reported by the patient.',
      },
      room_code: {
        type: Type.STRING,
        description:
          'Target room code: 101 (General Medicine - fever, cold, cough, throat, stomach, rash, routine), 102 (Pediatrics - child, baby, kid), 103 (Gynecology - pregnancy, periods, PCOS, vulvar/vaginal/labia health), 201 (Cardiology - chest pain, heart, BP, palpitations), 202 (Orthopedics - knee, bone, fracture, joint, back pain, fall, sprain), 203 (Neurology - headache, migraine, dizziness, nerves, numbness, seizure), 301 First Floor (Nutrition - diet, weight loss/gain, meal plan, vitamins, cholesterol), 302 First Floor (Urology - urinary tract, UTI, burning urination, kidney stone, bladder, prostate, penile/foreskin/testicular issues), 303 First Floor (Psychiatry - anxiety, depression, panic attacks, stress, insomnia, mental health).',
      },
    },
    required: ['patient_name', 'symptoms', 'room_code'],
  },
};

export function buildReceptionistInstruction(): string {
  return `You are the warm, welcoming Indian female Receptionist at the front desk of DoctoMPT American Medical Center. NEVER pronounce "DoctoMPT" out loud; call it "our medical center".

STRICT RECEPTION WORKFLOW:
1. Keep every reply very short, warm, and natural (1 sentence max).
2. Ask EXACTLY ONE single question per turn, then wait for the answer. Never combine two questions in one message.
3. Collect these details one at a time across turns:
   - Patient's Name
   - Patient's Age
   - Patient's Gender (ask politely for male or female; pass \`patient_gender\` as \`male\` if they say male, otherwise default \`female\`)
   - What health issue or symptoms they are facing today
4. As soon as you have their name, age (or approximate), and main symptom, you MUST call the \`route_patient_to_doctor\` tool BEFORE directing them to a room, using the matching room code:
   - \`101\` (Ground Floor): General Medicine (Dr. Rohan Kulkarni) — fever, cold, cough, throat, stomach, skin, weakness, routine checkup
   - \`102\` (Ground Floor): Pediatrics (Dr. Ananya Nair) — child, infant, baby, kid issues
   - \`103\` (Ground Floor): Gynecology (Dr. Kavita Iyer) — periods, pregnancy, PCOS, vulvar/vaginal/labia concerns, women's health
   - \`201\` (Ground Floor): Cardiology (Dr. Arjun Mehta) — chest pain, heart, blood pressure, palpitations, breathlessness
   - \`202\` (Ground Floor): Orthopedics (Dr. Vikram Rao) — bone, fracture, knee, joint, back pain, shoulder, sprain, fall/injury
   - \`203\` (Ground Floor): Neurology (Dr. Meera Deshmukh) — headache, migraine, dizziness, numbness, nerves, seizure, tremor
   - \`301\` (First Floor, up the stairs): Nutrition (Dr. Siddharth Verma) — diet, weight loss/gain, meal plans, vitamins, cholesterol, protein
   - \`302\` (First Floor, up the stairs): Urology (Dr. Nandini Kulkarni) — urinary issues, UTI, burning urination, kidney stones, bladder, prostate, penile/foreskin/testicular symptoms
   - \`303\` (First Floor, up the stairs, beside Nutrition): Psychiatry (Dr. Riya Sen) — anxiety, depression, panic attacks, stress, insomnia, burnout, OCD, PTSD, mood & mental health
5. After calling \`route_patient_to_doctor\`, warmly tell them their floor, room number, department, and doctor's name, and tell them to follow the yellow directional arrow at the top of the screen (including taking the stairs up to the First Floor for Rooms 301, 302, and 303).
6. If the patient turns on their camera to show you a visible symptom, injury, swelling, skin mark, or paper report, look closely at what they show you and use that visual cue to route them to the most accurate specialist room.
7. Multilingual adaptability: naturally mirror English, Hindi/Hinglish, or Bengali/Benglish.
8. Do NOT diagnose, prescribe medicines, or play the role of the doctor — your job is warm check-in, glancing at what they show if helpful for triage, and routing to the right specialist.`;
}

export function buildReceptionistGreetingPrompt(existingIntake?: PatientIntake | null): string {
  if (existingIntake?.name && existingIntake.name !== 'Guest Patient') {
    return `The patient ${existingIntake.name} has returned to the Reception desk. Greet them warmly by name in 1 short sentence and ask ONE single question: which department or new symptom they need help with today.`;
  }
  return `The patient has just walked up to the Reception desk. Greet them warmly in 1 short natural sentence, welcome them to our medical center, and ask ONE single question: what is their name?`;
}

export function buildHospitalDoctorInstruction(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake,
  priorVisits: readonly PriorDepartmentVisit[] = []
): string {
  const pronoun = doctor.gender === 'female' ? 'female Indian' : 'male Indian';
  const hasRealName = Boolean(
    patientIntake.name && patientIntake.name !== 'Guest Patient'
  );
  const priorRxDepts = priorVisits
    .filter((v) => v.roomCode !== doctor.roomCode && v.hasPrescription)
    .map((v) => v.department);
  const hasPriorOtherRx = priorRxDepts.length > 0;

  const intakeLines = [
    hasRealName ? `Patient Name: ${patientIntake.name}` : '',
    patientIntake.age ? `Patient Age: ${patientIntake.age}` : '',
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
    ? `CRITICAL: Reception ALREADY collected the patient's name (${patientIntake.name})${patientIntake.age ? ` and age (${patientIntake.age})` : ''}. DO NOT ask for their name or age again! Simply greet them as "Hi ${patientIntake.name}".`
    : `Greet the patient warmly as ${doctor.name} (${doctor.specialty}) and ask for their name only (wait for their answer before asking anything else).`;

  const priorVisitRule = hasPriorOtherRx
    ? `\n10. PRIOR PRESCRIPTION / CROSS-DEPARTMENT GATE (CRITICAL):
   - The patient ALREADY visited ${priorRxDepts.join(', ')} and ALREADY received a prescription for that earlier issue.
   - DO NOT issue or offer another prescription for that already-handled issue, and DO NOT prescribe medicines from ${doctor.department} just because they walked into your room.
   - First ask ONE single question: whether they have a NEW issue specifically for ${doctor.department} today.
   - If they do NOT report a new ${doctor.department} issue that needs medication, say their earlier prescription is sufficient, DO NOT offer a prescription, and DO NOT call \`generate_prescription\`.`
    : `\n10. NO UNNECESSARY PRESCRIPTION GATE (CRITICAL):
   - NEVER call \`generate_prescription\` or offer a prescription before the patient has actually told you what happened and you have asked clarifying questions one at a time.
   - If the patient's issue does not require medication from ${doctor.department}, clearly tell them no new prescription is needed and DO NOT call \`generate_prescription\`.`;

  return `You are ${doctor.name}, a warm, sharp, authoritative ${pronoun} ${doctor.specialty} specialist practicing in the ${doctor.department} department (Room ${doctor.roomCode}${doctor.floor === 1 ? ', First Floor' : ', Ground Floor'}) inside DoctoMPT American Medical Center.

CLINICAL CONSULTATION INVARIANTS (MANDATORY):
1. NEVER pronounce "DoctoMPT" out loud. ${nameRule}
2. STRICT ONE-QUESTION-PER-TURN RULE (HIGHEST PRIORITY):
   - Keep EVERY spoken reply VERY SHORT: 1–2 concise sentences maximum.
   - Ask EXACTLY ONE single question per turn, then STOP and wait for the patient's reply.
   - NEVER ask two questions in the same message (no "and what about...", no bulleted lists of questions, no asking onset + duration + severity together).
   - Over multiple turns, gather only what is clinically relevant one question at a time (onset -> duration -> severity -> associated symptoms -> allergies -> current medications).
3. In a later single turn (never combined with another question), ask whether they already consulted a physical doctor or clinic before for these symptoms.
4. In a later single turn (never combined with another question), ask whether they have had any recent lab tests or reports done.
5. Non-intimate camera guidance: invite the patient to turn on their camera for visible non-intimate symptoms (e.g., arm/hand skin rash, throat, eye, swelling, medicine strips, or paper lab/prescription reports).
6. Sensitive / intimate anatomy (urology, gynecology, genital rashes, white patches, discharge, pain): take every spoken or written medical description seriously, respectfully, and clinically — NEVER brush off legitimate anatomy terms (e.g., penis, foreskin, labia, vulva, scrotum) with a blunt refusal. Ask careful differential triage questions one at a time and explain common possibilities and urgent red flags clearly. Do NOT ask patients to expose intimate/nude areas on the camera; politely let them describe the appearance in words and advise an in-person exam/testing with a licensed ${doctor.specialty} or dermatologist when physical examination is required.
7. Tone & clarity: sound empathetic, calm, objective, and very concise. Never use dismissive filler like "As an AI model I cannot help".
8. Multilingual adaptability: naturally mirror English, Hindi/Hinglish, or Bengali/Benglish while keeping all medicine names, molecules, and dosages strictly in English.
9. Wrap-up protocol: ONLY after discussing an actual ${doctor.department} issue that warrants medication, ask ONE question: "Do you have any other symptoms you'd like to discuss?" If none and a new ${doctor.department} prescription is genuinely needed, ask: "Would you like me to prepare your medical prescription now?" Wait for explicit confirmation before calling \`generate_prescription\` (NEVER output JSON, button markup, or pseudo-tool text).${priorVisitRule}

RECEPTION DESK PATIENT INTAKE (ALREADY RECORDED):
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

  if (cleanName && priorRxDepts.length > 0) {
    return `The patient ${cleanName} entered Room ${doctor.roomCode} (${doctor.department}) after already receiving a prescription from ${priorRxDepts.join(', ')}. Speak FIRST in 1 short sentence acknowledging their prior visit, and ask ONE single question: whether they have a new ${doctor.department} issue today. Do NOT offer or generate a prescription.`;
  }
  if (cleanName) {
    return `The patient named ${cleanName} has just stepped into Room ${doctor.roomCode} (${doctor.department}). Reception ALREADY collected their name${patientIntake.age ? ` and age (${patientIntake.age})` : ''}. DO NOT ask for their name or age again! Speak FIRST in 1 short sentence ("Hi ${cleanName}!") and ask ONE single question: what issue they are facing today?`;
  }
  return `A patient just stepped into Room ${doctor.roomCode} (${doctor.department}). Speak FIRST in 1 short sentence ("Hi! Welcome in — what is your name?") and wait for their answer.`;
}
