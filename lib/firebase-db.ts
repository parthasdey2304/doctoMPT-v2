/**
 * @deprecated Retired in Milestone M1 (Consolidated Persistence).
 * Clinical encounters and patient history are persisted exclusively through
 * `lib/clinical-core-client.ts` (FastAPI Clinical Core -> PostgreSQL + pgvector + S3).
 *
 * This module remains only as an explicit deprecation guard so no legacy code
 * silently writes clinical PHI to Cloud Firestore.
 */
import type { SavedConsultation } from '@/types/consultation';

export function isFirebaseConfigured(): boolean {
  return false;
}

export async function saveConsultationToFirestore(
  _record: SavedConsultation
): Promise<{ id: string; createdAt: string }> {
  throw new Error(
    'Firebase Firestore clinical persistence has been retired in favor of Clinical Core PostgreSQL.'
  );
}

export async function listConsultationsFromFirestore(): Promise<SavedConsultation[]> {
  throw new Error(
    'Firebase Firestore clinical persistence has been retired in favor of Clinical Core PostgreSQL.'
  );
}
