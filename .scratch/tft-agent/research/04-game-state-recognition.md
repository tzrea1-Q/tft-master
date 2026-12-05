# 国服客户端下对局状态识别的技术可行性（研究笔记）

> 对应票：[04-game-state-recognition](../issues/04-game-state-recognition.md)
> 调研日期：2026-12-03。约束：PC 国服云顶之弈、只读（不注入、不读内存、不模拟键鼠）。
> 标注约定：**【一手】** = 源码 / 官方文档 / 仓库原文；**【推断】** = 基于一手材料的推理；**【未验证】** = 只有单一或间接来源，需要本机实测。

---

## 0. 结论速览

| 识别项 | 只读截图 + CV/OCR 是否可行 | 已有开源先例 | 预期难度 |
|---|---|---|---|
| 金币 / 等级 / 经验 / 回合 | 可行 | 3 个以上项目在用（OCR，固定 ROI） | 低 |
| 血量（自己） | 可行 | TFT-Copilot（RapidOCR） | 低到中 |
| 商店 5 弈子 | 可行，而且已被多次验证 | Hextech-Helper、JinChanChanTool、jfd02、TFT-Copilot | 低到中（中文 OCR + 封闭词表纠错） |
| 备战席 / 棋盘弈子身份 | 可行但难度明显上升 | **只有 TFT-Copilot 做到纯视觉**；其余项目都靠「右键弈子 → OCR 详情面板」，这要模拟输入，我们不能用 | 高 |
| 星级 | 可行（血条行的星标小图分类） | TFT-Copilot（ResNet18，合成数据准确率 1.0，国服实截「基本全对」） | 中（依赖血条定位） |

**总判断**：技术上可行。HUD 数字和商店属于「已被证明、成本低」的部分；棋盘和备战席（含星级）是唯一的硬骨头，开源界只有一个先例（TFT-Copilot，2026-09，国服 S18），而且限定在**备战阶段、默认镜头、1920×1080**。不存在任何能替代 CV 的本地接口（见 §2）。

**关键新事实（会影响整张地图）**：2026 年下半年，云顶 PC 端迁到了**虚幻引擎独立客户端**。国服进程名是 `TFTTencentClient-Win64-Shipping`，这个客户端**不开 2999 端口（Live Client Data API）**，LCU 的 gameflow 也看不到它的对局。【一手（第三方源码注释），未经官方确认】

---

## 1. 截屏方式在 ACE / 新客户端下是否可用

### 1.1 一手证据：GDI 桌面 BitBlt 在国服新客户端上可用
- **TFT-Hextech-Helper**（780★，2026-11-28 仍在更新，v2.0.0「只支持云顶之弈独立客户端（虚幻引擎版）」，要求简体中文、国服）用 `@nut-tree-fork/nut-js` 的 `screen.grabRegion()` 截图。【一手】
  - nut-js 在 Windows 下的底层实现（libnut-core `src/win32/screengrab.c`）是 `GetWindowDC(NULL)` 加 `BitBlt`，也就是**对整个桌面 DC 做 GDI 拷贝**，不是对游戏窗口做 hook。【一手】
  - 它截的是「屏幕像素」，所以截图前要把 TFT 切到前台，避免截到挡在上面的窗口（`TftWindowCapture.ts` 注释）。【一手】
  - 源码：https://github.com/WJZ-P/TFT-Hextech-Helper （`src-backend/tft/recognition/ScreenCapture.ts`、`src-backend/utils/TftWindowLocator.ts`、`CHANGELOG.md`）；libnut：https://github.com/nut-tree/libnut-core/blob/master/src/win32/screengrab.c
- **JinChanChanTool**（283★，支持云顶之弈 PC 和模拟器上的金铲铲）用 .NET `Graphics.CopyFromScreen`，同样是桌面 GDI BitBlt。【一手】 https://github.com/XJYdemons/JinChanChanTool （`SourceCode/JinChanChanTool/Tools/ImageProcessingTool.cs`）
- **TFT-Copilot**（2026-09，国服 S18 实截验证）建议用 Snipaste 截游戏窗口客户区。【一手】 https://github.com/ZhongliangGuo/TFT-Copilot

### 1.2 其他方式（推断，需原型实测）
- **DXGI Desktop Duplication / Windows Graphics Capture（显示器或窗口）**：它们和 GDI 桌面 BitBlt 一样，读的是 DWM 合成后的画面。如果游戏窗口设了 `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE/WDA_MONITOR)`，这几种方式会一起变黑；既然 BitBlt 能截到，说明目前没有设这个标志。所以 DXGI 和 WGC 大概率也能用，延迟和 CPU 开销还更低。【推断】微软文档：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity
- **OBS「游戏捕获」类 hook 注入**：要往游戏进程注入 DLL，**违反「无注入」约束，排除**。OBS 版主的说法是：反作弊阻止 hook 时只能改用窗口捕获或采集卡。https://obsproject.com/forum/threads/chinese-service.10040/latest
- **黑屏 / 拦截报告**：没有找到 ACE 拦截云顶截图的一手报告。【未验证】OBS 论坛上有「LoL 新客户端窗口捕获黑屏」的零散帖子，指的是 LoL 大厅客户端（CEF），和对局画面不是一回事。https://obsproject.com/forum/threads/window-capturing-problem-league.58301
- **最小化 / 遮挡**：桌面类截图要求游戏窗口可见、没有被遮挡；最小化时坐标会变成 (-32000, -32000)（Hextech-Helper 的处理逻辑）。第二屏伴侣形态没问题，单屏时要注意伴侣窗口不能盖住识别区域。【一手 + 推断】

**建议**：MVP 首选 WGC（Windows 10 1903+，可以只截某个窗口，能处理部分遮挡）或 DXGI Desktop Duplication，GDI BitBlt 作为保底。第一个原型就应该在本机国服客户端上把三种方式都试一遍（各 10 分钟内能完成）。

---

## 2. 有没有本地接口能替代 CV

| 候选 | 新客户端（国服，2026-12）上的状态 | 能提供什么 | 结论 |
|---|---|---|---|
| **Live Client Data API**（`https://127.0.0.1:2999/liveclientdata/allgamedata`） | **虚幻客户端不开 2999 端口**。Hextech-Helper `TftLogWatcher.ts` 原文：「虚幻客户端不开 2999 端口（Live Client Data API），LCU 的 gameflow 也看不到它的对局」。【一手（第三方源码），未经 Riot/腾讯官方确认，需要本机 `curl -k` 验证】 | 旧 Hextech 客户端时代只有 `activePlayer.level`、`activePlayer.championStats.currentHealth`、`isDead` 等，**从来不包含金币、商店、棋盘、备战席**（jfd02/TFT-OCR-BOT 的 `arena_functions.py` 就是用它读等级和血量，金币和商店仍然靠 OCR）【一手】 | 不能替代 CV；即使端口还在，也只能补等级和血量 |
| **LCU API**（大厅客户端） | 能拿到会话 token、SGP 域名；**看不到虚幻客户端的对局**（Hextech-Helper `TftSgpApi.ts`、`GameRunningState.ts`）【一手】 | 账号和大厅信息 | 只能用于「对局开始/结束」之类的元信息 |
| **客户端日志** `%LOCALAPPDATA%\TFT\Saved\Logs\TFT.log` | 可只读 tail；包含大厅状态（Matchmaking/InGame/EndOfGameSummary）、`presentation_ready` 等【一手】 | 对局生命周期事件，**不包含回合和棋盘** | 很适合做「何时开始/停止识别」的触发器，零风险 |
| **Overwolf GEP（TFT）** | 文档列出 `me`（gold/xp/health）、`store.shop_pieces`、`board`、`bench`、`round_type` 等完整数据【一手】 | 正好是 MVP 需要的全部状态 | **对国服不可用**：Overwolf 不支持腾讯服【未验证】；它的数据来源和虚幻客户端的兼容性也未知；另外 Overwolf 写明「DO NOT include augment data」 https://dev.overwolf.com/ow-native/live-game-data-gep/supported-games/teamfight-tactics |
| **读内存** | 越过项目约束；而且 Riot 从 2026-10-06 起默认阻止未知第三方读游戏内存，并宣布「official API as the only allowed mechanism for retrieving game data」 https://support.riotgames.com/en-us/riot/performance/game-memory-access-removed-for-third-party-apps 【一手】 | — | 排除 |
| **Riot 官方 Web API（TFT Match-v1 等）** | 只有赛后数据，没有局内实时数据；国服不在 Riot 开发者 API 覆盖范围【推断】 https://developer.riotgames.com/docs/tft | 赛后复盘 | 适用于赛后复盘路线，不适合局内识别 |

### 与 03 号票（数据源）的交叉确认
- 03 号票怀疑云顶已迁到虚幻引擎和独立客户端。**本票已用一手材料确认**：Riot 官方 FAQ 写明迁移时间线；国服方面，Hextech-Helper v2.0.0（2026-11-25）源码里的进程名是 `TFTTencentClient-Win64-Shipping`，SGP 域名是 `*.lol.qq.com`，并说明「不再支持 LOL 客户端内的旧版云顶之弈」。
- 关于「CDragon 没有 Set 19 数据」：截至 2026-11 末，国服当前赛季是 **S18 自然之力**（Hextech-Helper 和 TFT-Copilot 的数据包都是 `set18`），Set 19 很可能还没上线，所以没有数据是正常的；不应解读为「CDragon 因引擎迁移而停更」。TFT-Copilot 在 2026-09 仍然用 CDragon 构建 S18 国服数据包（`data/packs/set18/`、`scripts/fetch_data.py`）。【一手 + 推断】
- **对旧开源项目的影响**：凡是基于旧 Hextech 客户端（LoL 内嵌）的项目，硬编码坐标和 ROI、模板图、2999 端口调用都已失效。jfd02/TFT-OCR-BOT（最后提交 2024-04）、NatureTao 的 fork、blaccerik、TFT-DSS 都属于这类，**只能参考思路，不能复用代码和参数**。仍然贴近现状的只有 Hextech-Helper v2.x（虚幻客户端，1280×720）和 TFT-Copilot（S18，2026-09；是否来自独立客户端未确认）。

**结论**：没有任何本地接口能替代 CV 读商店、棋盘和备战席。可以用的「免费信号」只有客户端日志（对局生命周期），作为 CV 管线的开关。

### 背景：引擎和客户端迁移时间线
- Riot 官方 FAQ：S18 PBE 于 2026-07-28 开始；新 PC 客户端 PBE 于 9-14 开始；独立客户端「should launch a few weeks after the migration on November 3rd」。【一手】 https://support.riotgames.com/en-us/tft/client/tft-unreal-engine-migration-faq
- IT之家：8-12 起随 S18 切换虚幻引擎，「10 月 9 日起迁移至独立客户端」；PC 最低配置 Win10 19041+、DX11。（各来源日期不一致，以官方为准）https://www.ithome.com/0/963/838.htm
- 国服：Hextech-Helper v2.0.0（2026-11-25）「只支持云顶之弈独立客户端（虚幻引擎版）……游戏需要设置为窗口化」，SGP 域名形如 `hn1-k8s-sgp.lol.qq.com`，说明国服已经切到独立虚幻客户端。【一手】

---

## 3. 现有开源项目的做法与精度

### 3.1 对比总表

| 项目 | 服务器 / 语言 | 状态 | HUD（金币/等级/回合） | 商店 | 棋盘 / 备战席 | 星级 | 是否只读 |
|---|---|---|---|---|---|---|---|
| [ZhongliangGuo/TFT-Copilot](https://github.com/ZhongliangGuo/TFT-Copilot)（2026-09，PolyForm NC） | **国服 S18，中文** | 用户手动截图上传或粘贴，**不是连续识别** | RapidOCR rec-only，数字放大 5 倍再用正则抽取；名字类 OCR 后对词表做 fuzzy 匹配 | OCR + 词表 | **纯视觉**：从 1920×1080 截图裁出 37 个槽位（28 格棋盘 + 9 格备战席），EfficientNet-V2-S 81 类分类（含「空」和野怪），加 4 通道锚点热图解决邻格串扰 | 用血条行 40×26 小图喂 ResNet18 三分类；血条定位失败时标为 `unresolved`，不猜 | **是** |
| [WJZ-P/TFT-Hextech-Helper](https://github.com/WJZ-P/TFT-Hextech-Helper)（780★，2026-11） | **国服虚幻客户端，简体中文** | 挂机 bot | Tesseract.js（eng 数字 / chi_sim），白名单 | chi_sim OCR（以棋子名字符作白名单），失败时用 OpenCV 模板匹配兜底；能识别并跳过「自然仙灵卡」 | 血条绿色像素判断格子是否有子；身份靠**右键弈子 → OCR 详情面板** | 详情面板星标模板匹配 | 否（右键、拖拽） |
| [XJYdemons/JinChanChanTool](https://github.com/XJYdemons/JinChanChanTool)（283★，MIT） | 云顶之弈 + 金铲铲，中文 | 自动拿牌 | — | **PaddleOCR PP-OCRv5 mobile**（det+rec），支持 CPU/GPU（「GPU 速度提升 10 倍」），有 OCR 纠错表 | — | — | 否（拿牌要点击） |
| [jfd02/TFT-OCR-BOT](https://github.com/jfd02/TFT-OCR-BOT)（339★，最后提交 2024-04） | 外服英文，只支持 1920×1080 无边框 | 挂机 bot | 金币用 tesserocr；等级和血量走 2999 API | tesserocr 英文 + SequenceMatcher ≥0.7 模糊匹配 | **靠自己的购买动作记账**；未知棋子要右键后 OCR | 不识别（自己记账） | 否 |
| [blaccerik/tft](https://github.com/blaccerik/tft)（S5.5，2021） | 外服 | 辅助 | — | YOLOv3 | YOLOv3 检测棋子和散件，**不识别成装和星级**；全屏推理 GPU 约 0.5s，CPU 约 2s | 用「数到的份数」推星级 | 是 |
| [Pompeiro/TFT-DSS](https://github.com/Pompeiro/TFT-DSS)（S5.5，2021） | 外服 | 辅助 | — | EasyOCR | 手动 +/- 计数 | — | 是 |
| [NealWizard/tft-vision-ai-coach](https://github.com/NealWizard/tft-vision-ai-coach)（2026-08） | 中文 | 早期（OCR 尚未实现） | — | — | — | — | 声明只读 |
| Roboflow「team fight tactics」数据集（RF100） | — | 只有数据集 | — | — | 有 TFT-Units 类检测数据，但没有公开 mAP | — | — |

### 3.2 精度数据（能找到的全部）
- **TFT-Copilot**（唯一给出数字的项目，`vision/README.md`）【一手】
  - 合成测试集：棋子身份 0.999，星级 1.0，装备（YOLO11s，137 类）0.984。
  - 国服真实截图（2026-09）：「Unit identity/position/star level: essentially all correct」；作者自己提醒「Synthetic-data scores don't represent real-screenshot accuracy」。**没有真实测试集的量化数字**。【一手，定性】
  - 已知问题：卡兹克识别明显更差；「次级英雄复制器」复制出来的单位会被误识别成月蚀骑士形态的拉克丝；**只验证了满血备战阶段、默认正面镜头、1920×1080**，战斗中、低血量、其他分辨率都没验证。
  - 作者定位：「Recognition is meant to assist manual entry, not replace it」，配有让用户修正的 UI。
- **JinChanChanTool 更新记录**：反复出现中文商店名的 OCR 错字修正（「凱南」「奧恩」「賽娜」繁体字，「璐璐路」，「霞→雨/發」，「烬→秀/磊/病/站」），并加了「识别到非英雄名字符时自动停止刷新」的保护。说明**商店中文 OCR 很好用，但不是 100% 准确**，需要纠错表加封闭词表匹配。【一手】 https://github.com/XJYdemons/JinChanChanTool/blob/main/Documents/更新记录.md
- **Hextech-Helper**：商店先 OCR，失败再走模板匹配；代码注释提到仙灵卡和某个棋子模板的相似度能到 0.35，阈值是 0.40，说明模板阈值余量很小。issue #4：小小英雄走到棋盘最下方会让**镜头偏移**，导致整回合坐标全部错位。issue #5：屏幕缩放不是 100% 时识别失败。【一手】 https://github.com/WJZ-P/TFT-Hextech-Helper/issues/4

### 3.3 延迟（大多为工程估算，标【未验证】）
| 环节 | 数据 / 估算 |
|---|---|
| 截屏 | DXGI/WGC 单帧通常 < 10ms；GDI BitBlt 截 1080p 约 10–30ms【未验证，经验值】 |
| HUD 数字 OCR（4–5 个小 ROI，rec-only） | 每个 ROI 约几到几十 ms（CPU）【未验证】 |
| 商店 5 名字 OCR | PaddleOCR mobile 在 CPU 上 5 个小图约 50–200ms，GPU 约快 10 倍（JCCT 的说法）【部分一手】 |
| 棋盘 37 槽分类 + 星级 | EfficientNet-V2-S 跑 37 个 crop，CPU 推测 0.5–3s，GPU 约 0.1s 量级【未验证】；参照 blaccerik 的 YOLOv3 全屏推理：GPU 0.5s / CPU 2s【一手】 |
| **端到端** | HUD + 商店：**亚秒级**；完整局面（含棋盘）：**1–3s（CPU）**。云顶备战阶段约 30s，给建议这个级别够用；「实时跟 D 牌」需要商店识别 < 300ms，只识别商店可以做到 |

---

## 4. 赛季换皮、分辨率、中文 UI 的影响与维护成本

### 4.1 赛季更替（大约每 4 个月一个赛季，中期还有 mid-set）
- **HUD 数字**：位置和字体很少变，基本免维护；**换客户端（虚幻迁移）时要全部重做**。Hextech-Helper v2.0 的说法是「排队、进入对局、识别和操作全部按新客户端重做」。【一手】
- **商店名字 OCR**：换赛季只需要更新棋子名词表，加上少量新的纠错条目（数据可以从 CDragon 或官方模拟器自动抓）。**成本低**。
- **棋盘和备战席视觉分类**：每个赛季约 60 个新棋子，**分类模型必须重新标注、重新训练**。TFT-Copilot 用合成数据训练，但训练代码和数据没有开源，等于要自建「合成数据生成 + 真实截图校验」的管线。**这是最大的持续维护成本**（每赛季估计 1–2 周业余时间【推断】）。特殊单位（召唤物、形态变化、复制器）每个赛季都会带来新的边角问题。
- 星级识别只依赖血条上的星标 UI，跨赛季比较稳定【推断】。

### 4.2 分辨率、窗口和镜头
- 所有项目都把分辨率**锁死在一种**：jfd02 1920×1080（并注明「other resolutions are not exactly scaled versions of 1080p」）；TFT-Copilot 1920×1080 窗口化；Hextech-Helper 把新客户端客户区强制调成 1280×720。【一手】
- 我们的约束是只读，不能像 Hextech 那样改窗口，所以**要求用户固定分辨率和窗口模式**，或者为两三档常见分辨率各标一套 ROI。Windows 显示缩放必须设为 100%（Hextech issue #5）。
- 镜头会被小小英雄的位置带偏（Hextech issue #4）；战斗阶段镜头和单位位置都会变。**只在备战阶段、默认镜头下识别棋盘**是现实的约束，需要先检测镜头是否处于标准位置（比如用棋盘角点或 HUD 锚点做模板匹配）。【推断】

### 4.3 中文 UI
- 好处：国服 UI 统一是简体中文，棋子名是**封闭的小词表**（约 60 个），OCR 加 fuzzy/编辑距离匹配后很稳。中文 OCR 推荐 PaddleOCR PP-OCRv5 或 RapidOCR（ONNX，离线，带中文模型），比 Tesseract chi_sim 好用。
- 坑：繁简字混淆、形近字（JCCT 的纠错列表）；海克斯名里的「+」会被识别成「十」（TFT-Copilot `hud_ocr.py` 的注释）。【一手】

---

## 5. 对 MVP 的建议（供地图后续票参考）

1. **采集层**：WGC 或 DXGI 截游戏窗口，GDI 保底；用 `TFT.log` 的生命周期事件控制开始和停止；固定 1920×1080 窗口化（或无边框），缩放 100%。
2. **分层识别、逐级加难度**：
   - L1（第 1–2 周可完成）：金币、等级、经验、回合、血量、商店 5 个弈子（ROI + PaddleOCR/RapidOCR + 封闭词表）。这一层已足够支撑「商店该买谁 / 该不该 D」类建议，也是 demo 里最显眼的部分。
   - L2：棋盘和备战席的占位检测（血条绿色像素，Hextech 的做法，阈值见其源码）加星级（血条星标小图分类）。
   - L3：棋盘和备战席的弈子身份分类（参考 TFT-Copilot 的槽位 crop + 锚点通道 + 分类器）。工作量最大，可以先用「**商店购买推断 + 用户一键修正**」顶上：商店某格消失、金币按该棋子费用减少，就记作买入，再按 3 合 1 的规则确定性推导星级。【推断，需原型验证】
3. **定位为「识别辅助 + 人工修正」**，和 TFT-Copilot 一样展示置信度和 `unresolved` 字段，避免识别错误直接污染 agent 的建议。
4. **第一个一次性原型**：在本机国服客户端截 20–30 张备战阶段图，验证（a）三种截屏方式是否黑屏、耗时多少；（b）2999 端口是否真的不开；（c）PaddleOCR 读 HUD 和商店的准确率；（d）直接用 TFT-Copilot 的 ONNX 权重在自己的截图上测棋盘准确率（权重在其 Releases 的 `onnx-models-v1.zip`；许可证是 PolyForm Noncommercial，自用或研究可以，公开作品集需要注意许可，最好只作为对照基线）。

---

## 6. 未解决和需要实测的问题
- 2999 端口在国服虚幻客户端上确实关闭？（目前只有 Hextech-Helper 源码注释一个来源）
- WGC 和 DXGI 在 ACE 下是否同样可用？（推断可用，未实测）
- ACE 是否把「后台持续截屏的进程」视为风险行为？没有找到相关报告；合规层面交给合规调研票处理。
- TFT-Copilot 的 2026-09 国服截图是否来自当前独立客户端（UI 布局可能有差异）。

## 来源
- TFT-Hextech-Helper：https://github.com/WJZ-P/TFT-Hextech-Helper （CHANGELOG.md；src-backend/utils/TftLogWatcher.ts、TftWindowLocator.ts、TftWindowCapture.ts；src-backend/lcu/TftSgpApi.ts；src-backend/TftOperator.ts；src-backend/tft/recognition/*；issues #4 #5）
- libnut-core screengrab：https://github.com/nut-tree/libnut-core/blob/master/src/win32/screengrab.c
- TFT-Copilot：https://github.com/ZhongliangGuo/TFT-Copilot （README.zh-CN.md、vision/README.md、vision/API.md、known_issues.md、vision/hud/hud_ocr.py）
- JinChanChanTool：https://github.com/XJYdemons/JinChanChanTool （Documents/第1章 概述.md、Documents/更新记录.md、Services/QueuedOCRService.cs、Tools/ImageProcessingTool.cs）
- jfd02/TFT-OCR-BOT：https://github.com/jfd02/TFT-OCR-BOT （README.md、ocr.py、arena_functions.py、arena.py）
- NatureTao/TFT-OCR-BOT（jfd02 的中文客户端 fork）：https://github.com/NatureTao/TFT-OCR-BOT
- blaccerik/tft：https://github.com/blaccerik/tft
- Pompeiro/TFT-DSS：https://github.com/Pompeiro/TFT-DSS
- NealWizard/tft-vision-ai-coach：https://github.com/NealWizard/tft-vision-ai-coach
- Roboflow TFT 数据集：https://universe.roboflow.com/roboflow-100/team-fight-tactics
- Overwolf TFT GEP：https://dev.overwolf.com/ow-native/live-game-data-gep/supported-games/teamfight-tactics
- Riot TFT Unreal 迁移 FAQ：https://support.riotgames.com/en-us/tft/client/tft-unreal-engine-migration-faq
- Riot 第三方内存访问封禁公告：https://support.riotgames.com/en-us/riot/performance/game-memory-access-removed-for-third-party-apps
- IT之家：https://www.ithome.com/0/963/838.htm
- Riot TFT 开发者文档：https://developer.riotgames.com/docs/tft
- 微软 SetWindowDisplayAffinity：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity
- OBS 论坛（国服反作弊与捕获）：https://obsproject.com/forum/threads/chinese-service.10040/latest
