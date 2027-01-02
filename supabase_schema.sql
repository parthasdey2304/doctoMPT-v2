-- ==============================================================================
-- Supabase Schema: Clinical Consultation & Electronic Health Records (EMR)
-- Tables: consultations, consultation_transcripts, prescriptions, prescription_medications
-- Enforces strict RLS ownership and RBAC (patient owner_id OR doctor/admin role).
-- ==============================================================================

-- 1. Consultations Table
CREATE TABLE IF NOT EXISTS consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL,
    patient_id TEXT NOT NULL,
    patient_name TEXT,
    patient_age TEXT,
    primary_condition TEXT,
    chief_complaint TEXT,
    symptoms TEXT[] DEFAULT '{}',
    clinical_impression TEXT,
    doctor_notes TEXT,
    clinical_prompt TEXT,
    language TEXT,
    voice_profile TEXT,
    audio_device TEXT,
    status TEXT DEFAULT 'completed',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE consultations ADD COLUMN IF NOT EXISTS owner_id UUID;
ALTER TABLE consultations ADD COLUMN IF NOT EXISTS patient_id TEXT;

-- 2. Consultation Transcripts Table (Child of consultations)
CREATE TABLE IF NOT EXISTS consultation_transcripts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL,
    patient_id TEXT NOT NULL,
    turn_index INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL CHECK (role IN ('doctor', 'patient')),
    text TEXT NOT NULL,
    timestamp_label TEXT,
    image_preview TEXT,
    image_format TEXT,
    image_caption TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE consultation_transcripts ADD COLUMN IF NOT EXISTS owner_id UUID;
ALTER TABLE consultation_transcripts ADD COLUMN IF NOT EXISTS patient_id TEXT;
ALTER TABLE consultation_transcripts ADD COLUMN IF NOT EXISTS image_preview TEXT;
ALTER TABLE consultation_transcripts ADD COLUMN IF NOT EXISTS image_format TEXT;
ALTER TABLE consultation_transcripts ADD COLUMN IF NOT EXISTS image_caption TEXT;

-- 3. Prescriptions Table (Child of consultations)
CREATE TABLE IF NOT EXISTS prescriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL,
    patient_id TEXT NOT NULL,
    patient_name TEXT,
    patient_age TEXT,
    date TEXT,
    chief_complaint TEXT,
    assessment_notes TEXT,
    advice TEXT[] DEFAULT '{}',
    follow_up TEXT,
    reference_code TEXT,
    is_draft BOOLEAN NOT NULL DEFAULT true,
    signoff_status TEXT NOT NULL DEFAULT 'pending_review',
    doctor_signature TEXT,
    doctor_reg_no TEXT,
    signed_at TIMESTAMPTZ,
    clinic_name TEXT DEFAULT 'DoctoMPT Clinical Decision Support',
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS owner_id UUID;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS patient_id TEXT;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS signoff_status TEXT NOT NULL DEFAULT 'pending_review';
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS doctor_reg_no TEXT;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS signed_at TIMESTAMPTZ;

-- 4. Prescription Medications Table (Child of prescriptions)
CREATE TABLE IF NOT EXISTS prescription_medications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL,
    patient_id TEXT NOT NULL,
    medicine_name TEXT,
    brand_name TEXT,
    generic_name TEXT,
    dosage_strength TEXT,
    frequency TEXT,
    timing TEXT,
    duration TEXT,
    clinical_reason TEXT,
    instructions TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE prescription_medications ADD COLUMN IF NOT EXISTS owner_id UUID;
ALTER TABLE prescription_medications ADD COLUMN IF NOT EXISTS patient_id TEXT;

-- Indexes for high-performance relational queries & foreign key lookups
CREATE INDEX IF NOT EXISTS idx_consultations_created_at ON consultations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_owner_id ON consultations(owner_id);
CREATE INDEX IF NOT EXISTS idx_consultations_patient_id ON consultations(patient_id);
CREATE INDEX IF NOT EXISTS idx_transcripts_consultation_id ON consultation_transcripts(consultation_id, turn_index ASC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_consultation_id ON prescriptions(consultation_id);
CREATE INDEX IF NOT EXISTS idx_medications_prescription_id ON prescription_medications(prescription_id);

-- Enable strict Row-Level Security (RLS)
ALTER TABLE consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultation_transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_medications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    -- Drop permissive legacy policies
    DROP POLICY IF EXISTS "Public access consultations" ON consultations;
    DROP POLICY IF EXISTS "Public access consultation_transcripts" ON consultation_transcripts;
    DROP POLICY IF EXISTS "Public access prescriptions" ON prescriptions;
    DROP POLICY IF EXISTS "Public access prescription_medications" ON prescription_medications;

    -- Restrictive owner / doctor / admin policies
    DROP POLICY IF EXISTS "consultations_owner_or_clinician" ON consultations;
    CREATE POLICY "consultations_owner_or_clinician" ON consultations
        FOR ALL TO authenticated
        USING (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'))
        WITH CHECK (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'));

    DROP POLICY IF EXISTS "transcripts_owner_or_clinician" ON consultation_transcripts;
    CREATE POLICY "transcripts_owner_or_clinician" ON consultation_transcripts
        FOR ALL TO authenticated
        USING (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'))
        WITH CHECK (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'));

    DROP POLICY IF EXISTS "prescriptions_owner_or_clinician" ON prescriptions;
    CREATE POLICY "prescriptions_owner_or_clinician" ON prescriptions
        FOR ALL TO authenticated
        USING (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'))
        WITH CHECK (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'));

    DROP POLICY IF EXISTS "medications_owner_or_clinician" ON prescription_medications;
    CREATE POLICY "medications_owner_or_clinician" ON prescription_medications
        FOR ALL TO authenticated
        USING (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'))
        WITH CHECK (auth.uid() = owner_id OR (auth.jwt() ->> 'role') IN ('doctor', 'admin'));
END $$;

-- Revoke anonymous access and grant strictly to authenticated + service_role
REVOKE ALL ON consultations FROM anon;
REVOKE ALL ON consultation_transcripts FROM anon;
REVOKE ALL ON prescriptions FROM anon;
REVOKE ALL ON prescription_medications FROM anon;

GRANT SELECT, INSERT, UPDATE ON consultations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON consultation_transcripts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON prescriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON prescription_medications TO authenticated;

GRANT ALL ON consultations TO service_role;
GRANT ALL ON consultation_transcripts TO service_role;
GRANT ALL ON prescriptions TO service_role;
GRANT ALL ON prescription_medications TO service_role;
