import { db, getMeta, setMeta } from "./dexie";
import { uploadPendingImages } from "./imageCache";
import { generateBranchId, generateRootId, generateSiblingId } from "../core/folgezettel";
import { newUuid, normalizeCategoryCode, queueChange, updateCategory } from "./repositories";
import type { Card, SyncStatus, SyncTable } from "../core/types";

let syncInFlight = false;
let pendingResync = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let statusHandler: ((status: SyncStatus, message?: string) => void) | null = null;

export function setSyncStatusHandler(fn: (status: SyncStatus, message?: string) => void) {
  statusHandler = fn;
}

function emitStatus(status: SyncStatus, message?: string) {
  if (statusHandler) statusHandler(status, message);
}

/**
 * Resolve duplicate category codes between offline-created drawers and cloud drawers.
 * Cloud-synced (higher version) / older drawer wins; newer local drawer is renumbered.
 */
async function resolveDuplicateCategoryCodes(): Promise<boolean> {
  const cats = await db.categories.filter(c => !c.deleted_at).toArray();
  cats.sort((a, b) => {
    if (b.version !== a.version) return b.version - a.version;
    const t = a.created_at.localeCompare(b.created_at);
    return t !== 0 ? t : a.id.localeCompare(b.id);
  });

  const seenCodes = new Set<string>();
  let fixedAny = false;
  for (const cat of cats) {
    const norm = normalizeCategoryCode(cat.code);
    if (seenCodes.has(norm)) {
      await updateCategory(cat.id, { code: cat.code }, false);
      fixedAny = true;
    } else {
      seenCodes.add(norm);
    }
  }
  return fixedAny;
}

/**
 * Resolve duplicate card zettel_ids created offline on multiple devices.
 * Deterministically keeps the cloud-synced / older card's zettel_id and
 * renumbers the colliding card (and its descendants' prefixes) and queues for sync.
 */
async function resolveDuplicateCardZettelIds(): Promise<boolean> {
  const cards = await db.cards.filter(c => !c.deleted_at).toArray();
  const byZettel = new Map<string, Card[]>();
  for (const c of cards) {
    const list = byZettel.get(c.zettel_id) || [];
    list.push(c);
    byZettel.set(c.zettel_id, list);
  }

  let fixedAny = false;
  const usedIds = new Set(cards.map(c => c.zettel_id));
  const catsMap = new Map((await db.categories.toArray()).map(c => [c.id, c]));

  for (const [zettelId, group] of byZettel.entries()) {
    if (group.length <= 1) continue;
    group.sort((a, b) => {
      if (b.version !== a.version) return b.version - a.version;
      const t = a.created_at.localeCompare(b.created_at);
      return t !== 0 ? t : a.id.localeCompare(b.id);
    });

    // Keep group[0], renumber the rest
    for (let i = 1; i < group.length; i++) {
      const loser = group[i];
      const cat = catsMap.get(loser.category_id);
      const nextId =
        !loser.parent_id && cat
          ? generateRootId(cat.code, Array.from(usedIds))
          : generateSiblingId(zettelId, Array.from(usedIds));
      usedIds.add(nextId);

      const ts = new Date().toISOString();
      await db.transaction("rw", [db.cards, db.pending_changes], async () => {
        const fresh = await db.cards.get(loser.id);
        if (!fresh || fresh.deleted_at) return;
        await db.cards.put({ ...fresh, zettel_id: nextId, updated_at: ts });
        await queueChange("cards", fresh.id, fresh.version, false);
      });
      fixedAny = true;
    }
  }
  return fixedAny;
}

/**
 * Heal orphaned cards when one device deletes a parent/category while another
 * device creates a new child card offline:
 * - If an active card's category was deleted, revive the category so the new note isn't hidden.
 * - If an active card's parent was deleted, promote the card to a root card in its drawer.
 */
async function healOrphanedCards(): Promise<boolean> {
  const activeCards = await db.cards.filter(c => !c.deleted_at).toArray();
  const allCats = new Map((await db.categories.toArray()).map(c => [c.id, c]));
  const allCards = new Map((await db.cards.toArray()).map(c => [c.id, c]));
  const ts = new Date().toISOString();
  let fixedAny = false;

  for (const card of activeCards) {
    const cat = allCats.get(card.category_id);
    if (cat && cat.deleted_at) {
      await db.transaction("rw", [db.categories, db.pending_changes], async () => {
        const freshCat = await db.categories.get(cat.id);
        if (freshCat && freshCat.deleted_at) {
          await db.categories.put({ ...freshCat, deleted_at: null, updated_at: ts });
          await queueChange("categories", freshCat.id, freshCat.version, false);
        }
      });
      cat.deleted_at = null;
      fixedAny = true;
    }

    if (card.parent_id) {
      const parent = allCards.get(card.parent_id);
      if (!parent || parent.deleted_at) {
        await db.transaction("rw", [db.cards, db.pending_changes], async () => {
          const freshCard = await db.cards.get(card.id);
          if (freshCard && !freshCard.deleted_at && freshCard.parent_id) {
            await db.cards.put({ ...freshCard, parent_id: null, updated_at: ts });
            await queueChange("cards", freshCard.id, freshCard.version, false);
          }
        });
        fixedAny = true;
      }
    }
  }
  return fixedAny;
}

async function runSyncCore(): Promise<void> {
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

  emitStatus("syncing", "同步中");
  let needsFollowUpSync = false;

  try {
    // 1. Pull remote incremental changes FIRST; cursor ONLY advances from Pull!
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
      await setMeta("last_server_seq", String(sinceSeq));
    }

    // 2. Resolve collisions & orphans before pushing
    await resolveDuplicateCategoryCodes();
    await resolveDuplicateCardZettelIds();
    await healOrphanedCards();

    // 3. Push local pending changes with snapshot revision check (prevents in-flight edit loss)
    const pending = await db.pending_changes.toArray();
    if (pending.length > 0) {
      const sentRevByKey = new Map<string, number>();
      const changesPayload = [];
      for (const p of pending) {
        const record = await (db.table(p.table) as any).get(p.id);
        if (!record) continue;
        sentRevByKey.set(p.key, p.change_rev ?? 0);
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

        // Handle accepted items safely: only delete pending_changes if change_rev hasn't advanced
        for (const acc of pushData.accepted || []) {
          const key = `${acc.table}:${acc.id}`;
          const sentRev = sentRevByKey.get(key) ?? 0;
          await db.transaction("rw", [db.table(acc.table as SyncTable), db.pending_changes], async () => {
            const latestPending = await db.pending_changes.get(key);
            await (db.table(acc.table as SyncTable) as any).update(acc.id, { version: acc.version });
            if (!latestPending || (latestPending.change_rev ?? 0) === sentRev) {
              await db.pending_changes.delete(key);
            } else {
              // User edited this record while push was in flight: preserve pending item with updated base_version
              await db.pending_changes.update(key, { base_version: acc.version });
              needsFollowUpSync = true;
            }
          });
        }

        // Handle conflicts: create a QUEUED conflict copy for cards so it syncs to all devices
        for (const conf of pushData.conflicts || []) {
          const key = `${conf.table}:${conf.id}`;
          const sentRev = sentRevByKey.get(key) ?? 0;
          await db.transaction("rw", [db.table(conf.table as SyncTable), db.cards, db.pending_changes], async () => {
            if (conf.table === "cards") {
              const localCard = await db.cards.get(conf.id);
              if (localCard) {
                const allCards = await db.cards.filter(c => !c.deleted_at).toArray();
                const { zettelId } = generateBranchId(localCard.zettel_id, allCards.map(c => c.zettel_id));
                const ts = new Date().toISOString();
                const copy: Card = {
                  ...localCard,
                  id: newUuid(),
                  parent_id: localCard.id,
                  zettel_id: zettelId,
                  title: `[同步冲突副本] ${localCard.title}`,
                  version: 0,
                  created_at: ts,
                  updated_at: ts,
                  deleted_at: null,
                };
                await db.cards.put(copy);
                await queueChange("cards", copy.id, 0, false);
                needsFollowUpSync = true;
              }
            }
            await (db.table(conf.table as SyncTable) as any).put(conf.server_record);
            const latestPending = await db.pending_changes.get(key);
            if (!latestPending || (latestPending.change_rev ?? 0) === sentRev) {
              await db.pending_changes.delete(key);
            } else {
              await db.pending_changes.delete(key);
            }
          });
        }
        // IMPORTANT: Do NOT advance last_server_seq to pushData.server_seq here,
        // because another device may have written an interleaved sequence number
        // between our Pull and Push. Cursor advances strictly via Pull.
      }
    }

    // 4. Upload pending images
    await uploadPendingImages(serverUrl, token);

    const nowText = new Date().toTimeString().slice(0, 5);
    await setMeta("last_synced_at", nowText);
    emitStatus("synced", nowText);
  } catch (err) {
    emitStatus("error", err instanceof Error ? err.message : "同步失败");
  }

  if (needsFollowUpSync) {
    pendingResync = true;
  }
}

export async function syncNow(): Promise<void> {
  if (syncInFlight) {
    pendingResync = true;
    return;
  }
  syncInFlight = true;
  try {
    const locks = typeof navigator !== "undefined" ? (navigator as any).locks : undefined;
    if (locks?.request) {
      await locks.request("zettelbox-sync", { ifAvailable: true }, async (lock: unknown) => {
        if (!lock) {
          // Another tab is currently syncing; skip overlapping run
          return;
        }
        await runSyncCore();
      });
    } else {
      await runSyncCore();
    }
  } finally {
    syncInFlight = false;
    if (pendingResync) {
      pendingResync = false;
      setTimeout(() => void syncNow(), 300);
    }
  }
}

export async function syncIfAutoEnabled(): Promise<void> {
  const enabled = (await getMeta("auto_sync", "true")) === "true";
  if (!enabled) return;
  await syncNow();
}

export async function scheduleAutoSync(): Promise<void> {
  const enabled = (await getMeta("auto_sync", "true")) === "true";
  if (!enabled) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void syncNow();
  }, 3000);
}
