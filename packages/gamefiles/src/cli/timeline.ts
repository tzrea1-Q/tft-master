import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatBoard, parseChessNames } from "../format.ts";
import { loadRecording } from "../recording.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { chess: { type: "string" }, self: { type: "string" } },
});
const [dir] = positionals;
if (!dir || positionals.length !== 1) {
  console.error("usage: timeline <recording dir> [--chess <chess.js>] [--self <puuid>]");
  process.exit(2);
}

const names = values.chess === undefined ? undefined : parseChessNames(readFileSync(values.chess, "utf8"));
for (const event of loadRecording(dir, values.self === undefined ? undefined : { selfPuuid: values.self }).events) {
  if (event.kind === "board") console.log(formatBoard(event, names));
}
