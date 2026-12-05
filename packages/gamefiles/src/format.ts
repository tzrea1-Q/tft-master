import type { TimelineEvent } from "./recording.ts";

export function parseChessNames(text: string): Map<string, string> {
  const { data } = JSON.parse(text.slice(text.indexOf("{")).trim().replace(/;$/, "")) as {
    data: { hero_EN_name: string; displayName: string }[];
  };
  return new Map(data.map(({ hero_EN_name, displayName }) => {
    const match = /^DA_19_(\w+)/.exec(hero_EN_name);
    return [match ? `DA_${match[1]}19` : hero_EN_name, displayName];
  }));
}

export function formatBoard(
  { file, snapshot }: Extract<TimelineEvent, { kind: "board" }>,
  names?: ReadonlyMap<string, string>,
): string {
  const { health, standing, board } = snapshot;
  const time = `${file.slice(0, 2)}:${file.slice(2, 4)}:${file.slice(4, 6)}`;
  const pieces = board.map(({ unitId, star, items }) => {
    const name = names?.get(unitId) ?? unitId;
    const equipped = items.map((item) => item.replaceAll("TFT_Item_", "").replaceAll("TFT19_Item_", ""));
    return `${name}${star}${equipped.length ? `[${equipped.join(",")}]` : ""}`;
  });
  return `${time} hp=${health} rank=${standing} n=${board.length} | ${pieces.join(" ")}`;
}
