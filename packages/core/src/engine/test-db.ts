// Synthetic database for engine tests (made-up units; shapes match @tft-master/data).
import type { EngineDb } from "./db.ts";

export const testDb: EngineDb = {
  units: [
    { id: "DA_Ace19", name: "艾斯", cost: 4, traitIds: ["DA_Rock19", "DA_Shooter19"], role: "物理射手" },
    { id: "DA_Bolt19", name: "博尔特", cost: 4, traitIds: ["DA_Ocean19", "DA_Brute19"], role: "魔法坦克" },
    { id: "DA_Cora19", name: "柯拉", cost: 3, traitIds: ["DA_Rock19", "DA_Shooter19"], role: "物理射手" },
    { id: "DA_Dax19", name: "达克斯", cost: 1, traitIds: ["DA_Brute19"], role: "物理坦克" },
    { id: "DA_Eve19", name: "伊芙", cost: 2, traitIds: ["DA_Ocean19", "DA_Mage19"], role: "魔法术师" },
    { id: "DA_Fen19", name: "芬", cost: 5, traitIds: ["DA_Rock19"], role: "物理战士" },
  ],
  traits: [
    { id: "DA_Rock19", name: "摇滚", levels: [{ count: 3 }, { count: 5 }] },
    { id: "DA_Shooter19", name: "射手", levels: [{ count: 2 }, { count: 4 }] },
    { id: "DA_Ocean19", name: "海洋", levels: [{ count: 3 }, { count: 5 }] },
    { id: "DA_Brute19", name: "主宰", levels: [{ count: 2 }, { count: 4 }] },
    { id: "DA_Mage19", name: "法师", levels: [{ count: 2 }] },
  ],
  items: [
    { id: "DA_Component_BFSword", name: "暴风大剑", recipe: [] },
    { id: "DA_Component_NeedlesslyLargeRod", name: "无用大棒", recipe: [] },
    { id: "DA_Component_ChainVest", name: "锁子甲", recipe: [] },
    { id: "DA_Component_NegatronCloak", name: "负极斗篷", recipe: [] },
    { id: "DA_Component_GiantsBelt", name: "巨人腰带", recipe: [] },
    { id: "DA_Component_SparringGloves", name: "拳套", recipe: [] },
    { id: "DA_Edge", name: "无尽", recipe: ["DA_Component_BFSword", "DA_Component_SparringGloves"] },
    { id: "DA_Cap", name: "帽子", recipe: ["DA_Component_NeedlesslyLargeRod", "DA_Component_NeedlesslyLargeRod"] },
    { id: "DA_Claw", name: "龙爪", recipe: ["DA_Component_NegatronCloak", "DA_Component_NegatronCloak"] },
    { id: "DA_Plate", name: "石像鬼", recipe: ["DA_Component_ChainVest", "DA_Component_NegatronCloak"] },
    { id: "DA_Gunblade", name: "枪刃", recipe: ["DA_Component_BFSword", "DA_Component_NeedlesslyLargeRod"] },
    { id: "DA_Jewel", name: "珠光", recipe: ["DA_Component_NeedlesslyLargeRod", "DA_Component_SparringGloves"] },
  ],
};
