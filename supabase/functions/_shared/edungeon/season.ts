/** 시즌 · 신화 · 조합식의 숫자. 번호로 저장하므로(Item.w · season.got) 차례를 바꾸지 않는다: 새것은 맨 뒤에 */
import type { OptId, SlotId } from './data.ts';

// ── 시즌 ── 첫 시즌이 시작하는 때(월요일 새벽 5시, 한국 시간)와 길이. SQL 의 _edungeon_season 과 같다 (scripts/pg-edungeon.ts 가 본다)
export const SEASON = { at: Date.UTC(2026, 11, 27, 20), weeks: 8 } as const;
const LEN = SEASON.weeks * 7 * 86_400_000;
export const seasonOf = (now: number): number => Math.max(1, Math.floor((now - SEASON.at) / LEN) + 1);
export const seasonEnd = (n: number): number => SEASON.at + n * LEN;
/** 시즌의 힘: 넷이 차례로 돌아온다. 모든 캐릭터에게 */
export const TIDES: { n: string; d: string; c: string }[] = [
  { n: '별똥별의 시즌', d: '적 20마리를 쓰러뜨릴 때마다 별똥별이 쏟아진다', c: '#ffb45e' },
  { n: '붉은 달의 시즌', d: '처치할 때마다 피해 +3%, 스무 번까지 쌓인다', c: '#ff5a6a' },
  { n: '폭풍의 시즌', d: '5초마다 가까운 적 다섯에게 번개가 친다', c: '#8fc4ff' },
  { n: '서리의 시즌', d: '스킬을 쓰면 가까운 적이 얼어붙는다', c: '#9ff0ff' },
];
export const tideOf = (n: number): number => (Math.max(1, n) - 1) % TIDES.length;
/** 여정: 한 번씩만 받는 큰 목표 (시즌이 바뀌어도 그대로). 보상은 차례대로 커진다. 모두 받으면 조각이 신화 하나만큼 모인다 */
export type JourneyId = 'level' | 'elite' | 'boss' | 'depth' | 'clear0' | 'clear1' | 'clear2';
export const JOURNEY: { id: JourneyId; n: string; goal: number; shard: number }[] = [
  { id: 'level', n: '20레벨 달성', goal: 20, shard: 0 }, { id: 'elite', n: '정예 50마리 처치', goal: 50, shard: 0 }, { id: 'clear0', n: '보통 다섯 지역 클리어', goal: 5, shard: 5 },
  { id: 'level', n: '40레벨 달성', goal: 40, shard: 5 }, { id: 'depth', n: '끝없는 심연 10층', goal: 10, shard: 10 }, { id: 'boss', n: '보스 25마리 처치', goal: 25, shard: 10 },
  { id: 'clear1', n: '악몽 다섯 지역 클리어', goal: 5, shard: 15 }, { id: 'level', n: '60레벨 달성', goal: 60, shard: 15 }, { id: 'depth', n: '끝없는 심연 20층', goal: 20, shard: 20 },
  { id: 'clear2', n: '지옥 다섯 지역 클리어', goal: 5, shard: 30 }, { id: 'level', n: '80레벨 달성', goal: 80, shard: 40 }, { id: 'depth', n: '끝없는 심연 30층', goal: 30, shard: 50 },
];
export const journeyReward = (i: number) => ({ gold: 1000 * (i + 1) * (i + 2), dust: 20 * (i + 1), gem: Math.min(5, 1 + Math.floor(i / 2)), shard: JOURNEY[i].shard });

// ── 신화 ── 전설 위. 칸마다 하나씩, 전설의 고유 효과에 신화의 힘이 더 붙는다
export const MYTH: Record<SlotId, { n: string; d: string }> = {
  weapon: { n: '세계를 가른 날', d: '세 번째 공격마다 모두 꿰뚫는 거대한 칼날이 나아간다' },
  off: { n: '닫힌 하늘의 문', d: '10초마다 한 번, 피해를 완전히 막고 크게 폭발한다' },
  helm: { n: '왕의 별자리', d: '스킬을 쓸 때마다 10초 동안 피해 +8%, 다섯 번까지 쌓인다' },
  armor: { n: '죽지 않는 별', d: '쓰러질 피해를 받으면 3초 동안 무적이 되고 체력 절반을 되찾는다 (60초마다)' },
  gloves: { n: '만 번의 주먹', d: '기본 공격이 맞을 때마다 공격 속도 +4%, 열다섯 번까지 쌓인다' },
  belt: { n: '거인의 심장', d: '최대 체력 +20%, 1초마다 체력 1% 회복' },
  boots: { n: '별이 지는 길', d: '달리면 발자국마다 별똥별이 떨어진다' },
  neck: { n: '일곱 번째 하늘', d: '궁극기를 쓰면 다른 스킬을 모두 바로 다시 쓸 수 있다' },
  ring: { n: '끝없는 고리', d: '치명타 열 번마다 5초 동안 주는 피해 +50%' },
};
export const MYTHIC = {
  /** 보스가 직접 줄 확률(%): 보통 · 악몽 · 지옥. 심연은 이 깊이부터 층마다 조금씩 */ boss: [0, 0.3, 1], depth: 20, abyss: 0.4, abyssPer: 0.03, abyssMax: 2,
  /** 신화 조각: 보스가 주는 수 · 하나를 만드는 데 드는 수 · 신화를 분해하면 */ bits: [0, 1, 2], need: 200, back: 60, dust: 500,
  /** 하루(새벽 5시까지)에 판에서 받을 수 있는 조각 · 바로 떨어지는 신화의 수. 계정마다 (여정과 분해로 받는 조각은 세지 않는다) */ day: 100, dayDrop: 3,
} as const;

// ── 조합 ── 같은 등급 셋(영웅 → 전설은 다섯)을 섞어 한 등급 위로. 전설 셋은 새 전설로, 같은 세트 셋은 그 세트의 다른 조각으로
export const MIX_N = [3, 3, 3, 5, 3] as const;
/** 조합식: 정해진 보석을 녹여 장비에 힘을 새긴다. 희귀 이상이거나, 홈이 둘 이상 뚫렸으면 일반 · 고급 장비에도 된다 (rules.ts 의 canWord). 장비 하나에 하나 (다시 새기면 바뀐다) */
export const WORDS: { n: string; s: SlotId[]; gem: Record<string, number>; o: [OptId, number][] }[] = [
  { n: '여명', s: ['weapon'], gem: { fire3: 2, wind3: 1 }, o: [['atk', 12], ['crit', 4]] },
  { n: '돌풍', s: ['weapon', 'gloves'], gem: { wind3: 3 }, o: [['aspd', 8], ['cdmg', 15]] },
  { n: '밀물', s: ['armor', 'helm'], gem: { water3: 2, earth3: 1 }, o: [['hp', 15], ['dr', 3]] },
  { n: '산맥', s: ['off', 'belt', 'armor'], gem: { earth3: 3 }, o: [['dr', 5], ['hp', 6]] },
  { n: '네 원소', s: ['neck', 'ring'], gem: { fire3: 1, water3: 1, wind3: 1, earth3: 1 }, o: [['skill', 10], ['cdr', 3]] },
  { n: '먼 길', s: ['boots'], gem: { wind3: 2, water3: 1 }, o: [['speed', 6], ['mana', 15]] },
  { n: '황금 손', s: ['ring', 'belt', 'gloves'], gem: { earth3: 2, fire3: 1 }, o: [['gold', 40]] },
  { n: '종말', s: ['weapon'], gem: { fire5: 1, wind5: 1 }, o: [['atk', 22], ['cdmg', 30]] },
  { n: '영원', s: ['armor'], gem: { water5: 1, earth5: 1 }, o: [['hp', 25], ['dr', 6]] },
  { n: '일곱 별', s: ['neck'], gem: { fire5: 1, water5: 1, wind5: 1, earth5: 1 }, o: [['skill', 22], ['cdr', 6], ['area', 12]] },
];
