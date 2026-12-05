# 云顶辅助产品的商业模式与收费合规

> 调研日期：2026-12-03。对应票：[11-monetization-models](../issues/11-monetization-models.md)。功能对比见 [02-competitor-landscape](02-competitor-landscape.md)，国服第三方工具政策见 [01-guofu-third-party-policy](01-guofu-third-party-policy.md)，本文不重复。
> 标记约定：**[一手]** 官方定价页、Patreon 档位数据、官方文档、ToS、前端代码；**[二手]** 搜索摘要、第三方列表站；**[未核实]** 没有拿到一手页面；**[推断]** 本文自己的推理。
> 价格均为抓取当日页面所示的美元标价，不含税。

## 结论速览

1. **主流变现方式是「免费主体 + 广告 + 去广告/加深数据的订阅」。** MetaTFT、tactics.tools、TFTAcademy、Blitz、Mobalytics 都是这样，付费档价格在 $2–10/月。卖点集中在三类：**去广告**、**更深的数据和筛选**（MetaTFT 的 Item Assistant 与 7 天全量阵容数据、tactics.tools 的 Advanced Explorer、TFTAcademy 的 Meta Read），以及社群权益（Discord 身份组、提前体验、抽奖获得教练课）。
2. **把「个性化 / 实时建议」作为付费点的只有少数。**
   - Mobalytics Plus 在免费版基础上加了 "Personalized Comp Recommendations Based on Champs/Items"。
   - TFTSense 整个应用收费（$3/月或 $17 买断，24 小时免费试用），但 **LLM 对话由用户自带 Anthropic key，按条直接付给 Anthropic**，TFTSense 自己不承担模型成本。
   - MetaBot 把 AI Coach（赛后问答）放在**免费**部分，另设可选的 MetaBot Pro，Pro 的内容是「高级对战概率、RNG 报告」，价格未查到。
3. **国服没有找到收费的第三方云顶工具。** DataTFT 前端只有广告位（顶部/左侧/右侧）和「广告白名单」后台，没发现会员或支付代码 [一手，前端代码]；腾讯自己的掌盟和 WeGame 云顶助手都免费提供实时 AI 推荐。国服用户「为第三方局内建议付费」的先例和意愿，目前都看不到。
4. **Riot 允许变现，但有前提**（只作参照，对国服没有约束力）：产品须在 Developer Portal 登记并处于 Approved 或 Acknowledged 状态；**必须有免费档（可含广告）**；收费内容必须是 transformative；可接受的收费方式是订阅、捐赠、众筹；不得在游戏内、加载画面、Riot Client 放广告 [一手]。Riot 的粉丝内容政策（Legal Jibber Jabber）默认「不许商业化」，例外只有被动广告、直播打赏，以及遵守 API 政策的项目 [一手]。
5. **在国服收费，风险会被放大**（详见第 4 节）：
   - 《腾讯游戏许可及服务协议》4.1、5.3 规定用户「仅可为非商业目的」使用游戏。
   - 6.4(6) 禁止「制作、发布、传播非腾讯开发、授权的第三方软件」，(5) 写明「无论……是否为商业目的」。
   - 7.1 规定未经书面同意，不得将游戏内容（美术、文字、连续动态画面）进行「商业性使用」。
   - 免费开源时，这些条款主要落在用户账号风险上。一旦收费，作者就成了「以营利为目的使用腾讯 IP 和数据、提供第三方工具」的经营者，著作权、不正当竞争方面的风险都会上升；还要考虑经营性 ICP 许可、生成式 AI 服务的监管义务 [推断]。
6. **许可证启示**（详见第 5 节）：
   - 竞品的「可收费」部分都是闭源服务。开源项目最现实的收入是捐赠和赞助。
   - 想保留以后做付费增强的选项，关键不在选不选「非商用」许可，而在**作者保留完整版权**：要求贡献者签 CLA，或者干脆只收少量外部贡献。
   - TFT-Copilot 用的 PolyForm Noncommercial 不是 OSI 认可的开源许可证，在 GitHub 上显示为 "Other"。它能阻止别人商用，代价是吓退贡献者和下游集成，「非商用」的边界也不清楚（主播用它挂广告算不算商用？）。

## 对比表

| 产品 | 免费部分 | 付费部分 / 价格 | 收入方式 | AI / 个性化 / 实时建议是否收费 | 证据 |
|---|---|---|---|---|---|
| **DataTFT（云顶大数据）网站** | 全站统计、阵容、装备、经济模拟器等，未见付费墙 | 未发现会员、支付、充值相关代码 | **广告**：后台有「广告统计管理」（广告位分顶部、左侧、右侧）和「广告白名单管理」（按手机号/邮箱给用户免广告）；还有「合作视频作者管理」「视频任务管理」，可能是内容合作或推广 [推断] | 不适用（没有 AI） | [一手] 前端代码 `bootstrap-*.js`、`AdStatsAdminView-*.js`、`AdWhitelistAdminView-*.js`；只抓了约 100 个分包，不排除有未抓到的付费模块 |
| **DataTFT 桌面助手** | 小队规划器、快照、查资料（见 02） | **未核实**。前端没发现付费逻辑 | 推测和网站共用广告和账号体系 [推断] | 「最少改动」推荐目前看是免费的 [推断] | 未找到下载页或定价页 |
| **MetaTFT**（网站 + Overwolf 应用） | 全站统计、阵容、局内覆盖层 | Patreon 档位：**$3/月**「MetaTFT Membership」：Item Assistant 与 Comps 页高级筛选、近 7 天所有阵容数据、One Trick 拆解、**网站和应用去广告**、Discord 权益。**$5/月** Membership Plus：再加新功能和原型功能提前体验、专属频道、需求优先。**$10/月**：「If you're feeling Generous」 | **广告**（网站和应用内）+ **Patreon 订阅** | 卖的是「更深的数据和筛选工具」，不是实时个性化建议 | [一手] patreon.com/metatft 页内档位数据 |
| **Mobalytics**（网站 + Overwolf 桌面应用，Plus） | Meta 阵容推荐、Team Builder、玩家档案、排行榜、覆盖层（先选目标阵容） | **Mobalytics Plus**，一份订阅覆盖 LoL、TFT、PoE 2、D4：官方 llms.txt 写「from $5.83–$7.99/mo」，有 7 天试用；搜索摘要称 1 个月 $7.99、3 个月 $6.99/月、12 个月 $4.99/月。TFT 部分加的是 **Personalized Comp Recommendations Based on Champs/Items**、把保存的阵容导入覆盖层、去广告 | **广告** + **订阅** | **是**，个性化阵容推荐属于 Plus | llms.txt [一手]；TFT 功能清单和分档价格 [二手]，Plus 页直连 403 |
| **Blitz**（桌面应用，Premium，旧称 Pro） | 覆盖层：最强阵容、装备、升级 XP、交手记录（见 02） | **Blitz Premium**：官方页列出的权益只有「Ad-free experience」「LoL Masters+ Builds」「OTP Builds (In-Game)」，**没有 TFT 专属功能**；价格由前端 JS 动态加载，没抓到。第三方列表称 $4.99/月，年付约 $3.33/月 | **广告**为主（Google Ad Manager 案例里 Blitz 说广告支撑免费档 [二手]）+ 去广告订阅 | 否 | 权益 [一手] blitz.gg/pro；价格 [二手/未核实] |
| **TFTAcademy**（网站 + 覆盖层） | Tierlist、指南、Study Hall、Comp Builder、覆盖层（下载页没写价格）。官方原话："We're committed to keeping it free for everyone." | **Academy+**：Silver **$2.99/月**（身份组、免广告、播客提前听）；Gold **$4.99/月**（加 **Meta Read 页面**、Discord 问答频道）；Prismatic **$9.99/月**（加实验工具提前体验、**教练课抽奖**） | **广告**（官方说「whitelisting our website is already a huge help」）+ 订阅/Patreon + 名人教练品牌（Frodan、Dishsoap） | 否。付费点是专家解读内容和社群 | [一手] tftacademy.com/academyplus |
| **tactics.tools** | 全站统计、Explorer、Team Builder | Patreon：Tactician **$2/月**（维护和服务器支持；按站内说明，权益是 **Advanced Explorer**，即更高级、不限次的筛选，以及**全站去广告**）；Master Tactician **$8/月**（再加 Discord 身份组、新功能提前体验） | **广告**（页面加载 NitroPay 广告脚本）+ **Patreon** | 否 | [一手] tactics.tools/patreon、patreon.com/tactics_tools、首页源码 |
| **TFTSense** | **24 小时免费试用**（每台机器一次，不用绑卡）。没有永久免费档 | **$3/月**，或 **$17 买断**（含以后所有赛季更新，新功能需求优先）；一个账号最多 3 台机器。**各档功能完全一样**，含读屏覆盖层、商店 BUY/SKIP、经济节奏、装备、站位、海克斯建议、AI Coach Chat、赛后复盘。页面显示终身用户 171 人、月付 82 人 | **整个应用收费**，没有广告 | **核心实时建议全部收费**；LLM 对话是 **BYOK**，用户自付 Anthropic，"TFTSense runs no server of its own" | [一手] tftsense.gg/pricing、tftsense.gg/docs |
| **MetaBot.GG**（Overwolf 体系的独立应用） | 官方原话 "free forever"："Overlays, AI coaching, analytics, and the TFT Teambuilder are all included at no cost"。另有 5 个 TFT 覆盖层、自动录像、赛后复盘 | **MetaBot Pro**（可选）："adds extras such as advanced battle odds and the RNG report"，**价格未查到** | 免费 + 可选 Pro；页脚有 Advertise 链接，应用内有没有广告**未核实** | **AI Coach（赛后问答）免费**；付费的是更深的统计 | [一手] metabot.gg/en/download、/en/download/teamfight-tactics；Pro 价格 [未核实] |
| **TFT-Copilot**（开源） | 代码可以免费用于个人、业余、研究 | 没有付费产品。README 写 "contact the author for commercial use" | 无。保留了以后商业授权的可能 | 不适用 | [一手] GitHub API 与 LICENSE.md |
| 参照：掌盟 / WeGame 云顶助手（腾讯第一方） | 实时 AI 对局助手、阵容推荐，均免费（见 01、02） | 无 | 生态导流 | 第一方**免费**提供实时 AI 建议 | 见 01、02 |

### TFT-Copilot 的许可证：PolyForm Noncommercial 1.0.0
- 仓库 `LICENSE.md` 开头是 "PolyForm Noncommercial License 1.0.0"，并带 "Required Notice: Copyright TFT Copilot contributors"。GitHub API 识别成 `"spdx_id": "NOASSERTION"`（"Other"）[一手]。
- 允许的用途：个人、研究、业余，以及慈善、教育、公共研究、政府等非商业机构。分发时要附上条款和 Required Notice。商业使用需要另行授权。
- 含义 [推断]：
  1. 它不是 OSI 定义的开源许可证，「开源作品集」的说法要打折扣。
  2. 原作者保留了收费授权的选项，属于事实上的「源码可见 + 商业另议」双轨模式。
  3. 版权声明写的是 "TFT Copilot contributors"，又没有 CLA。外部贡献一多，作者自己想做商业授权时也得逐个取得贡献者同意，这是这种做法的通病。

## 付费点归类（跨产品）

| 付费点类型 | 采用者 | 备注 |
|---|---|---|
| 去广告 | MetaTFT、Mobalytics、Blitz、TFTAcademy、tactics.tools | 最普遍，几乎是「订阅」的最低公约数 |
| 更深的数据和筛选 | MetaTFT（Item Assistant、7 天全量阵容）、tactics.tools（Advanced Explorer）、MetaBot Pro（对战概率、RNG 报告） | 靠自建大规模对局爬取，国服第三方很难复制（数据来源见 03） |
| 专家内容 | TFTAcademy（Meta Read、Q&A 频道、教练课抽奖） | 依赖头部选手品牌 |
| 个性化推荐 | Mobalytics Plus | 少数 |
| 整套实时教练 | TFTSense | 唯一整体收费的；AI 对话走 BYOK |
| 社群权益（身份组、提前体验、需求优先） | MetaTFT、TFTAcademy、tactics.tools、TFTSense 买断档 | 成本低，适合开源项目 |

## 合规与平台风险

### 4.1 Riot（国际服参照）[一手]
- **Developer Policies → Monetization**（Last updated 2025-05-29）：
  - 不得有博彩功能。
  - 产品已登记、状态为 Approved 或 Acknowledged 时才可以变现。
  - **"You must have a free tier of access for players, which may include advertising"**。
  - **"Your content must be transformative if you are charging players for it"**。
  - 可接受的收费方式："Subscriptions, donations, or crowdfunding"、赛事报名费、不能兑回法币的代币。
  - 不得「gouge players or be unfair」，是否公平由 Riot 判断。
  - 不得在 Riot 的地盘放广告：游戏内、加载画面、Riot Client。
- 同一页的 **Game Integrity** 条款："Products should not remove game decisions"、不得制造不公平优势。
- **Legal Jibber Jabber（粉丝内容政策，2018-08）**：默认只允许 "free fan projects"，并且 "No commercial projects"；"crowdsources any portion of its funding" 也算商业项目。例外三条：被动广告收入；直播时的打赏和订阅；遵守 API 条款与政策、持有有效 API key 的商业项目。
- 启示 [推断]：国际服竞品「免费档 + 订阅/捐赠」的统一形态，很大程度是 Riot 规则塑造的。**TFTSense 没有永久免费档，这与 Riot 的 "must have a free tier" 存在张力**；它的状态是否 Approved 或 Acknowledged，**未核实**。

### 4.2 腾讯国服 [一手：《腾讯游戏许可及服务协议》 game.qq.com/contract.shtml]
- **4.1**：「您仅可为**非商业目的**使用腾讯游戏服务」（列举的允许行为里含「截屏腾讯游戏」）。**5.3**：「您仅可为非商业目的在单一台终端设备上下载、安装、登录、使用该腾讯游戏」。
- **2.6（账号）**：不得把账号提供给他人「作包括但不限于直播、录制、代打代练等**商业性使用**」。
- **6.4**（「除非法律允许或腾讯书面许可」）：
  - (4) 对客户端与服务器的交互数据「创作任何衍生作品」，「使用插件、外挂或非经合法授权的第三方工具/服务接入」。
  - (5) 修改软件运行效果，「或者将用于上述用途的软件、方法进行运营或向公众传播，**无论上述行为是否为商业目的**」。
  - **(6)「制作、发布、传播非腾讯开发、授权的第三方软件、插件、外挂、系统」**。
  - (7) 对腾讯拥有知识产权的内容进行「使用……复制、修改、链接、转载、汇编、发表」等。
  - (8) 架设服务器「为他人提供与腾讯游戏服务完全相同或者类似的服务」。
- **7.1**：游戏内美术、文字作品和「腾讯游戏运行呈现的连续动态画面」，以及「有关数据」都受保护；「未经腾讯事先书面同意，您不得以任何方式将腾讯游戏……进行**商业性使用**或通过信息网络传播腾讯游戏内容」。7.2(1)：含游戏内容的 UGC 用于商业目的，需要腾讯书面授权。
- 2019-10 云顶之弈专项公告（转载）：「恶意获取游戏数据、覆盖于游戏画面之上的插件」都会被封号（详见 01）。2026-06 官方公告提醒「切勿下载、使用来路不明的第三方插件」，并让玩家认准官方助手（详见 01）。

**风险判断** [推断]：
1. **收费与否不改变「是否违反 6.4(6)」**，因为第三方工具本身就未经授权。但收费会改变**被追究的动机和可主张的损失**：
   - 免费开源工具对腾讯是可容忍的灰色地带，后果主要是用户账号风险。
   - 收费产品是「利用腾讯 IP（英雄图标、装备图、数据）谋利」，与掌盟、WeGame 的免费 AI 助手直接竞争。腾讯以著作权（7.1）或《反不正当竞争法》起诉的动机明显变强。
   - 本次没有找到腾讯起诉「收费的非外挂信息类云顶工具」的判例。可参考的相邻判例是腾讯诉「8868 租号」平台：深圳南山法院（2020）粤 0305 民初 20834 号认定，被告「搭建 8868 租号平台为游戏账号出租提供服务并从中收取费用的行为构成不正当竞争」，判赔 30 万元（IT之家 2021-11-02 报道，[二手]）。可见法院接受「围绕腾讯游戏收费、损害其运营利益即可构成不正当竞争」的思路。
2. **素材与数据**：收费版里使用英雄、装备美术，或从掌盟、WeGame 私有接口抓取数据，直接触及 7.1 的「商业性使用」。数据来源见 03；从 DataTFT 等第三方站拿数据，还涉及对方的条款。
3. **国内经营资质**（适用于在大陆向用户收费的网站或服务端）：经营性互联网信息服务通常需要 ICP 经营许可证（《互联网信息服务管理办法》）。如果自建服务端向公众提供 LLM 生成内容，还要看《生成式人工智能服务管理暂行办法》下的安全评估和备案、登记义务。BYOK 并在客户端直连模型，可以避开「平台提供生成式 AI 服务」这一层 [推断，需律师确认]。
4. **账号风险转嫁**：付费用户被封号时，维权和退款纠纷都指向开发者。免费工具的用户通常自担风险。
5. **ACE 与 2026-09 Riot 内存访问变更**：与收费无关，见 01、04。

## 对本项目的含义（许可证与是否做付费增强）

1. **第一阶段（开源、非商用）**：国服第三方云顶工具没有收费先例；腾讯第一方免费提供实时 AI 建议；协议又多处把「商业性」作为加重点。所以**第一阶段不收费是风险最低的选择**，可以开捐赠渠道（爱发电、GitHub Sponsors）。对照 Riot 粉丝政策，众筹也算商业；但国服不受 Riot 约束，捐赠的风险远低于售卖 [推断]。
2. **许可证选项**（推断，按目标取舍）：
   - **MIT / Apache-2.0**：作品集价值最高，贡献门槛最低；别人可以闭源商用你的代码。从竞品看，真正值钱的是数据、品牌和服务，代码本身被抄走的损失有限。
   - **AGPL-3.0 + CLA（双许可）**：仍属 OSI 开源；别人想闭源商用或做 SaaS，就得来找你拿商业授权；作者保留以后做付费版的自由。代价是部分公司和个人回避 AGPL。
   - **PolyForm Noncommercial（同 TFT-Copilot）**：直接禁止他人商用，但不算开源，下游集成和贡献意愿都更低，「非商用」的边界也模糊。本项目定位是开源作品集，不太匹配。
   - **无论选哪个**：作者若想以后做付费增强，**必须保留完整版权**（CLA，或者只接受少量贡献）；另外把**数据和美术资源排除在代码许可之外**，单独声明来源与权利，因为代码许可无法授予腾讯或第三方数据的权利。
3. **若以后做付费增强，参照竞品的安全形态**：
   - 免费档完整可用。
   - 付费项选「去广告、社群、提前体验、深度赛后复盘、统计报表」这类**非局内**的增值。
   - **不把「局内实时建议」做成付费墙**。这是合规最敏感的部分，也正面撞上腾讯的免费 AI 助手。
   - LLM 成本用 **BYOK** 转给用户（TFTSense 模式），开发者既不承担模型成本，也不成为生成式 AI 服务提供方。
   - 收费前先解决美术素材授权、数据来源合法性和经营主体资质问题。
4. **定价参照**：订阅 $2–10/月（约 ¥15–70）；买断 $17。国服竞品无收费先例，第一方又免费，支付意愿预计明显低于国际服 [推断]。

## 待验证 / 未核实

- Mobalytics Plus 的 TFT 功能清单与分档价格：Plus 页 403，llms.txt 只给了价格区间。
- Blitz Premium 的价格（前端动态加载），以及有没有 TFT 专属付费功能。
- MetaBot Pro 的价格与功能清单；AI Coach 是否一直免费。
- DataTFT 桌面助手是否收费；「广告白名单」的发放对象是付费用户、合作作者还是内部人员。前端分包只抓了一部分。
- TFTSense 在 Riot Developer Portal 的登记状态。
- 腾讯针对收费第三方信息类工具（非外挂）的执法或诉讼先例。
- 国内经营资质（ICP 经营许可、生成式 AI 备案）在「开源客户端 + BYOK + 捐赠」模式下是否完全不适用，需要法律意见。

## 来源

产品与定价
- DataTFT 首页与前端分包：https://www.datatft.com/ ，https://www.datatft.com/assets/index-BmCL5Lk0.js （及其引用的 `bootstrap-*.js`、`AdStatsAdminView-*.js`、`AdWhitelistAdminView-*.js`）
- MetaTFT Patreon：https://www.patreon.com/metatft
- Mobalytics llms.txt：https://mobalytics.gg/llms.txt ；TFT Plus 页（403）：https://mobalytics.gg/tft/glp/plus ；对比页（403）：https://app.mobalytics.gg/tft/plus
- Blitz Premium：https://blitz.gg/pro （同 https://blitz.gg/premium ）；第三方价格列表：https://toolradar.com/tools/blitz/pricing ；Google Ad Manager 案例：https://www.google.com/ads/publisher/stories/blitz/
- TFTAcademy Academy+：https://tftacademy.com/academyplus ；首页：https://tftacademy.com/
- tactics.tools Patreon 说明：https://tactics.tools/patreon ；Patreon：https://www.patreon.com/tactics_tools ；首页（NitroPay 广告脚本）：https://tactics.tools/
- TFTSense 定价：https://tftsense.gg/pricing ；文档（BYOK、海克斯读取移除）：https://tftsense.gg/docs/
- MetaBot.GG：https://metabot.gg/en/download ，https://metabot.gg/en/download/teamfight-tactics
- TFT-Copilot：https://github.com/ZhongliangGuo/TFT-Copilot （LICENSE.md、README；GitHub API `repos/ZhongliangGuo/TFT-Copilot`）
- PolyForm Noncommercial 1.0.0：https://polyformproject.org/licenses/noncommercial/1.0.0

政策与法律
- Riot Developer Policies（General，含 Monetization）：https://developer.riotgames.com/policies/general
- Riot Legal Jibber Jabber：https://www.riotgames.com/en/legal
- 《腾讯游戏许可及服务协议》：https://game.qq.com/contract.shtml
- 腾讯诉 8868 租号不正当竞争案（二手报道）：https://www.ithome.com/0/584/276.htm
- 国服第三方工具公告与执法背景：见 [01-guofu-third-party-policy](01-guofu-third-party-policy.md)
