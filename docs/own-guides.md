# 自己的攻略库

攻略库分两种（[28 号票](../.scratch/tft-agent/issues/28-guide-skeleton-and-libraries.md)）：**自带攻略库**由助手从官方阵容推荐自动整理，只读；**自定义攻略库**是你自己的，一个库一个 JSON 文件，放在攻略库文件夹里。同一时间只用一个库：按文件名排序，第一个里面有能用的阵容的自定义库就是在用的库，一个都没有才用自带库，两者不混用。在「设置」页点「重新读取」或重启助手后生效；「打开攻略库文件夹」能直接打开它。内容只在本机读取。

- Windows：`%APPDATA%\TFT Master\libraries`
- 开发用的 `serve`：`~/.cache/tft-master/libraries`

「设置」页会显示在用哪个库、有几套阵容，以及哪些用不了、为什么。

以前的攻略文件夹 `guides/`（和 `libraries` 在同一个目录下）里的文件，第一次启动新版本时会合并成一个库 `libraries/guides.json`（「我的攻略」），原文件夹不动；之后只读 `libraries`。`guides/` 里有读不了的文件时先不迁移，照旧从原处读，修好后下次启动再迁移。

一个库的文件：`format`、`id`、`name` 都可以不写，不写时按文件名起；旧格式只有 `guides` 也能读。

在「设置」里可以新建、改名、删除（移到 `libraries/.trash/`）自定义库，选哪个库在用；在「阵容」页看自带库时，可以把一套阵容**引用**或**复制**到自己的库里：

- 引用写成 `{ "ref": "<自带库里的阵容编号>" }`，跟着自带库更新；自带库里没有了就用不了，设置页会说。
- 复制是一套完整的攻略，多一个 `copiedFrom`（`library`、`id`、`version`），是你自己的。自带库那套更新了，「阵容」页会标「自带库有更新」，可以对照着看，或换成新版本。
- 改动一套引用的阵容（比如导入时覆盖），它会自动变成复制。

## 从一图流导入

在「阵容」页点「导入一图流」选图，或者复制图片后直接粘贴。同一套阵容有几张图就一起选（最多 6 张）。要先在「设置」里填好教练的 API Key。

1. 本机先读图：文字、装备图标、阵容码，以及棋盘上每个名字在第几排第几格。
2. 再把读到的内容和图片发给你配置的模型，整理成下面的字段。一张图 1–2 分钱。
3. 整理的结果和原图并排显示，**存疑的地方会标黄**：只有模型这么说、本机没读到的弈子和装备，没写主 C，和阵容码对不上，等等。对照原图改好再存进库；存之前不会写进任何库。

读漏的比读错的多：装备图标太小、被头像遮住时可能少一件；图上画了几个阶段、几组备选装备时，偶尔会配错人或选错组，装备要重点核对。图上没画棋盘，或者棋盘上的名字太小读不出来，就没有站位，程序不会猜。同一张图再导入一次会覆盖上次存的那套。原图存在攻略库文件夹的 `sources/` 里，只在本机。

## 从公众号文章导入

在「阵容」页把文章链接粘贴到「公众号文章的链接」里，点「导入文章」。只在桌面程序里能用。

1. 程序在自己的一个窗口里打开文章（平时不显示），和你用浏览器看是一样的。微信要确认是你本人在看（「环境异常」）时，窗口会弹出来，你完成验证后接着读。这个窗口的 Cookie 和别的窗口分开存，只在本机。
2. 文章里有好几张图时，先让模型看缩小的图，分清文章讲了哪几套阵容、每套在哪几张图里；封面、排行榜和二维码跳过。
3. 然后一套一套读：图和上面一图流的读法相同，文字也一起整理。**整理好一套就显示一套**，不用等全部读完；不想等后面的，点「不等后面的了」。
4. 每套上面写着文章标题、作者和发布时间。过了版本的文章也能导入，要不要用自己看发布时间。

图多的文章要几分钟：本机读一张图 5–35 秒，9 套阵容、27 张图的文章约 8 分钟、0.3 元（每套约 1 分钟、3 分钱）。每套最多用 5 张图，一篇最多 15 套。同一篇文章再导入一次会覆盖上次存的那几套。用到的图和文章的文字存在 `sources/` 里，只在本机。

其他网站的文章多半也能导入，但只专门适配了公众号、知乎、小红书和英雄联盟官网等几个网站（用的是 [article2md](https://github.com/tzrea1-Q/article2md)）。

## 文件格式

```json
{
  "format": 2,
  "id": "mine",
  "name": "我的攻略",
  "guides": [
    {
      "id": "9001",
      "name": "我的阿狸",
      "tempo": "fast8",
      "units": [
        { "unit": "阿狸", "star": 2, "items": ["朔极之矛", "珠光护手"], "carry": true, "at": [4, 7] },
        { "unit": "盖伦" }
      ],
      "boards": { "early": ["莉莉娅", { "unit": "凯南", "at": [2, 2] }], "middle": [] },
      "codes": { "late": "……TFTSet19", "early": "……TFTSet19" },
      "gear": [
        { "unit": "阿狸", "sets": [["朔极之矛", "珠光护手", "强袭者的链枷"]], "artifacts": ["魔蕴"], "radiants": [], "emblems": ["法师纹章"] }
      ],
      "levels": [{ "round": "4-1", "level": 8 }],
      "components": ["女神之泪", "无用大棒"],
      "augments": { "recommended": ["玻璃大炮"], "alternatives": [] },
      "enter": { "items": ["女神之泪", "无用大棒"], "itemKinds": ["ap"], "text": "开局有眼泪或大棒" },
      "notes": { "core": "……", "opening": "……", "early": "……", "middle": "……", "rolling": "……", "stabilize": "……" }
    }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `id` | 必填，数字，不能重复 |
| `name`、`units` | 必填。弈子、装备、海克斯写游戏里的中文名或 ID。`star` 默认 2，`carry` 是主 C，`at` 是站位：第几排（1 是前排，4 是后排）、第几格（1–7） |
| `tempo` | `reroll5`、`reroll6`、`reroll7`（几级追三星）、`fast8`、`fast9`。不写就按主 C 的费用推断 |
| `levels`、`rollAt` | 和节奏不一样的升级回合，以及几级搜牌 |
| `boards` | 前期、中期的过渡弈子；前期的可以写 `at` |
| `codes` | 后期、前期的阵容码，页面上可以复制 |
| `gear` | 各弈子的装备：`sets` 是成套的，首选在前；`artifacts` 神器、`radiants` 光明装、`emblems` 转职是单件 |
| `components` | 选秀优先拿的散件，最想要的在前 |
| `needsAugment` | 没有就不该玩的海克斯，有其中一个即可。写了就不会自动推荐，要在「阵容」页锁定 |
| `enter` | 适合玩的开局，选路线时按它算推荐度：`units`（开局有对子或两星的弈子）、`traits`（开局有好几个不同弈子的羁绊）、`items`（散件、成装、神器或纹章）、`itemKinds`（`ad` 物理、`ap` 法系）、`augments`（具体的海克斯）、`augmentKinds`（`economy` 经济、`artifact` 神器、`emblem` 转职、`hero` 专属），任意一项命中都算；`text` 用一句话说，只显示、不参与计算 |
| `notes` | 打法，按时刻分段，教练会看：`core`（核心思路）、`opening`（1 阶段留牌）、`early`（2 阶段运营）、`augments`（海克斯）、`carousel`（选秀）、`middle`（3 阶段准备和解锁）、`rolling`（大搜）、`stabilize`（稳血或升 9）、`endgame`（收尾补强），以及 `items`、`positioning`、`matchups`。以前的 `unlock` 归到 `middle`，`late` 归到 `stabilize`，`tips` 归到 `core` |
| `stopStar` | 大搜时主 C 到几星就停手（2 或 3） |
| `units[].flex` | `true` 表示灵活位，可以换成别的弈子 |
| `augments.avoid` | 这套阵容不要拿的海克斯 |
| `exits` | 转型与退路，按顺序：`when` 是什么情况（`short`：到 `by` 回合 `units`（不写就是主 C）还差 `copies` 张或不到 `star` 星；`contested`：有 `rivals` 家在玩；`noAugment`：没拿到必须的海克斯；`health`：血量低于 `below`；`got`：拿到了 `items` 或 `augments` 里的一个），`to` 是转去这个库里哪套（写 `id`），`tempo` 是改成什么节奏，`stabilize: true` 是停手稳血，`text` 用一句话说 |
| `statistics` | 对局统计：`avgPlace`（平均名次）、`top4`、`win`、`pickRate`（0–1）、`games`（样本量）、`date`、`tier` |
| `season`、`patch` | 适用的赛季和版本，如 `2026.S19`、`19.1b` |
| `sources` | 出处列表：`kind`（`official`、`stats`、`image`、`article`、`video`、`manual`）、`title`、`author`、`url`、`publishedAt`、`fetchedAt`；`files` 是存在 `sources/` 里的原图 |
| `provenance` | 每一部分的可信度：键是部分（`identity`、`board`、`tempo`、`path`、`opening`、`gear`、`augments`、`strength`、`exits`、`notes`、`attachments`），值是 `{ "confidence": …, "source": 出处的序号 }`，`confidence` 是 `official`（官方或统计接口的字段）、`confirmed`（人写的或确认过的）、`extracted`（机器读出、没确认）、`inferred`（我们推断的）之一。不写时，手写的部分算 `confirmed`，没写节奏时推断出的节奏算 `inferred` |
| `quality` | 评级。写 S、A、B、C、D 时，选路线会优先评级高的 |
| `author`、`updatedAt`、`difficulty`、`stats` | 可选，只用来显示或给教练看 |

`exits` 怎么用：条件成立时，写了 `to` 的退路会让计划转去那套（计划锁定时不转，只在「这回合要做的事」里提示）；其余的退路都在「这回合要做的事」里提示。复盘会写出每条退路第一次成立的回合，以及当时转了没有。`stopStar` 不写时，追三星的阵容停在 3 星，其余停在 2 星。
