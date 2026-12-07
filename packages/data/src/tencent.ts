import type { DataVersion, GameDatabase, Trait } from "./model.ts";

export class DataFormatError extends Error {
  override name = "DataFormatError";
}

type Row = Record<string, unknown>;

export function object(value: unknown, field: string): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DataFormatError(`${field}: expected an object`);
  }
  return value as Row;
}

function string(value: unknown, field: string): string {
  if (typeof value !== "string") throw new DataFormatError(`${field}: expected a string`);
  return value;
}

function number(value: unknown, field: string): number {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) {
    throw new DataFormatError(`${field}: expected a finite number`);
  }
  return parsed;
}

function str(row: Row, field: string): string {
  return string(row[field], field);
}

function ids(value: string): string[] {
  return value.split(",").map((id) => id.trim()).filter(Boolean);
}

export function normalizeUnitId(id: string): string {
  return id.replace(/^DA_19_(\w+)$/, (_match, name: string) => `DA_${name}19`);
}

interface TencentFile {
  header: DataVersion & { modeId: string };
  data: Row[] | Row;
}

export function parseTencentJs(text: string): TencentFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(text.indexOf("{")).trim().replace(/;$/, ""));
  } catch (cause) {
    throw new DataFormatError("Invalid Tencent JSON", { cause });
  }
  const row = object(raw, "Tencent file");
  const header = {
    version: str(row, "version"),
    season: str(row, "season"),
    modeId: str(row, "modeId"),
    time: str(row, "time"),
  };
  if (!/^\d+(?:\.\d+)+$/.test(header.version) || !/^\d{4}\.S\d+$/i.test(header.season)
    || !header.modeId.trim() || !header.time.trim()) {
    throw new DataFormatError("Invalid Tencent header");
  }
  const data = Array.isArray(row.data)
    ? row.data.map((entry: unknown) => object(entry, "data entry"))
    : object(row.data, "data");
  return { header, data };
}

export const tencentFiles = ["chess", "race", "job", "equip", "hex"] as const;
type RawDatabase = Record<(typeof tencentFiles)[number], TencentFile>;

function rows(file: TencentFile, name: string): Row[] {
  if (!Array.isArray(file.data)) throw new DataFormatError(`${name}: expected an array`);
  return file.data;
}

function traitsFrom(file: TencentFile, kind: Trait["kind"]): Trait[] {
  return rows(file, kind).map((row) => ({
    id: str(row, "characterid"),
    tencentId: str(row, "traitId"),
    name: str(row, "name"),
    kind,
    description: str(row, "introduce"),
    levels: Object.entries(object(row.level, "level")).map(([count, text]) => ({
      count: number(count, "level count"),
      text: string(text, "level text"),
    })).sort((a, b) => a.count - b.count),
  }));
}

export function normalize(raw: RawDatabase): GameDatabase {
  const { version, season, time } = raw.chess.header;
  for (const name of tencentFiles) {
    const header = raw[name].header;
    if (header.version !== version || header.season !== season) {
      throw new DataFormatError(`Mismatched header in ${name}: ${header.season}/${header.version}, expected ${season}/${version}`);
    }
  }
  const traits = [...traitsFrom(raw.race, "origin"), ...traitsFrom(raw.job, "class")];
  const traitIds = new Set(traits.map((trait) => trait.id));
  const units = rows(raw.chess, "chess").map((row) => {
    const cost = number(row.price, "price");
    const unitTraits = [...ids(str(row, "raceIds")), ...ids(str(row, "jobIds"))];
    for (const id of unitTraits) {
      if (!traitIds.has(id)) throw new DataFormatError(`Unknown trait id: ${id}`);
    }
    return {
      id: normalizeUnitId(str(row, "hero_EN_name")),
      chessId: str(row, "chessId"),
      name: str(row, "displayName"),
      image: typeof row.name === "string" ? row.name : "",
      cost,
      inShop: Number.isInteger(cost) && cost >= 1 && cost <= 5,
      traitIds: unitTraits,
      role: str(row, "chessRole"),
      stats: {
        life: number(row.life, "life"),
        armor: number(row.armor, "armor"),
        spellBlock: number(row.spellBlock, "spellBlock"),
        attack: number(row.attack, "attack"),
        attackSpeed: number(row.attackSpeed, "attackSpeed"),
        attackRange: number(row.attackRange, "attackRange"),
        magic: number(row.magic, "magic"),
        startMagic: number(row.startMagic, "startMagic"),
      },
      skill: { name: str(row, "skillName"), description: str(row, "skillIntroduce") },
    };
  });
  const items = rows(raw.equip, "equip").map((row) => ({
    id: str(row, "englishName"),
    tencentId: str(row, "equipId"),
    name: str(row, "name"),
    image: typeof row.imagePath === "string" ? (row.imagePath.split("/").at(-1) ?? "") : "",
    type: str(row, "type"),
    description: str(row, "effect"),
    recipe: ids(str(row, "formula")),
  }));
  const itemIds = new Set(items.map((item) => item.id));
  for (const { id, recipe } of items) {
    if (recipe.length && (recipe.length !== 2 || recipe.some((part) => !itemIds.has(part)))) {
      throw new DataFormatError(`Invalid recipe for ${id}`);
    }
  }
  const augments = Object.values(object(raw.hex.data, "hex")).map((entry) => {
    const row = object(entry, "hex entry");
    return {
      id: str(row, "augments"),
      name: str(row, "name"),
      tier: number(row.type, "type"),
      description: str(row, "description"),
    };
  });
  return { version: { version, season, time }, units, traits, items, augments };
}

/**
 * JSON.parse that tolerates raw control characters inside string literals, as
 * found in the official lineup JSON. Structural whitespace is left alone.
 */
export function parseLenientJson(text: string): unknown {
  // eslint-disable-next-line no-control-regex
  const control = /[\x00-\x1f]/g;
  return JSON.parse(
    text.replace(/"(?:\\[\s\S]|[^"\\])*"/g, (quoted) =>
      quoted.replace(control, (c) => JSON.stringify(c).slice(1, -1)),
    ),
  );
}
