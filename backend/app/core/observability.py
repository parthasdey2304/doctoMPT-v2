from __future__ import annotations

import json
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

logger = logging.getLogger("doctompt.observability")

_SENSITIVE_KEYS = {
    "patientname",
    "displayname",
    "fullname",
    "name",
    "transcript",
    "dialogue",
    "message",
    "text",
    "email",
    "phone",
    "mobile",
    "ip",
    "clientip",
    "useragent",
    "imagepreview",
    "filebase64",
    "imagebase64",
    "authorization",
    "token",
    "secret",
    "apikey",
    "password",
}

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_RE = re.compile(r"(?:\+?\d[\d\s\-()]{7,}\d)")
_IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_DATA_URL_RE = re.compile(r"data:[^;]+;base64,[A-Za-z0-9+/=]+", re.IGNORECASE)
_B64_BLOB_RE = re.compile(r"^[A-Za-z0-9+/=]{256,}$")


def redact_phi_string(value: str) -> str:
    if _B64_BLOB_RE.match(value.strip()):
        return "[REDACTED_BASE64_BLOB]"
    out = _DATA_URL_RE.sub("[REDACTED_BASE64]", value)
    out = _EMAIL_RE.sub("[REDACTED_EMAIL]", out)
    out = _IPV4_RE.sub("[REDACTED_IP]", out)
    out = _PHONE_RE.sub("[REDACTED_PHONE]", out)
    return out


def _is_sensitive_key(key: str) -> bool:
    normalized = re.sub(r"[^a-z0-9]", "", key.lower())
    return any(normalized == sk or normalized.endswith(sk) for sk in _SENSITIVE_KEYS)


def redact_phi(value: Any, depth: int = 0) -> Any:
    if depth > 8:
        return "[REDACTED_DEPTH]"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return redact_phi_string(value)
    if isinstance(value, list):
        return [redact_phi(item, depth + 1) for item in value]
    if isinstance(value, dict):
        redacted: Dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if _is_sensitive_key(key_str):
                redacted[key_str] = "[REDACTED_PHI]"
            else:
                redacted[key_str] = redact_phi(v, depth + 1)
        return redacted
    return "[REDACTED]"


_SPAN_SINK: List[Dict[str, Any]] = []


def emit_clinical_span(
    event_name: str,
    *,
    trace_id: Optional[str] = None,
    encounter_id: Optional[str] = None,
    channel: Optional[str] = None,
    model_version: Optional[str] = None,
    prompt_version: Optional[str] = None,
    rag_doc_ids: Optional[List[str]] = None,
    latency_ms: Optional[float] = None,
    token_usage: Optional[Dict[str, int]] = None,
    cost_usd: Optional[float] = None,
    status: str = "ok",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    resolved_trace_id = trace_id or str(uuid.uuid4())
    span = {
        "eventName": event_name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "traceId": resolved_trace_id,
        "spanId": uuid.uuid4().hex[:16],
        "attributes": {
            "trace_id": resolved_trace_id,
            "encounter_id": encounter_id,
            "channel": channel,
            "model_version": model_version,
            "prompt_version": prompt_version,
            "rag_doc_ids": list(rag_doc_ids or []),
            "latency_ms": latency_ms,
            "token_usage": redact_phi(token_usage) if token_usage else None,
            "cost_usd": cost_usd,
            "status": status,
            "metadata": redact_phi(metadata or {}),
        },
    }
    _SPAN_SINK.append(span)
    if len(_SPAN_SINK) > 500:
        _SPAN_SINK.pop(0)
    logger.info("otel_span=%s", json.dumps(span, default=str))
    return span


def get_recorded_spans() -> List[Dict[str, Any]]:
    return list(_SPAN_SINK)


def clear_recorded_spans() -> None:
    _SPAN_SINK.clear()
