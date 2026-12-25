import { createSign } from 'crypto';
import type { PrescriptionData, SavedConsultation, TranscriptItem } from '@/types/consultation';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

interface ServiceAccountCreds {
  project_id?: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;
let cachedServiceAccount: ServiceAccountCreds | null | undefined = undefined;

function getServiceAccount(): ServiceAccountCreds | null {
  if (cachedServiceAccount !== undefined) return cachedServiceAccount;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    cachedServiceAccount = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as ServiceAccountCreds;
    if (parsed.client_email && parsed.private_key) {
      cachedServiceAccount = {
        ...parsed,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
      };
      return cachedServiceAccount;
    }
  } catch {
    // Also support base64-encoded JSON in env vars
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded) as ServiceAccountCreds;
      if (parsed.client_email && parsed.private_key) {
        cachedServiceAccount = {
          ...parsed,
          private_key: parsed.private_key.replace(/\\n/g, '\n'),
        };
        return cachedServiceAccount;
      }
    } catch {
      cachedServiceAccount = null;
      return null;
    }
  }
  cachedServiceAccount = null;
  return null;
}

export function getFirebaseProjectId(): string | undefined {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    getServiceAccount()?.project_id ||
    undefined
  );
}

export function getFirebaseApiKey(): string | undefined {
  return (
    process.env.FIREBASE_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
    undefined
  );
}

export function isFirebaseConfigured(): boolean {
  const projectId = getFirebaseProjectId();
  if (!projectId) return false;
  return Boolean(getServiceAccount() || getFirebaseApiKey());
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(sa: ServiceAccountCreds): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > nowSec + 120) {
    return cachedAccessToken.token;
  }

  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firebase OAuth token exchange failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: nowSec + (data.expires_in ?? 3600),
  };
  return cachedAccessToken.token;
}

async function firestoreFetch(
  relativePath: string,
  init: RequestInit = {}
): Promise<Response> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is not configured');
  }

  const sa = getServiceAccount();
  const apiKey = getFirebaseApiKey();
  const sep = relativePath.includes('?') ? '&' : '?';
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents${relativePath}`;

  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let url = baseUrl;
  if (sa) {
    const token = await getGoogleAccessToken(sa);
    headers.set('Authorization', `Bearer ${token}`);
  } else if (apiKey) {
    url = `${baseUrl}${sep}key=${encodeURIComponent(apiKey)}`;
  } else {
    throw new Error('Neither FIREBASE_SERVICE_ACCOUNT_JSON nor FIREBASE_API_KEY is configured');
  }

  return fetch(url, { ...init, headers, cache: 'no-store' });
}

function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function fromFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    return (value.arrayValue.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in value) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function docToObject(doc: FirestoreDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function extractDocId(docName?: string): string {
  if (!docName) return '';
  const parts = docName.split('/');
  return parts[parts.length - 1] || '';
}

function objectToFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

/**
 * Save a consultation record into Cloud Firestore.
 * Stores metadata + prescription in `consultations/{id}` and each transcript turn
 * (including `.webp` imagePreview data URLs) in `consultations/{id}/transcripts/{turnIndex}`
 * so multiple clinical photos never exceed Firestore's 1 MiB document size limit.
 */
export async function saveConsultationToFirestore(
  record: SavedConsultation
): Promise<{ id: string; createdAt: string }> {
  const docId = record.id;
  const createdAt = record.createdAt || new Date().toISOString();

  const consultationData: Record<string, unknown> = {
    id: docId,
    createdAt,
    patientName: record.patientName || 'Demo Patient',
    patientAge: record.patientAge || 'Not specified',
    primaryCondition: record.primaryCondition || 'General Consultation',
    chiefComplaint: record.chiefComplaint || record.primaryCondition || 'General Consultation',
    symptoms: Array.isArray(record.symptoms) ? record.symptoms : [],
    clinicalImpression: record.clinicalImpression || '',
    doctorNotes: record.doctorNotes || '',
    clinicalPrompt: record.clinicalPrompt || null,
    language: record.language || 'Doctor will understand',
    voiceProfile: record.voiceProfile || 'Charon',
    audioDevice: record.audioDevice || 'Default Microphone',
    clientIp: record.clientIp || '',
    userAgent: record.userAgent || '',
    status: record.status || 'completed',
    turnCount: Array.isArray(record.transcript) ? record.transcript.length : 0,
    photoCount: Array.isArray(record.transcript)
      ? record.transcript.filter((t) => Boolean(t.imagePreview)).length
      : 0,
    prescription: record.prescription || null,
    physicalPrescription: record.physicalPrescription || null,
    labReport: record.labReport || null,
  };

  const docRes = await firestoreFetch(
    `/consultations/${encodeURIComponent(docId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ fields: objectToFields(consultationData) }),
    }
  );

  if (!docRes.ok) {
    const errText = await docRes.text().catch(() => '');
    throw new Error(`Firestore failed to save consultation (${docRes.status}): ${errText.slice(0, 300)}`);
  }

  // Write each transcript turn (including .webp images) into its own subcollection document
  const turns = Array.isArray(record.transcript) ? record.transcript : [];
  const WRITE_CONCURRENCY = 8;
  for (let i = 0; i < turns.length; i += WRITE_CONCURRENCY) {
    const slice = turns.slice(i, i + WRITE_CONCURRENCY);
    await Promise.all(
      slice.map(async (turn, offset) => {
        const turnIndex = i + offset;
        const turnId = String(turnIndex).padStart(5, '0');
        const turnData: Record<string, unknown> = {
          id: turn.id || `turn_${turnId}`,
          turnIndex,
          role: turn.role === 'doctor' ? 'doctor' : 'patient',
          text: typeof turn.text === 'string' && turn.text.trim() ? turn.text : '[No dialogue]',
          timestamp: turn.timestamp || '',
          imagePreview: turn.imagePreview || null,
          imageFormat: turn.imageFormat || null,
          imageCaption: turn.imageCaption || null,
        };

        const turnRes = await firestoreFetch(
          `/consultations/${encodeURIComponent(docId)}/transcripts/${encodeURIComponent(turnId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ fields: objectToFields(turnData) }),
          }
        );

        if (!turnRes.ok) {
          const errText = await turnRes.text().catch(() => '');
          throw new Error(
            `Firestore failed to save transcript turn ${turnIndex} (${turnRes.status}): ${errText.slice(0, 200)}`
          );
        }
      })
    );
  }

  return { id: docId, createdAt };
}

/**
 * List saved consultations from Cloud Firestore (newest first),
 * joining each consultation's `transcripts` subcollection including `.webp` photos.
 */
export async function listConsultationsFromFirestore(): Promise<SavedConsultation[]> {
  const listRes = await firestoreFetch('/consultations?pageSize=100');
  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => '');
    throw new Error(`Firestore failed to list consultations (${listRes.status}): ${errText.slice(0, 300)}`);
  }

  const listJson = (await listRes.json()) as { documents?: FirestoreDocument[] };
  const docs = listJson.documents || [];

  const consultations = await Promise.all(
    docs.map(async (doc) => {
      const data = docToObject(doc);
      const id = String(data.id || extractDocId(doc.name));

      // Fetch transcript turns (and .webp photos) from subcollection
      let transcript: TranscriptItem[] = [];
      try {
        const turnsRes = await firestoreFetch(
          `/consultations/${encodeURIComponent(id)}/transcripts?pageSize=300`
        );
        if (turnsRes.ok) {
          const turnsJson = (await turnsRes.json()) as { documents?: FirestoreDocument[] };
          const turnDocs = turnsJson.documents || [];
          transcript = turnDocs
            .map((td) => {
              const t = docToObject(td);
              const item: TranscriptItem & { _turnIndex: number } = {
                id: String(t.id || extractDocId(td.name)),
                role: t.role === 'doctor' ? 'doctor' : 'patient',
                text: String(t.text || ''),
                timestamp: String(t.timestamp || ''),
                _turnIndex: typeof t.turnIndex === 'number' ? t.turnIndex : 0,
              };
              if (typeof t.imagePreview === 'string' && t.imagePreview) {
                item.imagePreview = t.imagePreview;
              }
              if (t.imageFormat === 'webp' || t.imageFormat === 'jpeg' || t.imageFormat === 'png') {
                item.imageFormat = t.imageFormat;
              }
              if (typeof t.imageCaption === 'string' && t.imageCaption) {
                item.imageCaption = t.imageCaption;
              }
              return item;
            })
            .sort((a, b) => a._turnIndex - b._turnIndex)
            .map(({ _turnIndex, ...rest }) => rest);
        }
      } catch {
        transcript = [];
      }

      const rawRx = data.prescription as PrescriptionData | null | undefined;
      const prescription: PrescriptionData | undefined = rawRx && typeof rawRx === 'object' ? rawRx : undefined;

      const record: SavedConsultation = {
        id,
        createdAt: String(data.createdAt || doc.createTime || new Date().toISOString()),
        patientName: String(data.patientName || 'Demo Patient'),
        patientAge: String(data.patientAge || 'Not specified'),
        primaryCondition: String(data.primaryCondition || data.chiefComplaint || 'General Consultation'),
        chiefComplaint: String(data.chiefComplaint || data.primaryCondition || 'General Consultation'),
        symptoms: Array.isArray(data.symptoms) ? (data.symptoms as string[]) : [],
        clinicalImpression: typeof data.clinicalImpression === 'string' ? data.clinicalImpression : undefined,
        doctorNotes: typeof data.doctorNotes === 'string' ? data.doctorNotes : undefined,
        clinicalPrompt: typeof data.clinicalPrompt === 'string' ? data.clinicalPrompt : undefined,
        language: typeof data.language === 'string' ? data.language : undefined,
        voiceProfile: typeof data.voiceProfile === 'string' ? data.voiceProfile : undefined,
        audioDevice: typeof data.audioDevice === 'string' ? data.audioDevice : undefined,
        clientIp: typeof data.clientIp === 'string' ? data.clientIp : undefined,
        userAgent: typeof data.userAgent === 'string' ? data.userAgent : undefined,
        status: typeof data.status === 'string' ? data.status : 'completed',
        transcript,
        prescription,
        physicalPrescription: data.physicalPrescription
          ? (data.physicalPrescription as SavedConsultation['physicalPrescription'])
          : undefined,
        labReport: data.labReport ? (data.labReport as SavedConsultation['labReport']) : undefined,
      };

      return record;
    })
  );

  consultations.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return consultations;
}
