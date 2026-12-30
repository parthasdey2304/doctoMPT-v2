'use client';

import React from 'react';
import { Download, X } from 'lucide-react';

export interface LightboxImageData {
  src: string;
  caption: string;
  timestamp: string;
  format: string;
}

interface PhotoLightboxProps {
  image: LightboxImageData | null;
  onDownload: (src: string, caption: string, format: string) => void;
  onClose: () => void;
}

export function PhotoLightbox({ image, onDownload, onClose }: PhotoLightboxProps) {
  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center p-4 bg-black/88 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Clinical photo preview"
    >
      <div
        className="w-full max-w-3xl flex items-center justify-between gap-3 mb-3 px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-sm font-bold text-white truncate">{image.caption}</p>
          <p className="text-[11px] text-white/65">
            {image.timestamp} · .{image.format.toUpperCase()} image
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onDownload(image.src, image.caption, image.format)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .{image.format}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors cursor-pointer"
            aria-label="Close image preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image.src}
        alt={image.caption}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[78dvh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/15 bg-slate-950"
      />
    </div>
  );
}
