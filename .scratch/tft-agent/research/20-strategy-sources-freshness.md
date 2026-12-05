# 攻略库的高质量来源与新鲜度（PC 国服云顶之弈 S19）

调研时间：北京时间 2026-12-05 中午（S19 国服上线后第 2 天，19.1 版本，12-04 已有一次不停机热补）。本文接着「数据库与攻略库的数据源调研」（research/03）写，那里已经确认的事实（腾讯静态 JSON、掌盟 `go/exploit/proxy` 免登录可用、官方阵容 JSON 的结构、datatft/NGA 的限制）这里不再重复。「实测」指本次用 curl 或 article2md 实际请求得到的结果。原始响应放在会话 scratchpad，没有进仓库。标「推断」的内容没有得到一手确认。

## 结论摘要

1. **掌盟统计接口可以作为「当前什么强」的主信号，但只能用来比相对排名，不能直接读绝对值，也不能依赖高段位切片。**
   - `tft_lineup_group_list` 每天给出 S19 国服排位的阵容分组，含平均名次、前四率、登顶率、登场数和较上期的变化。
   - 它统计的是最终成型的阵容，有明显的幸存者偏差：按登场数加权的平均名次是 2.63，前四率 86%。
   - 全段位（`tier_part=255`）和「黄金+铂金+翡翠」（`tier_part=2`）已经是 S19 数据。「钻石以上」（`tier_part=1`）实测仍返回 S18 数据（`dtstatdate=20261203`，弈子 0% 属于 S19）。
   - 另一个接口 `tft_lineup_rank` / `tft_match_overview`（官网「数据检索」，标注「每3小时更新」）支持按版本、段位和 1–14 天窗口筛选，但实测有行数据自相矛盾，需要做校验。
2. **国服原生、可自动获取的文本来源很少。** 能稳定自动拉取的只有两个，其余都需要人工给出链接，再用 article2md 收录：
   - 官方阵容推荐 JSON，但它按版本更新，并不每天更新；
   - 掌盟云顶资讯 feed（`cmc/cross` tagid 118531），公开 JSON，每天几十条，其中 74% 是视频。
3. **官方攻略栏目已经停更。** lol.qq.com/tft 的「攻略」栏目（tagid 122120–122132）最新一篇是 2026-09-16，不能作为来源。
4. **文本来源的质量梯队**（详见来源清单）：
   - 第一梯队：林小北Lindo（B 站 185 万粉，另有公众号）、GoDlike_神超（每个版本出「X.Yb 阵容排行」系列）；
   - 第二梯队：官方 JSON 的签约作者，即公众号兔顶之弈、云顶小猪、北派、小鱼一图流，以及抖音一枝与棋、三米；
   - 第三梯队：掌盟 feed 作者 rixure，写热补后的环境分析，有数值推演。
   - 唯一公开写明统计方法的数据型创作者是「云顶铲学家」，但他的数据来自外服前 100，而且账号是 12-03 新开的。
5. **过期判定以版本和热补为硬门槛，以统计排名变化为软信号，发布日期只用来识别「上线前的理论阵容」。**
   - 发布时间早于国服该版本上线的内容，一律标为「理论」。19.1 的分界点是 2026-12-03 12:00。
   - 热补（`tft_recent_versions` 出现新 build，或出现「不停机更新公告」）涉及到的阵容，转为「待复核」。
   - 某套阵容在掌盟统计里连续 3 天跌出前列，或者样本量不足，就降权。
6. **article2md 需要先补两处才能支撑新鲜度判断：**
   - 公众号适配器已经能抽取发布时间（`#publish_time`），但没有写进 front matter，需要加一个 `published` 字段；
   - lol.qq.com 掌盟文章页用通用抽取可以拿到正文，但导航等页面杂项很多，建议加一个适配器。

## 掌盟统计接口

### 接口与别名（实测）

前端版本：`lol.qq.com/tft` 当前入口是 `assets/20261204/themewebsite-CLpPxEzd.js`。research/03 引用的 20261202 构建已经替换。请求的封装在页面引入的 `game.gtimg.cn/images/lol/zmtftzone/winlineuplibpbe/tftdatalib.es5.umd.js` 和 `.../tfth5lib/data/v1/tftdatalib.umd.js` 里。所有别名都走 `POST https://mlol.qt.qq.com/go/exploit/proxy`，body 是 `{"req_alias", "version_id", "req_params"}`。前端还写了预发布环境 `mlolpre.qt.qq.com`。

| 别名 | 必需参数（前端校验） | 用途 | 本次实测 |
|---|---|---|---|
| `tft_recent_versions` | `env:"0"` | 近期版本 build 及其生效时间窗 | 200，免登录 |
| `tft_lineup_group_list` | `queue_id`、`tier_part`、`time_type`（另有 `version_id`、`is_return_source:0`） | 主羁绊分组的胜率阵容（官网「胜率阵容」） | 200，免登录 |
| `tft_lineup_rank` | `stime`、`etime`（YYYY-MM-DD），另有 `version`、`tier`、`level`、`queueId`（JSON 数组字符串）、`minSampleSize`、`limit` 等 | 「数据检索」的阵容榜 | 200，免登录 |
| `tft_match_overview` | 同上 | 筛选条件下的总样本数和名次分布 | 200，免登录 |
| `tft_lineup_change_list`、`tft_main_trait_lineup`、`tft_lineup_all_detail`、`tft_lineup_position`、`tft_lineup_key_chess_equip`、`tft_trait_strength_trend`、`tft_hero_rank(ing)`、`tft_equip_rank(ing)`、`tft_two/three_equip_rank`、`tft_trait_rank`、`tft_excessive_lineup_matchup` | 见前端 | 阵容详情、变阵、站位、羁绊趋势、单卡、装备 | 未逐一测试 |
| `tft_augment_rank` | 前端会附加 `acctype/appid/openid/access_token`（白名单逻辑） | 强化符文榜 | **需要登录**，不纳入 |
| `tft_6130_*` | — | 另一个队列（6130）的同类接口 | 未测试 |

请求量：本次一共向 mlol 发了 10 次左右 POST，每次单发。只带 `Content-Type`、`Referer: https://lol.qq.com/`、`Origin`，没有 Cookie，也没有任何身份信息。

### 参数含义（来自前端常量，实测部分已验证）

- `tier_part`（`tft_lineup_group_list` 用）：`255` 全部段位、`0` 大师以上、`1` 钻石以上、`2` 黄金+铂金+翡翠、`3` 黄金以下。官网胜率阵容页默认用 `2`。
- `tier`（`tft_lineup_rank`/`overview` 用）：`""` 不限、`2+` 白银及以上、`3+` 黄金及以上、`4+` 铂金及以上、`5+` 翡翠及以上、`6+` 钻石及以上、`7+` 大师及以上。数据检索页默认 `2+`。
- `time_type`：
  - `tft_lineup_group_list` 的前端取值有 `d`（research/03 用的）、`d_grouping_v3`（羁绊页）、`d_grouping_v5`（胜率阵容页，配合 `version_id:"dgroup_v5"`）。
  - 数据检索的时间窗由 `stime/etime` 表达，界面选项是近 1、2、3、5、7、14 天，默认 2 天，页面文案为「每3小时更新」。
  - 实测 `stime=2026-11-20` 和 `2026-10-01` 都返回 `invalid param: stime`。**推断**：只能查最近约 14 天，更早的历史必须自己每天存档。
- `queue_id`：`1100` 是 S19 排位，research/03 已确认。

### 返回字段

`tft_lineup_group_list`（`tier_part=255, time_type=d`，约 876 KB）：
- 顶层：`dtstatdate`/`period`（实测 `20261205`）、`main_traits_data[107]`、`transfer_traits_data[107]`。这是**只有最新一期的快照，没有日期参数**。
- 每个分组：`main_trait_list`（羁绊 ID + 人口）、`score`（**推断**是组内平均名次一类的指标，越小越好，返回时按它升序排列；它不考虑样本量，样本只有 190 的组也能排在第一）、`info.list[]`。
- 每套阵容：
  - 构成：`lineup`（chessId）、`core_chess`/`free_chess`（核心与灵活位）、`main_c_chess`、`assist_chess`、`main_c_chess_equip`、`assist_chess_equip`、`sub_trait_list`；
  - 统计：`avg_rank`、`top_4_rate`、`top_1_rate`、`use_num`（登场数）、`use_rate`（登场率），以及以上各项的 `*_diff`（**推断**是与上一期相比的变化）。
- `d_grouping_v5` 版额外有 `rune_id_group`（推荐强化符文 API 名）、`unpopular_lineup`（冷门标记）、`second_assist_chess`，`id` 形如 `winlineup_<base64>`。

`tft_lineup_rank`：
- 每行字段：`comp_s`（对局数）、`comp_rate`（出场率）、`avg_rank`、`avg_rank_delta`（名次差，**推断**是相对总体平均名次的差值）、`top1_cnt`/`top4_cnt`、`tier`（S/A/B/C）、`lineup_tag`（`8级D牌`/`7级D牌`/`6级D牌`/`低费快D`/`稳健运营`）、`final_level`、三个 C 位的装备，以及阵容的羁绊和弈子 API 名。`total` 是同一筛选条件下的总样本数。
- 前端会按 `comp_s` 降序排列，不满 `minSampleSize`（默认 10）的阵容会被过滤掉。

`tft_match_overview`：`total_games`、`avg_rank`、`avg_level`、`top1_cnt`、`top4_cnt`、`rank_dist`、`level_dist`。前端在 `total_games > 6,000,000` 时会提示「数据结果过多，请添加筛选条件」。

`tft_recent_versions`（实测）：
- `19.1.6072346`，从 2026-12-04 10 时起；
- `19.1.6065719`，从 2026-12-03 04 时起；
- `18.7.6012987`，截止 2026-12-03 01 时；
- 另有 LoL 的 16.23 两个 build。

同一大版本内出现新 build，正好对应掌盟 feed 里「2026年12月4日 不停机更新公告」，以及 Riot 补丁说明页的「MID-PATCH UPDATES」小节。**它可以作为热补触发器。**

### 样本量与段位切分（实测）

| 查询 | 结果 |
|---|---|
| `overview`，12-04~12-05，不限段位 | `total_games` 12,186,174（份终盘；`rank_dist` 各名次之和与之相等），`avg_rank` 3.72 |
| 同上，`3+`（黄金+） | 2,601,341 |
| 同上，`4+`（铂金+） | 368,137 |
| 同上，`6+`（钻石+） | **758** |
| `lineup_group_list`，`tier_part=255` | 107 组 / 624 套，`use_num` 合计 772,720，每套中位数 357，全部大于等于 50，S19 弈子占 100% |
| `lineup_group_list`，`tier_part=2`，`d_grouping_v5` | 63 组，S19 弈子占 100% |
| `lineup_group_list`，`tier_part=1`（钻石+） | 33 组 / 51 套，`dtstatdate=20261203`，**S19 弈子占 0%（仍是 S18 数据）** |
| `lineup_rank`，`version=19.1.6065719`，12-03~12-05，不限段位 | 100 行，`total` 8,067,633，登场数最高的是「离子火花3+爵士乐3 金克丝」，`comp_s` 114,177 |

解读：
- **赛季初高段位样本极少。** 段位刚重置，钻石+两天只有 758 份。所以 MVP 的主信号应该用 `255` 或 `2`，等赛季中期再切到 `0`/`1`。在那之前，高段位切片必须检查 `dtstatdate` 和弈子是否属于本赛季，否则会误用上赛季的数据。
- **幸存者偏差。** 按登场数加权，`lineup_group_list` 的平均名次是 2.63、前四率 86%，说明它统计的是「打出这套成型阵容」的终盘。`overview` 的名次分布也不均匀：第 1 名 254 万，第 8 名 95 万。**推断**：早死、没成型的盘面没有计入，或计入得很少。所以 `avg_rank` 只适合在同一来源内部比较相对高低，不能与 4.5 比较，也不能与外服站的数字直接比较。
- **数据有自相矛盾的地方。**
  - `lineup_rank` 加版本筛选时，100 行里有 3 行 `top1_cnt` 或 `top4_cnt` 大于 `comp_s`。
  - 改用 `tier=4+` 加 2 天窗口时，出现 `avg_rank` 大于 8（例如 10.6）、`top1_cnt` 大于 `comp_s` 的行。
  - 入库前必须做一致性校验：`avg_rank` 在 [1,8] 内、`top1 ≤ top4 ≤ comp_s`、样本量不低于阈值。
- `use_rate` 精度只有 4 位小数，很多阵容是 `0`。比较热度应该用 `use_num`。

### 能否作为主信号

**能，但要附加以下条件**：
- 每天拉一次 `tft_lineup_group_list`（`255` 和 `2` 两档），本地存档形成时间序列，因为接口不提供历史。
- 用 `min use_num` 过滤后按 `avg_rank` 排序，作为「当前强度」；`use_num` 作为「热度」；`*_diff` 和本地存档的差值作为「趋势」。
- `tft_lineup_rank` 作为第二视角：有版本过滤，有 `lineup_tag` 运营类型，每 3 小时更新。但必须先过一致性校验。
- 风险和 research/03 一样：内部接口，没有授权，随时可能改版。实际上 `tft_augment_rank` 已经要求登录，前端构建在 12-02 到 12-04 之间也换过一次。失效时降级为只用官方阵容 JSON 和人工收录。

## 来源清单（表格）

更新频率依据：B 站搜索接口按作者 mid 过滤后的发布时间（匿名请求可用；空间投稿接口匿名访问被风控，返回 -352/412，没有继续尝试），以及 cmc 接口的 `sCreated` 字段。粉丝数是 2026-12-05 B 站搜索返回的数值。

| # | 来源 | 平台 / 获取方式 | 更新频率（实测） | 内容结构 | 质量信号 | 版权 / 转载 | 结论 |
|---|---|---|---|---|---|---|---|
| S1 | 掌盟 `tft_lineup_group_list` | 公开 POST，免登录 | 每日一期（`dtstatdate`） | 阵容、核心/灵活位、主 C 和副 C 装备、羁绊；v5 带推荐强化符文 | 国服排位实盘，全段位单期约 77 万份终盘 | 腾讯内部接口，没有公开授权 | **主信号** |
| S2 | 掌盟 `tft_lineup_rank` / `tft_match_overview` | 同上 | 「每3小时更新」（页面文案），可选 1–14 天 | 阵容、三 C 装备、运营标签（几级 D）、终局等级 | 可按版本和段位过滤，有 `minSampleSize` | 同上 | 第二信号，需校验 |
| S3 | `tft_recent_versions` + 官方版本公告（`cmc/cross` tagid 1983）+ 掌盟 feed 公告（tag 118638，如「不停机更新公告」） | 公开 JSON | 版本双周一次，热补不定期 | 版本号、build、生效时间 | 官方 | — | **过期触发器** |
| S4 | 官方阵容推荐 JSON（`tftzlkauto/.../s19/6/lineup_detail_total.json`） | 公开 CDN | 一个赛季内按版本整体重发：S18 的 39 套 `rel_time` 都是 11-04（18.6），18.7 期间没有重发；单套 `update_time` 分散在 8–10 月 | research/03 已述：站位、装备、D 牌节奏、强化符文、解锁等，结构最全 | 署名作者（见 S7），有 SS/S/A 分级 | 文字版权归作者 | 打法文本主源；新鲜度弱 |
| S5 | 掌盟云顶资讯 feed（`apps.game.qq.com/cmc/cross?serviceId=245&source=zm&tagids=118531&typeids=1,2`） | 公开 JSON 列表；文字类文章用 `lol.qq.com/news/detail.shtml?docid=…&p0=245&source=zm` 打开，**article2md 通用抽取实测能拿到正文和配图**（混有导航杂项） | 50 条覆盖 12-03 10:17 到 12-05 10:53（约 25 条/天） | 50 条中 37 条是视频（`iInfoType=2`），13 条是图文；带 `sSubTypeName`（如「版本阵容（玩法攻略）」）和赛季标签 144147「云顶s19」 | 作者质量参差（另有商业化和娱乐内容）；rixure 有热补后的数值推演（如 K/DA 回蓝时间表） | 作者授权掌盟发布；转载需作者同意（推断） | **自动发现入口**，按作者白名单和子类型过滤 |
| S6 | 林小北Lindo | B 站（185.5 万粉，「bilibili 知名游戏UP主」认证）；签名写有同名「阵容码一图流」公众号；官方 JSON 里的身份是「斗鱼\|林小北Lindo」 | 12-01 至 12-05 有 6 条 S19 视频，接近每天一条 | 1–7 分钟短视频：T0/T1 阵容合集、单阵容教学、功能卡解读；公众号是一图流加阵容码 | 播放 8–27 万；国服头部 | 原创视频，版权归作者 | 第一梯队；公众号文章用 article2md 收录 |
| S7a | GoDlike_神超 | B 站（83.4 万粉，签名自述为 LOL 前职业选手） | S18 期间每个版本和每个 b 补丁各有一期「【X.Yb阵容排行】」（如 10-01 的 18.3b、10-10 的 18.4b、10-27 的 18.5b，标题写有「结合toc比赛/排位」）；S19 在 12-02 出了开服十套 | 1–3 分钟阵容排行加解读 | 播放 7–24 万；周期性的排行栏目，适合做「每个补丁一次」的校准 | 原创视频 | 第一梯队（人工看完后摘要） |
| S7b | 官方 JSON 签约作者：公众号**兔顶之弈**（8 套；B 站签名把公众号引到「兔竞经理」）、**云顶小猪**（4 套；简介「全赛季千分王者」，B 站自述「王者1753」「TOC全国赛选手」）、**北派解说**（3 套，公众号「云顶北派」）、**小鱼一图流**（2 套；B 站 25 万粉，自述「现在主做公众号」）、抖音**一枝与棋**、**三米**（各 2 套，简介「二区第一」「一区千分王者」） | 公众号文章：用户给链接，article2md（有 weixin 适配器，可用登录会话）；抖音：没有可行的自动获取方式 | 公众号版本更新日前后最密集（research/03）；小猪的 B 站约每周 1–2 条 | 一图流、阵容码、运营文字 | 自报段位（千分王者等，**未核实**）；被官方选入 JSON 是一个背书 | 公众号原创声明：带声明的文章转载需原作者授权或开白名单（[digitaling](https://www.digitaling.com/articles/41941.html)，二手报道） | 第二梯队；人工收录 |
| S8 | 云顶铲学家（B 站，「云铲日报」和「阵容TOP10」） | B 站视频，简介里写明统计口径 | 12-03 起每天 2 条 | 热度榜、强度分档、三套一图流（起手、搜牌、解锁、出装、站位） | **口径透明**：韩、越、欧西、北美各服冻结前 100 名，去重 2,789 场、6,613 份终盘，数据来自 OP.GG；但这是**外服**数据，配音由 AI 合成，账号只有 18 粉，12-03 才开 | 原创（`copyright=1`） | 外服对照信号，只作交叉验证 |
| S9 | 云顶王者课堂、花花九、云顶魔术师黄莲（B 站 25.5 万粉）、全方位金铲铲教学（校长切片）等 | B 站 | 黄莲每天 1–3 条对局录播（20–26 分钟）；王者课堂 12-03 一天发 8 条以上；花花九每 1–3 天一条 | 对局录像、单阵容教学 | 主播实战，有案例，但不是统计 | 原创 | 只做人工参考，不进 MVP |
| S10 | lol.qq.com/tft「攻略」栏目（tagid 122120/122121，子类 122122–122132） | 公开 JSON | **最新一篇 2026-09-16，已停更** | — | — | — | 不收录 |
| S11 | NGA、抖音、datatft、17173/游民等聚合站 | NGA 需要登录（03）；抖音没有可行的抓取方式；datatft 有反爬，且是外服数据（03）；聚合站转载公众号内容，有的是 AI 摘要 | — | — | 二手或权属不清 | 转载链条不清 | 不收录 |

补充说明：
- **云顶和金铲铲的环境不同。** rixure 对两边分别发「云顶之弈19.1版本 12月3日10套阵容推荐」和「金铲铲之战 19.1版本 12月3日 9套阵容推荐」。B 站大量视频同时打【金铲铲之战】【云顶之弈】两个标签。收录时要标注平台；只写金铲铲的内容不进 PC 库。
- **上线前的内容。** 小鱼一图流 11-19、11-20 的 S19 视频和花花九 11-21 至 11-30 的视频都发布在国服上线（12-03）之前，按测试服写的。

## 过期判定

每张攻略卡片（阵容、来源、作者、`published`、`patch`、`build`、`platform`）带一个状态：`理论` / `现行` / `待复核` / `过期`。规则按优先级排列：

1. **赛季和平台（硬性）**：`season` 与当前 `chess.js` 的 `season` 不一致，判为过期；`platform=金铲铲` 不进 PC 库。
2. **版本号（硬性）**：
   - 卡片的 `patch` 落后当前版本 1 个，判为待复核；落后 2 个及以上，判为过期。
   - 当前版本从 `tft_recent_versions` 的 `version_id` 或 `chess.js` 头部的 `version`/`time` 读取。
3. **热补（半硬性）**：
   - `tft_recent_versions` 在同一大版本内出现新 build，或掌盟 feed 出现「不停机更新公告」，或 Riot 补丁说明页新增「MID-PATCH UPDATES」日期小节，都视为发生了热补。
   - 发布时间早于热补生效时间、且涉及被改动弈子/羁绊/装备的卡片，转为待复核。
   - MVP 里如果做不了「是否涉及」的判断，就让早于热补的卡片全部降权一档。
4. **发布日期（只用来识别理论阵容）**：
   - 发布时间早于该版本国服上线时间（19.1 是 2026-12-03 12:00，即停机结束）的，标为 `理论`。
   - 理论卡片只有在规则 5 里得到统计支持后，才能升为 `现行`。
   - 在同一版本内，单看「发布了几天」不判过期。**推断**：版本内的强度变化主要由热补和环境演化驱动，由规则 3 和 5 捕捉。
5. **统计排名变化（软信号，每天跑）**：
   - **匹配**：把卡片映射到 `tft_lineup_group_list`（`tier_part=255`，另取 `2` 做对照）。条件是主羁绊相同，且核心弈子与 `core_chess` 的重合度不低于 70%（阈值是建议值，需要用 S19 数据校准）。
   - **合格样本**：`use_num ≥ 1000`（`255` 档）或 `≥ 200`（`2` 档）。高段位档在 `dtstatdate` 过期或弈子不属于本赛季时一律忽略。
   - **升温**：匹配到的阵容在合格样本里，按 `avg_rank` 排进前 15，判为现行，强度可信。
   - **降温**：连续 3 天跌出前 25，或本地存档里的 `avg_rank` 比 3 天前高出 0.3 以上，转为待复核。
   - **无数据**：连续 3 天找不到匹配，或样本不合格，判为「无数据支撑」，只保留打法文本，不能作为「版本强势」推荐。
   - **一致性**：如果某一期接口数据没通过一致性校验（`avg_rank` 不在 [1,8] 内、`top1 > top4`、`dtstatdate` 超过 2 天没变），当天就不更新任何状态。
6. **展示**：agent 引用卡片时同时显示状态和「最后一次被统计确认的日期」，延续 07 的出处溯源要求。

## MVP 收录建议

| 优先级 | 来源 | 方式 | 刷新节奏 |
|---|---|---|---|
| 1 | S1 `tft_lineup_group_list`（`255` 和 `2`，`time_type=d`；`d_grouping_v5` 可选，用于拿推荐强化符文） | 自动，2 次 POST，本地按日存档 | 每天 1 次（北京时间午后；**推断**新一期在白天生成），新 build 后第二天加跑一次 |
| 2 | S3 版本和热补触发（`tft_recent_versions` + tagid 1983 公告 + feed 公告标签） | 自动 | 每天 1 次 |
| 3 | S4 官方阵容推荐 JSON | 自动，用 `Last-Modified` 做条件 GET | 每天 1 次；有变化才重新解析 |
| 4 | S2 `tft_lineup_rank`（`version` = 当前 build，`tier=""` 或 `3+`，2 天窗口，`minSampleSize` ≥ 100） | 自动，过一致性校验后作为第二视角 | 每天 1 次 |
| 5 | S5 掌盟云顶 feed | 自动拉列表（只要 `iInfoType=1` 图文、子类型为「版本阵容」或「版本解读」、带赛季标签、作者在白名单里，如 rixure）；正文用 article2md | 每天 1 次 |
| 6 | S6 林小北Lindo 公众号和 B 站 | 人工：用户转发公众号链接，article2md 收录；B 站视频由用户看后写要点 | 每个版本或热补后 1 次 |
| 7 | S7a GoDlike_神超「X.Yb 阵容排行」 | 人工摘要 | 每个补丁（含 b 补丁）1 次 |
| 8 | S7b 公众号：云顶小猪、兔顶之弈/兔竞经理、小鱼一图流、云顶北派 | 人工：article2md（weixin 会话） | 每个版本 1 次，热补后按需 |
| 9（可选） | S8 云顶铲学家 | 人工，标注「外服样本」，只用于和 S1 交叉验证 | 每周 1 次 |

article2md 的配套改动（建议提给 article2md 仓库）：
1. front matter 增加 `published`（weixin 适配器已经抽取了 `#publish_time`，只是没有输出）。
2. 为 `lol.qq.com/news/detail.shtml` 加一个适配器：正文区域加 `rixure 2026-12-05 05:05:08` 这种作者和时间行，去掉导航和页脚。
3. 收录卡片要记录 `platform`（云顶/金铲铲）和 `patch`。由 LLM 归纳时从标题或正文里识别，识别不出来就标为「未知」，转人工确认。

## 风险与未决

- **接口风险**：所有掌盟别名都是内部接口，没有授权。`tft_augment_rank` 已经要求登录，构建在 12-02 和 12-04 之间也换过。频率要克制（每天个位数次请求），要缓存，失效时降级。公开 demo 前需要重新评估（与 research/03 和 01 的结论一致）。
- **口径未知**：
  - `time_type=d` 的统计窗口（是不是严格 24 小时）、`score` 的公式、`*_diff` 的基期，都没有找到一手说明。
  - 幸存者偏差的具体机制是推断。
  - `lineup_rank` 的矛盾行原因不明。
- **高段位切片**：S19 初期钻石以上样本太少，`tier_part=1` 仍在返回 S18 数据。何时恢复要持续观察。在此之前，「高分段强势」没有国服来源。
- **视频内容**：头部创作者（林小北、神超、黄莲）主要发视频。字幕或转写在 B 站通常需要登录，或要走另外的接口，MVP 里没有自动化方案，只能人工摘要。抖音完全不可获取。
- **公众号发现**：没有公开检索（research/03 已述：搜狗返回空页），只能靠用户订阅后转发链接。来源覆盖取决于用户的阅读习惯。
- **自报段位未核实**：作者简介里的「千分王者」「二区第一」等都是自述。官方 JSON 的收录可以算一层弱背书。
- **版权**：
  - 收录全文和配图只存在本地，不进仓库（08、14 已确定）。agent 输出时只引用归纳后的要点并附原链接。
  - 公众号原创声明文章的转载需要授权（二手报道）。
  - B 站用户协议规定上传者对内容负责、须拥有或取得授权（[哔哩哔哩用户使用协议](https://www.bilibili.com/blackboard/protocal/international_hans.html)，现行版本未逐条核对）。部分 UP 主在签名里写了「禁止搬运」。
  - 本地私用和摘要的法律边界不是本票的调研范围。
- **外服信号的适用性**：云顶铲学家、datatft 和 Riot API 系的站点都用外服数据。国服和外服同一版本号内容一致（research/03），但环境可能不同，只能用于交叉验证。

## 来源

一手（本次实测）：
- 掌盟接口：`POST https://mlol.qt.qq.com/go/exploit/proxy`，别名 `tft_recent_versions`、`tft_lineup_group_list`（`d`、`d_grouping_v5`；`tier_part` 255/2/1）、`tft_lineup_rank`、`tft_match_overview`
- 官网前端：`https://lol.qq.com/tft/`（入口 `assets/20261204/themewebsite-CLpPxEzd.js` 及其 chunk，含段位和时间窗常量、DataSearch 的「每3小时更新」）；`https://game.gtimg.cn/images/lol/zmtftzone/winlineuplibpbe/tftdatalib.es5.umd.js`（Last-Modified 2026-04-29，各别名的必需参数和 `mlolpre` 环境）；`https://game.gtimg.cn/images/lol/tfth5lib/data/v1/tftdatalib.umd.js`
- 资讯和公告：`https://apps.game.qq.com/cmc/cross?serviceId=245&source=zm&tagids=118531&typeids=1,2`（掌盟云顶 feed）；`...serviceId=245&source=zm&tagids=122120|122121|122123|122127&typeids=1,2&logic=or`（官网攻略栏目，最新 2026-09-16）；`...serviceId=3&tagids=1983&source=glzx&typeids=1`（版本公告）；`https://lol.qq.com/news/detail.shtml?docid=12712476026327535761&p0=245&source=zm`（rixure「19.1b热补后…」，article2md 实测）
- 官方阵容 JSON：`https://game.gtimg.cn/images/lol/act/tftzlkauto/json/lineupJson/s19/6/lineup_detail_total.json`（Last-Modified 2026-12-03 11:15 GMT）、`.../s18/6/lineup_detail_total.json`
- 腾讯资料：`https://game.gtimg.cn/images/lol/act/img/tft/js/{chess,race,job}.js`
- Riot：[Teamfight Tactics patch 19.1](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/)（含「MID-PATCH UPDATES / DECEMBER 2ND」小节）；[TFT game updates](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/)
- B 站：`https://api.bilibili.com/x/web-interface/search/type`（用户和视频搜索，匿名加 buvid3）；`https://api.bilibili.com/x/web-interface/view?bvid=BV1WHkHzdE8G`、`BV1i5krzAE23`（云顶铲学家的统计口径）；创作者主页 `https://space.bilibili.com/18343134`（林小北Lindo）、`/388063772`（GoDlike_神超）、`/698281476`（云顶小猪）、`/1646167043`（兔顶之弈）、`/1428923`（小鱼一图流）、`/3461581958547907`（云顶魔术师黄莲）、`/389995209`（云顶王者课堂）、`/545373749`（花花九）、`/30467387`（云顶铲学家）
- article2md：<https://github.com/tzrea1-Q/article2md>（README；`src/archive/front-matter.js` 只输出 title/source/site/author/saved/quality；`src/sources/adapters/weixin.js` 的 `metadataSelectors.date = '#publish_time'`）

二手（只作背景）：
- [微信公众平台全面开放原创功能（digitaling）](https://www.digitaling.com/articles/41941.html)、[微信发布抄袭处罚规则（凤凰财经）](https://finance.ifeng.com/a/20150204/13481412_0.shtml)：原创声明、转载与白名单机制，2015–2017 年的报道，现行规则未核实
- [哔哩哔哩弹幕网用户使用协议](https://www.bilibili.com/blackboard/protocal/international_hans.html)
- [17173 云顶专区](https://news.17173.com/z/ydzy/)：作为「聚合站转载公众号内容」的例子

项目内：research/03-data-sources.md；issues/07-agent-advice-prototype.md（Answer）；issues/08-go-no-go.md（Answer）。
