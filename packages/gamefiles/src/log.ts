// TFT.log: timestamps are UTC; the first line records the local wall-clock time
// the log was opened, which gives the UTC offset of the machine (research/13).
// Purchase and star-up lines are voice-over debug output: useful hints, not a
// complete record (no sells, no gold).

export type Phase = "planning" | "combat" | "draft";

export type LogEvent =
  /** `phase` just ended (the log's `PlanningDeparture` is the start of combat, issue 19). */
  | { kind: "phaseEnd"; at: number; phase: Phase }
  /** `actorId` distinguishes two copies bought back to back. */
  | { kind: "purchase"; at: number; unitId: string; actorId: string }
  | { kind: "starUp"; at: number; unitId: string; star: number; actorId: string }
  /** The client posted the end-of-game stats. May appear more than once per game. */
  | { kind: "gameEnd"; at: number };

const LINE = /^\[(\d{4})\.(\d{2})\.(\d{2})-(\d{2})\.(\d{2})\.(\d{2}):(\d{3})\]\[\s*\d+\](.*)$/;
const PHASE = /Phase\[ETFTPhaseType::(PlanningDeparture|CombatDeparture|DraftDeparture)\]/;
// The actor class varies with skins, e.g. `TFTCharacter_2147457464` or `BP_Yorick_Skin21_C_2147310162`.
const ACTOR = /Actor\[\w*?(\d+) \{([A-Za-z0-9_]+)\}\]/;
const STAR_UP = /Audio\.Event\.VO\.Unit\.StarUp\.(\d)Star/;
const HEADER = /^\uFEFF?Log file open, (\d{2})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})/;

const PHASES: Record<string, Phase> = {
  PlanningDeparture: "planning",
  CombatDeparture: "combat",
  DraftDeparture: "draft",
};

/** UTC epoch ms of a log line's timestamp, or null if the line has none. */
export function lineTime(line: string): number | null {
  const m = LINE.exec(line);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, ms] = m;
  return Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +s!, +ms!);
}

export function parseLogLine(line: string): LogEvent | null {
  const m = LINE.exec(line);
  if (!m) return null;
  const at = lineTime(line)!;
  const body = m[8]!;

  const phase = PHASE.exec(body);
  if (phase) return { kind: "phaseEnd", at, phase: PHASES[phase[1]!]! };

  if (body.includes("Successfully posted EOG stats block")) return { kind: "gameEnd", at };

  if (body.includes("Audio.Event.VO.Unit.")) {
    const actor = ACTOR.exec(body);
    if (!actor) return null;
    const [, actorId, unitId] = actor;
    if (body.includes("Audio.Event.VO.Unit.Purchase")) {
      return { kind: "purchase", at, unitId: unitId!, actorId: actorId! };
    }
    const star = STAR_UP.exec(body);
    if (star) return { kind: "starUp", at, unitId: unitId!, star: +star[1]!, actorId: actorId! };
  }
  return null;
}

export function parseLog(text: string): LogEvent[] {
  const events: LogEvent[] = [];
  for (const line of text.split(/\r?\n/)) {
    const e = parseLogLine(line);
    if (e) events.push(e);
  }
  return events;
}

/**
 * The machine's UTC offset in minutes (local = UTC + offset), derived from the
 * header's local open time and the first timestamped line. Null if either is missing.
 */
export function utcOffsetMinutes(text: string): number | null {
  const lines = text.split(/\r?\n/, 2000);
  const opened = logOpenedLocal(lines[0] ?? "");
  if (!opened) return null;
  const { year, month, day, hour, minute, second } = opened;
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  for (const line of lines) {
    const t = lineTime(line);
    if (t !== null) {
      // The first timestamped line follows the header within seconds; round to 15 minutes.
      return Math.round((localAsUtc - t) / 60_000 / 15) * 15;
    }
  }
  return null;
}

/** Local wall-clock date and time when the log opened (month 1–12). */
export function logOpenedLocal(text: string) {
  const h = HEADER.exec(text.slice(0, 200));
  if (!h) return null;
  const [, month, day, year, hour, minute, second] = h;
  return { year: 2000 + +year!, month: +month!, day: +day!, hour: +hour!, minute: +minute!, second: +second! };
}

/** PUUIDs the client sent in its own API queries (`...?puuid=<id>`): only the local player's. */
export function selfPuuidHints(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/[?&]puuid=([0-9A-Za-z_-]{20,})/g)) {
    counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1);
  }
  return counts;
}
