import type { Metadata } from 'next';
import { HospitalLoader } from '@/components/hospital/HospitalLoader';

export const metadata: Metadata = {
  title: 'DoctoMPT Medical Center',
  description: 'Walk through the DoctoMPT 3D hospital and find a specialist consultation room.',
};

export default function HospitalPage() {
  return <HospitalLoader />;
}
