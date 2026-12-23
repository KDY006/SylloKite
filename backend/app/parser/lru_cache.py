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
        try:
            os.utime(target, None)
        except FileNotFoundError:
            return None
        return target

    def put(self, sha256: str, data: bytes) -> Path:
        target = self._path_for(sha256)
        with tempfile.NamedTemporaryFile(dir=self.cache_dir, delete=False) as handle:
            tmp = Path(handle.name)
            handle.write(data)
        try:
            tmp.replace(target)
        except PermissionError:
            if not target.exists():
                raise
        finally:
            tmp.unlink(missing_ok=True)
        self._evict_if_needed(protected=target)
        return target

    def _evict_if_needed(self, protected: Path | None = None) -> None:
        entries = []
        for path in self.cache_dir.glob("*.pdf"):
            try:
                stat = path.stat()
                entries.append((stat.st_mtime, stat.st_size, path))
            except FileNotFoundError:
                continue
        total = sum(size for _, size, _ in entries)
        if total <= self.max_bytes:
            return
        for _, size, path in sorted(entries):
            if total <= self.max_bytes:
                break
            if protected and path == protected:
                continue
            try:
                path.unlink(missing_ok=True)
            except PermissionError:
                continue
            total -= size
