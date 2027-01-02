'use client';

import React, { useState } from 'react';
import { LogIn, LogOut, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { useAuthSession } from '@/hooks/useAuthSession';

interface AuthSessionBarProps {
  compact?: boolean;
  className?: string;
}

export function AuthSessionBar({ compact = false, className = '' }: AuthSessionBarProps) {
  const { user, authenticated, loading, error, signInDemo, signOut } = useAuthSession();
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [doctorIdInput, setDoctorIdInput] = useState('dr_demo_1');
  const [regNoInput, setRegNoInput] = useState('DEMO-TEST-REG');

  const handlePatientSignIn = async () => {
    await signInDemo({
      role: 'patient',
      userId: 'pat_demo_1',
      patientId: 'pat_demo_1',
      displayName: 'Demo Patient',
    });
    setShowCustomForm(false);
  };

  const handleDoctorSignIn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const docId = doctorIdInput.trim() || 'dr_demo_1';
    const regNo = regNoInput.trim() || 'DEMO-TEST-REG';
    await signInDemo({
      role: 'doctor',
      userId: docId,
      doctorId: docId,
      regNo,
      displayName: `Dr. ${docId}`,
    });
    setShowCustomForm(false);
  };

  return (
    <div className={`relative flex items-center gap-1.5 ${className}`}>
      {authenticated && user ? (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-700/60 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 text-xs">
          {user.role === 'doctor' || user.role === 'admin' ? (
            <Stethoscope className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
          ) : (
            <User className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
          )}
          <span className="font-bold uppercase text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/15 text-emerald-800 dark:text-emerald-200">
            {user.role}
          </span>
          <span className="font-mono text-[11px] font-semibold truncate max-w-[110px]">
            {user.userId}
          </span>
          {user.regNo && !compact && (
            <span className="hidden xl:inline text-[10px] text-emerald-700 dark:text-emerald-300">
              ({user.regNo})
            </span>
          )}
          {!compact && (
            <button
              type="button"
              onClick={() =>
                user.role === 'doctor'
                  ? void handlePatientSignIn()
                  : setShowCustomForm((prev) => !prev)
              }
              disabled={loading}
              className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-white/80 dark:bg-neutral-900/80 border border-emerald-300/70 dark:border-emerald-700 text-[10px] font-semibold hover:bg-white cursor-pointer"
              title="Switch demo role"
            >
              {user.role === 'doctor' ? 'Switch Patient' : 'Switch Doctor'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={loading}
            className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 text-slate-600 dark:text-neutral-300 hover:text-rose-700 cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handlePatientSignIn()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-600/60 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-semibold cursor-pointer"
            title="Sign in as demo patient (pat_demo_1)"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{compact ? 'Patient' : 'Demo Patient'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-teal-300 dark:border-teal-600/60 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-900 dark:text-teal-200 text-xs font-semibold cursor-pointer"
            title="Sign in as demo doctor"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{compact ? 'Doctor' : 'Doctor Sign-In'}</span>
          </button>
        </div>
      )}

      {showCustomForm && (
        <form
          onSubmit={handleDoctorSignIn}
          className="absolute right-0 top-full mt-2 w-64 p-3 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 shadow-2xl z-50 space-y-2.5 text-xs"
        >
          <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between">
            <span>Clinician Demo Sign-In</span>
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
          <label className="block">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">Doctor ID</span>
            <input
              type="text"
              value={doctorIdInput}
              onChange={(e) => setDoctorIdInput(e.target.value)}
              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-slate-900 dark:text-white"
              required
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">
              Medical Reg No (Demo Placeholder)
            </span>
            <input
              type="text"
              value={regNoInput}
              placeholder="e.g. DEMO-TEST-REG"
              onChange={(e) => setRegNoInput(e.target.value)}
              className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-slate-900 dark:text-white"
              required
            />
          </label>
          <div className="flex gap-1.5">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold cursor-pointer"
            >
              Sign In Doctor
            </button>
            <button
              type="button"
              onClick={() => void handlePatientSignIn()}
              disabled={loading}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 font-semibold cursor-pointer"
            >
              Patient
            </button>
          </div>
        </form>
      )}

      {error && (
        <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 max-w-[140px] truncate">
          {error}
        </span>
      )}
    </div>
  );
}
