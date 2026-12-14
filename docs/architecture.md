# 架构

TFT Master 是一个 Electron 应用。主进程持有一局的全部状态，算出建议，再通过本地 HTTP + WebSocket 服务推给页面；桌面窗口和手机上的第二屏加载的是同一个网页。页面只负责显示和发送用户的操作，自己不改状态。

## 一局里的数据怎么流动

```mermaid
flowchart LR
  subgraph 只读来源
    F["对局文件<br/>TFTEoGStats.json · TFT.log"]
    S["屏幕像素<br/>回合 · 底栏 · 装备栏"]
    U["用户录入<br/>备战席 · 海克斯 · 纠错"]
  end
  F -->|gamefiles: LiveGameFiles| E[状态事件]
  S -->|"vision（识别进程）"| E
  U -->|ManualAction| E
  E -->|"core: reduce"| ST[(GameState)]
  ST -->|"core: view"| V[StateView]
  V -->|"core/engine"| A["建议<br/>计划 · 商店 · 运营 · 时刻卡"]
  V --> C["coach<br/>LLM 方向 + 理由"]
  A --> C
  A & V & C -->|WebSocket| W["web<br/>桌面窗口 · 第二屏"]
  ST & A & C -->|recorder| R[("records.sqlite")]
  R -->|"review: reviewFacts"| RV["复盘事实"] -->|"coach: writeReview"| W
```

1. **来源**只有三条，都是只读的（见 [README 的零接触边界](../README.md#零接触边界)）：
   - 游戏客户端写在本机的对局文件，每次打开、读完即关；
   - 截取屏幕上已经合成的像素，只在游戏位于前台时截；
   - 用户在页面上的录入。
2. **状态模型**（`packages/core/src/state`）用 `reduce(state, event)` 把各来源的事件折叠成一局的状态，再由 `view(state, now)` 按优先级和过期规则给出当前能信的状态。日志只说哪个阶段*结束*了，所以事件叫 `phaseEnd`。
3. **引擎**（`packages/core/src/engine`）是确定性的，100ms 内给出：
   - 阵容推荐度和一局一个的计划（攻略写了转去哪套的退路，条件成立时计划跟着转，锁定了就只提示）；
   - 商店逐格的必买、可买、不买，以及概率和期望花费；
   - 运营建议、解锁进度、时刻卡和站位图，以及目标阵容各弈子离攻略的装备还差什么（`gearPlan`，对局页的目标阵容卡用），攻略铺成的路线和现在走到哪一步（`roadmap`），定阵前的候选对比（`candidates`）；
   - 对 LLM 回答的校验。

   逐格规则写在赛季配置里（`packages/data/config/s19.json` 的 `strategy`），代码只算事实。
4. **教练**（`packages/coach`）是异步的，不在关键路径上。
   - 战斗一开始就在后台问下一回合，备战开始时才显示，时限按备战剩余时间算。
   - 攻略的打法按时刻分段，每回合只给这回合用得上的段（`focus.ts` 的 `notesFor`）。
   - 思考太慢就改用不思考的快速回答。
   - 回答里的动作要过引擎校验，命中硬问题就重写一次。
5. **对局记录**（`packages/record`，`node:sqlite`）每个备战阶段存一帧：合并后的状态、对局文件的原始快照、教练的回答。每局还按内容存下当时在用的阵容攻略（换库或改攻略时再存一版），复盘按当时的版本算。
6. **复盘**（`packages/review`）从一局记录算出带回合出处的事实（包括攻略的退路哪回合成立、当时转了没有）。复盘教练只能引用这些事实，`checkReview` 核对它引用的回合、对手、弈子和阵容名，对不上就重写一次。
7. **导入攻略**（`packages/importer`）和对局无关，用户在「阵容」页选图或粘贴文章、视频链接时才运行：
   - 文章在一个单独的窗口里打开（`importer/article-window.ts`），预加载脚本 `article-page.js` 用 article2md 取出正文、作者和发布时间；图多时先让模型看缩小的图，分清哪几张讲哪一套（`outline.ts`），再一套一套往下走；
   - B 站视频也在单独的窗口里打开（`importer/video-window.ts`），播放器自己请求和签名，我们用 DevTools 协议读它收到的回答（`bilibili.ts`：标题、字幕、播放地址）；声音和画面下载后在另一个隐藏窗口里由浏览器的解码器拆开（`media-page.js`）：声音切成 40 秒内的小段做语音识别（`speech.ts`），画面挑出停住不动的截图，之后和文章走同一条路；
   - 图片进程读出文字（竖排的名字切开、横着拼好再读）、装备图标和阵容码，按棋盘上名字的坐标算出站位，棋盘从哪一列开始看画面上的空格子；
   - 模型（不思考模式）只负责说清什么是什么，填进攻略骨架；
   - `toDrafts` 按赛季名表核对：名字对不上的不写，只有模型这么说的标「存疑」；站位只用本机算出的；
   - 页面给用户对照原图确认，确认后才写进自定义库；`/import` 按行返回进度和已经整理好的阵容（`ImportEvent`）。

## 进程

| 进程 | 做什么 |
|---|---|
| Electron 主进程（`apps/desktop/src/main.ts` → `services.ts`） | `Session`（状态 + 建议）、`Coach`、`Recorder`、`Reviews`、本地服务 `server.ts`、美术缓存 `art.ts` |
| 屏幕识别（utilityProcess，`apps/desktop/src/screen/process.ts`） | 每 1.5 秒截两小块（回合编号、底栏）和装备栏，用 PP-OCRv5（onnxruntime-web）读出数字和名字，再用名表纠错；Win32 调用（`win32.ts`，koffi）只问前台窗口在哪、截屏幕 DC |
| 攻略图片识别（utilityProcess，`apps/desktop/src/importer/process.ts`） | 导入时才启动，读一张图要 5–35 秒；闲置 3 分钟后退出 |
| 文章窗口（BrowserWindow，`importer/article-window.ts`） | 导入文章时才打开，平时不显示，网站要验证时才弹出；独立的 Cookie 分区 `persist:articles`，沙箱、不给任何权限，只把预加载脚本取出的文字和图片交给主进程 |
| 视频窗口（两个 BrowserWindow，`importer/video-window.ts`） | 导入视频时才打开：一个打开视频页，读到播放地址就关；一个不访问任何网站，只解码。B 站的登录状态在分区 `persist:bilibili`，用户在「设置」里登录和退出 |
| 窗口（BrowserWindow） | 加载本地服务上的页面，地址带每次启动都换的 token，只听 127.0.0.1 |
| 第二屏（可选，`second-screen.ts`） | 另在所有网卡上听一个端口，有自己的 token，端口和 token 跨启动不变 |

棋子头像和装备图标由主进程从腾讯 CDN 拉取并缓存，页面走 `/art/` 取，不直连 CDN。

## 包

| 包 | 内容 | 依赖 |
|---|---|---|
| `packages/core` | 状态模型、引擎、页面与服务之间的消息格式（`src/protocol`）。引擎只依赖结构化的 `EngineDb`，不依赖 data | 无（测试里用到 data、gamefiles） |
| `packages/data` | 腾讯静态数据的同步与缓存、每赛季的人工配置、攻略库（攻略骨架、自带库和自定义库，同一时间用一个） | core |
| `packages/gamefiles` | 解析对局文件、识别本机玩家、实时跟随、录制回放、匿名化工具 | 无 |
| `packages/vision` | 屏幕识别：HUD 区域、OCR、装备图标比对；读图：文字检测、在整张图里找装备图标 | core、data |
| `packages/coach` | 知识包与检索、局面渲染、流式 LLM 客户端、回答校验、复盘教练、评测与计费 | core、data |
| `packages/record` | 对局记录的存储与匿名化导出 | core、gamefiles |
| `packages/review` | 复盘事实、复盘页的视图 | core、gamefiles、record |
| `packages/importer` | 攻略导入：本机从图上读到的事实、模型整理的提示词、核对和存疑 | core、data、vision、coach |
| `packages/web` | Preact 页面：对局、阵容、棋子、复盘、攻略库（管理库和阵容、导入、编辑器）、设置 | core |
| `apps/desktop` | Electron 主进程，把以上串起来；评测脚本 `eval-games.ts`、`review-games.ts`、`import-images.ts` | 全部（打包时 bundle） |

库包直接以 TS 源码导出，不单独构建；桌面端用 esbuild 打成 `dist/main.cjs`、`dist/screen.cjs` 和 `dist/import.cjs`，文章窗口和解码窗口的预加载脚本打成 `dist/article-page.js`、`dist/media-page.js`。唯一的生产依赖是 koffi（原生模块，不能 bundle）。

## 设计依据

每条决定的依据在 [`.scratch/tft-agent/issues/`](../.scratch/tft-agent/issues/)，规划地图是 [`.scratch/tft-agent/map.md`](../.scratch/tft-agent/map.md)。常用的几张：

- 状态模型：21 号票；
- 逐格指令：18 号票；
- LLM 选型：22 号票；
- 计划：23 号票；
- 推荐度：24 号票；
- 复盘：26 号票。
