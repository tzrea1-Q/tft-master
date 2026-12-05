# 国服与国际服现有云顶辅助工具的能力与空白

Type: research
Status: resolved
Parent: [map](../map.md)

## Question

现有云顶之弈辅助工具各自做了什么、没做什么？重点判断「局势感知的阵容推荐」（基于玩家当前弈子/装备推荐最易成型阵容）和「可对话、可解释的 agent 陪练」这两项是否已被做好。

覆盖：国服——datatft.com、WeGame 云顶助手、掌上英雄联盟；国际服——MetaTFT、Mobalytics、Blitz、TFTAcademy、tactics.tools；以及任何基于 LLM 的 TFT 教练/助手（产品或开源项目）。每个工具列出：对局状态获取方式、对局中展示形态、推荐逻辑是否随局势变化、是否有对话/解释能力。

## Answer

- **(a) 局势感知阵容推荐已有人做，国服官方也在做。** 掌盟「云顶 AI 实时对局助手」按实时局势推荐阵容、拿牌、装备、海克斯和转阵（App Store 12.10.0，2026-11-18，写着「云顶助手优化，装备分配更精准」）。DataTFT 桌面助手的「小队规划器」能用快照导入棋盘，给出「改动最少」的推荐阵容（依据是前端代码）。国际服有 TFTSense、MetaBot、Mobalytics Plus。单做 (a) 没有差异化。
- **(c) 对话加解释：国际服已有成熟实现，国服 PC 未见确认可用的成熟产品。** 国际服的 TFTSense 有 Coach Chat：读屏快照随每次提问附上，用户自带 Claude key。MetaBot 只做赛后 AI 问答。掌盟 12.10.0 上线了「掌小盟」AI 助手，能否就当前云顶对局对话未核实，这是最大的待确认项。
- **开源已有几乎同构的项目。** ZhongliangGuo/TFT-Copilot：中文、国服数据、ONNX 截图识别、LLM agent 加确定性羁绊核验、网页伴侣。另有 TFT-Agent（中文 RAG 问答）等。「混合式 agent + CV + RAG 云顶教练」作为作品集选题已经不新。
- **国际服大厂覆盖层不做局势推荐，原因在 Riot 政策。** 政策原文："An app cannot make suggestions based on the player's current game state"，并鼓励赛前和赛后分析。国服第三方的边界交给合规票。
- **可能的空白：**
  - 国服 PC 上「自动采集 + 可追问对话 + 依据可追溯」三者合一，并以第二屏形态交付；
  - 带数字的解释（成型概率、卡池、转型成本）；
  - 攻略文本 RAG，并引用来源；
  - 赛后复盘对话（合规最稳，国服竞品空白）。
- 详见 [../research/02-competitor-landscape.md](../research/02-competitor-landscape.md)
