from functools import cached_property
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    PROJECT_NAME: str = "PKPS Backend"
    ENVIRONMENT: str = "development"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024
    MAX_AI_INPUT_CHARS: int = 50_000
    # How much of one note, and of one answer, goes into a prompt. Sized for the local model's
    # 8192-token context with LM_MAX_TOKENS kept for the reply (Korean is about 0.66 tokens a
    # character). Raise both with a larger context or the Claude API.
    AI_NOTE_CHARS: int = Field(default=4500, ge=500, le=200_000)
    AI_ANSWER_CHARS: int = Field(default=2000, ge=200, le=50_000)
    
    # Neo4j Settings
    NEO4J_URI: str = "bolt://localhost:7687"
    NEO4J_USER: str = "neo4j"
    NEO4J_PASSWORD: str
    

    # AI Settings
    LM_STUDIO_URL: str = "http://localhost:1234/v1/chat/completions"
    LM_MODEL_NAME: str = "local-model"
    LM_MAX_TOKENS: int = Field(default=2048, ge=256, le=8192)
    # Seconds to wait for one local reply. Long enough for a full-length answer from a model on the CPU.
    LM_TIMEOUT: int = Field(default=150, ge=10, le=600)
    # Which model answers: "lmstudio" (local, default) or "claude" (Claude API, needs ANTHROPIC_API_KEY).
    # LLM_GRADING_PROVIDER, when set, is used only for grading (answers, recalls, talks), e.g. "claude"
    # for steadier scores while questions stay local. Embeddings always come from LM Studio.
    LLM_PROVIDER: Literal["lmstudio", "claude"] = "lmstudio"
    LLM_GRADING_PROVIDER: Literal["", "lmstudio", "claude"] = ""
    ANTHROPIC_API_KEY: str = ""
    CLAUDE_MODEL: str = "claude-sonnet-5-5"

    # Embedding model for "related records" and meaning search. Empty: the first multilingual
    # embedding model found in LM Studio (English-only ones such as nomic do not understand Korean).
    # With none, search and related records match words only.
    LM_EMBEDDING_MODEL: str = ""

    # Speech-to-text (faster-whisper). "small" balances accuracy and speed on CPU;
    # use "medium" or "large-v3" with a GPU (WHISPER_DEVICE=cuda) for better accuracy.
    WHISPER_MODEL: str = "small"
    WHISPER_DEVICE: str = "auto"
    WHISPER_COMPUTE_TYPE: str = "int8"
    MAX_AUDIO_BYTES: int = 25 * 1024 * 1024

    # Images inserted into notes (sketches) are saved here and served under /assets.
    ASSETS_DIR: str = "data/assets"
    MAX_IMAGE_BYTES: int = 5 * 1024 * 1024

    # Whole-library backups (zip): one automatic backup a day, the newest BACKUP_KEEP kept. 0 turns it off.
    BACKUP_DIR: str = "data/backups"
    BACKUP_KEEP: int = 14

    # Review reminder: due counts per day, written while the backend runs, read by the Windows
    # notification script (reminder.ps1) at the chosen time even when the app is closed.
    REMINDER_FILE: str = "data/review-due.json"
    MAX_BACKUP_BYTES: int = 500 * 1024 * 1024

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @cached_property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

settings = Settings()
