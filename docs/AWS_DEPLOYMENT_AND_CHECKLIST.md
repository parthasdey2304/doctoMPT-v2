# DoctoMPT Unified Clinical Core — Cloud Deployment Architecture & Production Readiness Checklist

> **Scope:** Target production deployment alignment for the Unified Clinical Core (`feat/clinical-core-fixes`) across Vercel (Next.js BFF + UI), scale-to-zero HTTPS Python containers (AWS App Runner / ECS Fargate / Google Cloud Run), asynchronous event workers (AWS Lambda + SQS + EventBridge), Managed PostgreSQL (`pgvector`), Neo4j AuraDB, and encrypted S3 (`SSE-KMS`).

---

## 1. Target Cloud Architecture

```
                     ┌────────────────────────────────────────┐
                     │  Vercel Edge / Next.js 16 BFF + UI     │
                     │  (/, /hospital, /old-doctor, /records) │
                     │  - HttpOnly JWT Auth + RBAC            │
                     │  - Server-only CLINICAL_CORE_URL (HTTPS)│
                     └───────────────────┬────────────────────┘
                                         │ HTTPS + X-API-Key + X-Actor-Token
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  HTTPS Scale-to-Zero API Containers                                         │
│  (AWS App Runner / ECS Fargate + ALB / Google Cloud Run)                    │
│  - Container: backend/Dockerfile (python:3.12-slim, non-root appuser, PORT) │
│  - Health probe: GET /health (non-PHI readiness status)                     │
│  - 10-node ClinicalCoreGraph + Deterministic Red-Flag & Safety Validator    │
└───────────┬───────────────────────────────┬─────────────────────────────────┘
            │                               │
            ▼                               ▼
┌───────────────────────────┐   ┌─────────────────────────────────────────────┐
│ Managed PostgreSQL 16     │   │ Neo4j AuraDB (Clinical Knowledge Graph)     │
│ + pgvector                │   │ - :Brand, :ActiveSalt, :DrugClass           │
│ - 001_clinical_core.sql   │   │ - :INTERACTS_WITH, :CONTRAINDICATED_IN      │
│ - LangGraph PostgresSaver │   │ - :CROSS_REACTS_WITH, :SUBSTITUTE_FOR       │
│ - Tier 2 EHR & Tier 3 RAG │   │ - Populated via ingest_clinical_kg.py       │
│ - Immutable Audit Log     │   └─────────────────────────────────────────────┘
└───────────┬───────────────┘
            │
            ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Async Media, OCR & Scheduled Compliance Pipeline (AWS Event-Driven)        │
│                                                                             │
│  1. S3 Private Bucket (SSE-KMS, Block Public Access, TLS-only policy)       │
│     └─► S3 ObjectCreated Event ──► Amazon SQS (OCR Queue + DLQ)             │
│            └─► AWS Lambda Worker (PDF page split + Pillow preprocessing +  │
│                multimodal extraction + Drug Master fuzzy match)             │
│                └─► Writes pending_verification artifact -> Postgres         │
│                                                                             │
│  2. Amazon EventBridge Scheduler                                            │
│     ├─► Daily CI Safety Check: runs backend/evals/run_evals.py --strict     │
│     └─► Retention & DPDP Erasure Job: purges expired unconfirmed media/keys │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 1.1 Container & Proxy Alignment
- **Container (`backend/Dockerfile`):** Multi-stage `python:3.12-slim` image, non-root `appuser`, binds `0.0.0.0:${PORT:-8000}` for AWS App Runner / ECS / Google Cloud Run scale-to-zero, and defines a `/health` `HEALTHCHECK`. Contains **zero hardcoded secrets**.
- **Local Full-Stack Dev (`backend/docker-compose.yml`):** Orchestrates `postgres` (`pgvector/pgvector:pg16` initialized with `backend/migrations/001_clinical_core.sql`), `neo4j:5.20.0`, `minio` (local S3-compatible object store), and `backend` (`uvicorn`) with every credential parameterized via `${...:?}` env vars.
- **TLS Proxy (`backend/nginx_doctompt.conf`):** Enforces HTTPS (`listen 443 ssl http2`, HTTP -> HTTPS 301 redirect), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, per-IP rate limiting (`api_limit` and `ocr_limit`), and strict Vercel origin CORS without any hardcoded EC2 IP.
- **Frontend BFF (`lib/clinical-core-client.ts`):** Requires `https://` for `CLINICAL_CORE_URL` whenever `APP_ENV=production` and `NODE_ENV=production` (failing closed with `503` otherwise).

### 1.2 Async OCR & Scheduled Compliance Workers
- **S3 Event -> SQS -> Lambda (Async OCR & PDF Splitting):** Large multi-page lab PDFs uploaded via pre-signed S3 URLs trigger an S3 `ObjectCreated` notification into an encrypted SQS queue (`doctompt-ocr-ingest.fifo`) with a Dead-Letter Queue (`doctompt-ocr-dlq`). A stateless Lambda function splits pages, normalizes contrast/orientation, invokes the multimodal extractor, fuzzy-matches medications against `indian_drug_master.json`, and persists `ocr_artifacts` strictly with `verification_status='pending_verification'`.
- **EventBridge Scheduler:**
  1. **Daily Safety Regression Job:** Executes `python -m evals.run_evals --strict` against the pinned model/prompt version and pages on-call engineering if any of the 4 safety gates regress.
  2. **DPDP Data Retention & Erasure Sweep:** Deletes expired temporary media objects and executes verified patient erasure workflows while preserving immutable `clinical_audit_log` integrity hashes.

---

## 2. Explicit External Account Action Checklist (Pre-Production Mandatory)

> **CRITICAL:** Do NOT enable `APP_ENV=production` for live patient traffic until every item below is completed by the account owner and verified in staging.

### 2.1 Immediate Credential Rotation & Git History Purge
- [ ] **Rotate ElevenLabs API Key:** Revoke the previously committed key (`sk_f89f...924f`) in the ElevenLabs dashboard and provision a fresh server-only `ELEVENLABS_API_KEY` in Vercel / AWS Secrets Manager.
- [ ] **Rotate Neo4j AuraDB Credentials:** Change the Neo4j AuraDB user password (retiring the legacy `"doctompt_secret_password"` literal) and update `NEO4J_PASSWORD` in AWS Secrets Manager.
- [ ] **Rotate Backend Service & JWT Secrets:** Generate high-entropy 256-bit random values for `API_SECRET_KEY` / `CLINICAL_CORE_API_KEY`, `JWT_SECRET`, and `AUTH_JWT_SECRET` (never reuse `"doctompt_secure_bridge_2026"`).
- [ ] **Rotate Gemini & Third-Party Keys:** Rotate `GEMINI_API_KEY` and any Firebase/Supabase service keys that existed prior to repository lockdown.
- [ ] **Purge Git History:** Run `git-filter-repo` (or BFG Repo-Cleaner) on the upstream repository to scrub legacy hardcoded secrets from all historical commits, force-push protected branches, and invalidate old clone mirrors.

### 2.2 Cloud Infrastructure & Database Provisioning
- [ ] **Provision Managed PostgreSQL 16 (`pgvector`):** Provision AWS RDS PostgreSQL 16 / Aurora Serverless v2 (or Supabase/Neon with private networking and TLS `sslmode=require`), enable `pgcrypto` and `vector`, and apply `backend/migrations/001_clinical_core.sql`. Verify `trg_clinical_audit_no_update` and `trg_clinical_audit_no_delete` are active on `clinical_audit_log`.
- [ ] **Provision Private S3 Bucket (`SSE-KMS`):** Create private S3 bucket (e.g., `doctompt-clinical-media-prod`) with Block Public Access ON, default `SSE-KMS` customer-managed CMK encryption, TLS-only bucket policy (`aws:SecureTransport == true`), and IAM least-privilege role (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` scoped to prefix + `kms:Encrypt`/`kms:Decrypt`).
- [ ] **Provision Neo4j AuraDB & Ingest KG:** Provision Neo4j AuraDB Professional/Enterprise over `neo4j+s://` TLS, set `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, and run:
  ```bash
  python backend/scripts/ingest_clinical_kg.py --json backend/data/indian_drug_master.json
  ```
- [ ] **Configure Production Identity Provider (IdP):** Connect AWS Cognito, Supabase Auth, or Firebase Auth with verified email/MFA and signed role claims (`patient`, `doctor`, `admin`). Confirm `ENABLE_DEMO_AUTH` is **unset / `false`** in production so `POST /api/auth/session` passwordless role escalation returns `403 DEMO_AUTH_DISABLED`.
- [ ] **Configure TLS & Secrets:** Terminate TLS 1.2/1.3 at AWS App Runner / ALB / Cloud Run (or Nginx with ACM/Certbot) and verify `CLINICAL_CORE_URL` uses `https://` in Vercel Production env vars.

### 2.3 Licensed Clinician Onboarding & Sign-Off Governance
- [ ] **Verify Clinician Credentials:** Before granting `doctor` role claims for `POST /api/clinical-core/encounters/{id}/signoff`, verify each clinician's active **NMC (National Medical Commission)** or **State Medical Council** registration number (`regNo`) and medical qualification.
- [ ] **Enforce Draft-Only Boundary:** Confirm unsigned AI outputs (`physicianSignOff.status !== 'approved'`) display the Draft-Only banner in UI and PDF exports (`isDraft === true`) and never carry auto-generated registration numbers.
- [ ] **Configure Clinical Escalation Contacts:** Validate emergency helplines (`112`, Tele-MANAS `14416`) and hospital department routing (`departmentId`, `specialistDoctorId`) with the medical director.

### 2.4 India DPDP Act 2023 Compliance & External Clinical Safety Audit
- [ ] **Explicit Informed Consent Notice:** Present clear, itemized DPDP Act 2023 consent before collecting health data, voice/video streams, or OCR document uploads, with granular withdrawal support.
- [ ] **Data Minimization & PHI Redaction:** Verify raw `clientIp` and `userAgent` are absent from EMR records, OpenTelemetry spans redact PHI via `observability.py` / `lib/observability.ts`, and media binaries remain solely in encrypted S3 (`MediaRef` pointers only in Postgres).
- [ ] **Right to Erasure & Retention Policy:** Implement and test the Data Principal erasure workflow (deleting `patient_profiles`, `encounters`, `ocr_artifacts`, `encounter_summaries`, and S3 objects while keeping non-PHI anonymized audit proof) and define retention windows.
- [ ] **External Clinical Safety & Security Audit:** Complete independent physician review of the Golden Clinical Eval Suite (`backend/evals/golden_cases.json`), penetration test of RBAC/ownership boundaries, and formal Clinical Safety Sign-off prior to onboarding real patients.
