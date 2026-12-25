'use client';

import dynamic from 'next/dynamic';
import { HospitalLoadingScreen } from './HospitalLoadingScreen';

/** `ssr: false` is only allowed inside a client component, hence this thin wrapper. */
const HospitalExperience = dynamic(() => import('./HospitalExperience'), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-50">
      <HospitalLoadingScreen />
    </div>
  ),
});

export function HospitalLoader() {
  return <HospitalExperience />;
}
