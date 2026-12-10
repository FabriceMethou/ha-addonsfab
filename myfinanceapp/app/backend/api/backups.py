"""
Backups API endpoints
"""
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel
from pathlib import Path
import sys, os
import tempfile
import shutil
import logging
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from backup_manager import BackupManager
import data_export
from api.auth import get_current_user, User

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
#: The one backup manager: main.py's daily backup uses it too. Two of them each
#: kept their own list in memory and wrote it whole, so one dropped the other's.
backup_mgr = BackupManager(db_path=DB_PATH)

from deps import lazy_db
db = lazy_db   # built on first use; see backend/deps.py

logger = logging.getLogger(__name__)

NO_CLOUD = "Cloud backup not configured or not enabled"
NO_CLOUD_PASSWORD = "Set the WebDAV password in the add-on's settings in Home Assistant"


def cloud_manager():
    """The WebDAV copy set on the Cloud tab: (manager, None), or (None, why not)."""
    webdav_url = db.get_preference('cloud_webdav_url', '')
    if db.get_preference('cloud_enabled', 'false') != 'true' or not webdav_url:
        return None, NO_CLOUD
    password = os.getenv('WEBDAV_PASSWORD', '')
    if not password:
        return None, NO_CLOUD_PASSWORD
    from cloud_backup import WebDAVAdapter, CloudBackupManager
    adapter = WebDAVAdapter(webdav_url, db.get_preference('cloud_webdav_username', ''), password,
                            db.get_preference('cloud_webdav_path', '/backups/'))
    return CloudBackupManager(adapter), None


def daily_backup():
    """The automatic backup when one is due, sent to the cloud when that is on.

    Run at start and then every hour (main.py): it used to run at start only,
    so an add-on left running for weeks made no backup for weeks.
    """
    if not backup_mgr.should_auto_backup():
        return None
    record = backup_mgr.create_backup('auto', 'Daily automatic backup')
    if record:
        logger.info("Auto backup created: %s", record["filename"])
        try:
            cloud, _ = cloud_manager()
            if cloud and not cloud.sync_backup(record['path']):
                logger.warning("The automatic backup could not be sent to the cloud")
        except Exception as e:   # the local backup stands either way
            logger.warning("The automatic backup could not be sent to the cloud: %s", e)
    return record

class BackupCreate(BaseModel):
    backup_type: str = "manual"
    description: str = "Manual backup"

@router.get("/")
def list_backups(current_user: User = Depends(get_current_user)):
    """List all backups"""
    backups = backup_mgr.list_backups()
    return {"backups": backups}

@router.post("/")
def create_backup(backup: BackupCreate, current_user: User = Depends(get_current_user)):
    """Create new backup"""
    result = backup_mgr.create_backup(backup.backup_type, backup.description)
    if not result:
        raise HTTPException(status_code=400, detail="Failed to create backup - database file may not exist")
    return {"message": "Backup created", "backup": result}

@router.post("/{backup_id}/restore")
def restore_backup(backup_id: str, current_user: User = Depends(get_current_user)):
    """Restore from backup (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can restore backups")
    # Convert backup_id to int
    try:
        backup_id_int = int(backup_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid backup ID")

    try:
        success = backup_mgr.restore_backup(backup_id_int)
        if not success:
            raise HTTPException(status_code=400, detail="Failed to restore backup")
        # A backup from an older version gets this version's upgrades now,
        # not at the next restart.
        db._init_database()
        return {"message": "Backup restored successfully"}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error restoring backup: {str(e)}")

@router.delete("/{backup_id}")
def delete_backup(backup_id: str, current_user: User = Depends(get_current_user)):
    """Delete backup (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can delete backups")
    # Convert backup_id to int
    try:
        backup_id_int = int(backup_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid backup ID")

    success = backup_mgr.delete_backup(backup_id_int)
    if not success:
        raise HTTPException(status_code=404, detail="Backup not found or failed to delete")
    return {"message": "Backup deleted"}

@router.get("/export")
def export_all_data(request: Request, current_user: User = Depends(get_current_user)):
    """Everything entered in the app, as a zip of CSV files (data_export.py).

    Administrators only, like a backup download: it holds the whole household's
    data. A phone key is never an administrator, so it cannot fetch it.
    """
    if current_user is not None and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can download all the data")
    filename, content = data_export.build_export(DB_PATH, request.app.version)
    return Response(content=content, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/{backup_id}/download")
def download_backup(backup_id: str, current_user: User = Depends(get_current_user)):
    """Download backup file (admin only)"""
    # The other five backup endpoints all check this; the download did not,
    # so any authenticated user could pull the whole household database.
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can download backups")

    # Convert backup_id to int
    try:
        backup_id_int = int(backup_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid backup ID")

    # Find backup
    backup = next(
        (b for b in backup_mgr.metadata['backups'] if b['id'] == backup_id_int),
        None
    )

    if not backup:
        raise HTTPException(status_code=404, detail=f"Backup ID {backup_id} not found")

    backup_file = Path(backup['path'])

    # Prevent directory traversal attacks
    backup_dir = Path(backup_mgr.backup_dir).resolve()
    if not backup_file.resolve().is_relative_to(backup_dir):
        raise HTTPException(status_code=400, detail="Invalid backup path")

    if not backup_file.exists():
        raise HTTPException(status_code=404, detail="Backup file not found on disk")

    # Return file for download
    return FileResponse(
        path=str(backup_file),
        filename=backup_file.name,
        media_type='application/octet-stream'
    )

@router.post("/upload")
def upload_backup(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user)
):
    """Upload and import a backup file (admin only)"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can upload backups")
    # Validate file extension
    if not (file.filename.endswith('.db') or file.filename.endswith('.db.gz')):
        raise HTTPException(
            status_code=400,
            detail="Invalid file type. Only .db or .db.gz files are allowed"
        )

    # Save uploaded file to temporary location
    with tempfile.NamedTemporaryFile(delete=False, suffix=Path(file.filename).suffix) as temp_file:
        temp_path = temp_file.name
        shutil.copyfileobj(file.file, temp_file)

    try:
        # Import the backup
        backup_record = backup_mgr.import_backup(temp_path, file.filename)
        return {
            "message": "Backup uploaded and imported successfully",
            "backup": backup_record
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to import backup: {str(e)}")
    finally:
        # Clean up temporary file
        if os.path.exists(temp_path):
            os.unlink(temp_path)

@router.get("/settings")
def get_backup_settings(current_user: User = Depends(get_current_user)):
    """Get backup automation settings"""
    return {
        "settings": backup_mgr.metadata['settings'],
        "statistics": backup_mgr.get_backup_statistics()
    }

class BackupSettingsUpdate(BaseModel):
    auto_backup_enabled: bool = True
    retention_days: int = 30
    max_backups: int = 50
    compress_backups: bool = True

@router.put("/settings")
def update_backup_settings(
    settings: BackupSettingsUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update backup automation settings"""
    backup_mgr.update_settings(
        auto_backup_enabled=settings.auto_backup_enabled,
        retention_days=settings.retention_days,
        max_backups=settings.max_backups,
        compress_backups=settings.compress_backups
    )
    return {
        "message": "Settings updated successfully",
        "settings": backup_mgr.metadata['settings']
    }

@router.post("/cleanup")
def cleanup_old_backups(current_user: User = Depends(get_current_user)):
    """Manually trigger cleanup of old backups based on retention policy"""
    backup_mgr._cleanup_old_backups()
    return {
        "message": "Cleanup completed",
        "statistics": backup_mgr.get_backup_statistics()
    }

# Cloud Backup Endpoints

class CloudConfig(BaseModel):
    webdav_url: str
    username: str = ""
    remote_path: str = "/backups/"
    enabled: bool = True

@router.get("/cloud/config")
def get_cloud_config(current_user: User = Depends(get_current_user)):
    """Get WebDAV cloud backup configuration"""
    config = {
        'webdav_url': db.get_preference('cloud_webdav_url', ''),
        'username': db.get_preference('cloud_webdav_username', ''),
        'remote_path': db.get_preference('cloud_webdav_path', '/backups/'),
        'enabled': db.get_preference('cloud_enabled', 'false') == 'true',
    }

    return config

@router.put("/cloud/config")
def update_cloud_config(config: CloudConfig, current_user: User = Depends(get_current_user)):
    """Save WebDAV config (url, username, path). Password via WEBDAV_PASSWORD env var"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can manage cloud backups")

    db.set_preference('cloud_webdav_url', config.webdav_url)
    db.set_preference('cloud_webdav_username', config.username)
    db.set_preference('cloud_webdav_path', config.remote_path)
    db.set_preference('cloud_enabled', 'true' if config.enabled else 'false')

    return {
        "message": "Cloud backup configuration updated",
        "config": {
            'webdav_url': config.webdav_url,
            'username': config.username,
            'remote_path': config.remote_path,
            'enabled': config.enabled,
        }
    }

@router.get("/cloud/backups")
def list_cloud_backups(current_user: User = Depends(get_current_user)):
    """List remote backups on WebDAV server"""
    try:
        cloud, problem = cloud_manager()
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        return {
            "backups": cloud.list_cloud_backups(),
            "remote_path": db.get_preference('cloud_webdav_path', '/backups/'),
        }
    except HTTPException:
        raise
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="WebDAV client not installed. Install with: pip install webdavclient3"
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list cloud backups: {str(e)}")

@router.post("/cloud/{backup_id}/sync")
def sync_backup_to_cloud(backup_id: str, current_user: User = Depends(get_current_user)):
    """Upload a local backup to the cloud WebDAV server"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can manage cloud backups")

    # Convert backup_id to int
    try:
        backup_id_int = int(backup_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid backup ID")

    # Find backup
    backup = next(
        (b for b in backup_mgr.metadata['backups'] if b['id'] == backup_id_int),
        None
    )

    if not backup:
        raise HTTPException(status_code=404, detail=f"Backup ID {backup_id} not found")

    backup_file = Path(backup['path'])
    if not backup_file.exists():
        raise HTTPException(status_code=404, detail="Backup file not found on disk")

    try:
        cloud, problem = cloud_manager()
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        success = cloud.sync_backup(str(backup_file))

        if not success:
            raise HTTPException(status_code=500, detail="Failed to upload backup to cloud")

        return {
            "message": "Backup synced to cloud successfully",
            "backup_id": backup_id,
            "filename": backup_file.name
        }
    except HTTPException:
        raise
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="WebDAV client not installed. Install with: pip install webdavclient3"
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to sync backup to cloud: {str(e)}")
