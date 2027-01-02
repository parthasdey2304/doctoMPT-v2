'use client';

import React, { useRef, useState } from 'react';
import {
  FileText,
  FlaskConical,
  UploadCloud,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type {
  Encounter,
  OcrResult,
} from '@/lib/schemas/clinical-core';
import type { PhysicalPrescriptionOCR, LabReportOCR } from '@/types/consultation';
import { VerifiedOcrReviewModal } from '@/components/ocr/VerifiedOcrReviewModal';

interface LiveOcrModalProps {
  encounterId?: string;
  patientId?: string;
  onOcrConfirmed?: (ocrResult: OcrResult, encounter?: Encounter) => void;
  onPrescriptionScanned?: (rx: PhysicalPrescriptionOCR) => void;
  onLabReportScanned?: (report: LabReportOCR) => void;
  onClose: () => void;
}

function fileToBase64(file: File): Promise<{ base64Data: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64Data = dataUrl.replace(/^data:[^;]+;base64,/, '');
      resolve({ base64Data, dataUrl });
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

function toLegacyPrescriptionOcr(res: Extract<OcrResult, { kind: 'prescription' }>): PhysicalPrescriptionOCR {
  return {
    medications: res.medications.map((m) => ({
      name: m.name,
      genericName: m.genericName ?? undefined,
      dosage: m.dosage ?? undefined,
      form: m.form ?? undefined,
      frequency: m.frequency ?? undefined,
      timing: m.timing ?? undefined,
      duration: m.duration ?? undefined,
      instructions: m.instructions ?? undefined,
    })),
    handwritingAnalysisSummary: 'Verified by patient/clinician via Verified OCR review.',
    confidence: res.overallConfidence >= 0.85 ? 'high' : res.overallConfidence >= 0.65 ? 'medium' : 'low',
    pageCount: res.pageCount,
  };
}

function toLegacyLabOcr(res: Extract<OcrResult, { kind: 'lab_report' }>): LabReportOCR {
  const abnormal = res.tests
    .filter((t) => t.status !== 'normal')
    .map((t) => `${t.testName}: ${t.observedValue} (${t.status})`);
  return {
    overallImpression: abnormal.length
      ? `${abnormal.length} abnormal finding(s) confirmed via Verified OCR.`
      : 'All extracted lab values marked normal and confirmed.',
    abnormalFindings: abnormal,
    tests: res.tests.map((t) => ({
      testName: t.testName,
      category: t.category ?? undefined,
      observedValue: t.observedValue,
      unit: t.unit ?? undefined,
      referenceRange: t.referenceRange ?? undefined,
      status: t.status,
      clinicalSignificance: t.clinicalSignificance ?? undefined,
    })),
    criticalAlerts: res.criticalAlerts,
    confidence: res.overallConfidence >= 0.85 ? 'high' : res.overallConfidence >= 0.65 ? 'medium' : 'low',
    pageCount: res.pageCount,
  };
}

export function LiveOcrModal({
  encounterId = 'enc_live_active',
  patientId,
  onOcrConfirmed,
  onPrescriptionScanned,
  onLabReportScanned,
  onClose,
}: LiveOcrModalProps) {
  const [tab, setTab] = useState<'prescription' | 'lab_report'>('prescription');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOcr, setPendingOcr] = useState<{
    result: OcrResult;
    previewUrl: string;
    filename: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setError(null);
    setIsProcessing(true);

    try {
      const { base64Data, dataUrl } = await fileToBase64(file);
      const res = await fetch('/api/clinical-core/ocr/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encounterId,
          patientId,
          kind: tab,
          mimeType: file.type || 'application/pdf',
          filename: file.name,
          base64Data,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not process document via Clinical Core OCR.');
      }

      if (data.ocrResult) {
        setPendingOcr({
          result: data.ocrResult as OcrResult,
          previewUrl: data.mediaUrl || dataUrl,
          filename: file.name,
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to scan document.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (pendingOcr) {
    return (
      <VerifiedOcrReviewModal
        ocrResult={pendingOcr.result}
        encounterId={encounterId}
        mediaPreviewUrl={pendingOcr.previewUrl}
        filename={pendingOcr.filename}
        onConfirmed={(confirmed, encounter) => {
          setPendingOcr(null);
          onOcrConfirmed?.(confirmed, encounter);
          if (confirmed.kind === 'prescription') {
            onPrescriptionScanned?.(toLegacyPrescriptionOcr(confirmed));
          } else {
            onLabReportScanned?.(toLegacyLabOcr(confirmed));
          }
          onClose();
        }}
        onRejected={() => {
          setPendingOcr(null);
        }}
        onClose={() => setPendingOcr(null)}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Share Medical Documents for Verified OCR"
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/bmp,image/tiff,application/pdf"
        className="hidden"
        onChange={handleUpload}
      />

      <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Upload Medical Records (Verified OCR)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              Upload a prescription or lab report (PDF / Image) — requires side-by-side confirmation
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
              setTab('lab_report');
              setError(null);
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              tab === 'lab_report'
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
                  Extracting {tab === 'prescription' ? 'prescription' : 'lab report'} for verification...
                </span>
              </>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-teal-600 dark:text-teal-400" />
                <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
                  Click to upload {tab === 'prescription' ? 'Previous Prescription' : 'Lab Report'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                  Supports JPG, PNG, WEBP, HEIC, TIFF, or PDF · Verified before entering clinical context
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
        </div>
      </div>
    </div>
  );
}
