import json
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import delete as sa_delete, select, text

from database.models.pann_mapping import (
    PannCategory,
    PannMappingVersion,
    PannRule,
    PannTagMap,
)
from database.models.species import Species
from processor.audio_processing.pann_label_mapping import (
    CONDITIONAL_LABEL_SUPPRESSION,
    FARM_SPECIFIC_CATEGORIES,
    GENERIC_LABELS_SUPPRESSED_WITH_ANIMAL_MATCH,
    IGNORED_LABELS,
    MAPPED_ANIMAL_CATEGORIES,
    RAW_TAG_TO_CATEGORY,
)

LABELS_JSON_PATH = (
    Path(__file__).resolve().parents[2]
    / "processor"
    / "audio_processing"
    / "species_cnn_phase1.labels.json"
)


def seed_initial_species(session, labels_json_path: Optional[Path] = None) -> dict[str, int]:
    """Idempotently seed initial species from species_cnn_phase1.labels.json."""
    path = labels_json_path or LABELS_JSON_PATH
    if not path.is_file():
        return {"inserted": 0, "existing": 0}

    with path.open("r", encoding="utf-8") as f:
        labels = json.load(f)

    inserted = 0
    existing = 0
    for slug in sorted(labels.keys()):
        if slug == "_background":
            continue
        found = session.scalar(select(Species).where(Species.slug == slug))
        if found is not None:
            existing += 1
            continue
        display_name = slug.replace("_", " ").replace("-", " ").title()
        session.add(Species(slug=slug, name=display_name))
        inserted += 1

    session.flush()
    return {"inserted": inserted, "existing": existing}


def ensure_version_rows(session) -> None:
    """Ensure single-row counters exist in library_version and pann_mapping_version."""
    from database.models.recording import LibraryVersion

    if session.get(LibraryVersion, 1) is None:
        session.add(LibraryVersion(id=1, version=0))
    if session.get(PannMappingVersion, 1) is None:
        session.add(PannMappingVersion(id=1, version=0))
    session.flush()


def seed_pann_mappings(
    session,
    *,
    reset: bool = False,
    admin_user_id: Optional[int] = None,
) -> dict[str, Any]:
    """Seed PANN tables from pann_label_mapping.py constants.

    By default uses insert-if-absent (ON CONFLICT DO NOTHING semantics) so
    existing admin edits are never overwritten. When reset=True, clears the
    three mapping tables first, re-seeds from defaults, and bumps version.
    """
    ensure_version_rows(session)

    if reset:
        session.execute(sa_delete(PannRule))
        session.execute(sa_delete(PannTagMap))
        session.execute(sa_delete(PannCategory))
        session.flush()

    species_rows = session.scalars(select(Species)).all()
    slug_to_species_id = {sp.slug: sp.id for sp in species_rows}

    all_categories = sorted(
        set(RAW_TAG_TO_CATEGORY.values())
        | set(MAPPED_ANIMAL_CATEGORIES)
        | set(FARM_SPECIFIC_CATEGORIES)
        | {cat for cats in CONDITIONAL_LABEL_SUPPRESSION.values() for cat in cats}
    )

    cats_inserted = 0
    unmatched_categories = []
    for slug in all_categories:
        sp_id = slug_to_species_id.get(slug)
        if sp_id is None:
            unmatched_categories.append(slug)

        existing = session.get(PannCategory, slug)
        if existing is None:
            session.add(
                PannCategory(
                    slug=slug,
                    species_id=sp_id,
                    is_animal=(slug in MAPPED_ANIMAL_CATEGORIES),
                    is_farm_specific=(slug in FARM_SPECIFIC_CATEGORIES),
                    is_ignored=(slug.casefold() in IGNORED_LABELS),
                    updated_by=admin_user_id,
                )
            )
            cats_inserted += 1
    session.flush()

    tags_inserted = 0
    for raw_tag, cat_slug in RAW_TAG_TO_CATEGORY.items():
        folded = raw_tag.casefold()
        if session.get(PannTagMap, folded) is None:
            session.add(
                PannTagMap(
                    tag=folded,
                    action="map",
                    category=cat_slug,
                    updated_by=admin_user_id,
                )
            )
            tags_inserted += 1

    for raw_ignored in sorted(IGNORED_LABELS):
        folded = raw_ignored.casefold()
        if session.get(PannTagMap, folded) is None:
            session.add(
                PannTagMap(
                    tag=folded,
                    action="ignore",
                    category=None,
                    updated_by=admin_user_id,
                )
            )
            tags_inserted += 1
    session.flush()

    rules_inserted = 0
    for generic_lbl in sorted(GENERIC_LABELS_SUPPRESSED_WITH_ANIMAL_MATCH):
        folded = generic_lbl.casefold()
        exists = session.scalar(
            select(PannRule.id).where(
                PannRule.rule_type == "generic_suppressed",
                PannRule.label == folded,
                PannRule.category.is_(None),
            )
        )
        if exists is None:
            session.add(
                PannRule(
                    rule_type="generic_suppressed",
                    label=folded,
                    category=None,
                    updated_by=admin_user_id,
                )
            )
            rules_inserted += 1

    for broad_label, specific_cats in CONDITIONAL_LABEL_SUPPRESSION.items():
        folded = broad_label.casefold()
        for cat_slug in sorted(specific_cats):
            exists = session.scalar(
                select(PannRule.id).where(
                    PannRule.rule_type == "suppress_if_specific",
                    PannRule.label == folded,
                    PannRule.category == cat_slug,
                )
            )
            if exists is None:
                session.add(
                    PannRule(
                        rule_type="suppress_if_specific",
                        label=folded,
                        category=cat_slug,
                        updated_by=admin_user_id,
                    )
                )
                rules_inserted += 1
    session.flush()

    if reset or cats_inserted or tags_inserted or rules_inserted:
        ver = session.get(PannMappingVersion, 1)
        ver.version = (ver.version or 0) + 1
        session.flush()

    return {
        "categories_inserted": cats_inserted,
        "tags_inserted": tags_inserted,
        "rules_inserted": rules_inserted,
        "unmatched_categories": unmatched_categories,
    }
