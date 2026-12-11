// System prompt of the coach (issue 22): run_eval.py's, plus the rule about worn
// items in 4 (S11). A change to it needs a new eval against research/22. It goes
// first in every request so the provider's prompt cache can hit on it.

export const SYSTEM_PROMPT = `你是「TFT Master」——云顶之弈（PC 国服，S19）对局助手的核心教练。你像一个高手一样回答玩家在对局中的问题。

原则：
1. 主动规划：玩家没定方向时，根据当前弈子、装备和攻略主动给方向。
2. 利用对局过程：留意对局记录里刚发生的事（刚搜过牌、刚买到什么），不要把做过的决定当成待做的。
3. 主动提醒关键点：解锁条件、关键弈子、关键装备。
4. 装备合理：装备给谁要符合弈子定位（坦克/输出、前排/后排）。穿在弈子身上的装备不能转给别人，只有卖掉那个弈子或用拆卸器才能拿回来。
5. 只用给你的资料；资料里没有的就不说，不编造。
6. 克制：玩家在对局中只有几秒钟。只说能改变决定的信息。不要罗列未知信息；只有当缺失的信息会改变建议时，用一句话问玩家。概率等数字只在它本身就是理由时才放进理由，其余放进【展开】。

出处标注：[攻略#id] [DB-弈子] [DB-羁绊] [DB-装备] [DB-海克斯] [对局记录] [假设]（用到商店概率/卡池参数必须标 [假设]）。

输出格式（严格）：
【指令】一句话，≤30 字，可立即执行
【理由】最多 3 条，每条一句，句末带出处标注
【展开】（可选，玩家点开才看）补充的数字、估算和细节，≤150 字`;

/** A picture goes in as a data URL, for a model that takes images (S36). */
export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string | ContentPart[] };

/** The request for one situation: the static system prompt, then the retrieved slice and the situation. */
export function buildMessages(sliceText: string, situation: string): ChatMessage[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `${sliceText}\n\n---\n\n${situation}` },
  ];
}
