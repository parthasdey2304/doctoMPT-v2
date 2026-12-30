'use client';

import React from 'react';
import Link from 'next/link';
import {
  Eye,
  FileText,
  Hospital,
  MessageSquareText,
  Moon,
  Settings,
  Stethoscope,
  Sun,
} from 'lucide-react';
import { AuthSessionBar } from '@/components/auth/AuthSessionBar';

interface LiveDoctorHeaderProps {
  uiStage: 'landing' | 'conversation' | 'camera';
  isMobileViewport: boolean;
  showDesktopLogs: boolean;
  messageCount: number;
  theme: 'light' | 'dark';
  onShowChat: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export function LiveDoctorHeader({
  uiStage,
  isMobileViewport,
  showDesktopLogs,
  messageCount,
  theme,
  onShowChat,
  onToggleTheme,
  onOpenSettings,
}: LiveDoctorHeaderProps) {
  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-slate-200/80 dark:border-neutral-800/80 bg-white/90 dark:bg-[#09090b]/90 backdrop-blur-md">
      <div className="max-w-[1600px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="hidden min-[420px]:flex w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 items-center justify-center shadow-md shadow-teal-500/20 shrink-0">
              <Eye className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <h1 className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap">
              Live Doctor
            </h1>
          </div>
          <div className="hidden md:block">
            <AuthSessionBar compact />
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="md:hidden">
            <AuthSessionBar compact />
          </div>

          {uiStage !== 'landing' && (
            <button
              type="button"
              onClick={onShowChat}
              className={`${
                showDesktopLogs && !isMobileViewport ? 'lg:hidden' : 'inline-flex'
              } relative flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 text-xs font-semibold cursor-pointer`}
              title="Show Clinical Chat"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>Chat</span>
              {messageCount > 0 && (
                <span className="px-1.5 rounded-full bg-teal-600 text-white text-[10px] font-bold">
                  {messageCount}
                </span>
              )}
            </button>
          )}

          <Link
            href="/old-doctor"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/40 transition-all cursor-pointer shadow-xs text-xs font-semibold"
            title="Open Audio-Only Consultation (/old-doctor)"
          >
            <Stethoscope className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span className="hidden sm:inline">Old Doctor</span>
          </Link>

          <Link
            href="/hospital"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/40 transition-all cursor-pointer shadow-xs text-xs font-semibold"
            title="Open 3D Hospital (/hospital)"
            aria-label="Open 3D Hospital"
          >
            <Hospital className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-teal-600 dark:text-teal-400" />
            <span className="hidden sm:inline">Hospital</span>
          </Link>

          <Link
            href="/records"
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 text-xs font-semibold transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>Records</span>
          </Link>

          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            title="Settings"
            aria-label="Open Live Doctor settings"
          >
            <Settings className="w-4 h-4 text-slate-600 dark:text-neutral-300" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            title="Toggle Light / Dark mode"
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4 text-slate-600" />
            ) : (
              <Sun className="w-4 h-4 text-amber-400" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
