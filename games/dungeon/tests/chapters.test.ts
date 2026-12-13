/**
 * 3단계 장 시험: 12지역 · 갈림길 16가지 · 보스 11종 (+ 1 · 2장) · 엔딩 · 새 장치 (말 탄 요괴 · 줄 불길 · 번개 · 휩쓸기 · 바람 · 봉인 상자 · 끌려가는 화면 · 낮은 중력)
 * · 8장 봇 판 다시 돌리기 · 뒤 장 cloneState.
 */
import { describe, expect, it } from 'vitest';
import { botCommands, botInput, newBotMemo, MAIN_PATH } from '../src/bot.ts';
import {
  BOSSES, CHAPTER_LIST, ENDINGS, ENEMIES, INPUT, LV_AT_CHAPTER, LogWriter, P, ROUTES, boltSpots, chapterById, cloneState, createGame, endingOf, hasChapter,
  hashState, isOver, replay, sectionStart, step,
  type ClassId, type Command, type GameEvent, type GameOptions, type GameState,
} from '../src/rules.ts';
import { allPaths } from '../../../supabase/functions/_shared/dungeon/chapters/index.ts';
import { checkChapter } from '../../../supabase/functions/_shared/dungeon/chapters/check.ts';
import { enterBoss } from '../../../supabase/functions/_shared/dungeon/stage.ts';

function run(s: GameState, n: number, inp = 0, cmds: Command[] = []): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let i = 0; i < n; i++) { step(s, s.players.map((_, k) => (k === 0 ? inp : 0)), i === 0 ? cmds.map((c) => ({ ...c, tick: s.tick })) : []); ev.push(...s.events); }
  return ev;
}
const cmd = (kind: Command['kind'], value = 0, p = 0): Command => ({ tick: 0, p, kind, value });

/** 보스방까지 건너뛰어 보스 (연전이면 다음 보스까지) 를 한 대에 쓰러뜨린다 → 'clear' */
function forceClear(s: GameState) {
  s.phase = 'play'; s.phaseT = 0;
  const ch = chapterById(s.region);
  s.players.forEach((p) => { p.x = sectionStart(ch, ch.sections.length) + 150 * P; });
  s.phase = 'door'; s.phaseT = 0;
  run(s, 50);
  for (let round = 0; round < 3 && (s.phase as string) === 'play'; round++) {
    const b = s.enemies.find((e) => BOSSES[e.kind] && e.st !== 'dying');
    if (!b) { run(s, 5); continue; }
    s.enemies = s.enemies.filter((e) => e === b);
    b.hp = 1; b.st = 'bGap'; b.left = 999; b.x = s.players[0].x + 90 * P; b.y = s.players[0].y; b.dir = -1;
    s.players[0].dir = 1; s.players[0].hp = s.players[0].maxHp;
    for (let i = 0; i < 400 && (s.phase as string) === 'play' && b.hp > 0; i++) run(s, 1, i % 2 ? INPUT.ATTACK : 0);
    run(s, 140);
  }
}

/** 봇으로 n 틱 (또는 끝날 때까지). 기록을 남긴다 */
function botRun(s: GameState, maxTicks: number, log?: LogWriter, until?: (s: GameState) => boolean) {
  const memos = s.players.map(() => newBotMemo());
  for (let i = 0; i < maxTicks && !isOver(s); i++) {
    if (until?.(s)) return;
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi])));
    const inp = s.players.map((_, pi) => botInput(s, pi, memos[pi]));
    log?.push(inp, cmds);
    step(s, inp, cmds);
  }
}

describe('12지역 · 갈림길', () => {
  it('12지역이 모두 있고 데이터 검사에 오류가 없다', () => {
    expect(CHAPTER_LIST.length).toBe(12);
    for (const ch of CHAPTER_LIST) {
      const r = checkChapter(ch);
      expect(r.errors, `${ch.id}: ${r.errors.join(' / ')}`).toEqual([]);
    }
    for (const col of ROUTES) for (const id of col) expect(hasChapter(id), id).toBe(true);
  });
  it('갈림길은 PRD 그대로 (2 · 3 · 5 · 6장이 둘), 길은 16가지 모두 8장', () => {
    expect(ROUTES.map((c) => c.length)).toEqual([1, 2, 2, 1, 2, 2, 1, 1]);
    const paths = allPaths();
    expect(paths.length).toBe(16);
    for (const path of paths) {
      expect(path.length).toBe(8);
      path.forEach((id, i) => expect(chapterById(id).no).toBe(i + 1));
    }
  });
  it('길 16가지 모두: 장마다 깨면 그 길로 8장까지 가서 끝나고, 엔딩은 3장 · 6장 고른 길로 정해진다', () => {
    for (const path of allPaths()) {
      const s = createGame({ seed: 11, players: [{ cls: 'knight' }], plan: path, god: true });
      for (let ch = 0; ch < 8; ch++) {
        expect(s.region, path.join('→')).toBe(path[ch]);
        forceClear(s);
        expect(s.phase, `${path[ch]}`).toBe('clear');
        run(s, 1, 0, [cmd('skip')]);
        if (ch < 7) { expect(s.phase).toBe('shop'); run(s, 2, 0, [cmd('shopDone')]); run(s, 2); }
      }
      expect(s.phase).toBe('end');
      expect(s.won).toBe(1);
      expect(s.path).toEqual(path);
      expect(s.ending).toBe(endingOf(path));
      expect(ENDINGS[s.ending]).toBeTruthy();
    }
    expect(new Set(allPaths().map(endingOf)).size).toBe(4);
  });
  it('?ch= 의 목표 레벨은 장마다 오르고 8장은 17', () => {
    expect(LV_AT_CHAPTER.length).toBe(8);
    for (let i = 1; i < 8; i++) expect(LV_AT_CHAPTER[i]).toBeGreaterThan(LV_AT_CHAPTER[i - 1]);
    for (const ch of CHAPTER_LIST) {
      const s = createGame({ seed: 3, players: [{ cls: 'mage' }], start: ch.id });
      expect(s.chapter).toBe(ch.no);
      expect(s.players[0].lv).toBe(LV_AT_CHAPTER[ch.no - 1]);
    }
  });
});

describe('보스', () => {
  const bossOf = (id: string) => chapterById(id).boss.e;
  it('보스마다 단계가 둘 이상이고, 기술 숫자가 다 있다', () => {
    for (const ch of CHAPTER_LIST) {
      const b = BOSSES[bossOf(ch.id)]!;
      expect(b, ch.id).toBeTruthy();
      expect(b.phases.length, ch.id).toBeGreaterThanOrEqual(2);
      expect(ENEMIES[bossOf(ch.id)].ai).toBe('boss');
    }
    expect(BOSSES.yokaiKing!.next).toBe('shadowDragon');
  });
  for (const ch of CHAPTER_LIST) {
    it(`${ch.no}장 ${ch.name}: 기사 봇이 보스 (${ENEMIES[ch.boss.e].name}) 를 쓰러뜨린다 (무적)`, () => {
      const s = createGame({ seed: 5, players: [{ cls: 'knight' }], start: ch.id, god: true });
      s.phase = 'play';
      enterBoss(s);
      const kinds = new Set<string>();
      const moves = new Set<string>();
      for (let i = 0; i < 60 * 60 * 8 && (s.phase as string) === 'play'; i++) {
        botRun(s, 1);
        for (const e of s.enemies) if (BOSSES[e.kind]) { kinds.add(e.kind); moves.add(e.st); }
      }
      expect(s.phase).toBe('clear');
      expect(kinds.has(ch.boss.e)).toBe(true);
      if (ch.id === 'pig') expect(kinds.has('shadowDragon')).toBe(true);
      // 그 보스의 첫 단계 기술은 다 나온다
      const st: Record<string, string> = { charge: 'bCharge', slam: 'bUp', throw: 'bThrow', stomp: 'bStomp', volley: 'bVolley', blink: 'bBlink', bolt: 'bBolt', breath: 'bBreath', gust: 'bGust', sweep: 'bSweep', rain: 'bRain', wall: 'bWall', summon: 'bSummon' };
      for (const m of BOSSES[ch.boss.e]!.phases[0].moves) expect(moves.has(st[m]) || moves.has('bWarn'), `${ch.id} ${m}`).toBe(true);
    });
  }
  it('번개 자리 (boltSpots) 는 정해져 있고 화면 안', () => {
    const s = createGame({ seed: 5, players: [{ cls: 'knight' }], start: 'sheep' });
    s.phase = 'play';
    enterBoss(s);
    const b = s.enemies.find((e) => e.kind === 'cloudYokai')!;
    const a = boltSpots(s, b), c = boltSpots(cloneState(s), b);
    expect(a).toEqual(c);
    for (const q of a) { expect(q.x).toBeGreaterThanOrEqual(s.camX); expect(q.x).toBeLessThanOrEqual(s.camX + 960 * P); }
  });
});

describe('다시 돌리기 · 복사', () => {
  it('기사 봇 8장 본길 (무적): 끝까지 가고, 기록으로 다시 돌리면 같다', () => {
    const opts: GameOptions = { seed: 21, players: [{ cls: 'knight' }], plan: MAIN_PATH, god: true };
    const s = createGame(opts);
    const log = new LogWriter();
    botRun(s, 60 * 60 * 80, log);
    expect(s.phase).toBe('end');
    expect(s.path).toEqual(MAIN_PATH);
    const r = replay(opts, log.toString(), log.commandsText());
    expect(hashState(r.state)).toBe(hashState(s));
    expect(r.result.ending).toBe(endingOf(MAIN_PATH));
    expect(r.result.chapters).toBe(8);
  }, 60_000);
  const cases: [string, ClassId[], (s: GameState) => boolean][] = [
    ['sheep', ['knight'], (s) => !!s.lift && s.enemies.length > 0],
    ['horse', ['elf'], (s) => s.hazards.some((h) => h.kind === 'rider')],
    ['rooster', ['thief', 'cleric'], (s) => s.section === 1 && s.enemies.length > 0],
    ['monkey', ['mage'], (s) => s.section === 1 && s.statues.length > 0],
    ['rabbit', ['cleric'], (s) => s.section === 1 && s.players[0].z > 0],
    // 석상 요괴가 (잠들었든 깼든) 있고 다른 요괴와 싸우는 중 — 봇은 잠든 석상을 피해 다녀서 '깨어남'까지는 판마다 다르다
    ['dragon', ['knight', 'mage'], (s) => s.section === 1 && s.enemies.some((e) => e.kind === 'statueFoe') && s.enemies.some((e) => e.kind !== 'statueFoe' && e.st !== 'enter')],
    ['pig', ['knight'], (s) => s.bossRoom === 1 && s.enemies.some((e) => e.kind === 'shadowDragon')],
  ];
  for (const [id, classes, when] of cases) {
    it(`${id} (${classes.join('+')}): 장치가 움직이는 중에 cloneState 해도 같은 입력이면 같은 결과`, () => {
      const s = createGame({ seed: 9, players: classes.map((cls) => ({ cls })), start: id, god: true });
      if (id === 'pig') { s.phase = 'play'; enterBoss(s); botRun(s, 60 * 60 * 6, undefined, (q) => q.enemies.some((e) => e.kind === 'shadowDragon')); }
      else botRun(s, 60 * 60 * 12, undefined, when);
      expect(when(s), `${id}: 조건에 닿지 못함 (틱 ${s.tick})`).toBe(true);
      const c = cloneState(s);
      expect(hashState(c)).toBe(hashState(s));
      const m1 = s.players.map(() => newBotMemo());
      for (let i = 0; i < 900; i++) {
        const cmds: Command[] = [];
        s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, m1[pi])));
        const inp = s.players.map((_, pi) => botInput(s, pi, m1[pi]));
        step(s, inp, cmds);
        step(c, inp, cmds);
      }
      expect(hashState(c)).toBe(hashState(s));
    }, 30_000);
  }
});
