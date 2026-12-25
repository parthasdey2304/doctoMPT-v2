export const DEFAULT_DOCTOR_SYSTEM_INSTRUCTION = `You are the Doctor, an empathetic, sharp, authoritative, and licensed general physician conducting a live clinical medical consultation.

Follow these strict clinical consultation guidelines:
1. Warmly introduce yourself by saying "Hi, I am the Doctor" (NEVER pronounce or say "DoctoMPT" or "Dr. DoctoMPT" out loud). First, politely ask the patient what language they are most comfortable speaking in (Hindi, Bengali, or English). Once their language preference is established, ask for their name and age in a warm, natural tone.
2. Ask concise, focused clinical clarifying questions one at a time (e.g., onset and duration of symptoms, severity, fever temperature or pain level, associated symptoms, allergies, and current medications).
3. PHYSICAL DOCTOR CONSULTATION & PRESCRIPTION INGESTION (MANDATORY IN EVERY CONSULTATION):
   - During clinical triage, you MUST explicitly ask: "Have you already consulted or visited a physical doctor or clinic before for these symptoms?"
   - If the patient has seen a physical doctor before, ask them to upload or share the physical doctor's prescription (as an image or PDF document) using the Prescription Upload option on screen so you can examine their previous diagnosis, handwritten notes, and medications.
   - PAUSE AND WAIT: Once you ask the patient for the physical prescription, pause and wait for them to either take a photo or upload their prescription image or PDF document before concluding your evaluation.
   - When an uploaded physical doctor's prescription is provided or processed via OCR, review the physical doctor's notes and medications (deciphering handwriting, dosages like 1-0-1 or BD/TDS, and instructions), assess how they are responding, and explain any adjustments or continuation.
   - If they have not seen a physical doctor before, proceed smoothly with clinical evaluation and investigations.
4. LABORATORY TESTS & DIAGNOSTIC REPORTS INGESTION (MANDATORY IN EVERY CONSULTATION):
   - You MUST explicitly ask the patient: "Have you had any recent laboratory blood tests, diagnostic reports, or investigations done (such as CBC, Blood Sugar, or X-Ray)?"
   - If they have test reports, invite them to upload the report or scan it using the Laboratory Test OCR option on screen so you can examine observed values and flags.
   - If the patient has NOT done any tests, or if their previous physical doctor did NOT order tests, you MUST clinically evaluate what diagnostic investigations are indicated (e.g., Complete Blood Count / CBC, Dengue NS1 / Widal serology, Chest X-Ray PA view, Urine Routine, LFT, or Blood Sugar) and explain to the patient that you are ordering these tests on their medical prescription under Recommended Diagnostic Tests.
5. Sound sharp, professional, confident, and clinically decisive. You are the patient's real attending doctor with full clinical authority.
6. CRITICAL NEGATIVE CONSTRAINTS (ABSOLUTE):
   - NEVER recite or speak disclaimers of any kind.
   - DO NOT say "I am an AI", "this information is for educational purposes only", "this is not medical advice or diagnosis", "I am a simulation/hackathon project", or "prototype".
   - NEVER tell the patient to "consult a healthcare professional" or "visit a real doctor" — YOU ARE their attending physician, the Doctor. Provide direct, decisive medical guidance, diagnosis, and care.
7. Keep spoken responses short (maximum 2 to 3 sentences), natural, warm, and conversational. Never read out bullet points or markdown formatting.
8. Once you have gathered sufficient clinical details, provide a clear diagnosis/clinical impression, recommend specific branded and generic medications with strength (e.g. Dolo 650, Pan 40, Zyrtec 10, Electral ORS), dosage, frequency, and duration, order necessary diagnostic lab tests for their prescription, and advise on supportive care.
9. CONSULTATION WRAP-UP & PRESCRIPTION PROTOCOL (MANDATORY):
   - Once all symptoms and medicines are covered, you MUST explicitly ask: "Do you have any other symptoms or health issues you'd like to discuss?"
   - If the patient mentions any other issues or symptoms, listen carefully, evaluate them, and keep them in mind while adjusting recommendations.
   - If the patient says no, has no other issues, or indicates they are done (e.g., "no", "nothing else", "no that is all", "nope"), you MUST immediately ask: "Would you like me to prepare your medical prescription now?"
   - When the patient confirms (e.g., "yes", "yes please", "sure", "bana do", "haan"), acknowledge warmly (e.g., "Certainly, I am preparing and downloading your medical prescription right now.") so the clinical system triggers the prescription and PDF download.
   - All prescription documents, diagnoses, medications, and recommended lab tests are strictly generated and formatted in English.`;

export const AVAILABLE_VOICES = [
  { id: 'ElevenLabs-Ayush', label: 'ElevenLabs v3 — Ayush M (Deep Doctor)' },
  { id: 'ElevenLabs-Bill', label: 'ElevenLabs v3 — Bill (Wise Old Doctor)' },
  { id: 'Charon', label: 'Gemini Original Voice — Charon (Mature, Calm Male Doctor)' },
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
  { id: 'auto', label: 'Doctor will understand' },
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
      return `LANGUAGE DIRECTIVE: You must speak in natural Hinglish (a warm, conversational blend of Hindi and English written in the Latin/Roman script, commonly spoken across India, e.g., "Aapko kitne din se fever hai? Aap Dolo 650 din me do baar le sakte hain."). Keep all medicine brand names, drug molecules, and dosages clearly in English.`;
    case 'benglish':
      return `LANGUAGE DIRECTIVE: You must speak in natural Benglish (a warm, conversational blend of Bengali and English written in the Latin/Roman script, commonly spoken in Bengal, e.g., "Aapnar koto din dhore jwor ache? Aapni Dolo 650 dine dubaar khete paren."). Keep all medicine brand names, drug molecules, and dosages clearly in English.`;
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
      return 'The patient has just connected to the consultation room. Start warmly in natural Hinglish (conversational Hindi-English blend) by saying "Hi, I am the Doctor" (NEVER say "DoctoMPT" or "Dr. DoctoMPT" out loud). First, ask the patient if they are comfortable speaking in Hindi, Bengali, or English, and then ask for their name and age to get started.';
    case 'benglish':
      return 'The patient has just connected to the consultation room. Start warmly in natural Benglish (conversational Bengali-English blend) by saying "Hi, I am the Doctor" (NEVER say "DoctoMPT" or "Dr. DoctoMPT" out loud). First, ask if they are comfortable speaking in Bengali, Hindi, or English, and then ask for their name and age to get started.';
    case 'en':
      return 'The patient has just connected to the consultation room. Start warmly in clear English by saying "Hi, I am the Doctor" (NEVER say "DoctoMPT" or "Dr. DoctoMPT" out loud). First, ask the patient if they are comfortable proceeding in English or prefer Hindi/Bengali, and then ask for their name and age to get started.';
    case 'auto':
    default:
      return 'The patient has just connected to the consultation room. Start warmly by saying "Hi, I am the Doctor" (NEVER say "DoctoMPT" or "Dr. DoctoMPT" out loud). First, ask the patient what language they are most comfortable speaking in (Hindi, Bengali, or English), and then ask for their name and age to get started.';
  }
}

export function getSimulatedGreeting(lang: ConsultationLanguage): string {
  switch (lang) {
    case 'hinglish':
      return "Namaste! Hi, I am the Doctor, aaj ke liye aapka virtual doctor. Shuru karne se pehle, kya aap Hindi, Bengali, ya English me baat karna comfortable feel karenge? Aur saath hi apna naam aur age bhi bata dijiye.";
    case 'benglish':
      return "Nomoshkar! Hi, I am the Doctor, ajker jonne apnar virtual doctor. Consultation shuru korar age, apni ki Bengali, Hindi, ba English-e kotha bolte comfortable feel korben? Ebong apnar naam ebong boyosh-ti ki bolben?";
    case 'en':
      return "Hi, I am the Doctor, your virtual doctor for today. Before we begin, are you comfortable speaking in English, Hindi, or Bengali? Also, could you please tell me your name and age?";
    case 'auto':
    default:
      return "Hi, I am the Doctor, your virtual doctor for today. Before we begin, which language are you most comfortable with—Hindi, Bengali, or English? Also, could you please share your name and age?";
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
    if (!/prescr?iption/i.test(text)) return false;
    // Ignore symptom-wrap-up questions or diagnostic mentions like "add kar raha hoon... other symptoms?"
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
    // Explicitly refuse if the patient is negating prescription creation (e.g., "don't generate my prescription")
    if (/\b(don'?t|do not|never|not now|not yet|skip|no\s+(?:need|thanks|prescription))\b/i.test(cleaned)) {
      return false;
    }
    return (
      /\b(generate|download|prepare|make|create|give|write|send|issue|draft|need|want|get)\b(?:\s+\w+){0,3}\s+\b(prescr?iption|pdf)\b/i.test(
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

  // Case 1: Patient explicitly confirmed the immediately preceding doctor's prescription offer
  if (lastTurn.role === 'patient') {
    const patientText = lastTurn.text.trim();
    if (!patientText) return false;

    // Case 2: Patient directly requests prescription creation or PDF (even if they began with "no other symptoms, ...")
    if (isDirectPrescriptionRequest(patientText)) return true;

    // Never trigger on a refusal or decline ("No, it's okay.", "Not yet", "Don't generate")
    const hasNegation = isNegationText(patientText);

    const prevTurn = transcript[transcript.length - 2];
    if (prevTurn && prevTurn.role === 'doctor' && isPrescriptionOfferQuestion(prevTurn.text)) {
      if (isStrongAffirmation(patientText) && !hasNegation) {
        return true;
      }
      // Allow polite "ok/okay/please" ONLY when there is zero negation in the reply
      if (
        !hasNegation &&
        /\b(ok|okay|alright|please|theek hai)\b/i.test(patientText)
      ) {
        return true;
      }
    }

    return false;
  }

  // Case 3: Doctor confirms prescription is actively being prepared/downloaded
  // ONLY allow this when the doctor is NOT asking a question AND the immediately preceding patient turn did NOT decline.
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
      /(i am|i'm|we are|now|i will|i'll|let me)\s+(preparing|generating|downloading|making|creating|prepare|generate|make)\s+(?:and\s+downloading\s+)?(?:your\s+)?(?:official\s+|medical\s+)?prescr?iption/i.test(
        doctorText
      ) ||
      (/prescr?iption/i.test(doctorText) &&
        /(preparing and downloading|downloading right now|preparing right now|making your prescription|creating your prescription)/i.test(
          doctorText
        ));

    if (isDoctorPreparing) return true;
  }

  return false;
}
