import base64
import uuid
from dataclasses import dataclass
from pathlib import Path
from fastapi import HTTPException
from ..config import settings

ALLOWED_MIME = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "audio/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/wav": ".wav",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
}

MAX_BYTES = 12 * 1024 * 1024


@dataclass
class SavedMedia:
    url: str
    file_path: Path
    mime_type: str
    size_bytes: int
    raw_base64: str


def get_upload_dir() -> Path:
    root = Path(__file__).resolve().parents[3]
    upload_path = Path(settings.UPLOAD_DIR)
    if not upload_path.is_absolute():
        upload_path = root / upload_path
    upload_path.mkdir(parents=True, exist_ok=True)
    return upload_path


def save_base64_media(mime_type: str, base64_data: str) -> SavedMedia:
    normalized = mime_type.lower().split(";")[0].strip()
    ext = ALLOWED_MIME.get(normalized)
    if not ext:
        raise HTTPException(status_code=400, detail=f"Unsupported media type: {mime_type}")

    raw_b64 = base64_data.split(",", 1)[1] if "," in base64_data else base64_data
    try:
        raw_bytes = base64.b64decode(raw_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 media payload")

    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded media file is empty")
    if len(raw_bytes) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 12MB limit")

    upload_dir = get_upload_dir()
    filename = f"{uuid.uuid4()}{ext}"
    file_path = upload_dir / filename
    file_path.write_bytes(raw_bytes)

    return SavedMedia(
        url=f"/api/uploads/{filename}",
        file_path=file_path,
        mime_type=normalized,
        size_bytes=len(raw_bytes),
        raw_base64=raw_b64,
    )
