from abc import ABC, abstractmethod
import hashlib
from pathlib import Path
from typing import Tuple


def normalize_ext(ext: str) -> str:
    cleaned = (ext or '').strip().lower()
    if not cleaned:
        raise ValueError("File extension is required.")
    if not cleaned.startswith('.'):
        cleaned = f'.{cleaned}'
    return cleaned


def compute_sha256_and_key(data: bytes, ext: str) -> Tuple[str, str]:
    """Compute content-addressed storage_key and sha256 hex digest."""
    norm_ext = normalize_ext(ext)
    sha256 = hashlib.sha256(data).hexdigest()
    storage_key = f"references/{sha256[:2]}/{sha256}{norm_ext}"
    return storage_key, sha256


class AudioStorage(ABC):
    """Abstract storage backend for reference audio bytes."""

    @abstractmethod
    def save(self, data: bytes, ext: str, **kwargs) -> Tuple[str, str]:
        """Store audio bytes and return (storage_key, sha256)."""

    @abstractmethod
    def read(self, key: str, **kwargs) -> bytes:
        """Read and return raw audio bytes for the given storage key."""

    @abstractmethod
    def open_path(self, key: str, **kwargs) -> Path:
        """Materialize a local file path (temp/cache) for libraries like librosa."""

    @abstractmethod
    def delete(self, key: str, **kwargs) -> None:
        """Delete stored audio for the given storage key."""
