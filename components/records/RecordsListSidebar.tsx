'use client';

import React from 'react';
import { MessageSquare, Pill } from 'lucide-react';
import { formatConsultationDate } from '@/lib/records-utils';
import type { SavedConsultation } from '@/types/consultation';

interface RecordsListSidebarProps {
  records: SavedConsultation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function RecordsListSidebar({
  records,
  selectedId,
  onSelect,
}: RecordsListSidebarProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-neutral-400 px-1">
        <span>Encounters ({records.length})</span>
        <span>Select to inspect</span>
      </div>

      <div className="space-y-2.5 max-h-[calc(100vh-250px)] overflow-y-auto pr-1">
        {records.map((item) => {
          const isSelected = selectedId === item.id;
          const dateInfo = formatConsultationDate(item.createdAt);
          const medCount = item.prescription?.medications?.length || 0;
          const signOffStatus = item.physicianSignOff?.status || 'pending_review';

          return (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={() => onSelect(item.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(item.id);
                }
              }}
              className={`p-4 rounded-xl border text-xs cursor-pointer transition-all shadow-xs flex flex-col gap-2 focus:outline-none focus:ring-2 focus:ring-teal-500/50 ${
                isSelected
                  ? 'bg-teal-50/60 dark:bg-teal-950/30 border-teal-500 ring-2 ring-teal-500/20'
                  : 'bg-white dark:bg-neutral-900 border-slate-200 dark:border-neutral-800 hover:border-slate-300 dark:hover:border-neutral-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      isSelected
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300'
                    }`}
                  >
                    {(item.patientName || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white block truncate">
                      {item.patientName || 'Unknown'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                      {item.patientAge || 'Unknown'}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-[10px] text-slate-500 dark:text-neutral-400 block font-mono">
                    {dateInfo.formattedDate}
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-neutral-500 block font-mono">
                    {dateInfo.formattedTime}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-[10px] font-semibold text-teal-700 dark:text-teal-300 line-clamp-1">
                  {item.primaryCondition || item.chiefComplaint || 'General Consultation'}
                </span>
                {medCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <Pill className="w-2.5 h-2.5" />
                    <span>{medCount} Meds</span>
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-neutral-800 text-[10px] text-slate-500">
                    Triage
                  </span>
                )}
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                    signOffStatus === 'approved'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : signOffStatus === 'rejected'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {signOffStatus === 'approved'
                    ? 'Signed'
                    : signOffStatus === 'rejected'
                    ? 'Rejected'
                    : 'Draft'}
                </span>
              </div>

              <p className="text-slate-600 dark:text-neutral-400 text-[11px] line-clamp-2">
                {item.transcript?.[0]?.text || 'No dialogue recorded'}
              </p>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-neutral-800/80 text-[10px] text-slate-500">
                <span className="flex items-center gap-1">
                  <MessageSquare className="w-3 h-3 text-slate-400" />
                  {item.transcript?.length || 0} turns
                </span>
                <span className="font-mono">{item.channel || 'live_doctor'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
