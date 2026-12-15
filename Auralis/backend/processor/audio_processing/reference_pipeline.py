"""Shared DSP preprocessing and fingerprint-extraction pipeline for reference audio.

Used by both offline/admin ingestion (library_service) and query-time
matching (processor.py) so reference and query spectrograms/hashes are
guaranteed to come from the exact same math.
"""

import logging
from typing import Dict, List, Optional, Tuple

import librosa
import numpy as np

from processor.audio_processing import pipeline_config as cfg
from processor.audio_processing.audio_matcher import AudioMatcher
from processor.audio_processing.audio_processing import AudioPreprocessor
from processor.audio_processing.bandpass import apply_bandpass
from processor.audio_processing.stft import stft, to_log_frequency_spectrogram

logger = logging.getLogger(__name__)


def current_fingerprint_config_dict() -> dict:
    """Return canonical JSON-serializable snapshot of all DSP/fingerprint settings."""
    return {
        "reference_spec": {
            "target_sample_rate": cfg.REFERENCE_SPEC.target_sample_rate,
            "target_channels": cfg.REFERENCE_SPEC.target_channels,
            "target_duration": cfg.REFERENCE_SPEC.target_duration,
            "hop_duration": cfg.REFERENCE_SPEC.hop_duration,
            "amplitude_range": list(cfg.REFERENCE_SPEC.amplitude_range),
        },
        "bandpass_params": dict(cfg.BANDPASS_PARAMS),
        "stft_params": dict(cfg.STFT_PARAMS),
        "log_freq_params": dict(cfg.LOG_FREQ_PARAMS),
        "extract_params": {
            k: (list(v) if isinstance(v, tuple) else v)
            for k, v in cfg.EXTRACT_PARAMS.items()
        },
        "matcher_params": dict(cfg.MATCHER_PARAMS),
        "pitch_augment_steps": list(cfg.PITCH_AUGMENT_STEPS),
        "tempo_augment_rates": list(cfg.TEMPO_AUGMENT_RATES),
    }


def compute_log_spectrogram(waveform: np.ndarray, sample_rate: int) -> np.ndarray:
    filtered = apply_bandpass(waveform, sample_rate, **cfg.BANDPASS_PARAMS)
    spectrogram_complex, freqs, _times = stft(filtered, sample_rate, **cfg.STFT_PARAMS)
    log_spectrogram, _log_freqs = to_log_frequency_spectrogram(
        spectrogram_complex, freqs, **cfg.LOG_FREQ_PARAMS
    )
    return log_spectrogram


def augmented_waveforms(waveform: np.ndarray, sample_rate: int, label_hint: str = "?"):
    """Yield (variant_label, float32_waveform) across pipeline_config's augmentation grid."""
    for n_steps in cfg.PITCH_AUGMENT_STEPS:
        for rate in cfg.TEMPO_AUGMENT_RATES:
            if n_steps == 0.0 and rate == 1.0:
                yield "orig", waveform.astype("float32")
                continue
            try:
                y = waveform
                label = "orig"
                if n_steps != 0.0:
                    try:
                        y = librosa.effects.pitch_shift(y=y, sr=sample_rate, n_steps=n_steps)
                    except TypeError:
                        y = librosa.effects.pitch_shift(y, sample_rate, n_steps)
                    label = f"pitch{n_steps:+.0f}"
                if rate != 1.0:
                    try:
                        y = librosa.effects.time_stretch(y=y, rate=rate)
                    except TypeError:
                        y = librosa.effects.time_stretch(y, rate)
                    label = f"{label}_rate{rate:.2f}"
                yield label, y.astype("float32")
            except Exception as exc:
                logger.warning(
                    "'%s': skipping augmentation variant (pitch=%+.1f, rate=%.2f) -- "
                    "clip likely too short for this stretch factor: %s",
                    label_hint, n_steps, rate, exc,
                )


def extract_recording_fingerprints(
    file_obj,
    label_hint: str = "?",
) -> Dict[Optional[str], List[Tuple[int, int]]]:
    """Run AudioPreprocessor + augmentation grid + spectrogram + AudioMatcher hashing.

    Returns dict mapping variant_label (None for 'orig', str for augmented variants)
    to a list of (hash, anchor_time) tuples.
    """
    preprocessor = AudioPreprocessor()
    windows = preprocessor.process(file_obj, cfg.REFERENCE_SPEC)
    base_waveform = windows[0]
    sample_rate = cfg.REFERENCE_SPEC.target_sample_rate

    matcher = AudioMatcher(**cfg.MATCHER_PARAMS)
    variant_fingerprints: Dict[Optional[str], List[Tuple[int, int]]] = {}

    for label, waveform in augmented_waveforms(base_waveform, sample_rate, label_hint):
        spectrogram = compute_log_spectrogram(waveform, sample_rate)
        keypoints = matcher.extract_keypoints(spectrogram, **cfg.EXTRACT_PARAMS)
        fp = matcher.build_fingerprint(keypoints, **cfg.MATCHER_PARAMS)
        db_variant = None if label == "orig" else label
        variant_fingerprints[db_variant] = fp
        if not fp:
            logger.warning(
                "'%s' (%s) produced ZERO fingerprint hashes for current extract_keypoints settings.",
                label_hint, label,
            )

    return variant_fingerprints
