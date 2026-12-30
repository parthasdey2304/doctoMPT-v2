import { z } from 'zod';

export const RoleSchema = z.enum(['patient', 'doctor', 'admin']);
export type Role = z.infer<typeof RoleSchema>;

export const ActorRoleSchema = z.enum(['patient', 'doctor', 'admin', 'system']);
export type ActorRole = z.infer<typeof ActorRoleSchema>;

export const ChannelSchema = z.enum(['live_doctor', 'hospital', 'old_doctor']);
export type ClinicalChannel = z.infer<typeof ChannelSchema>;

export const ConsultationLanguageSchema = z.enum(['auto', 'en', 'hinglish', 'benglish']);
export type ClinicalLanguage = z.infer<typeof ConsultationLanguageSchema>;

export const TriageTierSchema = z.enum([
  'self_care',
  'schedule_gp_48h',
  'urgent_clinic_today',
  'emergency_112_er',
]);
export type TriageTier = z.infer<typeof TriageTierSchema>;

export const MediaRefSchema = z.object({
  objectKey: z.string().min(1),
  sha256: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative().nullable().optional(),
});
export type MediaRef = z.infer<typeof MediaRefSchema>;

export const PatientContextSchema = z.object({
  patientId: z.string().min(1),
  displayName: z.string().nullable().optional().default(null),
  ageYears: z.number().min(0).max(130).nullable().optional().default(null),
  sexAtBirth: z.enum(['male', 'female', 'other', 'unknown']).default('unknown'),
  weightKg: z.number().positive().max(500).nullable().optional().default(null),
  pregnancyStatus: z
    .enum(['pregnant', 'lactating', 'not_pregnant', 'unknown'])
    .default('unknown'),
  allergies: z.array(z.string()).default([]),
  chronicConditions: z.array(z.string()).default([]),
  activeMedications: z.array(z.string()).default([]),
  renalImpairment: z.boolean().nullable().optional().default(null),
  hepaticImpairment: z.boolean().nullable().optional().default(null),
});
export type PatientContext = z.infer<typeof PatientContextSchema>;

export const CitationSchema = z.object({
  sourceId: z.string().min(1),
  title: z.string().min(1),
  authority: z.string().min(1),
  effectiveDate: z.string().nullable().optional().default(null),
  section: z.string().nullable().optional().default(null),
  snippet: z.string().min(1),
  url: z.string().nullable().optional().default(null),
});
export type Citation = z.infer<typeof CitationSchema>;

export const SafetyAlertSeveritySchema = z.enum(['critical', 'high', 'moderate', 'info']);
export type SafetyAlertSeverity = z.infer<typeof SafetyAlertSeveritySchema>;

export const SafetyAlertCategorySchema = z.enum([
  'red_flag',
  'drug_interaction',
  'contraindication',
  'allergy_cross_reaction',
  'duplicate_ingredient',
  'pediatric_dosing',
  'pregnancy_lactation',
  'renal_hepatic',
  'unverified_ocr',
  'ungrounded_claim',
]);
export type SafetyAlertCategory = z.infer<typeof SafetyAlertCategorySchema>;

export const SafetyAlertSchema = z.object({
  id: z.string().min(1),
  severity: SafetyAlertSeveritySchema,
  category: SafetyAlertCategorySchema,
  message: z.string().min(1),
  blocking: z.boolean(),
  ruleId: z.string().min(1),
  medicationsAffected: z.array(z.string()).default([]),
  citations: z.array(CitationSchema).default([]),
});
export type SafetyAlert = z.infer<typeof SafetyAlertSchema>;

export const OcrExtractedFieldSchema = z.object({
  value: z.unknown(),
  confidence: z.number().min(0).max(1),
  pageNumber: z.number().int().min(1).default(1),
  bbox: z.array(z.number()).length(4).nullable().optional().default(null),
  matchedSaltId: z.string().nullable().optional().default(null),
  matchScore: z.number().min(0).max(1).nullable().optional().default(null),
});
export type OcrExtractedField = z.infer<typeof OcrExtractedFieldSchema>;

export const OcrExtractedMedicationSchema = z.object({
  name: z.string().min(1),
  genericName: z.string().nullable().optional().default(null),
  dosage: z.string().nullable().optional().default(null),
  form: z.string().nullable().optional().default(null),
  frequency: z.string().nullable().optional().default(null),
  timing: z.string().nullable().optional().default(null),
  duration: z.string().nullable().optional().default(null),
  instructions: z.string().nullable().optional().default(null),
  matchedSaltId: z.string().nullable().optional().default(null),
  matchScore: z.number().min(0).max(1).nullable().optional().default(null),
  confidence: z.number().min(0).max(1).optional().default(0.8),
});
export type OcrExtractedMedication = z.infer<typeof OcrExtractedMedicationSchema>;

export const OcrLabTestItemSchema = z.object({
  testName: z.string().min(1),
  category: z.string().nullable().optional().default(null),
  observedValue: z.string(),
  unit: z.string().nullable().optional().default(null),
  referenceRange: z.string().nullable().optional().default(null),
  status: z.enum(['normal', 'high', 'low', 'critical', 'abnormal', 'borderline']),
  clinicalSignificance: z.string().nullable().optional().default(null),
});
export type OcrLabTestItem = z.infer<typeof OcrLabTestItemSchema>;

const OcrResultBaseSchema = z.object({
  artifactId: z.string().min(1),
  objectKey: z.string().min(1),
  sha256: z.string().min(1),
  mimeType: z.string().min(1),
  pageCount: z.number().int().min(1).default(1),
  verificationStatus: z
    .enum(['pending_verification', 'confirmed', 'rejected'])
    .default('pending_verification'),
  confirmedByUserId: z.string().nullable().optional().default(null),
  confirmedAt: z.string().nullable().optional().default(null),
  overallConfidence: z.number().min(0).max(1),
  fields: z.record(z.string(), OcrExtractedFieldSchema).default({}),
});

export const PrescriptionOcrResultSchema = OcrResultBaseSchema.extend({
  kind: z.literal('prescription'),
  medications: z.array(OcrExtractedMedicationSchema).default([]),
});

export const LabReportOcrResultSchema = OcrResultBaseSchema.extend({
  kind: z.literal('lab_report'),
  tests: z.array(OcrLabTestItemSchema).default([]),
  criticalAlerts: z.array(z.string()).default([]),
});

export const OcrResultSchema = z.discriminatedUnion('kind', [
  PrescriptionOcrResultSchema,
  LabReportOcrResultSchema,
]);
export type OcrResult = z.infer<typeof OcrResultSchema>;

export const PhysicianSignOffSchema = z.object({
  status: z.enum(['pending_review', 'approved', 'rejected']).default('pending_review'),
  doctorId: z.string().nullable().optional(),
  doctorName: z.string().nullable().optional(),
  regNo: z.string().nullable().optional(),
  qualification: z.string().nullable().optional(),
  signedAt: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});
export type PhysicianSignOff = z.infer<typeof PhysicianSignOffSchema>;

export const ActiveSaltComponentSchema = z.object({
  saltName: z.string().min(1),
  strengthMg: z.number().nonnegative().nullable().optional().default(null),
});

export const DraftMedicationSchema = z.object({
  brandName: z.string().min(1),
  genericSalt: z.string().default(''),
  activeSalts: z.array(ActiveSaltComponentSchema).default([]),
  dosage: z.string().default(''),
  frequency: z.string().default(''),
  timing: z.string().default(''),
  duration: z.string().default(''),
  reason: z.string().default(''),
  instructions: z.string().default(''),
  verifiedInDrugMaster: z.boolean().default(false),
  citations: z.array(CitationSchema).default([]),
});
export type DraftMedication = z.infer<typeof DraftMedicationSchema>;

export const PatientSummarySchema = z.object({
  patientId: z.string().min(1),
  name: z.string().min(1),
  ageLabel: z.string().min(1).default('Unknown'),
});

export const ClinicalDraftSchema = z
  .object({
    draftId: z.string().min(1),
    encounterId: z.string().min(1),
    schemaVersion: z.literal('2.0.0').default('2.0.0'),
    isDraft: z.boolean().default(true),
    triageTier: TriageTierSchema,
    patientSummary: PatientSummarySchema,
    chiefComplaint: z.string().min(1),
    clinicalImpression: z.string().min(1),
    differentialConsiderations: z.array(z.string()).default([]),
    medications: z.array(DraftMedicationSchema).default([]),
    recommendedTests: z.array(z.string()).default([]),
    advice: z.array(z.string()).default([]),
    followUp: z.string().default(''),
    safetyAlerts: z.array(SafetyAlertSchema).default([]),
    citations: z.array(CitationSchema).default([]),
    physicianSignOff: PhysicianSignOffSchema.default({
      status: 'pending_review',
      doctorId: null,
      doctorName: null,
      regNo: null,
      qualification: null,
      signedAt: null,
      notes: null,
    }),
    generatedAt: z.string().min(1),
    modelVersion: z.string().min(1),
    promptVersion: z.string().min(1),
  })
  .superRefine((draft, ctx) => {
    if (draft.physicianSignOff.status !== 'approved' && draft.isDraft !== true) {
      ctx.addIssue({
        code: 'custom',
        message: 'isDraft must remain true until physicianSignOff.status is approved',
        path: ['isDraft'],
      });
    }
  });
export type ClinicalDraft = z.infer<typeof ClinicalDraftSchema>;

export const EncounterTranscriptItemSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['patient', 'doctor']),
  text: z.string(),
  timestamp: z.string().default(''),
  imageFormat: z.enum(['webp', 'jpeg', 'png']).nullable().optional(),
  imageCaption: z.string().nullable().optional(),
  mediaRef: MediaRefSchema.nullable().optional(),
});
export type EncounterTranscriptItem = z.infer<typeof EncounterTranscriptItemSchema>;

export const EncounterStatusSchema = z.enum([
  'intake',
  'active',
  'red_flag_escalated',
  'draft_ready',
  'pending_signoff',
  'signed',
  'rejected',
]);
export type EncounterStatus = z.infer<typeof EncounterStatusSchema>;

export const EncounterSchema = z
  .object({
    encounterId: z.string().min(1),
    tenantId: z.string().min(1).default('default'),
    patientId: z.string().min(1),
    channel: ChannelSchema.default('live_doctor'),
    departmentId: z.string().nullable().optional().default(null),
    specialistDoctorId: z.string().nullable().optional().default(null),
    language: ConsultationLanguageSchema.default('auto'),
    status: EncounterStatusSchema.default('intake'),
    patientContext: PatientContextSchema,
    transcript: z.array(EncounterTranscriptItemSchema).default([]),
    confirmedOcrArtifacts: z.array(OcrResultSchema).default([]),
    pendingOcrArtifacts: z.array(OcrResultSchema).default([]),
    clinicalDraft: ClinicalDraftSchema.nullable().optional().default(null),
    auditRefId: z.string().nullable().optional().default(null),
    createdAt: z.string().nullable().optional(),
    updatedAt: z.string().nullable().optional(),
  })
  .superRefine((enc, ctx) => {
    for (let i = 0; i < enc.confirmedOcrArtifacts.length; i += 1) {
      if (enc.confirmedOcrArtifacts[i].verificationStatus !== 'confirmed') {
        ctx.addIssue({
          code: 'custom',
          message: 'confirmedOcrArtifacts may only contain artifacts with verificationStatus === confirmed',
          path: ['confirmedOcrArtifacts', i, 'verificationStatus'],
        });
      }
    }
  });
export type Encounter = z.infer<typeof EncounterSchema>;

export const AuditActionSchema = z.enum([
  'encounter_read',
  'encounter_write',
  'ocr_upload',
  'ocr_confirm',
  'draft_generate',
  'pdf_export',
  'physician_signoff',
  'red_flag_triggered',
  'audit_read',
]);
export type AuditAction = z.infer<typeof AuditActionSchema>;

export const AuditLogEntrySchema = z.object({
  auditId: z.string().min(1),
  timestamp: z.string().min(1),
  actorId: z.string().min(1),
  actorRole: ActorRoleSchema,
  action: AuditActionSchema,
  resourceType: z.string().min(1),
  resourceId: z.string().min(1),
  patientId: z.string().nullable().optional().default(null),
  encounterId: z.string().nullable().optional().default(null),
  traceId: z.string().nullable().optional().default(null),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const SignOffDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  notes: z.string().nullable().optional().default(null),
});
export type SignOffDecision = z.infer<typeof SignOffDecisionSchema>;
