import sqlite3
import threading
from contextlib import contextmanager
from typing import Iterator
from . import config

_db_lock = threading.RLock()

SYNC_TABLES = [
    "categories",
    "cards",
    "card_anchors",
    "card_links",
    "keywords",
    "keyword_entries",
    "attachments",
]

SCHEMA_SQL = '''
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS sync_sequence (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    current_seq INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO sync_sequence (id, current_seq) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL,
    parent_id TEXT,
    zettel_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS card_anchors (
    id TEXT PRIMARY KEY,
    source_card_id TEXT NOT NULL,
    target_card_id TEXT NOT NULL,
    marker_label TEXT NOT NULL,
    quote_excerpt TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS card_links (
    id TEXT PRIMARY KEY,
    source_card_id TEXT NOT NULL,
    target_card_id TEXT NOT NULL,
    relation_note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS keywords (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS keyword_entries (
    id TEXT PRIMARY KEY,
    keyword_id TEXT NOT NULL,
    card_id TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    original_name TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_categories_seq ON categories(server_seq);
CREATE INDEX IF NOT EXISTS idx_cards_seq ON cards(server_seq);
CREATE INDEX IF NOT EXISTS idx_cards_cat ON cards(category_id);
CREATE INDEX IF NOT EXISTS idx_cards_parent ON cards(parent_id);
CREATE INDEX IF NOT EXISTS idx_anchors_seq ON card_anchors(server_seq);
CREATE INDEX IF NOT EXISTS idx_links_seq ON card_links(server_seq);
CREATE INDEX IF NOT EXISTS idx_keywords_seq ON keywords(server_seq);
CREATE INDEX IF NOT EXISTS idx_kw_entries_seq ON keyword_entries(server_seq);
CREATE INDEX IF NOT EXISTS idx_attachments_seq ON attachments(server_seq);
CREATE INDEX IF NOT EXISTS idx_attachments_sha ON attachments(sha256);
'''

TABLE_COLUMNS = {
    "categories": ["id", "code", "name", "description", "sort_order", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "cards": ["id", "category_id", "parent_id", "zettel_id", "title", "content", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "card_anchors": ["id", "source_card_id", "target_card_id", "marker_label", "quote_excerpt", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "card_links": ["id", "source_card_id", "target_card_id", "relation_note", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "keywords": ["id", "name", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "keyword_entries": ["id", "keyword_id", "card_id", "note", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
    "attachments": ["id", "sha256", "mime_type", "size_bytes", "width", "height", "original_name", "version", "server_seq", "created_at", "updated_at", "deleted_at"],
}

def init_db() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        conn.executescript(SCHEMA_SQL)
        conn.commit()

@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    with _db_lock:
        conn = sqlite3.connect(str(config.DB_PATH), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

def next_server_seq(conn: sqlite3.Connection) -> int:
    conn.execute("UPDATE sync_sequence SET current_seq = current_seq + 1 WHERE id = 1")
    row = conn.execute("SELECT current_seq FROM sync_sequence WHERE id = 1").fetchone()
    return int(row["current_seq"])

def get_current_seq(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT current_seq FROM sync_sequence WHERE id = 1").fetchone()
    return int(row["current_seq"]) if row else 0
