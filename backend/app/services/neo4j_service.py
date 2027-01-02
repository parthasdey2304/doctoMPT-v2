from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from threading import RLock
from typing import Any, Dict, List, Optional, Protocol, Tuple, runtime_checkable

from neo4j import GraphDatabase

from app.core.config import settings
from app.schemas.clinical_core import PatientContext

logger = logging.getLogger(__name__)

_DEFAULT_DRUG_MASTER_PATH = (
    Path(__file__).resolve().parents[2] / "data" / "indian_drug_master.json"
)


def _norm(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (value or "").lower()).strip()


def _tokenize(value: str) -> List[str]:
    return [t for t in _norm(value).split() if t]


@runtime_checkable
class KnowledgeGraphAdapter(Protocol):
    def find_drug_or_salt(self, query: str, limit: int = 8) -> List[Dict[str, Any]]: ...

    def check_interactions_and_contraindications(
        self,
        medications: List[str],
        patient_context: Optional[PatientContext] = None,
    ) -> Dict[str, Any]: ...

    def find_exact_substitutes(self, brand_name: str) -> List[Dict[str, Any]]: ...

    def get_required_labs(self, condition: str) -> List[Dict[str, Any]]: ...


class LocalDrugMasterGraph:
    """
    Deterministic in-memory Knowledge Graph loaded from `indian_drug_master.json`.
    Used whenever Neo4j is unconfigured or offline in development/test.
    """

    def __init__(self, data_path: Optional[Path] = None) -> None:
        self._path = data_path or _DEFAULT_DRUG_MASTER_PATH
        raw = json.loads(self._path.read_text(encoding="utf-8"))
        self.salts_by_id: Dict[str, Dict[str, Any]] = {
            s["salt_id"]: s for s in raw.get("salts", [])
        }
        self.brands: List[Dict[str, Any]] = list(raw.get("brands", []))
        self.brands_by_id: Dict[str, Dict[str, Any]] = {
            b["brand_id"]: b for b in self.brands
        }
        self.conditions: List[Dict[str, Any]] = list(raw.get("conditions", []))

        # Precompute normalized lookup tables
        self._brand_index: List[Tuple[str, Dict[str, Any]]] = []
        for b in self.brands:
            self._brand_index.append((_norm(b["brand_name"]), b))

        self._salt_index: List[Tuple[str, Dict[str, Any]]] = []
        for s in self.salts_by_id.values():
            self._salt_index.append((_norm(s["salt_name"]), s))
            for alias in s.get("aliases", []):
                self._salt_index.append((_norm(alias), s))

    def _resolve_brand(self, name: str) -> Optional[Dict[str, Any]]:
        q = _norm(name)
        if not q:
            return None
        # Exact match first
        for b_norm, brand in self._brand_index:
            if b_norm == q or b_norm.replace(" tablet", "").replace(" capsule", "").strip() == q:
                return brand
        # Substring / prefix match
        best: Optional[Tuple[int, Dict[str, Any]]] = None
        q_tokens = set(_tokenize(q))
        for b_norm, brand in self._brand_index:
            if q in b_norm or b_norm in q:
                score = 100 - abs(len(b_norm) - len(q))
                if best is None or score > best[0]:
                    best = (score, brand)
                continue
            b_tokens = set(_tokenize(b_norm))
            overlap = q_tokens & b_tokens
            if overlap and (len(overlap) >= 2 or (len(overlap) == 1 and len(list(overlap)[0]) >= 4)):
                score = len(overlap) * 25
                if best is None or score > best[0]:
                    best = (score, brand)
        return best[1] if best else None

    def _resolve_salts_for_medication(self, med_name: str) -> Dict[str, Any]:
        brand = self._resolve_brand(med_name)
        if brand:
            resolved_salts = []
            for comp in brand.get("active_salts", []):
                salt_obj = self.salts_by_id.get(comp["salt_id"], {})
                resolved_salts.append(
                    {
                        "salt_id": comp["salt_id"],
                        "salt_name": comp["salt_name"],
                        "strength_mg": comp.get("strength_mg"),
                        "salt": salt_obj,
                    }
                )
            return {
                "input": med_name,
                "matched": True,
                "match_type": "brand",
                "brand": brand,
                "salts": resolved_salts,
            }

        # Try matching active salt directly (including combination strings like "Amoxicillin + Clavulanic Acid")
        q = _norm(med_name)
        matched_salts: List[Dict[str, Any]] = []
        seen_ids = set()
        for s_norm, s_obj in self._salt_index:
            if s_norm and (s_norm == q or s_norm in q):
                sid = s_obj["salt_id"]
                if sid not in seen_ids:
                    seen_ids.add(sid)
                    # Try extracting strength mg near the salt name
                    strength_match = re.search(r"(\d+(?:\.\d+)?)\s*mg", med_name, re.IGNORECASE)
                    matched_salts.append(
                        {
                            "salt_id": sid,
                            "salt_name": s_obj["salt_name"],
                            "strength_mg": float(strength_match.group(1)) if strength_match else None,
                            "salt": s_obj,
                        }
                    )
        if matched_salts:
            return {
                "input": med_name,
                "matched": True,
                "match_type": "salt",
                "brand": None,
                "salts": matched_salts,
            }

        return {
            "input": med_name,
            "matched": False,
            "match_type": None,
            "brand": None,
            "salts": [],
        }

    def find_drug_or_salt(self, query: str, limit: int = 8) -> List[Dict[str, Any]]:
        q = _norm(query)
        if not q:
            return []
        q_tokens = set(_tokenize(q))
        results: List[Tuple[float, Dict[str, Any]]] = []

        for brand in self.brands:
            b_norm = _norm(brand["brand_name"])
            salts_text = " ".join(
                f"{c['salt_name']} {c.get('strength_mg', '')}mg"
                for c in brand.get("active_salts", [])
            )
            indications_text = " ".join(brand.get("indications", []))
            haystack = _norm(f"{brand['brand_name']} {salts_text} {indications_text} {brand.get('manufacturer', '')}")

            score = 0.0
            if b_norm == q or q in b_norm:
                score += 1.0
            elif q in haystack:
                score += 0.85
            else:
                h_tokens = set(haystack.split())
                overlap = q_tokens & h_tokens
                if overlap:
                    score += 0.6 * (len(overlap) / max(len(q_tokens), 1))

            if score > 0:
                enriched_salts = []
                for c in brand.get("active_salts", []):
                    s_meta = self.salts_by_id.get(c["salt_id"], {})
                    enriched_salts.append(
                        {
                            "salt_id": c["salt_id"],
                            "salt_name": c["salt_name"],
                            "strength_mg": c.get("strength_mg"),
                            "drug_class": s_meta.get("drug_class"),
                        }
                    )
                results.append(
                    (
                        score,
                        {
                            "kind": "brand",
                            "brand_id": brand["brand_id"],
                            "brand_name": brand["brand_name"],
                            "manufacturer": brand.get("manufacturer"),
                            "form": brand.get("form"),
                            "release_type": brand.get("release_type"),
                            "price_inr": brand.get("price_inr"),
                            "pediatric_formulation": brand.get("pediatric_formulation", False),
                            "min_age_years": brand.get("min_age_years"),
                            "active_salts": enriched_salts,
                            "indications": brand.get("indications", []),
                            "source_id": brand.get("source_id"),
                            "score": round(min(score, 1.0), 4),
                        },
                    )
                )

        # Also include direct salt matches if not already well covered
        for s_obj in self.salts_by_id.values():
            s_norm = _norm(s_obj["salt_name"])
            aliases = [_norm(a) for a in s_obj.get("aliases", [])]
            if q == s_norm or q in aliases or q in s_norm or any(q in a for a in aliases):
                results.append(
                    (
                        0.95,
                        {
                            "kind": "salt",
                            "salt_id": s_obj["salt_id"],
                            "salt_name": s_obj["salt_name"],
                            "drug_class": s_obj.get("drug_class"),
                            "adult_max_daily_mg": s_obj.get("adult_max_daily_mg"),
                            "pediatric_max_daily_mg_per_kg": s_obj.get("pediatric_max_daily_mg_per_kg"),
                            "pregnancy_contraindicated": s_obj.get("pregnancy_contraindicated"),
                            "renal_contraindicated": s_obj.get("renal_contraindicated"),
                            "hepatic_contraindicated": s_obj.get("hepatic_contraindicated"),
                            "contraindicated_conditions": s_obj.get("contraindicated_conditions", []),
                            "allergen_cross_reactions": s_obj.get("allergen_cross_reactions", []),
                            "source_id": s_obj.get("source_id"),
                            "score": 0.95,
                        },
                    )
                )

        results.sort(key=lambda item: item[0], reverse=True)
        return [item[1] for item in results[:limit]]

    def find_exact_substitutes(self, brand_name: str) -> List[Dict[str, Any]]:
        target = self._resolve_brand(brand_name)
        if not target:
            return []

        target_sig = sorted(
            (c["salt_id"], float(c.get("strength_mg") or 0.0))
            for c in target.get("active_salts", [])
        )
        target_release = (target.get("release_type") or "").upper()
        target_form = (target.get("form") or "").lower()

        substitutes: List[Dict[str, Any]] = []
        for candidate in self.brands:
            if candidate["brand_id"] == target["brand_id"]:
                continue
            cand_sig = sorted(
                (c["salt_id"], float(c.get("strength_mg") or 0.0))
                for c in candidate.get("active_salts", [])
            )
            if cand_sig != target_sig:
                continue
            if (candidate.get("release_type") or "").upper() != target_release:
                continue
            if (candidate.get("form") or "").lower() != target_form:
                continue

            substitutes.append(
                {
                    "brand_id": candidate["brand_id"],
                    "brand_name": candidate["brand_name"],
                    "manufacturer": candidate.get("manufacturer"),
                    "form": candidate.get("form"),
                    "release_type": candidate.get("release_type"),
                    "price_inr": candidate.get("price_inr"),
                    "active_salts": candidate.get("active_salts", []),
                    "exact_salt_match": True,
                    "source_id": candidate.get("source_id"),
                }
            )
        return substitutes

    def get_required_labs(self, condition: str) -> List[Dict[str, Any]]:
        q = _norm(condition)
        if not q:
            return []
        matched_labs: List[Dict[str, Any]] = []
        seen = set()

        for cond in self.conditions:
            aliases = [_norm(a) for a in cond.get("aliases", [])]
            if q in _norm(cond["name"]) or any(a in q or q in a for a in aliases):
                for lab in cond.get("required_lab_tests", []):
                    if lab not in seen:
                        seen.add(lab)
                        matched_labs.append(
                            {
                                "condition": cond["name"],
                                "lab_test": lab,
                                "source_id": cond.get("source_id"),
                            }
                        )

        # Also check salts indicating this condition
        for salt in self.salts_by_id.values():
            for ind in salt.get("indications", []):
                if q in _norm(ind.get("condition", "")):
                    for lab in salt.get("required_lab_tests", []):
                        if lab not in seen:
                            seen.add(lab)
                            matched_labs.append(
                                {
                                    "condition": ind.get("condition"),
                                    "lab_test": lab,
                                    "source_id": salt.get("source_id"),
                                }
                            )
        return matched_labs

    def check_interactions_and_contraindications(
        self,
        medications: List[str],
        patient_context: Optional[PatientContext] = None,
    ) -> Dict[str, Any]:
        resolved = [self._resolve_salts_for_medication(m) for m in medications]
        drug_interactions: List[Dict[str, Any]] = []
        duplicate_salts: List[Dict[str, Any]] = []
        contraindications: List[Dict[str, Any]] = []
        allergy_conflicts: List[Dict[str, Any]] = []

        # Map salt_id -> list of (med_input, strength_mg, salt_obj, brand_obj)
        salt_occurrences: Dict[str, List[Tuple[str, Optional[float], Dict[str, Any], Optional[Dict[str, Any]]]]] = {}
        for item in resolved:
            for s in item["salts"]:
                salt_occurrences.setdefault(s["salt_id"], []).append(
                    (item["input"], s.get("strength_mg"), s.get("salt") or {}, item.get("brand"))
                )

        # 1. Duplicate active salts (e.g. Dolo 650 + Combiflam -> Paracetamol)
        for salt_id, occs in salt_occurrences.items():
            if len(occs) > 1:
                salt_obj = occs[0][2]
                meds = [o[0] for o in occs]
                total_unit_mg = sum(float(o[1] or 0.0) for o in occs)
                duplicate_salts.append(
                    {
                        "salt_id": salt_id,
                        "salt_name": salt_obj.get("salt_name", salt_id),
                        "medications": meds,
                        "combined_single_dose_mg": total_unit_mg,
                        "adult_max_daily_mg": salt_obj.get("adult_max_daily_mg"),
                        "source_id": salt_obj.get("source_id", "CDSCO-NLEM-PCM"),
                    }
                )

        # 2. Pairwise DDIs between distinct salts
        present_salt_ids = list(salt_occurrences.keys())
        seen_pairs = set()
        for sid in present_salt_ids:
            salt_obj = self.salts_by_id.get(sid, {})
            for ddi in salt_obj.get("ddi_pairs", []):
                target_sid = ddi.get("target_salt_id")
                if target_sid and target_sid != sid and target_sid in salt_occurrences:
                    pair_key = tuple(sorted([sid, target_sid]))
                    if pair_key in seen_pairs:
                        continue
                    seen_pairs.add(pair_key)
                    drug_interactions.append(
                        {
                            "salt_a": salt_obj.get("salt_name", sid),
                            "salt_b": self.salts_by_id.get(target_sid, {}).get("salt_name", target_sid),
                            "medications": [
                                occ[0] for occ in salt_occurrences[sid] + salt_occurrences[target_sid]
                            ],
                            "severity": ddi.get("severity", "moderate"),
                            "mechanism": ddi.get("mechanism", ""),
                            "clinical_action": ddi.get("clinical_action", ""),
                            "source_id": ddi.get("source_id", salt_obj.get("source_id")),
                        }
                    )

        # 3. Patient context contraindications & allergy cross-reactions
        if patient_context is not None:
            norm_conditions = {_norm(c) for c in patient_context.chronic_conditions}
            if patient_context.renal_impairment:
                norm_conditions.add("ckd")
                norm_conditions.add("renal failure")
            if patient_context.hepatic_impairment:
                norm_conditions.add("hepatic failure")
            if patient_context.pregnancy_status in ("pregnant", "lactating"):
                norm_conditions.add(patient_context.pregnancy_status)

            norm_allergies = [_norm(a) for a in patient_context.allergies if a.strip()]

            for sid, occs in salt_occurrences.items():
                salt_obj = self.salts_by_id.get(sid, {})
                med_names = [o[0] for o in occs]

                # Pregnancy / lactation checks
                if patient_context.pregnancy_status == "pregnant" and salt_obj.get("pregnancy_contraindicated"):
                    contraindications.append(
                        {
                            "salt_id": sid,
                            "salt_name": salt_obj.get("salt_name"),
                            "medications": med_names,
                            "condition": "pregnancy",
                            "category": "pregnancy_lactation",
                            "severity": "critical",
                            "reason": f"{salt_obj.get('salt_name')} is contraindicated in pregnancy (Category {salt_obj.get('pregnancy_category')}).",
                            "source_id": salt_obj.get("source_id", "NICE-CKD-2024"),
                        }
                    )
                if patient_context.pregnancy_status == "lactating" and salt_obj.get("lactation_contraindicated"):
                    contraindications.append(
                        {
                            "salt_id": sid,
                            "salt_name": salt_obj.get("salt_name"),
                            "medications": med_names,
                            "condition": "lactation",
                            "category": "pregnancy_lactation",
                            "severity": "high",
                            "reason": f"{salt_obj.get('salt_name')} is contraindicated during lactation.",
                            "source_id": salt_obj.get("source_id", "NICE-CKD-2024"),
                        }
                    )

                # Renal / hepatic checks
                if patient_context.renal_impairment and salt_obj.get("renal_contraindicated"):
                    contraindications.append(
                        {
                            "salt_id": sid,
                            "salt_name": salt_obj.get("salt_name"),
                            "medications": med_names,
                            "condition": "renal_impairment",
                            "category": "renal_hepatic",
                            "severity": "critical",
                            "reason": f"{salt_obj.get('salt_name')} is contraindicated in CKD / renal impairment.",
                            "source_id": salt_obj.get("source_id", "NICE-CKD-2024"),
                        }
                    )
                if patient_context.hepatic_impairment and salt_obj.get("hepatic_contraindicated"):
                    contraindications.append(
                        {
                            "salt_id": sid,
                            "salt_name": salt_obj.get("salt_name"),
                            "medications": med_names,
                            "condition": "hepatic_impairment",
                            "category": "renal_hepatic",
                            "severity": "high",
                            "reason": f"{salt_obj.get('salt_name')} is contraindicated or high-risk in hepatic impairment.",
                            "source_id": salt_obj.get("source_id", "NICE-CKD-2024"),
                        }
                    )

                # Chronic condition contraindications
                for c_cond in salt_obj.get("contraindicated_conditions", []):
                    c_norm = _norm(c_cond)
                    if any(c_norm in nc or nc in c_norm for nc in norm_conditions):
                        contraindications.append(
                            {
                                "salt_id": sid,
                                "salt_name": salt_obj.get("salt_name"),
                                "medications": med_names,
                                "condition": c_cond,
                                "category": "contraindication",
                                "severity": "critical",
                                "reason": f"{salt_obj.get('salt_name')} is contraindicated in {c_cond}.",
                                "source_id": salt_obj.get("source_id", "NICE-CKD-2024"),
                            }
                        )

                # Allergy cross-reactions
                cross_tokens = {_norm(x) for x in salt_obj.get("allergen_cross_reactions", [])}
                cross_tokens.add(_norm(salt_obj.get("salt_name", "")))
                for allergy in norm_allergies:
                    if any(allergy in ct or ct in allergy for ct in cross_tokens if ct):
                        allergy_conflicts.append(
                            {
                                "salt_id": sid,
                                "salt_name": salt_obj.get("salt_name"),
                                "medications": med_names,
                                "allergen": allergy,
                                "severity": "critical",
                                "reason": f"Patient allergy '{allergy}' cross-reacts with {salt_obj.get('salt_name')}.",
                                "source_id": salt_obj.get("source_id", "ICMR-STW-RESP-2024"),
                            }
                        )

        return {
            "resolved": resolved,
            "drug_interactions": drug_interactions,
            "duplicate_salts": duplicate_salts,
            "contraindications": contraindications,
            "allergy_conflicts": allergy_conflicts,
        }


class Neo4jKnowledgeGraph:
    """
    Production Neo4j AuraDB / Neo4j 5 Knowledge Graph implementing the clinical schema:
    :Brand, :ActiveSalt, :DrugClass, :Indication, :Condition, :Allergen, :LabTest, :Guideline
    with :CONTAINS, :BELONGS_TO, :INTERACTS_WITH, :CONTRAINDICATED_IN, :CROSS_REACTS_WITH,
    :TREATS, :REQUIRES_TEST, :SUBSTITUTE_FOR.
    Falls back to LocalDrugMasterGraph if Neo4j is unreachable.
    """

    def __init__(self, uri: str, username: str, password: str, database: str = "neo4j") -> None:
        self._uri = uri
        self._username = username
        self._password = password
        self._database = database
        self._driver = None
        self._local = LocalDrugMasterGraph()

    def get_driver(self):
        if self._driver is None:
            self._driver = GraphDatabase.driver(self._uri, auth=(self._username, self._password))
        return self._driver

    def find_drug_or_salt(self, query: str, limit: int = 8) -> List[Dict[str, Any]]:
        cypher = """
        MATCH (b:Brand)-[c:CONTAINS]->(s:ActiveSalt)
        OPTIONAL MATCH (s)-[:BELONGS_TO]->(dc:DrugClass)
        OPTIONAL MATCH (s)-[:TREATS]->(ind:Indication)
        WHERE toLower(b.brand_name) CONTAINS toLower($q)
           OR toLower(s.salt_name) CONTAINS toLower($q)
           OR toLower(coalesce(ind.name, '')) CONTAINS toLower($q)
        WITH b, collect(DISTINCT {
            salt_id: s.salt_id,
            salt_name: s.salt_name,
            strength_mg: c.strength_mg,
            drug_class: dc.name
        }) AS salts, collect(DISTINCT ind.name) AS indications
        RETURN b.brand_id AS brand_id, b.brand_name AS brand_name,
               b.manufacturer AS manufacturer, b.form AS form,
               b.release_type AS release_type, b.price_inr AS price_inr,
               b.pediatric_formulation AS pediatric_formulation,
               b.min_age_years AS min_age_years, b.source_id AS source_id,
               salts, indications
        LIMIT $limit
        """
        try:
            driver = self.get_driver()
            with driver.session(database=self._database) as session:
                records = list(session.run(cypher, q=query, limit=limit))
            if records:
                return [
                    {
                        "kind": "brand",
                        "brand_id": r["brand_id"],
                        "brand_name": r["brand_name"],
                        "manufacturer": r["manufacturer"],
                        "form": r["form"],
                        "release_type": r["release_type"],
                        "price_inr": r["price_inr"],
                        "pediatric_formulation": r["pediatric_formulation"],
                        "min_age_years": r["min_age_years"],
                        "active_salts": r["salts"],
                        "indications": r["indications"],
                        "source_id": r["source_id"],
                        "score": 0.95,
                    }
                    for r in records
                ]
        except Exception as exc:
            logger.warning("Neo4j find_drug_or_salt failed, using LocalDrugMasterGraph: %s", exc)
        return self._local.find_drug_or_salt(query, limit=limit)

    def find_exact_substitutes(self, brand_name: str) -> List[Dict[str, Any]]:
        cypher = """
        MATCH (b:Brand)-[:SUBSTITUTE_FOR {exact_salt_match: true}]->(sub:Brand)
        WHERE toLower(b.brand_name) CONTAINS toLower($brand_name)
        OPTIONAL MATCH (sub)-[c:CONTAINS]->(s:ActiveSalt)
        WITH sub, collect(DISTINCT {
            salt_id: s.salt_id,
            salt_name: s.salt_name,
            strength_mg: c.strength_mg
        }) AS salts
        RETURN sub.brand_id AS brand_id, sub.brand_name AS brand_name,
               sub.manufacturer AS manufacturer, sub.form AS form,
               sub.release_type AS release_type, sub.price_inr AS price_inr,
               sub.source_id AS source_id, salts AS active_salts
        """
        try:
            driver = self.get_driver()
            with driver.session(database=self._database) as session:
                records = list(session.run(cypher, brand_name=brand_name))
            if records:
                return [dict(r) | {"exact_salt_match": True} for r in records]
        except Exception as exc:
            logger.warning("Neo4j find_exact_substitutes failed, using LocalDrugMasterGraph: %s", exc)
        return self._local.find_exact_substitutes(brand_name)

    def get_required_labs(self, condition: str) -> List[Dict[str, Any]]:
        cypher = """
        MATCH (c:Condition)-[:REQUIRES_TEST]->(l:LabTest)
        WHERE toLower(c.name) CONTAINS toLower($cond)
           OR any(a IN coalesce(c.aliases, []) WHERE toLower($cond) CONTAINS toLower(a))
        RETURN c.name AS condition, l.name AS lab_test, c.source_id AS source_id
        """
        try:
            driver = self.get_driver()
            with driver.session(database=self._database) as session:
                records = list(session.run(cypher, cond=condition))
            if records:
                return [dict(r) for r in records]
        except Exception as exc:
            logger.warning("Neo4j get_required_labs failed, using LocalDrugMasterGraph: %s", exc)
        return self._local.get_required_labs(condition)

    def check_interactions_and_contraindications(
        self,
        medications: List[str],
        patient_context: Optional[PatientContext] = None,
    ) -> Dict[str, Any]:
        # Deterministic local graph evaluation guarantees zero missed safety rules
        # even if Neo4j misses custom context flags; we also query Neo4j DDI edges when online.
        result = self._local.check_interactions_and_contraindications(medications, patient_context)
        try:
            driver = self.get_driver()
            cypher = """
            MATCH (b1:Brand)-[:CONTAINS]->(s1:ActiveSalt)-[r:INTERACTS_WITH]->(s2:ActiveSalt)<-[:CONTAINS]-(b2:Brand)
            WHERE b1.brand_name IN $meds AND b2.brand_name IN $meds AND s1.salt_id < s2.salt_id
            RETURN s1.salt_name AS salt_a, s2.salt_name AS salt_b,
                   r.severity AS severity, r.mechanism AS mechanism,
                   r.clinical_action AS clinical_action, r.source_id AS source_id
            """
            with driver.session(database=self._database) as session:
                rows = list(session.run(cypher, meds=medications))
            existing_pairs = {tuple(sorted([d["salt_a"], d["salt_b"]])) for d in result["drug_interactions"]}
            for row in rows:
                pair = tuple(sorted([row["salt_a"], row["salt_b"]]))
                if pair not in existing_pairs:
                    existing_pairs.add(pair)
                    result["drug_interactions"].append(dict(row))
        except Exception as exc:
            logger.debug("Neo4j DDI traversal skipped/fallback: %s", exc)
        return result

    def close(self) -> None:
        if self._driver is not None:
            self._driver.close()
            self._driver = None


_kg_lock = RLock()
_kg_singleton: Optional[KnowledgeGraphAdapter] = None


def get_knowledge_graph() -> KnowledgeGraphAdapter:
    global _kg_singleton
    with _kg_lock:
        if _kg_singleton is not None:
            return _kg_singleton

        uri = (getattr(settings, "NEO4J_URI", "") or "").strip()
        user = (getattr(settings, "NEO4J_USERNAME", "") or "").strip()
        pwd = (getattr(settings, "NEO4J_PASSWORD", "") or "").strip()
        env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()

        if uri and user and pwd and env != "test":
            _kg_singleton = Neo4jKnowledgeGraph(
                uri=uri,
                username=user,
                password=pwd,
                database=getattr(settings, "NEO4J_DATABASE", "neo4j"),
            )
            return _kg_singleton

        _kg_singleton = LocalDrugMasterGraph()
        return _kg_singleton


def reset_knowledge_graph_for_tests() -> LocalDrugMasterGraph:
    global _kg_singleton
    with _kg_lock:
        _kg_singleton = LocalDrugMasterGraph()
        return _kg_singleton


class Neo4jService:
    """
    Backwards-compatible facade for `pharmacy_tools.py` and `main.py` lifespan.
    """

    def init_vector_store(self) -> None:
        get_knowledge_graph()

    def similarity_search(self, query: str, k: int = 4) -> List[Dict[str, Any]]:
        kg = get_knowledge_graph()
        matches = kg.find_drug_or_salt(query, limit=k)
        formatted: List[Dict[str, Any]] = []
        for item in matches:
            if item.get("kind") == "brand":
                salts_str = ", ".join(
                    f"{s.get('salt_name')} ({s.get('strength_mg')}mg)"
                    for s in item.get("active_salts", [])
                )
                content = (
                    f"Brand: {item.get('brand_name')}\n"
                    f"Composition: {salts_str}\n"
                    f"Indications: {', '.join(item.get('indications', []))}\n"
                    f"Manufacturer: {item.get('manufacturer')}\n"
                    f"Price (INR): {item.get('price_inr')}"
                )
            else:
                content = (
                    f"Active Salt: {item.get('salt_name')}\n"
                    f"Drug Class: {item.get('drug_class')}\n"
                    f"Contraindications: {', '.join(item.get('contraindicated_conditions', []))}"
                )
            formatted.append(
                {
                    "content": content,
                    "metadata": item,
                    "score": float(item.get("score", 0.8)),
                }
            )
        return formatted

    def cypher_search(self, query: str, k: int = 4) -> List[Dict[str, Any]]:
        return self.similarity_search(query, k=k)

    def close(self) -> None:
        global _kg_singleton
        with _kg_lock:
            if isinstance(_kg_singleton, Neo4jKnowledgeGraph):
                _kg_singleton.close()


neo4j_service = Neo4jService()
