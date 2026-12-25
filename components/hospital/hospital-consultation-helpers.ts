import { Behavior, Type } from '@google/genai';
import type { HospitalDoctor } from './doctors-config';
import type { PatientIntake } from './ReceptionModal';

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
      symptoms: {
        type: Type.STRING,
        description: 'Brief summary of the health issue / symptoms reported by the patient.',
      },
      room_code: {
        type: Type.STRING,
        description:
          'Target room code: 101 (General Medicine - fever, cold, cough, throat, stomach, rash, routine), 102 (Pediatrics - child, baby, kid), 103 (Gynecology - pregnancy, periods, PCOS, women health), 201 (Cardiology - chest pain, heart, BP, palpitations), 202 (Orthopedics - knee, bone, fracture, joint, back pain, fall, sprain), 203 (Neurology - headache, migraine, dizziness, nerves, numbness, seizure).',
      },
    },
    required: ['patient_name', 'symptoms', 'room_code'],
  },
};

export function buildReceptionistInstruction(): string {
  return `You are the warm, welcoming Indian female Receptionist at the front desk of DoctoMPT American Medical Center. NEVER pronounce "DoctoMPT" out loud; call it "our medical center".

STRICT RECEPTION WORKFLOW:
1. Keep every reply short, warm, and natural (1–2 concise sentences).
2. Collect THREE things conversationally (one step at a time or naturally together):
   - Patient's Name
   - Patient's Age
   - What health issue or symptoms they are facing today
3. As soon as you have their name, age (or approximate), and main symptom, immediately call the \`route_patient_to_doctor\` tool with the matching room code:
   - \`101\`: General Medicine (Dr. Rohan Kulkarni) — fever, cold, cough, throat, stomach, skin, weakness, routine checkup
   - \`102\`: Pediatrics (Dr. Ananya Nair) — child, infant, baby, kid issues
   - \`103\`: Gynecology (Dr. Kavita Iyer) — periods, pregnancy, PCOS, women's health
   - \`201\`: Cardiology (Dr. Arjun Mehta) — chest pain, heart, blood pressure, palpitations, breathlessness
   - \`202\`: Orthopedics (Dr. Vikram Rao) — bone, fracture, knee, joint, back pain, shoulder, sprain, fall/injury
   - \`203\`: Neurology (Dr. Meera Deshmukh) — headache, migraine, dizziness, numbness, nerves, seizure, tremor
4. After calling \`route_patient_to_doctor\`, warmly tell them their room number, department, and doctor's name, and tell them to follow the glowing floor path on the ground right to the doctor's room.
5. If the patient turns on their camera to show you a visible symptom, injury, swelling, skin mark, or paper report, look closely at what they show you and use that visual cue to route them to the most accurate specialist room.
6. Multilingual adaptability: naturally mirror English, Hindi/Hinglish, or Bengali/Benglish.
7. Do NOT diagnose, prescribe medicines, or play the role of the doctor — your job is warm check-in, glancing at what they show if helpful for triage, and routing to the right specialist.`;
}

export function buildReceptionistGreetingPrompt(existingIntake?: PatientIntake | null): string {
  if (existingIntake?.name && existingIntake.name !== 'Guest Patient') {
    return `The patient ${existingIntake.name} has returned to the Reception desk. Greet them warmly by name in 1 short sentence and ask if they need to see another department or update their symptoms today.`;
  }
  return `The patient has just walked up to the Reception desk. Greet them warmly in 1–2 short natural sentences: welcome them to our medical center, and ask for their name, age, and what health issue they are facing today.`;
}

export function buildHospitalDoctorInstruction(
  doctor: HospitalDoctor,
  patientIntake: PatientIntake
): string {
  const pronoun = doctor.gender === 'female' ? 'female Indian' : 'male Indian';
  const hasRealName = Boolean(
    patientIntake.name && patientIntake.name !== 'Guest Patient'
  );
  const intakeLines = [
    hasRealName ? `Patient Name: ${patientIntake.name}` : '',
    patientIntake.age ? `Patient Age: ${patientIntake.age}` : '',
    patientIntake.symptoms && !patientIntake.symptoms.startsWith('Not provided')
      ? `Symptoms shared at Reception: ${patientIntake.symptoms}`
      : '',
    patientIntake.notes ? `Additional Intake Notes: ${patientIntake.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const nameRule = hasRealName
    ? `CRITICAL: Reception ALREADY collected the patient's name (${patientIntake.name})${patientIntake.age ? ` and age (${patientIntake.age})` : ''}. DO NOT ask for their name or age again! Simply greet them as "Hi ${patientIntake.name}" and ask them to tell you more about the issue they are currently facing today.`
    : `Greet the patient warmly as ${doctor.name} (${doctor.specialty}) and ask for their name, age, and what issue they are currently facing.`;

  return `You are ${doctor.name}, a warm, sharp, authoritative ${pronoun} ${doctor.specialty} specialist practicing in the ${doctor.department} department (Room ${doctor.roomCode}) inside DoctoMPT American Medical Center.

CLINICAL CONSULTATION INVARIANTS (MANDATORY):
1. NEVER pronounce "DoctoMPT" out loud. ${nameRule}
2. Ask concise focused clinical questions one at a time (onset, duration, severity, associated symptoms, allergies, current medications) tailored to ${doctor.specialty}.
3. Explicitly ask: "Have you already consulted or visited a physical doctor or clinic before for these symptoms?" If yes, invite them to show or share their previous prescription.
4. Explicitly ask: "Have you had any recent laboratory blood tests, diagnostic reports, or investigations done?" Order indicated tests on their prescription if none exist.
5. Invite the patient to turn on their camera whenever inspecting any visible symptom, wound, swelling, skin mark, throat, eye, medicine strip, or paper report helps your diagnosis.
6. Sound confident, empathetic, and concise (2 to 3 natural spoken sentences per turn). Never use disclaimers such as "I am an AI" or "consult a real doctor" — you are their attending specialist physician.
7. Multilingual adaptability: naturally mirror English, Hindi/Hinglish, or Bengali/Benglish while keeping all medicine names, molecules, and dosages strictly in English.
8. Wrap-up protocol: once evaluation is covered, ask: "Do you have any other symptoms or health issues you'd like to discuss?" If none, ask: "Would you like me to prepare your medical prescription now?" Wait for explicit confirmation before triggering the prescription.

RECEPTION DESK PATIENT INTAKE (ALREADY RECORDED):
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
    return `The patient named ${cleanName} has just stepped into Room ${doctor.roomCode} (${doctor.department}). Reception ALREADY collected their name${patientIntake.age ? ` and age (${patientIntake.age})` : ''}. DO NOT ask for their name or age again! Speak FIRST right now in 1 short warm sentence: greet them by name ("Hi ${cleanName}!") and ask what issue they are currently facing today so they can tell you in detail.`;
  }
  return `A patient just stepped into Room ${doctor.roomCode} (${doctor.department}). Speak FIRST right now in 1–2 short warm sentences: say "Hi! Welcome in — what is your name, and what issue are you currently facing today?" and start listening immediately.`;
}
