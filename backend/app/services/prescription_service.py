from __future__ import annotations

import uuid
from typing import Any, Dict, Optional

from app.core.security import ActorContext
from app.schemas.clinical_core import ChannelType, PatientContext
from app.services.langgraph_agent import langgraph_doctor


class PrescriptionService:
    """
    Unified Clinical Draft generator backed by `ClinicalCoreGraph` (10-node LangGraph),
    `clinical_safety_validator`, and `hybrid_rag`.
    """

    async def generate_from_conversation(
        self,
        conversation_history: str,
        patient_info: Optional[Dict[str, Any]] = None,
        *,
        session_id: Optional[str] = None,
        patient_id: Optional[str] = None,
        tenant_id: str = "default",
        actor: Optional[ActorContext] = None,
        channel: ChannelType = "live_doctor",
    ) -> Dict[str, Any]:
        info = patient_info or {}
        resolved_patient_id = (
            patient_id
            or info.get("patientId")
            or (actor.patient_id if actor else None)
            or (actor.user_id if actor else None)
            or "unknown"
        )

        raw_session = (session_id or "").strip()
        if ":" in raw_session:
            thread_id = raw_session
        else:
            encounter_id = raw_session or f"enc_{uuid.uuid4().hex[:12]}"
            resolved_tenant = tenant_id or (actor.tenant_id if actor else "default")
            thread_id = f"{resolved_tenant}:{resolved_patient_id}:{encounter_id}"

        age_raw = info.get("ageYears") if "ageYears" in info else info.get("age")
        age_years: Optional[float] = None
        if isinstance(age_raw, (int, float)) and 0 <= float(age_raw) <= 130:
            age_years = float(age_raw)
        elif isinstance(age_raw, str):
            digits = "".join(ch for ch in age_raw if ch.isdigit() or ch == ".")
            if digits:
                try:
                    val = float(digits)
                    if 0 <= val <= 130:
                        age_years = val
                except ValueError:
                    pass

        ctx = PatientContext(
            patient_id=resolved_patient_id,
            display_name=info.get("displayName") or info.get("name"),
            age_years=age_years,
            sex_at_birth=info.get("sexAtBirth", "unknown"),
            weight_kg=info.get("weightKg"),
            pregnancy_status=info.get("pregnancyStatus", "unknown"),
            allergies=list(info.get("allergies", []) or []),
            chronic_conditions=list(info.get("chronicConditions", []) or []),
            active_medications=list(info.get("activeMedications", []) or []),
            renal_impairment=info.get("renalImpairment"),
            hepatic_impairment=info.get("hepaticImpairment"),
        )

        result = await langgraph_doctor.chat(
            session_id=thread_id,
            message=conversation_history,
            patient_info=ctx.model_dump(mode="json", by_alias=True),
            actor=actor,
            channel=channel,
            request_draft=True,
            proposed_medications=info.get("proposedMedications"),
        )
        draft = result.get("clinical_draft") or result.get("prescription")
        if not draft:
            raise RuntimeError("ClinicalCoreGraph did not produce a ClinicalDraft")
        return draft


prescription_service = PrescriptionService()
