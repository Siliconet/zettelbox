import JSZip from "jszip";
import { db } from "./dexie";
import { resolveAssetUrl } from "./imageCache";
import { queueChange, triggerMutationCallback } from "./repositories";
import type { SyncTable } from "../core/types";

const TABLES: SyncTable[] = [
  "categories",
  "cards",
  "card_anchors",
  "card_links",
  "keywords",
  "keyword_entries",
  "attachments",
];

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "untitled";
}

export async function exportAllDataToZip(): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const data: Record<string, any[]> = {};
  const counts: Record<string, number> = {};

  for (const t of TABLES) {
    const rows = await (db.table(t) as any).filter((r: any) => !r.deleted_at).toArray();
    data[t] = rows;
    counts[t] = rows.length;
  }

  // Best-effort fetch of any remote images not yet cached locally so the backup ZIP is complete
  const cachedIds = new Set((await db.attachment_blobs.toArray()).map(b => b.id));
  for (const att of data.attachments) {
    if (!cachedIds.has(att.id)) {
      try {
        await resolveAssetUrl(att.id);
      } catch {
        // Offline or unreachable; continue exporting available assets
      }
    }
  }

  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        schema_version: "1.0",
        exported_at: new Date().toISOString(),
        app: "ZettelBox",
        counts,
      },
      null,
      2
    )
  );
  zip.file("data.json", JSON.stringify(data, null, 2));

  // Add image assets
  const blobs = await db.attachment_blobs.toArray();
  const extById = new Map<string, string>();
  for (const att of data.attachments) {
    const ext =
      att.mime_type === "image/png"
        ? ".png"
        : att.mime_type === "image/jpeg"
        ? ".jpg"
        : att.mime_type === "image/gif"
        ? ".gif"
        : ".webp";
    extById.set(att.id, ext);
  }
  const activeAttIds = new Set(data.attachments.map((a: any) => a.id));
  for (const b of blobs) {
    if (!activeAttIds.has(b.id) && data.attachments.length > 0) continue;
    const ext = extById.get(b.id) || ".webp";
    zip.file(`assets/${b.id}${ext}`, b.blob);
  }

  // Add human-readable Markdown copies
  const catMap = new Map<string, any>(data.categories.map((c: any) => [c.id, c]));
  for (const card of data.cards) {
    const cat = catMap.get(card.category_id);
    const folder = safeName(cat ? `${cat.code}_${cat.name}` : "uncategorized");
    const file = `${safeName(card.zettel_id)}.md`;
    let body = card.content || "";
    for (const [id, ext] of extById.entries()) {
      body = body.replaceAll(`asset://${id}`, `../../assets/${id}${ext}`);
    }
    zip.file(`markdown/${folder}/${file}`, `# ${card.title || card.zettel_id}\n\n${body}\n`);
  }

  const blob = await zip.generateAsync({ type: "blob" });
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return { blob, filename: `zettelbox-backup-${stamp}.zip` };
}

export async function importDataFromZip(
  file: File,
  mode: "merge" | "replace" = "merge"
): Promise<Record<string, number>> {
  const zip = await JSZip.loadAsync(file);
  const manifestRaw = await zip.file("manifest.json")?.async("string");
  const dataRaw = await zip.file("data.json")?.async("string");
  if (!manifestRaw || !dataRaw) throw new Error("备份包缺少 manifest.json 或 data.json");

  const manifest = JSON.parse(manifestRaw);
  if (manifest.app !== "ZettelBox" || !manifest.schema_version) {
    throw new Error("无效的 ZettelBox 备份清单（manifest.json 校验失败）");
  }
  const data = JSON.parse(dataRaw);
  if (!data || typeof data !== "object") {
    throw new Error("备份包 data.json 格式无效");
  }

  const assetBlobs: Array<{ id: string; blob: Blob }> = [];
  for (const [path, entry] of Object.entries(zip.files)) {
    if (path.startsWith("assets/") && !entry.dir) {
      const id = path.split("/")[1].replace(/\.[^.]+$/, "");
      if (id) {
        const blob = await entry.async("blob");
        assetBlobs.push({ id, blob });
      }
    }
  }

  const imported: Record<string, number> = {};

  await db.transaction(
    "rw",
    [
      db.categories,
      db.cards,
      db.card_anchors,
      db.card_links,
      db.keywords,
      db.keyword_entries,
      db.attachments,
      db.attachment_blobs,
      db.pending_changes,
    ],
    async () => {
      if (mode === "replace") {
        for (const t of TABLES) await (db.table(t) as any).clear();
        await db.attachment_blobs.clear();
        await db.pending_changes.clear();
      }

      for (const t of TABLES) {
        const rows = Array.isArray(data[t]) ? data[t] : [];
        let appliedCount = 0;

        for (const row of rows) {
          if (!row || typeof row.id !== "string") continue;
          const existing = await (db.table(t) as any).get(row.id);

          if (!existing) {
            // New record from backup: insert with version 0 and queue for sync
            await (db.table(t) as any).put({ ...row, version: 0 });
            await queueChange(t, row.id, 0, false);
            appliedCount++;
          } else if (mode === "replace") {
            await (db.table(t) as any).put({ ...row, version: existing.version });
            await queueChange(t, row.id, existing.version, false);
            appliedCount++;
          } else {
            // Safe merge: never let an older backup overwrite a newer local record
            const incomingTime = String(row.updated_at || "");
            const existingTime = String(existing.updated_at || "");
            if (incomingTime > existingTime) {
              await (db.table(t) as any).put({ ...row, version: existing.version });
              await queueChange(t, row.id, existing.version, false);
              appliedCount++;
            }
          }
        }
        imported[t] = appliedCount;
      }

      for (const item of assetBlobs) {
        const existingBlob = await db.attachment_blobs.get(item.id);
        if (!existingBlob || mode === "replace") {
          await db.attachment_blobs.put({ id: item.id, blob: item.blob, uploaded: false });
        }
      }
    }
  );

  triggerMutationCallback();
  return imported;
}
