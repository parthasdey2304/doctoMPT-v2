'use client';

import React, { useState } from 'react';
import {
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  MessageSquare,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import {
  CitationsList,
  SafetyAlertsList,
  TriageTierBadge,
} from '@/components/live-doctor/ClinicalMetaBadges';
import type { LightboxImageData } from '@/components/live-doctor/PhotoLightbox';
import type { ClientAuthUser } from '@/hooks/useAuthSession';
import { normalizeMedication } from '@/lib/medication-utils';
import { DRAFT_BANNER_TEXT } from '@/lib/prescription-pdf';
import { formatConsultationDate } from '@/lib/records-utils';
import type { Encounter } from '@/lib/schemas/clinical-core';
import type { PrescriptionData, SavedConsultation } from '@/types/consultation';
import { ClinicianSignOffPanel } from './ClinicianSignOffPanel';

interface RecordDetailPanelProps {
  record: SavedConsultation;
  authUser: ClientAuthUser | null;
  onContinueConversation: (record: SavedConsultation) => void;
  onDownloadPdf: (rx: PrescriptionData | undefined, id: string) => void;
  onSignedOff: (updatedEncounter: Encounter) => void;
  onOpenLightbox: (img: LightboxImageData) => void;
}

export function RecordDetailPanel({
  record,
  authUser,
  onContinueConversation,
  onDownloadPdf,
  onSignedOff,
  onOpenLightbox,
}: RecordDetailPanelProps) {
  const [transcriptOpen, setTranscriptOpen] = useState(true);
  const photos = (record.transcript || []).filter((t) => Boolean(t.imagePreview));
  const rx = record.prescription;
  const signOff = rx?.physicianSignOff || record.physicianSignOff;
  const isApproved = signOff?.status === 'approved' && Boolean(signOff?.doctorName);

  return (
    <div className="flex flex-col gap-4">
      {/* Header Card */}
      <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 shadow-sm flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {record.patientName}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300">
                {record.patientAge}
              </span>
              <TriageTierBadge tier={record.triageTier} />
            </div>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>{formatConsultationDate(record.createdAt).fullDateTime}</span>
              <span>· Channel: {record.channel || 'live_doctor'}</span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onContinueConversation(record)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>Continue</span>
            </button>
            {rx && (
              <button
                type="button"
                onClick={() => onDownloadPdf(rx, record.id)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </button>
            )}
          </div>
        </div>

        <SafetyAlertsList alerts={(record.safetyAlerts || []) as any} />
        <CitationsList citations={record.citations} />
      </div>

      {/* Clinician Sign-Off Panel */}
      <ClinicianSignOffPanel
        encounterId={record.id}
        currentSignOff={signOff}
        authUser={authUser}
        onSignedOff={onSignedOff}
      />

      {/* Clinical Impression */}
      <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 shadow-sm space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <Stethoscope className="w-4 h-4 text-teal-600" />
          <h4 className="font-bold uppercase tracking-wider text-slate-800 dark:text-neutral-200">
            Clinical Assessment
          </h4>
        </div>
        <p className="font-semibold text-slate-900 dark:text-white p-3 rounded-xl bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800">
          {record.chiefComplaint || record.primaryCondition || 'General Consultation'}
        </p>
        <p className="p-3 rounded-xl bg-teal-50/40 dark:bg-teal-950/20 border border-teal-200/60 dark:border-teal-900/40 text-slate-800 dark:text-neutral-200 leading-relaxed">
          {record.clinicalImpression || record.doctorNotes || 'Consultation summary recorded.'}
        </p>
      </div>

      {/* Photos Gallery */}
      {photos.length > 0 && (
        <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
            <Camera className="w-4 h-4 text-teal-600" />
            <span>Clinical Examination Photos ({photos.length})</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {photos.map((photo, idx) => (
              <button
                key={photo.id || idx}
                type="button"
                onClick={() =>
                  onOpenLightbox({
                    src: photo.imagePreview!,
                    caption: photo.imageCaption || 'Clinical photo',
                    timestamp: photo.timestamp || '',
                    format: photo.imageFormat || 'webp',
                  })
                }
                className="rounded-xl overflow-hidden border border-slate-200 dark:border-neutral-700 bg-slate-900 cursor-zoom-in"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.imagePreview}
                  alt={photo.imageCaption || 'Clinical photo'}
                  className="w-full aspect-[4/3] object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dialogue Transcript */}
      <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
            <MessageSquare className="w-4 h-4 text-teal-600" />
            <span>Dialogue Transcript ({record.transcript?.length || 0} turns)</span>
          </div>
          <button
            type="button"
            onClick={() => setTranscriptOpen((p) => !p)}
            className="text-xs font-semibold text-teal-600 flex items-center gap-1 cursor-pointer"
          >
            <span>{transcriptOpen ? 'Collapse' : 'Expand'}</span>
            {transcriptOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {transcriptOpen && (
          <div className="space-y-2.5 max-h-80 overflow-y-auto text-xs">
            {(record.transcript || []).map((msg, idx) => (
              <div
                key={msg.id || idx}
                className={`p-3 rounded-xl ${
                  msg.role === 'doctor'
                    ? 'bg-teal-50 dark:bg-teal-950/40 border border-teal-200/70 dark:border-teal-800/40'
                    : 'bg-slate-100 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700'
                }`}
              >
                <div className="flex justify-between text-[10px] font-bold mb-0.5">
                  <span>{msg.role === 'doctor' ? 'Clinical Assistant' : record.patientName}</span>
                  <span className="font-mono text-slate-400">{msg.timestamp}</span>
                </div>
                <p className="whitespace-pre-wrap">{msg.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Draft / Signed Prescription Card */}
      {rx && (
        <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-teal-500/30 shadow-md space-y-4 text-xs">
          {!isApproved && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-400/70 px-3.5 py-2.5 flex items-center gap-2 text-[11px] font-bold text-red-800 dark:text-red-200">
              <ShieldAlert className="w-4 h-4 shrink-0 text-red-600" />
              <span>{DRAFT_BANNER_TEXT}</span>
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 dark:border-neutral-800 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-100 dark:bg-neutral-800 font-semibold">
                <tr>
                  <th className="p-2.5">Medicine</th>
                  <th className="p-2.5">Frequency</th>
                  <th className="p-2.5">Duration</th>
                  <th className="p-2.5">Instructions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
                {(rx.medications || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center italic text-slate-500">
                      No medications prescribed — non-pharmacological / diagnostic plan only.
                    </td>
                  </tr>
                ) : (
                  rx.medications.map((rawMed, idx) => {
                    const med = normalizeMedication(rawMed);
                    return (
                      <tr key={idx}>
                        <td className="p-2.5">
                          <span className="font-bold block">{med.brandName || med.name}</span>
                          {med.genericName && (
                            <span className="text-[11px] text-teal-600 block">{med.genericName}</span>
                          )}
                          {med.dosage && (
                            <span className="text-[10px] text-slate-500">{med.dosage}</span>
                          )}
                        </td>
                        <td className="p-2.5">{med.frequency}</td>
                        <td className="p-2.5">{med.duration}</td>
                        <td className="p-2.5">{med.instructions}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-neutral-800">
            <span className="font-mono text-slate-500">{rx.referenceCode || record.id}</span>
            {isApproved && signOff?.doctorName ? (
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="w-4 h-4" />
                Signed: {signOff.doctorName}
                {signOff.regNo ? ` (${signOff.regNo})` : ''}
              </span>
            ) : (
              <span className="font-bold text-red-700 dark:text-red-300">
                UNSIGNED DRAFT — PENDING PHYSICIAN SIGN-OFF
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
