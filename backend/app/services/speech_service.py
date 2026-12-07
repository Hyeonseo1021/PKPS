"""Local speech-to-text for the alien call, backed by faster-whisper.

The model loads on the first transcription so the backend still starts (and every
other feature still works) when faster-whisper is not installed or the model has
not been downloaded yet. The first call downloads the model from Hugging Face.
"""

import io
import logging
import threading

from app.core.config import settings
from app.core.languages import normalize_language

logger = logging.getLogger("uvicorn.error")


class SpeechServiceError(Exception):
    def __init__(self, message: str, status_code: int = 503):
        super().__init__(message)
        self.status_code = status_code


_model = None
_model_lock = threading.Lock()


def _get_model():
    global _model
    if _model is not None:
        return _model
    with _model_lock:
        if _model is None:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise SpeechServiceError(
                    "음성 인식 모듈이 설치되지 않았습니다. backend 폴더에서 "
                    "'.\\.venv\\Scripts\\python.exe -m pip install -r requirements.txt'를 실행해 주세요."
                ) from exc
            _model = _load_model(WhisperModel)
    return _model


def _load_model(whisper_model_class):
    # "auto" picks CUDA when an NVIDIA GPU is present, which fails if the CUDA
    # runtime libraries (cuBLAS/cuDNN) are not installed, so fall back to CPU.
    attempts = [(settings.WHISPER_DEVICE, settings.WHISPER_COMPUTE_TYPE)]
    if settings.WHISPER_DEVICE != "cpu":
        attempts.append(("cpu", "int8"))
    last_error = None
    for device, compute_type in attempts:
        try:
            model = whisper_model_class(settings.WHISPER_MODEL, device=device, compute_type=compute_type)
            logger.info("Loaded Whisper model %s on %s (%s)", settings.WHISPER_MODEL, device, compute_type)
            return model
        except Exception as exc:  # download or runtime failure
            logger.exception("Failed to load Whisper model %s on %s", settings.WHISPER_MODEL, device)
            last_error = exc
    raise SpeechServiceError(
        f"음성 인식 모델({settings.WHISPER_MODEL})을 불러오지 못했습니다. "
        "처음 실행할 때는 인터넷 연결로 모델을 내려받아야 합니다. 자세한 원인은 logs/backend.log에 있습니다."
    ) from last_error


def _decode_audio(audio: bytes, sampling_rate: int = 16000):
    """Decode a recording to 16 kHz mono float32 samples.

    faster-whisper's own decoder passes an argument that newer PyAV releases
    removed, so decoding here keeps transcription working across PyAV versions.
    """
    import av
    import numpy as np

    resampler = av.AudioResampler(format="s16", layout="mono", rate=sampling_rate)
    chunks = []
    with av.open(io.BytesIO(audio), mode="r") as container:
        for frame in container.decode(audio=0):
            chunks.extend(resampled.to_ndarray() for resampled in resampler.resample(frame))
        chunks.extend(resampled.to_ndarray() for resampled in resampler.resample(None))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks, axis=1).reshape(-1).astype(np.float32) / 32768.0


def transcribe(audio: bytes, language: str | None) -> dict:
    """Transcribe recorded audio (webm/ogg/wav/mp3...) in the planet's language."""
    model = _get_model()
    language = normalize_language(language)
    try:
        samples = _decode_audio(audio)
        segments, info = model.transcribe(
            samples,
            language=language,
            vad_filter=True,
            beam_size=5,
        )
        # segments is a lazy generator: decoding happens while iterating.
        parts = [(segment.start, segment.end, segment.text.strip()) for segment in segments]
    except Exception as exc:
        logger.exception("Whisper transcription failed")
        raise SpeechServiceError("녹음을 받아쓰지 못했습니다. 다시 녹음해 주세요.", 422) from exc

    text = " ".join(part for _, _, part in parts if part).strip()
    return {
        "text": text,
        "language": language,
        # Recording length and the time actually spent speaking, for speaking feedback.
        "duration": round(float(info.duration), 2),
        "speechDuration": round(sum(end - start for start, end, _ in parts), 2),
    }
