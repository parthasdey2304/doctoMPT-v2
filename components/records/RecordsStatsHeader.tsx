'use client';

import React from 'react';
import Link from 'next/link';
import {
  Database,
  Hospital,
  Moon,
  PhoneCall,
  Pill,
  RefreshCw,
  Search,
  Sparkles,
  Stethoscope,
  Sun,
  X,
} from 'lucide-react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';
import type { RecordsFilterMode, RecordsStats } from '@/lib/records-utils';

interface RecordsStatsHeaderProps {
  theme: 'light' | 'dark';
  isLoading: boolean;
  totalCount: number;
  filteredCount: number;
  stats: RecordsStats;
  searchQuery: string;
  filterMode: RecordsFilterMode;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onChangeSearch: (q: string) => void;
  onChangeFilter: (mode: RecordsFilterMode) => void;
}

export function RecordsStatsHeader({
  theme,
  isLoading,
  totalCount,
  filteredCount,
  stats,
  searchQuery,
  filterMode,
  onToggleTheme,
  onRefresh,
  onChangeSearch,
  onChangeFilter,
}: RecordsStatsHeaderProps) {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/90 dark:border-neutral-800/80 bg-white/95 dark:bg-[#09090b]/90 backdrop-blur-md px-4 sm:px-6 py-3 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 flex items-center justify-center shadow-md shadow-teal-500/20">
              <Stethoscope className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  DoctoMPT
                </h1>
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30">
                  Clinical Records
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 hidden sm:block">
                Authenticated Patient Consultations, Safety Telemetry &amp; Clinician Sign-Off
              </p>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <AuthSessionBar />
            <Link
              href="/"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Live Doctor</span>
            </Link>
            <Link
              href="/hospital"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold"
            >
              <Hospital className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Hospital</span>
            </Link>
            <Link
              href="/old-doctor"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-xs font-semibold"
            >
              <PhoneCall className="w-3.5 h-3.5 text-teal-600" />
              <span className="hidden sm:inline">Old Doctor</span>
            </Link>
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 cursor-pointer"
              aria-label="Toggle light and dark mode"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      <section className="bg-white dark:bg-neutral-900/80 border border-slate-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Electronic Health Records &amp; Clinician Review
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {stats.totalConsultations} encounters · {stats.totalPrescriptions} drafts/Rx ·{' '}
              {stats.totalMedications} medications · {stats.uniquePatients} patients
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-neutral-400 bg-slate-100 dark:bg-neutral-800 px-2.5 py-1 rounded-lg">
              <span className="font-bold text-slate-900 dark:text-white">{filteredCount}</span> of{' '}
              {totalCount}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-teal-600 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Search patient name, condition, chief complaint, medication, reference..."
              className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-xl pl-9 pr-9 py-2 text-xs focus:outline-none focus:border-teal-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onChangeSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => onChangeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 ${
                filterMode === 'all'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300'
              }`}
            >
              All ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => onChangeFilter('with-rx')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1 shrink-0 ${
                filterMode === 'with-rx'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300'
              }`}
            >
              <Pill className="w-3 h-3" />
              <span>With Draft/Rx ({stats.totalPrescriptions})</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeFilter('without-rx')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 ${
                filterMode === 'without-rx'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300'
              }`}
            >
              Triage Only ({totalCount - stats.totalPrescriptions})
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
