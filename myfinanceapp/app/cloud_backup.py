"""
Cloud Storage Integration for Backups
Supports multiple cloud providers
"""
from abc import ABC, abstractmethod
from pathlib import Path
from typing import List, Dict, Optional
import json
import os

import paths


class CloudStorageAdapter(ABC):
    """Abstract base class for cloud storage providers."""

    @abstractmethod
    def upload(self, local_path: str, remote_path: str) -> bool:
        pass

    @abstractmethod
    def download(self, remote_path: str, local_path: str) -> bool:
        pass

    @abstractmethod
    def list_files(self, prefix: str = "") -> List[str]:
        pass

    @abstractmethod
    def delete(self, remote_path: str) -> bool:
        pass


class WebDAVAdapter(CloudStorageAdapter):
    """
    WebDAV adapter for Nextcloud, ownCloud, etc.
    Requires: pip install webdavclient3
    """

    def __init__(self, url: str, username: str, password: str, base_path: str = "/"):
        try:
            from webdav3.client import Client
        except ImportError:
            raise ImportError("Install webdavclient3: pip install webdavclient3")

        options = {
            'webdav_hostname': url,
            'webdav_login': username,
            'webdav_password': password,
            'webdav_root': base_path
        }
        self.client = Client(options)

    def upload(self, local_path: str, remote_path: str) -> bool:
        try:
            self.client.upload_sync(remote_path=remote_path, local_path=local_path)
            return True
        except Exception as e:
            print(f"Upload failed: {e}")
            return False

    def download(self, remote_path: str, local_path: str) -> bool:
        try:
            self.client.download_sync(remote_path=remote_path, local_path=local_path)
            return True
        except Exception as e:
            print(f"Download failed: {e}")
            return False

    def list_files(self, prefix: str = "") -> List[str]:
        try:
            return self.client.list(prefix)
        except Exception:
            return []

    def delete(self, remote_path: str) -> bool:
        try:
            self.client.clean(remote_path)
            return True
        except Exception:
            return False


class CloudBackupManager:
    """Manage cloud backup operations."""

    def __init__(self, adapter: CloudStorageAdapter, config_path: str = None):
        self.adapter = adapter
        self.config_path = Path(config_path) if config_path is not None else paths.CLOUD_CONFIG
        self.config = self._load_config()

    def _load_config(self) -> Dict:
        if self.config_path.exists():
            with open(self.config_path, 'r') as f:
                return json.load(f)
        return {
            'sync_enabled': False,
            'auto_sync': False,
            'last_sync': None,
            'synced_backups': []
        }

    def _save_config(self):
        # Beside the old file, then swapped in, as backup_manager's list.
        temp = self.config_path.with_suffix('.json.tmp')
        with open(temp, 'w') as f:
            json.dump(self.config, f, indent=2, default=str)
        os.replace(temp, self.config_path)

    def sync_backup(self, backup_path: str) -> bool:
        """Upload a backup to cloud storage."""
        local_path = Path(backup_path)
        if not local_path.exists():
            return False

        remote_path = f"finance_backups/{local_path.name}"
        success = self.adapter.upload(str(local_path), remote_path)

        if success:
            from datetime import datetime
            now = datetime.now().isoformat()
            self.config['synced_backups'].append({
                'local': str(local_path),
                'remote': remote_path,
                'synced_at': now
            })
            self.config['last_sync'] = now
            self._save_config()

        return success

    def list_cloud_backups(self) -> List[str]:
        """List all backups in cloud storage."""
        return self.adapter.list_files("finance_backups/")
