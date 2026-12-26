import { TANKS, TANK_IDS, tankOr, type TankChoice } from '../game/data';
import { MAPS, MAP_IDS, type MapId } from '../data/maps';
import type { WindMode } from '../game/match';
import { SUDDEN_TURN } from '../game/sudden';
import { randomSeed } from '../game/rng';
import type { MatchSummary } from '../scenes/GameScene';
import { TEAM_COLORS, TEAM_NAMES } from './teams';
import { getBackend, lobbyCode, lobbyLink, clientId } from '../net';
import { RejectError, allReady, friendly, hostOf, type Backend, type MatchFinish, type Room, type RoomPlayer } from '../net/backend';
import { LobbyFullError, LobbySession, visibleChat, type ChatMsg } from '../net/lobby';
import { worldHome, openWorldRanking, initBlocks, isBlocked, onBlocks, openWorldProfile } from '../net/world';
import { showManualModal } from './manual';
import { RoomSession } from '../net/room';
import { OnlineGame, type OverStatus } from '../net/online';
import { gameOf } from '../net/trust';
import { askAgain, findGame, readQuickGame, reenter } from '../net/comeback';
import { $, closeGame, launchGame, nav, screen, setScreenCleanup, state, toast } from './app';
import { escapeHtml } from './hud';
import { renderShop } from './shop';
import { rankedName, ranking, setRanking, setTargetRanking, showRankingModal } from './rank';
import { tankSvg } from './tankSvg';
import { sfx } from './sfx';
import { isTankOpen, onUnlockChange, refreshProgress } from '../game/unlock';
import { pressUnlock, type UnlockHooks } from './unlockBtn';
import { lockBadge, lockNote, lockTitle } from './lock';
import { showResult } from './offline';
import { fillResultMissions, mountMissionButton } from './missions';
import { offerReplay } from './replay';
import { QUICK_QUIT_NOTE, QUICK_RULES_TEXT, RATE_SLOT, createQuickUi, fillRate, type QuickUi } from './quick';
import type { RateFault } from './rate';
import { settledResult } from '../net/quickSearch';

let backend: Backend | null = null;
let lobby: LobbySession | null = null;
let roomSess: RoomSession | null = null;
let online: OnlineGame | null = null;
/** 방금 이 기기에서 끝난 판: 끝을 못 본 상대(끊겼다 돌아온 기기)가 판 상태를 청하면 답하려고 아직 치우지 않았다 (net/online.ts end) */
let finished: { g: OnlineGame; roomId: string; at: number } | null = null;
/** 화면에서는 떠났지만 그 상대를 기다리며 뒤에서 열어 둔 방 채널 → 닫기 (release) */
const lingering = new Map<string, () => Promise<void>>();
/** 판이 끝난 뒤 상대를 기다리는 최대 시간. 이보다 늦게 돌아온 기기는 서버에 물어 끝난 판인 것을 안다 (tank_match_status) */
const LINGER_MS = 120_000;
/** 빠른 대전 (찾기 창 · 만나기) — 대기실에 있는 동안만 */
let quick: QuickUi | null = null;
/** 게임방별로 이미 시작한 판 번호 (같은 판을 두 번 열지 않도록) */
const started = new Map<string, number>();
/** 대기실 화면에 서 있다 (방 · 판으로 들어가는 중도, 떠나는 중도 아니다) — 하던 판을 뒤늦게 찾았을 때 그리로 데려가도 되는 때 */
let idle = false;

const me = () => ({ id: clientId(), name: state.name });
/** 내가 이 방 사람인가 (게임 중에 나간 사람(gone)은 판이 끝날 때까지 방 사람이 아니다) */
const amIn = (r: Room) => r.players.some((p) => p.id === clientId()) && !(r.gone ?? []).includes(clientId());
/** 이 화면이 마지막으로 다시 보인 때 (다른 앱으로 갔다 온 직후 방에서 빠졌으면 '연결이 끊겨서'로 안내) */
let shownAt = 0;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (!document.hidden) shownAt = Date.now();
});
/** 대기방에서 접속이 안 보여도 이만큼은 기다린다 (아이폰에서 링크 복사 뒤 카카오톡으로 갔다 오는 동안) */
const ABSENT_GRACE_MS = 12_000;
/** 방에 막 들어온 사람은 접속 신호가 늦게 올 수 있어 이만큼은 빼지 않는다 */
const JOIN_GRACE_MS = 10_000;
/** 마지막 판의 승리 팀 (게임방으로 돌아갈 때 정산이 아직이면 같이 보낸다) */
let lastWinner: number | null = null;
/** 마지막 판의 결과 정리가 끝날 때 (게임방으로 돌아갈 때 먼저 기다린다) */
let settling: Promise<void> | null = null;
/** 기준 기기가 아니면 결과 정리를 이만큼 기다렸다가, 방이 아직 진행 중일 때만 대신 한다 */
const SETTLE_WAIT_MS = 5000;
const KICKED_TEXT = '자리를 오래 비워 AI가 이어서 조종하고 있어요';
export const WIND_LABEL: Record<WindMode, string> = { slow: '느리게 ±2', normal: '보통 ±5', fast: '빠르게 ±8' };
const myPlayer = (room?: Room): RoomPlayer => {
  const p = room?.players.find((x) => x.id === clientId());
  return { id: clientId(), name: state.name, tank: state.tank, team: p?.team ?? 0, items: [...state.shop[0]], ready: p?.ready ?? false };
};

// ---------- 차단 (HAPPY WORLD 공용 목록 — shared/blocks.js) ----------
// 차단한 사람의 채팅 · 말풍선 · 감정 표현은 내 화면에 나오지 않고, 접속자 · 게임방 명단에는 🚫 로 표시된다
// (명단에서 지우지는 않는다: 같은 방에 들어가게 되는지 알아야 피할 수 있다). 이름을 누르면 프로필 창 → 🚨 신고 · 🚫 차단.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 내가 차단한 다른 사람인가 */
const blockedOther = (id: string | undefined, name: string) => id !== clientId() && isBlocked(id, name);
/**
 * 이름 단추: 누르면 그 사람의 HAPPY WORLD 프로필 (🚨 신고 · 🚫 차단 단추가 거기 있다).
 * 나 자신이거나 누구인지 알 수 없으면(예전 판본이 보낸 말 등) 글자만.
 */
const whoBtn = (id: string | undefined, inner: string) =>
  id && id !== clientId() && UUID_RE.test(id) ? `<button type="button" class="who-btn" data-uid="${escapeHtml(id)}" title="프로필 · 신고 · 차단">${inner}</button>` : inner;

/** 화면 한 장에 한 번: 이름 단추를 누르면 프로필 창 (줄은 그릴 때마다 바뀌므로 화면 뿌리에 붙인다) */
function bindWho(root: HTMLElement) {
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button.who-btn[data-uid]');
    const uid = b?.dataset.uid;
    if (!uid) return;
    sfx.click();
    void openWorldProfile(uid, clientId()).then((ok) => ok || toast('프로필을 열지 못했어요. 잠시 후 다시 시도해 주세요'));
  });
}

let blocksWired = false;
/** 차단 목록을 읽어 두고, 바뀔 때마다(처음 읽었을 때 · 차단 · 풀기) 대기실 · 게임방 화면을 다시 그린다 */
function wireBlocks() {
  if (!blocksWired) {
    blocksWired = true;
    onBlocks(() => {
      // 게임방: 이미 받아 둔 말 가운데 방금 차단한 사람의 것을 버린다 (게임 중 채팅에 다시 나오지 않게)
      roomSess?.dropMuted();
      lobby?.repaint();
    });
    // 다른 탭(HAPPY WORLD 로비의 차단 목록 등)에서 바꾸고 돌아왔을 때: 다시 읽는다 (간격은 initBlocks 가 둔다)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && lobby) void initBlocks();
    });
  }
  // 이미 받았으면 새로 읽고, 앞에서 못 받았으면 다시 받는다
  void initBlocks();
}

/** 대기실 채팅 */
interface ChatSource {
  chat: ChatMsg[];
  sendChat(text: string): void;
  /** 이 말을 보낸 사람으로 볼 접속자의 ID (이름 단추가 열 프로필). 확인할 수 없으면 없음 → 이름은 글자만 */
  senderId(c: ChatMsg): string | undefined;
}

function chatHtml(sess: ChatSource) {
  return visibleChat(sess.chat, isBlocked)
    .slice(-40)
    .map((c) => (c.system ? `<p class="sys">${escapeHtml(c.text)}</p>` : `<p>${whoBtn(sess.senderId(c), `<b>${escapeHtml(c.name)}</b>`)} ${escapeHtml(c.text)}</p>`))
    .join('');
}

/** 글 보내기 칸 (대기실 채팅 · 게임방의 말하기) */
function bindChat(root: HTMLElement, sess: { sendChat(text: string): void }) {
  const form = $<HTMLFormElement>(root, '.chat-form');
  const input = $<HTMLInputElement>(root, '.chat-form input');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sess.sendChat(input.value);
    input.value = '';
  });
}

function renderChatLog(root: HTMLElement, sess: ChatSource) {
  const log = $(root, '.chat-log');
  const html = chatHtml(sess);
  // 같은 내용이면 다시 넣지 않는다 (8초마다 방 목록을 읽을 때도 그리므로 — 누르려던 이름 단추가 바뀌지 않게)
  if (log.dataset.html === html) return;
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
  log.innerHTML = html;
  log.dataset.html = html;
  if (atBottom) log.scrollTop = log.scrollHeight;
}

/** 랭킹을 서버에서 다시 받아 구름 등급을 갱신한다 */
/** 내 대전 전적: 온라인 + AI 보통·어려움 (대기실 위쪽 표시) */
function myRecord(): string {
  const mine = ranking().find((r) => r.key === clientId());
  return mine ? `${mine.wins}승 ${mine.losses}패` : '0승 0패';
}

async function refreshRanking() {
  if (!backend) return;
  try {
    const [pts, tg] = await Promise.all([backend.getRanking(), backend.getTargetRanking()]);
    setRanking(pts);
    setTargetRanking(tg);
  } catch {
    /* 랭킹을 못 받아도 게임은 계속 */
  }
}

// ---------- 대기실 ----------

/**
 * ready: 처음 들어올 때 main.ts 가 함께 시작한 '연 캐릭터 읽기'. 대기실에 들어가는 동안 같이 돌고, 화면은 그것이 끝난 뒤에 연다
 * (답이 멈춰도 4초 넘게 기다리지 않는다 — 늦게 오면 그때 잠금 표시가 바뀐다)
 */
export async function showLobby(ready?: Promise<unknown>) {
  const next = await openLobby();
  if (ready) await Promise.race([ready, new Promise((r) => setTimeout(r, 4000))]);
  next();
}

const connecting = (text: string) => screen(`<div class="connecting"><div class="spinner"></div><p>${text}</p></div>`, 'center');

/** 하던 빠른 대전 판이 있는지 다시 묻고 있는 대기실 */
let asking: LobbySession | null = null;
/**
 * 하던 빠른 대전 판이 있는지 서버의 답을 받지 못했다: 대기실 화면에 있는 동안 답을 받을 때까지 다시 묻고, 있으면 그 판으로 간다 (net/comeback.ts).
 * 찾는 동안에는 묻지 않는다 — 찾기의 답이 같은 것을 알려 준다 ('play')
 */
async function lookForQuickGame(sess: LobbySession) {
  if (asking === sess) return;
  asking = sess;
  const live = await askAgain(() => sess.backend.quickRoom(), () => (lobby !== sess ? 'stop' : idle && !document.hidden && !quick?.busy() ? 'ask' : 'wait'));
  if (asking === sess) asking = null;
  if (live) quick?.enter(live);
}

/** 대기실에 들어간다 → 다음에 열 화면 */
async function openLobby(): Promise<() => void> {
  if (!lobby) {
    connecting('대기실에 들어가는 중…');
    backend = await getBackend();
    if (!backend) {
      toast('서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요');
      return () => nav.entry();
    }
    const sess = new LobbySession(backend, lobbyCode(), me());
    sess.busy = () => !!online;
    // 채팅이 넘칠 때 가려진 말부터 버리게 (차단한 사람이 말을 쏟아 내도 남의 말이 밀려 나가지 않는다)
    sess.muted = isBlocked;
    const be = backend;
    // 하던 빠른 대전 판이 있나 (아래 findGame 이 쓴다) — 읽기만 하므로 들어가는 동안 같이 묻는다
    const quickGame = readQuickGame(be);
    try {
      await sess.enter();
    } catch (e) {
      if (e instanceof LobbyFullError) toast(`대기실이 가득 찼습니다 (최대 ${sess.max}명)`);
      else toast('서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요');
      return () => nav.entry();
    }
    lobby = sess;
    wireBlocks();
    quick = createQuickUi({
      backend: be,
      lobby: sess,
      me,
      inGame: () => !!online,
      openRoom: openRoomSession,
      roomOpen: (id) => (roomSess?.roomId === id ? roomSess : null),
      closeRoom: async (id) => {
        if (roomSess?.roomId === id) await leaveSession();
      },
      start: (room) => startOnline(room, null),
      rejoin: async (room, left) => {
        idle = false;
        connecting(REJOIN_TEXT);
        await left;
        await enterRoom(room.id);
      },
      unsure: () => void lookForQuickGame(sess),
    });
    // 포인트는 누구나 게임마다 1,000 (이기고 져도 바뀌지 않는다. 랭킹은 승패 순)
    state.points = 1000;
    // 랭킹(이름 옆 등급 · 내 전적)은 화면을 먼저 열고 뒤에서 받는다 — 도착하면 다시 그린다
    void refreshRanking().then(() => sess.repaint());
    // 새로고침 · 끊겼다 돌아옴: 하던 판이 있으면 그 판으로
    const { room, unsure } = await findGame(sess, quickGame);
    if (unsure) void lookForQuickGame(sess);
    if (room) return () => void enterRoom(room.id);
  }
  const sess = lobby;
  return () => renderLobby(sess);
}

/** 대기실에서 나가 다른 화면(AI 1:1 등)으로 */
async function leaveLobby(next: () => void) {
  if (!idle) return;
  idle = false;
  // 통신이 늦으면 몇 초 걸린다: 그 사이 대기실의 다른 단추(방 만들기 · 입장 …)를 누르지 못하게 화면부터 바꾼다
  connecting('대기실에서 나가는 중…');
  // 찾는 중 · 만나는 중이면 그만둔다 (찾기 창도 닫는다). 그 사이 판이 시작됐으면 떠나지 않는다 — 그 판으로 들어가는 중이다
  if (quick && !(await quick.leave())) return;
  quick = null;
  await leaveSession();
  await lobby?.leave();
  lobby = null;
  next();
}

function renderLobby(sess: LobbySession) {
  idle = true;
  const root = screen(
    `<header class="bar">
      <a class="btn ghost" id="exit" href="${worldHome()}">🌏 HAPPY WORLD로</a>
      <h2>대기실 <small id="count"></small></h2>
      <button class="btn small-btn" id="rank">🏆 랭킹</button>
      <span class="my-points" title="대전 전적 · AI 보통·어려움 포함 (랭킹은 승패 순)">🏅 ${myRecord()}</span>
      <button class="btn small-btn" id="copy">🔗 링크 복사</button>
    </header>
    <div class="lobby-tools">
      <button class="btn small-btn primary" id="quick" title="비슷한 실력의 상대와 바로 1:1 · 실력 점수가 걸려요">⚡ 빠른 대전</button>
      <button class="btn small-btn" id="ai">🤖 AI와 1:1</button>
      <button class="btn small-btn" id="manual">📖 게임 설명</button>
      ${state.isAdmin ? '<button class="btn small-btn" id="cap" title="관리자: 대기실 최대 동시 접속 인원">👥 정원 설정</button>' : ''}
      <span class="who-me">${rankedName(state.name, 16, clientId())}님</span>
    </div>
    <div class="lobby-grid">
      <section class="card rooms-card">
        <div class="card-head"><h3>게임방</h3><button class="btn primary small-btn" id="create">＋ 방 만들기</button></div>
        <div class="room-list" id="rooms"></div>
      </section>
      <section class="card people-card">
        <h3>접속자</h3>
        <ul class="people" id="people"></ul>
        <div class="chat">
          <div class="chat-log"></div>
          <form class="chat-form"><input maxlength="120" placeholder="채팅 입력" autocomplete="off"/><button class="btn small-btn">보내기</button></form>
        </div>
      </section>
    </div>`,
    'lobby',
    () => unsub(),
  );

  const draw = () => {
    $(root, '#count').textContent = `${sess.members.length}/${sess.max}명 · ${sess.code === 'main' ? '기본' : escapeHtml(sess.code)}`;
    // 내 전적 · 등급: 랭킹은 화면이 열린 뒤에 도착한다 (showLobby)
    $(root, '.my-points').textContent = `🏅 ${myRecord()}`;
    $(root, '.who-me').innerHTML = `${rankedName(state.name, 16, clientId())}님`;
    const rooms = sess.visibleRooms();
    $(root, '#rooms').innerHTML = rooms.length
      ? rooms
          .map((r) => {
            const inIt = amIn(r);
            const full = r.players.length >= 4;
            const playing = r.status === 'playing';
            const label = inIt ? '돌아가기' : playing ? '게임 중' : full ? '가득 참' : '입장';
            const can = inIt || (!playing && !full);
            const hasBlocked = r.players.some((p) => blockedOther(p.id, p.name));
            return `<div class="room-row ${playing ? 'playing' : ''}${hasBlocked ? ' has-blocked' : ''}">
              <div class="rn">${escapeHtml(r.name)}<small>${r.map === 'random' ? '랜덤 맵' : MAPS[r.map].name} · ${r.players.map((p) => (blockedOther(p.id, p.name) ? '🚫 ' : '') + rankedName(p.name, 14, p.id)).join(', ')}</small>${hasBlocked ? '<small class="blk">🚫 차단한 사람이 있는 방이에요</small>' : ''}</div>
              <span class="cnt">${r.players.length}/4</span>
              <span class="st">${playing ? '게임 중' : '대기'}</span>
              <button class="btn small-btn ${can ? 'primary' : ''}" data-id="${r.id}" ${can ? '' : 'disabled'}>${label}</button>
            </div>`;
          })
          .join('')
      : // 방이 없을 때: 혼자 온 친구가 빈 방에서 기다리다 나가지 않게, AI 와 바로 한 판을 가장 크게 보여 준다
        `<div class="empty lobby-empty"><img src="${import.meta.env.BASE_URL}lobby.jpg" alt="" /><p>아직 게임방이 없어요. 혼자라면 AI와 먼저 한 판 해 봐요!</p><button class="btn big primary" id="ai-now">🤖 AI와 바로 한 판</button><small>친구와 하려면 위의 ＋ 방 만들기</small></div>`;
    root.querySelector('#ai-now')?.addEventListener('click', () => {
      sfx.click();
      void leaveLobby(nav.setup);
    });
    root.querySelectorAll<HTMLElement>('.room-row button[data-id]').forEach((b) => b.addEventListener('click', () => enterRoom(b.dataset.id!)));
    const peopleHtml = sess.members
      .map((m) => {
        const r = m.meta.room ? sess.room(m.meta.room) : undefined;
        const blocked = blockedOther(m.key, m.meta.name);
        return `<li class="${m.key === clientId() ? 'me' : ''}${blocked ? ' blocked' : ''}">${whoBtn(m.key, rankedName(m.meta.name, 16, m.key))}${blocked ? '<small class="blk">🚫 차단</small>' : ''}${r ? `<small>${r.status === 'playing' ? '게임 중' : '게임방'}</small>` : ''}</li>`;
      })
      .join('');
    const peopleEl = $(root, '#people');
    // 같은 내용이면 다시 넣지 않는다 (이름 단추를 누르는 사이 줄이 바뀌면 누름이 사라진다)
    if (peopleEl.dataset.html !== peopleHtml) {
      peopleEl.innerHTML = peopleHtml;
      peopleEl.dataset.html = peopleHtml;
    }
    renderChatLog(root, chatSrc);
  };
  const chatSrc: ChatSource = {
    get chat() {
      return sess.chat;
    },
    sendChat: (t) => sess.sendChat(t),
    // 이름 단추는 그 사람의 프로필(신고 · 차단)로 가는 길이다. 말에 적힌 보낸 사람은 보낸 기기가 적은 값이므로,
    // 그 ID 가 이 대기실 접속자 명단에 있었고(지금 있거나, 있다가 나간 사람) 그 이름이 말의 이름과 같을 때만 단추로 만든다
    // → 단추는 언제나 '그 이름으로 이 대기실에 있던 사람' 을 연다 (다른 사람의 ID 를 적어 보낸 말이 엉뚱한 사람의 프로필을 열지 않는다).
    // ID 가 없는 말(예전 탭)은 글자만 — 그 사람은 접속자 명단에서 누르면 된다.
    // 명단에 있던 사람의 이름과 ID 를 그대로 베껴 보낸 말까지는 가려낼 수 없다 (방송 메시지에는 보낸 사람 증명이 없다 — games/tank/CLAUDE.md 차단)
    senderId: (c) => (c.from && sess.seenName(c.from)?.slice(0, 10) === c.name ? c.from : undefined),
  };
  const unsub = sess.subscribe(draw);
  draw();
  bindChat(root, chatSrc);
  bindWho(root);

  $(root, '#ai').addEventListener('click', () => {
    sfx.click();
    void leaveLobby(nav.setup);
  });
  // 빠른 대전: 안내 · 내 탱크 고르기 → 찾기 창 (ui/quick.ts)
  $(root, '#quick').addEventListener('click', () => {
    sfx.click();
    quick?.open();
  });
  // 관리자: 대기실 최대 동시 접속 인원 바꾸기 (다음에 들어오는 사람부터 적용)
  root.querySelector('#cap')?.addEventListener('click', async () => {
    const v = prompt(`대기실 최대 동시 접속 인원 (2~200명)
지금: ${sess.max}명 · 바꾸면 다음에 들어오는 사람부터 적용돼요`, String(sess.max));
    if (v === null) return;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 2 || n > 200) return toast('2~200 사이 숫자로 적어 주세요');
    try {
      sess.max = await sess.backend.setLobbyMax(n);
      toast(`대기실 정원을 ${sess.max}명으로 바꿨어요`);
      draw();
    } catch (e) {
      toast(friendly(e));
    }
  });
  $(root, '#manual').addEventListener('click', () => {
    sfx.click();
    showManualModal();
  });
  // 하루 미션 버튼 (게임 설명 옆)
  mountMissionButton(root.querySelector('#manual'), true);
  $(root, '#rank').addEventListener('click', async () => {
    sfx.click();
    await refreshRanking();
    void openWorldRanking(clientId()).then((ok) => ok || showRankingModal(clientId()));
  });
  $(root, '#copy').addEventListener('click', async () => {
    const link = lobbyLink(sess.code);
    try {
      await navigator.clipboard.writeText(link);
      toast('링크를 복사했어요! 친구에게 보내주세요');
    } catch {
      prompt('이 링크를 복사해서 보내주세요', link);
    }
  });
  // 빠르게 두 번 누르면 방이 두 개 생겼다 (서버는 이미 방에 든 사람을 막지 않는다) — 답이 올 때까지 막는다
  const createBtn = $(root, '#create') as HTMLButtonElement;
  let creating = false;
  createBtn.addEventListener('click', async () => {
    if (creating) return;
    creating = true;
    createBtn.disabled = true;
    idle = false;
    sfx.click();
    try {
      const r = await sess.createRoom(myPlayer());
      await enterRoom(r.id);
    } catch (e) {
      idle = true;
      toast(friendly(e));
    } finally {
      creating = false;
      if (createBtn.isConnected) createBtn.disabled = false;
    }
  });
}

// ---------- 게임방 ----------

/** 지금 방의 채널을 놓는다 */
async function leaveSession(): Promise<void> {
  const rs = roomSess;
  roomSess = null;
  if (rs) await release(rs);
}

/**
 * 방 채널을 놓는다. 방금 이 방에서 끝난 판을 아직 끝까지 못 본 기기가 있으면(대개 끊겼다 돌아올 상대) 화면만 떠나고 채널은 뒤에서 잠시 더 열어 둔다:
 * 그 기기가 끝을 받아 스스로 결과를 보내야 판이 바로 기록된다. 모두 봤거나 LINGER_MS 가 지나면 닫는다.
 */
async function release(rs: RoomSession): Promise<void> {
  const f = finished?.roomId === rs.roomId ? finished : null;
  if (f) finished = null;
  const left = f ? f.at + LINGER_MS - Date.now() : 0;
  if (!f || left <= 0 || f.g.allDone()) {
    f?.g.dispose();
    await rs.leave().catch(() => undefined);
    return;
  }
  let closing: Promise<void> | null = null;
  const close = () =>
    (closing ??= (async () => {
      clearTimeout(timer);
      f.g.dispose();
      await rs.leave().catch(() => undefined);
      if (lingering.get(rs.roomId) === close) lingering.delete(rs.roomId);
    })());
  const timer = setTimeout(() => void close(), left);
  lingering.set(rs.roomId, close);
  rs.linger();
  f.g.whenAllDone(() => void close());
}

/** 그 방의 채널에 붙는다 (이미 붙어 있으면 그대로) */
async function openRoomSession(id: string): Promise<RoomSession> {
  // 끝난 판의 상대를 기다리며 열어 둔 같은 방의 채널이 있으면 먼저 닫는다 (한 방에 채널을 둘 열지 않는다)
  if (lingering.has(id)) await lingering.get(id)!();
  if (roomSess?.roomId === id) return roomSess;
  const old = roomSess;
  const rs = new RoomSession(backend!, id, me());
  roomSess = rs;
  // 차단한 사람의 말 · 감정 표현은 받는 자리에서 버린다 (말풍선 · 게임 중 채팅 · 알림 어디에도 나오지 않는다)
  rs.muted = isBlocked;
  rs.onNewerVersion = () => toast('새 버전이 있어요. 새로고침해 주세요');
  if (old) await release(old);
  await rs.join().catch(() => undefined);
  return rs;
}

const REJOIN_TEXT = '진행 중인 게임에 다시 들어가는 중…';

async function enterRoom(id: string) {
  idle = false;
  const sess = lobby!;
  let room = sess.room(id);
  if (!room) {
    toast('게임방이 사라졌어요');
    return renderLobby(sess);
  }
  // 빠른 대전 방에는 대기 화면이 없다: 하던 판으로 돌아올 때만 여기로 온다. 그 사이 판이 끝났으면 자리를 걷고 대기실로
  if (room.quick_code && (room.status !== 'playing' || !amIn(room))) {
    await dropQuickRoom(id);
    return renderLobby(sess);
  }
  const inIt = amIn(room);
  if (!inIt && room.status === 'playing') {
    toast('게임 중인 방이에요');
    return renderLobby(sess);
  }
  try {
    if (!inIt) room = await sess.joinRoom(id, myPlayer());
    else await sess.setMyRoom(id);
  } catch (e) {
    toast(friendly(e));
    return renderLobby(sess);
  }
  await openRoomSession(id);
  // 아이템은 방에 저장된 것을 따른다
  const p = room.players.find((x) => x.id === clientId());
  if (p) state.shop[0] = [...p.items];
  if (room.status === 'playing') return resumeGame(room);
  renderRoom(id);
}

async function leaveRoom() {
  await leaveSession();
  await lobby?.leaveRoom();
  renderLobby(lobby!);
}

function renderRoom(id: string) {
  const sess = lobby!;
  const rs = roomSess!;
  const absentSince = new Map<string, number>();
  /** 이 화면이 각 사람을 방 명단에서 처음 본 때 */
  const seenSince = new Map<string, number>();
  let lastBeat = Date.now();
  const root = screen(
    `<header class="bar">
      <button class="btn ghost" id="leave">← 나가기</button>
      <h2 id="title"></h2>
      <button class="btn small-btn" id="copy">🔗 링크 복사</button>
    </header>
    <div class="room-grid">
      <section class="card slots-card">
        <div class="slots4" id="slots"></div>
        <form class="chat-form say-form"><input maxlength="120" placeholder="말하기 · 내 탱크 위에 말풍선으로 나와요" autocomplete="off" aria-label="방 사람들에게 말하기"/><button class="btn small-btn">보내기</button></form>
        <h3>내 탱크 <small id="tank-name"></small></h3>
        <div class="zodiac-pick" id="tank"></div>
        <div id="tank-lock"></div>
        <div id="team-box"><h3>팀 선택</h3><div class="seg" id="team"></div></div>
        <h3>맵 <small id="map-note"></small></h3>
        <div class="seg small" id="map"></div>
        <div class="opt-row"><span class="lbl">게임 모드</span><div class="seg small" id="mode"></div></div>
        <div class="opt-row"><span class="lbl">게임 속도</span><div class="seg small" id="speed"></div></div>
        <div class="opt-row"><span class="lbl">바람 변화</span><div class="seg small" id="wind"></div></div>
        <p class="opt-note" id="sudden-note"></p>
      </section>
      <section class="card shop-card">
        <h3>아이템 상점 <small>게임 시작 전까지</small></h3>
        <div id="shop"></div>
      </section>
    </div>
    <footer class="start-bar"><button class="btn big primary" id="start">게임 시작 ▶</button></footer>`,
    'room',
    () => {
      unsubA();
      unsubB();
      unsubC();
      stopIv();
      window.removeEventListener('pagehide', onHide);
    },
  );

  let busy = false;
  /** 저장 중에 들어온 변경 (예: 아이템을 빠르게 연달아 살 때) — 끝나면 이어서 보낸다 */
  let queued: Partial<RoomPlayer> | null = null;
  const update = async (patch: Partial<RoomPlayer>) => {
    const room = sess.room(id);
    if (!room) return;
    if (busy) {
      // 예전에는 여기서 버려서, 세 번째 아이템이 서버에 저장되지 않는 일이 있었다
      queued = { ...queued, ...patch };
      return;
    }
    busy = true;
    try {
      await backend!.updatePlayer(id, { ...myPlayer(room), ...patch });
      await sess.refetch();
    } catch (e) {
      toast(friendly(e));
    } finally {
      busy = false;
      if (queued) {
        const next = queued;
        queued = null;
        void update(next);
      }
    }
  };

  const teamsOk = (r: Room) => {
    // 백발백중은 개인전 (팀 나눔 없음)
    if (r.map === 'target') return r.players.length >= 2;
    const a = r.players.filter((p) => p.team === 0).length;
    return r.players.length >= 2 && a > 0 && a < r.players.length;
  };

  const draw = () => {
    const room = sess.room(id);
    if (!room) {
      toast('게임방이 사라졌어요');
      setScreenCleanup(null);
      unsubA();
      unsubB();
      unsubC();
      stopIv();
      window.removeEventListener('pagehide', onHide);
      void leaveSession();
      void sess.setMyRoom(null);
      return renderLobby(sess);
    }
    if (!room.players.some((p) => p.id === clientId())) {
      toast(document.hidden || Date.now() - shownAt < 15_000 ? '연결이 끊겨 게임방에서 나왔어요' : '방장이 게임방에서 내보냈어요');
      unsubA();
      unsubB();
      unsubC();
      stopIv();
      window.removeEventListener('pagehide', onHide);
      setScreenCleanup(null);
      void leaveSession();
      void sess.setMyRoom(null);
      return renderLobby(sess);
    }
    if (room.status === 'playing' && started.get(room.id) !== room.game_no) {
      unsubA();
      unsubB();
      unsubC();
      stopIv();
      window.removeEventListener('pagehide', onHide);
      setScreenCleanup(null);
      return startOnline(room, null);
    }
    const mineP = room.players.find((p) => p.id === clientId())!;
    const host = hostOf(room);
    const iAmHost = host === clientId();
    const locked = !iAmHost && !!mineP.ready;
    if (locked !== shopLocked) {
      shopLocked = locked;
      drawShop();
    }
    $(root, '#title').innerHTML = `${escapeHtml(room.name)} <small>${room.players.length}/4</small>`;
    const slotsHtml = Array.from({ length: 4 }, (_, i) => {
      const p = room.players[i];
      if (!p) return `<div class="pslot empty">빈자리</div>`;
      const away = !rs.present.has(p.id);
      const isHost = p.id === host;
      const blocked = blockedOther(p.id, p.name);
      return `<div class="pslot ${p.id === clientId() ? 'me' : ''} ${p.ready && !isHost ? 'ready' : ''}${blocked ? ' blocked' : ''}" data-pid="${escapeHtml(p.id)}" style="--c:${TEAM_COLORS[p.team]}">
        ${blocked ? '' : sayHtml(p.id)}
        ${isHost ? '<div class="badge host">👑 방장</div>' : p.ready ? '<div class="badge ready">READY</div>' : '<div class="badge wait">준비 중</div>'}
        <div class="pic">${tankSvg(p.tank, 70, p.team === 1)}</div>
        <div class="pn">${whoBtn(p.id, rankedName(p.name, 16, p.id))}${p.id === clientId() ? ' <small>(나)</small>' : ''}</div>
        <div class="pt"><span class="team-dot" style="--c:${TEAM_COLORS[p.team]}"></span>${TEAM_NAMES[p.team]} · ${p.tank === 'random' ? '랜덤' : TANKS[tankOr(p.tank)].name}</div>
        ${p.items.length ? `<div class="pi">아이템 ${p.items.length}개</div>` : ''}
        ${blocked ? '<div class="pi blk">🚫 차단한 사람</div>' : ''}
        ${away ? '<div class="away">연결 확인 중…</div>' : ''}
        ${iAmHost && room.status === 'waiting' && p.id !== clientId() ? `<button class="kick" data-kick="${escapeHtml(p.id)}" data-name="${escapeHtml(p.name)}" title="강퇴">✕ 강퇴</button>` : ''}
      </div>`;
    }).join('');
    // 같은 내용이면 다시 넣지 않는다: 접속 신호 · 방 목록 읽기 때마다 그리므로, 그대로 두어야 이름 단추 · 강퇴를 누르는 사이 단추가 바뀌지 않는다.
    // (말풍선은 onRoomChat 이 자리에 직접 붙였다 떼고, 그 사이 다시 그릴 때는 sayHtml 이 넣는다 — 내용이 달라지므로 그때는 새로 넣는다)
    const slotsEl = $(root, '#slots');
    const slotsNew = slotsEl.dataset.html !== slotsHtml;
    if (slotsNew) {
      slotsEl.innerHTML = slotsHtml;
      slotsEl.dataset.html = slotsHtml;
    }
    // 강퇴 단추는 자리를 새로 넣었을 때만 붙인다 (그대로 둔 단추에 또 붙이면 한 번 눌러 두 번 묻는다)
    (slotsNew ? root.querySelectorAll<HTMLButtonElement>('[data-kick]') : []).forEach((b) =>
      b.addEventListener('click', async () => {
        if (sess.room(id)?.status !== 'waiting') return toast('게임 중에는 강퇴할 수 없어요');
        if (!confirm(`${b.dataset.name}님을 게임방에서 강퇴할까요?`)) return;
        sfx.click();
        const kicked = await backend!.kickPlayer(id, clientId(), b.dataset.kick!).then(
          () => true,
          (e) => (toast(friendly(e)), false),
        );
        // 일반 말로 보내면 #124 뒤로 방장 탱크 위 말풍선이 된다 — 내 화면에만 알리고, 다른 사람에게는 '나갔어요' 안내가 간다
        if (kicked) toast(`${b.dataset.name}님을 강퇴했어요`);
        await sess.refetch();
      }),
    );
    // 안 연 고양이는 그림을 보여 주되 자물쇠 (누르면 안내만). 남이 고른 고양이는 위 자리 그림에 그대로 보인다
    const tankHtml = TANK_IDS.map((t) => {
      const lock = mineP.tank !== t && !isTankOpen(t);
      return `<button data-v="${t}" class="${mineP.tank === t ? 'sel' : ''} ${lock ? 'locked' : ''}" ${locked ? 'disabled' : ''} title="${lock ? lockTitle(t) : `${TANKS[t].name} (${TANKS[t].animal}) · ${TANKS[t].role}`}">${tankSvg(t, 40)}<span>${TANKS[t].name}</span>${lock ? lockBadge : ''}</button>`;
    }).join('') + `<button data-v="random" class="rand ${mineP.tank === 'random' ? 'sel' : ''}" ${locked ? 'disabled ' : ''}title="게임 시작 때 정해져요 · 10% 확률로 십이지신 '열두빛'"><span class="dice">🎲</span><span>랜덤</span></button>`;
    const tankEl = $(root, '#tank');
    if (tankEl.dataset.html !== tankHtml) {
      tankEl.innerHTML = tankHtml;
      tankEl.dataset.html = tankHtml;
    }
    $(root, '#tank-lock').innerHTML = lockNote();
    $(root, '#tank-name').textContent =
      mineP.tank === 'random' ? '랜덤 · 게임 시작 때 정해져요 (10% 확률로 십이지신 열두빛)' : `${TANKS[tankOr(mineP.tank)].name} (${TANKS[tankOr(mineP.tank)].animal}) · ${TANKS[tankOr(mineP.tank)].role}`;
    $(root, '#map-note').textContent = (room.map === 'target' ? '🎯 백발백중: 모두 꼬꼬댁 · 깃털탄만 · 개인전 · 과녁(인원 × 5개)을 먼저 맞히면 200점 (높은 층일수록 +50점씩)! · ' : room.map !== 'random' && MAPS[room.map].lockTank ? '🐶 아슬아슬: 모두 멍뭉이 · 땅파기탄(2번)만! · ' : '') + (iAmHost ? '방장만 바꿀 수 있어요' : '방장이 정해요');
    const needTeam = room.map !== 'target' && (room.players.length >= 3 || !teamsOk(room));
    $(root, '#team-box').style.display = needTeam ? '' : 'none';
    $(root, '#team').innerHTML = ([0, 1] as const)
      .map((t) => `<button data-v="${t}" class="${mineP.team === t ? 'sel' : ''}" ${locked ? 'disabled' : ''} style="--c:${TEAM_COLORS[t]}"><span class="team-dot" style="--c:${TEAM_COLORS[t]}"></span>${TEAM_NAMES[t]}</button>`)
      .join('');
    const maps: (MapId | 'random')[] = [...MAP_IDS.filter((id) => !MAPS[id].practice), 'random']; // 백발백중은 뺐다 (2026-12-07)
    $(root, '#map').innerHTML = maps.map((m) => `<button data-v="${m}" class="${room.map === m ? 'sel' : ''}" ${iAmHost ? '' : 'disabled'}>${m === 'random' ? '랜덤' : MAPS[m].name}</button>`).join('');
    const speed = room.speed ?? 1.5;
    const wind = room.wind ?? 'slow';
    const mode = room.mode ?? 'normal';
    $(root, '#mode').innerHTML = (['easy', 'normal'] as const)
      .map((v) => `<button data-v="${v}" class="${mode === v ? 'sel' : ''}" ${iAmHost ? '' : 'disabled'} title="${v === 'easy' ? '사람이 쏜 탄이 적 쪽으로 휘어요 (AI 제외)' : ''}">${v === 'easy' ? '초보' : '일반'}</button>`)
      .join('');
    root.querySelectorAll<HTMLElement>('#mode button').forEach((b) =>
      b.addEventListener('click', async () => {
        sfx.click();
        await backend!.setMode(id, clientId(), b.dataset.v as 'easy' | 'normal').catch((e) => toast(friendly(e)));
        await sess.refetch();
      }),
    );
    $(root, '#speed').innerHTML = ([1, 1.5] as const)
      .map((v) => `<button data-v="${v}" class="${speed === v ? 'sel' : ''}" ${iAmHost ? '' : 'disabled'}>${v === 1 ? '보통 (1배)' : '빠르게 (1.5배)'}</button>`)
      .join('');
    $(root, '#wind').innerHTML = (['slow', 'normal', 'fast'] as const)
      .map((v) => `<button data-v="${v}" class="${wind === v ? 'sel' : ''}" ${iAmHost ? '' : 'disabled'}>${WIND_LABEL[v]}</button>`)
      .join('');
    $(root, '#sudden-note').textContent =
      room.map === 'target' ? '' : `🌊 서든데스: ${SUDDEN_TURN}턴 뒤부터 물이 차올라요`;
    const setOpt = async (sp: number, wd: WindMode) => {
      sfx.click();
      await backend!.setOptions(id, clientId(), sp, wd).catch((e) => toast(friendly(e)));
      await sess.refetch();
    };
    root.querySelectorAll<HTMLElement>('#speed button').forEach((b) => b.addEventListener('click', () => void setOpt(Number(b.dataset.v), wind)));
    root.querySelectorAll<HTMLElement>('#wind button').forEach((b) => b.addEventListener('click', () => void setOpt(speed, b.dataset.v as WindMode)));
    root.querySelectorAll<HTMLElement>('#team button').forEach((b) => b.addEventListener('click', () => void update({ team: Number(b.dataset.v) as 0 | 1 })));
    root.querySelectorAll<HTMLElement>('#map button').forEach((b) =>
      b.addEventListener('click', async () => {
        sfx.click();
        await backend!.setMap(id, clientId(), b.dataset.v as MapId | 'random').catch((e) => toast(friendly(e)));
        await sess.refetch();
      }),
    );
    const startBtn = $<HTMLButtonElement>(root, '#start');
    const ok = teamsOk(room);
    const others = room.players.filter((p) => p.id !== host);
    const readyN = others.filter((p) => p.ready).length;
    startBtn.classList.toggle('ready-on', !iAmHost && !!mineP.ready);
    // 예전 탭(무기 규칙이 다른 판본)이 있으면 판이 기기마다 다르게 계산되므로 시작을 막는다.
    // 방장이 예전 탭이면 그 탭에는 이 막기가 없으니, 새 판본 손님도 레디를 막는다 (모두 레디해야 시작된다)
    const older = roomSess?.olderNames(room.players.map((p) => p.id)) ?? [];
    if (iAmHost) {
      const can = ok && allReady(room) && !older.length;
      startBtn.disabled = !can;
      startBtn.textContent =
        room.players.length < 2 ? '친구를 기다리는 중… (2명부터 시작)' : !ok ? '한 팀에 모두 몰려 있어요' : older.length ? `${older.join(', ')}님이 새로고침해야 시작할 수 있어요` : can ? '게임 시작 ▶' : `모두 레디하면 시작할 수 있어요 (${readyN}/${others.length})`;
    } else if (older.length && !mineP.ready) {
      startBtn.disabled = true;
      startBtn.textContent = `${older.join(', ')}님이 새로고침해야 레디할 수 있어요`;
    } else {
      startBtn.disabled = false;
      startBtn.textContent = mineP.ready ? `레디 완료! 방장을 기다리는 중 (${readyN}/${others.length}) · 취소` : '레디!';
    }
  };

  // 방 채팅: 기록 칸 없이, 보낸 말이 그 사람 자리(탱크 그림 위)에 말풍선으로 잠깐 뜬다
  const SAY_MS = 5000;
  const says = new Map<string, { text: string; until: number }>();
  const sayHtml = (pid: string) => {
    const s = says.get(pid);
    return s && s.until > Date.now() ? `<div class="say"><span>${escapeHtml(s.text)}</span></div>` : '';
  };
  const seenChat = new WeakSet<object>(rs.chat);
  const onRoomChat = () => {
    const room = sess.room(id);
    for (const m of rs.chat) {
      if (seenChat.has(m)) continue;
      seenChat.add(m);
      if (m.system) continue;
      const p = room?.players.find((x) => (m.from ? x.id === m.from : x.name === m.name));
      // 방 명단에 없는 사람(막 나간 사람 등)의 말은 잠깐 알림으로
      if (!p) {
        toast(`${m.name}: ${m.text}`);
        continue;
      }
      const until = Date.now() + SAY_MS;
      says.set(p.id, { text: m.text, until });
      const slot = [...root.querySelectorAll<HTMLElement>('.pslot[data-pid]')].find((el) => el.dataset.pid === p.id);
      if (slot) {
        slot.querySelector('.say')?.remove();
        const b = document.createElement('div');
        b.className = 'say pop';
        const t = document.createElement('span');
        t.textContent = m.text;
        b.append(t);
        slot.prepend(b);
      }
      setTimeout(() => {
        if ((says.get(p.id)?.until ?? 0) > Date.now()) return;
        says.delete(p.id);
        [...root.querySelectorAll<HTMLElement>('.pslot[data-pid]')].find((el) => el.dataset.pid === p.id)?.querySelector('.say')?.remove();
      }, SAY_MS + 50);
    }
  };

  let shopLocked = false;
  const drawShop = () => {
    renderShop(
      $(root, '#shop'),
      state.shop[0],
      () => {
        drawShop();
        void update({ items: [...state.shop[0]] });
      },
      shopLocked,
      state.points,
    );
  };

  const unsubA = sess.subscribe(draw);
  const unsubB = rs.onPresence(draw);
  const unsubC = rs.onChat(onRoomChat);
  bindWho(root);
  // 잠긴 고양이: 칸이나 아래 '해피코인 80개로 열기' 를 누르면 확인 글 → 한 번 더 누르면 산다. 열리면 골라 둔다
  // (탱크 칸 클릭은 그릴 때마다 다시 붙어 겹칠 수 있으므로, 열기는 여기서 한 번만 붙인다)
  const unlockHooks: UnlockHooks = {
    repaint: () => {
      if (root.isConnected) $(root, '#tank-lock').innerHTML = lockNote();
    },
    toast,
    opened: () => {
      const room = sess.room(id);
      const mine = room?.players.find((p) => p.id === clientId());
      if (!room || !mine || (mine.ready && hostOf(room) !== clientId())) return;
      state.tank = 'cat';
      void update({ tank: state.tank });
    },
  };
  const onUnlockClick = (e: Event) => {
    const t = e.target as HTMLElement;
    if (!t.closest('[data-unlock], button.locked:not(:disabled)')) return;
    sfx.click();
    void pressUnlock(unlockHooks);
  };
  $(root, '#tank').addEventListener('click', onUnlockClick);
  // 탱크 고르기: 칸은 그릴 때마다 바뀌므로 #tank 에 한 번만 붙인다 (잠긴 칸은 위 onUnlockClick 이 맡는다)
  $(root, '#tank').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
    if (!b || b.disabled || !isTankOpen(b.dataset.v!)) return;
    state.tank = b.dataset.v as TankChoice;
    sfx.click();
    void update({ tank: state.tank });
  });
  $(root, '#tank-lock').addEventListener('click', onUnlockClick);
  // 다른 기기에서 열고 돌아와도 자물쇠를 바로 푼다 (이 화면을 떠났으면 스스로 끈다)
  const offUnlock = onUnlockChange(() => (root.isConnected ? draw() : offUnlock()));
  void refreshProgress();
  // 대기방에서 접속이 끊긴 사람은 잠시(ABSENT_GRACE_MS) 기다린 뒤 방에서 뺀다.
  // 맡는 기기는 방 화면을 보고 있는(숨은 탭·결과 화면이 아닌) 사람 중 명단 첫 번째 (RoomSession.isSweeper)
  const iv = setInterval(() => {
    const room = sess.room(id);
    if (!room || room.status !== 'waiting') return;
    const now = Date.now();
    // 방 화면을 보고 있다는 표시 (탭을 가리면 끈다 — 아래 onVis 가 바로, 타이머가 멈추지 않는 기기는 여기서도)
    const watch = !document.hidden;
    if (rs.meWatching !== watch) void rs.setWatching(watch).catch(() => undefined);
    // 대기 중에도 방에 사람이 있다는 신호 (30초마다, 방 화면에 있는 기기 모두 — 한 사람만 하면 그 사람이 결과 화면에 머물 때 방이 지워졌다)
    if (now - lastBeat > 30_000) {
      lastBeat = now;
      void backend!.touchRoom(id, clientId()).catch(() => undefined);
    }
    const sweeper = rs.isSweeper(room.players.map((p) => p.id));
    for (const p of room.players) {
      if (!seenSince.has(p.id)) seenSince.set(p.id, now);
      if (rs.present.has(p.id) || now - seenSince.get(p.id)! < JOIN_GRACE_MS) absentSince.delete(p.id);
      else if (!absentSince.has(p.id)) absentSince.set(p.id, now);
      else if (now - absentSince.get(p.id)! > ABSENT_GRACE_MS && sweeper) {
        absentSince.delete(p.id);
        void backend!.leaveRoom(id, p.id).then(() => sess.refetch()).catch(() => undefined);
      }
    }
  }, 1000);
  // 탭을 가리면 바로 '방 화면을 보는 중' 표시를 끈다 (아이폰은 가린 뒤 타이머가 멈춘다)
  const onVis = () => {
    if (document.hidden) void rs.setWatching(false).catch(() => undefined);
    // 오래 가렸다 돌아오면 가린 사이의 '안 보인 때'를 버린다 — 첫 타이머가 그사이 다시 들어온 사람을 빼지 않게
    else absentSince.clear();
  };
  document.addEventListener('visibilitychange', onVis);
  // 첫 타이머(1초)를 기다리지 않고 바로 '방 화면을 보는 중' 표시를 올린다
  void rs.setWatching(!document.hidden).catch(() => undefined);
  function stopIv() {
    clearInterval(iv);
    document.removeEventListener('visibilitychange', onVis);
    void rs.setWatching(false).catch(() => undefined);
  }
  // 창을 닫거나 다른 곳으로 가면 스스로 대기방에서 나간다
  const onHide = () => {
    if (sess.room(id)?.status === 'waiting') void backend!.leaveRoom(id, clientId()).catch(() => undefined);
  };
  window.addEventListener('pagehide', onHide);

  draw();
  drawShop();
  bindChat(root, rs);
  $(root, '#leave').addEventListener('click', () => {
    unsubA();
    unsubB();
    unsubC();
    stopIv();
    window.removeEventListener('pagehide', onHide);
    setScreenCleanup(null);
    void leaveRoom();
  });
  $(root, '#copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lobbyLink(sess.code));
      toast('대기실 링크를 복사했어요');
    } catch {
      prompt('이 링크를 복사해서 보내주세요', lobbyLink(sess.code));
    }
  });
  $(root, '#start').addEventListener('click', async () => {
    sfx.click();
    const room = sess.room(id);
    if (!room) return;
    if (hostOf(room) !== clientId()) {
      // 방장이 아니면 레디 켜고 끄기
      const mineP = room.players.find((p) => p.id === clientId());
      await update({ ready: !mineP?.ready });
      return;
    }
    const b = $<HTMLButtonElement>(root, '#start');
    b.disabled = true;
    try {
      await backend!.startGame(id, clientId(), randomSeed());
      await sess.refetch();
    } catch (e) {
      toast(friendly(e));
      b.disabled = false;
    }
  });
}

// ---------- 온라인 대전 ----------

/** 이 판이 서버에서 지금 어떻게 됐나 (비웠다 돌아온 기기가 묻는다 — net/online.ts) */
const statusOf = (room: Room) => () => backend!.matchStatus(room.id, room.game_no);

async function resumeGame(room: Room) {
  if (!amIn(room)) return renderLobby(lobby!);
  connecting(REJOIN_TEXT);
  const game = new OnlineGame(roomSess!, room, clientId(), statusOf(room));
  const back = await reenter((ms) => game.resume(ms), statusOf(room));
  if (typeof back === 'object' && 'snap' in back) return startOnline(room, game, back.snap);
  game.dispose();
  const sess = lobby!;
  // 다시 들어갈 수 없으면 그 판에서 나간 것으로 기록 (모두 나갔으면 방이 지워진다).
  // 서버에도 닿지 않았으면 (내 통신이 끊겼다) 나가지 않는다: 내 자리는 그대로이고, 통신이 돌아오면 다시 들어갈 수 있다
  const left = back !== 'cut' && (await backend!.quitGame(room.id, clientId()).then(() => true, () => false));
  await leaveSession();
  // (통신이 끊겨 있으면 접속 표시가 바뀌는 데 10초까지 걸린다 — 기다리지 않는다)
  void sess.setMyRoom(null).catch(() => undefined);
  sess.unfollow(room.id);
  started.set(room.id, room.game_no);
  renderLobby(sess);
  if (typeof back === 'object') return lateNotice(back.over, !!room.quick_code);
  if (back === 'denied') return toast('AI가 이어서 조종하고 있어 이 판에는 다시 들어갈 수 없어요');
  // 보통 방은 목록에 [돌아가기]가 있다. 빠른 대전 방은 목록에 없으므로 답을 받을 때까지 서버에 다시 묻는다
  if (left || !room.quick_code) return toast('게임 상태를 받아오지 못했어요');
  toast('통신이 잠깐 안 돼요. 연결되면 하던 판으로 돌아갈게요');
  void lookForQuickGame(sess);
}

/** 자리를 비운 사이 끝난 판의 안내 (그 판의 끝을 보지 못하고 대기실로 나왔을 때): 서버가 아는 결과대로 */
function lateNotice(st: OverStatus, quickGame: boolean) {
  const kept = quickGame ? '전적과 실력 점수에 반영됐어요' : '전적에 반영됐어요';
  const [head, text] =
    st === 'win' ? ['🎉 이긴 판이에요', `자리를 비운 사이 판이 끝났고, 승리로 ${kept}.`]
    : st === 'lose' ? ['이미 끝난 판이에요', `자리를 비운 사이 판이 끝났고, 패배로 ${kept}.`]
    : st === 'draw' ? ['무승부로 끝난 판이에요', '자리를 비운 사이 판이 끝났어요. 무승부는 전적에 남지 않아요.']
    : st === 'disputed' ? ['이미 끝난 판이에요', '기기마다 결과가 달라 이 판은 전적에 남지 않았어요.']
    : st === 'claimed' ? ['이미 끝난 판이에요', '상대 기기에서 판이 끝났어요. 결과는 한 시간쯤 안에 반영돼요.']
    : st === 'sent' ? ['이미 끝난 판이에요', '이 판의 결과는 이미 보냈어요.']
    : st === 'none' ? ['이미 끝난 판이에요', '자리를 비운 사이 판이 끝났어요.']
    : ['게임으로 돌아가지 못했어요', '통신이 잠깐 안 돼요. 결과는 상대 기기가 보낸 대로 반영돼요.'];
  document.querySelector('.late-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'rank-modal late-modal';
  wrap.innerHTML = `<div class="rank-box quick-box"><h3>${head}</h3><p class="qk-state">${text}</p>
    <div class="qk-btns"><button class="btn primary" type="button">확인</button></div></div>`;
  wrap.querySelector('button')!.addEventListener('click', () => {
    sfx.click();
    wrap.remove();
  });
  document.body.append(wrap);
  // 그 사이 바뀐 전적을 다시 읽는다
  void refreshRanking().then(() => lobby?.repaint());
}

function startOnline(room: Room, game: OnlineGame | null, resume?: Parameters<typeof launchGame>[0]['resume']) {
  started.set(room.id, room.game_no);
  online?.dispose();
  // 새 판이 시작됐다: 앞 판의 끝을 알려 주는 일은 그만둔다
  finished?.g.dispose();
  finished = null;
  online = game ?? new OnlineGame(roomSess!, room, clientId(), statusOf(room));
  const g = online;
  const sess = lobby!;
  // 게임 중에는 기준 기기가 방에 사람이 있다는 신호를 보낸다
  const beat = setInterval(() => {
    if (online !== g) return clearInterval(beat);
    if (g.isHost()) void backend!.touchRoom(room.id, clientId()).catch(() => undefined);
  }, 30_000);
  // 다른 앱으로 갔다 돌아오면 곧바로 한 번 신호를 보낸다 (가려진 사이 타이머가 멈춰 신호가 끊겼을 수 있다)
  const onShow = () => {
    if (online !== g) return document.removeEventListener('visibilitychange', onShow);
    if (!document.hidden) void backend!.touchRoom(room.id, clientId()).catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onShow);
  // 게임 중 나가기 (나가기 버튼, 또는 자리를 오래 비워 AI가 내 탱크를 넘겨받았을 때)
  // chose: [나가기]를 눌러 스스로 나갔는가. 내보내진 것(방 메시지 — 보낸 사람을 꾸밀 수 있다)은 서버에 '스스로 나감'으로 적지 않는다
  const quit = (chose: boolean) => {
    if (online !== g) return;
    clearInterval(beat);
    document.removeEventListener('visibilitychange', onShow);
    // 모두 나가면 서버가 방을 지운다
    void backend!.quitGame(room.id, clientId(), chose).then(() => sess.refetch()).catch(() => undefined);
    g.dispose();
    online = null;
    closeGame();
    void leaveSession();
    void sess.setMyRoom(null);
    sess.unfollow(room.id);
    renderLobby(sess);
  };
  /** 빠른 대전 판 (서버가 짝지어 연 판): 결과 화면에 실력 점수 줄, '게임방으로' 대신 '다른 상대 찾기' */
  const quickGame = !!room.quick_code;
  // 판 설정은 받은 답을 다시 돌려 확인할 때(net/trust.ts) · 서버가 결과를 정할 때와 같은 것이어야 한다
  const { setups, mapId, seed, options } = gameOf(room);
  launchGame({
    setups,
    mapId,
    seed,
    speed: room.speed ?? 1.5,
    mode: options.mode,
    wind: options.wind,
    sudden: options.sudden,
    chat: roomSess ?? undefined,
    net: g,
    resume,
    quitNote: quickGame ? () => QUICK_QUIT_NOTE : undefined,
    onEnd: (s: MatchSummary) => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', onShow);
      // 판 결과 정리 (실패하면 몇 번 더 시도)
      const present = g.presentIds();
      // 결과는 기준 기기만 올린다. 다른 기기는 잠깐 기다렸다가 방이 아직 진행 중일 때만 (화면이 어긋난 기기가 먼저 정산하지 않게).
      // 빠른 대전 방은 언제나 둘 다 부른다: 서버는 부른 사람만 끝낸 것으로 적으므로, 안 부른 기기는 새로고침하면 끝난 판으로 돌아간다
      const settler = g.isHost();
      // 백발백중은 승패를 기록하지 않는다 (점수는 백발백중 랭킹으로)
      const winner = s.winner === -1 || s.practice ? null : s.winner;
      lastWinner = winner;
      const settle = async () => {
        if (!settler) {
          await new Promise((r) => setTimeout(r, SETTLE_WAIT_MS));
          await sess.refetch();
          const now = sess.room(room.id);
          if (!now || now.status !== 'playing' || now.game_no !== g.gameNo) return;
        }
        for (let i = 0; i < 4; i++) {
          try {
            await backend!.endGame(room.id, g.gameNo, present, winner);
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
          }
        }
      };
      const done = settle().catch(() => undefined);
      settling = done;
      let resMis: HTMLElement | null = null;
      /** 빠른 대전: 이 결과 화면의 실력 점수 칸 */
      let rateEl: HTMLElement | null = null;
      const finish = async () => {
        // 승패 · 해피코인은 서버가 정한다: 내가 본 턴 기록을 tank-finish 가 처음부터 다시 돌린다 (185_tank_verify.sql).
        // 중간에 받은 판 상태로 이어 와서 앞 기록이 없으면 올리지 못한다 (다른 사람 기기가 올린다)
        let res: MatchFinish | null = null;
        let fault: RateFault = 'nolog';
        const be = backend;
        const log = s.log;
        if (log && be) {
          toast('기록 확인 중…');
          try {
            res = await be.finishMatch(room.id, g.gameNo, log);
          } catch (e) {
            fault = e instanceof RejectError ? 'rejected' : 'failed';
            toast(e instanceof RejectError ? '결과를 확인하지 못해 이번 판은 기록되지 않았어요' : '서버에 닿지 않아 결과를 올리지 못했어요');
          }
        }
        if (quickGame) {
          // 결과 화면(아래 showResult)이 그려진 뒤에 채운다 — 올릴 기록이 없는 기기는 여기까지 기다림 없이 온다
          await Promise.resolve();
          // 실력 점수 줄: 서버가 이 판을 기록하며 정한 내 점수 (방 정리를 기다리지 않고 바로 채운다)
          const draw = s.winner === -1;
          fillRate(rateEl, res ?? fault, draw);
          // 내(이긴 쪽) 결과가 먼저 닿았으면 '기다리는 중'이다 — 상대 결과는 보통 몇 초 안에 닿는다.
          // 이 결과 화면이 떠 있는 동안 같은 결과를 다시 보내 보고, 기록됐으면 점수 줄을 채운다
          if (res?.pending && log && be) {
            const alive = () => !!rateEl?.isConnected;
            void settledResult(() => be.finishMatch(room.id, g.gameNo, log), alive).then((r) => {
              if (!alive()) return;
              if (r) fillRate(rateEl, r, draw);
              else toast('상대 기기의 결과를 기다리는 중이에요. 상대 결과가 오지 않으면 한 시간쯤 뒤 전적 · 실력 점수에 반영돼요');
            });
          }
        }
        await done;
        await sess.refetch();
        await refreshRanking();
        if (!res) return;
        if (s.practice) {
          if (typeof res.score === 'number') toast(`🎯 ${res.score}점 · 내 최고 ${res.best ?? res.score}점`);
          return;
        }
        // 하루 미션: 이번 호출로 판이 주어졌으면 결과 화면에 (테스트 모드는 이 기기에서 판 요약으로)
        if (!s.practice) fillResultMissions(resMis?.isConnected ? resMis : null, res.missions, s);
        if (res.disputed) return void toast('기기마다 결과가 달라 이번 판은 기록되지 않았어요');
        // (빠른 대전은 위에서 몇 번 더 물어본 뒤에 알린다)
        if (res.pending) return void (quickGame || toast('상대 기기의 결과를 기다리는 중이에요. 상대 결과가 오지 않으면 한 시간쯤 뒤 전적에 반영돼요'));
        // 내 전적 (승패가 난 판만 기록된다)
        const mine = ranking().find((r) => r.key === clientId());
        if (res.recorded && mine) toast(`🏅 내 전적 ${mine.wins}승 ${mine.losses}패`);
      };
      void finish();
      // 판을 따라가는 일은 끝났지만, 끊겼다 돌아온 상대에게 끝을 알려 주게 방에서 떠날 때까지 남겨 둔다 (release)
      g.end();
      finished = { g, roomId: room.id, at: Date.now() };
      online = null;
      closeGame();
      state.shop[0] = [];
      resMis = showResult(
        s,
        quickGame
          ? {
              // 빠른 대전 방에는 '한 판 더'가 없다 (다시 하는 판은 고른 상대와의 판이다): 나가거나, 새 상대를 찾는다
              primary: '⚡ 다른 상대 찾기',
              onPrimary: () => leaveQuickRoom(room.id, true),
              secondary: '나가기',
              onSecondary: () => leaveQuickRoom(room.id, false),
              head: RATE_SLOT,
              hint: `빠른 대전은 ${QUICK_RULES_TEXT}로 겨뤄요`,
            }
          : { primary: '게임방으로', onPrimary: () => backToRoom(room.id) },
      );
      rateEl = quickGame ? document.getElementById('rate') : null;
      // 방금 판 다시 보기 (보기만): 이 기기가 처음부터의 턴 기록을 가진 판만 — 중간에 판 상태를 받아 이어 왔는데 앞 기록을 못 받은 기기에는 없다
      offerReplay(s.replay);
      // 결과 화면에 머무는 동안에도 방에 사람이 있다는 신호 (30초마다). 안 보내면 2분 뒤 sweep_rooms 가 방을 지운다
      const rsNow = roomSess;
      const resultBeat = setInterval(() => {
        if (!rsNow || roomSess !== rsNow) return clearInterval(resultBeat);
        void backend!.touchRoom(room.id, clientId()).catch(() => undefined);
      }, 30_000);
      setScreenCleanup(() => clearInterval(resultBeat));
    },
    onQuit: () => quit(true),
  });
  g.whenKicked(() => {
    toast(KICKED_TEXT);
    quit(false);
  });
  // 비운 사이에 판이 끝났고 끝을 알려 줄 기기도 없다: 결과를 보내지 않고 나와서, 서버가 아는 결과를 알린다
  g.whenOver((st) => {
    quit(false);
    lateNotice(st, quickGame);
  });
}

/**
 * 빠른 대전 방에서 내 자리를 걷는다: 방 채널 · 대기실 접속 표시 · 따라가기는 바로, 서버의 자리는 돌려준 약속이 끝날 때
 * (방이 아직 게임 중이면 '나간 사람'으로 적힌다 — 그 뒤의 찾기에 서버가 이 판을 다시 말하지 않는다. 둘 다 나가면 방이 지워진다)
 */
function dropQuickRoom(id: string): Promise<void> {
  const sess = lobby!;
  if (roomSess?.roomId === id) void leaveSession();
  void sess.setMyRoom(null).catch(() => undefined);
  sess.unfollow(id);
  return backend!.quitGame(id, clientId(), false).catch(() => undefined);
}

/** 빠른 대전 결과 화면의 [다른 상대 찾기] · [나가기]: 바로 대기실로 간다. 이 방은 다시 시작되지 않는다 */
function leaveQuickRoom(id: string, again: boolean) {
  const sess = lobby!;
  const left = dropQuickRoom(id);
  void sess.refetch();
  renderLobby(sess);
  if (again) quick?.begin(left);
}

/** [게임방으로]를 누른 뒤 결과 정리를 기다리는 중 (여러 번 눌러도 한 번만) */
let backing = false;
async function backToRoom(id: string) {
  if (backing) return;
  backing = true;
  const btn = document.querySelector<HTMLButtonElement>('#again');
  const label = btn?.textContent ?? '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '결과 정리 중…';
  }
  try {
    await backToRoomNow(id);
  } finally {
    backing = false;
    // 실패해서 결과 화면에 그대로 있으면 다시 누를 수 있게
    if (btn?.isConnected) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}
async function backToRoomNow(id: string) {
  const sess = lobby!;
  // 이 기기의 결과 정리(기준 기기가 아니면 몇 초 기다림)가 끝난 뒤에 본다
  if (settling) await settling;
  await sess.refetch();
  const room = sess.room(id);
  if (!room || !room.players.some((p) => p.id === clientId())) {
    toast('게임방이 정리되었어요');
    await leaveSession();
    await sess.setMyRoom(null);
    return renderLobby(sess);
  }
  if (room.status === 'playing') {
    // 다른 기기가 결과를 정리할 때까지 잠깐 기다린다
    await backend!.endGame(room.id, room.game_no, [clientId(), ...[...(roomSess?.present ?? [])]], lastWinner).catch(() => undefined);
    await sess.refetch();
  }
  renderRoom(id);
}
