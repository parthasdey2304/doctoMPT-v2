import { describe, expect, it } from 'bun:test';
import {
  buildChatReconnectContext,
  formatPatientHistoryForDoctor,
  matchConsultationsByPatient,
  normalizeResumedTranscript,
} from '../lib/patient-memory';
import type { SavedConsultation } from '../types/consultation';

const sampleRecords: SavedConsultation[] = [
  {
    id: 'c1',
    createdAt: '2026-12-20T10:00:00.000Z',
    patientId: 'pat-parth-001',
    patientName: 'Parth Dey',
    patientAge: '22',
    primaryCondition: 'Arm abrasion from motorcycle fall',
    chiefComplaint: 'Scratch and road rash on left arm',
    symptoms: ['left arm scratch', 'mild pain'],
    clinicalImpression: 'Healing superficial abrasion',
    status: 'completed',
    transcript: [
      { id: 't1', role: 'patient', text: 'I fell from my bike and hurt my left arm.', timestamp: '10:00 am' },
      {
        id: 't2',
        role: 'doctor',
        text: 'I can see the healing scratch on your left arm.',
        timestamp: '10:01 am',
        imagePreview: 'data:image/webp;base64,AAA=',
        imageFormat: 'webp',
        imageCaption: 'Healing scratch on patient left arm',
      },
    ],
    prescription: {
      patientId: 'pat-parth-001',
      patientName: 'Parth Dey',
      patientAge: '22',
      date: '20/12/2026',
      chiefComplaint: 'Arm abrasion',
      assessmentNotes: 'Keep clean and dry.',
      medications: [
        {
          name: 'Mupirocin Ointment',
          dosage: '2%',
          frequency: 'BD',
          timing: 'After cleaning wound',
          duration: '5 days',
          reason: 'Prevent skin infection',
          instructions: 'Apply a thin layer twice daily',
        },
      ],
      advice: ['Keep wound clean'],
      followUp: 'Review in 5 days',
      referenceCode: 'RX-PARTH1',
    },
  },
  {
    id: 'c2',
    createdAt: '2026-12-21T10:00:00.000Z',
    patientId: 'pat-other-999',
    patientName: 'Parth Dey',
    patientAge: '22',
    primaryCondition: 'Same name and age, different authenticated patientId',
    chiefComplaint: 'Migraine',
    symptoms: ['headache'],
    status: 'completed',
    transcript: [],
  },
  {
    id: 'c3',
    createdAt: '2026-12-22T10:00:00.000Z',
    patientName: 'Parth Dey',
    patientAge: '22',
    primaryCondition: 'Legacy record without patientId',
    chiefComplaint: 'Knee pain',
    symptoms: ['knee stiffness'],
    status: 'completed',
    transcript: [],
  },
];

describe('patient-memory', () => {
  it('matches returning patient strictly by authenticated patientId and prevents cross-patient name/age leaks', () => {
    const matches = matchConsultationsByPatient(sampleRecords, 'pat-parth-001');
    expect(matches.length).toBe(1);
    expect(matches[0].id).toBe('c1');
  });

  it('returns empty when patientId is empty or unmatched', () => {
    expect(matchConsultationsByPatient(sampleRecords, '')).toEqual([]);
    expect(matchConsultationsByPatient(sampleRecords, 'pat-unknown')).toEqual([]);
  });

  it('formats authenticated patient history including .webp photo captions and prescriptions', () => {
    const summary = formatPatientHistoryForDoctor([sampleRecords[0]]);
    expect(summary).toContain('pat-parth-001');
    expect(summary).toContain('Parth Dey');
    expect(summary).toContain('Healing scratch on patient left arm (.webp)');
    expect(summary).toContain('Mupirocin Ointment');
    expect(summary).toContain('RX-PARTH1');
  });

  it('builds reconnect memory with active Doctor Chat turns and draft', () => {
    const ctx = buildChatReconnectContext(
      [
        { role: 'patient', text: 'I have mild fever and headache.', timestamp: '01:40 pm' },
        {
          role: 'doctor',
          text: 'Saved your arm photo.',
          timestamp: '01:41 pm',
          imageCaption: 'Left arm scratch',
          imageFormat: 'webp',
        },
      ],
      {
        patientId: 'pat-parth-001',
        patientName: 'Parth',
        patientAge: '22',
        prescription: sampleRecords[0].prescription,
      }
    );
    expect(ctx).toContain('pat-parth-001');
    expect(ctx).toContain('I have mild fever and headache.');
    expect(ctx).toContain('Left arm scratch');
    expect(ctx).toContain('RX-PARTH1');
  });

  it('normalizes resumed transcripts preserving .webp imagePreview fields', () => {
    const normalized = normalizeResumedTranscript(sampleRecords[0].transcript);
    expect(normalized.length).toBe(2);
    expect(normalized[1].imagePreview).toBe('data:image/webp;base64,AAA=');
    expect(normalized[1].imageFormat).toBe('webp');
    expect(normalized[1].imageCaption).toBe('Healing scratch on patient left arm');
  });
});
