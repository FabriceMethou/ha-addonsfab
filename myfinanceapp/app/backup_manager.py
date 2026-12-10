"""
Backup Manager Module
Handles automated backups, versioning, and restoration
"""
import shutil
import gzip
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, List, Optional
import sqlite3
import hashlib
import os
import logging
import tempfile
import threading

import paths
from finance_db.sql import OLDEST_SCHEMA, OLD_DATABASE

logger = logging.getLogger(__name__)


class BackupManager:
    """Manage database backups with versioning."""

    def __init__(self, db_path: str = None, backup_dir: str = None):
        """Both paths default to the absolute locations from paths.py.

        backup_dir in particular used to default to the relative "data/backups",
        and callers routinely passed db_path without it — which is how backups
        ended up written next to whatever directory the server was started from.
        """
        self.db_path = Path(db_path) if db_path is not None else paths.DB_PATH
        self.backup_dir = Path(backup_dir) if backup_dir is not None else paths.BACKUP_DIR
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        self.metadata_file = self.backup_dir / "backup_metadata.json"
        self.metadata = self._load_metadata()
        # The hourly automatic backup runs in its own thread, beside the Backup
        # page: one backup at a time, so two never take the same id.
        self._lock = threading.Lock()

    def _load_metadata(self) -> Dict:
        """Load backup metadata."""
        if self.metadata_file.exists():
            with open(self.metadata_file, 'r') as f:
                return json.load(f)
        return {
            'backups': [],
            'settings': {
                'auto_backup_enabled': True,
                'retention_days': 30,
                'max_backups': 50,
                'compress_backups': True,
                'last_auto_backup': None
            }
        }

    def _save_metadata(self):
        """Save backup metadata.

        Written beside the old file and swapped in: a power cut halfway through
        used to leave a cut-off file that stopped the add-on from starting.
        """
        temp = self.metadata_file.with_suffix('.json.tmp')
        with open(temp, 'w') as f:
            json.dump(self.metadata, f, indent=2, default=str)
        os.replace(temp, self.metadata_file)

    def _calculate_checksum(self, file_path: Path) -> str:
        """Calculate SHA256 checksum of file."""
        sha256 = hashlib.sha256()
        with open(file_path, 'rb') as f:
            for chunk in iter(lambda: f.read(4096), b''):
                sha256.update(chunk)
        return sha256.hexdigest()

    def _snapshot(self, dest: Path) -> None:
        """A consistent copy of the live database, taken through SQLite.

        Copying the file while the app writes to it could catch it half
        written, and leaves out whatever is still in the write-ahead log.
        """
        source = sqlite3.connect(self.db_path, timeout=30)
        target = sqlite3.connect(dest)
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()

    @staticmethod
    def _check_integrity(path: Path) -> None:
        """Refuse a file that is not a sound SQLite database, or one too old to open."""
        try:
            conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
            try:
                result = conn.execute("PRAGMA integrity_check").fetchone()[0]
                version = conn.execute("PRAGMA user_version").fetchone()[0]
            finally:
                conn.close()
        except sqlite3.DatabaseError as e:
            raise ValueError(f"The backup is not a readable database: {e}") from e
        if result != "ok":
            raise ValueError(f"The backup is damaged: {result}")
        if version < OLDEST_SCHEMA:
            raise ValueError(OLD_DATABASE)

    def _get_db_stats(self, db_path: Path = None) -> Dict:
        """Get database statistics."""
        db_path = Path(db_path) if db_path is not None else self.db_path
        if not db_path.exists():
            return {}

        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()

        stats = {}
        tables = ['transactions', 'accounts', 'envelopes', 'debts']

        for table in tables:
            try:
                cursor.execute(f"SELECT COUNT(*) FROM {table}")
                stats[table] = cursor.fetchone()[0]
            except Exception:
                stats[table] = 0

        conn.close()
        stats['file_size'] = db_path.stat().st_size
        return stats

    def create_backup(self, backup_type: str = "manual",
                      description: str = "") -> Optional[Dict]:
        """
        Create a backup of the database.
        backup_type: 'manual', 'auto', 'pre_restore', 'pre_repair'
        """
        with self._lock:
            return self._create_backup(backup_type, description)

    def _create_backup(self, backup_type: str, description: str) -> Optional[Dict]:
        if not self.db_path.exists():
            return None

        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_name = f"finance_backup_{timestamp}_{backup_type}"

        # The checksum and figures describe the snapshot itself, so a restore
        # checks against exactly what was saved.
        with tempfile.TemporaryDirectory(dir=self.backup_dir) as work:
            snapshot = Path(work) / "snapshot.db"
            self._snapshot(snapshot)
            original_checksum = self._calculate_checksum(snapshot)
            db_stats = self._get_db_stats(snapshot)

            if self.metadata['settings']['compress_backups']:
                backup_file = self.backup_dir / f"{backup_name}.db.gz"
                with open(snapshot, 'rb') as f_in:
                    with gzip.open(backup_file, 'wb', compresslevel=1) as f_out:
                        shutil.copyfileobj(f_in, f_out)
            else:
                backup_file = self.backup_dir / f"{backup_name}.db"
                shutil.copy2(snapshot, backup_file)

        # Create backup record
        backup_record = {
            'id': max((b['id'] for b in self.metadata['backups']), default=0) + 1,
            'filename': backup_file.name,
            'path': str(backup_file),
            'timestamp': datetime.now().isoformat(),
            'type': backup_type,
            'description': description,
            'size_bytes': backup_file.stat().st_size,
            'original_size': db_stats.get('file_size', 0),
            'checksum': original_checksum,
            'compressed': self.metadata['settings']['compress_backups'],
            'stats': db_stats
        }

        self.metadata['backups'].append(backup_record)

        if backup_type == 'auto':
            self.metadata['settings']['last_auto_backup'] = datetime.now().isoformat()

        self._save_metadata()
        self._cleanup_old_backups()
        return backup_record

    def restore_backup(self, backup_id: int) -> bool:
        """Restore database from a backup."""
        # Find backup
        backup = next(
            (b for b in self.metadata['backups'] if b['id'] == backup_id),
            None
        )

        if not backup:
            raise ValueError(f"Backup ID {backup_id} not found")

        backup_file = Path(backup['path'])
        if not backup_file.exists():
            raise FileNotFoundError(f"Backup file not found: {backup_file}")

        # Everything is checked on an unpacked copy before the live database is
        # touched. Restoring used to write over it first and compare afterwards,
        # so a damaged archive left the live data damaged too.
        with tempfile.TemporaryDirectory(dir=self.backup_dir) as work:
            candidate = Path(work) / "restore.db"
            try:
                if backup['compressed']:
                    with gzip.open(backup_file, 'rb') as f_in:
                        with open(candidate, 'wb') as f_out:
                            shutil.copyfileobj(f_in, f_out)
                else:
                    shutil.copy2(backup_file, candidate)
            except (OSError, EOFError) as e:
                raise ValueError(f"The backup file cannot be unpacked: {e}") from e
            if self._calculate_checksum(candidate) != backup['checksum']:
                raise ValueError("The backup file does not match its checksum: nothing was restored")
            self._check_integrity(candidate)

            self.create_backup('pre_restore', f"Before restoring backup #{backup_id}")

            # Into the live database through SQLite, so the connections the app
            # holds and its write-ahead log stay consistent.
            source = sqlite3.connect(candidate)
            target = sqlite3.connect(self.db_path, timeout=30)
            try:
                source.backup(target)
            finally:
                target.close()
                source.close()

        return True

    def list_backups(self, limit: int = 20) -> List[Dict]:
        """Get list of available backups."""
        backups = sorted(
            self.metadata['backups'],
            key=lambda x: x['timestamp'],
            reverse=True
        )
        return backups[:limit]

    def delete_backup(self, backup_id: int) -> bool:
        """Delete a specific backup."""
        # The lock: a backup saved at that instant would otherwise drop off the list.
        with self._lock:
            return self._delete_backup(backup_id)

    def _delete_backup(self, backup_id: int) -> bool:
        backup = next(
            (b for b in self.metadata['backups'] if b['id'] == backup_id),
            None
        )

        if not backup:
            return False

        # Delete file
        backup_file = Path(backup['path'])
        if backup_file.exists():
            backup_file.unlink()

        # Remove from metadata
        self.metadata['backups'] = [
            b for b in self.metadata['backups'] if b['id'] != backup_id
        ]
        self._save_metadata()

        return True

    def _cleanup_old_backups(self):
        """Remove old backups based on retention policy."""
        settings = self.metadata['settings']
        retention_days = settings['retention_days']
        max_backups = settings['max_backups']

        cutoff_date = datetime.now() - timedelta(days=retention_days)

        # Filter backups to keep
        backups_to_keep = []
        backups_to_delete = []

        for backup in self.metadata['backups']:
            backup_date = datetime.fromisoformat(backup['timestamp'])

            # Backups made by hand, uploaded or taken before a restore are
            # kept: only the age of automatic ones runs out.
            if backup['type'] in ['manual', 'imported', 'pre_restore']:
                backups_to_keep.append(backup)
            elif backup_date > cutoff_date:
                backups_to_keep.append(backup)
            else:
                backups_to_delete.append(backup)

        # Enforce max backup count (remove oldest auto backups first)
        if len(backups_to_keep) > max_backups:
            auto_backups = [b for b in backups_to_keep if b['type'] == 'auto']
            auto_backups.sort(key=lambda x: x['timestamp'])

            while len(backups_to_keep) > max_backups and auto_backups:
                oldest = auto_backups.pop(0)
                backups_to_keep.remove(oldest)
                backups_to_delete.append(oldest)

        # Delete files
        for backup in backups_to_delete:
            backup_file = Path(backup['path'])
            if backup_file.exists():
                backup_file.unlink()

        self.metadata['backups'] = backups_to_keep
        self._save_metadata()

    def should_auto_backup(self) -> bool:
        """Check if auto backup should run."""
        if not self.metadata['settings']['auto_backup_enabled']:
            return False

        last_backup = self.metadata['settings']['last_auto_backup']
        if not last_backup:
            return True

        last_backup_date = datetime.fromisoformat(last_backup)
        hours_since = (datetime.now() - last_backup_date).total_seconds() / 3600

        # Auto backup every 24 hours
        return hours_since >= 24

    def get_backup_statistics(self) -> Dict:
        """Get backup system statistics."""
        if not self.metadata['backups']:
            return {
                'total_backups': 0,
                'total_size': 0,
                'oldest_backup': None,
                'newest_backup': None
            }

        backups = self.metadata['backups']
        total_size = sum(b['size_bytes'] for b in backups)

        return {
            'total_backups': len(backups),
            'total_size': total_size,
            'total_size_mb': round(total_size / (1024 * 1024), 2),
            'oldest_backup': min(b['timestamp'] for b in backups),
            'newest_backup': max(b['timestamp'] for b in backups),
            'by_type': {
                'manual': len([b for b in backups if b['type'] == 'manual']),
                'auto': len([b for b in backups if b['type'] == 'auto']),
                'pre_restore': len([b for b in backups if b['type'] == 'pre_restore'])
            }
        }

    def update_settings(self, auto_backup_enabled: bool = True,
                        retention_days: int = 30,
                        max_backups: int = 50,
                        compress_backups: bool = True):
        """Update backup settings."""
        self.metadata['settings'].update({
            'auto_backup_enabled': auto_backup_enabled,
            'retention_days': retention_days,
            'max_backups': max_backups,
            'compress_backups': compress_backups
        })
        self._save_metadata()

    def export_backup(self, backup_id: int, export_path: str) -> str:
        """Export a backup to external location."""
        backup = next(
            (b for b in self.metadata['backups'] if b['id'] == backup_id),
            None
        )

        if not backup:
            raise ValueError(f"Backup ID {backup_id} not found")

        source = Path(backup['path'])
        dest = Path(export_path) / source.name

        shutil.copy2(source, dest)
        return str(dest)

    def import_backup(self, file_path: str, name: Optional[str] = None) -> Dict:
        """Import an external backup file.

        `name` is the file's name as uploaded: the upload route saves it under
        a temporary name first, which is all the list used to show.
        """
        source = Path(file_path)
        if not source.exists():
            raise FileNotFoundError(f"File not found: {file_path}")
        name = Path(name).name if name else source.name

        # Determine if compressed
        compressed = source.suffix == '.gz'

        # Only a sound database is kept: restoring one is the point of it.
        with tempfile.TemporaryDirectory(dir=self.backup_dir) as work:
            candidate = Path(work) / "upload.db"
            try:
                if compressed:
                    with gzip.open(source, 'rb') as f_in:
                        with open(candidate, 'wb') as f_out:
                            shutil.copyfileobj(f_in, f_out)
                else:
                    shutil.copy2(source, candidate)
            except (OSError, EOFError) as e:
                raise ValueError(f"The file cannot be unpacked: {e}") from e
            self._check_integrity(candidate)
            checksum = self._calculate_checksum(candidate)
            original_size = candidate.stat().st_size

        with self._lock:
            # Its own name each time: two uploads of "finance.db.gz" used to
            # share one file, and deleting either lost both.
            backup_id = max((b['id'] for b in self.metadata['backups']), default=0) + 1
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            dest = (self.backup_dir /
                    f"finance_backup_{timestamp}_imported_{backup_id}.db{'.gz' if compressed else ''}")
            shutil.copy2(source, dest)
            backup_record = {
                'id': backup_id,
                'filename': dest.name,
                'path': str(dest),
                'timestamp': datetime.now().isoformat(),
                'type': 'imported',
                'description': f"Imported from {name}",
                'size_bytes': dest.stat().st_size,
                'original_size': original_size,
                'checksum': checksum,
                'compressed': compressed,
                'stats': {}
            }
            self.metadata['backups'].append(backup_record)
            self._save_metadata()
        return backup_record

    def compare_backups(self, backup_id_old: int, backup_id_new: int) -> Dict:
        """Compare statistics between two backups."""
        backup_old = next(
            (b for b in self.metadata['backups'] if b['id'] == backup_id_old),
            None
        )
        backup_new = next(
            (b for b in self.metadata['backups'] if b['id'] == backup_id_new),
            None
        )

        if not backup_old or not backup_new:
            raise ValueError("One or both backups not found")

        old_stats = backup_old.get('stats', {})
        new_stats = backup_new.get('stats', {})

        comparison = {
            'old_backup': backup_old,
            'new_backup': backup_new,
            'changes': {}
        }

        # Compare each stat
        all_keys = set(old_stats.keys()) | set(new_stats.keys())
        for key in all_keys:
            old_val = old_stats.get(key, 0)
            new_val = new_stats.get(key, 0)
            if old_val != new_val:
                comparison['changes'][key] = {
                    'old': old_val,
                    'new': new_val,
                    'diff': new_val - old_val
                }

        return comparison

    def get_backup_timeline(self) -> List[Dict]:
        """Get backup history as timeline with changes."""
        backups = sorted(
            self.metadata['backups'],
            key=lambda x: x['timestamp']
        )

        timeline = []
        prev_stats = {}

        for backup in backups:
            current_stats = backup.get('stats', {})

            changes = {}
            for key in ['transactions', 'accounts', 'envelopes', 'debts']:
                old_val = prev_stats.get(key, 0)
                new_val = current_stats.get(key, 0)
                if old_val != new_val:
                    changes[key] = new_val - old_val

            timeline.append({
                'id': backup['id'],
                'timestamp': backup['timestamp'],
                'type': backup['type'],
                'changes': changes
            })

            prev_stats = current_stats

        return timeline