// Importing guides from pictures, articles and videos (S36–S38): what the
// server makes of a source, for the user to check before it goes in a library.

/** One lineup found in a source. */
export interface ImportDraft {
  /** The guide as a library file has it (docs/own-guides.md), already checked against the season's names. */
  guide: Record<string, unknown> & { id: string; name: string };
  /** What to look at before saving: read by the model only, or at odds with the team code. */
  doubts: ImportDoubt[];
}

export interface ImportDoubt {
  /** Which unit it is about, by the guide's name for it; absent when it is about the whole. */
  unit?: string;
  text: string;
}

export interface ImportResult {
  drafts: ImportDraft[];
  /** What was read but is not in the drafts, such as names the season does not have. */
  problems: string[];
  seconds: number;
  /** What the model cost, at peak price; null when it did not say. */
  yuan: number | null;
}
