"""add reference library, fingerprints, species, and pann mapping tables

Revision ID: a1b2c3d4e5f6
Revises: d1b9d727e16e
Create Date: 2026-12-13 20:50:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.orm import Session


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 'd1b9d727e16e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create species, reference library, and PANN mapping tables and seed defaults."""
    op.create_table(
        'species',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('slug', sa.Text(), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('scientific_name', sa.Text(), nullable=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('slug'),
    )

    op.create_table(
        'recordings',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('species_id', sa.Integer(), nullable=False),
        sa.Column('seq_no', sa.Integer(), nullable=False),
        sa.Column('storage_key', sa.Text(), nullable=False),
        sa.Column('sha256', sa.String(length=64), nullable=False),
        sa.Column('display_name', sa.Text(), nullable=False),
        sa.Column('original_name', sa.Text(), nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('source', sa.Text(), nullable=True),
        sa.Column('license', sa.Text(), nullable=True),
        sa.Column('location', sa.Text(), nullable=True),
        sa.Column('recorded_at', sa.Date(), nullable=True),
        sa.Column('duration_s', sa.Float(), nullable=False),
        sa.Column('sample_rate', sa.Integer(), nullable=False),
        sa.Column('format', sa.String(length=16), nullable=False),
        sa.Column('size_bytes', sa.Integer(), nullable=False),
        sa.Column('uploaded_by', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('cnn_trained', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('cnn_trained_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('cnn_model_version', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['species_id'], ['species.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['uploaded_by'], ['user.user_id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('sha256'),
        sa.UniqueConstraint('species_id', 'seq_no', name='uq_recordings_species_seq_no'),
        sa.UniqueConstraint('storage_key'),
    )
    op.create_index('ix_recordings_species_id', 'recordings', ['species_id'], unique=False)
    op.create_index('ix_recordings_cnn_trained', 'recordings', ['cnn_trained'], unique=False)

    op.create_table(
        'recording_audio',
        sa.Column('recording_id', sa.Integer(), nullable=False),
        sa.Column('data', sa.LargeBinary(), nullable=False),
        sa.Column('format', sa.String(length=16), nullable=False),
        sa.ForeignKeyConstraint(['recording_id'], ['recordings.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('recording_id'),
    )

    op.create_table(
        'fingerprints',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('recording_id', sa.Integer(), nullable=False),
        sa.Column('variant_label', sa.Text(), nullable=True),
        sa.Column('hash', sa.Integer(), nullable=False),
        sa.Column('anchor_time', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['recording_id'], ['recordings.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_fingerprints_recording_id', 'fingerprints', ['recording_id'], unique=False)
    op.create_index('ix_fingerprints_rec_variant', 'fingerprints', ['recording_id', 'variant_label'], unique=False)

    op.create_table(
        'fingerprint_config',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.Column('config_json', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table(
        'library_version',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('version', sa.BigInteger(), server_default='0', nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table(
        'pann_categories',
        sa.Column('slug', sa.String(length=64), nullable=False),
        sa.Column('species_id', sa.Integer(), nullable=True),
        sa.Column('is_animal', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('is_farm_specific', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('is_ignored', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('updated_by', sa.Integer(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['species_id'], ['species.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['updated_by'], ['user.user_id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('slug'),
    )

    op.create_table(
        'pann_tag_map',
        sa.Column('tag', sa.String(length=128), nullable=False),
        sa.Column('action', sa.String(length=16), nullable=False),
        sa.Column('category', sa.String(length=64), nullable=True),
        sa.Column('note', sa.String(length=500), nullable=True),
        sa.Column('updated_by', sa.Integer(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['category'], ['pann_categories.slug'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['updated_by'], ['user.user_id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('tag'),
    )

    op.create_table(
        'pann_rules',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('rule_type', sa.String(length=32), nullable=False),
        sa.Column('label', sa.String(length=128), nullable=False),
        sa.Column('category', sa.String(length=64), nullable=True),
        sa.Column('updated_by', sa.Integer(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['category'], ['pann_categories.slug'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['updated_by'], ['user.user_id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('rule_type', 'label', 'category', name='uq_pann_rules_type_label_cat'),
    )
    op.create_index(
        'uq_pann_rules_generic_label',
        'pann_rules',
        ['rule_type', 'label'],
        unique=True,
        postgresql_where=sa.text('category IS NULL'),
        sqlite_where=sa.text('category IS NULL'),
    )

    op.create_table(
        'pann_mapping_version',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('version', sa.BigInteger(), server_default='0', nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )

    # Seed initial species and PANN mappings idempotently when connected to DB
    from alembic import context as alembic_context
    if not alembic_context.is_offline_mode():
        from admin_service.services.pann_seed import seed_initial_species, seed_pann_mappings

        session = Session(bind=op.get_bind())
        seed_initial_species(session)
        seed_pann_mappings(session)
        session.flush()


def downgrade() -> None:
    """Drop PANN mapping, reference library, and species tables."""
    op.drop_table('pann_mapping_version')
    op.drop_index('uq_pann_rules_generic_label', table_name='pann_rules')
    op.drop_table('pann_rules')
    op.drop_table('pann_tag_map')
    op.drop_table('pann_categories')
    op.drop_table('library_version')
    op.drop_table('fingerprint_config')
    op.drop_index('ix_fingerprints_rec_variant', table_name='fingerprints')
    op.drop_index('ix_fingerprints_recording_id', table_name='fingerprints')
    op.drop_table('fingerprints')
    op.drop_table('recording_audio')
    op.drop_index('ix_recordings_cnn_trained', table_name='recordings')
    op.drop_index('ix_recordings_species_id', table_name='recordings')
    op.drop_table('recordings')
    op.drop_table('species')
