from __future__ import annotations

import base64
import io
from typing import Any, Dict

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfWriter

from app.core.config import settings
from app.core.observability import clear_recorded_spans
from app.core.security import ActorContext, sign_actor_token
from app.main import app
from app.services.langgraph_agent import langgraph_doctor, set_clinical_llm_for_tests
from app.services.neo4j_service import reset_knowledge_graph_for_tests
from app.services.ocr_service import set_ocr_extractor_for_tests
from app.services.patient_memory_service import reset_patient_memory_for_tests
from app.storage import reset_clinical_store_for_tests, reset_media_storage_for_tests


@pytest.fixture(autouse=True)
def _reset_m2_state(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "APP_ENV", "test")
    monkeypatch.setattr(settings, "API_SECRET_KEY", "test-api-secret-key-m2")
    monkeypatch.setattr(settings, "JWT_SECRET", "test-jwt-secret-m2-32-bytes-minimum-key")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    reset_clinical_store_for_tests()
    reset_media_storage_for_tests(root_dir=tmp_path / "media")
    reset_knowledge_graph_for_tests()
    reset_patient_memory_for_tests()
    set_clinical_llm_for_tests(None)
    set_ocr_extractor_for_tests(None)
    clear_recorded_spans()
    yield
    set_clinical_llm_for_tests(None)
    set_ocr_extractor_for_tests(None)
    clear_recorded_spans()


def _headers(actor: ActorContext) -> Dict[str, str]:
    return {
        "X-API-Key": settings.API_SECRET_KEY,
        "Authorization": f"Bearer {sign_actor_token(actor)}",
    }


def _make_valid_png_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), color=(240, 240, 240))
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_valid_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_ten_node_langgraph_execution_and_thread_resumption():
    client = TestClient(app)
    pat = ActorContext(user_id="pat-lg-1", role="patient", patient_id="pat-lg-1", tenant_id="default")

    turn1 = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat),
        json={
            "encounterId": "enc-lg-100",
            "patientId": "pat-lg-1",
            "channel": "live_doctor",
            "language": "en",
            "message": "I have fever and body ache for 2 days.",
            "patientContext": {
                "patientId": "pat-lg-1",
                "displayName": "Aarav",
                "ageYears": 28,
            },
            "requestDraft": False,
        },
    )
    assert turn1.status_code == 200
    body1 = turn1.json()
    assert body1["nodeTrace"] == [
        "ingest_and_normalize",
        "emergency_red_flag_check",
        "load_patient_memory",
        "clarifying_question_or_triage",
        "retrieve_clinical_rag_and_graph",
        "draft_care_plan",
        "clinical_safety_validator",
        "citation_verifier",
        "human_review_gate",
        "persist_and_summarize",
    ]
    assert len(body1["citations"]) >= 1
    msg_count_1 = body1["messageCount"]

    # Second turn on same encounter resumes LangGraph thread checkpoint
    turn2 = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat),
        json={
            "encounterId": "enc-lg-100",
            "patientId": "pat-lg-1",
            "message": "Please prepare draft summary with Dolo 650.",
            "requestDraft": True,
            "proposedMedications": [{"brandName": "Dolo 650 Tablet", "frequency": "BD"}],
        },
    )
    assert turn2.status_code == 200
    body2 = turn2.json()
    assert body2["messageCount"] > msg_count_1
    assert body2["clinicalDraft"]["isDraft"] is True
    assert body2["clinicalDraft"]["physicianSignOff"]["status"] == "pending_review"
    assert len(body2["clinicalDraft"]["medications"]) == 1
    assert body2["clinicalDraft"]["medications"][0]["verifiedInDrugMaster"] is True


def test_thread_ownership_enforcement_and_red_flag_short_circuit():
    client = TestClient(app)
    pat_a = ActorContext(user_id="pat-a", role="patient", patient_id="pat-a", tenant_id="default")
    pat_b = ActorContext(user_id="pat-b", role="patient", patient_id="pat-b", tenant_id="default")

    # Cross-patient access via /api/v1/clinical/turn or /api/chat returns 403
    r_turn_forbidden = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat_b),
        json={"encounterId": "enc-1", "patientId": "pat-a", "message": "hello"},
    )
    assert r_turn_forbidden.status_code == 403

    r_chat_forbidden = client.post(
        "/api/chat",
        headers=_headers(pat_b),
        json={"session_id": "default:pat-a:enc-1", "message": "hello"},
    )
    assert r_chat_forbidden.status_code == 403

    # Red flag short-circuits immediately after emergency_red_flag_check -> persist_and_summarize
    rf_res = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat_a),
        json={
            "encounterId": "enc-rf-1",
            "patientId": "pat-a",
            "message": "I have severe crushing chest pain radiating to left arm and sweating",
            "requestDraft": True,
        },
    )
    assert rf_res.status_code == 200
    rf_body = rf_res.json()
    assert rf_body["redFlagTriggered"] is True
    assert rf_body["triageTier"] == "emergency_112_er"
    assert rf_body["encounterStatus"] == "red_flag_escalated"
    assert rf_body["nodeTrace"] == [
        "ingest_and_normalize",
        "emergency_red_flag_check",
        "persist_and_summarize",
    ]
    assert "112" in rf_body["response"]


def test_clinical_turn_blocks_dengue_nsaid_and_unifies_prescription_generate():
    client = TestClient(app)
    pat = ActorContext(user_id="pat-den-1", role="patient", patient_id="pat-den-1")

    res = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat),
        json={
            "encounterId": "enc-den-1",
            "patientId": "pat-den-1",
            "message": "High fever with retro-orbital pain, suspected dengue.",
            "patientContext": {
                "patientId": "pat-den-1",
                "displayName": "Rohan",
                "ageYears": 25,
                "chronicConditions": ["Dengue"],
            },
            "requestDraft": True,
            "proposedMedications": [
                {"brandName": "Combiflam Tablet", "frequency": "TDS"},
                {"brandName": "Dolo 650 Tablet", "frequency": "TDS"},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    meds = [m["brandName"] for m in body["clinicalDraft"]["medications"]]
    assert "Combiflam Tablet" not in meds
    assert "Dolo 650 Tablet" in meds
    assert any(a["blocking"] and a["category"] == "contraindication" for a in body["safetyAlerts"])

    # Unified /api/prescription/generate returns canonical ClinicalDraft
    gen_res = client.post(
        "/api/prescription/generate",
        headers=_headers(pat),
        json={
            "session_id": "enc-gen-1",
            "patient_id": "pat-den-1",
            "conversation_summary": "Fever for 2 days, sore throat",
            "patient_info": {"name": "Rohan", "age": 25},
        },
    )
    assert gen_res.status_code == 200
    draft = gen_res.json()["prescription"]
    assert draft["schemaVersion"] == "2.0.0"
    assert draft["isDraft"] is True
    assert draft["physicianSignOff"]["status"] == "pending_review"
    assert len(draft["citations"]) >= 1

    # Drug master search endpoint
    dm_res = client.get(
        "/api/v1/clinical/drug-master/search?q=Dolo%20650&includeSubstitutes=true&condition=dengue",
        headers=_headers(pat),
    )
    assert dm_res.status_code == 200
    dm_body = dm_res.json()
    assert len(dm_body["results"]) >= 1
    assert any("Calpol 650" in s["brand_name"] for s in dm_body["substitutes"])
    assert any("Platelets" in l["lab_test"] for l in dm_body["requiredLabs"])


def test_verified_ocr_pipeline_validation_pending_gate_and_confirmation():
    client = TestClient(app)
    pat = ActorContext(user_id="pat-ocr-1", role="patient", patient_id="pat-ocr-1")

    # Create encounter first
    client.post(
        "/api/v1/clinical/encounters",
        headers=_headers(pat),
        json={"encounterId": "enc-ocr-1", "patientId": "pat-ocr-1", "channel": "hospital"},
    )

    png_bytes = _make_valid_png_bytes()
    png_b64 = base64.b64encode(png_bytes).decode("ascii")

    # 1. Reject disallowed MIME (svg+xml, image/hiem) and spoofed magic bytes
    bad_svg = client.post(
        "/api/v1/clinical/ocr/upload",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "kind": "prescription",
            "mimeType": "image/svg+xml",
            "fileBase64": png_b64,
        },
    )
    assert bad_svg.status_code == 400

    bad_magic = client.post(
        "/api/v1/clinical/ocr/upload",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "kind": "prescription",
            "mimeType": "application/pdf",
            "fileBase64": png_b64,
        },
    )
    assert bad_magic.status_code == 400

    # 2. Without GEMINI_API_KEY and without test extractor -> explicit 503 (never fake fallback)
    no_key_res = client.post(
        "/api/v1/clinical/ocr/upload",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "kind": "prescription",
            "mimeType": "image/png",
            "fileBase64": png_b64,
        },
    )
    assert no_key_res.status_code == 503

    # 3. With injected multimodal extractor -> multi-page PDF + lab panic pending->confirmed gate
    def fake_extractor(ctx: Dict[str, Any]) -> Dict[str, Any]:
        if ctx["kind"] == "prescription":
            return {
                "overallConfidence": 0.91,
                "medications": [{"name": "Dolo 650", "dosage": "1 tab", "frequency": "BD", "confidence": 0.9}],
            }
        return {
            "overallConfidence": 0.94,
            "tests": [
                {
                    "testName": "Platelet Count",
                    "observedValue": "28000",
                    "unit": "/cu.mm",
                    "status": "critical",
                }
            ],
            "criticalAlerts": ["Low platelets"],
        }

    set_ocr_extractor_for_tests(fake_extractor)

    # Upload prescription PNG
    rx_up = client.post(
        "/api/v1/clinical/ocr/upload",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "kind": "prescription",
            "mimeType": "image/png",
            "fileBase64": png_b64,
        },
    )
    assert rx_up.status_code == 200
    rx_art = rx_up.json()["artifact"]
    assert rx_art["verificationStatus"] == "pending_verification"
    assert rx_art["medications"][0]["matchedSaltId"] == "SALT_PARACETAMOL"

    # Upload 2-page lab PDF with critical platelets 28,000
    pdf_b64 = base64.b64encode(_make_valid_pdf_bytes()).decode("ascii")
    lab_up = client.post(
        "/api/v1/clinical/ocr/upload",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "kind": "lab_report",
            "mimeType": "application/pdf",
            "fileBase64": pdf_b64,
        },
    )
    assert lab_up.status_code == 200
    lab_art = lab_up.json()["artifact"]
    assert lab_art["pageCount"] == 2
    assert lab_art["verificationStatus"] == "pending_verification"

    # Before confirmation: 0% silent injection into clinical turn!
    pre_turn = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "message": "I have mild fatigue today.",
        },
    )
    assert pre_turn.status_code == 200
    assert pre_turn.json()["redFlagTriggered"] is False

    # Confirm lab artifact -> subsequent turn MUST detect critical platelet panic value!
    conf_res = client.post(
        "/api/v1/clinical/ocr/confirm",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "artifactId": lab_art["artifactId"],
            "decision": "confirmed",
        },
    )
    assert conf_res.status_code == 200
    assert conf_res.json()["artifact"]["verificationStatus"] == "confirmed"
    assert len(conf_res.json()["encounter"]["confirmedOcrArtifacts"]) == 1

    post_turn = client.post(
        "/api/v1/clinical/turn",
        headers=_headers(pat),
        json={
            "encounterId": "enc-ocr-1",
            "patientId": "pat-ocr-1",
            "message": "Checking my confirmed lab report.",
        },
    )
    assert post_turn.status_code == 200
    assert post_turn.json()["redFlagTriggered"] is True
    assert post_turn.json()["triageTier"] == "emergency_112_er"


def test_safety_validate_endpoint():
    client = TestClient(app)
    pat = ActorContext(user_id="pat-val-1", role="patient", patient_id="pat-val-1")

    res = client.post(
        "/api/v1/clinical/safety/validate",
        headers=_headers(pat),
        json={
            "patientContext": {
                "patientId": "pat-val-1",
                "ageYears": 30,
                "allergies": ["Penicillin"],
            },
            "draft": {
                "draftId": "d-1",
                "encounterId": "e-1",
                "triageTier": "schedule_gp_48h",
                "patientSummary": {"patientId": "pat-val-1", "name": "Test", "ageLabel": "30 years"},
                "chiefComplaint": "Throat pain",
                "clinicalImpression": "Pharyngitis [Source: FAKE-SRC-999]",
                "medications": [
                    {"brandName": "Mox 500 Capsule", "frequency": "TDS"},
                ],
                "generatedAt": "2026-12-30T00:00:00Z",
                "modelVersion": "test",
                "promptVersion": "2.0.0",
            },
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["safe"] is False
    assert "Mox 500 Capsule" in body["removedMedications"]
    assert "FAKE-SRC-999" in body["unverifiedSources"]
