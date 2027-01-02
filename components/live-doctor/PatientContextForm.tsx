'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import type { PatientContext } from '@/lib/schemas/clinical-core';

interface PatientContextFormProps {
  value: PatientContext;
  onChange: (next: PatientContext) => void;
  defaultExpanded?: boolean;
}

function parseList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function PatientContextForm({
  value,
  onChange,
  defaultExpanded = false,
}: PatientContextFormProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const summaryBits = [
    value.allergies.length > 0 ? `${value.allergies.length} allergy` : null,
    value.pregnancyStatus !== 'unknown' ? value.pregnancyStatus.replace('_', ' ') : null,
    typeof value.weightKg === 'number' ? `${value.weightKg}kg` : null,
    value.chronicConditions.length > 0 ? `${value.chronicConditions.length} condition` : null,
  ].filter(Boolean);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-neutral-800/60 cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="font-bold text-slate-800 dark:text-neutral-200">
            Safety Intake Context
          </span>
          {summaryBits.length > 0 ? (
            <span className="text-[10px] text-teal-700 dark:text-teal-300 truncate">
              · {summaryBits.join(' · ')}
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 truncate">
              · Allergies / Weight / Pregnancy (unknown)
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="p-3 pt-2 border-t border-slate-100 dark:border-neutral-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">
              Known Allergies (comma-separated)
            </span>
            <input
              type="text"
              value={value.allergies.join(', ')}
              onChange={(e) =>
                onChange({ ...value, allergies: parseList(e.target.value) })
              }
              placeholder="e.g. Penicillin, Sulfa"
              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
            />
          </label>

          <label className="block">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">
              Chronic Conditions
            </span>
            <input
              type="text"
              value={value.chronicConditions.join(', ')}
              onChange={(e) =>
                onChange({
                  ...value,
                  chronicConditions: parseList(e.target.value),
                })
              }
              placeholder="e.g. CKD Stage 3, Diabetes"
              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
            />
          </label>

          <label className="block">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">
              Pregnancy / Lactation
            </span>
            <select
              value={value.pregnancyStatus}
              onChange={(e) =>
                onChange({
                  ...value,
                  pregnancyStatus: e.target.value as PatientContext['pregnancyStatus'],
                })
              }
              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
            >
              <option value="unknown">Unknown</option>
              <option value="not_pregnant">Not Pregnant</option>
              <option value="pregnant">Pregnant</option>
              <option value="lactating">Lactating</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">
                Weight (kg)
              </span>
              <input
                type="number"
                min={0.5}
                max={400}
                step="0.5"
                value={value.weightKg ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  const num = Number(val);
                  onChange({
                    ...value,
                    weightKg: val && Number.isFinite(num) && num > 0 ? num : null,
                  });
                }}
                placeholder="Unknown"
                className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">
                Age (yrs)
              </span>
              <input
                type="number"
                min={0}
                max={120}
                value={value.ageYears ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  const num = Number(val);
                  onChange({
                    ...value,
                    ageYears:
                      val && Number.isFinite(num) && num >= 0 && num <= 130
                        ? num
                        : null,
                  });
                }}
                placeholder="Unknown"
                className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
