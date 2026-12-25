// 다시 보기 (구경만 하는 화면) 는 기록 · 보상 길에 닿지 않는다 — 코드를 훑어 확인한다 (games/war/tests/drills.test.ts 와 같은 방식).
//   main.ts '다시 보기' 구역: 판 시작 · 끝 보고 · 조각 보내기 · 진행 저장 · 미션 · 해피코인 · 저장소를 쓰지 않는다. 서버에는 읽기 둘뿐.
//   실제 판 쪽 함수는 다시 보기 중이면 첫 줄에서 돌아간다. StageScene 의 다시 보기 구역은 입력 기록 · 실제 판 알림을 쓰지 않는다.
// + 테스트 모드 API 의 다시 보기 목록 (메모리에만) · 서버 답 다듬기 · SQL 의 권한과 판 수.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ApiError, REPLAY_KEEP, createLocalApi, createSupabaseApi, normalizeReplayRow, normalizeReplayRun, type RpcClient, type Store } from '../src/net/api';
import { NO_INPUT, type Input } from '../src/game/sim';
import { ACE_RULES, CONTINUE, LogWriter, RunReplay, type RunInfo } from '../../../supabase/functions/_shared/ace/replay.ts';
import { checkReplay } from '../src/game/playback';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const MAIN = read('../src/main.ts');
const SCENE = read('../src/scenes/StageScene.ts');
const PLAYBACK = read('../src/game/playback.ts');
/** head 로 시작하는 줄부터 다음 구역 머리글(mark 로 시작하는 줄) 앞까지 */
function section(src: string, head: string, mark: string) {
  const from = src.indexOf(head);
  const to = src.indexOf(mark, from + head.length);
  return { from, to, part: from >= 0 && to > from ? src.slice(from, to) : '' };
}
/** 함수 이름을 그대로 부르는 곳 (다른 이름의 일부 · .메서드 호출은 빼고) */
const calls = (part: string, fn: string) => new RegExp(`(^|[^\\w.])${fn}\\(`, 'm').test(part);
const count = (src: string, text: string) => src.split(text).length - 1;

describe('main.ts 다시 보기 구역은 기록 · 보상 길에 닿지 않는다', () => {
  const { from, to, part } = section(MAIN, '// ---------------- 다시 보기 (기록되지 않는다) ----------------', '// ----------------');

  it('구역이 있고, 다시 보기의 함수가 모두 그 안에 있다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    for (const fn of ['showReplays', 'pickReplay', 'watchRun', 'replayStart', 'replayReady', 'replayEvent', 'replayResumed', 'replayEnd', 'replayBar', 'replayPause',
      'replaySpeed', 'replaySkip', 'replayExit', 'replayTick', 'replayKey', 'bindReplay']) {
      expect(part, fn).toMatch(new RegExp(`function ${fn}\\(`));
      expect(count(MAIN, `function ${fn}(`), fn).toBe(1);
    }
    expect(part).toContain('let replay: ReplayView | null = null;');
  });

  it('판 시작 · 끝 보고 · 조각 · 진행 저장 · 결과 창 · 진동 함수를 하나도 부르지 않는다', () => {
    for (const fn of ['over', 'clear', 'finishRun', 'endRun', 'sendPiece', 'recordClear', 'saveProgress', 'applyAnswer', 'syncState', 'beginServerRun', 'startServerRun',
      'startDaily', 'startStage', 'startScript', 'enterGame', 'pause', 'pauseMenu', 'resume', 'confetti', 'buzz', 'savePref', 'verifyNote', 'answerHtml', 'liveStats',
      'askBuyCat', 'setLite', 'showCoach', 'withReplay']) {
      expect(calls(part, fn), fn).toBe(false);
    }
    // 위 함수들이 실제로 있는 이름인지 (이름이 바뀌면 이 검사가 헛돌지 않게)
    for (const fn of ['over', 'clear', 'finishRun', 'endRun', 'sendPiece', 'applyAnswer', 'syncState', 'beginServerRun', 'startServerRun', 'startDaily', 'startStage',
      'startScript', 'enterGame', 'pauseMenu', 'confetti', 'buzz', 'savePref']) {
      expect(MAIN, fn).toMatch(new RegExp(`function ${fn}\\(`));
    }
  });

  it('미션 · 해피코인 · 진행 · 저장소 · 입력 기록기 · 이번 판(run) 을 건드리지 않는다', () => {
    for (const bad of ['watch.', 'mis.', 'siaCoins', 'progress.', 'localStorage', 'sessionStorage', 'indexedDB', 'scene.rec', 'LogWriter', 'ChunkSender', 'new Sim(',
      'scene.continueRun', 'scene.newRun', 'scene.bomb', 'scene.restartWith', 'scene.sim.continueRun', 'noteSeq', 'lastRun', 'tape', 'dailyInfo', 'readyThen', 'run.']) {
      expect(part.includes(bad), bad).toBe(false);
    }
  });

  it('서버에는 읽기만 하는 둘 (목록 · 한 판) 만 묻는다', () => {
    const asked = [...part.matchAll(/\bapi\.(\w+)/g)].map(m => m[1]);
    expect(new Set(asked)).toEqual(new Set(['replayList', 'replayGet']));
    expect(asked.length).toBe(2);
  });

  it('장면에는 다시 보기 쪽 알림만 넘긴다 — 결과(over · clear) · 조각(cut) 알림이 없다', () => {
    const hooks = /const replayHooks: PlaybackHooks = \{([^}]*)\};/.exec(part);
    expect(hooks).toBeTruthy();
    const names = hooks![1].split(',').map(s => s.split(':')[0].trim()).filter(Boolean).sort();
    expect(names).toEqual(['end', 'event', 'hud', 'ready', 'resumed', 'ship', 'strike']);
    expect(hooks![1]).not.toMatch(/\b(over|clear|cut|onEvent|sendPiece)\b/);
    // 실제 판의 알림 묶음은 따로 (StageScene 을 만들 때 한 번)
    expect(MAIN).toMatch(/scene = new StageScene\(\{\r?\n\s+hud, over, clear, event: onEvent, cut: sendPiece, ship: shipUnderHud, strike: strikeSfx,/);
    expect(part).toMatch(/scene\.startPlayback\(play, replayHooks\)/);
    expect(count(MAIN, 'scene.startPlayback(')).toBe(1);
  });

  it('보여 주기 전에 화면 없이 끝까지 돌려 확인한다 (checkReplay) — 안 되면 열지 않는다', () => {
    const watch = part.slice(part.indexOf('async function watchRun('), part.indexOf('function replayStart('));
    expect(watch).toMatch(/const result = await checkReplay\(src,/);
    expect(watch).toMatch(/if \(!view \|\| !replayStart\(view\)\) toast\(REPLAY_NO\);/);
    expect(watch.indexOf('checkReplay(')).toBeLessThan(watch.indexOf('replayStart('));
    // replayStart 는 watchRun (확인한 뒤) 과 [한 번 더] (이미 확인한 같은 판) 에서만
    expect(count(MAIN, 'replayStart(')).toBe(3);
    expect(count(MAIN, 'watchRun(')).toBe(3);
  });

  it('화면 글자', () => {
    for (const text of ["const REPLAY_NO = '이 판은 다시 볼 수 없어요';", '🎬 지난 판 다시 보기', '아직 다시 볼 판이 없어요', '불러오지 못했어요', '이전 버전']) expect(part, text).toContain(text);
    for (const text of ['다시 보기 — 기록되지 않아요', '<h3>다시 보기 끝</h3>', '>한 번 더</button>', '>나가기</button>', '>다음 스테이지로</button>', '🎬 다시 보기</button>',
      '>🎬 지난 판 다시 보기</button>', '>⏸</button>', '>1×</button>']) expect(MAIN, text).toContain(text);
    expect(part).toMatch(/p\.textContent = rp\.paused \? '▶' : '⏸';/);
    expect(part).toContain('const REPLAY_SPEEDS = [1, 2, 4];');
  });
});

describe('실제 판의 기록 · 결과 함수는 다시 보기 중이면 첫 줄에서 돌아간다', () => {
  it('over · clear · sendPiece · endRun · finishRun', () => {
    expect(MAIN).toMatch(/function over\(s: HudState\) \{\r?\n\s+if \(replay\) return;/);
    expect(MAIN).toMatch(/function clear\(sim: Sim\) \{\r?\n\s+if \(replay\) return;/);
    expect(MAIN).toMatch(/function sendPiece\(\) \{\r?\n\s+if \(replay\) return;/);
    expect(MAIN).toMatch(/async function endRun\(\): Promise<ChunkAnswer \| null \| false> \{\r?\n\s+if \(replay\) return false;/);
    expect(MAIN).toMatch(/function finishRun\(\) \{\r?\n\s+if \(replay\) return;/);
  });

  it('멈춤 (버튼 · Esc · 화면이 가려질 때) 은 멈춤 창 대신 다시 보기를 멈출 뿐이고, 0.5초 갱신은 미션 알림 앞에서 갈라진다', () => {
    expect(MAIN).toMatch(/function pause\(\) \{\r?\n(\s+\/\/[^\n]*\r?\n)?\s+if \(replay\) \{ replayPause\(true\); return; \}/);
    expect(MAIN).toMatch(/window\.addEventListener\('keydown', e => \{\r?\n\s+if \(replay\) \{ replayKey\(e\); return; \}/);
    // 0.5초 갱신: 다시 보기 갈래가 실제 판의 스테이지 알약 · 미션 알림보다 앞 (그 아래로 가지 않는다).
    // 그 앞에 있는 것은 느린 기기의 가벼운 화면 자동 전환뿐 — 이번에만 (save = false: 저장소에 쓰지 않는다)
    const loop = MAIN.slice(MAIN.indexOf('setInterval(() => {'));
    const tick = loop.indexOf('if (replay) { replayTick(); return; }');
    expect(tick).toBeGreaterThan(0);
    expect(tick).toBeLessThan(loop.indexOf('watch.update(liveStats())'));
    expect(tick).toBeLessThan(loop.indexOf("if (run.mode === 'endless')"));
    expect(count(loop.slice(0, tick), 'run.')).toBe(0);
    expect(loop.slice(0, tick)).toContain('setLite(true, false);');
    expect(MAIN).toMatch(/function setLite\(on: boolean, save = true\) \{[\s\S]{0,120}if \(save\) try \{ localStorage\.setItem\('ace:lite'/);
  });

  it('방금 끝난 판의 기록은 메모리에만 둔다 (tape · lastRun 을 저장소에 쓰지 않는다)', () => {
    for (const line of MAIN.split(/\r?\n/)) {
      if (/localStorage|savePref\(|setItem\(/.test(line)) expect(line, line).not.toMatch(/\b(tape|lastRun|replay)\b/);
    }
    // 새 판 · 타이틀에서 버린다
    expect(MAIN).toMatch(/function showTitle\(\) \{[\s\S]{0,300}tape = null; lastRun = null;/);
    expect(MAIN).toMatch(/function beginServerRun\(id: string, info: RunInfo\) \{[\s\S]{0,200}tape = \{ info, chunks: \[\], ticks: 0 \};\r?\n\s+lastRun = null;/);
  });
});

describe('StageScene 다시 보기 구역: 입력 · 입력 기록 · 실제 판 알림을 쓰지 않는다', () => {
  const { from, to, part } = section(SCENE, '// ---------- 다시 보기 (기록되지 않는다) ----------', '// ----------');

  it('구역이 있고 다시 보기 함수가 그 안에 있다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    for (const fn of ['startPlayback(play: Playback, hooks: PlaybackHooks): boolean', 'stopPlayback()', 'private playUpdate(time: number, delta: number)',
      'private playAfter(', 'private playTurn()', 'playSkip(max: number): boolean']) expect(part, fn).toContain(fn);
  });

  it('입력 기록기는 "기록 중이면 열지 않는다" 한 줄에서만 보고, 실제 판 알림 · 손 입력 · Sim 직접 돌리기 · 타이머가 없다', () => {
    expect(part).toMatch(/startPlayback\(play: Playback, hooks: PlaybackHooks\): boolean \{\r?\n\s+if \(this\.rec \|\| !this\.sim\) return false;/);
    expect(count(part, 'this.rec')).toBe(1);
    for (const bad of ['this.hooks.', 'hooks.over', 'hooks.clear', 'hooks.cut', 'input_(', 'new Sim(', 'sim.step(', 'continueRun(', 'CONTINUE', 'SERVER.', 'LogWriter',
      'delayedCall', 'setTimeout', 'setInterval', 'addEventListener', 'localStorage', 'this.bomb(']) {
      expect(part.includes(bad), bad).toBe(false);
    }
    // 판은 재생기로만 나아간다
    expect(part).toMatch(/play\.advance\(\)/);
    expect(part).toMatch(/play\.run\(max, true\)/);
    expect(part).toMatch(/play\.open\(\)/);
  });

  it('다시 보기 알림에는 결과 · 조각 알림이 없다 (형까지)', () => {
    const show = /export interface ShowHooks \{([\s\S]*?)\r?\n\}/.exec(SCENE)![1];
    const back = /export interface PlaybackHooks extends ShowHooks \{([\s\S]*?)\r?\n\}/.exec(SCENE)![1];
    const real = /export interface StageHooks extends ShowHooks \{([\s\S]*?)\r?\n\}/.exec(SCENE)![1];
    for (const m of ['over(', 'clear(', 'cut?(']) {
      expect(show.includes(m), m).toBe(false);
      expect(back.includes(m), m).toBe(false);
      expect(real.includes(m), m).toBe(true);
    }
    expect(back).toMatch(/resumed\(\): void;/);
    expect(back).toMatch(/end\(\): void;/);
  });

  it('실제 판의 결과 · 조각 알림은 한 곳씩, 다시 보기 갈래 뒤 (다시 보기 중에는 닿지 않는 곳) 에만 있다', () => {
    const branch = SCENE.indexOf('if (this.play) { this.playUpdate(time, delta); return; }');
    expect(branch).toBeGreaterThan(0);
    for (const call of ['this.hooks.over(', 'this.hooks.clear(', 'this.hooks.cut?.()', 'this.rec.push(inp)']) {
      expect(count(SCENE, call), call).toBe(1);
      expect(SCENE.indexOf(call), call).toBeGreaterThan(branch);
      expect(SCENE.indexOf(call), call).toBeLessThan(from);
    }
    // 그 밖에 this.hooks 를 직접 쓰는 곳은 없다 (그리기 · 소리는 show 로)
    expect(count(SCENE, 'this.hooks.')).toBe(3);
    expect(SCENE).toMatch(/private get show\(\): ShowHooks \{ return this\.playHooks \?\? this\.hooks; \}/);
  });

  it('장면 다시 만들기는 한 곳 (remake) 에서 한 번에 하나만 걸고, 읽는 사이 설정이 바뀐 옛 장면의 create 는 건너뛴다', () => {
    // 두 번 걸리면 create 가 두 번 돌아 첫 번째가 keepSim 을 써 버리고 두 번째가 판을 새로 만든다
    // (다시 보기에서 스테이지가 넘어가는 그 프레임에 나가면 끝난 판 대신 새 판이 남았다 — 브라우저 확인에서 찾은 것)
    expect(count(SCENE, 'this.scene.restart()')).toBe(1);
    expect(SCENE).toMatch(/private remake\(\) \{\r?\n\s+this\.made = false;\r?\n\s+this\.gen\+\+;\r?\n\s+this\.wakeLoop\(\);\r?\n\s+if \(this\.remakeQueued\) return;\r?\n\s+this\.remakeQueued = true;\r?\n\s+this\.scene\.restart\(\);/);
    expect(SCENE).toMatch(/preload\(\) \{\r?\n\s+this\.remakeQueued = false;\r?\n\s+this\.bootGen = this\.gen;/);
    expect(SCENE).toMatch(/create\(\) \{\r?\n(\s+\/\/[^\n]*\r?\n)*\s+if \(this\.bootGen !== this\.gen\) return;/);
    // 새 판 (restartWith) = 판을 새로, 다시 보기 닫기 (stopPlayback) = 열기 전의 판 그대로
    expect(SCENE).toMatch(/this\.paused = true;\r?\n\s+this\.keepSim = false;\r?\n\s+this\.remake\(\);/);
    expect(part).toMatch(/this\.sim = keep\.sim;\r?\n\s+this\.ended = keep\.ended;\r?\n\s+this\.keepSim = true;\r?\n\s+this\.drag = null;\r?\n\s+this\.remake\(\);/);
  });

  it('다시 보기 중에는 손 입력 · 폭탄 · 이어하기가 들어가지 않고, update 는 맨 앞에서 갈라진다', () => {
    expect(SCENE).toMatch(/update\(time: number, delta: number\) \{\r?\n\s+if \(this\.paused \|\| !this\.sim\) return;\r?\n(\s+\/\/[^\n]*\r?\n)?\s+if \(this\.play\) \{ this\.playUpdate\(time, delta\); return; \}/);
    expect(SCENE).toContain('bomb() { if (!this.paused && !this.play) this.bombReq = true; }');
    expect(SCENE).toMatch(/continueRun\(\) \{\r?\n\s+if \(this\.play\) return;/);
    expect(SCENE).toContain('if (this.drag || this.paused || this.play) return;');
    // 다시 보기의 Sim 은 재생기가 연 것 그대로 (화면이 따로 만들지 않는다)
    expect(SCENE).toContain('this.sim = this.play ? this.play.open() : new Sim(this.simOpts);');
    expect(count(SCENE, 'new Sim(')).toBe(1);
  });
});

describe('재생기 (game/playback.ts) 는 화면 · 서버 · 저장소를 모른다', () => {
  it('규칙의 RunReplay 만 쓴다', () => {
    for (const bad of ['localStorage', 'document', 'window', 'fetch(', '../net/', 'LogWriter', 'phaser', 'Math.random', 'Date']) expect(PLAYBACK.includes(bad), bad).toBe(false);
    expect(PLAYBACK).toMatch(/this\.rr\.step\(it\[0\]\)/);
    expect(PLAYBACK).toMatch(/this\.rr\.continueRun\(\)/);
  });
});

// ---------------- 테스트 모드 API · 서버 답 ----------------
const mem = (): Store & { writes: number; m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, writes: 0, getItem: k => m.get(k) ?? null, setItem(k, v) { this.writes++; m.set(k, v); } };
};
const UP: Input = { ...NO_INPUT, ky: -1 };
/** 위로 붙어 격추당하는 짧은 판의 입력 기록 — 조각 둘 (cont = 한 번 이어하기. 아니면 둘째 조각은 비어 있다: 첫 조각만 끝 조각으로 보내도 같은 판) */
function crash(info: RunInfo, cont: boolean) {
  const r = new RunReplay(info), w = new LogWriter(), chunks: string[] = [];
  const hold = () => { let n = 0; while (r.canStep && n++ < 60 * 60 * 10) { w.push(UP); r.step(UP); } };
  hold();
  chunks.push(w.take().log);
  if (cont) { r.continueRun(); w.mark(CONTINUE); hold(); }
  chunks.push(w.take().log);
  return { chunks, result: r.result() };
}

describe('테스트 모드 (?local=1) 의 다시 보기 목록: 끝까지 한 판만 · 메모리에만', () => {
  it('끝낸 판이 목록에 오르고, 그 기록으로 다시 돌리면 같은 결과다. 저장소에는 아무것도 더 쓰지 않는다', async () => {
    let t = 1_700_000_000_000;
    const store = mem();
    const api = createLocalApi(store, 'k', () => (t += 600_000));
    expect(await api.replayList()).toEqual([]);
    const { run, seed } = await api.start('arcade', 'normal', 'dragon', 1);
    const info: RunInfo = { mode: 'arcade', seed, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
    const played = crash(info, true);
    await api.chunk(run, 0, played.chunks[0], false);
    expect(await api.replayList()).toEqual([]);
    await expect(api.replayGet(run)).rejects.toMatchObject({ message: 'no run' });
    const ans = await api.chunk(run, 1, played.chunks[1], true);
    expect(ans.result).toEqual(played.result);
    expect(played.result).toMatchObject({ over: true, playing: false });

    const writes = store.writes, saved = store.m.get('k');
    const rows = await api.replayList();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: run, mode: 'arcade', difficulty: 'normal', ship: 'dragon', firstStage: 1, daily: null, rules: ACE_RULES, result: played.result });
    expect(Number.isNaN(Date.parse(rows[0].finishedAt))).toBe(false);
    expect(rows[0]).not.toHaveProperty('chunks');
    expect(rows[0]).not.toHaveProperty('seed');
    const got = await api.replayGet(run);
    expect(got.chunks).toEqual(played.chunks);
    expect(got.seed).toBe(seed);
    expect(await checkReplay({ info: { mode: got.mode, seed: got.seed, ship: got.ship, difficulty: got.difficulty, firstStage: got.firstStage }, rules: got.rules, chunks: got.chunks, want: got.result }))
      .toEqual(played.result);
    // 읽기는 저장소에 쓰지 않고, 저장된 것에 입력 기록 · 다시 보기 목록이 없다
    expect(store.writes).toBe(writes);
    expect(store.m.get('k')).toBe(saved);
    expect(saved).not.toContain(played.chunks[0].slice(0, 40));
    expect(Object.keys(JSON.parse(saved!)).sort()).toEqual(['mis', 'runs', 'state']);
    // 돌려받은 조각을 고쳐도 목록의 것은 그대로
    got.chunks.length = 0;
    expect((await api.replayGet(run)).chunks).toEqual(played.chunks);
    // 새로 고친 뒤 (새 API) 에는 없다 — 메모리에만 있었다
    expect(await createLocalApi(store, 'k', () => t).replayList()).toEqual([]);
  }, 30_000);

  it(`최근 ${REPLAY_KEEP}판만, 최근 것부터. 끝을 보내지 않은 판 · 싸우는 중에 끝낸 판은 없다. 오늘의 도전 판은 그날과 함께`, async () => {
    let t = 1_700_000_000_000;
    const api = createLocalApi(mem(), 'k', () => (t += 600_000));
    const done: string[] = [];
    for (let i = 0; i < REPLAY_KEEP + 1; i++) {
      const { run, seed } = await api.start('arcade', 'normal', 'dragon', 1);
      const p = crash({ mode: 'arcade', seed, ship: 'dragon', difficulty: 'normal', firstStage: 1 }, false);
      await api.chunk(run, 0, p.chunks[0], true);
      done.unshift(run);
    }
    expect((await api.replayList()).map(r => r.id)).toEqual(done.slice(0, REPLAY_KEEP));
    await expect(api.replayGet(done[REPLAY_KEEP])).rejects.toBeInstanceOf(ApiError);
    // 끝을 보내지 않은 판 (멈춤 창에서 그만둔 판) · 싸우는 중에 끝을 보낸 판
    const open = await api.start('arcade', 'normal', 'dragon', 1);
    await api.chunk(open.run, 0, '0*a', false);
    const quit = await api.start('arcade', 'normal', 'dragon', 1);
    const q = await api.chunk(quit.run, 0, '0*a', true);
    expect(q.result?.playing).toBe(true);
    expect((await api.replayList()).map(r => r.id)).toEqual(done.slice(0, REPLAY_KEEP));
    // 오늘의 도전
    const d = await api.dailyStart();
    const p = crash({ mode: 'endless', seed: d.seed, ship: d.ship, difficulty: 'normal', firstStage: 1 }, false);
    await api.chunk(d.run, 0, p.chunks[0], true);
    const rows = await api.replayList();
    expect(rows).toHaveLength(REPLAY_KEEP);
    expect(rows[0]).toMatchObject({ id: d.run, mode: 'endless', daily: d.day, ship: d.ship, result: p.result });
    expect((await api.replayGet(d.run)).seed).toBe(d.seed);
  }, 30_000);
});

describe('서버 답 다듬기 (ace_replay_list · ace_replay_get)', () => {
  const result = { mode: 'arcade', score: 100, rankScore: 100, kills: 1, seconds: 5, stage: 1, cleared: 0, done: false, bossKills: 0, bosses: 0, clears: 0, over: true, playing: false, ticks: 300 };
  const row = { id: 'r1', mode: 'arcade', difficulty: 'hard', ship: 'tiger', firstStage: 1, daily: null, rules: ACE_RULES, result, finishedAt: '2026-12-25T01:02:03+00:00' };

  it('한 줄: 모드 · 난이도 · 기체 · 결과가 이상하면 버린다', () => {
    expect(normalizeReplayRow(row)).toEqual(row);
    expect(normalizeReplayRow({ ...row, daily: '2026-12-25', mode: 'endless', result: { ...result, mode: 'endless' } })).toMatchObject({ mode: 'endless', daily: '2026-12-25' });
    expect(normalizeReplayRow({ ...row, firstStage: 99 })?.firstStage).toBe(1);
    for (const bad of [null, 'x', { ...row, id: 7 }, { ...row, mode: 'practice' }, { ...row, ship: 'nope' }, { ...row, difficulty: 'easiest' }, { ...row, result: null },
      { ...row, result: { ...result, mode: 'rush' } }, { ...row, result: { ...result, ticks: 'x' } }]) expect(normalizeReplayRow(bad)).toBeNull();
  });

  it('한 판: 씨앗 · 조각이 이상하면 버린다', () => {
    expect(normalizeReplayRun({ ...row, seed: 42, chunks: ['0*a', ''] })).toEqual({ ...row, seed: 42, chunks: ['0*a', ''] });
    for (const bad of [{ ...row, chunks: ['0'] }, { ...row, seed: null, chunks: ['0'] }, { ...row, seed: -1, chunks: ['0'] }, { ...row, seed: 1.5, chunks: ['0'] },
      { ...row, seed: 1, chunks: [] }, { ...row, seed: 1, chunks: [1] }, { ...row, seed: 1, chunks: 'x' }, { ...row, seed: 1 }]) expect(normalizeReplayRun(bad)).toBeNull();
  });

  it('서버 API: 부르는 함수 · 인자 · 거절은 ApiError, 그 밖의 실패는 그냥 Error', async () => {
    const asked: [string, unknown][] = [];
    const answers: Record<string, { data: unknown; error: { message: string } | null }> = {
      ace_replay_list: { data: [row, { ...row, id: 'bad', ship: 'nope' }, { ...row, id: 'r2' }, { ...row, id: 'r3' }, { ...row, id: 'r4' }], error: null },
      ace_replay_get: { data: { ...row, seed: 9, chunks: ['0*a'] }, error: null },
    };
    const sb: RpcClient = { rpc: (fn, args) => { asked.push([fn, args]); return Promise.resolve(answers[fn]); } };
    const api = createSupabaseApi(sb);
    expect((await api.replayList()).map(r => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(await api.replayGet('r1')).toMatchObject({ id: 'r1', seed: 9, chunks: ['0*a'] });
    expect(asked).toEqual([['ace_replay_list', undefined], ['ace_replay_get', { p_run: 'r1' }]]);
    // 다른 판이 돌아오면 (그럴 일은 없지만) 받지 않는다
    await expect(api.replayGet('other')).rejects.toBeInstanceOf(ApiError);
    for (const why of ['no run', 'no log', 'need login']) {
      answers.ace_replay_get = { data: null, error: { message: why } };
      await expect(api.replayGet('r1')).rejects.toMatchObject({ message: why });
      await expect(api.replayGet('r1')).rejects.toBeInstanceOf(ApiError);
    }
    answers.ace_replay_get = { data: null, error: { message: 'connection reset' } };
    await expect(api.replayGet('r1')).rejects.not.toBeInstanceOf(ApiError);
    answers.ace_replay_list = { data: null, error: null };
    await expect(api.replayList()).rejects.toThrow();
    answers.ace_replay_list = { data: [], error: null };
    expect(await api.replayList()).toEqual([]);
  });
});

describe('SQL (…_ace_replay.sql): 읽기만 · 로그인한 사람만 · 판 수', () => {
  const MIG = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url));
  const file = readdirSync(MIG).filter(f => f.endsWith('_ace_replay.sql'));
  const sql = file.length ? readFileSync(MIG + file[0], 'utf8') : '';

  it('함수 둘: stable · security definer · search_path · 권한은 authenticated 만', () => {
    expect(file).toHaveLength(1);
    for (const fn of ['ace_replay_list()', 'ace_replay_get(p_run uuid)']) {
      const at = sql.indexOf(`create or replace function public.${fn} returns jsonb`);
      expect(at, fn).toBeGreaterThan(0);
      expect(sql.slice(at, at + 200), fn).toMatch(/language plpgsql stable security definer set search_path = public as \$\$/);
    }
    for (const sig of ['ace_replay_list()', 'ace_replay_get(uuid)']) {
      expect(sql).toContain(`revoke all on function public.${sig} from public, anon, authenticated;`);
      expect(sql).toContain(`grant execute on function public.${sig} to authenticated;`);
    }
    expect(count(sql, "if uid is null then raise exception 'need login'; end if;")).toBe(2);
    expect(count(sql, 'uid uuid := auth.uid();')).toBe(2);
    // 쓰는 문장 · 판 시작 검사 · 표 권한이 없다
    const code = sql.split(/\r?\n/).filter(l => !l.trim().startsWith('--')).join('\n');
    expect(code).not.toMatch(/\b(insert|update|delete|truncate|alter|drop|perform)\b/i);
    expect(code).not.toMatch(/_require_open|_grant_sia_coin|_mission_add|grant (select|all)/i);
  });

  it(`목록은 ${REPLAY_KEEP}판 (기기 REPLAY_KEEP 와 같다), 내 판만`, () => {
    expect(Number(/limit (\d+)\) x;/.exec(sql)?.[1])).toBe(REPLAY_KEEP);
    expect(count(sql, 'r.user_id = uid')).toBe(2);
  });
});
