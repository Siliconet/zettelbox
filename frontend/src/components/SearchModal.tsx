import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card } from "../core/types";

export const SearchModal: React.FC = () => {
  const { searchOpen, setSearchOpen, goL3 } = useAppStore();
  const [query, setQuery] = useState("");
  const [cards, setCards] = useState<Card[]>([]);

  useEffect(() => {
    if (!searchOpen) return;
    setQuery("");
    void db.cards.filter(c => !c.deleted_at).toArray().then(list => {
      setCards(list.sort((a, b) => compareZettelId(a.zettel_id, b.zettel_id)));
    });
  }, [searchOpen]);

  if (!searchOpen) return null;

  const q = query.trim().toLowerCase();
  const hits = cards.filter(
    c => !q || c.zettel_id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.content.toLowerCase().includes(q)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-white/85 backdrop-blur-[2px]"
      onClick={e => e.target === e.currentTarget && setSearchOpen(false)}
    >
      <div className="w-full max-w-[600px] bg-white border border-[#EBEBE7] rounded-[6px] shadow-[0_10px_36px_rgba(0,0,0,0.06)] overflow-hidden">
        <div className="flex items-center gap-3.5 px-5 h-[56px] border-b border-[#EBEBE7]">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索卢曼编号、标题或正文…"
            className="w-full bg-transparent text-[16px] text-[#1F1F1D] placeholder:text-[#A3A39D] focus:outline-none"
          />
          <button type="button" onClick={() => setSearchOpen(false)} className="mono text-[13px] text-[#A3A39D] hover:text-[#1F1F1D]">
            esc
          </button>
        </div>
        <div className="max-h-[400px] overflow-y-auto py-1.5">
          {hits.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSearchOpen(false);
                goL3(c.id, c.category_id);
              }}
              className="w-full text-left px-5 py-3.5 hover:bg-[#F8F8F7] flex items-baseline gap-3.5"
            >
              <span className="mono text-[13px] text-[#A3A39D] w-[76px] shrink-0">{c.zettel_id}</span>
              <span className="text-[15px] text-[#1F1F1D] truncate flex-1">{c.title || c.zettel_id}</span>
              <span className="text-[14px] text-[#D0D0CA]">→</span>
            </button>
          ))}
          {hits.length === 0 && <div className="py-12 text-center text-[15px] text-[#A3A39D]">无匹配结果</div>}
        </div>
      </div>
    </div>
  );
};
