import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { createRootCard } from "../db/repositories";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, Category } from "../core/types";

export const L2CardList: React.FC = () => {
  const { activeCatId, goL1, goL3, revision, bumpRevision } = useAppStore();
  const [cat, setCat] = useState<Category | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [sortBy, setSortBy] = useState<"topology" | "updated">("topology");
  const [query, setQuery] = useState("");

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

  return (
    <div className="w-full max-w-[780px] mx-auto px-6 sm:px-10 pt-8 pb-20">
      <div className="flex items-center gap-2 text-[12px] text-[#A3A39D] mb-8">
        <button type="button" onClick={goL1} className="hover:text-[#1F1F1D]">
          ← 全部抽屉
        </button>
        <span>/</span>
        <span className="mono">{cat.code}</span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
        <div>
          <h1 className="text-[26px] font-light tracking-tight text-[#1F1F1D]">{cat.name}</h1>
          {cat.description && <p className="mt-2 text-[13px] text-[#5E5E59]">{cat.description}</p>}
        </div>
        <button type="button" onClick={handleNewRoot} className="text-[13px] font-medium text-[#1F1F1D] hover:opacity-65 self-start sm:self-end">
          + 新建主干卡 →
        </button>
      </div>

      <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#1F1F1D]">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="在此抽屉内筛选…"
          className="w-full max-w-[260px] bg-transparent text-[13px] text-[#1F1F1D] placeholder:text-[#A3A39D] focus:outline-none"
        />
        <div className="flex items-center gap-4 text-[12px]">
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
            className="group py-4 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] -mx-3 px-3 rounded-[4px] transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-baseline gap-1.5 sm:gap-5"
          >
            <span className={`mono text-[12px] w-[78px] shrink-0 ${!card.parent_id ? "text-[#1F1F1D] font-medium" : "text-[#A3A39D]"}`}>
              {card.zettel_id}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-medium text-[#1F1F1D] truncate">{card.title || card.zettel_id}</div>
              <div className="mt-0.5 text-[13px] text-[#5E5E59] truncate">
                {card.content.replace(/\{\{anchor:[^}]+\}\}/g, "").replace(/[*_>#`]/g, "")}
              </div>
            </div>
            <span className="text-[14px] text-[#D0D0CA] group-hover:text-[#1F1F1D] hidden sm:inline">→</span>
          </div>
        ))}
        {filtered.length === 0 && <div className="py-16 text-center text-[13px] text-[#A3A39D]">暂无卡片</div>}
      </div>
    </div>
  );
};
