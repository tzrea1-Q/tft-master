import type { EngineSeason } from "./season.ts";

export const testSeason: EngineSeason = {
  shopOdds: { byLevel: { 4: [50, 30, 20, 0, 0], 7: [20, 30, 30, 20, 0] } },
  poolCopies: { byCost: { 1: { copies: 30 }, 2: { copies: 25 }, 3: { copies: 18 }, 4: { copies: 10 } } },
  xpToNextLevel: { byLevel: {} },
  economy: { rerollCost: 2, shopSlots: 5, xpPerPurchase: { gold: 4, xp: 4 }, interest: { perGold: 10, max: 5 } },
  unlocks: { units: [{ unit: "DA_Bolt19", level: null, condition: "上场 2 个{DA_Brute19}弈子" }] },
  strategy: {
    shop: {
      rules: [
        { all: ["enough"], buy: false, word: "已够" },
        { all: ["completesStar", "fielded"], buy: true, strong: true, word: "升星" },
        { all: ["target", "settled"], buy: true, strong: true, word: "目标" },
        { all: ["target"], buy: true, word: "目标" },
        { all: ["activatesTrait"], stages: [1, 2], buy: true, word: "开羁绊" },
        { all: ["shortOfUnits"], buy: true, saveInterest: true, word: "补人口" },
      ],
      otherwise: "不需要", tooExpensive: "钱不够", costsInterest: "保利息", keepsGold: "要解锁",
    },
    stapleShare: 0.01, lowHealth: 30,
    levels: [{ round: "2-1", level: 4 }, { round: "4-1", level: 7 }],
    tempos: {
      reroll5: { name: "", rollAt: 5, slow: true, levels: [{ round: "2-1", level: 5 }] },
      reroll6: { name: "", rollAt: 6, slow: true, levels: [] },
      reroll7: { name: "", rollAt: 7, slow: true, levels: [] },
      fast8: { name: "", rollAt: 7, levels: [{ round: "3-2", level: 7 }] },
      fast9: { name: "", rollAt: 9, levels: [] },
    },
  },
};
