import json
from flask import Blueprint, Response, g, jsonify, request

from api_limiter import limiter
from auth_service.decorators import admin_required
from admin_service.services import library_service, species_service

admin_library_bp = Blueprint('admin_library', __name__)
limiter.exempt(admin_library_bp)


def _json_body():
    return request.get_json(silent=True) or {}


def _parse_bool_flag(val) -> bool:
    if isinstance(val, bool):
        return val
    return str(val).strip().lower() in ('1', 'true', 'yes', 'on')


# --- Species CRUD -----------------------------------------------------------

@admin_library_bp.get('/api/admin/species')
@admin_required
def list_species_route():
    result, status = species_service.list_species()
    return jsonify(result), status


@admin_library_bp.post('/api/admin/species')
@admin_required
def create_species_route():
    result, status = species_service.create_species(_json_body(), admin_id=g.current_admin_id)
    return jsonify(result), status


@admin_library_bp.patch('/api/admin/species/<int:species_id>')
@admin_required
def update_species_route(species_id: int):
    result, status = species_service.update_species(species_id, _json_body())
    return jsonify(result), status


@admin_library_bp.delete('/api/admin/species/<int:species_id>')
@admin_required
def delete_species_route(species_id: int):
    result, status = species_service.delete_species(species_id)
    return jsonify(result), status


# --- Reference Recordings CRUD & Upload -------------------------------------

@admin_library_bp.get('/api/admin/recordings')
@admin_required
def list_recordings_route():
    try:
        page = int(request.args.get('page', 1))
        page_size = int(request.args.get('page_size', 20))
    except ValueError:
        return jsonify({'error': 'page and page_size must be integers.'}), 400

    species_raw = request.args.get('species_id')
    species_id = None
    if species_raw is not None and species_raw != '':
        try:
            species_id = int(species_raw)
        except ValueError:
            return jsonify({'error': 'species_id must be an integer.'}), 400

    result, status = library_service.list_recordings(
        page=page,
        page_size=page_size,
        species_id=species_id,
        cnn_trained=request.args.get('cnn_trained'),
        fmt=request.args.get('format'),
        q=request.args.get('q'),
        sort_by=request.args.get('sort_by', 'created_at'),
        sort_dir=request.args.get('sort_dir', 'desc'),
    )
    return jsonify(result), status


@admin_library_bp.post('/api/admin/recordings')
@admin_required
def upload_recordings_route():
    species_raw = request.form.get('species_id')
    try:
        species_id = int(species_raw)
    except (TypeError, ValueError):
        return jsonify({'error': 'species_id is required and must be an integer.'}), 400

    files = request.files.getlist('files') or request.files.getlist('files[]')
    if not files and 'file' in request.files:
        files = request.files.getlist('file')
    if not files and 'sample' in request.files:
        files = request.files.getlist('sample')

    display_names = None
    raw_names_json = request.form.get('display_names')
    if raw_names_json:
        try:
            parsed = json.loads(raw_names_json)
            if isinstance(parsed, list):
                display_names = [str(x) if x is not None else None for x in parsed]
        except ValueError:
            return jsonify({'error': 'display_names must be valid JSON array.'}), 400
    elif 'display_name' in request.form:
        display_names = request.form.getlist('display_name')

    result, status = library_service.upload_recordings_batch(
        files=files,
        species_id=species_id,
        display_names=display_names,
        notes=request.form.get('notes'),
        source=request.form.get('source'),
        license_str=request.form.get('license'),
        location=request.form.get('location'),
        recorded_at=request.form.get('recorded_at'),
        uploaded_by=g.current_admin_id,
    )
    return jsonify(result), status


@admin_library_bp.get('/api/admin/recordings/<int:recording_id>')
@admin_required
def get_recording_route(recording_id: int):
    result, status = library_service.get_recording_detail(recording_id)
    return jsonify(result), status


@admin_library_bp.get('/api/admin/recordings/<int:recording_id>/audio')
@admin_required
def stream_recording_audio_route(recording_id: int):
    audio_info, status = library_service.get_recording_audio_stream(recording_id)
    if status != 200 or audio_info is None:
        return jsonify({'error': 'Recording audio not found.'}), status
    return Response(
        audio_info['data'],
        status=200,
        mimetype=audio_info['mimetype'],
        headers={
            'Content-Disposition': f'inline; filename="{audio_info["filename"]}"',
            'Cache-Control': 'private, max-age=300',
        },
    )


@admin_library_bp.patch('/api/admin/recordings/<int:recording_id>')
@admin_required
def update_recording_route(recording_id: int):
    result, status = library_service.update_recording_metadata(recording_id, _json_body())
    return jsonify(result), status


@admin_library_bp.delete('/api/admin/recordings/<int:recording_id>')
@admin_required
def delete_recording_route(recording_id: int):
    force = _parse_bool_flag(request.args.get('force') or _json_body().get('force'))
    result, status = library_service.delete_recordings([recording_id], force=force)
    return jsonify(result), status


@admin_library_bp.post('/api/admin/recordings/bulk-delete')
@admin_required
def bulk_delete_recordings_route():
    body = _json_body()
    ids = body.get('ids') or []
    try:
        int_ids = [int(x) for x in ids]
    except (TypeError, ValueError):
        return jsonify({'error': 'ids must be a list of integers.'}), 400
    force = _parse_bool_flag(body.get('force'))
    result, status = library_service.delete_recordings(int_ids, force=force)
    return jsonify(result), status


@admin_library_bp.post('/api/admin/recordings/mark-cnn-trained')
@admin_required
def mark_cnn_trained_route():
    body = _json_body()
    ids = body.get('ids') or []
    try:
        int_ids = [int(x) for x in ids]
    except (TypeError, ValueError):
        return jsonify({'error': 'ids must be a list of integers.'}), 400
    trained = bool(body.get('cnn_trained', True))
    model_version = body.get('cnn_model_version') or body.get('model_version')
    result, status = library_service.set_cnn_trained_status(
        int_ids, trained=trained, model_version=model_version
    )
    return jsonify(result), status


# --- Library Stats & Rebuild ------------------------------------------------

@admin_library_bp.get('/api/admin/library/stats')
@admin_required
def library_stats_route():
    result, status = library_service.get_library_stats()
    return jsonify(result), status


@admin_library_bp.post('/api/admin/library/rebuild')
@admin_required
def rebuild_library_route():
    body = _json_body()
    if not _parse_bool_flag(body.get('confirm')):
        return jsonify({'error': 'Pass confirm=true to rebuild all fingerprints.'}), 400
    result, status = library_service.rebuild_all_fingerprints()
    return jsonify(result), status
