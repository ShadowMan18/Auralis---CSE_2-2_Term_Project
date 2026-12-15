import re
from typing import Any, Optional
import unicodedata

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from database.db import get_db_connection, run_with_db_retry
from database.models import PannCategory, PannTagMap, Recording, Species

SLUG_RE = re.compile(r'^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$')
CNN_VALIDATION_MIN_RECORDINGS = 3  # dataset_producer.py uses >= 3 for held-out source validation


def validate_species_slug(slug: str) -> str:
    cleaned = (slug or '').strip()
    if not cleaned or len(cleaned) > 64:
        raise ValueError("Slug must be between 1 and 64 characters.")
    if cleaned == '_background':
        raise ValueError("Slug '_background' is reserved for CNN background noise.")
    if not SLUG_RE.match(cleaned):
        raise ValueError(
            "Slug must use lowercase ASCII letters, digits, '_' or '-' only, "
            "with no leading or trailing separators."
        )
    return cleaned


def slugify_species_name(name: str) -> str:
    """Derive a lowercase ASCII underscore slug from a human-readable species name."""
    ascii_text = (
        unicodedata.normalize('NFKD', name or '')
        .encode('ascii', 'ignore')
        .decode('ascii')
        .lower()
    )
    slug = re.sub(r'[^a-z0-9]+', '_', ascii_text).strip('_-')
    if not slug:
        raise ValueError("Species name must contain at least one ASCII letter or digit.")
    return validate_species_slug(slug[:64].strip('_-'))


def _clean_text(val: Optional[str], max_len: int, field_name: str) -> Optional[str]:
    if val is None:
        return None
    cleaned = str(val).strip()
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        raise ValueError(f"{field_name} must be at most {max_len} characters.")
    return cleaned


def _serialize_species(
    sp: Species,
    rec_count: int = 0,
    untrained_count: int = 0,
    mapped_pann_tags: int = 0,
) -> dict[str, Any]:
    return {
        'id': sp.id,
        'slug': sp.slug,
        'name': sp.name,
        'scientific_name': sp.scientific_name,
        'description': sp.description,
        'recording_count': rec_count,
        'untrained_count': untrained_count,
        'mapped_pann_tags': mapped_pann_tags,
        'cnn_validation_ready': rec_count >= CNN_VALIDATION_MIN_RECORDINGS,
        'cnn_min_recordings': CNN_VALIDATION_MIN_RECORDINGS,
        'has_underscore_slug': '_' in sp.slug,
        'created_at': sp.created_at.isoformat() if sp.created_at else None,
        'updated_at': sp.updated_at.isoformat() if sp.updated_at else None,
    }


def list_species() -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            species_rows = db.scalars(select(Species).order_by(Species.slug.asc())).all()

            rec_counts = dict(
                db.execute(
                    select(Recording.species_id, func.count(Recording.id))
                    .group_by(Recording.species_id)
                ).all()
            )
            untrained_counts = dict(
                db.execute(
                    select(Recording.species_id, func.count(Recording.id))
                    .where(Recording.cnn_trained.is_(False))
                    .group_by(Recording.species_id)
                ).all()
            )

            # Count mapped PANN tags linked to each species (via species_id or matching slug)
            categories = db.scalars(select(PannCategory)).all()
            cat_tag_counts = dict(
                db.execute(
                    select(PannTagMap.category, func.count(PannTagMap.tag))
                    .where(PannTagMap.action == 'map', PannTagMap.category.is_not(None))
                    .group_by(PannTagMap.category)
                ).all()
            )
            slug_to_id = {sp.slug: sp.id for sp in species_rows}
            pann_counts_by_species: dict[int, int] = {}
            for cat in categories:
                sp_id = cat.species_id or slug_to_id.get(cat.slug)
                if sp_id is not None:
                    pann_counts_by_species[sp_id] = (
                        pann_counts_by_species.get(sp_id, 0)
                        + int(cat_tag_counts.get(cat.slug, 0))
                    )

            items = [
                _serialize_species(
                    sp,
                    rec_count=int(rec_counts.get(sp.id, 0)),
                    untrained_count=int(untrained_counts.get(sp.id, 0)),
                    mapped_pann_tags=int(pann_counts_by_species.get(sp.id, 0)),
                )
                for sp in species_rows
            ]
            return {'species': items}, 200

    return run_with_db_retry(_run)


def create_species(payload: dict[str, Any], admin_id: Optional[int] = None) -> tuple[dict[str, Any], int]:
    try:
        name = _clean_text(payload.get('name'), 120, 'name')
        if not name:
            return {'error': 'Species name is required.'}, 400
        raw_slug = payload.get('slug')
        slug = (
            validate_species_slug(raw_slug)
            if raw_slug is not None and str(raw_slug).strip()
            else slugify_species_name(name)
        )
        scientific_name = _clean_text(payload.get('scientific_name'), 200, 'scientific_name')
        description = _clean_text(payload.get('description'), 2000, 'description')
    except ValueError as exc:
        return {'error': str(exc)}, 400

    create_pann_category = bool(payload.get('create_pann_category', False))
    is_animal = bool(payload.get('is_animal', True))

    def _run():
        with get_db_connection() as db:
            name_clash = db.scalar(
                select(Species).where(func.lower(Species.name) == name.lower())
            )
            if name_clash is not None:
                return {'error': f"Species '{name}' already exists."}, 409

            existing = db.scalar(select(Species).where(Species.slug == slug))
            if existing is not None:
                return {'error': f"A species with internal slug '{slug}' already exists."}, 409

            sp = Species(
                slug=slug,
                name=name,
                scientific_name=scientific_name,
                description=description,
            )
            db.add(sp)
            db.flush()

            # Link any existing PANN category with the same slug if not yet linked
            cat = db.get(PannCategory, slug)
            if cat is not None and cat.species_id is None:
                cat.species_id = sp.id
            elif cat is None and create_pann_category:
                from database.models import PannMappingVersion

                db.add(
                    PannCategory(
                        slug=slug,
                        species_id=sp.id,
                        is_animal=is_animal,
                        is_farm_specific=False,
                        is_ignored=False,
                        updated_by=admin_id,
                    )
                )
                ver = db.get(PannMappingVersion, 1)
                if ver is not None:
                    ver.version = (ver.version or 0) + 1

            db.flush()
            return {'species': _serialize_species(sp)}, 201

    try:
        return run_with_db_retry(_run)
    except IntegrityError:
        return {'error': f"Species with slug '{slug}' already exists."}, 409


def update_species(species_id: int, payload: dict[str, Any]) -> tuple[dict[str, Any], int]:
    try:
        name = _clean_text(payload.get('name'), 120, 'name') if 'name' in payload else None
        if 'name' in payload and not name:
            return {'error': 'Species name cannot be empty.'}, 400
        scientific_name = (
            _clean_text(payload.get('scientific_name'), 200, 'scientific_name')
            if 'scientific_name' in payload
            else None
        )
        description = (
            _clean_text(payload.get('description'), 2000, 'description')
            if 'description' in payload
            else None
        )
        new_slug = validate_species_slug(payload['slug']) if 'slug' in payload else None
    except ValueError as exc:
        return {'error': str(exc)}, 400

    def _run():
        with get_db_connection() as db:
            sp = db.get(Species, species_id)
            if sp is None:
                return {'error': 'Species not found.'}, 404

            if new_slug is not None and new_slug != sp.slug:
                rec_count = db.scalar(
                    select(func.count(Recording.id)).where(Recording.species_id == species_id)
                )
                if rec_count and rec_count > 0:
                    return {
                        'error': 'Cannot change species slug while recordings exist for this species.'
                    }, 409
                clash = db.scalar(select(Species).where(Species.slug == new_slug))
                if clash is not None:
                    return {'error': f"Species with slug '{new_slug}' already exists."}, 409
                sp.slug = new_slug

            if 'name' in payload:
                name_clash = db.scalar(
                    select(Species).where(
                        func.lower(Species.name) == name.lower(),
                        Species.id != species_id,
                    )
                )
                if name_clash is not None:
                    return {'error': f"Species '{name}' already exists."}, 409
                sp.name = name
            if 'scientific_name' in payload:
                sp.scientific_name = scientific_name
            if 'description' in payload:
                sp.description = description

            db.flush()
            rec_count = int(
                db.scalar(select(func.count(Recording.id)).where(Recording.species_id == sp.id)) or 0
            )
            untrained_count = int(
                db.scalar(
                    select(func.count(Recording.id))
                    .where(Recording.species_id == sp.id, Recording.cnn_trained.is_(False))
                )
                or 0
            )
            return {
                'species': _serialize_species(
                    sp, rec_count=rec_count, untrained_count=untrained_count
                )
            }, 200

    return run_with_db_retry(_run)


def delete_species(species_id: int) -> tuple[dict[str, Any], int]:
    def _run():
        with get_db_connection() as db:
            sp = db.get(Species, species_id)
            if sp is None:
                return {'error': 'Species not found.'}, 404

            rec_count = int(
                db.scalar(select(func.count(Recording.id)).where(Recording.species_id == species_id)) or 0
            )
            if rec_count > 0:
                return {
                    'error': f"Cannot delete '{sp.name}' because {rec_count} recording(s) reference it."
                }, 409

            db.delete(sp)
            return {'message': f"Species '{sp.name}' deleted."}, 200

    return run_with_db_retry(_run)
