# 正式开发计划（M1 起步）

> 承接 [MVP 规格](mvp-spec.md)。规格回答「做什么」，本文件回答「按什么顺序做、每一步怎样算做完」，以及新会话怎么接手。

## 1. 两条并行线

| 线 | 会话 | 内容 | 依赖 |
|---|---|---|---|
| **A 开发** | 新的开发会话 | M1 的切片 S0–S7（见第 2 节） | 无，可以立刻开始 |
| **B 实测** ✅（2026-12-07） | 新的 Windows 实测会话 | [19 Windows 实机技术验证](../.scratch/tft-agent/issues/19-windows-tech-validation.md)，同时扩充回归评测集。三轮共 10 局已完成（2026-12-07），评测集加了 18 个带商店的局面（11–28），7 项都有结论，M2 的前置条件已满足。交给线 A 的修复已在 S11 完成 | 用户在 Windows 上打 2–3 局 |

B 只卡 M2，不卡 M1，现已完成。B 采到的新对局可以随时放进 A 的回放 fixture 和评测集。

## 2. M1 切片（第 1–4 周）

按 **tracer bullet** 推进：先让一条最细的端到端链路跑通，也就是「回放对局 → 状态 → 引擎 → UI → 教练」，再逐层加厚。前五步（S0–S4）在 Mac 上就能完成，用的是 `data/games/` 里已有的两局录制数据。引擎和状态模型用 TDD（`tdd` skill）。

| 切片 | 内容 | 完成标准 |
|---|---|---|
| **S0 脚手架** ✅（2026-12-05） | pnpm workspace：`apps/desktop`（Electron 主进程）、`packages/web`（Web UI，桌面与第二屏共用）、`packages/core`（状态模型、引擎）、`packages/data`（数据库同步）、`packages/coach`（LLM）；TypeScript、vitest、eslint；GitHub Actions 在 macOS 上跑测试，在 Windows 上打安装包 | CI 两个 job 都是绿的；Windows 安装包能装、能启动出一个空窗口 |
| **S1 对局文件与回放** ✅（2026-12-05，代码在 `packages/gamefiles`；回合编号如 2-1 尚未推算，留给 S3） | 解析 `TFTEoGStats.json`（只取自己的数据）与 `TFT.log`（阶段标记、买入事件，UTC 转本地时间）；**回放适配器**按时间线重放 `data/games/<局>/`；**匿名化工具**负责生成可以提交的 fixture，抹掉其他玩家的名字和 PUUID | 回放第 2 局得到的每个备战阶段的场上弈子，与 `.scratch/tft-agent/tools/analysis/game_timeline.py` 的输出逐帧一致；fixture 里只剩自己的数据 |
| **S2 数据库同步** ✅（2026-12-05，见 `packages/data`；7 级商店概率有分歧，待游戏内复核） | 拉取 `chess/race/job/equip/hex.js`，归一化成弈子、羁绊、装备、海克斯模型，按版本缓存到用户数据目录（不进仓库）；从官方阵容 JSON 抽出**解锁条件**；建立 S19 的商店概率与卡池配置，并**核实数值**，来源写进配置 | 离线时用缓存也能启动；扎克、薇恩、派克的解锁条件可以查到；配置里写明每个数值的来源 |
| **S3 状态模型** ✅（2026-12-05，`packages/core/src/state`；回合编号也在这里推算） | 三层来源合并（[21](../.scratch/tft-agent/issues/21-game-state-model.md)）：同一阶段内录入优先、跨阶段取较新来源；备战席标「已确认 / 推断 / 去向未知」；过期规则 | 单元测试覆盖 21 号票的全部规则，包括「德莱文 2★ 场上消失 → 去向未知」这个真实案例 |
| **S4 引擎 v0** ✅（2026-12-05，`packages/core/src/engine`） | 羁绊计数、阵容匹配（前 3 名）、散件合成与「给谁」（受 `chessRole` 定位约束）、**动作合法性校验**（装备槽已满、弈子不在、星级算错） | 校验器能拦下 22 号票里不思考模式犯的错（给满装的薇恩加装备）；在 10 个回归局面上，引擎输出与 07 上下文包里的「引擎输出」一致 |
| **S5 UI A** ✅（2026-12-05，`packages/web` + `apps/desktop/src/server.ts`；回放刷新已在 Chrome 里验证；T1/T2 用操作次数代替秒数测试，秒数待真人实测） | 把 [录入原型](../.scratch/tft-agent/prototypes/entry-ux-prototype.html) 的 A 布局移植成正式组件；通过 WebSocket 接收状态；买入提示逐条 ✓/✗；**一键删除已卖出的弈子**；第二屏用同一页面 | 回放第 2 局时，界面随阶段推进刷新；完成 T1 确认买入约 2 秒、T2 补录约 5 秒 |
| **S6 教练** ✅（2026-12-05，`packages/coach` + `apps/desktop/src/coach.ts`；`pnpm eval` 结果见 [research/22](../.scratch/tft-agent/research/22-llm-eval.md) 的「S6 复测」） | 把 [run_eval.py](../.scratch/tft-agent/prototypes/llm-eval-22/run_eval.py) 的检索切片和系统提示移植到 `packages/coach`；流式输出；BYOK 设置界面，key 用 safeStorage 加密保存（开发时读 `~/.config/tft-master/llm.env`）；LLM 建议先过 S4 的校验器；**`pnpm eval`** 在 10 个局面上复现 22 号票的数字 | `pnpm eval` 报告 deepseek-flash 思考模式的延迟和格式合规，与 [research/22](../.scratch/tft-agent/research/22-llm-eval.md) 同一量级；校验器命中次数会记录下来 |
| **S7 对局记录** ✅（2026-12-05，`packages/record` + `apps/desktop/src/recorder.ts`；导出用 `pnpm --filter @tft-master/record export-game`） | 用 SQLite 每个备战阶段存一帧（[12](../.scratch/tft-agent/issues/12-review-and-game-record.md)）：合并后的状态、原始快照、助手输出、日志事件；支持匿名化导出 | 回放一局后能按阶段取回任意一帧；导出文件里没有其他玩家的身份信息 |
| **S8 实时对局文件** ✅（2026-12-05，S0–S7 之外补的切片：`packages/gamefiles/src/live.ts`） | 对局中跟随客户端写的 `TFT.log`（按字节偏移追读，只解码完整的行）和 `TFTEoGStats.json`（变化时重读，读到写了一半就下次再读），快照等到对应的备战阶段日志行之后再交给状态模型；每次读都是打开、读完、关闭。Windows 默认跟随 `%LOCALAPPDATA%\TFT\Saved\Logs`，`--live-dir` 可改；`--coach-auto` 让回放时也自动提问 | 模拟客户端按时间写出第 2 局的文件，实时来源得到的每个回合的场上与回放一致 |
| **S9 界面改版** ✅（2026-12-06，`packages/web`；三版草图见 [assistant-ui-prototype.html](../.scratch/tft-agent/prototypes/assistant-ui-prototype.html)，用户选 A） | 按 Windows 实测反馈把一个长窗口拆成对局、阵容、棋子、设置四页，指令和理由占主位；宽窗三栏；备战席最多 9 个，买入提示改成至多问一句；Windows 上去掉默认菜单栏 | 420×760 下对局页不用滚动就能看到指令、理由和阵容进度；回放第 2 局时备战席不超过 9 个 |
| **S10 教练超时保护** ✅（2026-12-06，`packages/coach/src/answer.ts`） | 思考 15 秒没出字就并行发一次不思考的请求，先出字的胜出；45 秒放弃，可一键再问；对局记录存下每次回答的耗时和是否快速回答 | 真实调用 10 个局面都在 20 秒内给出校验过的回答（实测最长 19.5 秒） |
| **S11 提问时机** ✅（2026-12-07，`packages/core/src/state`、`apps/desktop/src/coach.ts`） | 日志的阶段标记原来读反了（备战中显示战斗，回合慢一拍），改正；战斗中提前准备下一回合的建议，备战开始时显示；超时按备战剩余时间算；校验拦「转移已穿戴的装备」；第二屏只给手机打得开的地址 | 12 局录制、314 个备战阶段：279 个（89%）一开始就有准备好的建议，没有一次显示错回合；158 条实战回答里拦下 31 条做不到的转装备建议 |
| **S12 屏幕识别**（`packages/vision`、`apps/desktop/src/screen`） | 游戏在前台时，每 1.5 秒看一次回合编号和底栏，读出金币、等级、经验、商店 5 格；进状态模型、教练的局面、「棋子」页和对局记录；设置里可关闭；安装包带上 OCR 模型 | 本地 603 张截图（481 张有 HUD）与 19 号票的读数一致；CI 在装好的 Windows 包里截屏并识别一次；实机打一局，界面上的金币、等级、商店与游戏一致 |
| **S13 逐格指令**（`packages/core/src/engine`：`shop.ts`、`odds.ts`、`economy.ts`、`needs.ts`；规则在 `packages/data/config/s19.json` 的 `strategy`） | 商店每格 ✓/✗ 加一个词的理由，点开看概率和期望花费；一句运营建议（升级、搜牌、存钱、保血）；锁定目标阵容；教练的局面带上这些 | 引擎 100ms 内出结果（实测 3ms 内）；12 局录制的 481 个商店里，玩家实际买的 117 张有 81 张（69%）也是引擎建议买的；11–28 号局面的教练延迟和格式与改动前持平 |
| **S14 攻略库 v1** ✅（2026-12-07，`packages/data/src/library.ts`；设计见 [23](../.scratch/tft-agent/issues/23-guidance-and-strategy-library.md)） | 官方阵容的开局条件、选秀散件、专属海克斯；按节奏（追三星、速升 8、速升 9）的升级曲线；掌盟统计评强度，每天一次；用户自己的攻略（[格式](own-guides.md)） | 专属海克斯的阵容不再自动推荐（原来占前三阶段的 33%）；10 局录制的 481 个商店里，与玩家实际购买的一致率不变（81/117）；教练的延迟和格式与改动前持平 |
| **S15 一局一个计划** ✅（2026-12-08，`packages/core/src/engine/plan.ts`、`unlocks.ts`；设计见 [23](../.scratch/tft-agent/issues/23-guidance-and-strategy-library.md)） | 路线打分与计划状态（观望 → 倾向 → 已定），换路线要明显更好；解锁进度和存钱解锁；「对局」页顶部的计划条和「这回合」；教练按同一个计划说话 | 回放 12 局录制：平均每局换路线 1.25 次（原来 4.83 次），最多 2 次；有屏幕数据的对局逐回合检查，没有前后矛盾的节奏 |
| **S16 教练全程跟着计划走** ✅（2026-12-08，`packages/coach/src/focus.ts`；`pnpm eval:games` 结果见 [research/22](../.scratch/tft-agent/research/22-llm-eval.md) 的「S16」） | 每个备战阶段一个任务（留牌、海克斯、选秀、运营、解锁、大搜、稳血、收尾）；换路线只在 3-2、4-2、4-5，教练可以建议、由玩家点按钮换；提前准备的建议按下一回合的局面算；`pnpm eval:games` 用录制的对局走完整管线 | 4 局录制、111 次回答：目标阵容平均每局换 1.5 次；首字中位从 10.1 秒降到 7.6 秒，格式合规不变（102/111） |
| **S17 时刻卡** ✅（2026-12-08，`packages/core/src/engine/moments.ts`、`packages/web/src/moments.tsx`、`formation.tsx`） | 海克斯优先级、选秀先抢什么、大搜搜谁和停手条件、攻略里的站位图；教练的局面带上海克斯卡和选秀卡，说法一致 | 12 局录制：36 个海克斯回合、50 个选秀前的回合，备战开始的那条消息里就有卡片；进入新阶段时引擎计算不到 1 毫秒。教练评测只跑完一部分（见 [research/22](../.scratch/tft-agent/research/22-llm-eval.md) 的「S17」） |
| **S18 攻略库单一来源** ✅（2026-12-08，`packages/data/src/library.ts`、`packages/web/src/guide.tsx`；设计见 [23](../.scratch/tft-agent/issues/23-guidance-and-strategy-library.md) 的「S18」） | 有本机攻略就只用本机攻略，去掉掌盟统计和与官方阵容的合并；攻略带上前期站位、阵容码、装备（含神器、光明装、转职）、升级回合；「阵容」页浏览全部攻略 | 攻略文件夹里的每一项都能在页面上看到；12 局录制：平均每局换路线 1.42 次（改动前 1.58 次） |
| **S19 对局页的编排** ✅（2026-12-09，`packages/web/src/coach.tsx`、`app.tsx`、`plan.tsx`） | 教练的指令放到最上，引擎的「这回合」列在它下面，教练没想好时引擎先说；备战阶段折叠理由和攻略打法，战斗时展开；去掉重复的「下一步」和搜牌提示；「设置」页能打开攻略文件夹、不重启重新读取 | 用一局录制逐回合截图：备战时商店不再被挤出 420×760 的窗口；同一件事只出现一次 |
| **S20 前期推荐度** ✅（2026-12-09，`packages/core/src/engine/recommend.ts`、`kinds.ts`、`packages/web/src/plan.tsx`、`augments.tsx`；设计见 [24](../.scratch/tft-agent/issues/24-early-route-recommendation.md)） | 开局条件结构化；追三星和过渡两类阵容分别算推荐度，前期给推荐列表、可选可锁，不再显示「倾向 / 已定」；海克斯点选录入 | 12 局录制（没有海克斯和装备栏数据）：终局阵容进入推荐前 3，2-5 时 3 局（改动前 3），3-2 时 6 局（4），4-2 时 10 局（11）；平均每局换目标 1.75 次（1.5），多出的几次多是第 4 阶段换到终局阵容；主 C 有对子时追三星阵容就出现 |
| **S21 装备栏识别** ✅（2026-12-09，`packages/vision/src/bench.ts`、`png.ts`；设计和结果见 [24](../.scratch/tft-agent/issues/24-early-route-recommendation.md)） | 截装备栏，按图标识别散件和成装，作为过渡阵容的输入 | 12 局 603 张截图：装备栏在不在 603/603，5590 格（空格和有图标的装备）全对，另有 40 格是腾讯没有图标的道具，读作「其他」；每帧 3.6 ms（含读件数）。标注是逐张核对识别输出得来的，不是独立标注。回放时把截图里的装备栏接进推荐度，终局阵容进前 3 的局数反而少了（3-2：6→3，4-2：10→8），样本小、录制里没有海克斯，留到实打再看 |
| **S22 试玩修正** ✅（2026-12-09；设计和结果见 [25](../.scratch/tft-agent/issues/25-first-playtest-fixes.md)） | 本局结束就清空，只留名次，新日志即新一局；商店分必买 / 可买 / 不买，开局强按攻略比例、过渡只看推荐靠前的几套；自动留存关键截图（备战开始、海克斯回合、认不出的装备栏），只在本机 | 12 局录制每个商店标买的格数：1 阶段 2.36→1.73（必买 0.18），2 阶段 2.13→1.13（必买 0.08）；局后清空和截图由单测覆盖，截图要实打验证 |
| **S23 海克斯识别** | 选海克斯时读 3 张卡的名字，标出对推荐阵容有用的；选完只在这 3 个里点一下 | 等用户交来选海克斯界面的截图后定 |

**S0 完成后公开仓库** ✅（2026-12-05 已公开。历史扫描未发现玩家名、PUUID 和 key；提交作者邮箱改写为 GitHub noreply，为清除旧 PR 引用里的邮箱，仓库删除后同名重建；研究笔记按默认保留）：

- **时机与理由**：
  - issue 14 定的是「写代码的第一天公开」，S0 就是第一次提交代码。
  - 公开时仓库里已经有能构建的工程、跑通的 CI 和 Windows 安装包，规划过程作为附带材料。
  - 拖到 M1 之后再公开，前期提交历史的展示价值会打折。
- **公开前的步骤**（按顺序做）：
  1. 配置 CLA Assistant，并加上 `CONTRIBUTING.md`，说明需要签 CLA，以及 `data/` 和腾讯素材不进仓库。
  2. 扫描**全部提交历史**（不只是当前文件），确认没有玩家名、PUUID 和 key。公开以后历史就收不回来了。
  3. 请用户复核研究笔记里关于掌盟未公开接口请求方式的部分（[research/03](../.scratch/tft-agent/research/03-data-sources.md)、[research/20](../.scratch/tft-agent/research/20-strategy-sources-freshness.md)）。默认保留，因为正式代码里本来就会有这些调用，删掉文档也藏不住。
  4. 向用户汇报以上结果，**等用户确认后**再执行 `gh repo edit tzrea1-Q/tft-master --visibility public --accept-visibility-change-consequences`。

**M1 演示**：在 Mac 上回放第 2 局。界面逐阶段刷新，教练在约 10 秒内给出方向和理由，可以追问；结束后数据库里有完整的对局记录。到 M1 末，再在 Windows 上实机跑一局（需要 B 线的结论）。

- ✅（2026-12-05，Mac）：`serve --replay game2 --speed 2 --coach-auto`，在 Chrome 里看了 1-1 到 2-4。每个备战阶段自动给出方向，多数在 6–8 秒内出指令（2-2 那次 28 秒，拖进了战斗阶段）；追问「下个阶段该升级还是D牌？」约 5 秒出答案；记录库里每个备战阶段一帧，教练回答都挂在提问的那一帧上。演示中发现并修复：选秀回合（x-4）会把 x-3 那一帧的回合编号改掉。
- ✅（2026-12-06，Windows 实机）：用 CI 安装包实打 6 局，实时来源全程正常：158 个备战阶段每个都记下一帧（带原始快照），教练每个阶段都自动给出回答，无报错；3 次后台重写。实测发现并修复：
  - 客户端在开局前和每局结束后都会把 `TFTEoGStats.json` 覆盖成一份空文件（下一局的 gameId，所有人名次和血量都是 -1、没有棋子）。原来它会被当成终局快照，把最后一帧和名次改成 -1（6 局里 5 局受影响）；现在跳过这种空文件，也不让它顶掉还在等待的终局快照。终局快照不再等备战阶段行（结束后不会再有）。
  - 客户端会把「结束」日志行（上报 EOG 数据）重复写 1–3 次，现在只算一次。
  - 更正（2026-12-07）：这 6 局里教练其实都是在**进入战斗时**提问的，因为阶段标记读反了，S11 已修。12-05 到 12-07 的记录里，事件 `phase` 的值是刚**结束**的阶段（S11 起改名 `phaseEnd`，含义不变），帧从进入战斗时算起。
  - 观察：实战中 21/158 条指令超过 30 字（评测集 10/10 合格），后续收紧提示词时再看。

## 3. 建议的会话节奏

- **一次会话做一个切片**。会话开始先读 `CLAUDE.md` 和本文件，结束时提交并推送，然后在本表对应行标注完成。
- 切片之间的决定要写成 ADR 或补进 MVP 规格（`domain-modeling` skill），不要只留在会话里。
- 每次改动教练或检索部分，都跑一次 `pnpm eval`；改动局面渲染或提问时机，跑 `pnpm eval:games`（前者的局面是固定文本，测不到）。结果变差就不合并。

## 4. 开新会话时可以直接粘贴的开场白

**开发会话（线 A）**：

```
在 ~/develop/tft-master 开始 TFT Master 的正式开发。先读 CLAUDE.md、docs/mvp-spec.md 和 docs/dev-plan.md，然后从 dev-plan 第 2 节的 S0 脚手架开始。完成标准以 dev-plan 表格为准；做完一个切片就提交并推送，再停下来和我确认下一个切片。
```

**Windows 实测会话（线 B）**：

```
在 ~/develop/tft-master 处理 Windows 实机验证（.scratch/tft-agent/issues/19-windows-tech-validation.md）。我会附上 tft-validate.ps1 跑出来的 zip（和掌小盟截图，如果有）。先读 CLAUDE.md 和 docs/dev-plan.md 第 5 节，然后按那里的步骤分析数据、写出 19 号票的结论，并把带商店截图的新局面加入回归评测集。
```

## 5. Windows 实测（线 B）的步骤

**用户在 Windows 上**：
1. 把 `.scratch/tft-agent/tools/tft-validate.ps1` 拷到 Windows。游戏设为窗口化或无边框，不要用独占全屏。
2. 排队前运行 `powershell -ExecutionPolicy Bypass -File .\tft-validate.ps1`，然后把弹出的小窗口最小化。
3. 对局中，在 2-1~2-5、3-2、4-1 等关键回合，**在游戏处于前台时**按 Ctrl+Alt+S。可以顺便用手机截掌小盟同一回合的建议，用来扩充评测集。
4. 打完等约 30 秒，在控制台按 Ctrl+C，把桌面上生成的 `tft-validate-<时间>.zip` 带回 Mac。留意两件事：ACE 有没有弹窗，助手窗口在前台时游戏有没有明显变卡。
5. 可选：不开游戏，加 `-Lan` 参数运行一次，用同一 Wi-Fi 下的手机打开控制台给出的网址。
6. 这个脚本还没在真机上跑过。第一次运行如果报错，把控制台截图带回来。

**实测会话里（Mac）**：
1. 把 zip 解压到 `data/games/<日期>-gameN/`。这个目录被 git 忽略，因为里面有其他玩家的名字。
2. 根据 `info.txt` 里的 SUMMARY 和各个 CSV 回答 19 号票的 7 项：
   - 截屏会不会黑屏、耗时多少；
   - 游戏失焦后是否还在渲染；
   - 热键能不能用、能不能把助手切到前台；
   - EoG 文件的写入方式；
   - 读文件时有没有 IO 错误；
   - 第二屏网页能不能打开；
   - ACE 有没有反应（用户口述）。
3. 用 `captures/*_phase.jpg` 和 `*_hotkey.jpg` 在 Mac 上跑 PP-OCRv5 mobile（ONNX），测金币、等级、商店 5 格的识别耗时和准确率。
4. 写出 19 号票的 Answer；按需更新 [MVP 规格](mvp-spec.md) 第 8 节的风险表，以及地图的「Decisions so far」。
5. 用这几局的数据和截图生成新的回归局面（带商店），加入评测集，用来测逐格指令。
