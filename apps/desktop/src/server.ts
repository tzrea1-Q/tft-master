// Local HTTP + WebSocket server. The desktop window and the second screen load
// the same page from here and get state over /ws. It listens on 127.0.0.1 unless
// the second screen is turned on; every socket must present the session token.

import { parseClientMessage, type ClientMessage } from "@tft-master/core";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { WebSocketServer } from "ws";
import type { Session } from "./session.ts";

export interface ServerOptions {
  session: Session;
  /** Built web UI (packages/web/dist). */
  staticDir: string;
  /** Listen on all interfaces so a phone on the LAN can open the page. */
  lan?: boolean;
  /** 0 picks a free port. */
  port?: number;
  token?: string;
  /** Messages other than manual entry (questions, settings). `local`: from this machine. */
  onClient?: (message: Exclude<ClientMessage, { type: "manual" }>, ctx: { local: boolean }) => void;
}

export interface RunningServer {
  /** Page URL for this machine, token included. */
  localUrl: string;
  /** Page URL for the second screen, or null when it is off. */
  lanUrl: string | null;
  port: number;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

/** First non-internal IPv4 address, for the second-screen URL. */
export function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}

/** The desktop window connects over loopback; a phone on the LAN does not. */
export function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function sameToken(given: string | null, token: string): boolean {
  if (given === null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function serveStatic(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405).end();
    return;
  }
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const file = normalize(join(root, path.endsWith("/") ? `${path}index.html` : path));
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const token = opts.token ?? randomBytes(16).toString("hex");
  const root = normalize(opts.staticDir);
  const http = createServer((req, res) => void serveStatic(root, req, res));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  http.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/ws" || !sameToken(url.searchParams.get("t"), token)) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const local = isLoopback(req.socket.remoteAddress);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const unsubscribe = opts.session.subscribe((m) => ws.send(JSON.stringify(m)), { local });
      ws.on("message", (data) => {
        const message = parseClientMessage(data.toString());
        if (!message) return;
        if (message.type === "manual") opts.session.manual(message.action);
        else opts.onClient?.(message, { local });
      });
      ws.on("close", unsubscribe);
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(opts.port ?? 0, opts.lan ? "0.0.0.0" : "127.0.0.1", resolve);
  });
  const port = (http.address() as AddressInfo).port;
  const lanHost = opts.lan ? lanAddress() : null;
  const lanUrl = lanHost ? `http://${lanHost}:${port}/?t=${token}` : null;
  opts.session.secondScreenUrl = lanUrl;

  return {
    localUrl: `http://127.0.0.1:${port}/?t=${token}`,
    lanUrl,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        http.close(() => resolve());
      }),
  };
}
