import { db, getMeta } from "./dexie";
import { newUuid, triggerMutationCallback } from "./repositories";

const objectUrlCache = new Map<string, string>();

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

async function compressImageIfNeeded(file: File): Promise<{ blob: Blob; width: number; height: number; mime: string }> {
  if (file.type === "image/gif" || typeof createImageBitmap === "undefined") {
    return { blob: file, width: 0, height: 0, mime: file.type || "image/png" };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxWidth = 1920;
    let w = bitmap.width;
    let h = bitmap.height;
    if (w > maxWidth) {
      h = Math.round((h * maxWidth) / w);
      w = maxWidth;
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, width: w, height: h, mime: file.type || "image/png" };
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob(b => resolve(b || file), "image/webp", 0.85)
    );
    return { blob, width: w, height: h, mime: blob.type || "image/webp" };
  } catch {
    return { blob: file, width: 0, height: 0, mime: file.type || "image/png" };
  }
}

export async function saveLocalImage(file: File): Promise<string> {
  const { blob, width, height, mime } = await compressImageIfNeeded(file);
  const buf = await blob.arrayBuffer();
  const sha = await sha256Hex(buf);

  const existing = await db.attachments.where("sha256").equals(sha).first();
  if (existing && !existing.deleted_at) {
    const hasBlob = await db.attachment_blobs.get(existing.id);
    if (!hasBlob) {
      await db.attachment_blobs.put({ id: existing.id, blob, uploaded: false });
      triggerMutationCallback();
    }
    return existing.id;
  }

  const id = newUuid();
  const now = new Date().toISOString();
  await db.attachments.put({
    id,
    sha256: sha,
    mime_type: mime,
    size_bytes: blob.size,
    width,
    height,
    original_name: file.name || "image.webp",
    version: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await db.attachment_blobs.put({ id, blob, uploaded: false });
  triggerMutationCallback();
  return id;
}

export async function resolveAssetUrl(attachmentId: string): Promise<string | null> {
  if (objectUrlCache.has(attachmentId)) return objectUrlCache.get(attachmentId)!;

  const local = await db.attachment_blobs.get(attachmentId);
  if (local) {
    const url = URL.createObjectURL(local.blob);
    objectUrlCache.set(attachmentId, url);
    return url;
  }

  const serverUrl = await getMeta("server_url", "");
  const token = await getMeta("access_token", "");
  if (!token) return null;

  const base = serverUrl.replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/api/attachments/${attachmentId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    await db.attachment_blobs.put({ id: attachmentId, blob, uploaded: true });
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(attachmentId, url);
    return url;
  } catch {
    return null;
  }
}

export async function uploadPendingImages(baseUrl: string, token: string): Promise<void> {
  const pending = await db.attachment_blobs.filter(b => !b.uploaded).toArray();
  for (const item of pending) {
    const meta = await db.attachments.get(item.id);
    if (!meta) continue;
    const form = new FormData();
    form.append("file", item.blob, meta.original_name || `${item.id}.webp`);
    form.append("width", String(meta.width));
    form.append("height", String(meta.height));
    const res = await fetch(`${baseUrl}/api/attachments/${item.id}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    if (res.ok) {
      await db.attachment_blobs.update(item.id, { uploaded: true });
    }
  }
}
