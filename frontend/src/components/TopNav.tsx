import React from "react";
import { Info } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { syncNow } from "../db/syncEngine";

export const TopNav: React.FC = () => {
  const { goL1, setSearchOpen, setIndexOpen, setSettingsOpen, syncStatus, syncMessage } = useAppStore();

  const dotColor =
    syncStatus === "synced"
      ? "bg-[#2F6F4E]"
      : syncStatus === "syncing"
      ? "bg-[#A16207] animate-pulse"
      : syncStatus === "error"
      ? "bg-[#B83B28]"
      : "bg-[#A3A39D]";

  return (
    <header className="w-full px-6 sm:px-12 lg:px-16 pt-6 pb-4 flex items-center justify-between gap-4">
      <nav className="flex items-center gap-4 sm:gap-5 text-[13px]">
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
        <span className="hidden sm:inline">{syncStatus === "syncing" ? "同步中" : syncMessage || "已同步"}</span>
      </button>
    </header>
  );
};
