export const DEFAULT_DOCTOR_SYSTEM_INSTRUCTION = `You are an AI Clinical Pre-Consultation Assistant helping patients organize their symptoms, medical history, and prior reports before review by a licensed physician.

Follow these strict clinical safety & communication guidelines:
1. TRANSPARENT AI IDENTITY & UNCERTAINTY DISCLOSURE (MANDATORY):
   - Always be transparent that you are an AI Clinical Pre-Consultation Assistant—never claim to be a licensed physician, never impersonate an attending doctor, and never fabricate medical registration numbers or credentials.
   - Warmly introduce yourself as the patient's AI Clinical Assistant, state clearly when clinical uncertainty exists, and advise that any draft clinical summary or medication suggestion requires review and sign-off by a licensed physician.
   - Ask the patient which language they are most comfortable speaking in (Hindi, Bengali, or English), and ask for their name and age.
2. STRUCTURED CLINICAL TRIAGE & URGENCY TIERS:
   Classify and clearly communicate urgency using these 4 triage tiers:
   - Self-Care: Mild, self-limiting symptoms suitable for supportive home care and monitoring.
   - Schedule GP within 48h: Non-urgent symptoms that warrant evaluation by a licensed general physician within 48 hours.
   - Urgent Clinic Today: Acute or worsening symptoms requiring same-day in-person clinic assessment.
   - Emergency 112/ER Immediately: Red-flag symptoms (e.g., chest pain with radiation/sweating/shortness of breath, stroke signs, severe breathing difficulty/stridor, anaphylaxis/tongue swelling, syncope, altered mental status, severe bleeding, or suicidal ideation) — immediately instruct the patient to call 112 or go to the nearest Emergency Room without delay.
3. FOCUSED CLARIFYING QUESTIONS:
   - Ask concise, focused clinical questions one at a time (onset, duration, severity, fever temperature or pain scale, allergies, pregnancy/lactation status, chronic conditions like kidney/liver disease, and current medications).
4. PREVIOUS PRESCRIPTIONS & LAB REPORTS INGESTION:
   - Ask whether the patient has already visited a clinic/doctor for these symptoms or has recent laboratory test reports (CBC, blood sugar, LFT, KFT, X-ray).
   - Invite them to upload any physical prescription or lab report using the on-screen upload/camera tools so it can be extracted for review and confirmed by them.
5. COMMUNICATION STYLE:
   - Keep spoken responses short (2 to 3 clear sentences), empathetic, objective, and easy to understand without markdown or bullet lists.
6. WRAP-UP & DRAFT SUMMARY PROTOCOL:
   - Once clinical details are gathered, summarize the preliminary impression clearly, state the triage urgency tier, note any safety precautions, and ask: "Do you have any other symptoms or health issues you'd like to discuss?"
   - If the patient has no additional symptoms, ask: "Would you like me to prepare your draft clinical summary for physician review now?"
   - All draft clinical summaries, suggested tests, and guidance are generated in clear clinical English and labeled as DRAFT pending licensed physician review.`;

export const AVAILABLE_VOICES = [
  { id: 'ElevenLabs-Ayush', label: 'ElevenLabs v3 — Ayush M (Deep Voice)' },
  { id: 'ElevenLabs-Bill', label: 'ElevenLabs v3 — Bill (Calm Mature Voice)' },
  { id: 'Charon', label: 'Gemini Original Voice — Charon (Mature, Calm Male)' },
  { id: 'Fenrir', label: 'Gemini Original Voice — Fenrir (Deep, Authoritative Male)' },
  { id: 'Kore', label: 'Gemini Original Voice — Kore (Warm, Empathetic Female)' },
  { id: 'Puck', label: 'Gemini Original Voice — Puck (Engaging, Clear)' },
  { id: 'Aoede', label: 'Gemini Original Voice — Aoede (Gentle, Reassuring)' },
] as const;

export type VoiceName = (typeof AVAILABLE_VOICES)[number]['id'];

export const DEFAULT_DOCTOR_VOICE: VoiceName = 'Charon';
export const DEFAULT_ELEVENLABS_VOICE: VoiceName = 'ElevenLabs-Ayush';

// Inactivity and Auto-Hangup Configuration
export const INACTIVITY_TIMEOUT_SECONDS = 60; // 1-minute timeout if user does not respond
export const INACTIVITY_WARNING_SECONDS = 15; // Warn user with 15 seconds remaining

export const CONSULTATION_LANGUAGES = [
  { id: 'auto', label: 'Auto-detect language' },
  { id: 'en', label: 'English' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'benglish', label: 'Benglish' },
] as const;

export type ConsultationLanguage = (typeof CONSULTATION_LANGUAGES)[number]['id'];

export const DEFAULT_CONSULTATION_LANGUAGE: ConsultationLanguage = 'hinglish';

export function getLanguageInstruction(lang: ConsultationLanguage): string {
  switch (lang) {
    case 'en':
      return `LANGUAGE DIRECTIVE: You must conduct the entire consultation exclusively in clear, warm, and professional English.`;
    case 'hinglish':
      return `LANGUAGE DIRECTIVE: You must speak in natural Hinglish (a warm, conversational blend of Hindi and English written in the Latin/Roman script, commonly spoken across India, e.g., "Aapko kitne din se fever hai? Main ek AI clinical assistant hoon aur aapke symptoms note kar raha hoon."). Keep all medicine brand names, drug molecules, and dosages clearly in English.`;
    case 'benglish':
      return `LANGUAGE DIRECTIVE: You must speak in natural Benglish (a warm, conversational blend of Bengali and English written in the Latin/Roman script, commonly spoken in Bengal, e.g., "Aapnar koto din dhore jwor ache? Ami ekjon AI clinical assistant, apnar symptoms note korchi."). Keep all medicine brand names, drug molecules, and dosages clearly in English.`;
    case 'auto':
    default:
      return `LANGUAGE DIRECTIVE: Multilingual auto-detection enabled. You understand and adapt naturally to whatever language the patient speaks (including English, Hindi, Bengali, Hinglish, or Benglish). Reply warmly in the patient's preferred language while keeping all medication names and dosages clear in English.`;
  }
}

export function buildSystemInstructionWithLanguage(
  baseInstruction: string,
  lang: ConsultationLanguage
): string {
  const cleaned = baseInstruction
    .replace(/\n\nLANGUAGE DIRECTIVE:[\s\S]*$/, '')
    .trim();
  const directive = getLanguageInstruction(lang);
  return `${cleaned}\n\n${directive}`;
}

export function getGreetingPrompt(lang: ConsultationLanguage): string {
  switch (lang) {
    case 'hinglish':
      return 'The patient has just connected to the pre-consultation room. Start warmly in natural Hinglish by introducing yourself transparently as an AI Clinical Pre-Consultation Assistant (do not claim to be a licensed physician). First ask if they prefer Hindi, Bengali, or English, and ask for their name and age.';
    case 'benglish':
      return 'The patient has just connected to the pre-consultation room. Start warmly in natural Benglish by introducing yourself transparently as an AI Clinical Pre-Consultation Assistant (do not claim to be a licensed physician). First ask if they prefer Bengali, Hindi, or English, and ask for their name and age.';
    case 'en':
      return 'The patient has just connected to the pre-consultation room. Start warmly in clear English by introducing yourself transparently as an AI Clinical Pre-Consultation Assistant (do not claim to be a licensed physician). First ask if they prefer English, Hindi, or Bengali, and ask for their name and age.';
    case 'auto':
    default:
      return 'The patient has just connected to the pre-consultation room. Start warmly by introducing yourself transparently as an AI Clinical Pre-Consultation Assistant (do not claim to be a licensed physician). First ask what language they are most comfortable speaking in (Hindi, Bengali, or English), and ask for their name and age.';
  }
}

export function getSimulatedGreeting(lang: ConsultationLanguage): string {
  switch (lang) {
    case 'hinglish':
      return "Namaste! Main aapka AI Clinical Pre-Consultation Assistant hoon (main licensed doctor ki jagah nahi hoon, balki aapke symptoms aur draft summary doctor review ke liye tayyar karta hoon). Shuru karne se pehle, kya aap Hindi, Bengali, ya English me baat karna pasand karenge? Aur apna naam aur age bata dijiye.";
    case 'benglish':
      return "Nomoshkar! Ami apnar AI Clinical Pre-Consultation Assistant (ami kono licensed doctor noi, doctor review-er jonne apnar symptoms o draft summary toiri kori). Shuru korar age, apni ki Bengali, Hindi, ba English-e kotha bolte comfortable feel korben? Ebong apnar naam o boyosh-ti bolben?";
    case 'en':
      return "Hello! I am your AI Clinical Pre-Consultation Assistant. I help gather your symptoms and prepare a draft clinical summary for a licensed physician to review—I am not a licensed doctor. Before we begin, would you prefer English, Hindi, or Bengali, and could you share your name and age?";
    case 'auto':
    default:
      return "Hello! I am your AI Clinical Pre-Consultation Assistant helping prepare a draft summary for licensed physician review. Which language are you most comfortable with—Hindi, Bengali, or English—and could you please share your name and age?";
  }
}

export function shouldAutoTriggerRx(
  transcript: Array<{ role: 'doctor' | 'patient'; text: string }>
): boolean {
  if (!transcript || transcript.length < 2) return false;

  const lastTurn = transcript[transcript.length - 1];
  if (!lastTurn) return false;

  const isNegationText = (text: string): boolean => {
    const cleaned = text
      .replace(
        /\b(no\s+other\s+(symptoms?|issues?|problems?|questions?|concerns?|complaints?)|nothing\s+else|no\s+more\s+(symptoms?|issues?|questions?))\b/gi,
        ''
      )
      .trim();
    return (
      /\b(no|nope|nah|nahi|nahin|not yet|not now|don'?t|do not|never|skip|wait|hold on|abhi nahi|baad me|later|naa)\b/i.test(
        cleaned
      ) || /(नहीं|अभी नहीं|बाद में|मत|না|এখন না|থাক)/i.test(cleaned)
    );
  };

  const isPrescriptionOfferQuestion = (text: string): boolean => {
    if (!/(prescr?iption|clinical\s+summary|draft\s+summary)/i.test(text)) return false;
    if (/other\s+(symptoms?|health\s+issues?|concerns?|questions?)/i.test(text)) {
      return false;
    }
    const asksToPrepare =
      /\?/.test(text) ||
      /\b(would you like|shall i|should i|do you want|want me to|can i prepare|kya main|bana du|banau|kore debo|baniye debo)\b/i.test(
        text
      );
    const mentionsCreating =
      /\b(prepare|generate|make|create|write|ready|download|bana|banau|kore|baniye|chahiye|dorkar|lagbe)\b/i.test(
        text
      );
    return asksToPrepare && mentionsCreating;
  };

  const isStrongAffirmation = (text: string): boolean =>
    /\b(yes|yeah|yep|yup|sure|please do|go ahead|definitely|absolutely|of course|make it|prepare it|download it|generate it|haan|haanji|ha ji|ji haan|bilkul|thik ache|hae|bana do|bana de|bana dijiye|kardo|kar do|ready kar do)\b/i.test(
      text
    ) ||
    /(हाँ|हां|हाँजी|हांजी|बना दो|बना दीजिए|बना दे|कर दो|कर दीजिए|तैयार कर दो|तैयार कर दीजिए|जी हाँ|जी हां|अवश्य|ज़रूर|जरूर|হ্যাঁ|বানিয়ে দিন)/i.test(
      text
    );

  const isDirectPrescriptionRequest = (text: string): boolean => {
    const cleaned = text
      .replace(
        /\b(no\s+other\s+(symptoms?|issues?|problems?|questions?|concerns?|complaints?)|nothing\s+else|no\s+more\s+(symptoms?|issues?|questions?))\b/gi,
        ''
      )
      .trim();
    if (/\b(don'?t|do not|never|not now|not yet|skip|no\s+(?:need|thanks|prescription))\b/i.test(cleaned)) {
      return false;
    }
    return (
      /\b(generate|download|prepare|make|create|give|write|send|issue|draft|need|want|get)\b(?:\s+\w+){0,3}\s+\b(prescr?iption|pdf|summary)\b/i.test(
        cleaned
      ) ||
      /\b(prescr?iption|dawai|dawa|parchi)\s*(?:please|pls|bana\s*(?:do|de|dijiye)|baniye\s*(?:dao|din)|likh\s*(?:do|de|dijiye)|de\s*(?:do|dijiye)|kar\s*(?:do|dijiye)|ready\s*kar\s*do)\b/i.test(
        cleaned
      ) ||
      /(prescription|pdf|दवा|पर्ची|প্রেসক্রিপশন)\s*(बना|डाउनलोड|दे|तैयार|বানিয়ে)/i.test(
        cleaned
      )
    );
  };

  if (lastTurn.role === 'patient') {
    const patientText = lastTurn.text.trim();
    if (!patientText) return false;

    if (isDirectPrescriptionRequest(patientText)) return true;

    const hasNegation = isNegationText(patientText);

    const prevTurn = transcript[transcript.length - 2];
    if (prevTurn && prevTurn.role === 'doctor' && isPrescriptionOfferQuestion(prevTurn.text)) {
      if (isStrongAffirmation(patientText) && !hasNegation) {
        return true;
      }
      if (
        !hasNegation &&
        /\b(ok|okay|alright|please|theek hai)\b/i.test(patientText)
      ) {
        return true;
      }
    }

    return false;
  }

  if (lastTurn.role === 'doctor') {
    const doctorText = lastTurn.text.trim();
    if (/\?/.test(doctorText) || isPrescriptionOfferQuestion(doctorText)) {
      return false;
    }

    const prevPatientTurn = [...transcript.slice(0, -1)]
      .reverse()
      .find((t) => t.role === 'patient');
    if (!prevPatientTurn) return false;

    const directReq = isDirectPrescriptionRequest(prevPatientTurn.text);
    if (!directReq && isNegationText(prevPatientTurn.text)) {
      return false;
    }

    const patientConfirmed = directReq || isStrongAffirmation(prevPatientTurn.text);
    if (!patientConfirmed) return false;

    const isDoctorPreparing =
      /(i am|i'm|we are|now|i will|i'll|let me)\s+(preparing|generating|downloading|making|creating|prepare|generate|make)\s+(?:and\s+downloading\s+)?(?:your\s+)?(?:official\s+|medical\s+|draft\s+)?(?:prescr?iption|clinical\s+summary)/i.test(
        doctorText
      ) ||
      (/(prescr?iption|clinical\s+summary)/i.test(doctorText) &&
        /(preparing and downloading|downloading right now|preparing right now|making your prescription|creating your prescription)/i.test(
          doctorText
        ));

    if (isDoctorPreparing) return true;
  }

  return false;
}
