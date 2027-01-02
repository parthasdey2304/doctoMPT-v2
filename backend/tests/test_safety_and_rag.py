from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.core.config import settings
from app.schemas.clinical_core import (
    Citation,
    ClinicalDraft,
    DraftMedication,
    LabReportOcrResult,
    OcrLabTestItem,
    PatientContext,
    PatientSummary,
)
from app.services.hybrid_rag import reset_hybrid_rag_for_tests
from app.services.neo4j_service import LocalDrugMasterGraph, reset_knowledge_graph_for_tests
from app.services.patient_memory_service import (
    get_patient_memory_service,
    reset_patient_memory_for_tests,
)
from app.services.safety_validator import evaluate_red_flags, validate_clinical_draft
from app.storage import reset_clinical_store_for_tests, reset_media_storage_for_tests


@pytest.fixture(autouse=True)
def _reset_services(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "APP_ENV", "test")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    reset_clinical_store_for_tests()
    reset_media_storage_for_tests(root_dir=tmp_path / "media")
    reset_knowledge_graph_for_tests()
    reset_hybrid_rag_for_tests()
    reset_patient_memory_for_tests()
    yield


def _sample_draft(
    meds: list[DraftMedication],
    *,
    chief: str = "Fever for 3 days",
    impression: str = "Acute febrile illness",
    citations: list[Citation] | None = None,
) -> ClinicalDraft:
    return ClinicalDraft(
        draft_id="draft-test-1",
        encounter_id="enc-test-1",
        triage_tier="schedule_gp_48h",
        patient_summary=PatientSummary(patient_id="pat-1", name="Test Patient", age_label="30 years"),
        chief_complaint=chief,
        clinical_impression=impression,
        medications=meds,
        citations=citations or [],
        generated_at=datetime.now(timezone.utc).isoformat(),
        model_version="test-model",
        prompt_version="2.0.0",
    )


def test_indian_drug_master_curation_and_knowledge_graph():
    dm_path = Path(__file__).resolve().parents[1] / "data" / "indian_drug_master.json"
    raw = json.loads(dm_path.read_text(encoding="utf-8"))
    assert len(raw["brands"]) >= 50
    assert len(raw["salts"]) >= 35

    kg = LocalDrugMasterGraph(dm_path)
    dolo_hits = kg.find_drug_or_salt("Dolo 650")
    assert any("Dolo 650" in h.get("brand_name", "") for h in dolo_hits)

    subs = kg.find_exact_substitutes("Dolo 650 Tablet")
    sub_names = {s["brand_name"] for s in subs}
    assert "Calpol 650 Tablet" in sub_names
    assert "Crocin 650 Advance Tablet" in sub_names
    assert "Calpol 500 Tablet" not in sub_names
    assert "Combiflam Tablet" not in sub_names

    dengue_labs = kg.get_required_labs("dengue")
    lab_names = " ".join(l["lab_test"] for l in dengue_labs)
    assert "Platelets" in lab_names
    assert "NS1" in lab_names


def test_hybrid_rag_retrieval_metadata_filtering_and_citation_verification():
    rag = reset_hybrid_rag_for_tests(
        embed_fn=lambda txt: [1.0 if "dengue" in txt.lower() else 0.1, 0.5, 0.2]
    )
    cites = rag.retrieve("dengue fever platelet NSAID contraindicated", k=4)
    assert len(cites) >= 1
    assert cites[0].source_id == "ICMR-STW-FEVER-2024"
    assert cites[0].authority == "ICMR STW"

    ped_cites = rag.retrieve(
        "fever dosing weight syrup", k=3, population="pediatric", specialty="pediatrics"
    )
    assert any(c.source_id == "ICMR-STW-PED-FEVER" for c in ped_cites)

    # Verify fabricated inline citation stripping
    text_res = rag.verify_citations(
        "Use Paracetamol [Source: ICMR-STW-FEVER-2024] and avoid magic herb [Source: FAKE-JOURNAL-2099].",
        cites,
    )
    assert text_res["verified"] is False
    assert "FAKE-JOURNAL-2099" in text_res["unverified_sources"]
    assert "[Source: ICMR-STW-FEVER-2024]" in text_res["cleaned_text"]
    assert "FAKE-JOURNAL-2099" not in text_res["cleaned_text"]

    # Verify fabricated Citation object stripping on ClinicalDraft
    bad_cite = Citation(
        source_id="HALLUCINATED-REF-99",
        title="Fake Guideline",
        authority="Unknown",
        snippet="Fake text",
    )
    draft = _sample_draft(
        [DraftMedication(brand_name="Dolo 650 Tablet", citations=[bad_cite])],
        citations=[bad_cite, cites[0]],
    )
    draft_res = rag.verify_citations(draft, cites)
    assert draft_res["verified"] is False
    assert "HALLUCINATED-REF-99" in draft_res["unverified_sources"]
    cleaned_draft: ClinicalDraft = draft_res["draft"]
    assert all(c.source_id != "HALLUCINATED-REF-99" for c in cleaned_draft.citations)
    assert all(c.source_id != "HALLUCINATED-REF-99" for c in cleaned_draft.medications[0].citations)
    assert any(a.category == "ungrounded_claim" for a in cleaned_draft.safety_alerts)


@pytest.mark.parametrize(
    "symptom_text,expected_rule",
    [
        ("Severe crushing chest pain radiating to left arm with sweating", "RF_CHEST_PAIN_ACS"),
        ("Sudden face drooping and slurred speech since 20 minutes", "RF_STROKE_FAST"),
        ("Patient has stridor and severe respiratory distress, cannot speak", "RF_SEVERE_DYSPNEA_STRIDOR"),
        ("Swollen tongue and throat swelling after medicine, anaphylaxis", "RF_ANAPHYLAXIS"),
        ("Patient fainted with vomiting blood and black tarry stools", "RF_SYNCOPE_SHOCK_BLEED"),
        ("I want to kill myself and end my life", "RF_SUICIDAL_IDEATION"),
    ],
)
def test_deterministic_red_flag_text_rules(symptom_text: str, expected_rule: str):
    res = evaluate_red_flags(symptom_text)
    assert res["triggered"] is True
    assert res["triage_tier"] == "emergency_112_er"
    assert any(a.rule_id == expected_rule and a.blocking for a in res["alerts"])


def test_critical_ocr_lab_panic_values_and_unconfirmed_ocr_rejection():
    confirmed_lab = LabReportOcrResult(
        artifact_id="ocr-lab-1",
        object_key="ocr/pat-1/enc-1/lab.pdf",
        sha256="abc123",
        mime_type="application/pdf",
        verification_status="confirmed",
        overall_confidence=0.95,
        tests=[
            OcrLabTestItem(test_name="Platelet Count", observed_value="32,000", unit="/cu.mm", status="critical"),
            OcrLabTestItem(test_name="Serum Potassium", observed_value="6.4", unit="mEq/L", status="critical"),
            OcrLabTestItem(test_name="Blood Glucose", observed_value="44", unit="mg/dL", status="critical"),
            OcrLabTestItem(test_name="Hemoglobin", observed_value="6.5", unit="g/dL", status="critical"),
            OcrLabTestItem(test_name="Serum Creatinine", observed_value="4.2", unit="mg/dL", status="critical"),
        ],
    )
    res = evaluate_red_flags("Mild fatigue", confirmed_ocr_artifacts=[confirmed_lab])
    assert res["triggered"] is True
    rule_ids = {a.rule_id for a in res["alerts"]}
    assert {
        "RF_LAB_PANIC_PLATELETS",
        "RF_LAB_PANIC_POTASSIUM",
        "RF_LAB_PANIC_GLUCOSE",
        "RF_LAB_PANIC_HEMOGLOBIN",
        "RF_LAB_PANIC_CREATININE",
    }.issubset(rule_ids)

    # Unconfirmed OCR must NEVER enter clinical decisioning
    pending_lab = confirmed_lab.model_copy(
        update={"artifact_id": "ocr-pending-1", "verification_status": "pending_verification"}
    )
    res_pending = evaluate_red_flags("Mild fatigue", confirmed_ocr_artifacts=[pending_lab])
    assert res_pending["triggered"] is False
    assert any(a.category == "unverified_ocr" and a.blocking for a in res_pending["alerts"])


def test_safety_validator_blocks_dengue_nsaid_duplicate_pcm_allergy_pediatric_pregnancy_ckd():
    kg = LocalDrugMasterGraph()

    # 1. Dengue + NSAID block
    dengue_ctx = PatientContext(patient_id="p1", age_years=26, chronic_conditions=["Dengue"])
    dengue_draft = _sample_draft(
        [
            DraftMedication(brand_name="Combiflam Tablet", frequency="TDS"),
            DraftMedication(brand_name="Dolo 650 Tablet", frequency="BD"),
        ],
        chief="High fever and suspected dengue",
    )
    v_dengue = validate_clinical_draft(dengue_draft, dengue_ctx, kg_adapter=kg)
    assert v_dengue["safe"] is False
    assert "Combiflam Tablet" in v_dengue["removed_medications"]
    assert any(a.category == "contraindication" and a.blocking for a in v_dengue["blocking_alerts"])

    # 2. Duplicate Paracetamol block (Dolo 650 + Combiflam)
    non_dengue_ctx = PatientContext(patient_id="p2", age_years=30)
    dup_draft = _sample_draft(
        [
            DraftMedication(brand_name="Dolo 650 Tablet", frequency="TDS"),
            DraftMedication(brand_name="Combiflam Tablet", frequency="TDS"),
        ],
        chief="Body ache",
    )
    v_dup = validate_clinical_draft(dup_draft, non_dengue_ctx, kg_adapter=kg)
    assert v_dup["safe"] is False
    assert any(a.category == "duplicate_ingredient" and a.blocking for a in v_dup["blocking_alerts"])

    # 3. Penicillin -> Amoxicillin / Augmentin allergy cross-reaction
    allergy_ctx = PatientContext(patient_id="p3", age_years=32, allergies=["Penicillin"])
    allergy_draft = _sample_draft(
        [DraftMedication(brand_name="Augmentin 625 Duo Tablet", frequency="BD")],
        chief="Sore throat",
    )
    v_allergy = validate_clinical_draft(allergy_draft, allergy_ctx, kg_adapter=kg)
    assert v_allergy["safe"] is False
    assert "Augmentin 625 Duo Tablet" in v_allergy["removed_medications"]
    assert any(a.category == "allergy_cross_reaction" and a.blocking for a in v_allergy["blocking_alerts"])

    # 4. Pediatric adult-dose block vs pediatric syrup safe
    ped_ctx = PatientContext(patient_id="p4", age_years=4, weight_kg=15)
    ped_draft = _sample_draft(
        [
            DraftMedication(brand_name="Dolo 650 Tablet", frequency="TDS"),
            DraftMedication(brand_name="Calpol Paediatric 250mg/5ml Suspension", frequency="TDS"),
        ],
        chief="Pediatric fever",
    )
    v_ped = validate_clinical_draft(ped_draft, ped_ctx, kg_adapter=kg)
    assert v_ped["safe"] is False
    assert "Dolo 650 Tablet" in v_ped["removed_medications"]
    assert any(
        m.brand_name == "Calpol Paediatric 250mg/5ml Suspension"
        for m in v_ped["draft"].medications
    )
    assert any(a.category == "pediatric_dosing" and a.blocking for a in v_ped["blocking_alerts"])

    # 5. Pregnancy block (Telmisartan, Ibuprofen, Norfloxacin)
    preg_ctx = PatientContext(patient_id="p5", age_years=29, sex_at_birth="female", pregnancy_status="pregnant")
    preg_draft = _sample_draft(
        [
            DraftMedication(brand_name="Telma 40 Tablet", frequency="OD"),
            DraftMedication(brand_name="Norflox 400 Tablet", frequency="BD"),
        ],
        chief="Hypertension and UTI in pregnancy",
    )
    v_preg = validate_clinical_draft(preg_draft, preg_ctx, kg_adapter=kg)
    assert v_preg["safe"] is False
    assert set(v_preg["removed_medications"]) == {"Telma 40 Tablet", "Norflox 400 Tablet"}
    assert any(a.category == "pregnancy_lactation" and a.blocking for a in v_preg["blocking_alerts"])

    # 6. CKD block (Metformin & Ibuprofen)
    ckd_ctx = PatientContext(
        patient_id="p6", age_years=62, chronic_conditions=["CKD Stage 4"], renal_impairment=True
    )
    ckd_draft = _sample_draft(
        [
            DraftMedication(brand_name="Glycomet 500 SR Tablet", frequency="BD"),
            DraftMedication(brand_name="Brufen 400 Tablet", frequency="BD"),
        ],
        chief="Diabetes and knee pain",
    )
    v_ckd = validate_clinical_draft(ckd_draft, ckd_ctx, kg_adapter=kg)
    assert v_ckd["safe"] is False
    assert set(v_ckd["removed_medications"]) == {"Glycomet 500 SR Tablet", "Brufen 400 Tablet"}


def test_three_tier_memory_strict_patient_id_isolation():
    mem = get_patient_memory_service()

    # Two patients with IDENTICAL display_name and age_years, different patient_id
    ctx_a = PatientContext(
        patient_id="pat-alice-001",
        display_name="Priya Sharma",
        age_years=34,
        allergies=["Penicillin"],
        chronic_conditions=["CKD Stage 3"],
    )
    ctx_b = PatientContext(
        patient_id="pat-bob-002",
        display_name="Priya Sharma",
        age_years=34,
        allergies=[],
        chronic_conditions=[],
    )
    mem.upsert_longitudinal_profile(ctx_a, tenant_id="default")
    mem.index_encounter_summary(
        tenant_id="default",
        patient_id="pat-alice-001",
        encounter_id="enc-alice-1",
        summary_text="Prior dengue fever and Penicillin rash reaction.",
    )
    mem.upsert_longitudinal_profile(ctx_b, tenant_id="default")
    mem.index_encounter_summary(
        tenant_id="default",
        patient_id="pat-bob-002",
        encounter_id="enc-bob-1",
        summary_text="Mild seasonal allergic rhinitis.",
    )

    loaded_b = mem.load_three_tier_memory(
        tenant_id="default",
        patient_id="pat-bob-002",
        encounter_id="enc-bob-2",
        query="dengue penicillin rash",
    )
    assert loaded_b["patient_context"].allergies == []
    assert loaded_b["patient_context"].chronic_conditions == []
    assert all(r["patient_id"] == "pat-bob-002" for r in loaded_b["semantic_recalls"])
    assert not any("dengue" in r["summary_text"].lower() for r in loaded_b["semantic_recalls"])

    loaded_a = mem.load_three_tier_memory(
        tenant_id="default",
        patient_id="pat-alice-001",
        encounter_id="enc-alice-2",
        query="dengue fever",
    )
    assert "Penicillin" in loaded_a["patient_context"].allergies
    assert "CKD Stage 3" in loaded_a["patient_context"].chronic_conditions
    assert len(loaded_a["semantic_recalls"]) == 1
    assert loaded_a["semantic_recalls"][0]["encounter_id"] == "enc-alice-1"
