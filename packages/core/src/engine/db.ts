// The slice of the game database the engine reads. Structurally compatible with
// @tft-master/data's GameDatabase, so core does not depend on that package.

export interface EngineUnit {
  id: string;
  name: string;
  cost: number;
  traitIds: string[];
  /** chessRole, e.g. 物理射手, 魔法坦克. */
  role: string;
}

export interface EngineTrait {
  id: string;
  name: string;
  levels: { count: number }[];
}

export interface EngineItem {
  id: string;
  name: string;
  /** Two component ids for a completed item; empty for components and specials. */
  recipe: string[];
}

export interface EngineAugment {
  id: string;
  name: string;
  description: string;
}

export interface EngineDb {
  units: EngineUnit[];
  traits: EngineTrait[];
  items: EngineItem[];
  /** For telling what kind an augment the player took is; absent in older callers. */
  augments?: EngineAugment[];
}
