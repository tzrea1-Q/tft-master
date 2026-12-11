// pnpm import:images <dir of PNGs> [--only a1,b2] [--no-thinking] [--facts] [--from <dir> | --reads <dir>] [--out <dir>]
// Imports each picture as the app does (S36) with the key in
// ~/.config/tft-master/llm.env, and writes what came out next to what was read.
// With a truth.json in the directory ({ "<name>": { "units": [], "items": { unit: [] }, "at": { unit: [4, 7] } } })
// it also counts how much of it is right. --facts only reads, without the model;
// --from takes what an earlier run read and what the model said then, to try a change of what comes after; --reads only what it read.

import { costOf, DEEPSEEK_FLASH_PEAK, parseLlmEnv, type LlmConfig } from "@tft-master/coach";
import { loadCachedDatabase, seasonConfig } from "@tft-master/data";
import { namesOf, renderFacts, structure, toDrafts, type RawLineup, type Structured } from "@tft-master/importer";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { artCache } from "./art.ts";
import { itemIcons } from "./item-icons.ts";
import { pictureTools, readPicture, type ReadPicture } from "./importer/picture.ts";

interface Truth {
  units: string[];
  items?: Record<string, string[]>;
  at?: Record<string, [number, number]>;
  /** In the picture as a choice: neither right nor too much. */
  maybe?: string[];
  alt?: Record<string, string[]>;
}

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const dir = resolve(argv.find((a, i) => !a.startsWith("--") && !["--only", "--out", "--from", "--reads"].includes(argv[i - 1] ?? "")) ?? join(repo, "data/import-samples/set"));
const only = flag("--only")?.split(",");
const from = flag("--from");
const reads = flag("--reads") ?? from;
const thinking = !argv.includes("--no-thinking");
const out = resolve(flag("--out") ?? join(repo, "data/eval", `import-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`));
mkdirSync(out, { recursive: true });

const home = join(homedir(), ".cache", "tft-master");
const cached = await loadCachedDatabase(join(home, "data-cache"));
const { db } = cached;
const names = namesOf(db);
const table = seasonConfig(db.version.season)?.teamCodes ?? null;
const ocr = join(repo, "data/cache/ocr");
const tools = await pictureTools(
  { detect: readFileSync(join(ocr, "ch_PP-OCRv5_det_mobile.onnx")), recognize: readFileSync(join(ocr, "ch_PP-OCRv5_rec_mobile.onnx")) },
  await itemIcons(db.items, artCache({ dir: join(home, "art") })),
);
const config: LlmConfig = { baseUrl: "https://api.deepseek.com", apiKey: "", model: "deepseek-flash", ...parseLlmEnv(readFileSync(join(homedir(), ".config/tft-master/llm.env"), "utf8")), thinking };
const truth = existsSync(join(dir, "truth.json")) ? (JSON.parse(readFileSync(join(dir, "truth.json"), "utf8")) as Record<string, Truth>) : {};

const rows = ["| 图 | 弈子（对 / 应有 / 多出） | 装备（对 / 应有 / 多出） | 站位（对 / 应有 / 放错） | 存疑 | 本机（秒） | 模型（秒） | 成本（元） |", "|---|---|---|---|---|---|---|---|"];
const sum = { units: [0, 0, 0], items: [0, 0, 0], at: [0, 0, 0] };
for (const file of readdirSync(dir).filter((f) => f.endsWith(".png") && (!only || only.some((o) => f.startsWith(o)))).sort()) {
  const name = file.replace(/\.png$/, "");
  const t0 = performance.now();
  const picture = reads ? (JSON.parse(readFileSync(join(reads, `${name}.read.json`), "utf8")) as ReadPicture) : await readPicture(readFileSync(join(dir, file)), tools, db, table);
  const local = (performance.now() - t0) / 1000;
  writeFileSync(join(out, `${name}.read.json`), JSON.stringify(picture));
  writeFileSync(join(out, `${name}.facts.txt`), renderFacts(picture.facts, names));
  if (argv.includes("--facts")) {
    console.log(`${name} ${local.toFixed(1)}s ${picture.facts.lines.length} lines ${picture.facts.icons.length} icons ${picture.facts.codes.length} codes`);
    continue;
  }
  try {
    const material = { title: name, pictures: [picture] };
    const said: Structured = from
      ? { lineups: (JSON.parse(readFileSync(join(from, `${name}.json`), "utf8")) as { raw: RawLineup[] }).raw, usages: [], totalMs: 0 }
      : await structure({ config, names, material });
    const result = toDrafts(said.lineups, material, names, db, { kind: "image", title: file, key: file });
    writeFileSync(join(out, `${name}.json`), JSON.stringify({ ...result, raw: said.lineups }, null, 2));
    const yuan = said.usages.reduce((a, u) => a + costOf(u, DEEPSEEK_FLASH_PEAK), 0);
    const guide = result.drafts[0]?.guide;
    const units = ((guide?.units ?? []) as { unit: string; items?: string[]; at?: number[] }[]);
    const cells = ["-", "-", "-"];
    const t = truth[name];
    if (t) {
      const right = units.filter((u) => t.units.includes(u.unit)).length;
      const u3 = [right, t.units.length, units.filter((u) => !t.units.includes(u.unit) && !t.maybe?.includes(u.unit)).length];
      const items = [0, 0, 0];
      for (const u of t.units) {
        const should = [...(t.items?.[u] ?? [])];
        for (const item of units.find((x) => x.unit === u)?.items ?? []) {
          const at = should.indexOf(item);
          if (at >= 0) {
            should.splice(at, 1);
            items[0]!++;
          } else if (!t.alt?.[u]?.includes(item)) items[2]!++;
        }
        items[1]! += t.items?.[u]?.length ?? 0;
      }
      const placed = Object.entries(t.at ?? {});
      const at = [placed.filter(([u, p]) => units.find((x) => x.unit === u)?.at?.join() === p.join()).length, placed.length, placed.filter(([u, p]) => { const got = units.find((x) => x.unit === u)?.at; return got && got.join() !== p.join(); }).length];
      u3.forEach((n, i) => (sum.units[i]! += n));
      items.forEach((n, i) => (sum.items[i]! += n));
      at.forEach((n, i) => (sum.at[i]! += n));
      cells.splice(0, 3, u3.join(" / "), items.join(" / "), at.join(" / "));
    }
    rows.push(`| ${name} | ${cells.join(" | ")} | ${result.drafts[0]?.doubts.length ?? "-"} | ${local.toFixed(1)} | ${(said.totalMs / 1000).toFixed(1)} | ${yuan.toFixed(4)} |`);
  } catch (error) {
    rows.push(`| ${name} | 出错：${String(error).slice(0, 120)} |`);
  }
  console.log(rows.at(-1));
}
rows.push(`| 合计 | ${sum.units.join(" / ")} | ${sum.items.join(" / ")} | ${sum.at.join(" / ")} | | | | |`);
if (!argv.includes("--facts")) {
  writeFileSync(join(out, "report.md"), rows.join("\n"));
  console.log(`\n${rows.join("\n")}\n\n${out}`);
}
