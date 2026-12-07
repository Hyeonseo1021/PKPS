from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.core.config import settings
from app.services.ai_service import AIServiceError
from app.services.speech_service import SpeechServiceError

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="Backend API for PKPS (Orbital Knowledge Base)",
)

@app.exception_handler(AIServiceError)
async def ai_service_error_handler(request: Request, exc: AIServiceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})

@app.exception_handler(SpeechServiceError)
async def speech_service_error_handler(request: Request, exc: SpeechServiceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "X-Profile-Id"],
)

from app.api import missions, moons, planets, practice, profiles, records, speech, terms

app.include_router(planets.router, prefix="/api/planets", tags=["planets"])
app.include_router(moons.router, prefix="/api/moons", tags=["moons"])
app.include_router(records.router, prefix="/api/records", tags=["records"])
app.include_router(missions.router, prefix="/api/missions", tags=["missions"])
app.include_router(profiles.router, prefix="/api/profiles", tags=["profiles"])
app.include_router(speech.router, prefix="/api/speech", tags=["speech"])
app.include_router(terms.router, prefix="/api/terms", tags=["terms"])
app.include_router(practice.router, prefix="/api/practice", tags=["practice"])

@app.get("/")
def read_root():
    return {"message": "Welcome to PKPS Backend API", "status": "ONLINE"}

@app.get("/health")
def health_check():
    return {"status": "ok"}
