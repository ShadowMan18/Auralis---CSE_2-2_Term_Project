from datetime import date, datetime, timezone
from io import BytesIO
import logging
import os
from pathlib import Path
import re
import tempfile
from typing import Any, Iterable, Optional

import librosa
import numpy as np
import soundfile as sf
from sqlalchemy import delete as sa_delete, func, insert, or_, select, update as sa_update
from sqlalchemy.exc import IntegrityError

from database.db import get_db_connection, run_with_db_retry
from database.models import (
    Fingerprint,
    FingerprintConfig,
    LibraryVersion,
    Recording,
    RecordingAudio,
    Species,
    User,
)
from processor.audio_processing.reference_pipeline import (
    current_fingerprint_config_dict,
    extract_recording_fingerprints,
)
from storage import compute_sha256_and_key, get_storage

logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {'.wav', '.flac', '.mp3', '.ogg', '.m4a'}
DEFAULT_MAX_REFERENCE_FILE_BYTES = 10 * 1024 * 1024  # 10 MB

AUDIO_MIME_TYPES = {
    'flac': 'audio/flac',
    'wav': 'audio/wav',
    'mp3': 'audio/mpeg',
    'ogg': 'audio/ogg',
    'm4a': 'audio/mp4',
}


class FingerprintConfigMismatchError(RuntimeError):
    """Raised when DB fingerprint_config differs from current pipeline_config."""


def get_max_reference_file_bytes() -> int:
    raw = os.environ.get('MAX_REFERENCE_FILE_BYTES')
    if raw:
        return int(raw)
    mb = os.environ.get('MAX_REFERENCE_FILE_MB')
    if mb:
        return int(float(mb) * 1024 * 1024)
    return DEFAULT_MAX_REFERENCE_FILE_BYTES


def reference_name_for(species_slug: str, seq_no: int) -> str:
    return f"{species_slug}_{seq_no:03d}"


def _sanitize_text(val: Optional[str], max_len: int, field_name: str) -> Optional[str]:
    if val is None:
        return None
    # Strip control characters except newlines/tabs in notes
    cleaned = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', '', str(val)).strip()
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        raise ValueError(f"{field_name} exceeds maximum length of {max_len} characters.")
    return cleaned


def _parse_recorded_at(raw: Optional[str]) -> Optional[date]:
    if raw is None or not str(raw).strip():
        return None
    try:
        return date.fromisoformat(str(raw).strip())
    except ValueError:
        raise ValueError("recorded_at must be an ISO date (YYYY-MM-DD).")


def _bump_library_version(db) -> int:
    row = db.get(LibraryVersion, 1)
    if row is None:
        row = LibraryVersion(id=1, version=1)
        db.add(row)
        db.flush()
        return 1
    row.version = int(row.version or 0) + 1
    db.flush()
    return int(row.version)


def ensure_or_verify_fingerprint_config(db, *, allow_create: bool = True) -> dict[str, Any]:
    """Ensure stored fingerprint_config matches current pipeline_config settings."""
    current = current_fingerprint_config_dict()
    row = db.get(FingerprintConfig, 1)
    if row is None:
        if allow_create:
            row = FingerprintConfig(id=1, version=1, config_json=current)
            db.add(row)
            db.flush()
        return {'version': 1, 'config': current}

    if row.config_json != current:
        msg = (
            "Fingerprint configuration mismatch: stored hashes in Neon were generated with "
            "different DSP/extractor settings than current pipeline_config.py. Run the "
            "'rebuild fingerprints' operation before ingesting new recordings."
        )
        logger.error(msg)
        raise FingerprintConfigMismatchError(msg)

    return {'version': int(row.version), 'config': row.config_json}


def _bulk_insert_fingerprints(db, rec_id: int, variant_fingerprints: dict) -> int:
    rows = []
    for variant_label, fp_list in variant_fingerprints.items():
        for h, anchor_time in fp_list:
            rows.append((rec_id, variant_label, int(h), int(anchor_time)))

    if not rows:
        return 0

    dialect_name = db.bind.dialect.name if db.bind is not None else ''
    if dialect_name == 'postgresql':
        sa_conn = db.connection()
        raw_conn = getattr(sa_conn.connection, 'driver_connection', None) or sa_conn.connection
        if hasattr(raw_conn, 'cursor'):
            with raw_conn.cursor() as cur:
                if hasattr(cur, 'copy'):
                    with cur.copy(
                        "COPY fingerprints (recording_id, variant_label, hash, anchor_time) FROM STDIN"
                    ) as copy:
                        for row in rows:
                            copy.write_row(row)
                    return len(rows)

    db.execute(
        insert(Fingerprint),
        [
            {
                'recording_id': r_id,
                'variant_label': v_lbl,
                'hash': h,
                'anchor_time': t,
            }
            for r_id, v_lbl, h, t in rows
        ],
    )
    return len(rows)


def decode_and_prepare_audio(
    raw_bytes: bytes,
    original_filename: str,
    *,
    force_no_reencode: bool = False,
) -> dict[str, Any]:
    """Validate audio bytes via decoding and convert lossless WAV -> FLAC."""
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")

    max_bytes = get_max_reference_file_bytes()
    if len(raw_bytes) > max_bytes:
        raise ValueError(
            f"File size ({len(raw_bytes)} bytes) exceeds limit of {max_bytes} bytes."
        )

    safe_name = os.path.basename(original_filename or 'upload').strip() or 'upload'
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}"
        )

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp_path = Path(tmp.name)
            tmp.write(raw_bytes)

        # Validate actual audio decoding (try soundfile first like AudioDecoder,
        # then fall back to librosa.load for containers such as .m4a).
        try:
            pcm_samples, native_sr = sf.read(str(tmp_path), always_2d=False)
            if pcm_samples is None or pcm_samples.size == 0 or not native_sr or native_sr <= 0:
                raise ValueError("File decoded to empty audio.")
            n_frames = int(pcm_samples.shape[0])
            samples_for_fallback = None
        except Exception as sf_exc:
            if isinstance(sf_exc, ValueError) and "empty audio" in str(sf_exc):
                raise
            samples_for_fallback, native_sr = librosa.load(str(tmp_path), sr=None, mono=False)
            if samples_for_fallback is None or samples_for_fallback.size == 0 or not native_sr or native_sr <= 0:
                raise ValueError("File decoded to empty audio.")
            n_frames = int(samples_for_fallback.shape[-1])
            pcm_samples = (
                samples_for_fallback.T if samples_for_fallback.ndim > 1 else samples_for_fallback
            )

        duration_s = float(n_frames) / float(native_sr)
        if duration_s <= 0.0:
            raise ValueError("Audio duration must be positive.")

        if ext == '.wav' and not force_no_reencode:
            buf = BytesIO()
            sf.write(buf, pcm_samples, int(native_sr), format='FLAC')
            stored_bytes = buf.getvalue()
            stored_ext = '.flac'
            stored_format = 'flac'
        else:
            stored_bytes = raw_bytes
            stored_ext = ext
            stored_format = ext.lstrip('.')

        return {
            'stored_bytes': stored_bytes,
            'stored_ext': stored_ext,
            'stored_format': stored_format,
            'duration_s': round(duration_s, 4),
            'sample_rate': int(native_sr),
            'size_bytes': len(stored_bytes),
            'original_name': safe_name[:255],
        }
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Invalid or corrupted audio file: {exc}") from exc
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)


def _serialize_recording(
    rec: Recording,
    species_slug: str,
    species_name: str,
    uploader_name: Optional[str] = None,
) -> dict[str, Any]:
    return {
        'id': rec.id,
        'reference_name': reference_name_for(species_slug, rec.seq_no),
        'species_id': rec.species_id,
        'species_slug': species_slug,
        'species_name': species_name,
        'seq_no': rec.seq_no,
        'storage_key': rec.storage_key,
        'sha256': rec.sha256,
        'display_name': rec.display_name,
        'original_name': rec.original_name,
        'notes': rec.notes,
        'source': rec.source,
        'license': rec.license,
        'location': rec.location,
        'recorded_at': rec.recorded_at.isoformat() if rec.recorded_at else None,
        'duration_s': rec.duration_s,
        'sample_rate': rec.sample_rate,
        'format': rec.format,
        'size_bytes': rec.size_bytes,
        'uploaded_by': rec.uploaded_by,
        'uploaded_by_name': uploader_name,
        'created_at': rec.created_at.isoformat() if rec.created_at else None,
        'updated_at': rec.updated_at.isoformat() if rec.updated_at else None,
        'cnn_trained': bool(rec.cnn_trained),
        'cnn_trained_at': rec.cnn_trained_at.isoformat() if rec.cnn_trained_at else None,
        'cnn_model_version': rec.cnn_model_version,
    }


def _next_seq_no_for_species(db, species_id: int) -> int:
    # Lock the species row to serialize concurrent uploads for the same species
    db.execute(select(Species.id).where(Species.id == species_id).with_for_update()).first()
    max_seq = db.scalar(select(func.max(Recording.seq_no)).where(Recording.species_id == species_id))
    return int(max_seq or 0) + 1


def ingest_single_recording(
    *,
    species_id: int,
    raw_bytes: bytes,
    original_filename: str,
    display_name: Optional[str] = None,
    notes: Optional[str] = None,
    source: Optional[str] = None,
    license_str: Optional[str] = None,
    location: Optional[str] = None,
    recorded_at: Optional[str] = None,
    uploaded_by: Optional[int] = None,
    seq_no_override: Optional[int] = None,
    force_no_reencode: bool = False,
    cnn_trained: bool = False,
    cnn_trained_at: Optional[datetime] = None,
    cnn_model_version: Optional[str] = None,
    storage=None,
    update_live_matcher: bool = True,
) -> dict[str, Any]:
    """Validate, fingerprint, and persist one recording in a single transaction."""
    storage = storage or get_storage()

    try:
        clean_notes = _sanitize_text(notes, 2000, 'notes')
        clean_source = _sanitize_text(source, 300, 'source')
        clean_license = _sanitize_text(license_str, 200, 'license')
        clean_location = _sanitize_text(location, 300, 'location')
        parsed_date = _parse_recorded_at(recorded_at)
        prepared = decode_and_prepare_audio(
            raw_bytes, original_filename, force_no_reencode=force_no_reencode
        )
    except ValueError as exc:
        return {'filename': original_filename, 'status': 'rejected', 'error': str(exc)}

    try:
        explicit_display = _sanitize_text(display_name, 200, 'display_name')
    except ValueError as exc:
        return {'filename': original_filename, 'status': 'rejected', 'error': str(exc)}

    stored_bytes = prepared['stored_bytes']
    storage_key, sha256 = compute_sha256_and_key(stored_bytes, prepared['stored_ext'])

    # Pre-check duplicate sha256 & species existence before expensive fingerprinting
    def _precheck():
        with get_db_connection() as db:
            sp = db.get(Species, species_id)
            if sp is None:
                return None, None
            ensure_or_verify_fingerprint_config(db, allow_create=False)
            dup = db.scalar(select(Recording).where(Recording.sha256 == sha256))
            if dup is not None:
                dup_sp = db.get(Species, dup.species_id)
                return sp, _serialize_recording(
                    dup, dup_sp.slug if dup_sp else '', dup_sp.name if dup_sp else ''
                )
            return sp, None

    try:
        sp_obj, dup_record = run_with_db_retry(_precheck)
    except FingerprintConfigMismatchError as exc:
        return {'filename': original_filename, 'status': 'rejected', 'error': str(exc)}

    if sp_obj is None:
        return {'filename': original_filename, 'status': 'rejected', 'error': 'Species not found.'}
    if dup_record is not None:
        return {
            'filename': original_filename,
            'status': 'duplicate',
            'message': f"Duplicate audio (matches existing {dup_record['reference_name']}).",
            'recording': dup_record,
        }

    # Compute DSP fingerprints using the canonical pipeline
    try:
        variant_fps = extract_recording_fingerprints(BytesIO(stored_bytes), label_hint=sp_obj.slug)
    except Exception as exc:
        logger.exception("Fingerprinting failed for '%s'", prepared['original_name'])
        return {
            'filename': original_filename,
            'status': 'rejected',
            'error': f"Failed to extract audio fingerprints: {exc}",
        }

    # Persist atomically in ONE transaction, retrying seq_no assignment on unique collision
    max_attempts = 4
    last_error = None
    for attempt in range(1, max_attempts + 1):
        try:
            def _commit_tx():
                with get_db_connection() as db:
                    ensure_or_verify_fingerprint_config(db, allow_create=True)
                    dup = db.scalar(select(Recording).where(Recording.sha256 == sha256))
                    if dup is not None:
                        dup_sp = db.get(Species, dup.species_id)
                        return 'duplicate', _serialize_recording(
                            dup, dup_sp.slug if dup_sp else '', dup_sp.name if dup_sp else ''
                        ), None

                    seq_no = (
                        int(seq_no_override)
                        if seq_no_override is not None
                        else _next_seq_no_for_species(db, species_id)
                    )
                    ref_name = reference_name_for(sp_obj.slug, seq_no)
                    rec = Recording(
                        species_id=species_id,
                        seq_no=seq_no,
                        storage_key=storage_key,
                        sha256=sha256,
                        display_name=explicit_display or ref_name,
                        original_name=prepared['original_name'],
                        notes=clean_notes,
                        source=clean_source,
                        license=clean_license,
                        location=clean_location,
                        recorded_at=parsed_date,
                        duration_s=prepared['duration_s'],
                        sample_rate=prepared['sample_rate'],
                        format=prepared['stored_format'],
                        size_bytes=prepared['size_bytes'],
                        uploaded_by=uploaded_by,
                        cnn_trained=bool(cnn_trained),
                        cnn_trained_at=cnn_trained_at if cnn_trained else None,
                        cnn_model_version=cnn_model_version if cnn_trained else None,
                    )
                    db.add(rec)
                    db.flush()

                    storage.save(
                        stored_bytes,
                        prepared['stored_ext'],
                        recording_id=rec.id,
                        session=db,
                    )
                    _bulk_insert_fingerprints(db, rec.id, variant_fps)
                    _bump_library_version(db)
                    db.flush()

                    uploader_name = None
                    if uploaded_by is not None:
                        u = db.get(User, uploaded_by)
                        uploader_name = u.name if u else None
                    return 'created', _serialize_recording(
                        rec, sp_obj.slug, sp_obj.name, uploader_name=uploader_name
                    ), rec.id

            outcome, rec_data, rec_id = run_with_db_retry(_commit_tx)
            if outcome == 'duplicate':
                return {
                    'filename': original_filename,
                    'status': 'duplicate',
                    'message': f"Duplicate audio (matches existing {rec_data['reference_name']}).",
                    'recording': rec_data,
                }

            if update_live_matcher and rec_id is not None:
                try:
                    from processor.services import processor as proc_svc

                    proc_svc.add_recording_to_live_matcher(rec_id, sp_obj.slug, variant_fps)
                except Exception:
                    logger.exception("Live matcher update failed after DB commit for rec_id=%s", rec_id)

            return {
                'filename': original_filename,
                'status': 'created',
                'recording': rec_data,
            }
        except IntegrityError as exc:
            last_error = exc
            if seq_no_override is not None:
                return {
                    'filename': original_filename,
                    'status': 'rejected',
                    'error': f"Sequence number {seq_no_override} already exists for species '{sp_obj.slug}'.",
                }
            if attempt == max_attempts:
                break
        except FingerprintConfigMismatchError as exc:
            return {'filename': original_filename, 'status': 'rejected', 'error': str(exc)}
        except Exception as exc:
            logger.exception("Failed to store recording '%s'", original_filename)
            return {'filename': original_filename, 'status': 'rejected', 'error': str(exc)}

    return {
        'filename': original_filename,
        'status': 'rejected',
        'error': f"Failed to assign unique sequence number: {last_error}",
    }


def upload_recordings_batch(
    *,
    files: list,
    species_id: int,
    display_names: Optional[list[Optional[str]]] = None,
    notes: Optional[str] = None,
    source: Optional[str] = None,
    license_str: Optional[str] = None,
    location: Optional[str] = None,
    recorded_at: Optional[str] = None,
    uploaded_by: Optional[int] = None,
) -> tuple[dict[str, Any], int]:
    if not files:
        return {'error': 'No audio files provided.'}, 400

    # Verify config mismatch upfront so a mismatched deployment fails clearly
    try:
        def _check():
            with get_db_connection() as db:
                sp = db.get(Species, species_id)
                if sp is None:
                    return False
                ensure_or_verify_fingerprint_config(db, allow_create=False)
                return True

        sp_exists = run_with_db_retry(_check)
    except FingerprintConfigMismatchError as exc:
        return {'error': str(exc)}, 409

    if not sp_exists:
        return {'error': 'Selected species not found.'}, 404

    results = []
    counts = {'created': 0, 'duplicate': 0, 'rejected': 0}

    for idx, file_storage in enumerate(files):
        fname = getattr(file_storage, 'filename', None) or f'file_{idx + 1}'
        try:
            raw_bytes = file_storage.read()
        except Exception as exc:
            res = {'filename': fname, 'status': 'rejected', 'error': f"Failed to read upload: {exc}"}
            results.append(res)
            counts['rejected'] += 1
            continue

        d_name = None
        if display_names and idx < len(display_names):
            d_name = display_names[idx]

        res = ingest_single_recording(
            species_id=species_id,
            raw_bytes=raw_bytes,
            original_filename=fname,
            display_name=d_name,
            notes=notes,
            source=source,
            license_str=license_str,
            location=location,
            recorded_at=recorded_at,
            uploaded_by=uploaded_by,
        )
        results.append(res)
        counts[res['status']] = counts.get(res['status'], 0) + 1

    return {'results': results, 'summary': counts}, 200


def list_recordings(
    *,
    page: int = 1,
    page_size: int = 20,
    species_id: Optional[int] = None,
    cnn_trained: Optional[str] = None,
    fmt: Optional[str] = None,
    q: Optional[str] = None,
    sort_by: str = 'created_at',
    sort_dir: str = 'desc',
) -> tuple[dict[str, Any], int]:
    page = max(1, page)
    page_size = max(1, min(page_size, 100))

    def _run():
        with get_db_connection() as db:
            stmt = (
                select(Recording, Species.slug, Species.name, User.name)
                .join(Species, Species.id == Recording.species_id)
                .outerjoin(User, User.user_id == Recording.uploaded_by)
            )
            count_stmt = (
                select(func.count(Recording.id))
                .join(Species, Species.id == Recording.species_id)
            )

            filters = []
            if species_id is not None:
                filters.append(Recording.species_id == species_id)
            if cnn_trained in ('true', 'false', 'yes', 'no'):
                flag = cnn_trained in ('true', 'yes')
                filters.append(Recording.cnn_trained.is_(flag))
            if fmt:
                filters.append(Recording.format == fmt.strip().lower())
            if q and q.strip():
                term = q.strip()
                like_term = f"%{term}%"
                search_clauses = [
                    Recording.display_name.ilike(like_term),
                    Recording.original_name.ilike(like_term),
                    Recording.source.ilike(like_term),
                    Species.slug.ilike(like_term),
                    Species.name.ilike(like_term),
                ]
                # Match reference_name like "cat_003" or "great_hornbill_003"
                if '_' in term:
                    parts = term.rsplit('_', 1)
                    if parts[1].isdigit():
                        search_clauses.append(
                            (Species.slug == parts[0].lower())
                            & (Recording.seq_no == int(parts[1]))
                        )
                filters.append(or_(*search_clauses))

            for f in filters:
                stmt = stmt.where(f)
                count_stmt = count_stmt.where(f)

            sort_columns = {
                'created_at': Recording.created_at,
                'display_name': Recording.display_name,
                'duration_s': Recording.duration_s,
                'size_bytes': Recording.size_bytes,
                'format': Recording.format,
                'cnn_trained': Recording.cnn_trained,
                'species': Species.slug,
                'reference_name': (Species.slug, Recording.seq_no),
            }
            sort_target = sort_columns.get(sort_by, Recording.created_at)
            desc = sort_dir.lower() != 'asc'
            if isinstance(sort_target, tuple):
                order_exprs = [col.desc() if desc else col.asc() for col in sort_target]
            else:
                order_exprs = [sort_target.desc() if desc else sort_target.asc()]
            order_exprs.append(Recording.id.desc())

            total = int(db.scalar(count_stmt) or 0)
            rows = db.execute(
                stmt.order_by(*order_exprs)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()

            items = [
                _serialize_recording(rec, sp_slug, sp_name, uploader_name)
                for rec, sp_slug, sp_name, uploader_name in rows
            ]
            return {
                'recordings': items,
                'pagination': {
                    'page': page,
                    'page_size': page_size,
                    'total': total,
                    'total_pages': max(1, (total + page_size - 1) // page_size),
                },
            }, 200

    return run_with_db_retry(_run)


def get_recording_detail(recording_id: int) -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            row = db.execute(
                select(Recording, Species.slug, Species.name, User.name)
                .join(Species, Species.id == Recording.species_id)
                .outerjoin(User, User.user_id == Recording.uploaded_by)
                .where(Recording.id == recording_id)
            ).first()
            if row is None:
                return {'error': 'Recording not found.'}, 404
            rec, sp_slug, sp_name, uploader_name = row
            return {'recording': _serialize_recording(rec, sp_slug, sp_name, uploader_name)}, 200

    return run_with_db_retry(_run)


def get_recording_audio_stream(recording_id: int) -> tuple[Optional[dict[str, Any]], int]:
    storage = get_storage()

    def _run():
        with get_db_connection() as db:
            row = db.execute(
                select(Recording, Species.slug)
                .join(Species, Species.id == Recording.species_id)
                .where(Recording.id == recording_id)
            ).first()
            if row is None:
                return None
            rec, sp_slug = row
            audio_bytes = storage.read(rec.storage_key, session=db)
            ref_name = reference_name_for(sp_slug, rec.seq_no)
            return {
                'data': audio_bytes,
                'format': rec.format,
                'mimetype': AUDIO_MIME_TYPES.get(rec.format.lower(), 'application/octet-stream'),
                'filename': f"{ref_name}.{rec.format}",
            }

    try:
        result = run_with_db_retry(_run)
    except FileNotFoundError:
        return None, 404
    if result is None:
        return None, 404
    return result, 200


def update_recording_metadata(recording_id: int, payload: dict[str, Any]) -> tuple[dict[str, Any], int]:
    try:
        display_name = (
            _sanitize_text(payload.get('display_name'), 200, 'display_name')
            if 'display_name' in payload
            else None
        )
        if 'display_name' in payload and not display_name:
            return {'error': 'display_name cannot be empty.'}, 400
        notes = _sanitize_text(payload.get('notes'), 2000, 'notes') if 'notes' in payload else None
        source = _sanitize_text(payload.get('source'), 300, 'source') if 'source' in payload else None
        license_str = (
            _sanitize_text(payload.get('license'), 200, 'license')
            if 'license' in payload
            else None
        )
        location = (
            _sanitize_text(payload.get('location'), 300, 'location')
            if 'location' in payload
            else None
        )
        recorded_at = _parse_recorded_at(payload.get('recorded_at')) if 'recorded_at' in payload else None
    except ValueError as exc:
        return {'error': str(exc)}, 400

    new_species_id = payload.get('species_id')
    if new_species_id is not None:
        try:
            new_species_id = int(new_species_id)
        except (TypeError, ValueError):
            return {'error': 'species_id must be an integer.'}, 400

    def _run():
        with get_db_connection() as db:
            rec = db.get(Recording, recording_id)
            if rec is None:
                return {'error': 'Recording not found.'}, 404, None

            old_species = db.get(Species, rec.species_id)
            species_changed = False
            warning = None
            new_species = old_species

            if new_species_id is not None and new_species_id != rec.species_id:
                new_species = db.get(Species, new_species_id)
                if new_species is None:
                    return {'error': 'Target species not found.'}, 404, None

                old_ref_name = reference_name_for(old_species.slug, rec.seq_no) if old_species else None
                rec.species_id = new_species_id
                rec.seq_no = _next_seq_no_for_species(db, new_species_id)
                if old_ref_name and rec.display_name == old_ref_name:
                    rec.display_name = reference_name_for(new_species.slug, rec.seq_no)
                species_changed = True
                if rec.cnn_trained:
                    warning = (
                        "This recording had cnn_trained=TRUE under its previous species. "
                        "cnn_trained has been reset to FALSE; re-export and retrain the CNN."
                    )
                rec.cnn_trained = False
                rec.cnn_trained_at = None
                rec.cnn_model_version = None
                _bump_library_version(db)

            if 'display_name' in payload:
                rec.display_name = display_name
            if 'notes' in payload:
                rec.notes = notes
            if 'source' in payload:
                rec.source = source
            if 'license' in payload:
                rec.license = license_str
            if 'location' in payload:
                rec.location = location
            if 'recorded_at' in payload:
                rec.recorded_at = recorded_at

            db.flush()
            uploader_name = None
            if rec.uploaded_by is not None:
                u = db.get(User, rec.uploaded_by)
                uploader_name = u.name if u else None
            serialized = _serialize_recording(
                rec, new_species.slug, new_species.name, uploader_name=uploader_name
            )
            resp: dict[str, Any] = {'recording': serialized}
            if warning:
                resp['warning'] = warning
            return resp, 200, (new_species.slug if species_changed else None)

    resp, status, updated_slug = run_with_db_retry(_run)
    if status == 200 and updated_slug is not None:
        try:
            from processor.services import processor as proc_svc

            proc_svc.update_recording_species_in_live_matcher(recording_id, updated_slug)
        except Exception:
            logger.exception("Failed updating live matcher species for rec_id=%s", recording_id)
    return resp, status


def delete_recordings(recording_ids: Iterable[int], *, force: bool = False) -> tuple[dict[str, Any], int]:
    ids = sorted({int(x) for x in recording_ids})
    if not ids:
        return {'error': 'No recording IDs provided.'}, 400

    storage = get_storage()

    def _run():
        with get_db_connection() as db:
            rows = db.scalars(select(Recording).where(Recording.id.in_(ids))).all()
            if not rows:
                return {'error': 'No matching recordings found.'}, 404, []

            cnn_trained_rows = [r for r in rows if r.cnn_trained]
            if cnn_trained_rows and not force:
                return {
                    'error': (
                        f"{len(cnn_trained_rows)} selected recording(s) have already been used to train "
                        "the CNN. Pass force=true to confirm deletion."
                    ),
                    'requires_force': True,
                    'cnn_trained_ids': [r.id for r in cnn_trained_rows],
                }, 409, []

            deleted_ids = [r.id for r in rows]
            storage_keys = [r.storage_key for r in rows]
            db.execute(sa_delete(Recording).where(Recording.id.in_(deleted_ids)))
            _bump_library_version(db)
            db.flush()

            for key in storage_keys:
                # Clear local cache files; DB cascade already removes recording_audio & fingerprints
                storage._cache_path_for(key).unlink(missing_ok=True)

            return {
                'deleted_ids': deleted_ids,
                'deleted_count': len(deleted_ids),
            }, 200, deleted_ids

    resp, status, deleted_ids = run_with_db_retry(_run)
    if status == 200 and deleted_ids:
        try:
            from processor.services import processor as proc_svc

            for rec_id in deleted_ids:
                proc_svc.remove_recording_from_live_matcher(rec_id)
        except Exception:
            logger.exception("Failed removing deleted recordings from live matcher")
    return resp, status


def set_cnn_trained_status(
    recording_ids: Iterable[int],
    trained: bool,
    model_version: Optional[str] = None,
) -> tuple[dict[str, Any], int]:
    ids = sorted({int(x) for x in recording_ids})
    if not ids:
        return {'error': 'No recording IDs provided.'}, 400

    try:
        clean_version = _sanitize_text(model_version, 120, 'model_version')
    except ValueError as exc:
        return {'error': str(exc)}, 400

    now_dt = datetime.now(timezone.utc) if trained else None
    version_val = (clean_version or 'manual') if trained else None

    def _run():
        with get_db_connection() as db:
            existing_ids = list(
                db.scalars(select(Recording.id).where(Recording.id.in_(ids))).all()
            )
            if not existing_ids:
                return {'error': 'No matching recordings found.'}, 404

            db.execute(
                sa_update(Recording)
                .where(Recording.id.in_(existing_ids))
                .values(
                    cnn_trained=bool(trained),
                    cnn_trained_at=now_dt,
                    cnn_model_version=version_val,
                )
            )
            db.flush()
            return {
                'updated_ids': existing_ids,
                'updated_count': len(existing_ids),
                'cnn_trained': bool(trained),
                'cnn_trained_at': now_dt.isoformat() if now_dt else None,
                'cnn_model_version': version_val,
            }, 200

    return run_with_db_retry(_run)


def get_library_stats() -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            totals = db.execute(
                select(
                    func.count(Recording.id),
                    func.coalesce(func.sum(Recording.duration_s), 0.0),
                    func.coalesce(func.sum(Recording.size_bytes), 0),
                )
            ).one()
            total_recordings = int(totals[0] or 0)
            total_duration_s = float(totals[1] or 0.0)
            storage_bytes = int(totals[2] or 0)

            untrained_count = int(
                db.scalar(
                    select(func.count(Recording.id)).where(Recording.cnn_trained.is_(False))
                )
                or 0
            )
            fingerprint_count = int(db.scalar(select(func.count(Fingerprint.id))) or 0)

            ver_row = db.get(LibraryVersion, 1)
            fp_cfg_row = db.get(FingerprintConfig, 1)

            species_rows = db.scalars(select(Species).order_by(Species.slug.asc())).all()
            counts_by_sp = dict(
                db.execute(
                    select(Recording.species_id, func.count(Recording.id))
                    .group_by(Recording.species_id)
                ).all()
            )
            untrained_by_sp = dict(
                db.execute(
                    select(Recording.species_id, func.count(Recording.id))
                    .where(Recording.cnn_trained.is_(False))
                    .group_by(Recording.species_id)
                ).all()
            )

            per_species = [
                {
                    'species_id': sp.id,
                    'slug': sp.slug,
                    'name': sp.name,
                    'count': int(counts_by_sp.get(sp.id, 0)),
                    'untrained_count': int(untrained_by_sp.get(sp.id, 0)),
                }
                for sp in species_rows
            ]

            return {
                'total_recordings': total_recordings,
                'per_species': per_species,
                'total_duration_s': round(total_duration_s, 2),
                'storage_bytes': storage_bytes,
                'untrained_count': untrained_count,
                'library_version': int(ver_row.version) if ver_row else 0,
                'last_updated': ver_row.updated_at.isoformat() if (ver_row and ver_row.updated_at) else None,
                'fingerprint_count': fingerprint_count,
                'fingerprint_config': (
                    {
                        'version': fp_cfg_row.version,
                        'config': fp_cfg_row.config_json,
                        'updated_at': fp_cfg_row.updated_at.isoformat() if fp_cfg_row.updated_at else None,
                    }
                    if fp_cfg_row
                    else {'version': 0, 'config': current_fingerprint_config_dict(), 'updated_at': None}
                ),
                'config_matches_current': (
                    fp_cfg_row is None or fp_cfg_row.config_json == current_fingerprint_config_dict()
                ),
            }, 200

    stats, status = run_with_db_retry(_run)
    try:
        from processor.services import processor as proc_svc

        stats['matcher_index'] = proc_svc.get_live_matcher_status()
    except Exception:
        stats['matcher_index'] = {'loaded': False}
    return stats, status


def rebuild_all_fingerprints() -> tuple[dict[str, Any], int]:
    """Re-fingerprint every stored recording from recording_audio with current settings.

    Replaces fingerprints inside a single transaction, updates fingerprint_config,
    bumps library_version, and does NOT touch cnn_trained.
    """
    current_cfg = current_fingerprint_config_dict()

    def _run():
        with get_db_connection() as db:
            rows = db.execute(
                select(Recording.id, Species.slug, RecordingAudio.data)
                .join(Species, Species.id == Recording.species_id)
                .join(RecordingAudio, RecordingAudio.recording_id == Recording.id)
                .order_by(Recording.id.asc())
            ).all()

            rebuilt_hashes = 0
            per_rec_fps = []
            for rec_id, sp_slug, audio_bytes in rows:
                variant_fps = extract_recording_fingerprints(
                    BytesIO(bytes(audio_bytes)), label_hint=sp_slug
                )
                per_rec_fps.append((rec_id, variant_fps))

            db.execute(sa_delete(Fingerprint))
            for rec_id, variant_fps in per_rec_fps:
                rebuilt_hashes += _bulk_insert_fingerprints(db, rec_id, variant_fps)

            fp_cfg = db.get(FingerprintConfig, 1)
            if fp_cfg is None:
                fp_cfg = FingerprintConfig(id=1, version=1, config_json=current_cfg)
                db.add(fp_cfg)
            else:
                fp_cfg.version = int(fp_cfg.version or 0) + 1
                fp_cfg.config_json = current_cfg

            new_lib_ver = _bump_library_version(db)
            db.flush()
            return {
                'recordings_rebuilt': len(per_rec_fps),
                'fingerprint_count': rebuilt_hashes,
                'fingerprint_config_version': int(fp_cfg.version),
                'library_version': new_lib_ver,
            }, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        try:
            from processor.services import processor as proc_svc

            proc_svc.reload_matcher_from_db()
        except Exception:
            logger.exception("Failed reloading live matcher after fingerprint rebuild")
    return resp, status
