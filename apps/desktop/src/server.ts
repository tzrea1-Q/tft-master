// Local HTTP + WebSocket server. The desktop window and the second screen load
// the same page from here and get state over /ws. It listens on 127.0.0.1 unless
// the second screen is turned on; every socket must present the session token.

import { parseClientMessage, type ClientMessage, type ImportEvent, type ImportResult, type ServerMessage } from "@tft-master/core";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { Session } from "./session.ts";

export interface ServerOptions {
  session: Session;
  /** Built web UI (packages/web/dist). */
  staticDir: string;
  /** 0 picks a free port. */
  port?: number;
  token?: string;
  /** Answers /art/ paths (artCache); absent: those are not found. */
  art?: ((pathname: string) => Promise<Buffer | null>) | null;
  /** Imports a guide from what a page on this machine sends (S36), telling how it gets on; throws with what to tell the user. */
  onImport?: (body: unknown, tell: (event: ImportEvent) => void, signal: AbortSignal) => Promise<ImportResult>;
  /** Messages other than manual entry (questions, settings). `local`: from this machine; `reply` answers that page only. */
  onClient?: (message: Exclude<ClientMessage, { type: "manual" }>, ctx: ClientContext) => void;
}

export interface ClientContext {
  local: boolean;
  reply: (message: ServerMessage) => void;
}

export interface RunningServer {
  /** Page URL for this machine, token included. */
  localUrl: string;
  port: number;
  /**
   * Opens the page to phones on the same network (S28): listens on all interfaces at `port`, or on
   * any free port if that one is taken or 0, and lets in `token` as well as this machine's.
   */
  openLan(o: { port: number; token: string }): Promise<{ port: number; urls: string[] }>;
  /** Stops listening on the network and drops the phones connected through it. */
  closeLan(): Promise<void>;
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

// Virtual machines, containers, VPNs and proxies: a phone on the Wi-Fi cannot reach these.
const VIRTUAL = /virtual|vethernet|vmware|vmnet|vbox|hyper-v|wsl|docker|bridge|tailscale|zerotier|wireguard|utun|\btun|\btap|vpn|clash|meta\b|wintun|loopback/i;

/**
 * IPv4 addresses a phone on the same network may reach this machine at, the
 * likeliest first. Only private ranges: that leaves out the 198.18.x.x adapters
 * of proxy software (issue 19), self-assigned 169.254.x.x and 100.64.x.x VPNs.
 */
export function lanAddresses(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const rank = (name: string, address: string) =>
    (VIRTUAL.test(name) ? 10 : 0) + (address.startsWith("192.168.") ? 0 : address.startsWith("10.") ? 1 : 2);
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
    .filter((a) => a.family === "IPv4" && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))
    .sort((a, b) => rank(a.name, a.address) - rank(b.name, b.address))
    .map((a) => a.address);
}

/** Pictures come as base64 in JSON. */
const MAX_IMPORT = 96 * 1024 * 1024;

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > limit) throw new Error("图片太大了");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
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

async function serveArt(art: ServerOptions["art"], pathname: string, res: ServerResponse): Promise<void> {
  const body = art ? await art(pathname) : null;
  if (!body) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "image/png",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "max-age=86400",
  });
  res.end(body);
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const token = opts.token ?? randomBytes(16).toString("hex");
  const root = normalize(opts.staticDir);
  const art = opts.art;
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const { pathname } = new URL(req.url ?? "/", "http://x");
    if (pathname === "/import") void serveImport(req, res);
    else if (pathname.startsWith("/art/") && req.method === "GET") void serveArt(art, pathname, res);
    else void serveStatic(root, req, res);
  };
  // Only this machine's window imports: a phone on the network has no business writing here.
  const serveImport = async (req: IncomingMessage, res: ServerResponse) => {
    // One JSON object to a line, sent as they come; the status is that of the first.
    const line = (status: number, event: ImportEvent) => {
      if (res.destroyed) return;
      if (!res.headersSent) res.writeHead(status, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
      res.write(`${JSON.stringify(event)}\n`);
    };
    const answer = (status: number, event: ImportEvent) => {
      line(status, event);
      res.end();
    };
    const given = new URL(req.url ?? "/", "http://x").searchParams.get("t");
    if (req.method !== "POST" || !opts.onImport) return answer(404, { error: "没有这个功能" });
    if (!isLoopback(req.socket.remoteAddress) || !sameToken(given, token)) return answer(403, { error: "只能在电脑上导入" });
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    try {
      const body: unknown = JSON.parse(await readBody(req, MAX_IMPORT));
      answer(200, { done: await opts.onImport(body, (event) => line(200, event), gone.signal) });
    } catch (error) {
      answer(400, { error: error instanceof Error ? error.message : String(error) });
    }
  };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let lan: { http: Server; token: string; sockets: Set<WebSocket> } | null = null;

  const upgrade = (through: "local" | "lan") => (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "http://x");
    const given = url.searchParams.get("t");
    if (url.pathname !== "/ws" || !(sameToken(given, token) || (lan && sameToken(given, lan.token)))) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const local = isLoopback(req.socket.remoteAddress);
    const via = through === "lan" ? lan : null;
    wss.handleUpgrade(req, socket, head, (ws) => {
      via?.sockets.add(ws);
      const unsubscribe = opts.session.subscribe((m) => ws.send(JSON.stringify(m)), { local });
      ws.on("message", (data) => {
        const message = parseClientMessage(data.toString());
        if (!message) return;
        if (message.type === "manual") opts.session.manual(message.action);
        else opts.onClient?.(message, { local, reply: (m) => ws.send(JSON.stringify(m)) });
      });
      ws.on("close", () => {
        unsubscribe();
        via?.sockets.delete(ws);
      });
    });
  };

  const http = createServer(handle);
  http.on("upgrade", upgrade("local"));
  await listen(http, opts.port ?? 0, "127.0.0.1");
  const port = (http.address() as AddressInfo).port;

  const closeLan = async () => {
    if (!lan) return;
    const { http: server, sockets } = lan;
    lan = null;
    for (const ws of sockets) ws.terminate();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return {
    localUrl: `http://127.0.0.1:${port}/?t=${token}`,
    port,
    async openLan(o) {
      await closeLan();
      const server = createServer(handle);
      server.on("upgrade", upgrade("lan"));
      try {
        await listen(server, o.port, "0.0.0.0");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || o.port === 0) throw error;
        await listen(server, 0, "0.0.0.0");
      }
      lan = { http: server, token: o.token, sockets: new Set() };
      const got = (server.address() as AddressInfo).port;
      return { port: got, urls: lanAddresses().map((host) => `http://${host}:${got}/?t=${o.token}`) };
    },
    closeLan,
    close: async () => {
      await closeLan();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => reject(error);
    server.once("error", fail);
    server.listen(port, host, () => {
      server.off("error", fail);
      resolve();
    });
  });
}
