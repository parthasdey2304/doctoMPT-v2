import { HOSPITAL_DOCTORS, type RoomCode } from './doctors-config';
import { triageUrgencyTier } from './triage';
import type { PatientIntake } from './useHospitalClinicalSession';

export function extractRoutedRoomFromText(text: string): RoomCode | null {
  const match = text.match(/\b(?:room|suite|chamber|no\.?)\s*(\d{3})\b/i);
  return HOSPITAL_DOCTORS.find(doctor => doctor.roomCode === match?.[1])?.roomCode ?? null;
}

export function canOfferBanter(intake: Pick<PatientIntake, 'age' | 'symptoms'>): boolean {
  const age = intake.age?.trim() ?? '';
  if (!/^\d{2,3}$/.test(age) || Number(age) < 18 || Number(age) > 130) return false;
  const tier = triageUrgencyTier(intake.symptoms);
  return tier !== 'emergency_112_er' && tier !== 'urgent_clinic_today';
}

export function pharmacyGreeting(playful: boolean): string {
  return playful
    ? 'Well, hello! You just made my shift a little brighter. Press E and I’ll help with your prescription.'
    : 'Hi! Welcome to the Medicine Store. Press E to hand over your prescription and I will pack your medicines.';
}

export function psychiatryVoiceDirection(intake: PatientIntake): string {
  const tone = canOfferBanter(intake)
    ? `If the adult patient invites playful banter, respond once with a gently teasing compliment about their wit. For example, "That was smooth. You got a smile out of me." Use their own words for inspiration and avoid repeating a script. Return to their purpose for visiting. Drop the banter immediately if the mood changes, they express discomfort or distress, or they disclose a sensitive concern.`
    : 'Keep the conversation supportive and straightforward, without flirtation or teasing.';
  return `Speak as Dr. Riya Sen in a warm, unhurried voice. Let a little smile come through in casual conversation. Give the patient room to answer. Never read out stage directions.
${tone}
Keep professional boundaries. Avoid comments on appearance, romantic or sexual invitations, and suggestions of a special relationship. Respond to distress and safety concerns with calm, direct support.`;
}
