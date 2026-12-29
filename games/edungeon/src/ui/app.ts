/** 흐름: 시작 화면 → 거점 → 층 선택 → 전투 → 결과. 판을 돌리고, 손가락 · 키보드 입력을 전투에 넘긴다 */
import { BOUNTIES, CHESTS, DIFFS, ELEMS, GOBLIN, GRADES, K, KNIGHTS, REGIONS, SHRINES, type Elem, type Sex } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import type { Floor } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { RULES } from '../../../../supabase/functions/_shared/edungeon/foes.ts';
import { KINDS, armOf } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { addXp, killXp, meets, FAST, floorsOpen, sexOf, nextNode, statPoints, statsOf, xpNeed, type EdState, type Item, type Reward } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { PETS } from '../../../../supabase/functions/_shared/edungeon/pets.ts';
import { SKILL_NODE, STAT_PER_LV, TREE } from '../../../../supabase/functions/_shared/edungeon/tree.ts';
import { warmHeroes } from '../gfx/hero3d';
import type { NpcId } from '../gfx/models';
import { TOWN } from '../gfx/stage';
import { View, type TownSpot } from '../gfx/view';
import { ApiError, friendly, pending, type Pending } from '../net/api';
import { opt } from '../net/local';
import { actOf, keyOf, keysNow, markKeys, type Act } from '../keys';
import { moveNames } from './keymap';
import { calm, saveSet, set } from '../settings';
import { air, bgm, sfx } from '../sfx';
import { Bot } from '../sim/bot.ts';
import { DT, World, type Ev, type Input, newPal } from '../sim/world.ts';
import { $, G, act, ask, buzz, draw, el, esc, face, gain, gemPic, icon, itemCell, josa, mmss, num, on, pic, sheet, sheetOpen, shut, skillImg, toast, unpop } from './core';
import { gearArt } from './gearart';
import { areaName, fightTip, hideTip, rankOf, sayOf, tickTip, townTip } from './guide';
import { BOSS_SAY, chat, forget, fresh, hush, talking } from './talk';
import { invited, together } from './together';
import { born, journeyReady, bag, best, bounties, deedReady, detail, gate, hatched, settings, shop, skills, smith, stash } from './panels';

let view: View, w: World, scene: 'title' | 'pick' | 'town' | 'fight' | 'result' = 'title', paused = false, saving = false, near: NpcId | null = null, last = 0, acc = 0, hudKey = '', callT = 0;
const inp: Input = { mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null }, keys = new Set<string>();
/** 관리자 계정의 배속 · 이번 판에 배속을 썼다(시계가 어긋나므로 남을 받지 않는다) */
const pace = (): number => (G.admin ? Math.max(speed, Math.min(FAST, set.fast)) : speed); let rushed = false;
let autoOn = false; const auto = opt('auto') === '1', speed = Math.max(1, Math.min(12, Number(opt('speed')) || 1)); let bot: Bot | null = null;


// ── 거점 지도 ──
const SPOTS: TownSpot[] = [{ id: 'gate', x: 9.5, z: 4, name: '심연 입구' }, { id: 'smith', x: 7.1, z: 8.6, name: '대장장이' }, { id: 'shop', x: 12.2, z: 8.6, name: '상인' }, { id: 'stash', x: 6.8, z: 13.4, name: '공용 창고' }, { id: 'bounty', x: 12.3, z: 13.4, name: '의뢰 게시판' }, { id: 'skill', x: 9.5, z: 16, name: '원소 제단' }];
function townFloor(): Floor {
  const W = 19, H = 24, cells = new Uint8Array(W * H); for (let z = 3; z < 20; z++) for (let x = 3; x < 16; x++) { const cx = Math.min(x - 3, 15 - x), cz = Math.min(z - 3, 19 - z); if (cx + cz > 1) cells[z * W + x] = 1; }
  // 물건이 선 자리는 지나갈 수 없다
  const block = (x0: number, z0: number, x1: number, z1: number) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cells[z * W + x] = 2; };
  block(8, 3, 10, 4); block(5, 7, 7, 9); block(11, 8, 13, 9); block(6, 13, 6, 13); block(11, 13, 12, 13); block(9, 15, 9, 16);
  return { w: W, h: H, cells, rooms: [], mobs: [], spots: [], start: { x: 9.5, z: 11 }, boss: false, layout: 'walk', look: 0, decor: [], solid: [], traps: [], rule: 0, seal: { kind: '', need: 0 }, blades: [] };
}
const OPEN: Record<NpcId, () => void> = { gate: () => gate(go, visit), smith: () => smith('up'), shop: () => shop('buy'), stash, bounty: () => bounties('day'), skill: skills };

/** 사람에게 말 걸기: 새 이야기가 있으면 듣고 나서 창을 연다 */
function meet(id: NpcId): void { if (talking()) return; if (fresh(G.st, id)) { clearInput(); $('#town').classList.add('hidden'); chat(G.st, id, () => { if (scene !== 'town') return; $('#town').classList.remove('hidden'); marks(); OPEN[id](); }); } else OPEN[id](); }
function marks(): void { view.marks = new Set((['smith', 'shop', 'bounty'] as NpcId[]).filter((x) => fresh(G.st, x))); }
/** 다음에 깰 곳 */
function goal(): string { const st = G.st; for (let d = 0; d < DIFFS.length; d++) for (let r = 0; r < REGIONS.length; r++) if (st.cleared[d][r] < K.floors) return `${d ? DIFFS[d].name + ' ' : ''}${REGIONS[r].name} ${st.cleared[d][r] + 1}층`; return `끝없는 심연 ${st.abyss.best + 1}층`; }
export function startApp(): void {
  view = new View($('#game'), $('#hud')); addEventListener('resize', () => { view.resize(); const d = document.querySelector<HTMLElement>('#doll'); if (d && view.close) G.doll(d); }); bindInput();
  G.repet = () => { if (scene !== 'town') return; const h = w.hero, st = G.st; w.pal = PETS[st.pet] ? newPal(st.pet, !!st.petc, h) : null; };
  G.doll = (el) => { if (scene !== 'town') return false; view.close = !!el; view.labels = !el; if (el) { const r = el.getBoundingClientRect(); view.area = { x: r.left, y: r.top, w: r.width, h: r.height }; } return !!el && view.heroReady; };
  G.redraw = () => { if (scene === 'pick') return; if (scene === 'town' || scene === 'title') { if (w.elem !== G.st.knight || w.sex !== sexOf(G.st) || w.stats.arm !== statsOf(G.st).arm) { const at = w.hero; town(at.x, at.z, scene); } drawTop(); } };
  town(undefined, undefined, 'title');
  $('#startBtn').addEventListener('click', () => { sfx('enter'); $('#title').classList.add('hidden'); void resend().then(() => { if (some()) roster(); else pickKnight(G.st.knight); }); }); G.roster = roster;
  $('#goBtn').addEventListener('click', () => gate(go, visit)); $('#talk').addEventListener('click', () => { if (near) meet(near); });
  requestAnimationFrame(loop);
  // 화면을 끄면: 혼자면 멈추고, 함께면 몬스터를 옆 사람에게 넘긴다 (남은 사람의 판은 끊기지 않는다)
  document.addEventListener('visibilitychange', () => { if (scene !== 'fight' || w.done) return; const live = together.live; together.away(document.hidden); if (document.hidden && !live) { pause(); together.door(false, true); } });
  together.onMoved = () => { if (scene === 'fight' || scene === 'result') fight(); };
  together.onWent = (m) => { if (scene === 'result' && m.run) toast(`${m.name} 님이 ${m.run.floor}층에 들어갔어요`); };
  const g = opt('go'); if (g) void (auto ? best().then(shut) : Promise.resolve()).then(() => { $('#title').classList.add('hidden'); town(); if (g === 'abyss') go('abyss', G.st.abyss.best + 1); else { const [a, b, c] = g.split('.').map(Number); go('story', (a || 1) - 1, b || 1, c || 0); } });
  Object.assign(window, { __ed: { get w() { return w; }, view, get scene() { return scene; }, G, inp, co: together, /** 봇에게 맡긴다 (시험용) */ auto() { autoOn = true; } } });
}
const some = (): boolean => !!G.st.first || G.st.alts.some((c) => c);
/** 고르는 화면의 배경: 그 캐릭터를 가까이서 비춘다 */
function stand(world: World): void { const was = scene === 'pick'; w = world; w.hero.dir = 0; if (was) view.hero(w); else view.load(w, TOWN, 4, SPOTS); w.hero.queued = true; hideTip(); scene = 'pick'; together.leave(); document.body.className = 'pick'; view.close = true; view.labels = false; near = null; clearInput(); $('#top').innerHTML = ''; $('#shade').className = ''; $('#town').classList.add('hidden'); $('#title').classList.add('hidden'); }
/** 캐릭터가 설 곳: 세로 화면은 제목과 설명 칸 사이, 가로 화면은 설명 칸의 왼쪽 */
function room(): void {
  const c = $('#pick .pcard')?.getBoundingClientRect(), t = $('#pick h2')?.getBoundingClientRect(); if (!c || !t) return;
  view.area = innerWidth > innerHeight && c.left > 120 ? { x: 0, y: 12, w: c.left, h: innerHeight - 24 } : { x: 0, y: t.bottom, w: innerWidth, h: Math.max(80, c.top - t.bottom) };
}
/** 캐릭터 고르기: 여섯 칸. 창고만 함께 쓰고 나머지는 저마다 따로 */
let rosterAt = '';
function roster(): void {
  const st = G.st; if (!st.first) { const i = st.alts.findIndex((c) => c); if (i < 0) { pickKnight('fire'); return; } void act('slot', i).then((r) => r && roster()); return; }
  const at = `${st.slot}.${st.knight}.${sexOf(st)}`; if (scene !== 'pick' || rosterAt !== at) { rosterAt = at; stand(new World({ st, run: null, town: townFloor() })); }
  const all = st.alts.map((c, i) => (i === st.slot ? st : c)) as (EdState | null)[], far = (c: EdState) => { const d = Math.max(0, c.cleared.map((l) => l.some((n) => n > 0)).lastIndexOf(true)), r = Math.max(0, c.cleared[d].map((n) => n > 0).lastIndexOf(true)); return c.cleared[d][r] ? `${d ? DIFFS[d].name + ' ' : ''}${r + 1}지역 ${c.cleared[d][r]}층` : '새 모험'; };
  const p = $('#pick'); p.classList.remove('hidden');
  p.innerHTML = `<h2>캐릭터 선택</h2><div class="pcard"><div class="slots6">${all.map((c, i) => (c ? `<button type="button" data-s="${i}" aria-pressed="${i === st.slot}" class="${i === st.slot ? 'on' : ''}">${face(c.knight, sexOf(c))}<span><b>${KNIGHTS[c.knight].name}</b><small>Lv ${c.lv}</small><small class="dim">${far(c)}</small></span></button>` : `<button type="button" data-s="${i}" class="new" aria-label="새 캐릭터 만들기"><i>＋</i><span>새 캐릭터</span></button>`)).join('')}</div>
    <div class="rinfo"><span class="t">${rankOf(st.lv)}</span><b class="goldc">전투력 ${num(statsOf(st).power)}</b><div class="tabs">${(['m', 'f'] as const).map((s) => `<button type="button" data-sex="${s}" class="${s === sexOf(st) ? 'on' : ''}">${s === 'm' ? '남자' : '여자'}</button>`).join('')}</div></div>
    <div class="row"><button class="btn" type="button" data-del>지우기</button><button class="btn gold big" type="button" data-play>시작</button></div></div>`;
  on(p, '[data-s]', (b) => { const i = Number(b.dataset.s); if (i === G.st.slot) return; void act('slot', i).then((r) => { if (!r) return; if (G.st.first) roster(); else pickKnight(ELEMS.find((e) => !G.st.alts.some((c) => c?.knight === e)) ?? 'fire'); }); });
  on(p, '[data-sex]', (b) => void act('knight', G.st.knight, b.dataset.sex).then((r) => r && roster()));
  on(p, '[data-play]', () => { sfx('enter'); town(); });
  on(p, '[data-del]', () => ask('캐릭터 지우기', `<b class="goldc">${KNIGHTS[st.knight].name} Lv ${st.lv}</b><br/>레벨 · 장비 · 골드가 모두 사라지고 되돌릴 수 없어요.<br/>공용 창고는 그대로 남아요.`, '지우기', () => { const i = G.st.slot; void act('drop', i).then((r) => { if (r) { forget(i); toast('캐릭터를 지웠어요'); roster(); } }); }));
}
/** 새 캐릭터: 직업과 남녀 고르기. 고르면 한 번 휘둘러 보인다 */
function pickKnight(e: Elem, sex: Sex = 'm'): void {
  const k = KNIGHTS[e], best = Math.max(...ELEMS.map((x) => KNIGHTS[x].atk)), bar = (n: string, v: number) => `<span>${n}</span><i><b style="width:${Math.round(v * 100)}%"></b></i>`;
  if (scene !== 'pick' || w.elem !== e || w.sex !== sex) stand(new World({ st: { ...G.st, knight: e, look: { [e]: sex }, eq: {} }, run: null, town: townFloor() })); rosterAt = ''; warmHeroes(e, sex);
  const p = $('#pick'); p.classList.remove('hidden');
  p.innerHTML = `<h2>직업을 고르세요</h2><div class="pcard"><div class="tabs">${(['m', 'f'] as const).map((s) => `<button type="button" data-sex="${s}" aria-pressed="${s === sex}" class="${s === sex ? 'on' : ''}">${s === 'm' ? '남자' : '여자'}</button>`).join('')}</div><div class="kn">${ELEMS.map((x) => `<button type="button" data-k="${x}" aria-pressed="${x === e}" class="${x === e ? 'on' : ''}">${face(x, sex)}<span>${KNIGHTS[x].name}</span></button>`).join('')}</div>
    <div class="pinfo"><div><b class="goldc"><span class="pel">${el(e)}</span>${k.role}</b><div class="pbar">${bar('공격', k.atk / best)}${bar('체력', k.hp / Math.max(...ELEMS.map((x) => KNIGHTS[x].hp)))}${bar('속도', k.aspd / Math.max(...ELEMS.map((x) => KNIGHTS[x].aspd)))}</div></div><div class="psk">${k.skills.slice(1).map((s) => `<span class="${s.ult ? 'u' : ''}"><img alt="" src="${skillImg(s.id)}" />${s.n}</span>`).join('')}</div></div>
    <div class="parm">${[0, 1].map((v) => { const a = KINDS.weapon[armOf(e, v)]; return `<span>${gearArt(a.pic)}${a.n}</span>`; }).join('')}</div>
    <div class="row">${some() ? '<button class="btn" type="button" data-back>뒤로</button>' : ''}<button class="btn gold big" type="button" data-go>${k.name}로 시작</button></div></div>`; on(p, '[data-back]', roster);
  on(p, '[data-k]', (b) => { sfx('tap'); pickKnight(b.dataset.k as Elem, sex); });
  on(p, '[data-sex]', (b) => { sfx('tap'); pickKnight(e, b.dataset.sex as Sex); });
  on(p, '[data-go]', () => void act('knight', e, sex).then((r) => { if (r) { forget(G.st.slot); sfx('enter'); town(); } }));
}
function town(x?: number, z?: number, to: 'town' | 'title' = 'town'): void {
  together.leave(); scene = to; paused = false; document.body.className = to; $('#shade').classList.remove('dark'); view.close = false; $('#pick').classList.add('hidden'); $('#fight').classList.add('hidden'); $('#bless').classList.add('hidden'); $('#bossbar').classList.add('hidden'); $('#tip').classList.add('hidden'); $('#town').classList.toggle('hidden', to !== 'town'); $('#title').classList.toggle('hidden', to !== 'title'); $('#shade').className = '';
  w = new World({ st: G.st, run: null, town: townFloor() }); if (x !== undefined) { w.hero.x = x; w.hero.z = z!; } w.hero.dir = 0; w.hero.hp = w.stats.hp;
  view.load(w, TOWN, 4, SPOTS); view.labels = to === 'town'; near = null; hudKey = ''; clearInput(); drawTop(); bgm('main', to === 'town' ? 5 : -1); air(to === 'town' ? 5 : -1); hideTip(); hush(); view.say = null; view.focus = null; cine = slowT = 0; streak = 0; $('#combo').classList.remove('on'); $('#goal').classList.add('hidden'); goalKey = ''; document.body.classList.remove('cine'); marks(); $('#goBtn').innerHTML = `던전 입장<small>${goal()}</small>`;
  document.querySelectorAll('.hint').forEach((e) => e.classList.remove('hint'));
  if (to === 'town') { const code = invited(); if (code) void visit(code); }
  if (to === 'town' && x === undefined) { const q = townTip(G.st); if (q) $(q).classList.add('hint'); else view.say = { ...sayOf(G.st), t: 5 }; }
}
const NAV: [string, () => string, string, () => void][] = [['bag', () => draw('bag'), '가방', () => bag('bag')], ['skills', () => icon('skill'), '스킬', () => skills()], ['bounty', () => icon('quest'), '의뢰', () => bounties('day')], ['rank', () => icon('rank'), '랭킹', () => G.openRanking()], ['set', () => icon('settings'), '설정', () => settings(() => undefined)]];
function drawTop(): void {
  const st = G.st, cap = st.lv >= K.maxLv;
  if (scene === 'title') { $('#top').innerHTML = ''; return; }
  $('#top').innerHTML = scene === 'town'
    ? `<div><button class="face" type="button" data-ro aria-label="캐릭터 바꾸기">${face()}<b>${st.lv}</b></button><div class="bars"><div style="text-shadow:0 1px 3px #000">${KNIGHTS[st.knight].name} <span class="goldc">${num(statsOf(st).power)}</span></div><div class="bar xp" role="img" aria-label="경험치"><i style="transform:scaleX(${cap ? 1 : st.xp / xpNeed(st.lv)})"></i></div></div><span class="grow"></span><span class="chip">${icon('coin')}${num(st.gold)}</span><span class="chip">${draw('dust')}${num(st.dust)}</span></div>`
    : `<div><span class="face">${face()}<b>${st.lv}</b></span><div class="bars"><div class="bar" id="hpBar"><i></i><span></span></div><div class="bar mp" id="mpBar"><i></i></div><div class="bar xp" id="xpBar" role="img" aria-label="경험치"><i></i></div></div><span class="grow"></span><span class="chip" id="where"></span><button class="round" id="pauseBtn" type="button" aria-label="멈춤"><svg viewBox="0 0 24 24"><path d="M7 4v16M17 4v16" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg></button></div>`;
  if (scene === 'town') {
    const dots: Record<string, boolean> = { bag: statPoints(st) > 0 || st.bag.some((x) => meets(st, x) && gain(x).d > 0), skills: nextNode(st) >= 0, bounty: deedReady() || journeyReady() || st.bounty.ids.some((_, i) => !st.bounty.got[i] && st.bounty.n[i] >= BOUNTIES[st.bounty.ids[i]].goal) };
    $('#nav').innerHTML = NAV.map(([k, ic, n]) => `<button type="button" data-n="${k}">${ic()}${n}${dots[k] ? '<i class="dot"></i>' : ''}</button>`).join(''); on($('#top'), '[data-ro]', () => { if (!talking()) roster(); }); on($('#nav'), '[data-n]', (e) => NAV.find((x) => x[0] === e.dataset.n)![3]());
  } else { $('#pauseBtn').addEventListener('click', pause); gm(); }
}

// ── 전투 ──
/** stay: 함께하던 사람들과 이어서 */
async function go(mode: 'story' | 'abyss', a: number, b = 1, c = 0, stay = false): Promise<void> {
  if (together.locked) return;
  if (stay && mode === 'story' && together.room && set.room !== 'solo') { if (!(await together.next({ region: a, floor: b, diff: c }, floorsOpen(G.st, a, c).includes(b)))) return; }
  else { together.leave(); if (!(await (mode === 'abyss' ? act('start', 'abyss', a) : act('start', 'story', a, b, c)))) return; }
  fight();
}
/** 남의 방에 들어간다 */
async function visit(code: string): Promise<void> {
  const r = await together.join(code); if (r === 'in') fight(); else if (r === 'over' && scene === 'town') ask('잠깐 기다려 주세요', '지금은 이 방에 들어갈 수 없어요.', '다시 들어가기', () => void visit(code));
}
function fight(): void {
  if (!G.st.run) return; const mode = G.st.run.mode, a = G.st.run.region;
  shut(); unpop(); const run = G.st.run; scene = 'fight'; paused = false; document.body.className = 'fight';
  w = new World({ st: G.st, run, autoPick: set.pick, guest: !!run.join }); together.begin(w); bot = auto || autoOn || (G.admin && set.auto) ? new Bot(0.8) : null; rushed = false; view.load(w, run.region, run.seed); view.focus = null; cine = slowT = streak = 0; document.body.classList.remove('cine'); $('#combo').classList.remove('on'); clearInput(); hudKey = ''; xpKey = ''; lvShown = G.st.lv;
  $('#town').classList.add('hidden'); $('#title').classList.add('hidden'); $('#fight').classList.remove('hidden'); drawTop(); sfx('enter'); bgm('main', run.region); air(run.region);
  $('#bAtk').innerHTML = gearArt(KINDS.weapon[w.stats.arm].pic);
  $('#fight').classList.toggle('s4', G.st.lv >= K.slot4); w.skills.forEach((s, i) => { if (!i) return; const e = $(`#bS${i}`); $<HTMLImageElement>('img', e).src = skillImg(s.id); e.setAttribute('aria-label', s.n); e.classList.toggle('lock', !s.open); e.classList.toggle('ult', !!s.ult); const lv = openLv(i); if (!s.open && G.st.lv < lv) e.dataset.lv = String(lv); else delete e.dataset.lv; });
  const rule = RULES[w.floor.rule]; $('#shade').classList.toggle('dark', rule.id === 'dark'); $('#where').style.color = rule.c;
  // 첫 장면을 그리느라 멈추는 동안 사라지지 않게 두 장면 뒤에 띄운다
  const me = w; requestAnimationFrame(() => requestAnimationFrame(() => { if (w === me && scene === 'fight') call(run.mode === 'abyss' ? `심연 ${run.floor}층` : `${run.floor}층`, (w.seal.kind ? `<b class="sealc">${sealSay()}</b><br/>` : '') + (rule.id ? `<b style="color:${rule.c}">${rule.n}</b><br/>${rule.d}` : run.mode === 'abyss' ? '4분 안에 정예를 쓰러뜨리세요' : run.floor === K.floors ? `${josa(REGIONS[run.region].boss)} 기다린다` : areaName(run.region, w.floor.look, w.floor.layout))); })); hideTip(); goalKey = '';
  tut = set.tut < 3 && mode === 'story' && a === 0 ? 1 : 0; tutAt = 0;
}
/** 스킬 단추(1~4)가 열리는 레벨: 넷째 칸은 칸이 열리는 레벨, 나머지는 그 스킬을 배울 수 있는 레벨 */
const openLv = (i: number): number => { const st = G.st, q = st.load[st.knight][i - 1], lv = TREE[st.knight][SKILL_NODE[q]]?.lv ?? 1; return i === 4 ? Math.max(K.slot4, lv) : lv; };
/** 마지막에 누른 스킬 단추 (잠긴 까닭을 알려 주려고) */
let pressed = 1;
/** 목표의 봉인을 푸는 법 */
const sealSay = (): string => ({ stones: `봉인석 ${w.seal.need}개를 깨라`, keys: `열쇠지기 ${w.seal.need}마리를 잡아라`, purge: `몬스터 ${w.seal.need}마리를 소탕하라`, '': '' })[w.seal.kind];
let goalKey = '';
/** 왼쪽 위의 목표: 봉인석 1/3 → 봉인 해제 */
function drawGoal(): void {
  const s = w.seal, on = scene === 'fight' && !!w.run && !!s.kind && !w.done, key = on ? `${s.kind}${s.got}${s.open}` : ''; if (key === goalKey) return; goalKey = key;
  const e = $('#goal'); e.classList.toggle('hidden', !on); if (!on) return; e.classList.toggle('open', s.open);
  e.innerHTML = s.open ? `<i></i>봉인 해제 · ${w.floor.boss ? '보스' : '수문장'}` : `<i></i>${{ stones: '봉인석', keys: '열쇠지기', purge: '소탕', '': '' }[s.kind]} <b>${s.got}/${s.need}</b>`;
}
function call(s: string, small = '', bad = false): void { const c = $('#call'); c.innerHTML = s + (small ? `<small>${small}</small>` : ''); c.classList.remove('on'); c.classList.toggle('bad', bad); void c.offsetWidth; c.classList.add('on'); clearTimeout(callT); callT = window.setTimeout(() => c.classList.remove('on'), bad ? 2700 : 1700); }
/** 짧은 조작 안내: 해 보면 다음으로 넘어간다 (첫 층에서만) */
let tut = 0, tutAt = 0;
const touchy = (): boolean => matchMedia('(pointer: coarse)').matches;
function tutor(): void {
  const t = $('#tip'); if (!tut) { t.classList.add('hidden'); return; } const p = touchy();
  const L = [p ? '왼쪽을 누른 채 움직여 보세요' : `이동 키(${moveNames(keysNow())})로 움직여 보세요`, p ? '공격 버튼을 누르고 있으면 계속 공격해요' : '마우스 왼쪽을 누르고 있으면 계속 공격해요', p ? '스킬로 몬스터 무리를 쓸어 보세요' : `스킬 키(${keyOf('s1')} ${keyOf('s2')} ${keyOf('s3')})로 무리를 쓸어 보세요`];
  if (tut === 1 && w.hero.walk > 4) tut = 2; if (tut === 2 && w.kills.length > 2) { tut = 3; tutAt = w.time; } if (tut === 3 && (w.hero.cds.some((x) => x > 0) || w.time - tutAt > 20)) { tut = 0; set.tut = 3; saveSet(); return; }
  if (t.textContent !== L[tut - 1]) t.textContent = L[tut - 1]; t.classList.toggle('hidden', !!w.done);
}
/** 열린 것을 하나 닫는다 (Esc · 폰의 뒤로 가기). 닫을 것이 없는 거점이면 false */
function backOut(): boolean {
  if (!$('#pop').classList.contains('hidden')) { unpop(); return true; }
  const k = sheetOpen(); if (k === 'result' || k === 'net') return true; if (k) { shut(); return true; }
  if (scene === 'fight') { pause(); return true; } return scene !== 'town';
}
/** 뒤로 가기를 세 번까지 받아 둔다. 손이 닿았을 때만 쌓아야 브라우저가 건너뛰지 않는다 */
const depth = (): number => Number((history.state as { ed?: number } | null)?.ed ?? 0);
function arm(): void { for (let d = depth(); d < 3; d++) history.pushState({ ed: d + 1 }, ''); }
function pause(): void {
  if (scene !== 'fight' || w.done || paused) return; paused = true; clearInput(); const live = together.live;
  const p = sheet('pause', live ? '메뉴' : '잠시 멈춤', `<div class="fbtn" style="padding-top:8vh"><button class="btn gold big" style="justify-content:center" type="button" data-c>계속하기</button><button class="btn" style="justify-content:center" type="button" data-s>설정</button>${together.room ? '<button class="btn" style="justify-content:center" type="button" data-inv>친구 초대</button>' : ''}<button class="btn quiet" style="justify-content:center" type="button" data-q>거점으로 귀환</button></div><p class="c dim t">귀환해도 주운 장비와 경험치는 남아요.<br/>이 층은 처음부터 다시 해요.</p>`, '', { shut: () => { if (!sheetOpen()) paused = false; } });
  on(p, '[data-inv]', () => void together.invite()); on(p, '[data-c]', shut); on(p, '[data-s]', () => settings(() => { paused = false; pause(); })); on(p, '[data-q]', () => ask('거점으로 귀환', '이 층은 처음부터 다시 해야 해요.', '귀환', () => { if (scene !== 'fight' || w.done || saving) return; w.done = 'lost'; shut(); paused = true; void finish(true); }));
}
/** 관리자 계정에만 보이는 자동 사냥 · 배속 */
function gm(): void {
  if (!G.admin) return; const e = document.createElement('div'); e.id = 'gm'; $('#top').append(e);
  const show = (): void => { e.innerHTML = `<button type="button" data-a class="${set.auto ? 'on' : ''}" aria-pressed="${set.auto}">자동</button>${Array.from({ length: FAST }, (_, i) => `<button type="button" data-f="${i + 1}" class="${set.fast === i + 1 ? 'on' : ''}" aria-pressed="${set.fast === i + 1}">${i + 1}배</button>`).join('')}`;
    on(e, '[data-a]', () => { set.auto = !set.auto; saveSet(); clearInput(); bot = set.auto ? new Bot(0.8) : null; show(); }); on(e, '[data-f]', (b) => { set.fast = Number(b.dataset.f); saveSet(); show(); }); };
  show(); if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (e.offsetHeight) document.body.style.setProperty('--gm', e.offsetHeight + 'px'); }).observe(e); // 이 줄 아래에 놓이는 것들(목표 알약 · 축복 · 보스 막대)의 자리
}
/** 판 끝: 결과를 기기에 적어 두고 보낸다. 통신이 안 되면 결과 창에서 다시 보낸다 */
async function finish(left = false): Promise<void> {
  const run = G.st.run; if (saving || !run) return; saving = true; const p: Pending = { id: run.id, res: w.result() }; pending.set(p);
  const t = w.time * 1000, kills = w.kills.length; document.body.classList.add('busy');
  try { await send(p); result(G.st.last!, G.st.last!.won, left, t, kills); } catch (e) {
    if (e instanceof ApiError) { pending.set(null); toast(friendly(e)); town(); if (e.message === 'need login') G.needLogin(); }
    else { scene = 'result'; streak = 0; $('#combo').classList.remove('on'); $('#goal').classList.add('hidden'); goalKey = ''; const s = sheet('net', '', `<div class="c" style="padding-top:26vh"><p>결과를 저장하지 못했어요.<br/><span class="dim t">이 기기에 보관해 두었어요. 연결되면 다시 보내요.</span></p></div>`, '<button class="btn" type="button" data-t>거점으로</button><button class="btn gold" type="button" data-r>다시 보내기</button>'); on(s, '[data-t]', () => { shut(); town(); }); on(s, '[data-r]', () => void send(p).then(() => result(G.st.last!, G.st.last!.won, left, t, kills)).catch((x) => toast(friendly(x)))); }
  } finally { saving = false; document.body.classList.remove('busy'); }
}
async function send(p: Pending): Promise<void> { const r = await G.api.act('finish', [p.id, p.res]); G.st = r.state; G.paid = r.paid; pending.set(null); }
/** 지난번에 못 보낸 결과 */
async function resend(): Promise<void> { const p = pending.get(); if (!p) return; try { await send(p); drawTop(); toast('지난 판의 결과를 저장했어요'); } catch (e) { if (e instanceof ApiError) pending.set(null); } }

/** 쓰러진 뒤에 할 일 하나: 가장 쉬운 것부터 */
function fellTip(sp: number, sk: boolean): string {
  const st = G.st;
  if (st.bag.some((x) => meets(st, x) && gain(x).d > 0)) return '가방에 더 센 장비가 있어요. 거점의 가방에서 갈아 끼우세요';
  if (sp || sk) return '남은 점수를 찍으면 더 강해져요';
  if (st.dust >= 5 && st.gold >= 100) return '대장장이에게 무기를 강화해 보세요';
  if (st.tot.floors > 0) return '깬 층을 다시 돌며 장비와 레벨을 모아 보세요';
  return '빨간 바닥은 피하고, 몰리면 물러나서 스킬로 쓸어 보세요';
}
function result(r: Reward, won: boolean, left: boolean, ms: number, kills: number): void {
  scene = 'result'; document.body.classList.remove('down'); $('#call').classList.remove('on'); $('#bless').classList.add('hidden'); streak = 0; $('#combo').classList.remove('on'); $('#goal').classList.add('hidden'); goalKey = ''; paused = false; $('#tip').classList.add('hidden'); const run = w.run!, st = G.st, boss = run.floor === K.floors && run.mode === 'story'; sfx(won ? 'victory' : 'defeat'); bgm('main'); air(-1);
  // 함께 보스를 잡았으면 다음 지역까지 이어서 간다
  const pals = together.mates.map((x) => x.info!), late = !won && !left && w.done === 'won', on2 = won || late, onward = on2 && boss && pals.length > 0 && run.region + 1 < REGIONS.length;
  let once = true; const fell = !won && !left && !late, show = () => {
    const sp = statPoints(G.st), sk = nextNode(G.st) >= 0, items = r.items.filter((x) => G.st.bag.some((y) => y.id === x.id) || G.st.stash.some((y) => y.id === x.id)), next = run.mode === 'abyss' ? run.floor + 1 : run.floor < K.floors ? run.floor + 1 : 0;
    const up = r.lvTo > r.lvFrom, p = sheet('result', '', `<div class="res${fell ? ' down' : ''}${once ? ' go' : ''}"><div class="who ${won ? '' : 'lost'}">${face()}</div><h2>${won ? (run.mode === 'abyss' ? `심연 ${run.floor}층 돌파` : `${run.floor}층 클리어`) : left ? '귀환' : late ? '이미 끝난 층이었어요' : '쓰러졌다'}</h2>
      ${r.record || r.season ? `<p class="c goldc">${r.season ? '시즌 ' : ''}새 기록!</p>` : ''}${won && boss && r.first ? `<p class="t c dim">${REGIONS[run.region].outro}</p>` : ''}
      <div class="nums"><div><b>${mmss(ms)}</b><span class="dim">시간</span></div><div><b>${num(kills)}</b><span class="dim">처치</span></div><div><b>+${num(r.gold)}</b><span class="dim">골드</span></div></div>
      ${fell ? `<p class="t c hintl">${fellTip(sp, sk)}</p>` : ''}<div class="card${up ? ' lvc' : ''}">${up ? '<b class="lvt">레벨 업!</b>' : ''}<div class="opt"><span>${up ? `<span class="goldc">레벨 ${r.lvFrom} → ${r.lvTo}</span>` : `레벨 ${G.st.lv}`}</span><span class="dim">경험치 +${num(r.xp)}</span></div><div class="bar xp"><i style="transform:scaleX(${st.lv >= K.maxLv ? 1 : st.xp / xpNeed(st.lv)})"></i></div>${r.lvTo > r.lvFrom ? `<div class="t c good" style="margin-top:8px">능력치 +${(r.lvTo - r.lvFrom) * STAT_PER_LV} · 스킬 +${r.lvTo - r.lvFrom}${rankOf(r.lvTo) !== rankOf(r.lvFrom) ? `<br/><b class="goldc">새 칭호: ${rankOf(r.lvTo)}</b>` : ''}</div>` : ''}</div>
      ${pals.length ? `<div class="card pals">${pals.map((x) => `<span>${face(x.elem, x.sex)}<b>${esc(x.name)}</b></span>`).join('')}</div>` : ''}${r.unlocked.length ? `<div class="card c">${r.unlocked.map((x) => `<div class="goldc">${x} 열림!</div>`).join('')}</div>` : ''}
      ${r.pet?.bits ? `<div class="card opt" style="align-items:center;padding:8px 14px"><span><span class="ric">${pic('egg-' + r.pet.i)}</span> ${PETS[r.pet.i].n} 조각</span><b class="goldc">+${r.pet.bits}</b></div>` : ''}${r.shard || r.full ? `<div class="card opt" style="align-items:center;padding:8px 14px"><span><span class="ric">${draw('key')}</span> 신화 조각${r.full ? ' <small class="dim">오늘은 다 모았어요</small>' : ''}</span><b style="color:${GRADES[5].c}">+${r.shard ?? 0}</b></div>` : ''}${r.chests ? `<div class="card opt" style="align-items:center;padding:8px 14px"><span><span class="ric">${draw('chest')}</span> 연 보물상자</span><b class="goldc">${r.chests}</b></div>` : ''}<div class="card"><div class="opt"><span>얻은 장비 ${r.items.length}</span>${r.melted ? `<span class="dim">가방이 차서 ${r.melted}개 분해</span>` : ''}<span class="${st.bag.length >= K.bag ? 'bad' : 'dim'}">가방 ${G.st.bag.length}/${K.bag}</span></div>${items.length ? `<div class="grid ${once ? 'fall' : ''}">${items.map((x) => itemCell(x, { id: `data-i="${x.id}"`, up: true })).join('')}</div>` : `<div class="c dim">${r.items.length ? '모두 정리했어요' : '없음'}</div>`}${r.gems.length ? `<div class="gems" role="img" aria-label="보석 ${r.gems.length}개">${r.gems.slice(0, 8).map((k) => gemPic(String(k))).join('')}</div>` : ''}</div>
      ${(fell || up) && (sp || sk) ? `<div class="row grow2">${sp ? `<button class="btn" type="button" data-sp>능력치 <b class="goldc">+${sp}</b></button>` : ''}${sk ? '<button class="btn" type="button" data-sk>스킬 배우기<i class="dot in"></i></button>' : ''}</div>` : ''}${G.paid ? `<p class="c goldc">해피코인 +${G.paid}</p>` : ''}</div>`,
    `<button class="btn" type="button" data-t>거점으로</button>${items.some((x) => meets(G.st, x) && gain(x).d > 0) ? '<button class="btn" type="button" data-b>좋은 장비 끼우기</button>' : ''}<button class="btn gold" type="button" data-n>${on2 && next ? '다음 층' : onward ? '다음 지역' : won ? (r.first ? '심연 입구' : '한 번 더') : '다시 도전'}</button>`);
    on(p, '[data-t]', () => { shut(); town(); }); on(p, '[data-sp]', () => { shut(); town(); bag('stat'); }); on(p, '[data-sk]', () => { shut(); town(); skills(); }); on(p, '[data-i]', (e) => detail(Number(e.dataset.i), show)); on(p, '[data-b]', () => void best().then(show));
    on(p, '[data-n]', () => { if (onward) void go('story', run.region + 1, 1, run.diff, true); else if (won && !next && r.first) { shut(); town(); gate(go, visit); } else if (run.mode === 'abyss') void go('abyss', won ? next : run.floor); else void go('story', run.region, on2 && next ? next : run.floor, run.diff, true); }); once = false;
  };
  show(); const myth = () => { if (r.myth && scene === 'result') born(r.myth, '신화!', show); else show(); }; if (r.pet?.star || r.myth) window.setTimeout(() => { if (scene === 'result') { if (r.pet?.star) hatched(r.pet, myth); else myth(); } }, 900); if (r.lvTo > r.lvFrom) window.setTimeout(() => sfx('ed_levelup'), 700); const top = Math.max(-1, ...r.items.map((x: Item) => x.g)); if (top >= 3) window.setTimeout(() => sfx(top >= 4 ? 'ed_legend' : 'ed_hero'), 1100);
}

// ── 연출 ──
/** 보스 등장(초) · 느린 화면(초) · 연속 처치 */
let cine = 0, slowT = 0, streak = 0, streakAt = 0;
const CHEER: Record<number, string> = { 15: '좋았어!', 30: '휩쓸기!', 60: '폭풍 같다!', 100: '전설의 기사!' };
function flash(c: string): void { const f = $('#flash'); f.style.setProperty('--c', c); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
/** 화면 가장자리의 짧은 번쩍임 (큰 타격 · 내가 맞음). '화면 흔들림'을 끄거나 움직임 줄이기면 하지 않는다 */
let edgeAt = 0;
function edge(c: string, v: number, ms = 200): void { const now = performance.now(); if (!set.shake || calm || now - edgeAt < 150) return; edgeAt = now; const f = $('#edge'); f.style.setProperty('--c', c); f.animate([{ opacity: v }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }); }
/**
 * 타격감: 한 장면에 일어난 타격 · 처치를 모아 세기를 한 번만 정한다 (여럿을 한꺼번에 쳐도 쌓이지 않는다).
 * 0 보통 타격(소리 · 번쩍임뿐) · 1 치명타 · 처치 · 3타째 · 2 여럿 처치 · 치명타로 처치 · 3 정예 처치. 보스는 따로(느린 화면).
 * 여기서 하는 것은 모두 화면 · 소리 · 진동뿐이다: 멈춤도 그리기만 건너뛰고 규칙(world)의 시간은 그대로 흐른다
 */
let hitN = 0, critN = 0, killN = 0, eliteK = false, heavyAt = -9, pitchI = 0, holdT = 0, holdNext = 0, holdEnd = 0, buzzAt = 0, hurtAt = 0;
const STEP = [1, 1.07, 0.93, 1.12, 0.96], KICK = [0, 0.06, 0.12, 0.22], PUNCH = [0, 0.1, 0.26, 0.5], BUZZ = [0, 8, 14, 24], HOLD = [0, 34, 60, 100], REST = [0, 300, 350, 0];
function impact(): void {
  const mine = hitN > 0, heavy = mine && w.time - heavyAt < 0.2, lv = !mine ? 0 : eliteK ? 3 : killN >= 3 || (critN && killN) ? 2 : critN || killN || heavy ? 1 : 0;
  hitN = critN = killN = 0; eliteK = false; if (!lv) return; const now = performance.now();
  view.kick(w.hero.dir, KICK[lv]); if (set.shake) view.punch = Math.max(view.punch, PUNCH[lv]);
  if (lv >= 2) { sfx('t_big', lv === 3 ? 0.85 : 1.1, { v: lv === 3 ? 1 : 0.7 }); edge(EC[w.elem as Elem], lv === 3 ? 0.6 : 0.4); }
  if (now - buzzAt > 110) { buzzAt = now; buzz(BUZZ[lv]); }
  // 그리기만 잠깐 멈춘다: 맞은 장면(하얗게 번쩍인 적)을 그린 다음 장면부터. 배속 · 느린 화면 중에는 하지 않는다
  if (holdT <= 0 && pace() === 1 && slowT <= 0 && now - holdEnd > REST[lv]) holdNext = HOLD[lv];
}
function cutin(name: string): void { const c = $('#cutin'); c.innerHTML = `${face()}<b>${name}</b>`; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); }
function combo(): void {
  streak = w.time - streakAt < 3 ? streak + 1 : 1; streakAt = w.time; if (streak < 5) return;
  comboDirty = true; if (CHEER[streak]) { call(CHEER[streak]); sfx('promote'); }
}
let comboDirty = false;
/** 한 장면에 한 번만 고친다: 한꺼번에 여럿을 잡아도 화면 배치를 다시 재지 않는다 */
function drawCombo(): void {
  if (!comboDirty) return; comboDirty = false; if (streak < 5) return;
  const c = $('#combo'); let b = c.firstElementChild as HTMLElement | null; if (!b) { c.innerHTML = '<b></b><span>연속 처치</span>'; b = c.firstElementChild as HTMLElement; }
  b.textContent = String(streak); c.classList.add('on'); if (!calm) b.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'ease-out' });
}
const EC: Record<Elem, string> = { fire: '#ff7a2a', water: '#4ab8ff', wind: '#8affc4', earth: '#ffc85a', lightning: '#c58bff', dark: '#b04aff' };
/** 소리가 나는 쪽과 거리 (화면은 45도 돌아가 있다) */
const ear = (x: number, z: number): { dx: number; far: number } => { const a = x - w.hero.x, b = z - w.hero.z; return { dx: (a - b) * 0.707, far: Math.hypot(a, b) }; };
const armSfx = (): string => { const k = KINDS.weapon[w.stats.arm].pic; return k === 'bow' || k === 'xbow' ? 'w_bow' : k === 'staff' || k === 'tome' ? 'w_magic' : k === 'great' || k === 'hammer' || k === 'axe' || k === 'glaive' ? 'w_heavy' : 'w_light'; };
const stepSfx = (): string => ['step_stone', 'step_wet', 'step_snow', 'step_soft', 'step_stone'][scene === 'fight' && w.run ? w.run.region : 3] ?? 'step_stone';
function onEv(e: Ev): void {
  view.on(e, w); const el0 = w.elem as Elem;
  switch (e.t) {
    case 'swing': if (e.n === 3) heavyAt = w.time; sfx(armSfx(), e.n === 3 ? 0.84 : 1); if (!e.far) sfx('swing', e.n === 3 ? 0.8 : 1); break; case 'hit': if (e.kind !== 'dot') { const at = ear(e.x, e.z), heavy = w.time - heavyAt < 0.2, k = (1 + Math.min(0.35, streak * 0.007)) * STEP[pitchI++ % 5] * (heavy ? 0.86 : 1); hitN++; if (e.crit) critN++; sfx('hit', k, at); sfx('h_' + el0, k, at); sfx('t_thud', k, { ...at, v: heavy ? 1.5 : 1 }); if (e.crit) { sfx('crit', k, at); sfx('t_crit', k, at); } } break; case 'kill': sfx(e.mob.role === 'boss' || e.mob.trait ? 'hit_heavy' : 'monster_die', e.mob.trait ? 1 : Math.max(0.7, Math.min(1.5, 1.15 / (e.mob.scale || 1))), ear(e.x, e.z)); sfx('t_kill', Math.max(0.7, Math.min(1.4, 1.1 / (e.mob.scale || 1))) * STEP[pitchI % 5], ear(e.x, e.z)); if (e.mob.role !== 'boss') { killN++; if (e.mob.trait) eliteK = true; } combo(); if (e.mob.role === 'boss') { slowT = 1.1; view.punch = 1.6; flash('#fff2cf'); buzz([60, 40, 140]); sfx('ed_bossdown'); } else if (e.mob.trait) { view.punch = Math.max(view.punch, 0.5); buzz(18); } break;
    case 'skill': sfx(w.skills[e.i].ult ? 'ult_cutin' : 'skill_' + el0, w.skills[e.i].ult ? 1 : [1, 1, 1.12, 0.88, 1.05][e.i] ?? 1); { const q = w.skills[e.i].shape; if (q === 'roll' || q === 'dash') sfx('roll'); else if (q === 'blink') sfx('warp', 1.15); else if (q === 'guard') sfx('shield'); else if (q === 'summon') sfx('rise', 0.8); } if (w.skills[e.i].ult) { sfx('skill_' + el0, 0.8); cutin(w.skills[e.i].n); flash(EC[el0]); view.punch = 1; w.stop = Math.max(w.stop, 0.14); buzz(35); } break;
    case 'hurt': { sfx('hurt'); sfx('t_hurt'); const s = $('#shade'), r = e.dmg / w.stats.hp, now = performance.now(); s.classList.add('hurt'); window.setTimeout(() => s.classList.remove('hurt'), 110); edge('#ff2a2a', Math.min(0.85, 0.35 + r * 3), r > 0.12 ? 320 : 220); if (r > 0.12) { buzz(30); view.kick(Math.random() * 6.283, 0.16); } else if (r > 0.03 && now - hurtAt > 250) buzz(10); hurtAt = now; break; }
    case 'heal': sfx('heal'); break; case 'potion': sfx('gulp'); break; case 'mana': sfx('gulp_mp'); break; case 'nomana': sfx('nomana'); if (!bot) toast('마력이 모자라요 · 기본 공격으로 채워요'); break; case 'locked': { sfx('ui_deny'); const lv = openLv(pressed); if (!bot) toast(G.st.lv < lv ? `${lv}레벨부터 쓸 수 있어요` : '거점의 스킬 창에서 먼저 배우세요'); break; } case 'down': call('쓰러졌다', '동료가 곁에 오면 일어나요'); sfx('defeat', 0.7); buzz([40, 60, 40]); break; case 'rise': call('다시 일어났다!'); sfx('rise'); break; case 'revive': call('불사조!'); sfx('ult_cutin'); break; case 'phase': call('분노!', '공격이 달라진다'); sfx('boss_charge'); break;
    case 'boss': { const r = REGIONS[w.run!.region]; call(r.boss, `“${BOSS_SAY[w.run!.region]}”`); if (w.boss && !bot && !together.live) { cine = 1.9; view.focus = { x: w.boss.x, z: w.boss.z }; document.body.classList.add('cine'); } sfx('ed_boss'); buzz([30, 60, 30]); bgm('boss'); $('#bossbar').classList.remove('hidden'); $('#bossbar b').textContent = r.boss; break; }
    case 'drop': if (e.loot.kind === 'item' && e.loot.g >= 2) { sfx(['', '', 'gacha_rare', 'ed_hero', 'ed_legend', 'ed_myth'][e.loot.g]); if (e.loot.g === 4) call('전설!', '빛기둥을 따라가세요'); else if (e.loot.set) call('세트!', '빛기둥을 따라가세요'); } break;
    case 'pick': sfx(e.loot.kind === 'gold' ? 'coin' : e.loot.kind === 'orb' ? 'orb' : e.loot.kind === 'item' ? 'loot' + Math.min(4, e.loot.g) : 'charm'); if (e.loot.kind === 'item' && e.loot.g >= 2) toast(`${e.loot.set ? '세트' : GRADES[e.loot.g].n} 장비를 주웠어요`); break;
    case 'cut': sfx('w_light', 1.25, ear(e.x, e.z)); break; case 'warp': sfx('warp', 0.85, ear(e.x, e.z)); break; case 'boom': sfx('b_' + e.elem, 1.1, { ...ear(e.x, e.z), v: 0.7 }); break; case 'zap': sfx('zap', 1, ear(e.x, e.z)); break;
    case 'burst': { const t = e.tell, at = ear(t.x, t.z); if (t.from <= -100) sfx('trap', 1, at); else sfx('b_' + w.foe, t.r > 2 ? 0.9 : 1.2, { ...at, v: t.r > 2 ? 0.8 : 0.5 }); break; } case 'blast': sfx('b_' + w.foe, 0.75, { ...ear(e.tell.x, e.tell.z), v: 1.2 }); sfx('hit_heavy', 0.8); break;
    case 'claw': sfx('claw', 1, ear(e.x, e.z)); break; case 'shoot': sfx('shoot', 1, ear(e.x, e.z)); break; case 'pop': sfx('pop', 1, ear(e.x, e.z)); break; case 'drain': sfx('orb', 0.6, ear(e.x, e.z)); break; case 'pal': sfx('h_' + e.elem, 1.3, { ...ear(e.x, e.z), v: 0.6 }); break; case 'step': sfx(stepSfx()); break; case 'block': sfx('shield'); break;
    case 'seal': sfx('shrine', 1.25, ear(e.x, e.z)); sfx('crit', 0.8); buzz(20); if (e.got < e.need) toast(`봉인석 ${e.got}/${e.need}`); break; // 마지막 하나는 "봉인 해제!" 가 알린다 (둘이 겹치지 않게)
    case 'unseal': call('봉인 해제!', w.floor.boss ? `${josa(REGIONS[w.run!.region].boss)} 깨어난다` : '수문장을 쓰러뜨려라'); sfx('promote'); sfx('boss_appear', 1.3); buzz([20, 40, 20]); break;
    case 'sealed': sfx('ui_deny'); toast(`봉인되어 있어요 · ${sealSay()}`); break;
    case 'curse': if (e.wave === 1) call('저주받은 상자!', '몰려오는 적을 물리쳐라'); sfx('goblin', 0.7); sfx('warp', 0.7); buzz(30); break;
    case 'uncurse': sfx('promote', 1.2); toast('저주가 풀렸어요 · 상자를 열어 보세요'); break;
    case 'gate': sfx('warp', 1.2); break; case 'blade': sfx('trap', 1.3, ear(e.x, e.z)); break;
    case 'chest': sfx('chest'); window.setTimeout(() => sfx('coin'), 260); toast(`${CHESTS[e.v].n}를 열었어요`); if (Math.max(0, ...e.items) >= 3) window.setTimeout(() => sfx('ed_hero'), 250); break;
    case 'shrine': { const s = SHRINES.find((x) => x.id === e.id)!; sfx(e.id === 'well' ? 'well' : 'shrine'); call(s.n, s.d); break; }
    case 'goblin': if (e.how === 'seen') { sfx('goblin'); call(`${GOBLIN.n}!`, '달아나기 전에 잡으세요'); } else if (e.how === 'got') { sfx('record'); sfx('coin'); call('보물을 빼앗았다!', `장비 ${e.items?.length ?? 0}개`); } else toast('고블린이 달아났어요'); break;
    case 'end': comboDirty = false; $('#combo').classList.remove('on'); if (e.won) { call('클리어!'); slowT = Math.max(slowT, 0.7); } else { const r = w.hero.dead; call(r ? '쓰러졌다' : '시간 끝', '', true); document.body.classList.add('down'); } $('#bossbar').classList.add('hidden'); break;
  }
}
/**
 * 사냥 중 경험치 막대와 레벨 업: 층이 끝날 때 서버가 쓰는 것과 같은 함수(killXp · addXp)로 미리 계산해 보여 줄 뿐이다.
 * 레벨 · 능력치 · 점수는 여기서 바뀌지 않고, 층이 끝난 뒤 서버의 결과로 정해진다 (그래서 "층을 마치면 받아요"라고 알린다)
 */
let xpKey = '', lvShown = 0;
function drawXp(): void {
  const run = w.run; if (!run) return; const won = w.done === 'won', key = w.kills.length + (won ? 'w' : ''); if (key === xpKey) return; xpKey = key;
  const st = G.st, now = addXp(st.lv, st.xp, killXp(run, w.floor, w.kills, st.lv, won));
  $('#xpBar i').style.transform = `scaleX(${now.lv >= K.maxLv ? 1 : now.xp / xpNeed(now.lv)})`;
  if (now.lv <= lvShown) return; lvShown = now.lv;
  const f = $('#top .face'); $('b', f).textContent = String(now.lv); f.classList.remove('up'); void f.offsetWidth; f.classList.add('up');
  // 층이 끝나는 순간(클리어!)과 겹치면 큰 글자는 양보한다: 곧 결과 화면이 레벨 업을 알린다
  view.levelUp(w); sfx('ed_levelup'); if (w.done) return;
  call('레벨 업!', `레벨 ${now.lv} · 능력치와 스킬 점수는 층을 마치면 받아요`); flash('#ffe9a8'); buzz([20, 40, 60]);
}
function drawFight(): void {
  const h = w.hero, s = w.stats, hp = Math.ceil(h.hp), run = w.run!;
  const left = run.mode === 'abyss' ? mmss(Math.max(0, K.abyssSec - w.time) * 1000) : '', key = [hp, h.mp | 0, h.shield | 0, w.pots, w.manas, set.hpot, set.mpot, left, ...h.cds.map((c) => Math.ceil(c * 12)), Math.ceil(w.potCd), w.boss?.hp ?? 0, w.weak > 0, h.bless ? h.bless.id + Math.ceil(h.bless.t) : ''].join();
  if (hp > 0 && hp < s.hp * 0.25 && !w.done) sfx('low'); if (key === hudKey) return; hudKey = key; const f = hp / s.hp;
  $('#hpBar i').style.transform = `scaleX(${f})`; $('#hpBar').classList.toggle('sh', h.shield > 0); $('#hpBar span').textContent = `${num(hp)}${h.shield > 0 ? ` +${num(h.shield)}` : ''}`; $('#mpBar i').style.transform = `scaleX(${h.mp / K.maxMp})`; $('#shade').classList.toggle('low', f < 0.3 && !h.dead);
  $('#where').innerHTML = run.mode === 'abyss' ? `${run.floor}층 <span class="${w.time > K.abyssSec - 30 ? 'bad' : 'goldc'}">${left}</span>` : `${run.floor}층`;
  for (let i = 1; i < 5; i++) { const b = $(`#bS${i}`), cd = h.cds[i], max = w.cdOf(i); $('i', b).style.setProperty('--cd', (cd / max) * 100 + '%'); $('b', b).textContent = cd > 0 ? (cd < 1 ? cd.toFixed(1) : String(Math.ceil(cd))) : ''; b.classList.toggle('nomp', h.mp < w.skills[i].mp); }
  const bl = $('#bless'); bl.classList.toggle('hidden', !h.bless); if (h.bless) { const S = SHRINES.find((x) => x.id === h.bless!.id)!; bl.style.setProperty('--c', S.c); bl.innerHTML = `${draw('sh_' + S.id)}<b>${Math.ceil(h.bless.t)}</b>`; bl.setAttribute('aria-label', S.n); }
  $('#bPot b').textContent = String(w.pots); $('#bPot').classList.toggle('off', !w.pots); $('#bPot').classList.toggle('auto', !!set.hpot); $('#bMana b').textContent = String(w.manas); $('#bMana').classList.toggle('off', !w.manas); $('#bMana').classList.toggle('auto', !!set.mpot);
  if (w.boss && w.bossSeen) { $('#bossbar .bar i').style.transform = `scaleX(${Math.max(0, w.boss.hp / w.boss.max)})`; $('#bossbar').classList.toggle('weak', w.weak > 0); }
}
function loop(now: number): void {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; if (document.hidden) return;
  if (scene === 'fight' || scene === 'result') { together.door(scene === 'result' || !!w.done, paused, rushed); if (scene === 'result' || (paused && !together.live)) together.idle(view); else together.before(view); }
  const live = scene === 'fight' && together.live, wait = scene === 'fight' && together.loading, stop = (paused && !live) || (scene === 'town' && !!sheetOpen()) || scene === 'title' || scene === 'result';
  if (!stop) {
    if (scene === 'pick' || talking() || paused || wait) clearInput(); else if (!bot) readKeys();
    if (cine > 0 && (cine -= dt) <= 0) { view.focus = null; document.body.classList.remove('cine'); } slowT = Math.max(0, slowT - dt); if (streak && w.time - streakAt > 3) { streak = 0; $('#combo').classList.remove('on'); } drawGoal(); drawCombo();
    acc += dt * (wait ? 0 : live ? 1 : cine > 0 ? 0 : scene === 'fight' ? pace() * (slowT > 0 ? 0.28 : 1) : 1); let n = 0;
    const most = 6 * pace(); if (G.admin && scene === 'fight' && !live && set.fast > 1) rushed = true; while (acc >= DT && n++ < most) { acc -= DT; if (!paused) { bot?.think(w, inp); if (scene === 'fight') w.autoDrink(inp, set.hpot, set.mpot); } w.step(inp); } if (n >= most) acc = 0;
    if (scene === 'fight') { together.after(view); const evs = w.events; w.events = []; for (const e of evs) onEv(e); impact(); drawXp(); drawFight(); tutor(); if (!tut) fightTip(w); if (w.done) hideTip(); if (w.done && slowT <= 0 && w.endT > (w.done === 'won' ? 1.9 : 2.2) && !saving) { unpop(); if (sheetOpen()) shut(); paused = true; void finish(); } } else { for (const e of w.events) if (e.t === 'step' || e.t === 'swing' || e.t === 'boom') { view.on(e, w); if (e.t === 'step') sfx(stepSfx()); } if (scene === 'town') talk(); }
    w.events.length = 0;
  }
  if (sheetOpen() && scene !== 'title' && !saving && !(view.close && scene === 'town')) return; // 전체 창이 덮고 있으면 그리지 않는다 (가방의 캐릭터 창은 그린다)
  if (scene === 'pick') room(); tickTip();
  // 타격의 멈춤: 그 사이에는 그리지 않아 화면이 맞은 장면에 머문다 (world 는 위에서 평소대로 나아갔다)
  if (holdT > 0 && scene === 'fight' && !stop) { holdT -= dt * 1000; if (holdT > 0) return; holdEnd = now; } else holdT = 0;
  view.render(w, stop && scene !== 'title' ? 0.0001 : dt, near); if (holdNext) { holdT = holdNext; holdNext = 0; }
}
function talk(): void {
  let b: NpcId | null = null, bd = 2.7; for (const s of SPOTS) { const d = Math.hypot(s.x - w.hero.x, s.z + 0.8 - w.hero.z); if (d < bd) { bd = d; b = s.id; } } if (talking()) return;
  if (b !== near) near = b; // 가까이 가도 아래 단추는 띄우지 않는다 (주인 요청): 사람을 직접 누르거나 E · Enter 로 연다
}

// ── 입력 ──
/** 물약 단추를 눌렀는데 마실 수 없을 때: 왜 안 되는지 알려 준다 (다 썼다 · 가득 찼다) */
function noPot(mana: boolean): void {
  if (scene !== 'fight' || paused || w.done || w.hero.dead) return; const left = mana ? w.manas : w.pots, full = mana ? w.hero.mp >= K.maxMp : w.hero.hp >= w.stats.hp;
  if (!left) { sfx('ui_deny'); toast(`${mana ? '마나' : '체력'} 물약을 다 썼어요 · 한 층에 ${mana ? K.manas : K.potions}개`); } else if (full) toast(mana ? '마력이 가득해요' : '체력이 가득해요');
}
function clearInput(): void { inp.mx = inp.mz = 0; inp.attack = false; inp.skill = 0; inp.potion = inp.mana = false; inp.aim = null; keys.clear(); atkId = -1; stickId = -1; mouse = false; $('#stick').classList.add('hidden'); }
let stickId = -1, atkId = -1, sx = 0, sy = 0, mouse = false, mpos = { x: 0, y: 0 };
function readKeys(): void {
  const down = (a: Act): number => (keysNow()[a].some((c) => keys.has(c)) ? 1 : 0);
  if (stickId < 0) { inp.mx = down('r') - down('l'); inp.mz = down('d') - down('u'); }
  inp.attack = scene === 'fight' && (atkId >= 0 || mouse || !!down('atk')); inp.aim = mouse ? view.ground(mpos.x, mpos.y) : null;
}
function bindInput(): void {
  const t = $('#touch'), st = $('#stick'), nub = $('i', st);
  t.addEventListener('pointerdown', (e) => {
    if (paused || scene === 'pick') return; e.preventDefault(); mpos = { x: e.clientX, y: e.clientY };
    if (scene === 'fight') { const g = view.ground(e.clientX, e.clientY), l = w.loot.filter((x) => !x.want && x.kind === 'item' && Math.hypot(x.x - g.x, x.z - g.z) < 1.3)[0]; if (l) { l.want = l.tap = true; sfx('tap'); return; } }
    if (scene === 'town') { const g = view.ground(e.clientX, e.clientY + 20), s = SPOTS.find((q) => Math.hypot(q.x - g.x, q.z - g.z) < 1.5); if (s) { tapSpot = { id: s.id, x: e.clientX, y: e.clientY, p: e.pointerId }; } }
    if (e.pointerType === 'mouse' && scene === 'fight') { if (e.button === 0) mouse = true; return; }
    if (stickId >= 0 || (scene === 'fight' && e.clientX > innerWidth * 0.62)) return;
    stickId = e.pointerId; try { t.setPointerCapture(stickId); } catch { /* 이미 뗀 손가락 */ } sx = e.clientX; sy = e.clientY; st.style.left = sx + 'px'; st.style.top = sy + 'px'; nub.style.transform = ''; st.classList.remove('hidden');
  });
  let tapSpot: { id: NpcId; x: number; y: number; p: number } | null = null;
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') mpos = { x: e.clientX, y: e.clientY }; if (e.pointerId !== stickId) return;
    let dx = e.clientX - sx, dy = e.clientY - sy; const d = Math.hypot(dx, dy), R = 46;
    // 손가락이 멀어지면 스틱이 따라온다 (방향을 바로 바꿀 수 있게)
    if (d > R) { sx += dx * (1 - R / d); sy += dy * (1 - R / d); st.style.left = sx + 'px'; st.style.top = sy + 'px'; dx *= R / d; dy *= R / d; }
    nub.style.transform = `translate(${dx}px,${dy}px)`; const m = Math.min(1, Math.hypot(dx, dy) / 30), a = Math.atan2(dx, dy); inp.mx = m < 0.2 ? 0 : Math.sin(a) * m; inp.mz = m < 0.2 ? 0 : Math.cos(a) * m;
  });
  const up = (e: PointerEvent) => { if (tapSpot && e.pointerId === tapSpot.p) { const s = tapSpot; tapSpot = null; if (e.type === 'pointerup' && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 12 && scene === 'town') { stickId = -1; inp.mx = inp.mz = 0; st.classList.add('hidden'); meet(s.id); return; } } if (e.pointerId === stickId) { stickId = -1; inp.mx = inp.mz = 0; st.classList.add('hidden'); } if (e.pointerId === atkId) atkId = -1; if (e.pointerType === 'mouse') mouse = false; };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  const press = (id: string, f: (e: PointerEvent) => void) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); f(e); });
  press('#bAtk', (e) => { atkId = e.pointerId; w.hero.queued = true; }); for (const i of [1, 2, 3, 4]) press(`#bS${i}`, () => { inp.skill = pressed = i; }); press('#bPot', () => { inp.potion = true; noPot(false); }); press('#bMana', () => { inp.mana = true; noPot(true); });
  // 화면 읽기 · 키보드로 단추를 누른 때
  for (const i of [1, 2, 3, 4]) $(`#bS${i}`).addEventListener('click', (e) => { if (!e.detail) inp.skill = pressed = i; }); $('#bAtk').addEventListener('click', (e) => { if (!e.detail) w.hero.queued = true; }); $('#bPot').addEventListener('click', (e) => { if (!e.detail) inp.potion = true; }); $('#bMana').addEventListener('click', (e) => { if (!e.detail) inp.mana = true; });
  addEventListener('pointerdown', arm, true); addEventListener('popstate', () => { if (!backOut()) history.go(-depth() - 1); });
  markKeys();
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { backOut(); return; } if (sheetOpen() || e.ctrlKey || e.metaKey) return;
    const a = actOf(e.code), free = document.activeElement === document.body; if (a) $('#fight').dataset.keyed = '';
    if (e.code.startsWith('Arrow') || e.code === 'Space' || (a && (scene === 'fight' || (scene === 'town' && free)))) e.preventDefault(); // 고른 키가 브라우저의 일(칸 옮기기 · 찾기 · 굴리기)을 하지 않게
    keys.add(e.code); if (e.repeat || !a) return; if (a[0] === 's') inp.skill = pressed = Number(a[1]); if (a === 'pot') { inp.potion = true; noPot(false); } if (a === 'mana' && scene === 'fight') { inp.mana = true; noPot(true); }
    if (scene === 'town' && (a === 'use' || a === 'mana') && near && free) meet(near); // 거점에서는 물약을 안 마시므로 마나 물약 키로도 말을 건다 (처음 값 E)
  });
  addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); mouse = false; }); addEventListener('contextmenu', (e) => e.preventDefault());
}
