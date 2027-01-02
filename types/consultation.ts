import type {
  Citation,
  ClinicalChannel,
  MediaRef,
  PhysicianSignOff as CanonicalPhysicianSignOff,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';

export type {
  Citation,
  ClinicalChannel,
  MediaRef,
  TriageTier,
};

export interface TranscriptItem {
  id: string;
  role: 'patient' | 'doctor';
  text: string;
  timestamp: string;
  imagePreview?: string;
  imageFormat?: 'webp' | 'jpeg' | 'png';
  imageCaption?: string;
  mediaRef?: MediaRef;
}

export interface MedicationItem {
  name: string;
  brandName?: string;
  genericName?: string;
  dosage: string;
  frequency: string;
  timing: string;
  duration: string;
  reason: string;
  instructions: string;
}

export interface DraftSafetyAlert {
  id: string;
  severity: string;
  category: string;
  message: string;
  blocking: boolean;
  ruleId?: string;
  medicationsAffected?: string[];
  citations?: Citation[];
}

export type PhysicianSignOff = CanonicalPhysicianSignOff;

export interface PrescriptionData {
  patientId?: string;
  patientName: string;
  patientAge: string;
  date: string;
  chiefComplaint: string;
  assessmentNotes: string;
  medications: MedicationItem[];
  recommendedTests?: string[];
  advice: string[];
  followUp: string;
  doctorName?: string;
  clinicName?: string;
  referenceCode?: string;
  isDraft?: boolean;
  triageTier?: TriageTier;
  safetyAlerts?: Array<DraftSafetyAlert | SafetyAlert>;
  citations?: Citation[];
  physicianSignOff?: PhysicianSignOff;
}

export type DoctorVisualState = 'idle' | 'listening' | 'speaking' | 'writing';

export interface ExtractedMedication {
  name: string;
  genericName?: string;
  dosage?: string;
  form?: string;
  frequency?: string;
  timing?: string;
  duration?: string;
  instructions?: string;
}

export interface PhysicalPrescriptionOCR {
  doctorName?: string;
  doctorDegree?: string;
  clinicOrHospital?: string;
  registrationNumber?: string;
  date?: string;
  patientName?: string;
  patientAge?: string;
  chiefComplaints?: string[];
  diagnosis?: string;
  vitals?: {
    bloodPressure?: string;
    pulseRate?: string;
    temperature?: string;
    spo2?: string;
    weight?: string;
  };
  medications: ExtractedMedication[];
  investigations?: string[];
  advice?: string[];
  handwritingAnalysisSummary: string;
  rawText?: string;
  confidence?: 'high' | 'medium' | 'low';
  pageCount?: number;
  fileName?: string;
}

export type LabResultStatus = 'normal' | 'high' | 'low' | 'critical' | 'abnormal' | 'borderline';

export interface LabTestItem {
  testName: string;
  category?: string; // e.g., 'Hematology (CBC)', 'Liver Function (LFT)', 'Renal / Kidney (KFT)', 'Lipid Profile', 'Diabetic Profile', 'Thyroid Profile', 'Urinalysis'
  observedValue: string;
  unit?: string;
  referenceRange?: string;
  status: LabResultStatus;
  clinicalSignificance?: string;
}

export interface LabReportOCR {
  laboratoryName?: string;
  accreditation?: string; // e.g. NABL Accredited, CAP, ISO 15189
  patientName?: string;
  patientAge?: string;
  patientGender?: string;
  referringDoctor?: string;
  collectionDate?: string;
  reportDate?: string;
  sampleType?: string; // e.g. EDTA Whole Blood, Serum, Spot Urine
  overallImpression: string;
  abnormalFindings: string[];
  tests: LabTestItem[];
  criticalAlerts?: string[];
  rawText?: string;
  confidence?: 'high' | 'medium' | 'low';
  pageCount?: number;
  fileName?: string;
}

export interface SavedConsultation {
  id: string;
  createdAt: string;
  patientId?: string;
  tenantId?: string;
  channel?: ClinicalChannel;
  patientName: string;
  patientAge: string;
  transcript: TranscriptItem[];
  prescription?: PrescriptionData;
  physicalPrescription?: PhysicalPrescriptionOCR;
  labReport?: LabReportOCR;
  primaryCondition?: string;
  chiefComplaint?: string;
  symptoms?: string[];
  clinicalImpression?: string;
  doctorNotes?: string;
  clinicalPrompt?: string;
  language?: string;
  voiceProfile?: string;
  audioDevice?: string;
  status?: string;
  isDraft?: boolean;
  triageTier?: TriageTier;
  safetyAlerts?: Array<DraftSafetyAlert | SafetyAlert>;
  citations?: Citation[];
  physicianSignOff?: PhysicianSignOff;
  mediaRefs?: MediaRef[];
  auditRefId?: string;
}

export type ConsultationRecord = SavedConsultation;
