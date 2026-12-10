// The page open to phones on the same network (S28), turned on and off in the
// settings page. Its port and token are kept in the user data directory, so a
// phone's bookmark keeps working from one start to the next; a new address
// (new token) shuts out whoever had the old one.

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunningServer } from "./server.ts";
import type { Session } from "./session.ts";

interface Saved {
  enabled: boolean;
  /** 0 until it has first been opened. */
  port: number;
  token: string;
}

export interface SecondScreenOptions {
  dir: string;
  server: Pick<RunningServer, "openLan" | "closeLan">;
  session: Session;
  log?: (line: string) => void;
}

const newToken = () => randomBytes(16).toString("hex");

export class SecondScreen {
  private saved: Saved;
  private readonly opts: SecondScreenOptions;
  private readonly file: string;

  constructor(opts: SecondScreenOptions) {
    this.opts = opts;
    this.file = join(opts.dir, "second-screen.json");
    this.saved = { enabled: false, port: 0, token: newToken() };
    try {
      const read = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
      if (typeof read.enabled === "boolean") this.saved.enabled = read.enabled;
      if (Number.isInteger(read.port) && read.port! >= 0 && read.port! < 65536) this.saved.port = read.port!;
      if (typeof read.token === "string" && /^[0-9a-f]{32}$/.test(read.token)) this.saved.token = read.token;
    } catch {
      // First start, or an unreadable file: closed, with a new address.
    }
  }

  /** Opens it if it was left open, or for this start only (`--lan`). */
  async start(thisTimeOnly = false): Promise<void> {
    if (this.saved.enabled || thisTimeOnly) await this.open();
    else this.publish([], null);
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.saved.enabled = enabled;
    this.save();
    if (enabled) await this.open();
    else {
      await this.opts.server.closeLan();
      this.publish([], null);
      this.opts.log?.("Second screen closed");
    }
  }

  /** A new address: phones with the old one are dropped and cannot come back. */
  async reset(): Promise<void> {
    this.saved.token = newToken();
    this.save();
    if (this.saved.enabled) await this.open();
  }

  private async open(): Promise<void> {
    try {
      const { port, urls } = await this.opts.server.openLan({ port: this.saved.port, token: this.saved.token });
      if (port !== this.saved.port) {
        this.saved.port = port;
        this.save();
      }
      this.publish(urls, urls.length ? null : "没找到能让手机连上的网络：电脑要连着 Wi-Fi 或局域网");
      this.opts.log?.(`Second screen on port ${port}`);
    } catch (error) {
      this.opts.log?.(`Second screen failed: ${String(error)}`);
      this.publish([], `打不开：${error instanceof Error ? error.message : String(error)}`, false);
    }
  }

  private publish(urls: string[], error: string | null, enabled = this.saved.enabled || urls.length > 0): void {
    this.opts.session.setSecondScreen({ enabled, urls, error });
  }

  private save(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.saved));
    } catch (error) {
      this.opts.log?.(`Second screen settings not saved: ${String(error)}`);
    }
  }
}
