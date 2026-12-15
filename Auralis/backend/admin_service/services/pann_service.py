import csv
from datetime import datetime, timezone
import logging
from pathlib import Path
import re
import tempfile
from typing import Any, Optional

from sqlalchemy import delete as sa_delete, func, select

from admin_service.services.pann_seed import seed_pann_mappings
from database.db import get_db_connection, run_with_db_retry
from database.models import (
    PannCategory,
    PannMappingVersion,
    PannRule,
    PannTagMap,
    Species,
)
from processor.audio_processing import pann_config as pann_cfg
from processor.audio_processing.pann_label_mapping import (
    load_mapping_config_from_db,
    map_pann_scores,
)

logger = logging.getLogger(__name__)

CATEGORY_SLUG_RE = re.compile(r'^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$')

_audioset_labels_cache: Optional[list[str]] = None


def _parse_labels_csv(csv_path: Path) -> list[str]:
    labels: list[str] = []
    with csv_path.open('r', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        for row in reader:
            name = (row.get('display_name') or '').strip()
            if name:
                labels.append(name)
    return labels


def get_audioset_labels() -> list[str]:
    """Return the 527 AudioSet labels without loading the CNN14 model weights."""
    global _audioset_labels_cache
    if _audioset_labels_cache is not None:
        return _audioset_labels_cache

    # 1. Try cached CSV from pann_config (~/panns_data/class_labels_indices.csv)
    try:
        if pann_cfg._valid_labels(pann_cfg.LABELS_CSV_PATH):
            labels = _parse_labels_csv(pann_cfg.LABELS_CSV_PATH)
            if labels:
                _audioset_labels_cache = labels
                return labels
    except OSError:
        pass

    # 2. Try downloading only the small labels CSV (never downloads the 327 MB checkpoint)
    try:
        pann_cfg._download_if_invalid(
            pann_cfg.LABELS_CSV_PATH, pann_cfg.LABELS_URL, pann_cfg._valid_labels
        )
        labels = _parse_labels_csv(pann_cfg.LABELS_CSV_PATH)
        if labels:
            _audioset_labels_cache = labels
            return labels
    except Exception as exc:
        logger.warning("Could not load AudioSet CSV from %s: %s", pann_cfg.LABELS_CSV_PATH, exc)

    # 3. Try reading panns_inference.config.labels directly if installed & accessible
    try:
        from panns_inference.config import labels as pkg_labels

        if pkg_labels:
            _audioset_labels_cache = list(pkg_labels)
            return _audioset_labels_cache
    except Exception as exc:
        logger.warning("Could not load AudioSet labels from panns_inference.config: %s", exc)

    return []


def _valid_audioset_label_set() -> set[str]:
    return {lbl.casefold() for lbl in get_audioset_labels()}


def _bump_pann_version(db) -> int:
    row = db.get(PannMappingVersion, 1)
    if row is None:
        row = PannMappingVersion(id=1, version=1)
        db.add(row)
        db.flush()
        return 1
    row.version = int(row.version or 0) + 1
    db.flush()
    return int(row.version)


def _refresh_live_pann_config():
    try:
        from processor.services import processor as proc_svc

        proc_svc.reload_pann_config_from_db()
    except Exception:
        logger.exception("Failed reloading live PANN MappingConfig")


def _validate_category_slug(slug: str) -> str:
    cleaned = (slug or '').strip().lower()
    if not cleaned or len(cleaned) > 64:
        raise ValueError("Category slug must be between 1 and 64 characters.")
    if not CATEGORY_SLUG_RE.match(cleaned):
        raise ValueError(
            "Category slug must use lowercase ASCII letters, digits, '_' or '-' only, "
            "with no leading or trailing separators."
        )
    return cleaned


def _validate_label_or_category(db, raw_label: str, *, field_name: str = 'tag') -> str:
    cleaned = (raw_label or '').strip()
    if not cleaned or len(cleaned) > 128:
        raise ValueError(f"{field_name} must be between 1 and 128 characters.")
    folded = cleaned.casefold()

    audioset_set = _valid_audioset_label_set()
    existing_cats = {s.casefold() for s in db.scalars(select(PannCategory.slug)).all()}
    if audioset_set:
        if folded not in audioset_set and folded not in existing_cats:
            raise ValueError(
                f"Invalid {field_name} '{cleaned}': must be a valid AudioSet label or an existing category slug."
            )
    else:
        # Only reachable if AudioSet CSV cannot be downloaded/read at all
        if folded not in existing_cats:
            raise ValueError(
                f"AudioSet labels list is unavailable and '{cleaned}' is not an existing category slug."
            )
    return folded


def get_pann_overview() -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            ver_row = db.get(PannMappingVersion, 1)
            cats = db.scalars(select(PannCategory).order_by(PannCategory.slug.asc())).all()
            tags = db.scalars(select(PannTagMap).order_by(PannTagMap.tag.asc())).all()
            rules = db.scalars(
                select(PannRule).order_by(PannRule.rule_type.asc(), PannRule.label.asc(), PannRule.category.asc())
            ).all()
            species_rows = db.scalars(select(Species).order_by(Species.slug.asc())).all()

            tag_counts_by_cat: dict[str, int] = {}
            for t in tags:
                if t.action == 'map' and t.category:
                    tag_counts_by_cat[t.category] = tag_counts_by_cat.get(t.category, 0) + 1

            species_by_id = {sp.id: sp.slug for sp in species_rows}
            species_without_tags = []
            mapped_species_ids = set()
            for cat in cats:
                sp_id = cat.species_id
                if sp_id is None:
                    for sp in species_rows:
                        if sp.slug == cat.slug:
                            sp_id = sp.id
                            break
                if sp_id is not None and tag_counts_by_cat.get(cat.slug, 0) > 0:
                    mapped_species_ids.add(sp_id)

            for sp in species_rows:
                if sp.id not in mapped_species_ids:
                    species_without_tags.append({'id': sp.id, 'slug': sp.slug, 'name': sp.name})

            return {
                'version': int(ver_row.version) if ver_row else 0,
                'updated_at': ver_row.updated_at.isoformat() if (ver_row and ver_row.updated_at) else None,
                'categories': [
                    {
                        'slug': c.slug,
                        'species_id': c.species_id,
                        'species_slug': species_by_id.get(c.species_id) if c.species_id else None,
                        'is_animal': bool(c.is_animal),
                        'is_farm_specific': bool(c.is_farm_specific),
                        'is_ignored': bool(c.is_ignored),
                        'tag_count': tag_counts_by_cat.get(c.slug, 0),
                        'updated_by': c.updated_by,
                        'updated_at': c.updated_at.isoformat() if c.updated_at else None,
                    }
                    for c in cats
                ],
                'tags': [
                    {
                        'tag': t.tag,
                        'action': t.action,
                        'category': t.category,
                        'note': t.note,
                        'updated_by': t.updated_by,
                        'updated_at': t.updated_at.isoformat() if t.updated_at else None,
                    }
                    for t in tags
                ],
                'rules': [
                    {
                        'id': r.id,
                        'rule_type': r.rule_type,
                        'label': r.label,
                        'category': r.category,
                        'updated_by': r.updated_by,
                        'updated_at': r.updated_at.isoformat() if r.updated_at else None,
                    }
                    for r in rules
                ],
                'species_without_tags': species_without_tags,
            }, 200

    return run_with_db_retry(_run)


def create_category(payload: dict[str, Any], admin_id: Optional[int]) -> tuple[dict[str, Any], int]:
    try:
        slug = _validate_category_slug(payload.get('slug', ''))
    except ValueError as exc:
        return {'error': str(exc)}, 400

    species_id = payload.get('species_id')
    if species_id is not None and species_id != '':
        try:
            species_id = int(species_id)
        except (TypeError, ValueError):
            return {'error': 'species_id must be an integer.'}, 400
    else:
        species_id = None

    def _run():
        with get_db_connection() as db:
            if db.get(PannCategory, slug) is not None:
                return {'error': f"Category '{slug}' already exists."}, 409
            if species_id is not None and db.get(Species, species_id) is None:
                return {'error': 'Linked species not found.'}, 404

            cat = PannCategory(
                slug=slug,
                species_id=species_id,
                is_animal=bool(payload.get('is_animal', False)),
                is_farm_specific=bool(payload.get('is_farm_specific', False)),
                is_ignored=bool(payload.get('is_ignored', False)),
                updated_by=admin_id,
            )
            db.add(cat)
            ver = _bump_pann_version(db)
            db.flush()
            return {
                'category': {
                    'slug': cat.slug,
                    'species_id': cat.species_id,
                    'is_animal': bool(cat.is_animal),
                    'is_farm_specific': bool(cat.is_farm_specific),
                    'is_ignored': bool(cat.is_ignored),
                },
                'version': ver,
            }, 201

    resp, status = run_with_db_retry(_run)
    if status == 201:
        _refresh_live_pann_config()
    return resp, status


def update_category(slug: str, payload: dict[str, Any], admin_id: Optional[int]) -> tuple[dict[str, Any], int]:
    species_id_provided = 'species_id' in payload
    species_id = payload.get('species_id')
    if species_id_provided and species_id is not None and species_id != '':
        try:
            species_id = int(species_id)
        except (TypeError, ValueError):
            return {'error': 'species_id must be an integer.'}, 400
    elif species_id_provided:
        species_id = None

    def _run():
        with get_db_connection() as db:
            cat = db.get(PannCategory, slug)
            if cat is None:
                return {'error': f"Category '{slug}' not found."}, 404
            if species_id_provided and species_id is not None and db.get(Species, species_id) is None:
                return {'error': 'Linked species not found.'}, 404

            if species_id_provided:
                cat.species_id = species_id
            if 'is_animal' in payload:
                cat.is_animal = bool(payload['is_animal'])
            if 'is_farm_specific' in payload:
                cat.is_farm_specific = bool(payload['is_farm_specific'])
            if 'is_ignored' in payload:
                cat.is_ignored = bool(payload['is_ignored'])
            cat.updated_by = admin_id
            ver = _bump_pann_version(db)
            db.flush()
            return {
                'category': {
                    'slug': cat.slug,
                    'species_id': cat.species_id,
                    'is_animal': bool(cat.is_animal),
                    'is_farm_specific': bool(cat.is_farm_specific),
                    'is_ignored': bool(cat.is_ignored),
                },
                'version': ver,
            }, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def delete_category(slug: str) -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            cat = db.get(PannCategory, slug)
            if cat is None:
                return {'error': f"Category '{slug}' not found."}, 404

            ref_tags = list(
                db.scalars(select(PannTagMap.tag).where(PannTagMap.category == slug)).all()
            )
            ref_rules = list(
                db.execute(
                    select(PannRule.id, PannRule.rule_type, PannRule.label).where(PannRule.category == slug)
                ).all()
            )
            if ref_tags or ref_rules:
                return {
                    'error': f"Cannot delete category '{slug}' while tags or rules reference it.",
                    'referencing_tags': ref_tags,
                    'referencing_rules': [
                        {'id': r_id, 'rule_type': r_type, 'label': r_lbl}
                        for r_id, r_type, r_lbl in ref_rules
                    ],
                }, 409

            db.delete(cat)
            ver = _bump_pann_version(db)
            db.flush()
            return {'message': f"Category '{slug}' deleted.", 'version': ver}, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def upsert_tag_mapping(
    payload: dict[str, Any],
    admin_id: Optional[int],
    *,
    tag_param: Optional[str] = None,
    require_new: bool = False,
) -> tuple[dict[str, Any], int]:
    action = (payload.get('action') or '').strip().lower()
    if action not in ('map', 'ignore'):
        return {'error': "action must be 'map' or 'ignore'."}, 400

    note = payload.get('note')
    if note is not None:
        note = str(note).strip() or None
        if note and len(note) > 500:
            return {'error': 'note must be at most 500 characters.'}, 400

    category = (payload.get('category') or '').strip() or None
    if action == 'map' and not category:
        return {'error': "category is required when action is 'map'."}, 400
    if action == 'ignore':
        category = None

    raw_tag = tag_param if tag_param is not None else payload.get('tag', '')

    def _run():
        with get_db_connection() as db:
            try:
                folded_tag = _validate_label_or_category(db, raw_tag, field_name='tag')
            except ValueError as exc:
                return {'error': str(exc)}, 400

            if category is not None and db.get(PannCategory, category) is None:
                return {'error': f"Target category '{category}' does not exist."}, 400

            existing = db.get(PannTagMap, folded_tag)
            if require_new and existing is not None:
                return {'error': f"Mapping for tag '{folded_tag}' already exists."}, 409

            if existing is None:
                row = PannTagMap(
                    tag=folded_tag,
                    action=action,
                    category=category,
                    note=note,
                    updated_by=admin_id,
                )
                db.add(row)
                code = 201
            else:
                existing.action = action
                existing.category = category
                if 'note' in payload:
                    existing.note = note
                existing.updated_by = admin_id
                row = existing
                code = 200

            ver = _bump_pann_version(db)
            db.flush()
            return {
                'tag_mapping': {
                    'tag': row.tag,
                    'action': row.action,
                    'category': row.category,
                    'note': row.note,
                    'updated_by': row.updated_by,
                    'updated_at': row.updated_at.isoformat() if row.updated_at else None,
                },
                'version': ver,
            }, code

    resp, status = run_with_db_retry(_run)
    if status in (200, 201):
        _refresh_live_pann_config()
    return resp, status


def delete_tag_mapping(tag: str) -> tuple[dict[str, Any], int]:
    folded = (tag or '').strip().casefold()

    def _run():
        with get_db_connection() as db:
            row = db.get(PannTagMap, folded)
            if row is None:
                return {'error': f"Tag mapping '{folded}' not found."}, 404
            db.delete(row)
            ver = _bump_pann_version(db)
            db.flush()
            return {'message': f"Tag mapping '{folded}' deleted.", 'version': ver}, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def create_rule(payload: dict[str, Any], admin_id: Optional[int]) -> tuple[dict[str, Any], int]:
    rule_type = (payload.get('rule_type') or '').strip()
    if rule_type not in ('generic_suppressed', 'suppress_if_specific'):
        return {'error': "rule_type must be 'generic_suppressed' or 'suppress_if_specific'."}, 400

    category = (payload.get('category') or '').strip() or None
    if rule_type == 'suppress_if_specific' and not category:
        return {'error': "category is required for 'suppress_if_specific' rules."}, 400
    if rule_type == 'generic_suppressed':
        category = None

    raw_label = payload.get('label', '')

    def _run():
        with get_db_connection() as db:
            try:
                folded_label = _validate_label_or_category(db, raw_label, field_name='label')
            except ValueError as exc:
                return {'error': str(exc)}, 400

            if category is not None and db.get(PannCategory, category) is None:
                return {'error': f"Category '{category}' does not exist."}, 400

            dup_query = select(PannRule).where(
                PannRule.rule_type == rule_type,
                PannRule.label == folded_label,
            )
            if category is None:
                dup_query = dup_query.where(PannRule.category.is_(None))
            else:
                dup_query = dup_query.where(PannRule.category == category)

            if db.scalar(dup_query) is not None:
                return {'error': 'An identical rule already exists.'}, 409

            rule = PannRule(
                rule_type=rule_type,
                label=folded_label,
                category=category,
                updated_by=admin_id,
            )
            db.add(rule)
            ver = _bump_pann_version(db)
            db.flush()
            return {
                'rule': {
                    'id': rule.id,
                    'rule_type': rule.rule_type,
                    'label': rule.label,
                    'category': rule.category,
                },
                'version': ver,
            }, 201

    resp, status = run_with_db_retry(_run)
    if status == 201:
        _refresh_live_pann_config()
    return resp, status


def delete_rule(rule_id: int) -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            rule = db.get(PannRule, rule_id)
            if rule is None:
                return {'error': 'Rule not found.'}, 404
            db.delete(rule)
            ver = _bump_pann_version(db)
            db.flush()
            return {'message': 'Rule deleted.', 'version': ver}, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def reset_to_defaults(confirm: bool, admin_id: Optional[int]) -> tuple[dict[str, Any], int]:
    if not confirm:
        return {
            'error': 'Resetting PANN mappings overwrites all custom edits. Pass confirm=true to proceed.'
        }, 400

    def _run():
        with get_db_connection() as db:
            summary = seed_pann_mappings(db, reset=True, admin_user_id=admin_id)
            ver = db.get(PannMappingVersion, 1)
            return {
                'message': 'PANN mappings reset to defaults from pann_label_mapping.py.',
                'summary': summary,
                'version': int(ver.version) if ver else 0,
            }, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def export_pann_config() -> tuple[dict[str, Any], int]:
    data, status = get_pann_overview()
    if status != 200:
        return data, status
    return {
        'version': data['version'],
        'exported_at': datetime.now(timezone.utc).isoformat(),
        'categories': [
            {
                'slug': c['slug'],
                'species_slug': c['species_slug'],
                'is_animal': c['is_animal'],
                'is_farm_specific': c['is_farm_specific'],
                'is_ignored': c['is_ignored'],
            }
            for c in data['categories']
        ],
        'tag_map': [
            {
                'tag': t['tag'],
                'action': t['action'],
                'category': t['category'],
                'note': t['note'],
            }
            for t in data['tags']
        ],
        'rules': [
            {
                'rule_type': r['rule_type'],
                'label': r['label'],
                'category': r['category'],
            }
            for r in data['rules']
        ],
    }, 200


def import_pann_config(payload: dict[str, Any], admin_id: Optional[int]) -> tuple[dict[str, Any], int]:
    if not isinstance(payload, dict):
        return {'error': 'JSON object required.'}, 400

    categories = payload.get('categories')
    tag_map = payload.get('tag_map')
    rules = payload.get('rules')
    if not isinstance(categories, list) or not isinstance(tag_map, list) or not isinstance(rules, list):
        return {'error': "Payload must include 'categories', 'tag_map', and 'rules' arrays."}, 400

    audioset_set = _valid_audioset_label_set()

    # Validate categories first
    parsed_cats = []
    seen_cats = set()
    for item in categories:
        if not isinstance(item, dict):
            return {'error': 'Each category must be an object.'}, 400
        try:
            slug = _validate_category_slug(item.get('slug', ''))
        except ValueError as exc:
            return {'error': str(exc)}, 400
        if slug in seen_cats:
            return {'error': f"Duplicate category slug '{slug}' in import."}, 400
        seen_cats.add(slug)
        parsed_cats.append({
            'slug': slug,
            'species_slug': (item.get('species_slug') or '').strip() or None,
            'species_id': item.get('species_id'),
            'is_animal': bool(item.get('is_animal', False)),
            'is_farm_specific': bool(item.get('is_farm_specific', False)),
            'is_ignored': bool(item.get('is_ignored', False)),
        })

    # Validate tag_map
    parsed_tags = []
    seen_tags = set()
    for item in tag_map:
        if not isinstance(item, dict):
            return {'error': 'Each tag_map entry must be an object.'}, 400
        raw_tag = str(item.get('tag') or '').strip()
        if not raw_tag or len(raw_tag) > 128:
            return {'error': f"Invalid tag '{raw_tag}'."}, 400
        folded = raw_tag.casefold()
        if folded in seen_tags:
            return {'error': f"Duplicate tag '{folded}' in import."}, 400
        if audioset_set and folded not in audioset_set and folded not in seen_cats:
            return {'error': f"Invalid AudioSet tag '{raw_tag}'."}, 400
        action = str(item.get('action') or '').strip().lower()
        if action not in ('map', 'ignore'):
            return {'error': f"Invalid action '{action}' for tag '{folded}'."}, 400
        cat_slug = (item.get('category') or '').strip() or None
        if action == 'map' and (not cat_slug or cat_slug not in seen_cats):
            return {'error': f"Tag '{folded}' references unknown category '{cat_slug}'."}, 400
        if action == 'ignore':
            cat_slug = None
        note = str(item['note']).strip()[:500] if item.get('note') else None
        seen_tags.add(folded)
        parsed_tags.append({'tag': folded, 'action': action, 'category': cat_slug, 'note': note})

    # Validate rules
    parsed_rules = []
    seen_rules = set()
    for item in rules:
        if not isinstance(item, dict):
            return {'error': 'Each rule must be an object.'}, 400
        rule_type = str(item.get('rule_type') or '').strip()
        if rule_type not in ('generic_suppressed', 'suppress_if_specific'):
            return {'error': f"Invalid rule_type '{rule_type}'."}, 400
        raw_lbl = str(item.get('label') or '').strip()
        if not raw_lbl or len(raw_lbl) > 128:
            return {'error': f"Invalid rule label '{raw_lbl}'."}, 400
        folded_lbl = raw_lbl.casefold()
        if audioset_set and folded_lbl not in audioset_set and folded_lbl not in seen_cats:
            return {'error': f"Invalid AudioSet/category label '{raw_lbl}' in rule."}, 400
        cat_slug = (item.get('category') or '').strip() or None
        if rule_type == 'suppress_if_specific' and (not cat_slug or cat_slug not in seen_cats):
            return {'error': f"Rule for '{folded_lbl}' references unknown category '{cat_slug}'."}, 400
        if rule_type == 'generic_suppressed':
            cat_slug = None
        key = (rule_type, folded_lbl, cat_slug)
        if key in seen_rules:
            continue
        seen_rules.add(key)
        parsed_rules.append({'rule_type': rule_type, 'label': folded_lbl, 'category': cat_slug})

    def _run():
        with get_db_connection() as db:
            species_rows = db.scalars(select(Species)).all()
            slug_to_id = {sp.slug: sp.id for sp in species_rows}
            valid_ids = {sp.id for sp in species_rows}

            db.execute(sa_delete(PannRule))
            db.execute(sa_delete(PannTagMap))
            db.execute(sa_delete(PannCategory))
            db.flush()

            for c in parsed_cats:
                sp_id = c['species_id'] if c['species_id'] in valid_ids else None
                if sp_id is None and c['species_slug']:
                    sp_id = slug_to_id.get(c['species_slug'])
                if sp_id is None:
                    sp_id = slug_to_id.get(c['slug'])
                db.add(
                    PannCategory(
                        slug=c['slug'],
                        species_id=sp_id,
                        is_animal=c['is_animal'],
                        is_farm_specific=c['is_farm_specific'],
                        is_ignored=c['is_ignored'],
                        updated_by=admin_id,
                    )
                )
            db.flush()

            for t in parsed_tags:
                db.add(
                    PannTagMap(
                        tag=t['tag'],
                        action=t['action'],
                        category=t['category'],
                        note=t['note'],
                        updated_by=admin_id,
                    )
                )
            db.flush()

            for r in parsed_rules:
                db.add(
                    PannRule(
                        rule_type=r['rule_type'],
                        label=r['label'],
                        category=r['category'],
                        updated_by=admin_id,
                    )
                )
            ver = _bump_pann_version(db)
            db.flush()
            return {
                'message': 'PANN mapping imported successfully.',
                'version': ver,
                'counts': {
                    'categories': len(parsed_cats),
                    'tags': len(parsed_tags),
                    'rules': len(parsed_rules),
                },
            }, 200

    resp, status = run_with_db_retry(_run)
    if status == 200:
        _refresh_live_pann_config()
    return resp, status


def test_pann_mapping(
    *,
    raw_scores: Optional[dict[str, Any]] = None,
    audio_file=None,
    min_confidence: Optional[float] = None,
    top_k: int = 15,
) -> tuple[dict[str, Any], int]:
    """Test current DB mapping config against raw scores or an uploaded audio clip."""
    conf = pann_cfg.MIN_CONFIDENCE if min_confidence is None else float(min_confidence)
    top_k = max(1, min(int(top_k), 50))

    from processor.services import processor as proc_svc

    cfg_snapshot = proc_svc.get_pann_config()

    if raw_scores is not None:
        if not isinstance(raw_scores, dict):
            return {'error': 'raw_scores must be an object mapping tag -> float.'}, 400
        cleaned_scores: dict[str, float] = {}
        for k, v in raw_scores.items():
            try:
                cleaned_scores[str(k)] = float(v)
            except (TypeError, ValueError):
                return {'error': f"Invalid numeric score for tag '{k}'."}, 400
    elif audio_file is not None and getattr(audio_file, 'filename', None):
        import librosa
        import numpy as np
        from processor.audio_processing.resample import Resample

        ext = Path(audio_file.filename).suffix.lower()
        if ext not in proc_svc.ALLOWED_EXTENSIONS:
            return {'error': f"Unsupported file type '{ext}'."}, 415

        try:
            tagger = proc_svc._get_pann()
        except Exception:
            logger.exception("Could not load PANN for admin test endpoint")
            return {'error': 'PANN tagging service is not available.'}, 503

        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
                tmp_path = Path(tmp.name)
                audio_file.save(tmp)
            waveform, native_sr = librosa.load(
                str(tmp_path), sr=None, mono=True, duration=pann_cfg.MAX_SECONDS
            )
            if waveform.size == 0:
                return {'error': 'Uploaded audio file contains no audio.'}, 422
            if native_sr != pann_cfg.SAMPLE_RATE:
                waveform = Resample().resample_hand_rolled(
                    waveform.astype(np.float32), native_sr, pann_cfg.SAMPLE_RATE
                )
            probs = proc_svc._pann_window_probs(tagger, waveform)
            cleaned_scores = proc_svc._aggregate_pann_scores(probs, tagger.labels)
        except Exception as exc:
            logger.exception("Failed running PANN test on '%s'", audio_file.filename)
            return {'error': f"Failed to decode or tag audio: {exc}"}, 422
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)
    else:
        return {'error': 'Provide either raw_scores JSON or an audio file.'}, 400

    raw_top = sorted(cleaned_scores.items(), key=lambda kv: -kv[1])[:top_k]
    mapped = map_pann_scores(cleaned_scores, min_confidence=conf, config=cfg_snapshot)
    mapped_sorted = sorted(mapped.items(), key=lambda kv: -kv[1])[:top_k]
    mapped_above = [(cat, score) for cat, score in mapped_sorted if score >= conf]

    return {
        'min_confidence': conf,
        'pann_mapping_version': cfg_snapshot.version,
        'raw_top_tags': [{'tag': k, 'score': round(float(v), 6)} for k, v in raw_top],
        'mapped': [
            {
                'category': cat,
                'score': round(float(score), 6),
                'is_animal': cat in cfg_snapshot.animal_categories,
                'above_threshold': True,
            }
            for cat, score in mapped_above
        ],
        'mapped_all': [
            {
                'category': cat,
                'score': round(float(score), 6),
                'is_animal': cat in cfg_snapshot.animal_categories,
                'above_threshold': score >= conf,
            }
            for cat, score in mapped_sorted
        ],
    }, 200
