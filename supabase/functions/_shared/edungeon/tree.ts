/**
 * 스킬 트리와 능력치. 직업마다 노드 30개, 자리와 잇는 선은 모두 같고 이름 · 효과만 다르다.
 *   맨 위 = 기본 공격, 두 줄기 = 스킬 1 → 2 → 3 과 4 → 5 → 6 (3 · 6 이 궁극기), 그 아래 양옆 = 스킬마다 둘 중 하나만 고르는 강화,
 *   맨 왼쪽(공격) · 맨 오른쪽(생존) = 늘 켜져 있는 힘 셋과 맨 아래 비기 (비기도 둘 중 하나만)
 * 저장은 노드 차례대로 찍은 점수 (EdState.tree). 노드의 차례를 바꾸면 저장된 트리가 어긋난다. 새 노드는 맨 뒤에.
 */
import { ELEMS, ELEM_NAME, KNIGHTS, OPTS, type Elem, type OptId } from './data.ts';

/** 비기: 전투(sim/world.ts)에서 켜지는 효과 */
export type KeyId = 'ash' | 'phoenix' | 'freeze' | 'spring' | 'blades' | 'gust' | 'shatter' | 'thorns' | 'overload' | 'static' | 'echo' | 'drain';
export interface Node {
  n: string; d: string; x: number; y: number; /** 필요한 레벨 */ lv: number; max: number;
  kind: 'skill' | 'mod' | 'passive' | 'key';
  /** 처음부터 가진 등급 (기본 공격 · 첫 스킬) */ free: number;
  /** 먼저 찍을 노드와 등급 */ need: [number, number] | null;
  /** 함께 고를 수 없는 노드 */ not: number;
  /** 스킬 번호 · 갈래 */ i: number; j: number;
  o?: [OptId, number]; key?: KeyId;
}
type Pas = [string, OptId, number];
const PAS: Record<Elem, { l: [Pas, Pas, Pas]; r: [Pas, Pas, Pas]; k: [string, string, KeyId][] }> = {
  fire: { l: [['달군 칼날', 'atk', 2], ['잔불', 'status', 6], ['타오르는 집념', 'cdmg', 5]], r: [['두꺼운 갑주', 'hp', 3], ['불씨 순환', 'mana', 6], ['용암 피부', 'dr', 1.5]],
    k: [['재의 폭발', '화상에 걸린 적을 처치하면 폭발한다', 'ash'], ['불사조의 심장', '쓰러지면 층마다 한 번 체력 50%로 일어난다', 'phoenix']] },
  water: { l: [['거센 물살', 'skill', 3], ['퍼지는 물결', 'area', 3], ['차가운 분노', 'cdmg', 5]], r: [['생명의 물', 'hp', 3], ['맑은 정신', 'mana', 6], ['물의 장막', 'dr', 1.5]],
    k: [['얼어붙는 파도', '젖은 적에게 주는 피해 +25%', 'freeze'], ['마르지 않는 샘', '회복량 +40%, 넘친 회복은 보호막이 된다', 'spring']] },
  wind: { l: [['예리함', 'crit', 1], ['몰아치기', 'aspd', 2], ['급소 노리기', 'cdmg', 6]], r: [['가벼운 발', 'speed', 1], ['순풍', 'cdr', 1], ['흘려 막기', 'dr', 1.5]],
    k: [['바람의 칼날', '세 번째 공격이 바람 칼날 셋을 날린다', 'blades'], ['질풍', '스킬을 쓰면 4초 동안 공격 속도 +30%', 'gust']] },
  earth: { l: [['묵직함', 'atk', 2], ['넓은 울림', 'area', 3], ['땅의 힘', 'skill', 3]], r: [['바위 몸', 'hp', 4], ['단단한 피부', 'dr', 1.5], ['대지의 숨', 'mana', 6]],
    k: [['지각 변동', '기절하거나 지친 적에게 주는 피해 +40%', 'shatter'], ['가시 바위', '맞으면 주변에 바위 가시가 솟는다', 'thorns']] },
  lightning: { l: [['날 선 눈', 'crit', 1], ['빠른 손', 'aspd', 2], ['번개의 급소', 'cdmg', 6]], r: [['가벼운 걸음', 'speed', 1], ['흐르는 전기', 'mana', 6], ['번개 갑주', 'dr', 1.5]],
    k: [['과부하', '감전된 적에게서 튀는 번개가 둘로 늘고 피해가 두 배', 'overload'], ['정전기', '3초마다 가까이 온 적을 밀어내며 기절시킨다', 'static']] },
  dark: { l: [['어둠의 힘', 'skill', 3], ['번지는 어둠', 'area', 3], ['잔혹한 저주', 'cdmg', 5]], r: [['검은 피', 'hp', 3], ['마르지 않는 어둠', 'mana', 6], ['그림자 장막', 'dr', 1.5]],
    k: [['운석의 메아리', '운석이 떨어진 곁에 작은 운석 둘이 더 떨어진다', 'echo'], ['영혼 흡수', '저주에 걸린 적을 처치하면 체력 2% 회복', 'drain']] },
};
export const NODE = { basic: 0, s1: 3, s2: 8, s3: 13, mastery: 18, s4: 21, s5: 24, s6: 27 } as const;
/** 스킬 번호 → 노드 */
export const SKILL_NODE = [NODE.basic, NODE.s1, NODE.s2, NODE.s3, NODE.s4, NODE.s5, NODE.s6];
/** 스킬 번호 → 갈래 노드 둘 */
export const MOD_NODE: [number, number][] = [[2, 4], [7, 9], [12, 14], [17, 19], [22, 23], [25, 26], [28, 29]];
/** 끼우는 스킬 수 · 처음에 끼운 스킬 */
export const LOAD = 4;
export const LOAD0 = [1, 2, 3, 4];

function build(e: Elem): Node[] {
  const k = KNIGHTS[e], p = PAS[e], out: Node[] = [];
  const add = (x: number, y: number, lv: number, max: number, kind: Node['kind'], o: Partial<Node> & { n: string; d: string }) => out.push({ x, y, lv, max, kind, free: 0, need: null, not: -1, i: -1, j: -1, ...o });
  // 왼쪽 가지 = 스킬 1 → 2 → 3, 오른쪽 가지 = 스킬 4 → 5 → 6. 갈래는 제 스킬 바로 아래 양옆
  const skill = (i: number, y: number, lv: number, need: Node['need'], free = 0) => add(!i ? 2 : i < 4 ? 1 : 3, y, lv, 20, 'skill', { n: k.skills[i].n, d: k.skills[i].d, i, need, free });
  const mod = (i: number, j: number, y: number, lv: number) => add((!i ? 2 : i < 4 ? 1 : 3) + (j ? 0.5 : -0.5) * (i ? 1 : 1.3), y, lv, 1, 'mod', { n: k.skills[i].br[j].n, d: k.skills[i].br[j].d, i, j, need: [SKILL_NODE[i], 5], not: MOD_NODE[i][1 - j] });
  const pas = (side: 'l' | 'r', q: number, y: number, lv: number, need: Node['need']) => { const [n, o, v] = p[side][q]; add(side === 'l' ? 0 : 4, y, lv, 5, 'passive', { n, d: OPTS[o].n, o: [o, v], need }); };
  const key = (q: number, need: number, not: number) => add(q ? 4 : 0, 8, 30, 1, 'key', { n: p.k[q][0], d: p.k[q][1], key: p.k[q][2], need: [need, 5], not });
  skill(0, 0, 1, null, 1);
  pas('l', 0, 1, 2, [0, 1]); mod(0, 0, 1, 2); skill(1, 2, 1, [0, 1], 1); mod(0, 1, 1, 2); pas('r', 0, 1, 2, [0, 1]);
  pas('l', 1, 4, 6, [1, 3]); mod(1, 0, 3, 4); skill(2, 4, 3, [3, 2]); mod(1, 1, 3, 4); pas('r', 1, 4, 6, [5, 3]);
  pas('l', 2, 6, 14, [6, 3]); mod(2, 0, 5, 8); skill(3, 6, 8, [8, 2]); mod(2, 1, 5, 8); pas('r', 2, 6, 14, [10, 3]);
  key(0, 11, 20); mod(3, 0, 7, 18); add(2, 8, 18, 10, 'passive', { n: `${ELEM_NAME[e]}의 숙련`, d: OPTS.skill.n, o: ['skill', 2], need: [0, 5] }); mod(3, 1, 7, 18); key(1, 15, 16);
  // 나중에 더한 스킬 셋 (저장이 차례로 가리키므로 맨 뒤에)
  skill(4, 2, 4, [0, 1]); mod(4, 0, 3, 6); mod(4, 1, 3, 6);
  skill(5, 4, 10, [21, 2]); mod(5, 0, 5, 12); mod(5, 1, 5, 12);
  skill(6, 6, 16, [24, 2]); mod(6, 0, 7, 20); mod(6, 1, 7, 20);
  return out;
}
export const TREE = Object.fromEntries(ELEMS.map((e) => [e, build(e)])) as Record<Elem, Node[]>;
export const NODES = TREE.fire.length;
/** 추천대로 찍는 차례: [노드, 등급]. 갈래는 MOD(스킬 번호)로 적고 기사마다 PICK 이 고른다 */
const PICK: Record<Elem, number[]> = { fire: [1, 1, 1, 0, 1, 1, 0], water: [1, 0, 1, 0, 0, 1, 1], wind: [1, 0, 0, 1, 0, 1, 0], earth: [1, 1, 0, 0, 1, 1, 0], lightning: [1, 0, 1, 0, 0, 1, 1], dark: [1, 0, 0, 1, 1, 1, 0] };
/** 기사마다 어울리는 비기: 0 공격 · 1 생존 */
const KEY_PICK: Record<Elem, number> = { fire: 0, water: 1, wind: 1, earth: 0, lightning: 0, dark: 1 };
/** load: 끼운 스킬 넷. 끼운 것부터 올린다. 끼운 스킬은 배울 수 있게 되는 대로 먼저 한 점씩 (넷째가 4레벨에 열리는데 뒤로 밀려, 그동안 기본 공격 · 패시브만 권하던 것을 막는다).
 * 끼운 스킬 넷을 10등급까지 먼저 올리고 기본 공격 · 패시브 · 비기는 그 뒤에 (주인 결정 2026-12-29. 봇으로는 패시브를 사이사이 찍는 순서가 조금 덜 졌다) */
export function planOf(e: Elem, load: number[] = LOAD0): [number, number][] {
  const m = (i: number): [number, number] => [MOD_NODE[i][PICK[e][i]], 1], [a, b] = KEY_PICK[e] ? [[5, 10, 15, 20], [1, 6, 11]] : [[1, 6, 11, 16], [5, 10, 15]];
  const [x, y, z, u] = load, [p, q, r, s] = load.map((i) => SKILL_NODE[i]);
  return [[p, 2], [q, 1], [s, 1], [p, 3], [q, 2], [r, 1], [p, 5], m(x), [q, 5], m(y), [r, 5], m(z), [s, 5], m(u), [p, 10], [q, 10], [r, 10], [s, 10], [0, 5], m(0), [a[0], 3], [a[1], 3], [a[2], 5], [a[3], 1], [b[0], 3], [0, 10],
    [18, 10], [b[1], 3], [b[2], 5], [a[0], 5], [p, 20], [q, 20], [r, 20], [s, 20], [0, 20], [a[1], 5], [b[0], 5], [b[1], 5]];
}

// ── 능력치 ── 레벨마다 3점, 기사마다 따로 찍는다
export const STAT_PER_LV = 3;
/** 한 점마다 오르는 값(%) */
export const STATS: { n: string; v: [OptId, number][] }[] = [
  { n: '힘', v: [['atk', 0.5]] }, { n: '체력', v: [['hp', 0.8], ['dr', 0.05]] }, { n: '민첩', v: [['crit', 0.15], ['speed', 0.05]] }, { n: '지혜', v: [['skill', 0.6], ['mana', 0.5]] },
];
/** 추천 비율 [힘, 체력, 민첩, 지혜]: 제 직업의 무기 둘과 맞는 갈래 방어구의 필요 능력치(gear.ts q)를 채운다 */
export const STAT_PLAN: Record<Elem, number[]> = { fire: [8, 6, 3, 3], water: [5, 6, 1, 6], wind: [5, 3, 6, 2], earth: [7, 7, 3, 2], lightning: [5, 2, 6, 2], dark: [3, 3, 0, 8] };
