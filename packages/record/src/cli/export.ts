// pnpm --filter @tft-master/record export-game --db <records.sqlite> [--list] [--game <id>] [--keep-self] [--out <file>]
// Lists recorded games, or writes one game as anonymized JSON (latest by default).
// The desktop app keeps records in <userData>/records.sqlite; the dev server in
// ~/.cache/tft-master/records.sqlite.

import { writeFileSync } from "node:fs";
import { exportGameJson } from "../export.ts";
import { GameRecordStore } from "../store.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const dbPath = flag("--db");
if (!dbPath) {
  console.error("usage: export-game --db <records.sqlite> [--list] [--game <id>] [--keep-self] [--out <file>]");
  process.exit(2);
}

const store = new GameRecordStore(dbPath);
try {
  const games = store.games();
  if (argv.includes("--list")) {
    for (const g of games) {
      const frames = store.frames(g.id).length;
      const when = new Date(g.startedAt).toLocaleString("zh-CN", { hour12: false });
      console.log(`${g.id}\t${when}\t${g.source}\t${g.lastLabel ?? "—"}\t名次 ${g.placement ?? "—"}\t${frames} 帧`);
    }
  } else {
    const id = flag("--game") ? Number(flag("--game")) : games[0]?.id;
    if (id === undefined || !store.game(id)) throw new Error("no such game");
    const json = exportGameJson(store, id, { keepSelf: argv.includes("--keep-self") });
    const out = flag("--out") ?? `tft-master-game-${id}.json`;
    writeFileSync(out, json);
    console.log(`Wrote ${out}`);
  }
} finally {
  store.close();
}
