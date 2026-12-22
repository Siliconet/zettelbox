import { App as CapApp } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { Capacitor } from "@capacitor/core";

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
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
