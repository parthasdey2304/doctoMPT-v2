from __future__ import annotations

import base64
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.core.observability import emit_clinical_span
from app.core.security import (
    ActorContext,
    assert_patient_access,
    assert_thread_ownership,
    get_current_actor,
    llm_rate_limiter,
    rate_limiter,
    verify_api_guard,
)
from app.schemas.clinical_core import (
    AuditLogEntry,
    CanonicalModel,
    ChannelType,
    ClinicalDraft,
    Encounter,
    EncounterCreateRequest,
    LanguageType,
    OcrResult,
    PatientContext,
    PhysicianSignOff,
    SignOffRequest,
)
from app.services.hybrid_rag import get_hybrid_rag
from app.services.neo4j_service import get_knowledge_graph
from app.services.ocr_service import (
    OcrUnavailableError,
    OcrValidationError,
    get_ocr_service,
)
from app.services.pharmacy_tools import (
    search_1mg,
    search_local_kaggle_neo4j,
    search_pharmeasy,
)
from app.services.prescription_service import prescription_service
from app.services.safety_validator import validate_clinical_draft
from app.storage import get_clinical_store

router = APIRouter(
    dependencies=[Depends(verify_api_guard), Depends(get_current_actor)]
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _record_audit(
    actor: ActorContext,
    action: str,
    resource_type: str,
    resource_id: str,
    *,
    patient_id: Optional[str] = None,
    encounter_id: Optional[str] = None,
    trace_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> AuditLogEntry:
    store = get_clinical_store()
    entry = AuditLogEntry(
        audit_id=f"aud_{uuid.uuid4().hex}",
        timestamp=_now_iso(),
        actor_id=actor.user_id,
        actor_role=actor.role,  # type: ignore[arg-type]
        action=action,  # type: ignore[arg-type]
        resource_type=resource_type,
        resource_id=resource_id,
        patient_id=patient_id,
        encounter_id=encounter_id,
        trace_id=trace_id,
        metadata=metadata or {},
    )
    return store.append_audit(entry)


class ChatRequest(BaseModel):
    message: str = Field(..., description="Patient dialogue or medical query")
    session_id: Optional[str] = Field(
        None,
        description="Canonical thread ID `{tenant_id}:{patient_id}:{encounter_id}` or encounter ID",
    )
    patient_id: Optional[str] = Field(default=None)
    patient_info: Optional[Dict[str, Any]] = Field(
        default=None, description="Patient context metadata"
    )


class ChatResponse(BaseModel):
    response: str
    session_id: str
    tools_called: List[Dict[str, Any]]
    prescription: Optional[Dict[str, Any]] = None


class PrescriptionRequest(BaseModel):
    session_id: str
    conversation_summary: str
    patient_id: Optional[str] = None
    patient_info: Optional[Dict[str, Any]] = None


class ClinicalTurnRequest(CanonicalModel):
    encounter_id: Optional[str] = None
    tenant_id: Optional[str] = None
    patient_id: Optional[str] = None
    message: str = Field(..., min_length=1)
    channel: ChannelType = "live_doctor"
    department_id: Optional[str] = None
    specialist_doctor_id: Optional[str] = None
    language: LanguageType = "auto"
    patient_context: Optional[PatientContext] = None
    request_draft: bool = False
    proposed_medications: List[Dict[str, Any]] = Field(default_factory=list)
    confirmed_ocr_artifacts: List[OcrResult] = Field(default_factory=list)


class OcrConfirmRequest(CanonicalModel):
    encounter_id: str = Field(..., min_length=1)
    artifact_id: str = Field(..., min_length=1)
    decision: str = Field(..., pattern="^(confirmed|rejected)$")
    edited_medications: Optional[List[Dict[str, Any]]] = None
    edited_tests: Optional[List[Dict[str, Any]]] = None


class SafetyValidateRequest(CanonicalModel):
    draft: ClinicalDraft
    patient_context: PatientContext
    confirmed_ocr_artifacts: List[OcrResult] = Field(default_factory=list)
    clinical_text: str = ""


@router.post("/chat", response_model=ChatResponse)
async def chat(
    request: ChatRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    llm_rate_limiter.check(raw_req)
    target_patient_id = assert_patient_access(
        actor, request.patient_id or actor.patient_id or actor.user_id
    )
    raw_session = (request.session_id or "").strip()
    if ":" in raw_session:
        thread_id = assert_thread_ownership(actor, raw_session)
    else:
        encounter_part = raw_session or uuid.uuid4().hex
        thread_id = assert_thread_ownership(
            actor, f"{actor.tenant_id}:{target_patient_id}:{encounter_part}"
        )

    try:
        from app.services.langgraph_agent import langgraph_doctor

        result = await langgraph_doctor.chat(
            session_id=thread_id,
            message=request.message,
            patient_info=request.patient_info,
            actor=actor,
        )
        emit_clinical_span(
            "clinical.chat",
            trace_id=raw_req.headers.get("X-Trace-Id"),
            encounter_id=thread_id.split(":")[-1],
            metadata={"role": actor.role},
        )
        return ChatResponse(
            response=result["response"],
            session_id=result["session_id"],
            tools_called=result.get("tools_called", []),
            prescription=result.get("prescription"),
        )
    except HTTPException:
        raise
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Clinical Core Chat Unavailable: {str(e)}")


@router.post("/prescription/generate")
async def generate_prescription(
    request: PrescriptionRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    llm_rate_limiter.check(raw_req)
    target_patient_id = assert_patient_access(
        actor, request.patient_id or actor.patient_id or actor.user_id
    )
    trace_id = raw_req.headers.get("X-Trace-Id")
    try:
        prescription = await prescription_service.generate_from_conversation(
            conversation_history=request.conversation_summary,
            patient_info=request.patient_info,
            session_id=request.session_id,
            patient_id=target_patient_id,
            tenant_id=actor.tenant_id,
            actor=actor,
        )
        _record_audit(
            actor,
            "draft_generate",
            "clinical_draft",
            prescription.get("draftId") or prescription.get("prescriptionId") or request.session_id,
            patient_id=target_patient_id,
            encounter_id=request.session_id.split(":")[-1],
            trace_id=trace_id,
        )
        return {"status": "success", "prescription": prescription}
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Draft summary generation failed: {str(e)}")


@router.get("/medicines/1mg")
def query_1mg(
    raw_req: Request,
    q: str = Query(..., description="Search 1mg for Indian medicines"),
):
    rate_limiter.check(raw_req)
    try:
        return {"source": "Tata 1mg", "query": q, "results": search_1mg.invoke(q)}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/medicines/pharmeasy")
def query_pharmeasy(
    raw_req: Request,
    q: str = Query(..., description="Search PharmEasy for Indian medicines"),
):
    rate_limiter.check(raw_req)
    try:
        return {"source": "PharmEasy", "query": q, "results": search_pharmeasy.invoke(q)}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/medicines/neo4j")
def query_neo4j(
    raw_req: Request,
    q: str = Query(..., description="Search local Neo4j Kaggle vector store"),
):
    rate_limiter.check(raw_req)
    try:
        return {"source": "Neo4j Kaggle RAG", "query": q, "results": search_local_kaggle_neo4j.invoke(q)}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


# ==============================================================================
# Canonical Clinical Core v1 Endpoints (Auth + RBAC + Consolidated Persistence)
# ==============================================================================


@router.post("/v1/clinical/encounters")
def create_or_update_encounter(
    payload: EncounterCreateRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    patient_id = assert_patient_access(actor, payload.patient_id)
    tenant_id = payload.tenant_id or actor.tenant_id or "default"
    if tenant_id != actor.tenant_id and actor.role not in ("admin",):
        raise HTTPException(status_code=403, detail="Forbidden: tenant mismatch.")

    encounter_id = payload.encounter_id or f"enc_{uuid.uuid4().hex[:16]}"
    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    patient_context = payload.patient_context or PatientContext(patient_id=patient_id)
    if patient_context.patient_id != patient_id:
        patient_context = patient_context.model_copy(update={"patient_id": patient_id})

    encounter = Encounter(
        encounter_id=encounter_id,
        tenant_id=tenant_id,
        patient_id=patient_id,
        channel=payload.channel,
        department_id=payload.department_id,
        specialist_doctor_id=payload.specialist_doctor_id,
        language=payload.language,
        status=payload.status,
        patient_context=patient_context,
        transcript=payload.transcript,
        clinical_draft=payload.clinical_draft,
    )

    store = get_clinical_store()
    saved = store.save_encounter(encounter)
    audit = _record_audit(
        actor,
        "encounter_write",
        "encounter",
        saved.encounter_id,
        patient_id=saved.patient_id,
        encounter_id=saved.encounter_id,
        trace_id=trace_id,
        metadata={"channel": saved.channel, "status": saved.status},
    )
    saved = store.save_encounter(saved.model_copy(update={"audit_ref_id": audit.audit_id}))

    emit_clinical_span(
        "clinical.encounter.write",
        trace_id=trace_id,
        encounter_id=saved.encounter_id,
        channel=saved.channel,
        metadata={"status": saved.status},
    )
    return {
        "status": "success",
        "encounter": saved.model_dump(mode="json", by_alias=True),
        "auditRefId": audit.audit_id,
    }


@router.get("/v1/clinical/encounters")
def list_clinical_encounters(
    raw_req: Request,
    patient_id: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    scoped_patient_id: Optional[str] = None
    if actor.role == "patient":
        scoped_patient_id = assert_patient_access(
            actor, patient_id or actor.patient_id or actor.user_id
        )
    elif patient_id:
        scoped_patient_id = patient_id

    store = get_clinical_store()
    items = store.list_encounters(
        tenant_id=actor.tenant_id,
        patient_id=scoped_patient_id,
        limit=limit,
        offset=offset,
    )
    _record_audit(
        actor,
        "encounter_read",
        "encounter_list",
        scoped_patient_id or actor.tenant_id,
        patient_id=scoped_patient_id,
        trace_id=trace_id,
        metadata={"count": len(items)},
    )
    return {
        "status": "success",
        "encounters": [e.model_dump(mode="json", by_alias=True) for e in items],
        "count": len(items),
    }


@router.get("/v1/clinical/encounters/{encounter_id}")
def get_clinical_encounter(
    encounter_id: str,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    store = get_clinical_store()
    encounter = store.get_encounter(encounter_id)
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found")

    assert_patient_access(actor, encounter.patient_id)
    _record_audit(
        actor,
        "encounter_read",
        "encounter",
        encounter.encounter_id,
        patient_id=encounter.patient_id,
        encounter_id=encounter.encounter_id,
        trace_id=trace_id,
    )
    return {
        "status": "success",
        "encounter": encounter.model_dump(mode="json", by_alias=True),
    }


@router.post("/v1/clinical/encounters/{encounter_id}/signoff")
def signoff_clinical_encounter(
    encounter_id: str,
    payload: SignOffRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    if actor.role not in ("doctor", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: only licensed doctors or admins may execute physician sign-off.",
        )

    store = get_clinical_store()
    existing = store.get_encounter(encounter_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Encounter not found")

    sign_off = PhysicianSignOff(
        status=payload.status,
        doctor_id=actor.doctor_id or actor.user_id,
        doctor_name=actor.user_id,
        reg_no=actor.reg_no,
        signed_at=_now_iso(),
        notes=payload.notes,
    )
    updated = store.sign_off_encounter(encounter_id, sign_off)
    if not updated:
        raise HTTPException(status_code=404, detail="Encounter not found")

    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    audit = _record_audit(
        actor,
        "physician_signoff",
        "encounter",
        encounter_id,
        patient_id=updated.patient_id,
        encounter_id=encounter_id,
        trace_id=trace_id,
        metadata={"decision": payload.status},
    )
    return {
        "status": "success",
        "encounter": updated.model_dump(mode="json", by_alias=True),
        "auditRefId": audit.audit_id,
    }


@router.get("/v1/clinical/patients/{patient_id}/history")
def get_patient_clinical_history(
    patient_id: str,
    raw_req: Request,
    limit: int = Query(default=10, ge=1, le=50),
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    scoped_patient_id = assert_patient_access(actor, patient_id)
    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    store = get_clinical_store()
    history = store.get_patient_history(
        scoped_patient_id, tenant_id=actor.tenant_id, limit=limit
    )
    _record_audit(
        actor,
        "encounter_read",
        "patient_history",
        scoped_patient_id,
        patient_id=scoped_patient_id,
        trace_id=trace_id,
        metadata={"count": len(history)},
    )
    return {
        "status": "success",
        "patientId": scoped_patient_id,
        "encounters": [e.model_dump(mode="json", by_alias=True) for e in history],
        "count": len(history),
    }


@router.get("/v1/clinical/audit")
def list_clinical_audit_entries(
    raw_req: Request,
    patient_id: Optional[str] = Query(default=None),
    encounter_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    if actor.role not in ("doctor", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: audit log inspection requires doctor or admin role.",
        )

    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())
    store = get_clinical_store()
    entries = store.list_audit_logs(
        patient_id=patient_id, encounter_id=encounter_id, limit=limit
    )
    _record_audit(
        actor,
        "audit_read",
        "clinical_audit_log",
        encounter_id or patient_id or "all",
        patient_id=patient_id,
        encounter_id=encounter_id,
        trace_id=trace_id,
        metadata={"count": len(entries)},
    )
    return {
        "status": "success",
        "entries": [a.model_dump(mode="json", by_alias=True) for a in entries],
        "count": len(entries),
    }


@router.post("/v1/clinical/turn")
async def run_clinical_turn(
    payload: ClinicalTurnRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    llm_rate_limiter.check(raw_req)
    target_patient_id = assert_patient_access(
        actor, payload.patient_id or actor.patient_id or actor.user_id
    )
    tenant_id = (payload.tenant_id or actor.tenant_id or "default").strip()
    if tenant_id != actor.tenant_id and actor.role != "admin":
        raise HTTPException(status_code=403, detail="Forbidden: tenant mismatch.")

    encounter_id = (payload.encounter_id or f"enc_{uuid.uuid4().hex[:16]}").strip()
    thread_id = assert_thread_ownership(
        actor, f"{tenant_id}:{target_patient_id}:{encounter_id}"
    )

    patient_context = payload.patient_context or PatientContext(patient_id=target_patient_id)
    if patient_context.patient_id != target_patient_id:
        patient_context = patient_context.model_copy(update={"patient_id": target_patient_id})

    try:
        from app.services.langgraph_agent import langgraph_doctor
        import asyncio

        result = await asyncio.to_thread(
            langgraph_doctor.run_turn,
            thread_id=thread_id,
            message=payload.message,
            actor=actor,
            channel=payload.channel,
            department_id=payload.department_id,
            specialist_doctor_id=payload.specialist_doctor_id,
            language=payload.language,
            patient_context=patient_context,
            request_draft=payload.request_draft,
            proposed_medications=payload.proposed_medications,
            confirmed_ocr_artifacts=payload.confirmed_ocr_artifacts,
        )
        stored_enc = get_clinical_store().get_encounter(result["encounter_id"])
        return {
            "status": "success",
            "encounterId": result["encounter_id"],
            "threadId": result["thread_id"],
            "response": result["response"],
            "responseText": result["response"],
            "encounter": (
                stored_enc.model_dump(mode="json", by_alias=True)
                if stored_enc is not None
                else None
            ),
            "triageTier": result["triage_tier"],
            "encounterStatus": result["encounter_status"],
            "redFlagTriggered": result["red_flag_triggered"],
            "safetyAlerts": result["safety_alerts"],
            "citations": result["citations"],
            "clinicalDraft": result["clinical_draft"],
            "toolsCalled": result["tools_called"],
            "nodeTrace": result["node_trace"],
            "messageCount": result["message_count"],
        }
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@router.post("/v1/clinical/ocr/upload")
async def upload_clinical_ocr(
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    content_type = (raw_req.headers.get("content-type") or "").lower()
    trace_id = raw_req.headers.get("X-Trace-Id") or str(uuid.uuid4())

    file_bytes: bytes
    mime_type = ""
    file_name = "document"
    kind = "prescription"
    encounter_id = ""
    requested_patient_id: Optional[str] = None

    if "multipart/form-data" in content_type:
        form = await raw_req.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="Missing 'file' upload field.")
        file_bytes = await upload.read()
        mime_type = str(getattr(upload, "content_type", "") or form.get("mimeType") or "")
        file_name = str(getattr(upload, "filename", "") or "document")
        kind = str(form.get("kind") or "prescription")
        encounter_id = str(form.get("encounterId") or f"enc_{uuid.uuid4().hex[:16]}")
        pid_val = form.get("patientId")
        if isinstance(pid_val, str) and pid_val.strip():
            requested_patient_id = pid_val.strip()
    else:
        try:
            body = await raw_req.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON payload: {exc}") from exc
        b64_raw = str(body.get("fileBase64") or "")
        if not b64_raw:
            raise HTTPException(status_code=400, detail="fileBase64 is required.")
        if "," in b64_raw and b64_raw.lower().startswith("data:"):
            b64_raw = b64_raw.split(",", 1)[1]
        try:
            file_bytes = base64.b64decode(b64_raw, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid base64 payload.") from exc
        mime_type = str(body.get("mimeType") or "")
        file_name = str(body.get("fileName") or "document")
        kind = str(body.get("kind") or "prescription")
        encounter_id = str(body.get("encounterId") or f"enc_{uuid.uuid4().hex[:16]}")
        if isinstance(body.get("patientId"), str) and body["patientId"].strip():
            requested_patient_id = body["patientId"].strip()

    target_patient_id = assert_patient_access(
        actor, requested_patient_id or actor.patient_id or actor.user_id
    )
    store = get_clinical_store()
    existing_enc = store.get_encounter(encounter_id)
    if existing_enc is not None:
        assert_patient_access(actor, existing_enc.patient_id)
        target_patient_id = existing_enc.patient_id

    try:
        artifact = get_ocr_service().process_upload(
            data=file_bytes,
            mime_type=mime_type,
            kind=kind,
            patient_id=target_patient_id,
            encounter_id=encounter_id,
            file_name=file_name,
        )
    except OcrValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    except OcrUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    audit = _record_audit(
        actor,
        "ocr_upload",
        "ocr_artifact",
        artifact.artifact_id,
        patient_id=target_patient_id,
        encounter_id=encounter_id,
        trace_id=trace_id,
        metadata={"kind": kind, "mimeType": artifact.mime_type, "pageCount": artifact.page_count},
    )
    return {
        "status": "success",
        "verificationRequired": True,
        "encounterId": encounter_id,
        "artifact": artifact.model_dump(mode="json", by_alias=True),
        "auditRefId": audit.audit_id,
    }


@router.post("/v1/clinical/ocr/confirm")
def confirm_clinical_ocr(
    payload: OcrConfirmRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    store = get_clinical_store()
    existing = store.get_encounter(payload.encounter_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Encounter not found")
    assert_patient_access(actor, existing.patient_id)

    try:
        updated_enc, artifact = get_ocr_service().confirm_ocr_artifact(
            encounter_id=payload.encounter_id,
            artifact_id=payload.artifact_id,
            decision=payload.decision,
            confirmed_by_user_id=actor.user_id,
            edited_medications=payload.edited_medications,
            edited_tests=payload.edited_tests,
        )
    except OcrValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))

    audit = _record_audit(
        actor,
        "ocr_confirm",
        "ocr_artifact",
        artifact.artifact_id,
        patient_id=updated_enc.patient_id,
        encounter_id=updated_enc.encounter_id,
        trace_id=raw_req.headers.get("X-Trace-Id"),
        metadata={"decision": payload.decision},
    )
    return {
        "status": "success",
        "artifact": artifact.model_dump(mode="json", by_alias=True),
        "encounter": updated_enc.model_dump(mode="json", by_alias=True),
        "auditRefId": audit.audit_id,
    }


@router.post("/v1/clinical/safety/validate")
def validate_clinical_safety_endpoint(
    payload: SafetyValidateRequest,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    assert_patient_access(actor, payload.patient_context.patient_id)

    val_res = validate_clinical_draft(
        payload.draft,
        payload.patient_context,
        kg_adapter=get_knowledge_graph(),
        confirmed_ocr_artifacts=payload.confirmed_ocr_artifacts,
        clinical_text=payload.clinical_text,
    )
    cite_res = get_hybrid_rag().verify_citations(val_res["draft"])
    verified_draft: ClinicalDraft = cite_res["draft"]
    blocking = [a for a in verified_draft.safety_alerts if a.blocking]

    return {
        "status": "success",
        "safe": len(blocking) == 0,
        "draft": verified_draft.model_dump(mode="json", by_alias=True),
        "blockingAlerts": [a.model_dump(mode="json", by_alias=True) for a in blocking],
        "allAlerts": [a.model_dump(mode="json", by_alias=True) for a in verified_draft.safety_alerts],
        "removedMedications": val_res["removed_medications"],
        "unverifiedSources": cite_res["unverified_sources"],
    }


@router.get("/v1/clinical/drug-master/search")
def search_drug_master_endpoint(
    raw_req: Request,
    q: str = Query(..., min_length=1),
    limit: int = Query(default=8, ge=1, le=25),
    include_substitutes: bool = Query(default=False, alias="includeSubstitutes"),
    condition: Optional[str] = Query(default=None),
    _actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    kg = get_knowledge_graph()
    results = kg.find_drug_or_salt(q, limit=limit)
    substitutes = kg.find_exact_substitutes(q) if include_substitutes else []
    required_labs = kg.get_required_labs(condition or q)
    return {
        "status": "success",
        "query": q,
        "results": results,
        "substitutes": substitutes,
        "requiredLabs": required_labs,
    }


# ==============================================================================
# Legacy /api/records Compatibility Endpoints (Backed by Consolidated Store)
# ==============================================================================


@router.post("/records")
def save_consultation_record(
    data: Dict[str, Any],
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    requested_pid = str(
        data.get("patientId") or data.get("patient_id") or actor.patient_id or actor.user_id
    )
    patient_id = assert_patient_access(actor, requested_pid)
    encounter_id = str(data.get("id") or data.get("encounterId") or f"enc_{uuid.uuid4().hex[:16]}")
    raw_transcript = data.get("transcript") or data.get("conversation_history") or []
    turns = []
    if isinstance(raw_transcript, list):
        for idx, item in enumerate(raw_transcript):
            if isinstance(item, dict):
                turns.append(
                    {
                        "id": str(item.get("id") or f"turn_{idx}"),
                        "role": "doctor" if item.get("role") == "doctor" else "patient",
                        "text": str(item.get("text") or ""),
                        "timestamp": str(item.get("timestamp") or ""),
                    }
                )

    age_raw = data.get("age") or data.get("patientAge")
    age_num: Optional[float] = None
    if isinstance(age_raw, (int, float)) and 0 <= float(age_raw) <= 130:
        age_num = float(age_raw)

    encounter = Encounter(
        encounter_id=encounter_id,
        tenant_id=actor.tenant_id,
        patient_id=patient_id,
        channel="old_doctor",
        language="auto",
        status="draft_ready",
        patient_context=PatientContext(
            patient_id=patient_id,
            display_name=data.get("patientName") or data.get("patient_name"),
            age_years=age_num,
        ),
        transcript=turns,  # type: ignore[arg-type]
    )
    store = get_clinical_store()
    saved = store.save_encounter(encounter)
    _record_audit(
        actor,
        "encounter_write",
        "encounter",
        saved.encounter_id,
        patient_id=saved.patient_id,
        encounter_id=saved.encounter_id,
        trace_id=raw_req.headers.get("X-Trace-Id"),
    )
    return {
        "status": "success",
        "record": saved.model_dump(mode="json", by_alias=True),
    }


@router.get("/records")
def list_consultation_records(
    raw_req: Request,
    limit: int = 50,
    offset: int = 0,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    scoped_patient_id = (
        actor.patient_id or actor.user_id if actor.role == "patient" else None
    )
    store = get_clinical_store()
    items = store.list_encounters(
        tenant_id=actor.tenant_id,
        patient_id=scoped_patient_id,
        limit=limit,
        offset=offset,
    )
    _record_audit(
        actor,
        "encounter_read",
        "encounter_list",
        scoped_patient_id or actor.tenant_id,
        patient_id=scoped_patient_id,
        trace_id=raw_req.headers.get("X-Trace-Id"),
    )
    return {
        "status": "success",
        "records": [e.model_dump(mode="json", by_alias=True) for e in items],
        "count": len(items),
        "storage": store.health_status().get("mode", "clinical_core"),
    }


@router.get("/records/{record_id}")
def get_consultation_record(
    record_id: str,
    raw_req: Request,
    actor: ActorContext = Depends(get_current_actor),
):
    rate_limiter.check(raw_req)
    store = get_clinical_store()
    rec = store.get_encounter(record_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Record not found")
    assert_patient_access(actor, rec.patient_id)
    _record_audit(
        actor,
        "encounter_read",
        "encounter",
        rec.encounter_id,
        patient_id=rec.patient_id,
        encounter_id=rec.encounter_id,
        trace_id=raw_req.headers.get("X-Trace-Id"),
    )
    return {
        "status": "success",
        "record": rec.model_dump(mode="json", by_alias=True),
        "storage": store.health_status().get("mode", "clinical_core"),
    }
