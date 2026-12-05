# MVP 技术栈选型

Type: research
Status: resolved
Parent: [map](../map.md)
Blocked by: 10, 12, 14, 15

## Question

为 MVP 选定一套一人业余 2–3 个月能落地的技术栈。约束：Windows 国服客户端（WeGame + ACE，游戏窗口化）；开发者主力机是 Mac；只读、零接触；助手是独立普通窗口，或第二屏（手机 / 平板网页）；录入交互已定为 A「指令卡片流 + 快选抽屉」（原型是单文件 HTML）；LLM 由用户自带 key，客户端直连（OpenAI 兼容接口）；许可证 AGPL-3.0。需要回答：
1. 桌面框架：Tauri、Electron、Python（PySide / pywebview）、.NET（WPF / WinUI）比较。看 Windows 原生能力（截屏、全局快捷键、文件监听）、能否复用 Web 前端、在 Mac 上开发与调试的体验、包体与性能、许可证兼容性。
2. 屏幕识别：截取窗口化游戏画面的 API（Windows Graphics Capture / DXGI / BitBlt）在 ACE 下是否可用，是否有 `WDA_EXCLUDEFROMCAPTURE`；中文 OCR 方案（RapidOCR / PaddleOCR ONNX / Windows.Media.Ocr）的速度、精度、体积；金币、等级、经验、商店 5 格的区域 OCR 加封闭词表纠错，延迟能否 <1s。
3. 对局中切到助手窗口的成本：全局快捷键（RegisterHotKey，不模拟输入）、无边框窗口化下的 Alt-Tab、第二屏网页（局域网本地 HTTP + 二维码）各自的可行性与风险。
4. 本地存储：对局记录（每个备战阶段一帧，见「赛后复盘与对局记录的范围」）与数据缓存的存储方案（SQLite / JSONL）。
5. 文件监听：TFTEoGStats.json 与 TFT.log 的增量读取（日志尾随、文件被独占写入时如何读取）。
给出推荐组合与理由、每项的主要风险。

## Answer

（2026-12-04）详见 [research/17-mvp-tech-stack.md](../research/17-mvp-tech-stack.md)。推荐组合如下，用户未否决前按此执行：
- **形态**：一个本地服务 + 一套 Web UI。主进程跑 HTTP + WebSocket，桌面窗口和第二屏手机网页加载同一个页面。
- **桌面框架**：Electron + TypeScript。理由是它在国服虚幻客户端 + ACE 下有先例（TFT-Hextech-Helper v2），而且 Mac 上开发最顺。Tauri 2 作备选，.NET 排除。
- **截屏**：只截 DWM 合成后的屏幕像素，用 GDI 屏幕 DC 的 BitBlt 截固定区域，DXGI 作备选。不用 `PrintWindow`，它会给游戏发 WM_PRINT，违反零接触。
- **OCR**：PP-OCRv5 mobile 的识别模型（ONNX）跑在 onnxruntime-node 上，固定区域只做识别，再用封闭词表纠错。Windows.Media.Ocr 作对照。
- **切窗**：并排窗口直接点 > `RegisterHotKey` 全局热键 > Alt-Tab；第二屏网页可开关。
- **存储**：SQLite（better-sqlite3，WAL）。
- **文件读取**：每 250ms 轮询，打开、读完即关；TFT.log 按字节偏移增量读。
- **LLM**：主进程直连，key 用 safeStorage 加密保存。
- **开发与打包**：Mac 上用回放适配器开发，Windows 安装包由 CI 打。
- **主要风险**：
  - ACE 无公开白名单，现有证据只是同类工具没有被封号的报告。
  - 客户端若以管理员权限运行，热键可能失效。
  - OCR 延迟的证据互相冲突（端到端 0.3s 到最坏 7s）。
  - 补丁可能同时废掉对局文件和截屏两条通道。
  - 这些都转入「Windows 实机技术验证」。

## Comments

- （2026-12-04）由地图「MVP 技术栈」一节转成票，交给后台研究。
