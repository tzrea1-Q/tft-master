# 开源许可证与付费增强的边界

Type: grilling
Status: resolved
Parent: [map](../map.md)

## Question

依据「现有云顶辅助产品的商业模式」的调研：第一阶段开源用哪种许可证（MIT/Apache-2.0，还是 AGPL-3.0 + CLA 双许可）？是否从一开始就要求贡献者签 CLA？若将来做付费增强，哪类能力可以进付费层（倾向局外增值如复盘报表），哪类必须永久免费（倾向局内实时建议），AI 模型费用由谁承担（用户自带 key 还是托管）？

## Answer

（2026-12-04，两轮 grilling，用户全部同意推荐）

1. **保留付费增强的可能**：作者握有全部代码版权。
2. **许可证用 AGPL-3.0，配合 CLA 做双许可**：主要挡住闭源倒卖和闭源二次分发；想闭源商用的，向作者购买商业授权。
3. **CLA**：用 CLA Assistant 机器人，文本参考 Apache ICLA，并加上"允许以其他许可证再许可"的条款。仓库建好时就配上，从第一个外部 PR 开始强制。不用 DCO，因为它不授予再许可权，撑不起双许可。
4. **LLM 费用**：第一阶段只做用户自带 key（BYOK），客户端直接连模型，支持 OpenAI 兼容接口（含国内模型）；本地模型可选，不承诺效果。作者不托管模型，不承担模型费用。具体模型和单局成本，等 07 测出 token 用量后再定。
5. **数据与美术素材**：仓库和安装包里不放任何腾讯素材或数据文件，运行时从官方 CDN 拉取，缓存在用户本地。掌盟统计和官方阵容文字也一样处理。README 和 LICENSE 写明游戏数据与美术归腾讯所有，不在本许可范围内。
6. **第一阶段不开捐赠**：不放收款码，不开 GitHub Sponsors，保住"纯非商业"的定位。
7. **付费边界**：
   - 永久免费：MVP 的全部能力，包括对局中的指令模式和教练模式、三层状态获取、单局复盘与复盘对话、本地对局记录。
   - 可收费的候选（都在 MVP 之外）：托管模型（免配 key）、跨设备同步、跨局画像和深度报表。
   - 原则：局内永远免费，只对便利和局外的深度增值收费。
   - 收费的前置条件不进本轮规格，到时另开票：经营主体、ICP、生成式 AI 备案、美术素材授权。
8. **仓库第一天就公开**：README 第一屏放免责声明（非官方、与腾讯无关、风险自负），并写明零接触的合规边界：不注入、不读内存、不模拟输入、不覆盖游戏画面。

## Comments

- （2026-12-05）CLA 落地方式：用 CLA Assistant 的 GitHub Action 版（`contributor-assistant/github-action`，即 CLA Assistant Lite），没用托管的 cla-assistant.io。理由是它的配置和 CLA 文本都在仓库里（`.github/workflows/cla.yml`、`CLA.md`），不需要在网页上做 OAuth 授权，签署记录也留在本仓库的 `cla-signatures` 分支。CLA 文本以 Apache ICLA v2.2 为蓝本，第 2 节加了再许可条款。贡献说明见 `CONTRIBUTING.md`。
- （2026-12-05）补充：该 Action 仓库已于 2026-03 归档，仍可用（运行时被强制跑在 Node 24 上）。GitHub 从 2026-12-02 起默认禁止公开仓库的 `pull_request_target`，所以在仓库 Settings → Actions → Policies 加了一条策略 `allow-cla-pull-request-target`，只对 `.github/workflows/cla.yml` 放行 `pull_request_target` 和 `issue_comment`。allowlist 里加了 `claude`，因为维护者的提交带 `Co-Authored-By: Claude` 尾注，会被当成需要签署的共同作者。
