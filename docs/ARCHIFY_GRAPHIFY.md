# 🗺️ Archify & Graphify — System Topology & Codebase Knowledge Graph

DoctoMPT integrates **Archify** (`graphify export callflow-html`) and **Graphify** (`graphify update`) to provide both **visual architectural transparency** and **deterministic AST codebase intelligence** without burning LLM context tokens.

---

## 🏛️ 1. Archify — Visual Architecture & Call-Flow Maps

**Archify** renders the full-stack DoctoMPT topology into a standalone interactive HTML document with Mermaid diagrams, call tables, and pan/zoom controls spanning **Next.js 16 (Vercel)**, the **Three.js 3D Medical Center (`/hospital`)**, **Gemini 4 Live**, **Gemini 3.5 Flash Lite**, **Hugging Face Medical OCR**, **Firebase Cloud Firestore (`doctompt-emr`)**, and the optional **AWS EC2 FastAPI + LangGraph + Neo4j** backend.

### 🔄 End-to-End Visual Interaction Flow

```mermaid
sequenceDiagram
    autonumber
    actor Patient as 👤 Patient (Browser / Camera / Mic)
    participant App as 🌐 Next.js 16 App (/ & /hospital)
    participant Engine as 🏥 Three.js HospitalEngine (/hospital)
    participant GeminiLive as ⚡ Gemini 4 Live (WebSocket)
    participant OCR as 🔬 Hugging Face Medical OCR
    participant RxModel as 💊 Gemini 3.5 Flash Lite (/api/generate-prescription)
    participant DB as 🔥 Firebase Cloud Firestore (doctompt-emr)
    participant PDF as 📑 A4 Portrait PDF (jsPDF)

    Patient->>App: Open / (Live Doctor) or /hospital (3D Medical Center)
    opt /hospital 3D Experience
        App->>Engine: Render Two-Floor Clinic, Dual-Sliding Doors & Crowd
        Engine-->>App: Arrive at Reception / Enter Specialist Chamber (Rooms 101–302)
    end
    App->>GeminiLive: Real-Time Audio + Live Video Frame Stream (Charon / Aoede)
    GeminiLive-->>App: Native Voice Replies + Live Captions + Lip-Sync Pose
    opt Upload Physical Prescription / Lab Report
        Patient->>OCR: Image or Multi-Page PDF (/api/ocr-prescription | /api/ocr-lab-report)
        OCR-->>App: Structured Medications & Lab Reference Flags
        App->>GeminiLive: Inject OCR Context into Active Consultation
    end
    GeminiLive-->>App: Tool Call (route_patient_to_doctor / generate_prescription)
    App->>RxModel: POST /api/generate-prescription
    RxModel-->>App: NMC-Aligned Structured Prescription JSON
    App->>PDF: Render & Download A4 Portrait PDF
    App->>DB: POST /api/save-consultation (Transcript + WebP Snapshots + Rx)
```

### 📊 Archify Interactive Export
- **Call-Flow Architecture:** [`graphify-out/architecture_flow.html`](../graphify-out/architecture_flow.html) — **17 sections · 16 interactive Mermaid diagrams · 15 call tables** with zoom/pan controls.

To regenerate the Archify call-flow HTML:
```bash
graphify export callflow-html \
  --graph graphify-out/graph.json \
  --report graphify-out/GRAPH_REPORT.md \
  --output graphify-out/architecture_flow.html
```

---

## 🕸️ 2. Graphify — AST Codebase Knowledge Graph

**Graphify** indexes the entire DoctoMPT repository via deterministic Abstract Syntax Tree (AST) extraction so developers and coding agents can trace dependencies, god nodes, and architectural communities with **0 token extraction cost**.

### 📈 Current Graph Metrics (`commit: 38396642`, refreshed `2026-12-26`)

| Metric | Measured Value | Notes |
| :--- | :--- | :--- |
| **Files Indexed** | **130 files** (~153,030 words) | Clean `main` tree (`app/`, `components/`, `hooks/`, `lib/`, `backend/`, `docs/`). |
| **Total Nodes** | **1,209 nodes** | Up from 449 nodes (`de2cc19`, Nov 2026) — +169% growth with `/hospital` & Firebase. |
| **Total Edges** | **3,068 edges** | Up from 806 edges — calls, imports, type references, and inferred links. |
| **Communities** | **58 communities** | 44 shown in report, 14 thin omitted. |
| **Extraction Quality** | **94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS** | 175 inferred edges (avg confidence `0.86`); 0 LLM tokens spent. |
| **Import Cycles** | **0 cycles** | Clean modular architecture. |

---

### 👑 God Nodes (Top 10 Architectural Hubs)

1. **`HospitalEngine`** (`43 edges`) — Core Three.js 3D hospital scene, doors, crowd, physics & raycast orchestrator (`components/hospital/HospitalEngine.ts`).
2. **`FirstPersonControls`** (`36 edges`) — Desktop WASD/Arrows/Space jump, Valorant-style look mode & mobile joystick input (`components/hospital/FirstPersonControls.ts`).
3. **`RoomCode`** (`31 edges`) — Shared room ID union (`101–103`, `201–203`, `301–302`) across 3D, triage, voices & minimap (`components/hospital/doctors-config.ts`).
4. **`Profile`** (`31 edges`) — Sculpted body profile definitions for 3D doctors, Receptionist & visitors (`components/hospital/DoctorBodyProfiles.ts`).
5. **`loft()`** (`30 edges`) — Procedural 3D mesh lofting utility for articulated human rigs (`components/hospital/rig-sculpt.ts`).
6. **`three`** (`28 edges`) — Core WebGL 3D engine dependency.
7. **`Vec2`** (`27 edges`) — Single-source-of-truth 2D coordinate contract linking 3D world, collision & minimap (`components/hospital/hospital-layout.ts`).
8. **`next`** (`26 edges`) — App Router framework & serverless API runtime.
9. **`react`** (`26 edges`) — UI component & hook runtime.
10. **`DoctorRig3D`** (`25 edges`) — Articulated 3D staff rig with blinking, eye tracking, breathing & 60 FPS lip-sync (`components/hospital/DoctorRig3D.ts`).

---

### 🔍 Key Communities Detected

- **3D Hospital Core & Crowd:** `HospitalEngine.ts`, `HospitalExperience.tsx`, `VisitorCrowd.ts`, `VisitorBodyRig.ts`, `build-clinic-wings.ts`, `hospital-layout.ts`, `FloorPlanLayers.tsx`, `FloorGuidePath.ts`.
- **Articulated Character Rigs:** `DoctorRig3D.ts`, `rig-head.ts`, `rig-hair.ts`, `rig-limbs.ts`, `rig-outfit.ts`.
- **Live Doctor & Prescriptions:** `useLiveDoctor.ts`, `live-doctor/page.tsx`, `LivePrescriptionCard.tsx`, `ThreeDoctorAvatar.tsx`, `consultation.ts`, `PrescriptionData`.
- **Persistence & OCR:** `firebase-db.ts`, `app/api/ocr-prescription`, `app/api/ocr-lab-report`, `lib/hf-medical-ocr.ts`.
- **Legacy & Optional AWS Backend:** `old-doctor/page.tsx`, `langgraph_agent.py`, `endpoints.py`, `pharmacy_tools.py`, `records_db.py`, `Neo4jService`, `SessionMemoryManager`, `aws-backend-client.ts`.

---

## 🛠️ 3. How to Refresh & Query

### ⚡ Rebuild Graph + Call-Flow HTML
```bash
# 1. Refresh AST knowledge graph (no LLM tokens)
graphify update . --force

# 2. Export Archify Mermaid call-flow HTML
graphify export callflow-html \
  --graph graphify-out/graph.json \
  --report graphify-out/GRAPH_REPORT.md \
  --output graphify-out/architecture_flow.html
```

### 🔎 Query Paths & God Nodes
```bash
graphify god-nodes --graph graphify-out/graph.json
graphify path "HospitalEngine" "DoctorRig3D" --graph graphify-out/graph.json
graphify explain "HospitalEngine" --graph graphify-out/graph.json
```

### 🌐 Open Interactive Visualizations
```bash
# Windows
start graphify-out/graph.html
start graphify-out/architecture_flow.html
```

---

## 📂 Generated Artifacts

- **`graphify-out/graph.json`**: GraphRAG-ready JSON (`1,209` nodes, `3,068` edges).
- **`graphify-out/graph.html`**: Interactive standalone 2D community & dependency explorer.
- **`graphify-out/architecture_flow.html`**: Archify call-flow HTML (**17 sections · 16 Mermaid diagrams · 15 call tables**).
- **`graphify-out/GRAPH_REPORT.md`**: Full structural audit, community breakdown, and hub metrics.
- **`graphify-out/manifest.json`**: File-level extraction cache manifest.
