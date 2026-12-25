# Graph Report - doctoMPT-v2-graph  (2026-12-26)

## Corpus Check
- 130 files · ~153,030 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 4, .example 2, .ico 1)

## Summary
- 1209 nodes · 3068 edges · 58 communities (44 shown, 14 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 175 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `38396642`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- package.json
- next
- PrescriptionData
- old-doctor/page.tsx
- langgraph_agent.py
- endpoints.py
- firebase-db.ts
- pharmacy_tools.py
- backend
- compilerOptions
- records_db.py
- 2. Component-by-Component Deep Dive
- aws-backend-client.ts
- 📡 API Endpoints
- main.py
- InMemoryRateLimiter
- manifest.json
- not-found.tsx
- SessionMemoryManager
- Neo4jService
- build-clinic-wings.ts
- LangGraphDoctor
- PrescriptionService
- ClinicalRAGChain
- HospitalExperience.tsx
- test_api.py
- AGENTS.md
- clinical-consultation-invariants.md
- supabase-emr-invariants.md
- deploy_ec2.sh
- setup_secure_server.sh
- setup_service.sh
- VisitorBodyRig.ts
- DoctorRig3D
- ThreeDoctorAvatar.tsx
- rig-head.ts
- rig-outfit.ts
- HospitalEngine.ts
- HospitalEngine
- RoomCode
- FloorPlanLayers.tsx
- FirstPersonControls
- useLiveDoctor.ts
- live-doctor/page.tsx
- Vec2
- VisitorCrowd.ts
- LivePrescriptionCard.tsx
- hospital-layout.ts
- rig-hair.ts
- DoctoMPT — Real-Time AI Doctor & Interactive 3D Hospital Platform
- rig-limbs.ts
- consultation.ts
- FloorGuidePath.ts
- 🛠️ 3. How to Use & Query the Knowledge Graph
- .exitLookMode
- addArm
- DoctoMPT `/hospital` 3D Architecture Brief
- app/layout.tsx

## God Nodes (most connected - your core abstractions)
1. `HospitalEngine` - 43 edges
2. `FirstPersonControls` - 36 edges
3. `RoomCode` - 31 edges
4. `Profile` - 31 edges
5. `loft()` - 30 edges
6. `three` - 28 edges
7. `Vec2` - 27 edges
8. `next` - 26 edges
9. `react` - 26 edges
10. `DoctorRig3D` - 25 edges

## Surprising Connections (you probably didn't know these)
- `👑 God Nodes (Core Architectural Hubs)` --references--> `LangGraphDoctor`  [INFERRED]
  docs/ARCHIFY_GRAPHIFY.md → backend/app/services/langgraph_agent.py
- `👑 God Nodes (Core Architectural Hubs)` --references--> `SessionMemoryManager`  [INFERRED]
  docs/ARCHIFY_GRAPHIFY.md → backend/app/services/memory_service.py
- `👑 God Nodes (Core Architectural Hubs)` --references--> `get_connection()`  [INFERRED]
  docs/ARCHIFY_GRAPHIFY.md → backend/app/services/records_db.py
- `2.3. FastAPI Core & Security Layer` --references--> `ClinicalRecord`  [INFERRED]
  backend/ARCHITECTURE_DEFENSE.md → lib/aws-backend-client.ts
- `👑 God Nodes (Core Architectural Hubs)` --references--> `formatErrorMessage()`  [INFERRED]
  docs/ARCHIFY_GRAPHIFY.md → lib/error-utils.ts

## Import Cycles
- None detected.

## Communities (58 total, 14 thin omitted)

### Community 0 - "package.json"
Cohesion: 0.05
Nodes (47): eslintConfig, dependencies, @google/genai@^3.4.0, jspdf@^4.2.1, lucide-react@^1.74.0, next@16.4.6, react@19.3.0, react-dom@19.3.0 (+39 more)

### Community 1 - "next"
Cohesion: 0.15
Nodes (11): POST(), SUPPORTED_MIME_TYPES, extractTextWithHuggingFaceOcr(), HuggingFaceOcrOptions, INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION, PHYSICAL_PRESCRIPTION_SCHEMA, ProcessOcrOptions, processPrescriptionWithOcr() (+3 more)

### Community 2 - "PrescriptionData"
Cohesion: 0.29
Nodes (12): RecordsPage(), MRS_SAINT_DELAFIELD_BASE64, generatePrescriptionPdf(), filterConsultations(), formatConsultationDate(), getConsultationStats(), RecordsFilterMode, RecordsStats (+4 more)

### Community 3 - "old-doctor/page.tsx"
Cohesion: 0.19
Nodes (23): POST(), VisionTurn, Home(), DoctorAvatar(), 👑 God Nodes (Core Architectural Hubs), useGeminiLive(), UseGeminiLiveOptions, checkBackendHealth() (+15 more)

### Community 4 - "langgraph_agent.py"
Cohesion: 0.10
Nodes (4): Settings, Config, AgentState, ingest_medicines()

### Community 5 - "endpoints.py"
Cohesion: 0.20
Nodes (14): chat(), ChatRequest, ChatResponse, generate_prescription(), get_consultation_record(), list_consultation_records(), list_sqlite_backups(), PrescriptionRequest (+6 more)

### Community 6 - "firebase-db.ts"
Cohesion: 0.09
Nodes (37): GET(), loadLocalFallback(), DATA_DIR, DB_FILE, ensureDbFile(), extractClientIp(), GET(), POST() (+29 more)

### Community 7 - "pharmacy_tools.py"
Cohesion: 0.29
Nodes (3): search_1mg(), search_local_kaggle_neo4j(), search_pharmeasy()

### Community 8 - "backend"
Cohesion: 0.10
Nodes (20): build, container_name, depends_on, env_file, environment, ports, restart, container_name (+12 more)

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+11 more)

### Community 10 - "records_db.py"
Cohesion: 0.20
Nodes (9): delete_consultation_record(), create_backup(), delete_record_by_id(), get_connection(), get_record_by_id(), get_records(), init_db(), list_backups() (+1 more)

### Community 11 - "2. Component-by-Component Deep Dive"
Cohesion: 0.12
Nodes (15): 1. Executive System Architecture, 2.1. Nginx Reverse Proxy & Network Perimeter, 2.2. Uvicorn & Systemd Process Management, 2.4. LangGraph Cyclic StateGraph Engine, 2.5. Neo4j Hybrid GraphRAG (Cloud-Offloaded AuraDB), 2.6. High-Concurrency SQLite EMR Storage (WAL Mode), 2.7. Real-Time Pharmacy APIs (Tata 1mg & PharmEasy), 2. Component-by-Component Deep Dive (+7 more)

### Community 12 - "aws-backend-client.ts"
Cohesion: 0.24
Nodes (14): ChatMessageResponse, ClinicalRecord, deleteClinicalRecord(), fetchClinicalRecordById(), fetchClinicalRecords(), generatePrescription(), getHeaders(), listDatabaseBackups() (+6 more)

### Community 13 - "📡 API Endpoints"
Cohesion: 0.17
Nodes (11): 1. Clinical Chat with RAG & Memory, 1. Environment Setup, 2. Run with Docker Compose, 2. Semantic Medicine Search, 3. Ingest Kaggle Indian Medicine Dataset, 3. Reset Session Memory, 4. Health Check, 📡 API Endpoints (+3 more)

### Community 14 - "main.py"
Cohesion: 0.15
Nodes (4): verify_api_guard(), health(), lifespan(), periodic_backup_task()

### Community 16 - "manifest.json"
Cohesion: 0.18
Nodes (10): background_color, description, display, icons, name, orientation, scope, short_name (+2 more)

### Community 17 - "not-found.tsx"
Cohesion: 0.33
Nodes (5): Clinical404Diagnosis, CLINICAL_404_DIAGNOSIS, ClinicalVitals, ClinicWard, executeReloadToMain()

### Community 20 - "build-clinic-wings.ts"
Cohesion: 0.06
Nodes (72): addCorridorShell(), addGlassFront(), addHangingSign(), addRoomInterior(), addWayfinding(), buildClinicWings(), createNameplate(), flat (+64 more)

### Community 24 - "HospitalExperience.tsx"
Cohesion: 0.06
Nodes (54): HospitalPage(), metadata, DoctorAvatarProps, HospitalDoctor, RECEPTIONIST_AVATAR_URL, MoveKey, pickGazeCalloutLine(), buildHospitalDoctorInstruction() (+46 more)

### Community 32 - "VisitorBodyRig.ts"
Cohesion: 0.07
Nodes (46): BodyShape, addLegs(), torsoSurface(), Profile, Ring, slopeAt(), ARM_RINGS, BUST (+38 more)

### Community 33 - "DoctorRig3D"
Cohesion: 0.07
Nodes (17): damp(), DoctorRig3D, ThreeDoctorAvatarProps, clamp(), estimateFormants(), indicSounds(), LATIN_SOUNDS, lowpassCache (+9 more)

### Community 34 - "ThreeDoctorAvatar.tsx"
Cohesion: 0.11
Nodes (31): canCreateWebGLContext(), coverFit(), createFaceAnimator(), drift(), ease(), mount2D(), mountWebGL(), NO_TILT (+23 more)

### Community 35 - "rig-head.ts"
Cohesion: 0.09
Nodes (30): BODY_SHAPES, CHARACTER_LOOKS, CharacterLook, FaceShape, HairStyle, HEAD_PIVOT_Y, REST_POSES, RestPose (+22 more)

### Community 36 - "rig-outfit.ts"
Cohesion: 0.18
Nodes (28): addBun(), addHair(), addLayers(), addPonytail(), hairCap(), vec(), addEarsAndBrows(), addGlasses() (+20 more)

### Community 37 - "HospitalEngine.ts"
Cohesion: 0.09
Nodes (24): FloorPerson, addLights(), SEAT_SECONDS, seatPath(), STAND_SECONDS, standPath(), CENTER_NDC, FirstPersonOptions (+16 more)

### Community 38 - "HospitalEngine"
Cohesion: 0.15
Nodes (4): CameraGlide, HospitalRoom, HospitalEngine, toVector()

### Community 39 - "RoomCode"
Cohesion: 0.12
Nodes (9): RoomCode, findRoute(), Waypoint, disposeVisitorTemplates(), VisitorBody, keepOutsideStairBox(), LoungeSeat, Visitor (+1 more)

### Community 40 - "FloorPlanLayers.tsx"
Cohesion: 0.14
Nodes (25): HOSPITAL_DOCTORS, box(), DARK_PLAN, LIGHT_PLAN, PlanBase(), PlanPlayer(), PlanRoute(), PlanTheme (+17 more)

### Community 41 - "FirstPersonControls"
Cohesion: 0.11
Nodes (3): FirstPersonControls, isTyping(), lookAngles()

### Community 42 - "useLiveDoctor.ts"
Cohesion: 0.13
Nodes (17): POST(), POST(), SUPPORTED_MIME_TYPES, metadata, buildSpecialistSystemInstruction(), HospitalLiveConsultationModal(), resolveHospitalDoctorVoice(), CAPTURE_PATIENT_PHOTO_TOOL (+9 more)

### Community 43 - "live-doctor/page.tsx"
Cohesion: 0.13
Nodes (19): LiveDoctorPage(), LiveOcrModal, LivePrescriptionCard, QUICK_PROMPTS, HomePage(), metadata, detectDevice(), DeviceInfo (+11 more)

### Community 44 - "Vec2"
Cohesion: 0.13
Nodes (15): detectFemaleDoctorGaze(), DOCTOR_CHEST_LINES, DOCTOR_LOWER_LINES, GazeCalloutTracker, GazeTarget, GazeZone, RECEPTION_CHEST_LINES, RECEPTION_LOWER_LINES (+7 more)

### Community 45 - "VisitorCrowd.ts"
Cohesion: 0.11
Nodes (18): FIRST_FLOOR_ROOMS, FIRST_FLOOR_Y, GROUND_ROOMS, STAIRCASE, DESK, firstFloorSeeds, hallSeeds, Seed (+10 more)

### Community 46 - "LivePrescriptionCard.tsx"
Cohesion: 0.20
Nodes (14): formattedTranscriptSnippet(), POST(), DEFAULT_ADVICE, DEFAULT_TESTS, LivePrescriptionCard(), LivePrescriptionModalProps, paginatePrescription(), PrescriptionPage (+6 more)

### Community 47 - "hospital-layout.ts"
Cohesion: 0.16
Nodes (14): around(), ColliderKind, FIRST_FLOOR_FURNITURE_COLLIDERS, firstFloorWingWalls(), FurnitureType, rect(), ROOM_BACK_X, ROOM_Z_RANGES (+6 more)

### Community 48 - "rig-hair.ts"
Cohesion: 0.18
Nodes (13): CENTRE, HAIRLINE, strandColor(), volumeAt(), addFaceSkin(), addMouthMorphs(), beardMask(), faceRelief() (+5 more)

### Community 49 - "DoctoMPT — Real-Time AI Doctor & Interactive 3D Hospital Platform"
Cohesion: 0.12
Nodes (16): visitorStairY(), API Routes Reference, 🧭 Application Routes, DoctoMPT — Real-Time AI Doctor & Interactive 3D Hospital Platform, 🔐 Environment Variables, Highlights, Interactive 3D Hospital (`/hospital`), 🏥 Interactive 3D Hospital (`/hospital`) (+8 more)

### Community 50 - "rig-limbs.ts"
Cohesion: 0.29
Nodes (13): ArmPose, addEye(), buildHead(), ArmParts, buildArm(), buildHand(), DARK, limb() (+5 more)

### Community 51 - "consultation.ts"
Cohesion: 0.23
Nodes (11): LiveOcrModalProps, INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION, LAB_REPORT_SCHEMA, ProcessLabOcrOptions, processLabReportWithOcr(), synthesizeFallbackLabReport(), ExtractedMedication, LabReportOCR (+3 more)

### Community 52 - "FloorGuidePath.ts"
Cohesion: 0.21
Nodes (8): ActivePath, chevronTexture(), corners(), FloorGuidePath, guideRoute(), ribbonGeometry(), roundCorners(), START

### Community 53 - "🛠️ 3. How to Use & Query the Knowledge Graph"
Cohesion: 0.14
Nodes (13): 🏛️ 1. Archify — Visual Architecture & Call-Flow Maps, 🕸️ 2. Graphify — AST Codebase Knowledge Graph, 🛠️ 3. How to Use & Query the Knowledge Graph, 🗺️ Archify & Graphify — System Topology & Codebase Knowledge Graph, 📊 Archify Interactive Exports, 📈 Current Graph Metrics (`commit: de2cc19d`), 🔄 End-to-End Visual Interaction Flow, 📂 Generated Graphify Artifacts (+5 more)

### Community 55 - "addArm"
Cohesion: 0.44
Nodes (3): addArm(), section(), ShoulderJoin

### Community 56 - "DoctoMPT `/hospital` 3D Architecture Brief"
Cohesion: 0.18
Nodes (10): Architectural References (read for spatial/lighting direction), DoctoMPT `/hospital` 3D Architecture Brief, Doctor & Department Schema (`components/hospital/doctors-config.ts`), Pre-Built Gemini 4 Live Consultation Modal (DO NOT REBUILD), Seamless Tileable PBR Textures (1024x1024 JPG), Stack & Exact Versions (`package.json`, Bun `1.4.4`), Strict Rules for Claude Runs, Transparent RGBA PNG Cutouts (waist-up front-facing Indian staff) (+2 more)

### Community 57 - "app/layout.tsx"
Cohesion: 0.25
Nodes (5): geistMono, geistSans, metadata, mrsSaintDelafield, viewport

## Knowledge Gaps
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `👑 God Nodes (Core Architectural Hubs)` connect `old-doctor/page.tsx` to `PrescriptionData`, `firebase-db.ts`, `records_db.py`, `useLiveDoctor.ts`, `LivePrescriptionCard.tsx`, `SessionMemoryManager`, `LangGraphDoctor`, `🛠️ 3. How to Use & Query the Knowledge Graph`?**
  _High betweenness centrality (0.200) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.05272108843537415 - nodes in this community are weakly interconnected._
- **Why does `three` connect `rig-head.ts` to `VisitorBodyRig.ts`, `package.json`, `ThreeDoctorAvatar.tsx`, `rig-outfit.ts`, `HospitalEngine.ts`, `Vec2`, `VisitorCrowd.ts`, `rig-hair.ts`, `rig-limbs.ts`, `build-clinic-wings.ts`, `FloorGuidePath.ts`?**
  _High betweenness centrality (0.128) - this node is a cross-community bridge._
- **Should `langgraph_agent.py` be split into smaller, more focused modules?**
  _Cohesion score 0.0989247311827957 - nodes in this community are weakly interconnected._
- **Why does `PrescriptionData` connect `PrescriptionData` to `old-doctor/page.tsx`, `firebase-db.ts`, `useLiveDoctor.ts`, `live-doctor/page.tsx`, `LivePrescriptionCard.tsx`, `consultation.ts`, `HospitalExperience.tsx`?**
  _High betweenness centrality (0.112) - this node is a cross-community bridge._
- **Should `firebase-db.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09468599033816426 - nodes in this community are weakly interconnected._
- **Should `backend` be split into smaller, more focused modules?**
  _Cohesion score 0.09523809523809523 - nodes in this community are weakly interconnected._