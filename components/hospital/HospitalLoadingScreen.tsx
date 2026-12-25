/** Instant-paint SSR hero shown while the 3D hospital bundle & textures load (keeps LCP < 0.5s). */
export function HospitalLoadingScreen() {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-sky-50 via-slate-100 to-teal-50/70 px-6 text-slate-900"
      role="status"
      aria-live="polite"
    >
      <div className="max-w-sm w-full rounded-3xl bg-white/90 p-7 text-center shadow-xl ring-1 ring-slate-900/10">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-md shadow-teal-600/25">
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          DoctoMPT Medical Center
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Preparing the interactive 3D clinic &amp; specialists…
        </p>
        <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-teal-600 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
