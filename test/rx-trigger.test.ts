import { describe, expect, test } from 'bun:test';
import { shouldAutoTriggerRx } from '../lib/constants';

describe('shouldAutoTriggerRx strict confirmation gating', () => {
  test('does NOT trigger on Screenshot 1: "No, it\'s okay." after symptom wrap-up mentioning prescription', () => {
    expect(
      shouldAutoTriggerRx([
        {
          role: 'doctor',
          text: "Chunki chot ko 15 din ho gaye hain, main aapke prescription mein ek Complete Blood Count aur wound site culture test add kar raha hoon. Do you have any other symptoms or health issues you'd like to discuss?",
        },
        { role: 'patient', text: "No, it's okay." },
      ])
    ).toBe(false);
  });

  test('does NOT trigger when doctor only asks to prepare prescription', () => {
    expect(
      shouldAutoTriggerRx([
        {
          role: 'doctor',
          text: "Chunki chot ko 15 din ho gaye hain, main aapke prescription mein ek Complete Blood Count add kar raha hoon. Do you have any other symptoms or health issues you'd like to discuss?",
        },
        { role: 'patient', text: "No, it's okay." },
        {
          role: 'doctor',
          text: 'Perfect. Would you like me to prepare your medical prescription now?',
        },
      ])
    ).toBe(false);
  });

  test('does NOT trigger when patient declines the prescription offer', () => {
    const base = [
      {
        role: 'doctor' as const,
        text: 'Would you like me to prepare your medical prescription now?',
      },
    ];
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: "No, it's okay." }])).toBe(false);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Not yet, wait.' }])).toBe(false);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'No thanks, skip it.' }])).toBe(false);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Nahi abhi nahi.' }])).toBe(false);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: "Don't generate my prescription." }])).toBe(false);
  });

  test('DOES trigger when patient explicitly says yes to prescription offer', () => {
    const base = [
      {
        role: 'doctor' as const,
        text: 'Would you like me to prepare your medical prescription now?',
      },
    ];
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Yes, please.' }])).toBe(true);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Haan, bana do.' }])).toBe(true);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Sure, go ahead.' }])).toBe(true);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'Okay please.' }])).toBe(true);
    expect(shouldAutoTriggerRx([...base, { role: 'patient', text: 'হ্যাঁ, বানিয়ে দিন' }])).toBe(true);
  });

  test('DOES trigger when patient directly requests prescription', () => {
    const doc = { role: 'doctor' as const, text: 'How long have you had the fever?' };
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'Please generate my medical prescription.' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'Can you make me a prescription?' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'I want my prescription please.' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'Prescription bana do.' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'No other symptoms, please make my prescription.' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: 'Presciption please.' }])).toBe(true);
    expect(shouldAutoTriggerRx([doc, { role: 'patient', text: "No thanks, don't generate my prescription." }])).toBe(false);
  });

  test('Case 3 only triggers when patient previously confirmed and doctor is not asking a question', () => {
    expect(
      shouldAutoTriggerRx([
        { role: 'doctor', text: 'Would you like me to prepare your medical prescription now?' },
        { role: 'patient', text: 'No, not now.' },
        { role: 'doctor', text: 'Certainly, I am preparing and downloading your medical prescription right now.' },
      ])
    ).toBe(false);

    expect(
      shouldAutoTriggerRx([
        { role: 'doctor', text: 'Would you like me to prepare your medical prescription now?' },
        { role: 'patient', text: 'Yes please.' },
        { role: 'doctor', text: 'Certainly, I am preparing and downloading your medical prescription right now.' },
      ])
    ).toBe(true);
  });
});
