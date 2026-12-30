import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.endpoints import router as api_router
from app.core.config import settings
from app.services.neo4j_service import neo4j_service
from app.storage import get_clinical_store, get_media_storage

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("doctompt_backend")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Initializing DoctoMPT Unified Clinical Core...")
    try:
        get_clinical_store()
        get_media_storage()
    except Exception as exc:
        logger.error("Clinical storage initialization failed: %s", exc)
        if (settings.APP_ENV or "").strip().lower() == "production":
            raise

    if settings.NEO4J_URI:
        try:
            neo4j_service.init_vector_store()
            logger.info("Neo4j vector store initialized successfully.")
        except Exception as exc:
            logger.warning("Neo4j startup notice: %s", exc)

    yield
    logger.info("Shutting down DoctoMPT Unified Clinical Core...")
    neo4j_service.close()


app = FastAPI(
    title="DoctoMPT Clinical Core API",
    description="Unified Clinical Core with Canonical Schemas, RBAC, PostgreSQL+pgvector, and S3 Media Storage",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-API-Key",
        "X-Actor-Token",
        "X-Request-ID",
        "X-Trace-Id",
    ],
)

app.include_router(api_router, prefix="/api")


@app.get("/health")
def health():
    store_health = {"mode": "unconfigured", "ready": False}
    media_health = {"mode": "unconfigured", "ready": False}
    try:
        store_health = get_clinical_store().health_status()
    except Exception:
        store_health = {"mode": "error", "ready": False}
    try:
        media_health = get_media_storage().health_status()
    except Exception:
        media_health = {"mode": "error", "ready": False}

    return {
        "status": "online" if store_health.get("ready") and media_health.get("ready") else "degraded",
        "service": "DoctoMPT-Clinical-Core",
        "version": "2.0.0",
        "dependencies": {
            "postgres": store_health,
            "neo4j": {"configured": bool(settings.NEO4J_URI)},
            "storage": media_health,
        },
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.HOST, port=settings.PORT, reload=True)
