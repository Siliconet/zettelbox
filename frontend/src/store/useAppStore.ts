import { create } from "zustand";
import type { SyncStatus } from "../core/types";

interface AppStore {
  view: "L1" | "L2" | "L3";
  activeCatId: string | null;
  activeCardId: string | null;
  searchOpen: boolean;
  indexOpen: boolean;
  settingsOpen: boolean;
  syncStatus: SyncStatus;
  syncMessage: string;
  revision: number;
  goL1: () => void;
  goL2: (catId: string) => void;
  goL3: (cardId: string, catId: string) => void;
  setSearchOpen: (v: boolean) => void;
  setIndexOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setSyncState: (s: SyncStatus, msg?: string) => void;
  bumpRevision: () => void;
}

export const useAppStore = create<AppStore>(set => ({
  view: "L1",
  activeCatId: null,
  activeCardId: null,
  searchOpen: false,
  indexOpen: false,
  settingsOpen: false,
  syncStatus: "idle",
  syncMessage: "已就绪",
  revision: 0,
  goL1: () => set({ view: "L1", activeCatId: null, activeCardId: null }),
  goL2: catId => set({ view: "L2", activeCatId: catId, activeCardId: null }),
  goL3: (cardId, catId) => set({ view: "L3", activeCardId: cardId, activeCatId: catId }),
  setSearchOpen: searchOpen => set({ searchOpen }),
  setIndexOpen: indexOpen => set({ indexOpen }),
  setSettingsOpen: settingsOpen => set({ settingsOpen }),
  setSyncState: (syncStatus, syncMessage = "") => set({ syncStatus, syncMessage }),
  bumpRevision: () => set(s => ({ revision: s.revision + 1 })),
}));
