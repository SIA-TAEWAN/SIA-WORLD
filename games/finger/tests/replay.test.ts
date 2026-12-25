import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  NO_REPLAY,
  REPLAY_AGAIN,
  REPLAY_BUTTON,
  REPLAY_END,
  REPLAY_LABEL,
  REPLAY_LEAVE,
  REPLAY_SPEEDS,
  ReplayFeed,
  drive,
  fingerprint,
  nextSpeed,
  openReplay,
  recordOf,
  type ReplayData,
} from '../src/game/replay';
import { STEP, beginShot, buildConfig, createRun, endTurn, resultOf, stepShot, type HeroId, type RunConfig, type RunState } from '../src/sim';
import { playLikeBrowser } from './helpers';

/**
 * 방금 끝난 판 다시 보기 (src/game/replay.ts · GameScene 의 replayStep · app.ts 의 다시 보기 구역).
 *  1. 그대로 다시 본다: 자동 플레이어가 둔 판의 조작 목록을, 화면이 쓰는 것과 같은 먹이기(ReplayFeed)로 다시 돌리면 끝 상태가 똑같다.
 *  2. 그대로가 아니면 열지 않는다 (openReplay → null) · 보는 중에 달라지면 더 먹이지 않는다.
 *  3. 다시 보기는 기록 · 보상 길에 닿지 않는다 (소스를 읽어 본다).
 */

const quick = { coarse: 150, powers: [50, 100] };
const fastOdd = (t: number) => t % 2 === 1;

/** 자동 플레이어가 화면처럼 둔 진짜 판 */
function botRun(cfg: RunConfig, maxTurns?: number): RunState {
  return playLikeBrowser(createRun(cfg), { pilot: quick, fast: fastOdd, maxTurns });
}
const stageCfg = (stage: string, party: HeroId[]) => buildConfig({ stage, party });

/**
 * 화면(GameScene)이 다시 보기를 돌리는 방식 그대로: 조준 차례에 먹이기에서 다음 조작을 받아 쏘고(replayStep → fire),
 * 프레임마다 쌓인 시간 × 빠르기만큼 한 스텝씩 날리고(update 의 'fly'), 멈추면 요괴 차례(endTurn).
 */
function watchLikeScreen(feed: ReplayFeed, rate = 1, frameMs = 1000 / 60): RunState {
  const s = feed.run;
  const frame = frameMs / 1000;
  for (;;) {
    const inp = feed.next(s);
    if (!inp) return s;
    beginShot(s, inp);
    let acc = 0;
    while (s.phase === 'shot') {
      acc = Math.min(acc + frame * rate, 0.25 * rate);
      while (acc >= STEP && s.phase === 'shot') {
        acc -= STEP;
        stepShot(s);
      }
    }
    endTurn(s);
  }
}

describe('방금 끝난 판을 그대로 다시 본다', () => {
  const real = botRun(stageCfg('1-1', ['rat', 'ox', 'tiger']));
  const data = recordOf(real)!;

  it('클리어한 판: 같은 먹이기로 다시 돌리면 끝 상태가 진짜 판과 완전히 같다', () => {
    expect(real.phase).toBe('clear');
    expect(data.inputs).toEqual(real.log);
    const before = fingerprint(real);
    const open = openReplay(data);
    expect(open).not.toBeNull();
    const feed = open!();
    // 다시 보기는 처음 상태에서 새로 만든 판에서 돈다 (진짜 판을 건드리지 않는다)
    expect(feed.run).not.toBe(real);
    expect(feed.run.turn).toBe(0);
    const end = watchLikeScreen(feed);
    expect(fingerprint(end)).toBe(data.end);
    expect(resultOf(end)).toEqual(resultOf(real));
    expect(feed.matches(end)).toBe(true);
    expect(feed.left).toBe(0);
    expect(fingerprint(real)).toBe(before);
  });

  it('빠르기(1 · 2 · 4배) · 프레임 길이가 달라도 같은 끝', () => {
    const open = openReplay(data)!;
    for (const rate of REPLAY_SPEEDS)
      for (const frameMs of [1000 / 60, 33, 7]) {
        const feed = open();
        const end = watchLikeScreen(feed, rate, frameMs);
        expect(feed.matches(end)).toBe(true);
        expect(fingerprint(end)).toBe(data.end);
      }
  });

  it("'한 번 더': 먹이기는 볼 때마다 새것 — 앞의 것과 서로 영향이 없다", () => {
    const open = openReplay(data)!;
    const a = open();
    const b = open();
    expect(a).not.toBe(b);
    expect(a.run).not.toBe(b.run);
    watchLikeScreen(a);
    expect(b.left).toBe(data.inputs.length);
    expect(b.run.turn).toBe(0);
    expect(b.matches(watchLikeScreen(b))).toBe(true);
    // 먹이기는 기록을 고치지 않는다
    expect(data.inputs).toEqual(real.log);
  });

  it('실패한 판 (턴을 다 썼다) · 끝없는 탑도 그대로', () => {
    const failed = botRun({ ...stageCfg('2-5', ['rat']), maxTurns: 4 });
    expect(failed.phase).toBe('fail');
    const tower = botRun({ ...buildConfig({ stage: 'tower', mode: 'tower', party: ['rat', 'ox', 'tiger'] }), maxTurns: 7 });
    expect(tower.phase).toBe('fail');
    expect(tower.cfg.mode).toBe('tower');
    for (const s of [failed, tower]) {
      const d = recordOf(s)!;
      const feed = openReplay(d)!();
      const end = watchLikeScreen(feed, 2, 33);
      expect(fingerprint(end)).toBe(d.end);
      expect(resultOf(end)).toEqual(resultOf(s));
      expect(feed.matches(end)).toBe(true);
    }
  });

  it('필살기를 쓴 판도 그대로 (조작의 s 까지 먹인다)', () => {
    const s = botRun(buildConfig({ stage: '1-3', party: ['cat', 'rat', 'ox'], levels: { cat: 8 }, upgrades: { charge: 5 } }));
    const d = recordOf(s)!;
    expect(d.inputs.some((i) => i.s === 1)).toBe(true);
    const feed = openReplay(d)!();
    expect(feed.matches(watchLikeScreen(feed, 4))).toBe(true);
  });

  it('미리 돌려 보기(drive)와 화면 방식이 같은 판을 만든다', () => {
    const a = new ReplayFeed(data);
    const b = new ReplayFeed(data);
    expect(fingerprint(drive(a))).toBe(fingerprint(watchLikeScreen(b)));
  });
});

describe('그대로가 아니면 보여 주지 않는다', () => {
  const real = botRun(stageCfg('1-1', ['rat', 'ox', 'tiger']));
  const data = recordOf(real)!;
  const copy = (over: Partial<ReplayData>): ReplayData => ({ cfg: data.cfg, inputs: data.inputs.map((i) => ({ ...i })), end: data.end, ...over });

  it('끝나지 않은 판(그만하기)은 기록을 뜨지 않는다', () => {
    const s = botRun(stageCfg('1-2', ['rat', 'ox']), 2);
    expect(s.phase).toBe('aim');
    expect(recordOf(s)).toBeNull();
  });

  it('끝 상태가 진짜 판과 다르면 열지 않는다', () => {
    expect(openReplay(copy({}))).not.toBeNull();
    // 진짜 판의 끝이 달랐다 (엽전이 하나 더)
    const other = JSON.parse(data.end) as { coins: number };
    other.coins += 1;
    expect(openReplay(copy({ end: JSON.stringify(other) }))).toBeNull();
    // 조작 하나가 다르다
    const turned = copy({});
    turned.inputs[0].a = (turned.inputs[0].a + 900) % 3600;
    expect(openReplay(turned)).toBeNull();
    // 조작이 모자라다 (판이 끝나지 않는다) · 남는다
    expect(openReplay(copy({ inputs: data.inputs.slice(0, -1) }))).toBeNull();
    expect(openReplay(copy({ inputs: [...data.inputs, { a: 0, p: 50, s: 0 }] }))).toBeNull();
    // 다른 판의 설정
    expect(openReplay(copy({ cfg: stageCfg('1-2', ['rat', 'ox', 'tiger']) }))).toBeNull();
    // 깨진 설정이어도 던지지 않고 null
    expect(openReplay(copy({ cfg: null as unknown as RunConfig }))).toBeNull();
  });

  it('보는 중에 판이 기록과 달라지면 그 턴부터 먹이지 않고, 끝 확인도 통과하지 못한다', () => {
    const feed = openReplay(data)!();
    const s = feed.run;
    const inp = feed.next(s)!;
    beginShot(s, inp);
    while (s.phase === 'shot') stepShot(s);
    endTurn(s);
    expect(s.phase).toBe('aim');
    s.heroes[0].hp -= 1;
    expect(feed.next(s)).toBeNull();
    expect(feed.broken).toBe(true);
    expect(feed.next(s)).toBeNull();
    expect(feed.matches(s)).toBe(false);
  });

  it('조준 차례가 아닐 때는 조작을 주지 않는다 (기록을 쓰지도 않는다)', () => {
    const feed = openReplay(data)!();
    const s = feed.run;
    beginShot(s, feed.next(s)!);
    expect(s.phase).toBe('shot');
    const left = feed.left;
    expect(feed.next(s)).toBeNull();
    expect(feed.left).toBe(left);
    expect(feed.broken).toBe(false);
  });
});

describe('화면 글 · 빠르기', () => {
  it('이번에 다시 보기를 넣은 게임들과 같은 글', () => {
    expect(REPLAY_BUTTON).toBe('🎬 다시 보기');
    expect(REPLAY_LABEL).toBe('다시 보기 — 기록되지 않아요');
    expect(NO_REPLAY).toBe('이 판은 다시 볼 수 없어요');
    expect(REPLAY_END).toBe('다시 보기 끝');
    expect(REPLAY_AGAIN).toBe('한 번 더');
    expect(REPLAY_LEAVE).toBe('나가기');
  });
  it('1× → 2× → 4× → 1×', () => {
    expect([...REPLAY_SPEEDS]).toEqual([1, 2, 4]);
    expect(nextSpeed(1)).toBe(2);
    expect(nextSpeed(2)).toBe(4);
    expect(nextSpeed(4)).toBe(1);
    expect(nextSpeed(3)).toBe(1);
  });
});

describe('다시 보기는 기록 · 보상 길에 닿지 않는다 (소스를 읽어 본다)', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const appSrc = read('../src/ui/app.ts');
  const sceneSrc = read('../src/scenes/GameScene.ts');
  const feedSrc = read('../src/game/replay.ts');
  /** `// ---------- 이름` 으로 시작하는 구역 (다음 구역 표시 앞까지) */
  const section = (name: string) => {
    const from = appSrc.indexOf(`// ---------- ${name}`);
    const next = appSrc.indexOf('\n// ----------', from + 10);
    return { from, part: appSrc.slice(from, next < 0 ? appSrc.length : next) };
  };
  /** 클래스 메서드 하나의 글 (다음 메서드 앞까지) */
  const method = (head: string) => {
    const from = sceneSrc.indexOf(head);
    expect(from).toBeGreaterThan(0);
    return sceneSrc.slice(from, sceneSrc.indexOf('\n  }\n', from));
  };

  it('app.ts 다시 보기 구역: 서버 통신 · 판 끝 기록 · 미션 · 프로필 · 저장 · 결과 음악 · 새 판 시작을 하나도 쓰지 않는다', () => {
    const { from, part } = section('다시 보기 (방금 끝난 판');
    expect(from).toBeGreaterThan(0);
    expect(part).toContain('function watchReplay');
    expect(part).toContain('function offerReplay');
    // 열기 전에 끝까지 돌려 보고, 다 본 뒤 끝 상태를 다시 맞춰 본다. 다르면 볼 수 없다는 글만 띄운다
    expect(part).toContain('openReplay(data)');
    expect(part).toContain('feed.matches(s)');
    expect(part).toContain('toast(NO_REPLAY)');
    for (const banned of [
      'api.',
      'finish',
      'Sent',
      'runId',
      'FINGER_RULES',
      'missionWatch',
      'missionStats',
      'countEvents',
      'keepMissions',
      'watch.',
      'onEvents',
      'setProfile',
      'profile',
      'saveParty',
      'localStorage',
      'sessionStorage',
      'fetch(',
      'tips',
      'Tip',
      'startGame',
      'startDaily',
      'showResult',
      'showTowerResult',
      'showDailyResult',
      'resultOf',
      'noteBest',
      'refreshBests',
      "bgm('win'",
      "bgm('lose'",
      "play('win'",
      "play('lose'",
      'newRecord',
    ])
      expect(part, banned).not.toContain(banned);
    // 판이 끝날 때의 팡파르(클리어 · 실패)는 내지 않는다
    expect(part).toContain("if (name !== 'goal' && name !== 'bust') play(name, opts);");
    // 구역 안의 배경음은 판 음악(main · boss)뿐
    expect(part.match(/bgm\((?!'main'\)|want\))/g)).toBeNull();
  });

  it('진짜 판의 끝 처리는 따로 있고, 다시 보기 버튼은 결과 창이 뜬 뒤 한 곳에서만 단다', () => {
    const { part } = section('판 ----------');
    expect(part).toContain('const out = await finishWithWait(s);');
    expect(part).toContain('offerReplay(box, { run: s, board, paintHud, coinsEl });');
    expect(appSrc.split('offerReplay(').length).toBe(3); // 정의 + 부르는 곳 하나
    expect(appSrc.split('watchReplay(').length).toBe(3);
    // 다시 보기 장면에는 먹이기를 주고, 진짜 판 장면에는 주지 않는다
    expect(part).toContain("game.scene.add('game', scene, true, {\n    run,\n    ...board,\n    hooks: {");
    expect(part).not.toContain('replay: feed');
    expect(section('다시 보기 (방금 끝난 판').part).toContain('replay: feed,');
  });

  it('먹이기 모듈(game/replay.ts)은 판 규칙만 쓴다 (화면 · 서버 · 저장을 모른다)', () => {
    const imports = feedSrc.match(/^import .*$/gm) ?? [];
    expect(imports).toEqual(["import { beginShot, createRun, endTurn, stepShot, type RunConfig, type RunState, type ShotInput } from '../sim';"]);
    for (const banned of ['localStorage', 'sessionStorage', 'fetch(', 'document', 'window', 'Phaser']) expect(feedSrc, banned).not.toContain(banned);
  });

  it('GameScene: 다시 보기에서는 조작(당기기 · 필살기 · 스페이스) · 힌트를 받지 않는다', () => {
    const guard = 'if (this.replay) return;';
    expect(method('  toggleSpecial() {').split('\n')[1]).toContain(guard);
    expect(method('  private down(p: Phaser.Input.Pointer) {').split('\n')[1]).toContain(guard);
    expect(method('  private up(p: Phaser.Input.Pointer) {').split('\n')[1]).toContain(guard);
    expect(method('  get hintState()').split('\n')[1]).toContain("if (this.replay) return 'off';");
    // 힌트 청하기는 hintState 가 ready 일 때만
    expect(method('  requestHint(): boolean {')).toContain("this.hintState !== 'ready'");
  });

  it('GameScene: 조준 차례에 고르지 않고 기록의 다음 조작을 그대로 쏜다', () => {
    const step = method('  private replayStep(time: number) {');
    expect(step).toContain('const inp = this.replay!.next(this.run);');
    expect(step).not.toContain('choose(');
    // 다시 보기가 먼저다 (개발용 자동 조종 ?auto=1 이 켜져 있어도 기록대로)
    expect(sceneSrc).toContain("if (this.mode === 'aim' && this.replay) this.replayStep(time);\n      else if (this.mode === 'aim' && DEV_AUTO) this.autoStep(time);");
    // 먹이기는 장면을 열 때만 들어온다
    expect(sceneSrc.match(/this\.replay = /g)).toHaveLength(1);
    expect(sceneSrc).toContain('this.replay = data.replay ?? null;');
  });

  it('GameScene 은 서버 · 저장을 직접 쓰지 않는다 (밖으로는 hooks 뿐)', () => {
    for (const banned of ['localStorage', 'sessionStorage', 'fetch(', '../net/api', 'supabase']) expect(sceneSrc, banned).not.toContain(banned);
  });
});
