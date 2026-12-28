/**
 * 연습 판 (손잡고 따라 하는 첫 판) 이 지키는 것.
 *  1. 정해진 판: 정해진 씨앗 · 처음 덱 · AI 쉬움 → 첫 두 소환이 같은 유닛이라 곧바로 합치기를 배우고, 어떻게 두어도 첫 라운드를 이긴다.
 *  2. 차례: 판을 있는 그대로 보고 소환 → 한 번 더 → 합치기 → 더 소환 → 자리 잡기 → 상성 → 준비 완료 를 짚는다.
 *  3. 권하는 사람: 판을 해 본 흔적이 없는 계정 · 끝내거나 건너뛰지 않은 기기 · 저절로 권하는 환경에서만.
 *  4. 기록되지 않는다: ui/app.ts 의 '연습 판' 구역과 연습 판의 시작 · 끝은 서버에 판을 만들지도 끝을 보내지도 않는다 (글을 훑어서 지킨다).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { K, ROLE, STARTERS, UNIT, isDeck } from '../../../supabase/functions/_shared/hduel/data.ts';
import { applyInput, canMerge, canSummon, newMatch, previewRound, type Match } from '../../../supabase/functions/_shared/hduel/match.ts';
import { Battle } from '../../../supabase/functions/_shared/hduel/battle.ts';
import { Rng } from '../../../supabase/functions/_shared/hduel/rng.ts';
import { LESSON, LESSON_STEPS, lessonDeck, lessonRun, looksNew, offerLesson, pairOf, placeHint, plainMove, prepStep, type LessonSeen } from '../src/lesson.ts';

const start = (): Match => { const r = lessonRun(); return newMatch(r.seed, lessonDeck(), r.oppDeck, r.kind, r.level); };
const units = (m: Match): number[] => m.sides[0].board.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
/** 준비를 끝낸 판의 첫 라운드를 화면처럼 돌린다 (press = 응원을 누른 틱, −1 은 안 누름) */
function fight(m: Match, press: number): { winner: number; ticks: number } {
  const pre = previewRound(m);
  const b = new Battle(pre.setup, pre.seed, pre.cmd);
  while (!b.done) { if (b.tick === press) b.command(0); b.step(); b.events.length = 0; }
  const play = applyInput(m, b.cmd[0] > 0 ? ['r', b.cmd[0]] : ['r'])!;
  expect(play.result).toEqual(b.result());
  return { winner: play.result.winner, ticks: play.result.ticks };
}

describe('연습 판은 정해진 판이다', () => {
  it('처음 덱 · AI 쉬움 · 정해진 씨앗 (서버가 주는 판과 같은 모양)', () => {
    const r = lessonRun();
    expect(lessonDeck()).toEqual(STARTERS);
    expect(r.kind).toBe('easy');
    expect(r.seed).toBe(LESSON.seed);
    expect(r.level).toBe(0);
    expect(isDeck(r.oppDeck)).toBe(true);
    expect(lessonRun()).toEqual(r);
  });
  it('첫 소환과 둘째 소환이 같은 유닛이다 → 바로 합칠 수 있다', () => {
    const m = start();
    applyInput(m, ['s']);
    expect(pairOf(m.sides[0].board)).toBeNull();
    applyInput(m, ['s']);
    const pair = pairOf(m.sides[0].board);
    expect(pair).not.toBeNull();
    applyInput(m, ['m', pair![0], pair![1]]);
    expect(m.sides[0].board[pair![1]]).toMatchObject({ s: 2 });
    expect(units(m)).toHaveLength(1);
  });
  it('어떻게 두어도 첫 라운드를 이기고, 응원을 눌러 볼 틈이 있다', () => {
    const r = new Rng(20261228);
    for (let n = 0; n < 240; n++) {
      const m = start();
      applyInput(m, ['s']); applyInput(m, ['s']);
      const [a, z] = pairOf(m.sides[0].board)!;
      applyInput(m, n % 2 ? ['m', a, z] : ['m', z, a]);
      const greedy = n % 4 < 2;
      while (canSummon(m)) {
        applyInput(m, ['s']);
        for (let p = pairOf(m.sides[0].board); greedy && p; p = pairOf(m.sides[0].board)) applyInput(m, ['m', p[0], p[1]]);
      }
      // 아무렇게나 옮겨 본다 (합쳐지는 수도 섞인다)
      for (let k = r.int(7); k > 0; k--) { const us = units(m); const from = us[r.int(us.length)]; const to = (from + 1 + r.int(K.cells - 1)) % K.cells; applyInput(m, ['m', from, to]); }
      const seen = fight(m, n % 3 === 0 ? -1 : 50 + r.int(60));
      expect(seen.winner, `연습 판 ${n}`).toBe(0);
      expect(seen.ticks).toBeGreaterThan(100); // 안내는 50틱에 응원을 권한다
      expect(m.phase).toBe('prep');
      expect(m.sides[1].hearts).toBe(K.hearts - 1);
    }
  });
});

describe('차례 (prepStep): 판을 있는 그대로 보고 짚는다', () => {
  it('안내대로 두면 차례가 순서대로 나온다', () => {
    const m = start();
    const seen: LessonSeen = { placed: false, edge: false };
    const went: string[] = [];
    const at = (): string => { const s = prepStep(m, seen); if (went[went.length - 1] !== s) went.push(s); return s; };
    expect(at()).toBe('summon');
    applyInput(m, ['s']);
    expect(at()).toBe('again');
    applyInput(m, ['s']);
    expect(at()).toBe('merge');
    const p = pairOf(m.sides[0].board)!;
    applyInput(m, ['m', p[0], p[1]]);
    expect(at()).toBe('more');
    for (let guard = 0; guard < 20 && at() === 'more'; guard++) {
      const again = pairOf(m.sides[0].board);
      applyInput(m, again ? ['m', again[0], again[1]] : ['s']);
    }
    expect(canSummon(m)).toBe(false);
    expect(at()).toBe('place');
    const hint = placeHint(m.sides[0].board)!;
    expect(plainMove(m.sides[0].board, hint[0], hint[1])).toBe(true);
    applyInput(m, ['m', hint[0], hint[1]]);
    seen.placed = true;
    expect(at()).toBe('edge');
    seen.edge = true;
    expect(at()).toBe('ready');
    expect(went).toEqual(LESSON_STEPS);
  });
  it('합치지 않고 다른 것을 해도 합치기를 계속 짚는다 · 합칠 것이 없으면 소환을 짚는다', () => {
    const m = start();
    const seen: LessonSeen = { placed: false, edge: false };
    applyInput(m, ['s']); applyInput(m, ['s']);
    const [a] = pairOf(m.sides[0].board)!;
    const empty = m.sides[0].board.findIndex((c) => !c);
    applyInput(m, ['m', a, empty]); // 합치지 않고 옮기기만 했다
    expect(prepStep(m, seen)).toBe('merge');
    // 다른 판: 같은 유닛이 안 나온 채로 마나가 남았으면 한 번 더
    const o = newMatch(1, STARTERS, lessonRun().oppDeck, 'easy');
    applyInput(o, ['s']);
    for (let guard = 0; guard < 6 && !pairOf(o.sides[0].board) && canSummon(o); guard++) { expect(prepStep(o, seen)).toBe('again'); applyInput(o, ['s']); }
  });
  it('자리 잡기의 짚는 수: 튼튼한 유닛은 앞줄(열 2)로, 쏘는 유닛은 맨 뒷줄(열 0)로', () => {
    const tank = STARTERS.find((u) => !ROLE[UNIT[u].role].ranged)!;
    const shooter = STARTERS.find((u) => ROLE[UNIT[u].role].ranged)!;
    const board = (cells: Record<number, string>) => Array.from({ length: K.cells }, (_, i) => (cells[i] ? { u: cells[i], s: 1 } : null));
    expect(placeHint(board({ 3: tank }))).toEqual([3, 5]);
    expect(placeHint(board({ 5: tank, 4: shooter }))).toEqual([4, 3]);
    expect(placeHint(board({ 2: tank, 5: tank, 8: tank, 7: shooter }))).toEqual([7, 6]);
    expect(placeHint(board({}))).toBeNull();
    const done = board({ 5: tank, 3: shooter });
    const hint = placeHint(done)!; // 이미 잘 섰어도 옮겨 볼 한 수는 준다
    expect(done[hint[0]]).not.toBeNull();
    expect(canMerge(done, hint[0], hint[1])).toBe(false);
  });
});

describe('누구에게 권하나 (offerLesson)', () => {
  const fresh = { wins: 0, rated: 0, rating: 1000, tower: 0, units: STARTERS.slice(), mastery: {} };
  it('처음 온 계정 · 처음인 기기 · 저절로 권하는 환경에서만', () => {
    expect(offerLesson(fresh, {}, true)).toBe(true);
    expect(offerLesson(fresh, {}, false)).toBe(false); // 테스트 모드 (?local=1): E2E 가 첫 화면에서 대결 시작을 바로 누른다
    expect(offerLesson(fresh, { tutor: true }, true)).toBe(false); // 끝냈거나 건너뛰었다
    expect(offerLesson(fresh, { cheer: true }, true)).toBe(false); // 이 기기에서 판을 해 봤다
  });
  it('판을 해 본 흔적이 있는 계정에는 권하지 않는다', () => {
    expect(looksNew(fresh)).toBe(true);
    for (const played of [{ wins: 1 }, { rated: 1 }, { rating: 990 }, { tower: 1 }, { units: [...STARTERS, 'k_dark'] }, { mastery: { k_fire: 1 } }]) {
      expect(looksNew({ ...fresh, ...played }), JSON.stringify(played)).toBe(false);
      expect(offerLesson({ ...fresh, ...played }, {}, true)).toBe(false);
    }
  });
});

describe('연습 판은 기록되지 않는다 (ui/app.ts)', () => {
  const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = src.indexOf('// ---------- 연습 판 ----------');
  const to = src.indexOf('// ----------', from + 10);
  const part = src.slice(from, to);
  const code = part.split('\n').map((l) => l.replace(/^\s*(\/\/|\/\*\*|\*).*$/, '')).join('\n');

  it('구역이 있고 연습 판의 함수들이 그 안에 있다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    for (const f of ['pressStart', 'askLesson', 'startLesson', 'lessonSpot', 'lessonTick', 'lessonRoundEnd', 'lessonResult', 'lessonExit', 'lessonSkip']) expect(part, f).toContain(`function ${f}(`);
  });
  it('구역은 서버에서 읽기 하나 (api.replays: 해 본 계정인지) 만 쓰고, 저장 · 끝 기록 · 미션 · 내 정보 고치기를 쓰지 않는다', () => {
    const used = new Set([...code.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(['kind', 'replays']);
    for (const banned of [/\bfinish\(/, /\bkeep\(/, /\bflush\(/, /localStorage/, /\bfetch\(/, /\bPENDING\b/, /\bmis\b/, /\bprofile\s*=/, /\bprofile\.\w+\s*=/, /\bcountUp\(/, /sfx\('coin'\)/, /\bgotUnits\(/, /\bpickUnit\(/]) expect(code, String(banned)).not.toMatch(banned);
  });
  it('연습 판의 시작은 서버에 판을 만들지 않는다 · 끝은 보내기 전에 갈라진다', () => {
    const begin = src.slice(src.indexOf('async function startMatch('), src.indexOf('const mvp = new Map'));
    expect(begin).toMatch(/if \(lesson\) run = lessonRun\(\);\n\s*else \{\n\s*if \(!\(await flush\(\)\)\) throw new Error\('network'\);\n\s*run = await api\.start\(deck, opp, target\?\.id\);\n\s*\}/);
    expect(begin.match(/api\.start\(/g)?.length).toBe(1);
    expect(begin).toContain('if (!lesson) profile.deck = deck.slice();');
    // 판의 끝: 다시 보기 다음 줄에서 연습 판이 갈라진다 (그 아래의 보관 · 서버 호출에 닿지 않는다)
    expect(src).toMatch(/async function finish\(\): Promise<void> \{\n\s*if \(replay\) return;\n.*\n\s*if \(tutor\) return lessonResult\(\);/);
    // 연습 판은 startLesson 으로만 켠다
    expect(src.match(/wantLesson = true/g)?.length).toBe(1);
    expect(part).toContain('wantLesson = true');
  });
  it('첫 화면을 가리지 않는다: 권하는 창은 대결 시작을 누른 뒤에만, 테스트 모드에서는 &tutor=1 일 때만', () => {
    expect(src).toContain("$('startBtn').addEventListener('click', () => { void pressStart(); });");
    expect(part).toContain("const LESSON_AUTO = params.get('tutor') === '1' || (api.kind === 'supabase' && params.get('tutor') !== '0');");
    expect(code.match(/\baskLesson\(/g)?.length).toBe(2); // 만든 곳 + pressStart
    expect(code.match(/coach\.show\(/g) ?? []).toHaveLength(0); // 가림막은 판을 연 뒤 startMatch 가 켠다
    expect(src.match(/coach\.show\(/g)?.length).toBe(1);
  });
  it('정해진 글자 · 단추', () => {
    for (const s of ['연습 판 시작', '건너뛰고 바로 대결', '연습 끝!', '대결하러 가기', '이 판 끝까지 해 보기', '연습 판이라 기록되지 않아요', "'게임 방법' 에서 다시 할 수 있어요"]) expect(part, s).toContain(s);
    expect(src).toContain('연습 판 다시 하기</button>');
    const coach = readFileSync(new URL('../src/ui/coach.ts', import.meta.url), 'utf8');
    expect(coach).toContain('id="tutorSkip">건너뛰기</button>');
    expect(coach).not.toMatch(/localStorage|\bfetch\(|api\./);
    const lesson = readFileSync(new URL('../src/lesson.ts', import.meta.url), 'utf8');
    expect([...lesson.matchAll(/from '([^']+)'/g)].map((m) => m[1])).toEqual(['../../../supabase/functions/_shared/hduel/data.ts', '../../../supabase/functions/_shared/hduel/match.ts']);
  });
});
