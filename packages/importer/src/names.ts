// The season's names, as guides write them. Whatever a machine reads or a model
// writes must end up as one of them, or be left out: a picture's reading or a
// model's memory also comes up with names that do not exist (research/29).

import type { GameDatabase } from "@tft-master/data";

export type NameKind = "unit" | "item" | "trait" | "augment";

/** What players call things. Ones the season does not have simply never match. */
const NICKNAMES: Readonly<Record<"unit" | "item", Readonly<Record<string, string>>>> = {
  unit: {
    男枪: "格雷福斯", 女枪: "厄运小姐", 蒙多: "蒙多医生", 猴子: "孙悟空", 吸血鬼: "弗拉基米尔", 卡牌: "崔斯特", 小炮: "崔丝塔娜",
    琴女: "娑娜", 天使: "凯尔", 铁男: "莫德凯撒", 死歌: "卡尔萨斯", 瞎子: "李青", 盲僧: "李青", 豹女: "奈德丽", vn: "薇恩", ez: "伊泽瑞尔",
    狗头: "内瑟斯", 鳄鱼: "雷克顿", 猫咪: "悠米", 炸弹人: "吉格斯", 乌鸦: "斯维因", 酒桶: "古拉加斯", 牛头: "阿利斯塔", 龙女: "希瓦娜",
    风女: "迦娜", 蚂蚱: "玛尔扎哈", 宝石: "塔里克", 日女: "蕾欧娜", 寡妇: "伊芙琳", 岩雀: "塔莉垭", 塔莉娅: "塔莉垭", 蜘蛛: "伊莉丝",
    佛爷: "佛耶戈", 破败王: "佛耶戈", 努努: "努努和威朗普", 烈娜塔: "烈娜塔·戈拉斯克", 男爵: "纳什男爵", 熊: "提伯斯",
  },
  item: {
    羊刀: "鬼索的狂暴之刃", 科技枪: "海克斯科技枪刃", 石板甲: "石像鬼石板甲", 石像鬼: "石像鬼石板甲", 血手: "斯特拉克的挑战护手",
    饮血: "饮血剑", 轻语: "最后的轻语", 无尽: "无尽之刃", 海妖: "海妖之怒", 巨杀: "巨人杀手", 正义: "正义之手", 反甲: "棘刺背心",
    龙牙: "巨龙之爪", 龙爪: "巨龙之爪", 狂徒: "狂徒铠甲", 振奋: "振奋盔甲", 日炎: "日炎斗篷", 蓝buff: "蓝霸符", 蓝: "蓝霸符", 红buff: "红霸符",
    鬼书: "莫雷洛秘典", 帽子: "灭世者的死亡之帽", 大帽: "灭世者的死亡之帽", 大天使: "大天使之杖", 法爆: "珠光护手", 青龙刀: "朔极之矛",
    适应头: "适应性头盔", 薄暮: "薄暮法袍", 坚定: "坚定之心", 纳什: "纳什之牙", 链枷: "强袭者的链枷", 强袭者: "强袭者的链枷", 夜刃: "夜之锋刃",
    死刃: "死亡之刃", 泰坦: "泰坦的坚决", 离子: "离子火花", 圣盾使: "圣盾使的誓约", 虚空杖: "虚空之杖", 电刀: "斯塔缇克电刃",
    反曲弓: "反曲之弓", 弓: "反曲之弓", 大剑: "暴风之剑", 大棒: "无用大棒", 眼泪: "女神之泪", 水滴: "女神之泪", 腰带: "巨人腰带", 链甲: "锁子甲", 斗篷: "负极斗篷",
  },
};

export interface Names {
  /** The id a name stands for: as the game writes it, a nickname, one wrong character away from only one name, or the beginning of only one unit's. */
  resolve(kind: NameKind, name: string): string | null;
  /** Which of these units a badly read name is: the one it shares most with, if only one does. */
  closest(text: string, unitIds: readonly string[]): string | null;
  nameOf(id: string): string;
  /** Names of the kind that the text has, longest first. */
  within(kind: NameKind, text: string): string[];
  all(kind: NameKind): string[];
  /** What a trait puts on the board (instruments, idols): drawn like a unit, but none to buy or place. */
  isToken(name: string): boolean;
}

const plain = (s: string) => s.replace(/[\s·・「」『』【】[\]"'“”]/g, "").toLowerCase();

export function namesOf(db: GameDatabase): Names {
  const tables: Record<NameKind, { id: string; name: string }[]> = {
    // Summoned units share names with those in the shop: those come first.
    unit: db.units.filter((u) => u.cost > 0).sort((a, b) => Number(b.inShop) - Number(a.inShop)),
    item: db.items,
    trait: db.traits,
    augment: db.augments,
  };
  const tokens = new Set(["乐器", ...db.units.filter((u) => u.cost === 0).map((u) => u.name)].map(plain));
  const ids = new Map<NameKind, Map<string, string>>();
  for (const kind of Object.keys(tables) as NameKind[]) {
    const map = new Map<string, string>();
    for (const e of tables[kind]) if (e.name && !map.has(plain(e.name))) map.set(plain(e.name), e.id);
    ids.set(kind, map);
  }
  const names = new Map(Object.values(tables).flatMap((t) => t.map((e) => [e.id, e.name] as const)));
  return {
    resolve(kind, name) {
      const map = ids.get(kind)!;
      // Guides tell a unit's versions apart in brackets; both go by the one name.
      const key = plain(kind === "unit" ? name.replace(/(?<=.)[(（][^()（）]*[)）]?$/, "") : name);
      if (!key) return null;
      const nick = kind === "unit" || kind === "item" ? Object.entries(NICKNAMES[kind]).find(([k]) => plain(k) === key)?.[1] : undefined;
      const found = map.get(key) ?? (nick ? map.get(plain(nick)) : undefined);
      if (found) return found;
      const begun = kind === "unit" && key.length > 1 ? [...map].filter(([k]) => k.startsWith(key)) : [];
      if (begun.length === 1) return begun[0]![1];
      if (key.length < 3) return null;
      const near = [...map].filter(([k]) => Math.abs(k.length - key.length) <= 1 && apart(k, key) === 1);
      return near.length === 1 ? near[0]![1] : null;
    },
    closest(text, unitIds) {
      const key = plain(text);
      const near = unitIds.flatMap((id) => {
        const name = plain(names.get(id) ?? "");
        const off = apart(name, key);
        return off < Math.max(name.length, key.length) && Math.abs(name.length - key.length) < 2 ? [{ id, off }] : [];
      }).sort((a, b) => a.off - b.off);
      return near[0] && near[0].off !== near[1]?.off ? near[0].id : null;
    },
    nameOf: (id) => names.get(id) ?? id,
    within(kind, text) {
      const t = plain(text);
      return [...new Set(tables[kind].map((e) => e.name))].filter((n) => n.length > 1 && t.includes(plain(n))).sort((a, b) => b.length - a.length);
    },
    isToken: (name) => tokens.has(plain(name)),
    all: (kind) => [...new Set(tables[kind].map((e) => e.name).filter(Boolean))],
  };
}

/** Edits between two short strings. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}
