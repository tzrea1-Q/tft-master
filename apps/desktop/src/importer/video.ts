// What a video is to the importer (S38), whoever opens it: in the app windows of
// its own (video-window.ts), in tests nothing at all.

import type { Line, VideoFacts } from "./bilibili.ts";

/** Opens a video; throws with what to tell the user. */
export type OpenVideo = (url: string, opts: { signal?: AbortSignal; say: (text: string) => void }) => Promise<Video>;

export interface Video extends VideoFacts {
  /** Where it was opened, after any redirects. */
  url: string;
  /** Which part of a video with several. */
  page: number;
  /** Its subtitles; null when there are none, or none without signing in. */
  subtitles: Line[] | null;
  signedIn: boolean;
  /** How high the picture is, in lines; 0 when there is none to look at. */
  height: number;
  /** The sound in pieces short enough for speech recognition: 16 kHz mono WAV. */
  sound(): Promise<SoundPiece[]>;
  /** The moments a picture is shown that was not before. */
  stills(): Promise<Still[]>;
  /** One moment's picture, as large as reading it takes. */
  frame(at: number): Promise<Uint8Array>;
  close(): void;
}

export interface SoundPiece {
  /** Seconds. */
  from: number;
  seconds: number;
  wav: Uint8Array;
}

export interface Still {
  /** Seconds. */
  from: number;
  to: number;
  at: number;
  /** A small JPEG, to tell what it is about. */
  small: Uint8Array;
}

/** The user's own account on Bilibili, in this app only. */
export interface BilibiliAccount {
  signedIn(): Promise<boolean>;
  /** Shows the site's own sign-in page; resolves once signed in or the window is closed. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Subtitles come a few words at a time: put together to lines of a sentence or two, each with its time. */
export function transcript(lines: readonly Line[]): string {
  const out: string[] = [];
  let open: { from: number; text: string } | null = null;
  for (const l of lines) {
    if (open && (l.from - open.from > 15 || open.text.length > 60)) {
      out.push(`[${clock(open.from)}] ${open.text}`);
      open = null;
    }
    open = open ? { from: open.from, text: `${open.text}，${l.text}` } : { from: l.from, text: l.text };
  }
  if (open) out.push(`[${clock(open.from)}] ${open.text}`);
  return out.join("\n");
}
