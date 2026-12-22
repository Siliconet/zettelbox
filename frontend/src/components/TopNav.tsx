import React from "react";
import { Archive, Bookmark, Info, Search, Settings } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { syncNow } from "../db/syncEngine";

export const TopNav: React.FC = () => {
  const { view, goL1, setSearchOpen, setIndexOpen, setSettingsOpen, syncStatus, syncMessage } = useAppStore();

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
      <header className="hidden md:flex w-full px-12 lg:px-16 pt-6 pb-4 items-center justify-between gap-4">
        <nav className="flex items-center gap-5 text-[13px]">
          <button
            type="button"
            onClick={goL1}
            className="inline-flex items-center gap-1.5 text-[#A3A39D] hover:text-[#1F1F1D] transition-colors"
          >
            <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>ZettelBox</span>
          </button>
          <span className="text-[#D0D0CA] select-none">|</span>
          <button type="button" onClick={goL1} className="text-[#1F1F1D] font-medium">
            抽屉
          </button>
          <button type="button" onClick={() => setIndexOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D]">
            索引
          </button>
          <button type="button" onClick={() => setSearchOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D]">
            搜索
          </button>
          <button type="button" onClick={() => setSettingsOpen(true)} className="text-[#A3A39D] hover:text-[#1F1F1D]">
            设置
          </button>
        </nav>

        <button
          type="button"
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#A3A39D] hover:text-[#1F1F1D] transition-colors"
          title="点击立即手动同步"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
          <span>{syncStatus === "syncing" ? "同步中" : syncMessage || "已同步"}</span>
        </button>
      </header>

      {/* Mobile Slim Top Header (< md) */}
      <header className="flex md:hidden sticky top-0 z-20 h-[48px] bg-white/95 backdrop-blur-[2px] border-b border-[#EBEBE7] px-5 items-center justify-between">
        <button type="button" onClick={goL1} className="text-[14px] font-medium tracking-tight text-[#1F1F1D]">
          ZettelBox
        </button>
        <button
          type="button"
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#5E5E59] py-1 px-2 -mr-2"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
          <span>{syncStatus === "syncing" ? "同步中" : syncMessage || "同步"}</span>
        </button>
      </header>

      {/* Mobile Bottom Navigation Bar (< md, hidden on L3 which has its own card action bar) */}
      {view !== "L3" && (
        <nav
          className="flex md:hidden fixed bottom-0 inset-x-0 z-30 h-[56px] bg-white border-t border-[#EBEBE7] px-2 items-center justify-around text-[11px]"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <button
            type="button"
            onClick={goL1}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1 text-[#1F1F1D] font-medium"
          >
            <Archive className="w-[18px] h-[18px]" strokeWidth={1.5} />
            <span>抽屉</span>
          </button>
          <button
            type="button"
            onClick={() => setIndexOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Bookmark className="w-[18px] h-[18px]" strokeWidth={1.5} />
            <span>索引</span>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Search className="w-[18px] h-[18px]" strokeWidth={1.5} />
            <span>搜索</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex flex-col items-center justify-center gap-1 flex-1 py-1 text-[#A3A39D] active:text-[#1F1F1D]"
          >
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.5} />
            <span>设置</span>
          </button>
        </nav>
      )}
    </>
  );
};
