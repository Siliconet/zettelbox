# ZettelBox — 卢曼卡片盒（Web + Windows + Android + Ubuntu 自托管）

## 1. Ubuntu 服务器一键部署（同时托管 Web 端与同步 API）

```bash
# 1) 构建前端静态产物（供 Web 端托管）
cd frontend && npm install && npm run build && cd ..

# 2) 配置环境变量
cp deploy/.env.example deploy/.env
# 编辑 deploy/.env，填入你的域名与随机生成的 ZETTEL_ACCESS_TOKEN

# 3) 启动 FastAPI + Caddy（自动申请 HTTPS）
cd deploy && docker compose up -d --build
```

部署完成后，在浏览器打开 `https://<你的域名>` 即可直接使用 **Web 端**，点击右上角「设置」填入 Access Token 即可开启自动与手动同步。

## 2. 打包 Windows 桌面端（Tauri v2）

在安装了 Node.js 与 Rust 工具链的 Windows 电脑上执行：

```bash
cd frontend
npm install
npm run tauri:build
```

安装包将生成于 `frontend/src-tauri/target/release/bundle/`。

## 3. 打包 Android APP（Capacitor 6）

在安装了 Android Studio / SDK 的环境中执行：

```bash
cd frontend
npm install
npx cap add android
npm run cap:sync
npx cap open android
```

在 Android Studio 中点击 **Build APK(s)** 即可生成安装包。打开 APP 后在「设置」中填入你的 Ubuntu 服务器地址与 Access Token，即可与 Web 端、Windows 端实时互通。

## 4. 运行后端自动化测试

```bash
cd backend
python3 -m unittest discover -s tests -v
```
