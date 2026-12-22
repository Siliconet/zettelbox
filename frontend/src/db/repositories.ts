import { db } from "./dexie";
import type { Card, CardAnchor, CardLink, Category, SyncTable } from "../core/types";
import { generateBranchId, generateRootId, generateSiblingId } from "../core/folgezettel";

let onLocalMutationCallback: (() => void) | null = null;
export function registerMutationListener(cb: () => void) {
  onLocalMutationCallback = cb;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function newUuid(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function queueChange(table: SyncTable, id: string, baseVersion: number) {
  const key = `${table}:${id}`;
  const existing = await db.pending_changes.get(key);
  await db.pending_changes.put({
    key,
    table,
    id,
    base_version: existing ? existing.base_version : baseVersion,
    queued_at: nowIso(),
  });
  if (onLocalMutationCallback) onLocalMutationCallback();
}

export async function createCategory(code: string, name: string, description = ""): Promise<Category> {
  const ts = nowIso();
  const count = await db.categories.count();
  const cat: Category = {
    id: newUuid(),
    code: code.trim(),
    name: name.trim(),
    description: description.trim(),
    sort_order: count,
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.categories.put(cat);
  await queueChange("categories", cat.id, 0);
  return cat;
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
  const ts = nowIso();
  const link: CardLink = {
    id: newUuid(),
    source_card_id: sourceCardId,
    target_card_id: targetCardId,
    relation_note: relationNote,
    version: 0,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  await db.card_links.put(link);
  await queueChange("card_links", link.id, 0);
  return link;
}



export async function updateCategory(
  categoryId: string,
  patch: Partial<Pick<Category, "code" | "name" | "description">>
): Promise<Category> {
  const existing = await db.categories.get(categoryId);
  if (!existing) throw new Error("Category not found");
  const baseVersion = existing.version;
  const updated: Category = {
    ...existing,
    code: patch.code !== undefined ? patch.code.trim() : existing.code,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    updated_at: nowIso(),
  };
  await db.categories.put(updated);
  await queueChange("categories", categoryId, baseVersion);
  return updated;
}

export async function createKeyword(name: string) {
  const ts = nowIso();
  const kw = {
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

export async function addKeywordEntry(keywordId: string, cardId: string, note = "") {
  const ts = nowIso();
  const entry = {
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

export async function deleteCard(cardId: string): Promise<void> {
  const ts = nowIso();
  const toDeleteIds = new Set<string>();

  async function collect(id: string) {
    if (toDeleteIds.has(id)) return;
    toDeleteIds.add(id);
    const children = await db.cards.where("parent_id").equals(id).filter(c => !c.deleted_at).toArray();
    for (const ch of children) {
      await collect(ch.id);
    }
  }
  await collect(cardId);

  for (const id of toDeleteIds) {
    const existing = await db.cards.get(id);
    if (!existing || existing.deleted_at) continue;
    const baseVersion = existing.version;
    await db.cards.put({ ...existing, deleted_at: ts, updated_at: ts });
    await queueChange("cards", id, baseVersion);
  }

  // Soft-delete related anchors
  const anchors = await db.card_anchors
    .filter(a => !a.deleted_at && (toDeleteIds.has(a.source_card_id) || toDeleteIds.has(a.target_card_id)))
    .toArray();
  for (const a of anchors) {
    const baseVersion = a.version;
    await db.card_anchors.put({ ...a, deleted_at: ts, updated_at: ts });
    await queueChange("card_anchors", a.id, baseVersion);
  }

  // Soft-delete related links
  const links = await db.card_links
    .filter(l => !l.deleted_at && (toDeleteIds.has(l.source_card_id) || toDeleteIds.has(l.target_card_id)))
    .toArray();
  for (const l of links) {
    const baseVersion = l.version;
    await db.card_links.put({ ...l, deleted_at: ts, updated_at: ts });
    await queueChange("card_links", l.id, baseVersion);
  }
}

export async function deleteCategory(categoryId: string): Promise<void> {
  const ts = nowIso();
  const cat = await db.categories.get(categoryId);
  if (!cat || cat.deleted_at) return;

  const cards = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
  for (const c of cards) {
    if (!c.parent_id) {
      await deleteCard(c.id);
    }
  }
  // Ensure any remaining cards in this category are also soft-deleted
  const remaining = await db.cards.where("category_id").equals(categoryId).filter(c => !c.deleted_at).toArray();
  for (const c of remaining) {
    await deleteCard(c.id);
  }

  const baseVersion = cat.version;
  await db.categories.put({ ...cat, deleted_at: ts, updated_at: ts });
  await queueChange("categories", categoryId, baseVersion);
}

export async function seedStarterDataIfEmpty(): Promise<void> {
  const catCount = await db.categories.count();
  if (catCount > 0) return;
  const cat1 = await createCategory("01", "社会系统与卡片盒", "把卡片盒当成一个独立对话的伙伴，让想法在编号间自然重逢。");
  const cat2 = await createCategory("21", "风险与不确定性", "从风险、安全、信任到金钱与制度确定性的演化分支。");
  const c1 = await createRootCard(
    cat1.id,
    "与卡片盒交流：为什么笔记系统需要意外性",
    "如果笔记只是按学科放进固定抽屉，你永远只能找到早就知道放在那里的东西。\n\n真正的思考发生在**意外的重逢**里：给纸条编上永不重排的分支号，并在不同抽屉间互相引用。"
  );
  await createBranchCard(c1, "给纸条编上永不重排的分支号");
  await createRootCard(
    cat2.id,
    "风险与危险的本质区别",
    "“危险”通常归因于外部环境，而“风险”则与**自身的决策**紧密绑定。"
  );
}
