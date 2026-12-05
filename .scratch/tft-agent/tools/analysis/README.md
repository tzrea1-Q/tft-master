# 分析脚本（一次性，规划阶段用）

数据都在仓库根目录的 `data/` 下，只存在本机，不进 git：`data/games/<日期>-gameN/` 是 tft-probe 的输出，`data/cache/gtimg-<日期>/` 是腾讯官方静态数据的快照。

- `game_timeline.py <probe目录> <chess.js> <你的游戏名>`：按备战阶段打印自己的场上弈子、星级、装备和血量。
- `build_entry_proto_data.py <chess.js> <probe目录> <输出json> <你的游戏名>`：为录入交互原型生成数据（`prototypes/entry-ux-prototype.html` 内嵌的 DATA）。
- `smoke_test_entry_proto.mjs <html> <输出目录>`：用 headless Chrome（CDP）把录入原型的三种布局各跑一遍并截图。
- 07 盲评的生成脚本在 `prototypes/agent-advice-07/`：`build_p07.py <scratch根目录> <你的游戏名>` 生成上下文包，`build_eval.py` 生成盲评页（模板为 `eval_template.html`）。
