"""Images inserted into notes (sketches) are stored as files, not inside the record text."""

import uuid
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile, status

from app.core.config import settings

router = APIRouter()

# Magic bytes -> file extension. The extension we save under comes from the content, never the filename.
_SIGNATURES = {
    b"\x89PNG\r\n\x1a\n": "png",
    b"\xff\xd8\xff": "jpg",
    b"GIF87a": "gif",
    b"GIF89a": "gif",
}


def assets_dir() -> Path:
    path = Path(settings.ASSETS_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def detect_extension(content: bytes) -> str | None:
    for signature, extension in _SIGNATURES.items():
        if content.startswith(signature):
            return extension
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "webp"
    return None


@router.post("/", status_code=201)
async def upload_image(image: UploadFile = File(...)) -> dict:
    try:
        content = await image.read(settings.MAX_IMAGE_BYTES + 1)
    finally:
        await image.close()
    if len(content) > settings.MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"이미지는 {settings.MAX_IMAGE_BYTES // (1024 * 1024)}MB 이하여야 합니다.",
        )
    extension = detect_extension(content)
    if not extension:
        raise HTTPException(status_code=400, detail="PNG, JPEG, GIF, WebP 이미지만 넣을 수 있습니다.")
    name = f"{uuid.uuid4().hex}.{extension}"
    (assets_dir() / name).write_bytes(content)
    # A path, not a full address: notes keep working if the backend moves to another port.
    return {"url": f"/assets/{name}"}
