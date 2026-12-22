import React, { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { db } from "../db/dexie";
import { createBranchCard, createSiblingCard, deleteCard, updateCard } from "../db/repositories";
import { resolveAssetUrl, saveLocalImage } from "../db/imageCache";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, CardAnchor, CardLink, Category } from "../core/types";

const AssetImage: React.FC<{ src?: string; alt?: string }> = ({ src, alt }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    if (src.startsWith("asset://")) {
      void resolveAssetUrl(src.slice("asset://".length)).then(setUrl);
    } else {
      setUrl(src);
    }
  }, [src]);
  if (!url) return null;
  return <img src={url} alt={alt || ""} className="max-w-full rounded-[2px] border border-[#EBEBE7] my-5" />;
};

export const L3CardWorkspace: React.FC = () => {
  const { activeCardId, goL1, goL2, goL3, revision, bumpRevision } = useAppStore();
  const [card, setCard] = useState<Card | null>(null);
  const [cat, setCat] = useState<Category | null>(null);
  const [ancestors, setAncestors] = useState<Card[]>([]);
  const [branches, setBranches] = useState<Card[]>([]);
  const [anchors, setAnchors] = useState<CardAnchor[]>([]);
  const [incomingAnchor, setIncomingAnchor] = useState<CardAnchor | null>(null);
  const [links, setLinks] = useState<Array<{ card: Card; note: string; dir: "out" | "in" }>>([]);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!activeCardId) return;
    void (async () => {
      const c = await db.cards.get(activeCardId);
      if (!c) return;
      const category = await db.categories.get(c.category_id);
      const chain: Card[] = [];
      let cur: Card | undefined = c;
      while (cur) {
        chain.unshift(cur);
        cur = cur.parent_id ? await db.cards.get(cur.parent_id) : undefined;
      }
      const kids = (await db.cards.where("parent_id").equals(c.id).filter(x => !x.deleted_at).toArray()).sort((a, b) =>
        compareZettelId(a.zettel_id, b.zettel_id)
      );
      const outAnchors = await db.card_anchors.where("source_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const inAnchor = (await db.card_anchors.where("target_card_id").equals(c.id).filter(x => !x.deleted_at).first()) || null;

      const outLinks = await db.card_links.where("source_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const inLinks = await db.card_links.where("target_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const resolvedLinks: Array<{ card: Card; note: string; dir: "out" | "in" }> = [];
      for (const l of outLinks) {
        const t = await db.cards.get(l.target_card_id);
        if (t && !t.deleted_at) resolvedLinks.push({ card: t, note: l.relation_note, dir: "out" });
      }
      for (const l of inLinks) {
        const s = await db.cards.get(l.source_card_id);
        if (s && !s.deleted_at) resolvedLinks.push({ card: s, note: l.relation_note, dir: "in" });
      }

      setCard(c);
      setCat(category || null);
      setAncestors(chain);
      setBranches(kids);
      setAnchors(outAnchors);
      setIncomingAnchor(inAnchor);
      setLinks(resolvedLinks);
      setDraftTitle(c.title);
      setDraftContent(c.content);
      setEditing(false);
      setConfirmDelete(false);
    })();
  }, [activeCardId, revision]);

  if (!card || !cat) return null;

  async function handleSave() {
    await updateCard(card!.id, { title: draftTitle.trim(), content: draftContent });
    setEditing(false);
    bumpRevision();
  }

  async function handlePasteImage(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find(i => i.type.startsWith("image/"));
    if (!imgItem) return;
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (!file) return;
    const id = await saveLocalImage(file);
    setDraftContent(prev => `${prev}\n\n![图片](asset://${id})\n`);
  }

  async function handleSelectionBranch() {
    const sel = window.getSelection()?.toString().trim() || "";
    const { card: created } = await createBranchCard(card!, sel);
    bumpRevision();
    if (!sel) goL3(created.id, created.category_id);
  }

  async function handleSibling() {
    const created = await createSiblingCard(card!);
    bumpRevision();
    goL3(created.id, created.category_id);
  }

  const cleanDisplayMd = card.content.replace(/\{\{anchor:([^}]+)\}\}/g, (_, aid) => {
    const a = anchors.find(x => x.id === aid);
    return a ? ` [红字分支:${a.marker_label}] ` : "";
  });

  return (
    <div className="w-full max-w-[1080px] mx-auto px-6 sm:px-12 pt-8 pb-24">
      <div className="flex items-center justify-between gap-4 mb-10">
        <div className="flex items-center gap-2 text-[12px] overflow-x-auto">
          <button type="button" onClick={goL1} className="text-[#A3A39D] hover:text-[#1F1F1D] shrink-0">
            抽屉
          </button>
          <span className="text-[#D0D0CA]">/</span>
          <button type="button" onClick={() => goL2(cat.id)} className="mono text-[#A3A39D] hover:text-[#1F1F1D] shrink-0">
            {cat.code}
          </button>
          {ancestors.map((a, idx) => (
            <React.Fragment key={a.id}>
              <span className="text-[#D0D0CA]">/</span>
              {idx === ancestors.length - 1 ? (
                <span className="mono text-[#1F1F1D] font-medium shrink-0">{a.zettel_id}</span>
              ) : (
                <button type="button" onClick={() => goL3(a.id, a.category_id)} className="mono text-[#A3A39D] hover:text-[#1F1F1D] shrink-0">
                  {a.zettel_id}
                </button>
              )}
            </React.Fragment>
          ))}
        </div>

        <div className="flex items-center gap-4 shrink-0">
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={async () => {
                  const parentId = card.parent_id;
                  const catId = card.category_id;
                  await deleteCard(card.id);
                  bumpRevision();
                  if (parentId) goL3(parentId, catId);
                  else goL2(catId);
                }}
                className="text-[12px] text-[#B83B28] font-medium hover:opacity-75"
              >
                确认删除{branches.length > 0 ? `（含 ${branches.length} 分支）` : ""}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
              >
                取消
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="text-[12px] text-[#A3A39D] hover:text-[#B83B28]"
              >
                删除
              </button>
              <button
                type="button"
                onClick={() => (editing ? void handleSave() : setEditing(true))}
                className="text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
              >
                {editing ? "保存" : "编辑"}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
        <div className="lg:col-span-7">
          {incomingAnchor && card.parent_id && (
            <button
              type="button"
              onClick={() => goL3(card.parent_id!, card.category_id)}
              className="mb-6 block text-left text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
            >
              <span className="mono text-[#B83B28]">← 源于上级</span>：“{incomingAnchor.quote_excerpt}”
            </button>
          )}

          {editing ? (
            <div className="space-y-4">
              <input
                value={draftTitle}
                onChange={e => setDraftTitle(e.target.value)}
                placeholder="无标题（可选）"
                className="w-full text-[24px] font-medium text-[#1F1F1D] border-b border-[#EBEBE7] pb-2 focus:outline-none focus:border-[#1F1F1D]"
              />
              <textarea
                rows={14}
                value={draftContent}
                onChange={e => setDraftContent(e.target.value)}
                onPaste={handlePasteImage}
                placeholder="输入 Markdown 正文，支持直接粘贴图片…"
                className="w-full p-4 bg-[#F5F5F4] rounded-[5px] mono text-[13px] leading-[1.85] text-[#1F1F1D] focus:outline-none"
              />
              <div className="flex justify-between text-[12px] text-[#A3A39D]">
                <span>支持 Markdown 与 Ctrl+V 直接粘贴图片</span>
                <button type="button" onClick={handleSave} className="text-[#1F1F1D] font-medium">
                  保存 →
                </button>
              </div>
            </div>
          ) : (
            <article>
              <div className="mono text-[12px] text-[#A3A39D] mb-2">
                {card.zettel_id} · {card.updated_at.slice(0, 10)}
              </div>
              <h1 className="text-[25px] font-normal tracking-tight text-[#1F1F1D] leading-[1.35] mb-7">
                {card.title || card.zettel_id}
              </h1>
              <div className="prose-paper">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{ img: ({ src, alt }) => <AssetImage src={src} alt={alt} /> }}
                >
                  {cleanDisplayMd || "*暂无正文，点击右上角「编辑」开始记录。*"}
                </ReactMarkdown>
              </div>
            </article>
          )}
        </div>

        <aside className="lg:col-span-5 space-y-10 lg:pt-6">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-[#1F1F1D]">
              <span className="text-[12px] font-medium text-[#1F1F1D]">
                衍生分支 <span className="mono text-[#A3A39D] ml-1">{branches.length}</span>
              </span>
              <div className="flex items-center gap-3.5 text-[12px]">
                <button type="button" onClick={handleSelectionBranch} className="text-[#B83B28] hover:opacity-75">
                  + 分支
                </button>
                <button type="button" onClick={handleSibling} className="text-[#A3A39D] hover:text-[#1F1F1D]">
                  + 续写
                </button>
              </div>
            </div>

            <div>
              {branches.map(b => (
                <div
                  key={b.id}
                  onClick={() => goL3(b.id, b.category_id)}
                  className="group py-3.5 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] -mx-2.5 px-2.5 rounded-[4px] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="mono text-[12px] font-medium text-[#1F1F1D]">{b.zettel_id}</span>
                    <span className="text-[13px] text-[#D0D0CA] group-hover:text-[#1F1F1D]">→</span>
                  </div>
                  <div className="mt-1 text-[13px] text-[#1F1F1D]">{b.title || b.zettel_id}</div>
                </div>
              ))}
              {branches.length === 0 && <div className="py-6 text-[12px] text-[#A3A39D]">暂无衍生分支</div>}
            </div>
          </div>

          {links.length > 0 && (
            <div>
              <div className="pb-2.5 border-b border-[#EBEBE7] text-[12px] font-medium text-[#1F1F1D]">
                双向关联 <span className="mono text-[#A3A39D] ml-1">{links.length}</span>
              </div>
              <div className="pt-2 space-y-1">
                {links.map((item, i) => (
                  <div
                    key={`${item.card.id}-${i}`}
                    onClick={() => goL3(item.card.id, item.card.category_id)}
                    className="py-2 hover:bg-[#F8F8F7] -mx-2 px-2 rounded-[4px] cursor-pointer flex justify-between text-[13px]"
                  >
                    <span>
                      <span className="mono text-[11px] text-[#A3A39D] mr-2">{item.card.zettel_id}</span>
                      {item.card.title}
                    </span>
                    {item.note && <span className="text-[11px] text-[#A3A39D]">{item.note}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
