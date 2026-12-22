from fastapi import APIRouter, Depends, HTTPException, Query
from ..auth import verify_token
from ..db import SYNC_TABLES, TABLE_COLUMNS, get_conn, get_current_seq, next_server_seq
from ..models import AcceptedItem, ConflictItem, SyncPullResponse, SyncPushRequest, SyncPushResponse

router = APIRouter(prefix="/api/sync", tags=["sync"], dependencies=[Depends(verify_token)])

@router.post("/push", response_model=SyncPushResponse)
def push_changes(payload: SyncPushRequest):
    accepted = []
    conflicts = []

    with get_conn() as conn:
        try:
            for item in payload.changes:
                if item.table not in TABLE_COLUMNS:
                    raise HTTPException(status_code=400, detail=f"Unknown table: {item.table}")

                existing = conn.execute(
                    f"SELECT * FROM {item.table} WHERE id = ?",
                    (item.id,),
                ).fetchone()

                if existing is not None and int(existing["version"]) > item.base_version:
                    conflicts.append(
                        ConflictItem(
                            table=item.table,
                            id=item.id,
                            server_record=dict(existing),
                        )
                    )
                    continue

                new_version = (int(existing["version"]) + 1) if existing is not None else max(1, item.base_version + 1)
                seq = next_server_seq(conn)

                cols = TABLE_COLUMNS[item.table]
                record = dict(item.data)
                record["id"] = item.id
                record["version"] = new_version
                record["server_seq"] = seq

                values = [record.get(c) for c in cols]
                placeholders = ", ".join(["?"] * len(cols))
                col_names = ", ".join(cols)
                updates = ", ".join([f"{c}=excluded.{c}" for c in cols if c != "id"])

                conn.execute(
                    f"INSERT INTO {item.table} ({col_names}) VALUES ({placeholders}) "
                    f"ON CONFLICT(id) DO UPDATE SET {updates}",
                    values,
                )
                accepted.append(
                    AcceptedItem(
                        table=item.table,
                        id=item.id,
                        version=new_version,
                        server_seq=seq,
                    )
                )

            conn.commit()
            latest = get_current_seq(conn)
        except Exception:
            conn.rollback()
            raise

    return SyncPushResponse(accepted=accepted, conflicts=conflicts, server_seq=latest)

@router.get("/pull", response_model=SyncPullResponse)
def pull_changes(since_seq: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=2000)):
    changes = {t: [] for t in SYNC_TABLES}
    all_rows = []

    with get_conn() as conn:
        for table in SYNC_TABLES:
            rows = conn.execute(
                f"SELECT * FROM {table} WHERE server_seq > ? ORDER BY server_seq ASC LIMIT ?",
                (since_seq, limit + 1),
            ).fetchall()
            for r in rows:
                d = dict(r)
                all_rows.append((int(d["server_seq"]), table, d))

        all_rows.sort(key=lambda x: x[0])
        has_more = len(all_rows) > limit
        sliced = all_rows[:limit]
        latest_seq = since_seq

        for seq, table, d in sliced:
            changes[table].append(d)
            if seq > latest_seq:
                latest_seq = seq

        if not sliced:
            latest_seq = max(since_seq, get_current_seq(conn))

    return SyncPullResponse(changes=changes, latest_seq=latest_seq, has_more=has_more)
