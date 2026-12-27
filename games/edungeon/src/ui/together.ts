/** 같이 하기의 화면 쪽: 방(net/party.ts) · 맞추기(net/coop.ts) · 판을 잇고, 방 목록 · 동료 표시를 그린다. 혼자일 때는 아무것도 하지 않는다 */
import { DIFFS, REGIONS } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { regionOpen, sexOf, statsOf } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import type { View } from '../gfx/view';
import { LocalChannel, SupaChannel, type Channel } from '../net/channel';
import { Coop, type Peer } from '../net/coop';
import { LOCAL_MODE, opt, params } from '../net/local';
import { cleanCode, floor0, keyOf, Lobby, Party, validCode, type Floor0, type Hooks, type Mate, type Why } from '../net/party';
import { loadBlocks, worldRealtime, type BlocksModule, type WorldUser } from '../net/world';
import { set } from '../settings';
import { sfx } from '../sfx';
import type { World } from '../sim/world.ts';
import { $, act, esc, face, G, toast } from './core';

let me = '', name = '', blocks: BlocksModule | null = null, party: Party | null = null, coop: Coop | null = null, lobby: Lobby, chips = '', inviteCode = '', newsOf: (m: Mate) => void = () => undefined, again: () => void = () => undefined;
const netOpt = { lag: Number(opt('lag')) || 0, jitter: Number(opt('jitter')) || 0, loss: Number(opt('loss')) || 0 };
const hooks: Hooks = {
  async channel<M>(n: string, key: string): Promise<Channel<M>> { return LOCAL_MODE ? new LocalChannel<M>(n, key, netOpt) : new SupaChannel<M>(await worldRealtime(), n, key); },
  blocked: (id, n) => !!blocks?.isBlocked(id, n || null), now: () => performance.now(), change: () => undefined,
  // &p2p=0: 직접 연결을 막아 방 채널로만 (시험용)
  direct: opt('p2p') !== '0',
  packet: (from, p) => coop?.recv(from, p), bye: (id) => coop?.drop(id), went: (m) => newsOf(m), clash: (r) => void moved(r),
};
export function setUp(user: WorldUser): void {
  me = LOCAL_MODE ? 'local-' + (opt('me') ?? Math.random().toString(36).slice(2, 8)) : user.userId; name = LOCAL_MODE ? (opt('name') ?? user.nickname) : user.nickname; lobby = new Lobby(me, hooks);
  inviteCode = cleanCode(params.get('room')); if (!LOCAL_MODE) void loadBlocks().then((b) => { blocks = b; b?.onBlocksChange(() => lobby.onChange()); });
  addEventListener('pagehide', () => party?.leave());
}
const seat = () => ({ name, elem: G.st.knight, sex: sexOf(G.st), lv: G.st.lv });
const make = (): Party => new Party({ me, seat: seat(), open: set.room === 'all', lobby, h: hooks });
/** 링크로 받은 방 (한 번만) */
export function invited(): string { const c = inviteCode; inviteCode = ''; if (c) { const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u); } return validCode(c) ? c : ''; }

const starter = (t: { region: number; floor: number; diff: number }) => async (): Promise<Floor0 | null> => ((await act('start', 'story', t.region, t.floor, t.diff)) && G.st.run ? floor0(G.st.run) : null);
const joiner = async (r: Floor0): Promise<Floor0 | null> => ((await act('join', LOCAL_MODE ? r : r.id)) && G.st.run ? floor0(G.st.run) : null);
const SAY: Record<Why, string> = { full: '방이 가득 찼어요', gone: '방이 사라졌어요', net: '연결이 불안정해요. 잠시 뒤 다시 해 주세요', over: '지금은 들어갈 수 없어요. 잠시 뒤 다시 해 주세요' };
/** 동시에 연 판이 둘로 갈라졌다: 앞사람의 판으로 옮긴다 */
async function moved(r: Floor0): Promise<void> { const p = party; if (!p) return; const run = await joiner(r); if (!run || p !== party) return; p.settle(run); again(); }
export const together = {
  /** 이 층에 함께 있는 사람이 있다 */
  get live(): boolean { return !!coop && coop.count > 1; },
  /** 들어가는 중: 방장에게 층의 상태를 받고 있다 */
  get loading(): boolean { return !!coop && !coop.ready; },
  get room(): boolean { return !!party; },
  get mates(): Peer[] { return coop?.list.filter((p) => p.info) ?? []; },
  set onWent(f: (m: Mate) => void) { newsOf = f; },
  set onMoved(f: () => void) { again = f; },
  /** 남의 방에 들어간다 */
  async join(code: string): Promise<'in' | 'no' | 'over'> {
    if (locked) return 'no'; this.leave(); const my = turn, p = make(); toast('들어가는 중…'); const r = await p.enter(code);
    if (my !== turn) { p.leave(); return 'no'; } // 그사이 다른 것을 골랐다
    if (typeof r === 'string') { if (r === 'over') return r; toast(SAY[r]); return 'no'; } if (!regionOpen(G.st, r.region, r.diff)) { p.leave(); toast('아직 열리지 않은 지역이에요'); return 'no'; }
    locked = true; let run: Floor0 | null; try { run = await joiner(r); } finally { locked = false; } if (!run || my !== turn) { p.leave(); return 'no'; } party = p; p.settle(run); return 'in';
  },
  /** 다음 층 · 다시 도전을 함께 */
  async next(t: { region: number; floor: number; diff: number }, open: boolean): Promise<boolean> {
    const p = party; if (!p) return false; const alone = !p.list.length; document.body.classList.add('busy');
    try { const r = await p.next(t, { start: open ? starter(t) : null, join: joiner }); if (p !== party) return false; if (!r && !open) toast(alone ? '아직 열리지 않았어요' : '앞사람이 먼저 들어가야 해요'); return !!r; } finally { document.body.classList.remove('busy'); }
  },
  /** 판이 시작됐다. 방이 없으면 뒤에서 만든다 */
  begin(w: World): void {
    coop = null; chips = ''; $('#party').innerHTML = ''; const run = w.run; if (!run || run.mode !== 'story') { this.leave(); return; } const f = floor0(run);
    if (!party) { if (set.room === 'solo') return; party = make(); void party.create(f); }
    const p = party; p.open = set.room === 'all'; coop = new Coop({ w, me, key: keyOf(f), info: { ...seat(), arm: statsOf(G.st).arm, load: G.st.load[G.st.knight], pet: G.st.pet, petc: G.st.petc }, order: p.ord, wire: p, now: () => performance.now() });
    coop.onNews = (k, e) => { if (k === 'host' || !e?.info) return; const n = blocks?.isBlocked(e.id, e.info.name) ? '기사' : e.info.name;
      // 다음 층으로 함께 옮길 때는 알리지 않는다: 처음 만났을 때와 방을 떠났을 때만
      if (k === 'in' ? known.has(e.id) : p.mates.has(e.id)) return; if (k === 'in') known.add(e.id); else known.delete(e.id);
      toast(k === 'out' ? `${n} 님이 나갔어요` : run.join && w.time < 3 ? `${n} 님과 함께해요` : `${n} 님이 들어왔어요`); sfx(k === 'in' ? 'promote' : 'ui_close'); };
  },
  /** 서버에 들어가기를 묻는 짧은 동안: 다른 판을 열지 않는다 */
  get locked(): boolean { return locked; },
  /** 층이 끝났거나 혼자 멈춰 두었으면 새 사람을 받지 않는다 (친구를 부른 뒤에는 받는다) */
  door(over: boolean, held: boolean, rushed = false): void { if (party) party.shut = over || rushed || (held && !called && !party.list.length); },
  leave(): void { turn++; called = false; known.clear(); party?.leave(); party = null; coop = null; chips = ''; const e = document.querySelector('#party'); if (e) e.innerHTML = ''; },
  away(on: boolean): void { coop?.away(on); },
  before(view: View): void {
    if (!coop || !party) return; const was = coop.ready; for (const m of party.mates.values()) if (m.run && keyOf(m.run) === coop.key) coop.meet(m.id); else if (coop.peers.has(m.id)) coop.drop(m.id);
    coop.before(); if (!was && coop.ready) view.jump(coop.w);
    view.mates = coop.list.filter((p) => p.ghost && p.info && p.hero.length && !p.done).map((p) => ({ id: p.id, name: p.info!.name, w: p.ghost!, dead: p.ally.dead, away: p.ally.away, hp: p.ally.hp, help: coop!.w.helps.get(p.id) ?? 0 })); this.draw();
  },
  after(view: View): void { if (!coop) return; coop.after(); const l = coop.fxs; coop.fxs = []; for (const x of l) { view.on(x.e, x.g); if (x.e.t === 'skill') sfx(x.g.skills[x.e.i]?.ult ? 'ult_cutin' : 'skill_' + x.g.elem, 0.45); else if (x.e.t === 'swing') sfx('swing', 0.3); } },
  /** 결과 창 · 혼자 멈춘 동안에도 소식은 주고받는다 */
  idle(view: View): void { if (!coop) return; this.before(view); coop.fxs.length = 0; coop.flush(); },
  /** 왼쪽 위의 동료 표시 */
  draw(): void {
    const l = this.mates, key = l.map((p) => `${p.id}${Math.ceil(p.ally.hp * 40)}${p.ally.dead}${p.ally.away}`).join(); if (key === chips) return; chips = key;
    $('#party').innerHTML = l.map((p) => `<div class="${p.ally.dead ? 'down' : p.ally.away ? 'off' : ''}">${face(p.info!.elem, p.info!.sex)}<span><b>${esc(p.info!.name)}</b><i><u style="transform:scaleX(${Math.max(0, p.ally.hp)})"></u></i></span></div>`).join('');
  },
  // ── 창 ──
  /** 심연 입구: 지금 들어갈 수 있는 방 */
  rooms(box: HTMLElement, enter: (code: string) => void): void {
    const paint = () => {
      if (!box.isConnected) return; const l = lobby.rooms().sort((a, b) => Number(regionOpen(G.st, b.run.region, b.run.diff)) - Number(regionOpen(G.st, a.run.region, a.run.diff)) || Math.abs(a.lv - G.st.lv) - Math.abs(b.lv - G.st.lv)).slice(0, 5);
      box.innerHTML = l.length ? `<h4>함께할 방</h4>${l.map((r) => { const ok = regionOpen(G.st, r.run.region, r.run.diff); return `<button type="button" data-code="${r.code}" ${ok ? '' : 'disabled'}>${face(r.elem, r.sex)}<span><b>${esc(r.name)}</b><small>${r.run.diff ? DIFFS[r.run.diff].name + ' ' : ''}${REGIONS[r.run.region].name} ${r.run.floor}층</small></span><em>${ok ? `${r.n}/4` : '🔒'}</em></button>`; }).join('')}` : '';
      box.querySelectorAll<HTMLElement>('[data-code]').forEach((b) => b.addEventListener('click', () => enter(b.dataset.code!)));
    };
    clearTimeout(offT); lobby.read(true); lobby.onChange = paint; paint();
  },
  roomsOff(): void { clearTimeout(offT); offT = window.setTimeout(() => lobby.read(false), 3000); },
  /** 친구 초대 링크를 보낸다 */
  async invite(): Promise<void> {
    if (!party?.code || !party.online) { toast('방을 만드는 중이에요. 잠시 뒤 다시 눌러 주세요'); return; }
    called = true; const u = new URL(location.href); u.search = ''; u.hash = ''; if (LOCAL_MODE) u.searchParams.set('local', '1'); u.searchParams.set('room', party.code);
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: '엘리멘탈 나이츠: 원소의 심연', text: '같이 던전 가요!', url: u.href }); return; } } catch (e) { if ((e as Error).name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u.href); toast('초대 링크를 복사했어요'); } catch { toast('링크를 복사하지 못했어요'); }
  },
  /** 시험 · 확인용 */
  get debug() { return { party, coop, lobby }; },
};
let offT = 0, turn = 0, locked = false, called = false; const known = new Set<string>();
