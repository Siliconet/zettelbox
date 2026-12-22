# ZettelBox 系统架构、核心算法与接口契约规范（01_ARCHITECTURE_AND_SPEC）

## 1. 项目定位与核心目标

**ZettelBox** 是一款受尼克拉斯·卢曼（Niklas Luhmann）卡片盒笔记法启发、专为单人长期思考设计的**树状分支 + 双向关联**卡片式碎片想法记录应用。

### 核心能力清单
- **全平台数据互通**：同一套前端代码同时运行于 **Web 端（浏览器）**、**Windows 桌面端（Tauri v2）** 与 **Android 移动端（Capacitor）**，共享自托管 Ubuntu 后端服务。
- **三层递进式卡片树浏览**：`L1 顶层分类（抽屉）` → `L2 分类下全部卡片列表` → `L3 卡片详情、句级红字分支与衍生子节点工作台`（支持无限深度下钻与面包屑回溯）。
- **卢曼核心机制**：
  - 永不重排的交替分支编号引擎（Folgezettel，如 `57/12` → `57/12a` → `57/12a1` → `57/12a1a`）。
  - 句级红字分支锚点（选中正文某句话一键衍生子卡片，原句末尾挂朱砂红角标直达子卡）。
  - 独立关键词索引（每个关键词关联若干任意深度的入口卡片）。
  - 跨分支双向引用（正文中输入 `[[` 引用任意旧卡片，自动维护反向链接）。
- **内容与媒体**：支持 Markdown 语法与图片粘贴/上传/内联预览（本地离线缓存 + 服务端内容寻址同步）。
- **离线优先与双模式同步**：Local-First 本地优先写入，支持**自动静默同步**与**手动触发同步**，具备冲突保留机制。
- **全量数据迁移**：支持一键打包导出全量数据（结构化 JSON + 人类可读 Markdown + 全部图片原件）为 `.zip`，并支持从 `.zip` 完整导入恢复或合并。

---

## 2. 技术栈与 Monorepo 目录结构

### 2.1 技术选型总览

| 层级 | 技术选型 | 说明 |
| :--- | :--- | :--- |
| 前端框架 | React 18 + TypeScript 5 + Vite 6 | 强类型，DeepSeek 代码生成一次通过率最高 |
| 样式方案 | Tailwind CSS v4 + 自定义 CSS Variables | 严格遵循 `02_UI_DESIGN_SYSTEM.md` 去 AI 味规范 |
| 状态管理 | Zustand 5 | 轻量、无样板代码 |
| 本地存储 | Dexie.js 4（IndexedDB） | 离线优先存储卡片、索引、同步队列与图片 Blob 缓存 |
| Markdown 渲染 | `react-markdown` + `remark-gfm` + 自定义插件 | 支持 GFM、图片 `asset://` 解析、`[[双链]]`、红字锚点 |
| 打包压缩（前端） | `jszip` | 支持 Web/Windows/Android 端本地导出/导入 `.zip` |
| Windows 封装 | Tauri v2 | 轻量原生窗口、系统文件对话框与快捷键 |
| Android 封装 | Capacitor 6 | 复用同一套 Vite 构建产物打包 APK，调用原生文件系统 |
| 后端服务 | Python 3.12 + FastAPI + Pydantic v2 + Uvicorn | 自动生成 OpenAPI 文档，接口契约清晰 |
| 服务端数据库 | SQLite 3（WAL 模式）+ `aiosqlite` | 单人自用零运维、单文件随时备份 |
| 部署与网关 | Docker Compose + Caddy 2 | 自动签发 HTTPS，同域托管静态 Web 端并反代 `/api` |

### 2.2 标准 Monorepo 目录结构

DeepSeek 在开发过程中**必须严格遵守**以下目录划分，禁止随意在根目录新建散乱文件：

| 路径 | 职责说明 |
| :--- | :--- |
| `frontend/src/core/folgezettel.ts` | 卢曼交替编号生成、校验与拓扑排序纯函数引擎 |
| `frontend/src/core/types.ts` | 前后端共享的数据模型 TypeScript 类型定义 |
| `frontend/src/core/markdown.ts` | 自定义 Markdown 解析（红字锚点、`[[双链]]`、`asset://` 图片） |
| `frontend/src/db/dexie.ts` | Dexie.js 本地数据库 Schema 定义与基础 CRUD |
| `frontend/src/db/syncEngine.ts` | 自动同步、手动同步、增量 Push/Pull 与冲突处理引擎 |
| `frontend/src/db/exportImport.ts` | 全量 `.zip` 导出与导入逻辑（含图片打包与校验） |
| `frontend/src/db/imageCache.ts` | 图片压缩、SHA-256 计算、本地 Blob 缓存与异步上传队列 |
| `frontend/src/store/useAppStore.ts` | Zustand 全局 UI 状态（当前路由、同步状态、搜索弹窗、设置） |
| `frontend/src/components/layout/` | 顶栏、面包屑、同步状态指示器、响应式双栏容器 |
| `frontend/src/components/views/` | `L1CategoryGrid.tsx`、`L2CardList.tsx`、`L3CardWorkspace.tsx` |
| `frontend/src/components/editor/` | Markdown 编辑器、文本选区“衍生分支”浮条、图片粘贴、双链联想 |
| `frontend/src/components/modals/` | `CommandSearchModal.tsx`、`KeywordIndexDrawer.tsx`、`SettingsModal.tsx`、`ConflictModal.tsx` |
| `frontend/src-tauri/` | Tauri v2 Windows 桌面端配置与最小化 Rust 胶水代码 |
| `frontend/android/` | Capacitor Android 工程目录 |
| `backend/app/main.py` | FastAPI 入口、CORS、Bearer Token 鉴权中间件 |
| `backend/app/db.py` | SQLite WAL 初始化、建表脚本与版本迁移 |
| `backend/app/models.py` | Pydantic v2 请求与响应 Schema |
| `backend/app/routers/sync.py` | `/api/sync/pull`、`/api/sync/push` 增量同步路由 |
| `backend/app/routers/attachments.py` | `/api/attachments` 图片上传与下载路由 |
| `backend/app/routers/archive.py` | `/api/archive/export`、`/api/archive/import` 服务端备份路由 |
| `backend/tests/` | `pytest` 单元与集成测试套件 |
| `deploy/docker-compose.yml` | Ubuntu 服务器容器编排（FastAPI + Caddy） |
| `deploy/Caddyfile` | 静态 Web 端托管 + `/api/*` 反向代理 + 自动 HTTPS |
| `deploy/backup.sh` | Ubuntu 宿主机每日定时备份 SQLite 与图片目录脚本 |

---

## 3. 数据模型规范（前后端严格对称）

所有实体主键统一采用 **UUIDv4 字符串**（由客户端离线生成，避免多端 ID 冲突）。时间戳统一采用 **ISO 8601 UTC 字符串**（如 `2026-12-22T14:30:00.000Z`）。所有支持同步的表均采用**软删除（`deleted_at`）**，禁止物理删除同步记录。

### 3.1 `categories`（L1 顶层分类 / 抽屉表）

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `id` | TEXT (UUID) | 主键 |
| `code` | TEXT | 抽屉主编号（如 `"1"`、`"2"`、`"57"`），非空且未删除记录内唯一 |
| `name` | TEXT | 分类名称（如 `"社会理论"`、`"风险与决策"`） |
| `description` | TEXT | 可选简短说明，默认 `""` |
| `sort_order` | INTEGER | 抽屉显示顺序 |
| `version` | INTEGER | 乐观锁/逻辑版本号，初始 `1`，每次修改 `+1` |
| `created_at` | TEXT | UTC ISO 8601 |
| `updated_at` | TEXT | UTC ISO 8601 |
| `deleted_at` | TEXT / NULL | 软删除时间，`NULL` 表示有效 |

### 3.2 `cards`（卡片节点表）

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `id` | TEXT (UUID) | 主键 |
| `category_id` | TEXT (UUID) | 外键，所属 L1 顶层分类 |
| `parent_id` | TEXT / NULL | 外键，父卡片 ID；若为分类下根主干卡片则为 `NULL` |
| `zettel_id` | TEXT | 卢曼编号（如 `"57/12"`、`"57/12a"`、`"57/12a1"`），全局唯一（未删除内） |
| `title` | TEXT | 可选短标题（若留空，列表页自动提取正文首行前 40 字） |
| `content` | TEXT | Markdown 正文（含图片 `asset://<id>`、`[[card_id|label]]`、锚点标记 `{{anchor:<anchor_id>}}`） |
| `version` | INTEGER | 逻辑版本号，每次修改 `+1` |
| `created_at` | TEXT | UTC ISO 8601 |
| `updated_at` | TEXT | UTC ISO 8601 |
| `deleted_at` | TEXT / NULL | 软删除时间 |

### 3.3 `card_anchors`（句级红字分支锚点表）

用于记录“父卡片中的哪句话引出了哪张衍生子卡片”（致敬卢曼的红字标注）。

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `id` | TEXT (UUID) | 主键，正文内通过 `{{anchor:<id>}}` 绑定渲染位置 |
| `source_card_id` | TEXT (UUID) | 所在父卡片 ID |
| `target_card_id` | TEXT (UUID) | 引出的子分支卡片 ID |
| `marker_label` | TEXT | 极简红字角标（默认取子卡相对父卡的分支后缀，如 `"a"`、`"b"`、`"1"`） |
| `quote_excerpt` | TEXT | 被标注句子的摘录（最多 120 字，便于在子卡顶部展示“源于哪句话”） |
| `version` | INTEGER | 逻辑版本号 |
| `created_at` | TEXT | UTC ISO 8601 |
| `updated_at` | TEXT | UTC ISO 8601 |
| `deleted_at` | TEXT / NULL | 软删除时间 |

### 3.4 `card_links`（跨分支双向引用表）

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `id` | TEXT (UUID) | 主键 |
| `source_card_id` | TEXT (UUID) | 发起引用的卡片 ID |
| `target_card_id` | TEXT (UUID) | 被引用的目标卡片 ID |
| `relation_note` | TEXT | 可选关联说明（如 `"反驳"`、`"案例补充"`），默认 `""` |
| `version` | INTEGER | 逻辑版本号 |
| `created_at` | TEXT | UTC ISO 8601 |
| `updated_at` | TEXT | UTC ISO 8601 |
| `deleted_at` | TEXT / NULL | 软删除时间 |

### 3.5 `keywords` 与 `keyword_entries`（关键词索引表）

- **`keywords`**：`id (UUID)`, `name (TEXT, 唯一)`, `version`, `created_at`, `updated_at`, `deleted_at`
- **`keyword_entries`**：`id (UUID)`, `keyword_id (UUID)`, `card_id (UUID)`, `note (TEXT, 入口简注)`, `version`, `created_at`, `updated_at`, `deleted_at`

### 3.6 `attachments`（图片附件元数据表）

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `id` | TEXT (UUID) | 主键，Markdown 中写作 `![alt](asset://<id>)` |
| `sha256` | TEXT | 文件内容 SHA-256 哈希，用于服务端与本地去重 |
| `mime_type` | TEXT | 仅允许 `image/webp`、`image/png`、`image/jpeg`、`image/gif` |
| `size_bytes` | INTEGER | 字节数，单张上限 10 MB |
| `width` | INTEGER | 图片原始宽度（像素），避免渲染抖动 |
| `height` | INTEGER | 图片原始高度（像素） |
| `original_name` | TEXT | 原始文件名 |
| `version` | INTEGER | 逻辑版本号 |
| `created_at` | TEXT | UTC ISO 8601 |
| `updated_at` | TEXT | UTC ISO 8601 |
| `deleted_at` | TEXT / NULL | 软删除时间 |

### 3.7 服务端同步游标（仅后端与本地 `sync_meta`）

- 后端每张业务表额外维护一个自增全局序列号 `server_seq INTEGER NOT NULL`（由单调递增计数器表 `sync_sequence` 分配）。
- 客户端在本地 `sync_meta` 中仅需记录 `last_server_seq`（上次拉取到的服务端游标）与 `pending_changes`（本地未推送的变更队列），即可实现毫秒级增量同步，不受客户端系统时钟偏差影响。

---

## 4. 卢曼交替编号引擎规范（Folgezettel Engine）

必须在 `frontend/src/core/folgezettel.ts` 实现纯函数并配齐 Vitest 单元测试，严禁 UI 组件自行拼凑编号。

### 4.1 编号文法定义

一条合法的 `zettel_id` 由两段组成：`<category_code>/<sequence>`。
- `category_code`：纯正整数，如 `"1"`、`"57"`。
- `sequence`：由正整数开头，后续严格**数字段与小写字母段交替**，如 `12` → `12a` → `12a1` → `12a1a` → `12a1a1`。
- 字母序列采用 26 进制进位：`a`..`z` → `aa`..`az` → `ba`...

### 4.2 生成规则（三类创建操作）

1. **在 L2 分类下新建主干卡片（无父卡）**：
   - 找出该 `category_id` 下所有 `parent_id === null` 的卡片编号，取第一段数字的最大值 `maxN`，生成 `<category_code>/${maxN + 1}`（若为空则生成 `<category_code>/1`）。
2. **同级续写（Sibling Continuation）**：
   - 基于当前卡片（如 `57/12` 或 `57/12a`），取其最后一个 token（数字则 `+1`，字母则按 26 进制递增），若结果已存在则继续递增直至找到第一个未占用的同级编号（如 `57/12` → `57/13`；若 `57/13` 已存在则顺延至 `57/14` 或提示用户改用分支 `57/12a`）。
   - 同级续写的 `parent_id` 与当前卡片相同。
3. **衍生子分支（Child Branch / 含句级红字分支）**：
   - 基于当前卡片 `baseId`（设为新卡片的 `parent_id`）：
   - 检查 `baseId` 的最后一个字符类型：
     - 若以**数字**结尾（如 `57/12` 或 `57/12a1`），子分支追加**字母**，从 `a` 开始找首个未占用编号（`57/12a`、`57/12b`...）。
     - 若以**字母**结尾（如 `57/12a`），子分支追加**数字**，从 `1` 开始找首个未占用编号（`57/12a1`、`57/12a2`...）。
   - 句级红字角标 `marker_label` 直接取新增的那一段后缀（如 `"a"` 或 `"1"`）。

### 4.3 卢曼自然拓扑排序算法（`compareZettelId(a, b)`）

严禁使用普通字符串字典序（字典序会导致 `57/10` 排在 `57/2` 前面）。必须将 `zettel_id` 解析为 token 数组后逐段比较：
- 解析规则：`"57/12a10"` → `[57, 12, "a", 10]`。
- 比较规则：逐索引比较 `tokensA[i]` 与 `tokensB[i]`：
  - 同为数字：按数值大小比较（`2 < 10`）。
  - 同为字母：先比长度（`"z" < "aa"`），长度相同按字母序比较。
  - 若一方是另一方的前缀：短者排前（`"57/12"` 排在 `"57/12a"` 之前，`"57/12a"` 排在 `"57/13"` 之前）。

---

## 5. 图片处理与 Markdown 渲染规范

1. **输入方式**：支持在编辑器中直接 `Ctrl+V` 粘贴剪贴板图片、拖拽图片文件进入编辑器、点击工具栏「插入图片」按钮选择文件（Android 端支持相册选择与拍照）。
2. **客户端预处理**：
   - 读取图片原始宽高；若为 JPEG/PNG 且宽度大于 `1920px`，使用 Canvas 等比缩放到 `1920px` 并转为 WebP（质量 `0.85`）；GIF 保持原样以保留动图。
   - 计算 `sha256`，若本地 `attachments` 表已有相同 `sha256` 的未删除记录，直接复用其 `id` 实现秒级去重。
3. **离线优先存储**：
   - 立即将二进制 `Blob` 存入 Dexie 的 `attachment_blobs` 表，同时在正文光标处插入 `![图片说明](asset://<attachment_id>)`。
   - 将该图片加入后台上传队列，联网同步时上传至 `POST /api/attachments/{id}`。
4. **渲染规则**：
   - 自定义 Markdown `img` 组件识别 `asset://<id>` 协议：优先从本地 `attachment_blobs` 读取生成 `URL.createObjectURL(blob)` 渲染；若本地缺失（例如在新设备刚拉取完文本），自动携带 Bearer Token 从 `GET /api/attachments/{id}` 拉取并写入本地缓存。
   - 图片渲染必须保留原始宽高比（利用 `width`/`height` 预设 `aspect-ratio` 防止页面跳动），点击图片打开极简暗底灯箱（Lightbox）支持缩放与下载原图。

---

## 6. 同步协议设计（自动同步 + 手动同步）

### 6.1 同步触发策略

| 模式 | 触发条件 | 行为说明 |
| :--- | :--- | :--- |
| **手动同步** | 用户点击顶栏/设置页「立即同步」按钮 | 取消当前防抖等待，立即执行完整 Push → Pull → 图片队列同步，并明确反馈结果 |
| **自动同步-启动** | 应用打开或页面刷新且已配置服务器 | 启动后延迟 500ms 自动执行一次同步 |
| **自动同步-编辑防抖** | 本地任意数据发生变更（增删改） | 防抖 **3 秒** 后自动触发增量推送，避免频繁请求 |
| **自动同步-网络与焦点** | `window` 触发 `online` 事件或 `visibilitychange` 回到前台 | 若距离上次同步超过 10 秒，自动执行一次拉取与推送 |
| **自动同步-定时轮询** | 应用处于前台且无活跃编辑 | 每 **60 秒** 静默执行一次增量 Pull |

*(设置面板中提供「自动同步」开关，默认开启；关闭后仅通过手动同步按钮触发。)*

### 6.2 增量同步流程与冲突处理

1. **阶段一（Push 本地变更）**：客户端将 `pending_changes` 中的变更记录批量提交至 `POST /api/sync/push`。
   - 服务端校验每条记录的 `base_version`（客户端修改前的版本）：
     - 若服务端无此记录，或服务端当前 `version === base_version`：接受写入，服务端 `version = base_version + 1`，分配新的 `server_seq`。
     - 若服务端当前 `version > base_version`（说明另一台设备已修改同一条记录）：**不覆盖服务端**，在响应 `conflicts[]` 中返回服务端最新版本。
2. **阶段二（冲突处理，绝不丢数据）**：
   - 对于 `cards` 冲突：客户端保留服务端最新版本覆盖原卡，同时将本地未提交的冲突内容自动保存为一张**冲突副本卡片**（挂在同父节点下，编号自动顺延分支，标题前缀 `[同步冲突副本 YYYY-MM-DD HH:mm]`），并在顶部弹出轻量提示引导用户前往对比合并。
   - 对于非卡片元数据（如分类排序、关键词）：采用服务端优先（Server Wins）并更新本地缓存。
3. **阶段三（Pull 远程增量）**：客户端请求 `GET /api/sync/pull?since_seq={last_server_seq}`，获取其他设备的新增与修改记录，写入 Dexie 并更新 `last_server_seq`。
4. **阶段四（图片异步补齐）**：后台串行上传 `pending_attachment_uploads` 中的本地图片，并按需下载缺失图片。

---

## 7. 全量数据打包导出与导入规范

支持在**任意客户端（Web / Windows / Android）离线执行**（基于本地 Dexie 全量数据），也提供服务端备份导出接口。

### 7.1 标准 `.zip` 档案结构

文件名格式：`zettelbox-backup-YYYYMMDD-HHmmss.zip`

| 压缩包内路径 | 格式与内容说明 |
| :--- | :--- |
| `manifest.json` | 导出元信息：`schema_version: "1.0"`, `exported_at`, `app_version`, `counts`（各表数量及图片总数） |
| `data.json` | 完整结构化数据：`categories`, `cards`, `card_anchors`, `card_links`, `keywords`, `keyword_entries`, `attachments`（包含未删除记录；可选项是否含已删除记录） |
| `assets/<attachment_id>.<ext>` | 全部图片附件的二进制原件 |
| `markdown/<category_code>_<category_name>/<safe_zettel_id>.md` | 人类可读的纯 Markdown 导出副本（含 YAML Frontmatter，图片路径自动重写为相对路径 `../../assets/...`），确保即使脱离本软件也能用任意编辑器阅读 |

### 7.2 导入策略（安全校验 + 双模式）

1. **预检（Dry Run）**：解析 `manifest.json` 校验 `schema_version` 与 `data.json` 结构合法性，向用户展示将导入的分类数、卡片数、图片数。
2. **两种导入模式供用户选择**：
   - **合并导入（默认，安全）**：按 `id` 匹配，本地不存在的直接写入；若 `id` 相同且内容不同，保留较新版本并将旧版生成冲突副本；图片按 `sha256` 去重写入。导入完成后将新增记录加入同步队列。
   - **完全覆盖恢复（需二次确认）**：清空本地数据库与图片缓存后全量还原，并标记为全量推送（或建议先同步清空）。

---

## 8. REST API 契约（FastAPI）

所有 `/api/*` 接口（除 `/api/health` 外）均需携带请求头：`Authorization: Bearer <PERSONAL_ACCESS_TOKEN>`。

| 方法与路径 | 说明 | 核心请求 / 响应体 |
| :--- | :--- | :--- |
| `GET /api/health` | 健康检查与连通性测试 | 响应：`{ "status": "ok", "schema_version": "1.0" }` |
| `POST /api/sync/push` | 批量推送本地变更 | 请求：`{ "client_id": "str", "changes": { "categories": [...], "cards": [...], ... } }`<br>响应：`{ "accepted": [...], "conflicts": [...], "server_seq": 1024 }` |
| `GET /api/sync/pull` | 拉取自指定游标后的增量变更 | 参数：`since_seq: int`, `limit: int = 500`<br>响应：`{ "changes": {...}, "latest_seq": 1024, "has_more": false }` |
| `POST /api/attachments/{id}` | 上传图片原件（Multipart） | 请求：`file`, `sha256`, `width`, `height`<br>响应：`{ "id": "...", "sha256": "...", "size_bytes": 12345 }` |
| `GET /api/attachments/{id}` | 下载图片原件 | 响应：二进制图片流 + `Cache-Control: private, max-age=31536000` |
| `GET /api/archive/export` | 服务端直接打包下载全量 `.zip` | 响应：`application/zip` 文件流 |
| `POST /api/archive/import` | 服务端上传 `.zip` 恢复 | 请求：Multipart `file` + `mode=merge\|replace` |

---

## 9. Ubuntu 服务器部署规范（含 Web 端托管）

使用 `deploy/docker-compose.yml` 一键部署，将前端构建产物 `frontend/dist` 挂载给 Caddy，实现**单一域名同时访问 Web 端与 API**：
- `https://<your-domain>/api/*` → 反向代理至 FastAPI 容器（`backend:8000`）。
- `https://<your-domain>/*` → 托管 React 静态构建产物（SPA `try_files {path} /index.html`），并开启 Gzip/Zstd 压缩。
- **数据持久化**：将 Ubuntu 宿主机的 `./data/db`（SQLite 文件）与 `./data/assets`（图片目录）挂载至 FastAPI 容器。
- **鉴权配置**：通过 `.env` 文件注入 `ZETTEL_ACCESS_TOKEN`（至少 32 位随机密钥），切勿硬编码进代码仓库。
- **自动备份**：提供 `deploy/backup.sh`，通过 `sqlite3 .backup` 安全热备数据库并打包 `assets`，配合 `crontab` 每日凌晨备份并保留最近 14 份。
