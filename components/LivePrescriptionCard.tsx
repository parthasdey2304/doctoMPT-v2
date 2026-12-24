'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Database,
  Plus,
  X,
  Microscope,
  ChevronLeft,
  ChevronRight,
  FileText,
  Sparkles,
} from 'lucide-react';
import { PrescriptionData, MedicationItem } from '@/types/consultation';
import { normalizeMedication } from '@/lib/medication-utils';

interface LivePrescriptionModalProps {
  prescription: PrescriptionData | null;
  isGenerating: boolean;
  error: string | null;
  savedMessage: string | null;
  isSavingToDb: boolean;
  canGenerate: boolean;
  onGenerate: () => void;
  onStartNew: () => void;
  onSaveToDb: () => void;
  onClose: () => void;
}

interface PrescriptionPage {
  pageNumber: number;
  isFirstPage: boolean;
  isLastPage: boolean;
  medications: MedicationItem[];
  showTests: boolean;
  showAdvice: boolean;
  showSignature: boolean;
}

/**
 * Splits a prescription cleanly into A4 portrait pages so long prescriptions
 * with many medications, diagnostic tests, and lifestyle advice render across
 * multiple crisp portrait pages on phones, tablets, and laptops.
 */
function paginatePrescription(rx: PrescriptionData): PrescriptionPage[] {
  const meds = (rx.medications || []).map(normalizeMedication);
  const tests = rx.recommendedTests || [];
  const advice = rx.advice || [];

  const firstPageMedLimit = 4;
  const extraPageMedLimit = 6;
  const hasSecondaryContent = tests.length > 0 || advice.length > 0 || Boolean(rx.followUp);

  const pages: PrescriptionPage[] = [];

  if (meds.length <= firstPageMedLimit) {
    // Check if tests + advice + signature comfortably fit on page 1
    const fitsOnOnePage =
      meds.length <= 3 && tests.length <= 3 && advice.length <= 3;

    if (fitsOnOnePage || !hasSecondaryContent) {
      pages.push({
        pageNumber: 1,
        isFirstPage: true,
        isLastPage: true,
        medications: meds,
        showTests: tests.length > 0,
        showAdvice: advice.length > 0 || Boolean(rx.followUp),
        showSignature: true,
      });
    } else {
      pages.push({
        pageNumber: 1,
        isFirstPage: true,
        isLastPage: false,
        medications: meds,
        showTests: false,
        showAdvice: false,
        showSignature: false,
      });
      pages.push({
        pageNumber: 2,
        isFirstPage: false,
        isLastPage: true,
        medications: [],
        showTests: tests.length > 0,
        showAdvice: advice.length > 0 || Boolean(rx.followUp),
        showSignature: true,
      });
    }
    return pages;
  }

  // Many medications: split medications across portrait pages cleanly
  const firstBatch = meds.slice(0, firstPageMedLimit);
  pages.push({
    pageNumber: 1,
    isFirstPage: true,
    isLastPage: false,
    medications: firstBatch,
    showTests: false,
    showAdvice: false,
    showSignature: false,
  });

  let idx = firstPageMedLimit;
  while (idx < meds.length) {
    const chunk = meds.slice(idx, idx + extraPageMedLimit);
    idx += extraPageMedLimit;
    const isFinalMedChunk = idx >= meds.length;
    const canAttachSecondary = isFinalMedChunk && chunk.length <= 3 && tests.length <= 3;

    pages.push({
      pageNumber: pages.length + 1,
      isFirstPage: false,
      isLastPage: isFinalMedChunk && (canAttachSecondary || !hasSecondaryContent),
      medications: chunk,
      showTests: canAttachSecondary && tests.length > 0,
      showAdvice: canAttachSecondary && (advice.length > 0 || Boolean(rx.followUp)),
      showSignature: isFinalMedChunk && (canAttachSecondary || !hasSecondaryContent),
    });

    if (isFinalMedChunk && hasSecondaryContent && !canAttachSecondary) {
      pages.push({
        pageNumber: pages.length + 1,
        isFirstPage: false,
        isLastPage: true,
        medications: [],
        showTests: tests.length > 0,
        showAdvice: advice.length > 0 || Boolean(rx.followUp),
        showSignature: true,
      });
    }
  }

  return pages;
}

export function LivePrescriptionCard({
  prescription,
  isGenerating,
  error,
  savedMessage,
  isSavingToDb,
  canGenerate,
  onGenerate,
  onStartNew,
  onSaveToDb,
  onClose,
}: LivePrescriptionModalProps) {
  const pages = useMemo(
    () => (prescription ? paginatePrescription(prescription) : []),
    [prescription]
  );
  const [activePageIndex, setActivePageIndex] = useState(0);

  const safeIndex = Math.min(activePageIndex, Math.max(0, pages.length - 1));
  const totalPages = pages.length;

  const pageRefs = React.useRef<Array<HTMLElement | null>>([]);
  const scrollToPage = (index: number) => {
    const clamped = Math.max(0, Math.min(totalPages - 1, index));
    setActivePageIndex(clamped);
    pageRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Clinical Prescription Document"
    >
      {/* Top Floating Toolbar */}
      <div className="shrink-0 px-3 sm:px-6 py-3 bg-white/95 dark:bg-neutral-900/95 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                Official Prescription (Portrait)
              </h3>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/50 px-2 py-0.5 rounded-md font-semibold">
                gemini-3.5-flash-lite
              </span>
            </div>
            {prescription && (
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                {prescription.patientName} · {totalPages} {totalPages === 1 ? 'page' : 'pages'} · A4
                Portrait
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {totalPages > 1 && (
            <div className="hidden md:flex items-center gap-1 px-2 py-1 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => scrollToPage(safeIndex - 1)}
                disabled={safeIndex === 0}
                className="p-0.5 disabled:opacity-35 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1 text-[11px]">
                {safeIndex + 1} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => scrollToPage(safeIndex + 1)}
                disabled={safeIndex >= totalPages - 1}
                className="p-0.5 disabled:opacity-35 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {prescription && (
            <button
              type="button"
              onClick={async () => {
                const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
                generatePrescriptionPdf(prescription, true);
              }}
              className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 cursor-pointer"
            aria-label="Close Prescription"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Portrait Multi-Page Viewer */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col items-center gap-5">
        {error && (
          <div className="w-full max-w-[600px] p-3 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2 shadow-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {savedMessage && (
          <div className="w-full max-w-[600px] p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedMessage}</span>
            </div>
            <Link href="/records" className="font-bold underline shrink-0">
              Records &rarr;
            </Link>
          </div>
        )}

        {!prescription ? (
          <div className="w-full max-w-[520px] my-auto rounded-3xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 p-6 sm:p-8 text-center shadow-2xl">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/70 dark:border-teal-800/40 flex items-center justify-center">
              <Sparkles className="w-7 h-7 text-teal-600 dark:text-teal-400" />
            </div>
            <h4 className="text-base font-bold text-slate-900 dark:text-white mb-1.5">
              Ready to draft your prescription
            </h4>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mb-5 leading-relaxed">
              Generated with <span className="font-mono font-semibold">gemini-3.5-flash-lite</span>{' '}
              in A4 portrait multi-page format and automatically downloaded as a PDF.
            </p>
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating || !canGenerate}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-bold shadow-md transition-all cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Drafting Prescription...
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4" />
                  Generate Prescription PDF
                </>
              )}
            </button>
            {!canGenerate && (
              <p className="mt-3 text-[11px] text-amber-600 dark:text-amber-400">
                Have at least one exchange with Dr. DoctoMPT first.
              </p>
            )}
          </div>
        ) : (
          pages.map((page, index) => (
            <article
              key={page.pageNumber}
              ref={(el) => {
                pageRefs.current[index] = el;
              }}
              className="w-full max-w-[600px] min-h-[700px] sm:min-h-[820px] bg-white text-slate-900 rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
            >
              {/* Brand Header Bar (matches jsPDF layout) */}
              <div className="bg-slate-900 text-white px-5 py-4 flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm sm:text-base font-bold tracking-wide">
                    DOCTOMPT MEDICAL CLINIC
                  </h4>
                  <p className="text-[10px] sm:text-[11px] text-slate-300">
                    Virtual Healthcare &amp; Comprehensive Consultation Services
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold">Dr. DoctoMPT</div>
                  <div className="text-[10px] text-slate-300">General Physician</div>
                  <div className="text-[9px] text-slate-400 font-mono">Reg: MED-2026-DOCMPT</div>
                </div>
              </div>

              {/* Page Body */}
              <div className="flex-1 p-5 sm:p-6 flex flex-col gap-4 text-xs">
                {page.isFirstPage ? (
                  <>
                    {/* Patient Info Box */}
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">
                            Patient Name:{' '}
                          </span>
                          <span className="font-bold text-slate-900">
                            {prescription.patientName || 'Patient'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">
                            Age / Gender:{' '}
                          </span>
                          <span className="text-slate-800">
                            {prescription.patientAge || 'Not specified'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">
                            Date:{' '}
                          </span>
                          <span className="text-slate-800 font-mono">{prescription.date}</span>
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                          Chief Complaint:
                        </span>
                        <p className="text-slate-800 leading-snug font-medium">
                          {prescription.chiefComplaint}
                        </p>
                      </div>
                    </div>

                    {/* Assessment */}
                    <div>
                      <h5 className="text-xs font-bold text-slate-900 mb-1">
                        Clinical Assessment &amp; Triage Impression
                      </h5>
                      <p className="text-slate-700 leading-relaxed">
                        {prescription.assessmentNotes}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2 flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      Continuation — <strong className="text-slate-900">{prescription.patientName}</strong>
                    </span>
                    <span className="font-mono">{prescription.date}</span>
                  </div>
                )}

                {/* Medications Section */}
                {page.medications.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <span className="font-serif italic font-bold text-2xl text-teal-700 leading-none">
                        Rx
                      </span>
                      <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        {page.isFirstPage ? 'Prescribed Medications' : 'Medications (Continued)'}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {page.medications.map((med, i) => (
                        <div
                          key={`${page.pageNumber}-${i}`}
                          className="rounded-lg border border-slate-200 p-3 bg-white"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-slate-900 text-xs sm:text-sm">
                                {med.brandName || med.name}{' '}
                                <span className="font-mono text-[11px] font-semibold text-slate-500">
                                  ({med.dosage})
                                </span>
                              </div>
                              {med.genericName && (
                                <div className="text-[11px] text-teal-700 font-medium">
                                  {med.genericName}
                                </div>
                              )}
                            </div>
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-semibold shrink-0">
                              {med.duration}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                            <span>
                              <strong>Freq:</strong> {med.frequency}
                            </span>
                            <span>
                              <strong>Timing:</strong> {med.timing}
                            </span>
                          </div>
                          {med.reason && (
                            <p className="mt-1 text-[11px] text-slate-600">
                              <strong>For:</strong> {med.reason}
                            </p>
                          )}
                          {med.instructions && (
                            <p className="mt-0.5 text-[10px] text-slate-500 italic">
                              {med.instructions}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recommended Diagnostic Tests */}
                {page.showTests && (prescription.recommendedTests?.length || 0) > 0 && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
                    <h5 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
                      <Microscope className="w-3.5 h-3.5 text-teal-700" />
                      Recommended Diagnostic Tests &amp; Investigations
                    </h5>
                    <ul className="list-disc list-inside space-y-1 text-slate-700">
                      {prescription.recommendedTests?.map((test, i) => (
                        <li key={i}>{test}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Supportive Care & Follow-Up */}
                {page.showAdvice && (
                  <div className="rounded-lg bg-teal-50 border border-teal-200 p-3.5">
                    <h5 className="font-bold text-teal-900 mb-1.5">
                      Supportive Care &amp; Lifestyle Advice
                    </h5>
                    <ul className="list-disc list-inside space-y-1 text-slate-700">
                      {prescription.advice?.map((adv, i) => (
                        <li key={i}>{adv}</li>
                      ))}
                    </ul>
                    {prescription.followUp && (
                      <div className="mt-2.5 pt-2.5 border-t border-teal-200 text-slate-700">
                        <span className="font-bold text-amber-800">Follow-up: </span>
                        {prescription.followUp}
                      </div>
                    )}
                  </div>
                )}

                {/* Verified Cursive Signature on Final Page */}
                {page.showSignature && (
                  <div className="mt-auto pt-4 flex items-end justify-between border-t border-slate-200">
                    <span className="text-[10px] text-slate-500 font-mono">
                      Ref: RX-{prescription.date ? prescription.date.replace(/-/g, '') : '2026'}
                    </span>
                    <div className="text-right">
                      <div
                        className="text-3xl text-teal-700 leading-none select-none"
                        style={{ fontFamily: "var(--font-mrs-saint-delafield), 'Mrs Saint Delafield', cursive" }}
                      >
                        Dr. DoctoMPT
                      </div>
                      <span className="text-[10px] text-slate-600 font-semibold block mt-1">
                        Verified Digital Signature
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* A4 Page Footer */}
              <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                <span>DoctoMPT Virtual Clinic · Official e-Prescription</span>
                <span>
                  Page {page.pageNumber} of {totalPages}
                </span>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Bottom Action Bar */}
      {prescription && (
        <div className="shrink-0 px-3 sm:px-6 py-3 bg-white/95 dark:bg-neutral-900/95 border-t border-slate-200 dark:border-neutral-800 flex flex-wrap items-center justify-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onStartNew}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Consultation</span>
          </button>

          <button
            type="button"
            onClick={onSaveToDb}
            disabled={isSavingToDb}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 border border-slate-200 dark:border-neutral-700 text-slate-800 dark:text-neutral-200 transition-colors cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{isSavingToDb ? 'Saving...' : 'Save to Database'}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
              generatePrescriptionPdf(prescription, true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-500 text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
        </div>
      )}
    </div>
  );
}
