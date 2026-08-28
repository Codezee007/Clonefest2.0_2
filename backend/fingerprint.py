"""
Deterministic fingerprinting for incoming error events.

Why deterministic first, LLM second:
- Deterministic fingerprints (hash of exception type + normalized top
  stack frames) are fast, free, and 100% consistent — the same bug
  producing 10,000 events must ALWAYS map to the same fingerprint.
  An LLM call per-event would be slow, costly, and non-deterministic
  (the same input could get grouped differently across calls).
- LLMs are reserved for the harder case: deciding whether two
  DIFFERENT fingerprints are actually the same underlying bug
  (e.g. a race condition that manifests with slightly different
  stack traces). That's semantic similarity, not exact matching,
  and is handled in duplicate_detection.py, invoked only when a new
  fingerprint appears (not on every event).
"""
import hashlib
import re


def _normalize_stack_frame(frame: str) -> str:
    """Strip line numbers, memory addresses, and file-specific noise
    so semantically-identical frames hash the same way."""
    frame = re.sub(r":\d+", "", frame)               # line numbers
    frame = re.sub(r"0x[0-9a-fA-F]+", "0xADDR", frame)  # addresses
    frame = re.sub(r"\s+", " ", frame).strip()
    return frame


def compute_fingerprint(exception_type: str, stack_trace: str, top_n_frames: int = 3) -> str:
    """
    Fingerprint = hash(exception_type + top N normalized stack frames).
    Using only the top frames (closest to the error origin) avoids
    fragmenting identical bugs across many fingerprints just because
    deeper frames (framework internals, etc.) vary slightly.
    """
    lines = [ln for ln in stack_trace.strip().splitlines() if ln.strip()]
    top_frames = lines[:top_n_frames]
    normalized = [_normalize_stack_frame(f) for f in top_frames]

    basis = exception_type.strip() + "|" + "|".join(normalized)
    return hashlib.sha256(basis.encode("utf-8")).hexdigest()[:16]
