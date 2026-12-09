# 自己的攻略

把 JSON 文件放进攻略文件夹，在「设置」页点「重新读取」或重启助手后生效；「打开攻略文件夹」能直接打开它。**只要有一套能用的攻略，就只用你的攻略**，不再掺官方阵容；一套都没有才用官方的。内容只在本机读取。

- Windows：`%APPDATA%\TFT Master\guides`
- 开发用的 `serve`：`~/.cache/tft-master/guides`

「设置」页会显示读到了几套，以及哪些用不了、为什么。

```json
{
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
      "notes": { "core": "……", "early": "……", "middle": "……", "late": "……" }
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
| `notes` | 打法，教练会看：`core`、`early`、`middle`、`late`，以及 `rolling`、`unlock`、`items`、`augments`、`positioning`、`matchups`、`tips` |
| `quality` | 评级。写 S、A、B、C、D 时，选路线会优先评级高的 |
| `author`、`updatedAt`、`difficulty`、`stats` | 可选，只用来显示或给教练看 |
