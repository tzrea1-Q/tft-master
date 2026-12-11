/* global document, OfflineAudioContext, OffscreenCanvas */
// The preload script of a hidden window that takes a video apart (S38): the
// browser's own decoders turn its sound into pieces for speech recognition and
// its pictures into the moments where a new one is shown. It never loads a site.

import { ipcRenderer } from "electron";

const RATE = 16_000;
/** Seconds a piece of sound is at most: short enough to tell when something is said. It ends where it is quiet. */
const PIECE = 40;
const LOOK_BACK = 15;

/** A board may be shown for a second only; of a long video only so many moments are looked at (some 30 ms each). */
const MIN_STEP = 0.5;
const MAX_LOOKS = 900;
const GRID_W = 48;
const GRID_H = 27;
/** Where subtitles change while the picture stays the same. */
const ROWS_SEEN = 23;
/** Share of the cells that must have changed for it to be another picture: boards differ in their portraits only. */
const CHANGED = 0.06;
/** Shown before, if no more than this differs. */
const SAME = 0.02;
/** More stills than this are not worth looking at; those shown longest are kept. */
const MAX_STILLS = 100;
/** Of what never stands still, a game being played, so many moments at most. */
const MAX_MOVING = 40;
const SMALL_SIDE = 480;
/** Print this machine can read is larger than a 480p video has it. */
const READ_SIDE = 1700;

let video = null;

const calls = {
  async sound(bytes) {
    const context = new OfflineAudioContext(1, 1, RATE);
    const decoded = await context.decodeAudioData(bytes.buffer);
    const samples = mono(decoded);
    const pieces = [];
    for (let from = 0; from < samples.length;) {
      const to = from + PIECE * RATE >= samples.length ? samples.length : quietest(samples, from + (PIECE - LOOK_BACK) * RATE, from + PIECE * RATE);
      pieces.push({ from: from / RATE, seconds: (to - from) / RATE, wav: wav(samples.subarray(from, to)) });
      from = to;
    }
    return pieces;
  },

  async open(bytes) {
    video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    await once(video, "loadeddata");
    return { width: video.videoWidth, height: video.videoHeight, seconds: video.duration };
  },

  /** Each stretch the picture stays the same, with a small one of it; what was shown before is left out. */
  async stills() {
    const canvas = new OffscreenCanvas(GRID_W, GRID_H);
    const g = canvas.getContext("2d", { willReadFrequently: true });
    const all = [];
    const step = Math.max(MIN_STEP, video.duration / MAX_LOOKS);
    for (let at = step / 2; at < video.duration; at += step) {
      await seek(at);
      g.drawImage(video, 0, 0, GRID_W, GRID_H);
      const { data } = g.getImageData(0, 0, GRID_W, GRID_H);
      const last = all.at(-1);
      if (last && changed(last.data, data) < CHANGED) last.to = at;
      else all.push({ from: at, to: at, data });
    }
    const length = (s) => s.to - s.from;
    const once = all.filter((s, i) => !all.some((o, j) => (length(o) > length(s) || (length(o) === length(s) && j < i)) && changed(o.data, s.data) < SAME));
    const still = once.filter((s) => length(s) > 0).sort((a, b) => length(b) - length(a)).slice(0, MAX_STILLS);
    const moving = once.filter((s) => length(s) === 0);
    const room = Math.min(MAX_MOVING, MAX_STILLS - still.length, moving.length);
    const kept = [...still, ...Array.from({ length: room }, (_, i) => moving[Math.floor(((i + 0.5) * moving.length) / room)])].sort((a, b) => a.from - b.from);
    const out = [];
    for (const { from, to } of kept) {
      const at = (from + to) / 2;
      out.push({ from, to, at, small: await picture(at, SMALL_SIDE, "image/jpeg") });
    }
    return out;
  },

  frame: (at) => picture(at, READ_SIDE, "image/png"),
};

function once(target, name) {
  const heard = new AbortController();
  return new Promise((resolve, reject) => {
    target.addEventListener(name, resolve, { signal: heard.signal });
    target.addEventListener("error", () => reject(new Error(target.error?.message ?? "cannot be played")), { signal: heard.signal });
  }).finally(() => heard.abort());
}

async function picture(at, longest, type) {
  await seek(at);
  const k = Math.min(longest / Math.max(video.videoWidth, video.videoHeight), 2);
  const canvas = new OffscreenCanvas(Math.round(video.videoWidth * k), Math.round(video.videoHeight * k));
  const g = canvas.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.8 })).arrayBuffer());
}

async function seek(at) {
  const done = once(video, "seeked");
  video.currentTime = Math.min(at, Math.max(0, video.duration - 0.05));
  await done;
}

function changed(a, b) {
  const cells = GRID_W * ROWS_SEEN;
  let n = 0;
  for (let i = 0; i < cells * 4; i += 4) {
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
  }
  return n / cells;
}

function mono(decoded) {
  const out = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const data = decoded.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += data[i] / decoded.numberOfChannels;
  }
  return out;
}

/** Where to cut: the middle of the quietest fifth of a second. */
function quietest(samples, from, to) {
  const span = RATE / 5;
  let best = to;
  let least = Infinity;
  for (let i = from; i + span <= to; i += span / 4) {
    let sum = 0;
    for (let j = i; j < i + span; j += 4) sum += samples[j] * samples[j];
    if (sum < least) {
      least = sum;
      best = i + span / 2;
    }
  }
  return best;
}

function wav(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return bytes;
}

ipcRenderer.on("media", async (_event, id, name, ...args) => {
  try {
    ipcRenderer.send("media", id, { value: await calls[name](...args) });
  } catch (error) {
    ipcRenderer.send("media", id, { error: String(error) });
  }
});
