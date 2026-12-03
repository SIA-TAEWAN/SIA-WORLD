/**
 * 시아던전: 타이틀 → 직업 고르기 → 판 (Phaser PlayScene + HTML 정보판 · 장 사이 화면) → 끝 (엔딩 / 아직 없는 장 / 게임오버).
 * 화면 글자 · 버튼 · 정보판은 HTML(#app) — shared/brand.js 가 게임 이름을 닉네임으로 바꿀 수 있게. Phaser 캔버스(#game)는 그림만.
 * 가로본능: shared/orientation.js (세로면 '가로로 돌려주세요', 시작 버튼을 누를 때 안드로이드 전체 화면 + 가로 잠금).
 * 서버 (M4, 176_dungeon.sql · dungeon-finish): 로그인(shared/auth.js — 닫힌 게임이면 로비로) → dungeon_start 가 정한 시드로 판 →
 * 장을 깰 때 · 다음 장을 시작할 때(저장 지점) · 끝날 때 기록 조각을 ./net/chunks.ts 로 보낸다 (서버가 같은 엔진으로 다시 돌려 시아코인 · 최고 점수).
 * 나갔다 오면 타이틀의 [이어하기] 로 저장한 장 처음부터 (dungeon_load). 둘이 하기 방은 M2 (서버 모드에서는 '준비 중').
 * 테스트 모드 ?local=1 (localhost) 은 서버 없이 그대로 — 둘이 하기는 ?duo=bot (2P = 봇). 주소 값은 ./net/local.ts.
 */
import './style.css';
import Phaser from 'phaser';
import {
  CHAPTERS, CLASSES, CLASS_IDS, EQUIP, P, PERKS, RING_KINDS, RING_NAMES, ROUTES, SPELLS, chapterById, chapterOf, createGame, isCast, isMagicRing,
  type ClassId, type GameEvent, type GameState,
} from './rules.ts';
import { HERO_IDS, HERO_INFO, faceUrl, type HeroId } from './assets.ts';
import { BootScene } from './scenes/BootScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { Run, type Inputs } from './game/run.ts';
import { Input } from './game/input.ts';
import { botCommands, botInput, newBotMemo, type BotMemo } from './bot.ts';
import { mountTouch, isTouchDevice, type TouchUi } from './ui/touch.ts';
import { $, closePop, esc, popOpen, popup, toast } from './ui/dom.ts';
import { Hud, updateBossBar } from './ui/hud.ts';
import { PhaseScreens } from './ui/screens.ts';
import { ringIconHtml } from './ui/icons.ts';
import {
  LOCAL_BOT, LOCAL_CLASS, LOCAL_DUO, LOCAL_GOD, LOCAL_GOLD, LOCAL_LV, LOCAL_MODE, LOCAL_ROUTE, LOCAL_SEED, LOCAL_START, partnerOf,
} from './net/local.ts';
import {
  enterLandscape, enterLobby, exitLandscape, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, worldSupabase, type SoundModule, type WorldUser,
} from './net/world.ts';
import { ApiError, createServerApi, reasonText, type ChunkAnswer, type DungeonApi, type DungeonInfo } from './net/api.ts';
import { ChunkSender } from './net/chunks.ts';
import { DUNGEON_RULES, SERVER, newRunState } from '../../../supabase/functions/_shared/dungeon/server.ts';
import { mountSeason } from '../../../shared/season.js';
import { GAME_H, GAME_W, RES } from './ui/dpr.ts';

// ---------------- 화면 틀 ----------------
const app = $('app');
app.innerHTML = `
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="play-ui hidden" id="playUi">
    <div class="hud" id="hud"></div>
    <div class="bossbar hidden" id="bossbar"></div>
    <div class="go hidden" id="go">GO →</div>
    <div class="tipbox hidden" id="tip"></div>
    <div class="mash hidden" id="mash">⚔️ 연타! 연타!</div>
    <div class="spectate hidden" id="spectate"></div>
    <div class="dialog hidden" id="dialog"></div>
    <div class="phase hidden" id="phase"></div>
    <div class="keys hidden" id="keys">←→↑↓ 이동 · Z 공격(누르고 있기) · X 점프 · V 특수 · C 아이템 · A/S 링 · Shift(또는 방향키 두 번) 대시 · Z+X 메가크래시 · Esc 멈춤</div>
  </div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="toast" id="toast"></div>`;

let menuOpen = true;
// 계절 꾸미기: 메뉴 화면에만 (판에서는 끈다)
mountSeason({ zIndex: 3, density: 0.8, when: () => menuOpen });
void mountLandscape();
// SIA WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면 풀기
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);
window.addEventListener('pagehide', () => exitLandscape());

// ---------------- 소리 ----------------
let snd: SoundModule | null = null;
let bgmScene = 'main';
const sfx = (name: string, o?: { rate?: number; volume?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없이 */ } };
/** 배경음: shared/audio/bgm/dungeon/main.mp3 (길) · boss.mp3 (보스방), 끝 화면은 common/win · lose */
function bgm(scene: string) { if (bgmScene === scene && snd) return; bgmScene = scene; try { snd?.playBgm('dungeon', scene); } catch { /* 배경음 없이 */ } }
void loadSound().then((m) => { snd = m; try { m.playBgm('dungeon', bgmScene); } catch { /* 배경음 없이 */ } }).catch(() => {});
window.addEventListener('pointerdown', () => { try { snd?.playBgm('dungeon', bgmScene); } catch { /* 배경음 없이 */ } }, { once: true });
function openSound(onClose?: () => void) { try { snd ? snd.openSoundSettings(onClose) : toast('소리 설정을 열지 못했어요'); } catch { toast('소리 설정을 열지 못했어요'); } }

// ---------------- 상태 ----------------
let game: Phaser.Game;
let pick: ClassId = LOCAL_CLASS ?? 'knight';
const input = new Input();
let touchOn = isTouchDevice();
/** 서버 (테스트 모드면 null) */
let api: DungeonApi | null = null;
let me: WorldUser | null = null;
let info: DungeonInfo | null = null;
/** 서버 판: 기록 조각 보내기 · 이 판에서 받은 시아코인 · 마지막 답 */
interface NetRun { run: string; sender: ChunkSender; coins: number; answer: ChunkAnswer | null; quit: boolean }
interface Current { run: Run; cls: ClassId; duo: boolean; ended: boolean; endTimer: number; net: NetRun | null }
let current: Current | null = null;
const touch: TouchUi = mountTouch(app, input, () => openRing());
window.addEventListener('touchstart', () => { if (!touchOn) { touchOn = true; if (current) showTouch(true); } }, { passive: true, once: true });
let touchShown = false;
function showTouch(on: boolean) {
  touchShown = on;
  touch.root.classList.toggle('hidden', !(on && touchOn));
  $('keys').classList.toggle('hidden', !(on && !touchOn));
}
const play = () => (game?.scene.getScene('play') as PlayScene | undefined) ?? null;
const hud = new Hud($('hud'), () => openRing());
const screens = new PhaseScreens($('phase'), { queue: (p, k, v) => current?.run.queue(p, k, v), sfx: (n) => sfx(n) });

/** 한 번 본 팁 (이 기기에 적어 둔다 — M4에서 계정으로). 테스트 모드는 판마다 다시 */
const TIP_STORE = 'sia:dungeon:tips';
const seenTips = new Set<string>(LOCAL_MODE ? [] : (() => { try { return JSON.parse(localStorage.getItem(TIP_STORE) ?? '[]') as string[]; } catch { return []; } })());
const saveTips = () => { if (LOCAL_MODE) return; try { localStorage.setItem(TIP_STORE, JSON.stringify([...seenTips])); } catch { /* 저장 못 해도 계속 */ } };

const STARS: Record<HeroId, number[]> = { knight: [5, 4, 4, 2], cleric: [4, 3, 4, 2], elf: [3, 3, 3, 4], thief: [2, 3, 2, 5], mage: [1, 2, 1, 3] };
const spellList = (c: ClassId) => (CLASSES[c].spells.length ? CLASSES[c].spells.map((id) => `${SPELLS[id].name}(${SPELLS[id].learn})`).join(' · ') : '없음');

// ---------------- 메뉴 ----------------
function setMenu(html: string, cls: string) {
  menuOpen = true;
  $('playUi').classList.add('hidden');
  showTouch(false);
  const m = $('menu');
  m.className = `menu m-${cls}`;
  m.innerHTML = html;
  m.classList.remove('hidden');
  return m;
}
function topbar(back: 'world' | 'title', title = '') {
  const left = back === 'world' ? `<a class="back" href="${worldHome()}">← SIA WORLD</a>` : '<button class="back" type="button" data-back>← 뒤로</button>';
  const coins = info && !LOCAL_MODE ? `<span class="pill">🪙 ${info.siaCoins.toLocaleString()}</span>` : '';
  return `<div class="topbar">${left}<span class="ttl">${title}</span><span class="sp"></span>${coins}${LOCAL_MODE ? '<span class="pill">테스트 모드</span>' : ''}</div>`;
}
function toTitleScene() {
  if (!game) return;
  const p = play();
  if (p) p.run = null;
  if (game.scene.isActive('play')) game.scene.stop('play');
  if (!game.scene.isActive('title')) game.scene.start('title');
}

function showTitle() {
  toTitleScene();
  bgm('main');
  game.events.emit('dungeon-lead', '', 'left');
  const sv = !LOCAL_MODE ? info?.saved ?? null : null;
  const best = !LOCAL_MODE && info && info.bestSolo > 0
    ? `<div class="best">최고 ${info.bestSolo.toLocaleString()}점 · ${info.bestSoloChapter}장${info.soloRank ? ` · 혼자 랭킹 ${info.soloRank}위` : ''}</div>` : '';
  const m = setMenu(`
    ${topbar('world')}
    <div class="title-main">
      <div></div>
      <div class="title-side">
        <div class="logo">시아던전</div>
        <div class="sub">다섯 모험가가 요괴에게 빼앗긴 십이지 땅을 되찾아요</div>
        ${best}
        <div class="menu-btns">
          ${sv ? `<button class="btn primary big" id="resume" type="button">이어하기 ▶ <small>${sv.chapter}장 ${esc(chapterName(sv.region))} · ${esc(CLASSES[sv.cls].name)}</small></button>` : ''}
          <button class="btn ${sv ? '' : 'primary big'}" id="solo" type="button">${sv ? '새로 하기' : '혼자 하기 ▶'}</button>
          ${LOCAL_MODE
    ? '<button class="btn" id="duo" type="button">둘이 하기 👫 <small class="tag">봇 친구</small></button>'
    : '<button class="btn soon" id="duo" type="button" disabled>둘이 하기 👫 <small>준비 중</small></button>'}
          <div class="row">
            <button class="btn" id="howBtn" type="button">🎮 조작법</button>
            ${LOCAL_MODE ? '' : '<button class="btn" id="rankBtn" type="button">🏆 랭킹</button>'}
            <button class="btn" id="soundBtn" type="button">⚙️ 설정</button>
          </div>
        </div>
      </div>
    </div>`, 'title');
  m.querySelector('#solo')!.addEventListener('click', () => {
    sfx('click');
    // 저장한 판이 있는데 새로 하면 그 판은 닫힌다 (저장은 한 사람에 하나)
    if (sv) {
      popup(`<h3>새로 할까요?</h3><p class="msg">저장한 ${sv.chapter}장 판은 더 이어할 수 없게 돼요.</p>
        <div class="btns"><button class="btn" id="nNo" type="button">아니요</button><button class="btn primary" id="nYes" type="button">새로 하기</button></div>`, (el) => {
        el.querySelector('#nNo')!.addEventListener('click', () => closePop());
        el.querySelector('#nYes')!.addEventListener('click', () => { closePop(); showSelect(false); });
      });
      return;
    }
    showSelect(LOCAL_DUO);
  });
  m.querySelector('#resume')?.addEventListener('click', () => { enterLandscape(); sfx('click'); if (sv) void startServerRun(sv.cls, sv.run); });
  m.querySelector('#rankBtn')?.addEventListener('click', async () => { sfx('click'); if (!(await openWorldRanking(me?.userId ?? null))) toast('랭킹을 열지 못했어요'); });
  m.querySelector('#duo')!.addEventListener('click', () => { sfx('click'); showSelect(true); });
  m.querySelector('#howBtn')!.addEventListener('click', () => { sfx('click'); showHow(pick); });
  m.querySelector('#soundBtn')!.addEventListener('click', () => openSound());
}

function howHtml(cls: ClassId) {
  const info = HERO_INFO[cls];
  const dash = cls === 'mage' ? '<b>💨 순간 이동</b> — 짧게 사라졌다 나타나요 (요괴를 지나감, 그동안 안 맞음)' : '<b>💨 대시</b> — 조이스틱 방향으로 (가만히 있으면 보는 쪽)';
  const slide = cls === 'thief' ? '대시 중 ⤴️ 구르기 (안 맞고 요괴를 지나감)' : '대시 중 ⤴️ 슬라이딩';
  const extra: Record<ClassId, string> = {
    knight: '',
    mage: '<div><span class="key">🔮</span>보스방 앞에서 주문 횟수가 절반 다시 차요 (명상) · 장마다 한 번 쓰러질 피해를 마력 방패가 막아요</div>',
    elf: '<div><span class="key">🏹</span>주문을 조금씩 (마법 화살 · 치유 · 화염구 · 가속)</div>',
    cleric: '<div><span class="key">☀️</span>망령 · 그림자에게 메이스가 1.5배 · 혼자 할 때 치유 +1번</div>',
    thief: '<div><span class="key">🗡️</span>등 뒤 · 공격하는 틈 · 약해진 요괴를 치면 빈틈 공격 2배 · 독침 3개로 시작</div>',
  };
  return `
    <h3>${CLASSES[cls].name} 조작법</h3>
    <div class="how">
      <div><span class="key">⚔️</span>공격 — 누르고 있으면 3연타 콤보 (3타는 넘어뜨림)</div>
      <div><span class="key">⤴️</span>점프 — 점프 중 ⚔️ 점프 공격, 점프 중 ↓+⚔️ 내려찍기</div>
      <div><span class="key">⚔️ 중 ⤴️</span>올려치기 (띄움)</div>
      <div><span class="key">⚔️+⤴️</span>메가크래시 — 둘레를 쳐 밀어내요 (체력을 조금 씀, 맞는 중에도 나감)</div>
      <div><span class="key">💨</span>${dash} · 대시 중 ⚔️ 대시 공격 · ${slide}</div>
      <div><span class="key">${info.special}</span><b>${info.specialName}</b> — ${info.specialNote}</div>
      ${extra[cls]}
      <div><span class="key">💎</span>지금 고른 링 칸 쓰기 (던질 것 · 포션 · 반지 · 주문). 링 칸: 누르면 다음, 길게 누르면 고르기</div>
      <div><span class="key">✨</span>주문 · 반지는 화면이 1초 멈추고 풀릴 때 효과가 들어가요 (그 뒤 1.5초는 주문 못 씀)</div>
      <div><span class="key">PC</span>←→↑↓ 이동 · Z 공격 · X 점프 · V 특수 · C 아이템 · A/S 링 · Shift 또는 방향키 두 번 대시 · Esc 멈춤</div>
    </div>`;
}
function showHow(cls: ClassId, onClose?: () => void) {
  popup(`${howHtml(cls)}<button class="btn primary" id="howOk" type="button">알겠어요</button>`, (el) => el.querySelector('#howOk')!.addEventListener('click', () => { closePop(); onClose?.(); }));
}

const startChapterId = () => LOCAL_START ?? 'rat';
const chapterName = (id: string) => { try { return chapterById(id).name; } catch { return id; } };
function showSelect(duo: boolean) {
  toTitleScene();
  const render = () => {
    const card = (id: HeroId) => `<button class="ch ${pick === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${HERO_INFO[id].name}">
        <img src="${faceUrl(id)}" alt=""><span class="nm">${HERO_INFO[id].name}</span><span class="spc">${HERO_INFO[id].special}</span></button>`;
    const info = HERO_INFO[pick];
    const st = STARS[pick];
    const star = (n: number) => '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i>';
    const ch = chapterById(startChapterId());
    const mate = duo ? partnerOf(pick) : null;
    const m = setMenu(`
      ${topbar('title', duo ? '직업 고르기 · 둘이 하기' : '직업 고르기')}
      <div class="select">
        <div class="pick panel">
          <div class="nm">${info.name}${mate ? ` <small class="mate">+ 봇 ${HERO_INFO[mate].name}</small>` : ''}</div>
          <table class="stars">
            <tr><th>체력</th><td>${star(st[0])}</td><th>공격</th><td>${star(st[1])}</td></tr>
            <tr><th>방어</th><td>${star(st[2])}</td><th>속도</th><td>${star(st[3])}</td></tr>
          </table>
          <div class="note"><b>${info.special} ${info.specialName}</b> — ${info.specialNote}</div>
          <div class="note">주문: ${spellList(pick)}</div>
          <div class="btns"><button class="btn sm" id="how" type="button">🎮 조작법</button><button class="btn primary start" id="go" type="button">${ch.no}장 ${esc(ch.name)} ▶</button></div>
        </div>
        <div class="grid">${HERO_IDS.map(card).join('')}</div>
      </div>`, 'select');
    m.querySelector('[data-back]')!.addEventListener('click', () => { sfx('click'); showTitle(); });
    m.querySelector('#how')!.addEventListener('click', () => showHow(pick));
    m.querySelectorAll<HTMLElement>('.ch').forEach((b) => b.addEventListener('click', () => {
      sfx('click');
      pick = b.dataset.id as HeroId;
      game.events.emit('dungeon-lead', pick, 'left');
      render();
    }));
    // 시작: 안드로이드 전체 화면 + 가로 잠금은 이 터치 안에서 바로
    m.querySelector('#go')!.addEventListener('click', () => { enterLandscape(); sfx('click'); startRun(pick, duo); });
  };
  render();
  game.events.emit('dungeon-lead', pick, 'left');
}

// ---------------- 판 ----------------
/** ?route= 의 지역 id → 장 번호 자리 (엔진 plan[장 번호 - 1]) */
function planOf(ids: string[]): string[] {
  const plan: string[] = ROUTES.map(() => '');
  for (const id of ids) { const i = ROUTES.findIndex((r) => r.includes(id)); if (i >= 0) plan[i] = id; }
  return ids.length ? plan : [];
}

function startRun(cls: ClassId, duo: boolean) {
  if (api) { void startServerRun(cls); return; }
  const seed = LOCAL_SEED ?? Math.floor(Math.random() * 2 ** 31);
  const players = duo ? [{ cls }, { cls: partnerOf(cls) }] : [{ cls }];
  const s = createGame({
    seed, players, start: startChapterId(), lv: LOCAL_LV ?? undefined, gold: LOCAL_GOLD ?? undefined, plan: planOf(LOCAL_ROUTE), god: LOCAL_GOD,
  });
  beginRun(s, cls, duo, null);
}

function beginRun(s: GameState, cls: ClassId, duo: boolean, net: NetRun | null) {
  const run = new Run(s);
  window.clearTimeout(current?.endTimer ?? 0);
  current = { run, cls, duo, ended: false, endTimer: 0, net };
  enterPlay();
}

/** 서버 판 시작 (resumeRun 이 있으면 그 판을 저장 지점부터 이어하기) */
let starting = false;
async function startServerRun(cls: ClassId, resumeRun?: string) {
  if (!api || starting) return;
  starting = true;
  const btns = document.querySelectorAll<HTMLButtonElement>('#go, #resume, #again');
  btns.forEach((b) => { b.disabled = true; });
  try {
    const st = resumeRun ? await api.load(resumeRun) : await api.start(cls, 'solo');
    const classes = st.classes.length ? st.classes : [cls];
    // 서버(dungeon-finish)가 만드는 것과 똑같이: 시드 + 직업만 (테스트 모드 값은 쓰지 않는다)
    const s = st.state ?? newRunState(st.seed, classes);
    s.events = [];
    const sender = new ChunkSender(api, st.run, st.seq);
    const net: NetRun = { run: st.run, sender, coins: 0, answer: null, quit: false };
    sender.onResult = (r) => onChunkAnswer(net, r);
    sender.onError = (e, fatal) => onChunkError(e, fatal);
    if (info) info.saved = null;
    beginRun(s, classes[0], false, net);
  } catch (e) {
    toast(reasonText(e));
    // 이어할 수 없는 판 (규칙이 바뀜 · 너무 오래됨 · 이미 끝남) → 타이틀을 다시 그린다
    if (resumeRun && e instanceof ApiError) { await refreshInfo(); showTitle(); }
  } finally {
    starting = false;
    btns.forEach((b) => { b.disabled = false; });
  }
}

/** 서버 기록 상태 다시 읽기 (실패하면 그대로) */
async function refreshInfo() {
  if (!api) return;
  try { info = await api.state(); } catch { /* 그대로 */ }
}

/** 지금까지의 기록 조각을 떼어 서버로 (장 깸 · 장 시작 = 저장 지점 · 끝 · 10분) */
function sendPiece(cur: Current, kind: 'mid' | 'save' | 'final') {
  const net = cur.net;
  if (!net) return;
  const c = cur.run.cut();
  void net.sender.push({ ...c, final: kind === 'final', save: kind === 'save' });
}

function onChunkAnswer(net: NetRun, r: ChunkAnswer) {
  net.answer = r;
  const mine = r.players[0];
  if (mine?.coins) {
    net.coins += mine.coins;
    toast(`🪙 시아코인 +${mine.coins} (${r.cleared}장까지 깸)`);
  }
  if (info && mine?.siaCoins != null) info.siaCoins = mine.siaCoins;
  if (r.final) void refreshInfo();
  paintServerLine();
}

function onChunkError(e: unknown, fatal: boolean) {
  if (fatal) toast(`${reasonText(e)} — 이 판은 더 기록되지 않아요`);
  else toast('서버에 기록을 보내지 못했어요. 다음 장에서 다시 보낼게요');
  if (e instanceof ApiError && e.message === 'old rules') toast('게임이 새로 바뀌었어요. 새로 고침해 주세요');
  paintServerLine();
}

/** 끝 화면의 서버 기록 줄 */
let resultNet: NetRun | null = null;
function paintServerLine() {
  const el = document.getElementById('srv');
  const net = resultNet;
  if (!el || !net) return;
  const s = net.sender;
  const mine = net.answer?.players[0];
  let html: string;
  if (s.dead) html = `<span>서버 기록</span><b>${esc(reasonText(s.dead))}</b>`;
  else if (s.waiting && s.stalled) html = '<span>서버 기록</span><b>보내지 못했어요 <button class="btn sm" id="srvRetry" type="button">다시 보내기</button></b>';
  else if (s.waiting) html = '<span>서버 기록</span><b>보내는 중…</b>';
  else if (mine) html = `<span>서버 기록 ✔</span><b>🪙 +${net.coins} · 최고 ${mine.best.toLocaleString()}점${mine.rank ? ` · 혼자 랭킹 ${mine.rank}위` : ''}</b>`;
  else html = '<span>서버 기록</span><b>깬 장이 없어요</b>';
  el.innerHTML = html;
  el.querySelector('#srvRetry')?.addEventListener('click', () => { void s.retry().then(paintServerLine); paintServerLine(); });
}

function enterPlay() {
  const cur = current!;
  menuOpen = false;
  $('menu').classList.add('hidden');
  closePop();
  $('playUi').classList.remove('hidden');
  showTouch(true);
  hud.setup(cur.run.s);
  $('pauseBtn').addEventListener('click', () => { sfx('click'); togglePause(); });
  touch.setSpecial(HERO_INFO[cur.cls].special, HERO_INFO[cur.cls].specialName);
  input.clear();
  input.enabled = true;
  input.onPause = () => togglePause();
  bossCache = {};
  uiCache = {};
  curseSkip.clear();
  const memo0: BotMemo = newBotMemo();
  const memo1: BotMemo = newBotMemo();
  const read = (): Inputs => {
    const s = cur.run.s;
    let i0: number;
    if (LOCAL_BOT) { for (const c of botCommands(s, 0, memo0)) cur.run.queue(0, c.kind, c.value); i0 = botInput(s, 0, memo0); }
    else i0 = input.read();
    if (!cur.duo) return i0;
    for (const c of botCommands(s, 1, memo1)) cur.run.queue(1, c.kind, c.value);
    return [i0, botInput(s, 1, memo1)];
  };
  const begin = () => {
    play()!.begin(cur.run, { input: read, sfx, event: (e, s) => onGameEvent(e, s), frame: () => frame() });
  };
  game.scene.stop('title');
  const sc = play()!;
  sc.events.once('create', begin);
  if (game.scene.isActive('play')) sc.scene.restart();
  else game.scene.start('play');
}

function togglePause() {
  const cur = current;
  if (!cur || cur.ended) return;
  if (cur.run.s.phase === 'dead') return;
  if (cur.run.paused) { cur.run.paused = false; closePop(); input.enabled = true; return; }
  cur.run.paused = true;
  input.enabled = false;
  touch.reset();
  popup(`<h3>멈춤</h3>
    <div class="col">
      <button class="btn primary" id="resume" type="button">계속하기 ▶</button>
      <button class="btn" id="how" type="button">🎮 조작법</button>
      <button class="btn" id="snd" type="button">⚙️ 소리</button>
      <button class="btn danger" id="quit" type="button">그만두기</button>
    </div>`, (el) => {
    el.querySelector('#resume')!.addEventListener('click', () => togglePause());
    el.querySelector('#how')!.addEventListener('click', () => showHow(cur.cls, () => { cur.run.paused = false; togglePause(); }));
    el.querySelector('#snd')!.addEventListener('click', () => openSound());
    el.querySelector('#quit')!.addEventListener('click', () => { closePop(); endRun(); });
  });
}
document.addEventListener('visibilitychange', () => { if (document.hidden && current && !current.run.paused && !current.ended && current.run.s.phase === 'play') togglePause(); });

/** 링 펼치기 (링 칸 길게 누르기 · 정보판 링 칸 누르기) → 바로 고르기 (명령 'ring') */
function openRing() {
  const cur = current;
  if (!cur || cur.ended || cur.run.paused || popOpen()) return;
  const s = cur.run.s;
  const p = s.players[0];
  const kinds = RING_KINDS.map((k, i) => ({ k, i, n: p.ring[i] })).filter((o) => o.n > 0);
  if (!kinds.length) { toast('링이 비었어요'); return; }
  cur.run.paused = true;
  touch.reset();
  const locked = s.spellLock > 0 || !!s.freeze;
  const group = (title: string, list: typeof kinds) => (list.length ? `<div class="rp-group"><small>${title}</small><div class="ringpick">${list.map((o) =>
    `<button class="btn rp ${o.i === p.sel ? 'primary' : ''} ${locked && isCast(o.k) ? 'dim' : ''}" type="button" data-i="${o.i}"><span class="ico">${ringIconHtml(o.k)}</span>${RING_NAMES[o.k]} <b>×${o.n}</b></button>`).join('')}</div></div>` : '');
  const items = kinds.filter((o) => !isCast(o.k));
  const rings = kinds.filter((o) => isMagicRing(o.k));
  const spells = kinds.filter((o) => isCast(o.k) && !rings.includes(o));
  popup(`<h3>링 고르기</h3>${group('아이템', items)}${group('마법 반지', rings)}${group('주문', spells)}<button class="btn sm" id="rpClose" type="button">닫기</button>`, (el) => {
    const close = () => { closePop(); cur.run.paused = false; };
    el.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => { cur.run.queue(0, 'ring', Number(b.dataset.i)); sfx('click'); close(); }));
    el.querySelector('#rpClose')!.addEventListener('click', close);
  });
}

/** 저주받은 무기 확인 창 (엔진이 위에 서 있는 동안 30틱마다 curseAsk) — 고르지 않고 닫으면 떨어질 때까지 다시 묻지 않음 */
const curseSkip = new Map<number, number>();
function askCurse(drop: number) {
  const cur = current;
  if (!cur || cur.ended || popOpen()) return;
  const t = curseSkip.get(drop);
  if (t !== undefined && cur.run.s.tick - t < 75) { curseSkip.set(drop, cur.run.s.tick); return; }
  cur.run.paused = true;
  input.enabled = false;
  touch.reset();
  const done = () => { closePop(); cur.run.paused = false; input.enabled = true; };
  popup(`<h3>🩸 기운이 좋지 않은 무기…</h3>
    <p class="msg">그래도 들까요? 공격은 무기 +2와 같지만 <b>칠 때마다 가끔 체력이 조금 깎여요</b>. 한번 들면 이번 판에서는 다른 무기로 못 바꿔요.<br>
    요괴를 <b>${cur.duo ? EQUIP.curseKillsDuo : EQUIP.curseKillsSolo}마리</b> 쓰러뜨리면 저주가 풀려 성스러운 무기가 돼요.</p>
    <div class="btns"><button class="btn" id="cgold" type="button">금화로 바꾸기 🪙 ${EQUIP.curseGold}</button><button class="btn danger" id="ctake" type="button">들기 🩸</button></div>
    <button class="btn sm" id="cleave" type="button">그냥 두기</button>`, (el) => {
    el.querySelector('#ctake')!.addEventListener('click', () => { cur.run.queue(0, 'curse', 1); done(); });
    el.querySelector('#cgold')!.addEventListener('click', () => { cur.run.queue(0, 'curse', 0); done(); });
    el.querySelector('#cleave')!.addEventListener('click', () => { curseSkip.set(drop, cur.run.s.tick); done(); });
  });
}

function endRun() {
  const cur = current;
  if (!cur) return;
  // 서버 판을 도중에 그만둠: 지금까지를 보내 둔다 (판은 닫지 않는다 — 저장한 장 처음부터 이어할 수 있다)
  if (cur.net && !cur.run.over) { cur.net.quit = true; sendPiece(cur, 'mid'); }
  cur.ended = true;
  window.clearTimeout(cur.endTimer);
  input.enabled = false;
  touch.reset();
  resultNet = cur.net;
  showResult(cur.run.s, cur.cls, cur.duo);
  current = null;
}

// ---------------- 사건 → 화면 (팁 · 저주 무기 · 끝) ----------------
let tipTimer = 0;
const tipQueue: string[] = [];
const TIP_BUTTON: Record<string, Parameters<TouchUi['flash']>[0]> = {
  combo: 'atk', dash: 'dash', jump: 'jump', special: 'special', ring: 'ring', spell: 'item', upper: 'jump', mega: 'mega', break: 'atk', pick: 'special',
};
function showTip(id: string, cls: ClassId, s: GameState) {
  const ch = chapterOf(s);
  let text = id === 'special' ? ch.specialTips?.[cls] ?? '' : ch.tips[id] ?? '';
  if (id === 'spell' && !CLASSES[cls].spells.length) text = '';
  if (!text || seenTips.has(id)) return;
  seenTips.add(id);
  saveTips();
  tipQueue.push(`${id}|${text}`);
  if (!tipTimer) nextTip();
}
function nextTip() {
  const t = tipQueue.shift();
  const el = $('tip');
  if (!t) { el.classList.add('hidden'); touch.flash(null); tipTimer = 0; return; }
  const i = t.indexOf('|');
  const id = t.slice(0, i), text = t.slice(i + 1);
  el.textContent = text;
  el.classList.remove('hidden');
  touch.flash(TIP_BUTTON[id] ?? null);
  tipTimer = window.setTimeout(nextTip, 4800);
}

function onGameEvent(e: GameEvent, s: GameState) {
  const cur = current;
  if (!cur) return;
  if (e.t === 'tip') showTip(e.id, cur.cls, s);
  if (e.t === 'curseAsk' && e.p === 0 && !LOCAL_BOT) askCurse(e.drop);
  if (e.t === 'cursed' && e.p === 0) toast('🩸 저주받은 무기를 들었어요');
  if (e.t === 'holyWeapon' && e.p === 0) toast('🌟 성스러운 무기가 되었어요!');
  if (e.t === 'chapter') { tipQueue.length = 0; }
  // 서버 기록 조각: 이 틱까지 (장 깸 → 시아코인 · 장 시작 → 저장 지점 · 끝)
  if (cur.net) {
    if (e.t === 'clear') sendPiece(cur, 'mid');
    else if (e.t === 'chapter') sendPiece(cur, 'save');
    else if (e.t === 'end' || e.t === 'over') sendPiece(cur, 'final');
  }
  if (e.t === 'end' || e.t === 'over') {
    // 연출을 조금 보여 주고 끝 화면으로
    cur.endTimer = window.setTimeout(() => { if (current === cur) endRun(); }, e.t === 'end' ? 1800 : 1600);
  }
}

// ---------------- 정보판 (프레임마다, 바뀐 것만) ----------------
let bossCache: Record<string, string> = {};
let uiCache: Record<string, string> = {};
function setHidden(id: string, hide: boolean) { const k = `${id}.h`; const v = hide ? '1' : '0'; if (uiCache[k] !== v) { uiCache[k] = v; $(id).classList.toggle('hidden', hide); } }

function frame() {
  const cur = current;
  if (!cur) return;
  const s = cur.run.s;
  const me = s.players[0];
  const ch = chapterOf(s);
  hud.update(s);
  // 한 장에서 오래 머물면 조각을 잘라 보낸다 (서버 한 번 다시 돌리기가 짧게)
  if (cur.net && cur.run.log.ticks >= SERVER.cutTicks) sendPiece(cur, 'mid');
  bgm(s.bossRoom && (s.phase === 'play' || s.phase === 'dead') ? 'boss' : 'main');
  updateBossBar($('bossbar'), s, bossCache);
  screens.update(s);
  const between = !!screens.active;
  // 화면 버튼: 장 사이 화면에서는 숨김
  const wantTouch = !between && !cur.ended;
  if (wantTouch !== touchShown) showTouch(wantTouch);
  setHidden('go', !(s.go && !s.lock && s.phase === 'play' && Math.floor(performance.now() / 400) % 2 === 0));
  // 링 칸 · 특수 버튼 (화면 버튼)
  const kind = RING_KINDS[me.sel];
  const has = me.ring[me.sel] > 0;
  const dim = has && isCast(kind) && (s.spellLock > 0 || !!s.freeze);
  const rk = `${has ? kind : ''}|${me.ring[me.sel]}|${dim}`;
  if (uiCache.ring !== rk) { uiCache.ring = rk; touch.setRing(has ? ringIconHtml(kind) : null, me.ring[me.sel], dim); }
  const sp = CLASSES[me.cls].special;
  if (sp.kind === 'turn') { const k = String(Math.round((me.spCd / sp.cd) * 40)); if (uiCache.cd !== k) { uiCache.cd = k; touch.setCooldown(me.spCd / sp.cd); } }
  if (me.cls === 'thief') {
    const near = s.props.some((pr) => !pr.broken && pr.kind === 'chest' && Math.abs(pr.x - me.x) <= PERKS.pickReach * P && Math.abs(pr.y - me.y) <= 30 * P);
    if (uiCache.pick !== String(near)) { uiCache.pick = String(near); touch.setSpecial(near ? '🔓' : HERO_INFO.thief.special, near ? '따기' : HERO_INFO.thief.specialName); }
  }
  // 붙잡힘: 연타
  setHidden('mash', !(me.act === 'grabbed' && me.mode === 'play'));
  // 들어가기 대사 (장마다)
  const intro = s.phase === 'intro' ? `${s.region}` : '';
  if (uiCache.intro !== intro) {
    uiCache.intro = intro;
    const d = $('dialog');
    d.classList.toggle('hidden', !intro);
    if (intro) {
      d.innerHTML = `<div class="lines"><p class="chn">${s.chapter}장 ${esc(ch.name)}</p>${ch.intro.map((l) => `<p>${esc(l)}</p>`).join('')}</div><button class="btn sm" id="skip" type="button">건너뛰기 ▶</button>`;
      d.querySelector('#skip')!.addEventListener('click', () => cur.run.queue(0, 'skip', 0));
    }
  }
  // 둘이 하기: 나만 쓰러지면 지켜보기 + [이어하기]
  const spect = cur.duo && me.mode === 'dead' && s.phase === 'play' && me.actT >= 70 ? `${s.continues}` : '';
  if (uiCache.spect !== spect) {
    uiCache.spect = spect;
    const el = $('spectate');
    el.classList.toggle('hidden', !spect);
    if (spect) {
      el.innerHTML = `<span>👀 쓰러졌어요 — 친구가 싸우는 동안 지켜봐요</span>${s.continues > 0
        ? `<button class="btn primary sm" id="spCont" type="button">이어하기 (남은 ${s.continues}번)</button>` : '<span class="pill">이어하기 없음</span>'}`;
      el.querySelector('#spCont')?.addEventListener('click', () => { cur.run.queue(0, 'continue', 1); sfx('click'); });
    }
  }
  // 모두 쓰러짐: 게임이 멈추고 [이어하기] / [끝내기]
  if (s.phase === 'dead' && !popOpen() && !LOCAL_BOT) {
    input.enabled = false;
    touch.reset();
    uiCache.deadPop = '1';
    popup(`<h3>쓰러졌어요…</h3><p class="msg">이어하면 체력이 가득 찬 채 그 자리에서 일어나요.<br>레벨 · 장비 · 아이템은 그대로, <b>점수는 0부터</b> (최고 점수 ${s.best.toLocaleString()}는 남아요)</p>
      <div class="btns"><button class="btn danger" id="end" type="button">끝내기</button><button class="btn primary" id="cont1" type="button">이어하기 (남은 ${s.continues}번)</button></div>`, (el) => {
      el.querySelector('#cont1')!.addEventListener('click', () => { cur.run.queue(0, 'continue', 1); closePop(); input.enabled = true; uiCache.deadPop = ''; });
      el.querySelector('#end')!.addEventListener('click', () => { cur.run.queue(0, 'continue', 0); closePop(); uiCache.deadPop = ''; });
    });
  } else if (uiCache.deadPop === '1' && s.phase !== 'dead') {
    // 둘이 하기에서 친구(봇)가 먼저 이어해서 판이 다시 돌면 창을 닫는다
    uiCache.deadPop = '';
    closePop();
    input.enabled = true;
  }
}

// ---------------- 끝 화면 (엔딩 · 아직 없는 장 · 게임오버 · 그만두기) ----------------
function showResult(s: GameState, cls: ClassId, duo: boolean) {
  const net = resultNet;
  // 서버 판을 도중에 그만둠 → [이어하기] (저장한 장 처음부터, dungeon_load)
  const quit = !!net && net.quit && !net.sender.dead;
  // 저장 지점은 장 시작이라, 장을 깬 뒤 상점 · 갈림길에서 그만둬도 그 장 처음부터
  const saveCh = Math.max(1, s.chapter);
  toTitleScene();
  game.events.emit('dungeon-lead', cls, 'left');
  const won = s.phase === 'end' && s.won === 1;
  const open = s.phase === 'end' && !won;
  const head = won ? '🎉 엔딩 — 요괴 궁궐을 되찾았어요!' : open ? '여기까지 열려 있어요' : s.phase === 'over' ? '게임 오버' : '그만두었어요';
  const sec = Math.floor(s.chapterT / 60);
  const cleared = s.phase === 'end' ? s.chapter : Math.max(0, s.chapter - 1);
  const rows = s.players.map((p) => `
          <div class="row"><span><img class="mini" src="${faceUrl(p.cls)}" alt=""> ${CLASSES[p.cls].name}</span><b>Lv ${p.lv} · 🪙 ${p.gold}${p.named === 2 ? ' · ⚔️🌟' : ''}</b></div>
          <div class="row"><span>쓰러뜨린 요괴</span><b>${p.kills}</b></div>`).join('');
  const m = setMenu(`
    ${topbar('world')}
    <div class="result">
      <div></div>
      <div class="res-card panel">
        <div class="head ${won || open ? 'win' : ''}">${head}</div>
        ${open ? '<div class="small">다음 장은 준비 중이에요 — 곧 열려요!</div>' : ''}
        <div class="score">${s.best.toLocaleString()}<small>점 (최고)</small></div>
        <div class="rows">
          <div class="row"><span>깬 장</span><b>${cleared}장 · ${esc(s.path.map((id) => chapterById(id).name).join(' → '))}</b></div>
          <div class="row"><span>이번 장 시간</span><b>${Math.floor(sec / 60)}분 ${sec % 60}초</b></div>
          <div class="row"><span>이어하기</span><b>${s.continuesUsed}번</b></div>
          ${rows}
          ${net ? '<div class="row" id="srv"></div>' : ''}
        </div>
        ${quit ? `<div class="small">저장한 ${saveCh}장 처음부터 이어할 수 있어요</div>` : ''}
        <div class="btns"><button class="btn" id="toTitle" type="button">타이틀</button><button class="btn primary" id="again" type="button">${quit ? '이어하기 ▶' : '다시 하기 ▶'}</button></div>
      </div>
    </div>`, 'result');
  sfx(won || open ? 'win' : 'lose');
  bgm(quit ? 'main' : won || open ? 'win' : 'lose');
  paintServerLine();
  m.querySelector('#toTitle')!.addEventListener('click', async () => {
    sfx('click');
    if (net) { await net.sender.idle(); await refreshInfo(); }
    showTitle();
  });
  m.querySelector('#again')!.addEventListener('click', async () => {
    enterLandscape();
    sfx('click');
    if (quit && net) { await net.sender.idle(); void startServerRun(cls, net.run); return; }
    startRun(cls, duo);
  });
}

// ---------------- 시작 ----------------
/** 연결 못 함 · 사람이 많음 같은 안내만 있는 화면 */
function message(html: string) {
  const m = $('menu');
  m.className = 'menu m-title';
  m.innerHTML = `<div class="panel msgbox">${html}</div>`;
}

/** 서버 모드: 로그인(닫힌 게임이면 shared/auth.js 가 로비로) · 접속 인원 · 기록 읽기 */
async function connect(): Promise<boolean> {
  try {
    const auth = await loadAuth();
    me = await auth.requireLogin();
    auth.onSignedOut(() => location.replace(auth.loginUrl()));
    const lobby = await enterLobby(me);
    if (lobby?.full) {
      void lobby.leave();
      message(`지금은 시아던전에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 SIA WORLD로</a>`);
      return false;
    }
    api = createServerApi(await worldSupabase());
    info = await api.state();
    if (info.rules && info.rules !== DUNGEON_RULES) {
      message(`게임이 새로 바뀌었어요.<br/>새로 고침해 주세요.<br/><br/><button class="btn primary" id="reload" type="button">새로 고침</button>`);
      document.getElementById('reload')?.addEventListener('click', () => location.reload());
      return false;
    }
    if (info.staleSave) toast('게임이 새로워져서 저장한 판은 이어할 수 없어요');
    return true;
  } catch (e) {
    message(`SIA WORLD에 연결하지 못했어요.<br/>${e instanceof ApiError ? esc(reasonText(e)) : '인터넷 연결을 확인하고 다시 시도해 주세요.'}<br/><br/>
      <button class="btn primary" id="retry" type="button">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 SIA WORLD로</a>`);
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    return false;
  }
}

async function main() {
  if (!LOCAL_MODE && !(await connect())) return;
  try { await Promise.race([document.fonts.load('28px Jua'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* 기본 글꼴 */ }
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GAME_W * RES,
    height: GAME_H * RES,
    backgroundColor: '#2b2350',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    // 조작은 HTML 버튼 · 키보드(Input) 로만 받는다 (Phaser 손가락 좌표는 쓰지 않는다)
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: { antialias: true, roundPixels: false },
    scene: [BootScene, TitleScene, PlayScene],
  });
  await new Promise<void>((r) => game.events.once('dungeon-ready', () => r()));
  const refit = () => { try { game.scale.refresh(); } catch { /* 아직 없음 */ } };
  const refitSoon = () => { refit(); setTimeout(refit, 150); setTimeout(refit, 600); };
  window.addEventListener('resize', refitSoon);
  window.addEventListener('orientationchange', refitSoon);
  window.visualViewport?.addEventListener('resize', refitSoon);
  (window as unknown as { __dungeon?: unknown }).__dungeon = LOCAL_MODE ? {
    get state() { return current?.run.s ?? null; },
    get run() { return current?.run ?? null; },
    chapters: CHAPTERS,
    get game() { return game; },
    classes: CLASS_IDS,
    /** 확인용: 자동 플레이가 지금 누를 입력 비트 (Playwright 가 이것을 키 · 버튼으로 누른다) */
    botBits: (() => { const memo = newBotMemo(); return () => (current ? botInput(current.run.s, 0, memo) : 0); })(),
    /** 확인용: 바로 시작 (직업 · 둘이) */
    start: (c: ClassId, duo = LOCAL_DUO) => startRun(c, duo),
  } : undefined;
  if (LOCAL_MODE && LOCAL_BOT) { startRun(pick, LOCAL_DUO); return; }
  showTitle();
}
void main();
