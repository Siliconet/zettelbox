import { db } from "./dexie";
import type { Card, CardAnchor, CardLink, Category, Keyword, KeywordEntry, SyncTable } from "../core/types";
import { generateBranchId, generateRootId, generateSiblingId } from "../core/folgezettel";

let onLocalMutationCallback: (() => void) | null = null;
export function registerMutationListener(cb: () => void) {
  onLocalMutationCallback = cb;
}

export function triggerMutationCallback() {
  if (onLocalMutationCallback) onLocalMutationCallback();
}

function nowIso(): string {
  return new Date().toISOString();
}

export function newUuid(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Enqueue a change inside or outside a Dexie transaction.
 * Preserves the earliest base_version and increments change_rev so in-flight
 * push responses never accidentally clear newer local edits.
 */
async function putPendingChange(table: SyncTable, id: string, baseVersion: number): Promise<void> {
  const key = `${table}:${id}`;
  const existing = await db.pending_changes.get(key);
  const nextRev = (existing?.change_rev ?? 0) + 1;
  await db.pending_changes.put({
    key,
    table,
    id,
    base_version: existing ? Math.min(existing.base_version, baseVersion) : baseVersion,
    change_rev: nextRev,
    queued_at: nowIso(),
  });
}

export async function queueChange(
  table: SyncTable,
  id: string,
  baseVersion: number,
  notify = true
): Promise<void> {
  await putPendingChange(table, id, baseVersion);
  if (notify) triggerMutationCallback();
}

export function normalizeCategoryCode(code: string): string {
  const trimmed = code.trim();
  const n = parseInt(trimmed, 10);
  return Number.isNaN(n) ? trimmed : String(n);
}

export async function getNextAvailableCategoryCode(excludeId?: string): Promise<string> {
  const cats = await db.categories.filter(c => !c.deleted_at && c.id !== excludeId).toArray();
  const usedNums = new Set(cats.map(c => parseInt(c.code, 10)).filter(n => !Number.isNaN(n)));
  let n = 1;
  while (usedNums.has(n)) n++;
  return String(n).padStart(2, "0");
}

export async function createCategory(code: string, name: string, description = ""): Promise<Category> {
  const cat = await db.transaction("rw", [db.categories, db.pending_changes], async () => {
    const ts = nowIso();
    const existing = await db.categories.filter(c => !c.deleted_at).toArray();
    const norm = normalizeCategoryCode(code);
    const duplicate = existing.some(c => normalizeCategoryCode(c.code) === norm);
    const finalCode = duplicate ? await getNextAvailableCategoryCode() : code.trim();

    const record: Category = {
      id: newUuid(),
      code: finalCode,
      name: name.trim(),
      description: description.trim(),
      sort_order: existing.length,
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.categories.put(record);
    await putPendingChange("categories", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return cat;
}

export async function updateCategory(
  categoryId: string,
  patch: Partial<Pick<Category, "code" | "name" | "description">>,
  notify = true
): Promise<Category> {
  const updated = await db.transaction("rw", [db.categories, db.cards, db.pending_changes], async () => {
    const existing = await db.categories.get(categoryId);
    if (!existing) throw new Error("Category not found");

    let nextCode = patch.code !== undefined ? patch.code.trim() : existing.code;
    if (patch.code !== undefined) {
      const others = await db.categories.filter(c => !c.deleted_at && c.id !== categoryId).toArray();
      const norm = normalizeCategoryCode(nextCode);
      if (others.some(c => normalizeCategoryCode(c.code) === norm)) {
        nextCode = await getNextAvailableCategoryCode(categoryId);
      }
    }

    const baseVersion = existing.version;
    const oldPrefix = normalizeCategoryCode(existing.code);
    const newPrefix = normalizeCategoryCode(nextCode);
    const ts = nowIso();

    const nextCat: Category = {
      ...existing,
      code: nextCode,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      description: patch.description !== undefined ? patch.description.trim() : existing.description,
      updated_at: ts,
    };
    await db.categories.put(nextCat);
    await putPendingChange("categories", categoryId, baseVersion);

    // If category numeric code changed, atomically update zettel_id prefixes of cards in this category
    if (oldPrefix !== newPrefix) {
      const cards = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
      for (const card of cards) {
        const parts = card.zettel_id.split("/");
        if (parts.length === 2) {
          const newZettel = `${newPrefix}/${parts[1]}`;
          const cBase = card.version;
          await db.cards.put({ ...card, zettel_id: newZettel, updated_at: ts });
          await putPendingChange("cards", card.id, cBase);
        }
      }
    }

    return nextCat;
  });
  if (notify) triggerMutationCallback();
  return updated;
}

export async function createRootCard(categoryId: string, title = "", content = ""): Promise<Card> {
  const card = await db.transaction("rw", [db.categories, db.cards, db.pending_changes], async () => {
    const cat = await db.categories.get(categoryId);
    if (!cat) throw new Error("Category not found");
    const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
    const zettelId = generateRootId(cat.code, allCards.map(c => c.zettel_id));
    const ts = nowIso();
    const record: Card = {
      id: newUuid(),
      category_id: categoryId,
      parent_id: null,
      zettel_id: zettelId,
      title: title || `新想法 ${zettelId}`,
      content,
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.cards.put(record);
    await putPendingChange("cards", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return card;
}

export async function createBranchCard(
  parentCard: Card,
  quoteExcerpt = ""
): Promise<{ card: Card; anchor?: CardAnchor }> {
  const result = await db.transaction("rw", [db.cards, db.card_anchors, db.pending_changes], async () => {
    const latestParent = (await db.cards.get(parentCard.id)) || parentCard;
    const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
    const { zettelId, marker } = generateBranchId(latestParent.zettel_id, allCards.map(c => c.zettel_id));
    const ts = nowIso();
    const card: Card = {
      id: newUuid(),
      category_id: latestParent.category_id,
      parent_id: latestParent.id,
      zettel_id: zettelId,
      title: quoteExcerpt ? `关于“${quoteExcerpt.slice(0, 14)}”的延伸` : `分支 ${zettelId}`,
      content: "",
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.cards.put(card);
    await putPendingChange("cards", card.id, 0);

    if (quoteExcerpt) {
      const anchor: CardAnchor = {
        id: newUuid(),
        source_card_id: latestParent.id,
        target_card_id: card.id,
        marker_label: marker,
        quote_excerpt: quoteExcerpt.slice(0, 120),
        version: 0,
        created_at: ts,
        updated_at: ts,
        deleted_at: null,
      };
      await db.card_anchors.put(anchor);
      await putPendingChange("card_anchors", anchor.id, 0);

      const idx = latestParent.content.indexOf(quoteExcerpt);
      const updatedContent =
        idx >= 0
          ? latestParent.content.slice(0, idx + quoteExcerpt.length) +
            `{{anchor:${anchor.id}}}` +
            latestParent.content.slice(idx + quoteExcerpt.length)
          : latestParent.content + `{{anchor:${anchor.id}}}`;

      await db.cards.put({ ...latestParent, content: updatedContent, updated_at: ts });
      await putPendingChange("cards", latestParent.id, latestParent.version);
      return { card, anchor };
    }
    return { card };
  });
  triggerMutationCallback();
  return result;
}

export async function createSiblingCard(baseCard: Card): Promise<Card> {
  const card = await db.transaction("rw", [db.cards, db.pending_changes], async () => {
    const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
    const zettelId = generateSiblingId(baseCard.zettel_id, allCards.map(c => c.zettel_id));
    const ts = nowIso();
    const record: Card = {
      id: newUuid(),
      category_id: baseCard.category_id,
      parent_id: baseCard.parent_id,
      zettel_id: zettelId,
      title: `续写 ${zettelId}`,
      content: "",
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.cards.put(record);
    await putPendingChange("cards", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return card;
}

export interface UpdateCardResult {
  card: Card;
  conflictCopy?: Card;
}

/**
 * Updates a card with optimistic concurrency protection for drafts.
 * If expectedBaseVersion is provided and a newer remote version has already landed
 * in local IndexedDB while the user was editing, the remote version is preserved
 * and the user's draft is safely saved as a synced conflict branch card.
 */
export async function updateCard(
  cardId: string,
  patch: Partial<Pick<Card, "title" | "content">>,
  expectedBaseVersion?: number
): Promise<UpdateCardResult> {
  const res = await db.transaction("rw", [db.cards, db.pending_changes], async (): Promise<UpdateCardResult> => {
    const existing = await db.cards.get(cardId);
    if (!existing) throw new Error("Card not found");

    const ts = nowIso();
    if (expectedBaseVersion !== undefined && existing.version > expectedBaseVersion) {
      const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
      const { zettelId } = generateBranchId(existing.zettel_id, allCards.map(c => c.zettel_id));
      const draftTitle = patch.title !== undefined ? patch.title : existing.title;
      const draftContent = patch.content !== undefined ? patch.content : existing.content;
      const copy: Card = {
        ...existing,
        id: newUuid(),
        parent_id: existing.id,
        zettel_id: zettelId,
        title: `[草稿冲突副本] ${draftTitle || existing.zettel_id}`,
        content: draftContent,
        version: 0,
        created_at: ts,
        updated_at: ts,
        deleted_at: null,
      };
      await db.cards.put(copy);
      await putPendingChange("cards", copy.id, 0);
      return { card: existing, conflictCopy: copy };
    }

    const baseVersion = expectedBaseVersion !== undefined ? expectedBaseVersion : existing.version;
    const updated: Card = {
      ...existing,
      ...patch,
      updated_at: ts,
    };
    await db.cards.put(updated);
    await putPendingChange("cards", cardId, baseVersion);
    return { card: updated };
  });
  triggerMutationCallback();
  return res;
}

export async function addCardLink(sourceCardId: string, targetCardId: string, relationNote = ""): Promise<CardLink> {
  if (sourceCardId === targetCardId) throw new Error("Cannot link a card to itself");
  const link = await db.transaction("rw", [db.card_links, db.pending_changes], async () => {
    const existing = await db.card_links
      .filter(l => !l.deleted_at && l.source_card_id === sourceCardId && l.target_card_id === targetCardId)
      .first();
    if (existing) return existing;

    const ts = nowIso();
    const record: CardLink = {
      id: newUuid(),
      source_card_id: sourceCardId,
      target_card_id: targetCardId,
      relation_note: relationNote.trim(),
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.card_links.put(record);
    await putPendingChange("card_links", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return link;
}

export async function deleteCardLink(linkId: string): Promise<void> {
  let changed = false;
  await db.transaction("rw", [db.card_links, db.pending_changes], async () => {
    const existing = await db.card_links.get(linkId);
    if (!existing || existing.deleted_at) return;
    const ts = nowIso();
    await db.card_links.put({ ...existing, deleted_at: ts, updated_at: ts });
    await putPendingChange("card_links", linkId, existing.version);
    changed = true;
  });
  if (changed) triggerMutationCallback();
}

export async function createKeyword(name: string): Promise<Keyword> {
  const kw = await db.transaction("rw", [db.keywords, db.pending_changes], async () => {
    const ts = nowIso();
    const record: Keyword = {
      id: newUuid(),
      name: name.trim(),
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.keywords.put(record);
    await putPendingChange("keywords", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return kw;
}

export async function deleteKeyword(keywordId: string): Promise<void> {
  let changed = false;
  await db.transaction("rw", [db.keywords, db.keyword_entries, db.pending_changes], async () => {
    const existing = await db.keywords.get(keywordId);
    if (!existing || existing.deleted_at) return;
    const ts = nowIso();
    const ents = await db.keyword_entries.where("keyword_id").equals(keywordId).filter(e => !e.deleted_at).toArray();
    for (const e of ents) {
      await db.keyword_entries.put({ ...e, deleted_at: ts, updated_at: ts });
      await putPendingChange("keyword_entries", e.id, e.version);
    }
    await db.keywords.put({ ...existing, deleted_at: ts, updated_at: ts });
    await putPendingChange("keywords", keywordId, existing.version);
    changed = true;
  });
  if (changed) triggerMutationCallback();
}

export async function addKeywordEntry(keywordId: string, cardId: string, note = ""): Promise<KeywordEntry> {
  const entry = await db.transaction("rw", [db.keyword_entries, db.pending_changes], async () => {
    const existing = await db.keyword_entries
      .filter(e => !e.deleted_at && e.keyword_id === keywordId && e.card_id === cardId)
      .first();
    if (existing) return existing;

    const ts = nowIso();
    const record: KeywordEntry = {
      id: newUuid(),
      keyword_id: keywordId,
      card_id: cardId,
      note: note.trim(),
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.keyword_entries.put(record);
    await putPendingChange("keyword_entries", record.id, 0);
    return record;
  });
  triggerMutationCallback();
  return entry;
}

export async function deleteKeywordEntry(entryId: string): Promise<void> {
  let changed = false;
  await db.transaction("rw", [db.keyword_entries, db.pending_changes], async () => {
    const existing = await db.keyword_entries.get(entryId);
    if (!existing || existing.deleted_at) return;
    const ts = nowIso();
    await db.keyword_entries.put({ ...existing, deleted_at: ts, updated_at: ts });
    await putPendingChange("keyword_entries", entryId, existing.version);
    changed = true;
  });
  if (changed) triggerMutationCallback();
}

async function deleteCardInTx(cardId: string, ts: string): Promise<void> {
  const toDeleteIds = new Set<string>();

  async function collect(id: string) {
    if (toDeleteIds.has(id)) return;
    toDeleteIds.add(id);
    const children = await db.cards.where("parent_id").equals(id).filter(c => !c.deleted_at).toArray();
    for (const ch of children) await collect(ch.id);
  }
  await collect(cardId);

  for (const id of toDeleteIds) {
    const existing = await db.cards.get(id);
    if (!existing || existing.deleted_at) continue;
    await db.cards.put({ ...existing, deleted_at: ts, updated_at: ts });
    await putPendingChange("cards", id, existing.version);
  }

  const anchors = await db.card_anchors
    .filter(a => !a.deleted_at && (toDeleteIds.has(a.source_card_id) || toDeleteIds.has(a.target_card_id)))
    .toArray();
  for (const a of anchors) {
    await db.card_anchors.put({ ...a, deleted_at: ts, updated_at: ts });
    await putPendingChange("card_anchors", a.id, a.version);
  }

  const links = await db.card_links
    .filter(l => !l.deleted_at && (toDeleteIds.has(l.source_card_id) || toDeleteIds.has(l.target_card_id)))
    .toArray();
  for (const l of links) {
    await db.card_links.put({ ...l, deleted_at: ts, updated_at: ts });
    await putPendingChange("card_links", l.id, l.version);
  }

  const kwEntries = await db.keyword_entries
    .filter(e => !e.deleted_at && toDeleteIds.has(e.card_id))
    .toArray();
  for (const e of kwEntries) {
    await db.keyword_entries.put({ ...e, deleted_at: ts, updated_at: ts });
    await putPendingChange("keyword_entries", e.id, e.version);
  }
}

export async function deleteCard(cardId: string): Promise<void> {
  const ts = nowIso();
  await db.transaction(
    "rw",
    [db.cards, db.card_anchors, db.card_links, db.keyword_entries, db.pending_changes],
    async () => {
      await deleteCardInTx(cardId, ts);
    }
  );
  triggerMutationCallback();
}

export async function deleteCategory(categoryId: string): Promise<void> {
  const ts = nowIso();
  let changed = false;
  await db.transaction(
    "rw",
    [db.categories, db.cards, db.card_anchors, db.card_links, db.keyword_entries, db.pending_changes],
    async () => {
      const cat = await db.categories.get(categoryId);
      if (!cat || cat.deleted_at) return;

      const cards = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
      for (const c of cards) {
        await deleteCardInTx(c.id, ts);
      }

      await db.categories.put({ ...cat, deleted_at: ts, updated_at: ts });
      await putPendingChange("categories", categoryId, cat.version);
      changed = true;
    }
  );
  if (changed) triggerMutationCallback();
}
