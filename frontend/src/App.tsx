import React, { useEffect } from "react";
import { TopNav } from "./components/TopNav";
import { L1Drawers } from "./components/L1Drawers";
import { L2CardList } from "./components/L2CardList";
import { L3CardWorkspace } from "./components/L3CardWorkspace";
import { SettingsModal } from "./components/SettingsModal";
import { useAppStore } from "./store/useAppStore";
import { registerMutationListener, seedStarterDataIfEmpty } from "./db/repositories";
import { scheduleAutoSync, setSyncStatusHandler, syncNow } from "./db/syncEngine";
import { bindMobileLifecycle } from "./utils/platform";

export function App() {
  const { view, activeCatId, goL1, goL2, setSyncState, bumpRevision } = useAppStore();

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

    const unbind = bindMobileLifecycle(
      () => {
        const st = useAppStore.getState();
        if (st.view === "L3" && st.activeCatId) {
          goL2(st.activeCatId);
          return true;
        }
        if (st.view === "L2") {
          goL1();
          return true;
        }
        return false;
      },
      () => void syncNow()
    );

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void syncNow();
    }, 60000);

    return () => {
      unbind();
      clearInterval(poll);
    };
  }, [bumpRevision, goL1, goL2, setSyncState]);

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1F1F1D]">
      <TopNav />
      <main className="flex-1 flex flex-col">
        {view === "L1" && <L1Drawers />}
        {view === "L2" && activeCatId && <L2CardList />}
        {view === "L3" && <L3CardWorkspace />}
      </main>
      <SettingsModal />
    </div>
  );
}

export default App;
