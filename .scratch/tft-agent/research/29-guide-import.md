# 攻略导入的技术方案：一图流、公众号文章、B 站视频

调研时间：2026-12-10，北京时间 16:30–17:30（工作日高峰时段，DeepSeek 按高峰价计费）。对应票：[29](../issues/29-guide-import-research.md)，为 [28](../issues/28-guide-skeleton-and-libraries.md) 的导入流程提供依据。

方法：读官方文档、源码和仓库元数据（GitHub API 取许可证、语言、最近推送和 star 数）；能实测的都在本机实测。样图、下载的模型、音频和模型输出都放在会话 scratchpad 的独立目录里，没有进仓库。DeepSeek 一共调用 9 次：多模态 6 次、OCR API 2 次、ASR 1 次。key 只通过环境变量传入，没有打印过。

标注约定：**实测**＝本次在本机跑出来的结果；**一手**＝官方文档、源码、README 或 LICENSE 原文；**推断**＝根据一手材料推理得出，还没有验证。仓库是公开的，这里只记结构、数字和判断，不转载攻略原文、图片或转写。样图里的具体阵容也不写出来。

已有结论不再重复：[research/20](20-strategy-sources-freshness.md)（来源清单；article2md 缺 `published`；B 站空间接口匿名访问被风控）、[research/09](09-team-planner-export.md)（阵容码格式 `02` + 10×3 位十六进制 + `TFTSet{N}`）、[research/23](23-datatft-guidance.md)（不调用接口、不绕过签名和加密、不转载原文）。

---

## 1. 结论

| 来源 | 推荐方案 | 备选 |
|---|---|---|
| **一图流图片** | **本机识别为主，多模态补版面理解。** 本机做三件事：PP-OCRv5 读文字（要补一个 4.7 MB 的检测模型），按 `bench.ts` 的办法比对装备、海克斯图标，用正则读阵容码再解码。读出来的事实带坐标，交给 deepseek-flash，同时附上**裁剪后的局部**（例如棋盘那一块），让它判断版面、站位行列、星级和角色，最后按骨架整理。实测这种做法 5–6 秒、约 0.011–0.012 元/张，样图上的装备和站位全对。 | 整张图直接给多模态：18–23 秒、约 0.04 元/张。文字读得准，但 12 件小装备图标只认对 4 件，站位列错了 6/11，还会编出不存在的装备名。`detail: low` 完全不可用（编造弈子和羁绊）。 |
| **公众号文章** | **在 Electron 里用 article2md 的抽取规则，不带 Playwright。** 用一个独立 `session` 分区的 `BrowserWindow` 打开文章（遇到微信「环境异常」验证时让用户自己在窗口里过），在页面 DOM 上跑 Readability、weixin 适配器的选择器和图片本地化。图片走一图流的管线；正文里的 PC 阵容码可以直接用正则取出。要补 `published`。 | 直接调用 article2md 的 `saveArticle({ renderPage })`，注入一个用 Electron 渲染的 `renderPage`。它本身是 MIT、纯 JS，但会带进 jsdom（4.3 MB）。 |
| **B 站视频** | **在应用窗口里由用户登录 B 站，用 B 站自己的页面拿数据。** 用独立 `session` 分区的 `BrowserWindow` 打开视频页，用户第一次在这个窗口里扫码登录。B 站播放器自己请求（并自己签名）字幕列表和播放地址，我们经 `webContents.debugger`（CDP）读这些响应：有 CC 或 AI 字幕就直接用；没有就取音频流，在渲染进程里用 WebAudio 解码成 16 kHz PCM，交给 **DeepSeek ASR**（实测含噪 CER 4.1%，0.39–0.78 元/小时）。同一条视频流在隐藏的 `<video>` 里抽关键帧，看起来像阵容画面的帧交给一图流管线。**我们的代码不实现 WBI 签名。** | 本机语音识别：sherpa-onnx-node + SenseVoice int8（Apache-2.0 代码 + FunASR 模型协议），首次下载约 158 MB，实测 RTF 0.017（Apple M5），含噪 CER 9.2%，游戏术语多为同音字错，需要再用 LLM 按名表纠错。不建议嵌入 yt-dlp 或 BBDown：两者都自己实现 WBI 签名，BBDown 已归档。 |

另外三条横向结论：

1. **deepseek-flash 原生支持图片输入**（一手）。写法与 OpenAI 兼容，`content` 里放 `image_url` 块。图片按尺寸折算成 token，与文字同价计费；**每张图最多 1,024 token**。实测一张整图的输入约 1,000 token，花销主要在思考模式的输出（3,900–6,100 个推理 token）。
2. **用数据库校验是必需的一步。** 多模态在样图上写出了 3 个本赛季不存在的名字（1 个羁绊名、1 个弈子名、1 件装备名，后者 S19 根本没有）。凡是名字不在腾讯 S19 名表里的，都要标出来让用户确认。
3. **S19 阵容码编号表没有公开来源**（CDragon 的规划器文件停在 S18），但可以推出来：实测编号按腾讯 `chess.js` 的顺序单调递增，`编号 ≈ 1001 + 序号`，偏差在 −2 到 +2 之间。用已知的「阵容码 ↔ 弈子」对做锚点就能补全（见 §2.4）。

---

## 2. 一图流图片

### 2.1 版式与信息（实测，看了 4 类样图）

样图来源：掌盟云顶资讯的两篇图文（用 article2md 收录，见 §3.3），以及 17173 的一篇转载（S16，只用来看版式）。

| 版式 | 例子（只记结构） | 有的信息 | 没有的 | 对识别的意义 |
|---|---|---|---|---|
| **A 图文卡**（竖版，1620×2160） | 大幅原画、阵容名和副标题；一排标签（主 C / 主坦 / 副 C，以及每个羁绊的人数）；一排 9 个弈子头像，头像上标星、下方画 3 件装备、名字压在头像上；底部一句打法 | 弈子、星级、装备、角色、羁绊、一句话 | 站位、海克斯、阵容码、节奏 | 名字是文字，OCR 能读；装备只有图标（约 45 px）；有「解锁」角标 |
| **B 数据卡**（1080×1440） | 标题、评级、版本和日期；5 个统计数（平均名次、前四、登顶、选取率、样本）；羁绊条；**4×7 六边形棋盘**，头像下有名字标签，3 个 C 位头像上画装备；3 个核心弈子的装备列表，每件带百分比 | 站位（行列）、弈子、装备及占比、统计、羁绊、评级、标签 | 节奏文字、阵容码 | 名字和装备名都是文字；棋盘上还有非弈子格（道具） |
| **C 数据表**（B 的第二页） | 海克斯的平均名次表（图标 + 名字 + 数字）；3 个弈子各十几套三件装备组合的名次表（只有图标）；「怎么玩」三四行文字 | 海克斯推荐、装备组合、分阶段打法 | — | 组合表全是小图标，只能靠图标比对 |
| **D 经典一图流**（横版 1080×810，公众号作者风格） | 顶部成型阵容（头像 + 费用 + 装备）；**棋盘头像没有名字**；3–9 人口每级的过渡阵容（小头像 + 名字）；3 个 C 位的装备（只有图标）；「核心必做 / 强力提升」装备行；海克斯（图标 + 名字）；羁绊列表；运营文字；转职建议；**阵容码以文字印在图上** | 几乎覆盖骨架的全部字段 | — | 棋盘头像没有标签，需要头像比对；阵容码可以 OCR 后解码，再反过来校验头像 |

结论（推断）：一套阵容通常分成 1–2 张图。文字类信息（名字、数字、打法）OCR 都能读；真正难的是**小图标**（装备、海克斯、没有标签的头像）和**版面语义**（哪块是成型站位，哪块是 6 人口过渡）。另外，金铲铲的内容会混进来：它的阵容码是 `##作者-名称##` 这种文字令牌，不是 PC 的 `02…TFTSet{N}`（见 17173 转载，§7）。按码的格式就能分开。

### 2.2 我们已有的识别能覆盖多少（实测）

**OCR（`packages/vision/src/reader.ts`，PP-OCRv5 mobile rec，onnxruntime-web WASM 单线程）**：在两张样图上手工给出 23 个文字行的裁剪（弈子名标签、「装备名 百分比」、「羁绊名 人数」），**23/23 全对**，置信度 0.96–1.00。模型加载 0.3 秒，23 行读完 1.35 秒（Apple M5）。缺的是**文字检测**：现在的识别只认已知位置的单行（HUD），一图流要先找到文字在哪。RapidOCR 在 ModelScope 上有 PP-OCRv5 的检测模型 `ch_PP-OCRv5_det_mobile.onnx`，大小 4,706 KB（一手：ModelScope 文件列表），与现有 rec 模型同源，可以照 `scripts/ocr-model.mjs` 的办法在构建时下载并校验。

**装备图标比对（`bench.ts` 的特征：16×16 色块，去均值、除以标准差）**：用 Python 照搬特征函数，在样图上比对腾讯 S19 的 172 个装备图标：
- 样图 B：装备列表 13 个图标，**13/13 全对**。top1 距离 0.03–0.64，第二名都在 0.27 以上（大多是同名的光明版）。
- 样图 A：头像下方 12 个小图标（约 45 px，JPEG 压缩），**12/12 全对**（逐一目视核对过）。top1 与 top2 的差最小 0.19（正义之手和它的光明版）。
- 要调参：25 个图标里有 2 个的 top1 距离超过 `bench.ts` 现在的阈值 0.4（0.58、0.64），因为游戏里的装备栏和一图流的渲染不一样。一图流要用单独的阈值，或者改成「top1 与 top2 的差」来判断。

**弈子头像比对**：用腾讯 `champions/*.png`（128×128，脸部特写）比对样图 A 的 9 个头像（每个试 28 种裁剪），**top1 只对 1/9，top3 对 3/9**。原因是一图流用的是另一种裁剪（商店卡面 / 原画），和腾讯的特写对不上。结论：头像上有名字时用 OCR 读名字（23/23）；没有名字的棋盘（版式 D），靠阵容码解码出弈子集合再按位置对应，或者交给多模态。换图源（`chess.js` 里的 `originalImage` 等）能不能提高比对率，本次没有测。

**海克斯图标**：腾讯 `hex.js` 有 355 条，每条带 `imgUrl`（`.../tft/hex/*.png`，一手）。版式 C 和 D 里海克斯都是「图标 + 名字」，所以 OCR 读名字就够了，图标比对只做校验（推断，未测）。

**星级、角标、站位格**：星星是固定颜色的图形，用颜色计数就能判断（推断，未测）。站位格是规则的六边形网格，有了名字标签的坐标，行列可以直接算出来，不需要模型（推断；§2.3 的混合实测里多模态按坐标给对了 11/11）。

### 2.3 deepseek-flash 的图片输入

**官方写法与计价（一手，[图像理解](https://api-docs.deepseek.com/zh-cn/guides/vision)、[模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)，2026-12-10 读取）**：
- 模型名 `deepseek-flash`，即 DeepSeek-V4.1-Flash-1017，「图像理解：支持」；`deepseek-v4-pro` 不支持。旧名 `deepseek-v4-flash-vision-exp` 仍可调用，由 Flash 承接。
- 写法：Chat Completions 的 `content` 是块数组，`{"type":"image_url","image_url":{"url":"data:image/png;base64,…","detail":…}}`；也可以传公网 URL 或 Files API 的 `file_id`。支持 JPEG、PNG、GIF、WebP，按文件内容判断格式。
- `detail`：`low` 缩到 512×512；`high`、`original`、`auto` 目前都保留原图。
- Token：小于约 544×544 的图会放大；更大的图缩到总像素约 1300×1300；**每张图最多 1,024 token**，与文字同价计费。高峰价（工作日 9–12、14–18 点）每百万 token：输入未命中缓存 2 元、命中 0.04 元、输出 8 元；其余时段半价。与 `packages/coach/src/cost.ts` 的 `DEEPSEEK_FLASH_PEAK` 一致。
- 限制：单图 32 MiB（base64 或 URL），请求体 48 MiB；单边最长 8192 像素；`assistant` 消息不能带图。
- 另外有两个独立的工具接口（一手，[OCR](https://api-docs.deepseek.com/zh-cn/guides/ocr)、[ASR](https://api-docs.deepseek.com/zh-cn/guides/asr)）：OCR API 每 1,000 页 1.5 元；ASR 每小时音频刊例价 0.78 元，限时 5 折 0.39 元。

**实测**（`response_format: json_object`；提示词给出骨架形状的 JSON 模板；正确答案由人工对照原图，装备以图标比对结果加目视核对为准）：

| 做法 | 样图 | 输入 / 输出 token（其中推理） | 延迟 | 成本（高峰价） | 准确度 |
|---|---|---|---|---|---|
| 整图，`original`，思考 | B 数据卡 | 1,225 / 4,458（3,892） | 18.0 s | 0.038 元 | 统计、评级、装备列表及百分比全对（13/13）；**站位 5/11**（两行整体左移一列）；棋盘装备 6/9（漏了一个 C 位的 3 件）；**写错 2 个名字**（1 个羁绊、1 个弈子，都不在名表里） |
| 整图，`low`，思考 | B 数据卡 | 475 / 6,677（6,101） | 27.0 s | 0.054 元 | **不可用**：7 个羁绊错 6 个，11 个弈子编了 10 个，装备名也有编造 |
| 整图，`original`，思考 | A 图文卡 | 1,240 / 4,692（4,292） | 23.1 s | 0.040 元 | 名字 9/9、标签 13/13、底部一句全对；**装备 4/12**（还写出 1 件 S19 没有的装备）；把一个没标星的弈子标成 3 星；角标认错 |
| 整图，`original`，**不思考** | A 图文卡 | 1,216 / 407 | 3.1 s | 0.006 元 | 名字和标签全对；装备同样 4/12；把一个没标星的弈子标成 2 星 |
| **混合**：本机识别的事实 + 棋盘区裁剪（940×420），思考 | B 数据卡 | 1,022 / 1,299（715） | 5.4 s | 0.012 元 | **站位 11/11**，名字和装备全对（9/9 + 13/13）；有 1 处格式小错（选取率多加了 %），阵容名取成了副标题 |
| **混合**：本机识别的事实 + 弈子栏裁剪（1500×190），思考 | A 图文卡 | 674 / 1,167（752） | 6.0 s | 0.011 元 | 星级 4/4，没有误标；装备 12/12（照抄给定的事实）；角标仍认错（「解锁」锁形图标说成了别的） |
| DeepSeek OCR API，`text_recognition` | B 数据卡 | （不按 token 计费） | 3.1 s | 0.0015 元 | 文字基本准；但**棋盘标签顺序打乱**，有 1 个重复、1 个错字，漏了 2 个；没有坐标 |
| DeepSeek OCR API，`rich_layout_recognition` | B 数据卡 | — | 3.1 s | 0.0015 元 | 把整页当成一张图，只返回一个框，没有文字，**不可用** |

说明：
- 混合测试里「本机识别的事实」的来源：装备由图标比对得到（实测全对）；文字和坐标是 OCR 识别结果（识别实测 23/23），但文字**检测**这一步由人工框选代替，因为现在还没有检测模型。所以混合这一行代表「检测模型可用之后」的上限，检测本身的漏检和误检没有测。
- 一张整图的输入约 1,000 token（实测 1,216–1,240，减去约 200–250 token 的提示词），符合「每张最多 1,024」。`low` 约 230–260 token。图片输入本身只要约 0.002 元/张，**成本主要在思考模式的输出**。
- 不思考模式很快也便宜，但它认不准小图标的毛病和思考模式一样（都是 4/12），而且多编了一个星级。

### 2.4 阵容码：读出来再解码

- 版式 D 把阵容码作为文字印在图上，文章正文里通常也有一份纯文本。17173 的两篇转载实测：一篇正文里有 12 个 `02…TFTSet16`，另一篇只有 1 个 PC 码，外加金铲铲的 `##…##` 码。所以文章先用正则 `02[0-9a-fA-F]{30}TFTSet\d+` 取码；图里的码用 OCR 读（字符集只有十六进制和 `TFTSet`，可以按字符集纠错，推断）。
- **S19 编号表没有公开来源**（实测）：CommunityDragon 的 `tftchampions-teamplanner.json`，latest 和 pbe 都只有 `TFTSet17`（0–104）和 `TFTSet18`（1001–1085），Last-Modified 是 2026-09-12。虚幻客户端迁移以后，这个文件就没再更新。
- **能推出来**（实测）：用户本机 `guides/` 里有 4 套攻略同时带阵容码和弈子列表，共 20 个不同的编号（1001–1086）。按「编号随腾讯 `chess.js` 顺序单调递增」去解，**只有一组解**，20 个编号全部确定，`编号 − 1001 − 序号` 在 −2 到 +2 之间。偏差来自 `chess.js` 里不进规划器的条目（例如同名的两个变体）。S18 的编号在 CDragon 里也是按英文名排序、中间有空号，规律相同。
  - 做法（推断）：内置「按 `chess.js` 顺序」的初始表；每导入一张同时有阵容码和可读弈子名的一图流，就多一批锚点，把表修正一次。表只是编号到弈子 ID 的对应，不含攻略内容，可以放进赛季配置（`config/s19.json`），标为「推算，有 N 个锚点」。
  - 另一个来源是 09 号票说的「从游戏规划器复制一个码来反推」（局内能否复制仍未验证）。DataTFT 的 `tftCode` 字段按 23 号票的做法不调用。
- 阵容码只有弈子身份（09），所以它的作用是**校验和补全弈子集合**（尤其是没有名字的棋盘），星级、装备、站位还得从图上读。

### 2.5 建议的分工

```
图片 ──► 本机：PP-OCRv5 检测+识别 ──► 文字行（带坐标）
     ├─► 本机：图标比对（装备 / 海克斯；腾讯图标，经 /art/ 缓存）──► 图标（带坐标、距离）
     ├─► 本机：正则 + 阵容码解码 ──► 弈子集合
     └─► 本机：版面切块（按文字锚点，例如「站位」「装备」「海克斯」等小标题）──► 局部裁剪
                    │
                    ▼
deepseek-flash（思考，original）：事实列表 + 1–2 块裁剪 ──► 按骨架填 JSON（站位行列、星级、角色、阶段、哪套是成型）
                    │
                    ▼
数据库校验：名字必须在 S19 名表里；装备合成关系；羁绊人数和弈子是否一致；阵容码集合是否与识别结果一致
                    │
                    ▼
预览页：按字段标出处（OCR / 图标比对 / 多模态 / 阵容码）和可信度，用户确认
```

- 多模态**只看局部、只做判断**，不让它去认小图标的名字。它给出的名字一律要在本机识别结果或名表里出现过。
- 本机认不出的格子（图标距离超过阈值、头像没有标签），交给多模态时附上候选（top3）让它选，不让它自由填写（推断）。
- `detail: low` 不用。不思考模式可以用在不涉及图标的纯文字整理上（推断）。

---

## 3. 微信公众号文章

### 3.1 article2md 的现状（一手 + 实测）

- 仓库 [tzrea1-Q/article2md](https://github.com/tzrea1-Q/article2md)：**MIT**（与 AGPL-3.0 兼容），JavaScript（ESM，Node ≥ 20），2 star，最近推送 2026-08-12（GitHub API）。本机是 v0.4.0，GitHub release 最新是 v0.3.0。由用户自己维护。
- 依赖：`playwright`、`jsdom`、`@mozilla/readability`、`turndown`、`turndown-plugin-gfm`、`@modelcontextprotocol/sdk`、`zod`（`package.json`）。本机 `node_modules` 里 jsdom 4.3 MB、playwright-core 13 MB；Playwright 的 Chromium 另需约 336 MB（`~/Library/Caches/ms-playwright/chromium-*`，实测）。
- **公众号适配器**（`src/sources/adapters/weixin.js`）：正文 `#js_content`；去掉二维码、工具栏、标签、赞赏；元数据取 `#activity-name`（标题）、`#js_name`（作者）、`#publish_time`（日期）；懒加载图片把 `data-src` 换成 `src`。
- **登录会话**（`src/browser/session.js`、`login-wall.js`）：`article2md auth login weixin` 打开有界面的 Chromium，保存 Playwright 的 `storageState`。页面出现「环境异常」或「完成验证后即可继续访问」时报「需要验证」。另外能识别「已被发布者删除 / 链接已过期 / 内容不存在」。也就是说，公开文章不一定要登录，被风控时由用户手动验证。
- **图片下载**（`src/archive/images.js`）：所有 `<img>` 下载到 `assets/`，带重试和超时；对需要会话的域名会带上 cookie。
- **作为库调用**：`package.json` 没有 `exports`，但 `src/archive/save.js` 导出 `saveArticle({ url, renderPage, … })` 和 `captureArticleMarkdown`，`renderPage` 可以注入。`renderPage` 只需返回 `{ finalUrl, title, html, authProfile, usedSession }`，所以**换成 Electron 渲染**不用改 article2md 本身（一手：`save.js` 第 22、185、216 行）。
- **缺口**：front matter 仍没有 `published`（`src/archive/front-matter.js` 只输出 title/source/site/author/saved/quality），与 research/20 的结论相同。

### 3.2 嵌进 Electron 主进程

推荐做法（推断，未实测）：
1. 新建 `session.fromPartition("persist:weixin")` 的 `BrowserWindow`（默认隐藏）。遇到验证墙时显示窗口，让用户自己完成验证。这样不需要 Playwright，也不另装 Chromium。
2. `did-finish-load` 之后滚到底部，触发懒加载（article2md 的 `render.js` 就是这么做的），再取 `document.documentElement.outerHTML`。
3. 抽取有两条路：(a) 把 HTML 交给 article2md 的 `saveArticle({ renderPage })`，需要 jsdom，主进程 bundle 增加约 4–5 MB；(b) 在页面里直接跑 Readability、适配器选择器和 Turndown（这三个加起来不到 0.5 MB），不需要 jsdom。建议 (b)，把 weixin 适配器的选择器和图片处理规则搬过来，或者给 article2md 增加一个「在已有 DOM 上抽取」的入口。
4. 图片：微信图片（`mmbiz.qpic.cn`，`wx_fmt` 可能是 png、jpeg、webp 或 gif）用同一个 session 下载。`packages/vision` 的 `png.ts` 只能解 PNG，JPEG 和 WebP 要在渲染进程里用 `createImageBitmap` 解码，或者用 Electron 的 `nativeImage`（推断）。
5. 正文先用正则取 PC 阵容码，过滤掉金铲铲的 `##…##` 码。再把正文和每张图的识别事实一起交给 LLM 按骨架整理；一篇文章里有几套阵容，就按标题和图片分组拆开。

需要补的改动（建议提给 article2md）：
- front matter 加 `published`（适配器已经取到了 `#publish_time`）。
- 一个不依赖 Playwright 的入口，例如 `extractFromHtml({ html, url })`，把已渲染的 HTML 变成 `{ markdown, images[], metadata }`。
- 为 `lol.qq.com/news/detail.shtml`（掌盟图文）加适配器（research/20 提过）。

### 3.3 实测：article2md 收录掌盟图文

- 两篇掌盟图文（`lol.qq.com/news/detail.shtml?docid=…`）各花约 32 秒（Playwright 无头 Chromium，包括启动），走通用抽取，质量评级 `needs-review`（原因是一个统计像素没下载下来）。
- 图片：一篇拿到 1 张 1620×2160 的图文卡（版式 A），另一篇拿到 **27 张 1080×1440 的数据卡和数据表**（版式 B 和 C），另外各混进 6 张页面杂图（logo、二维码等）。所以要先按尺寸、来源域名过滤杂图，再按「像不像阵容图」分类，不能把每张图都交给多模态（推断）。
- 微信公众号文章本次没有实测：搜索引擎不收录 `mp.weixin.qq.com` 的原文链接，research/20 也说过没有公开检索入口。

---

## 4. B 站视频

### 4.1 字幕：要登录，接口带 WBI

- **实测（匿名，没有签名）**：
  - `x/web-interface/view?bvid=…` 返回 0，能拿到 aid、cid 和时长。
  - `x/player/wbi/v2?aid=…&cid=…`（不带 `w_rid`/`wts`）也返回 0，但 `data.need_login_subtitle: true`，字幕列表为空。
  - 视频页 HTML 对匿名访问**没有**内嵌 `window.__playinfo__` 的赋值，播放地址要由播放器自己去请求。
- **yt-dlp 怎么做**（一手，[`yt_dlp/extractor/bilibili.py`](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/bilibili.py)）：
  - 字幕走 `x/player/wbi/v2`，看到 `need_login_subtitle` 就提示「Subtitles are only available when logged in」，靠用户提供的 `SESSDATA` cookie 登录。
  - 播放地址走 `x/player/wbi/playurl`。它**自己实现了 WBI 签名**：从 `x/web-interface/nav` 取 `wbi_img` 的两个 key，算 `w_rid = md5(query + mixin_key)`（`_get_wbi_key`、`_sign_wbi`）。
  - 遇到 412 或 -352 直接报错，不重试。
- **BBDown 怎么做**（一手，[README](https://github.com/nilaoda/BBDown)）：`BBDown login` 扫码登录网页账号；`--sub-only` 只下字幕；AI 字幕默认下载，`--skip-ai` 可以关掉；合并音视频要 ffmpeg 或 mp4box。**仓库 2026-05 已归档**，最后一次发版是 1.6.3（2024-08-14）。
- **浏览器扩展 [IndieKKY/bilibili-subtitle](https://github.com/IndieKKY/bilibili-subtitle) 怎么做**（一手，`src/inject/inject.ts`）：在 B 站页面里用 `fetch('…/x/player/wbi/v2?aid=…&cid=…', { credentials: 'include' })` 带着用户的登录 cookie 请求，**不加签名**；拿到 `subtitle_url` 再去取字幕 JSON。说明截至 2025-11，登录用户不签名也能拿到字幕列表（推断：现在是否仍然如此没有验证，因为本次没有登录 B 站）。
- **BibiGPT-v1 怎么做**（一手，[`lib/bilibili/fetchBilibiliSubtitleUrls.ts`](https://github.com/JimmyLv/BibiGPT-v1/blob/main/lib/bilibili/fetchBilibiliSubtitleUrls.ts)）：在服务端用环境变量里的 `SESSDATA`（`BILIBILI_SESSION_TOKEN`，可以填多个轮换）请求旧的 `x/player/v2`。属于「服务方用自己的账号替用户抓」，不适合我们（我们不托管内容，也不应该持有共享账号）。

**我们的做法与风险**（推断）：
- 用户在我们窗口（`persist:bilibili` 分区）里登录**自己的** B 站账号，打开视频页。字幕列表和播放地址由**B 站自己的前端**请求和签名，我们通过 `webContents.debugger`（CDP `Network.responseReceived` / `Network.getResponseBody`）读这些响应。我们的代码不计算 WBI、不伪造请求。这和用户自己用浏览器看视频是同一类流量，频率也一样，每次导入只看一个视频。
- 风险：
  - 本机保存了 B 站登录 cookie。要放在单独分区，不发给任何其他服务，设置里提供「退出 B 站登录」。
  - 用 CDP 读页面响应，属于读我们自己窗口的网络流量，不改请求，但要在隐私说明里写清楚。
  - B 站改版以后，响应的字段可能会变。
  - AI 字幕（`ai-zh`）不是每个视频都有。
  - 如果用户不愿意登录：拿不到字幕，只能走音频和语音识别。匿名播放器也会请求低清晰度的播放地址（推断：匿名可以看 360P/480P），所以音频仍能从播放器的响应里拿到。

### 4.2 音频和视频下载

- 推荐：不下载工具，直接用播放器响应里的 DASH 音频流地址（m4a/AAC），同一个 session 带 Referer 下载。解码在隐藏的渲染进程里用 `AudioContext.decodeAudioData` 加 `OfflineAudioContext` 重采样到 16 kHz 单声道（推断）。**实测 Electron 45.6.1（macOS）**：`MediaSource.isTypeSupported` 和 `canPlayType` 对 H.264、HEVC、AV1、AAC、FLAC 都返回支持，所以不需要另带 ffmpeg。Windows 上 HEVC 依赖系统组件；H.264 和 AAC 预计和 macOS 一样，要在 Windows CI 的冒烟里加一项检查（推断）。
- 备选（不推荐嵌入）：
  - [yt-dlp](https://github.com/yt-dlp/yt-dlp)：源码是 Unlicense；PyInstaller 打包的可执行文件含 GPLv3+ 代码，整体按 GPLv3+（README 原文），作为独立程序调用与 AGPL-3.0 不冲突。Python，21.4 万 star，2026-12-06 发版，维护活跃。`yt-dlp.exe` 22.5 MB，`yt-dlp_macos` 35.8 MB。问题：它自己做 WBI 签名，读用户浏览器 cookie（`--cookies-from-browser`）也敏感。
  - [BBDown](https://github.com/nilaoda/BBDown)：MIT，C#，1.38 万 star，**已归档**；要 ffmpeg；同样自己签名。

### 4.3 本机语音识别

| 方案 | 许可证 | 运行方式 | 模型大小 | 中文准确度 | 结论 |
|---|---|---|---|---|---|
| **DeepSeek ASR**（[文档](https://api-docs.deepseek.com/zh-cn/guides/asr)） | 云服务 | `POST /v1/tools/asr`，multipart 上传 16 位 PCM WAV 或 Ogg Opus，**每段最长 120 秒、最大 8 MiB**，账号并发 50 | 0 | **实测**：40 秒 TTS 语音加 8 dB 噪声（合成的音乐和白噪声），CER 4.1%，16 个游戏术语认对 11 个，自动加标点、数字转成阿拉伯数字，5.2 秒返回 | **推荐默认**。用户已经配了 DeepSeek key；10 分钟视频分 5 段并发，约 0.065–0.13 元 |
| **sherpa-onnx-node + SenseVoice-Small int8** | [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)：Apache-2.0，C++，1.65 万 star，2026-12-10 还有推送；npm `sherpa-onnx-node` 2.0.4（2026-12-09）。[SenseVoice](https://github.com/QwenAudio/SenseVoice)：代码 MIT，**权重按 FunASR 模型协议 v1.1** | Node 原生 addon（N-API，按平台分包：`sherpa-onnx-win-x64` 解压后 24.5 MB，`darwin-arm64` 实测 36 MB），可以在 Electron 主进程或 utilityProcess 里跑 | int8 压缩包 158 MB（2025-09-09 版），解压后 237 MB | **实测**（Apple M5，4 线程）：加载 0.54 秒；40 秒音频解码 0.65 秒（**RTF 0.017**）；干净音频 CER 6.7%、术语 6/16，含噪 CER 9.2%、术语 4/16。错误几乎都是游戏术语的同音字，没有标点 | 离线备选。要加一步 LLM 按名表纠错（推断：纠错调用约 2k token，约 0.02 元） |
| sherpa-onnx WASM 版（npm `sherpa-onnx`，16.8 MB） | Apache-2.0 | 纯 WASM，不用原生模块 | 同上 | 同上 | 速度未测；想避免原生模块时用 |
| 我们自己用 onnxruntime-web 跑 SenseVoice ONNX | — | 复用现有依赖；要用 TS 自己写 fbank 特征和 CTC 解码 | 237 MB | 同上 | 可行但工作量大，速度未测（推断） |
| whisper.cpp | [MIT](https://github.com/ggml-org/whisper.cpp)，C++，5.6 万 star，活跃 | 要 Node addon（官方示例或第三方封装） | tiny 75 MiB、base 142 MiB、small 466 MiB、medium 1.5 GiB（README） | SenseVoice 官方对比：Whisper-Small 在 AISHELL-1 上 CER 约 10%，WenetSpeech test_net 约 16%；SenseVoice-Small 分别约 3% 和 7.5%（[SenseVoice README](https://github.com/QwenAudio/SenseVoice) 的柱状图，按图读数） | 中文不如 SenseVoice，不选 |
| FunASR Paraformer-zh | 代码 [MIT](https://github.com/modelscope/FunASR)（Python，2.1 万 star）；权重同为 FunASR 模型协议 | sherpa-onnx 有 ONNX 版（`paraformer-zh-2023-09-14` 223 MB） | 223 MB | 和 SenseVoice-Small 相当或略好（同一张图） | 可以作为 SenseVoice 的替换项 |
| transformers.js（Whisper） | [Apache-2.0](https://github.com/huggingface/transformers.js)，1.65 万 star | 纯 JS + onnxruntime | 按 Whisper 档位 | 同 Whisper | 不选 |

SenseVoice 的官方效率表（一手）：SenseVoice-Small 234M 参数，非自回归，10 秒音频 70 ms；Whisper-Small 518 ms，Whisper-Large-V3 1,281 ms。

FunASR 模型协议 v1.1（一手，[MODEL_LICENSE](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE)）要注意几处：
- 2.2 条要求署名并保留模型名；
- 第 6 条说协议修订后「自动生效」；
- 4.2 条写的是「恶意诋毁」会导致授权自动终止。

SenseVoice README 说维护者澄清过，官方权重允许商用。模型由用户首次使用时下载，不进安装包，也不进仓库。我们的代码仍是 AGPL-3.0，权重按它自己的协议走（推断：两者不冲突，但要在设置页的「第三方组件」里署名）。

### 4.4 关键帧

- 一图流类视频经常把阵容图或游戏画面停留几秒。做法（推断）：在隐藏窗口的 `<video>` 里放 DASH 视频流（选 AVC，最通用），每秒 seek 一次，画到 canvas 上，用 16×16 色块特征比相邻帧，差异超过阈值就算换镜头。每个镜头取中间一帧，跑一次装备图标比对，**命中 ≥ 3 个装备图标**的帧（推断的阈值）才进一图流管线。一个 10 分钟视频预计 10–30 个镜头，最后进管线的有 3–10 帧（推断）。
- 也可以抽帧前先看字幕时间轴：说到「站位」「装备」「阵容码」的时刻附近才抽，能进一步省帧（推断）。
- B 站的视频预览缩略图（`videoshot` 雪碧图）分辨率太低，认不出图标，不用（推断）。

### 4.5 现成的「视频总结」项目

| 项目 | 许可证 / 语言 / star / 最近推送 | 怎么拿字幕 | 能复用的部分 |
|---|---|---|---|
| [JimmyLv/BibiGPT-v1](https://github.com/JimmyLv/BibiGPT-v1) | GPL-3.0（与 AGPL-3.0 兼容）/ TypeScript / 6.3k / 2026-11-04 | 服务端 `SESSDATA` 请求旧的 `x/player/v2` | 只有思路可借鉴（字幕 → 分段 → 总结提示词）；架构是网站加服务方账号，不适合我们 |
| [IndieKKY/bilibili-subtitle](https://github.com/IndieKKY/bilibili-subtitle) | MIT / TypeScript / 1.2k / 2025-11-04 | 在页面里带 cookie 请求 `x/player/wbi/v2`，不签名 | 「在用户已登录的页面上下文里取字幕」与我们的方案一致；字幕 JSON 转文本的代码可以参考 |
| [WEIFENG2333/VideoCaptioner](https://github.com/WEIFENG2333/VideoCaptioner) | GPL-3.0 / Python / 1.67 万 / 2026-09-12 | 下载用 yt-dlp，识别用 Whisper 系 | Python 桌面应用，整体复用的代价太大 |
| [SocialSisterYi/bilibili-API-collect](https://github.com/SocialSisterYi/bilibili-API-collect) | **没有许可证**，已归档 / 2 万 star | 社区整理的接口文档（含 WBI 说明） | 只能当参考资料读，不能复制代码或文档 |
| [Nemo2011/bilibili-api](https://github.com/Nemo2011/bilibili-api) | GitHub 没识别出许可证，已归档 | Python SDK | 不用 |

结论：没有能整体嵌进来的项目。可以复用的是「页面上下文取字幕」的思路（IndieKKY）和 sherpa-onnx 这样的库。

---

## 5. 成本表

价格按 `cost.ts` 的高峰价（空闲时段减半）。耗时是 Apple M5 上的实测；Windows 普通 CPU 推断要慢 2–5 倍。

| 项目 | 安装包增量 | 首次下载 | 单次导入耗时 | 单次 token / 费用 |
|---|---|---|---|---|
| 一图流（混合，每张） | PP-OCRv5 检测模型 4.7 MB（与 rec 一样在构建时下载、校验后打进包；rec 的 16 MB 已经在包里） | 腾讯图标运行时经 `/art/` 缓存：S19 弈子 102 个约 2.8 MB、装备 172 个约 3.5 MB、海克斯 355 个（大小未测） | 本机识别约 2–4 秒（识别实测 23 行 1.35 秒，检测未测）+ 多模态 5–6 秒 | 约 1,000 输入 + 1,200 输出 token，**约 0.011–0.012 元** |
| 一图流（整图多模态，每张，对照） | 0 | 0 | 18–23 秒 | 约 1,230 输入 + 4,500 输出，**约 0.04 元**；不思考 3 秒、0.006 元，但小图标准确度一样差 |
| 公众号文章 | 用 `BrowserWindow` 时约 0.5 MB（Readability + Turndown）；直接嵌 article2md 时 +jsdom 约 4–5 MB；**不带 Playwright**（省下 13 MB + 336 MB 的 Chromium） | 0 | 渲染 5–15 秒（推断；Playwright 实测约 32 秒，含启动浏览器）+ 每张阵容图 5–6 秒（4 路并发） | 正文整理一次约 3–6k 输入、2–4k 输出（推断），约 0.03–0.05 元；再加阵容图张数 × 0.012 元。像实测那篇有 27 张阵容图的文章：先分类再送，约 0.2–0.35 元 |
| B 站视频（10 分钟，有字幕） | 0（`BrowserWindow` + CDP） | 0 | 打开页面、取字幕 5–10 秒（推断）+ 整理 10–20 秒 | 字幕约 3,000 字，约 2k token 输入；整理输出 2–4k；约 0.03–0.04 元；关键帧 3–10 帧 × 0.012 元 = 0.04–0.12 元 |
| B 站视频（10 分钟，没有字幕，DeepSeek ASR） | 0 | 0 | 下载音频和解码约 5–10 秒（推断）+ 5 段并发识别，每段约 5 秒 | ASR 0.065 元（5 折价）/ 0.13 元（刊例价）+ 同上的整理费用 |
| B 站视频（10 分钟，没有字幕，本机 SenseVoice） | sherpa-onnx-node 平台包 24.5 MB（win-x64，解压后） | **158 MB**（解压后 237 MB），用户选用时才下载 | 识别约 10 秒（M5 实测 RTF 0.017；Windows 推断 30–60 秒） | 0 元 + 名表纠错约 0.02 元（推断） |

参照：S29 的评测里，单个局面的提问每次约 1.5–3.5 分（中位），对局中自动提问每局约 0.66 元（高峰价），复盘每局约 2 分（[docs/eval-report.md](../../../docs/eval-report.md)）。导入一张一图流（约 1.2 分）的费用和问一次教练差不多；导入一个 10 分钟视频（约 0.1–0.3 元）还不到一局自动提问的一半。

---

## 6. 风险与需要用户确认的事项

**风险**
1. **B 站登录与平台规则**：方案需要用户在我们的窗口里登录自己的 B 站账号。我们不签名、不伪造请求，但会自动读取页面的网络响应、下载音频流，属于自动化访问。B 站的用户协议和风控对这类行为的态度没有核实（research/20 也没核实）。频率要和人工观看一致（一次导入一个视频，不批量）。
2. **WBI**：我们自己的代码不实现。yt-dlp 和 BBDown 都自己实现了签名，所以不嵌入它们。
3. **内容版权**：原图、文章、字幕、关键帧只存在用户本机（28 号票的 `sources/` 目录），不进仓库，也不上传到我们这边。但交给 DeepSeek 的图片、音频和文字会经过 DeepSeek。这些都是公开内容，用的是用户自己的 key；仍要在隐私说明里写清楚。
4. **多模态的幻觉**：低分辨率会编造内容，整图会写错名字。必须先用数据库校验，再经用户在预览页确认，入库时按字段记下出处（OCR / 图标比对 / 多模态 / 阵容码 / 用户）。
5. **金铲铲内容混入**：码的格式能区分；正文里只写金铲铲的，按 research/20 的规则不进 PC 库。
6. **阵容码编号表是推出来的**：锚点不足时会有一两位的偏差。解码出来的弈子要和 OCR 或图标比对的结果交叉验证，不一致时以图上读到的为准，并修正编号表。
7. **SenseVoice 权重协议**：FunASR 模型协议有「修订后自动生效」和「诋毁即终止」的条款，比 Apache 或 MIT 严。只作为可选下载，并署名。
8. **识别参数要重新调**：图标比对的阈值（2/25 超过 0.4），以及没有名字的头像（腾讯头像比对 top1 只有 1/9），都需要用更多一图流样本校准。本次只看了 4 类版式、3 张图。

**需要用户确认**
1. B 站导入是否接受「用户在应用窗口里登录自己的 B 站账号，我们读页面的网络响应」？不接受的话，B 站只能做到「用户自己复制字幕或文字稿，粘贴进来」。
2. 语音识别默认用 DeepSeek ASR（便宜、准、要联网，音频会经过 DeepSeek），还是默认用本机 SenseVoice（离线、首次下载 158 MB、准确度低一档）？建议默认用 DeepSeek，本机作为可选。
3. 公众号：是否接受在应用里打开微信文章页（遇到「环境异常」时让用户自己验证），而不是要求用户先装 Playwright 的 Chromium？
4. article2md 的改动（`published`、在已有 DOM 上抽取的入口、掌盟适配器）是提给 article2md 仓库，还是我们把需要的那部分规则搬进本仓库？两边都是用户的项目，许可证 MIT → AGPL 没有问题。
5. 阵容码编号表：是否同意按「`chess.js` 顺序 + 锚点修正」推算，放进赛季配置并标成「推算」？
6. 多模态默认用思考模式（准、慢、约 0.012 元/张），还是不思考（快、约 0.004 元/张，推断，混合模式下不思考的准确度没有测）？建议先用思考模式，等 S36 做出来后用更多样本对比。

---

## 7. 参考来源

DeepSeek（一手，2026-12-10 读取）
- 模型与价格：https://api-docs.deepseek.com/zh-cn/quick_start/pricing
- 图像理解：https://api-docs.deepseek.com/zh-cn/guides/vision
- Token 用量计算：https://api-docs.deepseek.com/zh-cn/quick_start/token_usage
- 思考模式：https://api-docs.deepseek.com/zh-cn/guides/thinking_mode
- OCR：https://api-docs.deepseek.com/zh-cn/guides/ocr
- 语音识别：https://api-docs.deepseek.com/zh-cn/guides/asr

阵容码与数据
- CommunityDragon 规划器编号（latest / pbe，只到 TFTSet18）：https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/tftchampions-teamplanner.json
- 腾讯资料：`https://game.gtimg.cn/images/lol/act/img/tft/js/{chess,equip,hex}.js`；图标 `…/tft/champions/*.png`、`…/tft/equip/*.png`、`…/tft/hex/*.png`
- 17173 转载（PC 码与金铲铲码格式、版式 D 的例子）：https://news.17173.com/content/01292026/172929183.shtml ；https://news.17173.com/content/09032025/220318957.shtml

样图来源（掌盟云顶资讯，公开图文）
- https://lol.qq.com/news/detail.shtml?docid=7395262210022555700&p0=245&source=zm （版式 A）
- https://lol.qq.com/news/detail.shtml?docid=12668385733114897989&p0=245&source=zm （版式 B、C）
- feed：https://apps.game.qq.com/cmc/cross?serviceId=245&source=zm&tagids=118531&typeids=1

OCR 模型
- RapidOCR PP-OCRv5 ONNX（ModelScope，v3.10.0；det mobile 4,706 KB，rec mobile 16,241 KB）：https://www.modelscope.cn/models/RapidAI/RapidOCR

公众号
- article2md：https://github.com/tzrea1-Q/article2md （`src/sources/adapters/weixin.js`、`src/browser/session.js`、`src/browser/login-wall.js`、`src/archive/images.js`、`src/archive/save.js`、`src/archive/front-matter.js`）

B 站
- yt-dlp：https://github.com/yt-dlp/yt-dlp （`yt_dlp/extractor/bilibili.py`；README 的 standalone 二进制与 GPLv3+ 说明）
- BBDown：https://github.com/nilaoda/BBDown （README，已归档）
- IndieKKY/bilibili-subtitle：https://github.com/IndieKKY/bilibili-subtitle （`src/inject/inject.ts`）
- BibiGPT-v1：https://github.com/JimmyLv/BibiGPT-v1 （`lib/bilibili/fetchBilibiliSubtitleUrls.ts`）
- VideoCaptioner：https://github.com/WEIFENG2333/VideoCaptioner
- bilibili-API-collect（无许可证、已归档，仅作背景）：https://github.com/SocialSisterYi/bilibili-API-collect
- 实测接口：`https://api.bilibili.com/x/web-interface/view?bvid=BV1WHkHzdE8G`、`https://api.bilibili.com/x/player/wbi/v2?aid=…&cid=…`（匿名、不签名），视频页 `https://www.bilibili.com/video/BV1WHkHzdE8G/`

语音识别
- sherpa-onnx：https://github.com/k2-fsa/sherpa-onnx （release `asr-models` 的模型大小；npm `sherpa-onnx-node`、`sherpa-onnx`、`sherpa-onnx-win-x64` 2.0.4）
- SenseVoice：https://github.com/QwenAudio/SenseVoice （README 的基准图和效率表、许可证说明）；FunASR 模型协议：https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE
- FunASR：https://github.com/modelscope/FunASR
- whisper.cpp：https://github.com/ggml-org/whisper.cpp （README 模型大小）
- transformers.js：https://github.com/huggingface/transformers.js

项目内
- `packages/vision/src/bench.ts`、`reader.ts`、`png.ts`；`apps/desktop/src/art.ts`；`apps/desktop/scripts/ocr-model.mjs`；`packages/coach/src/cost.ts`；`docs/own-guides.md`；`packages/data/src/lineups.ts`
- research/09、20、23；issues/28、29
