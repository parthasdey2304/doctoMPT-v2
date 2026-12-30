'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FlaskConical,
  Loader2,
  Pill,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Encounter,
  OcrExtractedMedication,
  OcrLabTestItem,
  OcrResult,
} from '@/lib/schemas/clinical-core';

interface VerifiedOcrReviewModalProps {
  ocrResult: OcrResult;
  encounterId: string;
  mediaPreviewUrl?: string | null;
  filename?: string;
  onConfirmed: (confirmed: OcrResult, encounter?: Encounter) => void;
  onRejected: (rejected: OcrResult, encounter?: Encounter) => void;
  onClose: () => void;
}

function ConfidenceBadge({ score }: { score?: number | null }) {
  const val = typeof score === 'number' ? score : 0;
  const pct = Math.round(val * 100);
  const style =
    val >= 0.85
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
      : val >= 0.65
      ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
      : 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700';

  return (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${style}`}>
      {pct}% conf
    </span>
  );
}

export function VerifiedOcrReviewModal({
  ocrResult,
  encounterId,
  mediaPreviewUrl,
  filename,
  onConfirmed,
  onRejected,
  onClose,
}: VerifiedOcrReviewModalProps) {
  const [medications, setMedications] = useState<OcrExtractedMedication[]>(() =>
    ocrResult.kind === 'prescription' ? ocrResult.medications : []
  );
  const [tests, setTests] = useState<OcrLabTestItem[]>(() =>
    ocrResult.kind === 'lab_report' ? ocrResult.tests : []
  );
  const [criticalAlerts, setCriticalAlerts] = useState<string[]>(() =>
    ocrResult.kind === 'lab_report' ? ocrResult.criticalAlerts : []
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPdf = ocrResult.mimeType === 'application/pdf';

  const submitDecision = async (decision: 'confirmed' | 'rejected') => {
    setError(null);
    setIsSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        encounterId,
        artifactId: ocrResult.artifactId,
        decision,
      };
      if (decision === 'confirmed') {
        if (ocrResult.kind === 'prescription') {
          payload.editedMedications = medications;
        } else {
          payload.editedTests = tests;
          payload.editedCriticalAlerts = criticalAlerts;
        }
      }

      const res = await fetch('/api/clinical-core/ocr/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to submit OCR verification decision');
      }

      const updatedResult = (data?.ocrResult || {
        ...ocrResult,
        verificationStatus: decision,
      }) as OcrResult;
      const updatedEncounter = data?.encounter as Encounter | undefined;

      if (decision === 'confirmed') {
        onConfirmed(updatedResult, updatedEncounter);
      } else {
        onRejected(updatedResult, updatedEncounter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Verify Extracted Medical Document"
    >
      <div className="w-full max-w-6xl h-[90vh] max-h-[820px] rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {ocrResult.kind === 'prescription' ? (
              <Pill className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0" />
            ) : (
              <FlaskConical className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  Verify Extracted {ocrResult.kind === 'prescription' ? 'Prescription' : 'Lab Report'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700">
                  {ocrResult.verificationStatus}
                </span>
                <ConfidenceBadge score={ocrResult.overallConfidence} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                {filename || ocrResult.objectKey} · {ocrResult.pageCount} page(s) · Review side-by-side before adding to clinical context
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 cursor-pointer"
            aria-label="Close OCR verification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Warning Banner */}
        <div className="px-5 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Extracted values are <strong>unverified</strong> and excluded from clinical reasoning until you edit/verify and click <strong>Confirm &amp; Add to Clinical Context</strong>.
          </span>
        </div>

        {/* Side-by-Side Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-neutral-800 overflow-hidden">
          {/* Left: Uploaded Source Document Preview */}
          <div className="flex flex-col min-h-[240px] bg-slate-100 dark:bg-neutral-950 p-4 overflow-auto">
            <div className="flex items-center justify-between mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              <span>Uploaded Source Document</span>
              <span className="font-mono">{ocrResult.mimeType}</span>
            </div>

            {mediaPreviewUrl ? (
              isPdf ? (
                <object
                  data={mediaPreviewUrl}
                  type="application/pdf"
                  className="w-full flex-1 min-h-[340px] rounded-xl border border-slate-200 dark:border-neutral-800 bg-white"
                >
                  <div className="p-6 text-center text-xs text-slate-600 dark:text-neutral-300">
                    <FileText className="w-8 h-8 mx-auto mb-2 text-teal-600" />
                    <p>PDF preview unavailable in this browser frame ({filename || 'document.pdf'}).</p>
                  </div>
                </object>
              ) : (
                <div className="flex-1 flex items-center justify-center rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-900 overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaPreviewUrl}
                    alt={filename || 'Uploaded medical document'}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-neutral-700 p-6 text-center text-xs text-slate-500">
                <FileText className="w-8 h-8 mb-2 text-slate-400" />
                <p>Document stored securely ({ocrResult.objectKey})</p>
              </div>
            )}

            {/* Per-Field Confidence Summary */}
            {Object.keys(ocrResult.fields || {}).length > 0 && (
              <div className="mt-3 p-3 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Per-Field Extraction Confidence
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(ocrResult.fields).map(([fieldKey, fieldVal]) => (
                    <div
                      key={fieldKey}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 text-[11px]"
                    >
                      <span className="font-semibold text-slate-700 dark:text-neutral-200">
                        {fieldKey}:
                      </span>
                      <ConfidenceBadge score={fieldVal.confidence} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Editable Extracted Structured Data */}
          <div className="flex flex-col min-h-0 p-4 overflow-y-auto space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {ocrResult.kind === 'prescription' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
                    Extracted Medications ({medications.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setMedications((prev) => [
                        ...prev,
                        {
                          name: '',
                          genericName: null,
                          dosage: '',
                          form: null,
                          frequency: '',
                          timing: null,
                          duration: '',
                          instructions: null,
                          matchedSaltId: null,
                          matchScore: null,
                          confidence: 1,
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-700 text-teal-800 dark:text-teal-200 text-[11px] font-semibold cursor-pointer"
                  >
                    + Add Row
                  </button>
                </div>

                {medications.length === 0 ? (
                  <p className="text-xs text-slate-500 italic py-4 text-center">
                    No medications were extracted. Add a row manually or reject this scan.
                  </p>
                ) : (
                  medications.map((med, idx) => {
                    const lowMatch = !med.matchedSaltId || (med.matchScore ?? 0) < 0.75;
                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-slate-700 dark:text-neutral-200">
                            Medication #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <ConfidenceBadge score={med.confidence} />
                            {lowMatch ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700">
                                Drug Master Warning: Verify Name
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-900 border border-teal-300 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-700">
                                Matched: {med.matchedSaltId} ({Math.round((med.matchScore ?? 0) * 100)}%)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <label className="block">
                            <span className="text-[10px] font-semibold text-slate-500">Brand / Medicine Name</span>
                            <input
                              type="text"
                              value={med.name}
                              onChange={(e) =>
                                setMedications((prev) =>
                                  prev.map((m, i) => (i === idx ? { ...m, name: e.target.value } : m))
                                )
                              }
                              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-semibold text-slate-500">Generic / Salt</span>
                            <input
                              type="text"
                              value={med.genericName || ''}
                              onChange={(e) =>
                                setMedications((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, genericName: e.target.value || null } : m
                                  )
                                )
                              }
                              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-semibold text-slate-500">Dosage</span>
                            <input
                              type="text"
                              value={med.dosage || ''}
                              onChange={(e) =>
                                setMedications((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, dosage: e.target.value || null } : m
                                  )
                                )
                              }
                              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-semibold text-slate-500">Frequency / Duration</span>
                            <input
                              type="text"
                              value={[med.frequency, med.duration].filter(Boolean).join(' · ')}
                              onChange={(e) =>
                                setMedications((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, frequency: e.target.value || null } : m
                                  )
                                )
                              }
                              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
                  Extracted Lab Results ({tests.length})
                </h4>

                {criticalAlerts.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs space-y-1">
                    <span className="font-bold text-rose-800 dark:text-rose-200 block">
                      Critical Lab Alerts
                    </span>
                    {criticalAlerts.map((alert, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <input
                          type="text"
                          value={alert}
                          onChange={(e) =>
                            setCriticalAlerts((prev) =>
                              prev.map((a, idx) => (idx === i ? e.target.value : a))
                            )
                          }
                          className="flex-1 bg-transparent border-b border-rose-300/60 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {tests.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
                  >
                    <label className="block sm:col-span-1">
                      <span className="text-[10px] font-semibold text-slate-500">Test Name</span>
                      <input
                        type="text"
                        value={item.testName}
                        onChange={(e) =>
                          setTests((prev) =>
                            prev.map((t, i) => (i === idx ? { ...t, testName: e.target.value } : t))
                          )
                        }
                        className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold text-slate-500">Observed Value &amp; Unit</span>
                      <input
                        type="text"
                        value={item.observedValue}
                        onChange={(e) =>
                          setTests((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, observedValue: e.target.value } : t
                            )
                          )
                        }
                        className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold text-slate-500">Status</span>
                      <select
                        value={item.status}
                        onChange={(e) =>
                          setTests((prev) =>
                            prev.map((t, i) =>
                              i === idx
                                ? { ...t, status: e.target.value as OcrLabTestItem['status'] }
                                : t
                            )
                          )
                        }
                        className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      >
                        <option value="normal">normal</option>
                        <option value="high">high</option>
                        <option value="low">low</option>
                        <option value="borderline">borderline</option>
                        <option value="abnormal">abnormal</option>
                        <option value="critical">critical</option>
                      </select>
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void submitDecision('rejected')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-800 dark:text-rose-200 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <XCircle className="w-4 h-4" />
            <span>Reject</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void submitDecision('confirmed')}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-md cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>Confirm &amp; Add to Clinical Context</span>
          </button>
        </div>
      </div>
    </div>
  );
}
