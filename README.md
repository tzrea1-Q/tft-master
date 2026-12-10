# TFT Master

云顶之弈（PC 国服）的开源对局助手。它和游戏并排开在一个普通窗口里（或者开在手机上），整局持续规划：开局就推荐阵容，记得这局发生过什么，每个备战阶段给一句能立刻照做的指令，商店逐格告诉你买不买；赛后把这一局摊开复盘。

> **状态**：v0.1.0，第一个公开版本。只支持 Windows 上的国服客户端，当前赛季 S19。做什么见 [MVP 规格](docs/mvp-spec.md)，开发顺序见 [开发计划](docs/dev-plan.md)，术语见 [GLOSSARY.md](GLOSSARY.md)。

## 能做什么

- **对局页**：一句指令（比如「锁定 4 主宰薇恩，存钱到 4-1 升 8」）和不超过 3 条理由；商店 5 格逐格标出必买、可买、不买，点开能看到概率和期望花费；升级、搜牌、存钱、保血的运营建议；选海克斯和选秀时的时刻卡；站位图。
- **阵容页**：按开局条件给出推荐度排序的阵容，选一套或锁定之后，整局的建议都跟着这套走；完整攻略（站位、装备、升级回合、海克斯）。
- **棋子页**：场上和备战席。场上由对局文件自动同步，备战席在抽屉里补录，拼音首字母搜索。
- **教练**（可选，需要自己的 LLM key）：每个备战阶段自动给出「方向 + 为什么」，也可以追问。回答里的动作先过引擎校验（装备已满、弈子不在场上、穿上的装备转不走……），有问题就后台重写一次。
- **复盘页**：每局一份，从对局记录算出带回合出处的事实：开局条件、对手每回合在玩什么、目标阵容什么时候撞车、当时能转什么、关键回合做了什么和助手当时说了什么。配了 LLM 的话，教练只引用这些事实写诊断和教训，可以继续追问。
- **第二屏**：在设置里打开，手机扫码就能在同一个 Wi-Fi 下看同样的页面。
- **自己的攻略库**：把攻略库 JSON 放进攻略库文件夹，就只按你的攻略推荐。格式见 [docs/own-guides.md](docs/own-guides.md)。

## 安装与第一次使用

1. 从 [Releases](https://github.com/tzrea1-Q/tft-master/releases) 下载 `TFT-Master-Setup-<版本>.exe`。安装包没有代码签名，Windows SmartScreen 会拦一下，点「更多信息 → 仍要运行」。旁边的 `.sha256` 文件可以用来核对安装包：`Get-FileHash .\TFT-Master-Setup-0.1.0.exe`。
2. 安装是一键的，装在当前用户下（`%LOCALAPPDATA%\Programs\tft-master`），不需要管理员权限。
3. 打开 TFT Master。第一次启动会从腾讯的公开地址下载当前版本的弈子、装备、海克斯数据和图标，缓存在 `%APPDATA%\TFT Master`，之后离线也能用。
4. 游戏用**窗口化或无边框**模式运行，把助手窗口放在旁边或另一块屏幕上。进入对局后，助手自动跟随客户端写的对局文件；屏幕识别在游戏位于前台时每 1.5 秒读一次金币、等级、商店和装备栏。
5. **配教练（可选）**：在「设置 → 教练」填 OpenAI 兼容的接口地址、模型和 API Key。默认推荐 DeepSeek（接口 `https://api.deepseek.com`，模型 `deepseek-flash`，打开思考模式）。key 用 Windows 的加密存储保存在本机。不配也能用：指令、商店和运营建议都来自本地引擎，不依赖 LLM。按[评测报告](docs/eval-report.md)，教练一局约 0.33–0.66 元（非高峰到高峰时段），复盘每局约 2 分钱。
6. **手机当第二屏（可选）**：「设置 → 第二屏」打开开关，用手机扫二维码。地址跨启动不变，「换一个地址」会让旧手机失效。第一次打开时 Windows 防火墙可能会问是否允许，选「专用网络」。
7. 对局结束后去「复盘」页，点开一局才会生成复盘。

## 零接触边界

本项目**不会**：注入游戏进程、读取游戏内存、模拟键盘鼠标输入、在游戏画面上覆盖置顶窗口，也不在对局中使用对手信息。

它只会：读取游戏客户端写在本机的对局文件（`%LOCALAPPDATA%\TFT\Saved\Logs`，每次打开、读完即关）、只读截取屏幕上已经显示的画面（可关闭）、接受用户手动录入。对局文件里有对手的数据，只用在赛后复盘。

## 数据和隐私

- 对局记录、截图、设置和你的攻略都只存在本机的 `%APPDATA%\TFT Master`。项目不收集任何数据，没有服务器。
- 只有配了教练时才会联网发送内容，发给你自己填的 LLM 接口：对局中是自己的局面（场上、商店、金币等，不含其他玩家）；复盘时是这局的事实，对手一律写成「对手 1–7」。
- 关键截图（可在设置里关闭）里有其他玩家的名字，只存在本机，保留最近 10 局。

## 评测

[docs/eval-report.md](docs/eval-report.md) 记录了默认模型在真实局面和 12 局完整对局录制上的质量、延迟和成本。

## 开发

需要 Node ≥22.12 和 pnpm 11。架构见 [docs/architecture.md](docs/architecture.md)。

```sh
pnpm install
pnpm test          # vitest
pnpm lint && pnpm typecheck
pnpm dev           # 构建并启动桌面端
# 不启动 Electron，在浏览器里看一局录制的回放（先 pnpm --filter @tft-master/web build）：
pnpm --filter @tft-master/desktop serve -- --replay ../../packages/gamefiles/fixtures/game2 --speed 20
```

发布：改 `apps/desktop/package.json` 的版本号并写好 `docs/releases/v<版本>.md`，推送 `v<版本>` 标签，[Release](.github/workflows/release.yml) workflow 会在 Windows 上打包、静默安装、冒烟启动，然后发布 GitHub Release；在 Actions 里手动运行则只生成草稿。

参与贡献前请读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 免责声明

- 本项目为非官方的社区作品，与腾讯、Riot Games 无关，也未获其认可或背书。「云顶之弈」「Teamfight Tactics」「TFT」等名称与相关美术素材归其各自权利人所有。
- 本项目不包含、也不分发任何游戏数据或美术素材；运行时从官方公开地址读取并只缓存在用户本机。
- 使用风险自负。

## 许可证

[AGPL-3.0](LICENSE)。外部贡献需签署 [CLA](CLA.md)，流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。
