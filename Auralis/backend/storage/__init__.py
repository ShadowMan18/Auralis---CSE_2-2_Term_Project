import os

from storage.base import AudioStorage, compute_sha256_and_key, normalize_ext
from storage.neon_storage import NeonStorage


def get_storage(backend: str | None = None) -> AudioStorage:
    selected = (backend or os.environ.get('STORAGE_BACKEND', 'neon')).strip().lower()
    if selected == 'neon':
        return NeonStorage()
    raise ValueError(f"Unsupported STORAGE_BACKEND: '{selected}'")


__all__ = [
    'AudioStorage',
    'NeonStorage',
    'compute_sha256_and_key',
    'normalize_ext',
    'get_storage',
]
