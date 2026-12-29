import Phaser from 'phaser';
import { COURT_H, COURT_W, PLAYER_R, WIN_SCORE } from '../game/constants';
import { packHighlight } from '../game/highlight';
import type { Side } from '../game/sim';
import { Match, type MatchEvent, type MatchSetup } from '../match/game';
import { OnlineMatch } from '../match/online';
import { getAiRpc, serverNow } from '../net/api';
import { MatchRecorder, pendingStore } from '../net/record';
import { AiMatchRecorder, localPending } from '../net/aiRecord';
import { CourtScene, type SceneData } from '../scenes/CourtScene';
import { zodiacFaceUrl } from '../assets';
import { esc, leaveRoom, nav, openSettings, screen, stage, state, toast } from './app';
import { DPR } from './dpr';
import { COLOR, css } from '../theme';
import { bubble, emoteChips, emoteHub, primaryPress, wireChips } from './emote';
import { sfx } from './sfx';
import { music } from './music';
import { mis, missionWatch } from './missions';
import { countAiPlay, missTip } from './coach';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';

declare global {
  interface Window {
    /** 점검용: 지금 진행 중인 경기 */
    __match?: Match;
    /** 점검용: 방금 끝난 온라인 경기의 동기화 수치 */
    __lastStats?: unknown;
  }
}

type Btn = 'left' | 'right' | 'jump';

/** AI 대전: 화면을 연 뒤 이만큼 안에 서버 씨앗이 오지 않으면 기록하지 않는 경기로 시작한다 (카운트다운 3초 + 5초) */
const SEED_WAIT_MS = 8000;

/** 경기 화면: 위에서부터 점수판 160 · 경기장 420 · 조작 (남은 자리) (세로 720 기준. 경기장은 규칙 판본 4 부터 예전 840 의 절반) */
export function showMatch(setup: MatchSetup) {
  const online = setup.mode === 'online';
  const room = online ? state.room : null;
  if (online && !room) return nav.lobby();
  const match: Match = room ? new OnlineMatch(setup, room, serverNow) : new Match(setup);
  window.__match = match;
  // 온라인: 방장은 시작 전에 서버에 연 경기(setup.matchId), 상대는 지금 그 경기에 들어간다. 끝나면(나가도) 각자 자기 몫을 올린다
  const recorder =
    room && state.api ? new MatchRecorder(state.api, setup, { store: pendingStore(state.user.id), openError: room.openErrorOf(setup.matchNo) }) : null;
  // AI 대전: 경기 시작을 서버에 알리고, 끝나면 승패를 올린다. 도중에 나가면 최소 시간(15초)이 지난 경기는 패배, 아니면 기록 없음.
  // 못 올린 결과는 기기에 맡겨 두었다가 다음 경기 시작 전에 다시 올린다 (새 경기를 시작하면 서버가 끝내지 않은 경기를 패배로 마감하므로)
  const aiRecorder = online ? null : new AiMatchRecorder(getAiRpc(setup.fighters[setup.mySide].char), { store: localPending(`siavolley:ai-pending:${state.user.id}`) });
  // AI 대전(188): 서버가 정한 씨앗으로 경기를 한다 (서버가 그 씨앗으로 내 조작 기록을 다시 돌려 승패를 정한다).
  // 카운트다운 동안 받으면 그 씨앗으로 바꾸고, 늦으면 '1'에서 조금 기다린다. 끝내 오지 않으면 기록하지 않는 경기로 시작한다
  if (aiRecorder) {
    match.hold = true;
    let settled = false;
    const release = () => {
      settled = true;
      match.hold = false;
    };
    const late = setTimeout(() => {
      if (settled) return;
      release();
      void aiRecorder.abandon();
    }, SEED_WAIT_MS);
    void aiRecorder.seed().then((seed) => {
      if (settled) return;
      clearTimeout(late);
      if (seed !== null && !match.reseed(seed)) void aiRecorder.abandon();
      release();
    });
  }
  // 그림을 받는 동안에도 경기 시계가 돌게 한다 (방장이 늦게 시작해 상대만 기다리지 않도록). 화면이 그려지기 시작하면 멈춘다
  let drawing = false;
  const pump = online ? setInterval(() => drawing || match.update(performance.now()), 50) : null;
  const me = match.mySide;
  // 🎯 경기 중 미션 알림 ('점수 내기'만. 경기 전의 오늘 진행에 이 경기의 내 점수를 더해 본다)
  const watchMissions = missionWatch(mis.today());
  // 처음 몇 판(AI 대전)은 실점할 때 요령 한 줄 (ui/coach.ts)
  if (!online) countAiPlay();
  let misses = 0;

  let game: Phaser.Game | null = null;
  let ro: ResizeObserver | null = null;
  let resultTimer: ReturnType<typeof setTimeout> | null = null;
  let cutTimer: ReturnType<typeof setTimeout> | null = null;

  const side = (s: Side) => {
    const f = setup.fighters[s];
    return `<div class="side s${s} ${s === me ? 'me' : ''}">
      <img class="av" src="${zodiacFaceUrl(f.char)}" alt="" />
      <div class="who"><span class="nm${[...f.name].length > 5 ? ' long' : ''}" data-nobrand>${esc(f.name)}</span><span class="dots" id="dots${s}">${'<i></i>'.repeat(WIN_SCORE)}</span></div>
      <b class="pt" id="pt${s}">0</b></div>`;
  };
  const root = screen(
    `<div class="score">${side(0)}
      <div class="mid"><div class="mid-btns"><button class="icon-btn" id="quit" aria-label="나가기">✕</button><button class="icon-btn" id="settings" aria-label="설정">⚙️</button></div>
        <div class="speed" id="speed">${online ? '' : 'AI 대전'}</div></div>
      ${side(1)}</div>
    <div class="court bg${setup.bg}" id="court"><div class="cutin" id="cutin"></div><div class="waitbox hidden" id="waitbox"></div>
      <div class="emo-say" id="say0"></div><div class="emo-say" id="say1"></div>
      <div class="emo-box s${me}" id="emo"><button type="button" class="emo-open" id="emo-open" tabindex="-1" aria-label="이모티콘">💬</button><div class="emo-tray hidden" id="emo-tray">${emoteChips()}</div></div></div>
    <div class="pad" id="pad">
      <div class="pad-move"><div class="pbtn" data-b="left">◀</div><div class="pbtn" data-b="right">▶</div></div>
      <div class="pbtn jump" data-b="jump">점프</div>
    </div>`,
    'match',
    'main',
    () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onHidden);
      if (pump) clearInterval(pump);
      ro?.disconnect();
      if (resultTimer) clearTimeout(resultTimer);
      if (cutTimer) clearTimeout(cutTimer);
      if (trayTimer) clearTimeout(trayTimer);
      chips.dispose();
      hub.dispose();
      says.forEach((b) => b.clear());
      match.dispose();
      // 경기마다 새 캔버스를 만든다: 지우기 전에 WebGL 문맥을 잡아 두었다가 직접 놓아 준다
      // (그냥 두면 브라우저가 문맥을 늦게 거둬, 여러 판 뒤 '문맥이 너무 많다' 경고·옛 문맥 끊김이 날 수 있다).
      // destroy(true) 는 다음 틱에 실제로 치우므로, Phaser 가 렌더러를 다 치운(DESTROY) 다음 틱에 놓는다 (서바이벌 gameView 와 같은 방식)
      const gl = glOf(game);
      if (game && gl) {
        game.events.once(Phaser.Core.Events.DESTROY, () =>
          setTimeout(() => {
            try {
              gl.getExtension('WEBGL_lose_context')?.loseContext();
            } catch {
              /* 이미 잃었거나 지원하지 않음 */
            }
          }, 0),
        );
      }
      game?.destroy(true);
      game = null;
      if (window.__match === match) delete window.__match;
    },
  );
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const courtEl = $('#court');
  const pad = $('#pad');
  const cutin = $('#cutin');
  const speedEl = $('#speed');
  const waitbox = $('#waitbox');
  const btnEls: Record<Btn, HTMLElement> = { left: $('[data-b="left"]'), right: $('[data-b="right"]'), jump: $('[data-b="jump"]') };

  // ---------- 이모티콘: 경기장 위쪽 내 자리 구석의 💬 → 말 여섯 개. 조작 버튼(아래 판)과 멀리 떨어져 있어 잘못 눌리지 않는다 ----------
  const says = [bubble($('#say0')), bubble($('#say1'))] as const;
  /** 말풍선을 그 캐릭터 머리 위(이름표 위)에 둔다. 경기장 좌표(COURT_W×COURT_H) → % */
  function placeSay(s: Side) {
    const v = match.playerView(s);
    const el = says[s].el;
    el.style.left = `${(Math.min(COURT_W - 110, Math.max(110, v.x)) / COURT_W) * 100}%`;
    el.style.top = `${(Math.max(70, v.y - PLAYER_R - 62) / COURT_H) * 100}%`;
  }
  const hub = emoteHub({
    link: room,
    myId: state.user.id,
    oppId: setup.fighters[me === 0 ? 1 : 0].id,
    mySide: me,
    show: (s, text) => {
      placeSay(s);
      says[s].say(text);
    },
    // 상대가 끊겨 AI 가 이어받은 뒤: 그 사람이 보낸 이모티콘을 AI 캐릭터 위에 띄우지 않는다
    oppGone: () => match instanceof OnlineMatch && match.solo,
  });
  const tray = $('#emo-tray');
  let trayTimer: ReturnType<typeof setTimeout> | null = null;
  function openTray(open: boolean) {
    if (trayTimer) clearTimeout(trayTimer);
    trayTimer = null;
    tray.classList.toggle('hidden', !open);
    // 열어 두고 잊어도 경기장을 계속 가리지 않게
    if (open) trayTimer = setTimeout(() => openTray(false), 4000);
  }
  const chips = wireChips($('#emo'), hub, () => openTray(false));
  $('#emo-open').addEventListener('pointerdown', (e) => {
    if (!primaryPress(e)) return;
    e.preventDefault();
    openTray(tray.classList.contains('hidden'));
  });

  // ---------- 조작: 키보드 + 터치(여러 손가락) → match.input ----------
  const keys = new Set<Btn>();
  /** 손가락(포인터) 번호 → 누르고 있는 버튼 */
  const touches = new Map<number, Btn>();
  /** 좌우를 함께 누르면 나중에 누른 쪽으로 */
  let lastDir: 'left' | 'right' = 'right';
  function apply() {
    const on = (b: Btn) => keys.has(b) || [...touches.values()].includes(b);
    const l = on('left');
    const r = on('right');
    match.input.left = l && (!r || lastDir === 'left');
    match.input.right = r && (!l || lastDir === 'right');
    match.input.jump = on('jump');
    for (const b of ['left', 'right', 'jump'] as const) btnEls[b].classList.toggle('down', on(b));
  }
  const keyBtn = (code: string): Btn | null =>
    code === 'ArrowLeft' || code === 'KeyA' ? 'left' : code === 'ArrowRight' || code === 'KeyD' ? 'right' : code === 'ArrowUp' || code === 'KeyW' || code === 'Space' ? 'jump' : null;
  const onKey = (e: KeyboardEvent) => {
    // PC: 숫자 1~6 = 이모티콘
    const emo = /^Digit[1-6]$/.test(e.code) ? Number(e.code.slice(5)) - 1 : -1;
    if (emo >= 0 && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !stage.querySelector('.dim')) {
      hub.send(emo);
      chips.sync();
      return;
    }
    const b = keyBtn(e.code);
    if (!b || stage.querySelector('.dim')) return;
    e.preventDefault();
    if (e.repeat) return;
    keys.add(b);
    if (b !== 'jump') lastDir = b;
    apply();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    const b = keyBtn(e.code);
    if (!b) return;
    keys.delete(b);
    apply();
  };
  function onHidden() {
    if (document.visibilityState !== 'hidden') return;
    releaseAll();
    // AI 대전(혼자 하는 판): 화면이 가려지면 멈춰 두고, 돌아와 [계속하기]를 눌러야 이어진다 (공이 날아오는 중에 돌아와 바로 실점하지 않게).
    // 온라인 경기는 멈출 수 없다. 이미 멈춰 있으면(나가기 · 설정 창) 그 창이 푼다
    if (online || match.paused || match.phase === 'over') return;
    match.paused = true;
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog"><h3>잠깐 멈췄어요</h3><p class="soft" style="text-align:center;margin:0">화면이 가려져서 경기를 멈춰 두었어요</p>
      <div class="actions"><button class="btn primary" data-resume>계속하기 ▶</button></div></div>`;
    dim.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('[data-resume]')) return;
      sfx('click');
      dim.remove();
      match.paused = false;
    });
    stage.append(dim);
  }
  function releaseAll() {
    keys.clear();
    touches.clear();
    apply();
  }
  /** 조작 영역의 어느 버튼 자리인가: 왼쪽 절반을 둘로 나눠 ◀ ▶, 오른쪽 절반은 점프 (버튼 그림보다 넓게 잡는다) */
  function zone(e: PointerEvent): Btn {
    const box = pad.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    return x < 0.27 ? 'left' : x < 0.54 ? 'right' : 'jump';
  }
  const onTouch = (e: PointerEvent) => {
    e.preventDefault();
    const b = zone(e);
    if (touches.get(e.pointerId) === b) return;
    touches.set(e.pointerId, b);
    if (b !== 'jump') lastDir = b;
    apply();
  };
  pad.addEventListener('pointerdown', (e) => {
    openTray(false);
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {
      /* 잡지 못해도 계속 */
    }
    onTouch(e);
  });
  // 누른 채로 옆 버튼으로 미끄러지면 그 버튼으로 바뀐다
  pad.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) onTouch(e);
  });
  const onTouchEnd = (e: PointerEvent) => {
    if (touches.delete(e.pointerId)) apply();
  };
  pad.addEventListener('pointerup', onTouchEnd);
  pad.addEventListener('pointercancel', onTouchEnd);
  // lostpointercapture 는 거품처럼 올라온다: 아이폰(WebKit)은 손가락이 닿은 안쪽 요소(.pad-move — .pbtn 은 pointer-events: none 이라 대상이 되지 않는다)를 저절로 잡아 두므로,
  // 판이 잡아 오면 버튼이 "놓쳤다"를 보낸다 → 그걸 판 자신의 것으로 알면 누르자마자 손이 떨어진 것이 된다. 판 자신의 것만 본다
  pad.addEventListener('lostpointercapture', (e) => {
    if (e.target === pad) onTouchEnd(e);
  });
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseAll);
  // 다른 앱으로 넘어가면(아이폰 홈 등) blur 가 오지 않을 수 있다: 누르고 있던 버튼을 놓는다
  document.addEventListener('visibilitychange', onHidden);

  // ---------- 나가기·설정 (창이 떠 있는 동안 AI 경기는 멈춘다) ----------
  $('#quit').addEventListener('click', () => {
    sfx('click');
    // 버튼에 포커스가 남으면 스페이스(점프)가 이 버튼을 다시 누른다
    (document.activeElement as HTMLElement | null)?.blur();
    releaseAll();
    // 온라인 경기는 멈출 수 없다 (창이 떠 있어도 계속 진행)
    if (!online) match.paused = true;
    // AI 대전: 시작하고 최소 시간이 지난 경기는 나가면 패배 (창을 띄워 둔 동안에도 서버 시계는 가므로 [나가기]를 누른 순간 다시 본다)
    const forfeitNow = () => !!aiRecorder && match.phase !== 'over' && aiRecorder.forfeitable();
    let forfeit = forfeitNow();
    // 상대가 사라져 내 AI 가 상대 자리를 맡고 있으면(solo) 나가도 내 패배가 아니다 (OnlineMatch.quit)
    const takenOver = () => match instanceof OnlineMatch && match.solo;
    const note = () =>
      online && takenOver()
        ? '상대가 나간 경기라 지금 나가도 패배가 아니에요 · 상대가 돌아오지 않으면 경기 시작 30분쯤 뒤 승리로 기록돼요'
        : online || forfeit
          ? '지금 나가면 패배로 기록돼요'
          : '지금 나가면 이 경기는 기록되지 않아요';
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog"><h3>경기를 그만둘까요?</h3><p class="soft" style="text-align:center;margin:0" data-note>${note()}</p>
      <div class="actions"><button class="btn" data-no>계속하기</button><button class="btn primary" data-yes>나가기</button></div></div>`;
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el.closest('[data-yes]')) {
        sfx('click');
        // 창을 띄워 둔 사이 패배로 기록되는 때가 되었으면, 바뀐 안내를 보여 주고 한 번 더 누르게 한다
        if (!forfeit && forfeitNow()) {
          forfeit = true;
          dim.querySelector<HTMLElement>('[data-note]')!.textContent = note();
          return;
        }
        dim.remove();
        if (match.phase !== 'over') {
          const solo = match instanceof OnlineMatch && match.solo;
          // 온라인: 상대에게 알리고(내 자리는 AI가 이어받는다) 방에서도 나간다.
          // 남은 사람의 경기는 계속되므로 방의 '경기 끝'은 알리지 않는다 (이미 혼자였으면 알린다)
          match.quit();
          // 내가 나갔다는 것을 내 기기가 서버에 알린다 (나는 패배, 상대는 승리).
          // 상대가 사라져 AI와 혼자 하던 중이었으면 '나갔다'를 적지 않은 몫을 올린다 → 사라진 상대 패 · 나 승 (forfeit_later)
          // 통신을 기다리지 않고 나간다 (못 보내면 기기에 적어 두었다가 다음에 로비에서 보낸다)
          if (recorder && match instanceof OnlineMatch) void recorder.finish({ reason: 'leave', leaver: me }, match.part());
          // AI 대전: 패배로 올리거나(최소 시간이 지난 경기) 서버에서 지운다. 통신을 기다리지 않고 나간다
          if (aiRecorder) void aiRecorder.leave(match.aiPart());
          if (room) {
            room.matchOver(setup.matchNo ?? 0, solo);
            leaveRoom();
          }
        } else if (room) {
          // 경기가 끝난 직후(결과 화면으로 넘어가기 전)에 나가기: 방에서도 나간다
          leaveRoom();
        }
        nav.lobby();
      } else if (el === dim || el.closest('[data-no]')) {
        sfx('click');
        dim.remove();
        match.paused = false;
      }
    });
    stage.append(dim);
  });
  $('#settings').addEventListener('click', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    releaseAll();
    if (online) return openSettings();
    match.paused = true;
    openSettings(() => (match.paused = false));
  });

  match.onOver = (result) => {
    // 방은 대기 상태로 돌아간다 (방 목록의 '경기중' 표시도 풀린다).
    // 내가 끊겼던 쪽이면 남은 사람은 아직 AI와 경기 중이므로 내 기기에서만 정리한다
    const iLeft = result.reason === 'leave' && result.leaver === me;
    // 상대의 taken 을 받았지만 내 연결은 멀쩡했다: 서버에 '나갔다'를 알리지 않으므로 패배로 보이지 않게
    if (iLeft && match instanceof OnlineMatch && !match.leftMarked) result.leftUnconfirmed = true;
    // 방장이 정상 종료했으면 결과도 함께 알린다 (상대가 끝 스냅샷을 못 받았어도 같은 결과로 끝나게)
    room?.matchOver(setup.matchNo ?? 0, !iLeft, result.reason === 'normal' && me === 0 ? { score: result.score, winner: result.winner, hl: result.highlight && packHighlight(result.highlight) } : undefined);
    if (match instanceof OnlineMatch) window.__lastStats = { side: me, solo: match.solo, ...match.stats };
    if (recorder) result.record = recorder.finish(result, match instanceof OnlineMatch ? match.part() : null);
    if (aiRecorder) result.aiRecord = aiRecorder.finish(result.winner === me, match.aiPart());
    stage.querySelector('.dim')?.remove();
    waitbox.classList.add('hidden');
    if (iLeft) {
      setCut(result.leftUnconfirmed ? '경기에서 빠졌어요<small>AI가 대신 마무리해요</small>' : '패배…<small>연결이 끊겨 AI가 대신했어요</small>', 'bad');
      cutin.dataset.k = 'over';
      sfx('volleyMiss');
      releaseAll();
    }
    resultTimer = setTimeout(() => nav.result(result), 1800);
  };

  // ---------- 가운데 큰 글자 (3·2·1 · 시작 · 득점 · 승리) ----------
  function setCut(html: string, cls = '', ms = 0) {
    if (cutTimer) clearTimeout(cutTimer);
    cutTimer = null;
    cutin.className = `cutin ${cls}`;
    cutin.innerHTML = html;
    if (!html) return;
    void cutin.offsetWidth;
    cutin.classList.add('pop');
    if (ms > 0) cutTimer = setTimeout(() => setCut(''), ms);
  }

  function paintScore() {
    const sc = match.state.score;
    for (const s of [0, 1] as const) {
      $(`#pt${s}`).textContent = String(sc[s]);
      $(`#dots${s}`).querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i < sc[s]));
    }
    // 배경음: 어느 쪽이든 매치 포인트(한 점만 더 내면 이김)가 되면 긴장 곡 (결과 화면까지 그대로)
    if (sc[0] >= WIN_SCORE - 1 || sc[1] >= WIN_SCORE - 1) music.play('boss');
  }
  function bump(s: Side) {
    const el = $(`#pt${s}`);
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  // ---------- 매 프레임: 이번에 생긴 일을 점수판·큰 글자에 반영 ----------
  let lastWait = 0;
  function frame(events: MatchEvent[]) {
    drawing = true;
    for (const s of [0, 1] as const) if (says[s].on) placeSay(s);
    // 상대 연결을 기다리는 중 (10초가 지나면 AI가 상대 캐릭터를 이어받는다)
    if (match.waitingSec !== lastWait) {
      lastWait = match.waitingSec;
      waitbox.classList.toggle('hidden', lastWait <= 0);
      if (lastWait > 0) waitbox.innerHTML = `상대 연결을 기다리는 중…<small>${lastWait}초 뒤에도 돌아오지 않으면 AI가 대신해요</small>`;
    }
    for (const e of events) {
      switch (e.t) {
        case 'count':
          setCut(String(e.n));
          break;
        case 'go':
          setCut('시작!', 'go', 700);
          break;
        case 'serve':
          if (cutin.dataset.k === 'point') {
            setCut('');
            delete cutin.dataset.k;
          }
          speedEl.textContent = online ? '' : 'AI 대전';
          speedEl.classList.remove('fast');
          break;
        case 'takeover': {
          // 상대가 나갔다: 그 자리의 캐릭터를 AI가 이어받아 끝까지 한다
          const nm = root.querySelector(`.side.s${e.side} .nm`);
          if (nm) nm.innerHTML = `<i class="ai-tag">AI</i>${esc(setup.fighters[e.side].name)}`;
          // 오른쪽 기기가 넘겨받은 경우: 방장이 확인해 주기 전에 미리 계산해 둔 점수가 이제 진짜 점수다
          paintScore();
          toast('상대가 나가서 AI가 대신해요', 3200);
          sfx('toggle');
          break;
        }
        case 'speedup':
          speedEl.textContent = `⚡ 빠르기 +${e.stage * 10}%`;
          speedEl.classList.add('fast');
          break;
        case 'point': {
          paintScore();
          bump(e.side);
          const sc = match.state.score;
          if (e.side === me) watchMissions(sc[me]);
          if (match.state.phase !== 'over') {
            const tip = !online && e.side !== me ? missTip(++misses) : '';
            setCut(`${e.side === me ? '득점!' : '실점…'}<small>${sc[0]} : ${sc[1]}</small>${tip ? `<em class="tip">💡 ${tip}</em>` : ''}`, e.side === me ? 'go' : 'bad');
            cutin.dataset.k = 'point';
          }
          break;
        }
        case 'over': {
          const sc = match.state.score;
          setCut(`${e.winner === me ? '승리!' : '패배…'}<small>${sc[0]} : ${sc[1]}</small>`, e.winner === me ? 'go' : 'bad');
          cutin.dataset.k = 'over';
          releaseAll();
          break;
        }
      }
    }
  }

  // ---------- Phaser: 캔버스는 화면 크기 × 기기 픽셀 배율, 장면 좌표는 COURT_W×COURT_H ----------
  const size = () => {
    const w = Math.max(120, courtEl.clientWidth);
    return { w, h: Math.round((w * COURT_H) / COURT_W) };
  };
  const boot = () => {
    const { w, h } = size();
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: courtEl,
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
    const data: SceneData = { match, bg: setup.bg, zoom: (w * DPR) / COURT_W, sfx: (name, opts) => sfx(name, opts), onFrame: frame };
    game.scene.add('court', CourtScene, true, data);
    let last = w;
    let timer: ReturnType<typeof setTimeout> | null = null;
    ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const s = size();
        if (s.w === last || !game) return;
        last = s.w;
        // 화면 크기가 바뀌면 캔버스와 카메라 배율만 다시 맞춘다 (경기는 그대로)
        game.scale.resize(Math.round(s.w * DPR), Math.round(s.h * DPR));
        (game.scene.getScene('court') as CourtScene | null)?.setZoom((s.w * DPR) / COURT_W);
      }, 150);
    });
    ro.observe(courtEl);
  };
  // 글꼴을 먼저 받아야 이름표가 제 글꼴로 그려진다
  const fonts = document.fonts?.load ? Promise.race([document.fonts.load('16px Jua'), new Promise((r) => setTimeout(r, 1200))]) : Promise.resolve();
  void fonts.then(
    () => root.isConnected && boot(),
    () => root.isConnected && boot(),
  );
  paintScore();
}

/** WebGL 렌더러일 때만 그 문맥 (캔버스 렌더러·아직 안 만들었으면 null) */
function glOf(game: Phaser.Game | null): WebGLRenderingContext | null {
  try {
    const r = game?.renderer;
    return r && r.type === Phaser.WEBGL ? ((r as Phaser.Renderer.WebGL.WebGLRenderer).gl ?? null) : null;
  } catch {
    return null;
  }
}
