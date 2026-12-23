from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.languages import LANGUAGE_PATTERN
from app.services import speech_service

router = APIRouter()


@router.post("/transcribe")
async def transcribe_audio(
    audio: UploadFile = File(...),
    language: str = Form(default="ko", pattern=LANGUAGE_PATTERN),
):
    try:
        content = await audio.read(settings.MAX_AUDIO_BYTES + 1)
    finally:
        await audio.close()
    if len(content) > settings.MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"녹음은 {settings.MAX_AUDIO_BYTES // (1024 * 1024)}MB 이하여야 합니다. 조금 짧게 나눠서 말해 주세요.",
        )
    if not content:
        raise HTTPException(status_code=400, detail="녹음된 소리가 없습니다. 다시 녹음해 주세요.")

    # Transcribing (and the first model download) is slow: in a worker thread, so other requests are not held up.
    result = await run_in_threadpool(speech_service.transcribe, content, language)
    if not result["text"]:
        raise HTTPException(status_code=422, detail="말소리를 알아듣지 못했습니다. 마이크 가까이에서 다시 말해 주세요.")
    return result
