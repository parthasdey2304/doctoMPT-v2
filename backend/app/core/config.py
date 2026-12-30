import os
from typing import List
from pydantic import model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_ENV: str = os.getenv("APP_ENV", "development")

    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    GEMINI_LIVE_MODEL: str = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-flash-live")
    GEMINI_EMBEDDING_MODEL: str = os.getenv("GEMINI_EMBEDDING_MODEL", "models/text-embedding-004")

    # Primary Clinical Database & Object Storage
    DATABASE_URL: str = os.getenv("DATABASE_URL", "")
    S3_BUCKET: str = os.getenv("S3_BUCKET", "")

    # Neo4j Settings (optional in dev/test; LocalDrugMasterGraph used when unset)
    NEO4J_URI: str = os.getenv("NEO4J_URI", "")
    NEO4J_USERNAME: str = os.getenv("NEO4J_USERNAME", "")
    NEO4J_PASSWORD: str = os.getenv("NEO4J_PASSWORD", "")
    NEO4J_DATABASE: str = os.getenv("NEO4J_DATABASE", "neo4j")

    # Neo4j Vector Settings
    NEO4J_VECTOR_INDEX_NAME: str = os.getenv("NEO4J_VECTOR_INDEX_NAME", "medicine_embeddings")
    NEO4J_NODE_LABEL: str = os.getenv("NEO4J_NODE_LABEL", "Medicine")
    NEO4J_TEXT_PROPERTY: str = os.getenv("NEO4J_TEXT_PROPERTY", "details")
    NEO4J_EMBEDDING_PROPERTY: str = os.getenv("NEO4J_EMBEDDING_PROPERTY", "embedding")

    PORT: int = int(os.getenv("PORT", 8000))
    HOST: str = os.getenv("HOST", "0.0.0.0")

    # Security & JWT (no hardcoded fallbacks)
    API_SECRET_KEY: str = os.getenv("API_SECRET_KEY", "") or os.getenv("CLINICAL_CORE_API_KEY", "")
    JWT_SECRET: str = os.getenv("JWT_SECRET", "") or os.getenv("AUTH_JWT_SECRET", "")

    CORS_ORIGINS: List[str] = [
        "https://doctompt-v2.vercel.app",
        "https://docto-mpt.vercel.app",
        "https://doctompt.vercel.app",
        "http://localhost:3000",
    ]

    @model_validator(mode="after")
    def validate_runtime_security(self) -> "Settings":
        env = (self.APP_ENV or "development").strip().lower()
        if env == "production":
            # Strip localhost from production CORS unless explicitly injected via env
            self.CORS_ORIGINS = [
                origin for origin in self.CORS_ORIGINS if not origin.startswith("http://localhost")
            ]
            missing = []
            if not self.API_SECRET_KEY:
                missing.append("API_SECRET_KEY")
            if not self.JWT_SECRET:
                missing.append("JWT_SECRET")
            if not self.DATABASE_URL:
                missing.append("DATABASE_URL")
            if missing:
                raise ValueError(
                    f"Missing required production environment variables: {', '.join(missing)}"
                )
        return self

    class Config:
        env_file = ".env"
        extra = "allow"


settings = Settings()
