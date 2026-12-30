import { randomUUID } from 'crypto';
import { signAuthToken, type AuthContext } from '@/lib/auth';
import { emitClinicalSpan } from '@/lib/observability';
import {
  AuditLogEntrySchema,
  CitationSchema,
  ClinicalDraftSchema,
  EncounterSchema,
  OcrResultSchema,
  SafetyAlertSchema,
  TriageTierSchema,
  type AuditLogEntry,
  type Citation,
  type ClinicalChannel,
  type ClinicalDraft,
  type ClinicalLanguage,
  type Encounter,
  type OcrExtractedMedication,
  type OcrLabTestItem,
  type OcrResult,
  type PatientContext,
  type SafetyAlert,
  type SignOffDecision,
  type TriageTier,
} from '@/lib/schemas/clinical-core';
import { z } from 'zod';

export class ClinicalCoreClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    status = 503,
    code = 'CLINICAL_CORE_UNAVAILABLE',
    retryable = status >= 500
  ) {
    super(message);
    this.name = 'ClinicalCoreClientError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export interface ClinicalCoreTransportRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

export interface ClinicalCoreTransportResponse {
  status: number;
  body: unknown;
}

export type ClinicalCoreTransport = (
  req: ClinicalCoreTransportRequest
) => Promise<ClinicalCoreTransportResponse>;

let testTransport: ClinicalCoreTransport | null = null;

function isTestRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    process.env.BUN_TEST === '1' ||
    Boolean(process.env.VITEST)
  );
}

/**
 * Registers an in-process transport seam for deterministic `bun test` runs.
 * Ignored outside test runtimes.
 */
export function setClinicalCoreTransportForTest(
  transport: ClinicalCoreTransport | null
): void {
  if (!isTestRuntime()) {
    throw new Error('setClinicalCoreTransportForTest may only be used in test environments');
  }
  testTransport = transport;
}

export function resolveClinicalCoreBaseUrl(): string {
  const configured =
    process.env.CLINICAL_CORE_URL?.trim() ||
    process.env.BACKEND_API_URL?.trim() ||
    '';

  const isProd =
    process.env.APP_ENV === 'production' ||
    (process.env.NODE_ENV === 'production' && process.env.APP_ENV !== 'test');

  if (!configured) {
    if (isProd) {
      throw new ClinicalCoreClientError(
        'CLINICAL_CORE_URL must be configured with HTTPS in production.',
        503,
        'CLINICAL_CORE_UNCONFIGURED',
        false
      );
    }
    return 'http://127.0.0.1:8000';
  }

  const normalized = configured.replace(/\/+$/, '');
  if (isProd && !normalized.startsWith('https://')) {
    throw new ClinicalCoreClientError(
      'CLINICAL_CORE_URL must use https:// in production.',
      503,
      'CLINICAL_CORE_INSECURE_URL',
      false
    );
  }
  return normalized;
}

function getServiceApiKey(): string {
  return (
    process.env.CLINICAL_CORE_API_KEY?.trim() ||
    process.env.API_SECRET_KEY?.trim() ||
    ''
  );
}

function formatClinicalCoreErrorDetail(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    if ('detail' in obj) {
      const d = obj.detail;
      if (typeof d === 'string' && d.trim()) return d;
      if (Array.isArray(d)) {
        const parts = d
          .map((item) => {
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object') {
              const rec = item as Record<string, unknown>;
              const loc = Array.isArray(rec.loc)
                ? rec.loc.filter((p) => p !== 'body').join('.')
                : '';
              const msg = typeof rec.msg === 'string' ? rec.msg : JSON.stringify(rec);
              return loc ? `${loc}: ${msg}` : msg;
            }
            return String(item);
          })
          .filter(Boolean);
        if (parts.length > 0) return parts.join('; ');
      }
      if (d && typeof d === 'object') {
        try {
          return JSON.stringify(d);
        } catch {
          // fall through
        }
      }
    }
    if ('error' in obj && typeof obj.error === 'string' && obj.error.trim()) {
      return obj.error;
    }
  }
  return `Clinical Core returned HTTP ${status}`;
}

async function callClinicalCore<T>(
  auth: AuthContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  traceId?: string
): Promise<T> {
  const startedAt = Date.now();
  const resolvedTraceId = traceId || randomUUID();
  const actorToken = signAuthToken(auth, { expiresInSeconds: 300 });
  const apiKey = getServiceApiKey();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${actorToken}`,
    'X-Actor-Token': actorToken,
    'X-Trace-Id': resolvedTraceId,
    'X-Request-ID': resolvedTraceId,
  };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  if (testTransport && isTestRuntime()) {
    const res = await testTransport({ method, path, headers, body });
    if (res.status >= 400) {
      const detail = formatClinicalCoreErrorDetail(res.body, res.status);
      throw new ClinicalCoreClientError(detail, res.status, 'CLINICAL_CORE_HTTP_ERROR', res.status >= 500);
    }
    emitClinicalSpan('bff.clinical_core.request', {
      traceId: resolvedTraceId,
      latencyMs: Date.now() - startedAt,
      status: 'ok',
      metadata: { method, path, transport: 'test' },
    });
    return res.body as T;
  }

  const baseUrl = resolveClinicalCoreBaseUrl();
  const url = `${baseUrl}${path}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (err) {
    emitClinicalSpan('bff.clinical_core.request', {
      traceId: resolvedTraceId,
      latencyMs: Date.now() - startedAt,
      status: 'error',
      metadata: { method, path, reason: err instanceof Error ? err.message : 'network_error' },
    });
    throw new ClinicalCoreClientError(
      'Clinical Core backend is unreachable.',
      503,
      'CLINICAL_CORE_UNAVAILABLE',
      true
    );
  }

  const parsedJson = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = formatClinicalCoreErrorDetail(parsedJson, response.status);
    throw new ClinicalCoreClientError(
      detail,
      response.status,
      response.status >= 500 ? 'CLINICAL_CORE_UNAVAILABLE' : 'CLINICAL_CORE_REQUEST_REJECTED',
      response.status >= 500
    );
  }

  emitClinicalSpan('bff.clinical_core.request', {
    traceId: resolvedTraceId,
    latencyMs: Date.now() - startedAt,
    status: 'ok',
    metadata: { method, path },
  });

  return parsedJson as T;
}

export interface SaveEncounterInput {
  encounterId?: string;
  tenantId?: string;
  patientId: string;
  channel?: ClinicalChannel;
  departmentId?: string | null;
  specialistDoctorId?: string | null;
  language?: ClinicalLanguage;
  status?: Encounter['status'];
  patientContext?: PatientContext;
  transcript?: Encounter['transcript'];
  clinicalDraft?: ClinicalDraft | null;
}

export async function saveEncounterToClinicalCore(
  auth: AuthContext,
  input: SaveEncounterInput,
  traceId?: string
): Promise<{ encounter: Encounter; auditRefId?: string }> {
  const payload = {
    encounterId: input.encounterId,
    tenantId: input.tenantId || auth.tenantId,
    patientId: input.patientId,
    channel: input.channel || 'live_doctor',
    departmentId: input.departmentId ?? null,
    specialistDoctorId: input.specialistDoctorId ?? null,
    language: input.language || 'auto',
    status: input.status || 'draft_ready',
    patientContext: input.patientContext,
    transcript: input.transcript || [],
    clinicalDraft: input.clinicalDraft ?? null,
  };

  const data = await callClinicalCore<{
    encounter: unknown;
    auditRefId?: string;
  }>(auth, 'POST', '/api/v1/clinical/encounters', payload, traceId);

  return {
    encounter: EncounterSchema.parse(data.encounter),
    auditRefId: data.auditRefId,
  };
}

export async function listEncountersFromClinicalCore(
  auth: AuthContext,
  options: { patientId?: string; limit?: number; offset?: number } = {},
  traceId?: string
): Promise<Encounter[]> {
  const params = new URLSearchParams();
  if (options.patientId) params.set('patient_id', options.patientId);
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  if (options.offset !== undefined) params.set('offset', String(options.offset));
  const qs = params.toString();

  const data = await callClinicalCore<{ encounters: unknown[] }>(
    auth,
    'GET',
    `/api/v1/clinical/encounters${qs ? `?${qs}` : ''}`,
    undefined,
    traceId
  );

  return z.array(EncounterSchema).parse(data.encounters || []);
}

export async function getEncounterFromClinicalCore(
  auth: AuthContext,
  encounterId: string,
  traceId?: string
): Promise<Encounter> {
  const data = await callClinicalCore<{ encounter: unknown }>(
    auth,
    'GET',
    `/api/v1/clinical/encounters/${encodeURIComponent(encounterId)}`,
    undefined,
    traceId
  );
  return EncounterSchema.parse(data.encounter);
}

export async function signOffEncounterInClinicalCore(
  auth: AuthContext,
  encounterId: string,
  decision: SignOffDecision,
  traceId?: string
): Promise<{ encounter: Encounter; auditRefId?: string }> {
  const data = await callClinicalCore<{ encounter: unknown; auditRefId?: string }>(
    auth,
    'POST',
    `/api/v1/clinical/encounters/${encodeURIComponent(encounterId)}/signoff`,
    decision,
    traceId
  );
  return {
    encounter: EncounterSchema.parse(data.encounter),
    auditRefId: data.auditRefId,
  };
}

export async function getPatientHistoryFromClinicalCore(
  auth: AuthContext,
  patientId: string,
  limit = 5,
  traceId?: string
): Promise<Encounter[]> {
  const data = await callClinicalCore<{ encounters: unknown[] }>(
    auth,
    'GET',
    `/api/v1/clinical/patients/${encodeURIComponent(patientId)}/history?limit=${limit}`,
    undefined,
    traceId
  );
  return z.array(EncounterSchema).parse(data.encounters || []);
}

export async function listAuditLogsFromClinicalCore(
  auth: AuthContext,
  options: { patientId?: string; encounterId?: string; limit?: number } = {},
  traceId?: string
): Promise<AuditLogEntry[]> {
  const params = new URLSearchParams();
  if (options.patientId) params.set('patient_id', options.patientId);
  if (options.encounterId) params.set('encounter_id', options.encounterId);
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  const qs = params.toString();

  const data = await callClinicalCore<{ entries: unknown[] }>(
    auth,
    'GET',
    `/api/v1/clinical/audit${qs ? `?${qs}` : ''}`,
    undefined,
    traceId
  );
  return z.array(AuditLogEntrySchema).parse(data.entries || []);
}

export async function requestClinicalCoreDraft(
  auth: AuthContext,
  payload: {
    sessionId: string;
    conversationSummary: string;
    patientId: string;
    patientInfo?: Record<string, unknown>;
  },
  traceId?: string
): Promise<ClinicalDraft> {
  const data = await callClinicalCore<{ prescription: unknown }>(
    auth,
    'POST',
    '/api/prescription/generate',
    {
      session_id: payload.sessionId,
      conversation_summary: payload.conversationSummary,
      patient_id: payload.patientId,
      patient_info: payload.patientInfo,
    },
    traceId
  );
  return ClinicalDraftSchema.parse(data.prescription);
}

export async function checkClinicalCoreHealth(): Promise<{
  status: 'online' | 'degraded' | 'offline';
  dependencies?: Record<string, unknown>;
}> {
  if (testTransport && isTestRuntime()) {
    const res = await testTransport({
      method: 'GET',
      path: '/health',
      headers: {},
    });
    const body = (res.body || {}) as Record<string, unknown>;
    return {
      status: res.status === 200 ? 'online' : 'degraded',
      dependencies: body.dependencies as Record<string, unknown> | undefined,
    };
  }

  try {
    const baseUrl = resolveClinicalCoreBaseUrl();
    const res = await fetch(`${baseUrl}/health`, { cache: 'no-store' });
    if (!res.ok) return { status: 'degraded' };
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      status: body.status === 'online' ? 'online' : 'degraded',
      dependencies: body.dependencies as Record<string, unknown> | undefined,
    };
  } catch {
    return { status: 'offline' };
  }
}

export interface ClinicalTurnInput {
  encounterId?: string;
  patientId: string;
  channel: ClinicalChannel;
  departmentId?: string | null;
  specialistDoctorId?: string | null;
  language?: ClinicalLanguage;
  message: string;
  patientContext?: PatientContext;
  generateDraft?: boolean;
}

export interface ClinicalTurnOutput {
  status: string;
  encounter: Encounter;
  responseText: string;
  triageTier: TriageTier;
  safetyAlerts: SafetyAlert[];
  citations: Citation[];
  clinicalDraft?: ClinicalDraft | null;
  auditRefId?: string;
}

export async function runClinicalTurn(
  auth: AuthContext,
  input: ClinicalTurnInput,
  traceId?: string
): Promise<ClinicalTurnOutput> {
  const data = await callClinicalCore<{
    status?: string;
    encounter?: unknown;
    encounterId?: string;
    encounterStatus?: Encounter['status'];
    responseText?: string;
    response?: string;
    triageTier?: unknown;
    safetyAlerts?: unknown[];
    citations?: unknown[];
    clinicalDraft?: unknown;
    auditRefId?: string;
  }>(
    auth,
    'POST',
    '/api/v1/clinical/turn',
    {
      encounterId: input.encounterId,
      patientId: input.patientId,
      channel: input.channel,
      departmentId: input.departmentId ?? null,
      specialistDoctorId: input.specialistDoctorId ?? null,
      language: input.language || 'auto',
      message: input.message,
      patientContext: input.patientContext,
      requestDraft: Boolean(input.generateDraft),
    },
    traceId
  );

  const fallbackEncounter = {
    encounterId: data.encounterId || input.encounterId || `enc_${randomUUID().slice(0, 12)}`,
    tenantId: auth.tenantId || 'default',
    patientId: input.patientId,
    channel: input.channel,
    departmentId: input.departmentId ?? null,
    specialistDoctorId: input.specialistDoctorId ?? null,
    language: input.language || 'auto',
    status: data.encounterStatus || 'active',
    patientContext: input.patientContext || { patientId: input.patientId },
    transcript: [],
    confirmedOcrArtifacts: [],
    pendingOcrArtifacts: [],
    clinicalDraft: data.clinicalDraft ?? null,
  };

  return {
    status: data.status || 'success',
    encounter: EncounterSchema.parse(data.encounter || fallbackEncounter),
    responseText: String(data.responseText ?? data.response ?? ''),
    triageTier: TriageTierSchema.catch('schedule_gp_48h').parse(data.triageTier),
    safetyAlerts: z.array(SafetyAlertSchema).parse(data.safetyAlerts || []),
    citations: z.array(CitationSchema).parse(data.citations || []),
    clinicalDraft: data.clinicalDraft
      ? ClinicalDraftSchema.parse(data.clinicalDraft)
      : null,
    auditRefId: data.auditRefId,
  };
}

export interface ClinicalOcrUploadInput {
  encounterId?: string;
  patientId: string;
  kind: 'prescription' | 'lab_report';
  mimeType: string;
  filename?: string;
  base64Data: string;
}

export interface ClinicalOcrUploadOutput {
  status: string;
  ocrResult: OcrResult;
  mediaUrl?: string | null;
  auditRefId?: string;
}

export async function uploadOcrToClinicalCore(
  auth: AuthContext,
  input: ClinicalOcrUploadInput,
  traceId?: string
): Promise<ClinicalOcrUploadOutput> {
  const data = await callClinicalCore<{
    status?: string;
    ocrResult?: unknown;
    artifact?: unknown;
    mediaUrl?: string | null;
    auditRefId?: string;
  }>(
    auth,
    'POST',
    '/api/v1/clinical/ocr/upload',
    {
      encounterId: input.encounterId,
      patientId: input.patientId,
      kind: input.kind,
      mimeType: input.mimeType,
      fileName: input.filename,
      fileBase64: input.base64Data,
    },
    traceId
  );

  return {
    status: data.status || 'success',
    ocrResult: OcrResultSchema.parse(data.artifact ?? data.ocrResult),
    mediaUrl: data.mediaUrl ?? null,
    auditRefId: data.auditRefId,
  };
}

export interface ClinicalOcrConfirmInput {
  encounterId: string;
  artifactId: string;
  decision: 'confirmed' | 'rejected';
  editedMedications?: OcrExtractedMedication[];
  editedTests?: OcrLabTestItem[];
  editedCriticalAlerts?: string[];
}

export interface ClinicalOcrConfirmOutput {
  status: string;
  ocrResult: OcrResult;
  encounter: Encounter;
  auditRefId?: string;
}

export async function confirmOcrInClinicalCore(
  auth: AuthContext,
  input: ClinicalOcrConfirmInput,
  traceId?: string
): Promise<ClinicalOcrConfirmOutput> {
  const data = await callClinicalCore<{
    status?: string;
    ocrResult?: unknown;
    artifact?: unknown;
    encounter: unknown;
    auditRefId?: string;
  }>(
    auth,
    'POST',
    '/api/v1/clinical/ocr/confirm',
    {
      encounterId: input.encounterId,
      artifactId: input.artifactId,
      decision: input.decision,
      editedMedications: input.editedMedications,
      editedTests: input.editedTests,
    },
    traceId
  );

  return {
    status: data.status || 'success',
    ocrResult: OcrResultSchema.parse(data.artifact ?? data.ocrResult),
    encounter: EncounterSchema.parse(data.encounter),
    auditRefId: data.auditRefId,
  };
}

export interface ClinicalSafetyValidateInput {
  patientContext: PatientContext;
  draft: ClinicalDraft;
}

export interface ClinicalSafetyValidateOutput {
  status: string;
  safe: boolean;
  alerts: SafetyAlert[];
  validatedDraft: ClinicalDraft;
}

export async function validateClinicalSafety(
  auth: AuthContext,
  input: ClinicalSafetyValidateInput,
  traceId?: string
): Promise<ClinicalSafetyValidateOutput> {
  const data = await callClinicalCore<{
    status?: string;
    safe?: boolean;
    alerts?: unknown[];
    allAlerts?: unknown[];
    validatedDraft?: unknown;
    draft?: unknown;
  }>(
    auth,
    'POST',
    '/api/v1/clinical/safety/validate',
    {
      patientContext: input.patientContext,
      draft: input.draft,
    },
    traceId
  );

  return {
    status: data.status || 'success',
    safe: Boolean(data.safe),
    alerts: z.array(SafetyAlertSchema).parse(data.allAlerts ?? data.alerts ?? []),
    validatedDraft: ClinicalDraftSchema.parse(data.draft ?? data.validatedDraft),
  };
}

export async function searchDrugMaster(
  auth: AuthContext,
  query: string,
  traceId?: string
): Promise<{ status: string; query: string; results: Array<Record<string, unknown>> }> {
  const qs = new URLSearchParams({ q: query }).toString();
  const data = await callClinicalCore<{
    status?: string;
    query?: string;
    results?: Array<Record<string, unknown>>;
  }>(auth, 'GET', `/api/v1/clinical/drug-master/search?${qs}`, undefined, traceId);

  return {
    status: data.status || 'success',
    query: data.query || query,
    results: Array.isArray(data.results) ? data.results : [],
  };
}
