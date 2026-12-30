import { test, expect, describe } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  DEFAULT_DOCTOR_SYSTEM_INSTRUCTION,
  DEFAULT_DOCTOR_VOICE,
  AVAILABLE_VOICES,
  INACTIVITY_TIMEOUT_SECONDS,
  INACTIVITY_WARNING_SECONDS,
  CONSULTATION_LANGUAGES,
  DEFAULT_CONSULTATION_LANGUAGE,
  getLanguageInstruction,
  buildSystemInstructionWithLanguage,
  getGreetingPrompt,
  getSimulatedGreeting,
  shouldAutoTriggerRx,
} from '../lib/constants';
import { POST as generatePrescriptionPost } from '../app/api/generate-prescription/route';
import { createTestAuthHeader } from '../lib/auth';

describe('Doctor Consultation Flow & Phase-0 Safety Guidelines', () => {
  test('DEFAULT_DOCTOR_VOICE is configured to Charon', () => {
    expect(DEFAULT_DOCTOR_VOICE).toBe('Charon');
    const charonVoice = AVAILABLE_VOICES.find((v) => v.id === 'Charon');
    expect(charonVoice).toBeDefined();
    expect(charonVoice?.label.toLowerCase()).toContain('male');
  });

  test('Inactivity Timeout & Auto-Hangup constants are configured to 1 minute', () => {
    expect(INACTIVITY_TIMEOUT_SECONDS).toBe(60);
    expect(INACTIVITY_WARNING_SECONDS).toBe(15);
    expect(INACTIVITY_WARNING_SECONDS).toBeLessThan(INACTIVITY_TIMEOUT_SECONDS);
  });

  test('DEFAULT_DOCTOR_SYSTEM_INSTRUCTION uses transparent AI Clinical Assistant identity and 4 triage tiers', () => {
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain('AI Clinical Pre-Consultation Assistant');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION.toLowerCase()).toContain('licensed physician');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION.toLowerCase()).toContain('name and age');

    // Zero physician impersonation or anti-disclaimer rules
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).not.toContain("NEVER say 'I am an AI'");
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).not.toContain('YOU ARE their attending physician');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).not.toContain('NEVER recite or speak disclaimers');

    // Four structured triage urgency tiers
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain('Self-Care');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain('Schedule GP within 48h');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain('Urgent Clinic Today');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain('Emergency 112/ER Immediately');
  });

  test('DEFAULT_DOCTOR_SYSTEM_INSTRUCTION covers previous prescriptions, lab reports, and draft wrap-up', () => {
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION.toLowerCase()).toContain('physical prescription');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION.toLowerCase()).toContain('laboratory test reports');
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain(
      "Do you have any other symptoms or health issues you'd like to discuss?"
    );
    expect(DEFAULT_DOCTOR_SYSTEM_INSTRUCTION).toContain(
      'Would you like me to prepare your draft clinical summary for physician review now?'
    );
  });

  test('DEFAULT_CONSULTATION_LANGUAGE defaults to Hinglish', () => {
    expect(DEFAULT_CONSULTATION_LANGUAGE).toBe('hinglish');
  });

  test('CONSULTATION_LANGUAGES has exactly 4 options with required labels', () => {
    expect(CONSULTATION_LANGUAGES.length).toBe(4);
    const labels = CONSULTATION_LANGUAGES.map((l) => l.label);
    expect(labels).toContain('Auto-detect language');
    expect(labels).toContain('English');
    expect(labels).toContain('Hinglish');
    expect(labels).toContain('Benglish');
  });

  test('getLanguageInstruction generates appropriate directives for each language option', () => {
    const autoDirective = getLanguageInstruction('auto');
    expect(autoDirective).toContain('Multilingual auto-detection enabled');
    expect(autoDirective).toContain('English, Hindi, Bengali, Hinglish, or Benglish');

    const enDirective = getLanguageInstruction('en');
    expect(enDirective).toContain('exclusively in clear, warm, and professional English');

    const hinglishDirective = getLanguageInstruction('hinglish');
    expect(hinglishDirective).toContain('Hinglish');
    expect(hinglishDirective).toContain('Hindi and English');

    const benglishDirective = getLanguageInstruction('benglish');
    expect(benglishDirective).toContain('Benglish');
    expect(benglishDirective).toContain('Bengali and English');
  });

  test('buildSystemInstructionWithLanguage correctly appends and replaces directives without duplicates', () => {
    const base = 'You are an AI Clinical Pre-Consultation Assistant.';
    const withHinglish = buildSystemInstructionWithLanguage(base, 'hinglish');
    expect(withHinglish).toContain(base);
    expect(withHinglish).toContain('Hinglish');

    const withBenglish = buildSystemInstructionWithLanguage(withHinglish, 'benglish');
    expect(withBenglish).toContain(base);
    expect(withBenglish).toContain('Benglish');
    expect(withBenglish).not.toContain('Hinglish');
  });

  describe('Greeting Prompts & Simulated Intro in All 4 Languages', () => {
    test('getGreetingPrompt transparently identifies AI Clinical Pre-Consultation Assistant', () => {
      expect(getGreetingPrompt('hinglish')).toContain('AI Clinical Pre-Consultation Assistant');
      expect(getGreetingPrompt('benglish')).toContain('AI Clinical Pre-Consultation Assistant');
      expect(getGreetingPrompt('en')).toContain('AI Clinical Pre-Consultation Assistant');
      expect(getGreetingPrompt('auto')).toContain('name and age');
    });

    test('getSimulatedGreeting returns language-appropriate introductory phrases without claiming to be a doctor', () => {
      const hinglishSim = getSimulatedGreeting('hinglish');
      expect(hinglishSim).toContain('Namaste');
      expect(hinglishSim).toContain('AI Clinical Pre-Consultation Assistant');
      expect(hinglishSim).toContain('naam aur age');

      const benglishSim = getSimulatedGreeting('benglish');
      expect(benglishSim).toContain('Nomoshkar');
      expect(benglishSim).toContain('AI Clinical Pre-Consultation Assistant');
      expect(benglishSim).toContain('naam o boyosh');

      const enSim = getSimulatedGreeting('en');
      expect(enSim).toContain('AI Clinical Pre-Consultation Assistant');
      expect(enSim).toContain('not a licensed doctor');

      const autoSim = getSimulatedGreeting('auto');
      expect(autoSim).toContain('AI Clinical Pre-Consultation Assistant');
    });
  });

  describe('Auto-Rx Generation Trigger Detector Logic (shouldAutoTriggerRx)', () => {
    test('triggers when doctor offers prescription and patient says yes please', () => {
      const transcript = [
        {
          role: 'doctor' as const,
          text: 'Understood. Would you like me to prepare your medical prescription now?',
        },
        { role: 'patient' as const, text: 'Yes please' },
      ];
      expect(shouldAutoTriggerRx(transcript)).toBe(true);
    });

    test('does NOT trigger when patient declines', () => {
      const transcript = [
        {
          role: 'doctor' as const,
          text: 'Would you like me to prepare your draft clinical summary now?',
        },
        { role: 'patient' as const, text: 'No, not now.' },
      ];
      expect(shouldAutoTriggerRx(transcript)).toBe(false);
    });

    test('returns false for empty or single-turn transcripts', () => {
      expect(shouldAutoTriggerRx([])).toBe(false);
      expect(shouldAutoTriggerRx([{ role: 'doctor', text: 'Hello' }])).toBe(false);
    });
  });

  describe('POST /api/generate-prescription non-fallback honesty', () => {
    test('returns 503 with PRESCRIPTION_SERVICE_UNAVAILABLE when GEMINI_API_KEY is missing (no silent fake fallback)', async () => {
      const prevKey = process.env.GEMINI_API_KEY;
      const prevGoogleKey = process.env.GOOGLE_API_KEY;
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;

      try {
        const req = new NextRequest('http://localhost:3000/api/generate-prescription', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...createTestAuthHeader({ role: 'patient', userId: 'pat-alex', patientId: 'pat-alex' }),
          },
          body: JSON.stringify({
            transcript: [
              { role: 'doctor', text: 'How can I help?' },
              { role: 'patient', text: 'I have fever for 2 days.' },
            ],
            patientName: 'Alex',
          }),
        });

        const res = await generatePrescriptionPost(req);
        expect(res.status).toBe(503);
        const data = await res.json();
        expect(data.code).toBe('PRESCRIPTION_SERVICE_UNAVAILABLE');
        expect(data.retryable).toBe(true);
      } finally {
        if (prevKey) process.env.GEMINI_API_KEY = prevKey;
        if (prevGoogleKey) process.env.GOOGLE_API_KEY = prevGoogleKey;
      }
    });
  });
});
