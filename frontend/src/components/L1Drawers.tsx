import React, { useEffect, useState } from "react";
import { db } from "../db/dexie";
import { createCategory, deleteCategory, updateCategory } from "../db/repositories";
import { useAppStore } from "../store/useAppStore";
import type { Category } from "../core/types";
import { BottomHorizon, DrawerLineIllustration } from "./LineArt";

export const L1Drawers: React.FC = () => {
  const { goL2, revision, bumpRevision, syncMessage } = useAppStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [totalCards, setTotalCards] = useState(0);

  // Create form state
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

  // Edit & delete state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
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

  function startEdit(cat: Category) {
    setConfirmDeleteId(null);
    setEditingId(cat.id);
    setEditCode(cat.code);
    setEditName(cat.name);
    setEditDesc(cat.description);
  }

  async function handleSaveEdit(e: React.FormEvent, catId: string) {
    e.preventDefault();
    if (!editCode.trim() || !editName.trim()) return;
    await updateCategory(catId, { code: editCode, name: editName, description: editDesc });
    setEditingId(null);
    bumpRevision();
  }

  const drawerRows = (
    <div>
      {adding && (
        <form onSubmit={handleCreate} className="py-5 border-b border-[#EBEBE7] space-y-3.5">
          <div className="grid grid-cols-4 gap-3.5">
            <input
              value={code}
              onChange={e => setCode(e.target.value)}
              placeholder="编号"
              required
              className="col-span-1 pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] mono text-[15px] focus:outline-none bg-transparent"
            />
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="分类名称"
              required
              className="col-span-3 pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[16px] focus:outline-none bg-transparent"
            />
          </div>
          <div className="flex items-center gap-3.5">
            <input
              value={desc}
              onChange={e => setDesc(e.target.value)}
              placeholder="一句话说明（可选）"
              className="flex-1 pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] text-[15px] focus:outline-none bg-transparent"
            />
            <button type="submit" className="text-[15px] font-medium text-[#1F1F1D] shrink-0">
              确认 →
            </button>
          </div>
        </form>
      )}

      {categories.length === 0 && !adding && (
        <div className="py-12 text-[15px] text-[#A3A39D] leading-relaxed">
          暂无抽屉。点击上方「+ 新建抽屉」开始记录，或前往「设置」填入访问密钥同步云端数据。
        </div>
      )}
      {categories.map(cat =>
        editingId === cat.id ? (
          <form
            key={cat.id}
            onSubmit={e => void handleSaveEdit(e, cat.id)}
            className="py-5 border-b border-[#1F1F1D] bg-[#F8F8F7] -mx-3.5 px-3.5 rounded-[4px] space-y-3.5"
          >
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
                placeholder="抽屉标题"
                className="col-span-3 pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] text-[16px] font-medium bg-transparent focus:outline-none"
              />
            </div>
            <input
              value={editDesc}
              onChange={e => setEditDesc(e.target.value)}
              placeholder="抽屉描述（可选）"
              className="w-full pb-1.5 border-b border-[#D0D0CA] focus:border-[#1F1F1D] text-[15px] text-[#5E5E59] bg-transparent focus:outline-none"
            />
            <div className="flex items-center justify-end gap-5 pt-1 text-[14px]">
              <button type="button" onClick={() => setEditingId(null)} className="text-[#A3A39D] hover:text-[#1F1F1D]">
                取消
              </button>
              <button type="submit" className="text-[#1F1F1D] font-medium">
                保存修改 →
              </button>
            </div>
          </form>
        ) : (
          <div
            key={cat.id}
            onClick={() => goL2(cat.id)}
            className="group py-4 md:py-4 border-b border-[#EBEBE7] hover:bg-[#F8F8F7] active:bg-[#F5F5F4] -mx-3.5 px-3.5 rounded-[4px] transition-colors cursor-pointer flex items-baseline gap-4 sm:gap-6"
          >
            <span className="mono text-[15px] text-[#A3A39D] w-9 shrink-0">{cat.code}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-3">
                <h2 className="text-[17px] font-medium text-[#1F1F1D] tracking-tight truncate">{cat.name}</h2>
                <span className="mono text-[13px] text-[#A3A39D] shrink-0">{counts[cat.id] || 0}</span>
              </div>
              {cat.description && <p className="mt-1 text-[15px] text-[#5E5E59] line-clamp-2 md:truncate">{cat.description}</p>}
            </div>

            <div className="flex items-center gap-4 shrink-0 self-center" onClick={e => e.stopPropagation()}>
              {confirmDeleteId === cat.id ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteCategory(cat.id);
                      setConfirmDeleteId(null);
                      bumpRevision();
                    }}
                    className="text-[14px] text-[#B83B28] font-medium"
                  >
                    确认删
                  </button>
                  <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-[14px] text-[#A3A39D]">
                    取消
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(cat)}
                    className="text-[14px] text-[#A3A39D] hover:text-[#1F1F1D] opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(cat.id)}
                    className="text-[14px] text-[#A3A39D] hover:text-[#B83B28] opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                  >
                    删除
                  </button>
                  <span className="hidden md:inline text-[17px] text-[#D0D0CA] group-hover:text-[#1F1F1D] group-hover:translate-x-1 transition-all">
                    →
                  </span>
                </>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );

  const openAddForm = () => {
    const nextNum = Math.max(0, ...categories.map(c => parseInt(c.code, 10) || 0)) + 1;
    setCode(String(nextNum).padStart(2, "0"));
    setAdding(v => !v);
  };

  return (
    <div className="flex-1 flex flex-col justify-between pb-24 md:pb-0">
      {/* Mobile-First Streamlined L1 (< md) */}
      <div className="md:hidden px-5 pt-6">
        <div className="flex items-baseline justify-between mb-1.5">
          <h1 className="text-[26px] font-light tracking-tight text-[#1F1F1D]">卡片抽屉</h1>
          <button type="button" onClick={openAddForm} className="text-[15px] font-medium text-[#1F1F1D]">
            {adding ? "取消" : "+ 新建"}
          </button>
        </div>
        <div className="mono text-[13px] text-[#A3A39D] mb-6">
          {categories.length} 个抽屉 · {totalCards} 张卡片 · {syncMessage || "离线就绪"}
        </div>

        <div className="border-t border-[#1F1F1D]">{drawerRows}</div>

        {/* Quiet compact monochrome illustration footer on mobile */}
        <div className="mt-10 flex flex-col items-center gap-3 opacity-85">
          <div className="w-[230px]">
            <DrawerLineIllustration />
          </div>
          <a
            href="https://niklas-luhmann-archiv.de/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[13px] text-[#A3A39D] border-b border-[#D0D0CA] pb-[1px]"
          >
            与卢曼的卡片盒对话 ↗
          </a>
        </div>
      </div>

      {/* Desktop Balanced 5:7 L1 (>= md) */}
      <div className="hidden md:block w-full max-w-[1060px] mx-auto px-12 pt-14 pb-8">
        <div className="grid grid-cols-12 gap-14 items-start">
          <div className="col-span-5 flex flex-col justify-between">
            <div>
              <div className="text-[13px] mono text-[#A3A39D] mb-2">zettelkasten / local-first</div>
              <h1 className="text-[32px] font-light tracking-tight leading-[1.25] text-[#1F1F1D]">卡片抽屉</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#5E5E59] max-w-[310px]">
                点击右侧编号进入抽屉，逐层钻取分支，或在任意卡片间跨抽屉引用。
              </p>
            </div>
            <DrawerLineIllustration />
          </div>

          <div className="col-span-7">
            <div className="flex items-start gap-3 text-[19px] leading-[1.6] text-[#A3A39D] font-light mb-5">
              <span className="text-[30px] leading-[0.8] text-[#D0D0CA] font-serif select-none mt-1">“</span>
              <p>
                让零散想法编上号、长出分支，
                <br />
                像
                <a
                  href="https://niklas-luhmann-archiv.de/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#1F1F1D] border-b border-[#D0D0CA] hover:border-[#1F1F1D] pb-[1px] transition-colors"
                >
                  与卢曼的卡片盒对话
                </a>
                一样自由漫游。
              </p>
            </div>

            <div className="bg-[#F5F5F4] rounded-[6px] px-6 py-4 mono text-[14px] leading-[1.9] text-[#5E5E59] mb-9">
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
              <div className="flex items-center justify-between pb-2.5 mb-1 border-b border-[#1F1F1D]">
                <span className="text-[14px] font-medium text-[#1F1F1D]">全部抽屉</span>
                <button type="button" onClick={openAddForm} className="text-[14px] text-[#A3A39D] hover:text-[#1F1F1D]">
                  {adding ? "取消" : "+ 新建抽屉"}
                </button>
              </div>
              {drawerRows}
            </div>
          </div>
        </div>
      </div>

      <div className="hidden md:block">
        <BottomHorizon />
      </div>
    </div>
  );
};
