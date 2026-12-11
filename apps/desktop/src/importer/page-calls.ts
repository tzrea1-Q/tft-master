// Asking the preload script of a hidden window for something, and hearing back.

import type { BrowserWindow } from "electron";

interface Answer {
  value?: unknown;
  error?: string;
}

/**
 * Calls by name into the page, over the channel its preload script listens on.
 * Resolves to null when the page does not answer in time; throws what `closed`
 * gives once the window is gone, and the page's own error.
 */
export function pageCalls(win: BrowserWindow, channel: string, closed: () => Error) {
  const waiting = new Map<number, (answer: Answer) => void>();
  let nextId = 1;
  win.on("closed", () => {
    for (const answer of waiting.values()) answer({});
  });
  win.webContents.ipc.on(channel, (_event, id: number, answer: Answer) => waiting.get(id)?.(answer));
  return async <T>(name: string, args: unknown[], ms: number): Promise<T | null> => {
    if (win.isDestroyed()) throw closed();
    const id = nextId++;
    const answer = await new Promise<Answer>((resolve) => {
      const timer = setTimeout(() => resolve({}), ms);
      waiting.set(id, (a) => {
        clearTimeout(timer);
        resolve(a);
      });
      win.webContents.send(channel, id, name, ...args);
    });
    waiting.delete(id);
    if (win.isDestroyed()) throw closed();
    if (answer.error) throw new Error(answer.error);
    return (answer.value as T | undefined) ?? null;
  };
}
