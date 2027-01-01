import type { MedicationItem } from '@/types/consultation';

export type SpecialtyKey =
  | 'nutrition'
  | 'psychiatry'
  | 'orthopedics'
  | 'cardiology'
  | 'neurology'
  | 'urology'
  | 'gynecology'
  | 'pediatrics'
  | 'general';

export interface SpecialtyProfile {
  key: SpecialtyKey;
  label: string;
  /** Prompt rules sent directly to gemini-3.5-flash-lite. */
  promptRules: string;
  /** Lowercase regexes of drugs that MUST NEVER be issued by this specialty. */
  forbiddenPatterns: readonly RegExp[];
  /** Fallback plan when Gemini Flash Lite is temporarily unavailable (main branch). */
  fallbackChiefComplaint: string;
  fallbackAssessment: string;
  fallbackMedications: readonly MedicationItem[];
  fallbackTests: readonly string[];
  fallbackAdvice: readonly string[];
  fallbackFollowUp: string;
}

const NUTRITION_FORBIDDEN = [
  /\bdolo\b/i,
  /\bparacetamol\b/i,
  /\bacetaminophen\b/i,
  /\bcombiflam\b/i,
  /\bibuprofen\b/i,
  /\bdiclofenac\b/i,
  /\bnaproxen\b/i,
  /\bpan\s*40\b/i,
  /\bpantoprazole\b/i,
  /\bomeprazole\b/i,
  /\brabeprazole\b/i,
  /\bazithromycin\b/i,
  /\bazithral\b/i,
  /\bamoxicillin\b/i,
  /\baugmentin\b/i,
  /\bcephalexin\b/i,
  /\bciprofloxacin\b/i,
  /\bprednisolone\b/i,
  /\ballegra\b/i,
  /\bzyrtec\b/i,
  /\bcetirizine\b/i,
];

const PSYCHIATRY_FORBIDDEN = [
  /\bdolo\b/i,
  /\bparacetamol\b/i,
  /\bcombiflam\b/i,
  /\bibuprofen\b/i,
  /\bdiclofenac\b/i,
  /\bpan\s*40\b/i,
  /\bpantoprazole\b/i,
  /\bomeprazole\b/i,
  /\belectral\b/i,
  /\bors\b/i,
  /\bazithromycin\b/i,
  /\bazithral\b/i,
  /\bamoxicillin\b/i,
  /\baugmentin\b/i,
  /\ballegra\b/i,
  /\bzyrtec\b/i,
  /\bcetirizine\b/i,
];

const PROFILES: Record<SpecialtyKey, SpecialtyProfile> = {
  nutrition: {
    key: 'nutrition',
    label: 'Nutrition',
    promptRules:
      'SPECIALTY = NUTRITION / DIETETICS: Do NOT prescribe fever/pain/acidity/antibiotic drugs (NO Dolo 650, NO Paracetamol, NO Combiflam, NO Ibuprofen, NO Pan 40, NO antibiotics). Put the personalized FOOD & DIET PLAN directly in the medications/regimen items (e.g., High-Protein Breakfast, Fiber & Leafy Greens, Hydration Target, Vitamin D3 / B12 only if deficiency discussed). Always keep advice focused on whole foods, meal timing, portion balance, and nutrition labs.',
    forbiddenPatterns: NUTRITION_FORBIDDEN,
    fallbackChiefComplaint: 'Dietary guidance and nutritional wellness consultation',
    fallbackAssessment:
      'Nutritionist pre-consultation summary focused on balanced macronutrients, micronutrients, meal timing, and hydration. No fever or pain medications are indicated.',
    fallbackMedications: [
      {
        brandName: 'Whole-Food Protein & Fiber Plan',
        genericName: 'Eggs / Dal / Paneer / Legumes + Seasonal Vegetables',
        name: 'Whole-Food Protein & Fiber Plan',
        dosage: '25–30g protein & 10g fiber per main meal',
        frequency: '2 to 3 main meals daily',
        timing: 'Breakfast, Lunch, and Dinner',
        duration: '30 days',
        reason: 'Supports lean muscle, steady energy, and satiety',
        instructions: 'Include one protein source and two servings of vegetables at each main meal. Minimize ultra-processed snacks.',
      },
      {
        brandName: 'Complex Carbs & Healthy Fats',
        genericName: 'Oats / Millets / Brown Rice + Nuts & Seeds',
        name: 'Complex Carbs & Healthy Fats',
        dosage: '1 fist-sized carb portion + 1 tbsp nuts/seeds',
        frequency: 'Daily',
        timing: 'With main meals & mid-day snack',
        duration: '30 days',
        reason: 'Stabilizes blood glucose and supports heart & brain health',
        instructions: 'Prefer whole grains over refined flour and sugary drinks.',
      },
      {
        brandName: 'Daily Hydration Plan',
        genericName: 'Plain Water / Coconut Water / Buttermilk',
        name: 'Daily Hydration Plan',
        dosage: '2.5 to 3 litres per day',
        frequency: 'Throughout the day',
        timing: 'Between meals',
        duration: 'Ongoing',
        reason: 'Maintains electrolyte balance, digestion, and energy',
        instructions: 'Sip steadily across the day; adjust upward in hot weather or after exercise.',
      },
    ],
    fallbackTests: [
      'Complete Blood Count (CBC)',
      'Vitamin D (25-OH) and Vitamin B12 levels',
      'Fasting Blood Sugar & HbA1c',
      'Lipid Profile',
    ],
    fallbackAdvice: [
      'Prioritize whole, minimally processed foods with protein at every meal.',
      'Maintain regular meal timings and avoid heavy late-night dinners.',
      'Limit refined sugar, fried foods, and sweetened beverages.',
    ],
    fallbackFollowUp: 'Follow up with your licensed dietitian/physician in 3 to 4 weeks with lab results.',
  },
  psychiatry: {
    key: 'psychiatry',
    label: 'Psychiatry',
    promptRules:
      'SPECIALTY = PSYCHIATRY / MENTAL HEALTH: Do NOT prescribe fever, pain, acidity, or ORS drugs (NO Dolo 650, NO Paracetamol, NO Combiflam, NO Ibuprofen, NO Pan 40, NO Electral ORS, NO antibiotics). Do NOT prescribe controlled sedatives, benzodiazepines, or psychiatric drugs unless explicitly discussed for licensed psychiatrist review. Focus the plan on evidence-based non-pharmacological interventions (sleep hygiene, CBT/stress reduction, journaling, mindfulness, social support) and advise in-person evaluation with a licensed psychiatrist.',
    forbiddenPatterns: PSYCHIATRY_FORBIDDEN,
    fallbackChiefComplaint: 'Mental health, stress, and emotional well-being consultation',
    fallbackAssessment:
      'Psychiatry pre-consultation summary. Focuses on structured sleep hygiene, stress regulation, and psychotherapy evaluation. No general pain/fever medications are indicated.',
    fallbackMedications: [
      {
        brandName: 'Structured Sleep Hygiene Protocol',
        genericName: 'Non-Pharmacological Sleep Regulation',
        name: 'Structured Sleep Hygiene Protocol',
        dosage: '7–8 hours consistent schedule',
        frequency: 'Nightly',
        timing: 'Fixed bedtime & wake time (screens off 60 min prior)',
        duration: '4 weeks',
        reason: 'Improves mood stability, focus, and stress recovery',
        instructions: 'Avoid caffeine after 2 PM and keep the bedroom cool, dark, and quiet.',
      },
      {
        brandName: 'Guided Breathing & Grounding (CBT)',
        genericName: '4-7-8 / Box Breathing & Mindfulness Exercise',
        name: 'Guided Breathing & Grounding (CBT)',
        dosage: '10 minutes per session',
        frequency: '2 times daily',
        timing: 'Morning and before sleep (or during anxious moments)',
        duration: '4 weeks',
        reason: 'Reduces autonomic stress arousal and racing thoughts',
        instructions: 'Pair with brief thought journaling to track mood triggers before your psychiatrist visit.',
      },
    ],
    fallbackTests: [
      'TSH (Thyroid Function) to rule out organic contributors to mood/fatigue',
      'Vitamin B12 and Vitamin D (25-OH)',
      'Licensed Psychiatrist Clinical Evaluation (PHQ-9 / GAD-7 screening)',
    ],
    fallbackAdvice: [
      'Schedule an in-person review with a licensed psychiatrist or clinical psychologist for formal diagnosis and any medication decisions.',
      'Maintain regular daylight exposure, light daily movement, and social connection.',
      'If experiencing thoughts of self-harm or crisis, contact Tele-MANAS (14416) or call 112 immediately.',
    ],
    fallbackFollowUp: 'Follow up with a licensed psychiatrist within 1 to 2 weeks (sooner if distress worsens).',
  },
  orthopedics: {
    key: 'orthopedics',
    label: 'Orthopedics',
    promptRules:
      'SPECIALTY = ORTHOPEDICS / MUSCULOSKELETAL: Focus strictly on joint/bone/muscle care (rest, ice/heat, elevation, physiotherapy/gentle mobility, topical or oral analgesics only if explicitly indicated and safe). Do NOT prescribe unrelated psychiatric drugs or random antibiotics.',
    forbiddenPatterns: [],
    fallbackChiefComplaint: 'Musculoskeletal / joint pain assessment',
    fallbackAssessment:
      'Orthopedic pre-consultation summary recommending rest, local thermal therapy, and physical examination/imaging to confirm source of discomfort.',
    fallbackMedications: [
      {
        brandName: 'Topical Diclofenac Gel (if no NSAID allergy)',
        genericName: 'Diclofenac Diethylamine 1.16% w/w',
        name: 'Topical Diclofenac Gel',
        dosage: 'Thin layer locally',
        frequency: '2 to 3 times daily',
        timing: 'Apply gently to intact painful area',
        duration: '5 to 7 days',
        reason: 'Targeted local anti-inflammatory relief with lower systemic risk',
        instructions: 'Do not apply to broken skin; confirm safety with a licensed physician before use.',
      },
    ],
    fallbackTests: [
      'Targeted X-Ray of the affected joint/bone (if injury or persistent pain)',
      'In-person Orthopedic physical examination',
    ],
    fallbackAdvice: [
      'Rest the affected area and avoid heavy lifting or aggravating movements.',
      'Apply ice pack wrapped in cloth for 15 minutes for acute swelling, or warm compress for stiffness.',
      'Seek urgent care for severe deformity, numbness, inability to bear weight, or fever.',
    ],
    fallbackFollowUp: 'Review with an orthopedic specialist in 5 to 7 days or sooner if swelling worsens.',
  },
  cardiology: {
    key: 'cardiology',
    label: 'Cardiology',
    promptRules:
      'SPECIALTY = CARDIOLOGY: Focus strictly on cardiovascular assessment, vitals/BP tracking, ECG/Echo/lipid screening, and heart-safe guidance. Avoid NSAIDs (like Combiflam/Ibuprofen) unless cleared by a physician.',
    forbiddenPatterns: [/\bcombiflam\b/i, /\bibuprofen\b/i, /\bdiclofenac\b/i],
    fallbackChiefComplaint: 'Cardiovascular pre-consultation assessment',
    fallbackAssessment: 'Cardiology pre-consultation summary emphasizing vitals, ECG, and physician review.',
    fallbackMedications: [],
    fallbackTests: ['12-lead ECG', 'Blood Pressure & Heart Rate Monitoring', 'Lipid Profile & Fasting Glucose'],
    fallbackAdvice: [
      'For chest pain, radiating pain, sweating, or shortness of breath, call 112 / go to ER immediately.',
      'Limit excess sodium and track resting blood pressure twice daily.',
    ],
    fallbackFollowUp: 'In-person cardiologist evaluation within 24 to 48 hours (immediately for red flags).',
  },
  neurology: {
    key: 'neurology',
    label: 'Neurology',
    promptRules:
      'SPECIALTY = NEUROLOGY: Focus strictly on neurological history, headache/dizziness/nerve symptoms, hydration/sleep, and targeted neurology screening/imaging. Do NOT add unrelated gastro/antibiotic drugs.',
    forbiddenPatterns: [/\bazithromycin\b/i, /\bamoxicillin\b/i, /\baugmentin\b/i],
    fallbackChiefComplaint: 'Neurological symptom evaluation',
    fallbackAssessment: 'Neurology pre-consultation summary recommending trigger tracking and clinical neurological exam.',
    fallbackMedications: [],
    fallbackTests: ['Blood Pressure Check', 'Complete Blood Count (CBC)', 'In-person Neurological Exam'],
    fallbackAdvice: [
      'Track headache/dizziness frequency, sleep duration, and hydration in a symptom diary.',
      'Seek emergency care (112) immediately for sudden severe headache, weakness, slurred speech, or vision loss.',
    ],
    fallbackFollowUp: 'Follow up with a licensed neurologist within 1 week or urgently if symptoms escalate.',
  },
  urology: {
    key: 'urology',
    label: 'Urology',
    promptRules:
      'SPECIALTY = UROLOGY: Focus strictly on urinary tract / kidney / bladder / male reproductive symptoms, hydration, urine microscopy/culture, and urologist exam. Do NOT prescribe unrelated psychiatric drugs or arbitrary painkiller cocktails.',
    forbiddenPatterns: [],
    fallbackChiefComplaint: 'Urology pre-consultation assessment',
    fallbackAssessment: 'Urology pre-consultation summary recommending urine evaluation and in-person specialist review.',
    fallbackMedications: [],
    fallbackTests: ['Urine Routine & Microscopy (R/M)', 'Urine Culture & Sensitivity (if burning/UTI)', 'Renal/KUB Ultrasound (if indicated)'],
    fallbackAdvice: [
      'Maintain steady water intake unless fluid-restricted by a physician.',
      'Seek urgent care for high fever with chills, severe flank pain, inability to pass urine, or visible blood.',
    ],
    fallbackFollowUp: 'Consult a licensed urologist in person with urine report results.',
  },
  gynecology: {
    key: 'gynecology',
    label: 'Gynecology',
    promptRules:
      'SPECIALTY = GYNECOLOGY: Focus strictly on women’s reproductive/pelvic/hormonal/obstetric health, cycle history, and OB-GYN diagnostics. Always account for pregnancy/lactation status before suggesting any medication.',
    forbiddenPatterns: [],
    fallbackChiefComplaint: 'Gynecology pre-consultation assessment',
    fallbackAssessment: 'Gynecology pre-consultation summary recommending targeted labs/ultrasound and in-person exam.',
    fallbackMedications: [],
    fallbackTests: ['Pelvic Ultrasound (if indicated)', 'CBC & Serum Ferritin', 'Thyroid Profile (TSH)'],
    fallbackAdvice: [
      'Seek urgent care for severe pelvic pain, heavy bleeding, fainting, or pregnancy-related red flags.',
      'Avoid self-medicating with unprescribed hormonal or antifungal medicines.',
    ],
    fallbackFollowUp: 'Follow up in person with a licensed gynecologist within 1 week.',
  },
  pediatrics: {
    key: 'pediatrics',
    label: 'Pediatrics',
    promptRules:
      'SPECIALTY = PEDIATRICS: ALWAYS use age- and weight-appropriate pediatric safety guidance. NEVER list adult-strength drugs (like Dolo 650 or Combiflam or Pan 40) without confirming exact child age/weight.',
    forbiddenPatterns: [/\bdolo\s*650\b/i, /\bpan\s*40\b/i],
    fallbackChiefComplaint: 'Pediatric pre-consultation assessment',
    fallbackAssessment: 'Pediatric pre-consultation summary prioritizing hydration, monitoring, and pediatrician review.',
    fallbackMedications: [],
    fallbackTests: ['Pediatric In-Person Physical Exam', 'Temperature & Hydration Monitoring'],
    fallbackAdvice: [
      'Do NOT give adult-strength tablets to children; confirm all dosing by body weight with a pediatrician.',
      'Seek urgent care for poor feeding, lethargy, fast breathing, persistent high fever, or decreased wet diapers.',
    ],
    fallbackFollowUp: 'Consult a licensed pediatrician promptly within 24 hours.',
  },
  general: {
    key: 'general',
    label: 'General Medicine',
    promptRules:
      'SPECIALTY = GENERAL MEDICINE: Only suggest medications directly matching the SPECIFIC symptoms the patient actually reported in the transcript. NEVER invent a default fever/pain/acidity bundle (Dolo 650 / Combiflam / Pan 40 / Electral ORS) unless fever, body ache, or acidity were explicitly discussed.',
    forbiddenPatterns: [],
    fallbackChiefComplaint: 'General medical consultation summary',
    fallbackAssessment: 'General physician pre-consultation summary based on patient-reported symptoms.',
    fallbackMedications: [],
    fallbackTests: ['Routine Clinical Vitals Check (BP, Pulse, Temp, SpO2)'],
    fallbackAdvice: [
      'Rest, stay hydrated, and review this summary with a licensed physician before starting any new medication.',
    ],
    fallbackFollowUp: 'Consult a licensed physician if symptoms persist beyond 48 hours or worsen.',
  },
};

export function resolveSpecialtyProfile(
  clinicName?: string,
  doctorName?: string,
  department?: string,
): SpecialtyProfile {
  const text = `${department || ''} ${clinicName || ''} ${doctorName || ''}`.toLowerCase();
  if (/nutrit|diet|siddharth/.test(text)) return PROFILES.nutrition;
  if (/psych|mental|riya\s*sen|aarav\s*sen/.test(text)) return PROFILES.psychiatry;
  if (/ortho|bone|joint|vikram\s*rao/.test(text)) return PROFILES.orthopedics;
  if (/cardio|heart|arjun\s*mehta/.test(text)) return PROFILES.cardiology;
  if (/neuro|brain|meera\s*deshmukh/.test(text)) return PROFILES.neurology;
  if (/urol|kidney|bladder|nandini/.test(text)) return PROFILES.urology;
  if (/gyn|ob-?gyn|kavita\s*iyer/.test(text)) return PROFILES.gynecology;
  if (/pediat|child|ananya\s*nair/.test(text)) return PROFILES.pediatrics;
  return PROFILES.general;
}

export function filterMedicationsBySpecialty(
  meds: readonly MedicationItem[],
  profile: SpecialtyProfile,
): MedicationItem[] {
  if (profile.forbiddenPatterns.length === 0) return [...meds];
  return meds.filter((med) => {
    const label = `${med.brandName || ''} ${med.genericName || ''} ${med.name || ''}`;
    return !profile.forbiddenPatterns.some((re) => re.test(label));
  });
}
