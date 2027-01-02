import { describe, expect, test } from 'bun:test';
import {
  REQUEST_DRAFT_SUMMARY_TOOL,
  canExecuteConfirmedDraft,
  createDraftConfirmationState,
  dispatchLiveToolCalls,
  sanitizeDoctorTranscript,
} from '../hooks/live-doctor/toolDispatcher';
import type { PendingDraftConfirmation } from '../hooks/live-doctor/types';

describe('Explicit Draft Summary Confirmation Gating (Replaces Regex Auto-Rx)', () => {
  test('REQUEST_DRAFT_SUMMARY_TOOL prompts explicit UI confirmation instead of auto-generating Rx', () => {
    expect(REQUEST_DRAFT_SUMMARY_TOOL.name).toBe('request_draft_summary');
  });

  test('canExecuteConfirmedDraft strictly blocks execution until pending confirmation AND explicit user click', () => {
    expect(canExecuteConfirmedDraft(null, false)).toBe(false);
    expect(canExecuteConfirmedDraft(null, true)).toBe(false);

    const pending = createDraftConfirmationState('Patient confirmed readiness', 'tool');
    expect(pending.source).toBe('tool');
    expect(pending.reason).toBe('Patient confirmed readiness');

    // Tool call alone MUST NOT fire draft generation
    expect(canExecuteConfirmedDraft(pending, false)).toBe(false);

    // Only explicit user UI click confirms and unlocks draft generation
    expect(canExecuteConfirmedDraft(pending, true)).toBe(true);
  });

  test('dispatchLiveToolCalls routes request_draft_summary and generate_prescription to pendingDraftConfirmation', () => {
    const toolResponses: Array<Record<string, unknown>> = [];
    const requested: PendingDraftConfirmation[] = [];

    dispatchLiveToolCalls(
      [
        {
          id: 'call-1',
          name: 'request_draft_summary',
          args: { reason: 'Patient finished describing fever symptoms' },
        },
        {
          id: 'call-2',
          name: 'generate_prescription',
          args: { reason: 'Legacy alias routed to UI confirmation' },
        },
      ],
      {
        sessionRef: {
          current: {
            sendToolResponse: (payload: Record<string, unknown>) => {
              toolResponses.push(payload);
            },
          },
        },
        patientIdRef: { current: 'pat_demo_1' },
        patientNameRef: { current: 'Demo Patient' },
        patientAgeRef: { current: '30' },
        setPatientName: () => {},
        setPatientAge: () => {},
        setLoadedHistorySummary: () => {},
        loadedHistorySummaryRef: { current: '' },
        takeClinicalSnapshotRef: {
          current: () => ({ ok: false, reason: 'camera_off' }),
        },
        onDraftRequested: (pending) => {
          requested.push(pending);
        },
        onCustomToolCallRef: { current: undefined },
      }
    );

    expect(toolResponses.length).toBe(1);
    const responses = (toolResponses[0] as { functionResponses: Array<{ response: { status: string } }> })
      .functionResponses;
    expect(responses.length).toBe(2);
    expect(responses[0].response.status).toBe('awaiting_ui_confirmation');
    expect(responses[1].response.status).toBe('awaiting_ui_confirmation');
  });

  test('sanitizeDoctorTranscript strips leaked UI/tool JSON suffixes', () => {
    const dirty = 'I have noted your symptoms. focusable": false}], "type": "Button"}';
    expect(sanitizeDoctorTranscript(dirty)).toBe('I have noted your symptoms.');
  });
});
