/**
 * 빠른 대전 (화면): 대기실의 ⚡ 빠른 대전 → 찾기 창 → 서버가 짝지은 상대와 방에서 만나 판을 연다.
 * 서버 쪽 약속은 supabase/migrations/…_tank_quick.sql 맨 위, 찾기 제어기는 net/quickSearch.ts (시아대전과 같이 쓴다).
 *
 *   찾기 (2초마다 backend.quick)
 *     → 답 pair: quickSeat(code, 내 탱크) 로 그 짝의 방에 앉고 · 방 채널에 붙고 · 그 방을 따라간다 (lobby.follow)
 *     → 방에 두 자리가 차고 상대 기기가 방 채널에 보이면 startGame — 두 기기가 다 부르고 서버가 먼저 닿은 쪽만 연다
 *     → 방이 게임 중이 되면 (방 줄을 다시 읽어서, 또는 찾기의 답 'play' 로) 판 화면으로
 *   12초 안에 판이 열리지 않으면 제어기가 못 만난 것으로 알리고 (drop) 다시 찾는다 → onUnpair: 자리 · 방 채널 · 따라가기를 걷는다
 *
 * 판이 열렸는데 이 기기가 모르고 떠나는 일이 없게: 서버는 내가 낀 판이 열려 있으면 무엇을 물었든(찾기 · 그만 찾기 · 쉬기)
 * 'play' 로 답한다 → 여기서는 그 답을 받으면 찾기를 멈추고 그 판으로 들어간다 (방 채널을 떠난 뒤였으면 다시 붙어 판 상태를 받는다).
 * 대기실을 떠날 때(leave)도 그만 찾기의 답까지 기다리고, 답을 받지 못했으면 '판이 없다'로 치지 않고 대기실이 다시 묻게 한다 (QuickHost.unsure).
 *
 * 이 파일은 판 · 방 채널을 직접 만들지 않는다 (ui/online.ts 가 가진 것을 QuickHost 로 받아 쓴다).
 */
import { TANKS, TANK_IDS, tankOr, type TankChoice } from '../game/data';
import { pairStage, tierText } from '../game/rating';
import { randomSeed } from '../game/rng';
import { isTankOpen } from '../game/unlock';
import type { Backend, MatchFinish, Room } from '../net/backend';
import type { LobbySession } from '../net/lobby';
import { createQuickSearch, type QuickAsk, type QuickEnd, type QuickPair, type QuickSearch } from '../net/quickSearch';
import { CLIENT_VERSION, type RoomSession } from '../net/room';
import { state } from './app';
import { escapeHtml } from './hud';
import { lockBadge, lockTitle } from './lock';
import { rateLine, type RateFault } from './rate';
import { sfx } from './sfx';
import { save } from './storage';
import { tankSvg } from './tankSvg';

const QUICK_END: Record<Exclude<QuickEnd, 'old'>, string> = {
  meet: '상대와 만나지 못했어요 — 잠시 뒤 다시 찾아 주세요',
  giveup: '지금은 찾는 사람이 없어요 — 잠시 뒤 다시 찾거나, 방을 만들어 친구를 불러 보세요',
  closed: '지금은 이 게임이 닫혀 있어요',
  lost: '통신이 잠깐 안 돼요 — 잠시 뒤 다시 찾아 주세요',
  refused: '빠른 대전을 시작하지 못했어요 — 새로고침한 뒤 다시 해 주세요',
};
/** 만나는 동안 그 방 줄을 다시 읽는 간격 (방이 바뀌었다는 알림이 늦거나 안 올 때를 대비한다) */
const MEET_POLL_MS = 1500;
/** 빠른 대전 판의 설정 (서버가 정한다 — start_game) */
export const QUICK_RULES_TEXT = '아이템 없이 · 랜덤 맵 · 일반 모드 · 바람 보통 · 1.5배';
/** 게임 중 [나가기]를 물을 때 덧붙이는 한 줄 */
export const QUICK_QUIT_NOTE = '빠른 대전: 나가도 판은 끝까지 가고, 그 결과가 전적과 실력 점수에 반영돼요.';

/** 결과 화면에 실력 점수 줄이 들어갈 칸 (showResult 의 head — 제목 아래. 미션 칸이 떠도 스크롤 없이 보이는 자리다) */
export const RATE_SLOT = '<div id="rate" class="rate-box"></div>';
/**
 * 결과 화면의 실력 점수 줄을 채운다. el = 그 결과 화면의 칸 (화면을 떠났으면 아무것도 하지 않는다 — 다음 판의 칸을 채우지 않게 칸을 받아 쓴다),
 * res = 서버의 답, 또는 받지 못한 까닭 (글은 ui/rate.ts)
 */
export function fillRate(el: HTMLElement | null, res: MatchFinish | RateFault, draw: boolean): void {
  if (el?.isConnected) el.innerHTML = rateLine(res, draw);
}

/** ui/online.ts 가 가진 것 (대기실 · 방 채널 · 판) */
export interface QuickHost {
  backend: Backend;
  lobby: LobbySession;
  me(): { id: string; name: string };
  /** 판이 화면에 떠 있나 */
  inGame(): boolean;
  /** 그 방의 채널에 붙는다 (이미 붙어 있으면 그대로) */
  openRoom(id: string): Promise<RoomSession>;
  /** 그 방의 채널에 붙어 있으면 그것 */
  roomOpen(id: string): RoomSession | null;
  /** 그 방의 채널에서 떠난다 (다른 방에 붙어 있으면 그대로 둔다) */
  closeRoom(id: string): Promise<void>;
  /** 판을 처음부터 연다 (시작 전부터 방 채널에 붙어 있던 기기) */
  start(room: Room): void;
  /**
   * 이미 흐르는 판에 들어간다: left 가 끝난 뒤 방 채널에 다시 붙어 판 상태를 받는다.
   * 판이 화면에 떴거나, 들어가지 못해 대기실로 돌아왔을 때 끝난다
   */
  rejoin(room: Room, left: Promise<void>): Promise<void>;
  /** 서버의 답을 받지 못해, 내가 낀 판이 시작됐는지 모른다: 대기실에 있는 동안 다시 묻는다 (있으면 QuickUi.enter 를 부른다) */
  unsure(): void;
}

interface Meeting {
  pair: QuickPair;
  roomId: string | null;
  /** startGame 을 불렀다 (한 번만) */
  starting: boolean;
  /** 대기실 접속 표시에 이 방을 올렸다 */
  shown: boolean;
  off: (() => void)[];
}

export interface QuickUi {
  /** 대기실의 ⚡ 빠른 대전 단추: 안내 · 탱크 고르기 → 찾기 */
  open(): void;
  /** 바로 찾는다 (끝난 판 뒤의 [다른 상대 찾기]). ready = 먼저 끝나야 하는 일 (끝난 판의 방에서 나가기) — 찾기 창은 바로 띄우고 그 뒤에 찾는다 */
  begin(ready?: Promise<unknown>): void;
  /** 찾는 중 · 만나는 중인가 */
  busy(): boolean;
  /** 서버가 알려 준, 내가 낀 판으로 들어간다 (찾던 중이면 그만두고) */
  enter(room: Room): void;
  /**
   * 대기실을 떠난다: 찾기를 그만두고 창을 닫는다. → 떠나도 되는가.
   * 그만두는 사이에 판이 시작됐으면 그 판으로 들어가고 false (떠나면 내 탱크를 AI 가 조종하는 점수 판이 나 모르게 끝난다)
   */
  leave(): Promise<boolean>;
}

export function createQuickUi(host: QuickHost): QuickUi {
  let search: QuickSearch | null = null;
  let meet: Meeting | null = null;
  /** 들어간 판의 방 (같은 판에 두 번 들어가지 않게) */
  let entering: string | null = null;
  /** 판으로 들어가는 중이다 (방 채널에 다시 붙어 판 상태를 받는다) */
  let coming = false;
  /** 마지막 물음에 서버의 답을 받지 못했다: 그 사이 판이 시작됐는지 모른다 */
  let unanswered = false;
  let pop: HTMLElement | null = null;
  let tick = 0;
  let wait = { ms: 0, at: 0 };
  let mine: number | null = null;
  /** 대기실을 떠나는 중이다 (그만 찾기의 답을 기다린다): 새로 찾지 않는다 */
  let closing = false;
  /** 대기실을 떠났다 */
  let gone = false;

  // ---------- 창 ----------
  const closePop = () => {
    clearInterval(tick);
    tick = 0;
    pop?.remove();
    pop = null;
  };
  const openPop = (html: string): HTMLElement => {
    closePop();
    const wrap = document.createElement('div');
    wrap.className = 'rank-modal quick-modal';
    wrap.innerHTML = `<div class="rank-box quick-box">${html}</div>`;
    document.body.append(wrap);
    pop = wrap;
    return wrap;
  };
  const drawWait = () => {
    const el = pop?.querySelector<HTMLElement>('#qk-state');
    const hint = pop?.querySelector<HTMLElement>('#qk-hint');
    if (!el || !hint || search?.pair()) return;
    if (search?.phase() === 'rest') {
      el.textContent = '화면을 가린 동안은 찾지 않아요';
      hint.textContent = '화면으로 돌아오면 이어서 찾아요';
      return;
    }
    const ms = wait.ms + (Date.now() - wait.at);
    el.textContent = `상대를 찾는 중… ${Math.floor(ms / 1000)}초`;
    const stage = pairStage(ms);
    hint.textContent = stage === 0 ? '비슷한 실력의 상대부터 찾아요' : stage === 1 ? '조금 더 넓혀서 찾고 있어요' : '지금 찾고 있는 누구와도 만나요';
    const my = pop?.querySelector<HTMLElement>('#qk-mine');
    if (my) my.textContent = mine === null ? '' : `내 실력 점수 ${tierText(mine)}`;
  };
  /** 찾기 창: 닫는 길은 [그만 찾기] 하나 */
  const openSearchPop = () => {
    const w = openPop(`<h3>⚡ 빠른 대전</h3>
      <p class="qk-state" id="qk-state"></p><p class="qk-hint" id="qk-hint"></p><p class="qk-mine" id="qk-mine"></p>
      <div class="qk-btns"><button class="btn" id="qk-stop" type="button">그만 찾기</button></div>`);
    w.querySelector('#qk-stop')!.addEventListener('click', () => {
      sfx.click();
      void stop();
    });
    wait = { ms: 0, at: Date.now() };
    tick = window.setInterval(drawWait, 500);
    drawWait();
  };
  const notice = (text: string) => {
    const w = openPop(`<h3>⚡ 빠른 대전</h3><p class="qk-state">${escapeHtml(text)}</p>
      <div class="qk-btns"><button class="btn primary" id="qk-ok" type="button">확인</button></div>`);
    w.querySelector('#qk-ok')!.addEventListener('click', () => {
      sfx.click();
      closePop();
    });
  };

  /** 이 탭이 옛 판본이다 (서버가 같은 판본끼리만 짝짓는다 → 새로고침해야 찾을 수 있다) */
  const oldNotice = () => {
    const w = openPop(`<h3>⚡ 빠른 대전</h3><p class="qk-state">🔄 새 버전이 나왔어요</p><p class="qk-hint">새로고침하면 바로 상대를 찾을 수 있어요</p>
      <div class="qk-btns"><button class="btn" id="qk-no" type="button">나중에</button><button class="btn primary" id="qk-ok" type="button">새로고침</button></div>`);
    w.querySelector('#qk-no')!.addEventListener('click', () => {
      sfx.click();
      closePop();
    });
    w.querySelector('#qk-ok')!.addEventListener('click', () => location.reload());
  };

  // ---------- 만나기 ----------
  /** 걷는 일은 차례로 한다 (leave 가 끝까지 기다릴 수 있게) */
  let leaving: Promise<void> = Promise.resolve();
  /** 만나던 것을 걷는다: 자리 · 방 채널 · 따라가기 (판이 열린 뒤에는 부르지 않는다) */
  const leaveMeet = (): Promise<void> => {
    const m = meet;
    if (!m) return leaving;
    meet = null;
    m.off.forEach((f) => f());
    const id = m.roomId;
    if (!id) return leaving;
    host.lobby.unfollow(id);
    if (m.shown) void host.lobby.setMyRoom(null).catch(() => undefined);
    const work = async () => {
      await host.closeRoom(id).catch(() => undefined);
      // 대기 중인 방에서 내 자리를 뺀다 (못 빼도 그 방은 시작되지 않고 2분 뒤 치워진다). 그 사이 판이 열렸으면 서버는 아무것도 하지 않는다
      await host.backend.leaveRoom(id, host.me().id).catch(() => undefined);
    };
    leaving = leaving.then(work, work);
    return leaving;
  };

  /** 판으로 들어간다 (방이 게임 중이 됐다) */
  const enter = (room: Room) => {
    if (gone || coming || entering === room.id || host.inGame()) return;
    entering = room.id;
    const m = meet;
    meet = null;
    m?.off.forEach((f) => f());
    // 찾기를 멈춘다 (쉬는 중이었으면 돌아왔을 때 다시 찾지 않게 닫는다)
    if (search?.phase() === 'seek') search.started();
    else if (search && search.phase() !== 'play') void search.stop();
    closePop();
    host.lobby.follow(room.id, room);
    // 시작 전부터 방 채널에 붙어 있었으면 첫 턴부터 같이 간다. 아니면 다시 붙어 판 상태를 받는다
    if (m?.roomId === room.id && host.roomOpen(room.id)) {
      void host.lobby.setMyRoom(room.id).catch(() => undefined);
      host.start(room);
    } else {
      if (m?.roomId && m.roomId !== room.id) {
        host.lobby.unfollow(m.roomId);
        void host.closeRoom(m.roomId);
      }
      // 방 채널을 떠나는 중이면 (그만 찾기 · 쉬기 뒤에 'play' 가 왔다) 다 떠난 뒤에 다시 붙는다 — 떠나기와 붙기가 같은 방에서 겹치지 않게
      coming = true;
      const done = () => {
        coming = false;
        // 들어가지 못하고 대기실로 돌아왔다: 아직 하고 있는 판이면 서버가 다시 알려 주고, 그때 또 들어간다
        if (!host.inGame()) entering = null;
      };
      host.rejoin(room, leaving).then(done, done);
    }
  };

  /** 방 줄 · 접속자가 바뀔 때마다: 시작할 수 있으면 시작하고, 시작됐으면 들어간다 */
  const check = (m: Meeting) => {
    if (meet !== m || !m.roomId) return;
    const room = host.lobby.room(m.roomId);
    const me = host.me().id;
    if (!room || !room.players.some((p) => p.id === me)) return;
    if (room.status === 'playing') return enter(room);
    const rs = host.roomOpen(m.roomId);
    // 두 자리가 찼고 · 서버가 짝지은 그 사람이고 · 그 사람의 기기가 방 채널에 보일 때만 연다 (없는 상대와 판을 열지 않는다)
    if (m.starting || !rs || room.players.length !== 2 || !room.players.some((p) => p.id === m.pair.peer) || !rs.present.has(m.pair.peer)) return;
    m.starting = true;
    host.backend.startGame(room.id, me, randomSeed()).then(
      (r) => {
        if (meet === m) enter(r);
      },
      async () => {
        // 상대가 먼저 열었거나 (서버는 먼저 닿은 쪽만 연다), 짝이 풀렸다
        await host.lobby.refollow();
        if (meet !== m) return;
        const now = host.lobby.room(m.roomId!);
        if (now?.status === 'playing') enter(now);
        else search?.fail(m.pair.code);
      },
    );
  };

  const meetPair = async (p: QuickPair) => {
    const s = search!;
    // 이미 열린 판의 짝인데 내가 낀 판이 아니다 (내 판이면 서버가 'play' 로 답한다): 풀고 다시 찾는다
    if (p.opened) return s.fail(p.code);
    await leaveMeet();
    if (s.pair()?.code !== p.code) return;
    const m: Meeting = { pair: p, roomId: null, starting: false, shown: false, off: [] };
    meet = m;
    const me = host.me().id;
    try {
      const room = await host.backend.quickSeat(p.code, state.tank);
      if (meet !== m) {
        // 앉는 사이 짝이 풀렸다: 자리를 뺀다
        void host.backend.leaveRoom(room.id, me).catch(() => undefined);
        return;
      }
      m.roomId = room.id;
      host.lobby.follow(room.id, room);
      const rs = await host.openRoom(room.id);
      if (meet !== m) {
        // 붙는 사이 짝이 풀렸다 (leaveMeet 은 붙기 전의 채널을 닫지 못했다)
        if (!meet && !entering) void host.closeRoom(room.id);
        return;
      }
      m.shown = true;
      void host.lobby.setMyRoom(room.id).catch(() => undefined);
      const poll = window.setInterval(() => void host.lobby.refollow(), MEET_POLL_MS);
      m.off.push(host.lobby.subscribe(() => check(m)), rs.onPresence(() => check(m)), () => clearInterval(poll));
      check(m);
    } catch {
      // 앉지 못했다 (짝이 풀렸다 · 통신): 이 짝은 못 만난 것으로 알린다
      if (meet === m) s.fail(p.code);
    }
  };

  // ---------- 찾기 ----------
  const ask: QuickAsk = async (ver, o) => {
    // (서버가 일부러 거절해 던지는 것은 답을 받은 것이다)
    unanswered = false;
    const a = await host.backend.quick(ver, o);
    unanswered = !a;
    if (a && a.state === 'play') {
      // 내가 낀 판이 이미 열렸다 (그만 찾기 · 쉬기 · 못 만남 알림이 시작보다 늦게 닿았다): 그 판으로 들어간다
      enter(a.room);
      return null;
    }
    return a;
  };
  /** 찾기를 시작한 순번 (먼저 할 일을 기다리는 사이에 그만뒀으면 시작하지 않는다) */
  let turn = 0;
  /** 먼저 할 일을 기다리는 중 (창은 이미 떠 있다) */
  let holding = false;
  const stop = async () => {
    turn++;
    holding = false;
    closePop();
    // 만나는 중이었으면 제어기가 onUnpair 로 자리 · 방 채널도 걷는다
    await search?.stop();
    // 그만 찾기의 답을 받지 못했다: 그 앞에 상대가 판을 시작했을 수 있다
    if (unanswered) host.unsure();
  };
  const begin = (ready?: Promise<unknown>) => {
    if (closing || gone || host.inGame()) return;
    entering = null;
    search ??= createQuickSearch(ask, CLIENT_VERSION, {
      onWait: (ms, my) => {
        wait = { ms, at: Date.now() };
        mine = my;
        drawWait();
      },
      onPair: (p) => {
        sfx.click();
        const el = pop?.querySelector<HTMLElement>('#qk-state');
        const hint = pop?.querySelector<HTMLElement>('#qk-hint');
        if (el && hint) {
          el.textContent = '상대를 찾았어요!';
          hint.innerHTML = `<span class="qk-foe"><b data-nobrand>${escapeHtml(p.name || '상대')}</b> · ${escapeHtml(tierText(p.rating))}</span><br/>곧 시작해요…`;
        }
        void meetPair(p);
      },
      onUnpair: () => {
        void leaveMeet();
        drawWait();
      },
      onEnd: (why) => {
        if (why === 'old') oldNotice();
        else notice(QUICK_END[why]);
        // 통신이 끊겨 끝났다: 만나던 중이었으면 (방 채널에는 아직 내가 보인다) 그 사이 상대가 판을 시작했을 수 있다
        if (why === 'lost') host.unsure();
      },
    });
    openSearchPop();
    const s = search;
    const mineTurn = ++turn;
    const go = () => {
      if (mineTurn !== turn || gone || host.inGame()) return;
      holding = false;
      s.start();
      // 가린 탭에서 시작됐다: 보는 사람이 없으니 쉬는 채로 둔다 — 화면으로 돌아오면 이어 찾는다
      if (document.hidden) s.rest();
    };
    if (!ready) return go();
    holding = true;
    void ready.then(go, go);
  };
  const busy = () => holding || (!!search && (search.phase() === 'seek' || search.phase() === 'rest'));

  // 화면을 가린 동안에는 짝이 되지 않게 쉰다 (판 중에는 아무 일도 없다)
  const onVis = () => {
    if (document.hidden) search?.rest();
    else search?.resume();
    drawWait();
  };
  // 떠날 때는 찾기 창도 닫는다 (뒤로 가기 캐시에서 되살아난 화면이 '찾는 중'으로 멈춰 있지 않게)
  const onHide = () => void stop();
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', onHide);

  /** 안내 + 내 탱크 고르기 → [상대 찾기] */
  const open = () => {
    if (closing || gone || host.inGame() || busy()) return;
    const tanks = () =>
      TANK_IDS.map((t) => {
        const lock = !isTankOpen(t);
        return `<button type="button" data-v="${t}" class="${state.tank === t ? 'sel' : ''} ${lock ? 'locked' : ''}" ${lock ? 'disabled' : ''} title="${lock ? lockTitle(t) : `${TANKS[t].name} (${TANKS[t].animal}) · ${TANKS[t].role}`}">${tankSvg(t, 36)}<span>${TANKS[t].name}</span>${lock ? lockBadge : ''}</button>`;
      }).join('') + `<button type="button" data-v="random" class="rand ${state.tank === 'random' ? 'sel' : ''}" title="게임 시작 때 정해져요 · 10% 확률로 십이지신 '열두빛'"><span class="dice">🎲</span><span>랜덤</span></button>`;
    const tankName = () => (state.tank === 'random' ? '랜덤 · 게임 시작 때 정해져요' : `${TANKS[tankOr(state.tank)].name} (${TANKS[tankOr(state.tank)].animal})`);
    // 잠긴 탱크를 골라 둔 채였으면 (다른 기기에서 고른 고양이 등) 서버가 랜덤으로 바꾼다 — 여기서 먼저 랜덤으로 보여 준다
    if (state.tank !== 'random' && !isTankOpen(state.tank)) state.tank = 'random';
    const w = openPop(`<h3>⚡ 빠른 대전</h3>
      <ul class="qk-rules">
        <li>비슷한 실력의 상대를 찾아 바로 1:1로 겨뤄요. 팀은 서버가 정해요.</li>
        <li>이기면 <b>실력 점수</b>가 오르고 지면 내려가요 (게임방에서 하는 판은 점수가 없어요).</li>
        <li>${QUICK_RULES_TEXT}로 해요.</li>
        <li>도중에 나가면 AI가 이어서 조종하고, 그 판의 결과가 그대로 기록돼요.</li>
      </ul>
      <h4>내 탱크 <small id="qk-tank-name">${escapeHtml(tankName())}</small></h4>
      <div class="zodiac-pick qk-tanks" id="qk-tank">${tanks()}</div>
      <div class="qk-btns"><button class="btn" id="qk-no" type="button">닫기</button><button class="btn primary" id="qk-go" type="button">상대 찾기</button></div>`);
    w.querySelector('#qk-tank')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
      if (!b || b.disabled) return;
      sfx.click();
      state.tank = b.dataset.v as TankChoice;
      save({ tank: state.tank });
      w.querySelectorAll('#qk-tank button').forEach((x) => x.classList.toggle('sel', x === b));
      w.querySelector('#qk-tank-name')!.textContent = tankName();
    });
    w.querySelector('#qk-no')!.addEventListener('click', () => {
      sfx.click();
      closePop();
    });
    w.querySelector('#qk-go')!.addEventListener('click', () => {
      sfx.click();
      begin();
    });
  };

  return {
    open,
    begin,
    busy,
    enter,
    async leave() {
      // 그만 찾기의 답까지 받는다: 그 사이 판이 시작됐으면 답이 'play' 이고, 위의 enter 가 그 판으로 들어간다
      closing = true;
      await stop();
      closing = false;
      if (coming || host.inGame()) return false;
      gone = true;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      await leaveMeet();
      return true;
    },
  };
}
