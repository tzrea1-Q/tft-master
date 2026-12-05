# 数据库与攻略库的数据源调研（PC 国服云顶之弈）

调研时间：2026-12-03/04（北京时间 12-04 凌晨）。下面写的「实测」都是本次用 curl 直接请求得到的结果，原始响应存放在会话 scratchpad 里，没有放进仓库。当前赛季：国际服与国服都处于 **S19「棱彩音乐盛典 / Prismatic Tour」首个版本 19.1**。

## TL;DR

| 来源 | 用途 | 国服对齐 | 获取方式 | 更新频率 | 风险 |
|---|---|---|---|---|---|
| **腾讯官方静态 JSON**（game.gtimg.cn `tft/js/*.js`） | 数据库主源 | 国服原生 | 公开 CDN GET，无需鉴权 | 跟版本走（双周，停机维护当天） | 接口未公开文档，路径或字段可能改；无明确授权条款 |
| **Riot Data Dragon** zh_CN `tft-*.json` | 数据库辅源、名称/ID 对照 | 名称与国服一致（94/94） | 官方公开 CDN | 跟国际服版本走 | 字段很少（无技能、数值、羁绊层级） |
| **CommunityDragon** `cdragon/tft/zh_cn.json` | 原本是最全的结构化源 | 名称为 Riot zh_CN | 公开 CDN | 历史上跟版本走 | **目前缺 S19**（TFT 已迁移到虚幻引擎，见下文），不能作为主源 |
| **掌盟/官网统计接口**（mlol.qt.qq.com `go/exploit/proxy`） | 攻略库·统计（国服原生） | 国服对局 | 未公开 POST 接口，实测免登录可用 | **按天**（dtstatdate） | 内部接口，随时可能加鉴权或改参数；无授权 |
| **官方阵容推荐 JSON**（`tftzlkauto/.../lineup_detail_total.json`） | 攻略库·文本＋结构（公众号作者写的） | 国服 | 公开 CDN GET | 新版本当天上新，版本内持续修订 | 同上；内容版权归作者 |
| **datatft.com（云顶大数据）** | 攻略库·统计＋运营文本 | **推断为国际服数据**（中文展示） | 私有 API：带签名头、有 IP 封禁和限流；资料库 JSON 是静态文件 | 统计持续更新；攻略文本人工更新 | 没有公开 API；在有反爬措施的情况下抓取，合规风险高，**不宜作为自动管线依赖** |
| NGA | 攻略库·文本 | 国服 | 版块需要登录（匿名访问返回 403「未登录」） | 社区随时更新 | 需要账号 Cookie；抓取违反站点意愿 |
| 微信公众号 | 攻略库·文本 | 国服 | 无公开检索（搜狗微信对 curl 返回空页） | 作者各自更新，版本更新日最密集 | 发现文章困难；可用官方阵容 JSON 间接获取 |

**结论**：数据库和国服统计都能通过腾讯官方的公开或半公开 JSON 每天自动更新，可行性高。datatft 适合人工参考，不适合做抓取依赖。文本攻略优先用官方阵容 JSON（其中已聚合公众号/主播作者的阵容和文字），NGA 和公众号只做人工补充。

---

## 1. 数据库（弈子 / 羁绊 / 装备 / 海克斯）

### 1.1 腾讯官方静态 JSON（推荐主源）

- URL（实测 HTTP 200）：
  - `https://game.gtimg.cn/images/lol/act/img/tft/js/chess.js`：弈子，102 条
  - `https://game.gtimg.cn/images/lol/act/img/tft/js/race.js`（35 条）和 `job.js`（14 条）：羁绊
  - `https://game.gtimg.cn/images/lol/act/img/tft/js/equip.js`：装备，172 条
  - `https://game.gtimg.cn/images/lol/act/img/tft/js/hex.js`：海克斯强化，355 条
- 每个文件都带头部 `{"version":"16.23","season":"2026.S19","modeId":"1","time":"2026-12-03 10:50:21", "data": ...}`。`time` 正好落在国服 19.1 停机维护窗口内（12-03 01:00–12:00），说明这些文件随国服上线同步更新。
- 字段（以 chess 为例）：`chessId`、`displayName`（中文名）、`hero_EN_name`（如 `DA_19_Ahri`，可与 Riot ID 对接）、`price`、`raceIds`/`jobIds`、`races`/`jobs`（中文羁绊名）、`skillName`、`skillIntroduce`/`skillDetail`（含 1/2/3 星数值）、`life`、`armor`、`spellBlock`、`attack`、`attackSpeed`、`attackRange`、`crit`、`lifeData`、`attackData`（各星级数值）、`chessRole`，以及图片 URL。race/job 含 `level`（层级效果）；equip 含 `formula`（合成配方）、`effect`；hex 含 `hexId`、`augments`（API 名）、`description`、`type`（阶级）。
- 这些文件是国服官网资料站 `https://lol.qq.com/tft/` 前端使用的数据，页面脚本里还引用了 `tftdatalib.umd.js` 等资源。
- 风险：没有公开文档，也没有使用条款，路径和字段可能随官网改版变化（这套路径多年未变，属经验判断）。应做 schema 校验并保留上一版本缓存兜底。

### 1.2 Riot Data Dragon（官方，字段少）

- `https://ddragon.leagueoflegends.com/api/versions.json`：最新为 `16.23.1`。
- `https://ddragon.leagueoflegends.com/cdn/16.23.1/data/zh_CN/tft-champion.json` / `tft-trait.json` / `tft-item.json` / `tft-augments.json`：实测已包含 S19（94 个弈子，如 `DA_19_Ahri`；Last-Modified 为 2026-12-01）。
- 字段只有 `id`、`name`、`cost`/`tier`、`image`；augments 另有 `description`。没有技能、数值和羁绊层级。
- 实测：DDragon zh_CN 的 94 个弈子与腾讯 chess.js 按 `hero_EN_name` 对齐后，**中文名 94/94 完全一致**；羁绊名也仅差 1 个（DDragon 多一个「神秘乐器」）。所以 Riot 的 zh_CN 文本可以视为国服文本，可用来交叉校验 ID 和名称。

### 1.3 CommunityDragon（当前不可作为主源）

- `https://raw.communitydragon.org/latest/cdragon/tft/zh_cn.json`（约 24 MB），`content-metadata.json` 显示 `16.23.8418428`；PBE 为 `16.24.8441371`。
- 历史上它是字段最全的源：`setData[]`（按 mutator 区分模式，如 `TFTSet17`、`TFTSet17_PAIRS`）包含 champions（ability.variables 各星级数值、stats）、traits（effects 层级变量）、items（composition 配方、effects）、augments。
- **实测：latest 和 pbe 的 tft JSON 里都没有 S19 数据**。最大 mutator 只到 `TFTSet18`，全文找不到 `DA_*19`，`game/assets/characters/` 下也只有 `tft18_*`。原因推测与 Riot 迁移有关：TFT 从 Set 18 起迁到虚幻引擎，并在之后推出独立 PC 客户端（[Riot FAQ](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/faq-tft-unreal-migration)：Set 18 是首个虚幻赛季，独立客户端在 Set 18 的四个补丁后上线）；国服 19.1 公告也写了「在向虚幻引擎转移的过程中……」。CDragon 解包的是 LoL Hextech 客户端，新的 TFT 客户端数据可能已不在其覆盖范围内。**这是推断，尚未得到 CDragon 方面确认。**
- 结论：CDragon 只能作为历史赛季的参考，不能指望它跟上国服当前版本。

### 1.4 国服与国际服的版本滞后

- 国际服 19.1：Riot 补丁说明发布于 2026-12-01 19:00 UTC，赛季页面发布于 12-02（[TFT game updates](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/)）。
- 国服 19.1：官方公告发布于 2026-12-02 19:13，**12-03 01:00–12:00 全区停机更新**（公告接口 `https://apps.game.qq.com/cmc/cross?serviceId=3&tagids=1983&limit=12&source=glzx&typeids=1`，正文接口 `https://apps.game.qq.com/cmc/zmMcnContentInfo?...&docid=6323774165689066645`）。
- 国服 18.7：国际服补丁说明 11-17；国服 11-19 00:00–12:00 停机更新。
- 公告列表显示国服约每两周一个版本（12-02、11-18、11-04、10-21…），与国际服节奏一致。**滞后约 1 天**，同一版本号内容一致。
- 国服公告原文：「国服的公告基于国服更新的实际版本数值，Riot 游戏设计团队如在版本内对平衡性进行调整，国服运营团队将根据更新筹备进度发布版本内更新公告」。也就是说，版本内热修可能有时差，需要以腾讯 JSON 为准。
- 掌盟版本列表 `https://mlol.qt.qq.com/go/database/versionlist?zone=lol&from=h5&v=1` 是 LoL 版本号与日期（16.23 → 2026-11-19），可用于版本识别。

## 2. 攻略库·统计

### 2.1 datatft.com（云顶大数据）

**提供的内容**（来自路由表和 sitemap）：阵容梯队（`/comps/tier`）、阵容排行（`/comps/rank`）、强化评级（`/augment/tier`）、装备评级（`/item/tier`）、数据检索器（`/explorer`，按弈子/羁绊/装备/海克斯筛选后统计对局）、英雄/装备/羁绊页、阵容模拟器（`/team-builder`）、概率表、攻略 `/tip`、PBE 对比，以及金铲铲版本。

**实测接口**（只做了少量只读请求，没有使用签名密钥）：
- 资料库是静态文件：`https://www.datatft.com/assets/h5-data-cn-18-Dcflr_hG.json`（约 400 KB，文件名带构建哈希，每次发版都会变）。包含 `heros18`、`races18`、`jobs18`、`equips18`、`hexs18`、`charms18`、`rates18`（概率表）、`databaseUpdateTime`，每条带中/英/繁搜索别名。另有 `/desktop-shell.json`（站点配置：tft 默认赛季 19、版本 19.1，评分规则如 `tier: diamond`）。
- 统计和攻略走 `https://api.datatft.com`（axios）。前端拦截器给每个请求加 `t`、`did`、`nonce`、`signature = MD5(t + nonce + did + 前端内置密钥)` 这几个头。错误码 `46001` 表示需要登录，`42901` 是限流提示。站点有 IP 封禁/解禁、请求白名单等后台页面（`IpUnblockAdminView`、`RequestWhitelistAdminView`），说明在主动反爬。
- 不带签名的 `POST /team/comps {}` 实测返回 `code:1` 和 36 个阵容（id、title、tier S/A…、heroId、titleApi）。`POST /team/strategy {"id":16233}` 返回 `playRate`（0.72）、`won`（16.9）、`top4`（52.6）、`place`（4.2773）、`core`/`open`/`earlyDesc`/`midDesc`/`finalDesc`（文字运营思路）、`equips`（每个弈子 3 组装备）、`teamUrl`、`jccCode`、`conditions`（检索条件）、`updateTime`（2026-11-20）。也就是说，部分接口目前没有强制校验签名，但不能保证一直如此。数据检索器（`/data/explore`）一类重接口没有测试。
- **数据来源（推断）**：检索器的服务器筛选项只有 Riot 国际服大区（BR/EUNE/EUW/JP/KR/LAN/LAS/ME/NA/OCE/RU/SEA/TR/TW/VN），没有 CN。默认段位是「钻石」，作者标签里把「国服高分选手」与「美服/欧服/亚太高分选手」并列。据此推断，**它的云顶统计主要基于 Riot 国际服对局（Riot API），用中文展示**，而不是国服对局。站点没有找到公开的数据来源说明（[Semrush](https://semrush.com/website/datatft.com/overview/) 只说明受众以中国为主）。
- 使用条款：`robots.txt` 只禁止 `/admin`、`/login`、`/tip/edit`。站内**没有找到公开 API 或服务条款**；前端代码里也没有找到用户协议文本。
- 评估：可以人工参考，也可以在 demo 里给出外链；**不建议把它作为自动抓取管线的依赖**。逆向签名或绕过限流与「严格合规、可公开展示」的前提冲突，接口随时可能收紧。如需同类统计，用 2.2 的国服官方接口更好，数据还是国服原生的。

### 2.2 国服官方统计（掌盟 / lol.qq.com/tft「胜率阵容」）——推荐

- 官网 `lol.qq.com/tft` 的前端脚本（`https://lol.qq.com/tft/assets/20261202/themewebsite-CVtBITml.js`）调用 `POST https://mlol.qt.qq.com/go/exploit/proxy`，用 body 里的 `req_alias` 区分接口。前端出现过的 alias 有：`tft_lineup_group_list`、`tft_lineup_rank`、`tft_lineup_all_detail`、`tft_hero_ranking`/`tft_hero_rank`、`tft_equip_ranking`/`tft_equip_rank`、`tft_two_equip_rank`、`tft_three_equip_rank`、`tft_augment_rank`、`tft_trait_rank`、`tft_trait_strength_trend`、`tft_lineup_key_chess_equip`、`tft_lineup_position`、`tft_match_overview`、`tft_recent_versions` 等。另有 `go/exploit/lineup/get_similar_win_rate_lineup`。
- 实测（免登录，仅带 Referer）：
  - `{"req_alias":"tft_hero_ranking","version_id":"v1","req_params":{"tier_part":"255","base_price":"1","iqueue_id":"1100","time_type":"d"}}` 返回 HTTP 200，`result:0`。每个弈子按天给出 `avg_rank`、`top_1_rate`、`top_4_rate`、`use_rate`，`dtstatdate=20261203`；此时仍是 S18 弈子，因为 S19 刚上线。
  - `{"req_alias":"tft_lineup_group_list",...,"req_params":{"queue_id":"1100","tier_part":"255","time_type":"d"}}` 返回 HTTP 200（约 780 KB），`dtstatdate=20261204`，**已经有 S19 数据**（如 K/DA 主羁绊）。共 102 个主羁绊分组，每个阵容包含 `lineup`（chessId 列表）、`core_chess`、`main_c_chess_equip`、`avg_rank`、`top_1_rate`、`top_4_rate`、`use_rate`、`use_num` 及各自的 `*_diff`（较上期变化）。
  - `queue_id 1100` 是排位；`tier_part` 是段位分段（`255` 疑为全段位，具体取值没有逐一验证）；`time_type d` 表示按天。赛季配置里 S19/S18 的 queueId 是 `1100`，S17 是 `6110`。
- 更新频率：**每日**。S19 上线次日就有阵容数据。
- 风险：这是内部接口，没有文档和授权（前端用 `credentials:"include"`，以后可能改为必须登录）。参数含义需要自己推断。建议低频调用（每天 1 次）、缓存，并准备好失效后的降级方案（只用阵容推荐文本和数据库）。用于自用/demo 风险较低，产品化前需要重新评估。

### 2.3 其他统计源

- Riot 官方 TFT API（`tft-match-v1` 等）：只覆盖国际服，**不含国服**；需要注册开发者 key 并遵守 Riot 开发者政策。如果想要「国际服高分段」作为参考，这是比抓 datatft 更合规的路线，但与国服 meta 有差异。
- 国服没有公开的对局/战绩 API。掌盟 App 内的数据与 2.2 同源。

## 3. 攻略库·文本

### 3.1 官方阵容推荐 JSON（推荐，文本＋结构兼得）

- `https://game.gtimg.cn/images/lol/act/tftzlkauto/json/lineupJson/s19/6/lineup_detail_total.json`（实测 200，约 620 KB）。历史赛季在 `.../s18/6/lineup_detail_total.json` 等路径。这是官网和掌盟「阵容推荐」的数据。
- 实测内容：27 个 S19 阵容，`rel_time` 均为 2026-12-03（国服上线当天），质量分级 SS/S/A，`simulator_season: 2026.S19`。作者为 **公众号/主播**（如「公众号兔顶之弈」8 套、「公众号云顶小猪」4 套、「公众号北派解说」3 套，以及抖音、斗鱼主播等）。
- `detail` 字段（JSON 字符串，解析时需要 `strict=False`）包含：
  - 结构化部分：`line_name`、`hexbuff`（推荐/替代海克斯 API 名）、`hero_location`（L6/L8/L9 及前期、中期站位，含装备和星级）、`equipment_order`、`carry_hero_equip_replace`、`hero_replace`、`search_card_rhythm`（D 牌节奏）、`early_round`/`metaphase_round`、`needLevel*`、羁绊组合 `contact`。
  - 文本部分：`early_info`（前期）、`d_time`（D 牌时机）、`equipment_info`、`location_info`（站位）、`enemy_info`（克制/强度）、`hex_info`、`hero_task_info`（解锁机制）。
- 用途：可以直接作为 RAG 语料，也能映射到结构化阵容库（ID 与 chess.js 及 Riot API 名一致）。等于官方已经把一部分公众号攻略整理成结构化数据。
- 更新频率：每个版本上新，版本内持续修订（`update_time`/`rel_time`）。风险同 1.1（未公开接口）；文字版权归作者，公开 demo 时应注明出处，不要整段转载。

### 3.2 官方公告 / 新闻

- `https://apps.game.qq.com/cmc/cross?serviceId=3&tagids=1983&...`（云顶版本公告列表，实测免鉴权）和 `zmMcnContentInfo?docid=...`（正文 HTML）。可用于自动侦测新版本和抽取平衡改动，**作为版本切换触发器很合适**。

### 3.3 NGA

- 用匿名 curl 访问 NGA 的版块列表页（实测 `https://bbs.nga.cn/thread.php?fid=-7` 和 `ngabbs.com` 的同一路径；该 fid 是通用版块，未确认云顶版块的具体 fid）都返回 **403「未登录」**，robots.txt 返回 404。必须带登录 Cookie 才能读。可获取性差，自动抓取需要模拟登录态，与合规前提冲突。只建议人工阅读或摘录。

### 3.4 微信公众号

- 文章本身（`mp.weixin.qq.com/s/...`）单篇可以读，但**没有公开的列表或检索接口**。搜狗微信搜索对 curl 返回空页面（反爬）。主力作者（兔顶之弈、云顶小猪、北派解说等）的阵容已经通过 3.1 进入官方 JSON，**用 3.1 即可间接覆盖公众号攻略的核心内容**。
- 更新节奏：版本更新日（双周周三/四）前后最密集。

### 3.5 掌盟社区 feed

- 前端引用了 `mlol.qt.qq.com/go/content_svr/feeds/tft_lineup_moment` 等 feed 接口，未实测。内容以短视频和社区帖为主，优先级低。

## 4. 对自动更新管线的建议

1. **版本触发**：每天轮询官方公告列表（3.2）和 chess.js 头部的 `version`/`season`/`time`，有变化就整体重建数据库，并给攻略库打上新版本标签。
2. **数据库**：以腾讯 JSON（1.1）为主，DDragon（1.2）做 ID/名称校验，CDragon 只用于历史赛季。
3. **统计**：每天调用一次国服官方接口（2.2）。如果接口失效，降级为只用阵容推荐（3.1）里的 SS/S 分级。
4. **文本**：在版本内每天同步官方阵容 JSON（3.1），按 `update_time` 增量更新。NGA、公众号、datatft 只做人工补充，不进自动管线。
5. **赛季切换失效处理**：用 `season` 字段（如 `2026.S19`）做命名空间，旧赛季数据只读归档。

## 主要来源

- 腾讯官方：`https://lol.qq.com/tft/`；`https://game.gtimg.cn/images/lol/act/img/tft/js/{chess,race,job,equip,hex}.js`；`https://game.gtimg.cn/images/lol/act/tftzlkauto/json/lineupJson/s19/6/lineup_detail_total.json`；`https://mlol.qt.qq.com/go/exploit/proxy`；`https://mlol.qt.qq.com/go/database/versionlist`；`https://apps.game.qq.com/cmc/cross?serviceId=3&tagids=1983&limit=12&source=glzx&typeids=1`（19.1 公告 docid 6323774165689066645，18.7 公告 docid 8159657140079415857）
- Riot：[TFT game updates](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/)；[FAQ TFT Unreal Migration](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/faq-tft-unreal-migration)；`https://ddragon.leagueoflegends.com/cdn/16.23.1/data/zh_CN/tft-champion.json`
- CommunityDragon：`https://raw.communitydragon.org/latest/cdragon/tft/zh_cn.json`、`https://raw.communitydragon.org/latest/content-metadata.json`、`https://raw.communitydragon.org/pbe/content-metadata.json`
- datatft：`https://www.datatft.com/`、`/robots.txt`、`/sitemap.xml`、`/desktop-shell.json`、`/assets/http-BTJ0M79q.js`（请求签名与错误码）、`/assets/h5-data-cn-18-Dcflr_hG.json`、`https://api.datatft.com/team/comps`、`/team/strategy`
- NGA：`https://bbs.nga.cn/thread.php?fid=-7`（匿名访问返回 403 未登录；该 fid 为通用版块，用于测试访问策略）
