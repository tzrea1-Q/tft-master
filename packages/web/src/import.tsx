// Importing a guide (S36): pictures picked or pasted go to the desktop app,
// which reads them and has the model put them on the guide skeleton. What comes
// back is shown next to the pictures, with what to doubt, and goes into a
// library only when the user saves it.

import { useEffect, useState } from "preact/hooks";
import type { Catalog, ClientMessage, ImportDraft, ImportResult, LibraryListing } from "@tft-master/core";

interface Job {
  /** Object URLs of the pictures, to check by. */
  pictures: string[];
  state: "reading" | "done" | "failed";
  error?: string;
  result?: ImportResult;
  /** Drafts as the user has changed them; null once saved or put aside. */
  drafts: (ImportDraft | null)[];
  saved: string[];
  abort: AbortController;
}

// One import at a time, kept while the user looks at another page.
let job: Job | null = null;
const watchers = new Set<() => void>();
const setJob = (next: Job | null) => {
  if (job && job.pictures !== next?.pictures) job.pictures.forEach((url) => URL.revokeObjectURL(url));
  job = next;
  watchers.forEach((w) => w());
};
function useJob(): Job | null {
  const [, bump] = useState(0);
  useEffect(() => {
    const watcher = () => bump((n) => n + 1);
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  }, []);
  return job;
}

const TEMPOS: Record<string, string> = { reroll5: "5 级追三星", reroll6: "6 级追三星", reroll7: "7 级追三星", fast8: "速升 8 级", fast9: "速升 9 级" };
const NOTES: Record<string, string> = {
  core: "核心思路", opening: "开局留牌", early: "前期", augments: "海克斯", carousel: "选秀", middle: "中期", rolling: "搜牌",
  stabilize: "稳血或升 9", endgame: "收尾", items: "装备", positioning: "站位", matchups: "克制",
};
const MAX_PICTURES = 6;

/** Any picture the browser can show, as the PNG the app reads. */
async function toPng(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL("image/png").split(",")[1]!;
}

/** Posts to this machine's app; the token is the page's own. */
async function post(body: unknown, signal: AbortSignal): Promise<ImportResult> {
  const token = new URL(location.href).searchParams.get("t") ?? "";
  const response = await fetch(`/import?t=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const answer = (await response.json()) as ImportResult & { error?: string };
  if (!response.ok) throw new Error(answer.error ?? "导入失败");
  return answer;
}

async function importPictures(files: readonly File[]): Promise<void> {
  const images = files.filter((f) => f.type.startsWith("image/")).slice(0, MAX_PICTURES);
  if (!images.length || job?.state === "reading") return;
  const started: Job = { pictures: images.map((f) => URL.createObjectURL(f)), state: "reading", drafts: [], saved: [], abort: new AbortController() };
  setJob(started);
  // Cancelled, or another started meanwhile: nobody waits for this one.
  const finish = (with_: Partial<Job>) => void (job?.abort === started.abort && setJob({ ...job, ...with_ }));
  try {
    const pictures = await Promise.all(images.map(async (f) => ({ name: f.name, png: await toPng(f) })));
    const result = await post({ pictures }, started.abort.signal);
    finish({ state: "done", result, drafts: result.drafts });
  } catch (error) {
    finish({ state: "failed", error: error instanceof Error ? error.message : String(error) });
  }
}

export function ImportPanel({ catalog, own, into, disabled, send }: {
  catalog: Catalog;
  own: readonly LibraryListing[];
  into: LibraryListing | null;
  disabled: boolean;
  send: (message: ClientMessage) => void;
}) {
  const now = useJob();
  const [target, setTarget] = useState<string | null>(null);
  const library = own.find((l) => l.id === target) ?? into;

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void importPictures(files);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, []);

  if (!library) return <p class="muted">在「设置」里新建一个自己的库，就能从一图流导入攻略。</p>;
  const change = (index: number, draft: ImportDraft | null) => now && setJob({ ...now, drafts: now.drafts.map((d, i) => (i === index ? draft : d)) });
  const left = now?.drafts.filter((d) => d).length ?? 0;

  return <div class="import">
    <div class="actions">
      <label class="file">导入一图流
        <input type="file" accept="image/*" multiple disabled={disabled || now?.state === "reading"} onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          void importPictures(files);
        }} /></label>
      <span class="muted">也可以复制图片后在这里粘贴。同一套阵容有几张图就一起选。</span>
    </div>
    {now && <section aria-label="导入" aria-busy={now.state === "reading"}>
      <ul class="sources">{now.pictures.map((url, i) => <li key={url}><a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`第 ${i + 1} 张图`} /></a></li>)}</ul>
      {now.state === "reading" && <div class="actions">
        <span role="status">正在识别和整理，一般要半分钟…</span>
        <button onClick={() => { now.abort.abort(); setJob(null); }}>取消</button>
      </div>}
      {now.state === "failed" && <div class="actions"><span class="error" role="alert">{now.error}</span><button onClick={() => setJob(null)}>知道了</button></div>}
      {now.result && <>
        {now.result.problems.map((p) => <p key={p} class="doubt">{p}</p>)}
        {left > 0 && <div class="actions">
          <span class="muted">对照原图看一遍，改好再存。机器读的，标黄的尤其要看。</span>
          {own.length > 1 && <label class="muted">存到
            <select aria-label="存到哪个库" value={library.id} onChange={(e) => setTarget(e.currentTarget.value)}>
              {own.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select></label>}
        </div>}
        {now.drafts.map((draft, i) => draft && <Draft key={draft.guide.id} draft={draft} catalog={catalog} disabled={disabled}
          exists={library.guides.some((g) => g.id === draft.guide.id)} library={library.name}
          onChange={(guide) => change(i, { ...draft, guide })}
          onDrop={() => change(i, null)}
          onSave={() => {
            send({ type: "library", action: "put", id: library.id, guide: draft.guide });
            setJob({ ...now, drafts: now.drafts.map((d, n) => (n === i ? null : d)), saved: [...now.saved, `「${draft.guide.name}」已存入「${library.name}」`] });
          }} />)}
        {now.saved.map((s) => <p key={s} role="status">{s}</p>)}
        {left === 0 && <button onClick={() => setJob(null)}>关闭</button>}
      </>}
    </section>}
  </div>;
}

interface Unit {
  unit: string;
  star?: number;
  items?: string[];
  carry?: boolean;
  at?: [number, number];
}

type Guide = ImportDraft["guide"];

/** One lineup to check: what matters most can be changed, the rest is shown. */
function Draft({ draft, catalog, disabled, exists, library, onChange, onSave, onDrop }: {
  draft: ImportDraft;
  catalog: Catalog;
  disabled: boolean;
  /** The library has one of this id: saving takes its place. */
  exists: boolean;
  library: string;
  onChange: (guide: Guide) => void;
  onSave: () => void;
  onDrop: () => void;
}) {
  const { guide, doubts } = draft;
  const units = (guide.units ?? []) as Unit[];
  const notes = (guide.notes ?? {}) as Record<string, string>;
  const codes = (guide.codes ?? {}) as { late?: string };
  const [adding, setAdding] = useState("");
  const set = (key: string, value: unknown) => {
    const next: Guide = { ...guide, [key]: value };
    if (value === undefined) delete next[key];
    onChange(next);
  };
  const setUnit = (index: number, change: Partial<Unit> | null) =>
    set("units", change ? units.map((u, i) => (i === index ? { ...u, ...change } : u)) : units.filter((_, i) => i !== index));
  const setItem = (u: Unit, index: number, slot: number, item: string) => {
    const items = [...(u.items ?? [])];
    if (item) items[slot] = item;
    else items.splice(slot, 1);
    setUnit(index, { items });
  };
  const unitNames = [...new Set(catalog.units.map((u) => u.name))];
  const itemNames = [...new Set(catalog.items.map((i) => i.name))];
  const whole = doubts.filter((d) => !d.unit || !units.some((u) => u.unit === d.unit));
  const augments = (guide.augments ?? {}) as Record<string, string[]>;
  const listed = [
    ["推荐海克斯", augments.recommended], ["可替换的海克斯", augments.alternatives], ["不要拿的海克斯", augments.avoid],
    ["必须有的海克斯", guide.needsAugment], ["选秀散件", guide.components],
    ["前期过渡", (guide.boards as { early?: string[] } | undefined)?.early], ["中期过渡", (guide.boards as { middle?: string[] } | undefined)?.middle],
    ["升级", (guide.levels as { round: string; level: number }[] | undefined)?.map((l) => `${l.round} 升 ${l.level} 级`)],
    ["其他装备", (guide.gear as { unit: string; sets: string[][] }[] | undefined)?.map((g) => `${g.unit}：${g.sets.map((s) => s.join("、")).join(" / ")}`)],
  ] as const;

  return <article class="draft" aria-label={guide.name}>
    <label>名字<input value={guide.name} maxLength={60} onInput={(e) => set("name", e.currentTarget.value)} /></label>
    <div class="fields">
      <label>节奏<select value={(guide.tempo as string | undefined) ?? ""} onChange={(e) => set("tempo", e.currentTarget.value || undefined)}>
        <option value="">按主 C 推断</option>
        {Object.entries(TEMPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>
      <label>评级<select value={(guide.quality as string | undefined) ?? ""} onChange={(e) => set("quality", e.currentTarget.value || undefined)}>
        <option value="">没写</option>{["S", "A", "B", "C", "D"].map((q) => <option key={q}>{q}</option>)}
      </select></label>
    </div>
    {whole.map((d) => <p key={d.text} class="doubt">{d.text}</p>)}
    <ul class="draft-units">{units.map((u, i) => {
      const own = doubts.filter((d) => d.unit === u.unit);
      const slots = Math.min(3, (u.items?.length ?? 0) + 1);
      return <li key={u.unit} class={own.length ? "doubtful" : ""}>
        <div class="fields">
          <b>{u.unit}</b>
          <select aria-label={`${u.unit}的星级`} value={String(u.star ?? 2)} onChange={(e) => setUnit(i, { star: Number(e.currentTarget.value) })}>
            {[1, 2, 3].map((s) => <option key={s} value={String(s)}>{s} 星</option>)}
          </select>
          <label class="check"><input type="checkbox" checked={u.carry === true} onChange={(e) => setUnit(i, { carry: e.currentTarget.checked })} />主 C</label>
          {u.at && <span class="muted">第 {u.at[0]} 排第 {u.at[1]} 格</span>}
          <button class="x" aria-label={`去掉${u.unit}`} onClick={() => setUnit(i, null)}>×</button>
        </div>
        <div class="fields">{Array.from({ length: slots }, (_, s) => <select key={s} aria-label={`${u.unit}的第 ${s + 1} 件装备`}
          value={u.items?.[s] ?? ""} onChange={(e) => setItem(u, i, s, e.currentTarget.value)}>
          <option value="">没有装备</option>{itemNames.map((n) => <option key={n}>{n}</option>)}
        </select>)}</div>
        {own.map((d) => <p key={d.text} class="doubt">{d.text}</p>)}
      </li>;
    })}</ul>
    <label>加一个弈子<select value={adding} onChange={(e) => {
      const unit = e.currentTarget.value;
      if (unit) set("units", [...units, { unit }]);
      setAdding("");
    }}><option value="">选弈子</option>{unitNames.filter((n) => !units.some((u) => u.unit === n)).map((n) => <option key={n}>{n}</option>)}</select></label>
    {codes.late && <p class="muted code">阵容码 {codes.late}</p>}
    <dl>{listed.map(([title, values]) => (Array.isArray(values) && values.length
      ? <div key={title}><dt>{title}</dt><dd>{values.join("、")}</dd></div> : null))}</dl>
    {Object.entries(notes).map(([key, text]) => <label key={key}>{NOTES[key] ?? key}
      <textarea rows={Math.min(6, Math.ceil(text.length / 24) + 1)} value={text} onInput={(e) => set("notes", { ...notes, [key]: e.currentTarget.value })} /></label>)}
    {exists && <p class="doubt">「{library}」里已经有从这些图导入的这套阵容，存入会换掉它。</p>}
    <div class="actions">
      <button class="primary" disabled={disabled || !units.length || !guide.name.trim()} onClick={onSave}>存入「{library}」</button>
      <button onClick={onDrop}>不要这套</button>
    </div>
  </article>;
}
