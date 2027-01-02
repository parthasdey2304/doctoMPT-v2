from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, Union
from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel


class CanonicalModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


RoleType = Literal["patient", "doctor", "admin"]
ActorRoleType = Literal["patient", "doctor", "admin", "system"]
ChannelType = Literal["live_doctor", "hospital", "old_doctor"]
LanguageType = Literal["auto", "en", "hinglish", "benglish"]
TriageTierType = Literal[
    "self_care",
    "schedule_gp_48h",
    "urgent_clinic_today",
    "emergency_112_er",
]


class MediaRef(CanonicalModel):
    object_key: str = Field(..., min_length=1)
    sha256: str = Field(..., min_length=1)
    mime_type: str = Field(..., min_length=1)
    size_bytes: Optional[int] = Field(default=None, ge=0)


class PatientContext(CanonicalModel):
    patient_id: str = Field(..., min_length=1)
    display_name: Optional[str] = None
    age_years: Optional[float] = Field(default=None, ge=0, le=130)
    sex_at_birth: Literal["male", "female", "other", "unknown"] = "unknown"
    weight_kg: Optional[float] = Field(default=None, gt=0, le=500)
    pregnancy_status: Literal["pregnant", "lactating", "not_pregnant", "unknown"] = "unknown"
    allergies: List[str] = Field(default_factory=list)
    chronic_conditions: List[str] = Field(default_factory=list)
    active_medications: List[str] = Field(default_factory=list)
    renal_impairment: Optional[bool] = None
    hepatic_impairment: Optional[bool] = None


class Citation(CanonicalModel):
    source_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    authority: str = Field(..., min_length=1)
    effective_date: Optional[str] = None
    section: Optional[str] = None
    snippet: str = Field(..., min_length=1)
    url: Optional[str] = None


SafetySeverityType = Literal["critical", "high", "moderate", "info"]
SafetyCategoryType = Literal[
    "red_flag",
    "drug_interaction",
    "contraindication",
    "allergy_cross_reaction",
    "duplicate_ingredient",
    "pediatric_dosing",
    "pregnancy_lactation",
    "renal_hepatic",
    "unverified_ocr",
    "ungrounded_claim",
]


class SafetyAlert(CanonicalModel):
    id: str = Field(..., min_length=1)
    severity: SafetySeverityType
    category: SafetyCategoryType
    message: str = Field(..., min_length=1)
    blocking: bool
    rule_id: str = Field(..., min_length=1)
    medications_affected: List[str] = Field(default_factory=list)
    citations: List[Citation] = Field(default_factory=list)


class OcrExtractedField(CanonicalModel):
    value: Any = None
    confidence: float = Field(..., ge=0.0, le=1.0)
    page_number: int = Field(default=1, ge=1)
    bbox: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)
    matched_salt_id: Optional[str] = None
    match_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class OcrExtractedMedication(CanonicalModel):
    name: str = Field(..., min_length=1)
    generic_name: Optional[str] = None
    dosage: Optional[str] = None
    form: Optional[str] = None
    frequency: Optional[str] = None
    timing: Optional[str] = None
    duration: Optional[str] = None
    instructions: Optional[str] = None
    matched_salt_id: Optional[str] = None
    match_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)


class OcrLabTestItem(CanonicalModel):
    test_name: str = Field(..., min_length=1)
    category: Optional[str] = None
    observed_value: str
    unit: Optional[str] = None
    reference_range: Optional[str] = None
    status: Literal["normal", "high", "low", "critical", "abnormal", "borderline"]
    clinical_significance: Optional[str] = None


class PrescriptionOcrResult(CanonicalModel):
    kind: Literal["prescription"] = "prescription"
    artifact_id: str = Field(..., min_length=1)
    object_key: str = Field(..., min_length=1)
    sha256: str = Field(..., min_length=1)
    mime_type: str = Field(..., min_length=1)
    page_count: int = Field(default=1, ge=1)
    verification_status: Literal["pending_verification", "confirmed", "rejected"] = (
        "pending_verification"
    )
    confirmed_by_user_id: Optional[str] = None
    confirmed_at: Optional[str] = None
    overall_confidence: float = Field(..., ge=0.0, le=1.0)
    fields: Dict[str, OcrExtractedField] = Field(default_factory=dict)
    medications: List[OcrExtractedMedication] = Field(default_factory=list)


class LabReportOcrResult(CanonicalModel):
    kind: Literal["lab_report"] = "lab_report"
    artifact_id: str = Field(..., min_length=1)
    object_key: str = Field(..., min_length=1)
    sha256: str = Field(..., min_length=1)
    mime_type: str = Field(..., min_length=1)
    page_count: int = Field(default=1, ge=1)
    verification_status: Literal["pending_verification", "confirmed", "rejected"] = (
        "pending_verification"
    )
    confirmed_by_user_id: Optional[str] = None
    confirmed_at: Optional[str] = None
    overall_confidence: float = Field(..., ge=0.0, le=1.0)
    fields: Dict[str, OcrExtractedField] = Field(default_factory=dict)
    tests: List[OcrLabTestItem] = Field(default_factory=list)
    critical_alerts: List[str] = Field(default_factory=list)


OcrResult = Union[PrescriptionOcrResult, LabReportOcrResult]


class PhysicianSignOff(CanonicalModel):
    status: Literal["pending_review", "approved", "rejected"] = "pending_review"
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    reg_no: Optional[str] = None
    qualification: Optional[str] = None
    signed_at: Optional[str] = None
    notes: Optional[str] = None


class ActiveSaltComponent(CanonicalModel):
    salt_name: str = Field(..., min_length=1)
    strength_mg: Optional[float] = Field(default=None, ge=0.0)


class DraftMedication(CanonicalModel):
    brand_name: str = Field(..., min_length=1)
    generic_salt: str = ""
    active_salts: List[ActiveSaltComponent] = Field(default_factory=list)
    dosage: str = ""
    frequency: str = ""
    timing: str = ""
    duration: str = ""
    reason: str = ""
    instructions: str = ""
    verified_in_drug_master: bool = False
    citations: List[Citation] = Field(default_factory=list)


class PatientSummary(CanonicalModel):
    patient_id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    age_label: str = "Unknown"


class ClinicalDraft(CanonicalModel):
    draft_id: str = Field(..., min_length=1)
    encounter_id: str = Field(..., min_length=1)
    schema_version: Literal["2.0.0"] = "2.0.0"
    is_draft: bool = True
    triage_tier: TriageTierType
    patient_summary: PatientSummary
    chief_complaint: str = Field(..., min_length=1)
    clinical_impression: str = Field(..., min_length=1)
    differential_considerations: List[str] = Field(default_factory=list)
    medications: List[DraftMedication] = Field(default_factory=list)
    recommended_tests: List[str] = Field(default_factory=list)
    advice: List[str] = Field(default_factory=list)
    follow_up: str = ""
    safety_alerts: List[SafetyAlert] = Field(default_factory=list)
    citations: List[Citation] = Field(default_factory=list)
    physician_sign_off: PhysicianSignOff = Field(default_factory=PhysicianSignOff)
    generated_at: str = Field(..., min_length=1)
    model_version: str = Field(..., min_length=1)
    prompt_version: str = Field(..., min_length=1)

    @model_validator(mode="after")
    def enforce_draft_flag_invariant(self) -> "ClinicalDraft":
        if self.physician_sign_off.status != "approved" and not self.is_draft:
            raise ValueError(
                "isDraft must remain true until physicianSignOff.status is approved"
            )
        return self


class EncounterTranscriptItem(CanonicalModel):
    id: str = Field(..., min_length=1)
    role: Literal["patient", "doctor"]
    text: str
    timestamp: str = ""
    image_format: Optional[Literal["webp", "jpeg", "png"]] = None
    image_caption: Optional[str] = None
    media_ref: Optional[MediaRef] = None


EncounterStatusType = Literal[
    "intake",
    "active",
    "red_flag_escalated",
    "draft_ready",
    "pending_signoff",
    "signed",
    "rejected",
]


class Encounter(CanonicalModel):
    encounter_id: str = Field(..., min_length=1)
    tenant_id: str = Field(default="default", min_length=1)
    patient_id: str = Field(..., min_length=1)
    channel: ChannelType = "live_doctor"
    department_id: Optional[str] = None
    specialist_doctor_id: Optional[str] = None
    language: LanguageType = "auto"
    status: EncounterStatusType = "intake"
    patient_context: PatientContext
    transcript: List[EncounterTranscriptItem] = Field(default_factory=list)
    confirmed_ocr_artifacts: List[OcrResult] = Field(default_factory=list)
    pending_ocr_artifacts: List[OcrResult] = Field(default_factory=list)
    clinical_draft: Optional[ClinicalDraft] = None
    audit_ref_id: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

    @model_validator(mode="after")
    def validate_confirmed_ocr(self) -> "Encounter":
        for artifact in self.confirmed_ocr_artifacts:
            if artifact.verification_status != "confirmed":
                raise ValueError(
                    "confirmedOcrArtifacts may only contain artifacts with verificationStatus='confirmed'"
                )
        return self


AuditActionType = Literal[
    "encounter_read",
    "encounter_write",
    "ocr_upload",
    "ocr_confirm",
    "draft_generate",
    "pdf_export",
    "physician_signoff",
    "red_flag_triggered",
    "audit_read",
]


class AuditLogEntry(CanonicalModel):
    audit_id: str = Field(..., min_length=1)
    timestamp: str = Field(..., min_length=1)
    actor_id: str = Field(..., min_length=1)
    actor_role: ActorRoleType
    action: AuditActionType
    resource_type: str = Field(..., min_length=1)
    resource_id: str = Field(..., min_length=1)
    patient_id: Optional[str] = None
    encounter_id: Optional[str] = None
    trace_id: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class EncounterCreateRequest(CanonicalModel):
    encounter_id: Optional[str] = None
    tenant_id: Optional[str] = None
    patient_id: str = Field(..., min_length=1)
    channel: ChannelType = "live_doctor"
    department_id: Optional[str] = None
    specialist_doctor_id: Optional[str] = None
    language: LanguageType = "auto"
    status: EncounterStatusType = "intake"
    patient_context: Optional[PatientContext] = None
    transcript: List[EncounterTranscriptItem] = Field(default_factory=list)
    clinical_draft: Optional[ClinicalDraft] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class SignOffRequest(CanonicalModel):
    status: Literal["approved", "rejected"]
    notes: Optional[str] = None
