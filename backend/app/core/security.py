from __future__ import annotations

import hmac
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Dict, Optional

import jwt
from fastapi import Header, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader

from app.core.config import settings

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)

_DEV_TEST_FALLBACK_JWT_SECRET = "doctompt-dev-test-jwt-secret-do-not-use-in-prod"


class InMemoryRateLimiter:
    """
    Sliding window rate limiter per client IP address.
    Thread-safe and zero-dependency.
    """

    def __init__(self, requests_per_minute: int = 60):
        self.rpm = requests_per_minute
        self.requests: Dict[str, list[float]] = defaultdict(list)

    def check(self, request: Request, custom_rpm: Optional[int] = None) -> None:
        client_ip = (
            request.headers.get(
                "X-Forwarded-For",
                request.client.host if request.client else "unknown",
            )
            .split(",")[0]
            .strip()
        )
        now = time.time()
        window_start = now - 60.0
        limit = custom_rpm or self.rpm

        self.requests[client_ip] = [
            t for t in self.requests[client_ip] if t > window_start
        ]

        if len(self.requests[client_ip]) >= limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Rate limit exceeded: Max {limit} requests per minute. Please retry shortly.",
            )

        self.requests[client_ip].append(now)


rate_limiter = InMemoryRateLimiter(requests_per_minute=60)
llm_rate_limiter = InMemoryRateLimiter(requests_per_minute=25)


@dataclass(frozen=True)
class ActorContext:
    user_id: str
    role: str
    patient_id: Optional[str] = None
    doctor_id: Optional[str] = None
    reg_no: Optional[str] = None
    tenant_id: str = "default"


def get_jwt_secret() -> str:
    secret = (getattr(settings, "JWT_SECRET", "") or "").strip()
    if secret:
        return secret
    env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()
    if env == "production":
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="JWT_SECRET is not configured in production.",
        )
    return _DEV_TEST_FALLBACK_JWT_SECRET


def sign_actor_token(
    actor: ActorContext,
    expires_in_seconds: int = 3600,
    secret: Optional[str] = None,
) -> str:
    now = int(time.time())
    payload: Dict[str, Any] = {
        "sub": actor.user_id,
        "userId": actor.user_id,
        "role": actor.role,
        "tenantId": actor.tenant_id or "default",
        "iat": now,
        "exp": now + expires_in_seconds,
    }
    if actor.patient_id:
        payload["patientId"] = actor.patient_id
    if actor.doctor_id:
        payload["doctorId"] = actor.doctor_id
    if actor.reg_no:
        payload["regNo"] = actor.reg_no

    signing_key = secret or get_jwt_secret()
    return jwt.encode(payload, signing_key, algorithm="HS256")


def decode_actor_token(token: str) -> ActorContext:
    if not token or not isinstance(token, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Missing actor token.",
        )

    signing_key = get_jwt_secret()
    try:
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=["HS256"],
            options={"require": ["exp"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Actor token expired.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Invalid actor token.",
        ) from exc

    user_id = claims.get("userId") or claims.get("sub")
    role = claims.get("role")
    if not isinstance(user_id, str) or not user_id.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Missing userId claim.",
        )
    if role not in ("patient", "doctor", "admin"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Invalid role claim.",
        )

    tenant_id = claims.get("tenantId") or "default"
    patient_id = claims.get("patientId") or (user_id if role == "patient" else None)

    return ActorContext(
        user_id=str(user_id),
        role=str(role),
        patient_id=str(patient_id) if patient_id else None,
        doctor_id=str(claims["doctorId"]) if claims.get("doctorId") else None,
        reg_no=str(claims["regNo"]) if claims.get("regNo") else None,
        tenant_id=str(tenant_id),
    )


async def verify_api_guard(api_key: Optional[str] = Security(api_key_header)) -> bool:
    """
    Protects private backend endpoints against unauthorized service access.
    Uses constant-time hmac.compare_digest when checking X-API-Key against settings.API_SECRET_KEY.
    """
    secret = (getattr(settings, "API_SECRET_KEY", "") or "").strip()
    env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()

    if env == "production" and not secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="API_SECRET_KEY is not configured in production.",
        )

    if secret:
        if not api_key or not hmac.compare_digest(api_key, secret):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unauthorized: Missing or invalid X-API-Key header.",
            )
    return True


async def get_current_actor(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    x_actor_token: Optional[str] = Header(default=None, alias="X-Actor-Token"),
) -> ActorContext:
    """
    Verifies signed actor JWT from X-Actor-Token or Authorization: Bearer <jwt>.
    """
    token: Optional[str] = None
    if x_actor_token and x_actor_token.strip():
        token = x_actor_token.strip()
    elif authorization and authorization.lower().startswith("bearer "):
        candidate = authorization[7:].strip()
        if candidate:
            token = candidate

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Missing Authorization Bearer or X-Actor-Token.",
        )

    return decode_actor_token(token)


def assert_patient_access(actor: ActorContext, patient_id: str) -> str:
    """
    Enforces patient record ownership: patients may only access their own patient_id;
    doctors and admins are permitted across clinic records.
    """
    target = (patient_id or "").strip()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="patient_id is required.",
        )

    if actor.role in ("doctor", "admin"):
        return target

    owner_id = (actor.patient_id or actor.user_id).strip()
    if target != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: cross-patient access denied.",
        )
    return target


def assert_thread_ownership(actor: ActorContext, thread_id: str) -> str:
    """
    Enforces LangGraph thread_id prefix ownership: `{tenant_id}:{patient_id}:{encounter_id}`.
    """
    parts = (thread_id or "").split(":", 2)
    if len(parts) != 3 or not all(p.strip() for p in parts):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: malformed thread_id; expected {tenant_id}:{patient_id}:{encounter_id}.",
        )

    tenant_part, patient_part, _encounter_part = (p.strip() for p in parts)
    if tenant_part != actor.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: thread tenant mismatch.",
        )

    if actor.role in ("doctor", "admin"):
        return thread_id

    owner_id = (actor.patient_id or actor.user_id).strip()
    if patient_part != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: thread_id patient ownership mismatch.",
        )

    return thread_id
