from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

from dotenv import load_dotenv
from neo4j import GraphDatabase

load_dotenv()

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import settings  # noqa: E402


SCHEMA_CONSTRAINTS = [
    "CREATE CONSTRAINT brand_id_unique IF NOT EXISTS FOR (b:Brand) REQUIRE b.brand_id IS UNIQUE",
    "CREATE CONSTRAINT salt_id_unique IF NOT EXISTS FOR (s:ActiveSalt) REQUIRE s.salt_id IS UNIQUE",
    "CREATE CONSTRAINT drug_class_unique IF NOT EXISTS FOR (dc:DrugClass) REQUIRE dc.name IS UNIQUE",
    "CREATE CONSTRAINT condition_id_unique IF NOT EXISTS FOR (c:Condition) REQUIRE c.condition_id IS UNIQUE",
    "CREATE CONSTRAINT allergen_unique IF NOT EXISTS FOR (a:Allergen) REQUIRE a.name IS UNIQUE",
    "CREATE CONSTRAINT labtest_unique IF NOT EXISTS FOR (l:LabTest) REQUIRE l.name IS UNIQUE",
    "CREATE CONSTRAINT indication_unique IF NOT EXISTS FOR (i:Indication) REQUIRE i.name IS UNIQUE",
    "CREATE CONSTRAINT guideline_unique IF NOT EXISTS FOR (g:Guideline) REQUIRE g.source_id IS UNIQUE",
]


def ingest_clinical_kg(data_path: Path) -> Dict[str, int]:
    if not data_path.exists():
        raise FileNotFoundError(f"Drug master JSON not found: {data_path}")
    if not settings.NEO4J_URI or not settings.NEO4J_USERNAME or not settings.NEO4J_PASSWORD:
        raise RuntimeError(
            "NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD must be configured to ingest into Neo4j."
        )

    payload: Dict[str, Any] = json.loads(data_path.read_text(encoding="utf-8"))
    salts: List[Dict[str, Any]] = payload.get("salts", [])
    brands: List[Dict[str, Any]] = payload.get("brands", [])
    conditions: List[Dict[str, Any]] = payload.get("conditions", [])

    driver = GraphDatabase.driver(
        settings.NEO4J_URI,
        auth=(settings.NEO4J_USERNAME, settings.NEO4J_PASSWORD),
    )

    counts = {"salts": 0, "brands": 0, "conditions": 0, "substitutes": 0}
    try:
        with driver.session(database=settings.NEO4J_DATABASE) as session:
            for cypher in SCHEMA_CONSTRAINTS:
                session.run(cypher)

            # 1. ActiveSalts, DrugClasses, Guidelines, Contraindications, Allergens, Indications
            for salt in salts:
                session.run(
                    """
                    MERGE (s:ActiveSalt {salt_id: $salt_id})
                    SET s.salt_name = $salt_name,
                        s.aliases = $aliases,
                        s.drug_class = $drug_class,
                        s.adult_max_daily_mg = $adult_max_daily_mg,
                        s.pediatric_max_daily_mg_per_kg = $pediatric_max_daily_mg_per_kg,
                        s.pediatric_min_age_years = $pediatric_min_age_years,
                        s.pregnancy_category = $pregnancy_category,
                        s.pregnancy_contraindicated = $pregnancy_contraindicated,
                        s.lactation_contraindicated = $lactation_contraindicated,
                        s.renal_adjustment = $renal_adjustment,
                        s.renal_contraindicated = $renal_contraindicated,
                        s.hepatic_contraindicated = $hepatic_contraindicated,
                        s.source_id = $source_id
                    MERGE (dc:DrugClass {name: $drug_class})
                    MERGE (s)-[:BELONGS_TO]->(dc)
                    MERGE (g:Guideline {source_id: $source_id})
                    """,
                    salt_id=salt["salt_id"],
                    salt_name=salt["salt_name"],
                    aliases=salt.get("aliases", []),
                    drug_class=salt.get("drug_class", "General"),
                    adult_max_daily_mg=salt.get("adult_max_daily_mg"),
                    pediatric_max_daily_mg_per_kg=salt.get("pediatric_max_daily_mg_per_kg"),
                    pediatric_min_age_years=salt.get("pediatric_min_age_years"),
                    pregnancy_category=salt.get("pregnancy_category"),
                    pregnancy_contraindicated=bool(salt.get("pregnancy_contraindicated", False)),
                    lactation_contraindicated=bool(salt.get("lactation_contraindicated", False)),
                    renal_adjustment=bool(salt.get("renal_adjustment", False)),
                    renal_contraindicated=bool(salt.get("renal_contraindicated", False)),
                    hepatic_contraindicated=bool(salt.get("hepatic_contraindicated", False)),
                    source_id=salt.get("source_id", "CDSCO"),
                )

                for cond in salt.get("contraindicated_conditions", []):
                    session.run(
                        """
                        MATCH (s:ActiveSalt {salt_id: $salt_id})
                        MERGE (c:Condition {condition_id: $cond_id})
                        ON CREATE SET c.name = $cond_name
                        MERGE (s)-[:CONTRAINDICATED_IN {severity: 'critical', reason: $reason, source_id: $source_id}]->(c)
                        """,
                        salt_id=salt["salt_id"],
                        cond_id=f"COND_{cond.upper()}",
                        cond_name=cond,
                        reason=f"{salt['salt_name']} contraindicated in {cond}",
                        source_id=salt.get("source_id", "CDSCO"),
                    )

                for allergen in salt.get("allergen_cross_reactions", []):
                    session.run(
                        """
                        MATCH (s:ActiveSalt {salt_id: $salt_id})
                        MERGE (a:Allergen {name: $allergen})
                        MERGE (s)-[:CROSS_REACTS_WITH {severity: 'critical', reason: $reason, source_id: $source_id}]->(a)
                        """,
                        salt_id=salt["salt_id"],
                        allergen=allergen.lower(),
                        reason=f"Cross-reactivity with {allergen}",
                        source_id=salt.get("source_id", "CDSCO"),
                    )

                for ind in salt.get("indications", []):
                    session.run(
                        """
                        MATCH (s:ActiveSalt {salt_id: $salt_id})
                        MERGE (i:Indication {name: $ind_name})
                        MERGE (s)-[:TREATS {line_of_therapy: $line, population: $pop, max_daily_mg: $max_mg, source_id: $source_id}]->(i)
                        """,
                        salt_id=salt["salt_id"],
                        ind_name=ind["condition"],
                        line=ind.get("line_of_therapy", "first_line"),
                        pop=ind.get("population", "general"),
                        max_mg=salt.get("adult_max_daily_mg"),
                        source_id=ind.get("source_id", salt.get("source_id", "CDSCO")),
                    )

                for lab in salt.get("required_lab_tests", []):
                    session.run(
                        """
                        MATCH (s:ActiveSalt {salt_id: $salt_id})
                        MERGE (l:LabTest {name: $lab})
                        MERGE (s)-[:REQUIRES_TEST]->(l)
                        """,
                        salt_id=salt["salt_id"],
                        lab=lab,
                    )
                counts["salts"] += 1

            # 2. DDI pairs between salts
            for salt in salts:
                for ddi in salt.get("ddi_pairs", []):
                    session.run(
                        """
                        MATCH (s1:ActiveSalt {salt_id: $sid1})
                        MATCH (s2:ActiveSalt {salt_id: $sid2})
                        MERGE (s1)-[r:INTERACTS_WITH]->(s2)
                        SET r.severity = $severity,
                            r.mechanism = $mechanism,
                            r.clinical_action = $clinical_action,
                            r.source_id = $source_id
                        """,
                        sid1=salt["salt_id"],
                        sid2=ddi["target_salt_id"],
                        severity=ddi.get("severity", "moderate"),
                        mechanism=ddi.get("mechanism", ""),
                        clinical_action=ddi.get("clinical_action", ""),
                        source_id=ddi.get("source_id", salt.get("source_id", "CDSCO")),
                    )

            # 3. Conditions -> Required LabTests
            for cond in conditions:
                session.run(
                    """
                    MERGE (c:Condition {condition_id: $cid})
                    SET c.name = $name, c.aliases = $aliases, c.source_id = $source_id
                    """,
                    cid=cond["condition_id"],
                    name=cond["name"],
                    aliases=cond.get("aliases", []),
                    source_id=cond.get("source_id", "ICMR"),
                )
                for lab in cond.get("required_lab_tests", []):
                    session.run(
                        """
                        MATCH (c:Condition {condition_id: $cid})
                        MERGE (l:LabTest {name: $lab})
                        MERGE (c)-[:REQUIRES_TEST]->(l)
                        """,
                        cid=cond["condition_id"],
                        lab=lab,
                    )
                counts["conditions"] += 1

            # 4. Brands -> CONTAINS -> ActiveSalts
            for brand in brands:
                session.run(
                    """
                    MERGE (b:Brand {brand_id: $brand_id})
                    SET b.brand_name = $brand_name,
                        b.manufacturer = $manufacturer,
                        b.form = $form,
                        b.release_type = $release_type,
                        b.price_inr = $price_inr,
                        b.pediatric_formulation = $pediatric_formulation,
                        b.min_age_years = $min_age_years,
                        b.source_id = $source_id
                    """,
                    brand_id=brand["brand_id"],
                    brand_name=brand["brand_name"],
                    manufacturer=brand.get("manufacturer", ""),
                    form=brand.get("form", "Tablet"),
                    release_type=brand.get("release_type", "IR"),
                    price_inr=brand.get("price_inr"),
                    pediatric_formulation=bool(brand.get("pediatric_formulation", False)),
                    min_age_years=brand.get("min_age_years"),
                    source_id=brand.get("source_id", "CDSCO"),
                )
                for comp in brand.get("active_salts", []):
                    session.run(
                        """
                        MATCH (b:Brand {brand_id: $brand_id})
                        MATCH (s:ActiveSalt {salt_id: $salt_id})
                        MERGE (b)-[r:CONTAINS]->(s)
                        SET r.strength_mg = $strength_mg,
                            r.form = $form,
                            r.release_type = $release_type
                        """,
                        brand_id=brand["brand_id"],
                        salt_id=comp["salt_id"],
                        strength_mg=comp.get("strength_mg"),
                        form=brand.get("form", "Tablet"),
                        release_type=brand.get("release_type", "IR"),
                    )
                counts["brands"] += 1

            # 5. Exact :SUBSTITUTE_FOR edges (identical active salts, strength_mg, form, release_type)
            sig_groups: Dict[tuple, List[str]] = {}
            for brand in brands:
                sig = (
                    tuple(
                        sorted(
                            (c["salt_id"], float(c.get("strength_mg") or 0.0))
                            for c in brand.get("active_salts", [])
                        )
                    ),
                    (brand.get("form") or "").lower(),
                    (brand.get("release_type") or "").upper(),
                )
                sig_groups.setdefault(sig, []).append(brand["brand_id"])

            for bid_list in sig_groups.values():
                if len(bid_list) < 2:
                    continue
                for b1 in bid_list:
                    for b2 in bid_list:
                        if b1 == b2:
                            continue
                        session.run(
                            """
                            MATCH (a:Brand {brand_id: $b1})
                            MATCH (b:Brand {brand_id: $b2})
                            MERGE (a)-[:SUBSTITUTE_FOR {exact_salt_match: true}]->(b)
                            """,
                            b1=b1,
                            b2=b2,
                        )
                        counts["substitutes"] += 1
    finally:
        driver.close()

    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ingest Curated Indian Drug Master into Neo4j Clinical KG")
    parser.add_argument(
        "--json",
        type=Path,
        default=BACKEND_ROOT / "data" / "indian_drug_master.json",
        help="Path to indian_drug_master.json",
    )
    args = parser.parse_args()
    result = ingest_clinical_kg(args.json)
    print(f"Neo4j Clinical KG Ingestion Complete: {result}")
