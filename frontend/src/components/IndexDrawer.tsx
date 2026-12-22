import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { createKeyword } from "../db/repositories";
import { useAppStore } from "../store/useAppStore";
import type { Card, Keyword, KeywordEntry } from "../core/types";

export const IndexDrawer: React.FC = () => {
  const { indexOpen, setIndexOpen, goL3, revision, bumpRevision } = useAppStore();
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [entries, setEntries] = useState<KeywordEntry[]>([]);
  const [cardsMap, setCardsMap] = useState<Map<string, Card>>(new Map());
  const [newKw, setNewKw] = useState("");

  useEffect(() => {
    if (!indexOpen) return;
    void (async () => {
      const kws = await db.keywords.filter(k => !k.deleted_at).toArray();
      const ents = await db.keyword_entries.filter(e => !e.deleted_at).toArray();
      const cards = await db.cards.filter(c => !c.deleted_at).toArray();
      setKeywords(kws);
      setEntries(ents);
      setCardsMap(new Map(cards.map(c => [c.id, c])));
    })();
  }, [indexOpen, revision]);

  if (!indexOpen) return null;

  async function handleAddKw(e: React.FormEvent) {
    e.preventDefault();
    if (!newKw.trim()) return;
    await createKeyword(newKw);
    setNewKw("");
    bumpRevision();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-white/60"
      onClick={e => e.target === e.currentTarget && setIndexOpen(false)}
    >
      <div className="w-full max-w-[380px] h-full bg-white border-l border-[#EBEBE7] flex flex-col">
        <div className="px-6 pt-6 pb-4 flex items-center justify-between">
          <span className="text-[14px] font-medium text-[#1F1F1D]">关键词索引</span>
          <button type="button" onClick={() => setIndexOpen(false)} className="text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]">
            关闭
          </button>
        </div>
        <form onSubmit={handleAddKw} className="px-6 pb-4 flex items-center gap-2">
          <input
            value={newKw}
            onChange={e => setNewKw(e.target.value)}
            placeholder="新增关键词…"
            className="flex-1 pb-1 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[13px] focus:outline-none"
          />
          <button type="submit" className="text-[12px] text-[#1F1F1D] font-medium">
            + 添加
          </button>
        </form>
        <div className="flex-1 overflow-y-auto px-6 pb-10 space-y-5">
          {keywords.map(k => {
            const list = entries.filter(e => e.keyword_id === k.id);
            return (
              <div key={k.id}>
                <div className="text-[13px] font-medium text-[#1F1F1D] pb-1 border-b border-[#EBEBE7]">{k.name}</div>
                <div className="mt-1 space-y-1">
                  {list.map(ent => {
                    const card = cardsMap.get(ent.card_id);
                    if (!card) return null;
                    return (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={() => {
                          setIndexOpen(false);
                          goL3(card.id, card.category_id);
                        }}
                        className="w-full text-left py-1.5 flex items-baseline gap-2.5 text-[13px] text-[#5E5E59] hover:text-[#1F1F1D]"
                      >
                        <span className="mono text-[12px] text-[#B83B28]">{card.zettel_id}</span>
                        <span className="truncate">{ent.note || card.title}</span>
                      </button>
                    );
                  })}
                  {list.length === 0 && <div className="text-[12px] text-[#A3A39D] py-1">暂无入口卡片</div>}
                </div>
              </div>
            );
          })}
          {keywords.length === 0 && <div className="text-[12px] text-[#A3A39D] pt-4">暂无关键词，可在上方添加。</div>}
        </div>
      </div>
    </div>
  );
};
