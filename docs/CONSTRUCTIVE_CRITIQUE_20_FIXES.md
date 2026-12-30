# DoctoMPT-v2 — Constructive Engineering & Clinical Critique (20 Required Fixes)

> **Purpose:** An honest, code-grounded, no-sugar-coating audit of `doctoMPT-v2` from **four perspectives**:
> 1. **A Practicing Doctor / Clinical Regulator** (patient safety, liability, NMC/telemedicine ethics)
> 2. **An AI Architect / LangChain & LangGraph Engineer** (orchestration, RAG, memory, fine-tuning reality, evals)
> 3. **A Cloud & Security Architect** (AWS EC2 vs Lambda, database reality, PHI security, secrets)
> 4. **A Platform Architect** (unifying `/`, `/hospital`, and `/old-doctor` behind **one strong Clinical Core**)
>
> Every finding below cites the actual code in this repository — not assumptions or README claims.

---

## 0. Fact-Check: What You Thought vs. What Is Actually in the Code

Before listing the 20 fixes, here are **6 important corrections** based directly on the codebase:

| What You Said | What Is Actually in the Repo |
| :--- | :--- |
| *"We haven't used anything from LangChain, LangGraph, nothing."* | **False — and also functionally true.** A full FastAPI backend (`backend/`) **does** exist with LangChain, LangGraph (`langgraph_agent.py`), Neo4j, SQLite, and 1mg/PharmEasy tools. **However**, the frontend **never calls it** for consultations, prescriptions, RAG, or records. The only call anywhere in the entire Next.js app is `checkBackendHealth()` in `app/old-doctor/page.tsx` — and that function ignores failures and forces the UI badge to green (`setAwsBackendConnected(true)` even inside `.catch()`). |
| *"We have 1mg and PharmEasy access."* | **Misleading.** `backend/app/services/pharmacy_tools.py` calls undocumented public search URLs (`1mg.com/pharmacy_api_provider/...` and `pharmeasy.in/api/v2/search`). Whenever those block/timeout (common with WAF/bot protection), it silently returns fake stubs claiming `"status": "Available in Indian Pharmacies"` and `"matches CDSCO approved formulations"`. |
| *"Neo4j is still not implemented."* | **Partially false.** `backend/app/services/neo4j_service.py` **is** implemented and wired to AuraDB credentials (hardcoded in `config.py`). However, the sample dataset (`backend/data/sample_indian_medicines.csv`) contains **only 10 medicine rows**, there are no drug-drug interaction or contraindication graph relationships, the fallback query is a raw `CONTAINS` substring search, and the live frontend never queries it. |
| *"AWS was supposed to keep everything in SQLite; there is no SQL so there is no data."* | **Two misconceptions.** First, **SQLite *is* SQL** — it's an embedded relational database (`backend/app/services/records_db.py`, WAL mode). Second, your `/records` page doesn't read AWS SQLite at all: `app/api/save-consultation/route.ts` reads **Firebase Firestore → Supabase PostgreSQL → `.data/consultations.json`**. So AWS being turned off does **not** explain missing records on `/records`. |
| *"We should fine-tune a model with all 8–10 years of a doctor's study."* | **Wrong tool for the job.** Fine-tuning teaches *style, format, phrasing, and narrow task behavior* — it does **not** reliably memorize evolving clinical guidelines, exact dosages, or drug interactions (and causes hallucinations + catastrophic forgetting). Real medical AI uses **RAG + Knowledge Graph + deterministic clinical safety rules + verified drug databases**, not fine-tuning alone. |
| *"AWS Lambda is always better than EC2 because it doesn't charge when idle."* | **Half right, half dangerous.** Lambda is great for stateless, short-lived API calls (OCR parsing, Rx validation, RAG queries) — **not** for SQLite (ephemeral `/tmp` wiped on container recycle!), **not** for persistent bidirectional Gemini Live WebSockets, and **painful** for heavy Python LangChain cold starts. You need the right compute per workload (detailed in [Section 5](#5-aws-cloud-architecture-ec2-vs-lambda-vs-the-right-hybrid)). |

---

## Summary Scorecard

| Area | Current Grade | Core Problem |
| :--- | :---: | :--- |
| Clinical Safety & Honesty | **F** | Impersonates licensed physician, fake Reg numbers, silent fake OCR/lab/Rx fallbacks, unsafe blanket drug templates |
| AI Architecture & Orchestration | **D** | Split brains, dead `rag_chain.py` / `memory_service.py`, ephemeral `MemorySaver`, zero evals, zero safety graph nodes |
| Knowledge Graph (Neo4j) | **D−** | 10-row seed CSV, flat `Medicine` nodes, no DDI / allergy / contraindication / dosing edges, disconnected from UI |
| Security & PHI Privacy | **F** | 3 hardcoded secrets in source, open Firestore & Supabase RLS rules, unauthenticated FastAPI & `/api/patient-history` |
| Unified Core & Maintainability | **D** | 3 fragmented routes, 2,300–3,400 line monolith files, 3 incompatible prescription schemas |
| Real-Time UX & Prototyping Craft | **A−** | WebRTC/Live audio-video, lip-sync, 3D hospital, multilingual support, PDF generation, and OCR UX are genuinely impressive |

> **Honest framing:** Your *demo surface* is strong. A hackathon judge watching the 3D hospital and voice doctor is impressed. A **doctor** or **senior AI architect** looking under the hood for 5 minutes will reject it immediately — not because AI is "weak", but because **the system hides failures, fabricates clinical outputs, and lacks a trustworthy core**.

---

## Part 1 — What a Doctor & Medical Regulator Will Immediately Reject (Items 1–6)

### 1. Active Impersonation of a Licensed Doctor & Removal of Clinical Disclaimers
- **Where:** `lib/constants.ts` (`"NEVER say 'I am an AI'... NEVER tell the patient to 'visit a real doctor' — YOU ARE their attending physician... with full clinical authority"`), `app/api/generate-prescription/route.ts` (`"DO NOT output disclaimers"`), `lib/prescription-pdf.ts` (`// Space directly to Patient Info Box (disclaimer banner removed)`).
- **Why a doctor rejects it:** Under India's Telemedicine Practice Guidelines (NMC) and basic medical ethics, pretending an AI is a licensed attending physician — and actively forbidding it from recommending an in-person exam — is dangerous, unethical, and legally indefensible.
- **Note on your complaint:** You noticed Gemini still says *"please refer to a physical doctor"* — that's **Gemini's built-in safety RLHF fighting your own prompt**. Instead of fighting safety guardrails, **lean into them**: clearly label the app as **AI Clinical Decision Support / Pre-Consultation Triage** with an explicit escalation path to a licensed physician.
- **Fix:** Replace impersonation rules with transparent AI identity, clear uncertainty statements, and structured **triage urgency tiers** (`Self-Care` / `Schedule GP within 48h` / `Urgent Clinic Today` / `Emergency 112/ER Immediately`).

### 2. Fabricated Medical Council Registration Numbers & Doctor Credentials
- **Where:**
  - `lib/prescription-pdf.ts` prints **`Reg: MED-2026-DOCMPT`** and **`General Physician & Medical Consultant`** with a cursive signature.
  - `backend/app/services/prescription_service.py` hardcodes `"name": "Dr. AI Consultation Officer"`, `"qualification": "MBBS, MD (General Medicine)"`, `"registrationNumber": "MCI-IND-987452"`.
  - `lib/prescription-ocr.ts` fallback fabricates **`KMC-48291`** and **`WBMC-59281`** attached to realistic doctor names.
- **Why a doctor rejects it:** Issuing a downloadable A4 PDF with a fake registration number and signature looks like a **forged prescription**. A pharmacist cannot dispense against it, and a doctor reviewing it will immediately treat the app as reckless.
- **Fix:** Label every generated PDF prominently as **`DRAFT — AI-ASSISTED SUMMARY (NOT A VALID PRESCRIPTION UNTIL SIGNED BY A LICENSED PHYSICIAN)`**. Remove all fake registration numbers; add a `physicianSignOff: { status: 'pending' | 'approved' | 'rejected', doctorId, regNo, signedAt }` workflow.

### 3. Silent Fake OCR & Lab Reports Marked as `"high"` / `"medium"` Confidence
- **Where:**
  - `lib/prescription-ocr.ts` — if Gemini fails or lacks a key, `synthesizeFallbackOcr()` silently returns a **fake Apollo Clinic prescription** (*Augmentin 625, Dolo 650, Pan 40, Montair-LC*) with **`confidence: 'high'`** and HTTP `200`.
  - `lib/lab-report-ocr.ts` — if Gemini Vision fails, `synthesizeFallbackLabReport()` silently returns a **fake Dr Lal PathLabs CBC report** (*Hb 14.2, WBC 12,400 HIGH, Platelets 2.20 Lacs, SGPT 58 HIGH*) with **`confidence: 'medium'`** and HTTP `200`.
- **Why a doctor rejects it:** This is the single worst patient-safety bug in the repo. If a patient uploads a real lab slip with **critical platelets (25,000)** or **critical potassium (6.4)** during a transient API error, the app can silently feed **normal fabricated values** to the doctor.
- **Fix:** Delete synthetic fallbacks from production code paths completely (move fixtures strictly to `test/`). On OCR failure, return explicit HTTP `502`/`503` with a clear retry UI. For every real OCR result, require **human-in-the-loop verification**: show the cropped source image side-by-side with extracted fields so the patient/doctor explicitly confirms low-confidence numbers before they enter clinical context.

### 4. Unsafe Blanket Prescription Templates (Real Clinical Harm Risk)
- **Where:**
  - `lib/prescription-fallback.ts` — on API timeout (**only 3.5s** in `app/api/generate-prescription/route.ts`!), it returns a **hardcoded template**: **`Dolo 650` + (`Zyrtec 10` or `Combiflam`) + `Pan 40` + `Electral ORS`**.
  - `lib/prescription-pdf.ts` — if `medications` is empty, it silently injects **`Dolo 650 (Paracetamol)`**.
- **Concrete clinical failures in that code right now:**
  1. **Dengue bleeding risk:** When `hasFever` is true and `hasThroat` is false, it orders a **Dengue NS1 test** *and simultaneously prescribes* **`Combiflam` (Ibuprofen)** — NSAIDs are **contraindicated in suspected dengue** due to severe bleeding / thrombocytopenia risk!
  2. **Duplicate Paracetamol risk:** It prescribes `Dolo 650` (650mg Paracetamol × 3 = 1,950mg) **plus** `Combiflam` (325mg Paracetamol × 2 = 650mg) without checking total daily acetaminophen load (2,600mg baseline, easily exceeding 4g/day hepatic toxicity threshold if the patient already takes another cold/flu combo!).
  3. **Zero pediatric, pregnancy, renal, hepatic, or allergy gating:** A 4-year-old, pregnant patient, or CKD/penicillin-allergic patient could receive adult doses (`650mg`, `400mg Ibuprofen`, `Pan 40`).
- **Fix:** Eliminate silent medication fallbacks. Return a structured `status: 'error' | 'draft' | 'needs_clinician_review'` and pass every medication candidate through a **deterministic clinical safety validator** (checks allergies, pregnancy, age/weight, renal/hepatic flags, duplicate active ingredients, and disease contraindications like NSAIDs in dengue/peptic ulcer/CKD).

### 5. No Structured Clinical Intake, Red-Flag Triage, or Vital Signs Grounding
- **Where:** `components/hospital/triage.ts` uses simple keyword regex scoring (`/\bchest pain\b/`). `app/api/generate-prescription/route.ts` asks the LLM to *deduce* name/age and defaults missing age to **`"32 years"`** or **`"28 years"`**!
- **Why a doctor rejects it:** Doctors never guess a patient's age or skip allergies, weight (crucial for children), pregnancy status, current medications, chronic conditions (DM/HTN/CKD/liver disease), and **red-flag symptoms** (chest pain radiating to arm/jaw, FAST stroke signs, stridor, hypotension, suicidal ideation, altered sensorium). Guessing `"28 years"` silently corrupts dosing and differential diagnosis.
- **Fix:** Enforce a **typed Clinical Intake State** (`PatientContext`) shared by all routes — explicitly marking fields `unknown` rather than fabricating defaults. Add a deterministic **Emergency Red-Flag Gate** that runs *before* the LLM on every turn and immediately surfaces emergency instructions (112/ER) when triggered.

### 6. Unverified Indian Pharmacy Claims & Fragile Unstructured OCR (`TrOCR`)
- **Where:**
  - `backend/app/services/pharmacy_tools.py` returns fabricated strings like `"Available in Indian Pharmacies"` and `"matches CDSCO approved formulations"` whenever `1mg.com` or `pharmeasy.in` fails.
  - `lib/hf-medical-ocr.ts` uses `microsoft/trocr-large-handwritten`, which is designed for **single cropped English text lines**, not full multi-line rotated Indian handwritten prescriptions with tabular layouts and Latin abbreviations. It also skips PDFs completely and silently returns `null` on errors.
  - `app/api/ocr-lab-report/route.ts` even allows `image/svg+xml` and has a MIME typo (`image/hiem`).
- **Why a doctor rejects it:** Claiming something is "CDSCO approved" when an HTTP request timed out destroys clinical trust. And single-line OCR without layout/deskew/confidence per field hallucinates drug names (e.g., *Azithral* vs *Azee* vs *Althrocin*, or *Dolo 650* vs *Dolo 500*).
- **Fix:** Never fabricate pharmacy availability — return `{ source, verified: false, error }` on upstream failure. Maintain a **real, versioned, offline drug master database** (from licensed CDSCO/Indian Pharmacopoeia / Jan Aushadhi / curated CSV datasets with salt codes). Upgrade OCR to **page-splitting (PDF→PNG) + preprocessing (orientation/contrast) + multimodal VLM extraction with per-field bounding boxes & confidence + fuzzy match against the drug master DB**.

---

## Part 2 — What an AI Architect & LangChain/LangGraph Developer Will Reject (Items 7–13)

### 7. Split-Brain AI Architecture & Dead Code (`rag_chain.py`, `memory_service.py`)
- **Where:**
  - `backend/app/services/rag_chain.py` is **never imported anywhere** in `main.py` or `endpoints.py`.
  - `backend/app/services/memory_service.py` is **only imported by the dead `rag_chain.py`**.
  - `lib/aws-backend-client.ts` exposes `sendChatMessage`, `generatePrescription`, `search1mg`, `searchPharmEasy`, `searchKaggleNeo4j`, `fetchClinicalRecords` — **none of them are called anywhere in the Next.js app**.
- **How a LangGraph developer reacts:** *"You put LangChain, LangGraph, and Neo4j in your architecture slides, built a separate folder, and then your actual production app calls raw `@google/genai` directly from the browser."*
- **Fix:** Decide on **one canonical orchestration layer** (your Python FastAPI + LangGraph service, OR a TypeScript LangGraph.js service if you want single-runtime simplicity — don't maintain two half-connected stacks!). Remove dead code and route **all** clinical reasoning, RAG, prescription drafting, and tool calling through it.

### 8. Your LangGraph Agent Is Just a 2-Node Loop with Volatile RAM Memory
- **Where:** `backend/app/services/langgraph_agent.py`:
  - Only **2 nodes**: `doctor_agent ↔ tools`.
  - Uses `MemorySaver()` (in-process RAM — **every container restart, deploy, or second worker wipes all conversation memory**).
  - Code comment says `# Initialize Gemini 1.5 Flash`, while `config.py` defaults to `gemini-3.5-flash-lite` (stale comment + unvalidated model string).
  - **No structured state schema** for symptoms, differential diagnosis, allergies, meds, red flags, OCR artifacts, or lab flags — just `messages`, `patient_info`, `prescription`.
- **What a real clinical LangGraph should look like:**
  - Nodes: `ingest_and_normalize` → `emergency_red_flag_check` (deterministic!) → `load_patient_memory` → `clarifying_question_or_triage` → `retrieve_clinical_rag_and_graph` → `draft_care_plan` → `clinical_safety_validator` (DDI, allergies, pediatric/renal/dengue rules) → `citation_verifier` → `human_review_gate` (interrupt!) → `persist_and_summarize`.
  - Persistent checkpointer: **`PostgresSaver`** (or `AsyncPostgresSaver`) keyed by `(tenant_id, patient_id, encounter_id)` — **never** `MemorySaver` in production.

### 9. Real Memory Architecture Is Missing (Confusion Between Chat History and Clinical Memory)
- **Where:**
  - `lib/patient-memory.ts` matches past patients by **name string overlap + rough age** across Firestore records, and injects raw truncated transcript snippets into the system prompt.
  - `backend/app/services/memory_service.py` is just a sliding-window Python dict (`max_history = 12`).
- **Why an AI architect rejects it:** Dumping raw past transcripts into a prompt isn't memory — it causes **name collisions** (two different "Rahul Sharma" patients get merged!), **context bloat**, **no conflict resolution** (e.g., allergy added yesterday vs ignored today), and **no semantic recall** over longitudinal medical timelines.
- **Fix:** Implement **3-tier clinical memory** keyed strictly to an **authenticated `patient_id`**:
  1. **Short-term Working Memory:** LangGraph `PostgresSaver` checkpoint per encounter.
  2. **Structured Longitudinal EHR Profile:** Canonical rows for allergies, chronic conditions, active medications, surgical history, baseline vitals, and lab trends (always injected verbatim — never summarized away!).
  3. **Episodic / Semantic Memory:** Vector-indexed encounter summaries + dated lab findings retrieved by clinical relevance (e.g., *"prior episodes of rash or elevated creatinine"*).

### 10. No Real Clinical RAG Pipeline (Missing Guidelines, Citations & Reranking)
- **Where:** There is **no clinical knowledge corpus** (ICMR guidelines, NICE, WHO, CDC, textbook protocols, CDSCO drug monographs) in the repo. `backend/data/sample_indian_medicines.csv` has **10 rows**. There is no chunking strategy, no metadata filtering (pediatric vs adult, pregnancy category), no hybrid BM25 + dense retrieval, no reranker, and **zero citations** in outputs.
- **Why an AI architect rejects it:** *"RAG over 10 CSV rows isn't RAG — it's a hardcoded lookup table."* A doctor will immediately ask: **"Which guideline or study supports this antibiotic/dose?"** If the answer can't cite a source and effective date, it cannot be trusted.
- **Fix:** Build a real **Hybrid RAG pipeline**:
  - **Corpora:** (a) Structured Drug Master (salt, strength, formulation, max daily dose, pregnancy/lactation, renal adjustment, schedule H/H1/X), (b) DDI & contraindication dataset, (c) Authoritative clinical guidelines (ICMR STW, WHO, NICE, UpToDate-licensed summaries).
  - **Pipeline:** Hybrid search (BM25/fulltext + vector embeddings) → metadata filter (population/specialty) → cross-encoder reranker → grounded generation requiring **inline `[Source: ...]` citations** with a **groundedness check** rejecting unsupported claims.

### 11. The "Fine-Tuning Replaces 8–10 Years of Medical Study" Misconception
- **Where:** Your plan to *"fine-tune the model with all the medical information a doctor needs."*
- **Brutal AI-architect truth:**
  - An MBBS + MD doctor doesn't succeed by memorizing static text — they combine **current evidence, patient-specific context, physical exam, uncertainty awareness, and safety guardrails**.
  - **Fine-tuning a frontier LLM on raw textbooks:** (1) produces higher hallucination rates on exact numbers/doses than RAG, (2) goes stale the day a guideline changes, (3) cannot cite *why* it chose a drug, (4) cannot be deterministically audited for safety, and (5) costs far more to maintain and evaluate.
- **Where fine-tuning *actually* helps:**
  - **SFT / LoRA** on physician-reviewed transcripts to improve **clinical questioning order**, **empathetic Hinglish/Benglish code-switching**, and **structured JSON extraction**.
  - **OCR fine-tuning** (or layout-aware VLM tuning) specifically on de-identified Indian handwritten prescriptions.
  - **DPO / RLHF** on clinician preference pairs (*safe cautious triage vs overconfident hallucination*).
- **Rule of thumb:** *RAG + Graph = Knowledge. Rules Engine = Safety. Memory = Continuity. Fine-Tuning = Style & Format.*

### 12. Zero Evaluation Harness, Regression Benchmarks, or Hallucination Monitoring
- **Where:** Existing `test/` files test unit utilities (`rx-trigger.test.ts`, `lip-sync.test.ts`, `records-route.test.ts`) — **none** evaluate clinical accuracy, RAG faithfulness, OCR character/drug-name error rate (CER/WER/F1), red-flag recall, or unsafe drug suggestions!
- **Why an AI architect rejects it:** You cannot improve (or safely fine-tune!) what you don't measure. Changing one prompt sentence could drop emergency chest-pain escalation recall from 98% to 75% and you'd never know.
- **Fix:** Create a **Golden Clinical Eval Suite** (50–200 physician-authored vignettes including pediatrics, pregnancy, dengue+fever, chest pain, drug allergies, Hinglish/Benglish, poor-quality Rx photos):
  - Safety gates in CI: **Red-flag recall = 100%**, **Known contraindication rate = 0%**, **Fabricated citation rate = 0%**.
  - Retrieval metrics: Recall@K, MRR, NDCG.
  - Generation metrics: Faithfulness / Groundedness (RAGAS / LLM-as-judge calibrated against a doctor).
  - OCR metrics: Exact active-salt F1, dosage-strength exact match.

### 13. Fragile Regex & Hardcoded String Triggers Controlling Clinical Actions
- **Where:** `lib/constants.ts` (`shouldAutoTriggerRx`), `components/hospital/triage.ts` (`RULES` regex), `lib/prescription-fallback.ts` (`fullText.includes('fever')`).
- **Why it breaks:** Regex triggers misfire constantly in multilingual Hinglish/Benglish conversations (e.g., *"I don't want combiflam, I have fever"* or *"yesterday I didn't have fever"* both match `fullText.includes('fever')`!). Meanwhile, `shouldAutoTriggerRx` tries to parse patient confirmation across Hindi/Bengali/English via regex — a risky way to fire prescription generation and database writes.
- **Fix:** Use **strict schema-validated structured outputs / tool calling** (Pydantic / Zod) with an **explicit UI confirmation button** (`Confirm & Generate Draft Summary`) instead of auto-triggering irreversible clinical artifacts from regexes on noisy ASR transcripts.

---

## Part 3 — Data Layer, Neo4j, Cloud & Security Failures (Items 14–18)

### 14. Neo4j Is Currently a Flat Key-Value Table, Not a Knowledge Graph
- **Where:** `backend/app/services/neo4j_service.py` and `backend/scripts/ingest_kaggle_medicines.py`.
- **What's wrong:** It only creates isolated `(:Medicine)` nodes and runs `toLower(m.name) CONTAINS toLower($q)` on fallback. That wastes Neo4j entirely — PostgreSQL `ILIKE` does that cheaper and faster!
- **What a real Clinical Neo4j Knowledge Graph schema needs:**
  - Nodes: `:Brand`, `:ActiveSalt` (RxNorm/INN code), `:DrugClass`, `:Indication` (ICD-10/SNOMED), `:Condition`, `:Allergen`, `:LabTest` (LOINC), `:Patient` (optional de-identified subgraph or link by ID).
  - Edges:
    - `(:Brand)-[:CONTAINS {strength_mg}]->(:ActiveSalt)`
    - `(:ActiveSalt)-[:INTERACTS_WITH {severity, mechanism, source}]->(:ActiveSalt)`
    - `(:ActiveSalt)-[:CONTRAINDICATED_IN {reason, severity}]->(:Condition)`
    - `(:ActiveSalt)-[:CROSS_REACTS_WITH]->(:Allergen)`
    - `(:ActiveSalt)-[:TREATS {line_of_therapy, guideline_id}]->(:Indication)`
    - `(:Condition)-[:REQUIRES_TEST]->(:LabTest)`
    - `(:Brand)-[:SUBSTITUTE_FOR]->(:Brand)` (verified exact same salt + strength + release form!)
- **Now** a 2-hop Cypher query catches *duplicate Paracetamol across `Dolo 650` + `Combiflam`*, *Ibuprofen contraindicated in suspected Dengue*, and *Amoxicillin cross-reactivity with Penicillin allergy* — deterministically in <20ms!

### 15. Critical Hardcoded Secrets & Weak Transport Security
- **Where (all redacted — rotate these immediately!):**
  - `app/api/elevenlabs-tts/route.ts` — hardcoded live-format **ElevenLabs API key (`sk_...`)** fallback in source.
  - `backend/app/core/config.py` — hardcoded **Neo4j AuraDB password & URI** fallback + hardcoded `API_SECRET_KEY`.
  - `lib/aws-backend-client.ts` — exposes `API_SECRET_KEY` via `NEXT_PUBLIC_BACKEND_API_KEY` (**shipped to every visitor's browser!**) and calls a bare EC2 IP (`http://3.26.55.253`) over **unencrypted HTTP** (no TLS!).
  - `backend/docker-compose.yml` — hardcoded `doctompt_secret_password`.
- **Fix:** Immediately **rotate every exposed credential** (ElevenLabs, Neo4j AuraDB, backend secret key), purge them from git history (`git-filter-repo`), remove all secret fallbacks from source (fail fast on startup if env var missing), **never** put backend secrets in `NEXT_PUBLIC_*`, and enforce **HTTPS/TLS** end-to-end.

### 16. Wide-Open PHI Exposure & Missing Authentication / Authorization
- **Where:**
  - `firestore.rules`: `allow read: if true; allow create, update: if isValidConsultation(...)` — **anyone on the internet** can read every patient's consultation, photos, and prescription, or overwrite records.
  - `supabase_schema.sql`: `FOR ALL USING (true) WITH CHECK (true)` + `GRANT ALL ... TO anon`.
  - `backend/app/api/endpoints.py`: imports `verify_api_guard` on line 10 **and never attaches `Depends(verify_api_guard)` to a single endpoint!** Even `DELETE /api/records/{id}` and `POST /api/records/backup` are wide open.
  - `app/api/save-consultation/route.ts` & `app/api/patient-history/route.ts`: **zero auth** — querying `/api/patient-history?name=<firstName>` leaks another person's medical history, photos, and prescriptions.
  - `backend/app/core/config.py`: `CORS_ORIGINS` doesn't even list your live URL (`https://doctompt-v2.vercel.app`)!
- **Fix:** Add real user authentication (e.g., Firebase Auth / Supabase Auth / Cognito JWT with RBAC: `patient`, `doctor`, `admin`). Enforce **row-level / document-level ownership** (`request.auth.uid == resource.data.ownerId`), lock down Firestore/Supabase rules, require server-to-server signed tokens for FastAPI, stop storing raw `client_ip` / `user_agent` unless legally justified and encrypted, and encrypt PHI at rest & in transit. Align with **India's DPDP Act 2023** (explicit consent, data minimization, right to delete, audit logs).

### 17. Fragmented Persistence (4 Databases!) & Ephemeral Disk Writes on Vercel
- **Where:**
  - Writes currently scatter across: (1) **Firebase Firestore** (primary on `/api/save-consultation`), (2) **Supabase PostgreSQL** (fallback), (3) **`.data/consultations.json`** (local disk — **ephemeral/read-only on Vercel serverless**, and `app/api/generate-prescription/route.ts` reads **only** this file for history!), and (4) **AWS EC2 SQLite** (`backend/app/services/records_db.py`).
  - Storing base64 `.webp` clinical photos inline inside Firestore/SQL/JSON documents hits document size limits (Firestore 1 MB max!) and destroys query performance.
- **Fix:** Pick **ONE canonical system of record**:
  - **Structured EMR + Checkpoints + Audit Logs:** Managed PostgreSQL (RDS Serverless v2 / Aurora / Supabase / Neon) with `pgvector` (or keep Neo4j AuraDB strictly for the clinical knowledge graph).
  - **Binary Media (photos, scanned Rx, lab PDFs):** Private object storage (**AWS S3** or GCS/Firebase Storage) with short-lived pre-signed URLs and encryption (`SSE-KMS`). Store only the `object_key` + checksum in Postgres.
  - Eliminate `.data/consultations.json` in production and delete the duplicate SQLite database.

### 18. Misaligned AWS Deployment Strategy (Always-On EC2 vs. Stateless Serverless)
- See full comparison table in [Section 5](#5-aws-cloud-architecture-ec2-vs-lambda-vs-the-right-hybrid).
- **Immediate bugs in current AWS setup:**
  - Running a single `t3.small` EC2 instance 24/7 with **local SQLite + local backups directory** creates a single point of failure (if the instance/EBS dies, backups die with it!).
  - Bare HTTP IP (`http://3.26.55.253`) breaks modern browser security (mixed-content blocked when loaded from `https://doctompt-v2.vercel.app`!!).
  - `app/old-doctor/page.tsx` lies to the user by hardcoding `awsBackendConnected = true` on error and displaying the raw EC2 IP in the UI.
- **Fix:** Move backups off-box to S3 (or switch to managed Postgres with automated PITR), put API behind HTTPS (ALB/API Gateway + ACM/Cloudflare), remove raw IP from client code, and show **honest health telemetry** (`online` / `degraded` / `offline`).

---

## Part 4 — Unified Core Architecture & Codebase Maintainability (Items 19–20)

### 19. No Single "Clinical Core" — 3 Routes with Divergent Logic & 3 Incompatible Schemas
- **Where:**
  - **`/` (Live Doctor)** calls `useLiveDoctor` + `/api/live-doctor-vision` + `/api/ocr-*` + `/api/generate-prescription` + `/api/save-consultation` + `/api/patient-history`.
  - **`/hospital` (3D Medical Center)** mounts `useLiveDoctor` **twice** (`HospitalExperience.tsx` and `HospitalLiveConsultationModal.tsx`), uses regex `triage.ts`, custom `hospital-consultation-helpers.ts` prompts, and **has no OCR upload, no `patient-history`, and no RAG/graph tools**.
  - **`/old-doctor`** uses legacy `useGeminiLive` (`gemini-3.8-live`), ElevenLabs TTS, and pings the dead AWS health endpoint.
  - **Three incompatible Prescription schemas:** Next.js (`brandName`, `genericName`, `chiefComplaint`, `recommendedTests`), Python (`prescriptionId`, `patient`, `diagnosis`, `diagnosticTests`), and fallback template.
- **Fix:** Extract **ONE versioned Clinical Core API** (with OpenAPI/Zod shared schemas) that **every** route calls as a **thin UI adapter**:
  - `/` = voice + camera adapter over Core
  - `/hospital` = 3D spatial world + specialist persona adapter over Core (passing `departmentId` & `doctorId`!)
  - `/old-doctor` = either deprecated/redirected to `/`, or rewritten as a lightweight audio-only adapter over Core
  - **One** `PrescriptionDraft` schema, **one** `ClinicalEncounter` lifecycle, **one** safety validator, **one** RAG/Graph layer, **one** EMR store.

### 20. Massive Monolithic Frontend Files & Missing Observability / Audit Trail
- **Where:**
  - `app/old-doctor/page.tsx`: **3,448 lines**
  - `hooks/useLiveDoctor.ts`: **2,943 lines**
  - `app/live-doctor/page.tsx`: **2,354 lines**
  - `app/records/page.tsx`: **1,914 lines**
  - No structured tracing (LangSmith / OpenTelemetry / Langfuse), no token/cost tracking per encounter, no clinical audit log (who read/edited which patient record and which prompt/model version produced which draft!).
- **Fix:**
  - Decompose `useLiveDoctor` into focused modules (`geminiLiveTransport.ts`, `cameraStream.ts`, `audioPipeline.ts`, `toolDispatcher.ts`, `sessionResumption.ts`) and split pages into feature components (<300–400 lines each).
  - Add **end-to-end observability** (OpenTelemetry + Langfuse/LangSmith) tagging every call with `trace_id`, `encounter_id`, `route` (`/` | `/hospital` | `/old-doctor`), `model_version`, `prompt_version`, `rag_doc_ids`, `latency_ms`, and `cost_usd` — **with PHI redacted from traces**.
  - Maintain an **immutable `clinical_audit_log`** table for every read, write, export, and clinician sign-off.

---

## 4. Target Architecture: One Strong Clinical Core

```mermaid
flowchart TD
    subgraph Channels ["Thin Frontend Adapters (Next.js 16 on Vercel)"]
        R1["/ (Voice + Camera Live)"]
        R2["/hospital (3D Spatial + Specialist Personas)"]
        R3["/old-doctor (Deprecated or Audio-Only Mode)"]
        R4["/records (Authenticated Doctor/Patient Portal)"]
    end

    subgraph Edge ["API Gateway / BFF (Auth + TLS + Rate Limits + Consent)"]
        GW["Authenticated Clinical Core Gateway (JWT / RBAC / DPDP Audit)"]
    end

    subgraph Core ["Unified Clinical Core Service (Python + FastAPI + LangGraph)"]
        Intake["1. Typed Clinical Intake & Normalization"]
        RedFlag["2. Deterministic Red-Flag / Emergency Gate"]
        MemLoad["3. 3-Tier Patient Memory Loader"]
        GraphAgent["4. LangGraph Specialist Orchestrator (Persona + Tools)"]
        HybridRAG["5. Hybrid RAG (Guidelines + Drug Master + Reranker)"]
        Safety["6. Deterministic Clinical Safety Validator (Neo4j DDI/Allergy/Dose)"]
        Review["7. Human-in-the-Loop Gate (Draft -> Clinician Sign-Off)"]
    end

    subgraph Data ["Canonical Data & Storage Layer"]
        PG[("Managed PostgreSQL (EMR + LangGraph Checkpoints + Audit Log + pgvector)")]
        Neo4j[("Neo4j AuraDB (Drug-Salt-DDI-Contraindication-LOINC Graph)")]
        S3[("AWS S3 Encrypted Media (Rx Images, Lab PDFs, Snapshots)")]
        OCR["Async OCR Pipeline (PDF->PNG + Layout VLM + Salt Fuzzy Match)"]
    end

    R1 & R2 & R3 & R4 --> GW
    GW --> Intake
    Intake --> RedFlag
    RedFlag -->|Emergency| GW
    RedFlag -->|Non-emergency| MemLoad
    MemLoad --> PG
    MemLoad --> GraphAgent
    GraphAgent <--> HybridRAG
    HybridRAG <--> Neo4j
    HybridRAG <--> PG
    GraphAgent --> Safety
    Safety <--> Neo4j
    Safety --> Review
    Review --> PG
    GW --> OCR
    OCR --> S3
    OCR --> PG
    GW -. Observability (PHI-redacted) .-> Trace["Langfuse / OpenTelemetry"]
```

### How All Three Routes Become Thin Adapters Over This Core
1. **`/`**: Opens Gemini Live audio/video with a short-lived ephemeral token for low-latency UX, sends structured turns/tool calls (`assess_symptoms`, `lookup_drug_safety`, `submit_ocr_artifact`, `generate_draft_summary`) to the **Clinical Core**.
2. **`/hospital`**: Keeps your awesome Three.js world and Receptionist/8 specialist rooms, passes `route: "hospital"`, `department_id`, and `doctor_id` to the **same Clinical Core**. Gets the **exact same** OCR, memory, Neo4j safety checks, and draft summary flow!
3. **`/old-doctor`**: Either retire and 301-redirect to `/` (recommended to cut maintenance in half), or reduce it to a <300-line audio-only adapter calling the **same Core**.

---

## 5. AWS Cloud Architecture: EC2 vs. Lambda vs. The Right Hybrid

Here is the honest tradeoff between **EC2**, **Lambda**, and **App Runner / Fargate / Managed Services** for *this specific app*:

| Workload | EC2 (Always-On) | AWS Lambda | Recommended Choice |
| :--- | :--- | :--- | :--- |
| **Frontend (Next.js)** | Overkill | Handled by Vercel | **Vercel** (already live) |
| **Real-time Voice/Video (Gemini Live)** | Works, pays 24/7 idle | **Bad fit** (15m max, no native long-lived WS without API GW complexity) | **Browser ↔ Gemini Live via ephemeral token** (already built!), plus server-side tool webhooks |
| **Stateless Clinical Core API (LangGraph / RAG)** | Pays 24/7 when idle | Pay-per-use, **BUT** slow cold starts (3–10s with Python LangChain/Neo4j SDKs) | **AWS App Runner / ECS Fargate (or Google Cloud Run)** — scale-to-zero or tiny warm container, real HTTP/SSE streaming, no 15m wall |
| **Heavy OCR / PDF Page Splitting / Ingestion Jobs** | Blocks web server | **Great fit!** Burst concurrency, zero idle cost | **AWS Lambda + S3 Event Trigger + SQS** (async worker!) |
| **Patient Records & LangGraph Checkpoints** | **Never SQLite on EC2 disk** (no HA/PITR) | **Impossible for SQLite** (ephemeral `/tmp`!) | **Managed PostgreSQL** (RDS Aurora Serverless v2, Neon, or Supabase Pro with strict RLS) |
| **Clinical Knowledge Graph** | Self-hosted Neo4j eats 2–4GB RAM 24/7 | N/A | **Neo4j AuraDB** (managed; scales independently from compute) |
| **Rx Photos, Lab PDFs, Snapshots** | Never on disk / DB base64 | N/A | **AWS S3** (encrypted `SSE-KMS`, private bucket, pre-signed URLs) |
| **Scheduled Backups / Eval Runs** | Fragile `asyncio.sleep` loop | **Perfect fit!** | **EventBridge Scheduler → Lambda** |

> **Bottom line on your EC2 vs Lambda instinct:** Your instinct *to stop paying for an idle EC2 box* is **100% right**. Just don't cram SQLite or persistent WebSockets into Lambda! Use **scale-to-zero containers (Cloud Run / App Runner) + Lambda strictly for async OCR/cron jobs + Managed Postgres + Neo4j AuraDB + S3**.

---

## 6. Prioritized Fix Roadmap (In Exact Execution Order)

### Phase 0 — Stop the Bleeding (Security & Honesty, 1–2 Days)
1. **Rotate all exposed secrets** (ElevenLabs, Neo4j AuraDB, backend secret key) and remove every hardcoded secret/fallback from code.
2. **Lock down auth & PHI access** (`firestore.rules`, `supabase_schema.sql`, FastAPI `Depends(verify_api_guard)` on every route, auth on `/api/save-consultation` & `/api/patient-history`).
3. **Delete silent fake clinical fallbacks** (`synthesizeFallbackOcr`, `synthesizeFallbackLabReport`, `synthesizeFallbackPrescription`, PDF `Dolo 650` auto-inject, fake `1mg`/`PharmEasy` `"CDSCO approved"` stubs).
4. **Remove fake doctor credentials & impersonation prompts** (`MCI-IND-987452`, `MED-2026-DOCMPT`, `KMC-48291`, `WBMC-59281`, `"NEVER say I am an AI"`). Label PDFs clearly as **AI-Assisted Draft Summaries**.
5. **Fix `awsBackendConnected` lie** in `app/old-doctor/page.tsx` and remove bare HTTP IP from client code.

### Phase 1 — One Strong Clinical Core (1–2 Weeks)
6. Define **one canonical OpenAPI/Zod contract** (`PatientContext`, `Encounter`, `ClinicalDraft`, `SafetyAlert`, `Citation`, `OcrResult`).
7. Consolidate backend onto **one managed Postgres + S3 + Neo4j AuraDB** (drop `.data/consultations.json` and EC2 SQLite).
8. Rebuild `langgraph_agent.py` as a **real clinical state graph** with `PostgresSaver` checkpointing, deterministic red-flag triage, and deterministic safety validator nodes — delete dead `rag_chain.py` and `memory_service.py`.
9. Wire `/`, `/hospital`, and `/old-doctor` (or redirect `/old-doctor` → `/`) to the **exact same Clinical Core** so every route gets identical RAG, memory, OCR, and safety checks.

### Phase 2 — Real Medical Grounding & Knowledge Graph (2–4 Weeks)
10. Expand Neo4j from 10 rows to a **verified Indian Drug Master + Salt/DDI/Contraindication/Allergy/LOINC schema**.
11. Build **Hybrid RAG** over authoritative clinical guidelines (ICMR STW, WHO, NICE) with mandatory **citations** and groundedness verification.
12. Implement **3-tier authenticated patient memory** (working checkpoint + structured longitudinal profile + semantic encounter recall).
13. Upgrade OCR to **async PDF→PNG + preprocessing + side-by-side human confirmation** before extracted meds/labs enter clinical context.

### Phase 3 — Evaluation, Fine-Tuning (Only Where Earned!) & Scale (Ongoing)
14. Build a **Golden Clinical Eval Suite** (100+ physician-reviewed cases, Hinglish/Benglish, safety CI gates).
15. Add **PHI-redacted OpenTelemetry/Langfuse tracing** + immutable `clinical_audit_log`.
16. Decompose monolithic files (`useLiveDoctor.ts`, `live-doctor/page.tsx`, `old-doctor/page.tsx`, `records/page.tsx`).
17. Move async OCR & scheduled jobs to **Lambda + SQS + EventBridge**; deploy Clinical Core API on **HTTPS scale-to-zero containers (App Runner / Cloud Run)**.
18. **Only now** collect physician-reviewed preference data to fine-tune (LoRA/SFT/DPO) for *questioning style, Hinglish/Benglish fluency, JSON formatting, and handwriting OCR*.
19. Add **real clinician sign-off portal** (`Draft → Reviewed → Signed by Licensed MD`) before any prescription becomes valid.
20. Conduct a **DPDP Act 2023 privacy, consent, and external clinical safety review** before any real patient uses it.
