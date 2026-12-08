/**
 * 시아던전 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('dungeon')).
 * 판 통계는 dungeon-finish 가 조각을 다시 돌리며 틱마다 사건(state.events)을 세어 사람마다 만든다 (MissionTally).
 * 조각마다 그 조각에서 늘어난 만큼을 dungeon_finish_verified 의 p_stats(사람마다 하나씩 배열)로 넘기고 SQL 이 _mission_add('dungeon') 로 더한다.
 * 판 수(runs) 는 끝 조각에만. 둘이 하기: 'p' 가 붙은 사건(쓰러뜨림 · 레벨 · 피해)은 그 사람만, 장 깸 · 대장은 그때 판에 있던(나가지 않은) 사람만.
 * 관리자 모드 판은 SQL 이 세지 않는다. 점수 · 규칙에는 영향 없음 → DUNGEON_RULES 와 상관없다. 화면은 판 중 알림에 같은 셈을 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import { BOSSES } from './data/enemies.ts';
import type { GameEvent, GameState } from './types.ts';

/**
 * 판 통계 키 (사람마다):
 *   runs 끝낸 판 · kills 쓰러뜨린 요괴(마지막 한 방) · bosses 쓰러뜨린 대장(함께 있던 사람 모두) · chapters 깬 장 ·
 *   levels 오른 레벨 · damage 준 피해
 */
export const STAT_KEYS = ['runs', 'kills', 'bosses', 'chapters', 'levels', 'damage'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 봇 기준 (기사 8장 한 판 ≈ 34분): 요괴 334 · 대장 9 · 레벨 18 · 피해 32,000 — 한 장 ≈ 요괴 40 · 대장 1 · 레벨 2 · 피해 4,000 (아이들 게임이라 목표는 낮게)
export const MISSIONS = makeTable<StatKey>('dungeon', STAT_KEYS, [], [
  ['kills30', 0, 'kills', 30],
  ['chapters1', 0, 'chapters', 1],
  ['bosses1', 0, 'bosses', 1],
  ['levels2', 0, 'levels', 2],
  ['damage3k', 0, 'damage', 3000],
  ['kills100', 1, 'kills', 100],
  ['chapters3', 1, 'chapters', 3],
  ['bosses3', 1, 'bosses', 3],
  ['levels5', 1, 'levels', 5],
  ['damage10k', 1, 'damage', 10_000],
  ['runs1', 2, 'runs', 1],
  ['kills250', 2, 'kills', 250],
  ['chapters6', 2, 'chapters', 6],
  ['bosses6', 2, 'bosses', 6],
  ['damage25k', 2, 'damage', 25_000],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `한 판 끝까지 하기 (${fmt(n)}번)`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'bosses': return `대장 ${fmt(n)}마리 쓰러뜨리기`;
    case 'chapters': return `장 ${fmt(n)}개 깨기`;
    case 'levels': return `레벨 ${fmt(n)}번 올리기`;
    case 'damage': return `피해 ${fmt(n)} 주기`;
  }
});

const zero = (): MissionStats => ({ runs: 0, kills: 0, bosses: 0, chapters: 0, levels: 0, damage: 0 });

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
    const own = (p: number) => (Number.isInteger(p) && p >= 0 && p < st.length && s.players[p]?.mode !== 'gone' ? st[p] : null);
    const team = (f: (o: MissionStats) => void) => s.players.forEach((p, i) => { if (p.mode !== 'gone' && st[i]) f(st[i]); });
    switch (e.t) {
      case 'kill':
        { const o = own(e.p); if (o) o.kills++; }
        if (BOSSES[e.kind]) team((o) => o.bosses++);
        break;
      case 'hit': { const o = own(e.p); if (o) o.damage += Math.max(0, Math.floor(e.dmg) || 0); break; }
      case 'levelUp': { const o = own(e.p); if (o) o.levels++; break; }
      case 'clear': team((o) => o.chapters++); break;
    }
  }
  /** 판 끝: 판 수 1 (서버는 끝 조각에만, 판에 남아 있던 사람만) */
  finish(s: GameState): void {
    this.stats.forEach((o, i) => { if (s.players[i]?.mode !== 'gone') o.runs = 1; });
  }
}
