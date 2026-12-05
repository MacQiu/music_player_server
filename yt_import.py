"""Audio import helpers powered by yt-dlp."""

from __future__ import annotations

import glob
import os
import shutil
import sys
import tempfile
import urllib.parse
import urllib.request
from typing import Any

MAX_AUDIO_BYTES = 100 * 1024 * 1024
MAX_THUMBNAIL_BYTES = 10 * 1024 * 1024

_CONTENT_TYPE_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
_ALLOWED_THUMB_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp"}


class UrlImportError(Exception):
    """Raised when a URL cannot be validated or downloaded."""


def validate_url(url: str) -> str:
    """Validate and normalize an http(s) URL."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise ValueError("url is required")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("url must start with http:// or https://")
    return cleaned


def _has_binaries_in(folder: str) -> bool:
    ext = ".exe" if os.name == "nt" else ""
    return (
        os.path.isfile(os.path.join(folder, f"ffmpeg{ext}"))
        and os.path.isfile(os.path.join(folder, f"ffprobe{ext}"))
    )


def _ffmpeg_location() -> str | None:
    loc = (os.environ.get("SPECTRUM_FFMPEG_LOCATION") or "").strip()
    if loc:
        return loc
    if getattr(sys, "frozen", False):
        exe_dir = os.path.dirname(sys.executable)
        for bundled in (os.path.join(exe_dir, "ffmpeg"), exe_dir):
            if _has_binaries_in(bundled):
                return bundled
    if shutil.which("ffmpeg") and shutil.which("ffprobe"):
        return None
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA") or ""
        if local_app:
            candidates = [
                os.path.join(local_app, "Microsoft", "WinGet", "Links"),
                *sorted(
                    glob.glob(os.path.join(local_app, "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg*", "*", "bin")),
                    reverse=True,
                ),
            ]
            for folder in candidates:
                if _has_binaries_in(folder):
                    return folder
    return None


def _has_ffmpeg() -> bool:
    if _ffmpeg_location():
        return True
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def _extract_meta_fields(info: dict[str, Any], fallback_url: str) -> dict[str, Any]:
    title = (info.get("track") or info.get("title") or "").strip()
    artist = (
        info.get("artist")
        or info.get("creator")
        or info.get("uploader")
        or info.get("channel")
        or ""
    ).strip() or None
    album = (info.get("album") or "").strip() or None
    duration = info.get("duration")
    try:
        duration_val = float(duration) if duration is not None else None
    except (TypeError, ValueError):
        duration_val = None
    thumbnail_url = (info.get("thumbnail") or "").strip() or None
    return {
        "title": title,
        "artist": artist,
        "album": album,
        "duration": duration_val,
        "thumbnail_url": thumbnail_url,
        "webpage_url": info.get("webpage_url") or fallback_url,
    }


def _import_yt_dlp():
    try:
        import yt_dlp
        return yt_dlp
    except ImportError as exc:
        raise UrlImportError(
            "yt-dlp is not installed in the server environment. Run `pip install yt-dlp`."
        ) from exc


def preview_url(url: str) -> dict[str, Any]:
    """Fetch metadata for a URL without downloading the media."""
    cleaned = validate_url(url)
    yt_dlp = _import_yt_dlp()
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(cleaned, download=False)
    except Exception as exc:
        raise UrlImportError(f"Could not fetch link info: {exc}") from exc

    if not isinstance(info, dict):
        raise UrlImportError("Could not extract metadata from link")
    return _extract_meta_fields(info, cleaned)


def download_audio_from_url(
    url: str,
    staging_parent: str,
    preferred_codec: str = "mp3",
    quality: str = "320",
) -> dict[str, Any]:
    """Download best audio from a URL into a fresh temp directory under staging_parent.

    Caller is responsible for moving ``result['filepath']`` and removing ``result['tmp_dir']``.
    """
    cleaned = validate_url(url)
    yt_dlp = _import_yt_dlp()

    os.makedirs(staging_parent, exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="_yt_", dir=staging_parent)

    has_ffmpeg = _has_ffmpeg()
    ydl_opts: dict[str, Any] = {
        "format": "bestaudio/best" if has_ffmpeg else "bestaudio[ext=m4a]/bestaudio/best",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "overwrites": True,
        "max_filesize": MAX_AUDIO_BYTES,
        "outtmpl": os.path.join(tmp_dir, "audio.%(ext)s"),
    }
    ffmpeg_loc = _ffmpeg_location()
    if ffmpeg_loc:
        ydl_opts["ffmpeg_location"] = ffmpeg_loc

    if has_ffmpeg and preferred_codec != "best":
        ydl_opts["postprocessors"] = [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": preferred_codec,
                "preferredquality": quality,
            }
        ]

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(cleaned, download=True)
            if not isinstance(info, dict):
                raise UrlImportError("Could not download audio from link")

            requested = (info.get("requested_downloads") or [{}])[0]
            final_path = requested.get("filepath") or ydl.prepare_filename(info)

        if not final_path or not os.path.isfile(final_path):
            # Fallback: look for the downloaded file in tmp_dir
            candidates = [
                os.path.join(tmp_dir, f)
                for f in os.listdir(tmp_dir)
                if not f.endswith(".part") and os.path.isfile(os.path.join(tmp_dir, f))
            ]
            if not candidates:
                raise UrlImportError("Audio download produced no output file")
            final_path = candidates[0]

        if os.path.getsize(final_path) > MAX_AUDIO_BYTES:
            raise UrlImportError("Downloaded audio exceeds 100 MB limit")

        meta = _extract_meta_fields(info, cleaned)
        meta["filepath"] = final_path
        meta["ext"] = os.path.splitext(final_path)[1].lower() or f".{preferred_codec}"
        meta["tmp_dir"] = tmp_dir
        return meta
    except UrlImportError:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise UrlImportError(f"Audio download failed: {exc}") from exc


def download_thumbnail_bytes(thumbnail_url: str) -> tuple[bytes, str] | None:
    """Best-effort download of a remote thumbnail image. Returns (bytes, ext) or None."""
    if not thumbnail_url:
        return None
    try:
        parsed = urllib.parse.urlparse(thumbnail_url)
        if parsed.scheme not in ("http", "https"):
            return None
        req = urllib.request.Request(
            thumbnail_url,
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            data = resp.read(MAX_THUMBNAIL_BYTES + 1)
            if not data or len(data) > MAX_THUMBNAIL_BYTES:
                return None
            ext = _CONTENT_TYPE_EXT.get(ctype)
            if not ext:
                url_ext = os.path.splitext(parsed.path)[1].lower()
                ext = url_ext if url_ext in _ALLOWED_THUMB_EXTS else ".jpg"
            return data, ext
    except Exception:
        return None
