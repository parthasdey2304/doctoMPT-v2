import { describe, expect, test } from 'bun:test';
import { doctorByRoom } from '../components/hospital/triage';
import {
  canOfferBanter, extractRoutedRoomFromText, pharmacyGreeting,
} from '../components/hospital/hospital-dialogue';
import {
  buildHospitalDoctorInstruction, buildHospitalGreetingPrompt, resolveHospitalDoctorVoice,
} from '../components/hospital/hospital-consultation-helpers';

const adult = { name: 'Sam', age: '28', symptoms: 'Not provided' };
const psychiatrist = doctorByRoom('303');

describe('first-floor dialogue', () => {
  test('recognizes psychiatry in spoken directions and excludes unlisted rooms', () => {
    expect(extractRoutedRoomFromText('Head upstairs to Room 303.')).toBe('303');
    expect(extractRoutedRoomFromText('Suite 302')).toBe('302');
    expect(extractRoutedRoomFromText('Room 999')).toBeNull();
    expect(extractRoutedRoomFromText('303 mg')).toBeNull();
  });

  test('keeps casual banter out of urgent, underage and unknown-age visits', () => {
    for (const age of [undefined, '17', '', 'adult', '18 months', '200']) {
      expect(canOfferBanter({ ...adult, age })).toBe(false);
    }
    expect(canOfferBanter({ ...adult, symptoms: 'chest pain' })).toBe(false);
    expect(canOfferBanter({ ...adult, age: '18' })).toBe(true);
    expect(pharmacyGreeting(true)).toContain('brighter');
    expect(pharmacyGreeting(false)).not.toContain('brighter');
  });

  test('uses the Gemini voice and conversational style only for the intended doctor', () => {
    expect(resolveHospitalDoctorVoice(psychiatrist.gender)).toBe('Aoede');
    expect(buildHospitalDoctorInstruction(psychiatrist, adult)).toContain('invites playful banter');
    expect(buildHospitalDoctorInstruction(psychiatrist, { ...adult, age: '16' })).not.toContain('teasing compliment');
    expect(buildHospitalDoctorInstruction(doctorByRoom('301'), adult)).not.toContain('invites playful banter');
    expect(buildHospitalGreetingPrompt(psychiatrist, adult)).toContain('Dr. Riya Sen');
    expect(buildHospitalGreetingPrompt(psychiatrist, { ...adult, name: 'Guest Patient' })).toContain('ask their name');
    expect(buildHospitalGreetingPrompt(psychiatrist, adult, [
      { roomCode: '301', department: 'Nutrition', hasPrescription: true },
    ])).toContain('without offering a prescription');
  });
});
