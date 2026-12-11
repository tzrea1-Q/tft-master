/* global document, location, createImageBitmap, OffscreenCanvas */
// Runs in the article's page, as its preload script (S37): isolated from the
// page's own scripts, it sees the page as the user would, and takes out of it
// what the article says with article2md. Answers article-window.ts only.

import { extractFromPage } from "article2md/page";
import { ipcRenderer } from "electron";

const MAX_PIXELS = 40_000_000;
/** Smaller ones are avatars and dividers; a lineup may be drawn as a strip. */
const MIN_LONG = 400;
const MIN_SHORT = 120;
/** Enough to tell what a picture is about. */
const SMALL_SIDE = 700;

const calls = {
  extract: () => ({ ...extractFromPage(document, location.href), complete: document.readyState === "complete" }),

  /** Any picture the browser can show: as the PNG the app reads, and a small one. Null when it is none, or too small for a guide. */
  async picture(bytes) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(new Blob([bytes]));
    } catch {
      return null;
    }
    const { width, height } = bitmap;
    if (Math.max(width, height) < MIN_LONG || Math.min(width, height) < MIN_SHORT || width * height > MAX_PIXELS) return null;
    const png = await drawn(bitmap, 1, "image/png");
    const small = await drawn(bitmap, Math.min(1, SMALL_SIDE / Math.max(width, height)), "image/jpeg");
    bitmap.close();
    return { png, small };
  },
};

async function drawn(bitmap, scale, type) {
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.8 })).arrayBuffer());
}

ipcRenderer.on("article", async (_event, id, name, ...args) => {
  try {
    ipcRenderer.send("article", id, { value: await calls[name](...args) });
  } catch (error) {
    ipcRenderer.send("article", id, { error: String(error) });
  }
});
