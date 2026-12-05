# 国服云顶之弈第三方辅助工具：政策与 ACE 边界（研究笔记）

> 对应票：[01-guofu-third-party-policy](../issues/01-guofu-third-party-policy.md)
> 调研日期：2026-12-03。来源标注规则：**[一手]** = 官方原文；**[转载]** = 第三方转载的官方原文；**[二手]** = 媒体/攻略/论坛；**[推断]** = 本文作者基于上述材料的判断，未经官方确认。

## 0. 结论速览

| # | 能力 | 国服判定 | 置信度 | 一句话理由 |
|---|---|---|---|---|
| 1 | 截屏 + OCR/CV 读取对局状态（不注入、不读内存、不操作键鼠） | **灰色无定论**（执行风险低） | 中 | 协议 6.4(6) 字面上禁止一切「非腾讯开发、授权的第三方软件」用于游戏，但无任何条款或公告专门点名截屏读取；未找到纯只读截屏工具的封号案例。 |
| 1b | 截屏识别 + 自动点击/挂机 | **明确禁止** | 高 | 属脚本/自动化；Riot 明确禁止「代你操作」，腾讯协议禁止「表现异常」的同步器/作弊行为。 |
| 2a | 注入式游戏内叠加层 | **明确禁止** | 高 | 协议 6.4(4)(5)(6) + 2019 云顶官方公告「覆盖于游戏画面之上的插件都将面临封号」。 |
| 2b | 透明置顶独立窗口（不注入） | **灰色偏禁止** | 中低 | 2019 公告按「覆盖于游戏画面之上」的效果而非技术手段措辞，字面可覆盖置顶窗；但 WeGame 官方助手（F2）与多个第三方置顶工具公开存在，无点名封禁案例。 |
| 2c | 第二屏 / 手机 / 网页伴侣（与游戏不在同一画面） | **低风险**（无专门规则） | 中 | 不覆盖游戏画面、不接触客户端；风险只取决于它显示什么内容（见第 3 项）。 |
| 3 | 对局中实时建议（商店购买、升级/D 牌、海克斯推荐） | **灰色偏禁止**（国服）；**明确禁止**（Riot 国际服参照系） | 中 | Riot 明令禁止基于当前对局状态的实时建议；腾讯自己做了同类官方 AI 实时助手，并公开引导「请认准官方渠道的助手，切勿使用第三方插件」。 |
| 3b | 海克斯（强化符文）胜率/平均名次展示 | **国际服明确禁止**；国服**灰色** | 中 | Riot 开发者政策与 Overwolf 合规页均禁止；国服无对应条文，掌盟官方自己展示「云顶胜率阵容数据」。 |
| 4 | 赛前阵容规划、赛后复盘 | **明确允许**（Riot 参照系）；国服**事实上允许** | 中高 | Riot 明确鼓励「赛前最佳实践与赛后分析」；国服攻略站/数据站（如 datatft）长期公开运营，无相关禁令。注意：复盘的数据**获取方式**若涉及在对局中运行截屏程序，则回到第 1 项的灰色。 |

**对本项目（严格合规 + 公开展示）的含义** [推断]：能放心公开展示的只有第 4 项（赛前规划 + 赛后复盘，独立网页/桌面应用，不与游戏进程同时交互），以及第 2c 项形态下的**非实时**内容（静态攻略、赛前定好的阵容卡）。对局中实时建议无论用什么技术实现，在国服都缺乏授权依据，且腾讯已明确以官方助手占位，不符合「可公开展示即排除灰色方案」的前提。

---

## 1. 参照系：Riot 国际服 TFT 第三方政策

### 1.1 TFT 专项政策（Riot Developer Portal）[一手]

来源：<https://developer.riotgames.com/docs/tft> 「Game Policy > General Teamfight Tactics Policy」（WebFetch 抓取，工具仅返回释义+短引文）

- 「Products cannot display win rates for Legends and Legend-based Augments.」——适用于网站、应用、叠加层。
- 「An app cannot make suggestions based on the player's current game state」
- 「Apps and overlays during the game may not include any real-time data that would improve a player's performance immediately」
- 「Issues arise when the recommendations adjust in real time based on the player's actions in game」
- 「Having a static recommendation for a player pre-game is acceptable」——即使该静态建议在整局中都可见。
- 「Pre-game best practices or post-game analysis are great spaces for this.」
- 「Products may not provide information that was not available prior to the game.」
- 「Apps and Overlays during gameplay (including the loading screen) may not track your opponent's champions/plays」；「A player/lobby's most played champ/synergy/augment may not be displayed during gameplay」
- 「Products should not remove game decisions, but may highlight decisions that are important」

### 1.2 通用游戏完整性政策 [一手]

来源：<https://developer.riotgames.com/policies/general>（Last updated: May 29, 2025）
- 「Products cannot create an unfair advantage for players, like a cheating program」
- 「Products should not remove game decisions」「but may highlight decisions that are important and give multiple choices」

### 1.3 Riot 玩家侧立场 [一手]

来源：<https://support.riotgames.com/en-us/riot/events/third-party-applications>
- 不允许：「Exposing information that's intentionally obfuscated」「Taking actions on your behalf (botting or scripting)」「Drawing conclusions for you during gameplay」「Altering your field of intelligence」。
- 允许方向：入门教学、数据统计、找队友、办赛。处罚可至永久封禁、收回排位奖励。

### 1.4 海克斯胜率禁令的背景 [一手 + 二手]

- Overwolf TFT 合规页 [一手，平台方]：「Do not display Legend Win rates」「Do not display Augment Win rates」「Do not display Augment average game placements」；并要求任何 Riot 游戏集成都需走 Riot 第三方应用审批。<https://dev.overwolf.com/ow-electron/guides/game-compliance/teamfight-tactics>
- 13.12 版本 Riot 收紧 API 政策，理由是依赖胜率做强化选择「unhealthy」[二手，Dot Esports，页面 403 未能直接核对]：<https://dotesports.com/tft/news/riot-shuts-down-unhealthy-win-rate-data-through-updated-api-policy-in-tft-patch-13-12>

### 1.5 2026-10 内存访问封堵 [一手]

来源：<https://support.riotgames.com/en-us/riot/performance/game-memory-access-removed-for-third-party-apps>（2026-09-29）
- 自 2026-10-06 起默认阻止所有未知第三方应用访问游戏内存（含 TFT）；已批准工具宽限至 2027-04，之后官方 API 是「the only allowed mechanism」。
- 「This change does not result in bans by itself.」
- **未提及中国/腾讯服务器**，对国服是否适用未知。未提及截屏。

**小结**：Riot 的规则以「显示什么内容、何时显示」为核心，与实现技术（截屏/内存/API）无关。即使截屏读取在技术上合法，只要在对局中基于当前状态给出建议，就违反 TFT 政策。

---

## 2. 国服：腾讯规则

### 2.1 《腾讯游戏许可及服务协议》[一手]

来源：<https://game.qq.com/contract.shtml>（更新提示日期 2025-09-01）

- **6.4 引导语**：「除非法律允许或腾讯书面许可，您不得从事下列行为：」
  - (2) 反向工程、反向汇编、反向编译……
  - (4) 对「客户端与服务器端的交互数据，以及软件运行所必需的系统数据，进行复制、修改、增加、删除」，「形式包括但不限于使用插件、外挂或非经合法授权的第三方工具/服务接入软件和相关系统」
  - (5) 「修改或伪造软件运行中的指令、数据，增加、删减、变动软件的功能或运行效果」
  - **(6) 「通过非腾讯开发、授权的第三方软件、插件、外挂、系统，使用腾讯游戏及腾讯游戏服务，或制作、发布、传播非腾讯开发、授权的第三方软件、插件、外挂、系统；」**
- **4.9**：「腾讯可以通过技术手段了解您终端设备的随机存储内存以及与腾讯游戏同时运行的相关程序。」「一经发现有任何未经授权的、危害腾讯游戏服务正常运营的相关程序，腾讯可以采取合理措施予以打击。」
- **6.5 第二款**：(3)「使用各种私服、外挂行为」；(4) 游戏同步器及「其他各种可以让您在游戏效率或收益数据上表现异常的硬件」；(8) 封号；6.6「具体封号期间由腾讯根据您违规行为情节而定」。

**解读** [推断]：
- 6.4(6) 措辞极宽：字面上任何「非腾讯开发、授权」的第三方软件只要被用来「使用腾讯游戏」就在禁止之列，**并且「制作、发布、传播」也在禁止之列**——这对「公开展示」尤其相关。实践中显然没有按字面执行（OBS 直播、语音软件等普遍存在），因此这条是「兜底授权条款」，给腾讯留了随时处罚的空间，但不构成对任何具体第三方工具的「允许」。
- 4.9 给了 ACE 扫描同时运行程序的合同依据；处罚判定口径是「未经授权的、危害……正常运营的」程序。

### 2.2 2019-10-18 云顶之弈官方公告「封号！打击第三方插件」[转载]

来源（叶子猪转载，标注「来源:官网」；lol.qq.com 原文链接未找到）：<http://m.yzz.cn/lol/ydzy/news/201910-1589980.shtml>

> 云顶之弈模式上线以来，极小部分召唤师使用了所谓"辅助""工具""插件"等具有恶性功能的第三方插件，这批插件均恶意获取游戏数据以实现破坏游戏平衡和公平性的功能……对于做出此类行为的召唤师，我们都将进行封号处罚。……**玩家使用任何恶意获取游戏数据、覆盖于游戏画面之上的插件，都将面临封号处罚。**

**解读** [推断]：这是目前找到的**唯一一份云顶之弈专项**的国服第三方工具公告。两个打击特征：「恶意获取游戏数据」与「覆盖于游戏画面之上」。后者按显示效果措辞，透明置顶窗口在字面上同样「覆盖于游戏画面之上」，因此不能被认为是安全的绕法。公告背景是 2019 年流行的 TFT 装备合成悬浮窗（如 TFT-Overlay，要求无边框模式、置顶显示），这类工具本身并不读内存，却仍在被点名之列的语境中。

### 2.3 2026-06-22 官方公告「英雄联盟智能助手已支持海斗及经典模式！」[一手]

来源：<https://lol.qq.com/news/detail.shtml?docid=7990353454630637480>（正文经官方接口 `apps.game.qq.com/cmc/zmMcnContentInfo` 取得，sCreated 2026-06-22）

- 腾讯在 LOL 客户端内置 AI 教练：「根据已选海克斯组合、双方阵容，给出适配的海克斯推荐」「实时分析局势，给出最合适的出装、加点建议」。
- **范围：「支持海克斯大乱斗模式及经典模式、5V5峡谷模式(含人机、匹配、自定义，不含排位)」**——官方自己的实时 AI 建议也刻意**排除排位**。
- 「近期市面上出现各类打着"海克斯工具"旗号的第三方插件，存在隐私泄露、木马植入等安全风险。**请认准《英雄联盟》、WeGame、掌上英雄联盟等官方渠道提供的助手功能，切勿下载、使用来路不明的第三方插件**」

**解读** [推断]：这是国服对「对局中实时建议」最直接的官方态度：功能本身腾讯认可（自己在做），但口径是「只认官方渠道」，并且连官方版也回避排位。第三方做同类功能，在国服没有授权依据。

### 2.4 腾讯游戏安全中心处罚公示 [一手]

来源：<https://gamesafe.qq.com/article/1037.shtml>、<https://gamesafe.qq.com/article/1039.shtml>（2026 年「【英雄联盟】使用换肤插件处罚公示」）
- 「代练、使用外挂、使用换肤插件、恶意连败……最高封号时长为3年」；单次公示处罚 5.3 万余账号（换肤插件）。
- 公示中未见专门针对云顶之弈信息类/叠加类工具的条目。

### 2.5 历史口径 [二手]

- 2015 年腾讯回应：除腾讯自家辅助软件外，其他第三方软件均属非授权软件，使用可能遭封停。<https://news.17173.com/content/2015-04-07/20150407120125762.shtml>、<https://ol.gamersky.com/news/201504/557036.shtml>
- 2014 年公告：「如果在游戏期间，开启了非法软件，无论是否用此非法软件获利，均会受到处罚」。<https://lol.qq.com/webplat/info/news_version3/152/4579/4581/m3106/201405/259208.shtml>（引文来自搜索摘要，未逐字核对原页）

---

## 3. 官方自带助手的功能边界（国服实践）

| 官方产品 | 已知功能 | 来源 |
|---|---|---|
| WeGame PC「LOL 助手 - 云顶之弈」 | 在 WeGame「辅助设置 → 玩法推荐」开启后，**游戏内按 F2 调出**云顶阵容推荐（官方游戏内叠加）；云顶宝典、战绩 | [二手] 游侠网 2025-03 <https://gl.ali213.net/html/2025-3/1630901.html>；掌上 WeGame 退市时官方称功能迁至「WeGame PC 端 LOL 助手 - 云顶之弈」[二手，IT之家/凤凰网] <https://tech.ifeng.com/c/8JAfCUKEI8m>。另有 B 站视频称「wegame 云顶阵容辅助推荐没了」，当前是否仍在未核实。 |
| 掌上英雄联盟（腾讯官方 App） | 12.10.0（11-18）「云顶助手优化，装备分配更精准」；11.2.0（2025-06-06）「**云顶之弈AI对战助手**更新上线，AI在手下棋不抖」；12.0.0（2025-08-27）「优化**云顶胜率阵容数据**展示」；12.4.x「云顶之弈福星版本接入AI助手」「LOL对战助手……海克斯大乱斗实时符文推荐」 | [一手] App Store 更新日志 <https://apps.apple.com/cn/app/id475666808>；第三方媒体称其「根据实时局势动态推荐阵容、拿牌与运营策略」[二手，无官方出处] <https://esportsgame.net/league-of-legends/zhangmeng-tft-ai-assistant-guide> |
| LOL 客户端内置智能助手 | 实时海克斯/出装建议，**不含排位**，不含云顶 | [一手] 见 2.3 |

**解读** [推断]：腾讯官方已经在做「对局中实时云顶建议」（掌盟 AI 对战助手，呈现在手机上即第二屏形态）和「游戏内叠加阵容推荐」（WeGame F2）。这说明国服的边界**不是功能本身是否允许，而是谁来做**：官方渠道 = 被允许，第三方 = 依 6.4(6) 未获授权。这一点与 Riot 国际服「按功能内容划线、第三方可申请批准」的模式根本不同——**国服没有公开的第三方工具审批通道**（未找到任何腾讯第三方开发者政策或 TFT 数据 API）。

---

## 4. 公开实践与封号案例

- **纯视觉自动挂机**（V2EX，2026-01）：OCR + 模板匹配 + 瞬移点击 + LCU 自动排队，楼主称挂两天未封；回复多认为行为数据/风控终会识别。属自动化，与本项目无关，但说明「纯视觉 ≠ 不可检测」，检测重点在**输入行为**而非截屏。[二手] <https://v2ex.com/t/1186873>
- **置顶大数据阵容工具**（B 站 UP「python懒人智能」，2026-10-11，v1.51「置顶游戏上方无遮挡」）：公开传播，未见封号说明。[二手] <https://www.bilibili.com/video/BV1wnpj6VEzp/>
- **虎牙「云顶之弈工具」**：宣传「Read the board, recommend comps live」、海克斯强度评级，自称官方虎牙工具，页面标「Coming Soon」。说明大厂（非腾讯）也在试探实时建议，但无腾讯授权信息。[二手] <https://gametool.huya.com/lolTFT/one-page>
- **OP.GG 桌面版**：提供 TFT 悬浮窗、商店高亮、强化符文平均名次/前四率展示（注意：后者与 Riot 政策「不得展示 Augment average placements」存在张力，可能仅限非对局时段或特定区服，未核实）。[二手] <https://op.gg/desktop/sc/overlays>
- **封号案例**：本次未找到任何「仅因使用只读截屏/置顶窗口类云顶工具被封」的可核实案例；也未找到其被官方明确豁免的说明。已知大规模公示集中在换肤插件、外挂、代练。[检索结果为否定，不代表不存在]
- **ACE 技术面** [推断，未找到官方文档]：ACE 预启动模式会「提示或拦截与腾讯游戏安全正式启动期间不兼容的程序」（[二手] 17173 2024-12 <https://news.17173.com/content/12152024/230906266.shtml>）。截屏本身（OBS、直播软件）在 LOL 国服普遍可用，未见被拦截；ACE 的公开打击重点是注入、内存读写、驱动级作弊和异常输入。

---

## 5. 逐项详细判定

### (1) 截屏 + OCR/CV 读取对局状态
- **明确允许？** 否。腾讯无任何文件提及屏幕读取为允许方式；Riot 侧也只规定内容不规定技术。
- **明确禁止？** 否（除非与自动操作结合）。2019 公告的打击对象是「恶意获取游戏数据」，屏幕像素是否算「游戏数据」未定义。
- **判定：灰色无定论**。合同层面落入 6.4(6) 兜底；执法层面低风险（无案例，截屏为直播常态）。**截屏只是输入，风险由输出决定**：若输出是对局中实时建议，则落入第 3 项。
- 若用于赛后复盘（对局中只录屏、赛后离线识别），风险接近 OBS 录屏 [推断]。

### (2) 叠加层 vs 透明置顶窗口
- **注入式叠加层：明确禁止**（6.4(4)(5)(6)；2019 公告；注入本身是 ACE 主要打击特征）。
- **透明置顶窗口：灰色偏禁止**。2019 公告「覆盖于游戏画面之上的插件」字面涵盖；官方自己用 F2 叠加，说明形态本身不违法，但第三方无授权。需游戏改无边框/窗口化才能置顶，形态显眼，公开展示时易被认定为「覆盖于游戏画面之上的插件」。
- **第二屏/手机/网页：无专门规则**，形态风险最低；掌盟 AI 对战助手即此形态（官方）。

### (3) 对局中实时建议
- **Riot 国际服：明确禁止**（基于当前对局状态的建议、实时调整的推荐、海克斯胜率均禁止）。
- **国服：灰色偏禁止**。无条文直接禁止「信息性建议」，但：(a) 6.4(6) 兜底；(b) 2026-06 官方公告点名第三方「海克斯工具」并要求只用官方渠道；(c) 官方自己的 LOL 实时助手排除排位。
- 海克斯胜率展示：国际服明确禁止；国服无条文、官方掌盟展示胜率阵容数据 → 灰色。

### (4) 赛前规划 / 赛后复盘
- **Riot：明确允许并鼓励**（"Pre-game best practices or post-game analysis are great spaces"；静态赛前推荐 acceptable）。
- **国服：事实上允许**。无相关禁令；独立攻略/数据站（datatft、各类阵容站、App Store 上的「云顶攻略助手」等）长期公开运营。
- 注意事项 [推断]：(a) 赛后数据来源——若通过抓取 WeGame/掌盟私有接口获取他人战绩，可能触及「未经授权获取用户数据」类条款（2020 版协议曾有「未经腾讯授权，任何人不得借助第三方软件或外挂等查看、获取……用户的相关信息和数据」，[二手] <https://www.elawcn.com/software/2020/0130/548.html>）；建议只用用户自己提供的截图/录像或公开统计站数据。(b) 不要在对局进行中给出依赖当前状态的建议，即可同时满足 Riot 参照系与国服官方口径。

---

## 6. 未解决/未核实

- 2019 公告的 lol.qq.com 原文链接未找到（仅有标注「来源:官网」的转载）。
- Riot TFT 政策页 WebFetch 只返回了释义+短引文，未拿到全文逐字；support-developer 子站 403。
- WeGame F2 云顶阵容助手当前（2026-12）是否仍在线未核实。
- 掌盟「云顶AI对战助手」是否覆盖排位、是否给出商店/D 牌级别的实时建议，仅有第三方媒体描述。
- Riot 2026-10 内存访问封堵是否适用国服未知（国服用 ACE，不用 Vanguard）。
- 未找到 ACE 关于截屏/屏幕识别的任何官方说明。
