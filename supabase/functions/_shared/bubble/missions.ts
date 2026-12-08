/**
 * 시아보글 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('bubble')).
 * 판 통계는 bubble-finish 가 조각을 다시 돌리며 틱마다 사건(state.events)을 세어 사람마다 만든다 (MissionTally).
 * 조각마다 그 조각에서 늘어난 만큼을 bubble_finish_verified 의 p_stats(사람마다 하나씩 배열)로 넘기고 SQL 이 _mission_add('bubble') 로 더한다.
 * 판 수(runs) · 한 판 점수(score) 는 끝 조각에만. 둘이 하기: 'p' 가 붙은 사건은 그 사람만, 라운드 · 대장은 그때 판에 남아 있던(목숨이 있는) 사람만.
 * 점수 · 규칙에는 영향 없음 → BUBBLE_RULES 와 상관없다. 화면은 판 중 알림에 같은 셈을 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { GameEvent, GameState } from './types.ts';

/**
 * 판 통계 키 (사람마다):
 *   runs 끝낸 판 · kills 물리친 요괴(갇힌 요괴 터뜨림 · 특수 거품 · 십자가) · pops 터뜨린 거품 · chain 한 번에 터뜨린 요괴 수(하루 중 가장 큰 값) ·
 *   letters 모은 글자 거품 · eats 먹은 간식 · 아이템 · rounds 지나간 라운드 · bosses 쓰러뜨린 대장 · score 한 판 점수(하루 중 가장 큰 값)
 */
export const STAT_KEYS = ['runs', 'kills', 'pops', 'chain', 'letters', 'eats', 'rounds', 'bosses', 'score'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 한 라운드 ≈ 요괴 5~8마리 · 30~60초, 8라운드마다 대장전. 1지역(8라운드)을 깨면 요괴 50마리쯤
export const MISSIONS = makeTable<StatKey>('bubble', STAT_KEYS, ['chain', 'score'], [
  ['runs2', 0, 'runs', 2],
  ['kills20', 0, 'kills', 20],
  ['pops60', 0, 'pops', 60],
  ['rounds4', 0, 'rounds', 4],
  ['eats20', 0, 'eats', 20],
  ['runs4', 1, 'runs', 4],
  ['kills80', 1, 'kills', 80],
  ['chain3', 1, 'chain', 3],
  ['letters5', 1, 'letters', 5],
  ['rounds12', 1, 'rounds', 12],
  ['bosses1', 1, 'bosses', 1],
  ['kills200', 2, 'kills', 200],
  ['chain5', 2, 'chain', 5],
  ['rounds30', 2, 'rounds', 30],
  ['bosses3', 2, 'bosses', 3],
  ['score200k', 2, 'score', 200_000],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 끝내기`;
    case 'kills': return `요괴 ${fmt(n)}마리 물리치기`;
    case 'pops': return `거품 ${fmt(n)}개 터뜨리기`;
    case 'chain': return `요괴 ${fmt(n)}마리 한 번에 터뜨리기`;
    case 'letters': return `글자 거품 ${fmt(n)}개 모으기`;
    case 'eats': return `간식 · 아이템 ${fmt(n)}개 먹기`;
    case 'rounds': return `라운드 ${fmt(n)}개 지나가기`;
    case 'bosses': return `대장 ${fmt(n)}마리 쓰러뜨리기`;
    case 'score': return `한 판 ${fmt(n)}점`;
  }
});

const zero = (): MissionStats => ({ runs: 0, kills: 0, pops: 0, chain: 0, letters: 0, eats: 0, rounds: 0, bosses: 0, score: 0 });

/** 사람마다 판 통계를 센다: 틱마다 step 뒤에 add(state) (그 틱의 사건만 본다) */
export class MissionTally {
  readonly stats: MissionStats[];
  constructor(players: number) {
    this.stats = Array.from({ length: Math.max(1, Math.min(2, players)) }, zero);
  }
  add(s: GameState): void {
    for (const e of s.events) this.addEvent(e, s);
  }
  /** 사건 하나 (화면은 사건마다 이것을 부른다) */
  addEvent(e: GameEvent, s: GameState): void {
    const st = this.stats;
    const own = (p: number) => (p >= 0 && p < st.length ? st[p] : null);
    switch (e.t) {
      case 'pop': {
        const o = own(e.p);
        if (!o) break;
        o.kills += e.enemies;
        o.pops += e.bubbles;
        if (e.bubbles > 0) o.chain = Math.max(o.chain, e.enemies);
        break;
      }
      case 'special': { const o = own(e.p); if (o) o.pops++; break; }
      case 'crossKill': { const o = own(e.p); if (o) o.kills++; break; }
      case 'letter': { const o = own(e.p); if (o) o.letters++; break; }
      case 'eat': { const o = own(e.p); if (o) o.eats++; break; }
      case 'clear':
      case 'skip':
        s.players.forEach((p, i) => { if (p.mode !== 'out' && st[i]) st[i].rounds++; });
        break;
      case 'bossDown':
        s.players.forEach((p, i) => { if (p.mode !== 'out' && st[i]) st[i].bosses++; });
        break;
    }
  }
  /** 판 끝: 판 수 1 · 한 판 점수 (서버는 끝 조각에만) */
  finish(s: GameState): void {
    this.stats.forEach((o, i) => { o.runs = 1; o.score = Math.max(0, Math.floor(s.players[i]?.score ?? 0)); });
  }
}
