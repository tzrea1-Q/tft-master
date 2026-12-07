// pnpm eval [--model <name>] [--no-thinking] [--only 08,09] [--quick-after <seconds>] [--packs <dir>] [--cache <dir>] [--out <dir>]
// Runs the coach over the 07 situations 01–10 with the key from
// ~/.config/tft-master/llm.env (never printed) and writes outputs and a report
// under data/eval/ (local only). By default it waits for the model however long
// it takes, to compare with research/22; --quick-after applies the app's deadlines
// with that limit on thinking.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalize, parseLineups, parseTencentJs, seasonConfig } from "@tft-master/data";
import { answer, DEADLINES } from "../answer.ts";
import { BASELINES, holdingsFromPack, report, type EvalRow } from "../eval.ts";
import { buildKnowledge } from "../knowledge.ts";
import { parseLlmEnv, type LlmConfig } from "../llm.ts";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const thinking = !argv.includes("--no-thinking");
const quickAfter = flag("--quick-after");
const deadlines = quickAfter === undefined ? undefined : { ...DEADLINES, quickAfterMs: Number(quickAfter) * 1000 };
const packs = resolve(flag("--packs") ?? join(repo, ".scratch/tft-agent/prototypes/agent-advice-07/packs"));
const cache = resolve(flag("--cache") ?? join(repo, "data/cache/gtimg-2026-12-04"));
const ids = (flag("--only") ?? "01,02,03,04,05,06,07,08,09,10").split(",").map((s) => s.trim().padStart(2, "0"));

const envPath = join(homedir(), ".config/tft-master/llm.env");
if (!existsSync(envPath)) throw new Error(`No LLM settings at ${envPath}`);
const env = parseLlmEnv(readFileSync(envPath, "utf8"));
if (!env.baseUrl || !env.apiKey) throw new Error(`${envPath} needs TFTM_LLM_BASE_URL and TFTM_LLM_API_KEY`);
const model = flag("--model") ?? env.model ?? "deepseek-flash";
const config: LlmConfig = { baseUrl: env.baseUrl, apiKey: env.apiKey, model, thinking };

const read = (f: string) => parseTencentJs(readFileSync(join(cache, `${f}.js`), "utf8"));
const db = normalize({ chess: read("chess"), race: read("race"), job: read("job"), equip: read("equip"), hex: read("hex") });
const knowledge = buildKnowledge(db, parseLineups(readFileSync(join(cache, "lineup_s19.json"), "utf8"), db), seasonConfig(db.version.season));

const label = `${model}${thinking ? "" : "-nothink"}`;
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
const out = resolve(flag("--out") ?? join(repo, "data/eval", `${stamp}-${label}`));
mkdirSync(out, { recursive: true });
console.log(`Eval ${label} on ${ids.length} situations → ${out}`);

const rows: EvalRow[] = [];
for (const id of ids) {
  const situation = readFileSync(join(packs, `situation-${id}.md`), "utf8");
  const t0 = performance.now();
  try {
    const result = await answer({ config, knowledge, db, situation, holdings: holdingsFromPack(situation, db), ...(deadlines && { deadlines }) });
    writeFileSync(join(out, `${id}.txt`), result.first.chat.text);
    if (result.rewrite) writeFileSync(join(out, `${id}-rewrite.txt`), result.rewrite.chat.text);
    rows.push({ id, answer: result, error: null });
    const f = result.first;
    console.log(
      `${id} ttft=${((f.chat.ttftMs ?? NaN) / 1000).toFixed(1)}s total=${(f.chat.totalMs / 1000).toFixed(1)}s ` +
        `out=${f.chat.usage?.completionTokens ?? "?"} hit=${f.chat.usage?.cacheHitTokens ?? "?"} ` +
        `format=${f.format.ok ? "ok" : "bad"} problems=${f.check.problems.map((p) => p.code).join(",") || "-"}` +
        (deadlines ? ` wall=${((performance.now() - t0) / 1000).toFixed(1)}s${result.quick ? " quick" : ""}` : "") +
        (result.rewrite ? ` rewrite=${result.shown === result.rewrite ? "passed" : "failed"}` : ""),
    );
  } catch (error) {
    // Error messages carry the HTTP status and response body, never the key.
    rows.push({ id, answer: null, error: String(error).slice(0, 200) });
    console.log(`${id} error: ${String(error).slice(0, 200)}`);
  }
}

const text = report(label, rows, BASELINES[thinking ? "thinking" : "nothink"]);
writeFileSync(join(out, "report.md"), text);
writeFileSync(
  join(out, "results.json"),
  JSON.stringify(rows.map((r) => ({ id: r.id, error: r.error, first: r.answer?.first, rewrite: r.answer?.rewrite })), null, 1),
);
console.log(`\n${text}`);
