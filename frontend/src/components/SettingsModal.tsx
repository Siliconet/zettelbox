import React, { useEffect, useState } from "react";
import { getMeta, setMeta } from "../db/dexie";
import { newUuid } from "../db/repositories";
import { syncNow } from "../db/syncEngine";
import { exportAllDataToZip, importDataFromZip } from "../db/exportImport";
import { triggerBrowserDownload } from "../utils/platform";
import { useAppStore } from "../store/useAppStore";

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, bumpRevision } = useAppStore();
  const [serverUrl, setServerUrl] = useState("");
  const [token, setToken] = useState("");
  const [autoSync, setAutoSync] = useState(true);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!settingsOpen) return;
    void (async () => {
      setServerUrl(await getMeta("server_url", ""));
      setToken(await getMeta("access_token", ""));
      setAutoSync((await getMeta("auto_sync", "true")) === "true");
      setNotice("");
    })();
  }, [settingsOpen]);

  if (!settingsOpen) return null;

  async function saveSyncConfig() {
    const prevServerUrl = (await getMeta("server_url", "")).replace(/\/$/, "");
    const nextServerUrl = serverUrl.trim().replace(/\/$/, "");
    await setMeta("server_url", nextServerUrl);
    await setMeta("access_token", token.trim());
    await setMeta("auto_sync", autoSync ? "true" : "false");

    if (prevServerUrl !== nextServerUrl) {
      await setMeta("last_server_seq", "0");
      await setMeta("client_id", newUuid());
      setNotice("已保存配置并重置同步游标（检测到服务器地址变更）");
    } else {
      setNotice("已保存同步配置");
    }
  }

  async function handleExport() {
    try {
      setNotice("正在打包导出…");
      const { blob, filename } = await exportAllDataToZip();
      const msg = await triggerBrowserDownload(blob, filename);
      setNotice(msg);
    } catch (err) {
      setNotice(`导出失败：${err instanceof Error ? err.message : "未知错误"}`);
    }
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const stats = await importDataFromZip(file, "merge");
      bumpRevision();
      setNotice(`导入完成：${stats.cards || 0} 张卡片，${stats.attachments || 0} 张图片（已加入同步队列）`);
    } catch (err) {
      setNotice(`导入失败：${err instanceof Error ? err.message : "文件格式无效"}`);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-white/85 backdrop-blur-[2px]"
      onClick={e => e.target === e.currentTarget && setSettingsOpen(false)}
    >
      <div className="w-full max-w-[580px] bg-white border border-[#EBEBE7] rounded-[6px] shadow-[0_10px_36px_rgba(0,0,0,0.06)] p-7 space-y-7">
        <div className="flex items-center justify-between border-b border-[#EBEBE7] pb-3.5">
          <span className="text-[16px] font-medium">设置与数据管理</span>
          <button type="button" onClick={() => setSettingsOpen(false)} className="text-[14px] text-[#A3A39D] hover:text-[#1F1F1D]">
            关闭
          </button>
        </div>

        <div className="space-y-5 text-[15px]">
          <div>
            <label className="block text-[13px] text-[#A3A39D] mb-1.5">Ubuntu 服务器地址（Web 同域可留空）</label>
            <input
              value={serverUrl}
              onChange={e => setServerUrl(e.target.value)}
              placeholder="https://zettel.example.com"
              className="w-full pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] mono text-[14px] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[13px] text-[#A3A39D] mb-1.5">Personal Access Token</label>
            <input
              type="password"
              value={token}
              onChange={e => setToken(e.target.value)}
              placeholder="输入服务器 .env 中配置的 ZETTEL_ACCESS_TOKEN"
              className="w-full pb-2 border-b border-[#EBEBE7] focus:border-[#1F1F1D] mono text-[14px] focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[#5E5E59]">自动静默同步</span>
            <button type="button" onClick={() => setAutoSync(v => !v)} className="mono text-[14px] text-[#1F1F1D]">
              {autoSync ? "[ 开启 ]" : "[ 关闭 ]"}
            </button>
          </div>
          <div className="flex items-center justify-end gap-5 pt-2">
            <button type="button" onClick={saveSyncConfig} className="text-[14px] text-[#5E5E59] hover:text-[#1F1F1D]">
              保存配置
            </button>
            <button
              type="button"
              onClick={async () => {
                await saveSyncConfig();
                await syncNow();
                bumpRevision();
              }}
              className="text-[14px] font-medium text-[#1F1F1D]"
            >
              立即手动同步 →
            </button>
          </div>
        </div>

        <div className="border-t border-[#EBEBE7] pt-6 space-y-4 text-[15px]">
          <div className="flex items-center justify-between gap-4">
            <span>全量打包导出（.zip 含 Markdown 与图片）</span>
            <button type="button" onClick={handleExport} className="font-medium text-[#1F1F1D] shrink-0">
              导出 →
            </button>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span>从备份包（.zip）安全合并导入</span>
            <label className="text-[#5E5E59] hover:text-[#1F1F1D] cursor-pointer shrink-0">
              选择文件 →
              <input type="file" accept=".zip" onChange={handleImport} className="hidden" />
            </label>
          </div>
        </div>

        {notice && <div className="mono text-[14px] text-[#2F6F4E] break-all">{notice}</div>}
      </div>
    </div>
  );
};
