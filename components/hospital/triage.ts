import type { TriageTier } from '@/lib/schemas/clinical-core';
import { HOSPITAL_DOCTORS, type HospitalDoctor, type RoomCode } from './doctors-config';

interface TriageRule {
  room: RoomCode;
  patterns: readonly (readonly [RegExp, number])[];
}

const GENERAL_ROOM: RoomCode = '101';
const PEDIATRIC_ROOM: RoomCode = '102';
const CHILD_AGE_LIMIT = 13;

const RULES: readonly TriageRule[] = [
  {
    room: PEDIATRIC_ROOM,
    patterns: [[/\b(child(ren)?|kids?|bab(y|ies)|toddlers?|infants?|newborns?|p(a)?ediatric(s|ian)?)\b/, 5]],
  },
  {
    room: '103',
    patterns: [
      [/\bpregnan(t|cy)\b/, 6],
      [/\b(periods?|pcos|pcod|menstrua(l|tion)|menopause|gyn\w*|pelvic)\b/, 3],
      [/\bwom[ae]n('?s)?\b/, 1],
    ],
  },
  {
    room: '201',
    patterns: [
      [/\bchest (pain|tightness|pressure|discomfort)\b|\bpain in (my |the )?chest\b/, 4],
      [/\b(heart|palpitations?|bp|blood pressure|hypertension|cardiac|cardiolog(y|ist))\b/, 3],
      [/\b(breathless(ness)?|short(ness)? of breath)\b/, 3],
    ],
  },
  {
    room: '202',
    patterns: [
      [/\b(bones?|fractur(e|es|ed)|joints?|knees?|shoulders?|sprain(s|ed)?|ortho(p(a)?edics?)?|spine|spinal|ligaments?)\b/, 3],
      [/\bback ?(pain|ache)s?\b|\b(pain|ache) in (my |the )?((lower|upper) )?back\b|\bback (hurts|is hurting)\b/, 3],
    ],
  },
  {
    room: '203',
    patterns: [
      [/\b(headaches?|migraines?|seizures?|dizz(y|iness)|numb(ness)?|tingling|nerves?|strokes?|memory|tremors?|neuro(logy|logist)?)\b/, 3],
    ],
  },
  {
    room: '301',
    patterns: [
      [/\b(nutrition(ist)?|diet(ician|itian)?|meal ?plan|weight (loss|gain)|obesity|vitamins?|protein|malnutrition|cholesterol|calories|keto|fasting)\b/, 4],
    ],
  },
  {
    room: '302',
    patterns: [
      [/\b(urolog(y|ist)|urin(e|ary|ating|ation)|uti|bladder|kidney ?stones?|prostate|penis|penile|foreskin|testic(le|ular)|scrotum|burning pee)\b/, 4],
    ],
  },
  {
    room: '303',
    patterns: [
      [/\b(psychiatr(y|ist|ic)|mental( health)?|anxiety|anxious|depress(ed|ion|ive)|panic( attack)?|stress(ed)?|insomnia|burnout|ocd|ptsd|bipolar|trauma|grief|mood|therap(y|ist)|counsel(l)?ing|overwhelmed|lonely|sleep disorder|hallucinat\w*)\b/, 4],
    ],
  },
];

const EMERGENCY_RE =
  /\bchest (pain|tightness|pressure)\b|\bpain in (my |the )?chest\b|\b(strokes?|seizures?|breathless(ness)?|short(ness)? of breath|anaphylaxis|tongue swelling|unconscious|suicid(e|al)|fainting|syncope)\b/;

const URGENT_TODAY_RE =
  /\b(high fever|103|104|fracture|blood in urine|severe pain|persistent vomiting|dehydration|dengue)\b/;

const SELF_CARE_RE =
  /\b(mild cold|runny nose|sneezing|diet|meal plan|vitamin|fitness)\b/;

export function doctorByRoom(room: RoomCode): HospitalDoctor {
  return HOSPITAL_DOCTORS.find((doctor) => doctor.roomCode === room) ?? HOSPITAL_DOCTORS[0];
}

export function triage(symptoms: string, age: string): HospitalDoctor {
  const text = symptoms.toLowerCase();
  if (age.trim() !== '' && Number.isFinite(Number(age)) && Number(age) < CHILD_AGE_LIMIT) {
    return doctorByRoom(PEDIATRIC_ROOM);
  }
  let best: { room: RoomCode; score: number } = { room: GENERAL_ROOM, score: 0 };
  for (const { room, patterns } of RULES) {
    const score = patterns.reduce((sum, [pattern, weight]) => sum + (pattern.test(text) ? weight : 0), 0);
    if (score > best.score) best = { room, score };
  }
  return doctorByRoom(best.room);
}

export function mayBeEmergency(symptoms: string): boolean {
  return EMERGENCY_RE.test(symptoms.toLowerCase());
}

export function triageUrgencyTier(symptoms: string): TriageTier {
  const text = symptoms.toLowerCase();
  if (EMERGENCY_RE.test(text)) return 'emergency_112_er';
  if (URGENT_TODAY_RE.test(text)) return 'urgent_clinic_today';
  if (SELF_CARE_RE.test(text)) return 'self_care';
  return 'schedule_gp_48h';
}
