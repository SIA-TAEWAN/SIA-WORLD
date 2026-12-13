import Phaser from 'phaser';
import { COMBO_MAX, END_AFTER_GO, FALSE_START_PENALTY, TRACK_LEN } from '../game/constants';
import { formatTime, livePlace } from '../game/ranking';
import type { SoloStart } from '../net/solo';
import { RaceGame } from '../race/game';
import { RaceScene, type SceneData } from '../scenes/RaceScene';
import { zodiacFaceUrl } from '../assets';
import { DAILY_GAME, dailyMs } from '../game/daily';
import { LOCAL_MODE } from '../net/api';
import { worldDailyRanking, type DailyRow } from '../net/world';
import { fontsReady, nav, screen, stage, state } from './app';
import { DPR } from './dpr';
import { COLOR, css } from '../theme';
import { sfx } from './sfx';
import { music } from './music';
import { missionWatch } from './missions';
import { isBeginner } from '../game/coach';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';

/** 손가락으로 누르는 기기 (버튼 아래 안내에서 키보드 글을 뺀다) */
const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** 배경음을 보스 곡(마지막 직선)으로 바꾸는 지점: 트랙 길이의 이 비율 */
const FINAL_STRETCH = 0.7;

declare global {
  interface Window {
    /** 점검용: 지금 진행 중인 판 */
    __race?: RaceGame;
  }
}

/** 경기 화면: 위에서부터 HUD 15% · 트랙 55% · 버튼 30% */
export function showRace(start: SoloStart) {
  const api = state.api;
  if (!api) return nav.lobby();
  const race = new RaceGame(api, start);
  window.__race = race;
  // 판 전 이번 주 순위 (결과 화면이 판 뒤 순위와 비교해 '이번 주 N위 ↑'). 오늘의 도전 날짜가 있는 판만.
  // 앞 판 기록이 아직 올라가는 중이면(결과 화면에서 바로 '다시 도전') 그것이 끝난 뒤에 읽는다
  const prevDaily = state.dailyAfter;
  state.dailyAfter = null;
  const afterPrev = prevDaily ? prevDaily.catch(() => undefined) : Promise.resolve();
  if (start.day)
    race.weekBefore = afterPrev
      .then(() => api.weeklyPlace())
      .catch(() => undefined);
  // 판 전 그날 순위 (고스트가 있을 때만): 결과 화면이 '1위보다'와 '1위 고스트보다'를 가른다 (고스트가 그 사람의 더 느린 판일 수 있다)
  if (start.day && race.ghost && !LOCAL_MODE) {
    const row = (r: DailyRow) => ({ place: Number(r.place), nickname: r.nickname, ms: dailyMs(r) });
    const day = start.day;
    race.dayBefore = afterPrev
      .then(() => worldDailyRanking(DAILY_GAME, day))
      .then((r) => (r ? { top: r.top.map(row), mine: r.mine ? row(r.mine) : null } : null))
      .catch(() => null);
  }
  const me = race.mySlot;

  let game: Phaser.Game | null = null;
  let ro: ResizeObserver | null = null;
  let resultTimer: ReturnType<typeof setTimeout> | null = null;
  /** 가려진 탭에서 끝난 판: 돌아오면 결과 화면을 여는 감시 */
  let onShow: (() => void) | null = null;
  const dropShow = () => {
    if (onShow) document.removeEventListener('visibilitychange', onShow);
    onShow = null;
  };
  /** '경기를 그만둘까요?' 창 (#stage 에 붙으므로 화면이 바뀔 때 함께 치운다) */
  let quitDim: HTMLElement | null = null;
  // 키보드: 점프 = 스페이스·↑·W·엔터, 슬라이딩 = ↓·S
  const keyKind = (code: string): 'jump' | 'slide' | null =>
    code === 'Space' || code === 'Enter' || code === 'ArrowUp' || code === 'KeyW' ? 'jump' : code === 'ArrowDown' || code === 'KeyS' ? 'slide' : null;
  const onKey = (e: KeyboardEvent) => {
    // 나가기 창에서 Esc = '계속 달리기'
    if (e.key === 'Escape' && quitDim?.isConnected) {
      e.preventDefault();
      quitDim.remove();
      return;
    }
    const kind = keyKind(e.code);
    // 나가기 창이 열려 있으면 달리기 키로 보지 않는다 (엔터·스페이스는 창을 열 때 초점을 준 버튼이 받는다)
    if (!kind || quitDim?.isConnected) return;
    e.preventDefault();
    if (!e.repeat) press(kind);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (keyKind(e.code)) up();
  };

  const root = screen(
    `<div class="hud">
      <div class="hud-top">
        <button class="icon-btn" id="quit" aria-label="나가기">✕</button>
        <div class="time" id="time">0.00<small>초</small></div>
        <div class="place" id="place"><b>-</b>등</div>
      </div>
      <div class="prog" id="prog"><div class="rail"><i></i></div><span class="flag">🏁</span>
        ${race.roster.map((r) => `<img data-slot="${r.slot}" class="${r.slot === me ? 'me' : r.role === 'ghost' ? 'ghost' : ''}" src="${zodiacFaceUrl(r.char)}" alt="" />`).join('')}
      </div>
    </div>
    <div class="track" id="track"><div class="cutin" id="cutin"></div><div class="spd" id="spd"></div></div>
    <div class="pad solo" id="pad"><div class="pad-btns"><div class="go-btn slide" id="slide">슬라이딩</div><div class="go-btn" id="go">출발</div></div>
      <p class="hint" id="hint">스페이스 키 · 이 아래 아무 곳이나 눌러도 돼요</p></div>`,
    'race',
    'main',
    () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      ro?.disconnect();
      if (resultTimer) clearTimeout(resultTimer);
      dropShow();
      quitDim?.remove();
      quitDim = null;
      // 이 판의 기록 올리기가 아직 끝나지 않았을 수 있다: 다음 판의 판 전 주간 순위는 이것을 기다린다
      if (race.dailySaved) state.dailyAfter = race.dailySaved;
      // 도착 뒤 바로 나가도 다음 판 고스트 읽기는 이 판 고스트 올리기를 기다린다 (결과 화면을 거치면 거기서 다시 넣는다)
      if (race.ghostSaved) state.ghostAfter = race.ghostSaved;
      race.dispose();
      if (game) destroyGame(game);
      game = null;
      if (window.__race === race) delete window.__race;
    },
  );
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const trackEl = $('#track');
  const pad = $('#pad');
  const goBtn = $('#go');
  const hint = $('#hint');
  const timeEl = $('#time');
  const placeEl = $('#place');
  const spdEl = $('#spd');
  const cutin = $('#cutin');
  const rail = $<HTMLElement>('.rail i');
  const icons = [...root.querySelectorAll<HTMLImageElement>('#prog img')];

  /** 버튼이 둘(슬라이딩·점프)로 나뉘어 있는가. 출발 전에는 '출발' 하나 */
  let split = false;
  /** 처음 온 사람 (아직 완주한 적 없음): 카운트 중에 먼저 눌러도 부정 출발 대신 안내만, 낮은 막대가 다가오면 슬라이딩 버튼을 반짝인다 */
  const beginner = isBeginner(state.user.id, state.best);
  /** '아직이에요' 안내를 보이는 끝 시각 (performance.now) */
  let warnUntil = 0;
  function press(kind: 'jump' | 'slide') {
    // 출발 전에는 어느 쪽을 눌러도 출발
    const k = split ? kind : 'jump';
    pad.classList.add(k === 'slide' ? 'down-l' : 'down');
    const ph = race.phase();
    const mineNow = me >= 0 ? race.view(me) : null;
    // 출발! 전에 누름: '제자리에' 때는 원래 무시된다. 카운트 때는 부정 출발(0.5초 늦게 저절로 출발)이지만 처음 온 사람에게는 안내만
    if (mineNow?.state === 'wait' && (ph === 'intro' || (ph === 'ready' && beginner))) {
      warnUntil = performance.now() + 1200;
      sfx('click');
      return;
    }
    race.press(k);
  }
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    // 버튼 영역 어디를 눌러도 인식: 왼쪽 반은 슬라이딩, 오른쪽 반은 점프
    const box = pad.getBoundingClientRect();
    press(e.clientX < box.left + box.width / 2 ? 'slide' : 'jump');
  });
  function up() {
    pad.classList.remove('down', 'down-l');
  }
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('pointerleave', up);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);

  $('#quit').addEventListener('click', () => {
    if (quitDim?.isConnected) return;
    const dim = document.createElement('div');
    quitDim = dim;
    dim.className = 'dim';
    // 이미 도착했으면(기록을 보냈음) 나가도 기록은 서버로 간다 (저장 결과는 아직 모를 수 있다)
    const note = race.record ? '도착 기록은 이미 보냈어요 · 결과 화면만 건너뛰어요' : '나가면 이번 판 기록은 남지 않아요';
    dim.innerHTML = `<div class="dialog"><h3>경기를 그만둘까요?</h3><p class="soft" style="text-align:center;margin:0">${note}</p>
      <div class="actions"><button class="btn" data-no>계속 달리기</button><button class="btn primary" data-yes>나가기</button></div></div>`;
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el.closest('[data-yes]')) {
        dim.remove();
        nav.lobby();
      } else if (el === dim || el.closest('[data-no]')) dim.remove();
    });
    stage.append(dim);
    // 엔터·스페이스가 창의 버튼으로 가게 '계속 달리기'에 초점을 준다 (실수로 눌러도 나가지 않는 쪽)
    dim.querySelector<HTMLButtonElement>('[data-no]')?.focus();
  });

  // 가려진 탭에서 끝났으면(숨김 타이머가 끝 판정까지 함) 결과 화면은 돌아온 뒤에 연다
  // (안 그러면 가려진 채 결과 화면이 열리고 순위 효과음이 들리며, 돌아오면 연출이 이미 지나가 있다)
  race.onOver = (results) => {
    const open = () => {
      dropShow();
      resultTimer = setTimeout(() => nav.result(race, results), 1400);
    };
    if (!document.hidden) return open();
    dropShow();
    onShow = () => {
      if (!document.hidden) open();
    };
    document.addEventListener('visibilitychange', onShow);
  };

  // ---------- 가운데 큰 글자 (카운트 3 · 2 · 1 · 출발! · 부정 출발 · 도착) ----------
  let cutKey = '';
  function setCut(key: string, html: string, cls = '') {
    if (key === cutKey) return;
    cutKey = key;
    cutin.className = `cutin ${cls}`;
    cutin.innerHTML = html;
    if (html) {
      void cutin.offsetWidth;
      cutin.classList.add('pop');
    }
  }

  // ---------- 매 프레임: HUD ----------
  let lastPhase = '';
  let lastTime = '';
  let lastPlace = 0;
  let lastBtn = '';
  let lastCount = 0;
  let lastSpd = -1;
  // 🎯 오늘의 미션 달성 알림: 판을 시작할 때의 오늘 진행 + 이 판의 지금까지 통계
  const watch = missionWatch();
  function frame() {
    const mst = race.missionStats();
    if (mst) watch.update(mst);
    const phase = race.phase();
    const t = race.clock();
    const mine = me >= 0 ? race.view(me) : null;
    // 카운트 숫자가 바뀔 때마다 '삑', 출발! 에 높은 '삐-'
    const count = race.countdown();
    if (count !== lastCount) {
      if (count > 0) sfx('raceReady');
      lastCount = count;
    }
    if (phase !== lastPhase) {
      if (phase === 'go' && lastPhase !== '') sfx('raceGo');
      lastPhase = phase;
    }
    // 큰 글자
    if (mine?.state === 'foul') setCut('foul', '실격!<small>출발 전에 눌렀어요</small>', 'bad');
    else if (mine?.finishMs != null && race.amRacing()) setCut('fin', `도착!<small>${formatTime(mine.finishMs)}초</small>`, 'go');
    else if (mine?.state === 'wait' && phase !== 'go' && performance.now() < warnUntil) setCut('warn', '아직이에요!<small>출발! 이 뜨면 눌러요</small>', 'bad');
    else if (race.falseStart && mine?.state === 'wait') setCut('false', `부정 출발!<small>${FALSE_START_PENALTY}초 늦게 출발해요</small>`, 'bad');
    else if (phase === 'intro') setCut('intro', '제자리에<small>3 · 2 · 1 다음 출발! 에 누르기</small>');
    else if (phase === 'ready' && count > 0) setCut(`c${count}`, `${count}`, 'count');
    else if (phase === 'ready') setCut('go', '출발!', 'go'); // 같은 장면에서 출발 순간을 지난 경우 ('0' 대신)
    else if (phase === 'go' && t < 0.9) setCut('go', '출발!', 'go');
    // 출발! 이 지났는데 아직 출발하지 않았으면 (무엇을 눌러야 할지 모를 때)
    else if (phase === 'go' && mine?.state === 'wait' && t >= 1.2) setCut('tap', '눌러서 출발!<small>👇 아래 버튼</small>', 'go');
    else if (phase === 'over') setCut('over', '경기 끝!');
    else setCut('', '');

    // 시간: 내가 도착하면 그 기록에서 멈춘다
    const ms = mine?.finishMs ?? Math.max(0, Math.min(t, END_AFTER_GO) * 1000);
    const ts = formatTime(ms);
    if (ts !== lastTime) {
      lastTime = ts;
      timeEl.firstChild!.textContent = ts;
    }
    const entries = race.entries();
    const place = me >= 0 ? livePlace(entries, me) : 0;
    if (place !== lastPlace) {
      lastPlace = place;
      placeEl.innerHTML = place ? `<b>${place}</b>등` : '-';
    }
    for (const img of icons) {
      const v = race.view(Number(img.dataset.slot));
      img.style.left = `${Math.min(100, (v.x / TRACK_LEN) * 100).toFixed(1)}%`;
    }
    if (mine) rail.style.width = `${Math.min(100, (mine.x / TRACK_LEN) * 100).toFixed(1)}%`;
    // 배경음: 내가 달리는 중에 트랙 70%를 넘으면 마지막 직선 곡 (도착한 뒤에도 결과 화면까지 그대로)
    if (mine && mine.state !== 'wait' && mine.state !== 'foul' && mine.x >= TRACK_LEN * FINAL_STRETCH) music.play('boss');

    // 버튼: 출발 전 '출발' 하나, 달리는 중에는 '슬라이딩'(왼쪽)과 '점프'(오른쪽)
    // GO 전에는 '출발'을 흐리게 두고 'GO! 뒤에' (밝은 '출발' 버튼이 GO 전에 누르게 만들어 첫 판이 실격으로 끝나곤 했다)
    let label = '출발';
    let off = false;
    let pulse = false;
    if (!mine) [label, off] = ['-', true];
    else if (mine.state === 'foul') [label, off] = ['실격', true];
    else if (mine.state === 'done') [label, off] = ['도착!', true];
    else if (mine.state !== 'wait') label = '점프';
    else if (phase !== 'go' || race.falseStart) [label, off] = ['출발! 뒤에', true];
    else [label, pulse] = ['출발!', true];
    if (label !== lastBtn) {
      lastBtn = label;
      goBtn.textContent = label;
      goBtn.classList.toggle('off', off);
      goBtn.classList.toggle('pulse', pulse);
      split = label === '점프';
      pad.classList.toggle('solo', !split);
      hint.textContent = split
        ? TOUCH
          ? '바로 앞에서 넘으면 ⚡퍼펙트 · 🚩 막대는 슬라이딩'
          : '점프 스페이스·↑ · 🚩 슬라이딩 ↓·S · 바로 앞에서 ⚡퍼펙트'
        : label === '출발! 뒤에'
          ? beginner
            ? '3 · 2 · 1 다음 출발! 이 뜨면 눌러요'
            : `먼저 누르면 부정 출발 (${FALSE_START_PENALTY}초 늦게)`
          : off
            ? ''
            : TOUCH
            ? '이 아래 아무 곳이나 눌러도 돼요'
            : '스페이스 키 · 이 아래 아무 곳이나 눌러도 돼요';
    }
    // 속도 단계 (퍼펙트 콤보): 0 이면 숨긴다
    const spd = mine && mine.state !== 'wait' && mine.state !== 'foul' ? mine.combo : 0;
    if (spd !== lastSpd) {
      const up = spd > lastSpd && lastSpd >= 0;
      lastSpd = spd;
      spdEl.innerHTML = spd > 0 ? `⚡ 속도 <b>${spd}</b>단${spd >= COMBO_MAX ? ' · 최고!' : ''}<i style="width:${((spd / COMBO_MAX) * 100).toFixed(0)}%"></i>` : '';
      spdEl.classList.toggle('on', spd > 0);
      spdEl.classList.toggle('max', spd >= COMBO_MAX);
      if (up) {
        spdEl.classList.remove('bump');
        void spdEl.offsetWidth;
        spdEl.classList.add('bump');
      }
    }
    // 처음 온 사람: 낮은 막대가 가까이 오면 슬라이딩 버튼을 반짝인다 (어느 버튼인지만 알려 준다. 누를 때는 정하지 않는다)
    const cue = beginner && split && mine?.state === 'run' && barAhead(mine.x, mine.logX);
    if (cue !== lastCue) {
      lastCue = cue;
      pad.classList.toggle('cue-slide', cue);
    }
  }
  let lastCue = false;
  /**
   * 내 앞 8m 안에 다음 방해물이 낮은 막대인가 (진흙·부스트 발판은 건너뛴다).
   * 통나무는 굴러오므로 지금 위치 (내 view 의 logX: 구르기 전 undefined = 놓인 자리, 사라지면 -1) 로 본다 —
   * 아직 남은 통나무가 막대보다 먼저면 깜빡이지 않는다 (슬라이딩하면 통나무에 걸린다).
   */
  const hazards = race.obs.filter((o) => o.kind !== 'boost' && o.kind !== 'mudShort' && o.kind !== 'mudLong');
  function barAhead(x: number, logX: number | undefined): boolean {
    let next: { kind: string; at: number } | null = null;
    for (const o of hazards) {
      let at = o.x;
      if (o.kind === 'log' && logX !== undefined) {
        if (logX < 0) continue;
        at = logX;
      }
      if (at + o.len < x) continue;
      if (!next || at < next.at) next = { kind: o.kind, at };
    }
    return !!next && next.kind === 'bar' && next.at - x <= 8;
  }

  // ---------- Phaser ----------
  const size = () => ({ w: Math.max(200, trackEl.clientWidth), h: Math.max(160, trackEl.clientHeight) });
  const data = (): SceneData => {
    const { w, h } = size();
    return { race, width: w, height: h, dpr: DPR, sfx: (name, opts) => sfx(name, opts), onFrame: frame };
  };
  const boot = () => {
    const { w, h } = size();
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: trackEl,
      width: Math.round(w * DPR),
      height: Math.round(h * DPR),
      backgroundColor: css(COLOR.skyMid),
      banner: false,
      audio: { noAudio: true },
      input: { keyboard: false, mouse: false, touch: false, gamepad: false },
      scale: { mode: Phaser.Scale.NONE, autoRound: true },
      render: { antialias: true, powerPreference: 'high-performance' },
      scene: [],
    });
    fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
    guardGl(game); // 휴대폰이 백그라운드에서 지운 그림(캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
    game.scene.add('race', RaceScene, true, data());
    let last = `${w}x${h}`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const s = size();
        const key = `${s.w}x${s.h}`;
        if (key === last || !game) return;
        last = key;
        // 화면 크기가 바뀌면 캔버스를 다시 맞추고 장면을 새로 그린다 (경기 상태는 그대로)
        game.scale.resize(Math.round(s.w * DPR), Math.round(s.h * DPR));
        game.scene.getScene('race')?.scene.restart(data());
      }, 150);
    });
    ro.observe(trackEl);
  };
  // 글꼴을 먼저 받아야 이름표가 제 글꼴로 그려진다
  // (출발 화면이 race_go 전에 받아 두므로 보통 바로 끝난다)
  void fontsReady().then(() => root.isConnected && boot());
  frame();
}

/** Phaser 게임을 치우면서 WebGL 컨텍스트도 놓는다 (Phaser destroy 는 loseContext 를 부르지 않는다 — 아이폰은 컨텍스트 수 · GPU 메모리가 빠듯하다) */
function destroyGame(g: { renderer: unknown; events: { once(ev: string, fn: () => void): unknown }; destroy(removeCanvas: boolean): void }) {
  const gl = (g.renderer as { gl?: WebGLRenderingContext } | null)?.gl;
  if (gl) g.events.once('destroy', () => setTimeout(() => { try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* 이미 잃음 */ } }, 0));
  g.destroy(true);
}
