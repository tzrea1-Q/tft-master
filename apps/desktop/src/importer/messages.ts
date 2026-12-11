// Between the main process and the one that reads guides' pictures.

import type { GameDatabase, TeamCodeTable } from "@tft-master/data";
import type { ReadPicture } from "./picture.ts";

export type ToImporter =
  /** What to read by: the season's names, the planner's numbers and the item icons as Tencent serves them (PNG). */
  | { type: "season"; db: GameDatabase; teamCodes: TeamCodeTable | null; icons: [id: string, png: Uint8Array][] }
  | { type: "read"; id: number; png: Uint8Array };

export type FromImporter =
  | { type: "read"; id: number; picture: ReadPicture }
  | { type: "error"; id: number; message: string };

/** The process as the main one sees it: Electron's utility process in the app, a child process without Electron. */
export interface ImportProcess {
  send(message: ToImporter): void;
  onMessage(listener: (message: FromImporter) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}
