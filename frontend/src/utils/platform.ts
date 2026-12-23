import { App as CapApp } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
    reader.readAsDataURL(blob);
  });
}

export async function triggerBrowserDownload(blob: Blob, filename: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const base64Data = await blobToBase64(blob);
    let savedUri = "";
    let locationHint = "";

    try {
      const res = await Filesystem.writeFile({
        path: `ZettelBox/${filename}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      savedUri = res.uri;
      locationHint = `Documents/ZettelBox/${filename}`;
    } catch {
      const res = await Filesystem.writeFile({
        path: filename,
        data: base64Data,
        directory: Directory.Cache,
        recursive: true,
      });
      savedUri = res.uri;
      locationHint = "";
    }

    try {
      await Share.share({
        title: filename,
        url: savedUri,
        dialogTitle: "保存或分享备份包",
      });
    } catch {
      // User dismissed share sheet; file in Documents is still preserved
    }

    return locationHint
      ? `已保存至 内部存储/${locationHint}`
      : `已生成 ${filename}，请在系统分享弹窗中选择保存位置`;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return `已导出 ${filename}（请查看浏览器「下载」文件夹）`;
}

export function bindMobileLifecycle(onBack: () => boolean, onOnline: () => void): () => void {
  if (!Capacitor.isNativePlatform()) {
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }
  const backSub = CapApp.addListener("backButton", () => {
    const handled = onBack();
    if (!handled) CapApp.exitApp();
  });
  const netSub = Network.addListener("networkStatusChange", status => {
    if (status.connected) onOnline();
  });
  return () => {
    void backSub.then(h => h.remove());
    void netSub.then(h => h.remove());
  };
}
