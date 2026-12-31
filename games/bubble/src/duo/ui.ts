/**
 * 둘이 하기 화면: 방 목록 → 방 만들기(이름 · 비밀번호) / 들어가기 / 링크(?room=) → 대기실(캐릭터 · 준비 · 대화, 언제나 1지역부터) → 시작 맞추기.
 * 판이 시작되면 main.ts 의 beginGame 으로 넘기고, 판이 끝나면 main 이 back() / again() / leave() 로 돌려준다.
 *
 * 시작 맞추기 (방장 = 대기실 방장):
 *   둘 다 준비 → 방장 기기가 bubble_start(.., 'duo') → 'go' { r, seed, region, chars, ids, names } 를 1초마다 다시 보낸다
 *   → 손님 기기가 bubble_join(r, 내 캐릭터) → 'joined' (실패면 'joinFail' + 까닭) → 방장이 판을 연다.
 *   12초 안에 답이 없으면 방장이 'abort'. 손님은 'go' 를 받자마자 판 화면으로 가서 방장의 입력 줄을 기다린다.
 * 닉네임 · 방 이름은 다른 사람이 쓴 글이라 data-nobrand (shared/brand.js 가 바꾸지 않게).
 */
import { CHAR_IDS, CHAR_INFO, REGIONS } from '../assets.ts';
import { REGION_CHAR } from '../rules.ts';
import { ApiError, reasonText, type BubbleApi, type BubbleInfo } from '../net/api.ts';
import type { NetMsg } from '../net/channel.ts';
import { LOCK, closePop, esc, face, full, known, popup, toast } from '../ui/dom.ts';
import { EMOTE_RECV_GAP_MS, EMOTES, EmoteGate, emoteChips, emoteText, readEmote } from './emote.ts';
import {
  DuoLobby, DuoRoom, canStart, cleanCode, cleanTitle, leaderOf, maxStart, newCode, pwHash, seated, validCode, type ChannelFactory, type Mate,
} from './room.ts';
import { diag } from '../net/diag.ts';

export interface DuoStart {
  role: 'host' | 'guest';
  room: DuoRoom;
  run: string;
  seed: number;
  region: number;
  chars: [string, string];
  ids: [string, string];
  names: [string, string];
  me: 0 | 1;
  jump: number | null;
}

export interface DuoCtx {
  me: { id: string; name: string };
  api: BubbleApi;
  channel: ChannelFactory;
  info(): BubbleInfo;
  isOpen(id: string): boolean;
  pick(): string;
  setPick(id: string): void;
  setMenu(html: string, cls: string): HTMLElement;
  topbar(back: 'world' | 'title', title?: string): string;
  sfx(name: string, o?: { rate?: number; volume?: number }): void;
  showTitle(): void;
  lockedInfo(id: string, done: () => void): void;
  beginGame(g: DuoStart): void;
  enterLandscape(): void;
  /** 테스트 모드 &round= (시작하자마자 그 라운드로) */
  jump: number | null;
  /** 시작 지역: 언제나 1 (테스트 모드 &region= 만 다르다 — 둘 다 연 지역까지) */
  startRegion: number;
}

const GO_RESEND_MS = 1000;
const GO_TIMEOUT_MS = 12_000;
const sendGate = new EmoteGate();
/** 상대가 보낸 캐릭터 id — 모르는 값이면 쥐 그림 (표시만) */
const charOf = (id: unknown) => known(id, CHAR_IDS, 'rat');

export function createDuoUi(ctx: DuoCtx) {
  let lobby: DuoLobby | null = null;
  let room: DuoRoom | null = null;
  /** 비밀번호 평문 (이 기기만) */
  let roomPw = '';
  let offRoom: (() => void)[] = [];
  let screen: 'list' | 'room' | 'play' | 'none' = 'none';
  let starting: string | null = null;
  let guestRun: string | null = null;
  /** bubble_join 을 기다리는 동안 방장이 보낸 'abort' 를 받은 판 (들어간 뒤 바로 대기실로) */
  let abortedRun: string | null = null;
  const recvGate = new EmoteGate(EMOTE_RECV_GAP_MS);

  const lobbyOf = () => (lobby ??= new DuoLobby(ctx.channel, ctx.me));

  document.addEventListener('visibilitychange', () => { room?.set({ away: document.hidden }); syncLobby(); });

  function syncLobby() {
    if (!lobby) return;
    if (!room) { lobby.setRoom(null); return; }
    const host = seated(room.mates)[0];
    lobby.setRoom({ code: room.code, title: room.meta.title, at: room.meta.at < 9e15 ? room.meta.at : Date.now(), char: room.meta.char, busy: room.meta.busy, lock: room.meta.lock || !!host?.lock });
  }

  // ---------------- 방 목록 ----------------

  async function open() {
    screen = 'list';
    const lb = lobbyOf();
    renderList();
    lb.onChange(() => { if (screen === 'list') renderList(); });
    await lb.join();
  }

  function renderList() {
    const lb = lobbyOf();
    const rooms = lb.rooms;
    const list = lb.status === 'connecting' ? '<div class="empty">방 목록을 불러오는 중…</div>'
      : lb.status === 'error' ? '<div class="empty">연결하지 못했어요<br><button class="btn sm" id="relist" type="button">다시 시도</button></div>'
        : rooms.length ? rooms.map((r) => `
          <button class="room-row ${r.open ? '' : 'closed'}" type="button" data-code="${esc(r.code)}" data-lock="${r.lock ? 1 : 0}" ${r.open ? '' : 'disabled'}>
            <img src="${face(charOf(r.hostChar))}" alt="">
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
          <div class="note">둘이 같은 판에서 함께 요괴를 잡아요.<br>목숨은 나눠 쓰지 않아요 — 한 사람이 다 잃으면 지켜보고, 둘 다 잃으면 끝!</div>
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
    const info = ctx.info();
    return { title, char: ctx.isOpen(ctx.pick()) ? ctx.pick() : 'rat', reg: info.unlockedRegion, creator, pwHash: pwH };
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
      r.onChange(() => { syncLobby(); fixMe(); if (screen === 'room') { renderRoom(); maybeStart(); } }),
      r.onMsg((m) => onRoomMsg(r, m)),
    ];
    r.set({ away: document.hidden, busy: false });
    // 늦게 들어온 사람: 친구와 같은 캐릭터면 열린 다른 캐릭터로
    const p = r.partner;
    if (p && r.seat === 1 && p.char === r.meta.char) {
      const other = CHAR_IDS.find((id) => id !== p.char && ctx.isOpen(id));
      if (other) { ctx.setPick(other); r.set({ char: other }); }
    }
    fixMe();
    syncLobby();
  }

  /** 내 캐릭터 정리 (상대와 같으면 준비 풀기) */
  function fixMe() {
    const r = room;
    if (!r) return;
    const p = r.partner;
    if (p && p.char === r.meta.char && r.meta.ready && r.seat === 1) r.set({ ready: false });
  }

  function seatCard(m: Mate | undefined, leaderId: string | undefined) {
    if (!m) {
      return `<div class="seat empty panel"><div class="wait">친구를 기다리는 중…</div><button class="btn sm" id="invite" type="button">🔗 초대 링크</button></div>`;
    }
    const mine = m.id === ctx.me.id;
    // m.id · m.char 는 상대 기기가 정한 값: 속성은 esc, 캐릭터는 아는 id 만 (showSay 는 CSS.escape 로 같은 id 를 찾는다)
    const ch = charOf(m.char);
    return `<div class="seat panel ${m.ready ? 'ready' : ''}" data-seat="${esc(m.id)}">
      ${m.id === leaderId ? '<span class="crown" title="방장">👑</span>' : ''}
      <img src="${full(ch)}" alt="">
      <div class="nm" data-nobrand>${esc(m.name)}${mine ? ' <small>(나)</small>' : ''}</div>
      <div class="cn">${ch === m.char ? CHAR_INFO[ch].nick : ''}</div>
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
    const start = Math.min(maxStart(r.mates), Math.max(1, ctx.startRegion));
    const myChar = r.meta.char;
    const ch = (id: string) => {
      const open = ctx.isOpen(id);
      const taken = partner?.char === id;
      const need = id === 'cat' ? '🪙80' : `${REGION_CHAR.indexOf(id as (typeof REGION_CHAR)[number]) + 1}지역`;
      return `<button class="ch sm ${open ? '' : 'locked'} ${taken ? 'taken' : ''} ${myChar === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${CHAR_INFO[id].nick}" ${r.meta.ready ? 'disabled' : ''}>
        <img src="${face(id)}" alt="">${open ? '' : `<span class="lk">${LOCK}<small>${need}</small></span>`}${taken ? '<span class="tk">친구</span>' : ''}</button>`;
    };
    const same = partner && partner.char === myChar;
    const hint = !partner ? '친구가 들어오면 둘 다 [준비]를 눌러요'
      : same ? '친구와 다른 캐릭터를 골라 주세요'
        : canStart(r.mates) ? '곧 시작해요!'
          : r.meta.ready ? '친구를 기다려요' : '캐릭터를 고르고 [준비]를 눌러요';
    const m = ctx.setMenu(`
      ${ctx.topbar('title', '')}
      <div class="duo-room">
        <div class="seats">
          ${seatCard(mates[0], leaderId)}
          ${seatCard(mates[1], leaderId)}
        </div>
        <div class="panel roompick">
          <div class="rtitle" data-nobrand>${r.locked ? LOCK : ''}${esc(r.title)}</div>
          <div class="grid sm">${CHAR_IDS.map(ch).join('')}</div>
          <div class="reg">
            <div class="rn"><b>${start}지역 · ${REGIONS[start - 1].name}부터</b><small>${start === 1 ? '언제나 라운드 1부터 96까지' : `테스트: 라운드 ${(start - 1) * 8 + 1}부터`}</small></div>
          </div>
          <button class="btn ${r.meta.ready ? '' : 'primary'} go" id="ready" type="button" ${!partner || same ? 'disabled' : ''}>${r.meta.ready ? '준비 풀기' : '준비 ✔'}</button>
          <div class="hint">${hint}</div>
          ${partner ? `<div class="net ${r.direct === 'open' ? 'on' : ''}">${r.direct === 'open' ? '⚡ 친구와 바로 연결됨' : r.direct === 'connecting' ? '친구와 바로 잇는 중…' : '🌐 서버를 거쳐 연결 (조금 느릴 수 있어요)'}</div>` : ''}
          <div class="emo-row">${emoteChips()}</div>
        </div>
      </div>`, 'duo');
    m.querySelector('[data-back]')!.addEventListener('click', () => { ctx.sfx('click'); void leaveRoom().then(open); });
    m.querySelector('#invite')?.addEventListener('click', () => void invite());
    m.querySelectorAll<HTMLElement>('.roompick .ch').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id!;
      ctx.sfx('click');
      if (!ctx.isOpen(id)) { ctx.lockedInfo(id, renderRoom); return; }
      if (partner?.char === id) { toast('친구가 고른 캐릭터예요'); return; }
      ctx.setPick(id);
      r.set({ char: id });
    }));
    m.querySelector('#ready')!.addEventListener('click', () => {
      // 시작은 이 터치 뒤에 올 수 있다: 안드로이드 전체 화면 + 가로 잠금은 지금
      ctx.enterLandscape();
      ctx.sfx(r.meta.ready ? 'toggle' : 'click');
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
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: '해피보글 같이 해요!', url: link });
      else { await navigator.clipboard.writeText(link); toast(roomPw ? `초대 링크를 복사했어요 · 비밀번호는 따로 알려 주세요` : '초대 링크를 복사했어요'); }
    } catch {
      popup(`<h3>초대 링크</h3><input class="linkbox" readonly value="${esc(link)}"><button class="btn primary" id="ok" type="button">닫기</button>`, (el) => {
        (el.querySelector('.linkbox') as HTMLInputElement).select();
        el.querySelector('#ok')!.addEventListener('click', closePop);
      });
    }
  }

  // ---------------- 시작 맞추기 ----------------

  let startTimer = 0;
  function maybeStart() {
    const r = room;
    if (!r || screen !== 'room' || starting || !r.amLeader || !canStart(r.mates) || document.hidden) return;
    clearTimeout(startTimer);
    // 잠깐 기다렸다가 (마지막 준비가 모두에게 닿게) 다시 확인
    startTimer = window.setTimeout(() => {
      if (room === r && screen === 'room' && !starting && r.amLeader && canStart(r.mates)) void hostStart(r);
    }, 600);
  }

  async function hostStart(r: DuoRoom) {
    const partner = r.partner;
    if (!partner) return;
    starting = 'pending';
    const region = Math.min(maxStart(r.mates), Math.max(1, ctx.startRegion));
    r.set({ busy: true });
    message('판을 여는 중…');
    let st;
    try {
      st = await ctx.api.start(r.meta.char, region, 'duo');
    } catch (e) {
      diag.ev('apiErr', { f: 'start', e: String((e as Error)?.message ?? e).slice(0, 80) });
      starting = null;
      r.set({ busy: false, ready: false });
      toast(e instanceof ApiError ? reasonText(e) : '판을 열지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
      if (room === r) renderRoom();
      return;
    }
    starting = st.run;
    const go = {
      t: 'go', r: st.run, from: ctx.me.id, seed: st.seed, region: st.startRegion, chars: [r.meta.char, partner.char], ids: [ctx.me.id, partner.id],
      names: [ctx.me.name, partner.name], jump: ctx.jump,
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
    diag.ev('handshake', { ok: result.ok, why: result.why });
    if (!result.ok) {
      starting = null;
      r.send({ t: 'abort', r: st.run, from: ctx.me.id });
      r.set({ busy: false, ready: false });
      toast(result.why === 'timeout' ? '친구 기기가 답하지 않아요' : `친구가 판에 들어오지 못했어요 · ${reasonText(new ApiError(result.why ?? ''))}`, 3200);
      renderRoom();
      return;
    }
    ctx.api.partnerJoined(st.run, partner.char);
    screen = 'play';
    starting = null;
    ctx.beginGame({ role: 'host', room: r, run: st.run, seed: st.seed, region: st.startRegion, chars: [r.meta.char, partner.char], ids: [ctx.me.id, partner.id], names: [ctx.me.name, partner.name], me: 0, jump: ctx.jump });
  }

  function onRoomMsg(r: DuoRoom, m: NetMsg) {
    const partner = r.partner;
    if (m.t === 'emo') {
      const i = readEmote(m, partner?.id);
      if (i < 0 || !recvGate.pass(performance.now())) return;
      ctx.sfx('toggle', { volume: 0.5 });
      if (screen === 'room') showSay(partner!.id, EMOTES[i]);
      return;
    }
    // 판에 들어가는(bubble_join) 중에 방장이 포기했으면 기억해 두고, 들어가기가 끝나면 대기실로 돌아온다
    if (m.t === 'abort' && typeof m.r === 'string' && m.r === starting && m.from === r.leader) { abortedRun = m.r; return; }
    if (m.t === 'go' && screen === 'room') void guestJoin(r, m);
    else if (m.t === 'go' && screen === 'play' && guestRun === m.r) r.send({ t: 'joined', r: m.r, from: ctx.me.id });
  }

  async function guestJoin(r: DuoRoom, m: NetMsg) {
    const ids = m.ids as unknown;
    if (!Array.isArray(ids) || ids[1] !== ctx.me.id || ids[0] !== m.from || m.from !== r.leader || typeof m.r !== 'string') return;
    if (guestRun === m.r || starting) return;
    const chars = m.chars as unknown;
    const names = m.names as unknown;
    if (!Array.isArray(chars) || chars.length !== 2 || chars[1] !== r.meta.char || typeof m.seed !== 'number' || typeof m.region !== 'number') return;
    guestRun = m.r;
    starting = m.r;
    abortedRun = null;
    r.set({ busy: true });
    message('판에 들어가는 중…');
    try {
      await ctx.api.join(m.r, r.meta.char);
    } catch (e) {
      diag.ev('apiErr', { f: 'join', e: String((e as Error)?.message ?? e).slice(0, 80) });
      starting = null;
      guestRun = null;
      r.send({ t: 'joinFail', r: m.r, from: ctx.me.id, why: e instanceof ApiError ? e.message : 'network' });
      r.set({ busy: false, ready: false });
      toast(e instanceof ApiError ? reasonText(e) : '판에 들어가지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
      if (room === r) renderRoom();
      return;
    }
    starting = null;
    if (room !== r) return;
    if (abortedRun === m.r) {
      abortedRun = null;
      guestRun = null;
      r.set({ busy: false, ready: false });
      toast('방장이 판을 열지 못했어요', 3000);
      renderRoom();
      return;
    }
    r.send({ t: 'joined', r: m.r, from: ctx.me.id });
    screen = 'play';
    const nm = Array.isArray(names) ? names.map((n) => String(n ?? '').slice(0, 16)) : [];
    ctx.beginGame({
      role: 'guest', room: r, run: m.r, seed: m.seed, region: m.region, chars: [String(chars[0]), String(chars[1])], ids: [String(ids[0]), ctx.me.id],
      names: [nm[0] || '친구', ctx.me.name], me: 1, jump: typeof m.jump === 'number' ? m.jump : null,
    });
  }

  // ---------------- 판 뒤 ----------------

  /** 판이 끝났다 (결과 화면 → 대기실로 돌아올 수 있게) */
  function ended() {
    guestRun = null;
    room?.set({ busy: false, ready: false });
    syncLobby();
  }

  /** 대기실로 (ready = 다시 하기) */
  function back(ready = false) {
    const r = room;
    guestRun = null;
    if (!r) { void open(); return; }
    screen = 'room';
    r.set({ busy: false, ready: ready && !!r.partner && r.partner.char !== r.meta.char });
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
