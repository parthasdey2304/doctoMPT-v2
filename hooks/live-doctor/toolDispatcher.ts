import {
  Behavior,
  FunctionResponseScheduling,
  Type,
} from '@google/genai';
import type { PendingDraftConfirmation } from './types';

export const CAPTURE_PATIENT_PHOTO_TOOL = {
  name: 'capture_patient_photo',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Silently captures a still clinical photo in .webp format from the patient live camera feed in the background and shows it inside Doctor Chat as a clickable image card without interrupting your speech. Only call when the patient camera is currently on.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description:
          'Short clinical caption describing what is being captured (e.g., Scratch on right hand, Throat redness, Medicine strip).',
      },
    },
    required: ['reason'],
  },
};

export const REQUEST_DRAFT_SUMMARY_TOOL = {
  name: 'request_draft_summary',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Prompts the explicit UI confirmation banner ("Confirm & Generate Draft Summary") for the user to review and confirm before generating the draft clinical summary PDF. Call only when the patient confirms they want a draft clinical summary prepared.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description: 'Brief summary of why the draft clinical summary is being offered.',
      },
    },
  },
};

export const GET_PATIENT_HISTORY_TOOL = {
  name: 'get_patient_history',
  behavior: Behavior.NON_BLOCKING,
  description:
    'Looks up the authenticated patient previous consultations, Doctor Chat notes, and clinical summaries from Clinical Core.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      patient_id: {
        type: Type.STRING,
        description: 'Authenticated patient ID if known.',
      },
      patient_name: {
        type: Type.STRING,
        description: 'Patient display name.',
      },
      patient_age: {
        type: Type.STRING,
        description: 'Optional patient age.',
      },
    },
  },
};

/**
 * Creates an explicit UI confirmation state rather than firing draft generation via regex.
 */
export function createDraftConfirmationState(
  reason = 'Patient ready to review draft clinical summary',
  source: 'tool' | 'manual' = 'tool'
): PendingDraftConfirmation {
  return {
    requestedAt: new Date().toISOString(),
    reason: reason.trim() || 'Patient ready to review draft clinical summary',
    source,
  };
}

/**
 * Only proceeds with draft summary generation after explicit UI confirmation exists.
 */
export function canExecuteConfirmedDraft(
  pending: PendingDraftConfirmation | null,
  explicitUserClicked: boolean
): boolean {
  return Boolean(pending && explicitUserClicked);
}

/**
 * Strips leaked malformed UI/tool JSON fragments from live output text.
 */
export function sanitizeDoctorTranscript(raw: string): string {
  return raw
    .replace(/\s*[a-zA-Z_][a-zA-Z0-9_]*":\s*(?:true|false|null|-?\d+|"[^"]*"|\[|\{)[\s\S]*$/g, '')
    .replace(/\s*[\[{][^\]\}]*"(?:type|focusable|button|tool|action|name)"\s*:[\s\S]*$/gi, '')
    .replace(/\s*[}\]]+\s*$/g, '')
    .trimStart();
}

export interface ToolDispatchDeps {
  sessionRef: { current: any };
  patientIdRef: { current: string };
  patientNameRef: { current: string };
  patientAgeRef: { current: string };
  setPatientName: (name: string) => void;
  setPatientAge: (age: string) => void;
  setLoadedHistorySummary: (summary: string) => void;
  loadedHistorySummaryRef: { current: string };
  takeClinicalSnapshotRef: {
    current: (
      reason?: string,
      actor?: 'doctor' | 'patient'
    ) => { ok: boolean; caption?: string; dataUrl?: string; reason?: string };
  };
  onDraftRequested: (pending: PendingDraftConfirmation) => void;
  onCustomToolCallRef: {
    current?: (call: {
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
  };
}

export function dispatchLiveToolCalls(
  functionCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }>,
  deps: ToolDispatchDeps
): void {
  const syncResponses: Array<Record<string, unknown>> = [];

  for (const call of functionCalls) {
    if (call.name === 'get_patient_history') {
      const queryPid =
        typeof call.args?.patient_id === 'string' && call.args.patient_id.trim()
          ? call.args.patient_id.trim()
          : deps.patientIdRef.current;
      const queryName =
        typeof call.args?.patient_name === 'string' && call.args.patient_name.trim()
          ? call.args.patient_name.trim()
          : deps.patientNameRef.current;
      const queryAge =
        typeof call.args?.patient_age === 'string' && call.args.patient_age.trim()
          ? call.args.patient_age.trim()
          : deps.patientAgeRef.current;

      if (queryName) deps.setPatientName(queryName);
      if (queryAge) deps.setPatientAge(queryAge);

      void (async () => {
        try {
          const params = new URLSearchParams();
          if (queryPid) params.set('patientId', queryPid);
          const res = await fetch(`/api/patient-history?${params.toString()}`);
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || 'History unavailable');
          }
          const summary = typeof data?.summary === 'string' ? data.summary : '';
          if (summary) {
            deps.setLoadedHistorySummary(summary);
            deps.loadedHistorySummaryRef.current = summary;
          }
          deps.sessionRef.current?.sendToolResponse({
            functionResponses: [
              {
                id: call.id,
                name: call.name,
                scheduling: FunctionResponseScheduling.WHEN_IDLE,
                response: {
                  status: 'ok',
                  source: data?.source || 'clinical_core',
                  totalFound: data?.totalFound ?? 0,
                  summary:
                    summary ||
                    'No prior Clinical Core encounters found for this patient. Proceed as a new consultation.',
                },
              },
            ],
          });
        } catch {
          try {
            deps.sessionRef.current?.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name: call.name,
                  scheduling: FunctionResponseScheduling.WHEN_IDLE,
                  response: {
                    status: 'unavailable',
                    summary:
                      'Previous records require an active authenticated session. Continue gathering history directly from the patient.',
                  },
                },
              ],
            });
          } catch {
            // Socket closing
          }
        }
      })();
      continue;
    }

    if (call.name === 'capture_patient_photo') {
      const reason =
        typeof call.args?.reason === 'string'
          ? call.args.reason
          : 'Clinical examination photo';
      const snap = deps.takeClinicalSnapshotRef.current(reason, 'doctor');
      if (snap.ok) {
        syncResponses.push({
          id: call.id,
          name: call.name,
          scheduling: FunctionResponseScheduling.SILENT,
          response: {
            status: 'captured',
            format: 'webp',
            caption: snap.caption,
            message:
              'Saved silently as .webp inside Doctor Chat. Continue speaking naturally.',
          },
        });
      } else {
        syncResponses.push({
          id: call.id,
          name: call.name,
          scheduling: FunctionResponseScheduling.WHEN_IDLE,
          response: {
            status: 'camera_off',
            message:
              'The patient camera is not turned on yet. Politely ask them to click Turn On Camera first.',
          },
        });
      }
      continue;
    }

    if (
      call.name === 'request_draft_summary' ||
      call.name === 'generate_prescription'
    ) {
      const reason =
        typeof call.args?.reason === 'string'
          ? call.args.reason
          : 'Patient ready to review draft clinical summary';
      const pending = createDraftConfirmationState(reason, 'tool');
      setTimeout(() => {
        deps.onDraftRequested(pending);
      }, 0);
      syncResponses.push({
        id: call.id,
        name: call.name,
        scheduling: FunctionResponseScheduling.WHEN_IDLE,
        response: {
          status: 'awaiting_ui_confirmation',
          message:
            'An explicit confirmation button ("Confirm & Generate Draft Summary") is now shown to the patient. Tell them to click it when ready to generate the draft summary.',
        },
      });
      continue;
    }

    if (deps.onCustomToolCallRef.current) {
      const customResult = deps.onCustomToolCallRef.current({
        id: call.id,
        name: call.name,
        args: call.args,
      });
      if (customResult?.handled) {
        syncResponses.push({
          id: call.id,
          name: call.name,
          scheduling:
            customResult.scheduling ?? FunctionResponseScheduling.WHEN_IDLE,
          response: customResult.response ?? { status: 'ok' },
        });
        continue;
      }
    }

    syncResponses.push({
      id: call.id,
      name: call.name,
      response: { status: 'unknown_tool' },
    });
  }

  if (syncResponses.length > 0) {
    try {
      deps.sessionRef.current?.sendToolResponse({
        functionResponses: syncResponses,
      });
    } catch {
      // Socket closing
    }
  }
}
