import type { PrescriptionData, SavedConsultation, TranscriptItem } from '@/types/consultation';

export interface CompactChatTurn {
  role: 'doctor' | 'patient';
  text: string;
  timestamp?: string;
  imageCaption?: string;
  imageFormat?: string;
}

const GENERIC_PATIENT_NAMES = new Set([
  '',
  'demo patient',
  'patient',
  'unknown',
  'anonymous',
  'guest',
  'user',
  'not specified',
]);

function normalizeText(value?: string | null): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumericAge(age?: string | null): number | null {
  if (!age) return null;
  const match = String(age).match(/\d{1,3}/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) && num > 0 && num <= 125 ? num : null;
}

/**
 * Matches past Firebase Firestore consultations for a patient using their name
 * and optional age. Ignores generic placeholders like "Demo Patient".
 */
export function matchConsultationsByPatient(
  consultations: SavedConsultation[],
  name: string,
  age?: string | null,
  options: { excludeId?: string; limit?: number } = {}
): SavedConsultation[] {
  const normQueryName = normalizeText(name);
  if (!normQueryName || GENERIC_PATIENT_NAMES.has(normQueryName)) {
    return [];
  }

  const queryTokens = normQueryName.split(' ').filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return [];

  const queryAge = parseNumericAge(age);
  const limit = options.limit ?? 5;

  const scored = consultations
    .filter((c) => !options.excludeId || c.id !== options.excludeId)
    .map((c) => {
      const candidateName = normalizeText(c.patientName || c.prescription?.patientName);
      if (!candidateName || GENERIC_PATIENT_NAMES.has(candidateName)) {
        return { record: c, score: 0 };
      }

      let score = 0;
      if (candidateName === normQueryName) {
        score += 100;
      } else if (candidateName.includes(normQueryName) || normQueryName.includes(candidateName)) {
        score += 75;
      } else {
        const candidateTokens = candidateName.split(' ').filter((t) => t.length >= 2);
        const overlap = queryTokens.filter((t) => candidateTokens.includes(t));
        if (overlap.length === 0) {
          return { record: c, score: 0 };
        }
        // Require either first-name match or multi-token overlap
        if (overlap.length >= 2 || queryTokens[0] === candidateTokens[0]) {
          score += overlap.length * 30;
        } else {
          return { record: c, score: 0 };
        }
      }

      if (queryAge !== null) {
        const candidateAge = parseNumericAge(c.patientAge || c.prescription?.patientAge);
        if (candidateAge !== null) {
          const diff = Math.abs(candidateAge - queryAge);
          if (diff === 0) score += 35;
          else if (diff <= 1) score += 20;
          else if (diff > 5) score -= 45;
        }
      }

      return { record: c, score };
    })
    .filter((item) => item.score >= 50)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return new Date(b.record.createdAt).getTime() - new Date(a.record.createdAt).getTime();
    });

  return scored.slice(0, limit).map((item) => item.record);
}

/**
 * Formats a compact, doctor-ready memory block of past Firebase Firestore consultations
 * including symptoms, Doctor Chat highlights, `.webp` clinical photo captions, and prescriptions.
 */
export function formatPatientHistoryForDoctor(
  matches: SavedConsultation[],
  maxTurnsPerVisit = 8
): string {
  if (!matches || matches.length === 0) {
    return '';
  }

  const sections = matches.map((record, idx) => {
    const dateLabel = record.createdAt
      ? new Date(record.createdAt).toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : 'Previous visit';

    const lines: string[] = [
      `Visit #${idx + 1} (${dateLabel}) — Patient: ${record.patientName || 'Unknown'}, Age: ${record.patientAge || 'Not specified'}`,
      `Chief Complaint / Condition: ${record.chiefComplaint || record.primaryCondition || 'General Consultation'}`,
    ];

    if (record.symptoms && record.symptoms.length > 0) {
      lines.push(`Reported Symptoms: ${record.symptoms.join(', ')}`);
    }
    if (record.clinicalImpression) {
      lines.push(`Clinical Impression: ${record.clinicalImpression.slice(0, 300)}`);
    }

    const photoTurns = (record.transcript || []).filter((t) => Boolean(t.imageCaption || t.imagePreview));
    if (photoTurns.length > 0) {
      const captions = photoTurns
        .map((t) => `${t.imageCaption || 'Clinical photo'} (.${t.imageFormat || 'webp'})`)
        .join('; ');
      lines.push(`Saved Clinical Photos: ${captions}`);
    }

    if (record.prescription) {
      const rx = record.prescription;
      const medSummary = (rx.medications || [])
        .map((m) => [m.brandName || m.name, m.dosage, m.frequency, m.duration].filter(Boolean).join(' '))
        .filter(Boolean)
        .join('; ');
      if (medSummary) {
        lines.push(`Previous Prescription (${rx.referenceCode || 'Rx'}): ${medSummary}`);
      }
      if (rx.recommendedTests && rx.recommendedTests.length > 0) {
        lines.push(`Recommended Tests: ${rx.recommendedTests.join(', ')}`);
      }
      if (rx.followUp) {
        lines.push(`Follow-up Advice: ${rx.followUp}`);
      }
    }

    const recentChat = (record.transcript || []).slice(-maxTurnsPerVisit);
    if (recentChat.length > 0) {
      lines.push('Doctor Chat Excerpt:');
      for (const turn of recentChat) {
        const speaker = turn.role === 'doctor' ? 'Doctor' : 'Patient';
        const photoTag = turn.imageCaption ? ` [Photo (.${turn.imageFormat || 'webp'}): ${turn.imageCaption}]` : '';
        const text = (turn.text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
        lines.push(`  - ${speaker}: ${text}${photoTag}`);
      }
    }

    return lines.join('\n');
  });

  return [
    `PATIENT PAST MEDICAL HISTORY FROM FIREBASE FIRESTORE (${matches.length} matched visit${matches.length === 1 ? '' : 's'}):`,
    ...sections,
    'Use this history intelligently: greet returning patients warmly by remembering their previous visit, connect any common/recurring symptoms or prior prescriptions to what they report today, and ask how they responded to earlier medicines if relevant.',
  ].join('\n\n');
}

/**
 * Formats the CURRENT active Doctor Chat transcript (plus prescription & identity)
 * so the doctor retains 100% continuity after a disconnect or reconnect.
 */
export function buildChatReconnectContext(
  messages: CompactChatTurn[],
  options: {
    patientName?: string;
    patientAge?: string;
    prescription?: PrescriptionData | null;
    maxTurns?: number;
  } = {}
): string {
  const maxTurns = options.maxTurns ?? 40;
  const trimmed = (messages || []).slice(-maxTurns);
  if (trimmed.length === 0 && !options.prescription) {
    return '';
  }

  const headerLines: string[] = [
    'CURRENT CONSULTATION MEMORY (ACTIVE DOCTOR CHAT SO FAR — PRESERVE THIS CONTINUITY ACROSS RECONNECTS):',
  ];
  if (options.patientName) {
    headerLines.push(`Patient Name: ${options.patientName}`);
  }
  if (options.patientAge) {
    headerLines.push(`Patient Age: ${options.patientAge}`);
  }

  const transcriptLines = trimmed.map((m) => {
    const speaker = m.role === 'doctor' ? 'Doctor' : 'Patient';
    const timePart = m.timestamp ? ` (${m.timestamp})` : '';
    const photoTag = m.imageCaption
      ? ` [Saved clinical photo (.${m.imageFormat || 'webp'}): ${m.imageCaption}]`
      : '';
    const text = (m.text || '').replace(/\s+/g, ' ').trim().slice(0, 420);
    return `- ${speaker}${timePart}: ${text}${photoTag}`;
  });

  const footerLines: string[] = [];
  if (options.prescription) {
    const rx = options.prescription;
    const meds = (rx.medications || [])
      .map((m) => [m.brandName || m.name, m.dosage, m.frequency].filter(Boolean).join(' '))
      .filter(Boolean)
      .join('; ');
    footerLines.push(
      `Prescription already generated in this chat (${rx.referenceCode || 'Rx'}): ${meds || rx.chiefComplaint || 'Ready'}`
    );
  }
  footerLines.push(
    'IMPORTANT: You DO have the full record of this conversation above. If the patient asks what they told you before reconnecting, summarize their exact symptoms and points from above accurately. Never claim you lost the previous symptoms.'
  );

  return [...headerLines, ...transcriptLines, ...footerLines].join('\n');
}

/**
 * Formats a resumed SavedConsultation record from /records so Live Doctor
 * opens with full knowledge of the earlier visit.
 */
export function buildResumedRecordContext(record: SavedConsultation): string {
  return formatPatientHistoryForDoctor([record], 20);
}

/**
 * Converts SavedConsultation transcript items into Live Doctor chat shape.
 */
export function normalizeResumedTranscript(
  transcript: TranscriptItem[] = []
): Array<{
  id: string;
  role: 'doctor' | 'patient';
  text: string;
  timestamp: string;
  imagePreview?: string;
  imageFormat?: 'webp' | 'jpeg' | 'png';
  imageCaption?: string;
}> {
  return transcript.map((item, idx) => ({
    id: item.id || `resumed_${idx}_${Date.now()}`,
    role: item.role === 'doctor' ? 'doctor' : 'patient',
    text: item.text || '',
    timestamp: item.timestamp || '',
    ...(item.imagePreview ? { imagePreview: item.imagePreview } : {}),
    ...(item.imageFormat === 'webp' || item.imageFormat === 'jpeg' || item.imageFormat === 'png'
      ? { imageFormat: item.imageFormat }
      : {}),
    ...(item.imageCaption ? { imageCaption: item.imageCaption } : {}),
  }));
}
