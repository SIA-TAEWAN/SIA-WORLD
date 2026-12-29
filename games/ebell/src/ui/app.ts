/**
 * 게임 본체: 시작 화면 → 구역(걷기 · 싸움 · 탐색 · 대화) → 엔딩.
 * 싸움 규칙은 sim/world.ts, 이야기 규칙은 game/state.ts 에 있고 여기는 그 둘을 화면에 잇는다.
 */
import { sfx } from '../../../edungeon/src/sfx';
import { AFTER_ALL, CHAPTERS, ENDINGS, HIDDEN, NOTES, SIDES, ZONES, chapterOf, sceneOf, zoneOf } from '../data/index.ts';
import { ACCS } from '../data/items.ts';
import { PEOPLE } from '../data/people.ts';
import { BOSS, FOE, ROLE } from '../data/foes.ts';
import { ELEM_NAME, KNIGHT } from '../data/knights.ts';
import { KNIGHTS, type BossId, type Face, type KnightId, type Say, type Scene, type Thing, type Zone } from '../data/types.ts';
import { Play, allSides, apply, buyPotion, canRingAlone, chapterDone, clearZone, endingAtBell, finish, fitParty, fixSave, hiddenOpen, mapOpen, mapZones, members, metPerson, newSave, nextZone, ok, partyFor, potionCost, prevZone, rushNote, rushOpen, rushRest, rushZones, RUSH_POTIONS, clock, sceneKey, setParty, sideCount, sideStep, sidesNow, talkOf, thingsOf, upgrade, wear, type Out, type Placed, type Save } from '../game/state.ts';
import { ERA } from '../gfx/stage.ts';
import { TILTS, View, loading, type Standee } from '../gfx/view.ts';
import { AUTO_SLOT, SLOTS, type Api, type Info } from '../net/api.ts';
import { enterLandscape, worldHome, type SoundModule } from '../net/world.ts';
import { blipLog, hushBlip, setTalkBlip, shownAt, talkBlip } from './blip.ts';
import { DIFF, GAUGE, MAX_PLUS, MAX_POTION, upCost, type Diff } from '../sim/rules.ts';
import { SWAP_CD, World, type Ev, type Mob } from '../sim/world.ts';
import { CG, accPic, backPic, btnPic, elemIcon, esc, folkOf, icon, mug, portrait, scenePic, skillIcon, stand } from './art.ts';
import { foley, initFoley, tone, warmFoley } from './foley.ts';
import { BTN_ACT, Controls } from './input.ts';
import { ACTS, ACT_NAME, SLOTS_PER_ACT, baseKeys, bindKey, canBind, dropKey, fixKeys, keyName, moveNames, type Act, type Keys } from './keys.ts';

const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const show = (el: HTMLElement, on = true): void => { el.classList.toggle('hidden', !on); };
const FACE: Record<Face, string> = { calm: '', smile: '😊', angry: '💢', sad: '💧', shock: '❗' };
const STEP = 1 / 60;
/** 이름 뒤의 조사: 받침이 있으면 a, 없으면 b ('로'는 ㄹ 받침도 b) */
const josa = (n: string, a: string, b: string): string => { const t = (n.charCodeAt(n.length - 1) - 0xac00) % 28; return n + (t && !(b === '로' && t === 8) ? a : b); };
interface Ctx { api: Api; info: Info; sound: SoundModule | null; openRanking: () => void; admin: boolean }
/** calm 화면 흔들림 · 번쩍임 줄이기 · buzz 진동 · big 글자 크게 (대사 · 메뉴) · auto 대화 자동 넘김 · pad 조작 버튼 크기 · padX 좌우 위치 · padY 높이 (모두 0 … 2) */
interface Settings { gfx: 'auto' | 0 | 1 | 2 | 3; /** 카메라 각도: 0 위에서 · 1 보통 · 2 옆에서 (view.ts 의 TILTS) */ cam: 0 | 1 | 2; calm: boolean; buzz: boolean; big: boolean; auto: boolean; /** 대사 소리 (글자가 찍힐 때의 '또또또') */ blip: boolean; pad: 0 | 1 | 2; padX: 0 | 1 | 2; padY: 0 | 1 | 2 }
/** 조작 버튼: 크기(배) · 오른쪽 끝에서 안쪽으로(rem) · 아래에서 위로(rem). 가장 큰 조합도 568×320 에서 메뉴 버튼 · 연타 수와 겹치지 않는다 */
const PAD_SIZE = [0.86, 1, 1.15], PAD_X = [0, 1.4, 2.8], PAD_Y = [0, 1.2, 2.4];
/** 처음 한 번씩만 보여 주는 조작 안내 (버튼이 빛나고 한 줄). 위에서부터 먼저 */
/** 배경음: main 지금의 루멘 · 시작 화면 / past 100년 전 / future 재의 시대 / still 시간이 멈춘 곳 / boss 보스 / last 마지막 보스 / end 엔딩 */
type Tune = 'main' | 'past' | 'future' | 'still' | 'boss' | 'last' | 'end';
const tuneOf = (z: Zone, battle: boolean): Tune => (z.kind === 'boss' && battle ? (z.boss === 'mu' ? 'last' : 'boss') : z.things?.some((q) => q.still) ? 'still' : z.era === 'past' ? 'past' : z.era === 'future' ? 'future' : 'main');
/** 발소리가 달라지는 바닥: 돌 · 나무(비공정 갑판) · 쇠(하늘 요새) · 물(수로) · 재(폐허 · 화산 · 재의 시대) */
const floorOf = (z: Zone): string => (z.theme === 'sewer' ? 'water' : z.theme === 'airship' ? 'wood' : z.theme === 'skyfort' ? 'metal' : z.theme === 'ruin' || z.theme === 'volcano' || z.theme === 'crater' || z.era === 'future' ? 'ash' : 'stone');
/** 기사마다 다른 타격음 (무기): 장검 · 창 · 쌍검 · 망치 · 지팡이 · 활 */
const WEAPON_HIT: Record<KnightId, string> = { kai: 'sword', rina: 'spear', silphy: 'dagger', gron: 'hammer', belion: 'staff', serael: 'bow' };
/** 한 걸음의 길이 (칸) */
const STRIDE = 1.7;
const HINTS = ['move', 'use', 'potion', 'atk', 'dive', 'gauge', 'swap', 'slide', 'skill', 'lock'] as const;
type Hint = (typeof HINTS)[number];

export function startApp(ctx: Ctx): void {
  const view = new View($<HTMLCanvasElement>('#game'), $<HTMLCanvasElement>('#hud'));
  const ctl = new Controls($('#touch'), $('#stick'), { bAtk: $('#bAtk'), bJump: $('#bJump'), bSwap: $('#bSwap'), bS1: $('#bS1'), bS2: $('#bS2'), bPot: $('#bPot') });
  /** 컴퓨터 키 (기기에 기억: ebell:keys) */
  let keys: Keys = baseKeys(); try { keys = fixKeys(JSON.parse(localStorage.getItem('ebell:keys') ?? 'null')); } catch { /* 처음 */ }
  const useKeys = (): void => { ctl.setKeys(keys); for (const [id, a] of Object.entries(BTN_ACT)) $('#' + id).dataset.key = keyName(keys[a][0], true); };
  const keepKeys = (k: Keys): void => { keys = k; try { localStorage.setItem('ebell:keys', JSON.stringify(k)); } catch { /* 무시 */ } useKeys(); };
  useKeys();
  const set: Settings = { gfx: 'auto', cam: 2, calm: false, buzz: true, big: false, auto: false, blip: true, pad: 1, padX: 0, padY: 0 };
  try { const v = JSON.parse(localStorage.getItem('ebell:set') ?? 'null'); if (v && typeof v === 'object') { if (v.gfx === 'auto' || [0, 1, 2, 3].includes(v.gfx)) set.gfx = v.gfx; for (const k of ['calm', 'buzz', 'big', 'auto', 'blip'] as const) if (typeof v[k] === 'boolean') set[k] = v[k]; for (const k of ['pad', 'padX', 'padY', 'cam'] as const) if (v[k] === 0 || v[k] === 1 || v[k] === 2) set[k] = v[k]; } } catch { /* 처음 */ }
  /** 설정을 화면에 반영한다 (화질은 바뀌었을 때만: 다시 맞추느라 한 번 덜컥한다) */
  const useSet = (gfx = false): void => { if (gfx) view.setLevel(set.gfx === 'auto' ? 0 : set.gfx, set.gfx === 'auto'); view.setCalm(set.calm); setTalkBlip(set.blip); view.setTilt(TILTS[set.cam]); document.body.classList.toggle('calm', set.calm); document.body.classList.toggle('bigtext', set.big); const rs = document.documentElement.style; rs.setProperty('--ps', String(PAD_SIZE[set.pad])); rs.setProperty('--px', PAD_X[set.padX] + 'rem'); rs.setProperty('--py', PAD_Y[set.padY] + 'rem'); const a = document.querySelector('#dAuto'); a?.classList.toggle('on', set.auto); a?.setAttribute('aria-pressed', String(set.auto)); };
  const keepSet = (gfx = false): void => { try { localStorage.setItem('ebell:set', JSON.stringify(set)); } catch { /* 무시 */ } useSet(gfx); };
  useSet(true);
  if (import.meta.env.DEV) (window as unknown as { __ebellBlips?: unknown }).__ebellBlips = blipLog; // 개발 서버에서만: 대사 소리 기록을 들여다본다
  /** v 크기 (빌려 쓰는 원소의 심연 소리를 이 게임에서만 작게 · 낮게 틀 때) */
  const snd = (n: string, rate = 1, v = 1): void => { try { sfx(n, rate, { v }); } catch { /* 소리 없이 */ } };
  /** 진동 (되는 기기에서만 — 아이폰 브라우저는 안 된다). 설정에서 끌 수 있다 */
  const buzz = (ms: number | number[]): void => { if (!set.buzz) return; try { navigator.vibrate?.(ms); } catch { /* 없는 기기 */ } };
  /** 곡은 shared/audio/bgm/ebell/ 에 있다: main.mp3 · boss.mp3, 그 밖의 곡은 <곡>/main.mp3 (공용 재생기가 '<게임>/main.mp3' 만 찾기 때문). 없는 곡은 main · boss 로, 전용 곡이 하나도 없으면 원소의 심연 곡으로 */
  const bgm = (s: Tune): void => { const boss = s === 'boss' || s === 'last'; if (!__OWN_BGM__) ctx.sound?.playBgm('edungeon', boss ? 'boss' : 'main'); else if (s !== 'main' && s !== 'boss' && __BGM_KEYS__.includes(s)) ctx.sound?.playBgm('ebell/' + s, 'main'); else ctx.sound?.playBgm('ebell', boss ? 'boss' : 'main'); };
  initFoley(ctx.sound);
  // 화면 연출이 알려 주는 순간의 소리 · 진동 (회피 · 마지막 적 · 약점 · 크게 닿은 스킬)
  view.onCue = (c) => { if (c === 'dodge') { tone('dodge'); buzz(18); } else if (c === 'final') { tone('final'); buzz([22, 40, 45]); } else if (c === 'crit') { tone('crit'); buzz(22); } else { tone('heavy', 0.8, 0.9); buzz(20); } };

  let S: Save | null = null, slot = 0, W: World | null = null, Z: Zone | null = null, placed: Placed[] = [], near: Placed | null = null;
  let run: string | null = null, runT = 0, challenge = false, back: string | null = null, entered: Save | null = null;
  /** 보스 연속 도전: 차례 · 지금 몇 번째(0부터) · 여기까지 걸린 시간 · 이어 갈 체력(가득 = 1) · 남은 물약 */
  let rush: { list: string[]; i: number; secs: number; hp: Partial<Record<KnightId, number>>; potions: number } | null = null;
  let fight: Placed | null = null, barks: number[] = [], barkQ: Say[] = [], barkT = 0, leaving = false, busy = 0, acc = 0, last = 0, shownBoss = '';
  /** 구역에 들어선 때 (0 = 다 받았다). 그림 · 모델을 받는 동안은 화면을 가리고 싸움을 세워 둔다 (길어도 6초) */
  let waitT = 0, /** 보스를 쓰러뜨리고 정산을 기다리는 중 */ settling = false, /** 쓰러진 뒤 편성 · 장비를 고치는 중 (메뉴를 닫으면 다시 도전한다) */ regroup = false, menuAt: [gold: number, ore: number] = [0, 0], /** 서버에 보낸 마지막 끝내기 */ fin: Promise<unknown> = Promise.resolve(); const elLoad = $('#load');
  /** 대화 · 창이 떠 있으면 세상은 멈춘다 */
  const paused = (): boolean => busy > 0 || !W || !Z || waitT > 0 || view.lost;

  /** 조금 뒤에, 그때도 같은 싸움이고 떠 있는 창이 없을 때 한다 (창이 있으면 닫힐 때까지 기다린다) */
  const soon = (ms: number, f: () => void): void => { const w = W; const go = (): void => { if (W !== w || !w) return; if (busy > 0) setTimeout(go, 200); else f(); }; setTimeout(go, ms); };
  // ── 알림 ──
  const toast = (s: string, cls = ''): void => { const d = document.createElement('div'); d.textContent = s; if (cls) d.className = cls; $('#toasts').append(d); setTimeout(() => d.remove(), 3000); while ($('#toasts').childElementCount > 5) $('#toasts').firstElementChild!.remove(); };
  /** 안 되는 일: 짧은 소리와 한 줄 (연달아 눌러도 한 번만) */
  let denyAt = 0; const deny = (s: string): void => { const now = performance.now(); if (now - denyAt < 1600) return; denyAt = now; snd('ui_deny'); toast(s); };
  const toasts = (o: Out): void => { const up = o.toast.some((t) => t.startsWith('레벨 ')); for (const t of o.toast) toast(t.startsWith('레벨 ') ? `레벨 업! ${t}` : t, t.startsWith('레벨 ') || t.endsWith('합류!') ? 'up' : ''); if (up) { snd('levelup'); snd('up_ok'); } else if (o.toast.length) snd('loot1'); };
  const banner = (small: string, big: string): void => { const b = $('#banner'); b.innerHTML = `<small>${esc(small)}</small><b>${esc(big)}</b>`; show(b, false); void b.offsetWidth; show(b); setTimeout(() => show(b, false), 2600); };

  // ── 조작 안내 ── 설명 창 대신, 필요한 순간에 버튼이 빛나고 한 줄만 보인다. 한 번 해 보면 다시 나오지 않는다 (기기에 적어 둔다)
  const seen = new Set<string>(); try { for (const k of JSON.parse(localStorage.getItem('ebell:hint') ?? '[]') as unknown[]) seen.add(String(k)); } catch { /* 처음 */ }
  const keepHints = (): void => { try { localStorage.setItem('ebell:hint', JSON.stringify([...seen])); } catch { /* 무시 */ } };
  const elHint = $('#hint'), keyOf = (id: string): string => (document.body.classList.contains('keys') ? ` (${keyName(keys[BTN_ACT[id]][0])} 키)` : '');
  const HINT: Record<Hint, { btn?: string; text: () => string; when: (w: World) => boolean }> = {
    move: { text: () => (document.body.classList.contains('keys') ? `움직이기: ${moveNames(keys)}` : '화면 왼쪽을 누른 채 끌면 움직여요'), when: () => true },
    use: { btn: 'bUse', text: () => `가까이 가면 뜨는 버튼으로 말을 걸고 살펴봐요${keyOf('bUse')}`, when: () => !!near },
    potion: { btn: 'bPot', text: () => `체력이 줄었어요. 물약으로 채워요${keyOf('bPot')}`, when: (w) => w.potions > 0 && !w.me.down && w.me.hp < w.me.max * 0.5 },
    atk: { btn: 'bAtk', text: () => `공격을 이어서 누르면 세 번 베요${keyOf('bAtk')}`, when: (w) => foesUp(w) },
    dive: { btn: 'bJump', text: () => '점프한 뒤 스틱을 놓고 공격 = 내려베기. 방패를 깨요', when: (w) => w.mobs.some((m) => !m.dead && m.role === 'shield' && m.shieldOff <= 0) },
    gauge: { btn: 'bSwap', text: () => `교대 게이지가 가득! 지금 교대하면 교대 기술이 나가요${keyOf('bSwap')}`, when: (w) => foesUp(w) && w.gauge >= GAUGE && w.swapCd <= 0 && w.party.some((m, i) => i !== w.cur && !m.down) },
    swap: { btn: 'bSwap', text: () => `교대하면 쉬는 기사가 체력을 회복해요${keyOf('bSwap')}`, when: (w) => foesUp(w) && w.swapCd <= 0 && w.party.some((m, i) => i !== w.cur && !m.down) },
    slide: { btn: 'bJump', text: () => '점프한 뒤 스틱을 밀며 공격 = 슬라이딩. 피하면서 베요', when: (w) => foesUp(w) && seen.has('dive') },
    skill: { btn: 'bS1', text: () => `스킬은 세지만, 쓰고 나면 다시 찰 때까지 기다려요${keyOf('bS1')}`, when: (w) => foesUp(w) && seen.has('atk') && w.me.cd[0] <= 0 },
    lock: { text: () => (document.body.classList.contains('keys') ? `${keyName(keys.lock[0])} 키를 누르면 가까운 적에게 조준을 고정해요. 다시 누르면 풀려요` : '적을 누르면 그 적에게 조준을 고정해요. 다시 누르면 풀려요'), when: (w) => seen.has('skill') && !w.target && w.mobs.filter((m) => !m.dead && m.bornT <= 0).length >= 2 },
  };
  const foesUp = (w: World): boolean => w.mobs.some((m) => !m.dead && m.bornT <= 0);
  /** 이름을 알린 보스 */
  let hiBoss: unknown = null;
  let hint: Hint | null = null, hintT = 0, hintGap = 0, walked = 0;
  const hintOff = (): void => { if (!hint) return; const b = HINT[hint].btn; if (b) $('#' + b).classList.remove('glow'); hint = null; show(elHint, false); hintGap = 1.2; };
  /** 그 동작을 해 봤다 → 다시 안 보여 준다 */
  const hintDone = (k: Hint): void => { if (seen.has(k)) return; seen.add(k); keepHints(); if (hint === k) hintOff(); };
  function hints(w: World, dt: number): void {
    if (challenge) { hintOff(); return; }
    if (hint) { // 때가 지나면 접는다 (움직이기만은 해 볼 때까지). 12초를 본 것은 본 것으로 친다
      hintT += dt; if (!HINT[hint].when(w)) hintOff(); else if (hint !== 'move' && hintT > 12) hintDone(hint); return;
    }
    if ((hintGap -= dt) > 0) return; const k = HINTS.find((q) => !seen.has(q) && HINT[q].when(w)); if (!k) return;
    hint = k; hintT = 0; elHint.textContent = HINT[k].text(); show(elHint); const b = HINT[k].btn; if (b) $('#' + b).classList.add('glow');
  }

  // ── 저장 ──
  async function keep(to = slot, data: Save | null = S): Promise<boolean> { if (!data) return false; try { await ctx.api.save(to, data); ctx.info.slots[to] = JSON.parse(JSON.stringify(data)); ctx.info.times[to] = new Date().toISOString(); return true; } catch { return false; } }
  const toTitle = (): void => { void keep().then((good) => { title(); if (!good) toast('저장하지 못했어요. 연결을 확인해 주세요'); }); };
  const autosave = (): void => { void keep().then((good) => { if (!good) toast('저장하지 못했어요. 연결을 확인해 주세요'); }); };

  // ── 대화 ──
  const dlg = $('#dlg'), dCg = $('#dlg .cg'), dFace = $('#dlg .face'), dWho = $('#dlg .who'), dTxt = $('#dlg .txt'), dOpts = $('#dlg .opts'), dMore = $('#dlg .more');
  let talk: { p: Play; done: (o: Out) => void; /** 지금 말하는 사람 (대사 소리의 높낮이) */ who: string; full: string; shown: number; t: number; ask: boolean; skipText: string; /** 잿빛 기사가 투구를 벗었다 */ bare: boolean; /** 이 장면의 그림 (아직 안 깔았으면) */ cg: [string, string, number?] | null } | null = null;
  /** 대화 그림은 장면을 틀 때 미리 받아 둔다 (말할 때 받으면 한 박자 늦게 선다) */
  const faces = new Map<string, HTMLImageElement>();
  const faceImg = (src: string): HTMLImageElement => { let im = faces.get(src); if (!im) { im = new Image(); im.alt = ''; im.draggable = false; im.decoding = 'async'; im.src = src; faces.set(src, im); } return im; };
  const warmFaces = (v: unknown, bare: boolean): void => { if (Array.isArray(v)) { if (v.length === 3 && v.every((x) => typeof x === 'string')) { const st = stand(v[0] as string, v[1] as string, bare, Z?.era); if (st) faceImg(st.src); } else for (const x of v) warmFaces(x, bare); } else if (v && typeof v === 'object') for (const x of Object.values(v)) warmFaces(x, bare); };
  const whoName = (w: string): string => (w in KNIGHT ? KNIGHT[w as KnightId].name : w === 'ashen' ? '잿빛 기사' : w);
  /** 자동 넘김: 글이 다 나온 뒤 글 길이만큼 기다렸다 넘긴다. 길게 누르면(0.45초) 손을 뗄 때까지 빨리 넘긴다 — 고르기 앞에서는 둘 다 선다 */
  let autoT = 0, holdT = -1, held = false, fastT = 0; const popEl = $('#pop');
  function talkTime(dt: number): void {
    const t = talk; if (!t || t.ask || !popEl.classList.contains('hidden')) return;
    if (holdT >= 0) { holdT += dt; if (holdT > 0.45) { held = true; if ((fastT -= dt) <= 0) { fastT = 0.1; advance(); } } }
    else if (set.auto && t.shown >= t.full.length && (autoT += dt) > 1.2 + t.full.length * 0.07) advance();
  }
  function line(say: Say): void {
    const [who, face, text] = say, narr = who === 'narr', t = talk!; view.talking = who === W?.me.id; view.speaker = !narr && who !== 'ashen' && !(who in KNIGHT) ? (placed.find((q) => q.thing.t === 'npc' && q.thing.name === who) ?? (near?.thing.t === 'npc' ? near : null))?.key ?? null : null; show($('#bUse'), false); if (narr && text.includes('투구 아래')) t.bare = true;
    if (t.cg && text.includes(t.cg[1])) { const src = scenePic(t.cg[0]); if (src) { dCg.style.backgroundImage = `url("${src}")`; dCg.style.backgroundPositionY = `${t.cg[2] ?? 30}%`; show(dCg); dlg.classList.add('cgon'); } t.cg = null; }
    const st = stand(who, face, t.bare, Z?.era), was = dFace.dataset.who; dlg.classList.toggle('narr', narr); dlg.classList.toggle('left', !!st?.left); dWho.textContent = whoName(who);
    dFace.className = 'face' + (narr ? ' none' : st ? ' pic' + (st.low ? ' low' : '') : ''); dFace.dataset.who = who; dFace.dataset.face = st?.face ? '' : FACE[face] ?? '';
    // 그림이 바뀌면 새 img 로 갈아 끼운다: 같은 img 의 src 만 바꾸면 새 그림을 받는 동안 앞사람이 그 자리에 서 있다
    if (st) { if (dFace.querySelector('img')?.getAttribute('src') !== st.src) { const im = faceImg(st.src); if (!im.complete) { im.style.visibility = 'hidden'; im.addEventListener('load', () => { im.style.visibility = ''; }, { once: true }); } dFace.replaceChildren(im); } void dFace.offsetWidth; dFace.classList.add(was === who ? 'nod' : 'in'); }
    else if (!narr) dFace.innerHTML = `<span>${esc(whoName(who).slice(0, 1))}</span>`;
    hushBlip(); t.who = who; t.full = text; t.shown = 0; t.t = 0; autoT = 0; dTxt.textContent = ''; show(dMore, false);
  }
  function advance(): void {
    const t = talk; if (!t || t.ask) return; if (t.shown < t.full.length) { hushBlip(); t.shown = t.full.length; dTxt.textContent = t.full; show(dMore); return; }
    step(t.p.next());
  }
  function step(b: ReturnType<Play['next']>): void {
    const t = talk!; if (b.t === 'say') { show(dOpts, false); line(b.say); snd('tap'); return; }
    if (b.t === 'ask') {
      t.ask = true; show(dMore, false); dOpts.innerHTML = `<p>${esc(b.ask)}</p>${b.warn ? '<p class="warn">되돌릴 수 없는 선택이에요. 지금 상태를 따로 저장해 둡니다.</p>' : ''}` + b.opts.map((o, i) => `<button class="btn" type="button" data-i="${i}">${esc(o.text)}</button>`).join(''); show(dOpts);
      if (b.warn) void keep(AUTO_SLOT, entered ?? S); // 이 구역에 들어올 때의 상태 = 선택 직전
      dOpts.querySelectorAll<HTMLButtonElement>('button').forEach((el) => el.addEventListener('click', () => { t.ask = false; show(dOpts, false); t.p.choose(Number(el.dataset.i)); step(t.p.next()); }));
      return;
    }
    hushBlip(); talk = null; view.talking = false; view.speaker = null; show($('#bUse'), !!near); show(dlg, false); show(dCg, false); dlg.classList.remove('cgon'); busy--; ctl.clear(); t.done(t.p.out);
  }
  /** 장면을 튼다. 끝나면 done (얻은 것 · 엔딩이 담겨 있다) */
  function playScene(sc: Scene | undefined, done: (o: Out) => void, key = ''): void {
    if (!sc || !S) { done({ toast: [] }); return; }
    // 물약 수는 싸움(W)이 들고 있다: 장면이 주는 물약이 사라지지 않게 앞뒤로 맞춘다
    const live = !!W && !challenge; if (live) S.potions = W!.potions; const fin = done; done = (o) => { if (live && W && S) W.potions = S.potions; fin(o); };
    const p = new Play(S, sc, () => W?.me.id ?? S!.party[0]); talk = { p, done, who: 'narr', full: '', shown: 0, t: 0, ask: false, skipText: sc.skip, bare: S.cleared.includes('5-6'), cg: CG[key] ?? null }; dFace.dataset.who = ''; dFace.replaceChildren(); dFace.className = 'face none'; warmFaces(sc.steps, talk.bare); show(dCg, false); dlg.classList.remove('cgon'); busy++; ctl.clear(); show(dlg); step(p.next());
  }
  const sayLines = (lines: Say[] | undefined, done: () => void, key = ''): void => { if (!lines?.length) done(); else playScene({ skip: '', steps: lines }, () => done(), key); };
  dlg.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) return; if (held) { held = false; return; } advance(); });
  dlg.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button')) { holdT = 0; held = false; fastT = 0; } });
  for (const n of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(n, () => { holdT = -1; });
  $('#dAuto').addEventListener('click', () => { set.auto = !set.auto; autoT = 0; keepSet(); toast(set.auto ? '대화 자동 넘김: 켬' : '대화 자동 넘김: 끔'); });
  $('#dSkip').addEventListener('click', () => { const t = talk; if (!t || t.ask) return; hushBlip(); if (t.skipText) toast(t.skipText); step(t.p.skip()); });
  $('#dLog').addEventListener('click', () => { const t = talk; if (!t) return; popup('지난 대사', t.p.log.map(([w, , x]) => `<p>${w === 'narr' ? '' : `<b class="gold">${esc(whoName(w))}</b> `}${esc(x)}</p>`).join('') || '<p class="dim">아직 없어요</p>', [['닫기', () => undefined]]); });
  ctl.onAny = () => { if (talk && $('#pop').classList.contains('hidden')) advance(); };

  /** 장 표지: 장의 첫 구역에 처음 들어올 때 그림과 제목을 잠깐 보여 준다 (누르면 바로 넘어간다) */
  function chapterCard(n: number, then: () => void): void {
    const ch = CHAPTERS.find((q) => q.n === n); if (!ch) { then(); return; } cover(scenePic('ch' + n), `${n}장`, ch.name, ch.blurb, then);
  }
  /** 그림 한 장을 화면 가득 깔고 제목을 보여 준다 (장 표지 · 보스 연속 도전 입구). 그림이 없으면 바로 넘어간다 */
  function cover(src: string | null, small: string, big: string, text: string, then: () => void): void {
    const el = $('#card'); if (!src) { then(); return; }
    el.style.backgroundImage = `url("${src}")`; el.querySelector('small')!.textContent = small; el.querySelector('b')!.textContent = big; el.querySelector('p')!.textContent = text; el.classList.remove('out'); show(el); busy++; snd('ui_open');
    let gone = false; const go = (): void => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => { show(el, false); busy--; then(); }, 450); };
    setTimeout(() => { el.onclick = go; }, 600); setTimeout(go, 4200);
  }

  // ── 작은 창 ──
  function popup(title: string, html: string, btns: [string, () => void, string?][]): void {
    const p = $('#pop'); busy++; ctl.clear();
    p.innerHTML = `<div class="win small"><header><h2>${esc(title)}</h2></header><div class="body">${html}</div><div class="row" style="padding:.6em">${btns.map(([t, , c], i) => `<button class="btn ${c ?? ''}" type="button" data-i="${i}">${esc(t)}</button>`).join('')}</div></div>`; show(p);
    p.querySelectorAll<HTMLButtonElement>('.row > button').forEach((el) => el.addEventListener('click', () => { show(p, false); busy--; btns[Number(el.dataset.i)][1](); }));
  }

  // ── 컴퓨터 키 설정 ── 칸을 누르고 새 키를 누른다. 다른 동작이 쓰던 키면 서로 바꾼다 (keys.ts)
  function keysWin(then: () => void = () => undefined, note = ''): void {
    let at: { act: Act; slot: number } | null = null;
    const stop = (): void => { at = null; removeEventListener('keydown', grab, true); };
    const grab = (e: KeyboardEvent): void => {
      e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat || !at) return; const { act, slot } = at;
      if (e.code === 'Escape') { note = ''; stop(); draw(); return; }
      if (e.code === 'Backspace' || e.code === 'Delete') { const one = keys[act].length < 2 && slot < keys[act].length; note = one ? `${ACT_NAME[act]}에는 키가 하나는 있어야 해요` : ''; keepKeys(dropKey(keys, act, slot)); stop(); draw(); return; }
      if (!canBind(e.code)) { note = '이 키는 컴퓨터나 브라우저가 쓰는 키라 넣을 수 없어요. 다른 키를 눌러 주세요'; draw(); return; }
      const swap = slot < keys[act].length, r = bindKey(keys, act, slot, e.code), n = keyName(e.code);
      if (!r.ok) { note = `${n} 키는 ${ACT_NAME[r.from!]}의 하나뿐인 키예요. 다른 키를 눌러 주세요`; draw(); return; }
      note = r.from ? (swap ? `${n} 키를 쓰던 ${ACT_NAME[r.from]}에는 여기 있던 키를 넣었어요` : `${n} 키를 ${ACT_NAME[r.from]}에서 가져왔어요`) : ''; keepKeys(r.keys); stop(); draw();
    };
    const draw = (): void => {
      const box = $('#pop .keyset'), line = $('#pop .keynote'); line.textContent = at ? note || `${ACT_NAME[at.act]}: 새 키를 누르세요 (지우기 Backspace · 그만두기 Esc)` : note || '바꿀 칸을 누른 뒤 새 키를 누르세요. 이 기기에 기억합니다.'; line.classList.toggle('gold', !!at || !!note);
      box.innerHTML = ACTS.map((a) => `<div class="keyrow"><span>${ACT_NAME[a]}</span>${Array.from({ length: SLOTS_PER_ACT }, (_, i) => { const c = keys[a][i], on = at?.act === a && at.slot === i, n = c ? keyName(c) : '비어 있음'; return i > keys[a].length ? '<i></i>' : `<button class="btn${on ? ' on' : c ? '' : ' none'}" type="button" data-k="${a}:${i}" aria-label="${ACT_NAME[a]} 키 ${i + 1}: ${esc(n)}">${on ? '…' : c ? esc(n) : '+'}</button>`; }).join('')}</div>`).join('');
      box.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => el.addEventListener('click', () => { const [a, i] = el.dataset.k!.split(':'); note = ''; if (!at) addEventListener('keydown', grab, true); at = { act: a as Act, slot: Number(i) }; draw(); }));
    };
    popup('컴퓨터 키 설정', '<p class="keynote dim" role="status"></p><div class="keyset"></div><p class="dim">메뉴는 언제나 Esc 예요.</p>', [['처음 값으로', () => { stop(); keepKeys(baseKeys()); keysWin(then, '키를 처음 값으로 되돌렸어요'); }], ['닫기', () => { stop(); then(); }, 'gold']]);
    $('#pop .win').classList.add('keywin'); draw();
  }

  // ── 구역 ──
  const markOf = (p: Placed): string => { const t = p.thing; if (p.side) return '★'; if (t.t === 'save') return '✚'; if (t.t === 'fight') return p.used ? '' : '⚔'; if (t.t === 'npc') return t.still ? '…' : p.used ? '' : '!'; return p.used ? '' : t.t === 'gate' ? '◆' : '?'; };
  /** 사람은 이름으로 고른 제 모델(folk:<갈래>:<전에 쓰던 모습>)로 선다. 기사는 기사 모델 그대로 */
  /** 기사 모습인데 이름이 우리 기사면 그 기사의 제 몸이 있을 때 그것으로 선다 (knight:<원소>:<남녀>:<기사 id>) */
  const lookOf = (t: Thing): string => { const me = t.look?.startsWith('knight:') ? KNIGHTS.find((id) => KNIGHT[id].name === t.name) : undefined; return me ? `${t.look}:${me}` : t.t === 'npc' && t.name && t.look && !t.look.startsWith('knight:') ? `folk:${folkOf(t.name)}:${t.look}` : t.look ?? (t.t === 'save' ? 'fire' : t.t === 'fight' ? 'bones' : 'crate'); };
  function place(): void {
    if (!S || !Z) return; placed = thingsOf(S, Z, W?.me.id ?? S.party[0]);
    // 멈춘 구역에 서는 것은 모두 멈춰 있다 (서브 이야기로 서는 사람, 뒤질 곳도). 쉼터의 불만 살아 있다
    const fz = !!Z.things?.some((q) => q.still);
    const st: Standee[] = placed.map((p) => ({ id: p.key, x: p.thing.x, z: p.thing.z, look: lookOf(p.thing), mark: markOf(p), still: p.thing.still || (fz && p.thing.t !== 'save') })); view.setThings(st);
  }
  function enterZone(id: string, from: 'left' | 'right' | 'here' = 'left', asChallenge = false): void {
    const z = zoneOf(id); if (!S || !z) return; if (!asChallenge) { rush = null; S.zone = id; if (!S.seen.includes(id)) S.seen.push(id); }
    hintOff(); hintGap = 2.8; Z = z; challenge = asChallenge; leaving = false; settling = false; regroup = false; fight = null; near = null; barks = []; barkQ = []; show($('#bark'), false); entered = JSON.parse(JSON.stringify(S)) as Save;
    const cleared = S.cleared.includes(id), battle = z.kind !== 'town' && (!cleared || asChallenge), ids = partyFor(S, z);
    // 기록 도전은 모두 같은 조건으로: 그 구역의 레벨, 강화 · 장신구 없이
    const src: Save = asChallenge ? { ...S, lv: z.lv, plus: {}, worn: {}, tier: {}, hidden: [] } : S, lead = W?.me.id;
    W = new World({ w: z.w, lv: z.lv, diff: asChallenge ? 1 : S.diff, party: members(src, ids), potions: asChallenge ? (rush ? rush.potions : 3) : S.potions, waves: battle && z.kind !== 'boss' ? z.waves : undefined, boss: battle && z.kind === 'boss' ? z.boss : undefined, seed: (Date.now() & 0xffff) + 1 });
    // 앞에 서 있던 기사가 다음 구역에서도 앞에 선다 (새 판은 첫 기사부터라, 구역을 옮길 때마다 첫 기사로 돌아갔다)
    // 연속 도전: 앞 보스에서 남은 체력을 잇는다 (보스마다 레벨이 달라 비율로)
    if (rush) for (const m of W.party) { const r = rush.hp[m.id]; if (r !== undefined) { m.hp = Math.max(1, Math.round(m.max * r)); m.restTo = m.hp; } }
    const li = W.party.findIndex((m) => m.id === lead && !m.down); if (li >= 0) W.cur = li;
    W.hero.x = from === 'right' ? z.w - 2.4 : z.kind === 'boss' ? 5 : 2.4; if (from === 'right') W.hero.dir = -Math.PI / 2;
    sigAt = gearSig(); view.enter(z, []); $('#tint').classList.toggle('frozen', !!z.things?.some((q) => q.still)); place(); view.warm(S.knights); waitT = performance.now(); show($('#title'), false); show($('#play')); ctl.live = true; shownBoss = '';
    bgm(tuneOf(z, battle)); stepAt = 0; warmFoley(['foot_' + floorOf(z), ...ids.map((k) => 'hit_' + WEAPON_HIT[k])]); if (battle && z.boss) finWarm(z.boss); show(elFin, false); const e = ERA[z.era], ch = chapterOf(id);
    banner(rush ? `보스 연속 도전 ${rush.i + 1}/${rush.list.length}` : `${ch ? `${ch.n}장 · ` : ''}${e.name}`, z.name); $('#zone').textContent = `${e.name} · ${z.name}`; hud(true);
    run = null; runT = 0; if (battle && !rush) void Promise.race([fin, new Promise((ok) => setTimeout(ok, 8000))]).then(() => ctx.api.start(id)).then((r) => { if (Z === z) run = r; }, () => undefined);
    const key = z.intro ? sceneKey(z.intro, id) : '';
    if (z.intro && !asChallenge && !S.scenes.includes(key)) {
      const play = (): void => playScene(sceneOf(z.intro!, id), (o) => { if (!S) return; S.scenes.push(key); toasts(o); if (afterScene(o)) return; entered = JSON.parse(JSON.stringify(S)) as Save; place(); autosave(); }, key);
      if (ch && ch.zones[0].id === id) chapterCard(ch.n, play); else play();
    }
    else if (!asChallenge) autosave();
  }
  /** 장면이 끝난 뒤: 엔딩으로 가거나 편성을 다시 맞춘다 */
  function afterScene(o: Out): boolean {
    if (!S) return true; if (o.ending) { ending(o.ending); return true; }
    if (W && Z && !inFight() && gearSig() !== sigAt) rebuild();
    return false;
  }
  function leave(to: string | null, from: 'left' | 'right'): void {
    if (!S || !Z || !W || leaving) return; const z = Z, w = W; leaving = true; S.potions = w.potions;
    const go = (): void => { if (!to) { leaving = false; w.hero.x = Math.min(w.hero.x, z.w - 1.6); toast('이 앞은 아직 갈 수 없어요'); return; } enterZone(to, from); };
    if (from === 'right') go(); else settle(true, go);
  }
  /** 구역을 깼다 (오른쪽 끝으로 나가거나 보스를 쓰러뜨렸다) → 기록 · 깼을 때의 장면 → 다음 */
  function settle(won: boolean, then: () => void): void {
    if (!S || !Z || !W) return; const z = Z, w = W, first = !S.cleared.includes(z.id), secs = runT;
    if (rush) { // 보스 연속 도전: 서버에 판을 열지 않는다 (해피코인 · 랭킹 없음). 기록은 저장 값에 적는다
      const q = rush; if (!won) { then(); return; } q.secs += w.bossTime; q.i++; const best = rushNote(S, q.i, q.secs); if (best) autosave(); // 도중에 창을 닫아도 여기까지의 기록은 남는다
      if (q.i < q.list.length) { for (const m of w.party) q.hp[m.id] = rushRest(m.down ? 0 : m.hp, m.max); q.potions = w.potions; toast(`${q.i}번째 통과 · ${clock(q.secs)}`); enterZone(q.list[q.i], 'here', true); return; }
      rush = null; snd('levelup'); popup('보스 연속 도전 완주', `${scenePic('rush-done') ? `<img class="wide" src="${scenePic('rush-done')}" alt="" draggable="false" />` : ''}<p>보스 ${q.list.length}마리를 모두 이겼어요. 걸린 시간 <b class="gold">${clock(q.secs)}</b>${best ? ' · <b class="gold">새 기록!</b>' : ''}</p>${S.rush ? `<p class="dim">가장 좋은 기록: ${S.rush.n}마리 · ${clock(S.rush.secs)}</p>` : ''}`, [['돌아간다', then, 'gold'], ['한 번 더', () => startRush()]]); return;
    }
    if (challenge) { const r = run; run = null; const t = Math.max(1, Math.round(w.bossTime)); if (won && (!S.best[z.id] || t < S.best[z.id])) S.best[z.id] = t; if (r) fin = ctx.api.finish(r, won, t, true, 1).then((d) => { if (d.newBest) toast(`새 기록! ${t}초${d.place ? ` · ${d.place}위` : ''}`); }, () => undefined); then(); return; }
    if (!won) { then(); return; }
    const res = clearZone(S, z, w.exp); S.potions = w.potions; toasts(res.out); for (const m of w.mobs) if (m.id && !S.foes.includes(m.id)) S.foes.push(m.id); if (z.boss && !S.foes.includes(z.boss)) S.foes.push(z.boss);
    if (run) { const r = run; run = null; fin = ctx.api.finish(r, true, secs, false, S.diff).then((d) => { if (d.gotCoin) toast('해피코인 +1'); }, () => undefined); }
    const after = (): void => { autosave(); if (z.id === '8-6' && first) { ending(endingAtBell(S!)); return; } then(); };
    if (first && z.outro) playScene(sceneOf(z.outro, z.id), (o) => { S?.scenes.push(sceneKey(z.outro!, z.id)); toasts(o); if (!afterScene(o)) after(); }, sceneKey(z.outro, z.id)); else after();
  }
  function retry(): void { if (!S || !Z) return; if (entered) { const keepDiff = S.diff; S = entered; S.diff = keepDiff; } const id = Z.id; run = null; enterZone(id, 'here', challenge); }
  function gameOver(): void {
    if (!S || !Z) return; snd('low'); const ch = challenge, b = back;
    if (rush) { const q = rush; popup('쓰러졌다', `<p>보스 연속 도전: ${q.list.length}마리 가운데 ${q.i}마리를 이겼어요${q.i ? ` (${clock(q.secs)})` : ''}.</p>${S.rush ? `<p class="dim">가장 좋은 기록: ${S.rush.n}마리 · ${clock(S.rush.secs)}</p>` : ''}`, [['처음부터 다시', () => startRush(), 'gold'], ['돌아가기', () => { challenge = false; enterZone(b ?? S!.zone, 'here'); }]]); return; }
    popup('쓰러졌다', `<p>${Z.boss ? esc(BOSS[Z.boss].hint) : '적의 큰 공격 앞에는 바닥에 범위가 먼저 보여요. 교대하면 쉬는 기사가 회복합니다.'}</p>`, [
      ['다시 도전', retry, 'gold'],
      ...(!ch ? [['편성 · 장비', () => { regroup = true; menu('party'); }] as [string, () => void]] : []),
      ...(!ch && S.diff > 0 ? [['난이도를 낮추고 다시', () => { S!.diff = (S!.diff - 1) as Diff; toast(`난이도: ${DIFF[S!.diff].name}`); retry(); }] as [string, () => void]] : []),
      ...(ch && b ? [['돌아가기', () => { challenge = false; enterZone(b, 'here'); }] as [string, () => void]] : []),
      ...(!ch && Z.id === HIDDEN?.id ? [['물러난다', () => { if (entered) S = entered; enterZone(S!.seen.includes('4-4') ? '4-4' : '1-1', 'here'); }] as [string, () => void]] : []),
      ...(!ch ? [['시작 화면으로', () => { if (entered) S = entered; toTitle(); }] as [string, () => void]] : []),
    ]);
  }

  /** 보스 연속 도전을 (처음부터) 시작한다 */
  function startRush(card = false): void {
    if (!S) return; const list = rushZones(S).map((z) => z.id); if (list.length < 2) return; if (W && !challenge && !regroup) S.potions = W.potions; if (!challenge) back = S.zone;
    rush = { list, i: 0, secs: 0, hp: {}, potions: RUSH_POTIONS }; enterZone(list[0], 'here', true);
    // 메뉴에서 처음 들어설 때만 입구 그림을 보여 준다 (다시 도전할 때는 바로 싸운다). 그림이 떠 있는 동안 싸움은 서 있다
    if (card) cover(scenePic('rush'), '보스 연속 도전', `보스 ${list.length}마리`, `체력과 물약 ${RUSH_POTIONS}개는 다음 보스로 이어진다. 기록만 남는다.`, () => undefined);
  }

  // ── 보스 마무리 장면 ── 보스가 쓰러지는 순간 그 보스의 그림(src/art/scene/fin-<보스>.webp)이 띠로 지나간다.
  // 그림은 보스방에 들어설 때 미리 받아 두고, 그 순간 다 받아져 있을 때만 보여 준다 (못 받았으면 전처럼 바로 넘어간다). 누를 수 없고 싸움을 세우지 않는다
  const elFin = $('#fin'), finPics = new Map<string, HTMLImageElement>(), FIN_MS = 1500; let finAt = -1e9, finT = 0, stepAt = 0;
  const finWarm = (id: string): void => { const src = scenePic('fin-' + id); if (!src || finPics.has(id)) return; const im = new Image(); im.decoding = 'async'; im.src = src; finPics.set(id, im); };
  function finisher(m: Mob): boolean {
    const im = m.bossId ? finPics.get(m.bossId) : undefined; if (!m.boss || !im || !im.complete || !im.naturalWidth) return false;
    (elFin.querySelector('i') as HTMLElement).style.backgroundImage = `url("${im.src}")`; elFin.querySelector('small')!.textContent = m.boss.title; elFin.querySelector('b')!.textContent = `${m.name} 격파`;
    show($('#banner'), false); show(elFin, false); void elFin.offsetWidth; show(elFin); clearTimeout(finT); finT = window.setTimeout(() => show(elFin, false), FIN_MS); return true;
  }

  // ── 조준 고정 ── 적을 누르면(PC 는 T 키) 그 적만 노린다. 다시 누르거나 그 적이 쓰러지면 풀린다 (규칙은 sim 의 World.target)
  const lockSay = (t: Mob | null): void => { snd('tap'); toast(t ? `조준 고정: ${t.name}` : '조준을 풀었어요'); hintDone('lock'); };
  ctl.onTap = (x, y) => {
    const w = W; if (!w || paused() || w.hero.dead) return; const u = Math.max(0.8, Math.min(1.5, innerHeight / 400)); let best: Mob | null = null, bd = 1e9;
    for (const m of w.mobs) { if (m.dead || m.bornT > 0) continue; const [sx, sy] = view.project(m.x, m.y + (m.boss ? 1.5 : 0.75), m.z), d = Math.hypot(sx - x, sy - y); if (d < (m.boss ? 80 : 46) * u && d < bd) { bd = d; best = m; } }
    if (best) lockSay(w.setTarget(best));
  };

  // ── 살펴보기 · 말 걸기 ──
  const useLabel = (p: Placed): string => { const t = p.thing; return t.t === 'npc' ? `${t.name ?? '사람'}에게 말 걸기` : t.t === 'save' ? '쉬어 가기' : t.t === 'fight' ? (t.name ?? '싸운다') : t.name ?? (t.t === 'gate' ? '길을 연다' : '살펴보기'); };
  function progress(p: Placed): void { if (!S) return; if (p.side) toasts(sideStep(S, p.side)); else if (!S.used.includes(p.key)) S.used.push(p.key); place(); autosave(); }
  function use(): void {
    const p = near; if (!p || !S || !W || !Z || paused() || W.lock) return; const t = p.thing, me = W.me.id; snd('tap'); hintDone('use');
    if (t.t === 'save') { savePoint(); return; }
    if (t.t !== 'npc' && t.t !== 'fight') view.play('pick'); // 허리를 굽혀 살펴본다
    if (t.t === 'npc') {
      if (t.still) { sayLines(t.say, () => { if (p.side) progress(p); }); return; }
      const id = talkOf(S, t, me); playScene(id ? sceneOf(id, Z.id) : undefined, (o) => { toasts(o); if (afterScene(o)) return; progress(p); }, id ? sceneKey(id, Z.id) : '');
      return;
    }
    if (t.t === 'fight') { if (p.used) return; fight = p; W.startExtra(t.wave?.foes ?? []); snd('warn'); place(); return; }
    if (p.used || S.used.includes(p.key)) return;
    if (t.t === 'gate' && t.need && me !== t.need) { toast(S.knights.includes(t.need) ? `${josa(KNIGHT[t.need].name, '으로', '로')} 교대하면 열 수 있어요 — ${KNIGHT[t.need].gate}` : `지금은 열 수 없어요 — ${ELEM_NAME[KNIGHT[t.need].elem]}의 기사가 필요해요`); return; }
    const owner = t.owner && placed.some((q) => q.thing.id === t.owner!.npc) ? t.owner.say : [];
    sayLines([...(t.say ?? []), ...owner], () => { if (W && !challenge) S!.potions = W.potions; const o = apply(S!, t.give); if (W && !challenge) W.potions = S!.potions; toasts(o); snd(t.give?.length ? 'chest' : 'tap'); progress(p); afterScene(o); }, `t/${Z.id}/${t.id}`);
  }
  ctl.onUse = use; $('#bUse').addEventListener('click', use);
  for (const [id, k] of [['#bAtk', 'atk'], ['#bJump', 'jump']] as const) { const src = btnPic(k), el = $(id); if (src) { el.innerHTML = `<span class="ic" style="background-image:url('${src}')"></span><b>${el.textContent}</b>`; el.classList.add('pic'); } }

  // ── 저장 지점 ──
  function savePoint(): void {
    if (!S || !W) return; for (const m of W.party) { m.hp = m.max; m.down = false; m.restTo = m.max; } S.potions = Math.max(3, W.potions); W.potions = S.potions; snd('gulp'); autosave();
    popup('쉬어 가기', `<p>체력을 모두 채우고 물약을 3개까지 채웠어요. 진행 상태도 저장했습니다.</p><p class="dim">골드 ${S.gold} · 물약 ${S.potions}/${MAX_POTION}</p>`, [
      ['떠난다', () => undefined, 'gold'], [`물약 사기 (${potionCost(S)}골드)`, () => { if (buyPotion(S!)) { W!.potions = S!.potions; toast('물약 +1'); autosave(); } else toast(S!.potions >= MAX_POTION ? '물약이 가득해요' : '골드가 모자라요'); savePoint(); }], ['편성 · 장비', () => menu('party')],
    ]);
  }

  // ── 메뉴 ──
  type Tab = 'party' | 'gear' | 'story' | 'book' | 'map' | 'set';
  const TABS: [Tab, string][] = [['party', '편성'], ['gear', '장비'], ['story', '이야기'], ['book', '도감'], ['map', '지도'], ['set', '설정']];
  let tab: Tab = 'party', sel: KnightId = 'kai';
  function menu(t: Tab = tab): void {
    if (!S) return; const p = $('#panel'); if (p.classList.contains('hidden')) { busy++; ctl.clear(); menuAt = [S.gold, S.ore]; } tab = t; show(p);
    p.innerHTML = `<div class="win"><header><div class="tabs">${TABS.map(([id, n]) => `<button class="btn ${id === t ? 'on' : ''}" type="button" data-tab="${id}">${n}</button>`).join('')}</div><h2></h2><button class="btn" type="button" data-x>닫기</button></header><div class="body">${body(t)}</div></div>`;
    p.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => el.addEventListener('click', () => menu(el.dataset.tab as Tab)));
    p.querySelector('[data-x]')!.addEventListener('click', closeMenu); wire(p);
  }
  /** 편성 · 장비가 싸움에 쓰이는 모양 (바뀌었는지 보는 데 쓴다) */
  const gearSig = (): string => (S && Z ? JSON.stringify([partyFor(S, Z), S.plus, S.worn, S.slot, S.tier, S.hidden, S.lv]) : '');
  let sigAt = '';
  /** 싸움 밖에서 편성 · 장비를 반영한다: 체력 · 쓰러짐 · 대기 시간 · 게이지 · 경험치는 옮긴다 */
  function rebuild(): void {
    if (!S || !W || !Z || challenge) return; const old = W, cur = old.me.id;
    W = new World({ w: Z.w, lv: Z.lv, diff: S.diff, party: members(S, partyFor(S, Z)), potions: old.potions });
    W.waves = old.waves; W.done = old.done; W.hero.x = old.hero.x; W.hero.z = old.hero.z; W.hero.dir = old.hero.dir; W.exp = old.exp; W.kills = old.kills; W.gauge = old.gauge; W.swapCd = old.swapCd; W.time = old.time;
    for (const m of W.party) { const o = old.party.find((q) => q.id === m.id); if (!o) continue; m.hp = Math.min(m.max, Math.max(o.down ? 0 : 1, Math.round(m.max * (o.hp / o.max)))); m.down = o.down; m.restTo = Math.min(m.max, o.restTo); m.cd = [0, 1].map((i) => (m.skills[i].id === o.skills[i]?.id ? o.cd[i] : 0)) as [number, number]; }
    const i = W.party.findIndex((m) => m.id === cur && !m.down), j = W.party.findIndex((m) => !m.down); W.cur = i >= 0 ? i : Math.max(0, j); sigAt = gearSig(); place(); hud(true);
  }
  function closeMenu(): void {
    const p = $('#panel'); if (p.classList.contains('hidden')) return; show(p, false); busy--;
    if (S && W && Z) {
      // '다시 도전' 은 구역에 들어올 때로 되돌린다: 메뉴에서 바꾼 것은 그때의 상태에도 적어 둔다.
      // 골드 · 재료는 메뉴 안에서 쓴 만큼만 옮긴다 (통째로 옮기면 이 구역에서 주운 것이 되돌린 뒤에도 남는다). 장신구는 그때 가지고 있던 것만
      if (entered && !challenge) {
        const e = entered; Object.assign(e, JSON.parse(JSON.stringify({ plus: S.plus, worn: S.worn, slot: S.slot, party: S.party, diff: S.diff }))); e.gold = Math.max(0, e.gold + S.gold - menuAt[0]); e.ore = Math.max(0, e.ore + S.ore - menuAt[1]);
        for (const k of Object.keys(e.worn) as KnightId[]) e.worn[k] = (e.worn[k] ?? []).filter((a) => e.accs.includes(a));
      }
      if (regroup) { regroup = false; retry(); return; }
      if (!inFight() && gearSig() !== sigAt) rebuild();
    }
    autosave();
  }
  const inFight = (): boolean => !!W && !regroup && (settling || !!W.lock || W.mobs.some((m) => !m.dead));
  const knCard = (id: KnightId): string => { const k = KNIGHT[id], on = S!.party.includes(id); return `<button class="card ${on ? 'on' : ''}" type="button" data-kn="${id}"><span class="kn"><i class="pic" style="background-image:url('${portrait(id) ?? ''}')"></i><span><b>${k.name} <small style="display:inline">${k.job}</small></b><small>${k.weapons[S!.tier[id] ?? 0]}${S!.plus[id] ? ` +${S!.plus[id]}` : ''} · ${on ? '함께 가는 중' : '쉬는 중'}</small></span></span></button>`; };
  const skLine = (s: { id: string; name: string; text: string; cd: number }, tag = '', pic: string | null = skillIcon(s.id)): string => `<div class="sk"><i style="background-image:url('${pic ?? ''}')"></i><span><b class="gold">${esc(s.name)}</b> ${tag}<br/><span class="dim">${esc(s.text)} · 대기 ${s.cd}초</span></span></div>`;
  function body(t: Tab): string {
    const s = S!; if (!s.knights.includes(sel)) sel = s.party[0];
    if (t === 'party') {
      const k = KNIGHT[sel], m = members(s, [sel])[0];
      return `<h3>함께 갈 기사 ${s.fix ? '<small class="dim">— 지금은 이야기 때문에 바꿀 수 없어요</small>' : '<small class="dim">— 둘을 고른다 (누르면 넣고 뺀다)</small>'}</h3><div class="grid">${s.knights.map(knCard).join('')}</div>
        <h3>${k.name} · ${k.job} <small class="dim">레벨 ${s.lv}</small></h3><p>체력 ${m.max} · 공격 ${Math.round(m.atk)} · ${ELEM_NAME[k.elem]} 속성</p>${m.skills.map((q) => skLine(q)).join('')}${skLine({ ...k.swap, id: '', text: '교대 게이지가 가득 찼을 때 교대하면 나간다', cd: 0 } as never, '<small class="dim">교대 기술</small>', elemIcon(k.elem)).replace(' · 대기 0초', '')}
        <p class="dim">길을 여는 힘: ${k.gate}</p>${inFight() ? '<p class="dim">싸우는 중에는 편성이 바뀌지 않아요.</p>' : ''}`;
    }
    if (t === 'gear') {
      const k = KNIGHT[sel], plus = s.plus[sel] ?? 0, c = upCost(plus), worn = s.worn[sel] ?? [];
      return `<div class="row" style="justify-content:flex-start">${s.knights.map((id) => `<button class="btn ${id === sel ? 'on' : ''}" type="button" data-sel="${id}">${KNIGHT[id].name}</button>`).join('')}</div>
        <h3>무기: ${k.weapons[s.tier[sel] ?? 0]} +${plus}</h3><p class="dim">${s.tier[sel] ? '두 번째 무기를 얻었다.' : `두 번째 무기(${k.weapons[1]})는 이야기 속에서 얻는다.`} 강화는 실패가 없다. 재료 ${s.ore} · 골드 ${s.gold}</p>
        <button class="btn gold" type="button" data-up ${plus >= MAX_PLUS || s.ore < c.ore || s.gold < c.gold ? 'disabled' : ''}>${plus >= MAX_PLUS ? '강화 끝' : `강화 (재료 ${c.ore} · 골드 ${c.gold})`}</button>
        ${s.hidden.includes(sel) ? `<h3>숨은 기술: ${k.hidden.name}</h3><p class="dim">${esc(k.hidden.text)}. 어느 칸에 넣을지 고른다.</p><div class="row" style="justify-content:flex-start">${[0, 1].map((i) => `<button class="btn ${(s.slot[sel] ?? 1) === i ? 'on' : ''}" type="button" data-slot="${i}">${k.skills[i].name} 대신</button>`).join('')}</div>` : ''}
        <h3>장신구 <small class="dim">— 기사마다 둘</small></h3>${s.accs.length ? `<div class="grid">${s.accs.map((a) => { const q = ACCS.find((x) => x.id === a)!, by = KNIGHTS.find((id) => s.worn[id]?.includes(a)); return `<button class="card ${worn.includes(a) ? 'on' : ''} ${accPic(a) ? 'has-mug' : ''}" type="button" data-acc="${a}">${accPic(a) ? `<img class="mug acc" src="${accPic(a)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${q.name}</b><small>${q.text}${by && by !== sel ? ` · ${josa(KNIGHT[by].name, '이', '가')} 끼는 중` : ''}</small></button>`; }).join('')}</div>` : '<p class="dim">아직 없어요. 마을과 길가를 살펴보면 나온다.</p>'}`;
    }
    if (t === 'story') {
      const c = sideCount(s), now = sidesNow(s), ch = chapterOf(s.zone);
      return `<h3>지금</h3><p>${ch ? `${ch.n}장 ${esc(ch.name)} — ${esc(ch.blurb)}` : '숨은 곳'}</p>
        <h3>서브 이야기 <small class="dim">기사 ${c.knight}/6 · 시대 ${c.era}/6</small></h3>${now.length ? now.map(({ side, step }) => `<div class="card"><b>${esc(side.name)} <small style="display:inline">${side.kind === 'knight' ? '기사 이야기' : '시대 이야기'} · ${step + 1}/${side.steps.length}</small></b><small>${esc(side.steps[step].goal)} — ${esc(zoneOf(side.steps[step].zone)?.name ?? '')}</small></div>`).join('') : '<p class="dim">지금 할 수 있는 이야기가 없어요.</p>'}
        ${SIDES.filter((q) => s.sideDone.includes(q.id)).map((q) => `<div class="card on"><b>${esc(q.name)} <small style="display:inline">끝</small></b><small>${esc(q.done)}</small></div>`).join('')}
        ${SIDES.filter((q) => !s.sideDone.includes(q.id) && !now.some((n) => n.side.id === q.id)).map((q) => `<div class="card lock"><b>???</b><small>${esc(q.hint)}</small></div>`).join('')}`;
    }
    if (t === 'book') {
      const who = PEOPLE.filter((q) => metPerson(s, q.at));
      return `<h3>엔딩 <small class="dim">${s.endings.length}/4</small></h3><div class="grid">${ENDINGS.map((e) => `<div class="card ${s.endings.includes(e.id) ? 'on' : 'lock'}">${s.endings.includes(e.id) && scenePic('end-' + e.id) ? `<img class="thumb" src="${scenePic('end-' + e.id)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${s.endings.includes(e.id) ? esc(e.name) : '???'}</b><small>${esc(e.how)}</small></div>`).join('')}</div>
        <h3>쪽지 · 일기 <small class="dim">${s.notes.length}/${NOTES.length}</small></h3>${s.notes.length ? s.notes.map((id) => { const n = NOTES.find((x) => x.id === id); return n ? `<details><summary class="gold">${esc(n.name)}</summary><div class="note">${esc(n.text)}</div></details>` : ''; }).join('') : '<p class="dim">아직 없어요.</p>'}
        <h3>만난 사람들 <small class="dim">${who.length}/${PEOPLE.length}</small></h3><div class="grid">${who.map((q) => `<div class="card on${mug('who-' + q.id) ? ' has-mug' : ''}">${mug('who-' + q.id) ? `<img class="mug" src="${mug('who-' + q.id)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${esc(q.name)}</b><small>${esc(q.text)}</small></div>`).join('')}</div>${who.length < PEOPLE.length ? `<p class="dim">아직 만나지 못한 사람 ${PEOPLE.length - who.length}명. 마을을 돌아보고 서브 이야기를 따라가면 늘어나요.</p>` : ''}
        <h3>만난 것들</h3><div class="grid">${s.foes.map((id) => { if (id in BOSS) { const b = BOSS[id as keyof typeof BOSS]; return `<div class="card on${mug(id) ? ' has-mug' : ''}">${mug(id) ? `<img class="mug" src="${mug(id)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${esc(b.name)} <small style="display:inline">${esc(b.title)}</small></b><small>${esc(b.text)}<br/>${esc(b.hint)}${s.best[ZONES.find((z) => z.boss === id)?.id ?? ''] ? ` · 기록 ${s.best[ZONES.find((z) => z.boss === id)!.id]}초` : ''}</small></div>`; } const f = FOE[id as keyof typeof FOE]; return f ? `<div class="card${mug(id) ? ' has-mug' : ''}">${mug(id) ? `<img class="mug" src="${mug(id)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${esc(f.name)} <small style="display:inline">${ROLE[f.role].name}</small></b><small>${esc(f.text)}<br/>${esc(ROLE[f.role].how)}</small></div>` : ''; }).join('') || '<p class="dim">아직 없어요.</p>'}</div>`;
    }
    if (t === 'map') {
      if (!mapOpen(s)) return '<p class="dim">시대 지도는 3장을 끝내면 열려요. 그때부터 지나온 마을과 쉼터로 돌아갈 수 있습니다.</p>';
      const zs = mapZones(s), bosses = ZONES.filter((z) => z.kind === 'boss' && z.boss && s.cleared.includes(z.id));
      return `${inFight() ? '<p class="dim">싸우는 중에는 이동할 수 없어요.</p>' : ''}<h3>시대 지도</h3>${(['past', 'now', 'future'] as const).map((e) => `<p class="gold">${ERA[e].name}</p><div class="grid">${zs.filter((z) => z.era === e).map((z) => `<button class="card era-${e} ${z.id === s.zone ? 'on' : ''}" type="button" data-go="${z.id}">${backPic(z.theme, z.era) ? `<img class="thumb wide" src="${backPic(z.theme, z.era)}" alt="" loading="lazy" draggable="false" />` : ''}<b>${esc(z.name)}</b><small>${chapterOf(z.id)?.n ?? ''}장${sidesNow(s).some((n) => n.side.steps[n.step].zone === z.id) ? ' · ★ 이야기' : ''}</small></button>`).join('') || '<small class="dim">아직 없음</small>'}</div>`).join('')}
        ${hiddenOpen(s) && HIDDEN ? `<h3>끊긴 길 너머</h3><button class="card" type="button" data-go="${HIDDEN.id}"><b>${esc(HIDDEN.name)}</b><small>가장 어려운 싸움</small></button>` : ''}
        <h3>보스 기록 도전 <small class="dim">— 모두 같은 조건(그 구역의 레벨, 강화 · 장신구 없이)으로 겨룬다</small></h3><div class="grid">${bosses.map((z) => `<button class="card" type="button" data-ch="${z.id}"><b>${esc(BOSS[z.boss!].name)}</b><small>${s.best[z.id] ? `내 기록 ${s.best[z.id]}초` : '기록 없음'}</small></button>`).join('') || '<small class="dim">아직 없음</small>'}</div>
        <h3>보스 연속 도전 <small class="dim">— 이긴 보스들과 차례로 다시 싸운다</small></h3>${rushOpen(s) ? `<div class="grid"><button class="card" type="button" data-rush>${scenePic('rush') ? `<img class="thumb wide" src="${scenePic('rush')}" alt="" loading="lazy" draggable="false" />` : ''}<b>연속 도전 시작 <small style="display:inline">보스 ${rushZones(s).length}마리</small></b><small>${s.rush ? `가장 좋은 기록: ${s.rush.n}마리 · ${clock(s.rush.secs)}` : '기록 없음'}</small></button></div><p class="dim">조건은 기록 도전과 같아요. 체력과 물약(${RUSH_POTIONS}개)은 다음 보스로 이어지고, 보스를 이길 때마다 잃은 체력의 절반을 되찾습니다. 보상은 없고 기록만 남아요.</p>` : '<small class="dim">보스를 둘 이상 이기면 열려요</small>'}
        ${canRingAlone(s) ? '<h3>종</h3><p class="dim">여섯이 모이지 않았지만, 종은 지금도 울릴 수 있다.</p><button class="btn bad" type="button" data-bell>지금 종을 울린다</button>' : ''}`;
    }
    const pick = (k: 'pad' | 'padX' | 'padY' | 'cam', name: string, opts: string[]): string => `<div class="row" style="justify-content:flex-start"><span class="dim lab">${name}</span>${opts.map((o, i) => `<button class="btn ${set[k] === i ? 'on' : ''}" type="button" data-pad="${k}:${i}" aria-pressed="${set[k] === i}">${o}</button>`).join('')}</div>`;
    const tog = (k: 'calm' | 'buzz' | 'big' | 'auto' | 'blip', name: string): string => `<button class="btn tog ${set[k] ? 'on' : ''}" type="button" data-set="${k}" aria-pressed="${set[k]}">${name} <b>${set[k] ? '켬' : '끔'}</b></button>`, canBuzz = typeof navigator.vibrate === 'function';
    return `<h3>난이도</h3><div class="row" style="justify-content:flex-start">${DIFF.map((d, i) => `<button class="btn ${s.diff === i ? 'on' : ''}" type="button" data-diff="${i}">${d.name}</button>`).join('')}</div><p class="dim">언제든 바꿀 수 있어요. 이야기 난이도는 받는 피해가 절반입니다.</p>
      <h3>화질</h3><div class="row" style="justify-content:flex-start">${(['auto', 0, 1, 2, 3] as const).map((g) => `<button class="btn ${set.gfx === g ? 'on' : ''}" type="button" data-gfx="${g}">${g === 'auto' ? '자동' : ['좋음', '보통', '가볍게', '아주 가볍게'][g]}</button>`).join('')}</div>
      <h3>카메라</h3>${pick('cam', '각도', ['위에서', '보통', '옆에서'])}<p class="dim">'옆에서' 는 기사와 적의 옆모습, 벽과 건물이 더 보여요. '위에서' 는 바닥이 넓게 보여요.</p>
      <h3>소리 · 진동</h3><div class="row" style="justify-content:flex-start"><button class="btn" type="button" data-sound>소리 설정</button>${tog('blip', '대사 소리')}${tog('buzz', '진동')}</div><p class="dim">대사 소리: 글자가 찍힐 때 인물마다 높낮이가 다른 짧은 소리가 나요.</p>${canBuzz ? '' : '<p class="dim">이 기기의 브라우저는 진동을 지원하지 않아요.</p>'}
      <h3>화면 · 대화</h3><div class="row" style="justify-content:flex-start">${tog('calm', '흔들림 · 번쩍임 줄이기')}${tog('big', '글자 크게 (대사 · 메뉴)')}${tog('auto', '대화 자동 넘김')}</div><p class="dim">대화 중에 화면을 길게 누르면 빨리 넘어가요.</p>
      <h3>조작 버튼</h3>${pick('pad', '크기', ['작게', '보통', '크게'])}${pick('padX', '좌우', ['가장자리', '조금 안쪽', '안쪽'])}${pick('padY', '높이', ['아래', '조금 위', '위'])}<p class="dim">메뉴를 닫으면 바뀐 자리가 바로 보여요. 이 기기에 기억합니다.</p>
      <h3>조작</h3><p class="dim">이동: 화면 왼쪽을 누른 채 끌기 (${esc(moveNames(keys))}) / ${(['atk', 'jump', 'swap', 's1', 's2', 'pot', 'use'] as const).map((a) => `${ACT_NAME[a]} ${esc(keyName(keys[a][0]))}`).join(' / ')} / 조준 고정 ${esc(keyName(keys.lock[0]))} (적을 누르기) / 메뉴 Esc. 게임패드도 됩니다.<br/>점프 중 스틱을 놓고 공격 = 내려베기 (방패를 깬다. 떠 있는 적이 가까우면 공중 베기), 점프 중 스틱을 밀며 공격 = 슬라이딩 (피하면서 벤다).</p>
      <div class="row" style="justify-content:flex-start"><button class="btn" type="button" data-keys>컴퓨터 키 설정</button><button class="btn" type="button" data-hints>조작 안내 다시 보기</button></div>
      <h3>그만하기</h3><div class="row" style="justify-content:flex-start"><button class="btn" type="button" data-title>저장하고 시작 화면으로</button><button class="btn" type="button" data-rank>랭킹</button></div>`;
  }
  function wire(p: HTMLElement): void {
    const s = S!, on = (q: string, f: (el: HTMLElement) => void): void => p.querySelectorAll<HTMLElement>(q).forEach((el) => el.addEventListener('click', () => f(el)));
    on('[data-kn]', (el) => { const id = el.dataset.kn as KnightId; if (sel !== id) { sel = id; menu(); return; } if (s.fix) { toast('지금은 바꿀 수 없어요'); return; } if (inFight()) { toast('싸움이 끝난 뒤에 바꿀 수 있어요'); return; } const l = s.party.includes(id) ? s.party.filter((k) => k !== id) : [...s.party, id].slice(-2); if (l.length) setParty(s, l); menu(); });
    on('[data-sel]', (el) => { sel = el.dataset.sel as KnightId; menu(); });
    on('[data-up]', () => { if (upgrade(s, sel)) { snd('strike'); snd('enhance'); toast(`${KNIGHT[sel].name}의 무기 +${s.plus[sel]}`); } menu(); });
    on('[data-slot]', (el) => { s.slot[sel] = Number(el.dataset.slot) as 0 | 1; menu(); });
    on('[data-acc]', (el) => { wear(s, sel, el.dataset.acc!); snd(s.worn[sel]?.includes(el.dataset.acc!) ? 'sock' : 'unsock'); menu(); });
    on('[data-diff]', (el) => { s.diff = Number(el.dataset.diff) as Diff; if (W && !challenge) (W as { diff: Diff }).diff = s.diff; menu(); });
    on('[data-gfx]', (el) => { const g = el.dataset.gfx!; set.gfx = g === 'auto' ? 'auto' : (Number(g) as 0 | 1 | 2 | 3); keepSet(true); menu(); });
    on('[data-set]', (el) => { const k = el.dataset.set as 'calm' | 'buzz' | 'big' | 'auto' | 'blip'; set[k] = !set[k]; keepSet(); if (k === 'buzz') buzz(40); menu(); });
    on('[data-pad]', (el) => { const [k, v] = el.dataset.pad!.split(':') as ['pad' | 'padX' | 'padY' | 'cam', string]; set[k] = Number(v) as 0 | 1 | 2; keepSet(); menu(); });
    on('[data-rush]', () => { if (inFight()) { toast('싸움이 끝난 뒤에 도전할 수 있어요'); return; } show($('#panel'), false); busy--; startRush(true); });
    on('[data-sound]', () => ctx.sound?.openSoundSettings());
    on('[data-keys]', () => keysWin(() => menu()));
    on('[data-hints]', () => { seen.clear(); keepHints(); hintOff(); toast('조작 안내를 처음부터 다시 보여 드려요'); });
    on('[data-rank]', () => ctx.openRanking());
    on('[data-title]', () => { show($('#panel'), false); if (W && !challenge) s.potions = W.potions; toTitle(); });
    on('[data-go]', (el) => { if (inFight()) { toast('싸움이 끝난 뒤에 이동할 수 있어요'); return; } show($('#panel'), false); busy--; if (W && !challenge && !regroup) s.potions = W.potions; challenge = false; enterZone(el.dataset.go!, 'here'); });
    on('[data-ch]', (el) => { if (inFight()) { toast('싸움이 끝난 뒤에 도전할 수 있어요'); return; } show($('#panel'), false); busy--; if (W && !challenge && !regroup) s.potions = W.potions; if (!challenge) back = s.zone; rush = null; enterZone(el.dataset.ch!, 'here', true); });
    on('[data-bell]', () => { show($('#panel'), false); busy--; popup('종을 울린다', '<p>여섯이 모이기 전에 종을 울리면 이야기가 여기서 끝나요. 되돌릴 수 없는 선택이라 지금 상태를 따로 저장해 둡니다.</p>', [['아직은 아니다', () => undefined, 'gold'], ['울린다', () => { void keep(AUTO_SLOT, entered ?? S); ending('one'); }, 'bad']]); });
  }
  $('#bMenu').addEventListener('click', () => { if (!talk && $('#pop').classList.contains('hidden')) menu(); });
  ctl.onMenu = () => { if (!S || !$('#title').classList.contains('hidden')) return; if (!$('#panel').classList.contains('hidden')) closeMenu(); else if (!talk && $('#pop').classList.contains('hidden') && $('#ending').classList.contains('hidden')) menu(); };

  // ── 엔딩 ──
  function ending(id: string): void {
    const e = ENDINGS.find((q) => q.id === id); if (!S || !e) { title(); return; } const s = S, early = Z?.id !== '8-6', pre = entered; W = null; Z = null; ctl.live = false; show($('#play'), false); bgm('end');
    playScene(e.scene, () => {
      const all = id === 'six' && allSides(s), credits = (): void => {
        finish(s, id); const el = $('#ending'), epi = id === 'six' || id === 'ashen' ? SIDES.filter((q) => s.sideDone.includes(q.id)) : [];
        const pages: string[] = [`<h2>${esc(e.name)}</h2>${esc(e.last)}`, ...epi.map((q) => `<small>${esc(q.name)}</small>\n${q.epilogue.map(([w, , x]) => (w === 'narr' ? esc(x) : `${esc(whoName(w))}: ${esc(x)}`)).join('\n')}`), `<h2>엘리멘탈 나이츠: 멈춘 종</h2><small>HAPPY WORLD\n\n본 엔딩 ${s.endings.length}/4 · 서브 이야기 ${s.sideDone.length}/${SIDES.length}\n\n다시 시작하면 처음부터 종을 울릴 수 있어요.</small>`];
        let i = 0; const page = (): void => { if (i >= pages.length) { show(el, false); // 도중에 맞은 엔딩은 본 것만 적고 선택 직전(그 구역에 들어올 때)으로 돌아간다. 마지막 종 뒤에는 마을에서 이어 간다
          if (early && pre) { pre.endings = [...s.endings]; pre.time = s.time; S = pre; } else if (s.seen.includes('8-1')) s.zone = '8-1'; toTitle(); return; } el.classList.toggle('pic', i === 0 && !!scenePic('end-' + id)); el.style.backgroundImage = i === 0 && scenePic('end-' + id) ? `url("${scenePic('end-' + id)}")` : ''; el.innerHTML = `<div class="roll">${pages[i++]}<br/><br/><button class="btn gold" type="button">${i >= pages.length ? '시작 화면으로' : '다음'}</button></div>`; el.querySelector('button')!.addEventListener('click', page); };
        show(el); page();
      };
      if (all && AFTER_ALL) playScene(AFTER_ALL, credits); else credits();
    }, 'end/' + id);
  }

  // ── 시작 화면 ──
  function title(): void {
    hintOff(); S = null; W = null; Z = null; ctl.live = false; busy = 0; waitT = 0; show(elLoad, false); talk = null; challenge = false; rush = null; for (const q of ['#play', '#panel', '#dlg', '#pop', '#ending', '#fin']) show($(q), false); show($('#title')); bgm('main');
    const el = $('#slots'), any = ctx.info.slots.slice(0, SLOTS).some((x) => fixSave(x)); let html = '';
    for (let i = 0; i < SLOTS; i++) {
      const s = fixSave(ctx.info.slots[i]);
      if (!s) { html += `<button class="slot empty" type="button" data-new="${i}" ${!any && i === 0 ? 'id="start"' : ''}><b>새로 시작</b><span>빈 칸 ${i + 1}</span></button>`; continue; }
      const ch = chapterOf(s.zone), z = zoneOf(s.zone)!;
      html += `<div class="slot"><b>${ch ? `${ch.n}장 ${esc(ch.name)}` : '숨은 곳'}</b><span>${esc(z.name)} · 레벨 ${s.lv} · ${DIFF[s.diff].name}<br/>기사 ${s.knights.length}명 · 엔딩 ${s.endings.length}/4 · ${Math.floor(s.time / 60)}분</span><div class="row"><button class="btn gold" type="button" data-load="${i}" ${i === ctx.info.slots.findIndex((x) => fixSave(x)) ? 'id="start"' : ''}>이어하기</button><button class="btn quiet" type="button" data-del="${i}">지우기</button></div></div>`;
    }
    const auto = fixSave(ctx.info.slots[AUTO_SLOT]); if (auto) html += `<div class="slot"><b>선택 직전</b><span>되돌릴 수 없는 선택 앞에서 남긴 저장<br/>${esc(zoneOf(auto.zone)?.name ?? '')}</span><div class="row"><button class="btn" type="button" data-auto>여기서 이어하기</button></div></div>`;
    el.innerHTML = html;
    el.querySelectorAll<HTMLElement>('[data-new]').forEach((b) => b.addEventListener('click', () => { slot = Number(b.dataset.new); const ends = [...new Set(ctx.info.slots.flatMap((x) => fixSave(x)?.endings ?? []))]; S = newSave(1, ends); begin(); }));
    el.querySelectorAll<HTMLElement>('[data-load]').forEach((b) => b.addEventListener('click', () => { slot = Number(b.dataset.load); S = fixSave(ctx.info.slots[slot]); begin(); }));
    el.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.del); popup('저장 지우기', `<p>칸 ${i + 1}의 저장을 지울까요? 되돌릴 수 없어요.</p>`, [['그만둔다', () => undefined, 'gold'], ['지운다', () => { void ctx.api.drop(i).then(() => { ctx.info.slots[i] = null; title(); }, () => toast('지우지 못했어요')); }, 'bad']]); }));
    el.querySelector('[data-auto]')?.addEventListener('click', () => { const used = ctx.info.slots.slice(0, SLOTS).map((x) => !!fixSave(x)), free = used.indexOf(false), go = (i: number): void => { slot = i; S = fixSave(ctx.info.slots[AUTO_SLOT]); begin(); };
      if (free >= 0) go(free); else popup('어느 칸에 이어 할까요', '<p>빈 칸이 없어요. 고른 칸의 저장은 이 저장으로 바뀝니다.</p>', [['그만둔다', () => undefined, 'gold'], ...[0, 1, 2].map((i) => [`칸 ${i + 1}에 덮어쓰기`, () => go(i)] as [string, () => void])]); });
  }
  function begin(): void { if (!S) return; enterLandscape(); fitParty(S); enterZone(S.zone, 'here'); }
  $('#tRank').addEventListener('click', () => ctx.openRanking()); $('#tSet').addEventListener('click', () => ctx.sound?.openSoundSettings()); $('#tKeys').addEventListener('click', () => keysWin()); $<HTMLAnchorElement>('#lobby').href = worldHome();

  // ── 전투 화면의 글자 ──
  let hudKey = '', comboN = 0; const elCombo = $('#combo');
  function hud(force = false): void {
    if (!W || !S || !Z) return; const w = W, me = w.me;
    const key = w.party.map((m) => m.id + (m.down ? 'x' : '')).join() + '|' + w.cur + '|' + me.skills.map((q) => q.id).join();
    if (force || key !== hudKey) {
      hudKey = key; $('#party').innerHTML = w.party.map((m, i) => `<div class="mem ${i === w.cur ? 'on' : ''} ${m.down ? 'down' : ''}" data-i="${i}"><i class="pic" style="background-image:url('${portrait(m.id) ?? ''}')"></i><div class="bars"><b>${m.k.name}</b><div class="bar ${i === w.cur ? '' : 'rest'}"><i></i></div></div></div>`).join('') + '<div id="gauge" class="bar"><i></i></div>';
      const other = w.party.find((m, i) => i !== w.cur && !m.down); $('#bSwap').classList.toggle('off', !other); ($('#bSwap .ic') as HTMLElement).style.backgroundImage = other ? `url("${portrait(other.id) ?? ''}")` : 'none';
      me.skills.forEach((q, i) => { ($(`#bS${i + 1} .ic`) as HTMLElement).style.backgroundImage = `url("${skillIcon(q.id) ?? elemIcon(me.k.elem) ?? ''}")`; });
      ($('#bPot .ic') as HTMLElement).style.backgroundImage = `url("${icon('potion') ?? ''}")`;
    }
    document.querySelectorAll<HTMLElement>('#party .mem').forEach((el) => { const m = w.party[Number(el.dataset.i)]; (el.querySelector('.bar i') as HTMLElement).style.transform = `scaleX(${Math.max(0, m.hp / m.max)})`; });
    const g = $('#gauge'); (g.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.min(1, w.gauge / GAUGE)})`; g.classList.toggle('full', w.gauge >= GAUGE); $('#bSwap').classList.toggle('full', w.gauge >= GAUGE);
    ($('#bSwap i') as HTMLElement).style.height = `${Math.max(0, w.swapCd / SWAP_CD) * 100}%`;
    me.skills.forEach((q, i) => { ($(`#bS${i + 1} i`) as HTMLElement).style.height = `${Math.max(0, me.cd[i] / q.cd) * 100}%`; });
    $('#bPot b').textContent = String(w.potions); $('#bPot').classList.toggle('off', w.potions <= 0);
    const b = w.boss, bb = $('#bossbar'); show(bb, !!b && !b.dead); if (b && !b.dead) { if (shownBoss !== b.name) { shownBoss = b.name; bb.querySelector('b')!.textContent = `${b.name}${rush ? ` · 연속 도전 ${rush.i + 1}/${rush.list.length}` : challenge ? ' · 기록 도전' : ''}`; bb.querySelector('span')!.textContent = b.boss!.hint; } (bb.querySelector('.bar i') as HTMLElement).style.transform = `scaleX(${Math.max(0, b.hp / b.max)})`; }
    // 연타 수: 끊기지 않고 때린 수 (둘부터 보인다. 맞거나 한동안 못 때리면 사라진다)
    if (w.streak !== comboN) { const up = w.streak > comboN; comboN = w.streak; show(elCombo, comboN >= 2); if (comboN >= 2) { elCombo.firstElementChild!.textContent = String(comboN); elCombo.classList.toggle('hot', comboN >= 20); if (up) { elCombo.classList.remove('pop'); void elCombo.offsetWidth; elCombo.classList.add('pop'); } } }
    $('#tint').classList.toggle('low', me.hp < me.max * 0.3 && !me.down); $('#tint').classList.toggle('slow', w.slowT > 0);
    const left = w.mobs.filter((m) => !m.dead).length, goal = Z.kind === 'town' ? '' : b && !b.dead ? '' : w.lock ? `남은 적 ${left}` : w.done ? (nextZone(Z.id) ? '오른쪽으로 →' : '') : '앞으로 →'; if ($('#goal').textContent !== goal) $('#goal').textContent = goal;
  }
  function onEvents(ev: Ev[]): void {
    if (!W || !S) return;
    for (const e of ev) {
      if (e.t === 'swing') { snd(e.far ? 'w_magic' : e.n === 3 ? 'w_heavy' : 'w_light', 0.95 + Math.random() * 0.1); if (e.n === 3) hintDone('atk'); }
      else if (e.t === 'hit') {
        // 타격음: 무기 소리 위에 저음 층 (둘 다 foley.ts 의 다듬는 길로 나간다). 겹쳐 나는 원소 소리는 작고 낮게 틀어 합이 쨍하지 않게 한다. 연타가 이어질수록 음이 조금씩 오르고, 큰 타격(셋째 타 · 내려찍기 · 교대 기술)은 낮고 묵직하다. 막힌 타격은 쇳소리만
        if (e.weak === -2) tone('clank', 0.8);
        else { const up = 1 + Math.min(12, W.streak) * 0.012; snd(e.big ? 'hit_heavy' : 'h_' + e.elem, e.big ? 1 : 0.85, e.big ? 0.6 : 0.4); foley('hit_' + WEAPON_HIT[W.me.id], e.big ? 0.5 : 0.36, e.big ? 0.9 : up, 70); tone(e.big ? 'heavy' : 'thump', e.big ? (e.boss ? 1 : 0.85) : 0.6, e.big ? 1 : up); if (e.kill && !e.boss) tone('kill'); if (e.big || e.kill) buzz(e.big && e.boss ? 18 : 12); }
      }
      else if (e.t === 'block') snd('warn', 1.6); else if (e.t === 'break') { snd('crit', 0.8, 0.45); tone('crit'); buzz(35); } else if (e.t === 'hurt') { snd('low', 1.3); snd('hurt'); tone('ouch'); buzz(45); } else if (e.t === 'jump') snd('roll', 1.3); else if (e.t === 'land') { snd('step_stone'); if (Z) foley('foot_' + floorOf(Z), 0.5, 0.85); } else if (e.t === 'airslash') snd('w_light', 1.35);
      else if (e.t === 'dive') { snd('hit_heavy', 0.8); hintDone('dive'); } else if (e.t === 'slide') { snd('roll'); hintDone('slide'); }
      else if (e.t === 'swap') { snd('warp'); hud(true); place(); if (!e.forced) hintDone('swap'); } else if (e.t === 'cross') { snd('crit', 1.3); buzz(25); }
      else if (e.t === 'cut') { const c = $('#cut'), k = KNIGHT[e.who]; c.innerHTML = `<b style="--c:${k.color}">${esc(k.swap.name)}</b>`; show(c); setTimeout(() => show(c, false), 420); snd('crit'); snd('ult_cutin'); buzz(30); hintDone('gauge'); hintDone('swap'); }
      else if (e.t === 'skill') { snd('b_' + e.elem); hintDone('skill'); } else if (e.t === 'boom') snd('b_' + e.elem, 0.9); else if (e.t === 'shot') snd(e.mine ? 'w_bow' : 'shoot'); else if (e.t === 'tell') { if (e.big) snd('warn'); }
      else if (e.t === 'strike') snd(e.r >= 2.4 ? 'b_' + e.elem : 'claw', e.r >= 2.4 ? 1.15 : 1); // 적의 공격이 떨어지는 순간
      else if (e.t === 'wave') snd('warn', 0.8); else if (e.t === 'potion') { snd('gulp'); hintDone('potion'); } else if (e.t === 'heal') snd('heal');
      else if (e.t === 'phase') { banner('', '공격이 달라진다'); snd('boss_charge'); buzz([40, 60, 40]); } else if (e.t === 'bossmove') { /* 이름은 예고 범위로 충분하다 */ }
      else if (e.t === 'bossdown') { snd('crit', 0.7); buzz(50); } // 다리가 무너졌다 (재의 거인)
      else if (e.t === 'die') { if (e.mob.boss) { snd('chest'); snd('victory'); tone('boss'); buzz([70, 50, 160]); bgm(Z ? tuneOf(Z, false) : 'main'); if (finisher(e.mob)) finAt = performance.now(); } else snd('monster_die'); }
      else if (e.t === 'spawn') { const id = e.mob.bossId ?? e.mob.id; if (e.mob.bossId) view.play('shock'); if (id && !challenge) for (const q of [S, entered]) if (q && !q.foes.includes(id)) q.foes.push(id); } // '다시 도전' 으로 되돌려도 만난 것은 남는다
      else if (e.t === 'down') { toast(`${josa(KNIGHT[e.who].name, '이', '가')} 쓰러졌다`); snd('defeat'); buzz(90); }
      else if (e.t === 'over') soon(900, gameOver);
      else if (e.t === 'extra') { const p = fight; fight = null; if (p) { const t = p.thing; playScene(t.after ? sceneOf(t.after, Z?.id) : undefined, (o) => { toasts(o); if (!afterScene(o)) progress(p); }, t.after && Z ? sceneKey(t.after, Z.id) : ''); } }
      else if (e.t === 'clear') { if (Z?.kind === 'boss') { settling = true; soon(performance.now() - finAt < FIN_MS ? FIN_MS : 600, () => { settling = false; settle(true, () => { if (challenge && back) { challenge = false; enterZone(back, 'here'); } else if (Z!.id === HIDDEN?.id) enterZone(S!.seen.includes('4-4') ? '4-4' : '1-1', 'here'); else { const n = nextZone(Z!.id); if (n) enterZone(n, 'left'); else place(); } }); }); } else { snd('loot3'); const g = $('#goal'); g.classList.remove('go'); void g.offsetWidth; g.classList.add('go'); } }
    }
  }
  function tick(dt: number): void {
    if (!W || !Z || !S) return; const w = W, z = Z, inp = ctl.read();
    // 눌렀는데 아무 일도 없으면 이유를 알린다
    if (inp.pot && !w.hero.dead) { if (w.potions <= 0) deny('물약이 없어요'); else if (w.me.hp >= w.me.max) deny('체력이 가득해요'); }
    if ((inp.s1 && w.me.cd[0] > 0) || (inp.s2 && w.me.cd[1] > 0)) snd('nomana');
    if (inp.swap && w.party.length > 1 && !w.party.some((m, i) => i !== w.cur && !m.down)) deny('교대할 기사가 쓰러져 있어요');
    // 보스가 나섰다: 이름을 크게 한 번 (등장 장면이 끝나고 싸움이 움직이는 첫 순간. 싸움을 세울 때 난 등장 이벤트도 이 첫 걸음에 온다 — 도감에 오르고 등장 효과가 난다)
    if (w.boss && !w.boss.dead && hiBoss !== w.boss) { hiBoss = w.boss; const b = w.boss.boss!; banner(b.title, b.name); view.play('shock'); snd('boss_appear'); snd('boss_charge'); buzz(60); }
    const aimed = w.target; w.ev = []; w.step(dt, inp); const ev = w.ev; if (ev.length) { view.events(ev, w); onEvents(ev); }
    if (inp.lock) { if (w.target !== aimed) lockSay(w.target); else if (!w.target) deny('가까이에 조준할 적이 없어요'); }
    if (W !== w || Z !== z) return; S.time += dt; if (!seen.has('move') && (walked += Math.hypot(inp.mx, inp.mz) * dt) > 0.7) hintDone('move'); hints(w, dt); if (w.lock || (w.boss && !w.boss.dead)) runT += dt; else if (z.kind !== 'town' && !w.done) runT += dt;
    // 발소리: 걸은 거리에 맞춰, 그곳의 바닥 소리로
    { const h = w.hero; if (h.walk < stepAt) stepAt = h.walk; if (h.ground && h.moving && !h.dead && h.walk - stepAt >= STRIDE) { stepAt = h.walk; foley('foot_' + floorOf(z), 0.32, 1, 140); } }
    // 틈의 기사가 건네는 말
    (z.barks ?? []).forEach((b, i) => { if (barks.includes(i) || w.hero.x < b.at) return; barks.push(i); if (challenge || !ok(S!, b.if, w.me.id)) return; for (const l of b.lines) if (!(l[0] in KNIGHT) || S!.party.includes(l[0] as KnightId)) barkQ.push(l); });
    if (barkT > 0) { barkT -= dt; if (barkT <= 0) show($('#bark'), false); } else if (barkQ.length) { const [who, , text] = barkQ.shift()!; $('#bark').innerHTML = `${who === 'narr' ? '' : `<b>${esc(whoName(who))}</b>`}${esc(text)}`; show($('#bark')); barkT = 3.4; }
    // 가까운 것
    let best: Placed | null = null, bd = 2.4; if (!w.lock) for (const p of placed) { if (p.used && p.thing.t !== 'npc' && p.thing.t !== 'save') continue; const d = Math.hypot(p.thing.x - w.hero.x, p.thing.z - w.hero.z); if (d < bd) { bd = d; best = p; } }
    if (best !== near) { near = best; const b = $('#bUse'); show(b, !!best); if (best) b.textContent = useLabel(best); }
    // 구역의 끝
    if (!leaving && !w.lock && !challenge) {
      if (w.hero.x > z.w - 1.3 && w.done && (z.kind !== 'boss' || !w.boss) && !paused()) { const n = z.id === HIDDEN?.id ? null : nextZone(z.id); leaving = true; settle(true, () => { leaving = false; if (n) enterZone(n, 'left'); else { w.hero.x = z.w - 1.8; } }); }
      else if (w.hero.x < 1.1 && inp.mx < -0.3 && !paused()) { const p = prevZone(z.id); if (p) leave(p, 'right'); }
    }
  }
  function frame(now: number): void {
    requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (talk && !talk.ask && talk.shown < talk.full.length) { talk.t += dt; const n = shownAt(talk.full, talk.t); if (n !== talk.shown) { if (!held) for (let i = talk.shown; i < n; i++) if (talkBlip(talk.who, talk.full, i)) break; /* 한 화면에 한 소리 */ talk.shown = n; dTxt.textContent = talk.full.slice(0, n); if (n >= talk.full.length) show(dMore); } }
    talkTime(dt);
    if (waitT) { const t = now - waitT; if ((!loading() && t > 150) || t > 6000) { waitT = 0; show(elLoad, false); } else if (t > 350) show(elLoad); }
    if (!W || !Z || !S) return; ctl.live = !paused();
    // 손맛의 시간: 맞는 순간에는 규칙에 넘기는 시간을 잠깐 멈추거나 줄인다 (규칙의 걸음과 차례는 그대로 — gfx/pace.ts)
    const pace = view.pace; if (paused()) pace.reset(); else pace.step(dt);
    if (!paused()) { acc += pace.sim; let n = 0; while (acc >= STEP && n++ < 5) { acc -= STEP; tick(STEP); if (!W || paused()) break; } if (n >= 5) acc = 0; } else ctl.read();
    if (!W || !Z || !S) return; hud(); view.draw(W, paused() ? 0 : pace.view, { tier: (id) => S!.tier[id] ?? 0, near: near?.key ?? null });
  }
  addEventListener('resize', () => view.resize()); document.addEventListener('visibilitychange', () => {
    last = performance.now(); acc = 0;
    // 전화가 오거나 화면이 꺼졌다: 싸우던 중이면 메뉴를 열어 세워 둔다 (돌아와서 닫으면 그 자리에서 이어진다)
    if (document.hidden && S && W && Z && Z.kind !== 'town' && !paused() && !W.over && $('#title').classList.contains('hidden')) menu();
  });
  void chapterDone; void CHAPTERS;
  // 개발 서버에서만: 화면 시험이 상태를 들여다보고 구역을 옮긴다
  if (import.meta.env.DEV) (window as unknown as { __ebell: unknown }).__ebell = { view, get w() { return W; }, get s() { return S; }, get z() { return Z; }, get rush() { return rush; }, startRush, finisher: (id: BossId) => { finWarm(id); const im = finPics.get(id), b = BOSS[id], go = (): void => void finisher({ bossId: id, boss: b, name: b.name } as unknown as Mob); if (im?.complete) go(); else im?.addEventListener('load', go, { once: true }); }, go: (id: string) => enterZone(id, 'left'), scene: (id: string) => playScene(sceneOf(id, Z?.id), () => {}, Z ? sceneKey(id, Z.id) : ''), give: (f: (s: Save) => void) => { if (S) { f(S); fitParty(S); } }, ending };
  title(); last = performance.now(); requestAnimationFrame(frame);
}
