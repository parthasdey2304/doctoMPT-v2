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
  medications: MedicationItem[];
  showTests: boolean;
  showAdvice: boolean;
  showFollowUp: boolean;
  showSignature: boolean;
}

const DEFAULT_TESTS = [
  'Complete Blood Count (CBC) with Differential',
  'Routine Clinical Vitals Monitoring (Blood Pressure, SpO2, Temperature)',
];

const DEFAULT_ADVICE = [
  'Maintain adequate hydration by drinking plenty of fluids and electrolytes.',
  'Get sufficient bed rest and avoid strenuous physical activity.',
  'Monitor body temperature and record symptom progression.',
];

const DEFAULT_FOLLOW_UP =
  'Review with Dr. DoctoMPT or return for clinical re-evaluation if fever or pain persists beyond 48 hours, or seek emergency medical care immediately for severe symptoms.';

/**
 * Matches lib/prescription-pdf.ts: standard prescriptions render on a single
 * crisp A4 portrait sheet; only very long medication lists spill onto page 2+.
 */
function paginatePrescription(rx: PrescriptionData): PrescriptionPage[] {
  const rawMeds =
    rx.medications && rx.medications.length > 0
      ? rx.medications
      : [
          {
            name: 'Dolo 650',
            brandName: 'Dolo 650',
            genericName: 'Paracetamol',
            dosage: '650mg',
            frequency: '3 times a day',
            timing: 'After meals',
            duration: '3 to 5 days',
            reason: 'For reducing fever and easing body aches',
            instructions: 'Take with plenty of water',
          },
        ];
  const meds = rawMeds.map(normalizeMedication);

  const firstPageMedLimit = 6;
  const extraPageMedLimit = 8;

  if (meds.length <= firstPageMedLimit) {
    return [
      {
        pageNumber: 1,
        isFirstPage: true,
        medications: meds,
        showTests: true,
        showAdvice: true,
        showFollowUp: true,
        showSignature: true,
      },
    ];
  }

  const pages: PrescriptionPage[] = [
    {
      pageNumber: 1,
      isFirstPage: true,
      medications: meds.slice(0, firstPageMedLimit),
      showTests: false,
      showAdvice: false,
      showFollowUp: false,
      showSignature: false,
    },
  ];

  let idx = firstPageMedLimit;
  while (idx < meds.length) {
    const chunk = meds.slice(idx, idx + extraPageMedLimit);
    idx += extraPageMedLimit;
    const isFinal = idx >= meds.length;
    pages.push({
      pageNumber: pages.length + 1,
      isFirstPage: false,
      medications: chunk,
      showTests: isFinal,
      showAdvice: isFinal,
      showFollowUp: isFinal,
      showSignature: isFinal,
    });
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

  const testsList =
    prescription?.recommendedTests && prescription.recommendedTests.length > 0
      ? prescription.recommendedTests.slice(0, 4)
      : DEFAULT_TESTS;

  const adviceList =
    prescription?.advice && prescription.advice.length > 0
      ? prescription.advice.slice(0, 4)
      : DEFAULT_ADVICE;

  const followUpText = prescription?.followUp || DEFAULT_FOLLOW_UP;

  const displayRef = prescription?.referenceCode
    ? prescription.referenceCode.startsWith('Ref:')
      ? prescription.referenceCode
      : `Ref: ${prescription.referenceCode}`
    : `Ref: RX-${prescription?.date ? prescription.date.replace(/-/g, '') : '2026'}`;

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
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              Official Prescription (Portrait)
            </h3>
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

      {/* Scrollable A4 Portrait PDF-Parity Viewer */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col items-center gap-5">
        {error && (
          <div className="w-full max-w-[740px] p-3 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2 shadow-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {savedMessage && (
          <div className="w-full max-w-[740px] p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2 shadow-sm">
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
              Generated in A4 portrait format and automatically downloaded as a PDF.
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
              className="w-full max-w-[740px] bg-white text-[#0f172a] shadow-2xl border border-slate-200 p-5 sm:p-8 flex flex-col gap-4"
            >
              {/* Top Brand Header Bar — exact match to lib/prescription-pdf.ts */}
              <div className="bg-[#0f172a] text-white px-5 py-4 flex items-center justify-between gap-4">
                <div>
                  <h4 className="text-base sm:text-lg font-bold tracking-wide leading-tight">
                    DOCTOMPT MEDICAL CLINIC
                  </h4>
                  <p className="text-[11px] text-[#cbd5e1] mt-1">
                    Virtual Healthcare &amp; Comprehensive Consultation Services
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs sm:text-[13px] font-bold leading-tight">Dr. DoctoMPT</div>
                  <div className="text-[10px] text-[#94a3b8] mt-0.5">
                    General Physician &amp; Medical Consultant
                  </div>
                  <div className="text-[10px] text-[#94a3b8]">Reg: MED-2026-DOCMPT</div>
                </div>
              </div>

              {page.isFirstPage ? (
                <>
                  {/* Patient Info & Metadata Box */}
                  <div className="rounded-md bg-[#f8fafc] border border-[#e2e8f0] px-4 py-3 grid grid-cols-1 sm:grid-cols-[46%_54%] gap-3 text-[11.5px]">
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-[105px_1fr] items-baseline gap-1">
                        <span className="text-[10px] font-bold text-[#475569] uppercase tracking-wide">
                          Patient Name:
                        </span>
                        <span className="font-bold text-[#0f172a]">
                          {prescription.patientName || 'Patient'}
                        </span>
                      </div>
                      <div className="grid grid-cols-[105px_1fr] items-baseline gap-1">
                        <span className="text-[10px] font-bold text-[#475569] uppercase tracking-wide">
                          Age / Gender:
                        </span>
                        <span className="text-[#0f172a]">
                          {prescription.patientAge || 'Not specified'}
                        </span>
                      </div>
                      <div className="grid grid-cols-[105px_1fr] items-baseline gap-1">
                        <span className="text-[10px] font-bold text-[#475569] uppercase tracking-wide">
                          Date:
                        </span>
                        <span className="text-[#0f172a]">{prescription.date}</span>
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-[#475569] uppercase tracking-wide block mb-1">
                        Chief Complaint:
                      </span>
                      <p className="text-[#0f172a] leading-snug">
                        {prescription.chiefComplaint || 'General health consultation'}
                      </p>
                    </div>
                  </div>

                  {/* Clinical Assessment */}
                  <div>
                    <h5 className="text-[12px] font-bold text-[#0f172a] mb-1">
                      Clinical Assessment &amp; Triage Impression:
                    </h5>
                    <p className="text-[11px] text-[#334155] leading-relaxed">
                      {prescription.assessmentNotes ||
                        'Patient evaluated via virtual clinical consultation.'}
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded-md bg-[#f8fafc] border border-[#e2e8f0] px-4 py-2 flex items-center justify-between text-[11px] text-[#475569]">
                  <span>
                    Continuation — <strong className="text-[#0f172a]">{prescription.patientName}</strong>
                  </span>
                  <span>{prescription.date}</span>
                </div>
              )}

              {/* Prescribed Medications 6-Column Table — exact match to PDF */}
              {page.medications.length > 0 && (
                <div>
                  <div className="flex items-baseline gap-2.5 mb-2">
                    <span className="font-serif italic font-bold text-[26px] text-[#0d9488] leading-none">
                      Rx
                    </span>
                    <span className="text-[12px] font-bold text-[#0f172a] uppercase tracking-wide">
                      {page.isFirstPage
                        ? 'PRESCRIBED MEDICATIONS & REGIMEN'
                        : 'PRESCRIBED MEDICATIONS (CONTINUED)'}
                    </span>
                  </div>

                  <div className="overflow-x-auto border border-[#e2e8f0]">
                    <table className="w-full min-w-[560px] border-collapse text-left table-fixed">
                      <colgroup>
                        <col style={{ width: '24.2%' }} />
                        <col style={{ width: '14.3%' }} />
                        <col style={{ width: '17.6%' }} />
                        <col style={{ width: '9.9%' }} />
                        <col style={{ width: '19.8%' }} />
                        <col style={{ width: '14.2%' }} />
                      </colgroup>
                      <thead>
                        <tr className="bg-[#0f172a] text-white text-[10px] font-bold">
                          <th className="px-2 py-2 border-r border-slate-700/60">
                            Medicine &amp; Strength
                          </th>
                          <th className="px-2 py-2 border-r border-slate-700/60">Frequency</th>
                          <th className="px-2 py-2 border-r border-slate-700/60">Timing</th>
                          <th className="px-2 py-2 border-r border-slate-700/60">Duration</th>
                          <th className="px-2 py-2 border-r border-slate-700/60">
                            Reason / Indication
                          </th>
                          <th className="px-2 py-2">Instructions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {page.medications.map((med, i) => {
                          const isEven = i % 2 === 0;
                          const strengthRaw = med.dosage || '';
                          const strengthText = strengthRaw
                            ? strengthRaw.toLowerCase().startsWith('strength')
                              ? strengthRaw
                              : `Strength: ${strengthRaw}`
                            : '';

                          return (
                            <tr
                              key={`${page.pageNumber}-${i}`}
                              className={`border-t border-[#e2e8f0] align-top ${
                                isEven ? 'bg-white' : 'bg-[#f8fafc]'
                              }`}
                            >
                              <td className="px-2 py-2.5 border-r border-[#e2e8f0]">
                                <div className="text-[10.5px] font-bold text-[#0f172a] leading-snug">
                                  {med.brandName || med.name || 'Medicine'}
                                </div>
                                {med.genericName && (
                                  <div className="text-[9.5px] text-[#0d9488] leading-snug mt-0.5">
                                    {med.genericName}
                                  </div>
                                )}
                                {strengthText && (
                                  <div className="text-[9.5px] text-[#64748b] leading-snug mt-0.5">
                                    {strengthText}
                                  </div>
                                )}
                              </td>
                              <td className="px-2 py-2.5 border-r border-[#e2e8f0] text-[10px] text-[#0f172a] leading-snug">
                                {med.frequency || 'As directed'}
                              </td>
                              <td className="px-2 py-2.5 border-r border-[#e2e8f0] text-[10px] text-[#0f172a] leading-snug">
                                {med.timing || 'After food'}
                              </td>
                              <td className="px-2 py-2.5 border-r border-[#e2e8f0] text-[10px] text-[#0f172a] leading-snug">
                                {med.duration || '3-5 days'}
                              </td>
                              <td className="px-2 py-2.5 border-r border-[#e2e8f0] text-[10px] text-[#334155] leading-snug">
                                {med.reason || 'Supportive care'}
                              </td>
                              <td className="px-2 py-2.5 text-[10px] text-[#334155] leading-snug">
                                {med.instructions || 'As advised'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Recommended Diagnostic Tests & Lab Investigations */}
              {page.showTests && (
                <div className="rounded bg-[#f8fafc] border border-[#cbd5e1] px-4 py-3">
                  <h5 className="text-[10.5px] font-bold text-[#1e293b] uppercase tracking-wide mb-1.5">
                    RECOMMENDED DIAGNOSTIC TESTS &amp; LAB INVESTIGATIONS
                  </h5>
                  <ul className="space-y-1 text-[10.5px] text-[#334155] leading-snug">
                    {testsList.map((test, i) => (
                      <li key={i}>[ ]&nbsp;&nbsp;{test}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Supportive Care & Recovery Guidance */}
              {page.showAdvice && (
                <div className="rounded bg-[#f0fdfa] border border-[#ccfbf1] px-4 py-3">
                  <h5 className="text-[11px] font-bold text-[#0d9488] uppercase tracking-wide mb-1.5">
                    SUPPORTIVE CARE &amp; RECOVERY GUIDANCE
                  </h5>
                  <ul className="space-y-1 text-[10.5px] text-[#334155] leading-snug">
                    {adviceList.map((adv, i) => (
                      <li key={i}>•&nbsp;&nbsp;{adv}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Follow-up & Clinical Guidance */}
              {page.showFollowUp && (
                <div className="rounded bg-[#fefce8] border border-[#fef08a] px-4 py-3">
                  <h5 className="text-[10.5px] font-bold text-[#a16207] uppercase tracking-wide mb-1">
                    FOLLOW-UP &amp; CLINICAL GUIDANCE:
                  </h5>
                  <p className="text-[10.5px] text-[#713f12] leading-snug">{followUpText}</p>
                </div>
              )}

              {/* Signature Block — matches PDF right-aligned signature */}
              {page.showSignature && (
                <div className="pt-4 pb-2 flex justify-end">
                  <div className="w-[210px] text-center">
                    <div
                      className="text-[36px] text-[#0d9488] leading-none select-none pb-1"
                      style={{
                        fontFamily:
                          "var(--font-mrs-saint-delafield), 'Mrs Saint Delafield', cursive",
                      }}
                    >
                      Dr. DoctoMPT
                    </div>
                    <div className="border-t border-[#94a3b8] pt-1.5">
                      <div className="text-[10.5px] font-bold text-[#0f172a]">
                        Verified Digital Signature
                      </div>
                      <div className="text-[9.5px] text-[#94a3b8] mt-0.5">{displayRef}</div>
                    </div>
                  </div>
                </div>
              )}

              {totalPages > 1 && (
                <div className="text-right text-[9.5px] text-[#94a3b8] font-mono pt-1">
                  Page {page.pageNumber} of {totalPages}
                </div>
              )}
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
