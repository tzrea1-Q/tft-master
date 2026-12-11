// Importing a guide: pictures picked or pasted (S36) or the link to an article
// (S37) or a video (S38) go to the desktop app, which reads them and has the model put them on
// the guide skeleton. What comes back is shown next to the pictures, with what
// to doubt, and goes into a library only when the user saves it.

import { useEffect, useState } from "preact/hooks";
import type { Catalog, ClientMessage, ImportDraft, ImportEvent, ImportResult, LibraryListing } from "@tft-master/core";

interface Job {
  /** Object URLs of the pictures the user gave, to check by. */
  pictures: string[];
  state: "reading" | "done" | "failed";
  /** What the app is doing. */
  say: string;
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
  if (job && job.abort !== next?.abort) [...job.pictures, ...job.drafts.flatMap((d) => d?.pictures ?? [])].forEach((url) => URL.revokeObjectURL(url));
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

/** A data URL as an object URL, which can also be opened by itself. */
function objectUrl(data: string): string {
  const [head, body] = data.split(",");
  const bytes = Uint8Array.from(atob(body ?? ""), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: /^data:([^;]+)/.exec(head ?? "")?.[1] ?? "image/jpeg" }));
}

/** Posts to this machine's app and passes on what it answers, line by line; the token is the page's own. */
async function post(body: unknown, signal: AbortSignal, on: (event: ImportEvent) => void): Promise<void> {
  const token = new URL(location.href).searchParams.get("t") ?? "";
  const response = await fetch(`/import?t=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (rest + part.value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) on(JSON.parse(line) as ImportEvent);
  }
}

async function start(pictures: string[], body: () => Promise<unknown>): Promise<void> {
  const { abort } = setStarted(pictures);
  // Cancelled, or another started meanwhile: nobody waits for this one.
  const change = (with_: (now: Job) => Partial<Job>) => void (job?.abort === abort && setJob({ ...job, ...with_(job) }));
  let ended = false;
  try {
    await post(await body(), abort.signal, (event) => {
      if ("say" in event) change(() => ({ say: event.say }));
      else if ("drafts" in event) {
        const drafts = event.drafts.map((d) => ({ ...d, ...(d.pictures && { pictures: d.pictures.map(objectUrl) }) }));
        change((now) => ({ drafts: [...now.drafts, ...drafts] }));
      } else {
        ended = true;
        change(() => ("done" in event ? { state: "done", result: event.done } : { state: "failed", error: event.error }));
      }
    });
    if (!ended) throw new Error("导入中断了，请再试一次");
  } catch (error) {
    if (!abort.signal.aborted) change(() => ({ state: "failed", error: error instanceof Error ? error.message : String(error) }));
  }
}

function setStarted(pictures: string[]): Job {
  const started: Job = { pictures, state: "reading", say: "正在准备…", drafts: [], saved: [], abort: new AbortController() };
  setJob(started);
  return started;
}

async function importPictures(files: readonly File[]): Promise<void> {
  const images = files.filter((f) => f.type.startsWith("image/")).slice(0, MAX_PICTURES);
  if (!images.length || job?.state === "reading") return;
  await start(images.map((f) => URL.createObjectURL(f)),
    async () => ({ pictures: await Promise.all(images.map(async (f) => ({ name: f.name, png: await toPng(f) }))) }));
}

async function importLink(url: string): Promise<void> {
  if (!url.trim() || job?.state === "reading") return;
  await start([], async () => ({ url }));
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
  const [link, setLink] = useState("");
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

  if (!library) return <p class="muted">在「设置」里新建一个自己的库，就能从一图流、公众号文章和 B 站视频导入攻略。</p>;
  // More may have come in since this was drawn.
  const change = (index: number, draft: ImportDraft | null) => {
    if (!job) return;
    if (!draft) job.drafts[index]?.pictures?.forEach((url) => URL.revokeObjectURL(url));
    setJob({ ...job, drafts: job.drafts.map((d, i) => (i === index ? draft : d)) });
  };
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
    <form class="actions" onSubmit={(e) => {
      e.preventDefault();
      void importLink(link);
      setLink("");
    }}>
      <input type="text" aria-label="文章或视频链接" placeholder="公众号文章或 B 站视频的链接" value={link} maxLength={4000} disabled={disabled || now?.state === "reading"}
        onInput={(e) => setLink(e.currentTarget.value)} />
      <button disabled={disabled || now?.state === "reading" || !link.trim()}>导入</button>
    </form>
    {now && <section aria-label="导入" aria-busy={now.state === "reading"}>
      <Pictures urls={now.pictures} />
      {now.state === "reading" && <div class="actions">
        <span role="status">{now.say}</span>
        <button onClick={() => {
          now.abort.abort();
          setJob(now.drafts.length ? { ...now, state: "done" } : null);
        }}>{now.drafts.length ? "不等后面的了" : "取消"}</button>
      </div>}
      {now.state === "failed" && <div class="actions"><span class="error" role="alert">{now.error}</span>
        {!now.drafts.length && <button onClick={() => setJob(null)}>知道了</button>}</div>}
      {(now.result || now.drafts.length > 0) && <>
        {now.result?.problems.map((p) => <p key={p} class="doubt">{p}</p>)}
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
            change(i, null);
            setJob({ ...job!, saved: [...now.saved, `「${draft.guide.name}」已存入「${library.name}」`] });
          }} />)}
        {now.saved.map((s) => <p key={s} role="status">{s}</p>)}
        {left === 0 && now.state !== "reading" && <button onClick={() => setJob(null)}>关闭</button>}
      </>}
    </section>}
  </div>;
}

function Pictures({ urls }: { urls: readonly string[] }) {
  if (!urls.length) return null;
  return <ul class="sources">{urls.map((url, i) => <li key={url}><a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`第 ${i + 1} 张图`} /></a></li>)}</ul>;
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

  const [source] = (guide.sources ?? []) as { kind: string; title?: string; author?: string; publishedAt?: string; url?: string }[];

  return <article class="draft" aria-label={guide.name}>
    {(source?.kind === "article" || source?.kind === "video") && <p class="muted">来自《{source.title}》{[source.author, source.publishedAt].filter(Boolean).map((t) => ` · ${t}`).join("")}</p>}
    <Pictures urls={draft.pictures ?? []} />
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
    {exists && <p class="doubt">「{library}」里已经有从这里导入的这套阵容，存入会换掉它。</p>}
    <div class="actions">
      <button class="primary" disabled={disabled || !units.length || !guide.name.trim()} onClick={onSave}>存入「{library}」</button>
      <button onClick={onDrop}>不要这套</button>
    </div>
  </article>;
}
