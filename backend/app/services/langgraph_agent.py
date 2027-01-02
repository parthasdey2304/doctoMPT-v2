from __future__ import annotations

import asyncio
import json
import logging
import re
import uuid
from datetime import datetime, timezone
from threading import RLock
from typing import Annotated, Any, Callable, Dict, List, Optional, Sequence, TypedDict

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages

from app.core.config import settings
from app.core.observability import emit_clinical_span
from app.core.security import ActorContext, assert_thread_ownership
from app.schemas.clinical_core import (
    AuditLogEntry,
    ChannelType,
    Citation,
    ClinicalDraft,
    DraftMedication,
    Encounter,
    EncounterStatusType,
    EncounterTranscriptItem,
    LanguageType,
    OcrResult,
    PatientContext,
    PatientSummary,
    PhysicianSignOff,
    SafetyAlert,
    TriageTierType,
)
from app.services.hybrid_rag import get_hybrid_rag
from app.services.neo4j_service import get_knowledge_graph
from app.services.patient_memory_service import get_patient_memory_service
from app.services.safety_validator import evaluate_red_flags, validate_clinical_draft
from app.storage import get_clinical_store

logger = logging.getLogger(__name__)

PROMPT_VERSION = "2.0.0"

CHANNEL_PERSONAS: Dict[str, str] = {
    "live_doctor": (
        "You are DoctoMPT AI, a transparent AI Clinical Pre-Consultation Assistant. "
        "Provide structured pre-consultation triage, clarify symptoms, cite evidence-based Indian guidelines, "
        "and clearly note that any clinical summary is a DRAFT requiring licensed physician sign-off."
    ),
    "hospital": (
        "You are an AI Clinical Decision Support Specialist Assistant inside the DoctoMPT Hospital workflow. "
        "Assist with department-focused intake, differential considerations, and draft documentation for physician review."
    ),
    "old_doctor": (
        "You are DoctoMPT AI Audio Clinical Assistant. Keep responses concise, empathetic, and clear for voice playback, "
        "with explicit safety escalation when red flags appear."
    ),
}

ClinicalLlmFn = Callable[[Dict[str, Any]], Dict[str, Any]]
_llm_lock = RLock()
_test_clinical_llm: Optional[ClinicalLlmFn] = None


def set_clinical_llm_for_tests(fn: Optional[ClinicalLlmFn]) -> None:
    global _test_clinical_llm
    with _llm_lock:
        _test_clinical_llm = fn


class ClinicalGraphState(TypedDict, total=False):
    messages: Annotated[Sequence[BaseMessage], add_messages]
    thread_id: str
    tenant_id: str
    patient_id: str
    encounter_id: str
    actor_id: str
    actor_role: str
    channel: ChannelType
    department_id: Optional[str]
    specialist_doctor_id: Optional[str]
    language: LanguageType
    user_message: str
    request_draft: bool
    patient_context: PatientContext
    confirmed_ocr_artifacts: List[OcrResult]
    pending_ocr_artifacts: List[OcrResult]
    lab_trends: List[Dict[str, Any]]
    semantic_recalls: List[Dict[str, Any]]
    proposed_medications: List[Dict[str, Any]]
    triage_tier: TriageTierType
    red_flag_triggered: bool
    clarifying_questions: List[str]
    retrieved_citations: List[Citation]
    kg_findings: Dict[str, Any]
    response_text: str
    clinical_draft: Optional[ClinicalDraft]
    safety_alerts: List[SafetyAlert]
    encounter_status: EncounterStatusType
    tools_called: List[Dict[str, Any]]
    node_trace: List[str]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _create_checkpointer():
    dsn = (getattr(settings, "DATABASE_URL", "") or "").strip()
    env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()
    if dsn and env != "test":
        try:
            import psycopg
            from langgraph.checkpoint.postgres import PostgresSaver
            from psycopg.rows import dict_row

            conn = psycopg.connect(
                dsn, autocommit=True, prepare_threshold=0, row_factory=dict_row
            )
            saver = PostgresSaver(conn)
            saver.setup()
            return saver
        except Exception as exc:
            logger.warning("PostgresSaver unavailable, falling back in non-prod: %s", exc)
            if env == "production":
                raise
    return MemorySaver()


def _age_label_from_context(ctx: PatientContext) -> str:
    if ctx.age_years is None:
        return "Unknown"
    if ctx.age_years < 1:
        return f"{int(round(ctx.age_years * 12))} months"
    if float(ctx.age_years).is_integer():
        return f"{int(ctx.age_years)} years"
    return f"{ctx.age_years:g} years"


class ClinicalCoreGraph:
    """
    Unified 10-Node Clinical Core LangGraph:
      1. ingest_and_normalize
      2. emergency_red_flag_check (deterministic pre-LLM gate; short-circuits on red flags)
      3. load_patient_memory (3-tier patient_id-keyed memory)
      4. clarifying_question_or_triage
      5. retrieve_clinical_rag_and_graph (Hybrid RAG + Neo4j/Local KG)
      6. draft_care_plan
      7. clinical_safety_validator (deterministic safety engine)
      8. citation_verifier (citation groundedness check)
      9. human_review_gate (enforces isDraft=true & physicianSignOff=pending_review)
      10. persist_and_summarize (Encounter + Tier 3 semantic summary + AuditLog + OTel span)
    """

    def __init__(self, checkpointer: Optional[Any] = None) -> None:
        self.checkpointer = checkpointer or _create_checkpointer()
        self.graph = self._build_graph()

    def _build_graph(self):
        wf = StateGraph(ClinicalGraphState)

        wf.add_node("ingest_and_normalize", self._node_ingest_and_normalize)
        wf.add_node("emergency_red_flag_check", self._node_emergency_red_flag_check)
        wf.add_node("load_patient_memory", self._node_load_patient_memory)
        wf.add_node("clarifying_question_or_triage", self._node_clarifying_question_or_triage)
        wf.add_node("retrieve_clinical_rag_and_graph", self._node_retrieve_clinical_rag_and_graph)
        wf.add_node("draft_care_plan", self._node_draft_care_plan)
        wf.add_node("clinical_safety_validator", self._node_clinical_safety_validator)
        wf.add_node("citation_verifier", self._node_citation_verifier)
        wf.add_node("human_review_gate", self._node_human_review_gate)
        wf.add_node("persist_and_summarize", self._node_persist_and_summarize)

        wf.set_entry_point("ingest_and_normalize")
        wf.add_edge("ingest_and_normalize", "emergency_red_flag_check")
        wf.add_conditional_edges(
            "emergency_red_flag_check",
            self._route_after_red_flag,
            {
                "short_circuit": "persist_and_summarize",
                "continue": "load_patient_memory",
            },
        )
        wf.add_edge("load_patient_memory", "clarifying_question_or_triage")
        wf.add_edge("clarifying_question_or_triage", "retrieve_clinical_rag_and_graph")
        wf.add_edge("retrieve_clinical_rag_and_graph", "draft_care_plan")
        wf.add_edge("draft_care_plan", "clinical_safety_validator")
        wf.add_edge("clinical_safety_validator", "citation_verifier")
        wf.add_edge("citation_verifier", "human_review_gate")
        wf.add_edge("human_review_gate", "persist_and_summarize")
        wf.add_edge("persist_and_summarize", END)

        return wf.compile(checkpointer=self.checkpointer)

    @staticmethod
    def _route_after_red_flag(state: ClinicalGraphState) -> str:
        return "short_circuit" if state.get("red_flag_triggered") else "continue"

    def _node_ingest_and_normalize(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "ingest_and_normalize"]
        thread_id = (state.get("thread_id") or "").strip()
        parts = thread_id.split(":", 2)
        if len(parts) != 3 or not all(p.strip() for p in parts):
            raise PermissionError("Malformed thread_id; expected {tenant_id}:{patient_id}:{encounter_id}")

        tenant_id, thread_patient_id, encounter_id = (p.strip() for p in parts)
        actor_role = state.get("actor_role", "patient")
        actor_patient_id = (state.get("patient_id") or thread_patient_id).strip()
        if actor_role == "patient" and thread_patient_id != actor_patient_id:
            raise PermissionError("Forbidden: thread_id patient ownership mismatch")

        # Pull persisted OCR artifacts from ClinicalStore if encounter exists
        store = get_clinical_store()
        existing_enc = store.get_encounter(encounter_id)
        if existing_enc and existing_enc.patient_id != thread_patient_id:
            raise PermissionError("Forbidden: encounter patient ownership mismatch")

        raw_confirmed = list(state.get("confirmed_ocr_artifacts") or [])
        if existing_enc:
            raw_confirmed.extend(existing_enc.confirmed_ocr_artifacts)

        verified_ocr: List[OcrResult] = []
        alerts: List[SafetyAlert] = []
        seen_ids = set()
        for art in raw_confirmed:
            if art.artifact_id in seen_ids:
                continue
            seen_ids.add(art.artifact_id)
            if art.verification_status == "confirmed":
                verified_ocr.append(art)
            else:
                alerts.append(
                    SafetyAlert(
                        id=f"alert_ingest_unverified_{art.artifact_id}",
                        severity="high",
                        category="unverified_ocr",
                        message=f"Ignored unverified OCR artifact '{art.artifact_id}' (status={art.verification_status}).",
                        blocking=True,
                        rule_id="OCR_CONFIRMATION_REQUIRED",
                        medications_affected=[],
                        citations=[],
                    )
                )

        pending_ocr = list(existing_enc.pending_ocr_artifacts) if existing_enc else list(state.get("pending_ocr_artifacts") or [])

        ctx = state.get("patient_context") or PatientContext(patient_id=thread_patient_id)
        if ctx.patient_id != thread_patient_id:
            ctx = ctx.model_copy(update={"patient_id": thread_patient_id})

        user_msg = re.sub(r"\s+", " ", (state.get("user_message") or "")).strip()

        return {
            "tenant_id": tenant_id,
            "patient_id": thread_patient_id,
            "encounter_id": encounter_id,
            "user_message": user_msg,
            "patient_context": ctx,
            "confirmed_ocr_artifacts": verified_ocr,
            "pending_ocr_artifacts": pending_ocr,
            "safety_alerts": alerts,
            "triage_tier": state.get("triage_tier") or "schedule_gp_48h",
            "red_flag_triggered": False,
            "tools_called": list(state.get("tools_called") or []),
            "node_trace": trace,
        }

    def _node_emergency_red_flag_check(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "emergency_red_flag_check"]
        ctx = state["patient_context"]
        confirmed_ocr = state.get("confirmed_ocr_artifacts") or []
        user_msg = state.get("user_message", "")

        # Combine current turn + prior human messages for full-context red-flag scanning
        prior_text = " ".join(
            str(m.content) for m in state.get("messages", []) if isinstance(m, HumanMessage)
        )
        full_text = f"{prior_text} {user_msg}".strip()

        rf = evaluate_red_flags(
            full_text,
            patient_context=ctx,
            confirmed_ocr_artifacts=confirmed_ocr,
        )
        alerts = [*state.get("safety_alerts", []), *rf["alerts"]]

        if rf["triggered"]:
            rf_citations: List[Citation] = []
            for a in rf["alerts"]:
                rf_citations.extend(a.citations)
            draft = None
            if state.get("request_draft"):
                draft = ClinicalDraft(
                    draft_id=f"draft_rf_{uuid.uuid4().hex[:12]}",
                    encounter_id=state["encounter_id"],
                    is_draft=True,
                    triage_tier="emergency_112_er",
                    patient_summary=PatientSummary(
                        patient_id=ctx.patient_id,
                        name=ctx.display_name or "Unknown",
                        age_label=_age_label_from_context(ctx),
                    ),
                    chief_complaint=user_msg[:200] or "Emergency red-flag presentation",
                    clinical_impression="Acute emergency red-flag presentation requiring immediate ER evaluation (112).",
                    differential_considerations=["Life-threatening emergency pending immediate ER workup"],
                    medications=[],
                    recommended_tests=["Immediate Emergency Room assessment (vitals, ECG, point-of-care labs)"],
                    advice=[rf["guidance"]],
                    follow_up="Proceed to the nearest Emergency Room or call 112 immediately.",
                    safety_alerts=alerts,
                    citations=rf_citations[:3],
                    physician_sign_off=PhysicianSignOff(status="pending_review"),
                    generated_at=_now_iso(),
                    model_version="deterministic-red-flag-gate",
                    prompt_version=PROMPT_VERSION,
                )
            return {
                "red_flag_triggered": True,
                "triage_tier": "emergency_112_er",
                "encounter_status": "red_flag_escalated",
                "safety_alerts": alerts,
                "retrieved_citations": rf_citations,
                "response_text": rf["guidance"],
                "clinical_draft": draft,
                "messages": [AIMessage(content=rf["guidance"])],
                "node_trace": trace,
            }

        return {
            "red_flag_triggered": False,
            "safety_alerts": alerts,
            "node_trace": trace,
        }

    def _node_load_patient_memory(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "load_patient_memory"]
        mem_svc = get_patient_memory_service()
        mem = mem_svc.load_three_tier_memory(
            tenant_id=state["tenant_id"],
            patient_id=state["patient_id"],
            encounter_id=state["encounter_id"],
            query=state.get("user_message", ""),
            incoming_context=state["patient_context"],
        )
        return {
            "patient_context": mem["patient_context"],
            "lab_trends": mem["lab_trends"],
            "semantic_recalls": mem["semantic_recalls"],
            "tools_called": [
                *state.get("tools_called", []),
                {"tool": "load_three_tier_memory", "args": {"patient_id": state["patient_id"]}},
            ],
            "node_trace": trace,
        }

    def _node_clarifying_question_or_triage(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "clarifying_question_or_triage"]
        text = (state.get("user_message") or "").lower()
        ctx = state["patient_context"]
        questions: List[str] = []

        if len(text.split()) < 4 and not state.get("request_draft"):
            questions.append("How many days have these symptoms been present, and how severe are they?")
        if not ctx.allergies:
            questions.append("Do you have any known drug allergies (such as Penicillin or NSAIDs)?")
        if ctx.age_years is not None and ctx.age_years < 18 and ctx.weight_kg is None:
            questions.append("What is the child's current weight in kg for accurate weight-based dosing?")

        triage: TriageTierType = "schedule_gp_48h"
        if any(k in text for k in ("high fever", "dengue", "persistent vomiting", "dehydration", "wheezing", "breathless")):
            triage = "urgent_clinic_today"
        elif any(k in text for k in ("mild cold", "sneezing", "runny nose", "mild acidity")):
            triage = "self_care"

        return {
            "clarifying_questions": questions,
            "triage_tier": triage,
            "node_trace": trace,
        }

    def _node_retrieve_clinical_rag_and_graph(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "retrieve_clinical_rag_and_graph"]
        ctx = state["patient_context"]
        query = " ".join(
            [
                state.get("user_message", ""),
                " ".join(ctx.chronic_conditions),
                state.get("department_id") or "",
            ]
        ).strip()

        pop = None
        if ctx.age_years is not None and ctx.age_years < 18:
            pop = "pediatric"
        elif ctx.pregnancy_status in ("pregnant", "lactating") or ctx.renal_impairment:
            pop = "special_populations"

        rag = get_hybrid_rag()
        citations = rag.retrieve(
            query,
            k=5,
            population=pop,
            specialty=state.get("department_id"),
        )

        kg = get_knowledge_graph()
        drug_hits = kg.find_drug_or_salt(state.get("user_message", ""), limit=5)
        required_labs = kg.get_required_labs(state.get("user_message", ""))

        return {
            "retrieved_citations": citations,
            "kg_findings": {
                "drug_hits": drug_hits,
                "required_labs": required_labs,
            },
            "tools_called": [
                *state.get("tools_called", []),
                {"tool": "hybrid_rag.retrieve", "args": {"query": query[:120], "k": 5}},
                {"tool": "knowledge_graph.lookup", "args": {"hits": len(drug_hits), "labs": len(required_labs)}},
            ],
            "node_trace": trace,
        }

    def _node_draft_care_plan(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "draft_care_plan"]
        ctx = state["patient_context"]
        user_msg = state.get("user_message", "")
        citations = state.get("retrieved_citations") or []
        kg_findings = state.get("kg_findings") or {}
        proposed = state.get("proposed_medications") or []
        request_draft = bool(state.get("request_draft"))
        channel = state.get("channel", "live_doctor")

        with _llm_lock:
            custom_llm = _test_clinical_llm

        env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()
        api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()

        llm_payload: Optional[Dict[str, Any]] = None
        model_version = "grounded-clinical-synthesizer"

        if custom_llm is not None:
            model_version = "injected-test-llm"
            llm_payload = custom_llm(
                {
                    "user_message": user_msg,
                    "patient_context": ctx.model_dump(mode="json", by_alias=True),
                    "citations": [c.model_dump(mode="json", by_alias=True) for c in citations],
                    "kg_findings": kg_findings,
                    "proposed_medications": proposed,
                    "request_draft": request_draft,
                    "channel": channel,
                }
            )
        elif api_key and env != "test":
            from langchain_google_genai import ChatGoogleGenerativeAI

            model_version = settings.GEMINI_MODEL
            llm = ChatGoogleGenerativeAI(
                model=model_version,
                google_api_key=api_key,
                temperature=0.1,
            )
            cite_block = "\n".join(
                f"- [{c.source_id}] {c.title} ({c.section}): {c.snippet}"
                for c in citations
            )
            persona = CHANNEL_PERSONAS.get(channel, CHANNEL_PERSONAS["live_doctor"])
            system_msg = (
                f"{persona}\n"
                "Ground clinical statements in these retrieved guidelines and cite them inline as [Source: <source_id>].\n"
                f"Retrieved Evidence:\n{cite_block or 'None'}\n"
                f"Patient Context: {json.dumps(ctx.model_dump(mode='json', by_alias=True))}\n"
                "Return JSON with keys: response, chiefComplaint, clinicalImpression, "
                "differentialConsiderations, medications (array of {brandName, genericSalt, dosage, frequency, timing, duration, reason, instructions}), "
                "recommendedTests, advice, followUp."
            )
            resp = llm.invoke([SystemMessage(content=system_msg), HumanMessage(content=user_msg)])
            raw = str(resp.content).strip()
            if raw.startswith("```json"):
                raw = raw[7:]
            if raw.startswith("```"):
                raw = raw[3:]
            if raw.endswith("```"):
                raw = raw[:-3]
            try:
                llm_payload = json.loads(raw.strip())
            except Exception:
                llm_payload = {"response": raw.strip()}
        elif env == "production":
            raise RuntimeError("GEMINI_API_KEY must be configured in production")

        # Synthesize grounded output when offline/test or fill missing fields cleanly
        cite_tags = " ".join(f"[Source: {c.source_id}]" for c in citations[:2])
        if llm_payload:
            response_text = str(llm_payload.get("response") or "").strip()
            raw_meds = llm_payload.get("medications") or proposed
            chief = str(llm_payload.get("chiefComplaint") or user_msg[:180] or "Clinical evaluation")
            impression = str(
                llm_payload.get("clinicalImpression")
                or f"AI pre-consultation assessment for {chief}. {cite_tags}".strip()
            )
            diffs = [str(d) for d in (llm_payload.get("differentialConsiderations") or [])]
            rec_tests = [str(t) for t in (llm_payload.get("recommendedTests") or [])]
            advice = [str(a) for a in (llm_payload.get("advice") or [])]
            follow_up = str(llm_payload.get("followUp") or "Review with a licensed physician within 24–48 hours or sooner if symptoms worsen.")
        else:
            raw_meds = proposed
            chief = user_msg[:180] or "General clinical pre-consultation"
            labs_from_kg = [l["lab_test"] for l in kg_findings.get("required_labs", [])]
            rec_tests = labs_from_kg[:4]
            diffs = []
            lower_msg = user_msg.lower()
            if "fever" in lower_msg or "dengue" in lower_msg:
                diffs.append("Acute viral febrile illness / rule out Dengue")
                if not rec_tests:
                    rec_tests = ["Complete Blood Count (CBC with Platelets)", "Dengue NS1 Antigen"]
            elif "cough" in lower_msg or "sore throat" in lower_msg:
                diffs.append("Acute viral URI vs bacterial pharyngitis")
            elif "diarrhea" in lower_msg or "loose motion" in lower_msg or "vomiting" in lower_msg:
                diffs.append("Acute gastroenteritis")

            questions_text = ""
            if state.get("clarifying_questions"):
                questions_text = " Clarifying questions: " + " ".join(state["clarifying_questions"])

            impression = (
                f"AI pre-consultation summary based on reported symptoms ({chief}). "
                f"Pending licensed physician evaluation. {cite_tags}"
            ).strip()
            advice = [
                f"Maintain adequate hydration and monitor for emergency warning signs. {cite_tags}".strip(),
                "This is an AI-assisted draft clinical summary; consult a licensed physician before starting medications.",
            ]
            follow_up = "Follow up with a licensed physician within 24–48 hours, or visit ER immediately if red flags develop."
            response_text = (
                f"Based on your symptoms ({chief}), I have reviewed the relevant clinical guidelines {cite_tags}. "
                f"{questions_text} Note: Any summary generated is a DRAFT pending licensed physician review."
            ).strip()

        med_objects: List[DraftMedication] = []
        for m in raw_meds:
            if isinstance(m, DraftMedication):
                med_objects.append(m)
            elif isinstance(m, str) and m.strip():
                med_objects.append(
                    DraftMedication(
                        brand_name=m.strip(),
                        generic_salt="",
                        dosage="As directed",
                        frequency="BD",
                        citations=citations[:1],
                    )
                )
            elif isinstance(m, dict):
                bname = str(m.get("brandName") or m.get("brand_name") or m.get("name") or "").strip()
                if not bname:
                    continue
                med_objects.append(
                    DraftMedication(
                        brand_name=bname,
                        generic_salt=str(m.get("genericSalt") or m.get("generic_salt") or m.get("genericName") or ""),
                        dosage=str(m.get("dosage") or ""),
                        frequency=str(m.get("frequency") or ""),
                        timing=str(m.get("timing") or ""),
                        duration=str(m.get("duration") or ""),
                        reason=str(m.get("reason") or ""),
                        instructions=str(m.get("instructions") or ""),
                        citations=citations[:1],
                    )
                )

        draft: Optional[ClinicalDraft] = None
        if request_draft or med_objects:
            draft = ClinicalDraft(
                draft_id=f"draft_{uuid.uuid4().hex[:12]}",
                encounter_id=state["encounter_id"],
                is_draft=True,
                triage_tier=state.get("triage_tier", "schedule_gp_48h"),
                patient_summary=PatientSummary(
                    patient_id=ctx.patient_id,
                    name=ctx.display_name or "Unknown",
                    age_label=_age_label_from_context(ctx),
                ),
                chief_complaint=chief,
                clinical_impression=impression,
                differential_considerations=diffs,
                medications=med_objects,
                recommended_tests=rec_tests,
                advice=advice,
                follow_up=follow_up,
                safety_alerts=list(state.get("safety_alerts") or []),
                citations=citations[:4],
                physician_sign_off=PhysicianSignOff(status="pending_review"),
                generated_at=_now_iso(),
                model_version=model_version,
                prompt_version=PROMPT_VERSION,
            )

        if not response_text:
            response_text = impression

        return {
            "response_text": response_text,
            "clinical_draft": draft,
            "node_trace": trace,
        }

    def _node_clinical_safety_validator(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "clinical_safety_validator"]
        draft = state.get("clinical_draft")
        ctx = state["patient_context"]
        confirmed_ocr = state.get("confirmed_ocr_artifacts") or []
        clinical_text = " ".join(
            [
                state.get("user_message", ""),
                " ".join(str(m.content) for m in state.get("messages", []) if isinstance(m, HumanMessage)),
            ]
        )

        if draft is not None:
            validation = validate_clinical_draft(
                draft,
                ctx,
                kg_adapter=get_knowledge_graph(),
                confirmed_ocr_artifacts=confirmed_ocr,
                clinical_text=clinical_text,
            )
            updated_draft = validation["draft"]
            all_alerts = validation["all_alerts"]
            triage_tier = updated_draft.triage_tier
            response_text = state.get("response_text", "")
            if validation["removed_medications"]:
                response_text = (
                    f"{response_text}\n\n[SAFETY VALIDATOR HOLD]: Blocked {', '.join(validation['removed_medications'])} — "
                    + "; ".join(a.message for a in validation["blocking_alerts"])
                ).strip()
            return {
                "clinical_draft": updated_draft,
                "safety_alerts": all_alerts,
                "triage_tier": triage_tier,
                "response_text": response_text,
                "tools_called": [
                    *state.get("tools_called", []),
                    {"tool": "clinical_safety_validator", "args": {"blocked": validation["removed_medications"]}},
                ],
                "node_trace": trace,
            }

        return {"node_trace": trace}

    def _node_citation_verifier(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "citation_verifier"]
        rag = get_hybrid_rag()
        retrieved = state.get("retrieved_citations") or []

        text_check = rag.verify_citations(state.get("response_text", ""), retrieved)
        response_text = text_check["cleaned_text"]
        alerts = [*state.get("safety_alerts", []), *text_check["alerts"]]

        draft = state.get("clinical_draft")
        if draft is not None:
            draft_check = rag.verify_citations(draft, retrieved)
            draft = draft_check["draft"]
            alerts = draft.safety_alerts

        return {
            "response_text": response_text,
            "clinical_draft": draft,
            "safety_alerts": alerts,
            "node_trace": trace,
        }

    def _node_human_review_gate(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "human_review_gate"]
        draft = state.get("clinical_draft")
        status: EncounterStatusType = "active"
        if state.get("red_flag_triggered"):
            status = "red_flag_escalated"
        elif draft is not None:
            draft = draft.model_copy(
                update={
                    "is_draft": True,
                    "physician_sign_off": PhysicianSignOff(status="pending_review"),
                }
            )
            status = "pending_signoff"

        return {
            "clinical_draft": draft,
            "encounter_status": status,
            "messages": [AIMessage(content=state.get("response_text", ""))],
            "node_trace": trace,
        }

    def _node_persist_and_summarize(self, state: ClinicalGraphState) -> Dict[str, Any]:
        trace = [*state.get("node_trace", []), "persist_and_summarize"]
        store = get_clinical_store()
        mem_svc = get_patient_memory_service()
        existing = store.get_encounter(state["encounter_id"])

        turns = list(existing.transcript) if existing else []
        now = _now_iso()
        if state.get("user_message"):
            turns.append(
                EncounterTranscriptItem(
                    id=f"turn_p_{uuid.uuid4().hex[:8]}",
                    role="patient",
                    text=state["user_message"],
                    timestamp=now,
                )
            )
        if state.get("response_text"):
            turns.append(
                EncounterTranscriptItem(
                    id=f"turn_d_{uuid.uuid4().hex[:8]}",
                    role="doctor",
                    text=state["response_text"],
                    timestamp=now,
                )
            )

        encounter = Encounter(
            encounter_id=state["encounter_id"],
            tenant_id=state["tenant_id"],
            patient_id=state["patient_id"],
            channel=state.get("channel", "live_doctor"),
            department_id=state.get("department_id"),
            specialist_doctor_id=state.get("specialist_doctor_id"),
            language=state.get("language", "auto"),
            status=state.get("encounter_status", "active"),
            patient_context=state["patient_context"],
            transcript=turns,
            confirmed_ocr_artifacts=list(state.get("confirmed_ocr_artifacts") or []),
            pending_ocr_artifacts=list(state.get("pending_ocr_artifacts") or []),
            clinical_draft=state.get("clinical_draft"),
        )
        saved = store.save_encounter(encounter)

        # Tier 3 semantic summary indexing (strictly keyed by patient_id)
        summary_text = (
            f"Complaint: {state.get('user_message', '')}. "
            f"Triage: {state.get('triage_tier', 'schedule_gp_48h')}. "
            + (
                f"Impression: {state['clinical_draft'].clinical_impression}"
                if state.get("clinical_draft")
                else f"Response: {state.get('response_text', '')[:250]}"
            )
        ).strip()
        if summary_text:
            mem_svc.index_encounter_summary(
                tenant_id=state["tenant_id"],
                patient_id=state["patient_id"],
                encounter_id=state["encounter_id"],
                summary_text=summary_text,
            )

        audit_action = (
            "red_flag_triggered"
            if state.get("red_flag_triggered")
            else "draft_generate"
            if state.get("clinical_draft") is not None
            else "encounter_write"
        )
        audit = store.append_audit(
            AuditLogEntry(
                audit_id=f"aud_{uuid.uuid4().hex}",
                timestamp=now,
                actor_id=state.get("actor_id", state["patient_id"]),
                actor_role=state.get("actor_role", "patient"),  # type: ignore[arg-type]
                action=audit_action,  # type: ignore[arg-type]
                resource_type="encounter",
                resource_id=saved.encounter_id,
                patient_id=saved.patient_id,
                encounter_id=saved.encounter_id,
                metadata={
                    "triage_tier": state.get("triage_tier"),
                    "node_count": len(trace),
                    "alert_count": len(state.get("safety_alerts") or []),
                },
            )
        )
        store.save_encounter(saved.model_copy(update={"audit_ref_id": audit.audit_id}))

        emit_clinical_span(
            "clinical.langgraph.turn",
            encounter_id=saved.encounter_id,
            channel=saved.channel,
            model_version=(
                state["clinical_draft"].model_version
                if state.get("clinical_draft")
                else "clinical-core-graph"
            ),
            prompt_version=PROMPT_VERSION,
            rag_doc_ids=[c.source_id for c in (state.get("retrieved_citations") or [])],
            metadata={"triage_tier": state.get("triage_tier"), "nodes": trace},
        )

        return {"node_trace": trace}

    def run_turn(
        self,
        *,
        thread_id: str,
        message: str,
        actor: Optional[ActorContext] = None,
        channel: ChannelType = "live_doctor",
        department_id: Optional[str] = None,
        specialist_doctor_id: Optional[str] = None,
        language: LanguageType = "auto",
        patient_context: Optional[PatientContext] = None,
        request_draft: bool = False,
        proposed_medications: Optional[List[Dict[str, Any]]] = None,
        confirmed_ocr_artifacts: Optional[List[OcrResult]] = None,
    ) -> Dict[str, Any]:
        if actor is not None:
            assert_thread_ownership(actor, thread_id)

        parts = thread_id.split(":", 2)
        if len(parts) != 3 or not all(p.strip() for p in parts):
            raise ValueError("thread_id must have format {tenant_id}:{patient_id}:{encounter_id}")
        tenant_id, patient_id, encounter_id = (p.strip() for p in parts)

        ctx = patient_context or PatientContext(patient_id=patient_id)
        if ctx.patient_id != patient_id:
            ctx = ctx.model_copy(update={"patient_id": patient_id})

        config = {"configurable": {"thread_id": thread_id}}
        initial_input: ClinicalGraphState = {
            "messages": [HumanMessage(content=message)],
            "thread_id": thread_id,
            "tenant_id": tenant_id,
            "patient_id": patient_id,
            "encounter_id": encounter_id,
            "actor_id": actor.user_id if actor else patient_id,
            "actor_role": actor.role if actor else "patient",
            "channel": channel,
            "department_id": department_id,
            "specialist_doctor_id": specialist_doctor_id,
            "language": language,
            "user_message": message,
            "request_draft": request_draft,
            "patient_context": ctx,
            "proposed_medications": proposed_medications or [],
            "confirmed_ocr_artifacts": confirmed_ocr_artifacts or [],
            "node_trace": [],
            "tools_called": [],
        }

        result = self.graph.invoke(initial_input, config=config)
        draft: Optional[ClinicalDraft] = result.get("clinical_draft")

        return {
            "response": result.get("response_text", ""),
            "session_id": thread_id,
            "thread_id": thread_id,
            "encounter_id": encounter_id,
            "triage_tier": result.get("triage_tier", "schedule_gp_48h"),
            "encounter_status": result.get("encounter_status", "active"),
            "red_flag_triggered": bool(result.get("red_flag_triggered", False)),
            "safety_alerts": [
                a.model_dump(mode="json", by_alias=True)
                for a in (result.get("safety_alerts") or [])
            ],
            "citations": [
                c.model_dump(mode="json", by_alias=True)
                for c in (result.get("retrieved_citations") or [])
            ],
            "prescription": draft.model_dump(mode="json", by_alias=True) if draft else None,
            "clinical_draft": draft.model_dump(mode="json", by_alias=True) if draft else None,
            "tools_called": result.get("tools_called", []),
            "node_trace": result.get("node_trace", []),
            "message_count": len(result.get("messages", [])),
        }

    async def chat(
        self,
        session_id: str,
        message: str,
        patient_info: Optional[Dict[str, Any]] = None,
        *,
        actor: Optional[ActorContext] = None,
        channel: ChannelType = "live_doctor",
        request_draft: bool = False,
        proposed_medications: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        parts = session_id.split(":", 2)
        patient_id = parts[1] if len(parts) == 3 else (actor.patient_id or actor.user_id if actor else "unknown")
        info = patient_info or {}
        age_raw = info.get("ageYears") if "ageYears" in info else info.get("age")
        age_years: Optional[float] = None
        if isinstance(age_raw, (int, float)) and 0 <= float(age_raw) <= 130:
            age_years = float(age_raw)

        ctx = PatientContext(
            patient_id=patient_id,
            display_name=info.get("displayName") or info.get("name"),
            age_years=age_years,
            weight_kg=info.get("weightKg"),
            pregnancy_status=info.get("pregnancyStatus", "unknown"),
            allergies=list(info.get("allergies", []) or []),
            chronic_conditions=list(info.get("chronicConditions", []) or []),
            active_medications=list(info.get("activeMedications", []) or []),
            renal_impairment=info.get("renalImpairment"),
            hepatic_impairment=info.get("hepaticImpairment"),
        )
        return await asyncio.to_thread(
            self.run_turn,
            thread_id=session_id,
            message=message,
            actor=actor,
            channel=channel,
            patient_context=ctx,
            request_draft=request_draft,
            proposed_medications=proposed_medications,
        )


langgraph_doctor = ClinicalCoreGraph()
