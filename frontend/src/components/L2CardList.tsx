import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { createRootCard, updateCategory } from "../db/repositories";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, Category } from "../core/types";

export const L2CardList: React.FC = () => {
  const { activeCatId, goL1, goL3, revision, bumpRevision } = useAppStore();
  const [cat, setCat] = useState<Category | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [sortBy, setSortBy] = useState<"topology" | "updated">("topology");
  const [query, setQuery] = useState("");
  const [editingCat, setEditingCat] = useState(false);
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");

  useEffect(() => {
    if (!activeCatId) return;
    void (async () => {
      const c = await db.categories.get(activeCatId);
      const list = await db.cards.where("category_id").equals(activeCatId).filter(x => !x.deleted_at).toArray();
      setCat(c || null);
      setCards(list);
    })();
  }, [activeCatId, revision]);

  if (!cat) return null;

  const filtered = cards
    .filter(c => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return c.zettel_id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.content.toLowerCase().includes(q);
    })
    .sort((a, b) => (sortBy === "topology" ? compareZettelId(a.zettel_id, b.zettel_id) : b.updated_at.localeCompare(a.updated_at)));

  async function handleNewRoot() {
    const created = await createRootCard(cat!.id);
    bumpRevision();
    goL3(created.id, created.category_id);
  }

  function toggleEditCat() {
    if (!editingCat && cat) {
      setEditCode(cat.code);
      setEditName(cat.name);
      setEditDesc(cat.description);
    }
    setEditingCat(v => !v);
  }

  async function handleSaveCat(e: React.FormEvent) {
    e.preventDefault();
    if (!editCode.trim() || !editName.trim()) return;
    await updateCategory(cat!.id, { code: editCode, name: editName, description: editDesc });
    setEditingCat(false);
    bumpRevision();
  }

  return (
    <div className="w-full max-w-[840px] mx-auto px-5 sm:px-10 pt-6 md:pt-10 pb-28">
      <div className="flex items-center justify-between text-[14px] text-[#A3A39D] mb-7 md:mb-9">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={goL1} className="hover:text-[#1F1F1D] py-1">
            ← 全部抽屉
          </button>
          <span>/</span>
          <span className="mono">{cat.code}</span>
        </div>
        <button type="button" onClick={toggleEditCat} className="hover:text-[#1F1F1D] py-1">
          {editingCat ? "取消" : "编辑抽屉"}
        </button>
      </div>

      {editingCat ? (
        <form onSubmit={handleSaveCat} className="mb-9 p-5 bg-[#F5F5F4] rounded-[6px] space-y-3.5">
          <div className="grid grid-cols-4 gap-3.5">
            <input
              value={editCode}
              onChange={e => setEditCode(e.target.value)}
              required
              className="col-span-1 pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] mono text-[15px] bg-transparent focus:outline-none"
            />
            <input
              value={editName}
              onChange={e => setEditName(e.target.value)}
              required
              className="col-span-3 pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] text-[17px] font-medium bg-transparent focus:outline-none"
            />
          </div>
          <input
            value={editDesc}
            onChange={e => setEditDesc(e.target.value)}
            placeholder="抽屉描述（可选）"
            className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] text-[15px] text-[#5E5E59] bg-transparent focus:outline-none"
          />
          <div className="flex justify-end pt-1">
            <button type="submit" className="text-[15px] font-medium text-[#1F1F1D]">
              保存抽屉信息 →
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 md:mb-11">
          <div>
            <h1 className="text-[26px] md:text-[30px] font-light tracking-tight text-[#1F1F1D]">{cat.name}</h1>
            {cat.description && <p className="mt-2 text-[15px] text-[#5E5E59] leading-relaxed">{cat.description}</p>}
          </div>
          <button type="button" onClick={handleNewRoot} className="text-[15px] font-medium text-[#1F1F1D] hover:opacity-65 self-start sm:self-end shrink-0">
            + 新建主干卡 →
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#1F1F1D]">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="在此抽屉内筛选…"
          className="w-full max-w-[280px] bg-transparent text-[15px] text-[#1F1F1D] placeholder:text-[#A3A39D] focus:outline-none"
        />
        <div className="flex items-center gap-5 text-[14px] shrink-0">
          <button type="button" onClick={() => setSortBy("topology")} className={sortBy === "topology" ? "text-[#1F1F1D] font-medium" : "text-[#A3A39D]"}>
            编号序
          </button>
          <button type="button" onClick={() => setSortBy("updated")} className={sortBy === "updated" ? "text-[#1F1F1D] font-medium" : "text-[#A3A39D]"}>
            最新
          </button>
        </div>
      </div>

      <div>
        {filtered.map(card => (
          <div
            key={card.id}
            onClick={() => goL3(card.id, card.category_id)}
            className="group py-[18px] border-b border-[#EBEBE7] hover:bg-[#F8F8F7] active:bg-[#F5F5F4] -mx-3.5 px-3.5 rounded-[4px] transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-baseline gap-1.5 sm:gap-6"
          >
            <span className={`mono text-[14px] w-[88px] shrink-0 ${!card.parent_id ? "text-[#1F1F1D] font-medium" : "text-[#A3A39D]"}`}>
              {card.zettel_id}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[17px] font-medium text-[#1F1F1D] truncate">{card.title || card.zettel_id}</div>
              <div className="mt-1 text-[15px] text-[#5E5E59] truncate">
                {card.content.replace(/\{\{anchor:[^}]+\}\}/g, "").replace(/[*_>#`$]/g, "")}
              </div>
            </div>
            <span className="text-[16px] text-[#D0D0CA] group-hover:text-[#1F1F1D] hidden sm:inline">→</span>
          </div>
        ))}
        {filtered.length === 0 && <div className="py-16 text-center text-[15px] text-[#A3A39D]">暂无卡片</div>}
      </div>
    </div>
  );
};
