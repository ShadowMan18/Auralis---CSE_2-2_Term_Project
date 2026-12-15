from datetime import datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from database.db import Base


class PannCategory(Base):
    __tablename__ = 'pann_categories'

    slug: Mapped[str] = mapped_column(String(64), primary_key=True)
    species_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey('species.id', ondelete='SET NULL'), nullable=True
    )
    is_animal: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default='false'
    )
    is_farm_specific: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default='false'
    )
    is_ignored: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default='false'
    )
    updated_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey('user.user_id', ondelete='SET NULL'), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class PannTagMap(Base):
    __tablename__ = 'pann_tag_map'

    tag: Mapped[str] = mapped_column(String(128), primary_key=True)
    action: Mapped[str] = mapped_column(String(16), nullable=False)
    category: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey('pann_categories.slug', ondelete='RESTRICT'), nullable=True
    )
    note: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    updated_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey('user.user_id', ondelete='SET NULL'), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class PannRule(Base):
    __tablename__ = 'pann_rules'
    __table_args__ = (
        UniqueConstraint('rule_type', 'label', 'category', name='uq_pann_rules_type_label_cat'),
        Index(
            'uq_pann_rules_generic_label',
            'rule_type',
            'label',
            unique=True,
            postgresql_where=text('category IS NULL'),
            sqlite_where=text('category IS NULL'),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rule_type: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(128), nullable=False)
    category: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey('pann_categories.slug', ondelete='RESTRICT'), nullable=True
    )
    updated_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey('user.user_id', ondelete='SET NULL'), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class PannMappingVersion(Base):
    __tablename__ = 'pann_mapping_version'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, 'sqlite'),
        nullable=False,
        default=0,
        server_default='0',
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
