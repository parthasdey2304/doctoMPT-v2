import { test, expect, describe } from 'bun:test';
import { DRAFT_BANNER_TEXT, generatePrescriptionPdf } from '../lib/prescription-pdf';
import { PrescriptionData } from '../types/consultation';

describe('Prescription PDF Generator (Draft-Only & Physician Sign-Off)', () => {
  const sampleDraft: PrescriptionData = {
    patientName: 'Jane Doe',
    patientAge: '34 years',
    date: '2026-11-17',
    chiefComplaint: 'Severe sore throat, dry cough, and mild fever for 2 days.',
    assessmentNotes: 'Preliminary AI-assisted summary: acute pharyngitis symptoms.',
    medications: [
      {
        name: 'Dolo 650',
        brandName: 'Dolo 650',
        genericName: 'Paracetamol',
        dosage: '650mg',
        frequency: '3 times a day',
        timing: 'After meals',
        duration: '5 days',
        reason: 'For fever reduction and throat pain relief',
        instructions: 'Take with plenty of warm water',
      },
      {
        name: 'Zyrtec 10',
        brandName: 'Zyrtec 10',
        genericName: 'Cetirizine Hydrochloride',
        dosage: '10mg',
        frequency: 'Once a day',
        timing: 'At bedtime',
        duration: '5 days',
        reason: 'For allergic rhinitis and post-nasal drip',
        instructions: 'May cause drowsiness',
      },
    ],
    advice: [
      'Warm saline water gargles 3-4 times a day',
      'Stay well hydrated with warm liquids',
      'Adequate voice rest',
    ],
    followUp: 'Visit a clinic in person if fever rises above 102F or breathing difficulties occur.',
    isDraft: true,
    physicianSignOff: { status: 'pending_review' },
  };

  test('renders prominent DRAFT banner/watermark and omits fabricated reg numbers when unsigned', () => {
    const result = generatePrescriptionPdf(sampleDraft, false);
    expect(result).toBeDefined();
    expect(result.doc).toBeDefined();
    expect(result.fileName).toStartWith('Prescription-');
    expect(result.fileName).toContain('Jane_Doe');
    expect(result.fileName.endsWith('.pdf')).toBe(true);
    expect(result.doc.getNumberOfPages()).toBe(1);

    const outputString = result.doc.output();
    expect(outputString).toContain('%PDF');
    expect(outputString).toContain('DRAFT');
    expect(outputString).toContain('NOT A VALID PRESCRIPTION UNTIL SIGNED BY A LICENSED PHYSICIAN');
    expect(outputString).toContain('UNSIGNED DRAFT');
    expect(outputString).not.toContain('MED-2026-DOCMPT');
    expect(outputString).not.toContain('Verified Digital Signature');
  });

  test('never silently injects Dolo 650 when medications array is empty', () => {
    const emptyMedsSummary: PrescriptionData = {
      patientName: 'Minimal Patient',
      patientAge: 'Unknown',
      date: '2026-11-17',
      chiefComplaint: 'Mild fatigue',
      assessmentNotes: 'Non-pharmacological supportive plan.',
      medications: [],
      advice: ['Adequate rest and hydration'],
      followUp: 'Follow up with GP in 48 hours',
    };

    const result = generatePrescriptionPdf(emptyMedsSummary, false);
    expect(result.doc.getNumberOfPages()).toBe(1);
    const outputString = result.doc.output();
    expect(outputString).toContain('%PDF');
    expect(outputString).toContain('No medications prescribed');
    expect(outputString).not.toContain('Dolo 650');
    expect(outputString).not.toContain('MED-2026-DOCMPT');
  });

  test('renders signed physician name, real registration number, and signature font ONLY when approved', () => {
    const approvedRx: PrescriptionData = {
      ...sampleDraft,
      isDraft: false,
      referenceCode: 'RX-MWL3FWAQ',
      physicianSignOff: {
        status: 'approved',
        doctorId: 'doc-101',
        doctorName: 'Dr. Kavita Iyer',
        regNo: 'MMC-2019-11420',
        signedAt: '2026-11-17T10:30:00Z',
      },
    };

    const result = generatePrescriptionPdf(approvedRx, false);
    expect(result.fileName).toStartWith('Prescription-');
    const fontList = result.doc.getFontList();
    expect(fontList['MrsSaintDelafield']).toBeDefined();

    const pdfOutput = result.doc.output();
    expect(pdfOutput).toContain('MrsSaintDelafield');
    expect(pdfOutput).toContain('Dr. Kavita Iyer');
    expect(pdfOutput).toContain('MMC-2019-11420');
    expect(pdfOutput).toContain('Ref: RX-MWL3FWAQ');
    expect(pdfOutput).not.toContain(DRAFT_BANNER_TEXT);
    expect(pdfOutput).not.toContain('MED-2026-DOCMPT');
  });

  test('normalizes raw chemical drug names to brand name, chemical generic name, and strength', () => {
    const rawRx: PrescriptionData = {
      patientName: 'Bharat Kumar',
      patientAge: '28 years',
      date: '2026-11-17',
      chiefComplaint: 'High fever, severe cold, and acid reflux',
      assessmentNotes: 'Upper respiratory infection symptoms.',
      medications: [
        {
          name: 'Paracetamol',
          dosage: '',
          frequency: '3 times daily',
          timing: 'After meals',
          duration: '5 days',
          reason: 'Fever',
          instructions: 'Take with warm water',
        },
        {
          name: 'Cetirizine Hydrochloride',
          dosage: '',
          frequency: 'Once daily at bedtime',
          timing: 'At bedtime',
          duration: '5 days',
          reason: 'Cold and runny nose',
          instructions: 'May cause drowsiness',
        },
        {
          name: 'Pantoprazole',
          dosage: '',
          frequency: 'Once daily',
          timing: 'Before breakfast (empty stomach)',
          duration: '7 days',
          reason: 'Acidity',
          instructions: 'Swallow whole',
        },
        {
          name: 'Oral Electrolyte Rehydration Salts (ORS)',
          dosage: '',
          frequency: '2-3 times a day',
          timing: 'Between meals throughout the day',
          duration: '3 days',
          reason: 'Hydration',
          instructions: 'Dissolve in 1L water',
        },
      ],
      advice: ['Maintain hydration', 'Get sufficient rest'],
      followUp: 'Schedule GP review within 48 hours.',
    };

    const result = generatePrescriptionPdf(rawRx, false);
    expect(result.doc.getNumberOfPages()).toBe(1);

    const pdfOutput = result.doc.output();
    expect(pdfOutput).toContain('Dolo 650');
    expect(pdfOutput).toContain('Zyrtec 10');
    expect(pdfOutput).toContain('Pan 40');
    expect(pdfOutput).toContain('Electral ORS');
    expect(pdfOutput).toContain('DOCTOMPT CLINICAL DECISION SUPPORT');
    expect(pdfOutput).not.toContain('MED-2026-DOCMPT');
  });

  test('renders RECOMMENDED DIAGNOSTIC TESTS & LAB INVESTIGATIONS on PDF', () => {
    const rxWithTests: PrescriptionData = {
      patientName: 'Alex',
      patientAge: '29 years',
      date: '2026-11-18',
      chiefComplaint: 'High fever and respiratory cough',
      assessmentNotes: 'Viral syndrome under observation',
      medications: [
        {
          name: 'Dolo 650',
          brandName: 'Dolo 650',
          genericName: 'Paracetamol',
          dosage: '650mg',
          frequency: '3 times a day',
          timing: 'After meals',
          duration: '3 days',
          reason: 'Antipyretic',
          instructions: 'Take after meals',
        },
      ],
      recommendedTests: [
        'Complete Blood Count (CBC) with Differential',
        'Chest X-Ray (PA View)',
        'Routine Urine Examination',
      ],
      advice: ['Hydration', 'Bed rest'],
      followUp: 'Review in 48 hours',
    };

    const result = generatePrescriptionPdf(rxWithTests, false);
    const pdfOutput = result.doc.output();
    expect(pdfOutput).toContain('RECOMMENDED DIAGNOSTIC TESTS');
    expect(pdfOutput).toContain('CBC');
  });
});
