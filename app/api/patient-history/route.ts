import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import type { SavedConsultation } from '@/types/consultation';
import { isFirebaseConfigured, listConsultationsFromFirestore } from '@/lib/firebase-db';
import {
  formatPatientHistoryForDoctor,
  matchConsultationsByPatient,
} from '@/lib/patient-memory';

function loadLocalFallback(): SavedConsultation[] {
  try {
    const dbFile = path.join(process.cwd(), '.data', 'consultations.json');
    if (!fs.existsSync(dbFile)) return [];
    const content = fs.readFileSync(dbFile, 'utf8');
    const parsed = JSON.parse(content || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const name = (searchParams.get('name') || '').trim();
    const age = (searchParams.get('age') || '').trim();
    const excludeId = (searchParams.get('excludeId') || '').trim() || undefined;
    const limitRaw = Number(searchParams.get('limit') || '5');
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 10) : 5;

    let allConsultations: SavedConsultation[] = [];
    let source: 'firebase' | 'local' = 'local';

    if (isFirebaseConfigured()) {
      try {
        allConsultations = await listConsultationsFromFirestore();
        source = 'firebase';
      } catch (err) {
        console.warn('Patient history Firestore lookup failed, falling back to local:', err);
        allConsultations = loadLocalFallback();
        source = 'local';
      }
    } else {
      allConsultations = loadLocalFallback();
      source = 'local';
    }

    if (!name) {
      return NextResponse.json({
        source,
        totalFound: 0,
        matches: [],
        summary: '',
        message: 'Provide a patient name to search previous consultations.',
      });
    }

    const matches = matchConsultationsByPatient(allConsultations, name, age || undefined, {
      excludeId,
      limit,
    });

    const summary = formatPatientHistoryForDoctor(matches);

    return NextResponse.json({
      source,
      totalFound: matches.length,
      matches: matches.map((m) => ({
        id: m.id,
        createdAt: m.createdAt,
        patientName: m.patientName,
        patientAge: m.patientAge,
        primaryCondition: m.primaryCondition,
        chiefComplaint: m.chiefComplaint,
        symptoms: m.symptoms || [],
        clinicalImpression: m.clinicalImpression,
        photoCount: (m.transcript || []).filter((t) => Boolean(t.imagePreview || t.imageCaption)).length,
        hasPrescription: Boolean(m.prescription),
        referenceCode: m.prescription?.referenceCode,
      })),
      summary,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load patient history';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
