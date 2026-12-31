/**
 * 둘이 하기 화면 — 시아보글 games/bubble/src/duo/ui.ts 를 옮겼다:
 * 방 목록 → 방 만들기(이름 · 비밀번호) / 들어가기 / 링크(?room=) → 대기실(직업 · 준비 · 대화 · 둘이 이어하기) → 시작 맞추기.
 * 판이 시작되면 main.ts 의 beginGame 으로 넘기고, 판이 끝나면 main 이 back() / ended() / leave() 로 돌려준다.
 *
 * 시작 맞추기:
 *   새 판: 둘 다 준비 → 대기실 방장 기기가 dungeon_start(직업, 'duo') → 'go' { r, seed, chars, ids, names } 를 1초마다 다시 보낸다
 *     → 손님 기기가 dungeon_join(r, 내 직업) → 'joined' (실패면 'joinFail' + 까닭 — 같은 직업이면 'same class') → 방장이 판을 연다.
 *   둘이 이어하기(res): 같은 두 사람이 같은 저장 판을 골랐을 때. 기록을 보낼 수 있는 사람이 처음 판을 연 사람뿐이라 그 사람이 시작한다
 *     (대기실 방장이 아니어도 — starterId). dungeon_load(r) → 'go' { res: 1 } → 손님 dungeon_join(r, 저장 때 직업) 이 저장 지점 상태를 돌려준다.
 *   12초 안에 답이 없으면 'abort'.
 * 닉네임 · 방 이름은 다른 사람이 쓴 글이라 data-nobrand (shared/brand.js 가 바꾸지 않게).
 */
import { CLASSES, type ClassId, type GameState } from '../rules.ts';
import { HERO_IDS, HERO_INFO, faceUrl, type HeroId } from '../assets.ts';
import { ApiError, reasonText, type SavedDuo, type StartInfo } from '../net/api.ts';
import type { NetMsg } from '../net/channel.ts';
import { closePop, esc, popup, toast } from '../ui/dom.ts';
import { EMOTE_RECV_GAP_MS, EMOTES, EmoteGate, emoteChips, emoteText, readEmote } from './emote.ts';
import {
  DuoLobby, DuoRoom, canStart, cleanCode, cleanTitle, leaderOf, newCode, pwHash, seated, validCode, type ChannelFactory, type Mate,
} from './room.ts';

const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';

export interface DuoStart {
  role: 'host' | 'guest';
  room: DuoRoom;
  run: string;
  seed: number;
  seq: number;
  classes: [ClassId, ClassId];
  ids: [string, string];
  names: [string, string];
  me: 0 | 1;
  /** 이어하기: 저장 지점 상태 (새 판이면 null — 시드로 만든다) */
  state: GameState | null;
  resume: boolean;
}

/** 둘이 하기가 쓰는 서버 일 (DungeonApi 의 일부 · 테스트 모드는 가짜) */
export interface DuoApi {
  start(cls: ClassId, mode: 'duo'): Promise<StartInfo>;
  load(run: string): Promise<StartInfo>;
  join(run: string, cls: ClassId): Promise<StartInfo>;
}

export interface DuoCtx {
  me: { id: string; name: string };
  api: DuoApi;
  channel: ChannelFactory;
  /** 내 규칙 버전 (DUNGEON_RULES) */
  rules: number;
  /** 저장된 둘이 판 (dungeon_state().savedDuo — 테스트 모드는 []) */
  savedDuo(): SavedDuo[];
  /** savedDuo 를 서버에서 다시 읽는다 (친구가 고른 이어하기 판이 내 목록에 없을 때) */
  refreshSaved?(): Promise<void>;
  pick(): ClassId;
  setPick(id: ClassId): void;
  setMenu(html: string, cls: string): HTMLElement;
  topbar(back: 'world' | 'title', title?: string): string;
  sfx(name: string): void;
  showTitle(): void;
  showHow(cls: ClassId): void;
  beginGame(g: DuoStart): void;
  enterLandscape(): void;
}

const GO_RESEND_MS = 1000;
const GO_TIMEOUT_MS = 12_000;
const sendGate = new EmoteGate();
const isClass = (v: unknown): v is ClassId => typeof v === 'string' && (HERO_IDS as readonly string[]).includes(v);

/** 친구 기기가 판에 들어오지 못한 까닭 (손님 'joinFail' why · 서버 거절) → 방장에게 보일 글 */
export function joinFailText(why: string): string {
  switch (why) {
    case 'timeout': return '친구 기기가 답하지 않아요';
    case 'not ready': return '친구가 준비를 풀었어요';
    case 'class changed': return '친구가 직업을 바꿨어요 · 다시 [준비]를 눌러 주세요';
    case 'resume mismatch': return '이어할 판이 서로 달라요 · 다시 골라 주세요';
    default: return `친구가 판에 들어오지 못했어요 · ${reasonText(new ApiError(why))}`;
  }
}

export function createDuoUi(ctx: DuoCtx) {
  let lobby: DuoLobby | null = null;
  let room: DuoRoom | null = null;
  /** 비밀번호 평문 (이 기기만) */
  let roomPw = '';
  let offRoom: (() => void)[] = [];
  let screen: 'list' | 'room' | 'play' | 'none' = 'none';
  let starting: string | null = null;
  let guestRun: string | null = null;
  const recvGate = new EmoteGate(EMOTE_RECV_GAP_MS);
  /** 이미 서버에 다시 물어본 친구의 이어하기 판 (같은 판으로 계속 묻지 않게) */
  const askedRes = new Set<string>();
  /** 방장이 'abort' 한 판 (손님이 dungeon_join 을 기다리는 사이에 올 수 있다 — 답이 와도 그 판은 열지 않는다) */
  const aborted = new Set<string>();
  /** 방 목록 변화 구독 (open 마다 새로 — 겹쳐 쌓이지 않게) */
  let offList: (() => void) | null = null;

  const lobbyOf = () => (lobby ??= new DuoLobby(ctx.channel, ctx.me));

  document.addEventListener('visibilitychange', () => { room?.set({ away: document.hidden }); syncLobby(); });

  function syncLobby() {
    if (!lobby) return;
    if (!room) { lobby.setRoom(null); return; }
    const host = seated(room.mates)[0];
    lobby.setRoom({ code: room.code, title: room.meta.title, at: room.meta.at < 9e15 ? room.meta.at : Date.now(), char: room.meta.char, busy: room.meta.busy, lock: room.meta.lock || !!host?.lock });
  }

  /** 지금 친구와 함께 저장한 둘이 판 (가장 최근 것) */
  function savedWith(partnerId: string | undefined): SavedDuo | null {
    if (!partnerId) return null;
    return ctx.savedDuo().filter((s) => s.partner === partnerId).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0] ?? null;
  }

  /** 판을 여는 사람: 이어하기면 처음 판을 연 사람(서버 방장), 새 판이면 대기실 방장 */
  function starterId(r: DuoRoom): string | undefined {
    if (r.meta.res) {
      const sv = savedWith(r.partner?.id);
      if (!sv || sv.run !== r.meta.res) return undefined;
      return sv.host ? ctx.me.id : r.partner?.id;
    }
    return leaderOf(r.mates);
  }

  // ---------------- 방 목록 ----------------

  async function open() {
    screen = 'list';
    const lb = lobbyOf();
    renderList();
    offList?.();
    offList = lb.onChange(() => { if (screen === 'list' && lobby === lb) renderList(); });
    await lb.join();
  }

  function renderList() {
    const lb = lobbyOf();
    const rooms = lb.rooms;
    const list = lb.status === 'connecting' ? '<div class="empty">방 목록을 불러오는 중…</div>'
      : lb.status === 'error' ? '<div class="empty">연결하지 못했어요<br><button class="btn sm" id="relist" type="button">다시 시도</button></div>'
        : rooms.length ? rooms.map((r) => `
          <button class="room-row ${r.open ? '' : 'closed'}" type="button" data-code="${esc(r.code)}" data-lock="${r.lock ? 1 : 0}" ${r.open ? '' : 'disabled'}>
            <img src="${faceUrl(isClass(r.hostChar) ? r.hostChar : 'knight')}" alt="">
            <span class="rt" data-nobrand>${esc(r.title)}<small>${esc(r.host)}</small></span>
            ${r.lock ? `<span class="rl">${LOCK}</span>` : ''}
            <span class="rc">${r.busy ? '게임 중' : `${r.count} / 2`}</span>
          </button>`).join('')
          : '<div class="empty">아직 방이 없어요.<br>방을 만들고 친구를 불러 보세요!</div>';
    const m = ctx.setMenu(`
      ${ctx.topbar('title', '둘이 하기')}
      <div class="duo-list">
        <div class="panel rooms">${list}</div>
        <div class="side">
          <button class="btn primary big" id="mkroom" type="button">방 만들기 ＋</button>
          <div class="note">둘이 한 화면에서 함께 요괴를 물리쳐요.<br>직업은 서로 달라야 해요. 방을 만들고 [🔗 초대 링크]로 친구를 불러 보세요.</div>
          <div class="pill people">지금 ${lb.count}명</div>
        </div>
      </div>`, 'duo');
    m.querySelector('[data-back]')!.addEventListener('click', () => { ctx.sfx('click'); void closeAll(); ctx.showTitle(); });
    m.querySelector('#mkroom')!.addEventListener('click', () => { ctx.sfx('click'); makeRoomDialog(); });
    m.querySelector('#relist')?.addEventListener('click', () => { void lobbyOf().join(); });
    m.querySelectorAll<HTMLElement>('.room-row').forEach((b) => b.addEventListener('click', () => {
      ctx.sfx('click');
      const code = b.dataset.code!;
      if (b.dataset.lock === '1') askPw(code, false);
      else void joinRoom(code, '');
    }));
  }

  function makeRoomDialog() {
    popup(`
      <h3>방 만들기</h3>
      <div class="form">
        <label>방 이름<input id="rname" maxlength="16" placeholder="${esc(ctx.me.name)}의 방" autocomplete="off"></label>
        <label>비밀번호 <small>(없어도 돼요)</small><input id="rpw" maxlength="8" inputmode="numeric" autocomplete="off" placeholder="숫자 · 글자 8자까지"></label>
      </div>
      <div class="btns"><button class="btn" id="no" type="button">취소</button><button class="btn primary" id="yes" type="button">만들기</button></div>`, (el) => {
      el.querySelector('#no')!.addEventListener('click', closePop);
      el.querySelector('#yes')!.addEventListener('click', () => {
        const title = cleanTitle((el.querySelector('#rname') as HTMLInputElement).value);
        const pw = (el.querySelector('#rpw') as HTMLInputElement).value.trim().slice(0, 8);
        closePop();
        void createRoom(title, pw);
      });
    });
  }

  function askPw(code: string, wrong: boolean) {
    popup(`
      <h3>${wrong ? '비밀번호가 틀렸어요' : '비밀번호 방이에요'}</h3>
      <div class="form"><label>비밀번호<input id="pw" maxlength="8" autocomplete="off" inputmode="numeric"></label></div>
      <div class="btns"><button class="btn" id="no" type="button">취소</button><button class="btn primary" id="yes" type="button">들어가기</button></div>`, (el) => {
      const inp = el.querySelector('#pw') as HTMLInputElement;
      inp.focus();
      el.querySelector('#no')!.addEventListener('click', () => { closePop(); if (room?.code === code) void leaveRoom().then(open); });
      el.querySelector('#yes')!.addEventListener('click', () => {
        const pw = inp.value.trim().slice(0, 8);
        closePop();
        if (room?.code === code) void retryPw(code, pw);
        else void joinRoom(code, pw);
      });
    });
  }

  // ---------------- 방 들어가기 ----------------

  function myInit(creator: boolean, pwH: string, title: string) {
    return { title, char: ctx.pick(), rules: ctx.rules, creator, pwHash: pwH };
  }

  async function createRoom(title: string, pw: string) {
    const code = newCode();
    roomPw = pw;
    await enter(new DuoRoom(ctx.channel, code, ctx.me, myInit(true, await pwHash(code, pw), title)));
  }

  async function joinRoom(code: string, pw: string) {
    roomPw = pw;
    await enter(new DuoRoom(ctx.channel, code, ctx.me, myInit(false, await pwHash(code, pw), '')));
  }

  /** 링크(?room=)로 왔을 때 */
  async function openCode(raw: string) {
    const code = cleanCode(raw);
    if (!validCode(code)) { toast('초대 링크가 이상해요'); await open(); return; }
    void lobbyOf().join();
    await joinRoom(code, '');
  }

  async function enter(r: DuoRoom) {
    await leaveRoom();
    room = r;
    screen = 'room';
    message('방에 들어가는 중…');
    try {
      await r.join();
    } catch {
      if (room === r) { room = null; await r.leave(); }
      toast('방에 들어가지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
      await open();
      return;
    }
    if (room !== r) return;
    void lobbyOf().join().then(syncLobby);
    await waitIn(r);
  }

  async function waitIn(r: DuoRoom) {
    const res = await r.waitWelcome();
    if (room !== r) return;
    if (res === 'ok') { bindRoom(r); renderRoom(); return; }
    if (res === 'pw') {
      message('비밀번호를 확인하는 중…');
      askPw(r.code, !!r.meta.pw);
      return;
    }
    await leaveRoom();
    toast(res === 'full' ? '방이 가득 찼어요' : res === 'empty' ? '방을 찾지 못했어요 · 이미 닫힌 방이에요' : '방장이 답하지 않아요 · 잠시 뒤 다시 해 보세요', 3000);
    await open();
  }

  async function retryPw(code: string, pw: string) {
    const r = room;
    if (!r || r.code !== code) return;
    const h = await pwHash(code, pw);
    if (h === r.meta.pw) { askPw(code, true); return; }
    roomPw = pw;
    await r.retryPw(code, pw);
    await waitIn(r);
  }

  function message(text: string) {
    ctx.setMenu(`${ctx.topbar('title', '둘이 하기')}<div class="connecting">${text}</div>`, 'duo')
      .querySelector('[data-back]')!.addEventListener('click', () => { void leaveRoom().then(open); });
  }

  // ---------------- 대기실 ----------------

  function bindRoom(r: DuoRoom) {
    offRoom.forEach((f) => f());
    offRoom = [
      r.onChange(() => { syncLobby(); fixMe(); askSaved(r); if (screen === 'room') { renderRoom(); maybeStart(); } }),
      r.onMsg((m) => onRoomMsg(r, m)),
    ];
    r.set({ away: document.hidden, busy: false });
    // 늦게 들어온 사람: 친구와 같은 직업이면 다른 직업으로
    const p = r.partner;
    if (p && r.seat === 1 && p.char === r.meta.char) {
      const other = HERO_IDS.find((id) => id !== p.char);
      if (other) { ctx.setPick(other); r.set({ char: other }); }
    }
    fixMe();
    syncLobby();
  }

  /** 친구가 고른 이어하기 판이 내 savedDuo 에 없다 (내가 그 판을 시작하면서 목록에서 뺐다가 판에서 나온 경우 등): 서버에서 다시 읽는다 */
  function askSaved(r: DuoRoom) {
    const res = r.partner?.res;
    if (!res || !ctx.refreshSaved || askedRes.has(res) || ctx.savedDuo().some((v) => v.run === res)) return;
    askedRes.add(res);
    void ctx.refreshSaved().then(() => { if (room === r && screen === 'room') { renderRoom(); maybeStart(); } });
  }

  /** 내 고른 것 정리: 친구와 같은 직업이면 준비 풀기 · 친구가 바뀌어 이어할 판이 없어지면 새로 시작 */
  function fixMe() {
    const r = room;
    if (!r) return;
    const p = r.partner;
    if (r.meta.res && savedWith(p?.id)?.run !== r.meta.res) r.set({ res: '', ready: false });
    if (p && p.char === r.meta.char && r.meta.ready && r.seat === 1 && !r.meta.res) r.set({ ready: false });
  }

  function seatCard(m: Mate | undefined, leaderId: string | undefined) {
    if (!m) {
      return `<div class="seat empty panel"><div class="wait">친구를 기다리는 중…</div><button class="btn sm" id="invite" type="button">🔗 초대 링크</button></div>`;
    }
    const mine = m.id === ctx.me.id;
    const cls = isClass(m.char) ? m.char : 'knight';
    return `<div class="seat panel ${m.ready ? 'ready' : ''}" data-seat="${esc(m.id)}">
      ${m.id === leaderId ? '<span class="crown" title="방장">👑</span>' : ''}
      <img src="${faceUrl(cls)}" alt="">
      <div class="nm" data-nobrand>${esc(m.name)}${mine ? ' <small>(나)</small>' : ''}</div>
      <div class="cn">${HERO_INFO[cls].name} ${HERO_INFO[cls].special}${m.res ? ' · 이어하기' : ''}</div>
      <div class="st">${!m.ok ? '들어오는 중…' : m.busy ? '게임 중' : m.ready ? '✔ 준비 끝' : m.away ? '자리 비움' : '고르는 중'}</div>
      <div class="say" data-say="${esc(m.id)}"></div>
    </div>`;
  }

  function renderRoom() {
    const r = room;
    if (!r) return;
    const mates = seated(r.mates);
    const leaderId = leaderOf(r.mates);
    const partner = r.partner;
    const myCls = r.meta.char;
    const sv = savedWith(partner?.id);
    const res = r.meta.res;
    const ch = (id: HeroId) => {
      const taken = partner?.char === id;
      return `<button class="ch sm ${taken ? 'taken' : ''} ${myCls === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${HERO_INFO[id].name}" ${r.meta.ready || res ? 'disabled' : ''}>
        <img src="${faceUrl(id)}" alt=""><span class="nm">${HERO_INFO[id].name}</span>${taken ? '<span class="tk">친구</span>' : ''}</button>`;
    };
    const same = !!partner && partner.char === myCls;
    const oldRules = !!partner && partner.rules !== r.meta.rules;
    const resWait = !!partner && res !== partner.res;
    const hint = !partner ? '친구가 들어오면 둘 다 [준비]를 눌러요'
      : oldRules ? (partner.rules > r.meta.rules ? '게임이 새로 바뀌었어요 — 새로 고침해 주세요' : '친구 게임이 예전 것이에요 — 친구에게 새로 고침을 부탁해요')
        : res && resWait ? '친구도 [이어하기]를 골라야 시작해요'
          : !res && partner.res ? '친구가 [이어하기]를 골랐어요'
            : same ? '친구와 다른 직업을 골라 주세요'
              : canStart(r.mates) ? '곧 시작해요!'
                : r.meta.ready ? '친구를 기다려요' : '직업을 고르고 [준비]를 눌러요';
    const resBox = sv ? `<div class="resume">
        <button class="btn sm ${res ? 'primary' : ''}" id="resOn" type="button">이어하기 — ${sv.at === 'shop' ? `${sv.chapter}장 깬 뒤 상점부터` : sv.at === 'route' ? `${sv.chapter}장 깬 뒤 갈림길부터` : `${sv.chapter}장부터`} <small>나 ${esc(CLASSES[sv.cls].name)} · 친구 ${esc(CLASSES[sv.partnerClass].name)}</small></button>
        <button class="btn sm ${res ? '' : 'primary'}" id="resOff" type="button">새로 시작</button></div>` : '';
    const m = ctx.setMenu(`
      ${ctx.topbar('title', '')}
      <div class="duo-room">
        <div class="seats">
          ${seatCard(mates[0], leaderId)}
          ${seatCard(mates[1], leaderId)}
        </div>
        <div class="panel roompick">
          <div class="rtitle" data-nobrand>${r.locked ? LOCK : ''}${esc(r.title)}</div>
          ${resBox}
          <div class="grid sm">${HERO_IDS.map(ch).join('')}</div>
          <div class="btnrow">
            <button class="btn sm" id="dHow" type="button">🎮 조작법</button>
            <button class="btn ${r.meta.ready ? '' : 'primary'} rgo" id="ready" type="button" ${!partner || (same && !res) || oldRules ? 'disabled' : ''}>${r.meta.ready ? '준비 풀기' : '준비 ✔'}</button>
          </div>
          ${oldRules && partner.rules > r.meta.rules ? '<button class="btn sm" id="reload" type="button">새로 고침</button>' : ''}
          <div class="hint">${hint}</div>
          ${partner ? `<div class="net ${r.direct === 'open' ? 'on' : ''}">${r.direct === 'open' ? '⚡ 친구와 바로 연결됨' : r.direct === 'connecting' ? '친구와 바로 잇는 중…' : '🌐 서버를 거쳐 연결 (조금 느릴 수 있어요)'}</div>` : ''}
          <div class="emo-row">${emoteChips()}</div>
        </div>
      </div>`, 'duo');
    m.querySelector('[data-back]')!.addEventListener('click', () => { ctx.sfx('click'); void leaveRoom().then(open); });
    m.querySelector('#invite')?.addEventListener('click', () => void invite());
    m.querySelector('#reload')?.addEventListener('click', () => location.reload());
    m.querySelector('#dHow')!.addEventListener('click', () => ctx.showHow(isClass(r.meta.char) ? r.meta.char : 'knight'));
    m.querySelector('#resOn')?.addEventListener('click', () => {
      if (!sv) return;
      ctx.sfx('click');
      ctx.setPick(sv.cls);
      r.set({ res: sv.run, char: sv.cls, ready: false });
    });
    m.querySelector('#resOff')?.addEventListener('click', () => { ctx.sfx('click'); r.set({ res: '', ready: false }); });
    m.querySelectorAll<HTMLElement>('.roompick .ch').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id as HeroId;
      ctx.sfx('click');
      if (partner?.char === id) { toast('친구가 고른 직업이에요'); return; }
      ctx.setPick(id);
      r.set({ char: id });
    }));
    m.querySelector('#ready')!.addEventListener('click', () => {
      // 시작은 이 터치 뒤에 올 수 있다: 안드로이드 전체 화면 + 가로 잠금은 지금
      ctx.enterLandscape();
      ctx.sfx('click');
      r.set({ ready: !r.meta.ready });
    });
    m.querySelector('.emo-row')!.addEventListener('click', (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-emo]');
      if (chip) sendEmote(Number(chip.dataset.emo));
    });
  }

  function sendEmote(i: number) {
    const r = room;
    const text = emoteText(i);
    if (!r || text === null || !sendGate.pass(performance.now())) return false;
    r.send({ t: 'emo', from: ctx.me.id, i });
    ctx.sfx('click');
    showSay(ctx.me.id, text);
    return true;
  }

  function showSay(id: string, text: string) {
    const el = document.querySelector<HTMLElement>(`[data-say="${CSS.escape(id)}"]`);
    if (!el) return;
    el.textContent = text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(Number(el.dataset.t || 0));
    el.dataset.t = String(window.setTimeout(() => el.classList.remove('on'), 2500));
  }

  async function invite() {
    const r = room;
    if (!r) return;
    const u = new URL(location.href);
    u.search = '';
    if (new URLSearchParams(location.search).get('local') === '1') u.searchParams.set('local', '1');
    u.searchParams.set('room', r.code);
    const link = u.href;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: '시아던전 같이 해요!', url: link });
      else { await navigator.clipboard.writeText(link); toast(roomPw ? '초대 링크를 복사했어요 · 비밀번호는 따로 알려 주세요' : '초대 링크를 복사했어요'); }
    } catch {
      popup(`<h3>초대 링크</h3><input class="linkbox" readonly value="${esc(link)}"><button class="btn primary" id="ok" type="button">닫기</button>`, (el) => {
        (el.querySelector('.linkbox') as HTMLInputElement).select();
        el.querySelector('#ok')!.addEventListener('click', closePop);
      });
    }
  }

  // ---------------- 시작 맞추기 ----------------

  let startTimer = 0;
  /** 이어하기: 두 사람 직업이 저장 때와 같은가 */
  function resumeOk(r: DuoRoom) {
    if (!r.meta.res) return true;
    const sv = savedWith(r.partner?.id);
    return !!sv && sv.run === r.meta.res && r.meta.char === sv.cls && r.partner?.char === sv.partnerClass;
  }
  function maybeStart() {
    const r = room;
    if (!r || screen !== 'room' || starting || !canStart(r.mates) || !resumeOk(r) || starterId(r) !== ctx.me.id || document.hidden) return;
    clearTimeout(startTimer);
    // 잠깐 기다렸다가 (마지막 준비가 모두에게 닿게) 다시 확인
    startTimer = window.setTimeout(() => {
      if (room === r && screen === 'room' && !starting && canStart(r.mates) && resumeOk(r) && starterId(r) === ctx.me.id) void hostStart(r);
    }, 600);
  }

  async function hostStart(r: DuoRoom) {
    const partner = r.partner;
    if (!partner || !isClass(r.meta.char) || !isClass(partner.char)) return;
    starting = 'pending';
    const resume = r.meta.res;
    r.set({ busy: true });
    message('판을 여는 중…');
    let st: StartInfo;
    try {
      st = resume ? await ctx.api.load(resume) : await ctx.api.start(r.meta.char, 'duo');
    } catch (e) {
      starting = null;
      r.set({ busy: false, ready: false, ...(resume ? { res: '' } : {}) });
      toast(e instanceof ApiError ? reasonText(e) : '판을 열지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
      if (room === r) renderRoom();
      return;
    }
    starting = st.run;
    const classes: [ClassId, ClassId] = st.classes.length === 2 ? [st.classes[0], st.classes[1]] : [r.meta.char, partner.char];
    const go = {
      t: 'go', r: st.run, from: ctx.me.id, seed: st.seed, chars: classes, ids: [ctx.me.id, partner.id], names: [ctx.me.name, partner.name], res: resume ? 1 : 0,
    };
    const result = await new Promise<{ ok: boolean; why?: string }>((resolve) => {
      const off = r.onMsg((m) => {
        if (m.r !== st.run || m.from !== partner.id) return;
        if (m.t === 'joined') fin({ ok: true });
        else if (m.t === 'joinFail') fin({ ok: false, why: typeof m.why === 'string' ? m.why : '' });
      });
      const timer = window.setInterval(() => r.send(go), GO_RESEND_MS);
      const to = window.setTimeout(() => fin({ ok: false, why: 'timeout' }), GO_TIMEOUT_MS);
      function fin(v: { ok: boolean; why?: string }) { off(); clearInterval(timer); clearTimeout(to); resolve(v); }
      r.send(go);
    });
    if (room !== r) { starting = null; return; }
    if (!result.ok) {
      starting = null;
      // 'abort' 는 전달 보장이 없다 — 몇 번 더 보낸다 (손님이 늦게 들어와 판 화면에서 혼자 기다리지 않게)
      const ab = { t: 'abort', r: st.run, from: ctx.me.id };
      r.send(ab);
      for (const ms of [700, 1600, 3000]) setTimeout(() => { if (room === r) r.send(ab); }, ms);
      r.set({ busy: false, ready: false });
      toast(joinFailText(result.why ?? ''), 3200);
      renderRoom();
      return;
    }
    screen = 'play';
    starting = null;
    ctx.beginGame({
      role: 'host', room: r, run: st.run, seed: st.seed, seq: st.seq, classes, ids: [ctx.me.id, partner.id], names: [ctx.me.name, partner.name], me: 0,
      state: st.state, resume: !!resume,
    });
  }

  function onRoomMsg(r: DuoRoom, m: NetMsg) {
    const partner = r.partner;
    if (m.t === 'abort') {
      if (partner && m.from === partner.id && typeof m.r === 'string') {
        if (aborted.size > 20) aborted.clear();
        aborted.add(m.r);
      }
      return;
    }
    if (m.t === 'emo') {
      const i = readEmote(m, partner?.id);
      if (i < 0 || !recvGate.pass(performance.now())) return;
      ctx.sfx('toggle');
      if (screen === 'room') showSay(partner!.id, EMOTES[i]);
      return;
    }
    if (m.t === 'go' && screen === 'room') void guestJoin(r, m);
    else if (m.t === 'go' && screen === 'play' && guestRun === m.r) r.send({ t: 'joined', r: m.r, from: ctx.me.id });
  }

  async function guestJoin(r: DuoRoom, m: NetMsg) {
    const ids = m.ids as unknown;
    if (!Array.isArray(ids) || ids[1] !== ctx.me.id || ids[0] !== m.from || m.from !== r.partner?.id || typeof m.r !== 'string') return;
    if (guestRun === m.r || starting || aborted.has(m.r)) return;
    const chars = m.chars as unknown;
    const names = m.names as unknown;
    if (!Array.isArray(chars) || chars.length !== 2 || !isClass(chars[0]) || !isClass(chars[1]) || typeof m.seed !== 'number') return;
    const resume = m.res === 1;
    // 들어갈 수 없는 'go' 는 까닭을 답한다 (방장이 12초를 기다리지 않고 알려 준다): 준비를 풀었음 · 직업이 바뀜 · 같은 직업 · 이어할 판이 다름
    const fail = !r.meta.ready ? 'not ready'
      : chars[0] === chars[1] ? 'same class'
        : chars[1] !== r.meta.char ? 'class changed'
          : resume !== !!r.meta.res || (resume && m.r !== r.meta.res) ? 'resume mismatch' : '';
    if (fail) { r.send({ t: 'joinFail', r: m.r, from: ctx.me.id, why: fail }); return; }
    guestRun = m.r;
    starting = m.r;
    r.set({ busy: true });
    message('판에 들어가는 중…');
    let st: StartInfo;
    try {
      st = await ctx.api.join(m.r, r.meta.char as ClassId);
    } catch (e) {
      starting = null;
      guestRun = null;
      r.send({ t: 'joinFail', r: m.r, from: ctx.me.id, why: e instanceof ApiError ? e.message : 'network' });
      r.set({ busy: false, ready: false });
      toast(e instanceof ApiError ? reasonText(e) : '판에 들어가지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
      if (room === r) renderRoom();
      return;
    }
    starting = null;
    if (room !== r) { guestRun = null; return; }
    // 서버 답을 기다리는 사이에 방장이 포기했다 ('abort' — 12초): 이 판은 열지 않고 대기실로
    if (aborted.has(m.r)) {
      guestRun = null;
      r.set({ busy: false, ready: false });
      toast('친구 기기가 판을 열지 못했어요 · 다시 [준비]를 눌러 주세요', 3000);
      if (screen === 'room') renderRoom();
      return;
    }
    r.send({ t: 'joined', r: m.r, from: ctx.me.id });
    screen = 'play';
    const nm = Array.isArray(names) ? names.map((n) => String(n ?? '').slice(0, 16)) : [];
    ctx.beginGame({
      role: 'guest', room: r, run: m.r, seed: m.seed, seq: 0, classes: [chars[0], chars[1]], ids: [String(ids[0]), ctx.me.id], names: [nm[0] || '친구', ctx.me.name], me: 1,
      state: resume ? st.state : null, resume,
    });
  }

  // ---------------- 판 뒤 ----------------

  /** 판이 끝났다 (결과 화면 → 대기실로 돌아올 수 있게) */
  function ended() {
    guestRun = null;
    room?.set({ busy: false, ready: false, res: '' });
    syncLobby();
  }

  /** 대기실로 (ready = 다시 하기) */
  function back(ready = false) {
    const r = room;
    guestRun = null;
    if (!r) { void open(); return; }
    screen = 'room';
    r.set({ busy: false, res: '', ready: ready && !!r.partner && r.partner.char !== r.meta.char });
    renderRoom();
    maybeStart();
  }

  async function leaveRoom() {
    const r = room;
    room = null;
    roomPw = '';
    guestRun = null;
    starting = null;
    offRoom.forEach((f) => f());
    offRoom = [];
    clearTimeout(startTimer);
    if (r) await r.leave();
    syncLobby();
  }

  async function closeAll() {
    screen = 'none';
    await leaveRoom();
    offList?.();
    offList = null;
    const lb = lobby;
    lobby = null;
    await lb?.leave();
  }

  return {
    open, openCode, back, ended, sendEmote,
    async leave() { await leaveRoom(); await open(); },
    closeAll,
    get room() { return room; },
    get inRoom() { return !!room; },
  };
}

export type DuoUi = ReturnType<typeof createDuoUi>;
