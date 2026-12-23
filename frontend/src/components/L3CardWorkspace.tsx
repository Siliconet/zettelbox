import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { db } from "../db/dexie";
import {
  addCardLink,
  createBranchCard,
  createSiblingCard,
  deleteCard,
  deleteCardLink,
  updateCard,
} from "../db/repositories";
import { resolveAssetUrl, saveLocalImage } from "../db/imageCache";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, CardAnchor, Category } from "../core/types";

interface SavedDraft {
  title: string;
  content: string;
  baseVersion: number;
  savedAt: number;
}

const DRAFT_KEY_PREFIX = "zettelbox_draft_";

function readDraft(cardId: string): SavedDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY_PREFIX + cardId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    if (typeof parsed.title === "string" && typeof parsed.content === "string") {
      return {
        title: parsed.title,
        content: parsed.content,
        baseVersion: typeof parsed.baseVersion === "number" ? parsed.baseVersion : 0,
        savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeDraft(cardId: string, title: string, content: string, baseVersion: number): SavedDraft | null {
  try {
    const payload: SavedDraft = { title, content, baseVersion, savedAt: Date.now() };
    localStorage.setItem(DRAFT_KEY_PREFIX + cardId, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

function clearDraft(cardId: string): void {
  try {
    localStorage.removeItem(DRAFT_KEY_PREFIX + cardId);
  } catch {
    // ignore storage errors
  }
}

function formatClock(ts: number): string {
  return new Date(ts).toTimeString().slice(0, 5);
}

function allowCustomProtocols(url: string): string {
  if (url.startsWith("asset://") || url.startsWith("zettel://")) {
    return url;
  }
  return defaultUrlTransform(url);
}

const AssetImage: React.FC<{ src?: string; alt?: string; onZoom: (url: string, alt: string) => void }> = ({
  src,
  alt,
  onZoom,
}) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!src) return;
    if (src.startsWith("asset://")) {
      const id = src.slice("asset://".length);
      void resolveAssetUrl(id).then(resolved => {
        if (!active) return;
        if (resolved) setUrl(resolved);
        else setFailed(true);
      });
    } else {
      setUrl(src);
    }
    return () => {
      active = false;
    };
  }, [src]);

  if (failed) {
    return (
      <span className="inline-block my-3 px-3.5 py-2.5 text-[14px] mono text-[#A3A39D] bg-[#F5F5F4] rounded-[4px]">
        图片未同步或无法加载（点击右上角同步重试）
      </span>
    );
  }
  if (!url) {
    return (
      <span className="inline-block my-3 px-3.5 py-2.5 text-[14px] mono text-[#A3A39D] bg-[#F5F5F4] rounded-[4px]">
        图片加载中…
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={alt || ""}
      onClick={() => onZoom(url, alt || "")}
      className="max-w-full rounded-[2px] border border-[#EBEBE7] my-6 cursor-zoom-in"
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
  const [links, setLinks] = useState<Array<{ linkId: string; card: Card; note: string; dir: "out" | "in" }>>([]);
  const [otherCards, setOtherCards] = useState<Card[]>([]);

  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftBaseVersion, setDraftBaseVersion] = useState<number>(0);
  const [savedDraftInfo, setSavedDraftInfo] = useState<SavedDraft | null>(null);
  const [draftStatusText, setDraftStatusText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mobileTab, setMobileTab] = useState<"body" | "branches" | "links">("body");
  const [lightbox, setLightbox] = useState<{ url: string; alt: string } | null>(null);
  const [toastMsg, setToastMsg] = useState("");

  // Bi-directional link creation UI
  const [addingLink, setAddingLink] = useState(false);
  const [linkSearch, setLinkSearch] = useState("");
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkNote, setLinkNote] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedCardIdRef = useRef<string | null>(null);
  const latestDraftRef = useRef<{
    cardId: string | null;
    editing: boolean;
    title: string;
    content: string;
    baseVersion: number;
    origTitle: string;
    origContent: string;
  }>({
    cardId: null,
    editing: false,
    title: "",
    content: "",
    baseVersion: 0,
    origTitle: "",
    origContent: "",
  });

  latestDraftRef.current = {
    cardId: card?.id ?? null,
    editing,
    title: draftTitle,
    content: draftContent,
    baseVersion: draftBaseVersion,
    origTitle: card?.title ?? "",
    origContent: card?.content ?? "",
  };

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 2800);
  }

  function flushDraftNow() {
    const cur = latestDraftRef.current;
    if (!cur.cardId || !cur.editing) return;
    if (cur.title !== cur.origTitle || cur.content !== cur.origContent) {
      const saved = writeDraft(cur.cardId, cur.title, cur.content, cur.baseVersion);
      if (saved) {
        setSavedDraftInfo(saved);
        setDraftStatusText(`草稿已自动保存 ${formatClock(saved.savedAt)}`);
      }
    } else {
      clearDraft(cur.cardId);
      setSavedDraftInfo(null);
      setDraftStatusText("");
    }
  }

  // Synchronously flush draft when app goes to background, page hides, or workspace unmounts
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushDraftNow();
    };
    const onPageHide = () => flushDraftNow();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      flushDraftNow();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  // Debounced auto-save draft while typing (400ms)
  useEffect(() => {
    if (!editing || !card) return;
    const isDirty = draftTitle !== card.title || draftContent !== card.content;
    if (!isDirty) {
      clearDraft(card.id);
      setSavedDraftInfo(null);
      setDraftStatusText("");
      return;
    }
    const timer = setTimeout(() => {
      const saved = writeDraft(card.id, draftTitle, draftContent, draftBaseVersion);
      if (saved) {
        setSavedDraftInfo(saved);
        setDraftStatusText(`草稿已自动保存 ${formatClock(saved.savedAt)}`);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [editing, card, draftTitle, draftContent, draftBaseVersion]);

  useEffect(() => {
    if (!activeCardId) return;
    // If switching away from another card while editing, flush its draft first
    if (loadedCardIdRef.current && loadedCardIdRef.current !== activeCardId) {
      flushDraftNow();
    }
    const isCardSwitch = loadedCardIdRef.current !== activeCardId;
    loadedCardIdRef.current = activeCardId;

    let cancelled = false;
    void (async () => {
      const c = await db.cards.get(activeCardId);
      if (!c || c.deleted_at || cancelled) return;
      const category = await db.categories.get(c.category_id);

      // Walk ancestor chain safely, stopping at deleted ancestors or cycles
      const chain: Card[] = [];
      const visited = new Set<string>();
      let cur: Card | undefined = c;
      while (cur && !cur.deleted_at && !visited.has(cur.id)) {
        visited.add(cur.id);
        chain.unshift(cur);
        cur = cur.parent_id ? await db.cards.get(cur.parent_id) : undefined;
      }

      const allActive = (await db.cards.filter(x => !x.deleted_at).toArray()).sort((a, b) =>
        compareZettelId(a.zettel_id, b.zettel_id)
      );
      const kids = allActive.filter(x => x.parent_id === c.id);
      const outAnchors = await db.card_anchors.where("source_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const inAnchor = (await db.card_anchors.where("target_card_id").equals(c.id).filter(x => !x.deleted_at).first()) || null;

      const outLinks = await db.card_links.where("source_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const inLinks = await db.card_links.where("target_card_id").equals(c.id).filter(x => !x.deleted_at).toArray();
      const cardMap = new Map(allActive.map(x => [x.id, x]));
      const resolvedLinks: Array<{ linkId: string; card: Card; note: string; dir: "out" | "in" }> = [];
      for (const l of outLinks) {
        const t = cardMap.get(l.target_card_id);
        if (t) resolvedLinks.push({ linkId: l.id, card: t, note: l.relation_note, dir: "out" });
      }
      for (const l of inLinks) {
        const s = cardMap.get(l.source_card_id);
        if (s) resolvedLinks.push({ linkId: l.id, card: s, note: l.relation_note, dir: "in" });
      }
      if (cancelled) return;

      setCard(c);
      setCat(category || null);
      setAncestors(chain);
      setBranches(kids);
      setAnchors(outAnchors);
      setIncomingAnchor(inAnchor);
      setLinks(resolvedLinks);
      setOtherCards(allActive.filter(x => x.id !== c.id));

      const existingDraft = readDraft(c.id);
      const hasValidDraft =
        existingDraft !== null &&
        (existingDraft.title !== c.title || existingDraft.content !== c.content);

      // Only reset editing/form state when switching to a DIFFERENT card.
      // Background syncs (revision bumps) must NEVER kick the user out of edit mode or overwrite their input.
      if (isCardSwitch) {
        setEditing(false);
        setConfirmDelete(false);
        setAddingLink(false);
        setMobileTab("body");
        if (hasValidDraft && existingDraft) {
          setSavedDraftInfo(existingDraft);
          setDraftTitle(existingDraft.title);
          setDraftContent(existingDraft.content);
          setDraftBaseVersion(existingDraft.baseVersion);
          setDraftStatusText(`草稿已自动保存 ${formatClock(existingDraft.savedAt)}`);
        } else {
          if (existingDraft) clearDraft(c.id);
          setSavedDraftInfo(null);
          setDraftTitle(c.title);
          setDraftContent(c.content);
          setDraftBaseVersion(c.version);
          setDraftStatusText("");
        }
      } else if (!latestDraftRef.current.editing && !hasValidDraft) {
        setDraftTitle(c.title);
        setDraftContent(c.content);
        setDraftBaseVersion(c.version);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCardId, revision]);

  if (!card || !cat) return null;

  const filteredLinkCandidates = otherCards.filter(c => {
    const q = linkSearch.trim().toLowerCase();
    if (!q) return true;
    return c.zettel_id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q);
  });

  const effectiveLinkTargetId =
    filteredLinkCandidates.some(c => c.id === linkTargetId) ? linkTargetId : filteredLinkCandidates[0]?.id || "";

  function enterEditMode() {
    const existing = readDraft(card!.id);
    if (existing && (existing.title !== card!.title || existing.content !== card!.content)) {
      setDraftTitle(existing.title);
      setDraftContent(existing.content);
      setDraftBaseVersion(existing.baseVersion);
      setSavedDraftInfo(existing);
      setDraftStatusText(`已恢复草稿 ${formatClock(existing.savedAt)}`);
      showToast("已恢复未保存草稿");
    } else {
      setDraftTitle(card!.title);
      setDraftContent(card!.content);
      setDraftBaseVersion(card!.version);
      setDraftStatusText("");
    }
    setMobileTab("body");
    setEditing(true);
  }

  function handleDiscardDraft() {
    clearDraft(card!.id);
    setSavedDraftInfo(null);
    setDraftTitle(card!.title);
    setDraftContent(card!.content);
    setDraftBaseVersion(card!.version);
    setDraftStatusText("");
    setEditing(false);
    showToast("已丢弃草稿");
  }

  async function handleSave() {
    const res = await updateCard(
      card!.id,
      { title: draftTitle.trim(), content: draftContent },
      draftBaseVersion
    );
    clearDraft(card!.id);
    setSavedDraftInfo(null);
    setDraftStatusText("");
    setEditing(false);
    bumpRevision();
    if (res.conflictCopy) {
      showToast(`远端已更新，已将草稿另存为分支 ${res.conflictCopy.zettel_id}`);
    }
  }

  async function insertImageFile(file: File) {
    const id = await saveLocalImage(file);
    const snippet = `\n\n![图片](asset://${id})\n`;
    if (editing) {
      setDraftContent(prev => prev + snippet);
      showToast("已插入图片，保存后可见");
    } else {
      await updateCard(card!.id, { content: (card!.content || "") + snippet });
      bumpRevision();
      setMobileTab("body");
      showToast("已插入图片至正文末尾");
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

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveLinkTargetId) return;
    await addCardLink(card!.id, effectiveLinkTargetId, linkNote);
    setAddingLink(false);
    setLinkSearch("");
    setLinkTargetId("");
    setLinkNote("");
    bumpRevision();
    showToast("已建立双向关联");
  }

  const cleanDisplayMd = card.content.replace(/\{\{anchor:([^}]+)\}\}/g, (_, aid) => {
    const a = anchors.find(x => x.id === aid);
    return a ? ` \`[${a.marker_label}]\` ` : "";
  });

  const outgoingList = links.filter(l => l.dir === "out");
  const incomingList = links.filter(l => l.dir === "in");

  const branchesBlock = (
    <div>
      <div className="flex items-center justify-between pb-3 border-b border-[#1F1F1D]">
        <span className="text-[14px] font-medium text-[#1F1F1D]">
          衍生分支 <span className="mono text-[#A3A39D] ml-1.5">{branches.length}</span>
        </span>
        <div className="flex items-center gap-4 text-[14px]">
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
            className="group py-4 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] active:bg-[#F5F5F4] -mx-3 px-3 rounded-[4px] cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="mono text-[14px] font-medium text-[#1F1F1D]">{b.zettel_id}</span>
              <span className="text-[15px] text-[#D0D0CA] group-hover:text-[#1F1F1D]">→</span>
            </div>
            <div className="mt-1 text-[16px] md:text-[15px] text-[#1F1F1D]">{b.title || b.zettel_id}</div>
          </div>
        ))}
        {branches.length === 0 && <div className="py-9 text-[14px] text-[#A3A39D]">暂无衍生分支</div>}
      </div>
    </div>
  );

  const linksBlock = (
    <div>
      <div className="flex items-center justify-between pb-3 border-b border-[#EBEBE7]">
        <span className="text-[14px] font-medium text-[#1F1F1D]">
          双向关联 <span className="mono text-[#A3A39D] ml-1.5">{links.length}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setAddingLink(v => !v);
            setLinkSearch("");
            setLinkTargetId(otherCards[0]?.id || "");
          }}
          className="text-[14px] text-[#5E5E59] hover:text-[#1F1F1D]"
        >
          {addingLink ? "取消" : "+ 关联卡片"}
        </button>
      </div>

      {addingLink && (
        <form onSubmit={handleCreateLink} className="mt-3.5 p-4 bg-[#F5F5F4] rounded-[5px] space-y-3">
          {otherCards.length === 0 ? (
            <div className="text-[14px] text-[#A3A39D]">暂无其他卡片可关联</div>
          ) : (
            <>
              <input
                value={linkSearch}
                onChange={e => setLinkSearch(e.target.value)}
                placeholder="筛选目标卡片编号或标题…"
                className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] bg-transparent text-[14px] focus:outline-none"
              />
              {filteredLinkCandidates.length === 0 ? (
                <div className="text-[13px] text-[#A3A39D] py-1">无匹配卡片</div>
              ) : (
                <select
                  value={effectiveLinkTargetId}
                  onChange={e => setLinkTargetId(e.target.value)}
                  className="w-full py-1.5 border-b border-[#D0D0CA] bg-transparent text-[14px] text-[#1F1F1D] focus:outline-none"
                >
                  {filteredLinkCandidates.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.zettel_id} · {c.title || "无标题"}
                    </option>
                  ))}
                </select>
              )}
              <input
                value={linkNote}
                onChange={e => setLinkNote(e.target.value)}
                placeholder="关联说明（可选，如：反驳 / 案例补充）"
                className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] bg-transparent text-[14px] focus:outline-none"
              />
              <div className="flex justify-end pt-0.5">
                <button
                  type="submit"
                  disabled={!effectiveLinkTargetId}
                  className="text-[14px] font-medium text-[#1F1F1D] disabled:text-[#A3A39D]"
                >
                  建立双向关联 →
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {links.length > 0 ? (
        <div className="pt-4 space-y-5">
          {outgoingList.length > 0 && (
            <div>
              <div className="text-[13px] text-[#A3A39D] mb-1.5">引用了 ({outgoingList.length})</div>
              <div className="space-y-1.5">
                {outgoingList.map(item => (
                  <div key={item.linkId} className="group py-2.5 hover:bg-[#F8F8F7] -mx-2.5 px-2.5 rounded-[4px] flex items-baseline justify-between gap-3 text-[15px]">
                    <button
                      type="button"
                      onClick={() => goL3(item.card.id, item.card.category_id)}
                      className="flex-1 min-w-0 text-left truncate"
                    >
                      <span className="mono text-[13px] text-[#A3A39D] mr-2.5">{item.card.zettel_id}</span>
                      <span className="text-[#1F1F1D]">{item.card.title || item.card.zettel_id}</span>
                    </button>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {item.note && <span className="text-[13px] text-[#A3A39D]">{item.note}</span>}
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteCardLink(item.linkId);
                          bumpRevision();
                        }}
                        className="text-[15px] text-[#A3A39D] hover:text-[#B83B28] px-1"
                        title="解除关联"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {incomingList.length > 0 && (
            <div>
              <div className="text-[13px] text-[#A3A39D] mb-1.5">被引用 ({incomingList.length})</div>
              <div className="space-y-1.5">
                {incomingList.map(item => (
                  <div key={item.linkId} className="group py-2.5 hover:bg-[#F8F8F7] -mx-2.5 px-2.5 rounded-[4px] flex items-baseline justify-between gap-3 text-[15px]">
                    <button
                      type="button"
                      onClick={() => goL3(item.card.id, item.card.category_id)}
                      className="flex-1 min-w-0 text-left truncate"
                    >
                      <span className="mono text-[13px] text-[#B83B28] mr-2.5">← {item.card.zettel_id}</span>
                      <span className="text-[#1F1F1D]">{item.card.title || item.card.zettel_id}</span>
                    </button>
                    {item.note && <span className="text-[13px] text-[#A3A39D] shrink-0">{item.note}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        !addingLink && <div className="py-9 text-[14px] text-[#A3A39D]">暂无跨分支关联，点击「+ 关联卡片」连接其他抽屉的旧想法。</div>
      )}
    </div>
  );

  return (
    <div className="w-full max-w-[1140px] mx-auto px-5 md:px-12 pt-6 md:pt-10 pb-28">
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
      <div className="flex items-center justify-between gap-4 mb-6 md:mb-11">
        <div className="flex items-center gap-2 md:gap-2.5 text-[14px] overflow-x-auto min-w-0">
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

        <div className="flex items-center gap-4 shrink-0">
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={async () => {
                  const parentId = card.parent_id;
                  const catId = card.category_id;
                  clearDraft(card.id);
                  await deleteCard(card.id);
                  bumpRevision();
                  if (parentId) goL3(parentId, catId);
                  else goL2(catId);
                }}
                className="text-[14px] text-[#B83B28] font-medium"
              >
                确认删除{branches.length > 0 ? `(含${branches.length}分支)` : ""}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="text-[14px] text-[#A3A39D]">
                取消
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-[14px] text-[#A3A39D] hover:text-[#B83B28]">
                删除
              </button>
              <button
                type="button"
                onClick={() => (editing ? void handleSave() : enterEditMode())}
                className="text-[14px] text-[#1F1F1D] font-medium md:font-normal md:text-[#A3A39D] md:hover:text-[#1F1F1D]"
              >
                {editing ? "保存" : "编辑"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile Segmented Tabs */}
      <div className="flex md:hidden items-center gap-7 border-b border-[#EBEBE7] mb-7 text-[15px]">
        <button
          type="button"
          onClick={() => setMobileTab("body")}
          className={`pb-3 border-b-2 ${mobileTab === "body" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          正文
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("branches")}
          className={`pb-3 border-b-2 ${mobileTab === "branches" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          衍生分支 <span className="mono text-[13px]">{branches.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("links")}
          className={`pb-3 border-b-2 ${mobileTab === "links" ? "border-[#1F1F1D] text-[#1F1F1D] font-medium" : "border-transparent text-[#A3A39D]"}`}
        >
          双向关联 <span className="mono text-[13px]">{links.length}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-12 lg:gap-16 items-start">
        <div className={`md:col-span-7 ${mobileTab === "body" ? "block" : "hidden md:block"}`}>
          {incomingAnchor && card.parent_id && (
            <button
              type="button"
              onClick={() => goL3(card.parent_id!, card.category_id)}
              className="mb-6 block text-left text-[14px] text-[#A3A39D] hover:text-[#1F1F1D]"
            >
              <span className="mono text-[#B83B28]">← 源于上级</span>：“{incomingAnchor.quote_excerpt}”
            </button>
          )}

          {!editing && savedDraftInfo && (
            <div className="mb-6 px-4 py-3 bg-[#F5F5F4] rounded-[5px] flex flex-wrap items-center justify-between gap-3 text-[14px]">
              <span className="text-[#5E5E59]">
                发现未保存草稿 <span className="mono text-[13px] text-[#A3A39D]">({formatClock(savedDraftInfo.savedAt)})</span>
              </span>
              <div className="flex items-center gap-4">
                <button type="button" onClick={enterEditMode} className="font-medium text-[#1F1F1D]">
                  继续编辑 →
                </button>
                <button type="button" onClick={handleDiscardDraft} className="text-[#A3A39D] hover:text-[#B83B28]">
                  丢弃
                </button>
              </div>
            </div>
          )}

          {editing ? (
            <div className="space-y-5">
              {card.version > draftBaseVersion && (
                <div className="px-4 py-2.5 bg-[#F5F5F4] rounded-[5px] text-[13px] text-[#A16207]">
                  提示：另一台设备刚刚更新了此卡（v{card.version}）。保存时将保留远端版本，并把你的当前草稿另存为冲突分支。
                </div>
              )}
              <input
                value={draftTitle}
                onChange={e => setDraftTitle(e.target.value)}
                placeholder="无标题（可选）"
                className="w-full text-[25px] md:text-[28px] font-medium text-[#1F1F1D] border-b border-[#EBEBE7] pb-2.5 focus:outline-none focus:border-[#1F1F1D]"
              />
              <textarea
                rows={14}
                value={draftContent}
                onChange={e => setDraftContent(e.target.value)}
                onPaste={handlePasteImage}
                placeholder="支持完整 Markdown、行内公式 $E=mc^2$、块级公式 $$...$$、表格、任务列表与图片…"
                className="w-full p-5 bg-[#F5F5F4] rounded-[6px] mono text-[15px] leading-[1.9] text-[#1F1F1D] focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#A3A39D]">
                <div className="flex items-center gap-4">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="text-[#5E5E59] hover:text-[#1F1F1D]">
                    + 插入图片
                  </button>
                  {draftStatusText && <span className="mono text-[13px] text-[#A3A39D]">{draftStatusText}</span>}
                </div>
                <div className="flex items-center gap-4">
                  {savedDraftInfo && (
                    <button type="button" onClick={handleDiscardDraft} className="text-[#A3A39D] hover:text-[#B83B28]">
                      丢弃草稿
                    </button>
                  )}
                  <button type="button" onClick={handleSave} className="text-[#1F1F1D] font-medium">
                    保存预览 →
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <article>
              <div className="mono text-[14px] text-[#A3A39D] mb-2.5">
                {card.zettel_id} · {card.updated_at.slice(0, 10)}
              </div>
              <h1 className="text-[26px] md:text-[30px] font-normal tracking-tight text-[#1F1F1D] leading-[1.35] mb-7 md:mb-8">
                {card.title || card.zettel_id}
              </h1>
              <div className="prose-paper">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                  urlTransform={allowCustomProtocols}
                  components={{
                    img: ({ src, alt }) => (
                      <AssetImage src={src} alt={alt} onZoom={(u, a) => setLightbox({ url: u, alt: a })} />
                    ),
                    a: ({ href, children }) => {
                      if (href && href.startsWith("zettel://")) {
                        const targetId = href.slice("zettel://".length);
                        const target = otherCards.find(x => x.id === targetId);
                        return (
                          <button
                            type="button"
                            onClick={() => target && goL3(target.id, target.category_id)}
                            className="border-b border-dashed border-[#A3A39D] hover:border-[#1F1F1D] text-[#1F1F1D]"
                          >
                            {children}
                          </button>
                        );
                      }
                      return (
                        <a href={href} target="_blank" rel="noreferrer">
                          {children}
                        </a>
                      );
                    },
                  }}
                >
                  {cleanDisplayMd || "*暂无正文，点击「编辑」开始记录（支持 Markdown、LaTeX 公式与图片）。*"}
                </ReactMarkdown>
              </div>
            </article>
          )}
        </div>

        <aside className="md:col-span-5 space-y-12 md:pt-7">
          <div className={mobileTab === "branches" ? "block" : "hidden md:block"}>{branchesBlock}</div>
          <div className={mobileTab === "links" ? "block" : "hidden md:block"}>{linksBlock}</div>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Action Bar */}
      <div
        className="flex md:hidden fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white border-t border-[#EBEBE7] px-4 items-center justify-around text-[14px]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <button type="button" onClick={handleSelectionBranch} className="text-[#B83B28] font-medium py-2 px-2.5">
          + 衍生分支
        </button>
        <button type="button" onClick={handleSibling} className="text-[#5E5E59] py-2 px-2.5">
          + 续写
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="text-[#5E5E59] py-2 px-2.5">
          插图
        </button>
        <button
          type="button"
          onClick={() => {
            if (editing) void handleSave();
            else enterEditMode();
          }}
          className="text-[#1F1F1D] font-medium py-2 px-2.5"
        >
          {editing ? "保存" : "编辑"}
        </button>
      </div>

      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-white/95 cursor-zoom-out"
        >
          <img src={lightbox.url} alt={lightbox.alt} className="max-h-[82vh] max-w-full border border-[#EBEBE7] rounded-[2px]" />
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-20 md:bottom-7 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-[4px] bg-[#1F1F1D] text-white text-[14px]">
          {toastMsg}
        </div>
      )}
    </div>
  );
};
