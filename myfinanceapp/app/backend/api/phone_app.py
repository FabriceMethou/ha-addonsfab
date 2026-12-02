"""
The phone app, served by this server so the phones update themselves.

An administrator uploads a new APK on the website; the server reads its
version from the file. The phone app asks /latest at start and once a day, and
offers the update; it downloads it from /download with its access key (both
are reads, so a phone key may) and checks the SHA-256 before installing.

Android installs an update only when it carries the same signature as the app
on the phone, so a wrongly signed upload fails on the phone, not here; the
package name is checked here.
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import paths
from apk_info import ApkError, apk_info
from api.auth import get_current_user, User

router = APIRouter()

PACKAGE = 'com.methou.myfinance'
MAX_BYTES = 200 * 1024 * 1024


def _dir():
    d = paths.DATA_DIR / 'phone-app'
    d.mkdir(parents=True, exist_ok=True)
    return d


def _meta() -> Optional[dict]:
    f = _dir() / 'latest.json'
    if not f.exists() or not (_dir() / 'myfinance.apk').exists():
        return None
    try:
        return json.loads(f.read_text())
    except ValueError:
        return None


@router.get("/latest")
def latest(current_user: User = Depends(get_current_user)):
    meta = _meta()
    return {"available": meta is not None, **(meta or {})}


@router.get("/download")
def download(current_user: User = Depends(get_current_user)):
    meta = _meta()
    if meta is None:
        raise HTTPException(status_code=404, detail="No phone app has been uploaded yet")
    return FileResponse(_dir() / 'myfinance.apk', media_type='application/vnd.android.package-archive',
                        filename=f"myfinance-{meta['version_name']}.apk")


@router.post("/upload")
def upload(file: UploadFile = File(...), current_user: User = Depends(get_current_user)):
    if current_user is not None and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can upload the phone app")

    fd, tmp = tempfile.mkstemp(suffix='.apk', dir=_dir())
    try:
        digest, size = hashlib.sha256(), 0
        with os.fdopen(fd, 'wb') as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise HTTPException(status_code=413, detail="The file is larger than 200 MB")
                digest.update(chunk)
                out.write(chunk)
        try:
            info = apk_info(tmp)
        except ApkError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if info['package'] != PACKAGE:
            raise HTTPException(status_code=400,
                                detail=f"This is not the MyFinance phone app ({info['package']})")
        if not info['version_code'] or not info['version_name']:
            raise HTTPException(status_code=400, detail="The app's version could not be read")
        current = _meta()
        if current and info['version_code'] < current['version_code']:
            raise HTTPException(status_code=400, detail=(
                f"Version {info['version_name']} is older than the one offered "
                f"({current['version_name']}): the phones would not install it"))

        shutil.move(tmp, _dir() / 'myfinance.apk')
        tmp = None
        meta = {
            'version_name': info['version_name'],
            'version_code': info['version_code'],
            'size': size,
            'sha256': digest.hexdigest(),
            'uploaded_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        }
        (_dir() / 'latest.json').write_text(json.dumps(meta))
        return meta
    finally:
        if tmp and os.path.exists(tmp):
            os.unlink(tmp)
