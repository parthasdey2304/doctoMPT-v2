from __future__ import annotations

import json
import logging
import math
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from threading import RLock
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple

from app.core.config import settings
from app.schemas.clinical_core import Citation, ClinicalDraft, SafetyAlert

logger = logging.getLogger(__name__)

_DATA_DIR = Path(__file__).resolve().parents[2] / "data"
_GUIDELINES_DIR = _DATA_DIR / "guidelines"
_DRUG_MASTER_PATH = _DATA_DIR / "indian_drug_master.json"

_SOURCE_TAG_RE = re.compile(r"\[Source:\s*([^\]]+)\]", re.IGNORECASE)


def _tokenize(text: str) -> List[str]:
    return [t for t in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(t) >= 2]


@dataclass
class KnowledgeChunk:
    chunk_id: str
    source_id: str
    title: str
    authority: str
    effective_date: Optional[str]
    population: str
    specialty: str
    section: str
    text: str
    url: Optional[str] = None
    tokens: Tuple[str, ...] = ()
    tf_idf_vec: Optional[Dict[str, float]] = None


def _parse_frontmatter(raw: str) -> Tuple[Dict[str, str], str]:
    if not raw.startswith("---"):
        return {}, raw
    parts = raw.split("---", 2)
    if len(parts) < 3:
        return {}, raw
    fm_block, body = parts[1], parts[2]
    meta: Dict[str, str] = {}
    for line in fm_block.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip().lower()] = v.strip()
    return meta, body.strip()


def _split_markdown_sections(body: str) -> List[Tuple[str, str]]:
    sections: List[Tuple[str, str]] = []
    current_heading = "Overview"
    current_lines: List[str] = []
    for line in body.splitlines():
        if line.startswith("## "):
            if current_lines:
                content = "\n".join(current_lines).strip()
                if content:
                    sections.append((current_heading, content))
            current_heading = line[3:].strip()
            current_lines = []
        elif line.startswith("# "):
            if not sections and not current_lines:
                current_heading = line[2:].strip()
            else:
                current_lines.append(line)
        else:
            current_lines.append(line)
    if current_lines:
        content = "\n".join(current_lines).strip()
        if content:
            sections.append((current_heading, content))
    return sections


class HybridRagPipeline:
    """
    Hybrid RAG over curated clinical guidelines + Indian Drug Master:
    1. BM25 lexical scoring
    2. Dense vector scoring (Gemini embeddings when configured + deterministic TF-IDF cosine offline)
    3. Reciprocal Rank Fusion (RRF)
    4. Metadata filtering (`population`, `specialty`)
    5. Cross-signal authority + exact-term reranker
    6. Citation provenance verification (`verify_citations`)
    """

    def __init__(
        self,
        guidelines_dir: Optional[Path] = None,
        drug_master_path: Optional[Path] = None,
        embed_fn: Optional[Callable[[str], List[float]]] = None,
    ) -> None:
        self._guidelines_dir = guidelines_dir or _GUIDELINES_DIR
        self._drug_master_path = drug_master_path or _DRUG_MASTER_PATH
        self._embed_fn = embed_fn
        self._chunks: List[KnowledgeChunk] = []
        self._known_sources: Dict[str, Citation] = {}
        self._idf: Dict[str, float] = {}
        self._avg_doc_len: float = 1.0
        self._dense_vectors: Dict[str, List[float]] = {}
        self._load_corpus()

    def _load_corpus(self) -> None:
        chunks: List[KnowledgeChunk] = []

        # 1. Load guideline markdown documents
        if self._guidelines_dir.exists():
            for md_file in sorted(self._guidelines_dir.glob("*.md")):
                raw = md_file.read_text(encoding="utf-8")
                meta, body = _parse_frontmatter(raw)
                source_id = meta.get("source_id", md_file.stem.upper())
                title = meta.get("title", md_file.stem.replace("_", " ").title())
                authority = meta.get("authority", "ICMR STW")
                effective_date = meta.get("effective_date")
                population = meta.get("population", "general").lower()
                specialty = meta.get("specialty", "general_medicine").lower()
                url = meta.get("url")

                sections = _split_markdown_sections(body) or [("Overview", body)]
                for idx, (section_name, content) in enumerate(sections):
                    chunk_id = f"{source_id}::sec_{idx}"
                    tokens = tuple(_tokenize(f"{title} {section_name} {content}"))
                    chunk = KnowledgeChunk(
                        chunk_id=chunk_id,
                        source_id=source_id,
                        title=title,
                        authority=authority,
                        effective_date=effective_date,
                        population=population,
                        specialty=specialty,
                        section=section_name,
                        text=content,
                        url=url,
                        tokens=tokens,
                    )
                    chunks.append(chunk)
                    self._known_sources.setdefault(
                        source_id,
                        Citation(
                            source_id=source_id,
                            title=title,
                            authority=authority,
                            effective_date=effective_date,
                            section=section_name,
                            snippet=content[:260],
                            url=url,
                        ),
                    )

        # 2. Index Indian Drug Master salts & brands
        if self._drug_master_path.exists():
            dm = json.loads(self._drug_master_path.read_text(encoding="utf-8"))
            salts_by_id = {s["salt_id"]: s for s in dm.get("salts", [])}

            for salt in dm.get("salts", []):
                src_id = salt.get("source_id", "CDSCO-DRUG-MASTER")
                ind_str = ", ".join(i.get("condition", "") for i in salt.get("indications", []))
                contra_str = ", ".join(salt.get("contraindicated_conditions", []))
                text = (
                    f"Active Salt: {salt['salt_name']} ({salt.get('drug_class')}). "
                    f"Indications: {ind_str}. "
                    f"Contraindicated in: {contra_str or 'None listed'}. "
                    f"Pregnancy contraindicated: {salt.get('pregnancy_contraindicated')}. "
                    f"Renal contraindicated: {salt.get('renal_contraindicated')}. "
                    f"Adult max daily dose: {salt.get('adult_max_daily_mg')} mg."
                )
                title = f"Indian Drug Master — {salt['salt_name']}"
                authority = "CDSCO Drug Master" if src_id.startswith("CDSCO") else "WHO / NICE Reference"
                chunk = KnowledgeChunk(
                    chunk_id=f"DM_SALT::{salt['salt_id']}",
                    source_id=src_id,
                    title=title,
                    authority=authority,
                    effective_date="2024-01-01",
                    population="general",
                    specialty="pharmacology",
                    section=salt["salt_name"],
                    text=text,
                    tokens=tuple(_tokenize(text)),
                )
                chunks.append(chunk)
                self._known_sources.setdefault(
                    src_id,
                    Citation(
                        source_id=src_id,
                        title=title,
                        authority=authority,
                        effective_date="2024-01-01",
                        section=salt["salt_name"],
                        snippet=text[:260],
                    ),
                )

            for brand in dm.get("brands", []):
                src_id = brand.get("source_id", "CDSCO-DRUG-MASTER")
                salt_desc = ", ".join(
                    f"{c['salt_name']} {c.get('strength_mg')}mg"
                    for c in brand.get("active_salts", [])
                )
                contra_all = []
                for c in brand.get("active_salts", []):
                    contra_all.extend(salts_by_id.get(c["salt_id"], {}).get("contraindicated_conditions", []))
                text = (
                    f"Indian Brand: {brand['brand_name']} ({brand.get('form')}, {brand.get('release_type')}). "
                    f"Active Salts: {salt_desc}. "
                    f"Indications: {', '.join(brand.get('indications', []))}. "
                    f"Pediatric formulation: {brand.get('pediatric_formulation')}. "
                    f"Contraindications: {', '.join(sorted(set(contra_all))) or 'Standard precautions'}."
                )
                title = f"Indian Drug Master — {brand['brand_name']}"
                chunk = KnowledgeChunk(
                    chunk_id=f"DM_BRAND::{brand['brand_id']}",
                    source_id=src_id,
                    title=title,
                    authority="CDSCO Drug Master",
                    effective_date="2024-01-01",
                    population="pediatric" if brand.get("pediatric_formulation") else "general",
                    specialty="pharmacology",
                    section=brand["brand_name"],
                    text=text,
                    tokens=tuple(_tokenize(text)),
                )
                chunks.append(chunk)

        self._chunks = chunks
        self._build_lexical_and_tfidf_index()

    def _build_lexical_and_tfidf_index(self) -> None:
        if not self._chunks:
            return
        n_docs = len(self._chunks)
        df: Counter[str] = Counter()
        total_len = 0
        for chunk in self._chunks:
            total_len += len(chunk.tokens)
            for tok in set(chunk.tokens):
                df[tok] += 1

        self._avg_doc_len = max(total_len / n_docs, 1.0)
        self._idf = {
            tok: math.log(1.0 + (n_docs - freq + 0.5) / (freq + 0.5))
            for tok, freq in df.items()
        }

        for chunk in self._chunks:
            counts = Counter(chunk.tokens)
            vec: Dict[str, float] = {}
            norm_sq = 0.0
            for tok, cnt in counts.items():
                w = (1.0 + math.log(cnt)) * self._idf.get(tok, 1.0)
                vec[tok] = w
                norm_sq += w * w
            norm = math.sqrt(norm_sq) or 1.0
            chunk.tf_idf_vec = {tok: w / norm for tok, w in vec.items()}

    def _bm25_score(self, query_tokens: List[str], chunk: KnowledgeChunk, k1: float = 1.5, b: float = 0.75) -> float:
        if not query_tokens or not chunk.tokens:
            return 0.0
        counts = Counter(chunk.tokens)
        doc_len = len(chunk.tokens)
        score = 0.0
        for tok in query_tokens:
            tf = counts.get(tok, 0)
            if tf == 0:
                continue
            idf = self._idf.get(tok, 0.5)
            denom = tf + k1 * (1.0 - b + b * (doc_len / self._avg_doc_len))
            score += idf * ((tf * (k1 + 1.0)) / max(denom, 1e-9))
        return score

    def _tfidf_cosine_score(self, query_tokens: List[str], chunk: KnowledgeChunk) -> float:
        if not query_tokens or not chunk.tf_idf_vec:
            return 0.0
        q_counts = Counter(query_tokens)
        q_vec: Dict[str, float] = {}
        norm_sq = 0.0
        for tok, cnt in q_counts.items():
            w = (1.0 + math.log(cnt)) * self._idf.get(tok, 1.0)
            q_vec[tok] = w
            norm_sq += w * w
        q_norm = math.sqrt(norm_sq) or 1.0
        dot = 0.0
        for tok, w in q_vec.items():
            dot += (w / q_norm) * chunk.tf_idf_vec.get(tok, 0.0)
        return dot

    @staticmethod
    def _vector_cosine(a: List[float], b: List[float]) -> float:
        if not a or not b or len(a) != len(b):
            return 0.0
        dot = sum(x * y for x, y in zip(a, b))
        na = math.sqrt(sum(x * x for x in a))
        nb = math.sqrt(sum(y * y for y in b))
        if na == 0.0 or nb == 0.0:
            return 0.0
        return dot / (na * nb)

    def _maybe_get_live_embedder(self) -> Optional[Callable[[str], List[float]]]:
        if self._embed_fn is not None:
            return self._embed_fn
        env = (getattr(settings, "APP_ENV", "development") or "").lower()
        api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
        if env == "test" or not api_key:
            return None
        try:
            from langchain_google_genai import GoogleGenerativeAIEmbeddings

            embedder = GoogleGenerativeAIEmbeddings(
                model=settings.GEMINI_EMBEDDING_MODEL,
                google_api_key=api_key,
            )
            return embedder.embed_query
        except Exception:
            return None

    def retrieve(
        self,
        query: str,
        *,
        k: int = 5,
        population: Optional[str] = None,
        specialty: Optional[str] = None,
    ) -> List[Citation]:
        if not query or not self._chunks:
            return []

        query_tokens = _tokenize(query)
        if not query_tokens:
            return []

        # 1. Metadata filtering
        pop_norm = population.lower().strip() if population else None
        spec_norm = specialty.lower().strip() if specialty else None

        candidates = []
        for chunk in self._chunks:
            if pop_norm and chunk.population not in ("general", pop_norm, "special_populations"):
                continue
            if spec_norm and chunk.specialty not in ("general_medicine", "pharmacology", spec_norm):
                continue
            candidates.append(chunk)
        if not candidates:
            candidates = list(self._chunks)

        # 2. Lexical BM25 ranking
        bm25_scored = sorted(
            ((self._bm25_score(query_tokens, c), c) for c in candidates),
            key=lambda x: x[0],
            reverse=True,
        )
        bm25_ranks: Dict[str, int] = {
            c.chunk_id: idx + 1 for idx, (score, c) in enumerate(bm25_scored) if score > 0
        }

        # 3. Dense vector scoring (Gemini embedder if explicitly provided/configured, else TF-IDF cosine)
        embedder = self._maybe_get_live_embedder()
        dense_scored: List[Tuple[float, KnowledgeChunk]] = []
        if embedder is not None:
            try:
                q_vec = embedder(query)
                for c in candidates:
                    if c.chunk_id not in self._dense_vectors:
                        self._dense_vectors[c.chunk_id] = embedder(f"{c.title} {c.section} {c.text[:400]}")
                    dense_scored.append((self._vector_cosine(q_vec, self._dense_vectors[c.chunk_id]), c))
            except Exception as exc:
                logger.warning("Dense embedding fallback to TF-IDF cosine: %s", exc)
                dense_scored = [(self._tfidf_cosine_score(query_tokens, c), c) for c in candidates]
        else:
            dense_scored = [(self._tfidf_cosine_score(query_tokens, c), c) for c in candidates]

        dense_scored.sort(key=lambda x: x[0], reverse=True)
        dense_ranks: Dict[str, int] = {
            c.chunk_id: idx + 1 for idx, (score, c) in enumerate(dense_scored) if score > 0
        }

        # 4. Reciprocal Rank Fusion (RRF) + Cross-Signal Reranker
        rrf_k = 60.0
        reranked: List[Tuple[float, KnowledgeChunk]] = []
        query_lower = query.lower()

        for chunk in candidates:
            r_bm25 = bm25_ranks.get(chunk.chunk_id)
            r_dense = dense_ranks.get(chunk.chunk_id)
            if r_bm25 is None and r_dense is None:
                continue

            rrf_score = 0.0
            if r_bm25 is not None:
                rrf_score += 1.0 / (rrf_k + r_bm25)
            if r_dense is not None:
                rrf_score += 1.0 / (rrf_k + r_dense)

            # Cross-signal rerank boosts
            authority_boost = (
                1.25
                if "ICMR" in chunk.authority
                else 1.2
                if "WHO" in chunk.authority
                else 1.15
                if "NICE" in chunk.authority
                else 1.0
            )
            exact_phrase_boost = 1.35 if any(tok in chunk.section.lower() for tok in query_tokens if len(tok) >= 4) else 1.0
            if chunk.source_id.lower() in query_lower:
                exact_phrase_boost *= 1.5
            pop_boost = 1.15 if pop_norm and chunk.population == pop_norm else 1.0
            spec_boost = 1.15 if spec_norm and chunk.specialty == spec_norm else 1.0

            final_score = rrf_score * authority_boost * exact_phrase_boost * pop_boost * spec_boost
            reranked.append((final_score, chunk))

        reranked.sort(key=lambda x: x[0], reverse=True)

        citations: List[Citation] = []
        seen_keys: Set[Tuple[str, str]] = set()
        for _score, chunk in reranked:
            key = (chunk.source_id, chunk.section)
            if key in seen_keys:
                continue
            seen_keys.add(key)
            snippet = re.sub(r"\s+", " ", chunk.text).strip()[:320]
            citations.append(
                Citation(
                    source_id=chunk.source_id,
                    title=chunk.title,
                    authority=chunk.authority,
                    effective_date=chunk.effective_date,
                    section=chunk.section,
                    snippet=snippet,
                    url=chunk.url,
                )
            )
            if len(citations) >= k:
                break

        return citations

    def known_source_ids(self) -> Set[str]:
        return set(self._known_sources.keys())

    def get_citation_by_source_id(self, source_id: str) -> Optional[Citation]:
        return self._known_sources.get(source_id)

    def verify_citations(
        self,
        text_or_draft: str | ClinicalDraft | Dict[str, Any],
        retrieved_citations: Optional[Iterable[Citation]] = None,
    ) -> Dict[str, Any]:
        """
        Verifies all inline `[Source: <id>]` tags and structured `Citation` objects
        against retrieved citations and the known curated corpus.
        Strips/flags unverified or fabricated citations.
        """
        retrieved_list = list(retrieved_citations or [])
        allowed_ids: Set[str] = {c.source_id for c in retrieved_list} | self.known_source_ids()

        if isinstance(text_or_draft, str):
            found_tags = [tag.strip() for tag in _SOURCE_TAG_RE.findall(text_or_draft)]
            unverified = [sid for sid in found_tags if sid not in allowed_ids]
            cleaned_text = text_or_draft
            alerts: List[SafetyAlert] = []
            if unverified:
                def _replace(match: re.Match[str]) -> str:
                    sid = match.group(1).strip()
                    return match.group(0) if sid in allowed_ids else "[Unverified source removed]"

                cleaned_text = _SOURCE_TAG_RE.sub(_replace, text_or_draft)
                alerts.append(
                    SafetyAlert(
                        id=f"alert_unverified_cite_{len(unverified)}",
                        severity="moderate",
                        category="ungrounded_claim",
                        message=f"Stripped unverified or fabricated source citation(s): {', '.join(sorted(set(unverified)))}",
                        blocking=False,
                        rule_id="CITATION_VERIFIER_STRIP",
                        medications_affected=[],
                        citations=[],
                    )
                )
            return {
                "verified": len(unverified) == 0,
                "unverified_sources": sorted(set(unverified)),
                "cleaned_text": cleaned_text,
                "alerts": alerts,
            }

        # ClinicalDraft or dict
        draft_obj = (
            text_or_draft
            if isinstance(text_or_draft, ClinicalDraft)
            else ClinicalDraft.model_validate(text_or_draft)
        )
        unverified_sources: List[str] = []
        valid_draft_cites: List[Citation] = []
        for cite in draft_obj.citations:
            if cite.source_id in allowed_ids:
                valid_draft_cites.append(cite)
            else:
                unverified_sources.append(cite.source_id)

        # Also inspect inline [Source: ...] inside clinical_impression or advice
        for text_field in [draft_obj.clinical_impression, *draft_obj.advice]:
            for tag in _SOURCE_TAG_RE.findall(text_field or ""):
                sid = tag.strip()
                if sid not in allowed_ids:
                    unverified_sources.append(sid)

        cleaned_meds = []
        for med in draft_obj.medications:
            valid_med_cites = []
            for cite in med.citations:
                if cite.source_id in allowed_ids:
                    valid_med_cites.append(cite)
                else:
                    unverified_sources.append(cite.source_id)
            cleaned_meds.append(med.model_copy(update={"citations": valid_med_cites}))

        # Attach retrieved citations if draft had none and meds/clinical impression are present
        if not valid_draft_cites and retrieved_list:
            valid_draft_cites = retrieved_list[:3]

        alerts = list(draft_obj.safety_alerts)
        if unverified_sources:
            unique_bad = sorted(set(unverified_sources))
            alerts.append(
                SafetyAlert(
                    id="alert_unverified_citation_draft",
                    severity="high",
                    category="ungrounded_claim",
                    message=f"Removed unverified citation reference(s): {', '.join(unique_bad)}",
                    blocking=False,
                    rule_id="CITATION_VERIFIER_DRAFT",
                    medications_affected=[],
                    citations=valid_draft_cites[:2],
                )
            )

        def _strip_bad_tags(val: str) -> str:
            return _SOURCE_TAG_RE.sub(
                lambda m: m.group(0) if m.group(1).strip() in allowed_ids else "[Unverified source removed]",
                val,
            )

        updated_draft = draft_obj.model_copy(
            update={
                "clinical_impression": _strip_bad_tags(draft_obj.clinical_impression),
                "advice": [_strip_bad_tags(a) for a in draft_obj.advice],
                "medications": cleaned_meds,
                "citations": valid_draft_cites,
                "safety_alerts": alerts,
            }
        )
        return {
            "verified": len(unverified_sources) == 0,
            "unverified_sources": sorted(set(unverified_sources)),
            "draft": updated_draft,
            "alerts": alerts,
        }


_rag_lock = RLock()
_rag_singleton: Optional[HybridRagPipeline] = None


def get_hybrid_rag() -> HybridRagPipeline:
    global _rag_singleton
    with _rag_lock:
        if _rag_singleton is None:
            _rag_singleton = HybridRagPipeline()
        return _rag_singleton


def reset_hybrid_rag_for_tests(embed_fn: Optional[Callable[[str], List[float]]] = None) -> HybridRagPipeline:
    global _rag_singleton
    with _rag_lock:
        _rag_singleton = HybridRagPipeline(embed_fn=embed_fn)
        return _rag_singleton
