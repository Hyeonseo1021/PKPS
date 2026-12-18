"""The expression notebook of a study-language planet."""
from fastapi import APIRouter, Header, Query

from app.services import expression_service

router = APIRouter()


@router.get("/")
def list_expressions(planet_id: str = Query(alias="planetId", min_length=1, max_length=64),
                     x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)) -> list[dict]:
    """Corrections from alien calls and presentation practice on this planet, newest first."""
    return expression_service.expressions(x_profile_id, planet_id)
