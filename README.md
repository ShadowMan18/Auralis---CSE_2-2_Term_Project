# Auralis

Auralis is a web application with a React/TypeScript frontend and a Flask backend. The backend provides authentication and audio-processing APIs; the frontend contains the application UI.

## Project structure

- `Auralis/frontend/` — React, TypeScript, and Vite application.
- `Auralis/backend/` — Flask API, authentication, database models, and audio-processing services.

## Requirements

- Node.js and npm
- Python 3
- A configured backend environment and database for running the full application

## Set up the backend

```powershell
cd Auralis/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Configure the backend's required environment variables and database connection in a local `.env` file before starting the API:

```powershell
python app.py
```

Keep `.env` files and credentials private; do not commit secrets.

## Run the frontend

```powershell
cd Auralis/frontend
npm install
npm run dev
```

Vite prints the local development URL when the server starts. Other available frontend commands are `npm run build` and `npm run lint`.

## Generate a password hash

The backend uses Werkzeug's `generate_password_hash()` when users sign up and `check_password_hash()` when they log in. To generate a compatible hash locally, run this from `Auralis/backend`:

```powershell
python auth_service\hash_password.py
```

Enter the password at the prompt. Input is hidden, and the generated hash is printed to the terminal. The utility uses Werkzeug's default password-hashing method, matching the backend's signup code. Treat the resulting hash as sensitive data.

## Reference Audio Library, Neon Storage & Migrations

Reference recordings, DSP spectrogram fingerprints, species metadata, and admin-editable PANN AudioSet mappings are stored in Neon Postgres.

### Environment variables

Set in `Auralis/backend/.env`:

- `DATABASE_URL` — Neon Postgres connection string used by Flask.
- `DIRECT_DATABASE_URL` — Optional direct (unpooled) Neon connection string used by Alembic migrations.
- `STORAGE_BACKEND` — Audio storage backend (`neon`, default).
- `MAX_REFERENCE_FILE_MB` / `MAX_REFERENCE_FILE_BYTES` — Max reference upload size per file (default `10` MB).
- `AURALIS_VERSION_CHECK_INTERVAL_S` — Multi-worker version poll throttle in seconds (default `3.0`).
- `AURALIS_AUDIO_CACHE_DIR` — Local temp/cache directory for materialized audio files.

### Database migration & initial data seeding

Run from `Auralis/backend`:

```powershell
alembic upgrade head
```

The migration creates the `species`, `recordings`, `recording_audio`, `fingerprints`, `fingerprint_config`, `library_version`, `pann_categories`, `pann_tag_map`, `pann_rules`, and `pann_mapping_version` tables, and idempotently seeds initial species and PANN mappings from `pann_label_mapping.py`.

To ingest the existing `samples/references/*.mp3` files into Neon (preserving sequence numbers, storing bytes without re-encoding, and marking them `cnn_trained = TRUE` for `phase1`):

```powershell
python scripts/import_existing_references.py
```

### PANN label mapping workflow

- PANN mappings are edited in the Admin Console under **PANN Mappings** (or via `/api/admin/pann/*`).
- To re-seed missing defaults without overwriting admin edits:
  ```powershell
  python scripts/seed_pann_mappings.py
  ```
- To overwrite all edits and reset to `pann_label_mapping.py` defaults:
  ```powershell
  python scripts/seed_pann_mappings.py --reset --confirm
  ```
- Export/import JSON backups directly from the **PANN Mappings** tab.

### CNN training handoff workflow (`export -> train -> mark trained`)

1. Export reference clips from Neon (streams one clip at a time, incremental SHA-256 skip, writes `manifest.csv`):
   ```powershell
   python scripts/export_dataset.py --out-dir processor/audio_processing/exported_references
   # Or only untrained clips:
   python scripts/export_dataset.py --out-dir processor/audio_processing/exported_references --only-untrained
   ```
   (Default layout is flat `<out_dir>/<species_slug>_<seq_no:03d>.<ext>` for `dataset_producer.py`; pass `--layout nested` for `<out_dir>/<species_slug>/<species_slug>_<seq_no:03d>.<ext>`. Note: species slugs containing `_` require `dataset_producer.py` to parse with `rsplit("_", 1)[0]`.)
2. Run your CNN dataset generation and training (`dataset_producer.py` -> `train_cnn.py`).
3. Mark the exported recordings as trained in Neon:
   ```powershell
   python scripts/mark_cnn_trained.py --manifest processor/audio_processing/exported_references/manifest.csv --model-version phase2
   ```

### Rebuilding DSP fingerprints

If `pipeline_config.py` DSP/extractor parameters change, ingestion refuses incompatible hashes until you rebuild all fingerprints from stored `recording_audio` (via **Library Status → Rebuild Fingerprints** in the Admin Console, or CLI):

```powershell
python scripts/rebuild_fingerprints.py --confirm
```

### Backend tests

Run from `Auralis/backend`:

```powershell
pytest -v
```
