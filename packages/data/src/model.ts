export interface DataVersion {
  version: string;
  season: string;
  time: string;
}

export interface Unit {
  id: string;
  chessId: string;
  name: string;
  /** Portrait file name under game.gtimg.cn/images/lol/act/img/tft/champions/; "" if absent. */
  image: string;
  cost: number;
  inShop: boolean;
  traitIds: string[];
  role: string;
  stats: {
    life: number;
    armor: number;
    spellBlock: number;
    attack: number;
    attackSpeed: number;
    attackRange: number;
    magic: number;
    startMagic: number;
  };
  skill: { name: string; description: string };
}

export interface Trait {
  id: string;
  tencentId: string;
  name: string;
  kind: "origin" | "class";
  description: string;
  levels: { count: number; text: string }[];
}

export interface Item {
  id: string;
  tencentId: string;
  name: string;
  /** Icon file name under game.gtimg.cn/images/lol/act/img/tft/equip/; "" if absent. */
  image: string;
  type: string;
  description: string;
  recipe: string[];
}

export interface Augment {
  id: string;
  name: string;
  tier: number;
  description: string;
}

export interface GameDatabase {
  version: DataVersion;
  units: Unit[];
  traits: Trait[];
  items: Item[];
  augments: Augment[];
}

export function unitById(db: GameDatabase, id: string): Unit | undefined {
  return db.units.find((unit) => unit.id === id);
}

export function itemById(db: GameDatabase, id: string): Item | undefined {
  return db.items.find((item) => item.id === id)
    ?? db.items.find((item) => item.id === id.replace(/^TFT(?:\d+)?_Item_/, "DA_"));
}
