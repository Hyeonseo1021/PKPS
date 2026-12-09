"""What is running: the database, the AI model, the embedding model and speech-to-text."""
import requests
from fastapi import APIRouter

from app.core.config import settings
from app.db.neo4j_client import neo4j_client
from app.services import speech_service
from app.services.search_service import search_service

router = APIRouter()


def _database() -> bool:
    try:
        with neo4j_client.get_session() as session:
            session.run("RETURN 1").consume()
        return True
    except Exception:
        return False


def _llm(provider: str) -> dict:
    if provider == "claude":
        return {"provider": "claude", "model": settings.CLAUDE_MODEL, "ready": bool(settings.ANTHROPIC_API_KEY),
                "problem": None if settings.ANTHROPIC_API_KEY else "ANTHROPIC_API_KEY가 없습니다."}
    base = settings.LM_STUDIO_URL.split("/chat/completions")[0].rstrip("/")
    try:
        response = requests.get(f"{base}/models", timeout=2)
        response.raise_for_status()
        ids = [item["id"] for item in response.json().get("data", [])]
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return {"provider": "lmstudio", "model": settings.LM_MODEL_NAME, "ready": False, "problem": "LM Studio 서버가 꺼져 있습니다."}
    ready = settings.LM_MODEL_NAME in ids or not ids
    return {"provider": "lmstudio", "model": settings.LM_MODEL_NAME, "ready": ready,
            "problem": None if ready else f"LM Studio에 {settings.LM_MODEL_NAME} 모델이 없습니다."}


@router.get("/")
def status() -> dict:
    llm = _llm(settings.LLM_PROVIDER)
    grading = _llm(settings.LLM_GRADING_PROVIDER) if settings.LLM_GRADING_PROVIDER and settings.LLM_GRADING_PROVIDER != settings.LLM_PROVIDER else None
    return {
        "database": _database(),
        "llm": llm,
        "grading": grading,
        "embedding": search_service.status().get("model"),
        "speech": {"model": settings.WHISPER_MODEL, "loaded": speech_service._model is not None},
    }
