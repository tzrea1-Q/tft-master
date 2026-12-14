// The strategy libraries (issue 28, S33): which one is in use, kept in the user
// data folder, and the changes the pages ask for. Each change reads the
// libraries again and hands them to the session and the coach.

import type { ClientMessage } from "@tft-master/core";
import {
  addLineup, BUILTIN_ID, createLibrary, dropLineup, freeLineupId, importLibrary, libraryFile, loadLibraries, parseGuide, putLineup, removeLibrary,
  renameLibrary, toGuide, transferLineup,
  type Freshness, type GameDatabase, type Libraries, type Library,
} from "@tft-master/data";
import { readFile, rename, writeFile } from "node:fs/promises";

type Message = Extract<ClientMessage, { type: "library" }>;

export interface LibraryManagerOptions {
  /** One JSON file per library of the user's. */
  dir: string;
  /** The folder of guides before issue 28, moved into a library on load. */
  guidesDir: string;
  /** Where the library chosen is kept. */
  statePath: string;
  /** The libraries were read: the one in use and all of them. */
  onLoad: (active: Library, all: readonly Library[]) => void;
  /** Asks where to save a file, and saves it; false when the user would not. */
  saveFile?: (name: string, text: string) => Promise<boolean>;
  /** Asks for a file to read; null when the user picked none. */
  openFile?: () => Promise<string | null>;
  log?: (line: string) => void;
}

export class LibraryManager {
  private data: { db: GameDatabase; lineupsRaw: string | undefined; fresh: Freshness | null } | null = null;
  private loaded: Libraries | null = null;
  /** What went wrong with the last change, shown with the library's problems until the next. */
  private failed: string | null = null;
  /** Changes one after another: each reads and writes whole files. */
  private queue: Promise<void> = Promise.resolve();
  private readonly opts: LibraryManagerOptions;

  constructor(opts: LibraryManagerOptions) {
    this.opts = opts;
  }

  /** The database and the official lineups arrived: read the libraries. */
  setData(db: GameDatabase, lineupsRaw: string | undefined, fresh: Freshness | null = null): Promise<void> {
    this.data = { db, lineupsRaw, fresh };
    return this.reload();
  }

  /** New statistics for the built-in library (S34). */
  setFresh(fresh: Freshness | null): Promise<void> {
    if (this.data) this.data = { ...this.data, fresh };
    return this.reload();
  }

  get libraries(): Libraries | null {
    return this.loaded;
  }

  async reload(): Promise<void> {
    await this.run(async () => {});
  }

  /** One lineup's guide JSON, as it would be written; null when there is no such lineup. */
  guideOf(id: string, lineupId: string): Record<string, unknown> | null {
    const lineup = this.loaded?.all.find((l) => l.id === id)?.lineups.find((l) => l.id === lineupId);
    return lineup ? toGuide(lineup) : null;
  }

  /** Makes the change; says what went wrong, if anything, and which lineup it made or changed. */
  async handle(message: Message): Promise<{ error: string | null; lineupId: string | null }> {
    let made: string | null = "lineupId" in message ? message.lineupId : null;
    const error = await this.run(async () => {
      const { dir } = this.opts;
      const builtin = (lineupId: string) => {
        const found = this.loaded?.all.find((l) => l.id === BUILTIN_ID)?.lineups.find((l) => l.id === lineupId);
        if (!found) throw new Error("自带库里没有这套阵容");
        return found;
      };
      const own = (id: string, lineupId: string) => {
        const found = this.loaded?.all.find((l) => l.id === id)?.lineups.find((l) => l.id === lineupId);
        if (!found) throw new Error("库里没有这套阵容");
        return found;
      };
      switch (message.action) {
        case "create": await this.choose(await createLibrary(dir, message.name)); break;
        case "rename": await renameLibrary(dir, message.id, message.name); break;
        case "remove":
          await removeLibrary(dir, message.id);
          if (await this.chosen() === message.id) await this.choose(null);
          break;
        case "activate": await this.choose(message.id); break;
        case "add": await addLineup(dir, message.id, builtin(message.lineupId), message.mode); break;
        case "put": {
          if (!this.data) throw new Error("游戏数据还没准备好");
          const fresh = !message.guide.id;
          const lineup = parseGuide(fresh ? { ...message.guide, id: freeLineupId(this.loaded?.all ?? []) } : message.guide, this.data.db);
          made = lineup.id;
          // The user has looked it over; it still says where it came from.
          if (lineup.sources.length) for (const p of Object.values(lineup.provenance)) if (p.confidence === "confirmed") p.source ??= 0;
          await putLineup(dir, message.id, lineup);
          break;
        }
        case "drop": await dropLineup(dir, message.id, message.lineupId); break;
        case "duplicate": {
          const lineup = own(message.id, message.lineupId);
          made = freeLineupId(this.loaded?.all ?? []);
          await putLineup(dir, message.id, { ...lineup, id: made, name: `${lineup.name}（副本）`.slice(0, 60) });
          break;
        }
        case "transfer": await transferLineup(dir, message.id, message.lineupId, message.to, message.mode); break;
        case "export": {
          const library = this.loaded?.all.find((l) => l.id === message.id);
          if (!library) throw new Error("没有这个库");
          const file = await libraryFile(dir, library);
          await this.opts.saveFile?.(`${file.name}.json`, file.text);
          break;
        }
        case "importFile": {
          const text = await this.opts.openFile?.();
          if (text) await this.choose(await importLibrary(dir, text));
          break;
        }
        case "get": break;
        // A reference made a copy, as the built-in lineup is now.
        case "copy": await putLineup(dir, message.id, own(message.id, message.lineupId), builtin(message.lineupId)); break;
        case "update": await putLineup(dir, message.id, own(message.id, message.lineupId), builtin(own(message.id, message.lineupId).origin?.id ?? message.lineupId)); break;
      }
    });
    return { error, lineupId: made };
  }

  /** Resolves to what went wrong with this change, if anything. */
  private run(change: () => Promise<void>): Promise<string | null> {
    const done = this.queue.then(async () => {
      this.failed = null;
      try {
        await change();
      } catch (error) {
        this.failed = error instanceof Error ? error.message : String(error);
        this.opts.log?.(`Library change failed: ${this.failed}`);
      }
      const failed = this.failed;
      await this.read();
      return failed;
    });
    this.queue = done.then(() => {});
    return done;
  }

  private async read(): Promise<void> {
    if (!this.data) return;
    const loaded = await loadLibraries({
      ...this.data, librariesDir: this.opts.dir, guidesDir: this.opts.guidesDir, activeId: await this.chosen(),
    });
    if (this.failed) loaded.active = { ...loaded.active, problems: [this.failed, ...loaded.active.problems] };
    this.loaded = loaded;
    this.opts.onLoad(loaded.active, loaded.all);
  }

  private async chosen(): Promise<string | null> {
    try {
      const { active } = JSON.parse(await readFile(this.opts.statePath, "utf8")) as { active?: unknown };
      return typeof active === "string" ? active : null;
    } catch {
      return null;
    }
  }

  private async choose(id: string | null): Promise<void> {
    const temp = `${this.opts.statePath}.tmp`;
    await writeFile(temp, JSON.stringify({ active: id }) + "\n");
    await rename(temp, this.opts.statePath);
  }
}

