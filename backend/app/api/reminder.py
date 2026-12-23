import subprocess

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import reminder_service
from app.services.reminder_service import ReminderError

router = APIRouter()


class ReminderSettings(BaseModel):
    enabled: bool
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


def _run(action):
    try:
        return action()
    except ReminderError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (OSError, TimeoutError, subprocess.SubprocessError) as exc:
        raise HTTPException(status_code=500, detail="Windows 예약 작업을 다루지 못했습니다.") from exc


@router.get("/")
def get_reminder():
    return _run(reminder_service.get_state)


@router.put("/")
def put_reminder(payload: ReminderSettings):
    return _run(lambda: reminder_service.set_state(payload.enabled, payload.time))


@router.post("/test")
def test_reminder():
    _run(reminder_service.show_now)
    return {"status": "shown"}
