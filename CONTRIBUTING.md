# 参与贡献

欢迎提 issue 和 PR。动手之前请先读 [README](README.md)、[MVP 规格](docs/mvp-spec.md) 和 [开发计划](docs/dev-plan.md)；术语见 [GLOSSARY.md](GLOSSARY.md)。

## 贡献者许可协议（CLA）

本项目以 [AGPL-3.0](LICENSE) 发布，同时保留由维护者以其他许可证（包括商业授权）再许可的权利，所以**每位贡献者在第一个 PR 合并前都要签署 [CLA](CLA.md)**。CLA 以 Apache ICLA 为蓝本，额外加了一条再许可条款；不签 CLA 的 PR 无法合并。本项目不接受 DCO 代替 CLA，因为 DCO 不授予再许可权。

签署方式：第一次开 PR 时，CLA 机器人会在 PR 下留言；在 PR 里回复下面这句话即可：

```
I have read the CLA Document and I hereby sign the CLA
```

签署记录（GitHub 用户名、用户 ID、PR 编号、时间）保存在本仓库的 `cla-signatures` 分支。

## 不能进仓库的东西

- **`data/` 下的对局录制**：里面有其他玩家的名字和 PUUID。需要测试数据时，先用匿名化工具处理成 fixture，只保留自己的数据。
- **腾讯的数据和美术素材**（弈子、羁绊、装备、海克斯的数据文件与图片）、掌盟截图与回答转写、收录的第三方攻略：只能在运行时拉取，或缓存在本机。
- **密钥**：LLM 的 key 等任何凭据。

提交前请检查暂存区，确认没有以上内容。

## 零接触边界

任何改动都不能越过 [README](README.md#零接触边界) 写明的边界：不注入游戏进程、不读内存、不模拟输入、不在游戏画面上覆盖置顶窗口，也不在对局中使用对手信息。如果某个功能需要越过这条边界，请先开 issue 讨论。

## 开发

需要 Node ≥22.12 和 pnpm 11。

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test
pnpm dev   # 构建并启动桌面端
```

代码、标识符和提交信息用英文；文档用中文。改动引擎和状态模型时先写测试。
