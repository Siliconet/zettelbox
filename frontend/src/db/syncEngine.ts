import { db, getMeta, setMeta } from "./dexie";
import { uploadPendingImages } from "./imageCache";
import { generateBranchId } from "../core/folgezettel";
import { newUuid, normalizeCategoryCode, updateCategory } from "./repositories";
import type { Card, Category, SyncStatus, SyncTable } from "../core/types";

let syncInFlight = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let statusHandler: ((status: SyncStatus, message?: string) => void) | null = null;

export function setSyncStatusHandler(fn: (status: SyncStatus, message?: string) => void) {
  statusHandler = fn;
}

function emitStatus(status: SyncStatus, message?: string) {
  if (statusHandler) statusHandler(status, message);
}

/**
 * If two different categories (different UUIDs) share the same normalized code
 * after pulling from server (e.g. offline created "01" vs cloud "01"),
 * keep the older/remote one and automatically renumber the newer local one
 * (plus its cards' zettel_id prefixes) so there is never a drawer code collision.
 */
async function resolveDuplicateCategoryCodes(): Promise<boolean> {
  const cats = await db.categories.filter(c => !c.deleted_at).toArray();
  // Sort by version desc (cloud-synced wins over unsynced), then created_at asc
  cats.sort((a, b) => {
    if (b.version !== a.version) return b.version - a.version;
    return a.created_at.localeCompare(b.created_at);
  });

  const seenCodes = new Set<string>();
  let fixedAny = false;
  for (const cat of cats) {
    const norm = normalizeCategoryCode(cat.code);
    if (seenCodes.has(norm)) {
      await updateCategory(cat.id, { code: cat.code }); // updateCategory auto-assigns next free code & updates card prefixes
      fixedAny = true;
    } else {
      seenCodes.add(norm);
    }
  }
  return fixedAny;
}

export async function syncNow(): Promise<void> {
  if (syncInFlight) return;
  if (!navigator.onLine) {
    emitStatus("offline", "离线模式");
    return;
  }

  const token = await getMeta("access_token", "");
  if (!token) {
    emitStatus("idle", "未配置密钥");
    return;
  }
  const serverUrl = (await getMeta("server_url", "")).replace(/\/$/, "");
  const clientId = (await getMeta("client_id")) || (() => {
    const cid = newUuid();
    void setMeta("client_id", cid);
    return cid;
  })();

  syncInFlight = true;
  emitStatus("syncing", "同步中");

  try {
    // 1. Pull remote incremental changes FIRST so we detect any category code collisions before pushing
    let sinceSeq = parseInt(await getMeta("last_server_seq", "0"), 10) || 0;
    let hasMore = true;
    while (hasMore) {
      const pullRes = await fetch(`${serverUrl}/api/sync/pull?since_seq=${sinceSeq}&limit=500`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!pullRes.ok) throw new Error(`Pull failed: ${pullRes.status}`);
      const pullData = await pullRes.json();

      for (const [table, rows] of Object.entries(pullData.changes || {})) {
        const list = rows as any[];
        if (list.length > 0) {
          // Do not overwrite records that currently have unsynced local edits (let push handle conflict cleanly)
          for (const rec of list) {
            const pendingKey = `${table}:${rec.id}`;
            const isPending = await db.pending_changes.get(pendingKey);
            if (!isPending) {
              await (db.table(table as SyncTable) as any).put(rec);
            }
          }
        }
      }
      sinceSeq = pullData.latest_seq ?? sinceSeq;
      hasMore = Boolean(pullData.has_more);
    }
    await setMeta("last_server_seq", String(sinceSeq));

    // 2. Resolve any duplicate category codes between offline-created drawers and cloud drawers
    await resolveDuplicateCategoryCodes();

    // 3. Push local pending changes
    const pending = await db.pending_changes.toArray();
    if (pending.length > 0) {
      const changesPayload = [];
      for (const p of pending) {
        const record = await (db.table(p.table) as any).get(p.id);
        if (!record) continue;
        changesPayload.push({
          table: p.table,
          id: p.id,
          base_version: p.base_version,
          data: record,
        });
      }

      if (changesPayload.length > 0) {
        const pushRes = await fetch(`${serverUrl}/api/sync/push`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ client_id: clientId, changes: changesPayload }),
        });

        if (!pushRes.ok) throw new Error(`Push failed: ${pushRes.status}`);
        const pushData = await pushRes.json();

        for (const acc of pushData.accepted || []) {
          await (db.table(acc.table) as any).update(acc.id, { version: acc.version });
          await db.pending_changes.delete(`${acc.table}:${acc.id}`);
        }

        for (const conf of pushData.conflicts || []) {
          if (conf.table === "cards") {
            const localCard = await db.cards.get(conf.id);
            if (localCard) {
              const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
              const { zettelId } = generateBranchId(localCard.zettel_id, allCards.map(c => c.zettel_id));
              const copy: Card = {
                ...localCard,
                id: newUuid(),
                parent_id: localCard.id,
                zettel_id: zettelId,
                title: `[同步冲突副本] ${localCard.title}`,
                version: 0,
                updated_at: new Date().toISOString(),
              };
              await db.cards.put(copy);
            }
          }
          await (db.table(conf.table) as any).put(conf.server_record);
          await db.pending_changes.delete(`${conf.table}:${conf.id}`);
        }

        if (pushData.server_seq && pushData.server_seq > sinceSeq) {
          await setMeta("last_server_seq", String(pushData.server_seq));
        }
      }
    }

    // 4. Upload pending images
    await uploadPendingImages(serverUrl, token);

    const nowText = new Date().toTimeString().slice(0, 5);
    await setMeta("last_synced_at", nowText);
    emitStatus("synced", nowText);
  } catch (err) {
    emitStatus("error", err instanceof Error ? err.message : "同步失败");
  } finally {
    syncInFlight = false;
  }
}

export async function scheduleAutoSync(): Promise<void> {
  const enabled = (await getMeta("auto_sync", "true")) === "true";
  if (!enabled) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void syncNow();
  }, 3000);
}
