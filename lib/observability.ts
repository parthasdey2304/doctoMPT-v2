import { randomUUID } from 'crypto';

const SENSITIVE_KEY_PATTERNS = [
  'patientname',
  'displayname',
  'fullname',
  'name',
  'transcript',
  'dialogue',
  'message',
  'text',
  'email',
  'phone',
  'mobile',
  'ip',
  'clientip',
  'useragent',
  'imagepreview',
  'filebase64',
  'imagebase64',
  'authorization',
  'token',
  'secret',
  'apikey',
  'password',
];

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,}\d)/g;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const DATA_URL_RE = /data:[^;]+;base64,[A-Za-z0-9+/=]+/gi;

export function redactPhiString(value: string): string {
  return value
    .replace(DATA_URL_RE, '[REDACTED_BASE64]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(IPV4_RE, '[REDACTED_IP]')
    .replace(PHONE_RE, '[REDACTED_PHONE]');
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized === pattern || normalized.endsWith(pattern));
}

export function redactPhi(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[REDACTED_DEPTH]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    if (value.length > 512 && /^[A-Za-z0-9+/=]+$/.test(value.slice(0, 128))) {
      return '[REDACTED_BASE64_BLOB]';
    }
    return redactPhiString(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactPhi(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) {
        out[k] = '[REDACTED_PHI]';
      } else {
        out[k] = redactPhi(v, depth + 1);
      }
    }
    return out;
  }

  return '[REDACTED]';
}

export interface ClinicalTelemetryAttributes {
  traceId?: string;
  encounterId?: string | null;
  channel?: string | null;
  modelVersion?: string | null;
  promptVersion?: string | null;
  ragDocIds?: string[];
  latencyMs?: number;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  costUsd?: number;
  status?: 'ok' | 'error';
  metadata?: Record<string, unknown>;
}

export interface TelemetryEvent {
  eventName: string;
  timestamp: string;
  traceId: string;
  spanId: string;
  attributes: {
    trace_id: string;
    encounter_id: string | null;
    channel: string | null;
    model_version: string | null;
    prompt_version: string | null;
    rag_doc_ids: string[];
    latency_ms: number | null;
    token_usage: Record<string, number> | null;
    cost_usd: number | null;
    status: 'ok' | 'error';
    metadata: Record<string, unknown>;
  };
}

const telemetrySink: TelemetryEvent[] = [];

export function emitClinicalSpan(
  eventName: string,
  attrs: ClinicalTelemetryAttributes = {}
): TelemetryEvent {
  const traceId = attrs.traceId || randomUUID();
  const spanId = randomUUID().slice(0, 16);

  const event: TelemetryEvent = {
    eventName,
    timestamp: new Date().toISOString(),
    traceId,
    spanId,
    attributes: {
      trace_id: traceId,
      encounter_id: attrs.encounterId ?? null,
      channel: attrs.channel ?? null,
      model_version: attrs.modelVersion ?? null,
      prompt_version: attrs.promptVersion ?? null,
      rag_doc_ids: Array.isArray(attrs.ragDocIds) ? attrs.ragDocIds : [],
      latency_ms: typeof attrs.latencyMs === 'number' ? attrs.latencyMs : null,
      token_usage: attrs.tokenUsage
        ? (redactPhi(attrs.tokenUsage) as Record<string, number>)
        : null,
      cost_usd: typeof attrs.costUsd === 'number' ? attrs.costUsd : null,
      status: attrs.status ?? 'ok',
      metadata: attrs.metadata
        ? (redactPhi(attrs.metadata) as Record<string, unknown>)
        : {},
    },
  };

  if (process.env.NODE_ENV === 'test' || process.env.BUN_TEST === '1') {
    telemetrySink.push(event);
    if (telemetrySink.length > 500) {
      telemetrySink.shift();
    }
  } else {
    console.info(JSON.stringify({ otel_span: event }));
  }

  return event;
}

export function getRecordedSpansForTest(): TelemetryEvent[] {
  return [...telemetrySink];
}

export function clearRecordedSpansForTest(): void {
  telemetrySink.length = 0;
}
