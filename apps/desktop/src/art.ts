// Portraits and item icons from Tencent's CDN, fetched by this process and kept
// on disk. The page asks the local server for /art/<kind>/<file> instead of the
// CDN: Chromium goes through the system proxy, which on some machines never
// answers for the CDN, while Node's fetch (the one that got the database) does
// not. Pages on the second screen then need nothing but this machine, and art
// seen once also shows offline.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const CDN = "https://game.gtimg.cn/images/lol/act/img/tft/";
const PATH = /^\/art\/(champions|equip)\/([a-z0-9_-]+\.png)$/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TIMEOUT_MS = 10_000;

export interface ArtOptions {
  /** Where fetched files are kept. */
  dir: string;
  fetch?: typeof fetch;
  base?: string;
}

/** The page's URL for a file the database names; "" stays absent. */
export const artUrl = (kind: "champions" | "equip", file: string): string | null =>
  file ? `/art/${kind}/${encodeURIComponent(file)}` : null;

/** Serves /art/ paths: from disk, else from the CDN (then kept). null: not art, or not available. */
export function artCache(opts: ArtOptions): (pathname: string) => Promise<Buffer | null> {
  const fetcher = opts.fetch ?? fetch;
  const base = opts.base ?? CDN;
  // One download per file however many portraits ask for it at once.
  const pending = new Map<string, Promise<Buffer | null>>();

  const download = async (kind: string, name: string, file: string): Promise<Buffer | null> => {
    try {
      const response = await fetcher(`${base}${kind}/${name}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) return null;
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.subarray(0, PNG.length).equals(PNG)) return null;
      await mkdir(join(opts.dir, kind), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, body);
      await rename(temp, file);
      return body;
    } catch {
      return null;
    }
  };

  return async (pathname) => {
    const match = PATH.exec(pathname);
    if (!match) return null;
    const [, kind, name] = match as unknown as [string, string, string];
    const file = join(opts.dir, kind, name);
    try {
      return await readFile(file);
    } catch {
      // Not kept yet.
    }
    const key = `${kind}/${name}`;
    let job = pending.get(key);
    if (!job) {
      job = download(kind, name, file).finally(() => pending.delete(key));
      pending.set(key, job);
    }
    return job;
  };
}
