# 云顶之弈辅助工具竞品格局：能力与空白

> 调研日期：2026-12-03。对应票：[02-competitor-landscape](../issues/02-competitor-landscape.md)
> 标记约定：**[一手]** 官方页面、文档、应用商店更新日志、源码或前端代码；**[二手]** 攻略站、媒体或第三方介绍；**[未核实]** 只有营销文案或间接证据，需要实机确认。

## 结论速览

1. **(a) 局势感知的阵容推荐，已经有人做了，国服官方也在做。**
   - 腾讯「掌上英雄联盟」上线了「云顶 AI 实时对局助手」：按实时局势推荐阵容、拿牌、装备和海克斯，并能指导转阵 [二手]。App Store 2026-11-18 的更新日志写着「云顶助手优化，装备分配更精准」[一手]。
   - DataTFT 的桌面助手里有「小队规划器」：用快照导入当前棋盘，算出「改动最少」的推荐阵容，给出补入/下场建议和装备推荐 [一手，依据是前端代码字符串]。
   - 国际服也有：TFTSense（读屏后自动挑最贴合当前棋盘的阵容，给商店 BUY/SKIP 标签）、MetaBot（转型规划、装备优化）、Mobalytics Plus（"Personalized Comp Recommendations Based on Champs/Items"）。
   - **所以「按当前弈子/装备算最易成型阵容」本身不是空白，属于确定性引擎层面的同质化能力。**
2. **(c) 可对话、可解释，国际服已经有成熟商用实现，国服 PC 还没有确认的成熟产品。**
   - TFTSense 的 Coach Chat：用户自带 Anthropic key，每次提问都附上实时读屏得到的对局快照（阶段、金币、等级、目标阵容、弈子、商店、散件、羁绊）[一手]。
   - MetaBot 的 AI Coach：只做赛后问答 [一手]。
   - 掌盟的推荐带「推荐理由」[二手]。掌盟 12.10.0 上线了「掌小盟」AI 助手 [一手]，但能不能就**当前云顶对局**对话，**未核实**。
3. **开源方向，和本项目设想几乎重合的已有项目。** [ZhongliangGuo/TFT-Copilot](https://github.com/ZhongliangGuo/TFT-Copilot)（2026-09，20★）：中文、国服数据（`region: cn`）、本地 ONNX 截图识别、LLM agent 加确定性羁绊核验工具（`verify_comp`）、DeepSeek/Claude、网页伴侣（手机可以访问）。中文 RAG 问答方向还有 [1244075201/TFT-Agent](https://github.com/1244075201/TFT-Agent)（DataTFT 数据、DeepSeek、PySide6）。**作为作品集，「混合式 agent + CV + RAG 的云顶教练」这个题目本身已经不新，差异化要靠别的点。**
4. **政策背景：国际服第三方工具普遍「不做」局势推荐，原因在政策。** Riot 的 TFT 开发者政策写明 "An app cannot make suggestions based on the player's current game state"，并且禁止 "Apps that dictate player decisions"、禁止局内侦察对手 [一手]。MetaTFT、Blitz、TFTAcademy 的局内覆盖层因此基本都是「静态 meta 数据加玩家自选阵容」；TFTSense、MetaBot 这类读屏实时建议的产品处在灰色地带。国服由腾讯运营，掌盟、WeGame 作为第一方不受这条约束；第三方在国服能做到什么程度，交给合规票确认。
5. **可能的空白**（见文末「空白与机会」）：
   - 国服 PC 上「实时局势 + 可追问对话 + 依据可追溯」三者合一，并且以合规第二屏形态交付的产品。
   - 「为什么推荐这套」的定量解释：成型概率、卡池剩余、转型成本，竞品大多只给标签或一句话。
   - 以赛后复盘为主的对话式陪练。Riot 政策明确鼓励赛前和赛后，国服第三方对局数据的可得性另行确认。

## 对比表

| 工具 | 服务器/平台 | 对局状态获取 | 局内展示形态 | 推荐随局势变化？ | 对话 / 解释 | 证据等级 |
|---|---|---|---|---|---|---|
| **掌盟·云顶 AI 实时对局助手**（腾讯官方） | 国服；掌上英雄联盟 App | 未公开。推测走腾讯官方对局数据，**未核实** | 掌盟 App 内（手机，相当于第二屏）。PC 端局内形态**未核实** | **是**：「根据实时局势动态推荐阵容、拿牌与运营策略」，散件合成、海克斯优先级、转阵 | 给「推荐理由」；12.10.0 上线「掌小盟」AI 助手，能否就当前对局对话**未核实** | 更新日志 [一手]；功能描述 [二手] |
| **WeGame 云顶助手**（腾讯官方） | 国服 PC；WeGame「辅助设置→玩法推荐」 | WeGame 客户端集成（第一方） | 局内按 F2 呼出面板 | 资料只提到阵容推荐、装备合成、强度分析；是否按当前弈子/装备个性化**未核实** | 未见对话或 AI | [二手]（2024–2025 攻略站） |
| **DataTFT（云顶大数据）** | 国服为主，也覆盖金铲铲/国际服数据；网站 + 「DataTFT 桌面助手」 | 网站靠手动输入。桌面助手「小队规划器」有「快照」：「备战时露出自己的棋盘」「快照结果可能有误，可手动调整」，并能「读取小队」 | 桌面助手嵌入页（`/desktop/*`，带 `floating` 参数，即悬浮窗）：小队规划器、查资料、装备检索、阵容卡 | **半自动是**：从当前小队/本局装备算推荐阵容，有「改动最少」「少上棋子」等方案和「建议补入/建议下场」；还有追踪小队、商店标记、追星达标 | 无 LLM 对话；有统计依据（登场率、平均名次、前四率） | 前端代码 [一手]；用法细节**未实机核实** |
| **虎牙云顶之弈工具** | PC（Win10/11）；国服支持情况**未核实** | 「Reads the board in-game」，属于画面识别 | 局内提示（"No tabbing out"） | **是**（据称）：「Recognize the live board and current tempo, then push high-fit… comps」 | 无 AI/对话；有简短 why-text | [一手] 官网，但下载入口在不同抓取中显示过 "Coming Soon"，发布状态**未核实** |
| 「python懒人智能」悬浮窗（B 站个人工具） | 国服 PC | 「导入小队」（读游戏内小队规划器） | 置顶悬浮窗：阵容、符文、合成图、攻略文本 | 部分（导入小队后看阵容） | 无 | [一手] B 站视频简介 v1.51 |
| **MetaTFT** | 国际服；Overwolf | Overwolf 游戏事件（"react to what is happening in-game"） | 局内覆盖层：显示自选阵容，以及单位、装备、对手匹配 | **基本否**：live comps 是全服 meta；覆盖层展示「你正在玩的阵容」，未见按当前棋盘排序推荐 | 无 AI | [一手] Overwolf 页 + 官方帮助文 |
| **Mobalytics** | 国际服；Overwolf 桌面 App | Overwolf | 局内覆盖层：先选目标阵容，再显示理想弈子、站位和推荐装备 | 免费版否（以选定阵容为准）；Plus（$4.99/月起）列有 "Personalized Comp Recommendations Based on Champs/Items" | 未见 AI 对话 | Plus 页 [一手，经搜索摘要转述，直连 403] |
| **Blitz** | 国际服；Blitz 桌面 App | 客户端 | 覆盖层：最强阵容与装备、升级 XP、交手记录、海克斯信息 | 否（静态 meta 加升级提示） | 无 | [一手] blitz.gg/tft/overlays |
| **TFTAcademy** | 国际服；网站 + 覆盖层 | 覆盖层「自动检测对局」，实现方式未写 | "real-time comp guidance, optimized item builds, positioning"、自动录像与关键回合复盘 | 文案未说明是否按当前棋盘调整，**未核实** | 未提 AI；阵容由 Frodan/Dishsoap 人工整理 | [一手] tftacademy.com/overlay |
| **tactics.tools** | 国际服；网站 | 无（手动） | 无覆盖层（另有 Chrome 扩展联动） | 否；有 Explorer 和 Team Builder，靠手动筛选 | 无 | [一手] 首页 |
| **TFTSense**（商用，LLM） | 国际服；Windows，Tauri | **读屏**：每秒多次截图，识别金币、等级、商店、棋盘（4×7 网格需标定）、备战席散件和成装、阶段；"No Memory · No Overwolf" | 透明叠加层画在棋盘上（站位气泡、商店 BUY/CONSIDER/SKIP/SUB 标签），另有主窗口 | **是**：自动挑「最适合你棋盘」的阵容（也可以钉选），商店标签按目标阵容打分，装备分「Slam now / One away」，从自己的商店历史推断转型 | **是**：Coach Chat，自带 Anthropic key，每次提问附实时快照；商店标签悬停有理由；声明确定性（同一输入得到同一建议） | [一手] tftsense.gg/docs |
| **MetaBot.GG**（商用，AI） | 国际服；桌面 App | 自动检测对局，声明不读内存，具体方式未写 | 局内覆盖层（阵容、商店评级、胜率、升级）加第二屏仪表盘 | **是**（据称）：按大厅争抢情况推荐阵容和转型、Item Optimizer（按持有散件）、Pivot Planner（按已有弈子） | AI Coach：**赛后**就刚打完的对局问答 | [一手] 产品页 |
| Questie AI（通用游戏陪玩） | 国际服；共享窗口 | 看共享屏幕 | 语音陪聊 | 泛化评论 | 语音对话，非 TFT 专精 | [二手] |

## 开源 / 个人项目（GitHub）

| 项目 | 时间 / 热度 | 状态获取 | 形态 | 推荐逻辑 | 对话 / 解释 | 备注 |
|---|---|---|---|---|---|---|
| [ZhongliangGuo/TFT-Copilot](https://github.com/ZhongliangGuo/TFT-Copilot) | 2026-09，20★/9 fork，PolyForm 非商用 | 手动录入，或粘贴 1920×1080 截图后由本地 ONNX 视觉服务识别（自己棋盘、对手棋盘、海克斯三选一） | 浏览器网页（同一局域网的手机也能打开） | LLM agent 结合当前局面、赛季数据包和 meta 分级给「目标阵容」 | **是**：流式对话；`verify_comp` 确定性核验羁绊，服务端复核后再输出；`lookup_details` 强制查数据 | **与本项目设想高度重合**。中文、国服数据、DeepSeek/Claude。限制：固定分辨率，靠手动截图，非实时自动采集 |
| [1244075201/TFT-Agent](https://github.com/1244075201/TFT-Agent) | 2026-10，0★ | 截图选择，需要单独配视觉模型 | PySide6 桌面 + CLI + MCP | 版本化检索、阵容查询 | **是**：中文问答、证据引用、补丁版本隔离 | 也是作品集定位，数据来自 DataTFT；自述测试 417 通过、12 失败 |
| [DaftPunnk/tft-ai-advisor](https://github.com/DaftPunnk/tft-ai-advisor) | 2026-04，1★ | F9 截图，交给 Claude Haiku 视觉 | PyQt5 覆盖窗 | 视觉 LLM + ChromaDB RAG | 文本建议 | 有中文 README |
| [HamieXD/tft-ai-coach](https://github.com/HamieXD/tft-ai-coach) | 2026-09，3★ | 系统级截屏，Gemini 视觉识别阶段、血量、金币、等级、商店、备战席、羁绊 | Tauri 透明置顶点穿 HUD | 回合指令、升级节奏、转型（基于 TFTAcademy 数据） | LLM 文本 | — |
| [awf-cpu/tft-sensei](https://github.com/awf-cpu/tft-sensei) | 2026-11，0★ | 截图交给多模态 LLM | CLI（覆盖层和语音在路线图上） | LLM + meta 知识库 | live 短答 + teaching 详解 | 作品集定位 |
| [wbLoki/tft-coach](https://github.com/wbLoki/tft-coach) | 2026-10，0★ | 读屏（2560×1440） | 桌面 | 当前棋盘最贴合的 meta 阵容、升级/D 牌、装备 | 无 LLM | 作者自述聚类粗糙 |
| [frmonla/tft-coach](https://github.com/frmonla/tft-coach) | 2026-12，0★ | OBS 采集、SRT 推流到另一台电脑，RapidOCR | Discord 语音 TTS | 规则引擎 | 语音播报 | 双机方案规避反作弊 |
| [JordanJunaidi/TFT-Coach](https://github.com/JordanJunaidi/TFT-Coach) | 2026-10，0★ | Riot API 对局历史 | — | 与高分对局对比 | RAG 问答，LLM 只解释代码算出的统计 | **赛后复盘型** |
| [glaudsonvilela/Agente-TFT](https://github.com/glaudsonvilela/Agente-TFT) | 2026-09，0★，MIT | 实时观察（开发中） | — | Rust 数学引擎做概率、经济、情景模拟 | LLM 不碰计算 | 葡语 |

这些仓库都在 2026 年 4–12 月集中出现，说明「视觉 LLM + RAG 的 TFT 教练」已经是常见的个人项目和作品集选题。

## 政策背景（只摘与竞品形态相关的部分，合规细节归合规票）

- **Riot TFT 开发者政策** [一手，developer.riotgames.com/docs/tft]：
  - "An app cannot make suggestions based on the player's current game state as that information is dynamic and not readily available prior to the game start."
  - "Apps and overlays during the game may not include any real-time data that would improve a player's performance immediately by altering player behavior, such as "go here now" versus altering it upon reflection, learning and coaching the player game over game."
  - 不予批准的用例：Scouting、"Apps that provide dynamic, real-time information"、"Apps that dictate player decisions"。
  - 鼓励的方向："Products that help players improve their skills over time are encouraged. Pre-game best practices or post-game analysis are great spaces for this."
- **Overwolf 的 TFT 合规规则** [一手]：不显示 Legend/Augment 胜率和 Augment 平均名次。
- TFTSense 自述：因为 Riot 条款，**主动移除了**局内海克斯三选一的读取和显示 [一手]。
- 这解释了竞品分布：国际服的大厂覆盖层（MetaTFT、Mobalytics 免费版、Blitz）停在「静态 meta + 自选阵容」；局势推荐集中在 Tencent 第一方（掌盟、WeGame）和读屏型小厂或开源项目。
- 官方游戏内「小队规划器」（Team Planner）支持局内粘贴阵容码（13.7），以及 **Snapshot：一键把场上弈子导入规划器**（14.4）[一手，Riot 补丁说明]。DataTFT 和个人悬浮窗的「导入小队」大概率就是借这个官方功能拿到「当前弈子」，不用 CV（**推断，未核实**）。

## 空白与机会（对 (a)(c) 的判断）

**(a) 局势感知阵容推荐**
- 已做：掌盟（官方、全自动、手机端）、DataTFT 桌面助手（快照 + 最少改动方案）、TFTSense（读屏全自动）、MetaBot、Mobalytics Plus、TFT-Copilot。
- 仍薄弱的地方：
  - 推荐的**定量依据**：成型概率、卡池剩余（多数工具不侦察对手，算不了真实卡池）、转型代价。现有工具多给标签，或者「最少改动」这类启发式。
  - 推荐与「文本攻略/运营思路」的**融合**：统计站只有数字，攻略文本没有结构化。
- 判断：**单做 (a) 不构成差异化。** 自用价值也会被掌盟和 DataTFT（免费、国服数据最全）覆盖。

**(c) 可对话、可解释**
- 国际服：TFTSense 已经做到「实时快照 + LLM 对话 + 规则引擎理由」。
- 国服 PC：没有找到确认可用的同类成熟产品。掌小盟的对话范围待实机确认，这是最大的不确定项。
- 开源：TFT-Copilot 已经在中文、国服数据上实现了「状态输入 + agent 对话 + 确定性核验」，但靠手动截图、分辨率固定、没有自动采集，也没有攻略 RAG。
- 判断：(c) 在国服仍有**产品层面**的空间，但「技术新颖性」的空间已经很小。可能的差异点：
  1. 自动、低维护的状态采集，尽量复用官方 Snapshot/小队规划器，少用 CV；
  2. 概率和卡池引擎让解释带数字；
  3. 攻略文本 RAG，并在回答里引用来源与版本；
  4. **赛后复盘对话**：合规最稳，竞品里只有 MetaBot（国际服）和 JordanJunaidi 的开源项目在做。

## 待验证 / 未核实清单

- 掌盟「云顶 AI 实时对局助手」：状态来源（官方数据还是读屏）、PC 局内是否有展示、掌小盟能否就当前对局对话。需要实机或官方公告确认（qt.qq.com 官方文章 403 未读到）。
- WeGame 云顶助手：是否按当前弈子/装备个性化推荐；2026 年是否接入 AI。
- DataTFT 桌面助手：下载渠道、「快照/读取小队」的实现方式（官方 Team Planner 接口还是读屏）、是否收费。
- 虎牙云顶工具：是否已发布、是否支持国服。
- Mobalytics Plus 个性化推荐的具体行为（官网 403，只经搜索摘要转述）。

## 来源

国服
- 掌上英雄联盟 App Store（id475666808，12.10.0，2026-11-18 更新日志）：https://apps.apple.com/cn/app/id475666808 （经 iTunes Lookup API 读取）
- 掌盟云顶 AI 实时对局助手介绍（第三方，2026-10-08）：https://esportsgame.net/league-of-legends/zhangmeng-tft-ai-assistant-guide
- 掌盟云顶专区官方文章（403 未读到）：http://qt.qq.com/php_cgi/news/php/varcache_mcnarticle.php?doc_type=0&docid=14386359466047785714&areaid=18
- WeGame 云顶助手开启与 F2 呼出（攻略站）：https://gl.ali213.net/html/2025-3/1630901.html ，https://gl.ali213.net/html/2024-7/1444455.html
- WeGame 云顶助手玩家反馈（贴吧）：https://tieba.baidu.com/p/8946308603
- DataTFT 首页与前端代码（路由 `/desktop/shop-planner` 等，ShopPlanner 模块字符串）：https://www.datatft.com/ ，https://www.datatft.com/assets/ShopPlanner-CE-H-HAM.js
- 虎牙云顶之弈工具：https://gametool.huya.com/lolTFT/one-page
- 个人悬浮窗工具（B 站 BV1wnpj6VEzp，2026-10-11）：https://www.bilibili.com/video/BV1wnpj6VEzp/

国际服
- MetaTFT Overwolf 页：https://www.overwolf.com/app/MetaTFT.com-MetaTFT
- MetaTFT 使用说明：https://ghost.metatft.com/how-to-use-the-metatft-app
- Mobalytics Plus：https://mobalytics.gg/tft/glp/plus
- Mobalytics 覆盖层说明：https://mobalytics.gg/blog/how-to-use-the-mobalytics-tft-overlay/
- Blitz TFT Overlays：https://blitz.gg/tft/overlays
- TFTAcademy 首页和覆盖层：https://tftacademy.com/ ，https://tftacademy.com/overlay
- tactics.tools：https://tactics.tools/

LLM 产品
- TFTSense 首页和文档：https://tftsense.gg/ ，https://tftsense.gg/docs/
- MetaBot.GG：https://metabot.gg/en/download/teamfight-tactics
- Questie AI：https://www.questie.ai/gaming-ai/teamfight-tactics

开源项目
- https://github.com/ZhongliangGuo/TFT-Copilot
- https://github.com/1244075201/TFT-Agent
- https://github.com/DaftPunnk/tft-ai-advisor
- https://github.com/HamieXD/tft-ai-coach
- https://github.com/awf-cpu/tft-sensei
- https://github.com/wbLoki/tft-coach
- https://github.com/frmonla/tft-coach
- https://github.com/JordanJunaidi/TFT-Coach
- https://github.com/glaudsonvilela/Agente-TFT

政策
- Riot TFT 开发者文档与政策：https://developer.riotgames.com/docs/tft
- Overwolf TFT 合规：https://dev.overwolf.com/ow-electron/guides/game-compliance/teamfight-tactics
- Riot 补丁说明 13.7（局内粘贴阵容码）：https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/ （以「teamfight-tactics-patch-13-7」检索）
- Riot 补丁说明 14.4（Team Planner Snapshot）：https://teamfighttactics.leagueoflegends.com/en-gb/news/game-updates/teamfight-tactics-patch-14-4-notes/
