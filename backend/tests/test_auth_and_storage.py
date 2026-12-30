from __future__ import annotations

import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.observability import clear_recorded_spans, emit_clinical_span, get_recorded_spans, redact_phi
from app.core.security import ActorContext, assert_thread_ownership, sign_actor_token
from app.main import app
from app.schemas.clinical_core import (
    AuditLogEntry,
    ClinicalDraft,
    Encounter,
    PatientContext,
    PatientSummary,
    PhysicianSignOff,
)
from app.storage import (
    InMemoryClinicalStore,
    LocalMediaStorage,
    reset_clinical_store_for_tests,
    reset_media_storage_for_tests,
)


@pytest.fixture(autouse=True)
def reset_test_state(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "APP_ENV", "test")
    monkeypatch.setattr(settings, "API_SECRET_KEY", "test-api-secret-key-m1")
    monkeypatch.setattr(settings, "JWT_SECRET", "test-jwt-secret-m1-32-bytes-minimum-key")
    reset_clinical_store_for_tests()
    reset_media_storage_for_tests(root_dir=tmp_path / "media")
    clear_recorded_spans()
    yield
    clear_recorded_spans()


def _headers(actor: ActorContext, api_key: str = "test-api-secret-key-m1") -> dict[str, str]:
    token = sign_actor_token(actor)
    return {
        "X-API-Key": api_key,
        "Authorization": f"Bearer {token}",
    }


def test_health_is_public_and_non_phi():
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "online"
    assert body["service"] == "DoctoMPT-Clinical-Core"
    assert "dependencies" in body
    assert "memory_tier" not in body
    assert body["dependencies"]["postgres"]["mode"] == "in_memory"


def test_all_api_endpoints_reject_missing_api_key_and_missing_actor_jwt():
    client = TestClient(app)
    patient_actor = ActorContext(user_id="pat-1", role="patient", patient_id="pat-1")
    valid_jwt = sign_actor_token(patient_actor)

    endpoints = [
        ("POST", "/api/chat", {"message": "fever"}),
        ("POST", "/api/prescription/generate", {"session_id": "s1", "conversation_summary": "fever"}),
        ("GET", "/api/medicines/1mg?q=dolo", None),
        ("GET", "/api/medicines/pharmeasy?q=dolo", None),
        ("GET", "/api/medicines/neo4j?q=dolo", None),
        ("POST", "/api/records", {"patientName": "Test", "transcript": []}),
        ("GET", "/api/records", None),
        ("GET", "/api/records/enc_missing", None),
        ("POST", "/api/v1/clinical/encounters", {"patientId": "pat-1"}),
        ("GET", "/api/v1/clinical/encounters", None),
        ("GET", "/api/v1/clinical/encounters/enc_1", None),
        ("POST", "/api/v1/clinical/encounters/enc_1/signoff", {"status": "approved"}),
        ("GET", "/api/v1/clinical/patients/pat-1/history", None),
        ("GET", "/api/v1/clinical/audit", None),
    ]

    for method, path, payload in endpoints:
        # 1. No headers -> 401
        r_no_auth = client.request(method, path, json=payload)
        assert r_no_auth.status_code == 401, f"{method} {path} without auth returned {r_no_auth.status_code}"

        # 2. Wrong X-API-Key -> 401
        r_bad_key = client.request(
            method,
            path,
            json=payload,
            headers={"X-API-Key": "wrong-key", "Authorization": f"Bearer {valid_jwt}"},
        )
        assert r_bad_key.status_code == 401, f"{method} {path} with bad key returned {r_bad_key.status_code}"

        # 3. Valid X-API-Key but missing JWT -> 401
        r_no_jwt = client.request(
            method,
            path,
            json=payload,
            headers={"X-API-Key": "test-api-secret-key-m1"},
        )
        assert r_no_jwt.status_code == 401, f"{method} {path} without JWT returned {r_no_jwt.status_code}"


def test_cross_patient_and_role_rbac_enforcement():
    client = TestClient(app)
    pat_a = ActorContext(user_id="pat-a", role="patient", patient_id="pat-a", tenant_id="default")
    pat_b = ActorContext(user_id="pat-b", role="patient", patient_id="pat-b", tenant_id="default")
    doctor = ActorContext(user_id="doc-1", role="doctor", doctor_id="doc-1", reg_no="WBMC-1234", tenant_id="default")

    # Patient A creates encounter
    create_res = client.post(
        "/api/v1/clinical/encounters",
        headers=_headers(pat_a),
        json={
            "encounterId": "enc-pat-a-1",
            "patientId": "pat-a",
            "channel": "hospital",
            "language": "en",
            "patientContext": {"patientId": "pat-a", "displayName": "Alice"},
            "transcript": [{"id": "t1", "role": "patient", "text": "Fever", "timestamp": "10:00"}],
        },
    )
    assert create_res.status_code == 200
    assert create_res.json()["encounter"]["patientId"] == "pat-a"

    # Patient B cannot create or read Patient A's encounter or history
    assert (
        client.post(
            "/api/v1/clinical/encounters",
            headers=_headers(pat_b),
            json={"patientId": "pat-a"},
        ).status_code
        == 403
    )
    assert (
        client.get("/api/v1/clinical/encounters/enc-pat-a-1", headers=_headers(pat_b)).status_code
        == 403
    )
    assert (
        client.get("/api/v1/clinical/patients/pat-a/history", headers=_headers(pat_b)).status_code
        == 403
    )
    assert (
        client.get("/api/v1/clinical/encounters?patient_id=pat-a", headers=_headers(pat_b)).status_code
        == 403
    )

    # Patient A cannot sign off or inspect audit log
    assert (
        client.post(
            "/api/v1/clinical/encounters/enc-pat-a-1/signoff",
            headers=_headers(pat_a),
            json={"status": "approved"},
        ).status_code
        == 403
    )
    assert client.get("/api/v1/clinical/audit", headers=_headers(pat_a)).status_code == 403

    # Doctor CAN read encounter, sign off, and read audit log
    assert (
        client.get("/api/v1/clinical/encounters/enc-pat-a-1", headers=_headers(doctor)).status_code
        == 200
    )
    sign_res = client.post(
        "/api/v1/clinical/encounters/enc-pat-a-1/signoff",
        headers=_headers(doctor),
        json={"status": "approved", "notes": "Reviewed and approved"},
    )
    assert sign_res.status_code == 200
    assert sign_res.json()["encounter"]["status"] == "signed"

    audit_res = client.get("/api/v1/clinical/audit", headers=_headers(doctor))
    assert audit_res.status_code == 200
    actions = [e["action"] for e in audit_res.json()["entries"]]
    assert "encounter_write" in actions
    assert "encounter_read" in actions
    assert "physician_signoff" in actions

    audit_res_2 = client.get("/api/v1/clinical/audit", headers=_headers(doctor))
    assert audit_res_2.status_code == 200
    actions_2 = [e["action"] for e in audit_res_2.json()["entries"]]
    assert "audit_read" in actions_2


def test_thread_id_ownership_prefix_enforcement():
    pat_a = ActorContext(user_id="pat-a", role="patient", patient_id="pat-a", tenant_id="clinic1")
    doc = ActorContext(user_id="doc-1", role="doctor", doctor_id="doc-1", tenant_id="clinic1")

    assert assert_thread_ownership(pat_a, "clinic1:pat-a:enc-1") == "clinic1:pat-a:enc-1"
    assert assert_thread_ownership(doc, "clinic1:pat-b:enc-9") == "clinic1:pat-b:enc-9"

    with pytest.raises(Exception) as exc_wrong_pat:
        assert_thread_ownership(pat_a, "clinic1:pat-b:enc-1")
    assert getattr(exc_wrong_pat.value, "status_code", None) == 403

    with pytest.raises(Exception) as exc_wrong_tenant:
        assert_thread_ownership(doc, "other-tenant:pat-a:enc-1")
    assert getattr(exc_wrong_tenant.value, "status_code", None) == 403

    with pytest.raises(Exception) as exc_malformed:
        assert_thread_ownership(pat_a, "legacy-flat-session")
    assert getattr(exc_malformed.value, "status_code", None) == 403


def test_in_memory_store_immutable_audit_and_local_media_storage():
    store = InMemoryClinicalStore()
    now = datetime.now(timezone.utc).isoformat()
    draft = ClinicalDraft(
        draft_id="draft-1",
        encounter_id="enc-100",
        triage_tier="schedule_gp_48h",
        patient_summary=PatientSummary(patient_id="pat-100", name="Priya", age_label="29 years"),
        chief_complaint="Fever for 2 days",
        clinical_impression="Viral fever likely",
        generated_at=now,
        model_version="gemini-3.5-flash-lite",
        prompt_version="2.0.0",
    )
    enc = Encounter(
        encounter_id="enc-100",
        tenant_id="default",
        patient_id="pat-100",
        channel="live_doctor",
        language="hinglish",
        status="draft_ready",
        patient_context=PatientContext(patient_id="pat-100", display_name="Priya", age_years=29),
        clinical_draft=draft,
    )
    saved = store.save_encounter(enc)
    assert saved.clinical_draft is not None
    assert saved.clinical_draft.is_draft is True

    signed = store.sign_off_encounter(
        "enc-100",
        PhysicianSignOff(
            status="approved",
            doctor_id="doc-1",
            doctor_name="Dr. Sen",
            reg_no="WBMC-5511",
            signed_at=now,
        ),
    )
    assert signed is not None
    assert signed.status == "signed"
    assert signed.clinical_draft is not None
    assert signed.clinical_draft.is_draft is False

    entry = store.append_audit(
        AuditLogEntry(
            audit_id="aud-1",
            timestamp=now,
            actor_id="doc-1",
            actor_role="doctor",
            action="physician_signoff",
            resource_type="encounter",
            resource_id="enc-100",
            patient_id="pat-100",
            encounter_id="enc-100",
            metadata={"patientName": "Priya", "status": "approved"},
        )
    )
    assert entry.metadata["patientName"] == "[REDACTED_PHI]"

    with pytest.raises(PermissionError):
        store.update_audit("aud-1", {"action": "tampered"})
    with pytest.raises(PermissionError):
        store.delete_audit("aud-1")

    tmp_media = Path(tempfile.mkdtemp(prefix="doctompt_media_test_"))
    try:
        media = LocalMediaStorage(root_dir=tmp_media)
        ref = media.put_bytes(b"RIFF....WEBPVP8 ", "image/webp", prefix="snapshots/pat-100")
        assert ref.object_key.startswith("snapshots/pat-100/")
        assert len(ref.sha256) == 64
        assert media.get_bytes(ref.object_key) == b"RIFF....WEBPVP8 "
        assert media.get_presigned_url(ref.object_key).startswith("local-media://")

        with pytest.raises(ValueError):
            media.get_bytes("../../etc/passwd")
    finally:
        shutil.rmtree(tmp_media, ignore_errors=True)


def test_pydantic_clinical_draft_and_encounter_invariants():
    now = datetime.now(timezone.utc).isoformat()
    with pytest.raises(ValidationError):
        ClinicalDraft(
            draft_id="d-bad",
            encounter_id="e-bad",
            is_draft=False,
            triage_tier="self_care",
            patient_summary=PatientSummary(patient_id="p1", name="Test", age_label="Unknown"),
            chief_complaint="Cold",
            clinical_impression="Mild coryza",
            physician_sign_off=PhysicianSignOff(status="pending_review"),
            generated_at=now,
            model_version="gemini-3.5-flash-lite",
            prompt_version="2.0.0",
        )

    with pytest.raises(ValidationError):
        Encounter.model_validate(
            {
                "encounterId": "e-bad-ocr",
                "tenantId": "default",
                "patientId": "p1",
                "patientContext": {"patientId": "p1"},
                "confirmedOcrArtifacts": [
                    {
                        "kind": "prescription",
                        "artifactId": "a1",
                        "objectKey": "ocr/a1.png",
                        "sha256": "deadbeef",
                        "mimeType": "image/png",
                        "pageCount": 1,
                        "verificationStatus": "pending_verification",
                        "overallConfidence": 0.9,
                        "fields": {},
                        "medications": [],
                    }
                ],
            }
        )


def test_phi_redacted_observability_and_production_fail_fast():
    redacted = redact_phi(
        {
            "patientName": "Rahul Sharma",
            "transcript": "I feel dizzy",
            "detail": "Email rahul@example.com IP 192.168.1.10",
            "imageBase64": "data:image/png;base64,AAAA",
            "encounterId": "enc-9",
        }
    )
    assert redacted["patientName"] == "[REDACTED_PHI]"
    assert redacted["transcript"] == "[REDACTED_PHI]"
    assert "rahul@example.com" not in redacted["detail"]
    assert "192.168.1.10" not in redacted["detail"]
    assert redacted["imageBase64"] == "[REDACTED_PHI]"
    assert redacted["encounterId"] == "enc-9"

    span = emit_clinical_span(
        "clinical.rag.retrieve",
        trace_id="tr-99",
        encounter_id="enc-9",
        channel="hospital",
        model_version="gemini-3.5-flash-lite",
        prompt_version="2.0.0",
        rag_doc_ids=["who-fever-2024"],
        latency_ms=12.5,
        token_usage={"prompt_tokens": 100, "completion_tokens": 50},
        cost_usd=0.0002,
        metadata={"patientName": "Hidden"},
    )
    assert span["attributes"]["metadata"]["patientName"] == "[REDACTED_PHI]"
    assert len(get_recorded_spans()) == 1

    with pytest.raises(ValueError):
        Settings(APP_ENV="production", API_SECRET_KEY="", JWT_SECRET="", DATABASE_URL="")
