# 官方小队规划器（Team Planner）快照 + 阵容码能否作为零接触状态通道（研究笔记）

> 对应票：[09-team-planner-export](../issues/09-team-planner-export.md)
> 调研日期：2026-12-03。所有下载文件仅存放在会话 scratchpad，没有放进仓库。
> 标注约定：**【一手】** = 官方公告、补丁说明、源码或仓库原文；**【推断】** = 基于一手材料的推理；**【未验证】** = 只有单一或间接来源，需要本机实测。

---

## 0. 结论速览

| 问题 | 结论 | 可信度 |
|---|---|---|
| 1. 国服虚幻客户端 S19 上有没有小队规划器 | **有**。国服 19.1 公告（2026-12-02）的修复项里写着「【小队规划器】中的弈子栏位在打开后不再闪现一帧白色」，18.5 公告也有两条规划器修复。快照按钮、阵容码复制和粘贴在虚幻客户端上**没有看到官方说明**。 | 规划器存在：【一手】；快照和复制按钮仍在：【未验证】 |
| 2. 能否从游戏里**导出/复制**阵容码到系统剪贴板，对局中能否用 | 大厅里的规划器有「复制阵容码」（14.22，2024-11）。对局中官方只明确写了**能粘贴**（2025 年的 13.7）；对局内能不能**复制**，官方文字有歧义，未实机核实。快照（14.4，2024-02）是「打开规划器 → 点快照 → 确认」，没写只能在大厅用。 | 大厅复制：【一手】；局内复制：【未验证】 |
| 3. 阵容码格式是否可解码，国服和国际服是否一致 | **可以解码，结构很简单**：`02` + 10 个槽位 × 3 位十六进制（`team_planner_code`，`000` 表示空）+ `TFTSet{N}`。S13 时是 `01` + 10 × 2 位十六进制。码里**只有弈子身份**，没有星级、装备、站位、备战席。DataTFT（以国服为主）用同一套编码生成「云顶阵容码」，金铲铲另有一套码。 | 格式：【一手（第三方源码 + 社区文档）】；国服与国际服一致：【推断，较强】 |
| 4. DataTFT 桌面助手的「快照 / 读取小队」怎么实现 | **不是官方规划器通道**。DataTFT 的「小队规划器」是它自己的规划器，状态由桌面宿主注入的 `window.datatftPlanner` 对象提供。它的「快照」按钮提示「备战时露出自己的棋盘 / 快照结果可能有误，可手动调整」，基本可以断定是**读屏识别**。它的阵容码方向是**往外写**：「复制阵容码」写入剪贴板，让玩家粘贴进游戏。 | 前端行为：【一手】；宿主读屏：【推断，较强】 |

**总判断**：官方快照 + 阵容码**可以**做成「玩家手动点几下 → 软件读剪贴板」的通道，软件本身不碰游戏，但价值有限：

1. 只有**场上弈子身份**（最多 10 个），没有星级、装备、备战席、站位、金币、等级、血量、商店；
2. 每次都要玩家在局内点 3–5 下（打开规划器 → 快照 → 确认 → 复制），会占用备战时间，没法做到实时；
3. 「局内能不能复制」以及「虚幻客户端还有没有快照按钮」都**要实机确认**。

它适合作为 CV 失败时的**兜底或校正输入**，或者「赛后/回合间手动同步」，不适合当主通道。

**意外发现，比本票问题更重要**：国际服虚幻独立客户端会把 `%LOCALAPPDATA%\TFT\Saved\Logs\TFTEoGStats.json` **每回合备战开始时重写一次**。文件里有 8 名玩家的 `boardPieces`（弈子、星级、装备）和血量，完全被动、只读文件。国服客户端的 Saved 目录也在 `%LOCALAPPDATA%\TFT\Saved`，但国服有没有这个文件、是不是每回合写，**未验证**。详见 §5，建议另开票实机核实。

---

## 1. 国服虚幻客户端上的小队规划器

### 1.1 官方功能时间线（国际服补丁说明 + 国服公告）【一手】

| 版本 | 时间 | 内容 | 来源 |
|---|---|---|---|
| 13.5 | 2023-03 | 规划器上线。国服公告写入口在「房间或【云顶之弈】主页标签的【寻找对局】按钮的左边有个头盔老哥的图标」，对局中可以打开同一图标查看 | 国服 13.5 公告 |
| 14.4 | 2024-02-21（国服 02-26） | **快照**：「【小队规划器】"快照"现在允许玩家们快速将他们场上的弈子们直接导入到【小队规划器】中，仅需点击一次按键！只需打开【小队规划器】，点击"快照"并确认即可！」 | Riot 14.4、国服 14.4 公告 |
| 14.22 | 2024-11（国服 11-06） | **阵容码**：「你可以从好友、喜爱的主播，或刚刚打败你的高玩那里复制并粘贴小队代码！粘贴的小队代码会自动填入小队规划器」；多队伍最多 20 套；弈子显示名称 | Riot 14.22、国服 14.22 公告 |
| 13.7（2025） | 2025-03 | 「For 13.7, we're adding the ability to copy and paste team codes into your Team Planner while in game」，补丁条目写的是 **"You can now Paste Team Codes into Team Planner while in game"** | Riot 13.7 (2025) |
| 13.8（2025） | 2025-04 | 规划器加撤销按钮 | Riot 13.8 (2025) |
| 18.5 | 2026-10 | 修复「保存队伍后小队规划器窗口异常」「终结特效期间小队规划器无法关闭」（**虚幻引擎赛季**） | Riot 18.5；国服 18.5 公告 |
| 19.1 | 2026-12-02 国服公告 | 「【小队规划器】中的弈子栏位在打开后不再闪现一帧白色」 | 国服 19.1 公告 |

另外，Riot「Follow the Fix」页面上有虚幻版规划器的待办：「Team Planner - cleaner layout」（Pending）、「help tooltip appears in the wrong place」（Pending），以及 18.5 已修的「recently-active team sorting」。这说明规划器（含多队伍）在虚幻版里仍在维护。【一手】

### 1.2 结论
- **国服 S19 虚幻客户端有小队规划器**【一手：国服 19.1 公告】。
- 虚幻版是否保留「快照」按钮、「复制/粘贴阵容码」按钮：18.6（独立客户端首发）和 18.7 的补丁说明、Unreal 迁移 FAQ、2026-11-02 开发者博客都**没有提到**。开发者博客只说以后要在结算界面加「分享阵容和阵容码的新方式」。**未找到官方确认，需实机核实**【未验证】。
- 入口和步数（按旧客户端和补丁说明推断）：局内点规划器图标 → 点「快照」→ 确认（3 下）；如果要导出，再点「复制」（第 4 下）。新客户端的按钮位置 Riot 没写【推断】。

---

## 2. 能否从游戏里导出阵容码到剪贴板

- **大厅（客户端）规划器**：14.22 起可以「Copy and Paste Team Codes」【一手】。第三方项目 Amberstone（国际服独立客户端，2026-10/11 实测）的探针文档把「the operator's own Copy button in the client planner」当成取得官方阵容码的方法，并列出 LCU 路由 `POST /lol-tft-team-planner/v1/sets/{set}/team-code/{team}`、`/lol-tft-team-planner/v1/team-code/clipboard/{set}`。从命名看，客户端自己有「把阵容码写进剪贴板」的能力【一手（第三方文档），路由行为未验证】。
- **对局中**：官方只明确说了**能粘贴**（13.7 条目原文是 "Paste"）。开发者说明里的 "copy and paste team codes into your Team Planner while in game" 指的是「从别处复制后粘贴进来」，**不能当作局内有复制按钮的证据**。TFTSense 攻略也只写了「Copy the code from the planner」，没区分大厅和局内【未验证】。
- **快照能否在对局中用**：14.4 说明是「从场上导入」，本来就是对局中的功能【一手】。
- **局内快照 → 大厅 LCU 能否读到**：Amberstone 观察到 `TFT.log` 里有 `TFTPlannerSubsystem` 的「Player TeamPlanner data saved」（一局 7 次）和「Data received」（1 次）。这说明局内编辑会保存，可能同步到客户端或服务器；但局内改动能否被 LCU `GET /lol-tft-team-planner/v1/sets/dirty` 读到，它自己也标为 UNMEASURED【未验证】。如果能读到，玩家只需「快照 + 确认」，软件读本地 LCU，不需要剪贴板。但读 LCU 算不算「接触客户端」要按 01 号票的合规口径另行判断。
- **旧版 WeGame 先例**：2024-03 国服公告介绍 WeGame 云顶之弈助手的「小队规划器一键应用」：「将自动完成小队规划器阵容的填充……注：一键应用功能，需要在游戏小队规划器中打开左上角的配置能力」。这说明腾讯官方助手当时是通过客户端接口**写入**规划器（方向是往游戏里写，不是读）【一手】。

---

## 3. 阵容码格式

### 3.1 结构【一手】
- **S13 及以前**（bangingheads gist，2024-11）：`01` + 10 × 2 位十六进制 + `TFTSet13`。弈子 ID 的取法是：把该赛季弈子按 `character_id` 字母序排序后的序号（从 1 开始），`00` 表示空，空位会被挤到末尾。
- **之后的赛季**（DataTFT 前端 `bootstrap-*.js` 的编码函数，以及 `teamCode-*.js` 的解析正则）：
  - 编码：每个弈子的 `tftCode` 依次拼接，补 `0` 到 30 位；S13 用 `"01"+r+"TFTSet13"`，其余赛季用 `"02"+r+"TFTSet"+N`；特殊模式有 `TFTSet7_Stage2_Revival`、`TFTSet4_Act2`。
  - 解析正则：`/^02([0-9a-fA-F]{30})(?:TFTSet(\d{1,2}(?:\.\d)?)|None)$/`，未写赛季时默认是 `"19"`，所以已经适配 S19。
- **弈子编号来源**：CommunityDragon `tftchampions-teamplanner.json` 里每个弈子有 `team_planner_code` 字段（例：`DA_Gromp18_AP` → 1026 = `0x402`）。实测 latest/pbe 都只有 `TFTSet17`（0–104）和 `TFTSet18`（1001–1085），**没有 S19**，与 03 号票的结论一致。Amberstone 的 Set 17 探针确认 `code[2:5]` 就是单个弈子 `team_planner_code` 的十六进制，`000` 表示空。
- **LCU 数据模型**（fast_lol_client 由 LCU schema 生成的结构体）：`LolTftTeamPlannerTeamPlan { champions: [{championId}], setName }`。**只有弈子 ID 列表**。

### 3.2 码里有什么、没有什么
- 有：最多 10 个弈子身份、赛季标识。
- **没有**：星级、装备、站位、备战席、强化符文、金币、等级等【一手：编码函数和数据模型都只含弈子 ID】。
- 快照只导入**场上**弈子（「from their field」），不含备战席【一手】。

### 3.3 国服与国际服是否一致
- DataTFT 以国服为主，复制时让用户选「云顶阵容码 / 金铲铲阵容码」（`r!="CN"` 时直接给云顶码）。云顶码用上面的 `02…TFTSet{N}` 格式，说明**国服 PC 云顶和国际服用同一种编码**；金铲铲（手游）是另一套码【一手 + 推断】。
- S19 弈子的 `team_planner_code` 数值表还没有公开来源（CDragon 缺 S19）。可以从 DataTFT 的赛季数据（`tftCode` 字段）或实机复制一个码来反推【未验证】。

---

## 4. DataTFT 桌面助手等工具的「快照 / 导入小队」实现

### 4.1 DataTFT（前端 JS 一手审阅：`/assets/ShopPlanner-CE-H-HAM.js`，路由 `/desktop/shop-planner`）
- 页面依赖宿主注入的 `const Ks = window.datatftPlanner`。不在桌面助手里打开时会显示「请在 DataTFT 桌面助手中打开小队规划器。」【一手】
- 「读取小队」= `datatftPlanner.init()`，超时 5 s，报错文案是「读取小队超时，请重新加载。」「没有读到小队，请重新加载。」读的是**助手自己保存的小队**（有新建、重命名、删除、激活、多套方案），不是游戏的规划器【一手 + 推断】。
- 所有操作都走 `datatftPlanner.change({action})`，action 有 `board`（快照）、`copy`、`paste`、`target`、`equipment`、`smeech`、`recommendation`、`new`、`rename`、`delete`、`activate`、`clear`【一手】。
- 「快照」(`action:"board"`) 的提示文案是「备战时露出自己的棋盘」「快照结果可能有误，可手动调整」。另有「识别到装备或小队中有弈子后可检索」「本局装备」。**需要露出棋盘、结果可能有误**，说明它是宿主程序**截屏识别**，不是官方快照或阵容码（官方快照不会有识别误差）【推断，较强】。
- 「复制阵容码」成功提示「阵容代码已复制」；「粘贴阵容码」监听网页 `paste` 事件，用正则 `02[\da-f]{30}(TFTSet…|None)` 匹配，提示「阵容码已导入」。方向是**把 DataTFT 的方案送进游戏规划器**，或者把别人的码导进助手，**不是从游戏读状态**【一手】。
- 宿主是什么技术（截屏 API 等）：JS 里没有 Tauri、Electron、Overwolf、WebView2 等标识，`/desktop-assistant` 路由已重定向到首页，下载页找不到【未验证】。

### 4.2 其他工具
- **WeGame 云顶之弈助手（腾讯官方，2024）**：「小队规划器一键应用」是往游戏规划器**写**阵容，需要在规划器左上角开启「配置能力」【一手，国服公告】。
- **Amberstone（国际服，第三方）**：方向同样是把阵容写进规划器（剪贴板复制码，或 LCU `/sets/{set}/teams/{team}/import`），并计划测「局内规划器改动能否被 LCU 读到」。读对局状态则用 `TFTEoGStats.json` 加视觉【一手】。
- **「python懒人智能」悬浮窗**：02 号票记录它有「导入小队」。这次没找到源码，实现方式**未验证**。从同类工具看，大概率也是「导入攻略阵容到规划器」或读屏【推断，弱】。
- **没有找到任何工具是靠「玩家在局内快照 + 复制码 → 工具读剪贴板」来获取对局状态的**【一手（检索结果为空），不代表不存在】。

---

## 5. 相关发现：`TFTEoGStats.json` 本地文件（建议另开票）

- Amberstone `docs/TFT_PROGRAM.md` 和 `tft/sources/eog_file.py`（2026-10/12，国际服独立客户端 `TFTClient-Win64-Shipping.exe`）声称做过实测：`%LOCALAPPDATA%\TFT\Saved\Logs\TFTEoGStats.json` **每回合备战开始时重写一次**，包含 8 名玩家的 `health`、`ffaStanding`、`boardPieces[{championName, starLevel, itemNames[], price}]`。没有站位，没有备战席，`augments` 为空【一手（第三方实测），未经官方确认】。
- 相反的证据：defu2005/TFT 认为「写入时机未确认」；mactician 在 Android 客户端上看到该文件是赛后产物。手游和 PC 可能不同【一手（第三方）】。
- 国服：Hextech-Helper 源码确认国服 `TFTTencentClient-Win64-Shipping.exe` 的设置目录也是 `%LOCALAPPDATA%\TFT\Saved`，日志是 `Saved\Logs\TFT.log`。但国服是否也写 `TFTEoGStats.json`、是否每回合写，**没有来源**【未验证】。
- 如果国服确实每回合写这个文件，它在星级、装备、对手棋盘、零点击这几方面都明显强于规划器快照，而且只读本地文件，不截屏、不碰进程。是否算合规的「接触客户端」，要按 01 号票的口径判断。**建议地图新增一张票：国服本机实测 `TFTEoGStats.json` 是否存在及写入时机。**

---

## 6. 待实机核实清单

1. 国服 S19 局内规划器有没有「快照」按钮，有没有「复制阵容码」按钮（大厅、局内分别看）。
2. 局内复制阵容码是不是写进 Windows 系统剪贴板（Ctrl+V 到记事本验证）。
3. 局内快照或编辑后，大厅 LCU `GET /lol-tft-team-planner/v1/sets/dirty` 能否马上读到。
4. S19 弈子 `team_planner_code` 表（复制一个已知阵容的码来反推，或者读 LCU `tftchampions-teamplanner.json`）。
5. `%LOCALAPPDATA%\TFT\Saved\Logs\TFTEoGStats.json` 在国服是否存在，每回合是否更新。

---

## 来源

- Riot 14.4 补丁说明（Snapshot）：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-4-notes/
- Riot 14.22 补丁说明（Team Codes / Multi-team）：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-22-notes
- Riot 13.7 (2025) 补丁说明（局内粘贴）：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-7-notes-2025 （文本经 https://dtcl.vnggames.com/en-us/news/game-updates/teamfight-tactics-patch-13-7-notes-2025 读取）
- Riot 13.8 (2025) 补丁说明（撤销）：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-8-notes-2025
- Riot 18.5 补丁说明：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-5/
- Riot Follow the Fix：https://followthefix.teamfighttactics.leagueoflegends.com/en-us/
- Riot 开发者博客 2026-11-02：https://teamfighttactics.leagueoflegends.com/en-us/news/dev/new-client-set-19-tease-and-compensation-rewards/
- Riot Unreal 迁移 FAQ：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/faq-tft-unreal-migration ；https://support.riotgames.com/en-us/tft/client/tft-unreal-engine-migration-faq
- 国服 13.5 公告（规划器上线和入口）：https://lol.qq.com/gicp/news/662/37023585.html
- 国服 14.4 公告（快照）：https://lol.qq.com/gicp/news/662/37042923.html
- 国服 14.22 公告（小队代码）：https://lol.qq.com/gicp/news/662/37054147.html
- 国服 WeGame 云顶助手「小队规划器一键应用」（2024-03-20）：https://lol.qq.com/gicp/news/662/37044047.html
- 国服版本公告列表和正文接口（18.5、19.1 公告的规划器修复）：https://apps.game.qq.com/cmc/cross?serviceId=3&tagids=1983&limit=30&source=glzx&typeids=1 ；正文 https://apps.game.qq.com/cmc/zmMcnContentInfo?serviceId=3&source=glzx&type=0&docid=6323774165689066645 （19.1）、docid=5549323837524418858（18.5）
- 阵容码格式 gist（bangingheads，2024-11-21）：https://gist.github.com/bangingheads/243e396f78be1a4d49dc0577abf57a0b
- CommunityDragon `team_planner_code`：https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/tftchampions-teamplanner.json
- DataTFT 前端：https://www.datatft.com/assets/ShopPlanner-CE-H-HAM.js ；https://www.datatft.com/assets/teamCode-W8jOjOJw.js ；https://www.datatft.com/assets/bootstrap-DC8MKmA4.js （文件名带构建哈希，以后会变）
- LCU 规划器接口（由 schema 生成）：https://github.com/gqsnt/fast_lol_client/blob/HEAD/crates/plugin_lol_tft_team_planner/src/lib.rs
- Amberstone（国际服独立客户端实测、规划器探针、TFTEoGStats）：https://github.com/Remus3/Amberstone/blob/HEAD/docs/TFT_PROGRAM.md ；https://github.com/Remus3/Amberstone/blob/HEAD/tools/gated_tft15_planner.py ；https://github.com/Remus3/Amberstone/blob/HEAD/tft/sources/eog_file.py
- defu2005/TFT 数据源说明：https://github.com/defu2005/TFT/blob/HEAD/docs/data-sources.md
- mactician（Android）探针：https://github.com/tweet9ra/mactician/blob/HEAD/docs/tft-live-context-probe-2026-09-14.md
- Hextech-Helper（国服路径）：https://github.com/WJZ-P/TFT-Hextech-Helper/blob/HEAD/src-backend/utils/GameConfigHelper.ts ；https://github.com/WJZ-P/TFT-Hextech-Helper/blob/HEAD/src-backend/utils/TftLogWatcher.ts
- TFTSense 攻略（二手，仅作线索）：https://tftsense.gg/study-hall/tft-team-planner/ ；https://tftsense.gg/study-hall/tft-new-client-release-date/
