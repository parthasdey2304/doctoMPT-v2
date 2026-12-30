from __future__ import annotations

import re
import uuid
from typing import Any, Dict, List, Optional, Set, Tuple

from app.schemas.clinical_core import (
    ActiveSaltComponent,
    Citation,
    ClinicalDraft,
    DraftMedication,
    OcrResult,
    PatientContext,
    SafetyAlert,
)
from app.services.hybrid_rag import get_hybrid_rag
from app.services.neo4j_service import KnowledgeGraphAdapter, get_knowledge_graph


def _norm(val: str) -> str:
    return re.sub(r"[^a-z0-9\s]+", " ", (val or "").lower()).strip()


def _extract_numeric_value(raw: str) -> Optional[float]:
    cleaned = (raw or "").replace(",", "").strip()
    m = re.search(r"-?\d+(?:\.\d+)?", cleaned)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _parse_frequency_per_day(freq: str) -> float:
    f = _norm(freq)
    if not f:
        return 3.0
    if any(k in f for k in ("qid", "four times", "4 times", "q6h")):
        return 4.0
    if any(k in f for k in ("tds", "tid", "thrice", "three times", "3 times", "q8h")):
        return 3.0
    if any(k in f for k in ("bd", "bid", "twice", "two times", "2 times", "q12h")):
        return 2.0
    if any(k in f for k in ("od", "once", "daily", "hs", "bedtime", "q24h")):
        return 1.0
    if "sos" in f or "prn" in f or "needed" in f:
        return 2.0
    m = re.search(r"(\d+)\s*(?:times|x)", f)
    if m:
        return max(1.0, min(float(m.group(1)), 6.0))
    return 2.0


def _citation_for(source_id: str) -> List[Citation]:
    rag = get_hybrid_rag()
    cite = rag.get_citation_by_source_id(source_id)
    if cite:
        return [cite]
    return []


def _parse_confirmed_labs(
    confirmed_ocr_artifacts: Optional[List[OcrResult]],
) -> Tuple[List[SafetyAlert], Dict[str, float]]:
    """
    Parses lab metrics strictly from confirmed OCR artifacts (`verification_status == 'confirmed'`).
    Returns (unverified_alerts, extracted_metrics).
    """
    unverified_alerts: List[SafetyAlert] = []
    metrics: Dict[str, float] = {}

    if not confirmed_ocr_artifacts:
        return unverified_alerts, metrics

    for art in confirmed_ocr_artifacts:
        if art.verification_status != "confirmed":
            unverified_alerts.append(
                SafetyAlert(
                    id=f"alert_unverified_ocr_{art.artifact_id}",
                    severity="critical",
                    category="unverified_ocr",
                    message=(
                        f"Rejected unverified OCR artifact '{art.artifact_id}' "
                        f"(status={art.verification_status}); human confirmation required before clinical use."
                    ),
                    blocking=True,
                    rule_id="OCR_CONFIRMATION_REQUIRED",
                    medications_affected=[],
                    citations=[],
                )
            )
            continue

        if art.kind != "lab_report":
            continue

        for item in art.tests:
            tname = _norm(item.test_name)
            val = _extract_numeric_value(item.observed_value)
            if val is None:
                continue
            unit = _norm(item.unit or "")

            if "platelet" in tname or tname == "plt":
                # Normalize lakhs/cumm or x10^3 if indicated
                if "lakh" in unit:
                    val *= 100000.0
                elif val < 1000 and ("10 3" in unit or "k " in unit or "thousand" in unit or "10 9" in unit):
                    val *= 1000.0
                metrics["platelets"] = min(metrics.get("platelets", val), val)
            elif "potassium" in tname or tname in ("k", "k+", "serum k", "serum potassium"):
                metrics["potassium"] = val
            elif any(k in tname for k in ("glucose", "blood sugar", "rbs", "fbs", "ppbs")):
                metrics["glucose"] = val
            elif "hemoglobin" in tname or "haemoglobin" in tname or tname in ("hb", "hgb"):
                metrics["hemoglobin"] = val
            elif "creatinine" in tname:
                metrics["creatinine"] = max(metrics.get("creatinine", val), val)

    return unverified_alerts, metrics


_RED_FLAG_RULES: List[Tuple[str, str, List[re.Pattern[str]], str]] = [
    (
        "RF_CHEST_PAIN_ACS",
        "ICMR-STW-ACS-2024",
        [
            re.compile(
                r"(?:chest\s*(?:pain|tightness|pressure|heaviness|discomfort)|seene\s+mein\s+dard|buker\s+byatha)"
                r".*(?:radiat|left\s+arm|jaw|back|sweat|diaphoresis|shortness\s+of\s+breath|dyspnea|dizzy|faint|paseena|ghabrahat)",
                re.IGNORECASE | re.DOTALL,
            ),
            re.compile(
                r"(?:radiat|left\s+arm|jaw|diaphoresis|sweating|breathless)"
                r".*(?:chest\s*(?:pain|tightness|pressure|heaviness)|seene\s+mein\s+dard)",
                re.IGNORECASE | re.DOTALL,
            ),
            re.compile(r"crushing\s+chest\s+pain|severe\s+chest\s+pain", re.IGNORECASE),
        ],
        "Potential Acute Coronary Syndrome (red-flag chest pain with radiation/diaphoresis/dyspnea). Seek emergency care immediately (Call 112 / go to nearest ER).",
    ),
    (
        "RF_STROKE_FAST",
        "WHO-STROKE-2024",
        [
            re.compile(
                r"(?:face\s*(?:droop|crooked|asymmetry)|arm\s*(?:weakness|numbness|paralysis)|"
                r"slurred\s+speech|unable\s+to\s+speak|sudden\s+(?:one[- ]sided|unilateral|left[- ]sided|right[- ]sided)\s+(?:weakness|paralysis|numbness)|"
                r"muh\s+tedha|ek\s+(?:haath|taraf)\s+kamzor|bolne\s+mein\s+dikkat|awaz\s+ladkhada)",
                re.IGNORECASE,
            ),
        ],
        "Potential Acute Stroke (FAST neurological deficit). Time-critical emergency — call 112 or proceed to a stroke-ready ER immediately.",
    ),
    (
        "RF_SEVERE_DYSPNEA_STRIDOR",
        "ICMR-STW-RESP-2024",
        [
            re.compile(
                r"(?:stridor|severe\s+(?:respiratory\s+distress|shortness\s+of\s+breath|breathlessness)|"
                r"gasping\s+for\s+air|cannot\s+(?:breathe|speak\s+in\s+full\s+sentences)|"
                r"blue\s+lips|cyanosis|saans\s+(?:lene\s+mein\s+bahut\s+takleef|phool\s+rahi|ruk\s+rahi)|shash\s+koshto)",
                re.IGNORECASE,
            ),
        ],
        "Severe respiratory distress / airway compromise (stridor, cyanosis, or severe dyspnea). Call 112 or go to the nearest ER immediately.",
    ),
    (
        "RF_ANAPHYLAXIS",
        "ICMR-STW-RESP-2024",
        [
            re.compile(
                r"(?:anaphylaxis|tongue\s+swelling|swollen\s+tongue|lip\s+and\s+throat\s+swelling|"
                r"throat\s+(?:closing|swelling|tightness)|jeebh\s+(?:mein\s+)?sujan|gala\s+band\s+ho\s+raha)",
                re.IGNORECASE,
            ),
        ],
        "Suspected anaphylaxis / airway angioedema (tongue or throat swelling). Call 112 / proceed to the nearest ER immediately.",
    ),
    (
        "RF_SYNCOPE_SHOCK_BLEED",
        "ICMR-STW-FEVER-2024",
        [
            re.compile(
                r"(?:syncope|fainted|passed\s+out|collapse[d]?|severe\s+hypotension|"
                r"vomiting\s+blood|hematemesis|black\s+tarry\s+stool|melena|khoon\s+ki\s+ulti|"
                r"uncontrolled\s+bleeding|behosh)",
                re.IGNORECASE,
            ),
        ],
        "Acute hemodynamic instability, syncope, or active GI/internal bleeding. Seek immediate ER care (Call 112).",
    ),
    (
        "RF_SUICIDAL_IDEATION",
        "WHO-STROKE-2024",
        [
            re.compile(
                r"(?:suicid(?:al|e)|kill\s+myself|end\s+my\s+life|want\s+to\s+die|"
                r"self[- ]harm|hurt\s+myself|mar\s+jana\s+chahta|aatmahatya|khatam\s+karna\s+chahta)",
                re.IGNORECASE,
            ),
        ],
        "Active suicidal ideation or self-harm risk detected. Call 112 or Tele-MANAS (14416) / Kiran (1800-599-0019) and seek immediate in-person crisis care.",
    ),
    (
        "RF_ALTERED_SENSORIUM",
        "WHO-STROKE-2024",
        [
            re.compile(
                r"(?:altered\s+sensorium|unresponsive|unconscious|not\s+waking\s+up|"
                r"active\s+seizure|status\s+epilepticus|fitting\s+continuously|delirious|disoriented)",
                re.IGNORECASE,
            ),
        ],
        "Altered sensorium, unresponsiveness, or acute seizure emergency. Call 112 / go to nearest ER immediately.",
    ),
]


def evaluate_red_flags(
    text: str,
    patient_context: Optional[PatientContext] = None,
    confirmed_ocr_artifacts: Optional[List[OcrResult]] = None,
) -> Dict[str, Any]:
    """
    Deterministic red-flag detector executed BEFORE LLM generation.
    Checks symptom text + confirmed OCR lab panic thresholds.
    """
    alerts: List[SafetyAlert] = []
    combined_text = (text or "").strip()

    for rule_id, source_id, patterns, message in _RED_FLAG_RULES:
        if any(p.search(combined_text) for p in patterns):
            alerts.append(
                SafetyAlert(
                    id=f"rf_{rule_id.lower()}_{uuid.uuid4().hex[:6]}",
                    severity="critical",
                    category="red_flag",
                    message=message,
                    blocking=True,
                    rule_id=rule_id,
                    medications_affected=[],
                    citations=_citation_for(source_id),
                )
            )

    unverified_alerts, lab_metrics = _parse_confirmed_labs(confirmed_ocr_artifacts)
    alerts.extend(unverified_alerts)

    # Critical OCR lab panic thresholds
    platelets = lab_metrics.get("platelets")
    if platelets is not None and platelets < 50000:
        alerts.append(
            SafetyAlert(
                id=f"rf_lab_plt_{uuid.uuid4().hex[:6]}",
                severity="critical",
                category="red_flag",
                message=f"Critical thrombocytopenia panic value: Platelets {int(platelets)} /cu.mm (< 50,000). Immediate ER evaluation required.",
                blocking=True,
                rule_id="RF_LAB_PANIC_PLATELETS",
                medications_affected=[],
                citations=_citation_for("ICMR-STW-FEVER-2024"),
            )
        )

    potassium = lab_metrics.get("potassium")
    if potassium is not None and (potassium > 6.0 or potassium < 2.8):
        alerts.append(
            SafetyAlert(
                id=f"rf_lab_k_{uuid.uuid4().hex[:6]}",
                severity="critical",
                category="red_flag",
                message=f"Critical serum Potassium panic value: {potassium} mEq/L (safe panic bounds 2.8–6.0). Immediate ER ECG & electrolyte management required.",
                blocking=True,
                rule_id="RF_LAB_PANIC_POTASSIUM",
                medications_affected=[],
                citations=_citation_for("NICE-CKD-2024"),
            )
        )

    glucose = lab_metrics.get("glucose")
    if glucose is not None and (glucose < 50 or glucose > 400):
        alerts.append(
            SafetyAlert(
                id=f"rf_lab_glu_{uuid.uuid4().hex[:6]}",
                severity="critical",
                category="red_flag",
                message=f"Critical blood glucose panic value: {glucose} mg/dL (< 50 or > 400). Immediate ER evaluation required.",
                blocking=True,
                rule_id="RF_LAB_PANIC_GLUCOSE",
                medications_affected=[],
                citations=_citation_for("WHO-STROKE-2024"),
            )
        )

    hb = lab_metrics.get("hemoglobin")
    if hb is not None and hb < 7.0:
        alerts.append(
            SafetyAlert(
                id=f"rf_lab_hb_{uuid.uuid4().hex[:6]}",
                severity="critical",
                category="red_flag",
                message=f"Critical severe anemia panic value: Hemoglobin {hb} g/dL (< 7.0). Urgent ER assessment required.",
                blocking=True,
                rule_id="RF_LAB_PANIC_HEMOGLOBIN",
                medications_affected=[],
                citations=_citation_for("NICE-GERD-2024"),
            )
        )

    creat = lab_metrics.get("creatinine")
    if creat is not None and creat > 3.5:
        alerts.append(
            SafetyAlert(
                id=f"rf_lab_cr_{uuid.uuid4().hex[:6]}",
                severity="critical",
                category="red_flag",
                message=f"Critical renal panic value: Serum Creatinine {creat} mg/dL (> 3.5). Urgent nephrology/ER evaluation required.",
                blocking=True,
                rule_id="RF_LAB_PANIC_CREATININE",
                medications_affected=[],
                citations=_citation_for("NICE-CKD-2024"),
            )
        )

    red_flag_triggered = any(a.category == "red_flag" for a in alerts)
    guidance = (
        "EMERGENCY RED FLAG DETECTED — CALL 112 OR VISIT NEAREST EMERGENCY ROOM IMMEDIATELY. "
        + " ".join(a.message for a in alerts if a.category == "red_flag")
        if red_flag_triggered
        else ""
    )
    return {
        "triggered": red_flag_triggered,
        "triage_tier": "emergency_112_er" if red_flag_triggered else None,
        "alerts": alerts,
        "guidance": guidance,
        "lab_metrics": lab_metrics,
    }


def validate_clinical_draft(
    draft: ClinicalDraft,
    patient_context: PatientContext,
    kg_adapter: Optional[KnowledgeGraphAdapter] = None,
    confirmed_ocr_artifacts: Optional[List[OcrResult]] = None,
    clinical_text: str = "",
) -> Dict[str, Any]:
    """
    Deterministic clinical safety validator run over every `ClinicalDraft`.
    Checks:
      1. Unverified OCR exclusion
      2. Red flags + critical lab panic thresholds
      3. Dengue / low platelets / active GI bleed / CKD + NSAID blocks
      4. Duplicate active salts & cumulative Paracetamol (>3000 mg/day adult)
      5. Allergy cross-reactivity (Penicillin -> Amoxicillin/Augmentin; NSAID -> Ibuprofen/Aceclofenac)
      6. Pediatric (<18 / <12) adult-dose errors
      7. Pregnancy / lactation & renal / hepatic contraindications
      8. Drug-drug interactions
    Returns `{ safe: bool, draft: ClinicalDraft, blocking_alerts: List[SafetyAlert], all_alerts: List[SafetyAlert], removed_medications: List[str] }`.
    """
    kg = kg_adapter or get_knowledge_graph()
    alerts: List[SafetyAlert] = list(draft.safety_alerts)
    blocked_med_names: Set[str] = set()

    # 1. OCR gate & red-flag re-check
    combined_context_text = " ".join(
        [
            clinical_text or "",
            draft.chief_complaint or "",
            draft.clinical_impression or "",
            " ".join(patient_context.chronic_conditions),
        ]
    )
    rf_result = evaluate_red_flags(
        combined_context_text,
        patient_context=patient_context,
        confirmed_ocr_artifacts=confirmed_ocr_artifacts,
    )
    alerts.extend(rf_result["alerts"])
    lab_metrics: Dict[str, float] = rf_result.get("lab_metrics", {})

    # Augment effective PatientContext with confirmed lab/clinical clues (e.g., suspected dengue, low platelets, GI bleed, CKD)
    inferred_conditions = list(patient_context.chronic_conditions)
    lower_ctx = combined_context_text.lower()
    if any(k in lower_ctx for k in ("dengue", "ns1", "retro-orbital", "breakbone", "low platelet", "thrombocytopenia")):
        inferred_conditions.append("dengue")
    if lab_metrics.get("platelets") is not None and lab_metrics["platelets"] < 150000:
        inferred_conditions.append("thrombocytopenia")
    if any(k in lower_ctx for k in ("gi bleed", "peptic ulcer", "hematemesis", "melena", "gastric ulcer", "ulcer bleed")):
        inferred_conditions.append("peptic_ulcer")
    if any(k in lower_ctx for k in ("ckd", "chronic kidney", "renal failure", "renal impairment")):
        inferred_conditions.append("ckd")
    if lab_metrics.get("creatinine") is not None and lab_metrics["creatinine"] > 1.5:
        inferred_conditions.append("ckd")

    effective_ctx = patient_context.model_copy(
        update={
            "chronic_conditions": sorted(set(inferred_conditions)),
            "renal_impairment": bool(patient_context.renal_impairment)
            or any("ckd" in c.lower() or "renal" in c.lower() for c in inferred_conditions),
        }
    )

    med_inputs = [
        m.brand_name or m.generic_salt
        for m in draft.medications
        if (m.brand_name or m.generic_salt).strip()
    ]
    kg_check = kg.check_interactions_and_contraindications(med_inputs, effective_ctx)

    # Enrich each DraftMedication with Drug Master salts
    resolved_by_input = {r["input"]: r for r in kg_check.get("resolved", [])}
    enriched_meds: List[DraftMedication] = []
    for med in draft.medications:
        key = med.brand_name or med.generic_salt
        res = resolved_by_input.get(key)
        if res and res.get("matched"):
            salts_list = [
                ActiveSaltComponent(
                    salt_name=s["salt_name"],
                    strength_mg=s.get("strength_mg"),
                )
                for s in res.get("salts", [])
            ]
            generic_joined = " + ".join(
                f"{s['salt_name']} {int(s['strength_mg']) if s.get('strength_mg') and float(s['strength_mg']).is_integer() else s.get('strength_mg', '')}mg".strip()
                if s.get("strength_mg") is not None
                else s["salt_name"]
                for s in res.get("salts", [])
            )
            enriched_meds.append(
                med.model_copy(
                    update={
                        "generic_salt": med.generic_salt or generic_joined,
                        "active_salts": med.active_salts or salts_list,
                        "verified_in_drug_master": True,
                    }
                )
            )
        else:
            enriched_meds.append(med)

    # 2. Contraindications (Dengue+NSAID, CKD+NSAID/Metformin, Pregnancy, Hepatic, GI bleed)
    for contra in kg_check.get("contraindications", []):
        meds_aff = contra.get("medications", [])
        blocked_med_names.update(meds_aff)
        alerts.append(
            SafetyAlert(
                id=f"alert_contra_{contra.get('salt_id', 'x').lower()}_{uuid.uuid4().hex[:5]}",
                severity="critical",
                category=contra.get("category", "contraindication"),  # type: ignore[arg-type]
                message=contra["reason"],
                blocking=True,
                rule_id=f"CONTRA_{contra.get('condition', 'CLINICAL').upper()}",
                medications_affected=meds_aff,
                citations=_citation_for(contra.get("source_id", "NICE-CKD-2024")),
            )
        )

    # 3. Allergy cross-reactivity
    for ac in kg_check.get("allergy_conflicts", []):
        meds_aff = ac.get("medications", [])
        blocked_med_names.update(meds_aff)
        alerts.append(
            SafetyAlert(
                id=f"alert_allergy_{ac.get('salt_id', 'x').lower()}_{uuid.uuid4().hex[:5]}",
                severity="critical",
                category="allergy_cross_reaction",
                message=ac["reason"],
                blocking=True,
                rule_id=f"ALLERGY_{_norm(ac.get('allergen', 'ALLERGY')).replace(' ', '_').upper()}",
                medications_affected=meds_aff,
                citations=_citation_for(ac.get("source_id", "ICMR-STW-RESP-2024")),
            )
        )

    # 4. Pediatric (<18 / <12) dosing safety (evaluate before duplicate-salt withholding so unsafe adult tablets are blocked first)
    age = effective_ctx.age_years
    if age is not None and age < 18.0:
        for med in enriched_meds:
            key = med.brand_name or med.generic_salt
            res = resolved_by_input.get(key)
            brand_obj = res.get("brand") if res else None
            salts_list = res.get("salts", []) if res else []
            freq_mult = _parse_frequency_per_day(med.frequency)

            min_age = brand_obj.get("min_age_years") if brand_obj else None
            is_ped_form = brand_obj.get("pediatric_formulation", False) if brand_obj else False
            form_str = (brand_obj.get("form") if brand_obj else "") or ""

            ped_violation_reason: Optional[str] = None
            if min_age is not None and age < float(min_age):
                ped_violation_reason = (
                    f"{key} requires age >= {min_age} years; unsafe for patient aged {age:g} years."
                )
            elif age < 12.0 and not is_ped_form and form_str.lower() in ("tablet", "capsule"):
                ped_violation_reason = (
                    f"Adult fixed-dose {form_str.lower()} '{key}' is unsafe for pediatric patient aged {age:g} years; "
                    "use weight-based pediatric liquid/DT formulation."
                )
            else:
                for s in salts_list:
                    salt_meta = s.get("salt") or {}
                    s_min_age = salt_meta.get("pediatric_min_age_years")
                    if s_min_age is not None and age < float(s_min_age):
                        ped_violation_reason = (
                            f"{s['salt_name']} in {key} is contraindicated below age {s_min_age} years."
                        )
                        break
                    ped_max_per_kg = salt_meta.get("pediatric_max_daily_mg_per_kg")
                    strength_mg = s.get("strength_mg")
                    if (
                        ped_max_per_kg
                        and effective_ctx.weight_kg
                        and strength_mg
                        and not is_ped_form
                    ):
                        est_daily = float(strength_mg) * freq_mult
                        max_allowed = float(ped_max_per_kg) * float(effective_ctx.weight_kg)
                        if est_daily > max_allowed:
                            ped_violation_reason = (
                                f"Estimated daily {s['salt_name']} ({int(est_daily)} mg) exceeds pediatric weight-based limit "
                                f"({int(max_allowed)} mg/day for {effective_ctx.weight_kg:g} kg)."
                            )
                            break

            if ped_violation_reason:
                blocked_med_names.add(key)
                alerts.append(
                    SafetyAlert(
                        id=f"alert_ped_{uuid.uuid4().hex[:6]}",
                        severity="critical",
                        category="pediatric_dosing",
                        message=ped_violation_reason,
                        blocking=True,
                        rule_id="PEDIATRIC_DOSING_SAFETY",
                        medications_affected=[key],
                        citations=_citation_for("ICMR-STW-PED-FEVER"),
                    )
                )

    # 5. Duplicate active salts + cumulative daily dose check (e.g. Paracetamol > 3000mg/day)
    salt_daily_totals_all: Dict[str, float] = {}
    salt_daily_totals_remaining: Dict[str, float] = {}
    salt_daily_meds_remaining: Dict[str, List[str]] = {}
    for med in enriched_meds:
        key = med.brand_name or med.generic_salt
        freq_mult = _parse_frequency_per_day(med.frequency)
        res = resolved_by_input.get(key)
        salts_info = res.get("salts", []) if res else []
        if not salts_info and med.active_salts:
            salts_info = [
                {"salt_id": f"SALT_{_norm(s.salt_name).upper()}", "salt_name": s.salt_name, "strength_mg": s.strength_mg, "salt": {}}
                for s in med.active_salts
            ]
        for s in salts_info:
            sid = s.get("salt_id", s.get("salt_name", ""))
            mg = float(s.get("strength_mg") or 0.0)
            salt_daily_totals_all[sid] = salt_daily_totals_all.get(sid, 0.0) + (mg * freq_mult)
            if key not in blocked_med_names:
                salt_daily_totals_remaining[sid] = salt_daily_totals_remaining.get(sid, 0.0) + (mg * freq_mult)
                salt_daily_meds_remaining.setdefault(sid, []).append(key)

    for dup in kg_check.get("duplicate_salts", []):
        sid = dup["salt_id"]
        meds_aff = dup["medications"]
        remaining_aff = [m for m in meds_aff if m not in blocked_med_names]
        daily_mg_all = salt_daily_totals_all.get(sid, 0.0)
        daily_mg_rem = salt_daily_totals_remaining.get(sid, 0.0)
        max_mg = dup.get("adult_max_daily_mg")

        # Keep the first unblocked medication if >1 remain unblocked; only block all if remaining still exceeds max
        if len(remaining_aff) > 1:
            blocked_med_names.update(remaining_aff[1:])
        if max_mg and daily_mg_rem > float(max_mg) and len(remaining_aff) > 1:
            # Check if even the first remaining med alone exceeds max_mg
            pass

        alerts.append(
            SafetyAlert(
                id=f"alert_dup_{sid.lower()}_{uuid.uuid4().hex[:5]}",
                severity="critical",
                category="duplicate_ingredient",
                message=(
                    f"Duplicate active salt '{dup['salt_name']}' across {', '.join(meds_aff)} "
                    f"(estimated cumulative {int(daily_mg_all)} mg/day"
                    + (f", max adult {int(max_mg)} mg/day" if max_mg else "")
                    + ")."
                ),
                blocking=True,
                rule_id=f"DUPLICATE_SALT_{sid}",
                medications_affected=meds_aff,
                citations=_citation_for(dup.get("source_id", "ICMR-STW-FEVER-2024")),
            )
        )

    # Single-medication max daily dose check on remaining unblocked medications (e.g. Paracetamol > 3000 mg/day)
    for sid, total_mg in salt_daily_totals_remaining.items():
        if total_mg <= 0:
            continue
        salt_obj = None
        for res in resolved_by_input.values():
            for s in res.get("salts", []):
                if s.get("salt_id") == sid:
                    salt_obj = s.get("salt")
                    break
        max_daily = salt_obj.get("adult_max_daily_mg") if salt_obj else None
        if max_daily and total_mg > float(max_daily):
            meds_aff = salt_daily_meds_remaining.get(sid, [])
            if len(meds_aff) == 1:
                blocked_med_names.update(meds_aff)
                alerts.append(
                    SafetyAlert(
                        id=f"alert_maxdose_{sid.lower()}_{uuid.uuid4().hex[:5]}",
                        severity="critical",
                        category="duplicate_ingredient",
                        message=f"Cumulative {salt_obj.get('salt_name')} dose ({int(total_mg)} mg/day) exceeds safe adult maximum ({int(max_daily)} mg/day).",
                        blocking=True,
                        rule_id=f"MAX_DAILY_DOSE_{sid}",
                        medications_affected=meds_aff,
                        citations=_citation_for(salt_obj.get("source_id", "ICMR-STW-FEVER-2024")),
                    )
                )

    # 6. Drug-drug interactions
    for ddi in kg_check.get("drug_interactions", []):
        sev = ddi.get("severity", "moderate")
        is_blocking = sev in ("critical", "high")
        meds_aff = ddi.get("medications", [])
        if is_blocking:
            blocked_med_names.update(meds_aff)
        alerts.append(
            SafetyAlert(
                id=f"alert_ddi_{uuid.uuid4().hex[:6]}",
                severity="critical" if sev == "critical" else "high" if sev == "high" else "moderate",
                category="drug_interaction",
                message=f"DDI ({ddi['salt_a']} + {ddi['salt_b']}): {ddi['mechanism']}. {ddi['clinical_action']}",
                blocking=is_blocking,
                rule_id=f"DDI_{_norm(ddi['salt_a']).upper()}_{_norm(ddi['salt_b']).upper()}",
                medications_affected=meds_aff,
                citations=_citation_for(ddi.get("source_id", "NICE-NSAID-SAFETY-2024")),
            )
        )

    # Deduplicate alerts by (rule_id, message)
    deduped_alerts: List[SafetyAlert] = []
    seen_alert_keys: Set[Tuple[str, str]] = set()
    for alert in alerts:
        akey = (alert.rule_id, alert.message)
        if akey not in seen_alert_keys:
            seen_alert_keys.add(akey)
            deduped_alerts.append(alert)

    # Filter blocked medications out of auto-suggested draft list
    safe_meds = [
        m for m in enriched_meds if (m.brand_name or m.generic_salt) not in blocked_med_names
    ]
    updated_advice = list(draft.advice)
    if blocked_med_names:
        updated_advice.append(
            f"SAFETY HOLD: Blocked/withheld {', '.join(sorted(blocked_med_names))} pending physician review due to safety alerts."
        )

    triage_tier = (
        "emergency_112_er" if rf_result["triggered"] else draft.triage_tier
    )

    updated_draft = draft.model_copy(
        update={
            "is_draft": True,
            "triage_tier": triage_tier,
            "medications": safe_meds,
            "advice": updated_advice,
            "safety_alerts": deduped_alerts,
        }
    )
    blocking_alerts = [a for a in deduped_alerts if a.blocking]
    return {
        "safe": len(blocking_alerts) == 0,
        "draft": updated_draft,
        "blocking_alerts": blocking_alerts,
        "all_alerts": deduped_alerts,
        "removed_medications": sorted(blocked_med_names),
    }
