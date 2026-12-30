from __future__ import annotations

import hashlib
import os
import re
import uuid
from pathlib import Path
from threading import RLock
from typing import Any, Dict, Optional, Protocol, runtime_checkable

from app.core.config import settings
from app.schemas.clinical_core import MediaRef

_SAFE_KEY_RE = re.compile(r"[^a-zA-Z0-9._/-]+")


def _sanitize_prefix(prefix: str) -> str:
    cleaned = _SAFE_KEY_RE.sub("_", prefix.strip("/"))
    cleaned = cleaned.replace("..", "_")
    return cleaned or "media"


@runtime_checkable
class MediaStorageAdapter(Protocol):
    def put_bytes(
        self, data: bytes, mime_type: str, *, prefix: str = "media"
    ) -> MediaRef: ...
    def get_bytes(self, object_key: str) -> bytes: ...
    def get_presigned_url(
        self, object_key: str, *, expires_in_seconds: int = 900
    ) -> str: ...
    def health_status(self) -> Dict[str, Any]: ...


class LocalMediaStorage:
    """
    Deterministic local temporary object store for development and tests.
    Stores objects under `.clinical_media_tmp` and returns `{ objectKey, sha256, mimeType }`.
    """

    def __init__(self, root_dir: Optional[Path] = None) -> None:
        base = root_dir or Path(os.getcwd()) / ".clinical_media_tmp"
        self._root = base.resolve()
        self._root.mkdir(parents=True, exist_ok=True)

    def _resolve_safe_path(self, object_key: str) -> Path:
        clean_key = object_key.lstrip("/").replace("\\", "/")
        candidate = (self._root / clean_key).resolve()
        if self._root != candidate and self._root not in candidate.parents:
            raise ValueError("Invalid object_key path traversal detected")
        return candidate

    def put_bytes(
        self, data: bytes, mime_type: str, *, prefix: str = "media"
    ) -> MediaRef:
        digest = hashlib.sha256(data).hexdigest()
        ext = mime_type.split("/")[-1].split(";")[0].strip().lower() or "bin"
        ext = re.sub(r"[^a-z0-9]", "", ext) or "bin"
        safe_prefix = _sanitize_prefix(prefix)
        object_key = f"{safe_prefix}/{uuid.uuid4().hex}_{digest[:12]}.{ext}"
        target = self._resolve_safe_path(object_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return MediaRef(
            object_key=object_key,
            sha256=digest,
            mime_type=mime_type,
            size_bytes=len(data),
        )

    def get_bytes(self, object_key: str) -> bytes:
        target = self._resolve_safe_path(object_key)
        if not target.is_file():
            raise FileNotFoundError(f"Media object not found: {object_key}")
        return target.read_bytes()

    def get_presigned_url(
        self, object_key: str, *, expires_in_seconds: int = 900
    ) -> str:
        _ = self._resolve_safe_path(object_key)
        return f"local-media://{object_key}?expiresIn={expires_in_seconds}"

    def health_status(self) -> Dict[str, Any]:
        return {
            "mode": "local_media_tmp",
            "ready": self._root.exists(),
        }


class S3MediaStorage:
    """
    Production encrypted S3 object storage using boto3 SSE-KMS and pre-signed URLs.
    """

    def __init__(
        self,
        bucket: str,
        *,
        kms_key_id: Optional[str] = None,
        region_name: Optional[str] = None,
        client: Any = None,
    ) -> None:
        self._bucket = bucket
        self._kms_key_id = kms_key_id or os.getenv("S3_KMS_KEY_ID", "").strip() or None
        self._region_name = region_name or os.getenv("AWS_REGION", "ap-south-1")
        if client is not None:
            self._client = client
        else:
            import boto3

            self._client = boto3.client("s3", region_name=self._region_name)

    def put_bytes(
        self, data: bytes, mime_type: str, *, prefix: str = "media"
    ) -> MediaRef:
        digest = hashlib.sha256(data).hexdigest()
        ext = mime_type.split("/")[-1].split(";")[0].strip().lower() or "bin"
        ext = re.sub(r"[^a-z0-9]", "", ext) or "bin"
        safe_prefix = _sanitize_prefix(prefix)
        object_key = f"{safe_prefix}/{uuid.uuid4().hex}_{digest[:12]}.{ext}"

        put_kwargs: Dict[str, Any] = {
            "Bucket": self._bucket,
            "Key": object_key,
            "Body": data,
            "ContentType": mime_type,
            "ServerSideEncryption": "aws:kms",
            "Metadata": {"sha256": digest},
        }
        if self._kms_key_id:
            put_kwargs["SSEKMSKeyId"] = self._kms_key_id

        self._client.put_object(**put_kwargs)
        return MediaRef(
            object_key=object_key,
            sha256=digest,
            mime_type=mime_type,
            size_bytes=len(data),
        )

    def get_bytes(self, object_key: str) -> bytes:
        resp = self._client.get_object(Bucket=self._bucket, Key=object_key)
        return resp["Body"].read()

    def get_presigned_url(
        self, object_key: str, *, expires_in_seconds: int = 900
    ) -> str:
        return self._client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self._bucket, "Key": object_key},
            ExpiresIn=expires_in_seconds,
        )

    def health_status(self) -> Dict[str, Any]:
        return {
            "mode": "s3",
            "bucket": self._bucket,
            "ready": bool(self._bucket),
        }


_media_singleton: Optional[MediaStorageAdapter] = None
_media_lock = RLock()


def get_media_storage() -> MediaStorageAdapter:
    global _media_singleton
    with _media_lock:
        if _media_singleton is not None:
            return _media_singleton

        bucket = (getattr(settings, "S3_BUCKET", "") or "").strip()
        env = (getattr(settings, "APP_ENV", "development") or "development").strip().lower()

        if bucket:
            _media_singleton = S3MediaStorage(bucket)
            return _media_singleton

        if env in ("test", "development"):
            _media_singleton = LocalMediaStorage()
            return _media_singleton

        raise RuntimeError(
            "S3_BUCKET must be configured when APP_ENV=production; LocalMediaStorage is disabled."
        )


def reset_media_storage_for_tests(root_dir: Optional[Path] = None) -> LocalMediaStorage:
    global _media_singleton
    with _media_lock:
        _media_singleton = LocalMediaStorage(root_dir=root_dir)
        return _media_singleton
