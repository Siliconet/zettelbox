import React, { useEffect } from "react";
import { TopNav } from "./components/TopNav";
import { L1Drawers } from "./components/L1Drawers";
import { L2CardList } from "./components/L2CardList";
import { L3CardWorkspace } from "./components/L3CardWorkspace";
import { SearchModal } from "./components/SearchModal";
import { IndexDrawer } from "./components/IndexDrawer";
import { SettingsModal } from "./components/SettingsModal";
import { useAppStore } from "./store/useAppStore";
import { registerMutationListener, seedStarterDataIfEmpty } from "./db/repositories";
import { scheduleAutoSync, setSyncStatusHandler, syncNow } from "./db/syncEngine";
import { bindMobileLifecycle } from "./utils/platform";

export function App() {
  const { view, activeCatId, goL1, goL2, setSearchOpen, setIndexOpen, setSettingsOpen, setSyncState, bumpRevision } = useAppStore();

  useEffect(() => {
    setSyncStatusHandler((status, msg) => {
      setSyncState(status, msg);
      if (status === "synced") bumpRevision();
    });
    registerMutationListener(() => void scheduleAutoSync());

    void seedStarterDataIfEmpty().then(() => {
      bumpRevision();
      setTimeout(() => void syncNow(), 600);
    });

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setIndexOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);

    const unbind = bindMobileLifecycle(
      () => {
        const st = useAppStore.getState();
        if (st.searchOpen) { setSearchOpen(false); return true; }
        if (st.indexOpen) { setIndexOpen(false); return true; }
        if (st.settingsOpen) { setSettingsOpen(false); return true; }
        if (st.view === "L3" && st.activeCatId) { goL2(st.activeCatId); return true; }
        if (st.view === "L2") { goL1(); return true; }
        return false;
      },
      () => void syncNow()
    );

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void syncNow();
    }, 60000);

    return () => {
      window.removeEventListener("keydown", onKey);
      unbind();
      clearInterval(poll);
    };
  }, [bumpRevision, goL1, goL2, setIndexOpen, setSearchOpen, setSettingsOpen, setSyncState]);

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1F1F1D]">
      <TopNav />
      <main className="flex-1 flex flex-col">
        {view === "L1" && <L1Drawers />}
        {view === "L2" && activeCatId && <L2CardList />}
        {view === "L3" && <L3CardWorkspace />}
      </main>
      <SearchModal />
      <IndexDrawer />
      <SettingsModal />
    </div>
  );
}

export default App;
