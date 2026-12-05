# MVP 技术栈选型（研究笔记）

> 对应票：[17-mvp-tech-stack](../issues/17-mvp-tech-stack.md)
> 调研日期：2026-12-04。前置：[04 识别可行性](04-game-state-recognition.md)（截屏方式、OCR 先例、2999 端口）、[13 本地文件实机核实](13-local-stats-file-check.md)（`TFTEoGStats.json` / `TFT.log` 行为）、[12 对局记录](../issues/12-review-and-game-record.md)（每个备战阶段一帧）、[10 录入原型](../issues/10-entry-ux-prototype.md)、[14 许可证](../issues/14-license-and-paid-boundary.md)、[15 对局文件分工](../issues/15-local-file-source-and-scouting.md)。
> 标注约定：**【一手】**＝官方文档、源码或仓库原文；**【推断】**＝基于一手材料的推理；**【需实测】**＝必须在 Windows 国服客户端上验证。04 已经确认的内容这里只引用，不重复论证。

---

## 0. 结论摘要

**推荐组合：「一个本地服务 + 一套 Web UI」，桌面壳用 Electron（TypeScript 全栈）。**

| 层 | 推荐 | 一句话理由 |
|---|---|---|
| 桌面框架 | **Electron + TypeScript**（备选 Tauri 2） | 唯一在「国服虚幻客户端 + ACE」环境里有现成先例的栈（TFT-Hextech-Helper v2，Electron：截屏、读日志、全局热键都在用）。UI、后端、局域网服务、LLM 客户端都用 TS 一种语言。Mac 上和 Windows 上跑的是同一个 Chromium，Windows 机器上只装 Node 就能跑 dev。 |
| 架构形态 | 主进程跑本地 HTTP + WebSocket 服务；桌面窗口和手机网页加载**同一个** Web UI | 第二屏是必选形态，UI 本来就要能在普通浏览器里跑。桌面窗口只是一个壳，不走 Electron 专用 IPC。 |
| 截屏 | **只截屏幕上已合成的像素**：GDI 屏幕 DC `BitBlt` 只截 ROI（保底，已被两个国服工具验证），或 DXGI Desktop Duplication；WGC 窗口捕获作为可选项 | 读的是 DWM 合成后的桌面画面，不对游戏窗口发消息。**不用 `PrintWindow`**，它会让游戏进程处理 `WM_PRINT`，等于和游戏有了交互。 |
| OCR | **PP-OCRv5 mobile rec（ONNX，16MB，Apache-2.0）+ onnxruntime-node**，固定 ROI 只做识别不做检测，再用封闭词表约束 | 官方 CPU 基准约 21ms/行；JinChanChanTool 和 TFT-Copilot 都在国服商店上用同系列模型。Windows.Media.Ocr 作为零体积的对照方案。 |
| 切窗 | 并排窗口直接用鼠标点 > 全局热键（`RegisterHotKey`，经 Electron `globalShortcut`）> Alt-Tab；第二屏网页作为可开关项 | `RegisterHotKey` 不碰游戏进程，`WM_HOTKEY` 还顺带给了前台切换权。 |
| 本地存储 | **SQLite（better-sqlite3，WAL）** 存对局记录和索引；官方 CDN 数据缓存直接存成文件 | 复盘要「按需取某一帧」，第二阶段要跨局聚合，这两件事 SQLite 都直接支持；单局导出时再生成 JSON。 |
| 文件监听 | **250ms 轮询 + 每次「打开、读、关闭」**，不长期持有句柄；`TFT.log` 按字节偏移增量读，靠文件 ID 和文件变小识别轮转；`TFTEoGStats.json` 整文件读，解析失败就重试，按内容哈希去重 | Hextech-Helper 在国服虚幻客户端上已经这样读 `TFT.log`；Node（libuv）默认的共享模式不会挡住游戏写文件或轮转日志。 |
| LLM | 主进程直连（官方 `openai` SDK + 自定义 `baseURL`），key 用 `safeStorage`（Windows 上是 DPAPI）加密保存 | 没有 CORS 问题；key 不会下发到手机网页。 |
| 构建 | Mac 上用回放适配器开发；Windows 安装包交给 GitHub Actions 的 Windows runner 打 | electron-builder 官方明确说不要指望在一个平台上打所有平台的包，原生依赖必须在目标平台编译。 |

---

## 1. 桌面框架

### 1.1 四个方案的对比

| 维度 | Electron | Tauri 2 | Python（pywebview / PySide6） | .NET（WPF / WinUI） |
|---|---|---|---|---|
| 复用现有 HTML 原型 | 直接复用（Chromium） | 直接复用（Win 上是 WebView2，Mac 上是 WKWebView） | pywebview 可以；PySide6 要走 QtWebEngine | 只能嵌 WebView2，原生 UI 的优势就没了 |
| 截屏 | Node 原生模块：nut-js（桌面 DC BitBlt）、node-screenshots（xcap）；`desktopCapturer` 只给视频流，取单帧不方便 | Rust crate：`windows-capture`（WGC，MIT）、`xcap`（WGC/GDI/DXGI，Apache-2.0） | `mss`（GDI）、`dxcam`（DXGI）、`windows-capture`（WGC） | WGC、`CopyFromScreen` 都是一等 API（JCCT 用的是后者） |
| 全局快捷键 | `globalShortcut`，Windows 底层是 `RegisterHotKey`【一手：Chromium `global_accelerator_listener_win.cc`】 | `tauri-plugin-global-shortcut` → `global-hotkey` crate，Windows 底层是 `RegisterHotKey`【一手：源码 `platform_impl/windows/mod.rs`】 | ctypes 调 `RegisterHotKey`，或用 `keyboard` 库（低级钩子） | 原生 |
| 文件监听 / 增量读 | `fs` + 轮询（Hextech 先例）；chokidar | `notify`（ReadDirectoryChangesW）+ `std::fs` | `watchdog` + `open()` | `FileSystemWatcher` |
| OCR | `onnxruntime-node`（MIT，官方绑定，含 win/mac 预编译） | `ort`（ONNX Runtime 1.31 封装）、`oar-ocr`（Rust 版 PP-OCRv5，Apache-2.0，2026-12 仍在更新） | **生态最好**：`rapidocr` 3.x（Apache-2.0）开箱即用 | Sdcb.PaddleOCR（JCCT 在用）、Windows.Media.Ocr |
| Mac 上开发调试 | **最好**：两端是同一个 Chromium，Node 后端在 Mac 上照常跑，DevTools 齐全 | 好，但 WKWebView 和 WebView2 有渲染和 API 差异；Windows 专用的 Rust 代码在 Mac 上只能编译检查 | 好（解释型）；Windows 专用部分要 mock | **不可行**：WPF/WinUI 只能在 Windows 上运行和调试 |
| 在游戏机（Windows）上跑 dev | 装 Node 即可 | 要装 Rust + MSVC Build Tools（几 GB） | 装 Python 即可 | 要装 VS / .NET SDK |
| 打 Windows 包 | electron-builder：原生依赖「只能在目标平台编译，除非有 prebuild」→ 用 CI【一手】 | 官方：Mac 交叉编译「实验性」，只能出 NSIS 包，建议优先用 CI【一手】 | PyInstaller / Nuitka，体积大，容易被杀软误报【推断】 | 只能在 Windows 上打 |
| 包体与内存 | 大：Hextech-Helper v2.0.1 安装包 191MB（含 opencv-js、tesseract、sharp）【一手：Release】；最小 Electron 应用约 80–100MB，常驻内存 150–300MB【推断】 | 小：系统自带 WebView2（Win10 2018-04 之后、Win11 都已内置【一手】），应用本体是 MB 级【推断，官方文档只说 "very small"】 | 中到大（带解释器、numpy、onnxruntime） | 小 |
| 许可证（相对 AGPL-3.0 + CLA 双许可） | MIT ✓ | Apache-2.0 / MIT ✓ | pywebview BSD-3 ✓；PySide6 是 LGPL-3.0/GPL，动态链接可以用，但双许可场景要小心 | MIT ✓ |
| 同环境先例 | **TFT-Hextech-Helper v2（国服虚幻客户端，2026-11）** | 未见 | TFT-Copilot（FastAPI + 网页 UI，手动上传截图，不是常驻采集） | JinChanChanTool（WinForms） |

许可证说明：Electron、onnxruntime、better-sqlite3、`openai` SDK 是 MIT；PP-OCR 模型和 RapidOCR 是 Apache-2.0；SQLite 是公有领域。按 FSF 的兼容列表，Apache-2.0 与 GPLv3/AGPLv3 单向兼容，所以都可以并入 AGPL 作品。这些宽松许可的依赖不影响作者日后另行商业授权（14 号票的双许可）。**不要把 TFT-Copilot 的权重打进包里**，它是 PolyForm NC（04 已提示）。

### 1.2 结论
- **选 Electron。** 理由按权重排：(1) 一人业余、2–3 个月，最大的成本在 agent、引擎、识别逻辑，不在框架上；只用一种语言、在 Mac 和 Windows 上行为一致，这一点最省时间。(2) Hextech-Helper v2 证明了 Electron 加原生模块（截屏、读日志、热键）在 ACE 下的国服虚幻客户端旁边能正常工作【一手】。(3) 在 Windows 游戏机上只装 Node 就能 `git pull && npm run dev`，实机调试闭环最短。
- **代价**：包体大约 100MB 级、常驻内存比 Tauri 多一两百 MB。对自用和作品集项目来说可以接受。
- **备选 Tauri 2**：如果开发者本来就熟 Rust，或者很在意包体和内存，可以换。对应的 crate（windows-capture / xcap、ort / oar-ocr、rusqlite、notify、axum、global-hotkey）都成熟，见 §来源。
- **Python 只做离线工具链**：在 Mac 上用 `rapidocr` 标定 ROI、跑准确率和延迟基准，产物是 ROI 配置和词表，不进发行包。
- **.NET 排除**：开发主力机是 Mac，WPF/WinUI 没法在 Mac 上运行。

### 1.3 推荐的模块边界（为了「在 Mac 上开发、在 Windows 上实测」）【推断】
- `FrameSource`（截屏）、`LogSource` / `EoGSource`（文件）、`HotkeySource` 都定义成接口，各自有两个实现：Windows 实机实现，以及回放实现（读 13 号探针录下的 `TFTEoGStats.json` 快照序列、`TFT.log`、备战阶段截图）。
- 回放数据已经有了：13 号探针录到了一整局的 28 份快照和日志（原始数据不进仓库，只在本地使用）。在 Mac 上就能端到端跑通「对局文件 → 对局状态 → agent → UI」。

---

## 2. 屏幕识别

### 2.1 截屏 API 在 ACE 下能不能用

**已有证据（都指向「桌面合成画面级截屏可用」）：**
- **TFT-Hextech-Helper v2.0.x**（2026-11，只支持国服虚幻独立客户端）：nut-js `screen.grabRegion()` → libnut `GetWindowDC(NULL)` + `BitBlt`，也就是桌面 DC 截屏【一手，见 04 §1.1】。
- **JinChanChanTool**（2026-09 最后提交）：`Graphics.CopyFromScreen`（同样是桌面 BitBlt）【一手：`Tools/ImageProcessingTool.cs`】。作者在 issue #9 回复「理论上来说不会[封号]，也没有收到过被封号的反馈」【一手】。
- 这两个工具除了截屏，还做了**比我们侵入得多**的事：模拟点击和拖拽、低级键盘钩子。在它们的 issue 里按「封号 / ACE / 检测 / 黑屏」搜索，没有找到被 ACE 拦截或封号的报告【一手：2026-12-04 用 `gh search issues` 检索】。**没有报告不等于安全**（ACE 可能延迟封禁、按行为特征封禁），但「只截屏」的风险明显低于这些工具已经在做的事【推断】。
- **`WDA_EXCLUDEFROMCAPTURE`**：BitBlt 能截到画面，说明游戏窗口目前没有设显示亲和性（04 已推断）。这个标志由游戏自己设，可以随补丁加上；加上之后 BitBlt、DXGI、WGC 会同时变黑，没有零接触的绕过办法，只能降级为录入【推断】。
- **ACE「预启动模式」**（2024-12 起用于英雄联盟）：随系统启动，会「提示或拦截不兼容或影响游戏安全的程序」，但没有公开名单【一手：17173 转载的 IT之家报道】。这是一个不透明的风险点，只能靠实机观察。

**各方式对比：**

| 方式 | 读的是什么 | 和游戏进程的关系 | 优点 | 缺点 |
|---|---|---|---|---|
| GDI 屏幕 DC `BitBlt`（只截 ROI） | 桌面合成后的像素 | **无**（不针对游戏 HWND） | 有国服先例；只截几块小矩形，开销极小 | 游戏窗口必须可见、不被遮挡；DPI 缩放必须处理好 |
| DXGI Desktop Duplication | 整个显示器的合成帧（GPU 表面），可以拿到脏矩形 | 无 | 快；脏矩形可以拿来做「有没有变化」的判断 | 截整屏；独占全屏、切换模式时会丢失访问权限，要重建【一手：Desktop Duplication 文档】 |
| WGC `CreateForWindow` | 指定窗口的合成内容 | 不发消息给游戏；由 DWM 提供 | 窗口被部分遮挡也能截到 | Win10 和老版本 Win11 上游戏窗口周围会出现**黄色边框**；关掉边框需要 Win11 + 用户授权 + 打包能力声明【一手：`IsBorderRequired`】；窗口最小化时没有帧 |
| `PrintWindow` | 让目标窗口自己重绘一份 | **游戏进程要处理 `WM_PRINT`**【一手：MS 文档 Remarks】 | — | 违背「零接触」，**排除**。注意 xcap 的 GDI 窗口截图路径用的就是 `PrintWindow`（`src/windows/gdi.rs`），用 xcap 或 node-screenshots 时只能走显示器截图或 WGC |
| OBS 式 hook | 注入 | 注入 DLL | — | 排除（04） |

**推荐**：默认用「GetWindowRect 拿到游戏客户区的屏幕坐标 → 屏幕 DC BitBlt 截几个 ROI」。坐标查询不会给游戏发消息【推断】。WGC 窗口捕获作为「单屏、助手窗口会挡住游戏」时的可选开关。进程要声明 per-monitor DPI 感知（Electron 默认就是），并要求系统缩放 100% 或者按 DPI 换算（Hextech issue #5 就是因为缩放不是 100% 而失败，04 已记）。

**单屏遮挡的处理**【推断】：助手窗口在前台、可能盖住游戏时，暂停屏幕识别，保留最后一次的值。商店和金币的识别只在游戏处于前台（或可见区域完整）时进行。

### 2.2 中文 OCR 方案

| 方案 | 体积 | 速度 | 精度 / 适配性 | 在本栈里怎么用 |
|---|---|---|---|---|
| **PP-OCRv5 mobile rec（ONNX）** | rec 约 16MB（官方表格是 16MB；JCCT 打包的 Paddle 格式 `inference.pdiparams` 是 16.5MB）；det 约 4.7MB，固定 ROI 时不需要 | 官方：CPU 21.2ms/行（普通模式）、5.3ms（高性能模式），测试机是 Xeon Gold 6271C【一手：PaddleOCR 文档】 | 官方中文数据集平均 81.29%（整行全对才算对）；印刷体中文 0.86；艺术字 0.54【一手：HF 模型卡】。商店棋子名属于短、固定字体的印刷体，再加上封闭词表，实际表现会好得多【推断】 | `onnxruntime-node` 直接加载官方 `PaddlePaddle/PP-OCRv5_mobile_rec_onnx`；预处理（缩放到高 48、归一化）和 CTC 解码自己写，约 100 行【推断】 |
| RapidOCR（Python，`rapidocr` 3.10） | 同上模型 + Python 运行时 | TFT-Copilot 实测：小区域 rec-only **每张 0.2–0.9s**，而且对列表组批摊不薄；血量用 det 时 14s/张，改成惰性 rec 后 0.3s【一手：`docs/latency-analysis.md`，2026-09，Windows CPU】 | TFT-Copilot：国服 S18 HUD 和商店全部识别正确（定性） | 只当离线标定和基准工具 |
| Windows.Media.Ocr | 0（系统组件） | 未见可靠数据【需实测】 | 通用文档 OCR，对游戏花体数字和中文的效果未知；需要装 `Language.OCR~~~zh-CN~0.0.1.0` 能力（中文系统通常自带）【社区来源，非 MS 一手】 | 只能在 Windows 上测；Node 里调用需要原生桥接。作为对照基线 |
| Tesseract（chi_sim） | 中 | 中 | Hextech 在用，但要靠白名单和模板兜底（04） | 不推荐 |

**关于 TFT-Copilot 慢、官方基准快的矛盾**：官方 21ms/行是纯推理时间；TFT-Copilot 的 0.2–0.9s 包含 Python 包装层每次调用的固定开销，那台机器还曾被别的进程占满 CPU（文档里自己写了 3.7s 和 24s 的波动）。我们直接调 onnxruntime，跳过包装层，**预计**单个 ROI 在几十 ms 量级【推断，需实测】。

**封闭词表纠错**【推断】：
- 商店名：每赛季约 60 个弈子，名单从官方数据（03 的 chess.js）实时拉取。比「argmax 文本 + 编辑距离」更稳的做法是：拿 rec 模型输出的 CTC 概率矩阵，**对每个候选名直接算 CTC 对齐得分**，取最高分，并以和第二名的分差作为置信度。60 个候选的计算量可以忽略。
- 数字（金币、等级、经验 `x/y`、回合 `x-y`）：用 rec 加正则即可；字体固定，也可以退回 0–9 字形模板匹配（零模型）。
- 跨帧一致性：商店 5 格只在「刷新 / 购买 / 新回合」时变化。先用 ROI 像素哈希判断有没有变化，变了才做 OCR，这样 CPU 平时几乎为零。

### 2.3 金币、等级、经验、商店 5 格能否在 1 秒内出结果
- 预算（每次变化）：截 ROI（GDI，小矩形）约几 ms 到 30ms；OCR 8 块 ROI（5 个名字 + 金币、等级、经验），按官方单行 21ms 串行约 170ms；词表打分 <5ms；端到端**约 0.2–0.3s**【推断】。
- 最坏情况按 TFT-Copilot 的 0.9s/块：8 块串行约 7s，超标。对策：只识别有变化的 ROI，数字改用模板匹配，ROI 并行推理。
- **结论**：<1s 大概率能做到，但这是本票**最需要实测的数字**。04 的 3.3 节只有估算，TFT-Copilot 的实测和官方基准差了一个数量级。

---

## 3. 对局中切到助手窗口的成本

| 方式 | 动作成本 | 可行性 | 风险 |
|---|---|---|---|
| **并排窗口 + 鼠标点一下** | 一次点击（云顶本来就是鼠标操作）；不切换键盘焦点也能读指令卡 | 不需要任何技术 | 要求屏幕够宽（游戏窗口化，比如 1600×900 加一个约 400px 宽的助手）；单屏 1080p 会比较挤【推断】 |
| **全局快捷键 `RegisterHotKey`** | 一个组合键 → 助手到前台，焦点落在搜索框；再按一次回到游戏 | Electron `globalShortcut` 底层就是 `RegisterHotKey`【一手】。处理 `WM_HOTKEY` 时允许调用 `SetForegroundWindow`（条件「调用进程收到了最后一次输入事件」【一手：MS 文档】；Chromium 的 `ForegroundHelper` 正是利用热键拿前台权限【一手】） | ① 组合键已被占用时注册会静默失败，`register()` 返回 false【一手】，所以要做可配置键并提示冲突；② 已注册的组合键会被系统吃掉，不会再传给游戏【推断】，必须避开游戏键位（D/F/数字键等），建议用 `Ctrl+Space`、Alt+反引号 这类；③ **如果游戏进程以管理员权限运行**，非提权进程可能收不到热键（AutoHotkey FAQ：「Hotkeys are also blocked」，指非提权程序拦不到发往提权程序的输入）【一手（第三方文档），对 `RegisterHotKey` 是否同样适用需实测】。Hextech 提示 LCU 客户端「以管理员权限运行」时需要提权【一手：`LcuConnector.ts`】，所以国服客户端很可能是提权的 |
| 先例 | — | Hextech（`uiohook-napi`）和 JCCT（`WH_KEYBOARD_LL`）用的都是**低级键盘钩子**，Hextech 注释写着「可穿透游戏全屏」；没有找到因此被 ACE 处理的报告【一手】 | 低级钩子会监听全部按键，比 `RegisterHotKey` 更侵入，我们不采用。`RegisterHotKey` 只在 win32k 里匹配一个组合键，不读其他按键 |
| **Alt-Tab** | 在游戏和助手之间来回时，一次 Alt+Tab 就是切换（按最近使用顺序） | 窗口化或无边框下系统原生支持 | 要按两个键；窗口多时顺序会乱；不需要任何实现 |
| **第二屏网页（局域网 HTTP + 二维码）** | 零切窗，看手机就行，触屏录入 | 本地服务绑定 0.0.0.0、生成带随机 token 的 URL 和二维码，手机加载同一个 Web UI，用 WebSocket 推状态 | ① 首次监听入站连接时 Windows 防火墙会弹窗：管理员点「否」或关掉弹窗、非管理员点任何选项，都会**创建阻止规则**，之后需要手动删除【一手：MS 防火墙文档】；② 网络被识别为「公用」时默认阻止入站；③ 访客 Wi-Fi 的 AP 隔离会让手机连不上【推断】；④ 安全：只放行局域网网段，用 token 鉴权，**LLM key 留在 PC 上**（由主进程代理调用） |

**建议**：
- MVP 默认用「并排窗口 + 可配置全局热键（`RegisterHotKey`）」，Alt-Tab 自然可用。
- 第二屏网页作为设置里的开关（默认关闭）。因为 UI 本来就由本地 HTTP 服务提供，第二屏只多出「绑定局域网 + token + 二维码 + 防火墙引导」这点工作量【推断】。
- 录入原型（10）的 T1/T2/T3 计时要在这三种方式下各测一遍。

---

## 4. 本地存储

### 4.1 数据量估算【推断】
- 每帧：8 名玩家的 EoG 快照，每人约 10 个弈子，每个弈子约 100–150B，加上身份字段，总计约 10–30KB；再加合并后的对局状态、助手输出、日志事件，约几 KB。
- 每局约 28 帧（13 实测是 28 次写入）→ **约 0.5–1MB/局**，未压缩。每年几百局也就几百 MB，量级很小。可选的「关键回合截图」约 10MB/局（12 已定），存成文件，库里只放路径。

### 4.2 方案对比

| | SQLite（better-sqlite3，MIT） | JSONL（每局一个文件） |
|---|---|---|
| 复盘时「按需取某一帧」 | 按 `(game_id, round)` 索引直接取 | 要扫文件，或自己建偏移索引 |
| 跨局画像（第二阶段，≥20 局） | SQL 聚合；SQLite 的 JSON 函数可以直接查原始快照 | 要全量读入再算 |
| 崩溃安全 | 事务 + WAL | 追加写基本安全，但最后一行可能是半行 |
| 导出 / 匿名化 | 导出时生成 JSON（12 要求单局导出并自动匿名化） | 文件本身就是导出物，但匿名化仍然要重写 |
| 打包 | 原生模块，要对 Electron ABI 重新编译（electron-builder `install-app-deps`，Hextech 的做法）；有 prebuild | 零依赖 |

**推荐 SQLite**（单文件 `%APPDATA%/<app>/records.db`，开 WAL）。表结构建议：`games`、`frames`（合并状态 JSON、8 人原始快照 JSON、`frame_hash`）、`events`（日志事件）、`advice`（指令、解释摘要、用户提问）、`settings`。官方 CDN 数据和统计缓存（03、14：运行时拉取、本地缓存）**直接存文件**，按「版本号 / ETag」分目录，不进库。这样可以原样替换，库也不会和腾讯数据混在一起。

---

## 5. 文件监听与增量读取

### 5.1 共享模式（「文件被独占写入时能不能读」）
- Windows 的规则是：后来的 `CreateFile` 请求的访问权限和共享模式必须和已有句柄兼容。写者持有 `GENERIC_WRITE` 时，读者必须带上 `FILE_SHARE_WRITE` 才能打开【一手：MS「Creating and Opening Files」共享表】。
- **Node（libuv）在 Windows 上默认用 `FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE` 打开文件**【一手：libuv `src/win/fs.c`】；Rust `std::fs` 的默认值也一样【一手：`OpenOptionsExt::share_mode` 文档】。所以只要游戏写日志时允许别人读（UE 的日志写入一般允许读，【推断】），读者就能打开；而且因为带了 `FILE_SHARE_DELETE`，**不会挡住客户端启动时把 `TFT.log` 改名为 `TFT-backup-*.log` 的轮转**。
- **注意**：Python 的 `open()` 不带 `FILE_SHARE_DELETE`【推断（CRT 行为）】。如果用 Python 并长时间持有句柄，可能让游戏的日志轮转失败。这是不选 Python 做常驻进程的又一个理由。
- 实证：
  - Hextech-Helper 在国服虚幻客户端运行时，每 250ms 用 `fs.promises.open(TFT_LOG_FILE,'r')` 读取新增内容，读完就关【一手：`TftLogWatcher.ts`，2026-11-28】。
  - 13 号探针在对局中用 `Copy-Item` 复制了 `TFTEoGStats.json` 的多份快照，13 的结构结论就是基于这些副本得出的【一手：`tools/tft-probe.ps1`】。不过探针设了 `SilentlyContinue`，个别复制失败不会显示出来。
- **零接触原则下的约束**：每次都是「打开、读、立即关闭」，**绝不长期持有句柄**，尤其是对 `TFTEoGStats.json`。如果游戏写这个文件时用的是不允许共享的方式打开，而我们正好开着句柄，游戏这次写入就会失败，等于我们影响了游戏【推断】。

### 5.2 `TFT.log`（追加型）——直接沿用 Hextech 的做法【一手】
- 每 250ms `stat` 一次；如果 `size > offset` 就读 `[offset, size)`；按字节找最后一个 `\n` 来切行，剩下的半行留到下次拼接（避免把 UTF-8 中文切断）。
- 轮转检测：文件 ID（`ino`）变了，或者 `size < offset`，就从 0 开始重读。NTFS 的 tunneling 会让新文件继承旧文件的创建时间，**所以不能用创建时间判断轮转**（Hextech 注释原话）。
- 启动时先把现有日志完整扫一遍，只建立当前状态，不发事件。日志时间是 UTC（13）。
- 只用 `fs.watch` 或 ReadDirectoryChangesW 不够可靠（事件会合并或丢失），轮询更稳，开销也可以忽略【推断】。

### 5.3 `TFTEoGStats.json`（整文件重写型）
- 触发：`TFT.log` 出现 `Phase[ETFTPhaseType::PlanningDeparture]` 之后的 1–2s 内开始读（13 实测两者相差 ≤2s），同时用 500ms 的 mtime/size 轮询兜底。
- 读取：打开、整读、关闭 → `JSON.parse`；如果解析失败（可能读到写了一半的文件），间隔 150–300ms 重试 3 次；按内容哈希去重（同一个备战阶段可能读到两次）。
- 监听**目录而不是文件句柄**，每次都按路径重新打开，这样无论客户端是「原地截断重写」还是「写临时文件再改名」都能处理【推断：写入方式未知，需实测】。
- 校验：检查 `statsBlock.players[8]`、`boardPieces` 等字段是否存在，写入频率是否大约每回合一次；异常时按 15 的决定降级为录入，并提示用户。

---

## 6. 主要风险

1. **ACE 策略不透明（中等概率，高影响）**：现有证据只是「同类、更侵入的工具没有被封的报告」，没有官方的白名单。ACE 预启动模式可能拦截「不兼容程序」。缓解：零接触到底（不用 PrintWindow、不用钩子、不开句柄、不注入）；README 写明风险；屏幕识别可以关掉（15 已定）。
2. **游戏是否以管理员权限运行，影响热键（中等概率，中影响）**：如果是，非提权助手的 `RegisterHotKey` 可能不触发。缓解：可选「以管理员身份运行」，或者改用鼠标点击、Alt-Tab、第二屏。
3. **OCR 延迟和精度没有实测（中等概率，中影响）**：官方基准和 TFT-Copilot 实测相差 10 倍；商店卡面的「仙灵卡」、高亮、金色边框会干扰识别（04）。缓解：只识别有变化的 ROI、词表约束打分、保留人工修正入口。
4. **补丁改变文件写入行为或加上 `WDA_EXCLUDEFROMCAPTURE`（低到中概率，高影响）**：两条零接触通道都可能失效。缓解：每个版本更新后自动校验，降级为录入（15）。
5. **Electron 包体和内存（确定发生，低影响）**：约 100MB 安装包、几百 MB 内存。对游戏帧率基本没影响，因为识别是事件驱动的【推断】。
6. **Mac 开发、Windows 运行的割裂（确定发生，中影响）**：Windows 专用代码只能在游戏机上调。缓解：回放适配器 + GitHub Actions 打 Windows 包 + 游戏机上直接跑 `npm run dev`。
7. **第二屏的网络与安全（低概率，中影响）**：防火墙阻止规则、公用网络、AP 隔离；局域网里其他人可能访问。缓解：二维码里带 token，只放行局域网，LLM key 不出主进程，加上防火墙排障引导。

---

## 7. 未决 / 需要实机验证（Windows 国服客户端，建议做成一个一次性探针，约 1 小时）

1. **截屏**：对局中分别用屏幕 DC BitBlt（只截 ROI）、DXGI Desktop Duplication、WGC 窗口捕获各截 20 张，看会不会黑屏、单次耗时多少；WGC 的黄色边框在本机系统版本上是否出现。
2. **提权**：任务管理器「详细信息」页打开「提升的权限」列，看 `TFTTencentClient-Win64-Shipping` 是否提权；在游戏处于前台时，非提权的 Electron `globalShortcut`（比如 `Ctrl+Space`）能否触发，触发后 `win.focus()` 能否把助手切到前台。
3. **OCR 延迟和精度**：PP-OCRv5 mobile rec + onnxruntime-node，在游戏机 CPU 上跑 8 块 ROI 的单次耗时（冷启动和热启动），用 30 张备战阶段截图统计商店名准确率（词表约束前后各一次）；Windows.Media.Ocr 作对照。
4. **`TFTEoGStats.json` 写入方式**：用 `ReadDirectoryChangesW` 或 Process Monitor 看是原地截断写还是写临时文件再改名，并统计读到半截文件的频率。
5. **ACE 观察**：助手常驻（截屏 1Hz + 读文件 + 热键）连续打 10 局以上，看有没有 ACE 弹窗、掉线或异常提示；开着 ACE 预启动模式时，助手进程能否正常启动。
6. **游戏失焦后的行为**：游戏失去焦点时是否降帧或暂停渲染（影响「助手在前台时的屏幕识别」）；无边框窗口化下 Alt-Tab 的表现。
7. **第二屏**：家用路由器下手机能否访问，首次防火墙弹窗的处理流程。

---

## 来源

**国服 / 同类工具源码（一手，2026-12-04 克隆）**
- TFT-Hextech-Helper（v2.0.1，2026-11-28）：https://github.com/WJZ-P/TFT-Hextech-Helper —— `package.json`（Electron 32、nut-js、uiohook-napi、chokidar、tesseract.js）、`src-backend/utils/TftLogWatcher.ts`（250ms 轮询、ino 轮转检测、字节切行）、`src-backend/utils/GlobalHotkeyManager.ts`（uiohook 低级钩子，「可穿透游戏全屏」）、`src-backend/lcu/utils/LcuConnector.ts`（客户端提权提示）、Release v2.0.1 资产大小
- JinChanChanTool（2026-09-26）：https://github.com/XJYdemons/JinChanChanTool —— `Tools/ImageProcessingTool.cs`（CopyFromScreen）、`Tools/KeyBoardTools/GlobalHotkeyTool.cs`（WH_KEYBOARD_LL）、`Resources/Models/PP-OCRv5_mobile_*`（模型大小）、`*.csproj`（Sdcb.PaddleOCR）、issue #9
- TFT-Copilot（2026-09-29）：https://github.com/ZhongliangGuo/TFT-Copilot —— `docs/latency-analysis.md`（RapidOCR 和 onnx 实测延迟）、`vision/hud/hud_ocr.py`（rec-only + 词表 fuzzy）、`requirements.txt`
- xcap：https://github.com/nashaofu/xcap —— `src/windows/gdi.rs`（窗口截图用 PrintWindow）、`src/windows/wgc.rs`（`SetIsBorderRequired(false)` 需要 Win11）
- tauri-apps/global-hotkey：https://github.com/tauri-apps/global-hotkey —— `src/platform_impl/windows/mod.rs`（RegisterHotKey）
- Chromium：`ui/base/accelerators/global_accelerator_listener/global_accelerator_listener_win.cc`（RegisterHotKey）、`ui/base/win/foreground_helper.h`（借助热键获取前台权限）https://github.com/chromium/chromium
- libuv `src/win/fs.c`（默认共享模式）：https://github.com/libuv/libuv/blob/v1.x/src/win/fs.c
- notify（ReadDirectoryChangesW，CC0）：https://github.com/notify-rs/notify

**微软官方文档**
- RegisterHotKey：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey
- SetForegroundWindow（前台限制条件）：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow
- PrintWindow（目标进程处理 WM_PRINT）：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-printwindow
- Windows.Graphics.Capture 截屏（黄色边框）：https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture
- GraphicsCaptureSession.IsBorderRequired：https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturesession.isborderrequired
- Desktop Duplication API：https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api
- SetWindowDisplayAffinity（04 已引）：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity
- Windows.Media.Ocr.OcrEngine：https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine
- Creating and Opening Files（共享模式表）：https://learn.microsoft.com/en-us/windows/win32/fileio/creating-and-opening-files
- Windows Firewall Rules（首次监听弹窗、阻止规则）：https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules

**框架、库官方文档**
- Tauri Windows 安装包（交叉编译为实验性、WebView2 内置情况）：https://v2.tauri.app/distribute/windows-installer/
- Tauri 应用体积：https://v2.tauri.app/concept/size/
- Tauri global-shortcut 插件：https://v2.tauri.app/plugin/global-shortcut/
- Electron globalShortcut：https://www.electronjs.org/docs/latest/api/global-shortcut
- Electron desktopCapturer：https://www.electronjs.org/docs/latest/api/desktop-capturer
- Electron safeStorage（Windows 用 DPAPI）：https://www.electronjs.org/docs/latest/api/safe-storage
- electron-builder 多平台构建：https://github.com/electron-userland/electron-builder/blob/master/website/docs/features/multi-platform-build.md
- Rust `OpenOptionsExt::share_mode`：https://doc.rust-lang.org/std/os/windows/fs/trait.OpenOptionsExt.html
- AutoHotkey FAQ（UAC 下热键被阻断）：https://www.autohotkey.com/docs/v2/FAQ.htm#uac
- 包元数据（版本和许可证，2026-12-04 查询 crates.io、npm、PyPI）：windows-capture 2.0.1 MIT、xcap 0.9.11 Apache-2.0、ort MIT/Apache、oar-ocr 0.11.2 Apache-2.0、rusqlite 0.43 MIT、axum 0.8.9 MIT、notify 9.0 CC0、tauri 2.13、tauri-plugin-global-shortcut 2.4.1；electron 45.6.1 MIT、better-sqlite3 13.2 MIT、onnxruntime-node 1.31.1 MIT、uiohook-napi 1.5.5 MIT、nut-js 4.2.6 Apache-2.0、node-screenshots 0.2.8 Apache-2.0；rapidocr 3.10.0 Apache-2.0、pywebview 6.2.1 BSD-3、PySide6 6.12.1 LGPL-3.0/GPL、dxcam 0.3.0 MIT、mss 10.2.0 MIT
- FSF 许可证兼容列表（Apache-2.0 与 GPLv3 兼容）：https://www.gnu.org/licenses/license-list.html#apache2

**OCR**
- PaddleOCR 文本识别模块（PP-OCRv5 mobile/server 精度、延迟、体积）：https://www.paddleocr.ai/latest/en/version3.x/module_usage/text_recognition.html
- PP-OCRv5_mobile_rec_onnx 官方模型卡（Apache-2.0、分项精度）：https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx
- RapidOCR：https://github.com/RapidAI/RapidOCR
- oar-ocr 模型表（PP-OCRv5 mobile rec ONNX 约 15.8MB）：https://docs.rs/crate/oar-ocr/0.6.3/source/docs/models.md

**ACE**
- 英雄联盟反作弊预启动模式（2024-12-15）：https://news.17173.com/content/12152024/230906266.shtml
