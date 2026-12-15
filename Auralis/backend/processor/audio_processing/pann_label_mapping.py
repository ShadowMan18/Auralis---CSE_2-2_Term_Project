"""Editable mapping from PANN/AudioSet tags to Auralis animal categories.

Clear tag-to-animal matches are mapped; all other AudioSet tags pass through
unchanged. Generic livestock evidence is kept as ``farm_animals`` when no
more specific farm species is detected. Several PANN tags can support one
category; their scores are combined with max so correlated synonyms do not
inflate confidence.

The constants below serve as both the initial DB seed and the runtime fallback
when the PANN mapping tables are empty or the database is unreachable.
"""

from dataclasses import dataclass
import logging
from types import MappingProxyType
from typing import FrozenSet, Mapping, Optional

logger = logging.getLogger(__name__)

RAW_TAG_TO_CATEGORY = {
    # Cat
    "cat": "cat",
    "meow": "cat",
    "caterwaul": "cat",

    # Dog
    "dog": "dog",
    "bark": "dog",
    "bow-wow": "dog",
    "whimper (dog)": "dog",
    "yip": "dog",

    # Cow
    "moo": "cow",
    "cattle, bovinae": "cow",

    # Other direct species
    "goat": "goat",
    "horse": "horse",
    "neigh, whinny": "horse",
    "clip-clop": "horse",
    "crow": "crow",
    "owl": "owl",
    "hoot": "owl",
    "pigeon, dove": "owl",
    "coo": "owl",
    "bird vocalization, bird call, bird song": "owl",
    "wolf": "wolf",
    "frog": "frog",
    "croak": "frog",
    "chicken, rooster": "rooster",
    "cluck": "rooster",
    "crowing, cock-a-doodle-doo": "rooster",

    "caw": "crow",

    # Broad/uncertain farm-animal evidence. These never imply a specific
    # species; the category is suppressed when a specific farm animal wins.
    "livestock, farm animals, working animals": "farm_animals",
    "bleat": "goat",
    "sheep": "goat",
    "fowl": "farm_animals",

    # Keep Canidae as a useful fallback if neither child species is found.
    "canidae, dogs, wolves": "canidae",

    "explosion": "gunshot",
    "burst, pop": "gunshot",
    "bang": "gunshot",

    "howl": "wolf",

    "vehicle": "roaring-cat",
    "roar": "roaring-cat",
    "grunt": "roaring-cat",
    "roaring cats (lions, tigers)": "roaring-cat",
}

FARM_SPECIFIC_CATEGORIES = frozenset({"cow", "goat", "horse", "rooster"})
MAPPED_ANIMAL_CATEGORIES = frozenset({
    "cat", "dog", "cow", "goat", "horse", "crow", "frog", "rooster",
    "owl", "wolf", "monkey", "farm_animals",
})

# Keep these raw labels if they are the only evidence. When a mapped animal
# category is present, they add no useful species information and are hidden.
GENERIC_LABELS_SUPPRESSED_WITH_ANIMAL_MATCH = frozenset({
    "pink noise",
    "animal",
    "domestic animals, pets",
})

# These broad AudioSet labels stay visible by themselves, but add no value
# once a more specific child category is detected. They are intentionally
# pass-through labels rather than forced guesses (for example, Canidae alone
# does not tell us whether the sound is a dog or a wolf).
CONDITIONAL_LABEL_SUPPRESSION = {
    "canidae": frozenset({"dog", "wolf"}),
    "bird": frozenset({"crow", "rooster", "owl"}),
    "bird vocalization, bird call, bird song": frozenset({"crow", "rooster", "owl"}),
    "animal": frozenset({"roaring-cat"}),
    "wild animals": frozenset({"roaring-cat"}),
}

IGNORED_LABELS = frozenset({
    "music",
    "siren",
    "civil defense siren",
    "silence",
    "speech",
    "gunshot",
})


@dataclass(frozen=True)
class MappingConfig:
    """Immutable snapshot of PANN tag mapping & suppression configuration."""

    raw_tag_to_category: Mapping[str, str]
    ignored_tags: FrozenSet[str]
    ignored_categories: FrozenSet[str]
    animal_categories: FrozenSet[str]
    farm_specific_categories: FrozenSet[str]
    generic_suppressed_labels: FrozenSet[str]
    conditional_suppression: Mapping[str, FrozenSet[str]]
    version: int = 0


def default_mapping_config() -> MappingConfig:
    """Build an immutable MappingConfig from the module-level fallback constants."""
    all_categories = (
        set(RAW_TAG_TO_CATEGORY.values())
        | set(MAPPED_ANIMAL_CATEGORIES)
        | set(FARM_SPECIFIC_CATEGORIES)
        | {cat for cats in CONDITIONAL_LABEL_SUPPRESSION.values() for cat in cats}
    )
    ignored_categories = frozenset(
        cat.casefold() for cat in all_categories if cat.casefold() in IGNORED_LABELS
    )
    return MappingConfig(
        raw_tag_to_category=MappingProxyType(
            {k.casefold(): v for k, v in RAW_TAG_TO_CATEGORY.items()}
        ),
        ignored_tags=frozenset(lbl.casefold() for lbl in IGNORED_LABELS),
        ignored_categories=ignored_categories,
        animal_categories=frozenset(MAPPED_ANIMAL_CATEGORIES),
        farm_specific_categories=frozenset(FARM_SPECIFIC_CATEGORIES),
        generic_suppressed_labels=frozenset(
            lbl.casefold() for lbl in GENERIC_LABELS_SUPPRESSED_WITH_ANIMAL_MATCH
        ),
        conditional_suppression=MappingProxyType(
            {k.casefold(): frozenset(v) for k, v in CONDITIONAL_LABEL_SUPPRESSION.items()}
        ),
        version=0,
    )


def load_mapping_config_from_db(session) -> Optional[MappingConfig]:
    """Load MappingConfig from DB tables. Returns None if tables are empty."""
    from sqlalchemy import select
    from database.models.pann_mapping import (
        PannCategory,
        PannMappingVersion,
        PannRule,
        PannTagMap,
    )

    categories = session.scalars(select(PannCategory)).all()
    tags = session.scalars(select(PannTagMap)).all()
    rules = session.scalars(select(PannRule)).all()

    if not categories and not tags and not rules:
        return None

    version_row = session.get(PannMappingVersion, 1)
    version = int(version_row.version) if version_row is not None else 0

    raw_tag_to_category = {}
    ignored_tags = set()
    for row in tags:
        tag_key = row.tag.casefold()
        if row.action == "ignore":
            ignored_tags.add(tag_key)
        elif row.action == "map" and row.category:
            raw_tag_to_category[tag_key] = row.category

    ignored_categories = set()
    animal_categories = set()
    farm_specific_categories = set()
    for cat in categories:
        if cat.is_ignored:
            ignored_categories.add(cat.slug.casefold())
        if cat.is_animal:
            animal_categories.add(cat.slug)
        if cat.is_farm_specific:
            farm_specific_categories.add(cat.slug)

    generic_suppressed = set()
    cond_map: dict[str, set[str]] = {}
    for rule in rules:
        lbl = rule.label.casefold()
        if rule.rule_type == "generic_suppressed":
            generic_suppressed.add(lbl)
        elif rule.rule_type == "suppress_if_specific" and rule.category:
            cond_map.setdefault(lbl, set()).add(rule.category)

    return MappingConfig(
        raw_tag_to_category=MappingProxyType(raw_tag_to_category),
        ignored_tags=frozenset(ignored_tags),
        ignored_categories=frozenset(ignored_categories),
        animal_categories=frozenset(animal_categories),
        farm_specific_categories=frozenset(farm_specific_categories),
        generic_suppressed_labels=frozenset(generic_suppressed),
        conditional_suppression=MappingProxyType(
            {k: frozenset(v) for k, v in cond_map.items()}
        ),
        version=version,
    )


def map_pann_scores(
    raw_scores,
    min_confidence: float = 0.0,
    config: Optional[MappingConfig] = None,
):
    """Map raw AudioSet tag scores to Auralis categories.

    Unmapped tags pass through with their original labels and scores. The
    broad/noise labels listed in ``config.generic_suppressed_labels`` pass
    through only when no mapped animal category reaches ``min_confidence``.
    Alias scores use max rather than sum. ``farm_animals`` acts as a fallback
    when no specific farm category reaches ``min_confidence``.
    """
    cfg = config if config is not None else default_mapping_config()

    mapped = {}
    for raw_label, score in raw_scores.items():
        original_label = str(raw_label).strip()
        folded = original_label.casefold()
        if folded in cfg.ignored_tags:
            continue
        category = cfg.raw_tag_to_category.get(folded, original_label)
        if not category:
            continue
        if category.casefold() in cfg.ignored_categories:
            continue
        mapped[category] = max(mapped.get(category, 0.0), float(score))

    animal_match = any(
        category in cfg.animal_categories and score >= min_confidence
        for category, score in mapped.items()
    )
    if animal_match:
        for label in list(mapped):
            if label.casefold() in cfg.generic_suppressed_labels:
                del mapped[label]

    # Suppress a broad label only when one of its configured specific
    # categories has sufficient confidence. Otherwise preserve it verbatim.
    for label, specific_categories in cfg.conditional_suppression.items():
        specific_detected = any(
            mapped.get(category, 0.0) >= min_confidence
            for category in specific_categories
        )
        if specific_detected:
            for existing_label in list(mapped):
                if existing_label.casefold() == label:
                    del mapped[existing_label]

    farm_species_detected = any(
        mapped.get(category, 0.0) >= min_confidence
        for category in cfg.farm_specific_categories
    )
    if farm_species_detected:
        mapped.pop("farm_animals", None)

    return mapped
