import { HOSPITAL_DOCTORS, type HospitalDoctor, type RoomCode } from './doctors-config';

interface TriageRule {
  room: RoomCode;
  /** Whole-word patterns with the weight each one adds. */
  patterns: readonly (readonly [RegExp, number])[];
}

const GENERAL_ROOM: RoomCode = '101';
const PEDIATRIC_ROOM: RoomCode = '102';
const CHILD_AGE_LIMIT = 13;

/** Ordered by priority: on equal scores the earlier department wins. */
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
      // Often only describes the patient ("a woman with migraine"), so any real symptom outranks it.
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

const URGENT = /\bchest (pain|tightness|pressure)\b|\bpain in (my |the )?chest\b|\b(strokes?|seizures?|breathless(ness)?|short(ness)? of breath)\b/;

export function doctorByRoom(room: RoomCode): HospitalDoctor {
  return HOSPITAL_DOCTORS.find((doctor) => doctor.roomCode === room) ?? HOSPITAL_DOCTORS[0];
}

/** Matches free-text symptoms to a department; anything unrecognised goes to General Medicine. */
export function triage(symptoms: string, age: string): HospitalDoctor {
  const text = symptoms.toLowerCase();
  if (age.trim() !== '' && Number(age) < CHILD_AGE_LIMIT) return doctorByRoom(PEDIATRIC_ROOM);
  let best: { room: RoomCode; score: number } = { room: GENERAL_ROOM, score: 0 };
  for (const { room, patterns } of RULES) {
    const score = patterns.reduce((sum, [pattern, weight]) => sum + (pattern.test(text) ? weight : 0), 0);
    if (score > best.score) best = { room, score };
  }
  return doctorByRoom(best.room);
}

/** Symptoms that may need an ambulance rather than an appointment. */
export function mayBeEmergency(symptoms: string): boolean {
  return URGENT.test(symptoms.toLowerCase());
}
