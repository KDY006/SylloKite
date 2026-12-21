from __future__ import annotations

import os
import tempfile
from pathlib import Path


class PdfLruCache:
    """Filesystem LRU cache for source PDFs keyed by sha256, capped at max_bytes."""

    def __init__(self, cache_dir: str | Path | None = None, max_mb: int = 180) -> None:
        base_dir = Path(cache_dir) if cache_dir else Path(tempfile.gettempdir()) / "syllokite_pdf_cache"
        self.cache_dir = base_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.max_bytes = max_mb * 1024 * 1024

    def _path_for(self, sha256: str) -> Path:
        safe = "".join(c for c in sha256.lower() if c in "0123456789abcdef")
        if len(safe) != 64:
            raise ValueError("Invalid SHA-256 digest")
        return self.cache_dir / f"{safe}.pdf"

    def get(self, sha256: str) -> Path | None:
        target = self._path_for(sha256)
        if not target.exists():
            return None
        os.utime(target, None)
        return target

    def put(self, sha256: str, data: bytes) -> Path:
        target = self._path_for(sha256)
        tmp = target.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(target)
        os.utime(target, None)
        self._evict_if_needed(protected=target)
        return target

    def _evict_if_needed(self, protected: Path | None = None) -> None:
        entries = [p for p in self.cache_dir.glob("*.pdf") if p.is_file()]
        total = sum(p.stat().st_size for p in entries)
        if total <= self.max_bytes:
            return
        entries.sort(key=lambda p: p.stat().st_mtime)
        for path in entries:
            if total <= self.max_bytes:
                break
            if protected and path == protected:
                continue
            size = path.stat().st_size
            path.unlink(missing_ok=True)
            total -= size
