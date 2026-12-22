import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from .. import config
from ..auth import verify_token
from ..db import SYNC_TABLES, TABLE_COLUMNS, get_conn, next_server_seq

router = APIRouter(prefix="/api/archive", tags=["archive"], dependencies=[Depends(verify_token)])

def _safe_filename(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|\s]+', "_", name).strip("_") or "untitled"

@router.get("/export")
def export_archive():
    now = datetime.now(timezone.utc)
    data = {}
    counts = {}

    with get_conn() as conn:
        for table in SYNC_TABLES:
            rows = conn.execute(f"SELECT * FROM {table} WHERE deleted_at IS NULL").fetchall()
            data[table] = [dict(r) for r in rows]
            counts[table] = len(data[table])

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        manifest = {
            "schema_version": config.SCHEMA_VERSION,
            "exported_at": now.isoformat(),
            "app": "ZettelBox",
            "counts": counts,
        }
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        zf.writestr("data.json", json.dumps(data, ensure_ascii=False, indent=2))

        # Write binary assets
        att_ext_map = {}
        for att in data.get("attachments", []):
            ext = config.ALLOWED_IMAGE_MIMES.get(att["mime_type"], ".bin")
            att_ext_map[att["id"]] = ext
            p = config.ASSETS_DIR / f"{att['sha256']}{ext}"
            if p.exists():
                zf.writestr(f"assets/{att['id']}{ext}", p.read_bytes())

        # Write human-readable markdown copies
        cat_map = {c["id"]: c for c in data.get("categories", [])}
        for card in data.get("cards", []):
            cat = cat_map.get(card["category_id"])
            cat_folder = _safe_filename(f"{cat['code']}_{cat['name']}" if cat else "uncategorized")
            card_file = _safe_filename(card["zettel_id"]) + ".md"
            md_body = card.get("content", "")
            for att_id, ext in att_ext_map.items():
                md_body = md_body.replace(f"asset://{att_id}", f"../../assets/{att_id}{ext}")
            safe_title = card.get("title", "").replace('"', "'")
            frontmatter = (
                f"---\n"
                f"id: {card['id']}\n"
                f"zettel_id: \"{card['zettel_id']}\"\n"
                f"title: \"{safe_title}\"\n"
                f"updated_at: {card['updated_at']}\n"
                f"---\n\n"
                f"# {card.get('title') or card['zettel_id']}\n\n"
                f"{md_body}\n"
            )
            zf.writestr(f"markdown/{cat_folder}/{card_file}", frontmatter)

    buf.seek(0)
    filename = f"zettelbox-backup-{now.strftime('%Y%m%d-%H%M%S')}.zip"
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

@router.post("/import")
async def import_archive(
    file: UploadFile = File(...),
    mode: str = Query("merge", pattern="^(merge|replace)$"),
):
    raw = await file.read()
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw), "r")
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid ZIP archive")

    if "manifest.json" not in zf.namelist() or "data.json" not in zf.namelist():
        raise HTTPException(status_code=400, detail="Archive missing manifest.json or data.json")

    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
    if str(manifest.get("schema_version")) != config.SCHEMA_VERSION:
        raise HTTPException(status_code=400, detail="Unsupported schema_version")

    data = json.loads(zf.read("data.json").decode("utf-8"))
    imported_counts = {t: 0 for t in SYNC_TABLES}

    # Restore assets
    config.ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    att_by_id = {a["id"]: a for a in data.get("attachments", [])}
    for name in zf.namelist():
        if name.startswith("assets/") and not name.endswith("/"):
            blob = zf.read(name)
            stem = name.split("/", 1)[1].rsplit(".", 1)[0]
            att = att_by_id.get(stem)
            mime = att["mime_type"] if att else "image/png"
            ext = config.ALLOWED_IMAGE_MIMES.get(mime, ".bin")
            sha = hashlib.sha256(blob).hexdigest()
            dest = config.ASSETS_DIR / f"{sha}{ext}"
            if not dest.exists():
                dest.write_bytes(blob)

    with get_conn() as conn:
        try:
            if mode == "replace":
                for table in SYNC_TABLES:
                    conn.execute(f"DELETE FROM {table}")

            for table in SYNC_TABLES:
                cols = TABLE_COLUMNS[table]
                placeholders = ", ".join(["?"] * len(cols))
                col_names = ", ".join(cols)
                updates = ", ".join([f"{c}=excluded.{c}" for c in cols if c != "id"])

                for row in data.get(table, []):
                    seq = next_server_seq(conn)
                    rec = dict(row)
                    rec["server_seq"] = seq
                    rec["version"] = int(rec.get("version", 1)) + 1
                    vals = [rec.get(c) for c in cols]
                    conn.execute(
                        f"INSERT INTO {table} ({col_names}) VALUES ({placeholders}) "
                        f"ON CONFLICT(id) DO UPDATE SET {updates}",
                        vals,
                    )
                    imported_counts[table] += 1
            conn.commit()
        except Exception:
            conn.rollback()
            raise

    return {"status": "ok", "mode": mode, "imported": imported_counts}
