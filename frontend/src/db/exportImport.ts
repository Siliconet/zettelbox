import JSZip from "jszip";
import { db } from "./dexie";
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
    const ext = att.mime_type === "image/png" ? ".png" : att.mime_type === "image/jpeg" ? ".jpg" : att.mime_type === "image/gif" ? ".gif" : ".webp";
    extById.set(att.id, ext);
  }
  for (const b of blobs) {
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

export async function importDataFromZip(file: File, mode: "merge" | "replace" = "merge"): Promise<Record<string, number>> {
  const zip = await JSZip.loadAsync(file);
  const manifestRaw = await zip.file("manifest.json")?.async("string");
  const dataRaw = await zip.file("data.json")?.async("string");
  if (!manifestRaw || !dataRaw) throw new Error("备份包缺少 manifest.json 或 data.json");

  const data = JSON.parse(dataRaw);
  const imported: Record<string, number> = {};

  if (mode === "replace") {
    for (const t of TABLES) await (db.table(t) as any).clear();
    await db.attachment_blobs.clear();
  }

  for (const t of TABLES) {
    const rows = data[t] || [];
    if (rows.length) await (db.table(t) as any).bulkPut(rows);
    imported[t] = rows.length;
  }

  for (const [path, entry] of Object.entries(zip.files)) {
    if (path.startsWith("assets/") && !entry.dir) {
      const id = path.split("/")[1].replace(/\.[^.]+$/, "");
      const blob = await entry.async("blob");
      await db.attachment_blobs.put({ id, blob, uploaded: false });
    }
  }
  return imported;
}
