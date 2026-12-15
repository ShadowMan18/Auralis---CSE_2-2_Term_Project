from flask import Blueprint, g, jsonify, request

from api_limiter import limiter
from auth_service.decorators import admin_required
from admin_service.services import pann_service

admin_pann_bp = Blueprint('admin_pann', __name__)
limiter.exempt(admin_pann_bp)


def _json_body():
    return request.get_json(silent=True) or {}


@admin_pann_bp.get('/api/admin/pann')
@admin_required
def get_pann_overview_route():
    result, status = pann_service.get_pann_overview()
    return jsonify(result), status


@admin_pann_bp.get('/api/admin/pann/labels')
@admin_required
def list_audioset_labels_route():
    labels = pann_service.get_audioset_labels()
    return jsonify({'labels': labels, 'count': len(labels)}), 200


@admin_pann_bp.post('/api/admin/pann/categories')
@admin_required
def create_pann_category_route():
    result, status = pann_service.create_category(_json_body(), g.current_admin_id)
    return jsonify(result), status


@admin_pann_bp.patch('/api/admin/pann/categories/<string:slug>')
@admin_required
def update_pann_category_route(slug: str):
    result, status = pann_service.update_category(slug, _json_body(), g.current_admin_id)
    return jsonify(result), status


@admin_pann_bp.delete('/api/admin/pann/categories/<string:slug>')
@admin_required
def delete_pann_category_route(slug: str):
    result, status = pann_service.delete_category(slug)
    return jsonify(result), status


@admin_pann_bp.post('/api/admin/pann/tags')
@admin_required
def create_pann_tag_route():
    result, status = pann_service.upsert_tag_mapping(
        _json_body(), g.current_admin_id, require_new=True
    )
    return jsonify(result), status


@admin_pann_bp.put('/api/admin/pann/tags/<path:tag>')
@admin_required
def update_pann_tag_route(tag: str):
    result, status = pann_service.upsert_tag_mapping(
        _json_body(), g.current_admin_id, tag_param=tag, require_new=False
    )
    return jsonify(result), status


@admin_pann_bp.delete('/api/admin/pann/tags/<path:tag>')
@admin_required
def delete_pann_tag_route(tag: str):
    result, status = pann_service.delete_tag_mapping(tag)
    return jsonify(result), status


@admin_pann_bp.post('/api/admin/pann/rules')
@admin_required
def create_pann_rule_route():
    result, status = pann_service.create_rule(_json_body(), g.current_admin_id)
    return jsonify(result), status


@admin_pann_bp.delete('/api/admin/pann/rules/<int:rule_id>')
@admin_required
def delete_pann_rule_route(rule_id: int):
    result, status = pann_service.delete_rule(rule_id)
    return jsonify(result), status


@admin_pann_bp.post('/api/admin/pann/reset')
@admin_required
def reset_pann_route():
    body = _json_body()
    confirm = bool(body.get('confirm'))
    result, status = pann_service.reset_to_defaults(confirm, g.current_admin_id)
    return jsonify(result), status


@admin_pann_bp.get('/api/admin/pann/export')
@admin_required
def export_pann_route():
    result, status = pann_service.export_pann_config()
    return jsonify(result), status


@admin_pann_bp.post('/api/admin/pann/import')
@admin_required
def import_pann_route():
    result, status = pann_service.import_pann_config(_json_body(), g.current_admin_id)
    return jsonify(result), status


@admin_pann_bp.post('/api/admin/pann/test')
@admin_required
def test_pann_route():
    if request.files:
        audio = request.files.get('sample') or request.files.get('file')
        min_conf = request.form.get('min_confidence')
        top_k = request.form.get('top_k', 15)
        try:
            conf_val = float(min_conf) if min_conf not in (None, '') else None
            top_k_val = int(top_k)
        except ValueError:
            return jsonify({'error': 'min_confidence and top_k must be numeric.'}), 400
        result, status = pann_service.test_pann_mapping(
            audio_file=audio, min_confidence=conf_val, top_k=top_k_val
        )
        return jsonify(result), status

    body = _json_body()
    raw_scores = body.get('raw_scores')
    min_conf = body.get('min_confidence')
    top_k = body.get('top_k', 15)
    try:
        conf_val = float(min_conf) if min_conf is not None else None
        top_k_val = int(top_k)
    except (TypeError, ValueError):
        return jsonify({'error': 'min_confidence and top_k must be numeric.'}), 400

    result, status = pann_service.test_pann_mapping(
        raw_scores=raw_scores, min_confidence=conf_val, top_k=top_k_val
    )
    return jsonify(result), status
