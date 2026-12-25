'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

interface HospitalDialogProps {
  labelledBy: string;
  onClose: () => void;
  className: string;
  /** Focused on open for mouse and keyboard users; skipped on touch so no keyboard pops up. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Native modal dialog: the browser supplies the focus trap, Escape handling and top-layer stacking. */
export function HospitalDialog({ labelledBy, onClose, className, initialFocusRef, children }: HospitalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    if (window.matchMedia('(pointer: fine)').matches) initialFocusRef?.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [initialFocusRef]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      className={`m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-none overflow-y-auto overscroll-contain rounded-2xl bg-white p-0 font-sans text-slate-900 shadow-2xl transition duration-300 ease-out select-text backdrop:bg-slate-950/45 motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0 ${className}`}
    >
      {/* First in the DOM so it takes the browser's default focus when no field is focused explicitly. */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute top-3 right-3 z-10 grid size-10 cursor-pointer place-items-center rounded-full bg-white/80 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700"
      >
        <X className="size-5" aria-hidden />
      </button>
      {children}
    </dialog>
  );
}
