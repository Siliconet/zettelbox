import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { db } from "../db/dexie";
import { createBranchCard, createSiblingCard, deleteCard, updateCard } from "../db/repositories";
import { resolveAssetUrl, saveLocalImage } from "../db/imageCache";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, CardAnchor, Category } from "../core/types";

const AssetImage: React.FC<{ src?: string; alt?: string; onZoom: (url: string, alt: string) => void }> = ({
  src,
  alt,
  onZoom,
}) => {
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
  return (
    <img
      src={url}
      alt={alt || ""}
      onClick={() => onZoom(url, alt || "")}
      className="max-w-full rounded-[2px] border border-[#EBEBE7] my-5 cursor-zoom-in"
    />
  );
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
  const [mobileTab, setMobileTab] = useState<"body" | "branches" | "links">("body");
  const [lightbox, setLightbox] = useState<{ url: string; alt: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
      setMobileTab("body");
    })();
  }, [activeCardId, revision]);

  if (!card || !cat) return null;

  async function handleSave() {
    await updateCard(card!.id, { title: draftTitle.trim(), content: draftContent });
    setEditing(false);
    bumpRevision();
  }

  async function insertImageFile(file: File) {
    const id = await saveLocalImage(file);
    const snippet = `\n\n![图片](asset://${id})\n`;
    if (editing) {
      setDraftContent(prev => prev + snippet);
    } else {
      await updateCard(card!.id, { content: card!.content + snippet });
      bumpRevision();
    }
  }

  async function handlePasteImage(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find(i => i.type.startsWith("image/"));
    if (!imgItem) return;
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (file) await insertImageFile(file);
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
    return a ? ` \`[${a.marker_label}]\` ` : "";
  });

  const branchesBlock = (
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
            className="group py-3.5 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] active:bg-[#F5F5F4] -mx-2.5 px-2.5 rounded-[4px] cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="mono text-[12px] font-medium text-[#1F1F1D]">{b.zettel_id}</span>
              <span className="text-[13px] text-[#D0D0CA] group-hover:text-[#1F1F1D]">→</span>
            </div>
            <div className="mt-1 text-[14px] md:text-[13px] text-[#1F1F1D]">{b.title || b.zettel_id}</div>
          </div>
        ))}
        {branches.length === 0 && <div className="py-8 text-[12px] text-[#A3A39D]">暂无衍生分支</div>}
      </div>
    </div>
  );

  const linksBlock = (
    <div>
      <div className="pb-2.5 border-b border-[#EBEBE7] text-[12px] font-medium text-[#1F1F1D]">
        双向关联 <span className="mono text-[#A3A39D] ml-1">{links.length}</span>
      </div>
      {links.length > 0 ? (
        <div className="pt-2 space-y-1">
          {links.map((item, i) => (
            <div
              key={`${item.card.id}-${i}`}
              onClick={() => goL3(item.card.id, item.card.category_id)}
              className="py-2.5 hover:bg-[#F8F8F7] -mx-2 px-2 rounded-[4px] cursor-pointer flex justify-between text-[13px]"
            >
              <span>
                <span className="mono text-[11px] text-[#A3A39D] mr-2">{item.card.zettel_id}</span>
                {item.card.title}
              </span>
              {item.note && <span className="text-[11px] text-[#A3A39D]">{item.note}</span>}
            </div>
          ))}
        </div>
      ) : (
        <div className="py-8 text-[12px] text-[#A3A39D]">暂无双向关联</div>
      )}
    </div>
  );

  return (
    <div className="w-full max-w-[1080px] mx-auto px-5 md:px-12 pt-5 md:pt-8 pb-24">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) void insertImageFile(f);
          e.target.value = "";
        }}
      />

      {/* Breadcrumb + Top Actions */}
      <div className="flex items-center justify-between gap-3 mb-5 md:mb-10">
        <div className="flex items-center gap-1.5 md:gap-2 text-[12px] overflow-x-auto min-w-0">
          <button
            type="button"
            onClick={() => (card.parent_id ? goL3(card.parent_id, card.category_id) : goL2(cat.id))}
            className="md:hidden text-[#5E5E59] shrink-0 pr-1"
          >
            ← 返回
          </button>
          <button type="button" onClick={goL1} className="hidden md:inline text-[#A3A39D] hover:text-[#1F1F1D] shrink-0">
            抽屉
          </button>
          <span className="hidden md:inline text-[#D0D0CA]">/</span>
          <button type="button" onClick={() => goL2(cat.id)} className="hidden md:inline mono text-[#A3A39D] hover:text-[#1F1F1D] shrink-0">
            {cat.code}
          </button>
          {ancestors.map((a, idx) => (
            <React.Fragment key={a.id}>
              <span className="text-[#D0D0CA] shrink-0">/</span>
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

        <div className="flex items-center gap-3.5 shrink-0">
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
                className="text-[12px] text-[#B83B28] font-medium"
              >
                确认删除{branches.length > 0 ? `(含${branches.length}分支)` : ""}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="text-[12px] text-[#A3A39D]">
                取消
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-[12px] text-[#A3A39D] hover:text-[#B83B28]">
                删除
              </button>
              <button
                type="button"
                onClick={() => (editing ? void handleSave() : setEditing(true))}
                className="text-[12px] text-[#1F1F1D] font-medium md:font-normal md:text-[#A3A39D] md:hover:text-[#1F1F1D]"
              >
                {editing ? "保存" : "编辑"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile Segmented Tabs (Body / Branches / Links) */}
      <div className="flex md:hidden items-center gap-6 border-b border-[#EBEBE7] mb-6 text-[13px]">
        <button
          type="button"
          onClick={() => setMobileTab("body")}
          className={`pb-2.5 border-b ${mobileTab === "body" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          正文
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("branches")}
          className={`pb-2.5 border-b ${mobileTab === "branches" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          衍生分支 <span className="mono text-[11px]">{branches.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("links")}
          className={`pb-2.5 border-b ${mobileTab === "links" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          双向关联 <span className="mono text-[11px]">{links.length}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Main Card Body */}
        <div className={`md:col-span-7 ${mobileTab === "body" ? "block" : "hidden md:block"}`}>
          {incomingAnchor && card.parent_id && (
            <button
              type="button"
              onClick={() => goL3(card.parent_id!, card.category_id)}
              className="mb-5 block text-left text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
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
                className="w-full text-[22px] md:text-[24px] font-medium text-[#1F1F1D] border-b border-[#EBEBE7] pb-2 focus:outline-none focus:border-[#1F1F1D]"
              />
              <textarea
                rows={14}
                value={draftContent}
                onChange={e => setDraftContent(e.target.value)}
                onPaste={handlePasteImage}
                placeholder="支持完整 Markdown、行内公式 $E=mc^2$、块级公式 $$...$$、表格、任务列表与图片…"
                className="w-full p-4 bg-[#F5F5F4] rounded-[5px] mono text-[13px] leading-[1.85] text-[#1F1F1D] focus:outline-none"
              />
              <div className="flex items-center justify-between text-[12px] text-[#A3A39D]">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="text-[#5E5E59] hover:text-[#1F1F1D]">
                  + 插入图片
                </button>
                <button type="button" onClick={handleSave} className="text-[#1F1F1D] font-medium">
                  保存预览 →
                </button>
              </div>
            </div>
          ) : (
            <article>
              <div className="mono text-[12px] text-[#A3A39D] mb-2">
                {card.zettel_id} · {card.updated_at.slice(0, 10)}
              </div>
              <h1 className="text-[22px] md:text-[25px] font-normal tracking-tight text-[#1F1F1D] leading-[1.35] mb-6 md:mb-7">
                {card.title || card.zettel_id}
              </h1>
              <div className="prose-paper">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                  components={{
                    img: ({ src, alt }) => (
                      <AssetImage src={src} alt={alt} onZoom={(u, a) => setLightbox({ url: u, alt: a })} />
                    ),
                  }}
                >
                  {cleanDisplayMd || "*暂无正文，点击「编辑」开始记录（支持 Markdown 与 LaTeX 公式）。*"}
                </ReactMarkdown>
              </div>
            </article>
          )}
        </div>

        {/* Right Column on Desktop / Dedicated Tabs on Mobile */}
        <aside className="md:col-span-5 space-y-10 md:pt-6">
          <div className={mobileTab === "branches" ? "block" : "hidden md:block"}>{branchesBlock}</div>
          <div className={mobileTab === "links" ? "block" : "hidden md:block"}>{linksBlock}</div>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Action Bar (< md) */}
      <div
        className="flex md:hidden fixed bottom-0 inset-x-0 z-30 h-[52px] bg-white border-t border-[#EBEBE7] px-4 items-center justify-around text-[12px]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <button type="button" onClick={handleSelectionBranch} className="text-[#B83B28] font-medium py-1.5 px-2">
          + 衍生分支
        </button>
        <button type="button" onClick={handleSibling} className="text-[#5E5E59] py-1.5 px-2">
          + 续写
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="text-[#5E5E59] py-1.5 px-2">
          插图
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileTab("body");
            if (editing) void handleSave();
            else setEditing(true);
          }}
          className="text-[#1F1F1D] font-medium py-1.5 px-2"
        >
          {editing ? "保存" : "编辑"}
        </button>
      </div>

      {/* Minimal Image Lightbox */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-white/95 cursor-zoom-out"
        >
          <img src={lightbox.url} alt={lightbox.alt} className="max-h-[82vh] max-w-full border border-[#EBEBE7] rounded-[2px]" />
        </div>
      )}
    </div>
  );
};
