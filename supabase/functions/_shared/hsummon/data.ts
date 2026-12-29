/**
 * 엘리멘탈 소환사의 모든 숫자 · 캐릭터 53종 · 장비 24종 · 스테이지 (games/hsummon/PRD.md). 화면과 서버(hsummon-action)가 같은 파일을 쓴다.
 * 같은 상태 · 같은 입력이 다른 결과를 내게 바뀌면 HS_RULES 를 올린다 (진행 중이던 전투는 '옛 규칙'으로 버려진다).
 */
export const HS_RULES = 7;
/**
 * 저장할 글자를 n 자까지 자른다. 그림 글자 (이모지) 가운데가 잘려 반쪽만 남거나 제어 글자가 섞이면 DB (jsonb) 가 저장을 통째로 거절하므로 그런 것은 뺀다.
 * u 표시가 있는 정규식은 짝이 맞는 이모지를 한 글자로 읽어, 짝 없는 반쪽만 걸린다
 */
export const cutText = (v: unknown, n: number): string => String(v ?? '').slice(0, n).replace(/[\u0000-\u001f\ud800-\udfff]/gu, '');

export type Elem = 'fire' | 'water' | 'wind' | 'earth' | 'lightning' | 'nature' | 'poison' | 'gravity' | 'light' | 'dark';
export const ELEMS: Elem[] = ['fire', 'water', 'wind', 'earth', 'lightning', 'nature', 'poison', 'gravity', 'light', 'dark'];
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅', lightning: '번개', nature: '자연', poison: '독', gravity: '중력', light: '빛', dark: '어둠' };
/** 원소마다 강한 상대 둘 (PRD '상성', 해피듀얼과 같은 표) */
export const STRONG: Record<Elem, [Elem, Elem]> = {
  fire: ['wind', 'nature'], water: ['fire', 'dark'], wind: ['earth', 'poison'], earth: ['water', 'lightning'], lightning: ['gravity', 'water'],
  nature: ['lightning', 'earth'], poison: ['nature', 'light'], gravity: ['poison', 'wind'], light: ['dark', 'gravity'], dark: ['light', 'fire'],
};
/** a 가 b 를 칠 때: 1 유리 · −1 불리 · 0 */
export const edge = (a: Elem, b: Elem): number => (STRONG[a].includes(b) ? 1 : STRONG[b].includes(a) ? -1 : 0);
/** 속성 특성 (그 캐릭터에게만) */
export const TRAIT_NOTE: Record<Elem, string> = {
  fire: '공격 +10%', water: '받는 회복 +15%', wind: '속도 +10%', earth: '최대 체력 +10%', lightning: '치명타 확률 +10%',
  nature: '자기 턴마다 체력 2% 회복', poison: '상태 이상인 적에게 피해 +10%', gravity: '방어 +10%', light: '주는 회복 · 보호막 +15%', dark: '체력 절반 아래인 적에게 피해 +15%',
};
/** 같은 속성 배치 보너스: 2 · 3 · 4명일 때의 값 */
export const SET: Record<Elem, { note: string; v: [number, number, number]; unit: string }> = {
  fire: { note: '공격에 화상', v: [10, 15, 20], unit: '%' },
  water: { note: '턴마다 약한 아군 회복', v: [4, 6, 8], unit: '%' },
  wind: { note: '팀 속도 증가', v: [10, 15, 20], unit: '%' },
  earth: { note: '팀이 받는 피해 감소', v: [8, 12, 15], unit: '%' },
  lightning: { note: '공격이 옆 적에게 튐', v: [15, 20, 25], unit: '%' },
  nature: { note: '팀 최대 체력 증가', v: [10, 15, 20], unit: '%' },
  poison: { note: '공격에 독 1겹', v: [10, 15, 20], unit: '‰' },
  gravity: { note: '적 전체 속도 감소', v: [8, 12, 15], unit: '%' },
  light: { note: '시작 때 팀 보호막', v: [8, 12, 15], unit: '%' },
  dark: { note: '쓰러뜨릴 때마다 팀 공격 증가', v: [5, 8, 10], unit: '%' },
};

/**
 * 팀 조합 효과 (PRD '팀 조합 효과'). 같은 속성 배치 보너스(SET) 위에 얹는 여덟 가지: 종류 셋 (몬스터 · 기사 · 보스) · 역할 넷 · 원소 하나.
 * 내 팀에만 켜진다 (SET 과 같다 — 적 · 아레나의 방어 팀에는 없다). v = 조건을 채운 정도에 따른 값 (2 · 3 · 4명, 또는 하나뿐).
 * 숫자를 바꾸면 scripts/sim-syn.ts 로 조합별 승률을 다시 본다.
 */
export type SynK = 'pack' | 'order' | 'lords' | 'wall' | 'blitz' | 'snipe' | 'lock' | 'prism';
export const SYN: Record<SynK, { n: string; ic: string; need: string; note: string; v: number[]; unit: string }> = {
  pack: { n: '몬스터 무리', ic: 'party', need: '몬스터 2명부터', note: '몬스터의 체력 · 공격 증가', v: [8, 15, 25], unit: '%' },
  order: { n: '기사단', ic: 'guild', need: '기사 2명부터', note: '기사가 필살 게이지를 채우고 시작', v: [8, 16, 24], unit: '' },
  lords: { n: '군주의 위엄', ic: 'ult', need: '보스 2명부터', note: '보스의 필살기 위력 증가', v: [10, 15, 20], unit: '%' },
  wall: { n: '철벽', ic: 'def', need: '탱커 + 지원', note: '탱커가 받는 피해 감소', v: [15], unit: '%' },
  blitz: { n: '기습', ic: 'spd', need: '빠른 딜러 2명', note: '팀 치명타 확률 증가', v: [10], unit: '%p' },
  snipe: { n: '집중 사격', ic: 'ranged', need: '원거리 딜러 2명', note: '원거리 딜러의 공격 증가', v: [10], unit: '%' },
  lock: { n: '봉쇄', ic: 'control', need: '제어 + 근접 딜러', note: '기절 · 속박 · 둔화에 걸린 적에게 피해 증가', v: [20], unit: '%' },
  prism: { n: '무지개', ic: 'new', need: '네 명의 원소가 모두 다름', note: '유리한 상성의 피해 증가', v: [15], unit: '%p' },
};
export const SYNS = Object.keys(SYN) as SynK[];
/** 화면에 보일 한 줄: 켜진 것 (tier 0 …) 과 한 명만 더 넣으면 켜지는 것 (near). set = 같은 속성 배치 보너스 */
export interface SynRow { id: string; set: Elem | ''; n: string; ic: string; need: string; note: string; on: boolean; near: boolean; tier: number; v: number; unit: string; next: number }
/**
 * 팀(캐릭터 id 들, 빈 자리는 빼고)의 조합 효과. on = 전투가 쓰는 값 (battle.ts), rows = 화면 줄 (켜진 것 먼저, 그다음 '하나만 더').
 * 한 곳에서만 계산한다 — 편성 화면에 보이는 것과 전투에서 켜지는 것이 늘 같다.
 */
export function synOf(ids: string[]): { on: Partial<Record<SynK, number>>; set: Partial<Record<Elem, number>>; rows: SynRow[] } {
  const cs = ids.map((c) => CHAR[c]).filter(Boolean).slice(0, 4);
  const cnt = (f: (c: CharDef) => boolean): number => cs.filter(f).length;
  const role = (r: Role): number => cnt((c) => c.role === r);
  const elems = new Map<Elem, number>();
  for (const c of cs) elems.set(c.elem, (elems.get(c.elem) ?? 0) + 1);
  // 조건마다: 채운 단계 (−1 = 꺼짐) 와 모자란 사람 수
  const many = (n: number): [number, number] => [n >= 2 ? Math.min(n, 4) - 2 : -1, Math.max(0, 2 - n)];
  const pair = (a: number, b: number): [number, number] => [a > 0 && b > 0 ? 0 : -1, (a > 0 ? 0 : 1) + (b > 0 ? 0 : 1)];
  const st: Record<SynK, [number, number]> = {
    pack: many(cnt((c) => c.kind === 'mob')), order: many(cnt((c) => c.kind === 'knight')), lords: many(cnt((c) => c.kind === 'boss')),
    wall: pair(role('tank'), role('support')), blitz: [role('fast') >= 2 ? 0 : -1, Math.max(0, 2 - role('fast'))],
    snipe: [role('ranged') >= 2 ? 0 : -1, Math.max(0, 2 - role('ranged'))], lock: pair(role('control'), role('melee')),
    prism: [cs.length === 4 && elems.size === 4 ? 0 : -1, 4 - elems.size],
  };
  const on: Partial<Record<SynK, number>> = {};
  const set: Partial<Record<Elem, number>> = {};
  const rows: SynRow[] = [];
  for (const k of SYNS) {
    const [tier, miss] = st[k];
    const d = SYN[k];
    if (tier >= 0) on[k] = d.v[Math.min(tier, d.v.length - 1)];
    if (tier >= 0 || miss === 1) rows.push({ id: k, set: '', n: d.n, ic: d.ic, need: d.need, note: d.note, on: tier >= 0, near: tier < 0, tier: Math.max(0, tier), v: d.v[Math.max(0, Math.min(tier, d.v.length - 1))], unit: d.unit, next: tier >= 0 && tier + 1 < d.v.length ? d.v[tier + 1] : 0 });
  }
  for (const e of ELEMS) {
    const n = elems.get(e) ?? 0;
    if (n >= 2) set[e] = SET[e].v[Math.min(n, 4) - 2];
    if (n >= 1) rows.push({ id: 'set_' + e, set: e, n: ELEM_NAME[e] + ' ' + Math.max(2, n) + '명', ic: '', need: '같은 속성 2명부터', note: SET[e].note, on: n >= 2, near: n < 2, tier: Math.max(0, Math.min(n, 4) - 2), v: SET[e].v[Math.max(0, Math.min(n, 4) - 2)], unit: SET[e].unit, next: n >= 2 && n < 4 ? SET[e].v[n - 1] : 0 });
  }
  // 켜진 것 먼저. '하나만 더'는 종류 · 역할 조합을 앞에 (원소는 한 명만 있어도 늘 '하나만 더'라 뒤로)
  rows.sort((a, b) => Number(b.on) - Number(a.on) || Number(!!a.set) - Number(!!b.set));
  return { on, set, rows };
}

export type Role = 'tank' | 'melee' | 'fast' | 'ranged' | 'support' | 'control';
/** 레벨 1 · 1단계 · 일반 등급 능력치 (PRD '능력치') */
export const ROLE: Record<Role, { hp: number; atk: number; def: number; spd: number; ranged: boolean; name: string }> = {
  tank: { hp: 900, atk: 40, def: 30, spd: 90, ranged: false, name: '탱커' },
  melee: { hp: 600, atk: 70, def: 15, spd: 100, ranged: false, name: '근접 딜러' },
  fast: { hp: 500, atk: 55, def: 10, spd: 125, ranged: false, name: '빠른 딜러' },
  ranged: { hp: 420, atk: 65, def: 8, spd: 105, ranged: true, name: '원거리 딜러' },
  support: { hp: 560, atk: 45, def: 14, spd: 110, ranged: true, name: '지원' },
  control: { hp: 560, atk: 45, def: 14, spd: 110, ranged: true, name: '제어' },
};

/**
 * 기술의 대상: one 적 하나(근접은 앞줄부터) · back1 뒷줄 적 하나 · front 앞줄 전체 · row 고른 적의 줄 전체 · all 전체 · rand 무작위 hits 번
 * chain 고른 적부터 hits 명 · low 체력이 가장 낮은 적 · last 맨 뒤의 적 · ally 가장 약한 아군 · allies 아군 전체 · self 자기 · frontAllies 앞줄 아군
 */
export type Tg = 'one' | 'back1' | 'front' | 'row' | 'all' | 'rand' | 'chain' | 'low' | 'last' | 'ally' | 'allies' | 'self' | 'frontAllies';
/**
 * 효과. 적에게: burn 화상 · poison 독 n겹 · stun 기절 · bind 속박 · slow 둔화 · atkdn 공격 감소 · pull 앞줄로 끌기 · wet 젖음 · shock 감전 · bleed 출혈
 * 아군에게: heal 회복(대상 최대 체력의 v%) · shield 보호막(쓰는 이 최대 체력의 v%) · taunt 도발 · defup 방어 · dmgdn 받는 피해 감소 · haste 속도 · atkup 공격 · revive 되살림
 * p = 확률(%) · t = 턴 · n = 겹 · v = 값
 */
export interface Fx { k: 'burn' | 'poison' | 'stun' | 'bind' | 'slow' | 'atkdn' | 'wet' | 'shock' | 'bleed' | 'pull' | 'heal' | 'shield' | 'taunt' | 'defup' | 'dmgdn' | 'haste' | 'atkup' | 'revive'; p?: number; t?: number; n?: number; v?: number }
export interface Skill {
  n: string; d: string; tg: Tg;
  /** 한 번 칠 때의 배율(%) — 0 이면 피해 없이 효과만 */
  mul?: number; hits?: number;
  /** 근접 캐릭터도 뒷줄을 바로 고를 수 있다 */
  any?: boolean;
  /** 맞은 적에게 · 쓰는 이에게 · 아군 전체에게 (대상이 아군인 기술은 fx 가 그 아군에게) */
  fx?: Fx[]; self?: Fx[]; team?: Fx[];
  /** 준 피해의 %만큼 회복 · 체력 절반 아래인 적에게 추가 피해(%) · 치명타 확률 추가 */
  leech?: number; exec?: number; crit?: number;
  /** 걸린 독이 바로 한 번 터짐 · 쓰러뜨리면 한 번 더 · 쓰러뜨리면 게이지 절반 돌려받음 · 다음 턴 쉼 · 늘 유리한 상성으로 */
  detonate?: boolean; again?: boolean; refund?: boolean; rest?: boolean; weak?: boolean;
}
export type Kind = 'mob' | 'knight' | 'boss';
export interface CharDef {
  id: string; name: string; elem: Elem; kind: Kind; grade: 0 | 1 | 2; role: Role;
  /** 몬스터가 사는 지역 (1 … 10), 없으면 0 */
  region: number;
  sk: Skill; ult: Skill;
  /** 고유 능력 (늘 켜져 있다 — PAS 표) */
  pas: Pas;
  note: string;
}
/** 상태 이상 (적에게 거는 것) */
export type St = 'burn' | 'poison' | 'stun' | 'bind' | 'slow' | 'atkdn' | 'wet' | 'shock' | 'bleed';
/**
 * 고유 능력 16가지 (PRD '고유 능력'). 숫자만 다르게 여러 캐릭터가 나눠 쓴다.
 *   revive 쓰러지면 한 번 v%로 일어남 · rage 체력이 낮을수록 공격이 오름 · kill 적을 쓰러뜨리면 게이지 gauge / 체력 heal% · vs st 상태인 적에게 피해 +v%
 *   shield 시작 때 보호막 v% (team 이면 아군 전체) · avenge 아군이 쓰러지면 공격 +atk% 또는 아군 전체 보호막 shield% · first 시작 때 행동 게이지 v%
 *   counter 공격받으면 p% 확률로 반격 · thorns 받은 피해의 v%를 되돌림 · critHeal 치명타를 내면 체력 v% 회복 · immune st 에 걸리지 않음
 *   cleanse 회복시킬 때 화상 · 독 · 출혈을 지움 · onHit 기본 공격이 p% 확률로 st[0] · dot 자기가 건 화상 · 독 피해 +v%
 *   mend 자기 턴마다 가장 약한 아군의 체력 v% 회복 · pierce 공격이 보호막을 무시함 (새 지역 8 … 10 의 캐릭터)
 */
export type PasK = 'revive' | 'rage' | 'kill' | 'vs' | 'shield' | 'avenge' | 'first' | 'counter' | 'thorns' | 'critHeal' | 'immune' | 'cleanse' | 'onHit' | 'dot' | 'mend' | 'pierce';
export interface Pas { k: PasK; v?: number; p?: number; st?: St[]; gauge?: number; heal?: number; atk?: number; shield?: number; team?: boolean }
/** 상태의 이름과 한 줄 설명 (전투 화면의 배지 · 누르면 나오는 설명). good = 이로운 효과 */
export const ST_INFO: Record<string, { n: string; d: string; good?: boolean }> = {
  burn: { n: '화상', d: '자기 턴마다 피해. 바람 속성에게 맞으면 옆 적에게 번져요' },
  poison: { n: '독', d: '자기 턴마다 최대 체력에 비례한 피해 (5겹까지) · 받는 회복 절반' },
  stun: { n: '기절', d: '한 턴 행동하지 못해요' },
  bind: { n: '속박', d: '스킬과 필살기를 쓰지 못해요' },
  slow: { n: '둔화', d: '속도 −30%' },
  atkdn: { n: '공격 감소', d: '공격 −20%' },
  wet: { n: '젖음', d: '물 속성에게 맞으면 젖어요. 번개 속성에게 맞으면 피해 +30%에 감전' },
  shock: { n: '감전', d: '받는 피해 +15%' },
  bleed: { n: '출혈', d: '맞을 때마다 최대 체력의 1.5% 피해 (보스는 0.8%)' },
  taunt: { n: '도발', d: '적이 이 캐릭터부터 노려요', good: true },
  shield: { n: '보호막', d: '체력 대신 피해를 받아 줘요', good: true },
  defup: { n: '방어 증가', d: '방어가 올라요', good: true },
  dmgdn: { n: '피해 감소', d: '받는 피해가 줄어요', good: true },
  haste: { n: '가속', d: '속도가 올라요', good: true },
  atkup: { n: '공격 증가', d: '공격이 올라요', good: true },
  charging: { n: '필살기 준비', d: '다음 차례에 필살기를 써요' },
  ward: { n: '원소 방패', d: '받는 피해가 크게 줄어요. 유리한 속성으로 치면 깨지고 감전돼요' },
  reflect: { n: '반사 태세', d: '지금 때리면 준 피해의 일부가 되돌아와요 (보스의 다음 차례까지)' },
  enrage: { n: '격노', d: '체력이 절반 아래로 내려간 지옥의 보스: 공격 +40% · 속도 +20%' },
};
const stNames = (st: St[] | undefined): string => (st ?? []).map((x) => ST_INFO[x].n).join(' · ');
/** 고유 능력 한 줄 설명 (숫자는 표에서 그대로) */
export function pasNote(p: Pas): string {
  switch (p.k) {
    case 'revive': return `쓰러지면 한 번 체력 ${p.v}%로 일어남`;
    case 'rage': return '체력이 낮을수록 공격이 오름 (최대 +50%)';
    case 'kill': return '적을 쓰러뜨리면 ' + [p.gauge ? `필살 게이지 +${p.gauge}` : '', p.heal ? `체력 ${p.heal}% 회복` : ''].filter(Boolean).join(' · ');
    case 'vs': return `${stNames(p.st)} 상태인 적에게 피해 +${p.v}%`;
    case 'shield': return p.team ? `전투 시작 때 아군 전체 보호막 ${p.v}%` : `전투 시작 때 보호막 ${p.v}%`;
    case 'avenge': return '아군이 쓰러지면 ' + (p.atk ? `공격 +${p.atk}% (3번까지)` : `남은 아군 전체 보호막 ${p.shield}%`);
    case 'first': return (p.v ?? 0) >= 100 ? '전투가 시작되면 가장 먼저 행동' : `전투 시작 때 행동 게이지 ${p.v}%`;
    case 'counter': return `공격받으면 ${p.p}% 확률로 반격`;
    case 'thorns': return `받은 피해의 ${p.v}%를 되돌려 줌`;
    case 'critHeal': return `치명타를 내면 체력 ${p.v}% 회복`;
    case 'immune': return `${stNames(p.st)}에 걸리지 않음`;
    case 'cleanse': return '회복시킬 때 화상 · 독 · 출혈을 지움';
    case 'onHit': return (p.p ?? 100) >= 100 ? `기본 공격이 항상 ${stNames(p.st)}` : `기본 공격이 ${p.p}% 확률로 ${stNames(p.st)}`;
    case 'dot': return `자기가 건 화상 · 독 피해 +${p.v}%`;
    case 'mend': return `자기 턴마다 가장 약한 아군 체력 ${p.v}% 회복`;
    case 'pierce': return '공격이 보호막을 무시함';
  }
}
/** 캐릭터 53종의 고유 능력 */
const PAS: Record<string, Pas> = {
  k_fire: { k: 'vs', st: ['burn'], v: 25 }, k_water: { k: 'cleanse' }, k_wind: { k: 'first', v: 50 }, k_earth: { k: 'immune', st: ['stun'] },
  k_lightning: { k: 'vs', st: ['stun', 'shock'], v: 25 }, k_nature: { k: 'vs', st: ['bind'], v: 30 }, k_poison: { k: 'onHit', st: ['poison'], p: 100 },
  k_gravity: { k: 'thorns', v: 20 }, k_light: { k: 'shield', v: 5, team: true }, k_dark: { k: 'kill', gauge: 30 },
  b_slime: { k: 'revive', v: 30 }, b_treant: { k: 'thorns', v: 25 }, b_serpent: { k: 'dot', v: 50 }, b_sphinx: { k: 'vs', st: ['burn'], v: 30 },
  b_dragon: { k: 'vs', st: ['stun', 'slow'], v: 30 }, b_fallen: { k: 'rage' }, b_tower: { k: 'counter', p: 40 }, b_giant: { k: 'critHeal', v: 8 },
  b_guardian: { k: 'avenge', shield: 15 }, b_sky: { k: 'first', v: 100 },
  m_slime: { k: 'shield', v: 10 }, m_rabbit: { k: 'onHit', st: ['bleed'], p: 40 }, m_bee: { k: 'vs', st: ['bind'], v: 20 },
  m_mushroom: { k: 'vs', st: ['poison'], v: 20 }, m_treant: { k: 'thorns', v: 15 }, m_boar: { k: 'critHeal', v: 6 },
  m_bat: { k: 'kill', heal: 20 }, m_spider: { k: 'vs', st: ['bind'], v: 25 }, m_droplet: { k: 'cleanse' },
  m_scorpion: { k: 'counter', p: 25 }, m_sand_lizard: { k: 'first', v: 40 }, m_mummy: { k: 'immune', st: ['burn', 'poison'] },
  m_snow_wolf: { k: 'vs', st: ['slow'], v: 25 }, m_ice_golem: { k: 'shield', v: 15 }, m_yeti: { k: 'avenge', atk: 20 },
  m_lava_slime: { k: 'vs', st: ['burn'], v: 20 }, m_fire_lizard: { k: 'dot', v: 50 }, m_imp: { k: 'kill', gauge: 30 },
  m_armor: { k: 'immune', st: ['stun'] }, m_doll: { k: 'vs', st: ['shock'], v: 25 }, m_crow: { k: 'onHit', st: ['bleed'], p: 40 },
  // ── 새 지역 8 … 10 (심해 신전 · 정령의 정원 · 결정의 심장) ──
  b_kraken: { k: 'vs', st: ['wet', 'bind'], v: 30 }, b_queen: { k: 'mend', v: 6 }, b_shade: { k: 'pierce' },
  m_crab: { k: 'vs', st: ['wet'], v: 20 }, m_jelly: { k: 'onHit', st: ['shock'], p: 50 }, m_puffer: { k: 'thorns', v: 15 },
  m_fairy: { k: 'mend', v: 4 }, m_sylph: { k: 'first', v: 60 }, m_deer: { k: 'shield', v: 4, team: true },
  m_prism: { k: 'immune', st: ['burn', 'bleed'] }, m_wisp: { k: 'vs', st: ['slow'], v: 25 }, m_shadow: { k: 'pierce' },
};
const BASIC: Skill = { n: '기본 공격', d: '적 하나를 공격', tg: 'one', mul: 100 };
export const basicOf = (_c: CharDef): Skill => BASIC;
const C = (id: string, name: string, elem: Elem, role: Role, region: number, sk: Skill, ult: Skill, note: string): CharDef => {
  const kind: Kind = id[0] === 'k' ? 'knight' : id[0] === 'b' ? 'boss' : 'mob';
  return { id, name, elem, kind, grade: kind === 'mob' ? 0 : kind === 'knight' ? 1 : 2, role, region, sk, ult, note, pas: PAS[id] };
};
export const CHARS: CharDef[] = [
  // ── 기사 10종 (영웅) ──
  C('k_fire', '불 기사', 'fire', 'melee', 0,
    { n: '화염 베기', d: '적 하나에 큰 피해와 화상', tg: 'one', mul: 180, fx: [{ k: 'burn', t: 2 }] },
    { n: '피닉스 강림', d: '적 전체 피해와 화상', tg: 'all', mul: 160, fx: [{ k: 'burn', t: 2 }] }, '대검을 든 불의 기사. 한 방이 묵직하다.'),
  C('k_water', '물 기사', 'water', 'support', 0,
    { n: '치유의 물줄기', d: '가장 약한 아군 회복', tg: 'ally', fx: [{ k: 'heal', v: 30 }] },
    { n: '대해일', d: '적 전체 피해, 아군 전체 회복', tg: 'all', mul: 110, team: [{ k: 'heal', v: 20 }] }, '창을 든 물의 기사. 동료를 돌본다.'),
  C('k_wind', '바람 기사', 'wind', 'fast', 0,
    { n: '질풍 연참', d: '적 하나를 3번 벰', tg: 'one', mul: 80, hits: 3 },
    { n: '천공의 회오리', d: '적 전체 피해, 아군 전체 속도 증가', tg: 'all', mul: 140, team: [{ k: 'haste', v: 20, t: 2 }] }, '쌍검을 든 바람의 기사. 누구보다 빠르다.'),
  C('k_earth', '땅 기사', 'earth', 'tank', 0,
    { n: '지진', d: '앞줄 적 전체 피해와 기절 확률', tg: 'front', mul: 110, fx: [{ k: 'stun', p: 50, t: 1 }] },
    { n: '대지의 분노', d: '적 전체 피해, 아군 전체 받는 피해 감소', tg: 'all', mul: 120, team: [{ k: 'dmgdn', v: 20, t: 2 }] }, '방패와 망치를 든 땅의 기사. 앞줄을 지킨다.'),
  C('k_lightning', '번개 기사', 'lightning', 'ranged', 0,
    { n: '연쇄 번개', d: '적 3명에게 튐', tg: 'chain', mul: 110, hits: 3 },
    { n: '뇌신 강림', d: '적 전체 피해, 기절 확률', tg: 'all', mul: 150, fx: [{ k: 'stun', p: 30, t: 1 }] }, '투창을 던지는 번개의 기사.'),
  C('k_nature', '자연 기사', 'nature', 'ranged', 0,
    { n: '덩굴 화살', d: '적 하나 피해와 속박', tg: 'one', mul: 160, fx: [{ k: 'bind', t: 2 }] },
    { n: '숲의 분노', d: '적 전체 피해와 속박 확률', tg: 'all', mul: 140, fx: [{ k: 'bind', p: 60, t: 2 }] }, '활을 쏘는 자연의 기사. 멀리서 견제한다.'),
  C('k_poison', '독 기사', 'poison', 'fast', 0,
    { n: '독안개', d: '적 전체에 독', tg: 'all', mul: 30, fx: [{ k: 'poison', n: 1 }] },
    { n: '맹독의 늪', d: '적 전체 독 3겹, 걸린 독이 바로 터짐', tg: 'all', mul: 60, fx: [{ k: 'poison', n: 3 }], detonate: true }, '단검 두 자루의 독 기사. 서서히 무너뜨린다.'),
  C('k_gravity', '중력 기사', 'gravity', 'tank', 0,
    { n: '중력장', d: '적 전체 둔화, 뒷줄 하나를 앞줄로', tg: 'all', mul: 0, fx: [{ k: 'slow', t: 2 }, { k: 'pull' }] },
    { n: '블랙홀', d: '적 전체 피해와 기절 확률', tg: 'all', mul: 140, fx: [{ k: 'stun', p: 35, t: 1 }] }, '철퇴를 든 중력의 기사. 적의 발을 묶는다.'),
  C('k_light', '빛 기사', 'light', 'support', 0,
    { n: '빛의 가호', d: '아군 전체 보호막', tg: 'allies', fx: [{ k: 'shield', v: 15 }] },
    { n: '여명', d: '쓰러진 아군 하나를 되살리고 아군 전체 회복', tg: 'allies', fx: [{ k: 'revive', v: 40 }, { k: 'heal', v: 25 }] }, '지팡이 창을 든 빛의 기사. 모두를 감싼다.'),
  C('k_dark', '어둠 기사', 'dark', 'melee', 0,
    { n: '그림자 베기', d: '체력이 낮은 적에게 추가 피해', tg: 'one', mul: 160, exec: 60 },
    { n: '월식', d: '적 전체 피해, 쓰러뜨리면 게이지 절반을 돌려받음', tg: 'all', mul: 150, refund: true }, '큰 낫을 든 어둠의 기사. 마무리를 맡는다.'),
  // ── 보스 10종 (전설) ──
  C('b_slime', '킹 슬라임', 'water', 'tank', 0,
    { n: '몸통 박치기', d: '적 하나 피해, 자기 보호막', tg: 'one', mul: 130, self: [{ k: 'shield', v: 15 }] },
    { n: '왕의 내려찍기', d: '적 전체 피해와 둔화', tg: 'all', mul: 130, fx: [{ k: 'slow', t: 2 }] }, '초원의 왕. 쓰러져도 한 번 다시 일어난다.'),
  C('b_treant', '고목 트렌트', 'nature', 'tank', 0,
    { n: '뿌리 감기', d: '자기 회복, 앞줄 적 속박', tg: 'front', mul: 0, fx: [{ k: 'bind', t: 2 }], self: [{ k: 'heal', v: 20 }] },
    { n: '숲의 땅 울림', d: '적 전체 피해와 속박 확률', tg: 'all', mul: 120, fx: [{ k: 'bind', p: 70, t: 2 }] }, '천 년을 산 숲의 수호자.'),
  C('b_serpent', '지하 호수의 대뱀', 'poison', 'ranged', 0,
    { n: '독 뱉기', d: '한 줄 전체에 독', tg: 'row', mul: 80, fx: [{ k: 'poison', n: 1 }] },
    { n: '호수 쓸기', d: '적 전체 피해와 독 2겹', tg: 'all', mul: 120, fx: [{ k: 'poison', n: 2 }] }, '지하 호수 깊은 곳의 주인.'),
  C('b_sphinx', '태양 스핑크스', 'fire', 'ranged', 0,
    { n: '태양 광선', d: '한 줄을 꿰뚫음', tg: 'row', mul: 130 },
    { n: '태양의 심판', d: '적 전체 피해와 화상', tg: 'all', mul: 150, fx: [{ k: 'burn', t: 2 }] }, '사막의 수수께끼를 지키는 자.'),
  C('b_dragon', '서리 드래곤', 'wind', 'control', 0,
    { n: '서리 숨결', d: '앞줄 적을 얼려 피해와 기절 확률', tg: 'front', mul: 70, fx: [{ k: 'stun', p: 80, t: 1 }] },
    { n: '눈보라 낙하', d: '적 전체 피해와 둔화', tg: 'all', mul: 130, fx: [{ k: 'slow', t: 2 }] }, '설산 꼭대기의 흰 용.'),
  C('b_fallen', '타락한 원소 기사', 'dark', 'melee', 0,
    { n: '타락의 일격', d: '적 하나에 큰 피해와 출혈', tg: 'one', mul: 185, fx: [{ k: 'bleed', t: 2 }] },
    { n: '타락의 돌진', d: '적 하나에 아주 큰 피해, 쓰러뜨리면 한 번 더', tg: 'one', mul: 320, again: true }, '조각의 기운에 물든 검은 기사. 체력이 낮을수록 강해진다.'),
  C('b_tower', '탑의 주인', 'earth', 'tank', 0,
    { n: '내려찍기', d: '앞줄 적 피해와 기절 확률', tg: 'front', mul: 110, fx: [{ k: 'stun', p: 60, t: 1 }] },
    { n: '탑의 심판', d: '적 전체 피해, 적마다 약한 원소로 침', tg: 'all', mul: 130, weak: true }, '기사의 탑 꼭대기에서 도전자를 기다린다.'),
  C('b_giant', '결정을 삼킨 거인', 'lightning', 'melee', 0,
    { n: '방전', d: '적 전체에 작은 피해', tg: 'all', mul: 70 },
    { n: '결정 낙하', d: '무작위 적에게 큰 피해 3번', tg: 'rand', mul: 160, hits: 3 }, '원소 결정을 삼키고 번개를 두른 거인.'),
  C('b_guardian', '정령성의 수호 거신', 'light', 'support', 0,
    { n: '수호의 빛', d: '아군 전체 보호막', tg: 'allies', fx: [{ k: 'shield', v: 18 }] },
    { n: '거신의 포효', d: '적 전체 피해, 아군 전체 공격 증가', tg: 'all', mul: 110, team: [{ k: 'atkup', v: 20, t: 3 }] }, '정령성을 지키는 빛의 거신.'),
  C('b_sky', '천공의 군주', 'gravity', 'control', 0,
    { n: '추락', d: '가장 뒤의 적을 앞줄로 끌어와 기절', tg: 'last', mul: 100, fx: [{ k: 'pull' }, { k: 'stun', p: 100, t: 1 }] },
    { n: '천공 붕괴', d: '적 전체 피해와 2턴 둔화', tg: 'all', mul: 130, fx: [{ k: 'slow', t: 2 }] }, '천공의 성에서 모든 것을 내려다보는 군주.'),
  // ── 새 지역의 보스 3종 (전설) ──
  C('b_kraken', '심해의 크라켄', 'water', 'control', 0,
    { n: '촉수 휘감기', d: '한 줄 전체 피해와 속박 확률', tg: 'row', mul: 90, fx: [{ k: 'bind', p: 80, t: 2 }] },
    { n: '대소용돌이', d: '적 전체 피해, 뒷줄 하나를 끌어오고 기절 확률', tg: 'all', mul: 130, fx: [{ k: 'pull' }, { k: 'stun', p: 40, t: 1 }] }, '심해 신전의 샘을 휘감은 바다의 주인. 젖은 적을 놓치지 않는다.'),
  C('b_queen', '정원의 여왕', 'nature', 'support', 0,
    { n: '생명의 꽃', d: '아군 회복과 방어 증가', tg: 'allies', fx: [{ k: 'heal', v: 18 }, { k: 'defup', v: 30, t: 2 }] },
    { n: '만개', d: '적 전체 피해와 속박 확률, 아군 전체 회복', tg: 'all', mul: 110, fx: [{ k: 'bind', p: 50, t: 2 }], team: [{ k: 'heal', v: 20 }] }, '정령의 정원을 피운 꽃의 여왕. 곁에 있으면 상처가 아문다.'),
  C('b_shade', '결정의 그림자', 'dark', 'ranged', 0,
    { n: '그림자 창', d: '한 줄을 꿰뚫고 공격 감소', tg: 'row', mul: 125, fx: [{ k: 'atkdn', t: 2 }] },
    { n: '결정 붕괴', d: '적 전체 큰 피해와 출혈', tg: 'all', mul: 150, fx: [{ k: 'bleed', t: 2 }] }, '원소 결정의 금에서 태어난 그림자. 보호막을 꿰뚫는다.'),
  // ── 몬스터 30종 (일반) ──
  C('m_slime', '슬라임', 'water', 'tank', 1,
    { n: '끈적 튀기기', d: '적 하나 피해와 둔화', tg: 'one', mul: 110, fx: [{ k: 'slow', t: 2 }] },
    { n: '대왕 점프', d: '앞줄 적 전체 피해', tg: 'front', mul: 150 }, '초원 어디에나 있는 말랑한 친구.'),
  C('m_rabbit', '뿔토끼', 'wind', 'fast', 1,
    { n: '뿔 박치기', d: '적 하나를 2번 침', tg: 'one', mul: 70, hits: 2 },
    { n: '질주 난타', d: '무작위 적을 4번 침', tg: 'rand', mul: 70, hits: 4 }, '작지만 뿔은 단단하다.'),
  C('m_bee', '꽃벌', 'nature', 'fast', 1,
    { n: '침 쏘기', d: '뒷줄 적 하나 피해', tg: 'back1', mul: 130 },
    { n: '벌떼 부르기', d: '적 전체 작은 피해와 속박 확률', tg: 'all', mul: 60, fx: [{ k: 'bind', p: 40, t: 1 }] }, '꽃밭을 지키는 부지런한 벌.'),
  C('m_mushroom', '버섯 요정', 'poison', 'support', 2,
    { n: '포자 뿌리기', d: '적 전체에 독 1겹', tg: 'all', mul: 0, fx: [{ k: 'poison', n: 1 }] },
    { n: '잠의 포자', d: '적 하나 기절과 독 2겹', tg: 'one', mul: 50, any: true, fx: [{ k: 'stun', p: 100, t: 1 }, { k: 'poison', n: 2 }] }, '포자를 뿌리며 춤추는 숲의 요정.'),
  C('m_treant', '나무 정령', 'nature', 'tank', 2,
    { n: '뿌리 방패', d: '자기 보호막과 도발', tg: 'self', fx: [{ k: 'shield', v: 20 }, { k: 'taunt', t: 2 }] },
    { n: '숲의 품', d: '아군 전체 작은 회복', tg: 'allies', fx: [{ k: 'heal', v: 15 }] }, '어린 나무에 깃든 정령.'),
  C('m_boar', '멧돼지', 'earth', 'melee', 2,
    { n: '돌진', d: '적 하나에 큰 피해, 치명타 확률 높음', tg: 'one', mul: 160, crit: 30 },
    { n: '땅 울리는 돌진', d: '앞줄 적 전체 피해와 기절 확률', tg: 'front', mul: 130, fx: [{ k: 'stun', p: 35, t: 1 }] }, '한번 달리면 멈추지 않는다.'),
  C('m_bat', '박쥐', 'dark', 'fast', 3,
    { n: '흡혈 물기', d: '준 피해의 절반만큼 회복, 출혈', tg: 'one', mul: 120, leech: 50, fx: [{ k: 'bleed', t: 2 }] },
    { n: '초음파', d: '적 전체 작은 피해와 공격 감소', tg: 'all', mul: 60, fx: [{ k: 'atkdn', t: 2 }] }, '동굴 천장에 매달려 기회를 노린다.'),
  C('m_spider', '동굴 거미', 'poison', 'control', 3,
    { n: '거미줄', d: '적 하나 2턴 속박', tg: 'one', mul: 40, any: true, fx: [{ k: 'bind', t: 2 }] },
    { n: '독니 난타', d: '적 하나를 3번 물고 독', tg: 'one', mul: 60, hits: 3, any: true, fx: [{ k: 'poison', n: 1 }] }, '끈적한 줄로 먹이를 묶는다.'),
  C('m_droplet', '물방울 정령', 'water', 'support', 3,
    { n: '물방울 치유', d: '가장 약한 아군 회복', tg: 'ally', fx: [{ k: 'heal', v: 25 }] },
    { n: '단비', d: '아군 전체 회복', tg: 'allies', fx: [{ k: 'heal', v: 20 }] }, '지하 호수에서 태어난 맑은 정령.'),
  C('m_scorpion', '전갈', 'lightning', 'melee', 4,
    { n: '전기 독침', d: '적 하나 피해와 기절 확률', tg: 'one', mul: 130, fx: [{ k: 'stun', p: 35, t: 1 }] },
    { n: '꼬리 난사', d: '무작위 적을 3번 찌름', tg: 'rand', mul: 90, hits: 3 }, '꼬리 끝에 번개가 튄다.'),
  C('m_sand_lizard', '모래 도마뱀', 'earth', 'fast', 4,
    { n: '모래 뿌리기', d: '적 하나 피해와 공격 감소', tg: 'one', mul: 110, fx: [{ k: 'atkdn', t: 2 }] },
    { n: '모래 폭풍', d: '적 전체 피해', tg: 'all', mul: 90 }, '모래 속을 헤엄치듯 달린다.'),
  C('m_mummy', '미라', 'light', 'tank', 4,
    { n: '붕대 감기', d: '적 하나 속박, 자기 도발', tg: 'one', mul: 60, any: true, fx: [{ k: 'bind', t: 2 }], self: [{ k: 'taunt', t: 2 }] },
    { n: '태양의 저주', d: '적 전체 2턴 공격 감소', tg: 'all', mul: 0, fx: [{ k: 'atkdn', t: 2 }] }, '태양의 무덤을 지키던 자.'),
  C('m_snow_wolf', '눈 늑대', 'wind', 'fast', 5,
    { n: '물어뜯기', d: '적 하나를 2번 물고 출혈', tg: 'one', mul: 75, hits: 2, fx: [{ k: 'bleed', t: 2 }] },
    { n: '무리 사냥', d: '체력이 가장 낮은 적에게 큰 피해', tg: 'low', mul: 220 }, '눈보라 속에서 무리 지어 사냥한다.'),
  C('m_ice_golem', '얼음 골렘', 'gravity', 'tank', 5,
    { n: '얼음 벽', d: '앞줄 아군 받는 피해 감소', tg: 'frontAllies', fx: [{ k: 'dmgdn', v: 25, t: 2 }] },
    { n: '무너지는 주먹', d: '앞줄 적 전체 피해와 둔화', tg: 'front', mul: 130, fx: [{ k: 'slow', t: 2 }] }, '만년설이 뭉쳐 일어선 거인.'),
  C('m_yeti', '설인', 'light', 'melee', 5,
    { n: '눈덩이 던지기', d: '뒷줄 적 하나 피해', tg: 'back1', mul: 130 },
    { n: '눈사태', d: '적 전체 피해와 둔화', tg: 'all', mul: 100, fx: [{ k: 'slow', t: 2 }] }, '설산의 덩치 큰 장난꾸러기.'),
  C('m_lava_slime', '용암 슬라임', 'fire', 'tank', 6,
    { n: '용암 뿌리기', d: '적 하나 피해와 화상', tg: 'one', mul: 110, fx: [{ k: 'burn', t: 2 }] },
    { n: '분출', d: '앞줄 적 전체 피해와 화상', tg: 'front', mul: 130, fx: [{ k: 'burn', t: 2 }] }, '용암에서 태어난 뜨거운 슬라임.'),
  C('m_fire_lizard', '화염 도마뱀', 'fire', 'ranged', 6,
    { n: '불 뿜기', d: '한 줄을 꿰뚫음', tg: 'row', mul: 100 },
    { n: '화염 숨결', d: '적 전체 피해와 화상', tg: 'all', mul: 100, fx: [{ k: 'burn', t: 2 }] }, '입에서 불을 뿜는 화산의 도마뱀.'),
  C('m_imp', '불꽃 임프', 'fire', 'ranged', 6,
    { n: '불씨 던지기', d: '무작위 적 2번', tg: 'rand', mul: 90, hits: 2 },
    { n: '장난 폭발', d: '적 전체 피해', tg: 'all', mul: 120 }, '불장난을 좋아하는 작은 악동.'),
  C('m_armor', '수호 갑옷', 'gravity', 'tank', 7,
    { n: '수호 태세', d: '도발, 자기 방어 증가', tg: 'self', fx: [{ k: 'taunt', t: 2 }, { k: 'defup', v: 40, t: 2 }] },
    { n: '중력 강타', d: '앞줄 적 전체 피해와 둔화', tg: 'front', mul: 130, fx: [{ k: 'slow', t: 2 }] }, '주인 없이 움직이는 천공의 갑옷.'),
  C('m_doll', '마법 인형', 'lightning', 'ranged', 7,
    { n: '마력 방전', d: '적 2명에게 튐', tg: 'chain', mul: 100, hits: 2 },
    { n: '과부하', d: '적 전체 큰 피해, 다음 턴을 쉼', tg: 'all', mul: 160, rest: true }, '마력으로 움직이는 성의 인형.'),
  C('m_crow', '그림자 까마귀', 'dark', 'fast', 7,
    { n: '그림자 쪼기', d: '뒷줄 적 하나 피해', tg: 'back1', mul: 130 },
    { n: '깃털 폭풍', d: '적 전체 피해와 공격 감소', tg: 'all', mul: 90, fx: [{ k: 'atkdn', t: 2 }] }, '성의 그늘을 날아다니는 까마귀.'),
  // ── 8. 심해 신전 ──
  C('m_crab', '거품 소라게', 'water', 'control', 8,
    { n: '거품 가두기', d: '적 하나 2턴 속박', tg: 'one', mul: 60, any: true, fx: [{ k: 'bind', t: 2 }] },
    { n: '거품 폭풍', d: '적 전체 피해와 둔화', tg: 'all', mul: 80, fx: [{ k: 'slow', t: 2 }] }, '진주빛 소라 껍데기를 지고 다니는 신전의 문지기.'),
  C('m_jelly', '전기 해파리', 'lightning', 'ranged', 8,
    { n: '전기 촉수', d: '적 2명에게 튀는 피해와 감전 확률', tg: 'chain', mul: 95, hits: 2, fx: [{ k: 'shock', p: 50, t: 2 }] },
    { n: '방전 해류', d: '적 전체 피해와 기절 확률', tg: 'all', mul: 110, fx: [{ k: 'stun', p: 25, t: 1 }] }, '물살을 타고 떠다니며 찌릿한 촉수를 늘어뜨린다.'),
  C('m_puffer', '가시 복어', 'poison', 'melee', 8,
    { n: '독가시 돌진', d: '적 하나 피해와 독', tg: 'one', mul: 140, fx: [{ k: 'poison', n: 1 }] },
    { n: '가시 폭발', d: '앞줄 적 전체 피해와 독 2겹', tg: 'front', mul: 120, fx: [{ k: 'poison', n: 2 }] }, '화가 나면 몸을 부풀린다. 건드리면 따갑다.'),
  // ── 9. 정령의 정원 ──
  C('m_fairy', '꽃 요정', 'nature', 'support', 9,
    { n: '꽃가루 치유', d: '가장 약한 아군 회복', tg: 'ally', fx: [{ k: 'heal', v: 25 }] },
    { n: '꽃바람', d: '아군 전체 회복과 공격 증가', tg: 'allies', fx: [{ k: 'heal', v: 15 }, { k: 'atkup', v: 15, t: 2 }] }, '꽃봉오리에서 깨어난 작은 요정.'),
  C('m_sylph', '바람 정령', 'wind', 'control', 9,
    { n: '회오리 가두기', d: '적 하나 피해와 기절 확률', tg: 'one', mul: 70, any: true, fx: [{ k: 'stun', p: 60, t: 1 }] },
    { n: '돌개바람', d: '적 전체 피해와 둔화', tg: 'all', mul: 80, fx: [{ k: 'slow', t: 2 }] }, '정원을 맴도는 장난스러운 바람.'),
  C('m_deer', '빛 사슴', 'light', 'ranged', 9,
    { n: '빛의 뿔', d: '한 줄을 꿰뚫음', tg: 'row', mul: 100 },
    { n: '햇살 질주', d: '적 전체 피해, 아군 전체 보호막', tg: 'all', mul: 100, team: [{ k: 'shield', v: 10 }] }, '뿔에 햇살을 담고 다니는 정원의 사슴.'),
  // ── 10. 결정의 심장 ──
  C('m_prism', '프리즘 골렘', 'earth', 'tank', 10,
    { n: '결정 방벽', d: '도발, 자기 보호막', tg: 'self', fx: [{ k: 'taunt', t: 2 }, { k: 'shield', v: 20 }] },
    { n: '결정 내려찍기', d: '앞줄 적 전체 피해와 기절 확률', tg: 'front', mul: 130, fx: [{ k: 'stun', p: 35, t: 1 }] }, '결정 조각이 바위에 박혀 일어선 골렘.'),
  C('m_wisp', '중력 위습', 'gravity', 'control', 10,
    { n: '끌어당기기', d: '뒷줄 적을 끌어와 둔화', tg: 'last', mul: 90, fx: [{ k: 'pull' }, { k: 'slow', t: 2 }] },
    { n: '무게의 고리', d: '적 전체 피해와 공격 감소', tg: 'all', mul: 80, fx: [{ k: 'atkdn', t: 2 }] }, '작은 돌들을 고리처럼 두르고 떠다니는 빛.'),
  C('m_shadow', '그림자 궁수', 'dark', 'ranged', 10,
    { n: '그림자 화살', d: '가장 약한 적에게 큰 피해', tg: 'low', mul: 150 },
    { n: '어둠의 비', d: '무작위 적을 4번 쏘고 출혈', tg: 'rand', mul: 80, hits: 4, fx: [{ k: 'bleed', t: 2 }] }, '결정의 금에서 흘러나온 그림자 조각.'),
];
export const CHAR: Record<string, CharDef> = Object.fromEntries(CHARS.map((c) => [c.id, c]));
export const KNIGHTS = CHARS.filter((c) => c.kind === 'knight').map((c) => c.id);
export const BOSSES = CHARS.filter((c) => c.kind === 'boss').map((c) => c.id);
export const MOBS = CHARS.filter((c) => c.kind === 'mob').map((c) => c.id);
/** 지역 1 … 7 의 보스 10 · 몬스터 21 (끝없는 탑 60층까지와 일일 던전은 이 묶음만 쓴다 — 새 캐릭터가 들어와도 그 싸움이 바뀌지 않게) */
const BOSSES0 = BOSSES.filter((b) => !['b_kraken', 'b_queen', 'b_shade'].includes(b));
const MOBS0 = MOBS.filter((m) => CHAR[m].region <= 7);
export const STARTERS = ['k_fire', 'k_water', 'k_wind', 'k_earth'];
export const GRADE_NAME = ['일반', '영웅', '전설'];
export const maxStage = (c: CharDef): number => (c.kind === 'mob' ? 3 : 4);
/** 필살기를 쓸 수 있나: 기사 · 보스는 늘, 몬스터는 3단계부터 */
export const hasUlt = (c: CharDef, st: number): boolean => c.kind !== 'mob' || st >= 3;

/** 장비 24종: 부위 0 무기 · 1 방어구 · 2 액세서리, 등급 0 일반 · 1 희귀 · 2 전설. 수치는 % (crit 은 %p) */
export interface GearDef { id: string; name: string; slot: 0 | 1 | 2; grade: 0 | 1 | 2; art: string; atk: number; hp: number; def: number; spd: number; crit: number; fx?: 'gauge' | 'critdmg' | 'shield' | 'guard' | 'killgauge' | 'regen'; note: string }
const GD = (id: string, name: string, slot: 0 | 1 | 2, grade: 0 | 1 | 2, art: string, st: Partial<GearDef>, note = ''): GearDef =>
  ({ id, name, slot, grade, art, atk: 0, hp: 0, def: 0, spd: 0, crit: 0, note, ...st });
export const GEARS: GearDef[] = [
  GD('w_c1', '견습 검', 0, 0, 'weapon', { atk: 8 }), GD('w_c2', '사냥꾼의 장갑', 0, 0, 'gloves', { atk: 6, crit: 2 }), GD('w_c3', '낡은 주문서', 0, 0, 'scroll', { atk: 7, spd: 1 }),
  GD('w_r1', '기사의 검', 0, 1, 'weapon', { atk: 16 }), GD('w_r2', '맹수의 장갑', 0, 1, 'gloves', { atk: 12, crit: 5 }), GD('w_r3', '원소 주문서', 0, 1, 'scroll', { atk: 14, spd: 3 }),
  GD('w_l1', '결정의 대검', 0, 2, 'weapon', { atk: 26, fx: 'gauge' }, '전투 시작 때 필살 게이지 30%'), GD('w_l2', '용 사냥꾼의 장갑', 0, 2, 'gloves', { atk: 22, crit: 8, fx: 'critdmg' }, '치명타 피해 +30%'),
  GD('a_c1', '가죽 갑옷', 1, 0, 'armor', { hp: 8, def: 6 }), GD('a_c2', '가죽 투구', 1, 0, 'helmet', { hp: 10, def: 3 }), GD('a_c3', '가죽 신발', 1, 0, 'shoes', { hp: 6, def: 4, spd: 1 }),
  GD('a_r1', '강철 갑옷', 1, 1, 'armor', { hp: 16, def: 12 }), GD('a_r2', '강철 투구', 1, 1, 'helmet', { hp: 20, def: 6 }), GD('a_r3', '바람의 신발', 1, 1, 'shoes', { hp: 12, def: 8, spd: 3 }),
  GD('a_l1', '수호 거신의 갑옷', 1, 2, 'armor', { hp: 26, def: 18, fx: 'shield' }, '전투 시작 때 보호막 15%'), GD('a_l2', '탑 주인의 투구', 1, 2, 'helmet', { hp: 30, def: 12, fx: 'guard' }, '받는 피해 −10%'),
  GD('x_c1', '구리 반지', 2, 0, 'ring', { spd: 3, crit: 2 }), GD('x_c2', '행운 부적', 2, 0, 'exp_charm', { spd: 2, crit: 4 }), GD('x_c3', '여행자의 반지', 2, 0, 'ring', { spd: 4 }),
  GD('x_r1', '은 반지', 2, 1, 'ring', { spd: 6, crit: 4 }), GD('x_r2', '정령 부적', 2, 1, 'exp_charm', { spd: 4, crit: 8 }), GD('x_r3', '질풍의 반지', 2, 1, 'ring', { spd: 8 }),
  GD('x_l1', '천공의 반지', 2, 2, 'ring', { spd: 10, crit: 8, fx: 'killgauge' }, '적을 쓰러뜨리면 필살 게이지 +20%'), GD('x_l2', '세계수의 부적', 2, 2, 'exp_charm', { spd: 8, crit: 6, hp: 8, fx: 'regen' }, '자기 턴마다 체력 3% 회복'),
];
export const GEAR: Record<string, GearDef> = Object.fromEntries(GEARS.map((g) => [g.id, g]));
export const SLOT_NAME = ['무기', '방어구', '액세서리'];
export const GEAR_GRADE_NAME = ['일반', '희귀', '전설'];

/** 모든 숫자 (PRD 의 임시값) */
export const K = {
  team: 4, lvCap: [20, 40, 60, 100], maxTr: 5, maxPlus: 5,
  /** 초월은 80레벨부터 (4단계의 레벨 상한은 100 — 81레벨부터는 lvBand 의 마지막 값) */
  trLv: 80,
  gradeMul: [100, 125, 150], stageMul: [100, 115, 132, 152],
  /** 레벨마다 체력 · 공격 +8%, 방어 +4% (1레벨 기준) */
  lvHp: 8, lvDef: 4,
  edge: 20, critBase: 5, critMul: 150,
  /** 턴: 속도 100 이 한 바퀴(10틱)에 한 번. 30턴이 지나면 패배, 15턴 안이면 별 */
  ready: 1000, roundTicks: 10, limit: 30, fastRounds: 15,
  // 이긴 스테이지의 결과를 받는 가장 이른 때 (ms): 시작한 뒤 fightMinBase + 행동 하나마다 fightMinAct.
  // 화면은 3배속으로도 행동 하나에 80ms 넘게 걸리므로 (battle/scene.ts 의 wait: 200 + 40 을 3으로 나눔) 그 절반 — 사람의 전투는 걸리지 않는다
  fightMinBase: 300, fightMinAct: 40,
  gaugeHit: 25, gaugeHurt: 10, skillCd: 3, poisonCap: 5, poisonTurns: 3, slowPct: 30, atkdnPct: 20, burnPct: 30,
  /** 젖음 · 감전 · 출혈 (PRD '상태와 연계'): 젖은 적을 번개가 치면 피해 +wetBolt% 에 감전, 감전은 받는 피해 +shockPct%, 출혈은 맞을 때마다 최대 체력의 bleedPm‰ (보스는 bleedBossPm‰) */
  wetTurns: 2, wetBolt: 30, shockTurns: 2, shockPct: 15, bleedPm: 15, bleedBossPm: 8, counterMul: 60, avengeMax: 3,
  /** 적 능력치 배율(%) — 탑 · 일일 던전 · 보스 체력 · 중간 대장 */
  eHp: 70, eAtk: 105, bossHp: 165, bossAtk: 110, bigHp: 200, bigAtk: 115,
  /**
   * 스테이지의 적 능력치 배율(%), 지역 1 … 10. 권장 레벨의 팀(레벨에 맞는 단계 · 장비)이 이기고 한 단계 아래 팀은 막히게 맞춘 값이다.
   * 1지역은 첫날 보스에서 30턴을 넘겨 지지 않도록 체력을 조금 낮췄다. 바꾼 뒤에는 scripts/sim.ts 로 권장 레벨의 승률을 본다.
   */
  rHp: [60, 70, 95, 110, 120, 150, 190, 200, 208, 205], rAtk: [105, 130, 190, 250, 280, 380, 460, 480, 505, 500],
  // ── 뽑기 ──
  pullC: 30, pullG: 20, pityC: 50, pityG: 40,
  /** 캐릭터: 10000 중 보스 300 · 기사 1700 · 몬스터 8000. 장비: 전설 500 · 희귀 2500 · 일반 7000 */
  rateBoss: 300, rateKnight: 1700, rateGL: 500, rateGR: 2500,
  // ── 성장 ──
  /** 레벨업 값: 골드 = 레벨 × lvGold × 구간 배율, 물약 = 레벨 × 구간 배율. 구간은 1 ~ 20 · 21 ~ 40 · 41 ~ 60 · 61 ~ 80 · 81 ~ 100 */
  /** 스테이지를 이기면 출전한 캐릭터마다 받는 전투 경험치 = 그 스테이지 적 레벨의 winXp % (물약과 같은 단위 — rules.ts 의 gainXp). 0 이면 주지 않는다.
   * 50 → 15 (2026-12-29): 조합 효과 · 깊은 인연 · 도전 보상으로 팀이 세진 만큼 줄였다 — 지역 보스를 깨는 날이 전투 경험치가 없던 때와 50 이던 때의 사이에 오게 (scripts/sim-days.ts) */
  winXp: 15,
  lvGold: 50, lvBand: [1, 2, 4, 6, 16], fuseGold: 5000, trGold: 30000, stoneGold: 2000,
  sellGold: [500, 3000, 10000], sellExp: [10, 40, 100],
  // ── 스테이지 보상 ──
  firstDia: 20, firstBossDia: 50, starDia: 10, dropPct: 10,
  sweepDay: 5, sweepBuyDia: 10, sweepBuyN: 5, sweepBuyMax: 3,
  /** 어려움 난이도: 첫 클리어 · 보스 첫 클리어 · 별 3개 다이아 (보통과 같다), 보스 첫 클리어의 장비 뽑기권, 판마다 골드 · 물약 (적 레벨 ×), 강화석, 희귀 장비 확률(%), 하루 소탕 횟수 */
  hFirstDia: 20, hFirstBossDia: 50, hStarDia: 10, hBossTg: 2, hGold: 200, hExp: 4, hStone: 1, hDropPct: 15, hSweepDay: 3,
  /**
   * 지옥 난이도 (PRD '지옥'): 첫 클리어 · 보스 첫 클리어 · 별 3개 다이아, 원소 정수 (첫 클리어 · 별 3개 · 보스 첫 클리어 · 판마다),
   * 보스 첫 클리어의 캐릭터 뽑기권, 판마다 골드 · 물약 (적 레벨 ×) · 강화석, 희귀 · 전설 장비 확률(%), 하루 소탕 횟수,
   * 보스 격노 (체력이 절반 아래로 내려가면 공격 +xEnrAtk% · 속도 +xEnrSpd%), 정수로 하는 초월의 값
   */
  xFirstDia: 30, xFirstBossDia: 100, xStarDia: 10, xEss: 5, xStarEss: 5, xBossEss: 30, xRunEss: 3, xBossTc: 5,
  xGold: 300, xExp: 6, xStone: 2, xDropPct: 25, xLegPct: 2, xSweepDay: 3, xEnrAtk: 40, xEnrSpd: 20, trEss: 40,
  dgDay: 2, dgTiers: 10, towerOpen: 20, dgOpen: 10, gearOpen: 5, towerPas: 40,
  // ── 도감 · 미션 ──
  dexDia: 10, dexBonus: 2,
  /** 깊은 인연 (그 캐릭터의 이야기를 모두 읽었다): 체력 · 공격 +% — Spec.bd */
  bondStat: 3,
  dmDia: 10, dmAll: 20, wmDia: 25, wmTickets: 2, dmXp: 10, wmXp: 50, passXp: 55, passLv: 30,
  mailDays: 30, newbieDays: 14,
  // ── 상점 (해피코인) ──
  diaPacks: [[30, 30], [100, 110], [300, 345], [500, 600]] as [number, number][],
  subN: { coin: 49, now: 50, day: 5, sweep: 5, dg: 0 }, subP: { coin: 99, now: 100, day: 10, sweep: 10, dg: 1 },
  subDays: 30, subMaxDays: 90, passN: 99, passP: 149,
  pkgFirst: { coin: 33, dia: 100, tc: 10, gold: 20000, exp: 200 },
} as const;

/** 지역 10곳 (8 … 10 은 천공의 성 뒤의 이야기) */
export interface Region { name: string; mobs: [string, string, string]; boss: string; story: string }
export const REGIONS: Region[] = [
  { name: '초원', mobs: ['m_slime', 'm_rabbit', 'm_bee'], boss: 'b_slime', story: '깨져 흩어진 원소 결정 조각을 찾아 길을 나선다.' },
  { name: '숲', mobs: ['m_mushroom', 'm_treant', 'm_boar'], boss: 'b_treant', story: '조각의 기운에 숲이 사나워졌다.' },
  { name: '동굴', mobs: ['m_bat', 'm_spider', 'm_droplet'], boss: 'b_serpent', story: '지하 호수에 가라앉은 조각을 대뱀이 지킨다.' },
  { name: '사막', mobs: ['m_scorpion', 'm_sand_lizard', 'm_mummy'], boss: 'b_sphinx', story: '스핑크스가 조각을 모으는 검은 기사를 이야기한다.' },
  { name: '설산', mobs: ['m_snow_wolf', 'm_ice_golem', 'm_yeti'], boss: 'b_dragon', story: '검은 기사의 흔적을 쫓아 설산을 오른다.' },
  { name: '화산', mobs: ['m_lava_slime', 'm_fire_lizard', 'm_imp'], boss: 'b_fallen', story: '검은 기사의 정체가 드러난다.' },
  { name: '천공의 성', mobs: ['m_armor', 'm_doll', 'm_crow'], boss: 'b_sky', story: '모든 것을 조종한 천공의 군주와의 마지막 싸움.' },
  { name: '심해 신전', mobs: ['m_crab', 'm_jelly', 'm_puffer'], boss: 'b_kraken', story: '하나가 된 결정이 빛나지 않는다. 막힌 물의 샘을 찾아 바다 밑으로.' },
  { name: '정령의 정원', mobs: ['m_fairy', 'm_sylph', 'm_deer'], boss: 'b_queen', story: '시들어 가는 생명의 샘, 하늘에 뜬 정원으로.' },
  { name: '결정의 심장', mobs: ['m_prism', 'm_wisp', 'm_shadow'], boss: 'b_shade', story: '결정 안쪽, 금 간 자리에서 태어난 그림자와의 싸움.' },
];
export const STAGES = 100;
/** 스테이지 번호 0 … 99 → 지역(1 … 10) · 순서(1 … 10) · 권장 레벨 (적의 레벨이기도 하다. 적의 세기는 K.rHp · K.rAtk 가 지역마다 더한다) */
export const stageRegion = (id: number): number => Math.floor(id / 10) + 1;
export const stageNo = (id: number): number => (id % 10) + 1;
export const stageLevel = (id: number): number => id + 1;
export const stageName = (id: number): string => stageRegion(id) + '-' + stageNo(id);
export const isBossStage = (id: number): boolean => id % 10 === 9;

/** 전투에 나가는 한 명 (내 캐릭터의 스냅숏 · 적) */
export interface Spec {
  c: string; st: number; lv: number; tr?: number;
  /** 낀 장비 [종류, 강화] */
  gear?: [string, number][];
  /** 도감 칸 수 (체력 · 공격 +0.2% 씩) */
  dex?: number;
  /** 적: 배율(%) · 보스 · 큰 모습 */
  hpM?: number; atkM?: number; spdM?: number; boss?: boolean; big?: boolean;
  /** 적: 고유 능력을 쓴다 (보스 · 중간 대장 · 어려움의 모든 적 — 내 캐릭터는 늘 쓴다) · 덧붙는 능력 (어려움의 지역 특성) */
  pas?: boolean; ex?: Pas[];
  /** 적 보스: 체력이 절반 아래로 내려가면 격노한다 (지옥 난이도) */
  enr?: number;
  /** 적 보스의 기믹 (GIMMICK 표 — 지역 보스 · 탑 보스 · 주간 보스) */
  gm?: Gm[];
  /** 주간 보스: 체력을 이만큼 곱해 쓰러지지 않게 한 적. 최대 체력에 비례하는 피해 (독) 는 곱하기 전의 체력으로 센다 */
  raid?: number;
  /** 인연 보상: 그 캐릭터의 이야기를 모두 읽었다 (체력 · 공격 +BOND_STAT%) */
  bd?: number;
}
/**
 * 보스 기믹 (PRD '보스 기믹'). 자동 전투는 기본 대응만 하고 (battle.ts pick), 손으로 하면 더 잘 넘긴다.
 *   charge  힘 모으기: 필살기 예고(행동 3) 뒤 다음 차례까지 스킬 · 필살기로 보스를 v 번 맞히면 끊기고 한 턴 기절한다 (기본 공격은 세지 않는다). 못 끊으면 필살기 위력 +pw%
 *   ward    원소 방패: 보스의 at 번째 차례부터 every 차례마다 두른다 (보스의 두 차례 동안). 받는 피해 −v%, 유리한 속성으로 치면 깨지고 감전
 *   reflect 반사 태세: at 번째 차례부터 every 차례마다, 다음 차례까지. 때린 쪽이 준 피해의 v% 를 돌려받는다 (이것으로 쓰러지지는 않는다)
 *   summon  졸개 소환: 체력이 v% 아래로 내려가면 한 번, 빈 자리에 add 를 부른다 (불려 온 졸개의 체력은 GM.summon.hpPct%)
 * 세기 g 0 … 3: 0 은 보통 1 · 2지역 (기회만 주고 벌은 거의 없다), 1 은 보통 3 … 7지역, 2 는 보통 8 … 10지역과 어려움, 3 은 지옥.
 */
export type GmK = 'charge' | 'ward' | 'reflect' | 'summon';
export interface Gm { k: GmK; v: number; pw?: number; at?: number; every?: number; add?: Spec[] }
export const GM = {
  charge: { brk: [2, 2, 3, 3], pw: [0, 15, 30, 45] },
  ward: { cut: [25, 35, 45, 55], at: 2, every: 5, turns: 2 },
  reflect: { back: [40, 80, 120, 160], at: 2, every: 3 },
  summon: { hp: 50, n: [1, 1, 1, 2], hpPct: 50 },
} as const;
/** 보스마다의 기믹: 첫째는 늘, 둘째는 세기 2부터 */
export const GIMMICK: Record<string, GmK[]> = {
  b_slime: ['charge'], b_treant: ['charge', 'reflect'], b_serpent: ['summon', 'charge'], b_sphinx: ['ward', 'charge'], b_dragon: ['charge', 'ward'],
  b_fallen: ['reflect', 'charge'], b_sky: ['ward', 'summon'], b_tower: ['reflect', 'ward'], b_giant: ['charge', 'reflect'], b_guardian: ['ward', 'summon'],
  b_kraken: ['summon', 'charge'], b_queen: ['summon', 'ward'], b_shade: ['reflect', 'ward'],
};
export const GM_INFO: Record<GmK, { n: string; st: string; does: string; tip: string }> = {
  charge: { n: '힘 모으기', st: 'charging', does: '힘을 모은 뒤 다음 차례에 큰 필살기를 써요', tip: '모으는 동안 스킬 · 필살기로 맞히면 끊겨요' },
  ward: { n: '원소 방패', st: 'ward', does: '방패를 두르면 피해가 크게 줄어요', tip: '유리한 속성으로 치면 깨져요' },
  reflect: { n: '반사 태세', st: 'reflect', does: '태세 중에 맞으면 피해를 되돌려요', tip: '풀릴 때까지 부하를 치거나 회복해요' },
  summon: { n: '졸개 소환', st: '', does: '체력이 절반 아래로 내려가면 부하를 불러요', tip: '광역 기술을 아껴 두면 좋아요' },
};
/** 기믹의 세기: 스테이지 (지역 r 1 … 10 · 난이도) · 탑 (층) */
export const stageGm = (r: number, tier: number): number => (tier === 2 ? 3 : tier === 1 ? 2 : r <= 2 ? 0 : r <= 7 ? 1 : 2);
export const towerGm = (f: number): number => (f < 25 ? 0 : f < 50 ? 1 : f < 75 ? 2 : 3);
/** 보스 c 의 기믹 (세기 g · 불러낼 졸개 adds). 둘째 기믹은 한 박자 늦게 시작한다 (같은 차례에 겹치지 않게) */
export function gimmicks(c: string, g: number, adds: Spec[] = []): Gm[] {
  const lv = Math.min(3, Math.max(0, g));
  return (GIMMICK[c] ?? []).slice(0, lv >= 2 ? 2 : 1).map((k, i): Gm => {
    if (k === 'charge') return { k, v: GM.charge.brk[lv], pw: GM.charge.pw[lv] };
    if (k === 'ward') return { k, v: GM.ward.cut[lv], at: GM.ward.at + i * 2, every: GM.ward.every };
    if (k === 'reflect') return { k, v: GM.reflect.back[lv], at: GM.reflect.at + i * 2, every: GM.reflect.every };
    return { k, v: GM.summon.hp, add: adds.slice(0, GM.summon.n[lv]).map((s) => ({ ...s, hpM: Math.floor(((s.hpM ?? 100) * GM.summon.hpPct) / 100) })) };
  });
}
/** 방패를 깨는 원소 (그 보스의 원소에 강한 둘) */
export const wardBreakers = (c: string): Elem[] => ELEMS.filter((e) => STRONG[e].includes(CHAR[c].elem));
export interface Stats { hp: number; atk: number; def: number; spd: number; crit: number; fx: string[] }
const pct = (v: number, p: number): number => Math.floor((v * p) / 100);
export function statsOf(s: Spec): Stats {
  const c = CHAR[s.c];
  const r = ROLE[c.role];
  const st = Math.min(Math.max(s.st, 1), 4);
  const lv = Math.max(1, s.lv);
  let g = { atk: 0, hp: 0, def: 0, spd: 0, crit: 0 };
  const fx: string[] = [];
  for (const [id, plus] of s.gear ?? []) {
    const d = GEAR[id];
    if (!d) continue;
    const m = 10 + Math.min(Math.max(plus, 0), K.maxPlus); // 강화마다 +10%
    g = { atk: g.atk + Math.floor((d.atk * m) / 10), hp: g.hp + Math.floor((d.hp * m) / 10), def: g.def + Math.floor((d.def * m) / 10), spd: g.spd + Math.floor((d.spd * m) / 10), crit: g.crit + Math.floor((d.crit * m) / 10) };
    if (d.fx) fx.push(d.fx);
  }
  const base = (v: number, lvPct: number): number => pct(pct(pct(pct(v, K.gradeMul[c.grade]), K.stageMul[st - 1]), 100 + lvPct * (lv - 1)), 100 + 5 * (s.tr ?? 0));
  const dex = 1000 + K.dexBonus * (s.dex ?? 0);
  let hp = Math.floor((pct(base(r.hp, K.lvHp), 100 + g.hp) * dex) / 1000);
  let atk = Math.floor((pct(base(r.atk, K.lvHp), 100 + g.atk) * dex) / 1000);
  let def = pct(base(r.def, K.lvDef), 100 + g.def);
  let spd = pct(r.spd, 100 + g.spd);
  let crit = K.critBase + g.crit;
  if (s.bd) { hp = pct(hp, 100 + K.bondStat); atk = pct(atk, 100 + K.bondStat); }
  // 속성 특성 (늘 켜진 것)
  if (c.elem === 'fire') atk = pct(atk, 110);
  if (c.elem === 'wind') spd = pct(spd, 110);
  if (c.elem === 'earth') hp = pct(hp, 110);
  if (c.elem === 'lightning') crit += 10;
  if (c.elem === 'gravity') def = pct(def, 110);
  if (s.hpM) hp = pct(hp, s.hpM);
  if (s.atkM) atk = pct(atk, s.atkM);
  if (s.spdM) spd = pct(spd, s.spdM);
  return { hp: Math.max(1, hp), atk: Math.max(1, atk), def, spd: Math.max(10, spd), crit, fx };
}
/** 전투력 (목록 정렬 · 권장 표시용) */
export const powerOf = (s: Spec): number => { const t = statsOf(s); return Math.floor(t.hp / 5) + t.atk * 3 + t.def * 2 + t.spd; };

/** 앞줄부터 세울 순서: 탱커 → 근접 → 빠른 → 제어 → 지원 → 원거리 */
const FRONT_ORDER: Role[] = ['tank', 'melee', 'fast', 'control', 'support', 'ranged'];
export const frontRank = (id: string): number => FRONT_ORDER.indexOf(CHAR[id].role);
const line = (list: Spec[]): Spec[] => list.slice().sort((a, b) => (a.boss ? -1 : 0) - (b.boss ? -1 : 0) || frontRank(a.c) - frontRank(b.c));
const foe = (c: string, lv: number, st = 1, hp: number = K.eHp, atk: number = K.eAtk): Spec => ({ c, st, lv, hpM: hp, atkM: atk });
const boss = (c: string, lv: number, hp: number = K.eHp, atk: number = K.eAtk, gm: Gm[] = []): Spec => ({ c, st: 1, lv, hpM: Math.floor((hp * K.bossHp) / 100), atkM: Math.floor((atk * K.bossAtk) / 100), boss: true, pas: true, ...(gm.length ? { gm } : {}) });

/** 전투의 규칙 (탑 10층마다 하나) */
export type Rule = '' | 'hard' | 'swift' | 'rage' | 'time' | 'dry';
export const RULES: Rule[] = ['hard', 'swift', 'rage', 'time', 'dry'];
export const RULE_NOTE: Record<Rule, string> = { '': '', hard: '단단한 적: 적 체력 1.5배', swift: '날쌘 적: 적 속도 1.4배', rage: '성난 보스: 보스 공격 1.4배', time: '턴 압박: 20턴 안에', dry: '메마른 땅: 회복 절반' };
/** limit = 턴 제한 (없으면 K.limit · 시간 규칙이면 20) — 주간 보스 */
export interface Fight { waves: Spec[][]; rule: Rule; boss: boolean; limit?: number; duel?: boolean }
const ruled = (s: Spec, rule: Rule): Spec => ({
  ...s,
  hpM: rule === 'hard' ? pct(s.hpM ?? 100, 150) : s.hpM,
  spdM: rule === 'swift' ? 140 : s.spdM,
  atkM: rule === 'rage' && s.boss ? pct(s.atkM ?? 100, 140) : s.atkM,
  ...(s.gm ? { gm: s.gm.map((g) => (g.add ? { ...g, add: g.add.map((x) => ruled(x, rule)) } : g)) } : {}),
});
const withRule = (waves: Spec[][], rule: Rule): Spec[][] => waves.map((w) => w.map((s) => ruled(s, rule)));

/**
 * 어려움 난이도 (PRD '어려움'). 같은 100 스테이지를 더 센 적으로: 적 레벨 61 … 89, 지역마다 hp · atk 배율(K.rHp · K.rAtk 자리),
 * 모든 적이 고유 능력을 쓰고 지역 특성(affix) 하나가 덧붙는다. 몬스터는 2단계 (4지역부터 3단계 — 필살기를 쓴다).
 * 배율은 하루씩 돌린 시뮬레이션으로 맞췄다: 보통을 다 깬 무렵의 팀이 1지역을 시작하고, 끝까지 키운 무과금 팀이 7지역 보스에 닿는다.
 */
export const HARD: { hp: number[]; atk: number[]; affix: { n: string; pas: Pas }[] } = {
  hp: [150, 160, 175, 178, 188, 195, 200, 238, 254, 267], atk: [400, 420, 460, 465, 490, 500, 508, 586, 618, 644],
  affix: [
    { n: '단단한 껍질', pas: { k: 'shield', v: 15 } },
    { n: '가시 덤불', pas: { k: 'thorns', v: 10 } },
    { n: '독니', pas: { k: 'onHit', st: ['poison'], p: 40 } },
    { n: '뜨거운 모래', pas: { k: 'onHit', st: ['burn'], p: 40 } },
    { n: '눈보라', pas: { k: 'first', v: 50 } },
    { n: '끓는 분노', pas: { k: 'rage' } },
    { n: '되받아치기', pas: { k: 'counter', p: 20 } },
    { n: '찌릿한 물살', pas: { k: 'onHit', st: ['shock'], p: 40 } },
    { n: '되살아나는 꽃', pas: { k: 'revive', v: 25 } },
    { n: '꿰뚫는 결정', pas: { k: 'pierce' } },
  ],
};
/** 어려움 스테이지의 적 레벨 = 권장 레벨 (지역 1 … 7: 61 … 80, 8 … 10: 81 … 89) */
export const hardLevel = (id: number): number => 60 + Math.ceil(((id + 1) * 2) / 7);
/**
 * 지옥 난이도 (PRD '지옥'). 어려움 위의 세 번째 단계: 적 레벨 91 … 110, 모든 적이 3단계에 고유 능력을 쓰고 지역 특성 둘이 덧붙는다.
 * 보스는 체력이 절반 아래로 내려가면 격노한다 (Spec.enr — 공격 +K.xEnrAtk%, 속도 +K.xEnrSpd%).
 * 배율은 하루씩 돌린 시뮬레이션으로 맞췄다: 어려움을 다 깬 무렵(100레벨 가까운 팀)이 1지역을 시작하고, 뒤 지역은 초월 · 전설 장비가 있어야 한다.
 */
export const HELL: { hp: number[]; atk: number[]; affix: { n: string; pas: Pas[]; tip: string }[] } = {
  hp: [280, 285, 290, 295, 300, 305, 310, 315, 320, 326], atk: [660, 670, 680, 690, 700, 708, 716, 724, 732, 742],
  affix: [
    { n: '강철 껍질', pas: [{ k: 'shield', v: 20 }, { k: 'immune', st: ['slow'] }], tip: '여러 번 치는 기술로 보호막부터 깨요' },
    { n: '가시 숲', pas: [{ k: 'thorns', v: 12 }, { k: 'mend', v: 3 }], tip: '독을 걸면 적의 회복이 절반이 돼요' },
    { n: '맹독 안개', pas: [{ k: 'onHit', st: ['poison'], p: 50 }, { k: 'dot', v: 50 }], tip: '회복 · 정화 캐릭터를 데려가요' },
    { n: '불타는 모래', pas: [{ k: 'onHit', st: ['burn'], p: 50 }, { k: 'vs', st: ['burn'], v: 20 }], tip: '회복을 챙기고 빨리 끝내요' },
    { n: '얼어붙은 바람', pas: [{ k: 'first', v: 60 }, { k: 'immune', st: ['stun'] }], tip: '적이 먼저 움직여요 · 앞줄을 튼튼하게' },
    { n: '끓어오르는 분노', pas: [{ k: 'rage' }, { k: 'critHeal', v: 5 }], tip: '약해진 적부터 빨리 쓰러뜨려요' },
    { n: '천공의 심판', pas: [{ k: 'counter', p: 25 }, { k: 'shield', v: 15 }], tip: '반격을 버틸 회복 · 한 방이 센 기술' },
    { n: '폭풍 해류', pas: [{ k: 'onHit', st: ['shock'], p: 50 }, { k: 'vs', st: ['wet', 'shock'], v: 20 }], tip: '땅 속성이 번개를 잘 버텨요' },
    { n: '영원한 봄', pas: [{ k: 'revive', v: 30 }, { k: 'mend', v: 4 }], tip: '독으로 회복을 줄이고, 두 번 쓰러뜨려요' },
    { n: '부서진 결정', pas: [{ k: 'pierce' }, { k: 'avenge', atk: 15 }], tip: '보호막은 통하지 않아요 · 회복으로 버텨요' },
  ],
};
export const hellLevel = (id: number): number => 90 + Math.ceil((id + 1) / 5);
/** 난이도: 0 보통 · 1 어려움 · 2 지옥 */
export type Tier = 0 | 1 | 2;
export const TIER_NAME = ['보통', '어려움', '지옥'];
export const tierLevel = (id: number, tier: number): number => (tier === 2 ? hellLevel(id) : tier === 1 ? hardLevel(id) : stageLevel(id));
/** 보스가 하는 일과 그에 맞서는 편성 (스테이지 준비 창의 한 줄 · 추천 편성이 조금 더 쳐 준다). pick = 맞서기 좋은 캐릭터 */
export const BOSS_HINT: Record<string, { does: string; tip: string; pick: string[] }> = {
  b_slime: { does: '쓰러져도 한 번 되살아난다', tip: '번개 · 땅 속성 추천', pick: ['k_lightning', 'k_earth', 'm_scorpion'] },
  b_treant: { does: '스스로 회복하고 가시로 되받아친다', tip: '독(회복 절반) · 불 속성 추천', pick: ['k_poison', 'k_fire', 'm_mushroom'] },
  b_serpent: { does: '독을 겹겹이 쌓는다', tip: '독을 지우는 물 기사 · 물방울 정령 추천', pick: ['k_water', 'm_droplet', 'm_mummy'] },
  b_sphinx: { does: '화상을 걸고, 불붙으면 더 세게 친다', tip: '화상을 지우는 물 속성 추천', pick: ['k_water', 'm_droplet', 'm_mummy'] },
  b_dragon: { does: '앞줄을 얼려 기절시키고, 기절한 적을 더 세게 친다', tip: '기절하지 않는 땅 기사 · 수호 갑옷 추천', pick: ['k_earth', 'm_armor', 'k_fire'] },
  b_fallen: { does: '체력이 낮아질수록 강해진다', tip: '빛 속성 · 보호막 추천', pick: ['k_light', 'b_guardian', 'k_water'] },
  b_tower: { does: '공격받으면 반격한다', tip: '자연 속성 · 회복 추천', pick: ['k_nature', 'k_water', 'b_treant'] },
  b_giant: { does: '치명타로 체력을 되찾는다', tip: '땅 · 자연 속성 추천', pick: ['k_earth', 'k_nature', 'm_sand_lizard'] },
  b_guardian: { does: '부하가 쓰러지면 보호막을 두른다', tip: '독 · 어둠 속성 추천', pick: ['k_poison', 'k_dark', 'b_serpent'] },
  b_sky: { does: '먼저 움직여 뒷줄을 끌어와 기절시킨다', tip: '번개 · 빛 속성, 땅 기사 추천', pick: ['k_lightning', 'k_light', 'k_earth'] },
  b_kraken: { does: '젖게 하고 묶은 뒤, 젖은 적을 더 세게 친다', tip: '땅 · 번개 속성 추천', pick: ['k_earth', 'k_lightning', 'b_giant'] },
  b_queen: { does: '턴마다 부하를 회복시키고 아군을 묶는다', tip: '독(회복 절반) · 불 속성 추천', pick: ['k_poison', 'k_fire', 'b_serpent'] },
  b_shade: { does: '보호막을 꿰뚫고 출혈을 건다', tip: '빛 · 물 속성과 회복 추천 (보호막은 통하지 않아요)', pick: ['k_light', 'k_water', 'b_queen'] },
};
/** 스테이지의 적 (PRD '한 지역의 구성'). diff = 난이도 (false · 0 보통, true · 1 어려움, 2 지옥) */
export function stageFight(id: number, diff: boolean | number = false): Fight {
  const tier = diff === true ? 1 : diff === false ? 0 : diff;
  const hard = tier === 1, hell = tier === 2;
  const r = stageRegion(id), n = stageNo(id), lv = tierLevel(id, tier);
  const own = REGIONS[r - 1].mobs;
  const prev = r > 1 ? REGIONS[r - 2].mobs : own;
  const pick = (i: number): string => own[(n + i) % 3];
  // 몬스터의 단계: 보통은 5지역부터 2단계, 8지역부터 3단계 (필살기를 쓴다) · 어려움은 2단계, 4지역부터 3단계 · 지옥은 늘 3단계
  const st = hell ? 3 : hard ? (r >= 4 ? 3 : 2) : r >= 8 ? 3 : r >= 5 ? 2 : 1;
  // 이 지역의 적 배율 (K.rHp · K.rAtk, 어려움은 HARD, 지옥은 HELL)
  const eh = hell ? HELL.hp[r - 1] : hard ? HARD.hp[r - 1] : K.rHp[r - 1], ea = hell ? HELL.atk[r - 1] : hard ? HARD.atk[r - 1] : K.rAtk[r - 1];
  const f = stageWaves(r, n, lv, st, eh, ea, prev, pick, stageGm(r, tier));
  // 어려움: 모든 적이 고유 능력을 쓰고, 지역 특성이 덧붙는다. 지옥: 지역 특성이 둘이고 보스가 격노한다
  // (보스가 불러내는 졸개도 같은 것을 받는다)
  const up = (s: Spec): Spec => {
    const x: Spec = hell ? { ...s, pas: true, ex: HELL.affix[r - 1].pas, ...(s.boss ? { enr: 1 } : {}) } : { ...s, pas: true, ex: [HARD.affix[r - 1].pas] };
    return x.gm ? { ...x, gm: x.gm.map((g) => (g.add ? { ...g, add: g.add.map(up) } : g)) } : x;
  };
  if (hard || hell) f.waves = f.waves.map((w) => w.map(up));
  return f;
}
function stageWaves(r: number, n: number, lv: number, st: number, eh: number, ea: number, prev: string[], pick: (i: number) => string, g: number): Fight {
  const mob = (c: string, l: number, t: number): Spec => foe(c, l, t, eh, ea);
  if (n === 10) return { boss: true, rule: '', waves: [line([mob(pick(0), lv, st), mob(pick(1), lv, st), mob(pick(2), lv, st)]), line([boss(REGIONS[r - 1].boss, lv, eh, ea, gimmicks(REGIONS[r - 1].boss, g, [mob(pick(0), lv, st), mob(pick(1), lv, st)])), mob(pick(1), lv, st), mob(pick(2), lv, st)])] };
  if (n === 5) {
    const big: Spec = { ...mob(pick(0), lv, st), hpM: Math.floor((eh * K.bigHp) / 100), atkM: Math.floor((ea * K.bigAtk) / 100), big: true, pas: true };
    return { boss: false, rule: '', waves: [line([mob(pick(1), lv, st), mob(pick(2), lv, st), mob(pick(0), lv, st)]), line([big, mob(pick(1), lv, st), mob(pick(2), lv, st)])] };
  }
  if (n < 5) {
    const a = n >= 3 ? 3 : 2;
    return { boss: false, rule: '', waves: [line(Array.from({ length: a }, (_, i) => mob(pick(i), lv, st))), line(Array.from({ length: a + 1 > 4 ? 4 : a + 1 }, (_, i) => mob(pick(i + 1), lv, st)))] };
  }
  // 6 ~ 9: 세 번 몰려오고 앞 지역 몬스터가 섞인다
  return { boss: false, rule: '', waves: [
    line([mob(pick(0), lv, st), mob(pick(1), lv, st), mob(prev[n % 3], lv, st)]),
    line([mob(pick(1), lv, st), mob(pick(2), lv, st), mob(prev[(n + 1) % 3], lv, st)]),
    line([mob(pick(2), lv, st), mob(pick(0), lv, st), mob(pick(1), lv, st), mob(prev[(n + 2) % 3], lv, st)]),
  ] };
}
/** 끝없는 탑 f층 (1 …): 5층마다 보스, 10층마다 규칙 */
export const towerLevel = (f: number): number => 12 + f * 4;
export const towerRule = (f: number): Rule => (f % 10 === 0 ? RULES[(f / 10 - 1) % RULES.length] : '');
/** 60층까지는 지역 1 … 7 의 보스 · 몬스터만, 그 위는 새 지역의 것도 나온다 */
const TOWER_NEW = 60;
export const towerBoss = (f: number): string => { const l = f > TOWER_NEW ? BOSSES : BOSSES0; return l[(f / 5 - 1) % l.length]; };
export function towerFight(f: number): Fight {
  const lv = towerLevel(f);
  const st = f >= 40 ? 3 : f >= 15 ? 2 : 1;
  // 40층부터는 몬스터도 고유 능력을 쓴다 (K.towerPas)
  const pool = f > TOWER_NEW ? MOBS : MOBS0;
  const m = (i: number): Spec => ({ ...foe(pool[(f * 7 + i * 3) % pool.length], lv, st), pas: f >= K.towerPas });
  const rule = towerRule(f);
  if (f % 5 === 0) return { boss: true, rule, waves: withRule([line([m(0), m(1), m(2)]), line([boss(towerBoss(f), lv, K.eHp, K.eAtk, gimmicks(towerBoss(f), towerGm(f), [m(5), m(6)])), m(3), m(4)])], rule) };
  return { boss: false, rule, waves: withRule([line([m(0), m(1), m(2)]), line([m(3), m(4), m(5), m(6)])], rule) };
}
/** 일일 던전: 0 골드 · 1 경험치 · 2 장비 */
export const DG = [
  { name: '골드 던전', boss: 'b_giant', days: [1, 4, 0], note: '골드' },
  { name: '경험치 던전', boss: 'b_guardian', days: [2, 5, 0], note: '경험치 물약' },
  { name: '장비 던전', boss: 'b_tower', days: [3, 6, 0], note: '강화석 · 장비' },
] as const;
export const dgLevel = (tier: number): number => tier * 8;
export function dgFight(kind: number, tier: number): Fight {
  const lv = dgLevel(tier);
  const st = tier >= 8 ? 3 : tier >= 4 ? 2 : 1;
  const m = (i: number): Spec => foe(MOBS0[(kind * 5 + tier * 3 + i * 4) % MOBS0.length], lv, st);
  return { boss: true, rule: '', waves: [line([m(0), m(1), m(2), m(3)]), line([boss(DG[kind].boss, lv), m(4), m(5)])] };
}

/** 하루 · 주: 하루는 한국 시각 새벽 5시(UTC+4시간의 날짜), 한 주는 월요일에 바뀐다 */
export const DAY_MS = 86_400_000;
export const dayOf = (ms: number): number => Math.floor((ms + 4 * 3_600_000) / DAY_MS);
/** 0 일 · 1 월 … 6 토 */
export const dowOf = (day: number): number => (((day + 4) % 7) + 7) % 7;
export const weekOf = (day: number): number => Math.floor((day + 3) / 7);
export const seasonOf = (week: number): number => Math.floor(week / 4);
/** 이번 주 픽업 보스 (10주에 한 바퀴) */
export const pickupOf = (week: number): string => BOSSES[((week % BOSSES.length) + BOSSES.length) % BOSSES.length];
