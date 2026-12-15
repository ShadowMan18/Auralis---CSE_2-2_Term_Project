from datetime import date, datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from database.db import Base


class Recording(Base):
    __tablename__ = 'recordings'
    __table_args__ = (
        UniqueConstraint('species_id', 'seq_no', name='uq_recordings_species_seq_no'),
        Index('ix_recordings_species_id', 'species_id'),
        Index('ix_recordings_cnn_trained', 'cnn_trained'),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    species_id: Mapped[int] = mapped_column(
        Integer, ForeignKey('species.id', ondelete='RESTRICT'), nullable=False
    )
    seq_no: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    original_name: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    license: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    location: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recorded_at: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    duration_s: Mapped[float] = mapped_column(Float, nullable=False)
    sample_rate: Mapped[int] = mapped_column(Integer, nullable=False)
    format: Mapped[str] = mapped_column(String(16), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey('user.user_id', ondelete='SET NULL'), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    cnn_trained: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default='false'
    )
    cnn_trained_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cnn_model_version: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class RecordingAudio(Base):
    __tablename__ = 'recording_audio'

    recording_id: Mapped[int] = mapped_column(
        Integer, ForeignKey('recordings.id', ondelete='CASCADE'), primary_key=True
    )
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    format: Mapped[str] = mapped_column(String(16), nullable=False)


class Fingerprint(Base):
    __tablename__ = 'fingerprints'
    __table_args__ = (
        Index('ix_fingerprints_recording_id', 'recording_id'),
        Index('ix_fingerprints_rec_variant', 'recording_id', 'variant_label'),
    )

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, 'sqlite'),
        primary_key=True,
        autoincrement=True,
    )
    recording_id: Mapped[int] = mapped_column(
        Integer, ForeignKey('recordings.id', ondelete='CASCADE'), nullable=False
    )
    variant_label: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    hash: Mapped[int] = mapped_column(Integer, nullable=False)
    anchor_time: Mapped[int] = mapped_column(Integer, nullable=False)


class FingerprintConfig(Base):
    __tablename__ = 'fingerprint_config'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')
    config_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class LibraryVersion(Base):
    __tablename__ = 'library_version'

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
