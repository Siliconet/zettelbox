import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { addKeywordEntry, createKeyword, deleteKeyword, deleteKeywordEntry } from "../db/repositories";
import { compareZettelId } from "../core/folgezettel";
import { useAppStore } from "../store/useAppStore";
import type { Card, Keyword, KeywordEntry } from "../core/types";

export const IndexDrawer: React.FC = () => {
  const { indexOpen, setIndexOpen, goL3, revision, bumpRevision } = useAppStore();
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [entries, setEntries] = useState<KeywordEntry[]>([]);
  const [allCards, setAllCards] = useState<Card[]>([]);
  const [newKw, setNewKw] = useState("");

  // Adding entry card to a specific keyword
  const [addingToKwId, setAddingToKwId] = useState<string | null>(null);
  const [cardSearch, setCardSearch] = useState("");
  const [selectedCardId, setSelectedCardId] = useState("");
  const [entryNote, setEntryNote] = useState("");

  useEffect(() => {
    if (!indexOpen) return;
    void (async () => {
      const kws = await db.keywords.filter(k => !k.deleted_at).toArray();
      const ents = await db.keyword_entries.filter(e => !e.deleted_at).toArray();
      const cards = (await db.cards.filter(c => !c.deleted_at).toArray()).sort((a, b) =>
        compareZettelId(a.zettel_id, b.zettel_id)
      );
      setKeywords(kws);
      setEntries(ents);
      setAllCards(cards);
    })();
  }, [indexOpen, revision]);

  if (!indexOpen) return null;

  const cardsMap = new Map(allCards.map(c => [c.id, c]));

  const filteredCards = allCards.filter(c => {
    const q = cardSearch.trim().toLowerCase();
    if (!q) return true;
    return c.zettel_id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q);
  });

  const effectiveSelectedId =
    filteredCards.some(c => c.id === selectedCardId) ? selectedCardId : filteredCards[0]?.id || "";

  async function handleAddKw(e: React.FormEvent) {
    e.preventDefault();
    if (!newKw.trim()) return;
    await createKeyword(newKw);
    setNewKw("");
    bumpRevision();
  }

  async function handleBindEntry(e: React.FormEvent, keywordId: string) {
    e.preventDefault();
    if (!effectiveSelectedId) return;
    await addKeywordEntry(keywordId, effectiveSelectedId, entryNote);
    setAddingToKwId(null);
    setCardSearch("");
    setSelectedCardId("");
    setEntryNote("");
    bumpRevision();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-white/60"
      onClick={e => e.target === e.currentTarget && setIndexOpen(false)}
    >
      <div className="w-full max-w-[440px] h-full bg-white border-l border-[#EBEBE7] flex flex-col">
        <div className="px-7 pt-7 pb-5 flex items-center justify-between">
          <span className="text-[16px] font-medium text-[#1F1F1D]">关键词索引</span>
          <button type="button" onClick={() => setIndexOpen(false)} className="text-[14px] text-[#A3A39D] hover:text-[#1F1F1D]">
            关闭
          </button>
        </div>

        <form onSubmit={handleAddKw} className="px-7 pb-5 flex items-center gap-3">
          <input
            value={newKw}
            onChange={e => setNewKw(e.target.value)}
            placeholder="新增关键词（如：风险、时间稀缺）…"
            className="flex-1 pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[15px] focus:outline-none bg-transparent"
          />
          <button type="submit" className="text-[14px] text-[#1F1F1D] font-medium shrink-0">
            + 添加
          </button>
        </form>

        <div className="flex-1 overflow-y-auto px-7 pb-12 space-y-7">
          {keywords.map(k => {
            const list = entries.filter(e => e.keyword_id === k.id);
            const isAddingHere = addingToKwId === k.id;
            return (
              <div key={k.id}>
                <div className="flex items-center justify-between pb-2 border-b border-[#EBEBE7]">
                  <span className="text-[15px] font-medium text-[#1F1F1D]">{k.name}</span>
                  <div className="flex items-center gap-4 text-[13px]">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingToKwId(isAddingHere ? null : k.id);
                        setCardSearch("");
                        setSelectedCardId(allCards[0]?.id || "");
                        setEntryNote("");
                      }}
                      className="text-[#5E5E59] hover:text-[#1F1F1D]"
                    >
                      {isAddingHere ? "取消" : "+ 入口卡"}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteKeyword(k.id);
                        bumpRevision();
                      }}
                      className="text-[#A3A39D] hover:text-[#B83B28]"
                    >
                      删除
                    </button>
                  </div>
                </div>

                {isAddingHere && (
                  <form onSubmit={e => void handleBindEntry(e, k.id)} className="mt-3 p-4 bg-[#F5F5F4] rounded-[5px] space-y-3">
                    {allCards.length === 0 ? (
                      <div className="text-[14px] text-[#A3A39D]">请先在抽屉中创建卡片</div>
                    ) : (
                      <>
                        <input
                          value={cardSearch}
                          onChange={e => setCardSearch(e.target.value)}
                          placeholder="搜索目标卡片编号或标题…"
                          className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] bg-transparent text-[14px] focus:outline-none"
                        />
                        {filteredCards.length === 0 ? (
                          <div className="text-[13px] text-[#A3A39D] py-1">无匹配卡片</div>
                        ) : (
                          <select
                            value={effectiveSelectedId}
                            onChange={e => setSelectedCardId(e.target.value)}
                            className="w-full py-1.5 border-b border-[#D0D0CA] bg-transparent text-[14px] text-[#1F1F1D] focus:outline-none"
                          >
                            {filteredCards.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.zettel_id} · {c.title || "无标题"}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          value={entryNote}
                          onChange={e => setEntryNote(e.target.value)}
                          placeholder="入口说明（可选，如：总入口）"
                          className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] bg-transparent text-[14px] focus:outline-none"
                        />
                        <div className="flex justify-end pt-0.5">
                          <button
                            type="submit"
                            disabled={!effectiveSelectedId}
                            className="text-[14px] font-medium text-[#1F1F1D] disabled:text-[#A3A39D]"
                          >
                            绑定入口 →
                          </button>
                        </div>
                      </>
                    )}
                  </form>
                )}

                <div className="mt-2 space-y-1.5">
                  {list.map(ent => {
                    const card = cardsMap.get(ent.card_id);
                    if (!card) return null;
                    return (
                      <div key={ent.id} className="group flex items-baseline justify-between gap-3 py-2 hover:bg-[#F8F8F7] -mx-2.5 px-2.5 rounded-[4px]">
                        <button
                          type="button"
                          onClick={() => {
                            setIndexOpen(false);
                            goL3(card.id, card.category_id);
                          }}
                          className="flex-1 min-w-0 text-left flex items-baseline gap-3 text-[15px] text-[#5E5E59] hover:text-[#1F1F1D]"
                        >
                          <span className="mono text-[14px] text-[#B83B28] shrink-0">{card.zettel_id}</span>
                          <span className="truncate">{ent.note || card.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteKeywordEntry(ent.id);
                            bumpRevision();
                          }}
                          className="text-[15px] text-[#A3A39D] hover:text-[#B83B28] shrink-0 px-1"
                          title="移除此入口"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                  {list.length === 0 && !isAddingHere && (
                    <div className="text-[14px] text-[#A3A39D] py-1.5">点击右侧「+ 入口卡」绑定卡片</div>
                  )}
                </div>
              </div>
            );
          })}
          {keywords.length === 0 && (
            <div className="text-[14px] text-[#A3A39D] pt-4 leading-relaxed">
              暂无关键词。先在上方添加一个主题关键词，再点击「+ 入口卡」挂载对应的卡片编号。
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
