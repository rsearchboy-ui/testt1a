from __future__ import annotations
import ipaddress, os, re, socket, tempfile
from pathlib import Path
from urllib.parse import urlparse
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from starlette.background import BackgroundTask

app = FastAPI(title="Universal Video Downloader Vercel API", version="10.3.1")
# Vercel Functions have a 4.5 MB request/response payload ceiling.
# Keep a margin below that platform ceiling. This serverless route is
# suitable only for small files; larger media needs another delivery path.
MAX_FILE_BYTES = 4 * 1024 * 1024
MAX_FUNCTION_SECONDS = 300
TIKTOK_HOSTS = {"tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"}


def validate_public_url(url: str) -> str:
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise HTTPException(400, "Enter a valid http(s) URL.")
    host = p.hostname.lower().rstrip(".")
    if host == "tiktok.com" or host.endswith(".tiktok.com"):
        raise HTTPException(403, "TikTok server-side inspection and downloads are disabled in this Vercel edition. The Viewer uses TikTok's official client-side embed and may remain unavailable in restricted regions.")
    try:
        infos = socket.getaddrinfo(host, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
        if not infos:
            raise ValueError("No DNS results")
        for item in infos:
            ip = ipaddress.ip_address(item[4][0])
            if not ip.is_global:
                raise ValueError("Non-public destination")
    except Exception:
        raise HTTPException(400, "URL host could not be verified as a public internet destination.")
    return url


@app.get("/health")
@app.get("/api/health")
def health():
    try:
        import yt_dlp
        ytdlp = getattr(yt_dlp.version, "__version__", "unknown")
    except Exception:
        ytdlp = "not installed"
    return {"ok": True, "app_version": "10.3.1", "edition": "Vercel Hobby", "yt_dlp": ytdlp,  "max_file_mb": MAX_FILE_BYTES // (1024 * 1024),
            "max_function_seconds": MAX_FUNCTION_SECONDS,
            "response_payload_limit_mb": 4.5,
            "queue_mode": "one URL per function invocation, sequential in browser",
            "tiktok_downloads": False}


@app.get("/inspect")
@app.get("/api/inspect")
def inspect(url: str = Query(..., min_length=8, max_length=4096)):
    validate_public_url(url)
    try:
        import yt_dlp
        opts = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True,
                "socket_timeout": 12, "retries": 0, "extractor_retries": 0, "no_color": True}
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
        return {"ok": True, "title": info.get("title") or "Untitled", "duration": info.get("duration"),
                "thumbnail": info.get("thumbnail"), "extractor": info.get("extractor_key"),
                "webpage_url": info.get("webpage_url") or url}
    except HTTPException:
        raise
    except Exception as exc:
        return JSONResponse({"ok": False, "error": str(exc)[:900]}, status_code=422)


@app.get("/download")
@app.get("/api/download")
def download(url: str = Query(..., min_length=8, max_length=4096)):
    validate_public_url(url)
    tempdir = Path(tempfile.mkdtemp(prefix="uvd_"))
    try:
        import yt_dlp
        opts = {"quiet": True, "no_warnings": True, "noplaylist": True, "outtmpl": str(tempdir / "%(title).80B.%(ext)s"),
                "restrictfilenames": True, "trim_file_name": 90, "max_filesize": MAX_FILE_BYTES,
                "socket_timeout": 20, "retries": 1, "fragment_retries": 1, "continuedl": False,
                "nopart": True, "no_color": True}
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            if not info:
                raise RuntimeError("The source did not return a downloadable media file.")
        files = [x for x in tempdir.iterdir() if x.is_file() and x.stat().st_size > 0]
        if not files:
            raise RuntimeError("No output file was created.")
        path = max(files, key=lambda x: x.stat().st_size)
        if path.stat().st_size > MAX_FILE_BYTES:
            raise RuntimeError("File exceeds the 4 MB Vercel Hobby response-safe limit. This serverless edition cannot deliver larger files directly.")
        name = re.sub(r'[^A-Za-z0-9._ -]+', '_', path.name)[:150] or "video.mp4"
        def cleanup():
            import shutil
            shutil.rmtree(tempdir, ignore_errors=True)
        return FileResponse(path, filename=name, media_type="application/octet-stream", background=BackgroundTask(cleanup))
    except HTTPException:
        import shutil; shutil.rmtree(tempdir, ignore_errors=True); raise
    except Exception as exc:
        import shutil; shutil.rmtree(tempdir, ignore_errors=True)
        raise HTTPException(422, str(exc)[:900])
