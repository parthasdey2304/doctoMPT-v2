import type { PrescriptionData, SavedConsultation, TranscriptItem } from '@/types/consultation';

export interface CompactChatTurn {
  role: 'doctor' | 'patient';
  text: string;
  timestamp?: string;
  imageCaption?: string;
  imageFormat?: string;
}

/**
 * Strictly matches past consultations belonging to the authenticated `patientId`.
 * NEVER falls back to fuzzy name/age matching across different patients.
 */
export function matchConsultationsByPatient(
  consultations: SavedConsultation[],
  patientId: string,
  options: { excludeId?: string; limit?: number } = {}
): SavedConsultation[] {
  const targetPatientId = (patientId || '').trim();
  if (!targetPatientId) {
    return [];
  }

  const limit = options.limit ?? 5;

  return (consultations || [])
    .filter((c) => !options.excludeId || c.id !== options.excludeId)
    .filter((c) => {
      const recordPatientId = (c.patientId || c.prescription?.patientId || '').trim();
      return Boolean(recordPatientId) && recordPatientId === targetPatientId;
    })
    .sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    )
    .slice(0, limit);
}

/**
 * Formats a compact, doctor-ready memory block of authenticated patient consultations
 * including symptoms, Doctor Chat highlights, `.webp` clinical photo captions, and drafts.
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
      `Visit #${idx + 1} (${dateLabel}) — Patient ID: ${record.patientId || 'Authenticated'}, Name: ${record.patientName || 'Unknown'}, Age: ${record.patientAge || 'Unknown'}`,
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
        lines.push(`Previous Draft/Prescription (${rx.referenceCode || 'Rx'}): ${medSummary}`);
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
    `AUTHENTICATED PATIENT PAST MEDICAL HISTORY (${matches.length} matched visit${matches.length === 1 ? '' : 's'}):`,
    ...sections,
    'Use this history intelligently: greet returning patients warmly by remembering their previous visit, connect any recurring symptoms or prior medications to what they report today, and check treatment response.',
  ].join('\n\n');
}

/**
 * Formats the CURRENT active Doctor Chat transcript (plus draft & identity)
 * so clinical continuity is preserved across reconnects.
 */
export function buildChatReconnectContext(
  messages: CompactChatTurn[],
  options: {
    patientId?: string;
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
    'CURRENT CONSULTATION MEMORY (ACTIVE CLINICAL CHAT SO FAR — PRESERVE CONTINUITY ACROSS RECONNECTS):',
  ];
  if (options.patientId) {
    headerLines.push(`Authenticated Patient ID: ${options.patientId}`);
  }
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
      `Draft summary generated in this chat (${rx.referenceCode || 'Draft'}): ${meds || rx.chiefComplaint || 'Ready'}`
    );
  }
  footerLines.push(
    'IMPORTANT: You DO have the full record of this conversation above. If the patient asks what they told you before reconnecting, summarize their exact symptoms and points from above accurately.'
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
