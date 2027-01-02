import { describe, it, expect } from 'bun:test';
import {
  CLINICAL_404_DIAGNOSIS,
  executeReloadToMain,
} from '@/lib/not-found-utils';

describe('Clinical-Themed 404 Diagnosis & Ward Utilities', () => {
  it('defines valid 404 route diagnosis code and transparent AI triage assistant role', () => {
    expect(CLINICAL_404_DIAGNOSIS.code).toBe('404');
    expect(CLINICAL_404_DIAGNOSIS.attendingPhysician).toBe('DoctoMPT AI Triage Assistant');
    expect(CLINICAL_404_DIAGNOSIS.specialization).toContain('Not a Licensed Physician');
    expect(CLINICAL_404_DIAGNOSIS.condition).toContain('Acute Route Deficiency');
    expect(CLINICAL_404_DIAGNOSIS.status).toContain('Unregistered');
  });

  it('provides clinical vitals indicating a route flatline', () => {
    expect(CLINICAL_404_DIAGNOSIS.vitals.pulse).toContain('0 bpm');
    expect(CLINICAL_404_DIAGNOSIS.vitals.pulse).toContain('Flatline');
    expect(CLINICAL_404_DIAGNOSIS.vitals.bloodPressure).toBe('0/0 mmHg');
    expect(CLINICAL_404_DIAGNOSIS.vitals.oxygenSaturation).toBe('0% SpO2');
    expect(CLINICAL_404_DIAGNOSIS.vitals.temperature).toBeDefined();
  });

  it('contains treatment plan recommending return to main pre-consultation room and records portal', () => {
    expect(CLINICAL_404_DIAGNOSIS.treatmentPlan.length).toBeGreaterThanOrEqual(3);
    const hasReloadPlan = CLINICAL_404_DIAGNOSIS.treatmentPlan.some(
      (plan) => plan.includes('Pre-Consultation Room') && plan.includes('/')
    );
    expect(hasReloadPlan).toBe(true);

    const hasRecordsPlan = CLINICAL_404_DIAGNOSIS.treatmentPlan.some(
      (plan) => plan.includes('/records')
    );
    expect(hasRecordsPlan).toBe(true);
  });

  it('lists clinic wards including main consultation and records portal', () => {
    const wardPaths = CLINICAL_404_DIAGNOSIS.wards.map((w) => w.path);
    expect(wardPaths).toContain('/');
    expect(wardPaths).toContain('/records');

    const consultationWard = CLINICAL_404_DIAGNOSIS.wards.find((w) => w.path === '/');
    expect(consultationWard?.title).toBeDefined();
    expect(consultationWard?.badge).toBeDefined();
  });

  it('executeReloadToMain safely handles browser vs server environments', () => {
    if (typeof window === 'undefined') {
      const result = executeReloadToMain('/');
      expect(result).toBe(false);
    } else {
      const originalLocation = window.location;
      try {
        const mockLocation = { href: '' } as Location;
        Object.defineProperty(window, 'location', {
          value: mockLocation,
          writable: true,
          configurable: true,
        });
        const executed = executeReloadToMain('/');
        expect(executed).toBe(true);
        expect(mockLocation.href).toBe('/');
      } finally {
        Object.defineProperty(window, 'location', {
          value: originalLocation,
          writable: true,
          configurable: true,
        });
      }
    }
  });

  it('transparently labels AI assistant status and includes 112 emergency guidance', () => {
    const textBlob = JSON.stringify(CLINICAL_404_DIAGNOSIS);
    expect(textBlob).toContain('AI triage assistant');
    expect(textBlob).toContain('112');
    expect(textBlob).not.toContain('Dr. DoctoMPT');
    expect(textBlob).not.toContain('Chief Virtual Physician');
  });
});
