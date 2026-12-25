/**
 * 1:1 대전 화면: 방 목록 · 방 만들기 · 링크로 초대 · 대기실(진영 먼저 고른 사람 우선 · 장군 · 준비 · 한마디) → 판.
 * 판: DuelSync(net/duelSync.ts)가 지도 결정을 방장 순서로 맞추고, 이 파일은 그 상태를 지도(MapView) · 전투(BattlePlay net) · 액션(ActionPlay net) 으로 보여 준다.
 *   전투: 고르기 없이 늘 실시간 전투. 방장 기기가 계산하고 틱 입력을 'bt' 로 보낸다 (손님은 같은 입력으로 같은 시뮬을 돌려 그린다).
 *     각자 전투 안 🤖 자동 (처음 꺼짐, 켜면 AUTO 비트 = 사격 · 장전 90%). 손님은 'in' 으로 입력과 자동 여부를 보내고, 자동이면 방장 기기가 손님 자리의 자동 AI 를 돌린다
 *     (방장이 계산하는 바로 그 상태로 AI 가 정하니 늦게 온 입력 때문에 흔들리지 않는다). 손님이 자리를 비워도 그 자리는 자동 AI 가 싸운다.
 *   요새 · 열차: 공격하는 사람이 하고 틱 입력을 'ab' 로 보낸다 (상대는 지켜본다).
 * 다시 들어오기: 판을 시작하면 net/rejoin.ts 로 이 기기에 적어 두고, 새로고침 · 닫았다 2분 안에 돌아오면 같은 방에 손님으로 들어가
 *   상대에게 전체 기록을 받아(DuelSync rejoin) 지도 · 전투(처음부터 받은 틱으로 따라감) · 요새 / 열차(받은 틱으로 따라봄)를 이어 간다.
 * 끝: 두 기기 모두 war-finish(mode 'pvp')로 기록을 보낸다 — 서버가 다시 돌려 보고 방 판마다 한 번만 기록 (해피코인 +1 씩).
 */
import { orderAct,
  DUEL_TIME, MAP, MapAi, REGIONS, TPS, actionLimit, SIDE_NAME, SIDE_ZODIAC, decodeLog, mixSeed, regionCount, total,
  type Army, type DuelAct, type Side,
} from '../rules.ts';
import { rejectText, type WarApi, type WarInfo } from '../net/api.ts';
import type { MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { channelFactory } from '../net/channel.ts';
import { DuelSync, TickStream, closeOnDecision, joinBattleLogs, packTick, type SyncMsg } from '../net/duelSync.ts';
import { ROOM_VERSION, WarLobby, WarRoom, newRoomCode, rulesGap, sideOwner, validRoomCode, type ChannelFactory, type RoomInfo, type StartMsg } from '../net/rooms.ts';
import { enterLandscape } from '../net/world.ts';
import { faceUrl, preloadWar } from '../assets.ts';
import { MapView } from './mapview.ts';
import { cutText, feedLine, openRecruit, renderMapInfo, seasonText } from './mapinfo.ts';
import { BattlePlay, TERRAIN_NAME } from './battle.ts';
import { ActionPlay } from './action.ts';
import { RemoteSeat } from './pilot.ts';
import { TOUCH_MS, canRejoin, clearMatch, loadMatch, saveMatch, tabId, touchMatch, type SavedMatch } from '../net/rejoin.ts';

export interface PvpCtx {
  api: WarApi;
  info: () => WarInfo;
  refreshInfo(): Promise<void>;
  local: boolean;
  me: { id: string; name: string };
  catOwned(): boolean;
  toast(msg: string, ms?: number): void;
  openPop(html: string, cls?: string): HTMLElement;
  closePop(): void;
  popOpen(): boolean;
  onBtn(pop: HTMLElement, id: string, fn: () => void): void;
  show(s: 'title' | 'pvp' | 'map' | 'battle' | 'action'): void;
  sfx(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  vibe(p: number | number[]): void;
  bgm(scene: string): void;
  playEndBgm(won: boolean): void;
  openSound(onClose?: () => void): void;
  openHelp(): void;
  mapBanner(t: string, ms?: number): void;
  backToTitle(): void;
  /** 지도 버튼(턴 끝 · 합치기 · 나누기 · 메뉴)을 대전이 맡는다 (null = 혼자 하기로 돌려줌) */
  setMapHooks(h: PvpMapHooks | null): void;
  /** 하루 미션 결과 카드 HTML (판이 기록돼 진행이 바뀌었을 때만, 아니면 '') */
  missionCard(v: MissionView | null | undefined): string;
}
export interface PvpMapHooks {
  end(): void;
  /** 🎖️ 모병 창 */
  recruit(): void;
  merge(): void;
  split(): void;
  menu(): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const NAME: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지', cat: '고양이',
};
const SEASON = ['봄', '여름', '가을', '겨울'];
const turnText = (t: number) => `${Math.min(t, MAP.turns)}/${MAP.turns}턴 · ${Math.ceil(t / 4)}년 ${SEASON[(t - 1) % 4]}`;
const forceText = (f: { inf: number; cav: number; art: number }) => `🔫${f.inf} 🐎${f.cav} 💣${f.art}`;
/** 한마디: 이모티콘 + 정해진 짧은 말 (자유 채팅 없음) */
export const SAYS = ['👍', '😄', '😮', '😭', '🔥', '👏', '잘 부탁해요!', '좋은 승부!', '잠깐만요', '한 판 더?', '고마워요', 'ㅋㅋㅋ'] as const;
/** 판 중 메시지 묶어 보내는 간격 (ms) — 전투 틱 · 액션 틱 */
const FLUSH_MS = 100;
/** 손님 전투 입력: 바뀌면 바로, 아니어도 이만큼마다 */
const IN_EVERY_MS = 300;
/** 다시 들어왔는데 이만큼 기록을 못 받으면 포기 (상대가 나갔거나 판이 끝나고 방도 나감) */
const REJOIN_GIVEUP_MS = 15_000;
/** 이 탭 (같은 계정 다른 탭과 다시 들어오기 기록을 나눈다, 새로고침해도 같다) */
const TAB = tabId();

const expand = (log: string): number[] => {
  const out: number[] = [];
  for (const [v, n] of decodeLog(log, 1e6)) for (let i = 0; i < n; i++) out.push(v);
  return out;
};

export function createPvp(ctx: PvpCtx) {
  let make: ChannelFactory | null = null;
  let lobby: WarLobby | null = null;
  let room: WarRoom | null = null;
  let roomOff: (() => void)[] = [];
  let myGeneral = ctx.info().general;
  let game: DuelGame | null = null;
  /** 끝난 판의 기록 — 상대가 다시 들어와 물으면(need) 이걸로 답한다 (내가 이미 방으로 돌아갔어도) */
  let lastDone: { gameId: string; acts: DuelAct[] } | null = null;

  async function factory(): Promise<ChannelFactory> {
    make ??= await channelFactory(ctx.local);
    return make;
  }

  // ---------------------------------------------------------------- 방 목록
  async function open(code: string | null = null): Promise<void> {
    ctx.show('pvp');
    $('pvpList').classList.remove('hidden');
    $('pvpRoom').classList.add('hidden');
    $('pvpTitle').textContent = '1:1 대전';
    renderWins();
    $('rlStatus').textContent = '연결하는 중…';
    $('rooms').innerHTML = '';
    try {
      const f = await factory();
      if (!lobby) {
        lobby = new WarLobby(f, ctx.me);
        lobby.onChange(renderRooms);
      }
      await lobby.join();
      renderRooms();
      if (code && validRoomCode(code)) await enterRoom(code, '');
    } catch {
      $('rlStatus').textContent = '연결하지 못했어요';
    }
  }
  function renderWins() {
    const i = ctx.info();
    $('pvpWins').textContent = `🏅 ${i.pvpWins}승 / ${i.pvpGames}판`;
  }
  function renderRooms() {
    if (!lobby) return;
    $('rlStatus').textContent = lobby.status === 'ok' ? `방 ${lobby.rooms.length}개` : lobby.status === 'error' ? '연결하지 못했어요 — 다시 들어와 주세요' : '연결하는 중…';
    const box = $('rooms');
    const list = lobby.rooms.filter(r => !room || r.code !== room.code);
    box.innerHTML = list.length
      ? list.map((r: RoomInfo) => `<button class="roomrow" type="button" data-code="${r.code}" ${r.open ? '' : 'disabled'}><b data-nobrand>${esc(r.title)}</b><small>${r.busy ? '⚔️ 대전 중' : `${r.count}/2`}</small></button>`).join('')
      : '<div class="empty">아직 방이 없어요 — 방을 만들어 친구를 불러 보세요!</div>';
    box.querySelectorAll<HTMLButtonElement>('.roomrow').forEach(b => b.addEventListener('click', () => { ctx.sfx('click'); void enterRoom(b.dataset.code!, ''); }));
  }
  $('pvpBack').addEventListener('click', () => {
    ctx.sfx('click');
    if (room) { void leaveRoom(); return; }
    void lobby?.leave();
    lobby = null;
    ctx.backToTitle();
  });
  $('makeRoom').addEventListener('click', () => {
    ctx.sfx('click');
    const title = ($<HTMLInputElement>('roomName').value || '').trim();
    void enterRoom(newRoomCode(), title);
  });

  // ---------------------------------------------------------------- 대기실
  /** 이 방에서 새로고침 안내 창을 이미 띄웠다 */
  let reloadAsked = false;
  /** 규칙 판본이 다르다: 내가 옛 판본이면 새로고침 안내 창 (방마다 한 번), 상대가 옛 판본이면 알림 */
  function rulesNotice(gap: 'mine' | 'theirs') {
    if (gap === 'theirs') { ctx.toast('상대 게임이 옛 판본이에요 — 상대에게 새로고침을 부탁해 주세요', 3500); return; }
    if (reloadAsked) return;
    reloadAsked = true;
    const pop = ctx.openPop('<h2>🔄 새 판본이 나왔어요</h2><p class="hint">게임 규칙이 바뀌었어요. 새로고침하면 상대와 같은 판본으로 대전할 수 있어요.</p><div class="popbtns"><button class="btn" id="rvLater">나중에</button><button class="btn primary" id="rvReload">새로고침</button></div>');
    ctx.onBtn(pop, 'rvLater', ctx.closePop);
    ctx.onBtn(pop, 'rvReload', () => location.reload());
  }
  async function enterRoom(code: string, title: string, resume: StartMsg | null = null): Promise<void> {
    if (room) await leaveRoom(false);
    const f = await factory();
    const r = new WarRoom(f, code, ctx.me, myGeneral, title);
    if (resume && !r.resume(resume)) resume = null;
    room = r;
    reloadAsked = false;
    r.onRulesRefused = (rules) => { if (room === r) rulesNotice(rules > ROOM_VERSION ? 'mine' : 'theirs'); };
    // 1:1 판은 서버가 연다 (방장 war_pvp_open · 손님 war_pvp_join, 178_war_pvp_match.sql)
    r.server = { open: (c, opp, side) => ctx.api.pvpOpen(c, opp, side), join: (key) => ctx.api.pvpJoin(key) };
    r.onOpenFailed = (why) => { if (room === r) ctx.toast(why, 3500); };
    r.onRefused = (mine) => {
      if (room !== r) return;
      ctx.toast(mine ? '판에 들어가지 못했어요 — 새로고침한 뒤 다시 준비해 주세요' : '상대가 판에 들어오지 못했어요 — 다시 준비해 주세요', 3500);
      if (!mine) gameBack?.();
    };
    roomOff = [
      r.onChange(() => { if (room === r) { renderRoom(); syncLobby(); } }),
      r.onStart(s => startGame(r, s)),
      r.onMsg(m => {
        if (m.t === 'emo' && typeof m.i === 'number') showSay(String(m.from ?? ''), m.i);
        else if (game) game.receive(m as SyncMsg);
        // 끝난 판을 상대가 다시 들어와 물으면 끝난 기록으로 답한다 (판 화면을 이미 닫았어도)
        if (m.t === 'need' && lastDone && m.g === lastDone.gameId && (!game || game.sync.gameId !== m.g)) r.send({ t: 'sync', g: lastDone.gameId, acts: lastDone.acts, el: 0 });
      }),
    ];
    $('pvpList').classList.add('hidden');
    $('pvpRoom').classList.remove('hidden');
    $('pvpTitle').textContent = '대기실';
    try {
      await r.join();
    } catch {
      ctx.toast('방에 들어가지 못했어요');
      await leaveRoom();
      return;
    }
    if (room !== r) return;
    history.replaceState(null, '', inviteUrl(code));
    if (resume) { startGame(r, resume, true); return; }
    // 들어가 보니 자리가 없으면 나온다
    setTimeout(() => {
      if (room === r && r.isFull() && !r.current) { ctx.toast('방이 가득 찼어요'); void leaveRoom(); }
    }, 1200);
    renderRoom();
    syncLobby();
  }
  function syncLobby() {
    if (!lobby) return;
    lobby.setRoom(room ? { code: room.code, title: room.mine.title, at: room.joinedAt, busy: !!room.current } : null);
  }
  async function leaveRoom(toList = true): Promise<void> {
    const r = room;
    room = null;
    game?.dispose();
    game = null;
    roomOff.forEach(f => f());
    roomOff = [];
    if (r) await r.leave();
    syncLobby();
    history.replaceState(null, '', location.pathname + (ctx.local ? '?local=1' : ''));
    if (toList) { await open(); }
  }
  function inviteUrl(code: string): string {
    const q = new URLSearchParams(ctx.local ? { local: '1', room: code } : { room: code });
    return `${location.origin}${location.pathname}?${q}`;
  }
  $('rInvite').addEventListener('click', async () => {
    if (!room) return;
    ctx.sfx('click');
    const url = inviteUrl(room.code);
    try {
      if (navigator.share) { await navigator.share({ title: '시아대전 1:1 대전', text: '시아대전 한 판 해요!', url }); return; }
    } catch { /* 공유 창을 닫음 → 복사 */ }
    try { await navigator.clipboard.writeText(url); ctx.toast('초대 링크를 복사했어요 — 친구에게 보내 주세요'); }
    catch { ctx.openPop(`<h2>🔗 초대 링크</h2><p class="hint" style="word-break:break-all;-webkit-user-select:text;user-select:text">${esc(url)}</p><div class="popbtns"><button class="btn primary" id="ivOk">닫기</button></div>`, 'dismiss'); ctx.onBtn($('pop'), 'ivOk', ctx.closePop); }
  });
  $('rReady').addEventListener('click', () => {
    if (!room) return;
    ctx.sfx('click');
    // 가로 화면 · 전체 화면은 누른 순간에만 된다 (판은 통신으로 시작된다)
    if (!room.mine.ready) enterLandscape();
    if (room.mine.side === -1) { ctx.toast('먼저 진영을 골라 주세요'); return; }
    if (!room.opponent()) { ctx.toast('상대를 기다리는 중이에요 — 링크로 초대해 보세요'); }
    const gap = rulesGap(room.members, ctx.me.id);
    if (gap && !room.mine.ready) { reloadAsked = false; rulesNotice(gap); return; }
    room.setReady(!room.mine.ready);
  });
  $('rEmos').innerHTML = SAYS.map((t, i) => `<button type="button" data-i="${i}">${t}</button>`).join('');
  $('rEmos').querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => say(Number(b.dataset.i))));

  let lastSay = 0;
  function say(i: number) {
    if (!room || Date.now() - lastSay < 1200) return;
    lastSay = Date.now();
    ctx.sfx('click');
    room.send({ t: 'emo', i, from: ctx.me.id });
    showSay(ctx.me.id, i);
  }
  const sayTimers = new Map<string, number>();
  function showSay(from: string, i: number) {
    const text = SAYS[i];
    if (!text || !room) return;
    const who = room.members.find(m => m.id === from);
    if (game) {
      const el = $('mSay');
      el.textContent = `${who?.name ?? ''}: ${text}`;
      el.classList.remove('hidden');
      clearTimeout(sayTimers.get('map'));
      sayTimers.set('map', window.setTimeout(() => el.classList.add('hidden'), 2600));
      if (from !== ctx.me.id) ctx.sfx('tick');
      return;
    }
    const seat = document.querySelector(`.seat[data-id="${CSS.escape(from)}"]`);
    if (!seat) return;
    seat.querySelector('.say')?.remove();
    const b = document.createElement('span');
    b.className = 'say';
    b.textContent = text;
    seat.append(b);
    clearTimeout(sayTimers.get(from));
    sayTimers.set(from, window.setTimeout(() => b.remove(), 2600));
  }

  function renderRoom() {
    const r = room;
    if (!r || game) return;
    const ps = r.players();
    const seats = $('seats');
    seats.innerHTML = [0, 1].map(i => {
      const m = ps[i];
      if (!m) return '<div class="seat empty">상대를 기다리는 중… 🔗 링크로 초대해요</div>';
      const side = m.side !== -1 && sideOwner(r.members, m.side) === m.id ? m.side : -1;
      return `<div class="seat${side >= 0 ? ` s${side}` : ''}" data-id="${esc(m.id)}"><img src="${faceUrl(side >= 0 ? m.general : 'cat')}" alt="" ${side < 0 ? 'style="filter:grayscale(1) opacity(.5)"' : ''}/>
        <span class="nm"><b data-nobrand>${esc(m.name)}${m.id === r.me.id ? ' (나)' : ''}</b><small>${side >= 0 ? `${SIDE_NAME[side as Side]} · ${NAME[m.general] ?? ''} 장군` : '진영 고르는 중'}${m.away ? ' · 자리 비움' : ''}</small></span>
        <span class="rd${m.ready ? ' on' : ''}">${m.ready ? '준비!' : '대기'}</span></div>`;
    }).join('');
    const mine = r.mine;
    const sides = $('rSides');
    sides.innerHTML = ([0, 1] as Side[]).map(s => {
      const owner = sideOwner(r.members, s);
      const taken = !!owner && owner !== r.me.id;
      return `<button type="button" data-s="${s}" class="${mine.side === s ? 'sel' : ''}" ${taken ? 'disabled' : ''}>${SIDE_NAME[s]}<small>${taken ? '상대가 골랐어요' : s === 0 ? '동쪽' : '서쪽'}</small></button>`;
    }).join('');
    sides.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
      ctx.sfx('click');
      const s = Number(b.dataset.s) as Side;
      if (mine.side === s) { r.setSide(-1, myGeneral); return; }
      const gen = genFor(s);
      if (!r.setSide(s, gen)) ctx.toast('상대가 먼저 고른 진영이에요');
      else myGeneral = gen;
    }));
    const gens = $('rGens');
    if (mine.side === -1) gens.innerHTML = '<span class="hint">진영을 먼저 골라요 (먼저 고른 사람 것)</span>';
    else {
      gens.innerHTML = [...SIDE_ZODIAC[mine.side], 'cat'].map(id => {
        const ok = id !== 'cat' || ctx.catOwned();
        return `<button type="button" class="gen${id === mine.general ? ' sel' : ''}${ok ? '' : ' locked'}" data-g="${id}" aria-label="${NAME[id]}"><img src="${faceUrl(id)}" alt="" />${ok ? '' : '<i class="lock">🔒</i>'}</button>`;
      }).join('');
      gens.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
        ctx.sfx('click');
        const id = b.dataset.g!;
        if (id === 'cat' && !ctx.catOwned()) { ctx.toast('고양이 장군은 혼자 하기 진영 고르기에서 열 수 있어요'); return; }
        myGeneral = id;
        r.setSide(mine.side, id);
      }));
    }
    const opp = r.opponent();
    const gap = rulesGap(r.members, r.me.id);
    if (gap === 'mine') rulesNotice('mine');
    $('rInfo').textContent = !opp ? '상대를 기다리는 중이에요' : gap === 'mine' ? '게임이 새 판본으로 바뀌었어요 — 새로고침해 주세요' : gap === 'theirs' ? '상대 게임이 옛 판본이에요 — 상대가 새로고침해야 시작해요' : mine.side === -1 ? '진영을 골라요' : !mine.ready ? '준비를 누르면 시작해요' : !opp.ready ? '상대가 준비하기를 기다려요' : '곧 시작해요!';
    const rb = $<HTMLButtonElement>('rReady');
    rb.textContent = mine.ready ? '준비 풀기' : '준비!';
    rb.classList.toggle('on', mine.ready);
  }
  function genFor(s: Side): string {
    if (myGeneral === 'cat' && ctx.catOwned()) return 'cat';
    return (SIDE_ZODIAC[s] as readonly string[]).includes(myGeneral) ? myGeneral : SIDE_ZODIAC[s][0];
  }

  // ---------------------------------------------------------------- 판
  /** 지금 판에서 방으로 (상대가 서버 판에 못 들어왔을 때) */
  let gameBack: (() => void) | null = null;
  function startGame(r: WarRoom, s: StartMsg, rejoin = false) {
    if (room !== r || game) return;
    ctx.closePop();
    enterLandscape();
    const now = Date.now();
    saveMatch(ctx.me.id, { code: r.code, start: s, at: now, title: r.customTitle(), tab: TAB, beat: now });
    const hooks: GameHooks = {
      say,
      ended: (gameId, acts) => {
        lastDone = { gameId, acts };
        clearMatch(ctx.me.id, s.no);
      },
      giveUp: () => {
        // 기록은 남긴다: 처음 화면의 '대전으로 돌아가기'로 다시 해 볼 수 있다 (REJOIN_MS 가 지나면 loadMatch 가 버린다)
        game?.dispose();
        game = null;
        r.endGame(false);
        ctx.setMapHooks(null);
        void leaveRoom(false).then(() => { void lobby?.leave(); lobby = null; ctx.backToTitle(); });
      },
      back: () => {
        gameBack = null;
        clearMatch(ctx.me.id, s.no);
        game?.dispose();
        game = null;
        r.endGame(true);
        ctx.setMapHooks(null);
        ctx.show('pvp');
        $('pvpList').classList.add('hidden');
        $('pvpRoom').classList.remove('hidden');
        void ctx.refreshInfo().then(renderWins);
        renderRoom();
        syncLobby();
      },
      leave: () => {
        clearMatch(ctx.me.id, s.no);
        game?.dispose();
        game = null;
        r.endGame(true);
        ctx.setMapHooks(null);
        void ctx.refreshInfo();
        void leaveRoom(false).then(() => { void lobby?.leave(); lobby = null; ctx.backToTitle(); });
      },
    };
    game = new DuelGame(ctx, r, s, hooks, rejoin);
    gameBack = () => hooks.back();
    syncLobby();
  }

  /** 다시 들어오기: 적어 둔 판의 방으로 (손님으로) 들어가 상대에게 기록을 받는다 */
  async function rejoin(m: SavedMatch): Promise<void> {
    if (game) return;
    await open(null);
    try {
      await enterRoom(m.code, m.title ?? '', m.start);
    } catch {
      ctx.toast('대전으로 돌아가지 못했어요');
    }
  }
  /** 이어서 할 수 있는 판 (처음 화면의 '대전으로 돌아가기') */
  const savedMatch = () => {
    const now = Date.now();
    const m = loadMatch(ctx.me.id, now);
    return m && canRejoin(m, TAB, now) ? m : null;
  };
  /** 같은 계정의 다른 탭이 이 방에서 판을 하고 있다 */
  const playingElsewhere = (code: string) => {
    const now = Date.now();
    const m = loadMatch(ctx.me.id, now);
    return !!m && m.code === code && !canRejoin(m, TAB, now);
  };

  // 탭 숨김 = 자리 비움 (방장을 넘긴다)
  document.addEventListener('visibilitychange', () => {
    game?.onVisibility(document.hidden);
    room?.setAway(document.hidden);
  });
  window.addEventListener('pagehide', () => { game?.touch(true); void room?.leave(); void lobby?.leave(); });

  return { open, rejoin, savedMatch, playingElsewhere, inRoom: () => !!room, game: () => game };
}

// ================================================================ 한 판

interface GameHooks {
  say(i: number): void;
  back(): void;
  leave(): void;
  /** 판이 끝났다 (다시 들어오기 기록 지우기 · 끝난 기록 남기기) */
  ended(gameId: string, acts: DuelAct[]): void;
  /** 다시 들어왔는데 기록을 못 받았다 → 처음 화면으로 */
  giveUp(): void;
}

type View =
  | {
    k: 'battle'; key: number; play: BattlePlay; stream: TickStream;
    /** 상대(손님) 자리: 받은 입력 · 자동 켜짐 (방장이 상대 자리 자동 AI 를 돌린다, 상대가 사라지면 자동으로) */
    seat: RemoteSeat;
    lastIn: number; lastAuto: boolean; lastInAt: number; lastBneed: number; ended: boolean;
  }
  | { k: 'action'; key: number; play: ActionPlay; stream: TickStream; attacker: boolean; lastNeed: number; ended: boolean };

export class DuelGame {
  readonly sync: DuelSync;
  readonly me: Side;
  readonly opp: Side;
  private oppId: string;
  private names: [string, string];
  private generals: [string, string];
  private map: MapView;
  private view: View | null = null;
  private timer = 0;
  private flushT = 0;
  private logIdx = 0;
  private popKey = '';
  private turnKey = '';
  private over = false;
  private wasHost = false;
  private off: (() => void)[] = [];
  private lastTick = '';
  private touchedAt = 0;
  private readonly wasRejoin: boolean;

  constructor(private ctx: PvpCtx, private room: WarRoom, readonly start: StartMsg, private hooks: GameHooks, rejoin = false) {
    this.wasRejoin = rejoin;
    const mine = start.players.find(p => p.id === ctx.me.id)!;
    const other = start.players.find(p => p.id !== ctx.me.id)!;
    this.me = mine.side;
    this.opp = other.side;
    this.oppId = other.id;
    this.names = ['', ''];
    this.generals = ['rat', 'horse'];
    for (const p of start.players) { this.names[p.side] = p.name; this.generals[p.side] = p.general; }
    this.sync = new DuelSync({
      gameId: `${room.code}:${start.no}`, setup: { seed: start.seed }, me: this.me, send: m => room.send(m), now: () => Date.now(),
      onRefuse: () => ctx.toast('지금은 할 수 없어요'),
      rejoin,
    });
    this.off.push(this.sync.onChange(a => this.changed(a)), this.sync.onBattle(() => this.render()));
    preloadWar([...SIDE_ZODIAC[0], ...SIDE_ZODIAC[1], this.generals[0], this.generals[1]]);
    this.map = new MapView(this.sync.duel.s, this.me, this.generals[this.me], {
      onSelect: a => this.panel(a),
      move: (army, to) => this.act(['m', army, to]),
      ship: (army, to) => { if (this.act(['h', army, to])) ctx.toast(`⛵ 배를 탔어요 — 다음 내 차례 처음에 ${REGIONS[to].name}에 내려요`, 2600); },
      hint: msg => ctx.toast(msg, 1800),
      sfx: n => ctx.sfx(n),
    });
    this.map.foeGeneral = this.generals[this.opp];
    ctx.setMapHooks({
      end: () => { this.map.select(null); this.act(['e']); },
      recruit: () => this.recruit(),
      merge: () => this.merge(),
      split: () => this.split(),
      menu: () => this.menu(),
    });
    $('mBlue').classList.toggle('me', this.me === 0);
    $('mRed').classList.toggle('me', this.me === 1);
    $('mFeed').textContent = '';
    $('mClock').classList.remove('hidden');
    $('mEmo').classList.remove('hidden');
    const emo = () => this.sayPop();
    $('mEmo').addEventListener('click', emo);
    this.off.push(() => $('mEmo').removeEventListener('click', emo));
    ctx.show('map');
    if (rejoin) ctx.mapBanner('⚔️ 대전으로 돌아가는 중… 상대 기기에서 판을 받아요', 4000);
    else {
      ctx.mapBanner(`${SIDE_NAME[this.me]} 출전! vs ${this.names[this.opp]}`, 1600);
      ctx.sfx('turn');
    }
    this.sync.setHost(room.isHost());
    this.wasHost = this.sync.host;
    this.timer = window.setInterval(() => this.loop(), 100);
    this.render();
  }

  dispose(): void {
    clearInterval(this.timer);
    this.off.forEach(f => f());
    this.off = [];
    this.closeView();
    this.map.dispose();
    $('mClock').classList.add('hidden');
    $('mEmo').classList.add('hidden');
    $('mSay').classList.add('hidden');
  }

  private bot: MapAi | null = null;
  /** 테스트 모드 점검용: 내 차례면 AI 가 대신 한 수 (전투는 저절로 열린다) */
  botStep(): boolean {
    const s = this.sync.duel.s;
    const p = s.pending;
    if (this.over || this.view || this.sync.rejoining) return false;
    if (p.k === 'orders' && p.side === this.me) {
      const o = (this.bot ??= new MapAi(this.me, 'hard', mixSeed(this.start.seed, 70 + this.me), { gen: 1 })).nextOrder(s);
      return this.sync.request(orderAct(o));
    }
    if (p.k === 'raid' && p.side === this.me) { this.ctx.closePop(); this.popKey = ''; return this.sync.request(['r', 0]); }
    return false;
  }
  get viewKind(): string | null {
    return this.view?.k ?? null;
  }

  deselect(): void {
    this.map.select(null);
  }

  private act(a: DuelAct): boolean {
    if (this.over) return false;
    if (!this.sync.request(a)) { this.ctx.toast('지금은 할 수 없어요'); return false; }
    if (a[0] === 'm') this.ctx.sfx('step');
    return true;
  }

  /** 🎖️ 모병 창 (명령은 방장 기기를 거쳐 들어간다 — 창은 상태가 바뀌면 다시 그린다) */
  private recruit(): void {
    if (this.over) return;
    const s = this.sync.duel.s;
    const sel = this.map.sel == null ? null : s.armies.find(x => x.id === this.map.sel)?.region ?? null;
    this.popKey = '';
    openRecruit(this.ctx, () => this.sync.duel.s, this.me, (region, kind) => this.act(['p', region, kind]), sel);
  }

  receive(m: SyncMsg): void {
    if (!m || typeof m !== 'object' || m.g !== this.sync.gameId) return;
    // 끝났거나 포기한 판: 늦게 온 기록은 받지 않는다 (끝난 판은 늦게 다시 들어온 상대의 'need' 에만 답한다)
    if (this.over) {
      if (m.t === 'need') this.sync.receive(m);
      return;
    }
    const v = this.view;
    switch (m.t) {
      case 'bt':
        if (v?.k === 'battle' && m.k === v.key && !this.sync.host) {
          const r = v.stream.add(m.from, m.d);
          if (r === 'gap') this.bneed(v);
          else if (r === 'reset') v.play.restart();
        }
        return;
      case 'bneed':
        if (v?.k === 'battle' && m.k === v.key && this.sync.host) this.room.send({ t: 'bt', g: this.sync.gameId, k: v.key, from: m.have, d: v.stream.from(m.have) });
        return;
      case 'in':
        if (v?.k === 'battle' && m.k === v.key && m.side === this.opp && Number.isInteger(m.b)) {
          v.seat.present(this.room.opponentHere(this.oppId));
          v.seat.receive(m.b, m.auto === true);
        }
        return;
      case 'ab':
        if (v?.k === 'action' && m.k === v.key && !v.attacker) {
          let r = v.stream.add(m.from, m.d);
          if (r === 'reset') {
            // 공격하던 사람이 다시 들어와 처음부터 다시 한다: 보던 화면을 새로 연다
            this.closeView();
            const nv = this.view as View | null;
            r = nv?.k === 'action' && nv.key === m.k && !nv.attacker ? nv.stream.add(m.from, m.d) : 'ok';
          }
          const cur = this.view;
          if (r === 'gap' && cur?.k === 'action' && Date.now() - cur.lastNeed > 500) {
            cur.lastNeed = Date.now();
            this.room.send({ t: 'aneed', g: this.sync.gameId, k: cur.key, have: cur.stream.v.length });
          }
        }
        return;
      case 'aneed':
        if (v?.k === 'action' && m.k === v.key && v.attacker) this.room.send({ t: 'ab', g: this.sync.gameId, k: v.key, from: m.have, d: v.stream.from(m.have) });
        return;
      default:
        this.sync.receive(m);
    }
  }

  private bneed(v: Extract<View, { k: 'battle' }>): void {
    if (Date.now() - v.lastBneed < 500) return;
    v.lastBneed = Date.now();
    this.room.send({ t: 'bneed', g: this.sync.gameId, k: v.key, have: v.stream.v.length });
  }

  onVisibility(hidden: boolean): void {
    // 숨기기 전에 방장이 계산한 전투 틱을 모두 보낸다 (손님이 이어받는다)
    if (hidden) this.flush(true);
    // 다시 들어오기 기록: 숨기는 때 = 마지막으로 판을 본 때 (상대의 자리 비움 2분도 이때부터)
    this.touch(false, true);
  }

  /**
   * 다시 들어오기 기록: 이 탭이 살아 있다. at(판을 보던 때)은 탭이 보이고 다시 들어오는 중이 아닐 때만 —
   * 숨긴 채로는 상대의 자리 비움 시간이 흐르니 at 도 멈춘다. gone = 탭을 떠난다 (다른 탭이 바로 돌아갈 수 있게).
   */
  touch(gone = false, present = !document.hidden && !this.sync.rejoining): void {
    if (!this.over) touchMatch(this.ctx.me.id, this.start.no, Date.now(), { tab: TAB, present: present && !this.sync.rejoining, gone });
  }

  /** 100ms 마다: 방장 · 상대 있음 갱신, 방장 일, 틱 보내기, 남은 시간 */
  private loop(): void {
    if (this.over) return;
    const now = Date.now();
    if (now - this.touchedAt >= TOUCH_MS) { this.touchedAt = now; this.touch(); }
    if (this.sync.rejoining && now - this.sync.rejoinAt >= REJOIN_GIVEUP_MS) {
      // 상대가 답하지 않는다: 이미 나갔거나 판이 끝나고 방도 나갔다
      clearInterval(this.timer);
      this.over = true;
      const pop = this.ctx.openPop(`<h2>⚔️ 대전으로 돌아가지 못했어요</h2><p>상대가 방을 나갔거나 판이 이미 끝났어요.</p>
        <div class="popbtns"><button class="btn primary" id="rjOk">확인</button></div>`);
      this.ctx.onBtn(pop, 'rjOk', () => { this.ctx.closePop(); this.hooks.giveUp(); });
      return;
    }
    const host = this.room.isHost() && !document.hidden && !this.sync.rejoining;
    if (host !== this.wasHost) {
      // 역할이 바뀐다: 전투 중이면 받아 둔 틱을 먼저 모두 돌린다
      const v = this.view;
      if (v?.k === 'battle') {
        if (host) { v.play.drain(); v.stream.sent = v.stream.v.length; }
        else v.stream.read = v.stream.v.length;
      }
      this.wasHost = host;
    }
    this.sync.setHost(host);
    this.sync.setOpponentPresent(this.room.opponentHere(this.oppId));
    this.sync.tick();
    this.flush(false);
    this.hud();
  }

  private flush(force: boolean): void {
    const v = this.view;
    const now = Date.now();
    if (!force && now - this.flushT < FLUSH_MS) return;
    this.flushT = now;
    if (!v) return;
    if (v.k === 'battle') {
      if (this.sync.host) {
        const c = v.stream.chunk();
        if (c) this.room.send({ t: 'bt', g: this.sync.gameId, k: v.key, ...c });
      } else if (v.stream.backlog === 0 && !v.play.done && now - v.lastBneed > 2000) {
        // 한참 아무것도 안 오면 다시 달라고 한다
        this.bneed(v);
      }
    } else if (v.attacker) {
      const c = v.stream.chunk();
      if (c) this.room.send({ t: 'ab', g: this.sync.gameId, k: v.key, ...c });
    }
  }

  // ---------------------------------------------------------------- 상태 → 화면

  private rejoined = false;
  private changed(a: DuelAct | null): void {
    if (this.over) return;
    if (a === null && this.wasRejoin && !this.rejoined && !this.sync.rejoining) {
      this.rejoined = true;
      // 다시 들어옴: 지난 소식 줄 · 함락 소리는 건너뛴다 (지금 상태만 보여 준다)
      this.logIdx = this.sync.duel.s.log.length;
      $('mFeed').textContent = '';
      if (!this.sync.duel.over) { this.ctx.toast('대전으로 돌아왔어요!'); this.ctx.sfx('turn'); }
    }
    const v = this.view;
    if (v && this.sync.k > v.key) {
      // 이 화면의 결정이 났다: 받은 기록으로 끝까지 그리고 닫는다 (못 그리면 바로 닫기).
      // 끝 장면이 이미 지나갔으면(onEnd 가 먼저 불렸으면 — 손님 쪽 공격 · 손님 전투) 지금 닫는다.
      // 아직 끝 장면 중이면 onEnd 가 k > key 를 보고 닫는다.
      const settle = () => { if (this.view === v && closeOnDecision(v.play.done, v.ended)) this.closeView(); };
      if (a === null) this.closeView();
      else if (v.k === 'battle' && a[0] === 'b' && a[1] === 1 && !this.sync.host) {
        try {
          if (v.stream.setAll(joinBattleLogs(expand(a[2]), expand(a[3]))) === 'reset') v.play.restart();
          v.play.drain();
        } catch { /* 그대로 */ }
        settle();
      } else if (v.k === 'action' && !v.attacker && (a[0] === 'f' || a[0] === 't')) {
        try {
          if (v.stream.setAll(expand(a[1])) === 'reset') { this.closeView(); }
          else v.play.drain();
        } catch { /* 그대로 */ }
        settle();
      } else settle();
    }
    if (a && a[0] === 'q' && a[1] !== this.me && this.room.opponentHere(this.oppId)) this.ctx.toast(`${this.names[this.opp]}님이 항복했어요`);
    this.render();
  }

  private closeView(): void {
    const v = this.view;
    if (!v) return;
    this.view = null;
    v.play.dispose();
    $('battle').classList.remove('watch');
    $('action').classList.remove('watch');
    if (!this.over) { this.ctx.show('map'); this.map.setActive(true); this.render(); }
  }

  private render(): void {
    if (this.over) return;
    const g = this.sync.duel;
    const s = g.s;
    this.map.setState(s);
    this.feed();
    this.hud();
    if (this.view) return;
    // 다시 들어와서 아직 판을 못 받았다: 기다린다
    if (this.sync.rejoining) { this.map.locked = true; return; }
    if (g.over) { void this.finish(); return; }
    const p = s.pending;
    const key = `${this.sync.k}:${p.k}`;
    if (p.k === 'orders') {
      this.dropPop(key);
      const tk = `${s.turn}:${p.side}`;
      if (tk !== this.turnKey) {
        this.turnKey = tk;
        if (p.side === this.me) { this.ctx.mapBanner(`내 차례 · ${turnText(s.turn)}`); this.ctx.sfx('turn'); this.ctx.toast(seasonText(s.turn), 2600); }
        else this.ctx.mapBanner(`${this.names[this.opp]}님 차례…`, 1000);
      }
      this.map.locked = false;
      return;
    }
    this.map.locked = true;
    if (p.k === 'battle') {
      this.dropPop(key, true);
      if (this.sync.live) this.openBattle();
      else this.ctx.mapBanner(`⚔️ ${REGIONS[p.region].name} 전투!`, 1500);
      return;
    }
    if (p.k === 'raid') {
      if (p.side !== this.me) { this.dropPop(key); this.ctx.mapBanner(`${this.names[this.opp]}님이 열차 습격을 고르는 중…`, 1500); return; }
      if (this.popKey === key) return;
      this.popKey = key;
      const pop = this.ctx.openPop(`<h2>🚂 적 열차!</h2><p>${SIDE_NAME[p.victim]} 보급 열차(💰${p.amount})가 <b>${REGIONS[p.region].name}</b>을 지나가요.</p>
        <p class="hint">습격하면 달리는 열차 사다리에 뛰어올라 지붕을 넘어 기관차까지 가야 해요 (50초). ${Math.round(DUEL_TIME.raid / 1000)}초 안에 고르지 않으면 보내 줘요.</p>
        <div class="popbtns"><button class="btn" id="rdNo">보내 주기</button><button class="btn primary" id="rdGo">습격!</button></div>`);
      this.ctx.onBtn(pop, 'rdNo', () => { this.ctx.closePop(); this.act(['r', 0]); });
      this.ctx.onBtn(pop, 'rdGo', () => { this.ctx.closePop(); this.act(['r', 1]); });
      return;
    }
    if (p.k === 'fort' || p.k === 'train') {
      if (p.side !== this.me) { this.dropPop(key); this.openAction(false); return; }
      if (p.k === 'train') { this.dropPop(key); this.openAction(true); return; }
      if (this.popKey === key) return;
      this.popKey = key;
      const pop = this.ctx.openPop(`<h2>🏰 요새 공격!</h2><p><b>${REGIONS[p.region].name}</b> 요새에 들어가요.${REGIONS[p.region].capital !== undefined ? ' <b>적 수도</b>라서 어려워요!' : ''}</p>
        <p class="hint">병사 한 명으로 ${Math.round(actionLimit(this.sync.duel.actionConfig()) / TPS)}초 안에 깃발까지 달려요. 상대는 지켜봐요.</p>
        <div class="popbtns"><button class="btn primary" id="goFort">공격 시작!</button></div>`);
      this.ctx.onBtn(pop, 'goFort', () => { this.ctx.closePop(); this.openAction(true); });
    }
  }

  /** 다른 결정용 팝업이 떠 있으면 닫는다 */
  private dropPop(key: string, force = false): void {
    if (this.popKey && (this.popKey !== key || force)) {
      this.popKey = '';
      if (this.ctx.popOpen()) this.ctx.closePop();
    }
  }

  private feed(): void {
    const log = this.sync.duel.s.log;
    if (this.logIdx > log.length) this.logIdx = 0;
    const feed = $('mFeed');
    for (; this.logIdx < log.length; this.logIdx++) {
      const e = log[this.logIdx];
      if (e.k === 'capture' && e.side === this.me) this.ctx.sfx('goal', { volume: 0.6 });
      if (e.k === 'capture') this.map.flashRegion(e.region, e.side);
      const line = feedLine(e);
      if (!line) continue;
      const div = document.createElement('div');
      div.className = `s${line[1]}`;
      div.textContent = line[0];
      feed.append(div);
      while (feed.children.length > 4) feed.firstElementChild!.remove();
      setTimeout(() => div.remove(), 6000);
    }
  }

  private hud(): void {
    const s = this.sync.duel.s;
    $('mTurn').textContent = turnText(s.turn);
    $('mBlue').textContent = `청군 💰${s.money[0]} · 🚩${regionCount(s, 0)}`;
    $('mRed').textContent = `홍군 💰${s.money[1]} · 🚩${regionCount(s, 1)}`;
    const p = s.pending;
    const myOrders = p.k === 'orders' && p.side === this.me;
    const end = $<HTMLButtonElement>('endBtn');
    end.disabled = !myOrders || this.over;
    const left = s.armies.filter(a => a.side === this.me && !a.moved).length;
    end.classList.toggle('glow', myOrders && left === 0);
    renderMapInfo(s, this.me, myOrders && !this.over);
    if (!this.map.sel) $('mHint').textContent = this.over ? '' : myOrders ? (left ? '내 부대를 눌러 고르세요' : '모두 움직였어요 — 턴 끝 ▶') : p.k === 'orders' ? `${this.names[this.opp]}님 차례` : '';
    // 남은 시간 · 상대 자리 비움
    const ms = this.sync.timeLeft();
    const away = this.sync.awaySince !== null ? Math.max(0, DUEL_TIME.away - (Date.now() - this.sync.awaySince)) : null;
    const clock = $('mClock');
    const t = away !== null ? `📴 상대 ${Math.ceil(away / 1000)}초` : ms !== null ? `⏱ ${Math.ceil(ms / 1000)}` : '';
    if (t !== this.lastTick) {
      this.lastTick = t;
      clock.textContent = t;
      clock.classList.toggle('hidden', !t || this.over);
      clock.classList.toggle('warn', away !== null || (ms !== null && ms <= 10_000 && myOrders));
      if (ms !== null && myOrders && ms <= 5000 && ms > 0) this.ctx.sfx('tick');
    }
  }

  private panel(a: Army | null): void {
    const p = $('mPanel');
    if (!a) { p.classList.add('hidden'); this.hud(); return; }
    p.classList.remove('hidden');
    p.classList.toggle('s1', a.side === 1);
    $<HTMLImageElement>('mPanelImg').src = faceUrl(this.generals[a.side]);
    $('mPanelName').textContent = `${REGIONS[a.region].name} 부대${a.moved ? ' 💤' : ''}`;
    $('mPanelForce').textContent = forceText(a) + cutText(this.sync.duel.s, a);
    const others = this.sync.duel.s.armies.filter(x => x.side === a.side && x.region === a.region && x.id !== a.id);
    $('mMerge').classList.toggle('hidden', !others.length);
    $('mSplit').classList.toggle('hidden', total(a) < 2 || a.side !== this.me);
    $('mMerge').classList.toggle('hidden', !others.length || a.side !== this.me);
    $('mHint').textContent = '';
  }

  private merge(): void {
    const s = this.sync.duel.s;
    if (this.map.sel == null) return;
    const a = s.armies.find(x => x.id === this.map.sel);
    const b = a && s.armies.find(x => x.side === a.side && x.region === a.region && x.id !== a.id);
    if (a && b) { this.ctx.sfx('coin'); this.act(['g', a.id, b.id]); }
  }

  private split(): void {
    const id = this.map.sel;
    const a = id == null ? null : this.sync.duel.s.armies.find(x => x.id === id);
    if (!a) return;
    const f = { inf: Math.floor(a.inf / 2), cav: Math.floor(a.cav / 2), art: Math.floor(a.art / 2) };
    if (total(f) === 0) f.inf = Math.min(1, a.inf) || 0;
    const pop = this.ctx.openPop(`<h2>부대 나누기</h2><p class="hint">떼어 낼 병력을 정하세요 (새 부대는 같은 지역에)</p><div class="split" id="spl"></div>
      <div class="popbtns"><button class="btn" id="spNo">그만두기</button><button class="btn primary" id="spOk">나누기</button></div>`, 'dismiss');
    this.popKey = '';
    const rows: [keyof typeof f, string][] = [['inf', '🔫 보병'], ['cav', '🐎 기병'], ['art', '💣 포병']];
    const draw = () => {
      pop.querySelector('#spl')!.innerHTML = rows
        .map(([k, n]) => `<div class="srow"><span>${n}</span><button type="button" data-k="${k}" data-d="-1">−</button><b>${f[k]} / ${a[k]}</b><button type="button" data-k="${k}" data-d="1">+</button></div>`)
        .join('');
      pop.querySelectorAll<HTMLButtonElement>('#spl button').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.k as keyof typeof f;
        f[k] = Math.max(0, Math.min(a[k], f[k] + Number(b.dataset.d)));
        this.ctx.sfx('tick');
        draw();
      }));
      (pop.querySelector('#spOk') as HTMLButtonElement).disabled = !(total(f) > 0 && total(f) < total(a));
    };
    draw();
    this.ctx.onBtn(pop, 'spNo', this.ctx.closePop);
    this.ctx.onBtn(pop, 'spOk', () => {
      if (this.sync.duel.s.armies.filter(x => x.side === a.side).length >= MAP.maxArmies) { this.ctx.toast(`부대는 ${MAP.maxArmies}개까지예요`); return; }
      this.ctx.closePop();
      this.act(['s', a.id, f.inf, f.cav, f.art]);
    });
  }

  private menu(): void {
    const pop = this.ctx.openPop(`<h2>메뉴</h2>
      <div class="popbtns" style="flex-direction:column">
        <button class="btn primary" id="mmBack">계속하기</button>
        <button class="btn" id="mmSay">💬 한마디</button>
        <button class="btn" id="mmSound">⚙️ 소리 설정</button>
        <button class="btn" id="mmHelp">📖 하는 법</button>
        <button class="btn" id="mmResign">🏳️ 항복</button>
      </div>`, 'dismiss');
    this.popKey = '';
    this.ctx.onBtn(pop, 'mmBack', this.ctx.closePop);
    this.ctx.onBtn(pop, 'mmSay', () => this.sayPop());
    this.ctx.onBtn(pop, 'mmSound', () => { this.ctx.closePop(); this.ctx.openSound(); });
    this.ctx.onBtn(pop, 'mmHelp', this.ctx.openHelp);
    this.ctx.onBtn(pop, 'mmResign', () => {
      const p2 = this.ctx.openPop(`<h2>항복할까요?</h2><p>이 판은 진 것으로 기록돼요 (해피코인 1개는 받아요).</p>
        <div class="popbtns"><button class="btn" id="rsNo">아니요</button><button class="btn primary" id="rsYes">항복</button></div>`, 'dismiss');
      this.ctx.onBtn(p2, 'rsNo', this.ctx.closePop);
      this.ctx.onBtn(p2, 'rsYes', () => { this.ctx.closePop(); this.resign(); });
    });
  }

  /** 항복: 방장이 아니어도 방장에게 보낸다 (못 닿으면 방장이 2분 뒤 끊김으로 처리) */
  resign(): void {
    if (this.over) return;
    this.sync.request(['q', this.me]);
  }

  private sayPop(): void {
    const pop = this.ctx.openPop(`<h2>💬 한마디</h2><div class="emos big">${SAYS.map((t, i) => `<button type="button" data-i="${i}">${t}</button>`).join('')}</div>
      <div class="popbtns"><button class="btn" id="syClose">닫기</button></div>`, 'dismiss');
    this.popKey = '';
    pop.querySelectorAll<HTMLButtonElement>('.emos button').forEach(b => b.addEventListener('click', () => { this.ctx.closePop(); this.hooks.say(Number(b.dataset.i)); this.render(); }));
    this.ctx.onBtn(pop, 'syClose', () => { this.ctx.closePop(); this.render(); });
  }

  // ---------------------------------------------------------------- 전투

  private openBattle(): void {
    const live = this.sync.live;
    const g = this.sync.duel;
    if (!live || g.s.pending.k !== 'battle' || this.view) return;
    const cfg = g.battleConfig();
    const key = this.sync.k;
    const stream = new TickStream();
    const v = {
      k: 'battle' as const, key, stream, lastIn: -1, lastAuto: true, lastInAt: 0, lastBneed: 0, ended: false,
      // 상대 자리는 상대의 첫 'in' 이 올 때까지 자동 AI (상대 화면은 직접 조종으로 열려 곧 'in' auto:false 를 보낸다)
      seat: new RemoteSeat(this.opp, cfg.seed),
      play: null as unknown as BattlePlay,
    };
    this.ctx.show('battle');
    this.map.setActive(false); // 전투를 보는 동안 지도는 그리지 않는다 (closeView 가 다시 켠다)
    document.documentElement.style.setProperty('--me-color', this.me === 0 ? 'var(--team-a)' : 'var(--team-b)');
    document.documentElement.style.setProperty('--foe-color', this.me === 0 ? 'var(--team-b)' : 'var(--team-a)');
    v.play = new BattlePlay(cfg, null, this.me, this.generals[this.me], {
      sfx: this.ctx.sfx, vibe: this.ctx.vibe,
      askRetreat: () => new Promise<boolean>(res => {
        const pop = this.ctx.openPop(`<h2>🏳️ 후퇴할까요?</h2><p>이 전투는 지고, 남은 병력은 살아서 물러나요. (전투는 계속 흘러가요)</p>
          <div class="popbtns"><button class="btn" id="rtNo">계속 싸우기</button><button class="btn primary" id="rtYes">후퇴</button></div>`);
        this.ctx.onBtn(pop, 'rtNo', () => { this.ctx.closePop(); res(false); });
        this.ctx.onBtn(pop, 'rtYes', () => { this.ctx.closePop(); res(true); });
      }),
      onPause: () => this.ctx.openSound(),
      onEnd: () => {
        // 방장: 두 팀 기록으로 전투 결과를 넣는다 (손님은 방장의 결정을 기다린다)
        if (this.view !== v) return;
        v.ended = true;
        if (this.sync.host && this.sync.k === key) this.sync.request(['b', 1, v.play.log.toString(), v.play.log1.toString()]);
        if (this.sync.k > key) this.closeView();
        else this.ctx.mapBanner('결과를 맞추는 중…', 1500);
      },
    }, {
      myTeam: this.me,
      generals: this.generals,
      role: () => (this.sync.host ? 'host' : 'guest'),
      // 상대가 자동이거나 자리를 비웠으면 상대 자리 자동 AI (후퇴만은 상대가 누른 그대로). 자리를 비우면 받은 입력을 버린다
      other: b => { v.seat.present(this.room.opponentHere(this.oppId)); return v.seat.bits(b); },
      onStep: (b0, b1) => stream.push(packTick(b0, b1)),
      pull: () => stream.next(),
      backlog: () => stream.backlog,
      sendIn: (bits, auto) => {
        const now = Date.now();
        if (bits === v.lastIn && auto === v.lastAuto && now - v.lastInAt < IN_EVERY_MS) return;
        v.lastIn = bits;
        v.lastAuto = auto;
        v.lastInAt = now;
        this.room.send({ t: 'in', g: this.sync.gameId, k: key, side: this.me, b: bits, auto });
      },
    });
    this.view = v;
    const p = g.s.pending;
    $('bTerrain').textContent = `${p.k === 'battle' ? `${REGIONS[p.region].name} · ` : ''}${TERRAIN_NAME[cfg.terrain]} 전투 · vs ${this.names[this.opp]}`;
  }

  // ---------------------------------------------------------------- 요새 · 열차

  private openAction(attacker: boolean): void {
    const g = this.sync.duel;
    const p = g.s.pending;
    if ((p.k !== 'fort' && p.k !== 'train') || this.view) return;
    const key = this.sync.k;
    const cfg = g.actionConfig();
    const stream = new TickStream();
    const side = p.side;
    this.ctx.show('action');
    this.map.setActive(false);
    const v = { k: 'action' as const, key, stream, attacker, lastNeed: 0, ended: false, play: null as unknown as ActionPlay };
    v.play = new ActionPlay(cfg, side, this.generals[side], {
      sfx: this.ctx.sfx, vibe: this.ctx.vibe,
      onPause: () => {
        if (!attacker) { this.ctx.openSound(); return; }
        const pop = this.ctx.openPop(`<h2>⚙️</h2><div class="popbtns" style="flex-direction:column"><button class="btn primary" id="psGo">계속하기</button><button class="btn" id="psSnd">⚙️ 소리 설정</button><button class="btn" id="psQuit">포기하기 (실패)</button></div>`);
        this.ctx.onBtn(pop, 'psGo', this.ctx.closePop);
        this.ctx.onBtn(pop, 'psSnd', () => { this.ctx.closePop(); this.ctx.openSound(); });
        this.ctx.onBtn(pop, 'psQuit', () => { this.ctx.closePop(); v.play.giveUp(); });
      },
      onEnd: (_win, log) => {
        if (this.view !== v) return;
        v.ended = true;
        if (attacker) {
          this.flush(true);
          if (this.sync.k === key) this.sync.request([cfg.kind === 'fort' ? 'f' : 't', log]);
        }
        if (this.sync.k > key) this.closeView();
      },
    }, attacker ? { watch: false, onStep: bits => stream.push(bits) } : { watch: true, pull: () => stream.next(), backlog: () => stream.backlog });
    this.view = v;
    if (!attacker) $('aTitle').textContent = `${$('aTitle').textContent} · ${this.names[this.opp]}`;
  }

  // ---------------------------------------------------------------- 끝

  private async finish(): Promise<void> {
    if (this.over) return;
    this.over = true;
    clearInterval(this.timer);
    this.map.locked = true;
    this.hud();
    const g = this.sync.duel;
    const r = g.result()!;
    this.hooks.ended(this.sync.gameId, g.acts);
    const won = r.winner === this.me;
    const draw = r.winner === -1;
    // 방장: 손님이 마지막 결정을 놓쳤을 수 있다 — 전체 기록을 몇 번 더 보낸다 (손님도 몇 초마다 묻는다)
    if (this.sync.host) for (const ms of [600, 2000, 5000]) setTimeout(() => { try { this.sync.resendAll(); } catch { /* 방을 나감 */ } }, ms);
    this.ctx.sfx(won ? 'win' : 'lose');
    this.ctx.playEndBgm(won);
    this.ctx.closePop();
    const head = `<div class="result"><div class="big${won ? '' : ' lose'}">${won ? '승리!' : draw ? '무승부' : '패배…'}</div>`;
    const resignBy = r.why === 'resign' ? ([...g.acts].reverse().find(a => a[0] === 'q') as ['q', Side] | undefined)?.[1] : undefined;
    const why = r.why === 'capital' ? (won ? '적 수도를 차지했어요!' : '수도를 빼앗겼어요') : r.why === 'wipe' ? (won ? '적 부대를 모두 물리쳤어요!' : '내 부대가 모두 사라졌어요')
      : r.why === 'resign' ? (resignBy === this.me ? '항복했어요' : `${this.names[this.opp]}님이 항복했어요 (또는 2분 넘게 돌아오지 않았어요)`)
        : `${MAP.turns}턴이 끝나 지역 수로 정했어요 (청 ${r.regions[0]} : 홍 ${r.regions[1]})`;
    this.ctx.openPop(`${head}<p>${esc(why)}</p><p>기록을 보내는 중…</p></div>`);
    const players: [string, string] = ['', ''];
    for (const p of this.start.players) players[p.side] = p.id;
    let res = null;
    try {
      res = await this.ctx.api.pvpFinish({ room: this.sync.gameId, seed: this.start.seed, players, log: g.acts }, this.ctx.me.id);
    } catch { res = null; }
    await this.ctx.refreshInfo().catch(() => undefined);
    const info = this.ctx.info();
    const extra = !res ? '<p class="hint">기록을 보내지 못했어요 (상대 기기가 보냈으면 기록돼요)</p>'
      : res.error ? `<p class="hint">${esc(rejectText(res.error))}</p>`
        : res.disputed ? '<p class="hint">두 기기의 결과가 달라 이 판은 기록하지 않았어요</p>'
          : `${draw ? '<p class="hint">무승부는 승수에 들어가지 않아요</p>' : res.pending ? '<p class="hint">상대 기록을 기다려요 — 상대가 보내지 않으면 판을 시작하고 열두 시간쯤 지나 시아대전을 다시 열 때 기록돼요</p>' : res.gotCoin ? '<span class="coin">🪙 해피코인 +1</span>' : ''}<p class="hint">1:1 대전 ${info.pvpWins}승 / ${info.pvpGames}판</p>${this.ctx.missionCard(res.missions)}`;
    const pop = this.ctx.openPop(`${head}<p>${esc(why)}</p><p class="hint">${SIDE_NAME[this.me]} · ${r.turns}턴 · 전투 ${r.played + r.auto}</p>${extra}</div>
      <div class="popbtns"><button class="btn" id="rsHome">나가기</button><button class="btn primary" id="rsAgain">방으로 (한 판 더)</button></div>`);
    this.ctx.onBtn(pop, 'rsHome', () => { this.ctx.closePop(); this.hooks.leave(); });
    this.ctx.onBtn(pop, 'rsAgain', () => { this.ctx.closePop(); this.hooks.back(); });
  }
}


