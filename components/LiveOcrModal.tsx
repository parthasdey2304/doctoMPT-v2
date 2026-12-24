'use client';

import React, { useRef, useState } from 'react';
import {
  FileText,
  FlaskConical,
  UploadCloud,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Pill,
} from 'lucide-react';
import { PhysicalPrescriptionOCR, LabReportOCR } from '@/types/consultation';

interface LiveOcrModalProps {
  apiKey?: string;
  onPrescriptionScanned: (rx: PhysicalPrescriptionOCR) => void;
  onLabReportScanned: (report: LabReportOCR) => void;
  onClose: () => void;
}

export function LiveOcrModal({
  apiKey = '',
  onPrescriptionScanned,
  onLabReportScanned,
  onClose,
}: LiveOcrModalProps) {
  const [tab, setTab] = useState<'prescription' | 'lab'>('prescription');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastPrescription, setLastPrescription] = useState<PhysicalPrescriptionOCR | null>(null);
  const [lastLabReport, setLastLabReport] = useState<LabReportOCR | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setError(null);
    setIsProcessing(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const headers: Record<string, string> = {};
      if (apiKey.trim()) {
        headers['x-gemini-api-key'] = apiKey.trim();
      }

      const endpoint = tab === 'prescription' ? '/api/ocr-prescription' : '/api/ocr-lab-report';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not process document.');
      }

      if (tab === 'prescription' && data.prescription) {
        setLastPrescription(data.prescription);
        onPrescriptionScanned(data.prescription);
      } else if (tab === 'lab' && data.labReport) {
        setLastLabReport(data.labReport);
        onLabReportScanned(data.labReport);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to scan document.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Share Medical Documents with Dr. DoctoMPT"
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={handleUpload}
      />

      <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Share Past Records with Dr. DoctoMPT
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              Upload a previous doctor&apos;s prescription or lab test report (PDF / Image)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-4 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setTab('prescription');
              setError(null);
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              tab === 'prescription'
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-slate-50 dark:bg-neutral-800 border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Previous Physical Rx</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('lab');
              setError(null);
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              tab === 'lab'
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-slate-50 dark:bg-neutral-800 border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Lab &amp; Test Reports</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={isProcessing}
            className="w-full py-8 px-4 rounded-2xl border-2 border-dashed border-teal-300 dark:border-teal-700/70 bg-teal-50/50 dark:bg-teal-950/20 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors flex flex-col items-center justify-center text-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-7 h-7 animate-spin text-teal-600 dark:text-teal-400" />
                <span className="text-xs font-semibold text-teal-800 dark:text-teal-200">
                  Scanning {tab === 'prescription' ? 'prescription handwriting' : 'lab values'}...
                </span>
              </>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-teal-600 dark:text-teal-400" />
                <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
                  Click to upload {tab === 'prescription' ? 'Previous Prescription' : 'Lab Report'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                  Supports JPG, PNG, WEBP, or PDF — automatically shared with Dr. DoctoMPT
                </span>
              </>
            )}
          </button>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'prescription' && lastPrescription && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-700/50 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4" />
                <span>Prescription scanned &amp; shared with Dr. DoctoMPT</span>
              </div>
              {lastPrescription.diagnosis && (
                <p className="text-slate-700 dark:text-neutral-300">
                  <strong>Diagnosis:</strong> {lastPrescription.diagnosis}
                </p>
              )}
              <div className="flex items-center gap-1 text-slate-700 dark:text-neutral-300">
                <Pill className="w-3.5 h-3.5 text-teal-600" />
                <span>{lastPrescription.medications?.length || 0} medications extracted</span>
              </div>
            </div>
          )}

          {tab === 'lab' && lastLabReport && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-700/50 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4" />
                <span>Lab report scanned &amp; shared with Dr. DoctoMPT</span>
              </div>
              <p className="text-slate-700 dark:text-neutral-300">
                <strong>Impression:</strong> {lastLabReport.overallImpression}
              </p>
              <p className="text-slate-600 dark:text-neutral-400">
                {lastLabReport.tests?.length || 0} tests analyzed ·{' '}
                {lastLabReport.abnormalFindings?.length || 0} abnormal findings
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
