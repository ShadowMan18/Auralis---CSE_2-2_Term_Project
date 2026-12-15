import os
from pathlib import Path
import tempfile
from typing import Optional, Tuple

from sqlalchemy import delete as sa_delete, select

from database.db import get_db_connection, run_with_db_retry
from database.models import Recording, RecordingAudio
from storage.base import AudioStorage, compute_sha256_and_key, normalize_ext


class NeonStorage(AudioStorage):
    """AudioStorage implementation backed by Neon Postgres (recording_audio table)."""

    def __init__(self, cache_dir: Optional[Path] = None):
        self.cache_dir = Path(
            cache_dir
            or os.environ.get(
                'AURALIS_AUDIO_CACHE_DIR',
                str(Path(tempfile.gettempdir()) / 'auralis_audio_cache'),
            )
        )

    def _cache_path_for(self, key: str) -> Path:
        # key is guaranteed content-addressed "references/<2hex>/<sha256><ext>"
        safe_name = os.path.basename(key)
        return self.cache_dir / safe_name

    def save(
        self,
        data: bytes,
        ext: str,
        *,
        recording_id: Optional[int] = None,
        session=None,
    ) -> Tuple[str, str]:
        norm_ext = normalize_ext(ext)
        storage_key, sha256 = compute_sha256_and_key(data, norm_ext)
        fmt = norm_ext.lstrip('.')

        def _persist(db):
            rec_id = recording_id
            if rec_id is None:
                rec_id = db.scalar(
                    select(Recording.id).where(Recording.storage_key == storage_key)
                )
            if rec_id is None:
                raise ValueError(
                    f"Cannot store Neon audio without recording_id or matching Recording for {storage_key}"
                )
            existing = db.get(RecordingAudio, rec_id)
            if existing is None:
                db.add(RecordingAudio(recording_id=rec_id, data=data, format=fmt))
            else:
                existing.data = data
                existing.format = fmt

        if session is not None:
            _persist(session)
        else:
            def _run():
                with get_db_connection() as db:
                    _persist(db)
            run_with_db_retry(_run)

        return storage_key, sha256

    def read(self, key: str, *, session=None) -> bytes:
        def _fetch(db) -> bytes:
            row = db.execute(
                select(RecordingAudio.data)
                .join(Recording, Recording.id == RecordingAudio.recording_id)
                .where(Recording.storage_key == key)
            ).first()
            if row is None:
                raise FileNotFoundError(f"Audio not found for storage_key={key}")
            return bytes(row[0])

        if session is not None:
            return _fetch(session)
        return run_with_db_retry(lambda: self._read_with_new_session(_fetch))

    def _read_with_new_session(self, fn):
        with get_db_connection() as db:
            return fn(db)

    def open_path(self, key: str, *, session=None) -> Path:
        cache_path = self._cache_path_for(key)
        if cache_path.is_file() and cache_path.stat().st_size > 0:
            return cache_path

        data = self.read(key, session=session)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(dir=str(self.cache_dir), prefix='.tmp_', suffix=cache_path.suffix)
        tmp_path = Path(tmp_name)
        try:
            with os.fdopen(fd, 'wb') as f:
                f.write(data)
            tmp_path.replace(cache_path)
        except Exception:
            tmp_path.unlink(missing_ok=True)
            raise
        return cache_path

    def delete(self, key: str, *, session=None) -> None:
        cache_path = self._cache_path_for(key)
        cache_path.unlink(missing_ok=True)

        def _delete(db):
            rec_id = db.scalar(select(Recording.id).where(Recording.storage_key == key))
            if rec_id is not None:
                db.execute(
                    sa_delete(RecordingAudio).where(RecordingAudio.recording_id == rec_id)
                )

        if session is not None:
            _delete(session)
        else:
            def _run():
                with get_db_connection() as db:
                    _delete(db)
            run_with_db_retry(_run)
