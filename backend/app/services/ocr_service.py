from __future__ import annotations

import base64
import difflib
import io
import json
import logging
import re
import uuid
from datetime import datetime, timezone
from threading import RLock
from typing import Any, Callable, Dict, List, Optional, Tuple

from PIL import Image, ImageOps
from pypdf import PdfReader

from app.core.config import settings
from app.schemas.clinical_core import (
    Encounter,
    LabReportOcrResult,
    OcrExtractedField,
    OcrExtractedMedication,
    OcrLabTestItem,
    OcrResult,
    PrescriptionOcrResult,
)
from app.services.neo4j_service import LocalDrugMasterGraph, get_knowledge_graph
from app.storage import get_clinical_store, get_media_storage

logger = logging.getLogger(__name__)

MAX_OCR_FILE_BYTES = 20 * 1024 * 1024  # 20 MB

ALLOWED_OCR_MIME_TYPES = frozenset(
    {
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif",
        "image/tiff",
        "image/bmp",
    }
)


class OcrValidationError(ValueError):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


class OcrUnavailableError(RuntimeError):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.status_code = 503


def verify_magic_bytes(data: bytes, mime_type: str) -> bool:
    if not data or len(data) < 4:
        return False
    m = mime_type.lower().strip()
    if m == "application/pdf":
        return data[:5] == b"%PDF-"
    if m == "image/jpeg":
        return data[:3] == b"\xff\xd8\xff"
    if m == "image/png":
        return data[:8] == b"\x89PNG\r\n\x1a\n"
    if m == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if m == "image/bmp":
        return data[:2] == b"BM"
    if m == "image/tiff":
        return data[:4] in (b"II*\x00", b"MM\x00*")
    if m in ("image/heic", "image/heif"):
        if len(data) >= 12 and data[4:8] == b"ftyp":
            brand = data[8:12].lower()
            return brand in (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1")
        return False
    return False


def preprocess_image_bytes(data: bytes) -> bytes:
    """
    Applies EXIF orientation correction and autocontrast normalization using Pillow.
    Returns normalized PNG bytes.
    """
    with Image.open(io.BytesIO(data)) as img:
        oriented = ImageOps.exif_transpose(img)
        rgb = oriented.convert("RGB")
        enhanced = ImageOps.autocontrast(rgb, cutoff=1)
        if max(enhanced.size) > 2200:
            enhanced.thumbnail((2200, 2200), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        enhanced.save(out, format="PNG")
        return out.getvalue()


def extract_pdf_pages(data: bytes) -> Tuple[int, List[str], List[bytes]]:
    """
    Splits a multi-page PDF via `pypdf` into per-page text and any embedded images.
    """
    reader = PdfReader(io.BytesIO(data))
    page_count = max(len(reader.pages), 1)
    page_texts: List[str] = []
    embedded_images: List[bytes] = []
    for idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        page_texts.append(f"[Page {idx}]\n{txt}")
        try:
            for img_file in getattr(page, "images", []):
                if getattr(img_file, "data", None):
                    embedded_images.append(img_file.data)
        except Exception:
            pass
    return page_count, page_texts, embedded_images


def fuzzy_match_drug_master(med_name: str) -> Tuple[Optional[str], float, Optional[str]]:
    """
    Fuzzy-matches an OCR-deciphered medication name against `indian_drug_master.json`.
    Returns `(matched_salt_id, match_score, matched_brand_or_salt_name)`.
    """
    cleaned = re.sub(r"[^a-z0-9\s]+", " ", (med_name or "").lower()).strip()
    if not cleaned:
        return None, 0.0, None

    kg = get_knowledge_graph()
    local_dm = kg if isinstance(kg, LocalDrugMasterGraph) else LocalDrugMasterGraph()

    best_score = 0.0
    best_salt_id: Optional[str] = None
    best_label: Optional[str] = None

    for brand in local_dm.brands:
        bname = brand["brand_name"].lower()
        b_short = re.sub(r"\b(tablet|capsule|syrup|inhaler|powder|suspension|dt)\b", "", bname).strip()
        ratio = max(
            difflib.SequenceMatcher(None, cleaned, bname).ratio(),
            difflib.SequenceMatcher(None, cleaned, b_short).ratio(),
        )
        if b_short and b_short in cleaned:
            ratio = max(ratio, 0.92)
        if ratio > best_score and brand.get("active_salts"):
            best_score = ratio
            best_salt_id = brand["active_salts"][0]["salt_id"]
            best_label = brand["brand_name"]

    for sid, salt in local_dm.salts_by_id.items():
        sname = salt["salt_name"].lower()
        ratio = difflib.SequenceMatcher(None, cleaned, sname).ratio()
        if sname in cleaned:
            ratio = max(ratio, 0.94)
        if ratio > best_score:
            best_score = ratio
            best_salt_id = sid
            best_label = salt["salt_name"]

    if best_score < 0.45:
        return None, round(best_score, 4), None
    return best_salt_id, round(min(best_score, 1.0), 4), best_label


OcrExtractorFn = Callable[[Dict[str, Any]], Dict[str, Any]]
_ocr_extractor_lock = RLock()
_test_ocr_extractor: Optional[OcrExtractorFn] = None


def set_ocr_extractor_for_tests(fn: Optional[OcrExtractorFn]) -> None:
    global _test_ocr_extractor
    with _ocr_extractor_lock:
        _test_ocr_extractor = fn


def _default_gemini_vision_extractor(ctx: Dict[str, Any]) -> Dict[str, Any]:
    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if not api_key:
        raise OcrUnavailableError(
            "OCR extraction service unavailable: GEMINI_API_KEY is not configured."
        )

    from langchain_core.messages import HumanMessage
    from langchain_google_genai import ChatGoogleGenerativeAI

    kind = ctx["kind"]
    page_texts = "\n\n".join(ctx.get("page_texts", []))
    images: List[bytes] = ctx.get("processed_images", [])

    if kind == "prescription":
        instruction = (
            "Extract structured Indian prescription JSON with keys: "
            "overallConfidence (0-1), doctorName, diagnosis, medications "
            "(array of {name, genericName, dosage, form, frequency, timing, duration, instructions, confidence}). "
            "Output valid JSON only."
        )
    else:
        instruction = (
            "Extract structured laboratory report JSON with keys: "
            "overallConfidence (0-1), laboratoryName, overallImpression, "
            "tests (array of {testName, category, observedValue, unit, referenceRange, status, clinicalSignificance}), "
            "criticalAlerts (array of strings). Output valid JSON only."
        )

    content_parts: List[Dict[str, Any]] = [
        {"type": "text", "text": f"{instruction}\n\nExtracted PDF text (if any):\n{page_texts}"}
    ]
    for img_bytes in images[:4]:
        b64 = base64.b64encode(img_bytes).decode("ascii")
        content_parts.append(
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}}
        )

    llm = ChatGoogleGenerativeAI(
        model=settings.GEMINI_MODEL,
        google_api_key=api_key,
        temperature=0.0,
    )
    resp = llm.invoke([HumanMessage(content=content_parts)])
    raw = str(resp.content).strip()
    if raw.startswith("```json"):
        raw = raw[7:]
    if raw.startswith("```"):
        raw = raw[3:]
    if raw.endswith("```"):
        raw = raw[:-3]
    return json.loads(raw.strip())


class VerifiedOcrService:
    """
    Verified OCR Backend:
      1. Strict MIME whitelist + 20MB limit + magic-byte verification
      2. Multi-page PDF splitting (`pypdf`) + Pillow contrast/orientation preprocessing
      3. Stores binary media via `MediaStorageAdapter` (`objectKey`, `sha256`)
      4. Extracts structured OcrResult (Gemini Vision when configured, else explicit 503 — zero fake fallbacks)
      5. Fuzzy-matches medications against `indian_drug_master.json`
      6. Enforces `verification_status='pending_verification'` until explicit human confirmation
    """

    def process_upload(
        self,
        *,
        data: bytes,
        mime_type: str,
        kind: str,
        patient_id: str,
        encounter_id: str,
        file_name: str = "document",
        extractor: Optional[OcrExtractorFn] = None,
    ) -> OcrResult:
        if kind not in ("prescription", "lab_report"):
            raise OcrValidationError("kind must be 'prescription' or 'lab_report'", 400)

        norm_mime = (mime_type or "").lower().strip()
        if norm_mime not in ALLOWED_OCR_MIME_TYPES:
            raise OcrValidationError(
                f"Unsupported MIME type '{mime_type}'. Allowed: {', '.join(sorted(ALLOWED_OCR_MIME_TYPES))}",
                400,
            )

        if not data:
            raise OcrValidationError("Uploaded file is empty", 400)
        if len(data) > MAX_OCR_FILE_BYTES:
            raise OcrValidationError("Uploaded file exceeds 20 MB limit", 400)

        if not verify_magic_bytes(data, norm_mime):
            raise OcrValidationError(
                f"File magic bytes do not match declared MIME type '{norm_mime}'",
                400,
            )

        page_count = 1
        page_texts: List[str] = []
        processed_images: List[bytes] = []

        if norm_mime == "application/pdf":
            page_count, page_texts, embedded_imgs = extract_pdf_pages(data)
            for raw_img in embedded_imgs[:4]:
                try:
                    processed_images.append(preprocess_image_bytes(raw_img))
                except Exception:
                    pass
        else:
            try:
                processed_images.append(preprocess_image_bytes(data))
            except Exception as exc:
                raise OcrValidationError(f"Invalid or unreadable image payload: {exc}", 400) from exc

        # Persist raw artifact in object storage
        media = get_media_storage()
        media_ref = media.put_bytes(
            data,
            norm_mime,
            prefix=f"ocr/{patient_id}/{encounter_id}",
        )

        # Invoke configured extractor or test seam (never fake fallbacks)
        active_extractor = extractor
        if active_extractor is None:
            with _ocr_extractor_lock:
                active_extractor = _test_ocr_extractor
        if active_extractor is None:
            active_extractor = _default_gemini_vision_extractor

        extracted = active_extractor(
            {
                "kind": kind,
                "file_name": file_name,
                "mime_type": norm_mime,
                "page_count": page_count,
                "page_texts": page_texts,
                "processed_images": processed_images,
            }
        )

        artifact_id = f"ocr_{uuid.uuid4().hex[:16]}"
        overall_conf = float(extracted.get("overallConfidence", 0.8))
        overall_conf = max(0.0, min(overall_conf, 1.0))

        fields: Dict[str, OcrExtractedField] = {}
        if kind == "prescription":
            meds_out: List[OcrExtractedMedication] = []
            for idx, m in enumerate(extracted.get("medications", [])):
                m_name = str(m.get("name") or "").strip()
                if not m_name:
                    continue
                salt_id, match_score, matched_label = fuzzy_match_drug_master(m_name)
                med_conf = float(m.get("confidence", overall_conf))
                med_obj = OcrExtractedMedication(
                    name=m_name,
                    generic_name=m.get("genericName") or matched_label,
                    dosage=m.get("dosage"),
                    form=m.get("form"),
                    frequency=m.get("frequency"),
                    timing=m.get("timing"),
                    duration=m.get("duration"),
                    instructions=m.get("instructions"),
                    matched_salt_id=salt_id,
                    match_score=match_score,
                    confidence=max(0.0, min(med_conf, 1.0)),
                )
                meds_out.append(med_obj)
                fields[f"medication_{idx}"] = OcrExtractedField(
                    value=m_name,
                    confidence=med_obj.confidence,
                    page_number=int(m.get("pageNumber", 1)),
                    matched_salt_id=salt_id,
                    match_score=match_score,
                )

            if extracted.get("diagnosis"):
                fields["diagnosis"] = OcrExtractedField(
                    value=extracted["diagnosis"],
                    confidence=overall_conf,
                    page_number=1,
                )

            ocr_result: OcrResult = PrescriptionOcrResult(
                artifact_id=artifact_id,
                object_key=media_ref.object_key,
                sha256=media_ref.sha256,
                mime_type=norm_mime,
                page_count=page_count,
                verification_status="pending_verification",
                overall_confidence=overall_conf,
                fields=fields,
                medications=meds_out,
            )
        else:
            tests_out: List[OcrLabTestItem] = []
            for idx, t in enumerate(extracted.get("tests", [])):
                t_name = str(t.get("testName") or "").strip()
                if not t_name:
                    continue
                t_status = str(t.get("status") or "normal").lower()
                if t_status not in ("normal", "high", "low", "critical", "abnormal", "borderline"):
                    t_status = "abnormal"
                item = OcrLabTestItem(
                    test_name=t_name,
                    category=t.get("category"),
                    observed_value=str(t.get("observedValue") or ""),
                    unit=t.get("unit"),
                    reference_range=t.get("referenceRange"),
                    status=t_status,  # type: ignore[arg-type]
                    clinical_significance=t.get("clinicalSignificance"),
                )
                tests_out.append(item)
                fields[f"test_{idx}"] = OcrExtractedField(
                    value=f"{item.test_name}: {item.observed_value} {item.unit or ''}".strip(),
                    confidence=float(t.get("confidence", overall_conf)),
                    page_number=int(t.get("pageNumber", 1)),
                )

            ocr_result = LabReportOcrResult(
                artifact_id=artifact_id,
                object_key=media_ref.object_key,
                sha256=media_ref.sha256,
                mime_type=norm_mime,
                page_count=page_count,
                verification_status="pending_verification",
                overall_confidence=overall_conf,
                fields=fields,
                tests=tests_out,
                critical_alerts=[str(a) for a in extracted.get("criticalAlerts", [])],
            )

        # Attach strictly to pending_ocr_artifacts on the Encounter (never confirmed)
        store = get_clinical_store()
        enc = store.get_encounter(encounter_id)
        if enc is not None:
            pending = [a for a in enc.pending_ocr_artifacts if a.artifact_id != ocr_result.artifact_id]
            pending.append(ocr_result)
            store.save_encounter(enc.model_copy(update={"pending_ocr_artifacts": pending}))

        return ocr_result

    def confirm_ocr_artifact(
        self,
        *,
        encounter_id: str,
        artifact_id: str,
        decision: str,
        confirmed_by_user_id: str,
        edited_medications: Optional[List[Dict[str, Any]]] = None,
        edited_tests: Optional[List[Dict[str, Any]]] = None,
    ) -> Tuple[Encounter, OcrResult]:
        if decision not in ("confirmed", "rejected"):
            raise OcrValidationError("decision must be 'confirmed' or 'rejected'", 400)

        store = get_clinical_store()
        enc = store.get_encounter(encounter_id)
        if enc is None:
            raise OcrValidationError(f"Encounter '{encounter_id}' not found", 404)

        target: Optional[OcrResult] = None
        remaining_pending: List[OcrResult] = []
        for art in enc.pending_ocr_artifacts:
            if art.artifact_id == artifact_id:
                target = art
            else:
                remaining_pending.append(art)

        if target is None:
            raise OcrValidationError(
                f"Pending OCR artifact '{artifact_id}' not found on encounter '{encounter_id}'",
                404,
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        updates: Dict[str, Any] = {
            "verification_status": decision,
            "confirmed_by_user_id": confirmed_by_user_id,
            "confirmed_at": now_iso,
        }
        if target.kind == "prescription" and edited_medications is not None:
            updated_meds = []
            for m in edited_medications:
                salt_id, match_score, _ = fuzzy_match_drug_master(str(m.get("name", "")))
                updated_meds.append(
                    OcrExtractedMedication.model_validate(
                        {**m, "matchedSaltId": m.get("matchedSaltId") or salt_id, "matchScore": m.get("matchScore") or match_score}
                    )
                )
            updates["medications"] = updated_meds
        elif target.kind == "lab_report" and edited_tests is not None:
            updates["tests"] = [OcrLabTestItem.model_validate(t) for t in edited_tests]

        finalized = target.model_copy(update=updates)

        confirmed_list = list(enc.confirmed_ocr_artifacts)
        if decision == "confirmed":
            confirmed_list.append(finalized)

        saved = store.save_encounter(
            enc.model_copy(
                update={
                    "pending_ocr_artifacts": remaining_pending,
                    "confirmed_ocr_artifacts": confirmed_list,
                }
            )
        )
        return saved, finalized


_ocr_singleton = VerifiedOcrService()


def get_ocr_service() -> VerifiedOcrService:
    return _ocr_singleton
