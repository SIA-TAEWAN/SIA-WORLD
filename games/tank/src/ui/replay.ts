/**
 * 방금 판 다시 보기 화면 — 보기만 한다 (AI 전 · 한 기기 2인 · 방 대전의 결과 화면에서 연다).
 *
 * 판 화면(GameScene)과 HUD 를 그대로 쓴다: 모든 턴을 '다른 기기가 둔 턴'처럼 턴 기록으로 돌린다
 * (방 대전에서 남의 턴을 보여 주는 길 — onRemoteTurn · updateRemote — 과 같다).
 * 장면에 물리는 net 은 방과 이어지지 않은 가짜다: 아무것도 보내지 않고, 턴이 시작될 때마다 그 턴의 기록을 하나 넣어 준다.
 *
 * 이 파일은 판 결과를 내는 어떤 길에도 닿지 않는다 (tests/replayFeed.test.ts 가 이 파일을 읽어 본다):
 *  - 서버 · 방 · 전적 · 미션 · 기기 저장 모듈을 하나도 import 하지 않는다.
 *  - 장면에 주는 onEnd · onQuit 은 여기서 만든 함수다 — 진짜 판의 것(offline.ts · online.ts)과 다른 함수라
 *    결과 올리기 · 패배 처리 · 방 정리가 불릴 수 없다.
 *  - 결과 화면은 다시 그리지 않는다: 숨겨 두었다가(app.ts launchOver) 닫으면 그대로 다시 보인다 (closeOver).
 */
import type { NetHooks } from '../net/protocol';
import type { ReplayScene } from '../scenes/GameScene';
import { NO_REPLAY, REPLAY_AGAIN, REPLAY_BUTTON, REPLAY_END, REPLAY_LABEL, REPLAY_LEAVE, nextSpeed, openReplay, type ReplayData, type ReplayFeed } from '../game/replayFeed';
import { app, closeOver, launchOver, toast } from './app';

/**
 * 지금 떠 있는 결과 화면의 버튼 줄에 🎬 다시 보기를 단다 (원래 버튼은 그대로 두고 뒤에 하나 더한다).
 * data 가 없으면 달지 않는다: 처음부터의 턴 기록이 이 기기에 없는 판 (중간에 판 상태를 받아 이어 왔는데 앞 기록을 못 받았다) · 백발백중.
 */
export function offerReplay(data: ReplayData | undefined) {
  const row = app.querySelector<HTMLElement>('.screen.result .result-card .actions');
  if (!data || !row || row.querySelector('#replay')) return;
  const btn = document.createElement('button');
  btn.className = 'btn';
  btn.id = 'replay';
  btn.textContent = REPLAY_BUTTON;
  btn.addEventListener('click', () => watchReplay(data));
  row.append(btn);
  row.classList.add('replayable');
}

/** 다시 보기를 연다. 기록대로 돌려 진짜 판의 끝이 그대로 나오지 않으면 열지 않고 알린다 */
function watchReplay(data: ReplayData) {
  const open = openReplay(data);
  if (!open) return void toast(NO_REPLAY);
  show(data, open, 1);
}

/** 다시 보기 한 번 (한 번 더 = 새로 한 번). rate: 빠르기 (1 · 2 · 4) */
function show(data: ReplayData, open: () => ReplayFeed, rate: number) {
  const feed = open();
  let scene: ReplayScene | null = null;
  let paused = false;
  /** 끝까지 봤다 (끝 창이 떠 있다) */
  let ended = false;
  /** 판이 기록과 달라졌다: 더 진행하지 않고 곧 닫는다 */
  let broken = false;
  /** 이 다시 보기가 닫혔다 (나가기 · 볼 수 없음 · 한 번 더 · 다른 화면이 열림) */
  let closed = false;

  /** 닫고 결과 화면으로 돌아간다 (이미 닫혔으면 false) */
  const close = () => {
    if (closed) return false;
    closed = true;
    closeOver();
    return true;
  };
  const leave = () => void close();
  /**
   * 그대로가 아니다 → 틀린 판을 보여 주지 않고 닫는다.
   * 장면이 턴을 계산하는 한가운데에서 불리므로, 진행만 바로 세우고(frozen) 닫기는 그 프레임이 끝난 뒤에 한다
   */
  const refuse = () => {
    if (broken) return;
    broken = true;
    setTimeout(() => {
      if (close()) toast(NO_REPLAY);
    }, 0);
  };

  // 방과 이어지지 않은 가짜 net: 보내는 것은 모두 버리고, 턴마다 기록을 넣고 맞춰 본다
  const net: NetHooks = {
    myIdx: -1,
    isHost: () => false,
    isBackup: () => false,
    frozen: () => paused || broken || closed,
    trusted: () => true,
    accepts: () => true,
    redraw: () => false,
    sendLive: () => undefined,
    sendTurn: () => undefined,
    attach: () => undefined,
    turnStarted: (m) => {
      const rec = feed.next(m);
      if (!rec || !scene) return refuse();
      // AI 가 넘겨받아 둔 턴 (방 대전에서 자리를 비운 사람의 탱크): 그 턴부터 AI 탱크다 — 서버가 기록을 다시 돌릴 때와 같다 (applyTurn)
      if (rec.ai && !m.cur.ai) scene.takeover(m.current);
      scene.onRemoteTurn(rec);
    },
    turnDone: (turn, hash) => {
      if (!feed.check(turn, hash)) refuse();
    },
  };

  // 멈춤 · 빠르기 버튼, 표시 글 (HUD 가 만들어진 뒤에 단다)
  let pauseBtn: HTMLButtonElement | null = null;
  let speedBtn: HTMLButtonElement | null = null;
  const mount = () => {
    const hud = document.querySelector<HTMLElement>('#hud-layer .hud');
    const quit = hud?.querySelector<HTMLElement>('.hud-top .quit');
    if (!hud || !quit || !scene) return;
    const live = scene;
    pauseBtn = document.createElement('button');
    pauseBtn.className = 'quit rp-ctl';
    pauseBtn.id = 'rp-pause';
    const paint = () => {
      pauseBtn!.textContent = paused ? '▶' : '⏸';
      pauseBtn!.setAttribute('aria-label', paused ? '계속 보기' : '멈춤');
    };
    paint();
    pauseBtn.addEventListener('click', () => {
      if (ended || broken || closed) return;
      paused = !paused;
      live.setPaused(paused);
      paint();
    });
    speedBtn = document.createElement('button');
    speedBtn.className = 'quit rp-ctl';
    speedBtn.id = 'rp-speed';
    speedBtn.setAttribute('aria-label', '빠르기');
    speedBtn.textContent = `${rate}×`;
    speedBtn.addEventListener('click', () => {
      if (ended || broken || closed) return;
      rate = nextSpeed(rate);
      live.setRate(rate);
      speedBtn!.textContent = `${rate}×`;
    });
    quit.after(pauseBtn, speedBtn);
    // 다시 보기 내내 떠 있는 표시 (턴 시계 자리 — 다시 보기에는 시계가 없다)
    const label = document.createElement('div');
    label.className = 'rp-label';
    label.textContent = REPLAY_LABEL;
    hud.querySelector('.timer-box')?.prepend(label);
  };

  /** 끝까지 봤다: 끝 창 (한 번 더 · 나가기). 판 화면은 끝난 모습 그대로 둔다 */
  const finished = () => {
    if (ended || broken || closed) return;
    ended = true;
    if (pauseBtn) pauseBtn.disabled = true;
    if (speedBtn) speedBtn.disabled = true;
    const box = document.createElement('div');
    box.className = 'rp-end';
    box.innerHTML = `<div class="rp-card" role="dialog" aria-label="${REPLAY_END}"><h3>${REPLAY_END}</h3><div class="rp-row"><button class="btn primary" id="rp-again">${REPLAY_AGAIN}</button><button class="btn" id="rp-leave">${REPLAY_LEAVE}</button></div></div>`;
    box.querySelector('#rp-again')!.addEventListener('click', () => {
      if (closed) return;
      closed = true; // 이 다시 보기는 여기까지 — 같은 빠르기로 새로 연다 (launchOver 가 지금 것을 치운다)
      show(data, open, rate);
    });
    box.querySelector('#rp-leave')!.addEventListener('click', leave);
    document.querySelector('#hud-layer .hud')?.append(box);
  };

  launchOver(
    {
      setups: data.setups,
      mapId: data.mapId,
      seed: data.seed,
      speed: data.speed,
      wind: data.options.wind,
      mode: data.options.mode,
      sudden: data.options.sudden,
      fullUlt: data.options.fullUlt,
      net,
      replay: {
        ready: (s) => {
          scene = s;
          s.setRate(rate);
          mount();
        },
      },
      // 판이 끝까지 갔다: 끝 상태가 진짜 판과 같을 때만 '끝'이라고 알린다 (다르면 볼 수 없는 판)
      onEnd: () => (scene && feed.matches(scene.matchState) ? finished() : refuse()),
      onQuit: leave,
    },
    // 다른 화면 · 새 판이 열려 치워졌다 (또는 판 화면을 불러오지 못했다): 더 할 일이 없다
    () => {
      closed = true;
    },
  );
}
