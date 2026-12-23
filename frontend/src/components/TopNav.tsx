import React, { useState } from "react";
import { Archive, Bookmark, Info, Search, Settings, Shuffle } from "lucide-react";
import { db } from "../db/dexie";
import { useAppStore } from "../store/useAppStore";
import { syncNow } from "../db/syncEngine";

export const TopNav: React.FC = () => {
  const {
    view,
    activeCardId,
    goL1,
    goL3,
    setSearchOpen,
    setIndexOpen,
    setSettingsOpen,
    syncStatus,
    syncMessage,
  } = useAppStore();
  const [navToast, setNavToast] = useState("");

  function showNavToast(msg: string) {
    setNavToast(msg);
    setTimeout(() => setNavToast(""), 2000);
  }

  async function handleRandomCard() {
    const cards = await db.cards.filter(c => !c.deleted_at).toArray();
    if (cards.length === 0) {
      showNavToast("暂无卡片可随机漫游");
      return;
    }
    const pool = cards.length > 1 && activeCardId ? cards.filter(c => c.id !== activeCardId) : cards;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setSearchOpen(false);
    setIndexOpen(false);
    setSettingsOpen(false);
    goL3(picked.id, picked.category_id);
  }

  const dotColor =
    syncStatus === "synced"
      ? "bg-[#2F6F4E]"
      : syncStatus === "syncing"
      ? "bg-[#A16207] animate-pulse"
      : syncStatus === "error"
      ? "bg-[#B83B28]"
      : "bg-[#A3A39D]";

  return (
    <>
      {/* Desktop Top Bar (>= md) */}
      <header className="hidden md:flex w-full px-12 lg:px-16 pt-7 pb-5 items-center justify-between gap-6">
        <nav className="flex items-center gap-6 text-[15px]">
          <button
            type="button"
            onClick={goL1}
            className="inline-flex items-center gap-2 text-[#A3A39D] hover:text-[#1F1F1D] transition-colors"
          >
            <Info className="w-4 h-4" strokeWidth={1.6} />
            <span>ZettelBox</span>
          </button>
          <span className="text-[#D0D0CA] select-none">|</span>
          <button type="button" onClick={goL1} className="text-[#1F1F1D] font-medium">
            抽屉
          </button>
          <button type="button" onClick={() => setIndexOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D] transition-colors">
            索引
          </button>
          <button type="button" onClick={() => void handleRandomCard()} className="text-[#A3A39D] hover:text-[#1F1F1D] transition-colors">
            随机
          </button>
          <button type="button" onClick={() => setSearchOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D] transition-colors">
            搜索
          </button>
          <button type="button" onClick={() => setSettingsOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D] transition-colors">
            设置
          </button>
        </nav>

        <button
          type="button"
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-2 text-[14px] text-[#A3A39D] hover:text-[#1F1F1D] transition-colors"
          title="点击立即手动同步"
        >
          <span className={`w-2 h-2 rounded-full ${dotColor}`} />
          <span>{syncStatus === "syncing" ? "同步中" : syncMessage || "已同步"}</span>
        </button>
      </header>

      {/* Mobile Slim Top Header (< md) */}
      <header className="flex md:hidden sticky top-0 z-20 h-[56px] bg-white/95 backdrop-blur-[2px] border-b border-[#EBEBE7] px-5 items-center justify-between">
        <button type="button" onClick={goL1} className="text-[17px] font-medium tracking-tight text-[#1F1F1D]">
          ZettelBox
        </button>
        <div className="flex items-center gap-4">
          {view === "L3" && (
            <button
              type="button"
              onClick={() => void handleRandomCard()}
              className="inline-flex items-center gap-1 text-[14px] text-[#5E5E59] active:text-[#1F1F1D] py-1"
              title="随机跳转到另一张卡片"
            >
              <Shuffle className="w-4 h-4" strokeWidth={1.6} />
              <span>随机</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void syncNow()}
            className="inline-flex items-center gap-2 text-[14px] text-[#5E5E59] py-1 px-2 -mr-2"
          >
            <span className={`w-2 h-2 rounded-full ${dotColor}`} />
            <span>{syncStatus === "syncing" ? "同步中" : syncMessage || "同步"}</span>
          </button>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (< md, hidden on L3 which has its own card action bar) */}
      {view !== "L3" && (
        <nav
          className="flex md:hidden fixed bottom-0 inset-x-0 z-30 h-[64px] bg-white border-t border-[#EBEBE7] px-2 items-center justify-around text-[12.5px]"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <button
            type="button"
            onClick={goL1}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#1F1F1D] font-medium"
          >
            <Archive className="w-[21px] h-[21px]" strokeWidth={1.6} />
            <span>抽屉</span>
          </button>
          <button
            type="button"
            onClick={() => setIndexOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Bookmark className="w-[21px] h-[21px]" strokeWidth={1.6} />
            <span>索引</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRandomCard()}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Shuffle className="w-[21px] h-[21px]" strokeWidth={1.6} />
            <span>随机</span>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Search className="w-[21px] h-[21px]" strokeWidth={1.6} />
            <span>搜索</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Settings className="w-[21px] h-[21px]" strokeWidth={1.6} />
            <span>设置</span>
          </button>
        </nav>
      )}

      {navToast && (
        <div className="fixed bottom-20 md:bottom-7 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-[4px] bg-[#1F1F1D] text-white text-[14px]">
          {navToast}
        </div>
      )}
    </>
  );
};
