/**
 * 다시 보기 (끝난 내 판을 다시 돌려 본다 — 보기만 한다) 가 지키는 것 셋.
 *  1. 그대로: 화면이 쓰는 ReplayFeeder 에 기록을 넣으면 판을 둘 때와 똑같은 판 · 똑같은 전투가 된다.
 *  2. 아니면 안 보여 준다: 규칙 번호가 다르거나 없는 판 · 기록이 어긋난 판 · 적힌 결과와 다른 판은 canReplay 가 막는다.
 *  3. 기록되지 않는다: ui/app.ts 의 '다시 보기' 구역은 기록 · 보상 · 저장 쪽 함수를 하나도 부르지 않고,
 *     그 함수들은 다시 보는 중이면 첫 줄에서 돌아간다 (구역의 글을 훑어서 지킨다: games/war/tests/drills.test.ts 와 같은 방식).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HDUEL_RULES, K, STARTERS, UNIT_IDS, type OppKind } from '../../../supabase/functions/_shared/hduel/data.ts';
import { MAX_LOG, aiDeck, applyInput, botInputs, newMatch, previewRound, type Input } from '../../../supabase/functions/_shared/hduel/match.ts';
import { Battle, type BattleResult } from '../../../supabase/functions/_shared/hduel/battle.ts';
import { Rng } from '../../../supabase/functions/_shared/hduel/rng.ts';
import { ReplayFeeder, canReplay, cleanReplay, cleanReplayRow, type ReplayData } from '../src/replay.ts';

interface Shown { result: BattleResult; cmd: [number, number]; events: string }
/** 전투 하나를 화면처럼 한 틱씩 끝까지 돌린다 (press = 그 틱에 응원을 누른다 · −1 은 안 누른다) */
function showBattle(b: Battle, press = -1): Shown {
  let events = '';
  while (!b.done) {
    if (b.tick === press) b.command(0);
    b.step();
    events += JSON.stringify(b.events);
    b.events.length = 0;
  }
  return { result: b.result(), cmd: [b.cmd[0], b.cmd[1]], events };
}
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * 화면이 판을 두는 방식 그대로 한 판을 둔다 (ui/app.ts act · afterBattle):
 * 준비 입력은 바로 넣고, 준비 완료는 previewRound 의 전투를 끝까지 보여 준 뒤 ['r'] 또는 ['r', 응원 틱] 을 넣는다.
 */
function record(seed: number, deck: string[], kind: OppKind, level = 0, oppDeck = aiDeck(seed, kind)) {
  const m = newMatch(seed, deck, oppDeck, kind, level);
  const r = new Rng(seed ^ 0x5555);
  const log: Input[] = [];
  const shown: Shown[] = [];
  for (let g = 0; g < 40 && m.phase !== 'over'; g++) {
    // 내 준비는 봇이 사본에서 정한다 (준비 완료는 아래에서 화면처럼 넣는다)
    for (const input of botInputs(copy(m), r)) {
      if (input[0] !== 'r') { applyInput(m, input); log.push(input); continue; }
      const pre = previewRound(m);
      const seen = showBattle(new Battle(pre.setup, pre.seed, pre.cmd), m.round % 3 === 0 ? -1 : 30 + r.int(160));
      const ready: Input = seen.cmd[0] > 0 ? ['r', seen.cmd[0]] : ['r'];
      const play = applyInput(m, ready);
      expect(play?.result).toEqual(seen.result); // 화면 규칙: 보여 준 전투가 판에 들어간 전투다
      log.push(ready);
      shown.push(seen);
    }
  }
  expect(m.phase).toBe('over');
  const data: ReplayData = { seed, deck: deck.slice(), oppDeck: oppDeck.slice(), kind, level, log: copy(log), oppName: '', rules: HDUEL_RULES, winner: m.winner ?? -2, rounds: m.round };
  return { m, log, shown, data };
}

/** 화면이 다시 보기를 돌리는 방식 그대로 (ui/app.ts repStep · repBattleEnd): 전투 걸음은 그 전투를 끝까지 보여 준 뒤 commit */
function watch(d: ReplayData) {
  const feed = new ReplayFeeder(d);
  const shown: Shown[] = [];
  let steps = 0;
  for (let guard = 0; guard <= MAX_LOG; guard++) {
    const st = feed.next();
    if (st.k === 'end') break;
    steps++;
    if (st.k !== 'battle') continue;
    const seen = showBattle(new Battle(st.pre.setup, st.pre.seed, st.pre.cmd));
    expect(feed.commit().result).toEqual(seen.result);
    shown.push(seen);
  }
  return { feed, shown, steps };
}

const CASES: { seed: number; kind: OppKind; level: number; deck: string[] }[] = [];
for (let i = 1; i <= 14; i++) {
  const kind = (['normal', 'hard', 'easy', 'saved', 'friend', 'tower'] as OppKind[])[i % 6];
  const all = new Rng(i * 31).shuffle(UNIT_IDS);
  CASES.push({ seed: (i * 2654435761) >>> 0, kind, level: kind === 'tower' ? 1 + (i % 20) : 0, deck: i % 2 ? STARTERS.slice() : all.slice(0, K.deck) });
}

describe('다시 보기: 기록을 다시 돌리면 그 판 그대로다', () => {
  const runs = CASES.map((c) => ({ c, ...record(c.seed, c.deck, c.kind, c.level, c.kind === 'saved' || c.kind === 'friend' ? aiDeck(c.seed ^ 77, 'hard') : undefined) }));

  it('시험 판들이 입력의 갈래를 다 지난다 (소환 · 합치기 · 골라 소환 · 강화 · 응원을 쓴 판과 안 쓴 판)', () => {
    const all = runs.flatMap((x) => x.log);
    for (const k of ['s', 'm', 'p', 'b']) expect(all.some((i) => i[0] === k), k).toBe(true);
    expect(all.some((i) => i[0] === 'r' && i.length === 2)).toBe(true);
    expect(all.some((i) => i[0] === 'r' && i.length === 1)).toBe(true);
    expect(runs.some((x) => x.m.stats.merges > 0)).toBe(true);
    expect(new Set(runs.map((x) => x.m.winner)).size).toBeGreaterThan(1);
  });
  it('같은 걸음 수로 끝까지 가고, 끝난 판이 판을 둘 때의 판과 한 글자도 다르지 않다', () => {
    for (const x of runs) {
      expect(canReplay(x.data), `seed ${x.c.seed}`).toBe(true);
      const w = watch(x.data);
      expect(w.steps).toBe(x.log.length);
      expect(w.feed.match).toEqual(x.m);
      expect(w.feed.match.winner).toBe(x.data.winner);
      expect(w.feed.match.round).toBe(x.data.rounds);
      expect(w.feed.next()).toEqual({ k: 'end' });
    }
  });
  it('다시 보여 주는 전투가 판을 둘 때 본 전투와 사건 하나까지 같다 (응원을 쓴 틱도)', () => {
    for (const x of runs) {
      const w = watch(x.data);
      expect(w.shown.length).toBe(x.shown.length);
      for (let i = 0; i < w.shown.length; i++) {
        expect(w.shown[i].cmd).toEqual(x.shown[i].cmd);
        expect(w.shown[i].result).toEqual(x.shown[i].result);
        expect(w.shown[i].events).toBe(x.shown[i].events);
      }
    }
  });
  it('준비 걸음은 넣기 전의 내 판을 같이 준다 (새로 선 유닛을 그릴 재료) · 받은 기록은 건드리지 않는다', () => {
    const x = runs[0];
    const before = copy(x.data);
    const feed = new ReplayFeeder(x.data);
    const live = newMatch(x.data.seed, x.data.deck, x.data.oppDeck, x.data.kind, x.data.level);
    let i = 0;
    for (;;) {
      const board = live.sides[0].board.map((c) => (c ? `${c.u}${c.s}` : ''));
      const st = feed.next();
      if (st.k === 'end') break;
      if (st.k === 'battle') { feed.commit(); applyInput(live, x.log[i++]); continue; }
      expect(st.input).toEqual(x.log[i]);
      expect(st.before).toEqual(board);
      applyInput(live, x.log[i++]);
    }
    expect(i).toBe(x.log.length);
    expect(x.data).toEqual(before);
    expect(feed.match).toEqual(live);
  });
  it('전투를 판에 넣기 전에는 다음 걸음으로 못 가고, 보여 준 전투가 없으면 넣을 수 없다', () => {
    const feed = new ReplayFeeder(runs[0].data);
    expect(() => feed.commit()).toThrow();
    let st = feed.next();
    while (st.k === 'prep') st = feed.next();
    expect(st.k).toBe('battle');
    expect(() => feed.next()).toThrow();
    feed.commit();
    expect(() => feed.commit()).toThrow();
  });
  it('서버가 준 모양 (hduel_replay_get) 을 다듬어도 같은 판이다: 상대 덱이 없으면 씨앗에서 만든 AI 덱', () => {
    const x = runs.find((r) => r.c.kind === 'hard')!;
    const d = cleanReplay({ id: 'a', seed: x.c.seed, deck: x.c.deck, kind: 'hard', oppDeck: null, oppName: null, level: 0, log: copy(x.log), rules: HDUEL_RULES, winner: x.m.winner, rounds: x.m.round, at: '2026-12-25T05:00:00+00:00' })!;
    expect(d).toEqual(x.data);
    expect(canReplay(d)).toBe(true);
    const t = runs.find((r) => r.c.kind === 'tower')!;
    expect(cleanReplay({ ...t.data, oppDeck: null })).toEqual(t.data);
    const s = runs.find((r) => r.c.kind === 'saved')!;
    expect(cleanReplay({ ...s.data, oppName: '겨룬 사람' })).toEqual({ ...s.data, oppName: '겨룬 사람' });
  });
});

describe('다시 보기: 그대로가 아니면 보여 주지 않는다', () => {
  const base = record(424242, STARTERS, 'normal');
  const d = base.data;
  it('지금 규칙으로 시작한 판만 (다른 번호 · 번호 없음은 안 된다)', () => {
    expect(canReplay(d)).toBe(true);
    for (const rules of [null, HDUEL_RULES - 1, HDUEL_RULES + 1, 0, Number.NaN]) expect(canReplay({ ...d, rules }), String(rules)).toBe(false);
    expect(canReplay({ ...d, rules: String(HDUEL_RULES) as unknown as number })).toBe(false);
  });
  it('적혀 있는 결과와 다시 돌린 결과가 다르면 안 된다', () => {
    expect(canReplay({ ...d, winner: d.winner === 0 ? 1 : 0 })).toBe(false);
    expect(canReplay({ ...d, winner: -2 })).toBe(false);
    expect(canReplay({ ...d, rounds: d.rounds + 1 })).toBe(false);
    expect(canReplay({ ...d, rounds: 0 })).toBe(false);
  });
  it('어긋난 기록은 안 된다 (끝나지 않은 판 · 끝난 뒤의 입력 · 없는 입력 · 너무 긴 기록 · 기록이 아닌 것) — 던지지 않고 false', () => {
    expect(canReplay({ ...d, log: d.log.slice(0, -1) })).toBe(false);
    expect(canReplay({ ...d, log: [...d.log, ['s'] as Input] })).toBe(false);
    expect(canReplay({ ...d, log: [] })).toBe(false);
    expect(canReplay({ ...d, log: [['x'] as unknown as Input, ...d.log] })).toBe(false);
    expect(canReplay({ ...d, log: [null as unknown as Input] })).toBe(false);
    expect(canReplay({ ...d, log: 'abc' as unknown as Input[] })).toBe(false);
    expect(canReplay({ ...d, log: new Array(MAX_LOG + 1).fill(['s']) })).toBe(false);
    const moved = copy(d.log);
    const at = moved.findIndex((i) => i[0] === 's');
    moved.splice(at, 1);
    expect(() => canReplay({ ...d, log: moved })).not.toThrow();
  });
  it('덱 · 상대 · 단계가 맞지 않으면 안 된다', () => {
    expect(canReplay({ ...d, deck: d.deck.slice(0, 4) })).toBe(false);
    expect(canReplay({ ...d, deck: [...d.deck.slice(0, 4), 'nobody'] })).toBe(false);
    expect(canReplay({ ...d, oppDeck: [] })).toBe(false);
    expect(canReplay({ ...d, kind: 'boss' as OppKind })).toBe(false);
    expect(canReplay({ ...d, level: -1 })).toBe(false);
    expect(canReplay({ ...d, level: 1.5 })).toBe(false);
  });
  it('다듬기: 다시 돌릴 재료가 빠진 자료는 null, 저장된 덱 대결의 덱이 이상하면 그대로 두어 canReplay 가 막는다', () => {
    for (const raw of [null, undefined, 1, 'x', {}, { ...d, seed: '1' }, { ...d, log: null }, { ...d, kind: 'toString' }, { ...d, kind: 7 }]) expect(cleanReplay(raw)).toBeNull();
    const odd = cleanReplay({ ...d, kind: 'saved', oppDeck: ['nobody'] })!;
    expect(odd.oppDeck).toEqual([]);
    expect(canReplay(odd)).toBe(false);
    expect(cleanReplay({ ...d, rules: undefined })!.rules).toBeNull();
    expect(canReplay(cleanReplay({ ...d, rules: undefined })!)).toBe(false);
  });
  it('목록의 한 줄: 번호 없는 판은 rules null (화면이 이전 버전으로 보여 준다), 모르는 상대 종류 · id 없는 줄은 버린다', () => {
    expect(cleanReplayRow({ id: 'r1', kind: 'tower', oppName: null, level: 7, winner: 0, rounds: 4, at: '2026-12-25T05:00:00+00:00', rules: HDUEL_RULES }))
      .toEqual({ id: 'r1', kind: 'tower', oppName: '', level: 7, winner: 0, rounds: 4, at: '2026-12-25T05:00:00+00:00', rules: HDUEL_RULES });
    expect(cleanReplayRow({ id: 'r2', kind: 'saved', oppName: '누구', level: 0, winner: 1, rounds: 3, at: 'x', rules: null })?.rules).toBeNull();
    expect(cleanReplayRow({ id: 'r3', kind: 'normal' })).toEqual({ id: 'r3', kind: 'normal', oppName: '', level: 0, winner: -1, rounds: 0, at: '', rules: null });
    for (const raw of [null, {}, { id: '', kind: 'normal' }, { id: 'a', kind: 'boss' }, { id: 5, kind: 'normal' }]) expect(cleanReplayRow(raw)).toBeNull();
  });
});

describe('다시 보기는 기록 · 보상 길에 닿지 않는다 (ui/app.ts 다시 보기 구역)', () => {
  const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = src.indexOf('// ---------- 다시 보기 ----------');
  const to = src.indexOf('// ----------', from + 10);
  const part = src.slice(from, to);
  /** 주석을 뺀 구역 (부르는 것만 본다) */
  const code = part.split('\n').map((l) => l.replace(/^\s*(\/\/|\/\*\*|\*).*$/, '')).join('\n');

  it('구역이 있고 다시 보기의 함수들이 그 안에 있다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    for (const f of ['openReplays', 'loadReplay', 'watchReplay', 'repBegin', 'repStep', 'repBattleEnd', 'repEnd', 'repExit']) expect(part, f).toContain(`function ${f}(`);
    // 구역 밖에는 다시 보기를 돌리는 코드가 없다 (판을 만드는 ReplayFeeder 는 구역 안에서만)
    expect(src.slice(0, from) + src.slice(to)).not.toMatch(/new ReplayFeeder|\.feed\.(next|commit)\(/);
  });
  it('판을 기록하거나 보상을 주는 함수 · 판 진행 · 저장 · 미션 · 내 정보를 하나도 쓰지 않는다', () => {
    for (const banned of [
      /\bfinish\(/, /\bkeep\(/, /\bflush\(/, /\bact\(/, /\bafterBattle\(/, /\bstartMatch\(/, /\bchooseSummon\(/, /\bchooseBoost\(/, /\bpickUnit\(/,
      /localStorage/, /sessionStorage/, /indexedDB/, /\bfetch\(/, /\blog\b/, /\brun\b/, /\bprofile\b/, /\bmis\b/, /\bdeck\s*=/, /\bPENDING\b/,
      /\bconfetti\(/, /\bcountUp\(/, /sfx\('(coin|levelup|hurt)'\)/, /승리!|패배/,
    ]) expect(code, String(banned)).not.toMatch(banned);
  });
  it('서버에서는 읽기 둘만 쓴다: api.replays · api.replay', () => {
    const used = new Set([...code.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(['replay', 'replays']);
  });
  it('보여 주기 전에 기록을 다시 돌려 본다 (canReplay 는 watchReplay 의 첫머리 · 판을 그리는 repBegin 은 그 뒤와 한 번 더에서만)', () => {
    const body = part.slice(part.indexOf('async function watchReplay('), part.indexOf('function repBegin('));
    expect(body).toMatch(/if \(busy \|\| replay \|\| match\) return false;\n\s*if \(!canReplay\(d\)\) \{ showToast\('이 판은 다시 볼 수 없어요', 2600\); return false; \}/);
    expect(body.indexOf('canReplay(d)')).toBeLessThan(body.indexOf('makeBoard()'));
    expect(body.indexOf('canReplay(d)')).toBeLessThan(body.indexOf('repBegin(d, back)'));
    expect(code.match(/\brepBegin\(/g)?.length).toBe(3); // 만든 곳 · watchReplay · 끝 창의 '한 번 더'
    expect(code.match(/\bwatchReplay\(/g)?.length).toBe(2); // 만든 곳 · 목록에서 고른 판 (결과 창의 단추는 구역 밖)
  });
  it('정해진 글자', () => {
    for (const s of ['🎬 지난 판 다시 보기', '이전 버전', '아직 다시 볼 판이 없어요', '불러오지 못했어요', '이 판은 다시 볼 수 없어요', '다시 보기 끝', '한 번 더', '나가기']) expect(part, s).toContain(s);
    expect(src).toContain('>🎬 다시 보기</button>');
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<b id="repLabel">다시 보기 — 기록되지 않아요</b>');
    expect(html).toMatch(/<button class="btn" id="replayBtn" type="button">🎬 지난 판 다시 보기<\/button>/);
    for (const id of ['repPause', 'repSpeed', 'repExit', 'startBtn', 'summonBtn', 'readyBtn']) expect(html, id).toContain(`id="${id}"`);
    expect(part).toMatch(/repSpeed === 1 \? 2 : repSpeed === 2 \? 4 : 1/);
    expect(part).toContain("on ? '▶' : '⏸'");
  });
});

describe('기록하는 함수들은 다시 보는 중이면 첫 줄에서 돌아간다 (ui/app.ts)', () => {
  const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  it('finish · keep · flush · act · afterBattle · startMatch', () => {
    expect(src).toMatch(/async function finish\(\): Promise<void> \{\n\s*if \(replay\) return;/);
    expect(src).toMatch(/const keep = \(r: Started \| null, l: Input\[\] = \[\]\): void => \{\n\s*if \(replay\) return;/);
    expect(src).toMatch(/async function flush\(\): Promise<boolean> \{\n\s*if \(replay\) return false;/);
    expect(src).toMatch(/function act\(input: Input\): void \{\n\s*if \(replay\) return;/);
    expect(src).toMatch(/function afterBattle\(cmd: number\): void \{\n\s*if \(replay\) return;/);
    expect(src).toMatch(/async function startMatch\(\): Promise<void> \{\n\s*if \(replay\) return;/);
  });
  it('끝 기록(finish)은 판의 전투 끝(afterBattle)에서만 부르고, 서버에 끝을 보내는 곳은 finish · flush 둘뿐이다', () => {
    expect(src.match(/\bfinish\(\)/g)?.length).toBe(2); // 만든 곳 + afterBattle
    const after = src.slice(src.indexOf('function afterBattle('), src.indexOf('function chooseBoost('));
    expect(after).toContain('return void finish();');
    expect(src.match(/api\.finish\(/g)?.length).toBe(2);
    expect(src.slice(src.indexOf('async function flush('), src.indexOf('ensureMissionsCss()'))).toContain('api.finish(');
    expect(src.slice(src.indexOf('async function finish('), src.indexOf('function pickUnit('))).toContain('api.finish(');
  });
  it('전장의 전투 끝 신호는 다시 보는 중이면 다시 보기 쪽으로만 간다 · 준비 화면의 단추는 눌리지 않는다', () => {
    expect(src).toContain('battleEnd: (cmd) => (replay ? repBattleEnd() : afterBattle(cmd)),');
    expect(src.match(/\bafterBattle\(/g)?.length).toBe(2); // 만든 곳 + 위의 갈림
    expect(src).toContain('sb.disabled = !can || view;');
    expect(src).toContain('rb.disabled = view;');
    expect(src).toMatch(/\$\('quitBtn'\)\.addEventListener\('click', \(\) => \{\n\s*if \(replay\) return;/);
    expect(src).toContain("$('cmdBtn').addEventListener('click', () => { if (!replay && board?.command())");
  });
  it('다시 돌리는 코드(src/replay.ts)에는 저장도 서버 호출도 없다: 규칙 파일만 가져온다', () => {
    const rep = readFileSync(new URL('../src/replay.ts', import.meta.url), 'utf8');
    const code = rep.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l)).join('\n');
    expect(code).not.toMatch(/localStorage|sessionStorage|indexedDB|\bfetch\(|supabase\.|\.rpc\(|document\.|window\./);
    const imports = [...rep.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports).toEqual(['../../../supabase/functions/_shared/hduel/data.ts', '../../../supabase/functions/_shared/hduel/match.ts']);
  });
  it('전장(board/scene.ts)은 다시 보는 동안 손을 받지 않는다: 끌기 · 눌러 보기 · 응원', () => {
    const scene = readFileSync(new URL('../src/board/scene.ts', import.meta.url), 'utf8');
    expect(scene).toContain("if (this.locked || this.mode !== 'prep' || this.drag) return;");
    expect(scene).toContain("command(): boolean { return !this.locked && this.mode === 'battle'");
    expect(scene).toMatch(/update\(_t: number, ms: number\): void \{\r?\n\s*if \(this\.paused\) return;/);
  });
});
