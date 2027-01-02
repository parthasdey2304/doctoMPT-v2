from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from threading import RLock
from typing import Any, Dict, List, Optional, Protocol, runtime_checkable

from app.core.config import settings
from app.core.observability import redact_phi
from app.schemas.clinical_core import (
    AuditLogEntry,
    ClinicalDraft,
    Encounter,
    PatientContext,
    PhysicianSignOff,
)

logger = logging.getLogger(__name__)


@runtime_checkable
class ClinicalStoreAdapter(Protocol):
    def save_encounter(self, encounter: Encounter) -> Encounter: ...
    def get_encounter(self, encounter_id: str) -> Optional[Encounter]: ...
    def list_encounters(
        self,
        *,
        tenant_id: Optional[str] = None,
        patient_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> List[Encounter]: ...
    def get_patient_history(
        self, patient_id: str, *, tenant_id: Optional[str] = None, limit: int = 10
    ) -> List[Encounter]: ...
    def sign_off_encounter(
        self, encounter_id: str, sign_off: PhysicianSignOff
    ) -> Optional[Encounter]: ...
    def append_audit(self, entry: AuditLogEntry) -> AuditLogEntry: ...
    def list_audit_logs(
        self,
        *,
        patient_id: Optional[str] = None,
        encounter_id: Optional[str] = None,
        limit: int = 100,
    ) -> List[AuditLogEntry]: ...
    def health_status(self) -> Dict[str, Any]: ...


class InMemoryClinicalStore:
    """
    Deterministic local/test store used ONLY when APP_ENV in ('test', 'development')
    and DATABASE_URL is unset. Never used in production.
    """

    def __init__(self) -> None:
        self._lock = RLock()
        self._encounters: Dict[str, Encounter] = {}
        self._patient_profiles: Dict[str, PatientContext] = {}
        self._audit_log: List[AuditLogEntry] = []

    def save_encounter(self, encounter: Encounter) -> Encounter:
        now = datetime.now(timezone.utc).isoformat()
        created_at = encounter.created_at or now
        stored = encounter.model_copy(
            update={"created_at": created_at, "updated_at": now}
        )
        with self._lock:
            self._patient_profiles[stored.patient_id] = stored.patient_context.model_copy(
                deep=True
            )
            self._encounters[stored.encounter_id] = stored.model_copy(deep=True)
        return stored

    def get_encounter(self, encounter_id: str) -> Optional[Encounter]:
        with self._lock:
            found = self._encounters.get(encounter_id)
            return found.model_copy(deep=True) if found else None

    def list_encounters(
        self,
        *,
        tenant_id: Optional[str] = None,
        patient_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> List[Encounter]:
        with self._lock:
            items = list(self._encounters.values())
        if tenant_id:
            items = [e for e in items if e.tenant_id == tenant_id]
        if patient_id:
            items = [e for e in items if e.patient_id == patient_id]
        items.sort(key=lambda e: e.created_at or "", reverse=True)
        return [e.model_copy(deep=True) for e in items[offset : offset + limit]]

    def get_patient_history(
        self, patient_id: str, *, tenant_id: Optional[str] = None, limit: int = 10
    ) -> List[Encounter]:
        return self.list_encounters(
            tenant_id=tenant_id, patient_id=patient_id, limit=limit, offset=0
        )

    def sign_off_encounter(
        self, encounter_id: str, sign_off: PhysicianSignOff
    ) -> Optional[Encounter]:
        with self._lock:
            existing = self._encounters.get(encounter_id)
            if not existing:
                return None
            updated_draft: Optional[ClinicalDraft] = existing.clinical_draft
            if updated_draft is not None:
                is_draft = sign_off.status != "approved"
                updated_draft = updated_draft.model_copy(
                    update={
                        "is_draft": is_draft,
                        "physician_sign_off": sign_off.model_copy(deep=True),
                    }
                )
            new_status = (
                "signed"
                if sign_off.status == "approved"
                else "rejected"
                if sign_off.status == "rejected"
                else "pending_signoff"
            )
            updated = existing.model_copy(
                update={
                    "status": new_status,
                    "clinical_draft": updated_draft,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            self._encounters[encounter_id] = updated.model_copy(deep=True)
            return updated.model_copy(deep=True)

    def append_audit(self, entry: AuditLogEntry) -> AuditLogEntry:
        safe_entry = entry.model_copy(
            update={"metadata": redact_phi(entry.metadata or {})}
        )
        with self._lock:
            self._audit_log.append(safe_entry.model_copy(deep=True))
        return safe_entry

    def update_audit(self, _audit_id: str, _updates: Dict[str, Any]) -> None:
        raise PermissionError("clinical_audit_log is immutable and append-only")

    def delete_audit(self, _audit_id: str) -> None:
        raise PermissionError("clinical_audit_log is immutable and append-only")

    def list_audit_logs(
        self,
        *,
        patient_id: Optional[str] = None,
        encounter_id: Optional[str] = None,
        limit: int = 100,
    ) -> List[AuditLogEntry]:
        with self._lock:
            items = list(self._audit_log)
        if patient_id:
            items = [a for a in items if a.patient_id == patient_id]
        if encounter_id:
            items = [a for a in items if a.encounter_id == encounter_id]
        items.sort(key=lambda a: a.timestamp, reverse=True)
        return [a.model_copy(deep=True) for a in items[:limit]]

    def health_status(self) -> Dict[str, Any]:
        return {
            "mode": "in_memory",
            "ready": True,
        }


class PostgresClinicalStore:
    """
    Managed PostgreSQL + pgvector clinical store using psycopg v3.
    """

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn

    def _connect(self):
        import psycopg

        return psycopg.connect(self._dsn)

    def save_encounter(self, encounter: Encounter) -> Encounter:
        now = datetime.now(timezone.utc).isoformat()
        created_at = encounter.created_at or now
        stored = encounter.model_copy(
            update={"created_at": created_at, "updated_at": now}
        )
        ctx = stored.patient_context

        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO patient_profiles (
                        patient_id, tenant_id, display_name, age_years, sex_at_birth,
                        weight_kg, pregnancy_status, renal_impairment, hepatic_impairment,
                        updated_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (patient_id) DO UPDATE SET
                        display_name = EXCLUDED.display_name,
                        age_years = EXCLUDED.age_years,
                        sex_at_birth = EXCLUDED.sex_at_birth,
                        weight_kg = EXCLUDED.weight_kg,
                        pregnancy_status = EXCLUDED.pregnancy_status,
                        renal_impairment = EXCLUDED.renal_impairment,
                        hepatic_impairment = EXCLUDED.hepatic_impairment,
                        updated_at = NOW()
                    """,
                    (
                        ctx.patient_id,
                        stored.tenant_id,
                        ctx.display_name,
                        ctx.age_years,
                        ctx.sex_at_birth,
                        ctx.weight_kg,
                        ctx.pregnancy_status,
                        ctx.renal_impairment,
                        ctx.hepatic_impairment,
                    ),
                )

                cur.execute(
                    """
                    INSERT INTO encounters (
                        encounter_id, tenant_id, patient_id, channel, department_id,
                        specialist_doctor_id, language, status, patient_context,
                        audit_ref_id, updated_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, NOW())
                    ON CONFLICT (encounter_id) DO UPDATE SET
                        channel = EXCLUDED.channel,
                        department_id = EXCLUDED.department_id,
                        specialist_doctor_id = EXCLUDED.specialist_doctor_id,
                        language = EXCLUDED.language,
                        status = EXCLUDED.status,
                        patient_context = EXCLUDED.patient_context,
                        audit_ref_id = EXCLUDED.audit_ref_id,
                        updated_at = NOW()
                    """,
                    (
                        stored.encounter_id,
                        stored.tenant_id,
                        stored.patient_id,
                        stored.channel,
                        stored.department_id,
                        stored.specialist_doctor_id,
                        stored.language,
                        stored.status,
                        json.dumps(ctx.model_dump(mode="json", by_alias=True)),
                        stored.audit_ref_id,
                    ),
                )

                cur.execute(
                    "DELETE FROM encounter_turns WHERE encounter_id = %s",
                    (stored.encounter_id,),
                )
                for idx, turn in enumerate(stored.transcript):
                    media = turn.media_ref
                    cur.execute(
                        """
                        INSERT INTO encounter_turns (
                            id, encounter_id, turn_index, role, text, timestamp_label,
                            image_format, image_caption, media_object_key, media_sha256, media_mime_type
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            turn.id,
                            stored.encounter_id,
                            idx,
                            turn.role,
                            turn.text,
                            turn.timestamp,
                            turn.image_format,
                            turn.image_caption,
                            media.object_key if media else None,
                            media.sha256 if media else None,
                            media.mime_type if media else None,
                        ),
                    )

                if stored.clinical_draft is not None:
                    draft = stored.clinical_draft
                    cur.execute(
                        """
                        INSERT INTO clinical_drafts (
                            draft_id, encounter_id, schema_version, is_draft, triage_tier, payload
                        ) VALUES (%s, %s, %s, %s, %s, %s::jsonb)
                        ON CONFLICT (encounter_id) DO UPDATE SET
                            draft_id = EXCLUDED.draft_id,
                            is_draft = EXCLUDED.is_draft,
                            triage_tier = EXCLUDED.triage_tier,
                            payload = EXCLUDED.payload
                        """,
                        (
                            draft.draft_id,
                            stored.encounter_id,
                            draft.schema_version,
                            draft.is_draft,
                            draft.triage_tier,
                            json.dumps(draft.model_dump(mode="json", by_alias=True)),
                        ),
                    )
            conn.commit()
        return stored

    def _hydrate_encounter(self, cur, row) -> Encounter:
        (
            encounter_id,
            tenant_id,
            patient_id,
            channel,
            department_id,
            specialist_doctor_id,
            language,
            status_val,
            patient_ctx_json,
            audit_ref_id,
            created_at,
            updated_at,
        ) = row

        cur.execute(
            """
            SELECT id, role, text, timestamp_label, image_format, image_caption,
                   media_object_key, media_sha256, media_mime_type
            FROM encounter_turns
            WHERE encounter_id = %s
            ORDER BY turn_index ASC
            """,
            (encounter_id,),
        )
        turns = []
        for t_row in cur.fetchall():
            t_id, role, text, ts_label, img_fmt, img_cap, obj_key, sha, mime = t_row
            turn_dict: Dict[str, Any] = {
                "id": t_id,
                "role": role,
                "text": text,
                "timestamp": ts_label or "",
            }
            if img_fmt:
                turn_dict["imageFormat"] = img_fmt
            if img_cap:
                turn_dict["imageCaption"] = img_cap
            if obj_key and sha and mime:
                turn_dict["mediaRef"] = {
                    "objectKey": obj_key,
                    "sha256": sha,
                    "mimeType": mime,
                }
            turns.append(turn_dict)

        cur.execute(
            "SELECT payload FROM ocr_artifacts WHERE encounter_id = %s ORDER BY created_at ASC",
            (encounter_id,),
        )
        confirmed_ocr = []
        pending_ocr = []
        for (ocr_payload,) in cur.fetchall():
            item = ocr_payload if isinstance(ocr_payload, dict) else json.loads(ocr_payload)
            if item.get("verificationStatus") == "confirmed":
                confirmed_ocr.append(item)
            else:
                pending_ocr.append(item)

        cur.execute(
            "SELECT payload FROM clinical_drafts WHERE encounter_id = %s LIMIT 1",
            (encounter_id,),
        )
        draft_row = cur.fetchone()
        draft_payload = None
        if draft_row:
            draft_payload = (
                draft_row[0]
                if isinstance(draft_row[0], dict)
                else json.loads(draft_row[0])
            )

        ctx_dict = (
            patient_ctx_json
            if isinstance(patient_ctx_json, dict)
            else json.loads(patient_ctx_json)
        )

        return Encounter.model_validate(
            {
                "encounterId": encounter_id,
                "tenantId": tenant_id,
                "patientId": patient_id,
                "channel": channel,
                "departmentId": department_id,
                "specialistDoctorId": specialist_doctor_id,
                "language": language,
                "status": status_val,
                "patientContext": ctx_dict,
                "transcript": turns,
                "confirmedOcrArtifacts": confirmed_ocr,
                "pendingOcrArtifacts": pending_ocr,
                "clinicalDraft": draft_payload,
                "auditRefId": audit_ref_id,
                "createdAt": created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at),
                "updatedAt": updated_at.isoformat() if hasattr(updated_at, "isoformat") else str(updated_at),
            }
        )

    def get_encounter(self, encounter_id: str) -> Optional[Encounter]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT encounter_id, tenant_id, patient_id, channel, department_id,
                           specialist_doctor_id, language, status, patient_context,
                           audit_ref_id, created_at, updated_at
                    FROM encounters
                    WHERE encounter_id = %s
                    """,
                    (encounter_id,),
                )
                row = cur.fetchone()
                if not row:
                    return None
                return self._hydrate_encounter(cur, row)

    def list_encounters(
        self,
        *,
        tenant_id: Optional[str] = None,
        patient_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> List[Encounter]:
        clauses = []
        params: List[Any] = []
        if tenant_id:
            clauses.append("tenant_id = %s")
            params.append(tenant_id)
        if patient_id:
            clauses.append("patient_id = %s")
            params.append(patient_id)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.extend([limit, offset])

        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT encounter_id, tenant_id, patient_id, channel, department_id,
                           specialist_doctor_id, language, status, patient_context,
                           audit_ref_id, created_at, updated_at
                    FROM encounters
                    {where_sql}
                    ORDER BY created_at DESC
                    LIMIT %s OFFSET %s
                    """,
                    tuple(params),
                )
                rows = cur.fetchall()
                return [self._hydrate_encounter(cur, r) for r in rows]

    def get_patient_history(
        self, patient_id: str, *, tenant_id: Optional[str] = None, limit: int = 10
    ) -> List[Encounter]:
        return self.list_encounters(
            tenant_id=tenant_id, patient_id=patient_id, limit=limit, offset=0
        )

    def sign_off_encounter(
        self, encounter_id: str, sign_off: PhysicianSignOff
    ) -> Optional[Encounter]:
        existing = self.get_encounter(encounter_id)
        if not existing:
            return None
        new_status = (
            "signed"
            if sign_off.status == "approved"
            else "rejected"
            if sign_off.status == "rejected"
            else "pending_signoff"
        )
        updated_draft = existing.clinical_draft
        if updated_draft is not None:
            updated_draft = updated_draft.model_copy(
                update={
                    "is_draft": sign_off.status != "approved",
                    "physician_sign_off": sign_off,
                }
            )
        updated = existing.model_copy(
            update={"status": new_status, "clinical_draft": updated_draft}
        )
        saved = self.save_encounter(updated)
        if updated_draft is not None:
            with self._connect() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO physician_signoffs (
                            encounter_id, draft_id, status, doctor_id, doctor_name,
                            reg_no, qualification, signed_at, notes
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            encounter_id,
                            updated_draft.draft_id,
                            sign_off.status,
                            sign_off.doctor_id,
                            sign_off.doctor_name,
                            sign_off.reg_no,
                            sign_off.qualification,
                            sign_off.signed_at,
                            sign_off.notes,
                        ),
                    )
                conn.commit()
        return saved

    def append_audit(self, entry: AuditLogEntry) -> AuditLogEntry:
        safe_entry = entry.model_copy(
            update={"metadata": redact_phi(entry.metadata or {})}
        )
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO clinical_audit_log (
                        audit_id, timestamp, actor_id, actor_role, action,
                        resource_type, resource_id, patient_id, encounter_id,
                        trace_id, metadata
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                    """,
                    (
                        safe_entry.audit_id,
                        safe_entry.timestamp,
                        safe_entry.actor_id,
                        safe_entry.actor_role,
                        safe_entry.action,
                        safe_entry.resource_type,
                        safe_entry.resource_id,
                        safe_entry.patient_id,
                        safe_entry.encounter_id,
                        safe_entry.trace_id,
                        json.dumps(safe_entry.metadata),
                    ),
                )
            conn.commit()
        return safe_entry

    def list_audit_logs(
        self,
        *,
        patient_id: Optional[str] = None,
        encounter_id: Optional[str] = None,
        limit: int = 100,
    ) -> List[AuditLogEntry]:
        clauses = []
        params: List[Any] = []
        if patient_id:
            clauses.append("patient_id = %s")
            params.append(patient_id)
        if encounter_id:
            clauses.append("encounter_id = %s")
            params.append(encounter_id)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)

        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT audit_id, timestamp, actor_id, actor_role, action,
                           resource_type, resource_id, patient_id, encounter_id,
                           trace_id, metadata
                    FROM clinical_audit_log
                    {where_sql}
                    ORDER BY timestamp DESC
                    LIMIT %s
                    """,
                    tuple(params),
                )
                rows = cur.fetchall()
                return [
                    AuditLogEntry.model_validate(
                        {
                            "auditId": r[0],
                            "timestamp": r[1].isoformat() if hasattr(r[1], "isoformat") else str(r[1]),
                            "actorId": r[2],
                            "actorRole": r[3],
                            "action": r[4],
                            "resourceType": r[5],
                            "resourceId": r[6],
                            "patientId": r[7],
                            "encounterId": r[8],
                            "traceId": r[9],
                            "metadata": r[10] if isinstance(r[10], dict) else json.loads(r[10] or "{}"),
                        }
                    )
                    for r in rows
                ]

    def health_status(self) -> Dict[str, Any]:
        try:
            with self._connect() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.fetchone()
            return {"mode": "postgres", "ready": True}
        except Exception as exc:
            logger.warning("Postgres health check failed: %s", exc)
            return {"mode": "postgres", "ready": False}


_store_singleton: Optional[ClinicalStoreAdapter] = None
_store_lock = RLock()


def get_clinical_store() -> ClinicalStoreAdapter:
    global _store_singleton
    with _store_lock:
        if _store_singleton is not None:
            return _store_singleton

        dsn = (getattr(settings, "DATABASE_URL", "") or "").strip()
        env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()

        if dsn:
            _store_singleton = PostgresClinicalStore(dsn)
            return _store_singleton

        if env in ("test", "development"):
            _store_singleton = InMemoryClinicalStore()
            return _store_singleton

        raise RuntimeError(
            "DATABASE_URL must be configured when APP_ENV=production; InMemoryClinicalStore is disabled."
        )


def reset_clinical_store_for_tests() -> InMemoryClinicalStore:
    global _store_singleton
    with _store_lock:
        _store_singleton = InMemoryClinicalStore()
        return _store_singleton
