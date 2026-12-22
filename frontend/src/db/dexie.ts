import Dexie, { Table } from "dexie";
import type {
  AttachmentBlob,
  AttachmentMeta,
  Card,
  CardAnchor,
  CardLink,
  Category,
  Keyword,
  KeywordEntry,
  PendingChange,
} from "../core/types";

export interface SyncMetaRow {
  key: string;
  value: string;
}

class ZettelBoxDB extends Dexie {
  categories!: Table<Category, string>;
  cards!: Table<Card, string>;
  card_anchors!: Table<CardAnchor, string>;
  card_links!: Table<CardLink, string>;
  keywords!: Table<Keyword, string>;
  keyword_entries!: Table<KeywordEntry, string>;
  attachments!: Table<AttachmentMeta, string>;
  attachment_blobs!: Table<AttachmentBlob, string>;
  pending_changes!: Table<PendingChange, string>;
  sync_meta!: Table<SyncMetaRow, string>;

  constructor() {
    super("ZettelBoxDB");
    this.version(1).stores({
      categories: "id, code, deleted_at, updated_at",
      cards: "id, category_id, parent_id, zettel_id, deleted_at, updated_at",
      card_anchors: "id, source_card_id, target_card_id, deleted_at",
      card_links: "id, source_card_id, target_card_id, deleted_at",
      keywords: "id, name, deleted_at",
      keyword_entries: "id, keyword_id, card_id, deleted_at",
      attachments: "id, sha256, deleted_at",
      attachment_blobs: "id, uploaded",
      pending_changes: "key, table, id",
      sync_meta: "key",
    });
  }
}

export const db = new ZettelBoxDB();

export async function getMeta(key: string, fallback = ""): Promise<string> {
  const row = await db.sync_meta.get(key);
  return row ? row.value : fallback;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await db.sync_meta.put({ key, value });
}
