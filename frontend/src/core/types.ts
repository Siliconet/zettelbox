export type SyncTable =
  | "categories"
  | "cards"
  | "card_anchors"
  | "card_links"
  | "keywords"
  | "keyword_entries"
  | "attachments";

export interface SyncableRecord {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Category extends SyncableRecord {
  code: string;
  name: string;
  description: string;
  sort_order: number;
}

export interface Card extends SyncableRecord {
  category_id: string;
  parent_id: string | null;
  zettel_id: string;
  title: string;
  content: string;
}

export interface CardAnchor extends SyncableRecord {
  source_card_id: string;
  target_card_id: string;
  marker_label: string;
  quote_excerpt: string;
}

export interface CardLink extends SyncableRecord {
  source_card_id: string;
  target_card_id: string;
  relation_note: string;
}

export interface Keyword extends SyncableRecord {
  name: string;
}

export interface KeywordEntry extends SyncableRecord {
  keyword_id: string;
  card_id: string;
  note: string;
}

export interface AttachmentMeta extends SyncableRecord {
  sha256: string;
  mime_type: string;
  size_bytes: number;
  width: number;
  height: number;
  original_name: string;
}

export interface AttachmentBlob {
  id: string;
  blob: Blob;
  uploaded: boolean;
}

export interface PendingChange {
  key: string; // `${table}:${id}`
  table: SyncTable;
  id: string;
  base_version: number;
  change_rev?: number; // Monotonic local revision to prevent in-flight push races
  queued_at: string;
}

export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "error" | "conflict";
