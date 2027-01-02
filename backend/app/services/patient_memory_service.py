from __future__ import annotations

import hashlib
import math
import re
from datetime import datetime, timezone
from threading import RLock
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.schemas.clinical_core import Encounter, PatientContext
from app.storage import get_clinical_store


def build_thread_id(tenant_id: str, patient_id: str, encounter_id: str) -> str:
    t = (tenant_id or "default").strip()
    p = (patient_id or "").strip()
    e = (encounter_id or "").strip()
    if not p or not e:
        raise ValueError("patient_id and encounter_id are required to construct thread_id")
    return f"{t}:{p}:{e}"


def _deterministic_embedding(text: str, dims: int = 768) -> List[float]:
    """
    Deterministic normalized 768-dim feature hashing embedding for offline/test Tier-3 recall.
    Matches pgvector `vector(768)` schema in `001_clinical_core.sql`.
    """
    vec = [0.0] * dims
    tokens = re.findall(r"[a-z0-9]+", (text or "").lower())
    if not tokens:
        return vec
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:4], "big") % dims
        sign = 1.0 if (digest[4] % 2 == 0) else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


class PatientMemoryService:
    """
    3-Tier Authenticated Patient Memory strictly keyed by `patient_id` (zero cross-patient name/age overlap).
      - Tier 1: Working encounter checkpoint key `thread_id = {tenant_id}:{patient_id}:{encounter_id}`
      - Tier 2: Structured longitudinal profile (`allergies`, `chronic_conditions`, `active_medications`,
                `pregnancy_status`, `weight_kg`, `renal_impairment`, `hepatic_impairment`, `lab_trends`)
      - Tier 3: Semantic encounter summary recall (vector cosine similarity) scoped strictly to `patient_id`
    """

    def __init__(self) -> None:
        self._lock = RLock()
        # Keyed strictly by (tenant_id, patient_id)
        self._profiles: Dict[tuple[str, str], Dict[str, Any]] = {}
        # Keyed strictly by (tenant_id, patient_id) -> list of {encounter_id, summary_text, embedding, created_at}
        self._semantic_summaries: Dict[tuple[str, str], List[Dict[str, Any]]] = {}

    def _compute_embedding(self, text: str) -> List[float]:
        env = (getattr(settings, "APP_ENV", "development") or "development").lower()
        api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
        if env != "test" and api_key:
            try:
                from langchain_google_genai import GoogleGenerativeAIEmbeddings

                embedder = GoogleGenerativeAIEmbeddings(
                    model=settings.GEMINI_EMBEDDING_MODEL,
                    google_api_key=api_key,
                )
                vec = embedder.embed_query(text)
                if isinstance(vec, list) and len(vec) == 768:
                    return [float(x) for x in vec]
            except Exception:
                pass
        return _deterministic_embedding(text, dims=768)

    def upsert_longitudinal_profile(
        self,
        patient_context: PatientContext,
        *,
        tenant_id: str = "default",
        lab_trends: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        pid = patient_context.patient_id.strip()
        tid = (tenant_id or "default").strip()
        key = (tid, pid)

        with self._lock:
            existing = self._profiles.get(
                key,
                {
                    "patient_id": pid,
                    "tenant_id": tid,
                    "allergies": [],
                    "chronic_conditions": [],
                    "active_medications": [],
                    "pregnancy_status": "unknown",
                    "weight_kg": None,
                    "age_years": None,
                    "sex_at_birth": "unknown",
                    "renal_impairment": None,
                    "hepatic_impairment": None,
                    "lab_trends": [],
                },
            )

            merged_allergies = sorted(
                {a.strip() for a in [*existing["allergies"], *patient_context.allergies] if a and a.strip()}
            )
            merged_conditions = sorted(
                {c.strip() for c in [*existing["chronic_conditions"], *patient_context.chronic_conditions] if c and c.strip()}
            )
            merged_meds = sorted(
                {m.strip() for m in [*existing["active_medications"], *patient_context.active_medications] if m and m.strip()}
            )

            merged_labs = list(existing.get("lab_trends", []))
            if lab_trends:
                merged_labs.extend(lab_trends)
                merged_labs = merged_labs[-25:]

            updated = {
                "patient_id": pid,
                "tenant_id": tid,
                "display_name": patient_context.display_name or existing.get("display_name"),
                "age_years": patient_context.age_years if patient_context.age_years is not None else existing.get("age_years"),
                "sex_at_birth": (
                    patient_context.sex_at_birth
                    if patient_context.sex_at_birth != "unknown"
                    else existing.get("sex_at_birth", "unknown")
                ),
                "weight_kg": patient_context.weight_kg if patient_context.weight_kg is not None else existing.get("weight_kg"),
                "pregnancy_status": (
                    patient_context.pregnancy_status
                    if patient_context.pregnancy_status != "unknown"
                    else existing.get("pregnancy_status", "unknown")
                ),
                "renal_impairment": (
                    patient_context.renal_impairment
                    if patient_context.renal_impairment is not None
                    else existing.get("renal_impairment")
                ),
                "hepatic_impairment": (
                    patient_context.hepatic_impairment
                    if patient_context.hepatic_impairment is not None
                    else existing.get("hepatic_impairment")
                ),
                "allergies": merged_allergies,
                "chronic_conditions": merged_conditions,
                "active_medications": merged_meds,
                "lab_trends": merged_labs,
            }
            self._profiles[key] = updated
            return dict(updated)

    def get_longitudinal_profile(
        self,
        patient_id: str,
        *,
        tenant_id: str = "default",
        incoming_context: Optional[PatientContext] = None,
    ) -> Dict[str, Any]:
        pid = (patient_id or "").strip()
        if not pid:
            raise ValueError("patient_id is required for longitudinal memory lookup")
        tid = (tenant_id or "default").strip()
        key = (tid, pid)

        # Hydrate from ClinicalStore prior encounters strictly for this patient_id
        store = get_clinical_store()
        prior_encounters = store.get_patient_history(pid, tenant_id=tid, limit=10)
        for enc in reversed(prior_encounters):
            if enc.patient_id != pid:
                continue
            lab_items: List[Dict[str, Any]] = []
            for art in enc.confirmed_ocr_artifacts:
                if art.kind == "lab_report":
                    for t in art.tests:
                        lab_items.append(
                            {
                                "test_name": t.test_name,
                                "observed_value": t.observed_value,
                                "unit": t.unit,
                                "status": t.status,
                                "date": enc.created_at,
                            }
                        )
            self.upsert_longitudinal_profile(
                enc.patient_context,
                tenant_id=tid,
                lab_trends=lab_items or None,
            )

        if incoming_context is not None:
            if incoming_context.patient_id != pid:
                incoming_context = incoming_context.model_copy(update={"patient_id": pid})
            return self.upsert_longitudinal_profile(incoming_context, tenant_id=tid)

        with self._lock:
            prof = self._profiles.get(key)
            if prof:
                return dict(prof)

        return {
            "patient_id": pid,
            "tenant_id": tid,
            "display_name": None,
            "age_years": None,
            "sex_at_birth": "unknown",
            "weight_kg": None,
            "pregnancy_status": "unknown",
            "renal_impairment": None,
            "hepatic_impairment": None,
            "allergies": [],
            "chronic_conditions": [],
            "active_medications": [],
            "lab_trends": [],
        }

    def hydrate_patient_context(
        self,
        patient_id: str,
        incoming_context: Optional[PatientContext] = None,
        *,
        tenant_id: str = "default",
    ) -> tuple[PatientContext, List[Dict[str, Any]]]:
        profile = self.get_longitudinal_profile(
            patient_id, tenant_id=tenant_id, incoming_context=incoming_context
        )
        ctx = PatientContext(
            patient_id=patient_id,
            display_name=profile.get("display_name"),
            age_years=profile.get("age_years"),
            sex_at_birth=profile.get("sex_at_birth", "unknown"),
            weight_kg=profile.get("weight_kg"),
            pregnancy_status=profile.get("pregnancy_status", "unknown"),
            allergies=list(profile.get("allergies", [])),
            chronic_conditions=list(profile.get("chronic_conditions", [])),
            active_medications=list(profile.get("active_medications", [])),
            renal_impairment=profile.get("renal_impairment"),
            hepatic_impairment=profile.get("hepatic_impairment"),
        )
        return ctx, list(profile.get("lab_trends", []))

    def index_encounter_summary(
        self,
        *,
        tenant_id: str,
        patient_id: str,
        encounter_id: str,
        summary_text: str,
    ) -> Dict[str, Any]:
        pid = (patient_id or "").strip()
        tid = (tenant_id or "default").strip()
        if not pid or not encounter_id or not summary_text.strip():
            raise ValueError("patient_id, encounter_id, and summary_text are required")

        embedding = self._compute_embedding(summary_text)
        record = {
            "encounter_id": encounter_id,
            "patient_id": pid,
            "tenant_id": tid,
            "summary_text": summary_text.strip(),
            "embedding": embedding,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        key = (tid, pid)
        with self._lock:
            existing = self._semantic_summaries.setdefault(key, [])
            # Replace if same encounter_id already indexed
            existing = [item for item in existing if item["encounter_id"] != encounter_id]
            existing.append(record)
            self._semantic_summaries[key] = existing[-50:]
        return record

    def recall_semantic_encounters(
        self,
        *,
        patient_id: str,
        query: str,
        tenant_id: str = "default",
        top_k: int = 3,
        exclude_encounter_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        pid = (patient_id or "").strip()
        tid = (tenant_id or "default").strip()
        if not pid or not query.strip():
            return []

        key = (tid, pid)
        with self._lock:
            items = list(self._semantic_summaries.get(key, []))

        # Also check ClinicalStore encounters for any unindexed summaries belonging strictly to this patient_id
        store = get_clinical_store()
        for enc in store.get_patient_history(pid, tenant_id=tid, limit=10):
            if enc.patient_id != pid:
                continue
            if exclude_encounter_id and enc.encounter_id == exclude_encounter_id:
                continue
            if not any(it["encounter_id"] == enc.encounter_id for it in items):
                summary_parts = []
                if enc.clinical_draft:
                    summary_parts.append(
                        f"Chief Complaint: {enc.clinical_draft.chief_complaint}. "
                        f"Impression: {enc.clinical_draft.clinical_impression}."
                    )
                elif enc.transcript:
                    summary_parts.append(
                        " ".join(t.text for t in enc.transcript[-4:])
                    )
                if summary_parts:
                    text = " ".join(summary_parts).strip()
                    items.append(
                        {
                            "encounter_id": enc.encounter_id,
                            "patient_id": pid,
                            "tenant_id": tid,
                            "summary_text": text,
                            "embedding": self._compute_embedding(text),
                            "created_at": enc.created_at or "",
                        }
                    )

        q_vec = self._compute_embedding(query)
        scored: List[tuple[float, Dict[str, Any]]] = []
        for item in items:
            if item.get("patient_id") != pid:
                continue
            if exclude_encounter_id and item.get("encounter_id") == exclude_encounter_id:
                continue
            sim = _cosine_similarity(q_vec, item.get("embedding", []))
            scored.append((sim, item))

        scored.sort(key=lambda x: x[0], reverse=True)
        return [
            {
                "encounter_id": item["encounter_id"],
                "patient_id": item["patient_id"],
                "summary_text": item["summary_text"],
                "similarity": round(float(sim), 4),
                "created_at": item.get("created_at"),
            }
            for sim, item in scored[:top_k]
        ]

    def load_three_tier_memory(
        self,
        *,
        tenant_id: str,
        patient_id: str,
        encounter_id: str,
        query: str,
        incoming_context: Optional[PatientContext] = None,
    ) -> Dict[str, Any]:
        thread_id = build_thread_id(tenant_id, patient_id, encounter_id)
        hydrated_ctx, lab_trends = self.hydrate_patient_context(
            patient_id, incoming_context, tenant_id=tenant_id
        )
        semantic_recalls = self.recall_semantic_encounters(
            patient_id=patient_id,
            query=query,
            tenant_id=tenant_id,
            top_k=3,
            exclude_encounter_id=encounter_id,
        )
        return {
            "thread_id": thread_id,
            "patient_context": hydrated_ctx,
            "lab_trends": lab_trends,
            "semantic_recalls": semantic_recalls,
        }


_memory_lock = RLock()
_memory_singleton: Optional[PatientMemoryService] = None


def get_patient_memory_service() -> PatientMemoryService:
    global _memory_singleton
    with _memory_lock:
        if _memory_singleton is None:
            _memory_singleton = PatientMemoryService()
        return _memory_singleton


def reset_patient_memory_for_tests() -> PatientMemoryService:
    global _memory_singleton
    with _memory_lock:
        _memory_singleton = PatientMemoryService()
        return _memory_singleton
