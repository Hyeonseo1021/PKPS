from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.core.config import settings
from app.services.ai_service import AIServiceError
from app.services.speech_service import SpeechServiceError
from app.db.neo4j_client import DatabaseUnavailable
from neo4j.exceptions import ServiceUnavailable, SessionExpired


@asynccontextmanager
async def lifespan(app: FastAPI):
    from app.services.backup_service import start_auto_backup
    stop = start_auto_backup()
    yield
    stop.set()
    # Leave the review reminder with today's last counts before the backend stops.
    from app.services.reminder_service import write_snapshot
    try:
        write_snapshot()
    except Exception:
        pass


app = FastAPI(
    lifespan=lifespan,
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="Backend API for PKPS (Orbital Knowledge Base)",
)

@app.exception_handler(AIServiceError)
async def ai_service_error_handler(request: Request, exc: AIServiceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})

@app.exception_handler(DatabaseUnavailable)
async def database_unavailable_handler(request: Request, exc: DatabaseUnavailable):
    return JSONResponse(status_code=503, content={"detail": str(exc)})

@app.exception_handler(ServiceUnavailable)
@app.exception_handler(SessionExpired)
async def database_lost_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=503, content={"detail": "데이터베이스(Neo4j) 연결이 끊겼습니다. Docker Desktop을 확인한 뒤 다시 시도해 주세요."})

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

from fastapi.staticfiles import StaticFiles

from app.api import alignment, assets, backup, capsules, concepts, crew, docking, exploration, expressions, imports, missions, moons, planets, practice, profiles, records, reminder, search, speech, status, talks, terms

app.include_router(planets.router, prefix="/api/planets", tags=["planets"])
app.include_router(moons.router, prefix="/api/moons", tags=["moons"])
app.include_router(records.router, prefix="/api/records", tags=["records"])
app.include_router(missions.router, prefix="/api/missions", tags=["missions"])
app.include_router(profiles.router, prefix="/api/profiles", tags=["profiles"])
app.include_router(speech.router, prefix="/api/speech", tags=["speech"])
app.include_router(terms.router, prefix="/api/terms", tags=["terms"])
app.include_router(practice.router, prefix="/api/practice", tags=["practice"])
app.include_router(assets.router, prefix="/api/assets", tags=["assets"])
app.include_router(search.router, prefix="/api/search", tags=["search"])
app.include_router(talks.router, prefix="/api/talks", tags=["talks"])
app.include_router(backup.router, prefix="/api/backup", tags=["backup"])
app.include_router(status.router, prefix="/api/status", tags=["status"])
app.include_router(reminder.router, prefix="/api/reminder", tags=["reminder"])
app.include_router(imports.router, prefix="/api/import", tags=["import"])
app.include_router(concepts.router, prefix="/api/concepts", tags=["concepts"])
app.include_router(exploration.router, prefix="/api/exploration", tags=["exploration"])
app.include_router(expressions.router, prefix="/api/expressions", tags=["expressions"])
app.include_router(crew.router, prefix="/api/crew", tags=["crew"])
app.include_router(capsules.router, prefix="/api/capsules", tags=["capsules"])
app.include_router(docking.router, prefix="/api/docking", tags=["docking"])
app.include_router(alignment.router, prefix="/api/alignment", tags=["alignment"])
app.mount("/assets", StaticFiles(directory=assets.assets_dir()), name="assets")

@app.get("/")
def read_root():
    return {"message": "Welcome to PKPS Backend API", "status": "ONLINE"}

@app.get("/health")
def health_check():
    return {"status": "ok"}
