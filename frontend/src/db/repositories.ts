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

export async function queueChange(table: SyncTable, id: string, baseVersion: number) {
  const key = `${table}:${id}`;
  const existing = await db.pending_changes.get(key);
  await db.pending_changes.put({
    key,
    table,
    id,
    base_version: existing ? existing.base_version : baseVersion,
    queued_at: nowIso(),
  });
  triggerMutationCallback();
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
  const ts = nowIso();
  const existing = await db.categories.filter(c => !c.deleted_at).toArray();
  const norm = normalizeCategoryCode(code);
  const duplicate = existing.some(c => normalizeCategoryCode(c.code) === norm);
  const finalCode = duplicate ? await getNextAvailableCategoryCode() : code.trim();

  const cat: Category = {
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
  await db.categories.put(cat);
  await queueChange("categories", cat.id, 0);
  return cat;
}

export async function updateCategory(
  categoryId: string,
  patch: Partial<Pick<Category, "code" | "name" | "description">>
): Promise<Category> {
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

  const updated: Category = {
    ...existing,
    code: nextCode,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    updated_at: ts,
  };
  await db.categories.put(updated);
  await queueChange("categories", categoryId, baseVersion);

  // If category numeric code changed, update zettel_id prefixes of cards in this category
  if (oldPrefix !== newPrefix) {
    const cards = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
    for (const card of cards) {
      const parts = card.zettel_id.split("/");
      if (parts.length === 2) {
        const newZettel = `${newPrefix}/${parts[1]}`;
        const cBase = card.version;
        await db.cards.put({ ...card, zettel_id: newZettel, updated_at: ts });
        await queueChange("cards", card.id, cBase);
      }
    }
  }

  return updated;
}

export async function createRootCard(categoryId: string, title = "", content = ""): Promise<Card> {
  const cat = await db.categories.get(categoryId);
  if (!cat) throw new Error("Category not found");
  const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
  const zettelId = generateRootId(cat.code, allCards.map(c => c.zettel_id));
  const ts = nowIso();
  const card: Card = {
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
  await db.cards.put(card);
  await queueChange("cards", card.id, 0);
  return card;
}

export async function createBranchCard(
  parentCard: Card,
  quoteExcerpt = ""
): Promise<{ card: Card; anchor?: CardAnchor }> {
  const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
  const { zettelId, marker } = generateBranchId(parentCard.zettel_id, allCards.map(c => c.zettel_id));
  const ts = nowIso();
  const card: Card = {
    id: newUuid(),
    category_id: parentCard.category_id,
    parent_id: parentCard.id,
    zettel_id: zettelId,
    title: quoteExcerpt ? `关于“${quoteExcerpt.slice(0, 14)}”的延伸` : `分支 ${zettelId}`,
    content: "",
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.cards.put(card);
  await queueChange("cards", card.id, 0);

  if (quoteExcerpt) {
    const anchor: CardAnchor = {
      id: newUuid(),
      source_card_id: parentCard.id,
      target_card_id: card.id,
      marker_label: marker,
      quote_excerpt: quoteExcerpt.slice(0, 120),
      version: 0,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.card_anchors.put(anchor);
    await queueChange("card_anchors", anchor.id, 0);

    const idx = parentCard.content.indexOf(quoteExcerpt);
    const updatedContent =
      idx >= 0
        ? parentCard.content.slice(0, idx + quoteExcerpt.length) +
          `{{anchor:${anchor.id}}}` +
          parentCard.content.slice(idx + quoteExcerpt.length)
        : parentCard.content + `{{anchor:${anchor.id}}}`;

    await updateCard(parentCard.id, { content: updatedContent });
    return { card, anchor };
  }
  return { card };
}

export async function createSiblingCard(baseCard: Card): Promise<Card> {
  const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
  const zettelId = generateSiblingId(baseCard.zettel_id, allCards.map(c => c.zettel_id));
  const ts = nowIso();
  const card: Card = {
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
  await db.cards.put(card);
  await queueChange("cards", card.id, 0);
  return card;
}

export async function updateCard(cardId: string, patch: Partial<Pick<Card, "title" | "content">>): Promise<Card> {
  const existing = await db.cards.get(cardId);
  if (!existing) throw new Error("Card not found");
  const baseVersion = existing.version;
  const updated: Card = {
    ...existing,
    ...patch,
    updated_at: nowIso(),
  };
  await db.cards.put(updated);
  await queueChange("cards", cardId, baseVersion);
  return updated;
}

export async function addCardLink(sourceCardId: string, targetCardId: string, relationNote = ""): Promise<CardLink> {
  if (sourceCardId === targetCardId) throw new Error("Cannot link a card to itself");
  const existing = await db.card_links
    .filter(l => !l.deleted_at && l.source_card_id === sourceCardId && l.target_card_id === targetCardId)
    .first();
  if (existing) return existing;

  const ts = nowIso();
  const link: CardLink = {
    id: newUuid(),
    source_card_id: sourceCardId,
    target_card_id: targetCardId,
    relation_note: relationNote.trim(),
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.card_links.put(link);
  await queueChange("card_links", link.id, 0);
  return link;
}

export async function deleteCardLink(linkId: string): Promise<void> {
  const existing = await db.card_links.get(linkId);
  if (!existing || existing.deleted_at) return;
  const ts = nowIso();
  const baseVersion = existing.version;
  await db.card_links.put({ ...existing, deleted_at: ts, updated_at: ts });
  await queueChange("card_links", linkId, baseVersion);
}

export async function createKeyword(name: string): Promise<Keyword> {
  const ts = nowIso();
  const kw: Keyword = {
    id: newUuid(),
    name: name.trim(),
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.keywords.put(kw);
  await queueChange("keywords", kw.id, 0);
  return kw;
}

export async function deleteKeyword(keywordId: string): Promise<void> {
  const existing = await db.keywords.get(keywordId);
  if (!existing || existing.deleted_at) return;
  const ts = nowIso();
  const ents = await db.keyword_entries.where("keyword_id").equals(keywordId).filter(e => !e.deleted_at).toArray();
  for (const e of ents) {
    const eBase = e.version;
    await db.keyword_entries.put({ ...e, deleted_at: ts, updated_at: ts });
    await queueChange("keyword_entries", e.id, eBase);
  }
  const baseVersion = existing.version;
  await db.keywords.put({ ...existing, deleted_at: ts, updated_at: ts });
  await queueChange("keywords", keywordId, baseVersion);
}

export async function addKeywordEntry(keywordId: string, cardId: string, note = ""): Promise<KeywordEntry> {
  const existing = await db.keyword_entries
    .filter(e => !e.deleted_at && e.keyword_id === keywordId && e.card_id === cardId)
    .first();
  if (existing) return existing;

  const ts = nowIso();
  const entry: KeywordEntry = {
    id: newUuid(),
    keyword_id: keywordId,
    card_id: cardId,
    note: note.trim(),
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.keyword_entries.put(entry);
  await queueChange("keyword_entries", entry.id, 0);
  return entry;
}

export async function deleteKeywordEntry(entryId: string): Promise<void> {
  const existing = await db.keyword_entries.get(entryId);
  if (!existing || existing.deleted_at) return;
  const ts = nowIso();
  const baseVersion = existing.version;
  await db.keyword_entries.put({ ...existing, deleted_at: ts, updated_at: ts });
  await queueChange("keyword_entries", entryId, baseVersion);
}

export async function deleteCard(cardId: string): Promise<void> {
  const ts = nowIso();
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
    const baseVersion = existing.version;
    await db.cards.put({ ...existing, deleted_at: ts, updated_at: ts });
    await queueChange("cards", id, baseVersion);
  }

  const anchors = await db.card_anchors
    .filter(a => !a.deleted_at && (toDeleteIds.has(a.source_card_id) || toDeleteIds.has(a.target_card_id)))
    .toArray();
  for (const a of anchors) {
    const baseVersion = a.version;
    await db.card_anchors.put({ ...a, deleted_at: ts, updated_at: ts });
    await queueChange("card_anchors", a.id, baseVersion);
  }

  const links = await db.card_links
    .filter(l => !l.deleted_at && (toDeleteIds.has(l.source_card_id) || toDeleteIds.has(l.target_card_id)))
    .toArray();
  for (const l of links) {
    const baseVersion = l.version;
    await db.card_links.put({ ...l, deleted_at: ts, updated_at: ts });
    await queueChange("card_links", l.id, baseVersion);
  }

  const kwEntries = await db.keyword_entries
    .filter(e => !e.deleted_at && toDeleteIds.has(e.card_id))
    .toArray();
  for (const e of kwEntries) {
    const baseVersion = e.version;
    await db.keyword_entries.put({ ...e, deleted_at: ts, updated_at: ts });
    await queueChange("keyword_entries", e.id, baseVersion);
  }
}

export async function deleteCategory(categoryId: string): Promise<void> {
  const ts = nowIso();
  const cat = await db.categories.get(categoryId);
  if (!cat || cat.deleted_at) return;

  const cards = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
  for (const c of cards) {
    await deleteCard(c.id);
  }

  const baseVersion = cat.version;
  await db.categories.put({ ...cat, deleted_at: ts, updated_at: ts });
  await queueChange("categories", categoryId, baseVersion);
}
