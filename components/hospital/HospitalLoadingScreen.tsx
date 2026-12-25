/** Shown while the 3D bundle downloads and again while its textures load. */
export function HospitalLoadingScreen() {
  return (
    <div className="absolute inset-0 grid place-items-center bg-slate-100 text-slate-900" role="status">
      <div className="text-center">
        <div className="mx-auto size-8 animate-spin rounded-full border-2 border-slate-300 border-t-teal-700 motion-reduce:animate-none" />
        <p className="mt-4 text-sm font-semibold">Opening DoctoMPT Medical Center</p>
      </div>
    </div>
  );
}
