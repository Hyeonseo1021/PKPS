from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="Backend API for PKPS (Orbital Knowledge Base)",
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify the exact frontend origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from app.api import planets, moons, records

app.include_router(planets.router, prefix="/api/planets", tags=["planets"])
app.include_router(moons.router, prefix="/api/moons", tags=["moons"])
app.include_router(records.router, prefix="/api/records", tags=["records"])

@app.get("/")
def read_root():
    return {"message": "Welcome to PKPS Backend API", "status": "ONLINE"}

@app.get("/health")
def health_check():
    return {"status": "ok"}
