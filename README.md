# 🩺 DoctoMPT — Real-Time AI Doctor & Interactive 3D Hospital Platform

<p align="left">
  <a href="https://doctompt-v2.vercel.app"><img src="https://img.shields.io/badge/Live%20Demo-doctompt--v2.vercel.app-0d9488?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-16.4.6-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19.3.0-149eca?style=for-the-badge&logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178c6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Bun-1.4.4-f472b6?style=for-the-badge&logo=bun&logoColor=white" alt="Bun" />
  <img src="https://img.shields.io/badge/Three.js-0.188.0-111827?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/Gemini-4%20Live-4285f4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini 4 Live" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-4.3.3-38bdf8?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Firebase-Firestore-ffca28?style=for-the-badge&logo=firebase&logoColor=1f2937" alt="Firebase Firestore" />
</p>

**DoctoMPT** is a full-stack virtual healthcare consultation platform built with **Next.js 16 (App Router, Turbopack, TypeScript)**, **Bun**, **Three.js**, **Gemini 4 Live**, **Gemini 3.5 Flash Lite**, **Hugging Face Medical OCR**, and **Firebase Cloud Firestore** — deployed live at **[https://doctompt-v2.vercel.app](https://doctompt-v2.vercel.app)**.

It combines two primary consultation experiences in one web app:
1. **`/` — Live Doctor:** Real-time bidirectional voice + live camera consultation with **Dr. DoctoMPT, AI MBBS**, prescription/lab report OCR ingestion, automatic A4 portrait PDF prescription generation, and persistent consultation history.
2. **`/hospital` — Interactive 3D Medical Center:** A walkable two-floor **Three.js** American medical center with motorized dual-sliding glass doors, a live AI Receptionist for voice triage and routing, **8 specialist chambers** (Ground & First Floor), animated visitors, real-time lip-sync, and seamless in-room Gemini 4 Live consultations.

---

## 📸 Screenshots

### Interactive 3D Hospital (`/hospital`)

**Exterior Glass Plaza & Motorized Dual-Sliding Entrance**
![DoctoMPT Medical Center 3D Exterior Entrance](./public/screenshots/hospital-entrance.png)

**Interior Lobby & Live AI Reception Desk**
![DoctoMPT Medical Center 3D Reception Lobby](./public/screenshots/hospital-reception.png)

### Live Doctor Consultation (`/`)
![Dr. DoctoMPT Live Doctor Home Screen](./public/screenshots/live-doctor-home.png)

---

## 🧭 Application Routes

| Route | Purpose |
| :--- | :--- |
| **`/`** | **Live Doctor (Default Home):** Real-time `gemini-4-live` voice + webcam consultation with **Dr. DoctoMPT, AI MBBS**, live word-by-word captions, WebP camera snapshots inline in chat, OCR uploads for physical prescriptions and lab reports, A4 portrait PDF prescription export, and automatic Firestore saving. |
| **`/hospital`** | **3D Interactive Hospital:** Walkable two-story Three.js medical center with automatic glass doors, live voice Receptionist triage, 8 specialist consultation rooms across Ground & First Floors, animated crowd, circular minimap with `G`/`1F` floor toggle, yellow directional arrow navigation, and instant in-room Gemini 4 Live consultations. |
| **`/live-doctor`** | Direct alias for the Live Doctor consultation workspace. |
| **`/old-doctor`** | Legacy consultation route powered by `gemini-3.8-live` and the original doctor interface. |
| **`/records`** | **Medical Records & History:** Browse saved consultations from Firebase Cloud Firestore, view generated prescriptions and captured WebP clinical images, and resume previous patient conversations with memory retained across reconnects. |

---

## 🏥 Interactive 3D Hospital (`/hospital`)

Built with **Three.js (`^0.188.0`)** and modular scene builders under `components/hospital/`, sharing a single coordinate source of truth (`hospital-layout.ts`) across 3D geometry, collision detection, NPC routing, and the 2D minimap.

### ✨ Highlights
- **🚪 Motorized Dual-Sliding Glass Entrance (`SlidingGlassDoor.ts`):** Overhead aluminum drive header, motion sensor LED, frosted safety stripes, and automatic dual-leaf opening triggered by both animated visitors and player clicks. Clicking `"Click Glass Entrance to Enter Hospital"` smoothly glides the camera through the atrium right up to the Reception Desk.
- **🏢 Two-Floor Layout & Central Staircase (`build-first-floor.ts`):** Ground Floor (`Y = 0m`) plaza, lobby, lounge sofas, framed medical knowledge posters (*Daily Health & Wellness Guide* and *Emergency & First Aid Awareness*), and 6 specialist wings, connected by an **18-step terrazzo-and-oak staircase** to the First Floor (`Y = 3.65m`) gallery and 2 additional specialist rooms.
- **🧑 Articulated 3D Staff & Living Crowd (`DoctorRig3D.ts`, `StaffCast.ts`, `VisitorCrowd.ts`):**
  - Sculpted male and female base bodies (`DoctorBodyProfiles.ts`, `rig-*.ts`) with clothing, blinking, subtle breathing, eye tracking, and **60 FPS real-time lip-sync** driven directly by Gemini audio.
  - **13 animated visitors** walking both floors via the staircase, lounging on lobby sofas, and visiting non-reserved doctor chambers while keeping the Reception-assigned room and whichever room the player is inside strictly exclusive.
  - Continuous ramp elevation (`visitorStairY`) prevents sunken ankles on step nosings, nearest-face cheek-wall bounds keep ground walkers outside the staircase underside, and a 2-pass symmetric separation solver prevents overlapping walkers.
- **🎙️ Live Voice Receptionist & Binary Voice Lock:**
  - Gemini 4 Live pre-connects in silent standby and wakes automatically when you reach Reception or walk inside a doctor's chamber — and smoothly returns to silent muted standby when you step away.
  - Receptionist collects name, age, optional gender, and symptoms (via voice or the `[E]` check-in modal), then invokes `route_patient_to_doctor` to set your active room waypoint and reserve that chamber.
  - **Strict binary voice mapping:** All male doctors use **`Charon`**; the Receptionist and all female doctors use **`Aoede`**.
- **🎮 Navigation & Controls:**
  - **Desktop / Laptop:** `W A S D` / Arrow keys walk · `Space` jump · `Left-Click` toggles Valorant-style look mode · `Right-Click` selects doors/staff · `E` opens chat/check-in form · compact on-screen directional pad.
  - **Phone / Tablet:** Dual-circle PUBG/BGMI-style virtual joystick (`MobileJoystick.tsx`), full-width compact bottom voice bar, vertical `3:4` expandable live camera PiP with front/rear camera switching, and 1-line live captions.
  - **Minimap & Wayfinding:** Expandable top-left circular minimap (`HospitalMinimap.tsx`) with `G` / `1F` floor toggle plus a 60 FPS animated top-center **yellow directional arrow** that tracks cross-floor stair routes and updates left/center/right/behind dynamically as you turn.
- **🛑 In-Character Boundary Reaction (`gaze-callout.ts`):** For male patients (default; disabled if patient selects `Female` at Reception check-in or mentions it verbally), sustained gazing (`>1.2s`) at a female doctor's or Receptionist's chest or lower torso/back triggers an immediate alert toast, smooth turn-to-face reaction with eye contact (`5.5s`), and a firm in-character live voice reminder redirecting back to the consultation.

### Specialist Directory (All 8 Rooms)

| Room | Floor | Department | Doctor | Specialty | Gender | Voice |
| :--- | :---: | :--- | :--- | :--- | :---: | :---: |
| **101** | Ground | General Medicine | Dr. Rohan Kulkarni | General Physician | Male | `Charon` |
| **102** | Ground | Pediatrics | Dr. Ananya Nair | Pediatrician | Female | `Aoede` |
| **103** | Ground | Gynecology | Dr. Kavita Iyer | Gynecologist | Female | `Aoede` |
| **201** | Ground | Cardiology | Dr. Arjun Mehta | Cardiologist | Male | `Charon` |
| **202** | Ground | Orthopedics | Dr. Vikram Rao | Orthopedic Surgeon | Male | `Charon` |
| **203** | Ground | Neurology | Dr. Meera Deshmukh | Neurologist | Female | `Aoede` |
| **301** | First | Nutrition | Dr. Siddharth Verma | Nutritionist | Male | `Charon` |
| **302** | First | Urology | Dr. Nandini Kulkarni | Urologist | Female | `Aoede` |

---

## 🩺 Live Doctor Consultation (`/`)

- **Real-Time Multimodal AI (`hooks/useLiveDoctor.ts`):** Powered by **`gemini-4-live`** over WebSocket with native audio replies, barge-in interruption, continuous camera frame streaming, and live voice/text transcripts for both patient and doctor.
- **Snap & Ask Fallback (`/api/live-doctor-vision`):** One-shot REST image analysis using **`gemini-2.5-flash`** when outside a live WebSocket session.
- **Camera Switching & Inline WebP Snapshots:**
  - Mobile front/rear camera switching with HAL release fallback and desktop multi-camera device picker (internal webcam, OBS Virtual Camera, linked phone camera).
  - Clinical snapshots are saved as `.webp` images, displayed directly inside Doctor Chat with a centered lightbox modal, and persisted with the consultation record.
- **Prescription & Lab Report OCR:** Dedicated **`Upload Doctor Prescription`** and **`Upload Lab and Tests`** actions accepting images (`JPG`, `JPEG`, `PNG`, `WEBP`, `HEIC`, `SVG`, etc.) and multi-page PDFs, powered by Hugging Face Medical Practitioner OCR (`lib/hf-medical-ocr.ts`, `lib/prescription-ocr.ts`, `lib/lab-report-ocr.ts`) and injected directly into the live doctor's clinical context.
- **Prescription Generator & A4 PDF Export (`/api/generate-prescription`):** Uses **`gemini-3.5-flash-lite`** (with instant local synthesizer fallback) to produce a structured NMC-aligned multi-page A4 portrait prescription card (`LivePrescriptionCard.tsx`) and downloadable PDF (`lib/prescription-pdf.ts` + `jsPDF`).
- **Multilingual Support:** Supports `Doctor will understand` (auto-detect), `English`, `Hinglish`, and `Benglish` — keeping all drug molecules, brands, and dosages strictly in English.
- **Clinical Consultation Invariants (`.agents/rules/clinical-consultation-invariants.md`):** Immediate doctor greeting, patient name/age check (skipped inside `/hospital` if Reception already collected them), inquiry into prior physical doctor visits and lab reports, respectful clinical triage for sensitive/intimate anatomy descriptions, explicit wrap-up question, and confirmation-gated automatic prescription generation & PDF download.

---

## 🏗 System Architecture

```mermaid
flowchart TD
    User(["Patient (Browser / Mic / Camera / Touch)"])

    subgraph Frontend ["Next.js 16 + React 19 + Bun (Vercel)"]
        Home["/ & /live-doctor<br/>Live Doctor UI"]
        Hospital["/hospital<br/>Three.js 3D Medical Center"]
        Records["/records<br/>Consultation History"]
        Old["/old-doctor<br/>Legacy Voice Route"]
        LiveHook["useLiveDoctor.ts<br/>gemini-4-live WebSocket"]
        PDF["prescription-pdf.ts<br/>A4 Portrait PDF (jsPDF)"]
    end

    subgraph APIRoutes ["Next.js API Routes (Vercel Serverless)"]
        Token["/api/live-token"]
        Vision["/api/live-doctor-vision (gemini-2.5-flash)"]
        Rx["/api/generate-prescription (gemini-3.5-flash-lite)"]
        OCR["/api/ocr-prescription & /api/ocr-lab-report (HF OCR)"]
        Save["/api/save-consultation & /api/patient-history"]
        TTS["/api/elevenlabs-tts"]
    end

    subgraph DataLayer ["Persistence & Optional Backend"]
        Firestore[("Firebase Cloud Firestore (doctompt-emr)")]
        Supa[("Supabase Fallback")]
        AWS["Optional FastAPI + LangGraph + Neo4j<br/>Hybrid GraphRAG Backend (backend/)"]
    end

    User <==> Home
    User <==> Hospital
    User <==> Records
    User <==> Old
    Home --> LiveHook
    Hospital --> LiveHook
    LiveHook --> Token
    LiveHook --> Vision
    LiveHook --> Rx
    Rx --> PDF
    Home --> OCR
    Save --> Firestore
    Save -. fallback .-> Supa
    APIRoutes -. optional .-> AWS
```

### API Routes Reference

| Endpoint | Responsibility |
| :--- | :--- |
| `POST /api/live-token` | Issues ephemeral live session credentials for Gemini Live WebSocket connections. |
| `POST /api/live-doctor-vision` | One-shot multimodal image analysis (`gemini-2.5-flash`). |
| `POST /api/generate-prescription` | Generates structured prescription JSON (`gemini-3.5-flash-lite` with fast local fallback). |
| `POST /api/ocr-prescription` | Extracts handwriting, abbreviations (`OD`/`BD`/`TDS`/`SOS`/`1-0-1`), and meds from images/PDFs. |
| `POST /api/ocr-lab-report` | Parses lab analytes, units, reference intervals, and abnormal flags from images/PDFs. |
| `POST /api/save-consultation` | Persists transcripts, WebP clinical snapshots, and prescriptions to Firestore (with Supabase fallback). |
| `GET /api/patient-history` | Retrieves prior patient records & memory so Dr. DoctoMPT remembers returning patients across reconnects. |
| `POST /api/elevenlabs-tts` | Optional ElevenLabs TTS fallback route. |

---

## 🗺️ Archify & Graphify (Interactive Architecture & Code Graph)

DoctoMPT ships refreshed **Graphify** AST knowledge graph exports and **Archify** interactive Mermaid call-flow documentation (`1,209 nodes · 3,068 edges · 58 communities · 0 import cycles`, built from commit `38396642`):

- **Guide & Metrics:** [`docs/ARCHIFY_GRAPHIFY.md`](./docs/ARCHIFY_GRAPHIFY.md)
- **Archify Call-Flow HTML (17 sections · 16 Mermaid diagrams · 15 call tables):** [`graphify-out/architecture_flow.html`](./graphify-out/architecture_flow.html)
- **Interactive Knowledge Graph Explorer:** [`graphify-out/graph.html`](./graphify-out/graph.html)
- **Structural Audit Report:** [`graphify-out/GRAPH_REPORT.md`](./graphify-out/GRAPH_REPORT.md)

---

## ⚙️ Tech Stack

- **Framework:** Next.js `16.4.6` (App Router, Turbopack), React `19.3.0`, TypeScript `5`
- **Runtime & Package Manager:** Bun `1.4.4`
- **3D Engine:** Three.js `^0.188.0` (`@types/three`)
- **AI & Multimodal:** `@google/genai` `^3.4.0` (`gemini-4-live`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`, `gemini-3.8-live`) + Hugging Face Medical OCR
- **Styling & Icons:** Tailwind CSS `4.3.3`, Lucide React `^1.74.0`
- **PDF Generation:** jsPDF `^4.2.1`
- **Database & Storage:** Firebase Cloud Firestore (`doctompt-emr`) with `@supabase/supabase-js` fallback
- **Optional Python Backend (`backend/`):** FastAPI, LangGraph cyclic clinical agent, Neo4j Hybrid GraphRAG, SQLite WAL mode, and Indian pharmacy lookups (Tata 1mg & PharmEasy)

---

## 🔐 Environment Variables

Configure these in `.env.local` for local dev and in Vercel Project Settings for production (never commit secrets):

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | Yes | Google AI Studio / Gemini API key used by live tokens, vision, and prescription generation. |
| `FIREBASE_PROJECT_ID` / `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Recommended | Firebase project ID (`doctompt-emr`). |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Recommended | Server-side Firebase Admin credentials for Firestore writes/reads. |
| `FIREBASE_API_KEY` / `NEXT_PUBLIC_FIREBASE_API_KEY` | Optional | Firebase Web API key. |
| `HF_TOKEN` / `HUGGINGFACE_API_KEY` | Optional | Hugging Face token for medical prescription & lab report OCR. |
| `HF_MEDICAL_OCR_MODEL` / `HF_LAB_OCR_MODEL` | Optional | Custom Hugging Face model IDs for prescription/lab OCR. |
| `ELEVENLABS_API_KEY` | Optional | ElevenLabs fallback voice synthesis. |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional | Fallback EMR database connection. |
| `NEXT_PUBLIC_AWS_BACKEND_URL` / `NEXT_PUBLIC_BACKEND_API_KEY` | Optional | Optional FastAPI/LangGraph/Neo4j backend endpoint & API key. |

---

## 🚀 Local Development (Bun)

```bash
# 1. Install dependencies
bun install

# 2. Start the Next.js development server
bun run dev

# 3. Verify types, linting, and unit tests
bun run typecheck
bun run lint
bun test

# 4. Production build
bun run build
```

Open **`http://localhost:3000`** for Live Doctor, **`http://localhost:3000/hospital`** for the 3D Medical Center, **`http://localhost:3000/records`** for saved records, or **`http://localhost:3000/old-doctor`** for the legacy consultation interface.

---

## 📁 Repository Structure

```text
doctoMPT-v2/
├── app/
│   ├── page.tsx                     # Live Doctor home route (/)
│   ├── live-doctor/page.tsx         # Live Doctor route (/live-doctor)
│   ├── hospital/page.tsx            # 3D Interactive Hospital route (/hospital)
│   ├── old-doctor/page.tsx          # Legacy consultation route (/old-doctor)
│   ├── records/page.tsx             # Medical records & history (/records)
│   └── api/                         # Serverless API routes (live token, Rx, OCR, vision, DB)
├── components/
│   ├── LiveOcrModal.tsx             # Prescription & lab report OCR modal
│   ├── LivePrescriptionCard.tsx     # On-screen & downloadable A4 prescription card
│   ├── ThreeDoctorAvatar.tsx        # 3D doctor avatar for Live Doctor view
│   └── hospital/                    # Modular Three.js 3D hospital engine, rigs, crowd & HUD
├── hooks/
│   ├── useLiveDoctor.ts             # gemini-4-live WebSocket, camera, captions & tools
│   └── useGeminiLive.ts             # Legacy gemini-3.8-live hook
├── lib/
│   ├── firebase-db.ts               # Firebase Cloud Firestore client
│   ├── hf-medical-ocr.ts            # Hugging Face medical OCR integration
│   ├── prescription-pdf.ts          # jsPDF A4 portrait prescription renderer
│   ├── lip-sync.ts                  # Real-time audio-to-mouth pose solver
│   └── patient-memory.ts            # Returning patient history/context builder
├── public/
│   ├── hospital/                    # Portraits, PBR textures, and architectural references
│   └── screenshots/                 # README screenshots (/hospital & /)
├── backend/                         # Optional FastAPI + LangGraph + Neo4j GraphRAG backend
└── README.md
```

---

## 🤝 Contributing

Contributions, bug reports, UI polish, and clinical/3D improvements are always welcome!

1. **Fork** this repository on GitHub.
2. Create a focused branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
3. Run verification checks before pushing:
   ```bash
   bun run typecheck
   bun run lint
   bun test
   ```
4. Open a **Pull Request** referencing the issue number and summarizing what changed.

Found a bug or have a feature idea? **[Open an Issue](https://github.com/parthasdey2304/doctoMPT-v2/issues)**!

---

## ⚠️ Medical Disclaimer

DoctoMPT is an AI-assisted virtual health triage, educational, and interactive prototype platform. It **does not replace licensed in-person physicians, emergency services, or definitive diagnostic testing**. For sudden, severe, or life-threatening symptoms (e.g., chest pain, trouble breathing, stroke signs, severe bleeding), **contact your local emergency number immediately** (e.g., **112** in India / **911** in the US).

---

## 🌟 Acknowledgements

Special thanks to the open-source ecosystem and AI platforms powering DoctoMPT:
- **[Next.js](https://nextjs.org/)**, **[React](https://react.dev/)**, **[Tailwind CSS](https://tailwindcss.com/)**, **[Lucide Icons](https://lucide.dev/)**, and **[Bun](https://bun.sh/)**
- **[Three.js](https://threejs.org/)** for the real-time 3D WebGL hospital environment
- **[Google Gemini](https://ai.google.dev/)** (`gemini-4-live`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`) & **[Hugging Face](https://huggingface.co/)** for multimodal voice, vision, and medical OCR
- **[Firebase](https://firebase.google.com/)** & **[Vercel](https://vercel.com/)** for cloud persistence and deployment
- **Graphify** & **Archify** for AST codebase intelligence and interactive call-flow diagrams
- **[jsPDF](https://github.com/parallax/jsPDF)** for crisp A4 portrait prescription export

---

## 💖 Thank You!

Thank you for checking out **DoctoMPT**! If you found the Live Doctor or interactive 3D Hospital helpful, fun, or inspiring:
- ⭐ **Star the repository** on GitHub to support future updates
- 🐛 **Report issues or share ideas** via [GitHub Issues](https://github.com/parthasdey2304/doctoMPT-v2/issues)
- 🚀 **Share it** with builders exploring real-time multimodal AI and WebGL apps

<p align="center">Built with ❤️ by <a href="https://github.com/parthasdey2304">Partha Sarathi Dey</a> &amp; contributors.</p>
