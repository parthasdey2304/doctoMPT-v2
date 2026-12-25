import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Live Doctor | DoctoMPT - Real-Time Telehealth & Prescriptions',
  description:
    'Real-time camera and voice consultation with Dr. DoctoMPT powered by Gemini 4 Live and instant multi-page PDF prescriptions.',
};

export default function LiveDoctorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <link
        rel="preconnect"
        href="https://generativelanguage.googleapis.com"
        crossOrigin="anonymous"
      />
      <link
        rel="preload"
        as="image"
        href="/dr-doctompt-live.jpg"
        media="(min-width: 1024px)"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        href="/dr-doctompt-phone.jpg"
        media="(max-width: 1023px)"
        fetchPriority="high"
      />
      {children}
    </>
  );
}
