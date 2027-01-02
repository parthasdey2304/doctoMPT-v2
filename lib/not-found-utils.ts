/**
 * Clinical-Themed 404 Not Found Route Triage & Navigation Utilities
 * For DoctoMPT AI Clinical Triage Assistant
 */

export interface ClinicalVitals {
  pulse: string;
  bloodPressure: string;
  oxygenSaturation: string;
  temperature: string;
}

export interface ClinicWard {
  id: string;
  title: string;
  path: string;
  badge: string;
  description: string;
}

export interface Clinical404Diagnosis {
  code: string;
  condition: string;
  status: string;
  attendingPhysician: string;
  specialization: string;
  vitals: ClinicalVitals;
  clinicalImpression: string;
  treatmentPlan: string[];
  wards: ClinicWard[];
}

export const CLINICAL_404_DIAGNOSIS: Clinical404Diagnosis = {
  code: '404',
  condition: 'Acute Route Deficiency & Missing Clinical Ward',
  status: 'Unregistered Digital Endpoint',
  attendingPhysician: 'DoctoMPT AI Triage Assistant',
  specialization: 'AI Clinical Pre-Consultation Triage Assistant (Not a Licensed Physician)',
  vitals: {
    pulse: '0 bpm (Flatline)',
    bloodPressure: '0/0 mmHg',
    oxygenSaturation: '0% SpO2',
    temperature: '98.6°F (Room Temp)',
  },
  clinicalImpression:
    'The requested URL was checked by the DoctoMPT AI triage assistant. No active medical chart, clinical summary, or consultation session exists at this route. For urgent medical emergencies, contact 112 or visit the nearest Emergency Room.',
  treatmentPlan: [
    'Return to the primary AI Pre-Consultation Room (/)',
    'Review saved consultations and physician sign-offs in the Patient Records Portal (/records)',
    'Start a structured AI-assisted intake session to prepare a draft summary for licensed physician review',
  ],
  wards: [
    {
      id: 'consultation',
      title: 'Main AI Consultation Room',
      path: '/',
      badge: 'Active Triage',
      description:
        'Live AI-assisted voice and vision pre-consultation intake and draft clinical summary preparation.',
    },
    {
      id: 'records',
      title: 'Patient EMR & Clinical Records Portal',
      path: '/records',
      badge: 'Records',
      description:
        'Inspect saved consultation histories, safety alerts, and licensed physician sign-offs.',
    },
  ],
};

/**
 * Safely executes a browser reload or navigation to the main clinic page.
 * Returns true if executed in a browser environment.
 */
export function executeReloadToMain(targetUrl: string = '/'): boolean {
  if (typeof window !== 'undefined') {
    try {
      window.location.href = targetUrl;
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
