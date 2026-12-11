import { artUrl } from "./art.ts";

/** Each item's icon, a few downloads at a time; those that cannot be had are left out. */
export async function itemIcons(
  items: readonly { id: string; image: string }[], art: (pathname: string) => Promise<Buffer | null>,
): Promise<[string, Uint8Array][]> {
  const icons: [string, Uint8Array][] = [];
  const queue = items.flatMap((i) => {
    const url = artUrl("equip", i.image);
    return url ? [[i.id, url] as const] : [];
  });
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const png = await art(next[1]).catch(() => null);
      if (png) icons.push([next[0], new Uint8Array(png)]);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return icons;
}
