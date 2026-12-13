/**
 * 아이템 링 · 주문 · 마법 반지 · 아이템 · 장비 · 상점 (PRD 「주문」「아이템·보물·상점」).
 *
 * 링 칸 = RING_KINDS 순서 (던지는 것 → 쓰는 것 → 마법 반지 → 주문). 사람마다 칸별 개수 배열 `ring[]`.
 * 주문 · 반지는 모두: 준비 16틱 → 화면 멈춤 60틱 → 풀릴 때 효과 → 두 사람 모두 90틱 주문 · 반지 금지.
 */

export type SpellId = 'arrow' | 'fireball' | 'bolt' | 'ice' | 'haste' | 'meteor' | 'heal' | 'hold' | 'bless' | 'holy';
export type ItemId = 'dagger' | 'sarrow' | 'hammer' | 'oil' | 'dart' | 'potion' | 'bigPotion' | 'cloak';
export type RingId = 'rArrow' | 'rFireball' | 'rBolt' | 'rIce' | 'rHeal' | 'rHaste' | 'rBless';
export type RingKind = ItemId | RingId | SpellId;

export const ITEM_IDS: readonly ItemId[] = ['dagger', 'sarrow', 'hammer', 'oil', 'dart', 'potion', 'bigPotion', 'cloak'];
export const RING_IDS: readonly RingId[] = ['rArrow', 'rFireball', 'rBolt', 'rIce', 'rHeal', 'rHaste', 'rBless'];
export const SPELL_IDS: readonly SpellId[] = ['arrow', 'fireball', 'bolt', 'ice', 'haste', 'meteor', 'heal', 'hold', 'bless', 'holy'];
/** 링 순서 */
export const RING_KINDS: readonly RingKind[] = [...ITEM_IDS, ...RING_IDS, ...SPELL_IDS];
export const ringIndex = (k: RingKind) => RING_KINDS.indexOf(k);
export const isSpell = (k: RingKind) => (SPELL_IDS as readonly string[]).includes(k);
export const isMagicRing = (k: RingKind) => (RING_IDS as readonly string[]).includes(k);
/** 화면이 멈추는 것 (주문 · 반지) */
export const isCast = (k: RingKind) => isSpell(k) || isMagicRing(k);

export interface SpellDef {
  id: SpellId;
  name: string;
  /** 배우는 레벨 */
  learn: number;
  /** 판마다 1번 (늘지 않고, 장이 바뀌어도 안 참) */
  once?: boolean;
}
export const SPELLS: Record<SpellId, SpellDef> = {
  arrow: { id: 'arrow', name: '마법 화살', learn: 1 },
  fireball: { id: 'fireball', name: '화염구', learn: 4 },
  bolt: { id: 'bolt', name: '번개', learn: 6 },
  ice: { id: 'ice', name: '얼음 폭풍', learn: 9 },
  haste: { id: 'haste', name: '가속', learn: 7 },
  meteor: { id: 'meteor', name: '대폭발', learn: 14, once: true },
  heal: { id: 'heal', name: '치유', learn: 1 },
  hold: { id: 'hold', name: '붙잡기', learn: 3 },
  bless: { id: 'bless', name: '축복', learn: 5 },
  holy: { id: 'holy', name: '성스러운 일격', learn: 8 },
};

/** 마법 반지: 같은 이름 주문을 정해진 세기(그 주문을 배우는 레벨)로 1번 */
export const MAGIC_RINGS: Record<RingId, { spell: SpellId; name: string; max: number }> = {
  /** 마법 화살 반지 (2026-12-06 사용자): 아무 직업이나 마법 화살 1번 (Lv1 세기 = 14 × 4발), 첫 상점부터 */
  rArrow: { spell: 'arrow', name: '마법 화살 반지', max: 3 },
  rFireball: { spell: 'fireball', name: '화염구 반지', max: 3 },
  rBolt: { spell: 'bolt', name: '번개 반지', max: 3 },
  rIce: { spell: 'ice', name: '얼음 반지', max: 3 },
  rHeal: { spell: 'heal', name: '치유 반지', max: 3 },
  rHaste: { spell: 'haste', name: '가속 반지', max: 3 },
  rBless: { spell: 'bless', name: '축복 반지', max: 3 },
};

export const RING_NAMES: Record<RingKind, string> = {
  dagger: '단검', sarrow: '화살', hammer: '망치', oil: '기름병', dart: '독침', potion: '포션', bigPotion: '큰 포션', cloak: '투명 망토',
  rArrow: '마법 화살 반지', rFireball: '화염구 반지', rBolt: '번개 반지', rIce: '얼음 반지', rHeal: '치유 반지', rHaste: '가속 반지', rBless: '축복 반지',
  arrow: '마법 화살', fireball: '화염구', bolt: '번개', ice: '얼음 폭풍', haste: '가속', meteor: '대폭발', heal: '치유', hold: '붙잡기', bless: '축복', holy: '성스러운 일격',
};

/** 주문 숫자 (세기 = 쓰는 사람 레벨, 반지는 배우는 레벨). 피해는 spellDmg 로 레벨마다 +6% */
export const SPELL = {
  windup: 16,
  freeze: 60,
  lockout: 90,
  /** 횟수: 배운 레벨에 1번, 그 뒤 3레벨마다 +1, 최대 4번 */
  everyLv: 3,
  maxCount: 4,
  perLvPct: 6,
  /**
   * 마법 화살 (초보 주문, 규칙 13): 언제나 bolts 발 — 레벨이 올라도 발수는 그대로고 한 발 피해만 는다. 적이 적으면 남는 화살이 같은 적에게 몰린다.
   * 규칙 15 (2026-12-06 사용자): 3발 × 12 → 4발 × 14 (규칙 13 · 14 뒤 마법사 봇이 받는 피해 +18% · 게임오버가 생겨서).
   * 규칙 14: 화살이 날아가 꽂히는 순간 피해 — 첫 화살 hitT 틱 뒤, 그 뒤 gapT 틱마다 한 발 (spellFx.ts 가 같은 시간에 꽂히게 그린다)
   */
  arrow: { bolts: 4, dmg: 14, hitT: 20, gapT: 8 },
  /**
   * 화염구 (규칙 13): 떨어진 자리 가운데의 타원 — 가로 반지름 radius px · 깊이 반지름 depth px (= 폭발 그림의 바깥 고리, spellFx.ts).
   * 그림 안에 있는 요괴는 몇 마리든 모두 맞는다 (넘어져 있어도).
   * 규칙 14: 불덩이가 flyT 틱 날아가 바닥에 닿는 순간 터진다 — 맞는 요괴는 터질 때 그 자리에 있는 것
   */
  fireball: { ahead: 230, radius: 270, depth: 108, dmg: 60, flyT: 26 },
  /** 번개: 쓰는 사람 깊이 ± depth px, 화면 가로 전체를 꿰뚫음 (갑옷 무시). 규칙 14: 52 → 72 (위아래로 조금 더, 2026-12-06 사용자) */
  bolt: { depth: 72, dmg: 72 },
  /** 얼음 폭풍: 화면 전체, 보스 말고는 freezeT 틱 얼어붙음 */
  ice: { dmg: 40, freezeT: 480 },
  /** 가속: 두 사람 len 틱 빨라짐 (걷기 · 대시 ×%) */
  haste: { len: 900, pct: 140 },
  /**
   * 대폭발: 화면 전체 큰 피해 (판마다 1번). 규칙 14: 유성 n 개가 화면 왼쪽부터 hitT 틱 뒤 · gapT 틱마다 떨어지고,
   * 요괴는 쓸 때 서 있던 칸의 유성이 떨어질 때 맞는다 (칸 = 화면 x 60 + 105 × i px). 마지막 유성이 주문 금지(90틱) 안에 떨어진다
   */
  meteor: { dmg: 170, n: 9, hitT: 30, gapT: 7 },
  /** 치유: 두 사람 최대 체력의 % */
  heal: { pct: 40 },
  /** 붙잡기: 화면의 졸개 (보스 · 큰 요괴 빼고) len 틱 멈춤 */
  hold: { len: 480 },
  /** 축복: 두 사람 len 틱 공격 +% · 받는 피해 -% */
  bless: { len: 900, atkPct: 25, defPct: 25 },
  /** 성스러운 일격: 쓰는 사람 len 틱 평타 +% (망령류에는 성스러운 무기처럼) */
  holy: { len: 900, atkPct: 50 },
} as const;

/**
 * 특수 버튼으로 쏘는 것의 피해 (횟수 없음 · 굳힘, 규칙 6). 도적 단검 · 엘프 화살은 상점의 던지는 단검 16 · 화살 22 보다 낮게
 * (같거나 세면 개수 있는 아이템을 살 이유가 없다). 마법사 구슬은 사용자 결정으로 단검보다 세게 (근접이 가장 약한 대신).
 * 직업 순위 (2026-12-04 사용자): 근접 초당 기사 > 성직자 > 엘프 = 도적 > 마법사, 특수기 포함 마법사 > 엘프 > 성직자 = 도적 > 기사.
 */
export const SPECIAL_SHOT_DMG = { knife: 8, arrow: 11, orb: 17 } as const;

/** 아이템 숫자 */
export const ITEMS = {
  /** 던지는 단검 (링 · 개수 있음, 도적 특수 버튼 단검보다 셈) */
  dagger: { dmg: 16, speed: 12 },
  /** 화살 (링 · 개수 있음, 엘프 특수 버튼 화살보다 셈) */
  sarrow: { dmg: 22, speed: 15 },
  /** 망치: out px 날아갔다 돌아온다 (부메랑), 가는 길 · 오는 길에 한 번씩 */
  hammer: { dmg: 18, speed: 10, out: 320 },
  /** 기름병: ahead px 앞에 떨어져 불길 (반지름 · 남는 틱 · 피해 · 피해 간격). 사람이 낸 불은 사람을 다치게 하지 않는다 */
  oil: { ahead: 190, radius: 64, life: 240, dmg: 6, every: 30 },
  /** 독침: 맞은 적이 weakT 틱 약해짐 (받는 피해 +weakPct %, 느려짐) */
  dart: { dmg: 5, speed: 14, weakT: 360, weakPct: 25 },
  /** 던지기 동작 */
  throwLen: 20,
  /** 던지는 것 (단검 · 화살 · 망치 · 기름병 · 독침) 사이 기다림 (틱, 던지기 시작부터, 규칙 9) — 연달아 막 던지지 못하게 */
  throwCd: 45,
  throwAt: 6,
  potion: { healPct: 40, len: 30 },
  bigPotion: { healPct: 100, len: 30 },
  /** 투명 망토: 잠시 안 맞음 */
  cloak: { len: 360 },
  /** 부활 깃털: 쓰러질 때 그 자리에서 (체력 %) — 한 사람 1개만 */
  featherHpPct: 60,
  /** 링 칸 하나 최대 개수 (반지는 MAGIC_RINGS.max) */
  maxStack: 20,
} as const;

/** 장비: 무기 +n (공격 %) · 갑옷 +n (받는 피해 -%) · 장신구 3칸 */
export const EQUIP = {
  /** 무기 레벨 0~3 → 공격 +% (3 = 성검 · 성스러운 무기 상당, 저주받은 무기 = 2) */
  wpnPct: [0, 15, 30, 45] as const,
  armPct: [0, 12, 24] as const,
  accSlots: 3,
  /** 성스러운 무기 · 성검: 망령류 · 그림자 피해 ×%, 콤보 마지막 타 닿는 거리 +px, 마법사 공격 주문 +% */
  holyPct: 150,
  holyReach: 34,
  holyMagePct: 30,
  /** 저주받은 무기: 칠 때마다 chance/100 확률로 최대 체력의 hpPct % 잃음 (체력 1 아래로는 안 감), 마법사 공격 주문 +% */
  curseChance: 12,
  curseHpPct: 2,
  curseMagePct: 20,
  /** 저주 푸는 처치 수 (혼자 · 둘이), 보스는 bossKills 마리로 */
  curseKillsSolo: 60,
  curseKillsDuo: 80,
  curseBossKills: 5,
  /** 저주받은 검을 금화로 바꾸기 · 성검이 두 번째면 금화 */
  curseGold: 500,
  holyGold: 500,
} as const;

export type AccId = 'hpRing' | 'amulet' | 'boots' | 'charm';
export const ACCESSORIES: Record<AccId, { name: string; icon: string; note: string }> = {
  hpRing: { name: '튼튼 반지', icon: '💍', note: '최대 체력 +15%' },
  amulet: { name: '마력 목걸이', icon: '📿', note: '주문 횟수 +1' },
  boots: { name: '바람 신발', icon: '🥾', note: '걷기 +12%' },
  charm: { name: '복 주머니', icon: '🧧', note: '금화 +20%' },
};
export const ACC = { hpPct: 15, bootsPct: 12, charmPct: 20 } as const;

/**
 * 장 데이터 · 상점에서 쓰는 물건 글자 (상자 items · 떨어진 것):
 *   'gold' 'bigGold' 'pouch' 'gem' 'bigGem' 'food' 'bigFood'
 *   링 칸 id (+개수): 'potion' 'dagger5' 'sarrow10' 'oil2' 'hammer2' 'dart3' 'cloak' 'rFireball' …
 *   장비: 'weapon1' 'weapon2' 'armor1' 'armor2' 'acc:hpRing' …, 'feather' (부활 깃털)
 *   숨은 무기: 'cursed' (저주받은 검 — 확인 창). 성검은 저주를 풀어야만 (규칙 19, 성검 자리의 보물은 없앰)
 * 상자를 부수면 깨지는 것 (포션 · 병): BREAKABLE
 */
export const BREAKABLE: readonly string[] = ['potion', 'bigPotion', 'oil'];

/** 물건 글자 → 링 칸 + 개수 (링 칸이 아니면 null) */
export function ringItemOf(code: string): { k: RingKind; n: number } | null {
  const m = /^([a-zA-Z]+?)(\d*)$/.exec(code);
  if (!m) return null;
  const k = m[1] as RingKind;
  if (!RING_KINDS.includes(k) || isSpell(k)) return null;
  return { k, n: m[2] ? Number(m[2]) : 1 };
}

/** 상점 물건. from = 이 장을 깬 뒤 상점부터 (1 = 1장 뒤 첫 상점) */
export interface ShopItem { code: string; name: string; icon: string; price: number; from: number; note?: string }
export const SHOP: readonly ShopItem[] = [
  { code: 'potion', name: '포션', icon: '🧪', price: 40, from: 1, note: '체력 40% 회복' },
  { code: 'dagger5', name: '단검 5개', icon: '🗡️', price: 40, from: 1 },
  { code: 'oil2', name: '기름병 2개', icon: '🛢️', price: 60, from: 1, note: '떨어진 자리에 불길' },
  { code: 'rArrow', name: '마법 화살 반지', icon: '💍', price: 70, from: 1, note: '아무 직업이나 마법 화살 1번' },
  { code: 'rFireball', name: '화염구 반지', icon: '💍', price: 110, from: 1, note: '아무 직업이나 화염구 1번' },
  { code: 'rHeal', name: '치유 반지', icon: '💍', price: 110, from: 1, note: '둘 다 체력 회복' },
  { code: 'bigPotion', name: '큰 포션', icon: '⚗️', price: 100, from: 2, note: '체력 모두 회복' },
  { code: 'sarrow10', name: '화살 10개', icon: '🏹', price: 50, from: 2 },
  { code: 'hammer2', name: '망치 2개', icon: '🔨', price: 70, from: 2, note: '돌아오는 망치' },
  { code: 'dart3', name: '독침 3개', icon: '📍', price: 50, from: 2, note: '맞은 요괴가 약해짐' },
  { code: 'cloak', name: '투명 망토', icon: '🧥', price: 120, from: 2, note: '잠시 안 맞음' },
  { code: 'weapon1', name: '무기 +1', icon: '⚔️', price: 160, from: 1, note: '공격 +15%' },
  { code: 'armor1', name: '갑옷 +1', icon: '🛡️', price: 160, from: 1, note: '받는 피해 -12%' },
  { code: 'weapon2', name: '무기 +2', icon: '⚔️', price: 420, from: 3, note: '공격 +30%' },
  { code: 'armor2', name: '갑옷 +2', icon: '🛡️', price: 420, from: 3, note: '받는 피해 -24%' },
  { code: 'acc:hpRing', name: '튼튼 반지', icon: '💍', price: 200, from: 2, note: '최대 체력 +15%' },
  { code: 'acc:boots', name: '바람 신발', icon: '🥾', price: 180, from: 2, note: '걷기 +12%' },
  { code: 'acc:amulet', name: '마력 목걸이', icon: '📿', price: 240, from: 3, note: '주문 횟수 +1' },
  { code: 'acc:charm', name: '복 주머니', icon: '🧧', price: 200, from: 3, note: '금화 +20%' },
  { code: 'rBolt', name: '번개 반지', icon: '💍', price: 180, from: 3, note: '화면 가로 번개 1번' },
  { code: 'rIce', name: '얼음 반지', icon: '💍', price: 260, from: 5, note: '화면 전체 얼음 1번' },
  { code: 'feather', name: '부활 깃털', icon: '🪶', price: 500, from: 1, note: '쓰러지면 그 자리에서 (1개만, 판마다 2번까지)' },
];
/** 상점 규칙: 깃털은 한 사람 판마다 2번까지 · 둘이 하기 60초 */
export const SHOP_RULES = { featherPerRun: 2, duoTicks: 60 * 60 } as const;
