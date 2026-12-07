# 国服客户端本地对局数据文件实机核实：结果

数据来源：用户 2026-12-04 在 Windows 国服（TFT 19.1，虚幻独立客户端，排位 queueId 1100）实打一局，用 [tools/tft-probe.ps1](../tools/tft-probe.ps1) 采集（只读，未接触游戏进程）。原始数据未入库（含其他玩家昵称/PUUID），以下只记录结构与结论。

## 1. `TFTEoGStats.json`：存在，且每个备战阶段结束时重写

> **更正（2026-12-05，见 [issue 19](../issues/19-windows-tech-validation.md)）**：本节原写「备战阶段开始时」。`XxxDeparture` 是离开 Xxx 阶段：购买都发生在 `CombatDeparture` 之后、`PlanningDeparture` 之前，写入后 2 秒的截图里备战倒计时只剩 2–3 秒。所以文件是在备战结束、进入战斗时写入的。

- 路径：`%LOCALAPPDATA%\TFT\Saved\Logs\TFTEoGStats.json`（国服与国际服报告一致）。
- 写入时机：一局约 30 分钟内共写入 28 次。与 `TFT.log` 的阶段标记对照，每次写入与 `Phase[ETFTPhaseType::PlanningDeparture]`（离开备战阶段，即战斗开始）在 1–2 秒内重合，例如 19:26:40 ↔ 11:26:39 UTC、19:28:27 ↔ 11:28:27 UTC。对局结束时再写一次终版。
- 结构：`gameId / queueType / statsBlock{gameLengthSeconds, setCoreName="TFTSet19", players[8]}`。每名玩家：
  - `boardPieces[]`：`championName`（如 `DA_Katarina19`）、`starLevel`、`itemNames[]`（成装与散件，如 `DA_Component_NegatronCloak`）、`price`。
  - `health`、`ffaStanding`（对局中为实时名次，结束时为最终名次）。
  - `riotIdGameName / PUUID / summonerName` 等身份字段。
  - `augments[]` **整局为空**（海克斯未暴露）；`eventPVEData`、`eventSkillDeltas` 为空。
- **不含**：金币、等级/经验、商店、站位坐标、海克斯。备战席是否包含：推断**只含场上**（弈子数始终 ≤ 合理人口），未严格验证。
- **覆盖全部 8 名玩家**：对局中段，其他玩家的 `boardPieces` 同样有内容（6–7 个弈子）。

## 2. `TFT.log`：有阶段与部分自身操作事件

- 时间为 UTC；对局中约每 2 秒追加。
- 阶段：`Phase[ETFTPhaseType::PlanningDeparture | CombatDeparture | DraftDeparture]`，分别表示离开备战 / 战斗 / 选秀阶段；备战阶段从 `CombatDeparture` 或 `DraftDeparture` 开始，到 `PlanningDeparture` 结束。可推算回合进度。
- 自身操作：`Audio.Event.VO.Unit.Purchase`（买入，带弈子 ID，本局 40 条，含被语音通道拦截的也有记录）、`Audio.Event.VO.Unit.StarUp.2Star`（升星）、物品拖放、小队规划器保存等。这些是语音/调试日志，**不保证完整**，也无卖出、金币信息。
- 对局结束：`TFTHextechSubsystem: Successfully posted EOG stats block to League Client`。

## 3. 2999 端口：不可用

整局 67 次探测全部无响应，确认虚幻客户端不提供 Live Client Data API。

## 4. 其他变化文件

`webcache` 下 Cookies、`GameUserSettings.ini`、`Engine.ini`、`EnhancedInputUserSettings.sav`：与对局状态无关。

## 风险

- 文件名为 EoG（End of Game），每回合重写很可能是实现副作用而非公开接口，任何补丁都可能改变写入时机或字段。需在每个版本更新后复测。
- 文件含其他玩家的棋盘与血量：对局中使用即构成侦察信息（Riot 明令禁止局内侦察工具）。
