import type { FunctionResponseScheduling } from '@google/genai';
import type { ConsultationLanguage } from '@/lib/constants';
import type {
  Citation,
  PatientContext,
  SafetyAlert,
  TriageTier,
} from '@/lib/schemas/clinical-core';
import type { DoctorVisualState, PrescriptionData } from '@/types/consultation';

export interface LiveDoctorMessage {
  id: string;
  role: 'doctor' | 'patient';
  text: string;
  timestamp: string;
  imagePreview?: string;
  imageFormat?: 'webp' | 'jpeg' | 'png';
  imageCaption?: string;
  source?: 'live' | 'vision' | 'clinical_core';
  kind?: 'text' | 'prescription' | 'snapshot';
  prescription?: PrescriptionData;
  triageTier?: TriageTier;
  safetyAlerts?: SafetyAlert[];
  citations?: Citation[];
  isInterim?: boolean;
}

export interface PendingDraftConfirmation {
  requestedAt: string;
  reason: string;
  source: 'tool' | 'manual';
}

export interface UseLiveDoctorOptions {
  customApiKey?: string;
  consultationLanguage?: ConsultationLanguage;
  frameIntervalMs?: number;
  voiceName?: 'Charon' | 'Aoede';
  customSystemInstruction?: string;
  initialGreetingPrompt?: string;
  autoGreet?: boolean;
  extraTools?: unknown[];
  onCustomToolCall?: (call: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  }) =>
    | {
        handled: boolean;
        response?: Record<string, unknown>;
        scheduling?: FunctionResponseScheduling;
      }
    | void;
  externalPatientContext?: string;
  structuredPatientContext?: Partial<PatientContext>;
  activePrescription?: PrescriptionData | null;
  onPrescriptionRequested?: (reason?: string) => void;
  onDraftConfirmationRequested?: (pending: PendingDraftConfirmation) => void;
}

export type LiveVisualStateSetter = (
  val: DoctorVisualState | ((prev: DoctorVisualState) => DoctorVisualState)
) => void;

export const LIVE_DOCTOR_SYSTEM_AWARENESS = `

LIVE DOCTOR PLATFORM CAPABILITIES & CLINICAL SAFETY RULES:
1. Transparent AI Identity: You are an AI Clinical Pre-Consultation Assistant helping gather history, examine visual symptoms, and prepare a draft summary for licensed physician review. Never claim to be a licensed physician or fabricate registration numbers.
2. TURN ON CAMERA BUTTON: Whenever the patient mentions a visible symptom (rash, wound, swelling, eye, throat, medicine strip, or paper report), invite them to click "Turn On Camera" so you can examine it live.
3. PHOTO CAPTURE TOOL (capture_patient_photo): When the camera is ON and displaying a relevant symptom or report, call \`capture_patient_photo\` with a brief \`reason\` to save a .webp photo in Doctor Chat. If camera is off, ask them to turn it on first.
4. VERIFIED DOCUMENT UPLOAD: Invite patients with prior prescriptions or lab reports to upload them via the Verified OCR buttons so values can be reviewed side-by-side and confirmed into clinical context.
5. EXPLICIT DRAFT CONFIRMATION GATE (request_draft_summary):
   - Keep replies short and ask EXACTLY ONE single question per turn. Never bundle multiple questions together.
   - Never auto-issue a prescription, and never issue a duplicate prescription for an issue already handled by another department.
   - Only after the patient has discussed a NEW issue relevant to this consultation that warrants a prescription/summary, ask: "Do you have any other symptoms you'd like to discuss?"
   - Only if they say no AND a new draft summary is genuinely needed, ask: "Would you like me to prepare your draft clinical summary for physician review now?"
   - When the patient explicitly confirms, call \`request_draft_summary\` so the on-screen confirmation button ("Confirm & Generate Draft Summary") appears.
6. PATIENT HISTORY TOOL (get_patient_history): When an authenticated patient shares their context or asks about prior visits, call \`get_patient_history\` to check saved Clinical Core encounters.`;
