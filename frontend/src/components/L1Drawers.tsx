import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { createCategory, deleteCategory } from "../db/repositories";
import { useAppStore } from "../store/useAppStore";
import type { Category } from "../core/types";
import { BottomHorizon, DrawerLineIllustration } from "./LineArt";

export const L1Drawers: React.FC = () => {
  const { goL2, revision, bumpRevision, syncMessage } = useAppStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [totalCards, setTotalCards] = useState(0);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const cats = await db.categories.filter(c => !c.deleted_at).sortBy("sort_order");
      const cards = await db.cards.filter(c => !c.deleted_at).toArray();
      const map: Record<string, number> = {};
      for (const c of cards) map[c.category_id] = (map[c.category_id] || 0) + 1;
      setCategories(cats);
      setCounts(map);
      setTotalCards(cards.length);
    })();
  }, [revision]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    await createCategory(code, name, desc);
    setAdding(false);
    setCode("");
    setName("");
    setDesc("");
    bumpRevision();
  }

  return (
    <div className="flex-1 flex flex-col justify-between">
      <div className="w-full max-w-[980px] mx-auto px-6 sm:px-12 pt-8 sm:pt-12 pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-5 flex flex-col justify-between">
            <div>
              <div className="text-[11px] mono text-[#A3A39D] mb-1.5">zettelkasten / local-first</div>
              <h1 className="text-[28px] font-light tracking-tight leading-[1.25] text-[#1F1F1D]">卡片抽屉</h1>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[#5E5E59] max-w-[280px]">
                点击右侧编号进入抽屉，逐层钻取分支，或在任意卡片间跨抽屉引用。
              </p>
            </div>
            <DrawerLineIllustration />
          </div>

          <div className="lg:col-span-7">
            <div className="flex items-start gap-2.5 text-[16px] sm:text-[17px] leading-[1.55] text-[#A3A39D] font-light mb-4">
              <span className="text-[26px] leading-[0.8] text-[#D0D0CA] font-serif select-none mt-1">“</span>
              <p>
                让零散想法编上号、长出分支，
                <br className="hidden sm:inline" />
                像<strong className="font-medium text-[#1F1F1D] border-b border-[#D0D0CA] pb-[1px]">与卢曼的卡片盒对话</strong>一样自由漫游。
              </p>
            </div>

            <div className="bg-[#F5F5F4] rounded-[5px] px-5 py-3.5 mono text-[12px] leading-[1.85] text-[#5E5E59] mb-8">
              <div className="flex gap-4">
                <span className="text-[#D0D0CA] select-none">1</span>
                <span>[zettel]- Ready ({categories.length} 个抽屉 · {totalCards} 张卡片)</span>
              </div>
              <div className="flex gap-4">
                <span className="text-[#D0D0CA] select-none">2</span>
                <span>[sync]  - {syncMessage || "本地优先离线就绪"}</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between pb-2 mb-1 border-b border-[#1F1F1D]">
                <span className="text-[12px] font-medium text-[#1F1F1D]">全部抽屉</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextNum = Math.max(0, ...categories.map(c => parseInt(c.code, 10) || 0)) + 1;
                    setCode(String(nextNum).padStart(2, "0"));
                    setAdding(v => !v);
                  }}
                  className="text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
                >
                  {adding ? "取消" : "+ 新建抽屉"}
                </button>
              </div>

              {adding && (
                <form onSubmit={handleCreate} className="py-4 border-b border-[#EBEBE7] space-y-3">
                  <div className="grid grid-cols-4 gap-3">
                    <input
                      value={code}
                      onChange={e => setCode(e.target.value)}
                      placeholder="编号"
                      required
                      className="col-span-1 pb-1 border-b border-[#EBEBE7] focus:border-[#1F1F1D] mono text-[13px] focus:outline-none"
                    />
                    <input
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="分类名称"
                      required
                      className="col-span-3 pb-1 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[13px] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      value={desc}
                      onChange={e => setDesc(e.target.value)}
                      placeholder="一句话说明（可选）"
                      className="flex-1 pb-1 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[13px] focus:outline-none"
                    />
                    <button type="submit" className="text-[12px] font-medium text-[#1F1F1D]">
                      确认 →
                    </button>
                  </div>
                </form>
              )}

              <div>
                {categories.map(cat => (
                  <div
                    key={cat.id}
                    onClick={() => goL2(cat.id)}
                    className="group py-3 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] -mx-3 px-3 rounded-[4px] transition-colors cursor-pointer flex items-baseline gap-4 sm:gap-5"
                  >
                    <span className="mono text-[13px] text-[#A3A39D] w-7 shrink-0">{cat.code}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2.5">
                        <h2 className="text-[15px] font-medium text-[#1F1F1D] tracking-tight">{cat.name}</h2>
                        <span className="mono text-[11px] text-[#A3A39D]">{counts[cat.id] || 0}</span>
                      </div>
                      {cat.description && <p className="mt-0.5 text-[13px] text-[#5E5E59] truncate">{cat.description}</p>}
                    </div>
                    <div
                      className="flex items-center gap-3 shrink-0 self-center"
                      onClick={e => e.stopPropagation()}
                    >
                      {confirmDeleteId === cat.id ? (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteCategory(cat.id);
                              setConfirmDeleteId(null);
                              bumpRevision();
                            }}
                            className="text-[12px] text-[#B83B28] font-medium hover:opacity-75"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[12px] text-[#A3A39D] hover:text-[#1F1F1D]"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cat.id)}
                            className="text-[12px] text-[#A3A39D] hover:text-[#B83B28] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                          >
                            删除
                          </button>
                          <span className="text-[15px] text-[#D0D0CA] group-hover:text-[#1F1F1D] group-hover:translate-x-1 transition-all">
                            →
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <BottomHorizon />
    </div>
  );
};
