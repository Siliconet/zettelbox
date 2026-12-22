import hashlib
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from .. import config
from ..auth import verify_token
from ..db import get_conn, next_server_seq

router = APIRouter(prefix="/api/attachments", tags=["attachments"], dependencies=[Depends(verify_token)])

def _asset_path(sha256: str, mime_type: str):
    ext = config.ALLOWED_IMAGE_MIMES.get(mime_type, ".bin")
    return config.ASSETS_DIR / f"{sha256}{ext}"

@router.post("/{attachment_id}")
async def upload_attachment(
    attachment_id: str,
    file: UploadFile = File(...),
    width: int = Form(0),
    height: int = Form(0),
):
    mime = (file.content_type or "").lower()
    if mime not in config.ALLOWED_IMAGE_MIMES:
        raise HTTPException(status_code=400, detail=f"Unsupported image type: {mime}")

    raw = await file.read()
    if len(raw) > config.MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds 10MB limit")

    sha = hashlib.sha256(raw).hexdigest()
    target_path = _asset_path(sha, mime)
    if not target_path.exists():
        config.ASSETS_DIR.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(raw)

    now = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        seq = next_server_seq(conn)
        conn.execute(
            '''INSERT INTO attachments (id, sha256, mime_type, size_bytes, width, height, original_name, version, server_seq, created_at, updated_at, deleted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, NULL)
               ON CONFLICT(id) DO UPDATE SET
                 sha256=excluded.sha256, mime_type=excluded.mime_type, size_bytes=excluded.size_bytes,
                 width=excluded.width, height=excluded.height, original_name=excluded.original_name,
                 version=attachments.version+1, server_seq=excluded.server_seq, updated_at=excluded.updated_at, deleted_at=NULL''',
            (attachment_id, sha, mime, len(raw), width, height, file.filename or "", seq, now, now),
        )
        conn.commit()

    return {
        "id": attachment_id,
        "sha256": sha,
        "mime_type": mime,
        "size_bytes": len(raw),
        "width": width,
        "height": height,
    }

@router.get("/{attachment_id}")
def download_attachment(attachment_id: str):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM attachments WHERE id = ? AND deleted_at IS NULL",
            (attachment_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Attachment not found")

    file_path = _asset_path(row["sha256"], row["mime_type"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Attachment binary missing")

    return FileResponse(
        path=str(file_path),
        media_type=row["mime_type"],
        headers={"Cache-Control": "private, max-age=31536000"},
    )
