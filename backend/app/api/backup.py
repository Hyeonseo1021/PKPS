"""Download a backup of the whole library, restore one, and see the automatic backups."""
import io
from datetime import datetime

from fastapi.concurrency import run_in_threadpool
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response

from app.core.config import settings
from app.services import backup_service
from app.services.backup_service import BackupError

router = APIRouter()


@router.get("/export")
def export_backup():
    data = backup_service.export_data()
    name = f"pkps-backup-{datetime.now().strftime('%Y%m%d-%H%M')}.zip"
    return Response(
        content=backup_service.build_zip(data),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.post("/import")
async def import_backup(file: UploadFile = File(...)):
    try:
        content = await file.read(settings.MAX_BACKUP_BYTES + 1)
    finally:
        await file.close()
    if len(content) > settings.MAX_BACKUP_BYTES:
        raise HTTPException(status_code=413, detail=f"백업 파일은 {settings.MAX_BACKUP_BYTES // (1024 * 1024)}MB 이하여야 합니다.")
    def work():
        data, assets = backup_service.read_zip(io.BytesIO(content))
        # Keep what is here now, in case the restore was a mistake.
        safety = backup_service.write_backup(prefix="before-restore")
        return {"restored": backup_service.restore(data, assets), "safetyBackup": safety.name}

    try:
        return await run_in_threadpool(work)
    except BackupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/status")
def backup_status():
    latest = backup_service.latest_backup()
    return {
        "folder": str(backup_service.backup_dir().resolve()),
        "keep": settings.BACKUP_KEEP,
        "latest": latest.name if latest else None,
        "latestAt": datetime.fromtimestamp(latest.stat().st_mtime).astimezone().isoformat() if latest else None,
    }


@router.post("/now")
def backup_now():
    path = backup_service.write_backup(prefix="manual")
    return {"file": path.name}
