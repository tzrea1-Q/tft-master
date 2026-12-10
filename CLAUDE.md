# TFT Master

PC 国服云顶之弈的开源对局助手。**做什么**看 [docs/mvp-spec.md](docs/mvp-spec.md)，**按什么顺序做**看 [docs/dev-plan.md](docs/dev-plan.md)，术语看 [GLOSSARY.md](GLOSSARY.md)。每条决定的依据在 `.scratch/tft-agent/issues/`（规划地图是 `.scratch/tft-agent/map.md`），修改已定的行为之前先读对应的票。

## 代码结构与命令

pnpm workspace（Node ≥22.12，pnpm 11）：

- `apps/desktop`：Electron 主进程，esbuild 打成 `dist/main.cjs`；所有 workspace 依赖都是 devDependencies（打包时已经 bundle 进去），屏幕识别进程打成 `dist/screen.cjs`。主进程持有一局的 `Session`（状态模型 + 引擎建议），起一个本地 HTTP + WebSocket 服务（`server.ts`，窗口用的只听 127.0.0.1，每次启动换 token，页面 URL 带 `?t=`；第二屏（S28，`second-screen.ts`）在「设置」里开关，打开时另在所有网卡上听一个端口，端口和它自己的 token 存在用户数据目录的 `second-screen.json`，跨启动不变，「换一个地址」只换 token 并断开旧手机；`--lan` 只在这次启动打开），窗口和第二屏都加载这个服务上的 `packages/web` 构建产物。棋子头像和装备图标也走这个服务（`/art/`，`art.ts`）：由主进程从腾讯 CDN 拉取并缓存在用户数据目录的 `art/`，页面不直连 CDN（Chromium 走系统代理，有的机器上图片一直挂起）。`--replay <录制目录> --speed N` 回放一局录制（加 `--coach-auto` 才在回放时自动提问）；不回放时在 Windows 上跟随 `%LOCALAPPDATA%\TFT\Saved\Logs`，`--live-dir <目录>` 可改。
- `packages/web`：Web UI（Vite + Preact），桌面窗口与第二屏共用。五页：对局（`coach.tsx`，指令优先）、阵容（`lineup.tsx`，含全部攻略）、棋子（`pieces.tsx`，含录入抽屉）、复盘（`review.tsx`，S25：对局列表，点开一局才由服务端算事实，回合可以点开看各家场上；「匿名显示」只记在本页的浏览器里）、设置；窗口 ≥800px 时前三页并排。页面只渲染服务端推来的状态、只发 `ManualAction`，自己不改状态；复盘是请求 / 回复（`review` 消息，服务端用 `ctx.reply` 只回给发请求的页面，`apps/desktop/src/reviews.ts`）。消息格式在 `packages/core/src/protocol`。
- `packages/gamefiles`：对局文件来源。解析 `TFTEoGStats.json`（对外只给自己的 `OwnSnapshot`）和 `TFT.log`，识别本机玩家，回放录制目录，实时跟随客户端写的对局文件（`LiveGameFiles`：轮询，每次读都是打开、读完、关闭），匿名化工具（`pnpm --filter @tft-master/gamefiles anonymize <原始录制> <输出目录>`）。可提交的 fixture 在 `packages/gamefiles/fixtures/`，只能由匿名化工具生成。
- `packages/core`：状态模型（`src/state`：`reduce(state, event)` 折叠各来源事件；日志只说哪个阶段**结束**了，所以事件叫 `phaseEnd`，`PlanningDeparture` 是备战结束、进入战斗；本局结束（`gameEnd`）就清空，只留血量和名次；客户端每局写一个新的 `TFT.log`，`LiveGameFiles` 发现新日志就发 `gameStart`，从头开始（S22）；`view(state, now)` 按 21 号票的优先级和过期规则给出当前状态；`fromGameFiles` 把对局文件事件转成状态事件）与引擎（`src/engine`：`countTraits`、`matchLineups`、`itemPlan`、`validate`，以及 18 号票的 `shopAdvice`（商店逐格；S22 起分必买 / 可买 / 不买，规则的 `strong` 是必买）、`unitOdds`（概率与期望花费，只扣自己持有的）、`economyAdvice`、`lineupNeeds`，24 号票的 `recommend`（前期推荐度：追三星的阵容看开局条件和主 C 张数，速升阵容看装备和海克斯指向的物理 / 法系方向；`kinds.ts` 判断装备和海克斯的类型），23 号票的 `nextPlan`（一局一个计划，按推荐度排序；`Session` 持有 `PlanState`，`updatePlan` 更新，`advise` 据此出建议；用户可以选一套或锁定，海克斯由用户点选录入，记在状态里）和 `unlockGoals`（解锁进度），`moments.ts` 的时刻卡和站位图（不等屏幕识别，金币和等级未知时用 `view.seen` 推算）；逐格规则写在赛季配置的 `strategy` 里，代码只算事实 `SlotFact`；引擎只依赖结构化的 `EngineDb`，不依赖 `packages/data`。`regression.test.ts` 在本地对照 07 上下文包的「引擎输出」，CI 里自动跳过）。`packages/data`：数据库同步（腾讯静态数据按版本缓存到用户数据目录，离线回退到缓存）与每赛季人工配置（`config/s19.json`：商店概率、卡池、经验、解锁条件，每个数值带来源和状态；`strategy` 是我们自己的逐格与运营规则，`tempos` 是按阵容节奏的升级曲线）；`loadLibrary` 给出攻略库（23 号票）：用户数据目录 `guides/` 里的攻略（格式见 docs/own-guides.md，只在本机），一套都没有才用官方阵容，两者不混用（S18）；攻略里和节奏不同的升级回合走 `tempoOf`。攻略的完整内容经 `Catalog.guides` 给页面（`guide.tsx`），不进对局记录。`packages/coach`：LLM 教练（22 号票）：`buildKnowledge` 把数据库和官方阵容渲染成知识包，`slice` 按局面检索，`renderSituation` 把状态渲染成与 07 上下文包同格式的局面，`streamChat` 是 fetch 直连的 OpenAI 兼容流式客户端，`checkAdvice` 从回答里抽出动作过引擎校验，`answer` 串起来（引擎命中硬问题时后台重写一次；传 `deadlines` 时启用超时保护）。`review.ts`（S26）是复盘教练：`writeReview` 只拿 `renderFacts` 的事实写【诊断】和【教训】，`checkReview` 核对引用的回合、对手、弈子和阵容名是否都在事实里，对不上就重写一次；桌面端 `reviews.ts` 的 `Reviews` 在第一次点开一局时写（配了 LLM 才写），边写边推给打开这局的页面，写完存进对局记录的 `reviews` 表，再开不重写，页面上可以「重新生成」。`askReview`（S27）回答对这局的追问：材料是 `renderQuestionContext`（事实、诊断、问题里提到的回合的完整一帧，最多 3 个）加上前 3 轮问答，同样核对、对不上重写一次；问答存在 `review_questions` 表。桌面端的 `coach.ts` 每个备战阶段自动问一次（回放时不自动问）：战斗一开始就在后台问下一回合，备战开始时才显示，期间局面变了就重问；时限按备战剩余时间算（`planningSeconds`、`deadlinesFor`）；自动提问按回合带一个任务（`focus.ts`），只有换路线的回合才给它看别的阵容；也处理追问；BYOK 设置在 `llm-settings.ts`，key 用 safeStorage 加密存在用户数据目录。`packages/vision`：屏幕识别（19 号票）：`hudAreas` 给出要截的两小块（回合编号、底栏，不含玩家名），`readHud` 用 PP-OCRv5（onnxruntime-web）读出回合、等级、经验、金币和商店 5 格，用名表纠错；看不到底栏时返回 null（未知，不是空）。`readBench`（S21）读左侧装备栏的 10 格：和腾讯的装备图标比对（`iconSet`，`png.ts` 解码 PNG），叠放的件数用 OCR 读黄色角标；装备栏不在画面上时返回 null。装备栏读到的装备记在状态里（`view.items`，直到下次看到为止），计入推荐度的物理 / 法系方向。桌面端的 `screen/`：`win32.ts` 用 koffi 调 Win32（只问前台窗口在哪、截屏幕 DC），`process.ts` 在单独的 utilityProcess 里每 1.5 秒识别一次（只在游戏位于前台时；装备图标由主进程经 `/art/` 缓存取来后发给它），`watch.ts` 在主进程里把读数变成 `screen` 事件。`snapshots.ts`（S22）在关键时刻（备战开始、海克斯回合、装备栏有认不出的图标）让识别进程截整个游戏画面，主进程用 Electron 编成 JPEG 存在用户数据目录的 `snapshots/`（每局一个文件夹，保留 10 局；含其他玩家名字，只在本机），设置里可关。OCR 模型由构建脚本下载并校验（`scripts/ocr-model.mjs`，缓存在 `data/cache/ocr`）。koffi 是唯一的生产依赖（原生模块，不能 bundle）。`packages/record`：对局记录（12 号票），基于 Node 内置的 `node:sqlite`：每个备战阶段一帧（合并状态、对局文件原始快照、教练回答），外加日志事件和录入；桌面端的 `recorder.ts` 订阅 Session 自动记录每一局（回放产生的记录标为 replay），存到用户数据目录的 `records.sqlite`。`exportGame` 单局导出时把对手改成「对手 1–7」、自己默认「我」，写出前扫描残留身份信息，命中就中止。记录器还在建议变化时存一条 `shown` 事件（计划、这回合要做的事、商店必买），因为帧里的建议是阶段结束时的。`packages/review`：单局复盘（26 号票）：`reviewFacts` 从一局记录算出带出处（回合）的事实：开局条件、对手每回合在玩什么、目标阵容的撞车信号（只算到第 4 阶段，要连续两回合成立）和当时可转的阵容、事后才知道的撞车、各家结局、2–3 个关键回合（做了什么、助手当时说了什么）；`renderFacts` 把事实写成给教练的文本，对手一律是「对手 n」。`gameView`、`frameView` 给复盘页的列表和某一回合；`reviewable` 挡掉格式不全的旧记录（S11 之前的、帧里没有计划和推荐度的），这些只进列表。复盘的类型在 `packages/core/src/protocol/review.ts`。库包直接以 TS 源码导出（`exports: ./src/index.ts`），不单独构建。

命令：`pnpm test`（vitest，测试放在 `src/**/*.test.{ts,tsx}`，组件测试文件头加 `// @vitest-environment happy-dom`）、`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm dev`（构建并启动桌面端）、`pnpm --filter @tft-master/desktop smoke`（启动后确认窗口渲染出 UI 即退出）、`pnpm --filter @tft-master/desktop serve -- --replay ../../packages/gamefiles/fixtures/game2 --speed 20`（不启动 Electron，在浏览器里看回放；先 `pnpm --filter @tft-master/web build`）、`pnpm --filter @tft-master/record export-game --db <records.sqlite> [--list] [--game <id>] [--keep-self]`（列出或匿名化导出对局记录）、`pnpm eval [--no-thinking] [--only 08,09] [--quick-after 15]`（真实调用 LLM 跑 07 的 01–10 号局面，结果写到 `data/eval/`）、`pnpm eval:games [--only game10,game12] [--guides] [--jobs 4]`（真实调用 LLM，用 `data/games` 的录制走完整管线，每局约 25 次，一次最多 `--jobs` 局）、`pnpm review:games [--only …] [--guides] [--llm] [--no-thinking]`（用 `data/games` 的录制生成对局记录，把每局的复盘事实写到 `data/review/`，供人工抽查；加 `--llm` 再真实调用复盘教练，每局一次，写出诊断和延迟、token 表；再加 `--ask "<问题>"`（可多个）按顺序追问每一局）。CI 见 `.github/workflows/ci.yml`：macOS 跑测试，Windows 打 NSIS 安装包、静默安装并做冒烟启动（含截屏和 OCR 自检，`apps/desktop/scripts/smoke-installed.ps1`）。发布见 `.github/workflows/release.yml`：版本号在 `apps/desktop/package.json`（设置页显示的也是它），发布说明写在 `docs/releases/v<版本>.md`；推送 `v<版本>` 标签发布 GitHub Release（安装包加 `.sha256`），在 Actions 里手动运行只生成草稿，维护者装好验证后再发布。架构说明在 `docs/architecture.md`，改动包的职责或数据流时同步更新。

## 语言

与用户用中文交流；文档用中文；代码、标识符和提交信息用英文。

## 零接触边界（硬性约束）

程序只通过三条只读通道获取对局信息：读取游戏写在本机的对局文件（`%LOCALAPPDATA%\TFT\Saved\Logs`，每次打开、读完即关）、截取屏幕上已经合成的像素（GDI 屏幕 DC / DXGI）、用户录入。游戏进程本身不碰：不打开它的句柄，不向它发消息（所以不用 PrintWindow），不读内存，不注入，不模拟输入，不在游戏画面上覆盖置顶窗口。对手数据只用于赛后复盘。新功能如果需要越过这条边界，先停下来问用户。

## 只留在本机的东西

`.gitignore` 已经覆盖了下面这些，新增文件时按同样的规则放：

- `data/`：原始对局录制，含其他玩家的名字和 PUUID。要提交 fixture，先用匿名化工具处理。
- 腾讯的数据和美术、掌盟截图与回答转写、收录的第三方攻略：运行时拉取，或只缓存在本地，不进仓库（见 issue 14）。
- 密钥：LLM 配置在 `~/.config/tft-master/llm.env`（`TFTM_LLM_BASE_URL` / `TFTM_LLM_MODEL` / `TFTM_LLM_API_KEY`）。读取时不打印 key 的值。

提交前扫描暂存区，确认里面没有玩家名和 key。

## 质量门

回归评测集在 `.scratch/tft-agent/prototypes/agent-advice-07/packs/`（仅本地）：07 的 10 个真实局面（01–10，`pnpm eval` 默认跑这些），以及 19 号票采集的带商店的局面（11 起，由 `build_shop_situations.py` 生成；带引擎逐格建议的版本在 `data/eval/packs-s13`，用 `pnpm eval --packs data/eval/packs-s13 --only 11,12,…` 跑）。三个评测脚本都按 DeepSeek 官方价格计量成本（`packages/coach/src/cost.ts`，价格变了改那里）。最近一次完整评测是 [docs/eval-report.md](docs/eval-report.md)（S29）。改动复盘的事实、渲染或复盘提示词后，跑 `pnpm review:games --guides --llm`，看对不上事实的条数和延迟。改动教练、检索或提示词后，跑 `pnpm eval`（局面渲染和提问时机的改动它测不到，跑 `pnpm eval:games`，并同时跑改动前的版本对照，因为延迟随时段波动），与 [research/22](.scratch/tft-agent/research/22-llm-eval.md) 的基线比较。默认模型是 deepseek-flash 思考模式；用户已决定不用 v4-pro。

## 仓库

GitHub `tzrea1-Q/tft-master`，**已公开**（2026-12-05）。外部贡献走 CLA（`CLA.md`、`.github/workflows/cla.yml`，签署记录在 `cla-signatures` 分支）。本仓库的 git 提交邮箱是 GitHub noreply 地址，不要改回个人邮箱；在 GitHub 上 squash 合并时，作者邮箱由账号设置决定，所以用 `gh pr merge --squash --author-email <noreply 地址>` 合并，并在合并后核对（2026-12-07 为清掉个人邮箱改写过一次历史）。在 `main` 之外的分支上开发，完成一个切片就提交，经 PR 合入 `main`。
