import { readFileSync, writeFileSync } from "node:fs";
import { normalize, parseLineups, parseTencentJs, seasonConfig } from "@tft-master/data";
import { buildKnowledge, renderKnowledge } from "./knowledge.ts";
const cache = "data/cache/gtimg-2026-12-04";
const read = (f: string) => parseTencentJs(readFileSync(`${cache}/${f}.js`, "utf8"));
const db = normalize({ chess: read("chess"), race: read("race"), job: read("job"), equip: read("equip"), hex: read("hex") });
const k = buildKnowledge(db, parseLineups(readFileSync(`${cache}/lineup_s19.json`, "utf8")), seasonConfig(db.version.season));
writeFileSync(process.argv[2]!, renderKnowledge(k));
