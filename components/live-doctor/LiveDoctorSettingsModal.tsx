'use client';

import React from 'react';
import { X } from 'lucide-react';
import {
  CONSULTATION_LANGUAGES,
  type ConsultationLanguage,
} from '@/lib/constants';

interface LiveDoctorSettingsModalProps {
  open: boolean;
  draftApiKey: string;
  frameIntervalMs: number;
  selectedLanguage: ConsultationLanguage;
  onChangeDraftApiKey: (val: string) => void;
  onChangeFrameInterval: (ms: number) => void;
  onChangeLanguage: (lang: ConsultationLanguage) => void;
  onSave: () => void;
  onClose: () => void;
}

export function LiveDoctorSettingsModal({
  open,
  draftApiKey,
  frameIntervalMs,
  selectedLanguage,
  onChangeDraftApiKey,
  onChangeFrameInterval,
  onChangeLanguage,
  onSave,
  onClose,
}: LiveDoctorSettingsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold">Live Doctor Settings</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-neutral-300 mb-1.5">
              Consultation Language
            </label>
            <select
              value={selectedLanguage}
              onChange={(e) => onChangeLanguage(e.target.value as ConsultationLanguage)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            >
              {CONSULTATION_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-neutral-300 mb-1.5">
              Google AI Studio Gemini API Key (optional if set on server)
            </label>
            <input
              type="password"
              value={draftApiKey}
              onChange={(e) => onChangeDraftApiKey(e.target.value)}
              placeholder="AIza..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-neutral-300 mb-1.5">
              Live Frame Capture Interval
            </label>
            <select
              value={frameIntervalMs}
              onChange={(e) => onChangeFrameInterval(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            >
              <option value={500}>Every 0.5 seconds (Ultra-fluid)</option>
              <option value={1000}>Every 1 second (Recommended)</option>
              <option value={2000}>Every 2 seconds (Lower quota usage)</option>
            </select>
          </div>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
