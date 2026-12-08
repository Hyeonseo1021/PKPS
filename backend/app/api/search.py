from fastapi import APIRouter, Header, HTTPException, Query

from app.services.search_service import search_service

router = APIRouter()


@router.get("/")
def search(q: str = Query(min_length=1, max_length=200), limit: int = Query(default=20, ge=1, le=50),
           min_similarity: float | None = Query(default=None, ge=0, le=1),
           x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    """Records and glossary terms matching the words, plus records close in meaning when an embedding model is loaded."""
    return search_service.search(x_profile_id, q, limit, min_similarity)


@router.get("/status")
def status():
    """Which embedding model meaning search uses, and English-only ones that were skipped."""
    return search_service.status()


@router.get("/related/{record_id}")
def related(record_id: str, limit: int = Query(default=5, ge=1, le=20),
            min_similarity: float | None = Query(default=None, ge=0, le=1),
            x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    result = search_service.related(x_profile_id, record_id, limit, min_similarity)
    if result is None:
        raise HTTPException(status_code=404, detail="Knowledge record not found.")
    return result
