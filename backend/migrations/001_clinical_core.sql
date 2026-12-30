-- =============================================================================
-- DoctoMPT Clinical Core Schema (PostgreSQL 16 + pgvector)
-- Migration: 001_clinical_core.sql
--
-- Note: LangGraph PostgresSaver manages its own checkpoint tables
-- (`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations`)
-- via `PostgresSaver.setup()` / `AsyncPostgresSaver.setup()` at initialization.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Canonical Patient Profiles (Tier 2 Longitudinal EHR)
CREATE TABLE IF NOT EXISTS patient_profiles (
    patient_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    display_name TEXT,
    age_years DOUBLE PRECISION,
    sex_at_birth TEXT NOT NULL DEFAULT 'unknown'
        CHECK (sex_at_birth IN ('male', 'female', 'other', 'unknown')),
    weight_kg DOUBLE PRECISION,
    pregnancy_status TEXT NOT NULL DEFAULT 'unknown'
        CHECK (pregnancy_status IN ('pregnant', 'lactating', 'not_pregnant', 'unknown')),
    renal_impairment BOOLEAN,
    hepatic_impairment BOOLEAN,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patient_profiles_tenant
    ON patient_profiles (tenant_id, patient_id);

CREATE TABLE IF NOT EXISTS patient_allergies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE CASCADE,
    allergen TEXT NOT NULL,
    reaction TEXT,
    severity TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (patient_id, allergen)
);

CREATE TABLE IF NOT EXISTS patient_conditions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE CASCADE,
    condition_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (patient_id, condition_name)
);

CREATE TABLE IF NOT EXISTS patient_medications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE CASCADE,
    medication_name TEXT NOT NULL,
    active_salt TEXT,
    dosage TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (patient_id, medication_name)
);

-- 2. Canonical Clinical Encounters (Tier 1 Encounter Store)
CREATE TABLE IF NOT EXISTS encounters (
    encounter_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE RESTRICT,
    channel TEXT NOT NULL CHECK (channel IN ('live_doctor', 'hospital', 'old_doctor')),
    department_id TEXT,
    specialist_doctor_id TEXT,
    language TEXT NOT NULL DEFAULT 'auto'
        CHECK (language IN ('auto', 'en', 'hinglish', 'benglish')),
    status TEXT NOT NULL DEFAULT 'intake'
        CHECK (status IN (
            'intake', 'active', 'red_flag_escalated',
            'draft_ready', 'pending_signoff', 'signed', 'rejected'
        )),
    patient_context JSONB NOT NULL,
    audit_ref_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_encounters_patient_created
    ON encounters (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_tenant_status
    ON encounters (tenant_id, status);

-- 3. Encounter Transcript Turns (References object storage keys; zero inline base64 blobs)
CREATE TABLE IF NOT EXISTS encounter_turns (
    id TEXT PRIMARY KEY,
    encounter_id TEXT NOT NULL REFERENCES encounters(encounter_id) ON DELETE CASCADE,
    turn_index INTEGER NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('patient', 'doctor')),
    text TEXT NOT NULL,
    timestamp_label TEXT NOT NULL DEFAULT '',
    image_format TEXT CHECK (image_format IN ('webp', 'jpeg', 'png')),
    image_caption TEXT,
    media_object_key TEXT,
    media_sha256 TEXT,
    media_mime_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (encounter_id, turn_index)
);

CREATE INDEX IF NOT EXISTS idx_encounter_turns_encounter
    ON encounter_turns (encounter_id, turn_index ASC);

-- 4. Semantic Episodic Summaries (Tier 3 pgvector Memory)
CREATE TABLE IF NOT EXISTS encounter_summaries (
    summary_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    encounter_id TEXT NOT NULL UNIQUE REFERENCES encounters(encounter_id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE CASCADE,
    summary_text TEXT NOT NULL,
    embedding vector(768),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_encounter_summaries_patient
    ON encounter_summaries (patient_id, created_at DESC);

-- 5. Verified OCR Artifacts (objectKey + sha256 + mimeType; human verification gate)
CREATE TABLE IF NOT EXISTS ocr_artifacts (
    artifact_id TEXT PRIMARY KEY,
    encounter_id TEXT NOT NULL REFERENCES encounters(encounter_id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id) ON DELETE RESTRICT,
    kind TEXT NOT NULL CHECK (kind IN ('prescription', 'lab_report')),
    object_key TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    page_count INTEGER NOT NULL DEFAULT 1,
    verification_status TEXT NOT NULL DEFAULT 'pending_verification'
        CHECK (verification_status IN ('pending_verification', 'confirmed', 'rejected')),
    confirmed_by_user_id TEXT,
    confirmed_at TIMESTAMPTZ,
    overall_confidence DOUBLE PRECISION NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ocr_artifacts_encounter
    ON ocr_artifacts (encounter_id, verification_status);

-- 6. Clinical Drafts & Physician Sign-Offs
CREATE TABLE IF NOT EXISTS clinical_drafts (
    draft_id TEXT PRIMARY KEY,
    encounter_id TEXT NOT NULL UNIQUE REFERENCES encounters(encounter_id) ON DELETE CASCADE,
    schema_version TEXT NOT NULL DEFAULT '2.0.0',
    is_draft BOOLEAN NOT NULL DEFAULT TRUE,
    triage_tier TEXT NOT NULL CHECK (
        triage_tier IN ('self_care', 'schedule_gp_48h', 'urgent_clinic_today', 'emergency_112_er')
    ),
    payload JSONB NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS physician_signoffs (
    signoff_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    encounter_id TEXT NOT NULL REFERENCES encounters(encounter_id) ON DELETE CASCADE,
    draft_id TEXT NOT NULL REFERENCES clinical_drafts(draft_id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending_review', 'approved', 'rejected')),
    doctor_id TEXT,
    doctor_name TEXT,
    reg_no TEXT,
    qualification TEXT,
    signed_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_physician_signoffs_encounter
    ON physician_signoffs (encounter_id, created_at DESC);

-- 7. Immutable Append-Only Clinical Audit Log
CREATE TABLE IF NOT EXISTS clinical_audit_log (
    audit_id TEXT PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('patient', 'doctor', 'admin', 'system')),
    action TEXT NOT NULL CHECK (action IN (
        'encounter_read', 'encounter_write', 'ocr_upload', 'ocr_confirm',
        'draft_generate', 'pdf_export', 'physician_signoff',
        'red_flag_triggered', 'audit_read'
    )),
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    patient_id TEXT,
    encounter_id TEXT,
    trace_id TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_log_patient_ts
    ON clinical_audit_log (patient_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_encounter_ts
    ON clinical_audit_log (encounter_id, timestamp DESC);

-- Enforce strict immutability: block UPDATE and DELETE on clinical_audit_log
CREATE OR REPLACE FUNCTION prevent_clinical_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'clinical_audit_log is immutable and append-only (% is prohibited)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_clinical_audit_no_update ON clinical_audit_log;
CREATE TRIGGER trg_clinical_audit_no_update
    BEFORE UPDATE ON clinical_audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_clinical_audit_mutation();

DROP TRIGGER IF EXISTS trg_clinical_audit_no_delete ON clinical_audit_log;
CREATE TRIGGER trg_clinical_audit_no_delete
    BEFORE DELETE ON clinical_audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_clinical_audit_mutation();
