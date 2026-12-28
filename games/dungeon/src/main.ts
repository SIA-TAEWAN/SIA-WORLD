/**
 * 시아던전: 타이틀 → 직업 고르기 → 판 (Phaser PlayScene + HTML 정보판 · 장 사이 화면) → 끝 (엔딩 / 아직 없는 장 / 게임오버).
 * 화면 글자 · 버튼 · 정보판은 HTML(#app) — shared/brand.js 가 게임 이름을 닉네임으로 바꿀 수 있게. Phaser 캔버스(#game)는 그림만.
 * 가로본능: shared/orientation.js (세로면 '가로로 돌려주세요', 시작 버튼을 누를 때 안드로이드 전체 화면 + 가로 잠금).
 * 서버 (M4, 176_dungeon.sql · dungeon-finish): 로그인(shared/auth.js — 닫힌 게임이면 로비로) → dungeon_start 가 정한 시드로 판 →
 * 장을 깰 때 · 다음 장을 시작할 때(저장 지점) · 끝날 때 기록 조각을 ./net/chunks.ts 로 보낸다 (서버가 같은 엔진으로 다시 돌려 해피코인 · 최고 점수).
 * 나갔다 오면 타이틀의 [이어하기] 로 저장 지점(장 처음 · 상점 · 갈림길 입구)부터 (dungeon_load — 그 사이 쓴 이어하기는 돌아오지 않는다).
 * 둘이 하기 (M2, 시아보글 방식): 타이틀 → 방 목록 · 대기실 (./duo/ui.ts) → 판 (방장 기기가 엔진 · 기록 · 조각 보내기, 손님 기기는 방장이 보낸
 * 입력 · 명령 줄로 같은 엔진 + 롤백 예측 — ./duo/session.ts) → 결과 → 대기실. 끊김 · 숨긴 탭은 watchDuo.
 * 테스트 모드 ?local=1 (localhost) 은 서버 없이 — 둘이 하기는 같은 브라우저 창 두 개의 방(BroadcastChannel), ?duo=bot 이면 2P = 봇. 주소 값은 ./net/local.ts.
 */
import './style.css';
import Phaser from 'phaser';
import {
  CHAPTERS, CLASSES, CLASS_IDS, ENDINGS, EQUIP, P, PERKS, RING_KINDS, RING_NAMES, ROUTES, SPELLS, chapterById, chapterOf, createGame, isCast, isMagicRing,
  type ClassId, type CommandKind, type GameEvent, type GameState,
} from './rules.ts';
import { HERO_IDS, HERO_INFO, endingBgOf, faceUrl, type HeroId } from './assets.ts';
import { BootScene } from './scenes/BootScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { Run, type Inputs, type PieceKind } from './game/run.ts';
import { Input } from './game/input.ts';
import { botCommands, botInput, newBotMemo, type BotMemo } from './bot.ts';
import { mountTouch, isTouchDevice, type TouchUi } from './ui/touch.ts';
import { $, closePop, esc, popOpen, popup, toast } from './ui/dom.ts';
import { Hud, updateBossBar } from './ui/hud.ts';
import { PhaseScreens, endingHtml, pathMapHtml } from './ui/screens.ts';
import { ringIconHtml, spellIconHtml, watchIcons } from './ui/icons.ts';
import {
  LOCAL_BOT, LOCAL_CLASS, LOCAL_DUO, LOCAL_GOD, LOCAL_GOLD, LOCAL_LAG, LOCAL_LV, LOCAL_MODE, LOCAL_ROUTE, LOCAL_SEED, LOCAL_START, partnerOf,
} from './net/local.ts';
import {
  enterLandscape, enterLobby, exitLandscape, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, worldRealtime, worldSupabase,
  type SoundModule, type WorldUser,
} from './net/world.ts';
import {
  ApiError, answerMissions, createServerApi, localMissions, localMissionsAdd, reasonText, type ChunkAnswer, type ChunkPlayer, type DungeonApi, type DungeonInfo,
} from './net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, MissionTally } from '../../../supabase/functions/_shared/dungeon/missions.ts';
import { createMissionStore, missionsHtml } from '../../../shared/missions-ui.js';
import { LocalChannel, SupaChannel, type NetMsg, type RealtimeClient } from './net/channel.ts';
import { createDuoUi, type DuoApi, type DuoStart, type DuoUi } from './duo/ui.ts';
import { GuestSession, HostSession } from './duo/session.ts';
import type { ChannelFactory, DuoRoom } from './duo/room.ts';
import { EMOTES, EMOTE_RECV_GAP_MS, EmoteGate, emoteChips, emoteText, readEmote } from './duo/emote.ts';
import { debugEvent, debugLine, debugOn } from './ui/debug.ts';
import { ChunkSender } from './net/chunks.ts';
import { DUNGEON_RULES, newRunState } from '../../../supabase/functions/_shared/dungeon/server.ts';
import { mountSeason } from '../../../shared/season.js';
import { guardGl } from '../../../shared/gl-guard.js';
import { GAME_H, GAME_W, keepFit, RES } from './ui/dpr.ts';

// ---------------- 화면 틀 ----------------
const app = $('app');
app.innerHTML = `
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="play-ui hidden" id="playUi">
    <div class="hud" id="hud"></div>
    <div class="bossbar hidden" id="bossbar"></div>
    <div class="go-hint hidden" id="goHint">GO →</div>
    <div class="tipbox hidden" id="tip"></div>
    <div class="mash hidden" id="mash">⚔️ 연타! 연타!</div>
    <div class="pot-hint hidden" id="potHint">💎 포션!</div>
    <div class="spectate hidden" id="spectate"></div>
    <div class="dialog hidden" id="dialog"></div>
    <div class="phase hidden" id="phase"></div>
    <div class="netwait hidden" id="netwait">방장 기기를 기다리는 중…</div>
    <button class="iconbtn chat hidden" id="chatBtn" type="button" aria-label="대화">💬</button>
    <div class="chips hidden" id="chips">${emoteChips()}</div>
    <div class="keys hidden" id="keys">←→↑↓ 이동 · Z 공격(누르고 있기) · X 점프 · V 특수 · C 아이템 · A/S 링 · Shift(또는 방향키 두 번) 대시 · Z+X 메가크래시 · Esc 멈춤</div>
  </div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="toast" id="toast"></div>`;

let menuOpen = true;
// 계절 꾸미기: 메뉴 화면에만 (판에서는 끈다). #stage 안 (#game 위 · #app 아래 쪽)으로 옮긴다:
// #stage 는 position:fixed 라 따로 쌓이는 층이어서, body 에 두면 조작법 · 멈춤 같은 창(#overlay)보다 위에 그려진다
mountSeason({ zIndex: 3, density: 0.8, when: () => menuOpen });
{ const fx = document.querySelector('canvas.season-fx'); if (fx) $('stage').insertBefore(fx, $('app')); }
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면 풀기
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
/** 서버 판: 기록 조각 보내기 · 이 판에서 받은 해피코인 · 마지막 답 */
interface NetRun { run: string; sender: ChunkSender; coins: number; answer: ChunkAnswer | null; quit: boolean }
/** 둘이 하기 (방) 한 판 */
interface DuoGame {
  role: 'host' | 'guest';
  me: 0 | 1;
  names: [string, string];
  ids: [string, string];
  room: DuoRoom;
  run: string;
  host: HostSession | null;
  guest: GuestSession | null;
  /** 방장: 손님이 끊겨 고르는 중 · 손님: 방장이 판을 그만둠 */
  lost: boolean;
  /** 방장: 고르는 창을 연 까닭 (leave = 손님이 나갔다고 알림 · quiet = 소식이 끊김 — 이때만 손님 입력이 다시 오면 창을 닫고 이어 간다) */
  lostBy: 'leave' | 'quiet' | null;
  quit: boolean;
  /** 손님: 방장의 'end' 가 알려 준 마지막 틱 · 그 틱을 기다리는 끝 시각 (입력 줄이 'end' 보다 늦게 올 수 있다) */
  endK: number | null;
  endBy: number;
  /** 손님: 방장이 알려 준 서버 기록 답 (마지막) · 받은 해피코인 */
  relay: ChunkAnswer | null;
  coins: number;
  offMsg: (() => void) | null;
  timer: number;
  /** 마지막으로 판을 돌린 시각 (숨긴 탭에서 watchDuo 가 이어 돌린다) */
  pumpAt: number;
}
interface Current {
  /** 확정 판 (혼자 · 방장: 이것이 판, 손님: 방장 줄을 돌린 확정 상태) */
  run: Run;
  /** 그리는 판 (손님: 예측한 판 · 그 밖에는 run) */
  view: Run;
  cls: ClassId;
  /** 두 사람 판 (봇 친구 포함) */
  duo: boolean;
  /** 이 기기 사람 (손님 = 1) */
  me: number;
  ended: boolean;
  endTimer: number;
  net: NetRun | null;
  online: DuoGame | null;
  inputs: () => Inputs;
}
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
const screens = new PhaseScreens($('phase'), { queue: (_p, k, v) => cmd(k, v), sfx: (n) => sfx(n) });

/** 내 명령 (링 · 이어하기 · 상점 · 갈림길 · 저주 무기 · 건너뛰기): 혼자 · 방장은 다음 틱에, 손님은 방장에게 보내 방장이 틱을 매긴다 */
function cmd(kind: CommandKind, value: number) {
  const cur = current;
  if (!cur || cur.ended) return;
  if (cur.online?.guest) cur.online.guest.command(kind, value);
  else cur.run.queue(cur.me, kind, value);
}

/** 한 번 본 팁 (이 기기에 적어 둔다 — M4에서 계정으로). 테스트 모드는 판마다 다시 */
const TIP_STORE = 'sia:dungeon:tips';
const seenTips = new Set<string>(LOCAL_MODE ? [] : (() => { try { return JSON.parse(localStorage.getItem(TIP_STORE) ?? '[]') as string[]; } catch { return []; } })());
const saveTips = () => { if (LOCAL_MODE) return; try { localStorage.setItem(TIP_STORE, JSON.stringify([...seenTips])); } catch { /* 저장 못 해도 계속 */ } };

const STARS: Record<HeroId, number[]> = { knight: [5, 4, 4, 2], cleric: [4, 3, 4, 2], elf: [3, 3, 3, 4], thief: [2, 3, 2, 5], mage: [1, 2, 1, 3] };
const spellList = (c: ClassId) => (CLASSES[c].spells.length ? CLASSES[c].spells.map((id) => `<span class="sp">${spellIconHtml(id)}${SPELLS[id].name}(${SPELLS[id].learn})</span>`).join(' ') : '없음');
watchIcons();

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
  const left = back === 'world' ? `<a class="back" href="${worldHome()}">← HAPPY WORLD</a>` : '<button class="back" type="button" data-back>← 뒤로</button>';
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

// ---------------- 🎯 오늘의 미션 (진행 · 보상은 서버 dungeon_finish_verified → _mission_add('dungeon'), 20261208070359_dungeon_missions.sql) ----------------
const misText = (m: MissionRow) => rowText(MISSIONS, m);
const mis = createMissionStore({
  fetch: () => (api ? api.missions() : Promise.resolve(localMissions())),
  empty: (day) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => renderMisPill(),
});
/** 판 중 알림 (판을 시작할 때의 오늘 진행 + 이 판에서 내가 센 통계) */
let misWatch = createMissionWatch(MISSIONS, null, () => {});
let misTally: MissionTally | null = null;
/** 마지막으로 서버 답을 받았을 때의 내 판 통계 — 그 답의 진행에는 이미 들어 있으므로 알림에서는 그 뒤에 늘어난 만큼만 더한다 */
let misBase: Record<string, number> | null = null;
/** 판 통계 − 서버가 이미 센 몫 (하루 최대값 통계는 빼지 않는다) */
function misSince(mine: Record<string, number>): Record<string, number> {
  if (!misBase) return mine;
  const out: Record<string, number> = {};
  for (const k of Object.keys(mine)) out[k] = (MISSIONS.max as readonly string[]).includes(k) ? mine[k] : Math.max(0, mine[k] - (misBase[k] ?? 0));
  return out;
}
/** 이번 판에서 깬 미션 · 받은 코인 (조각 답마다 모은다 — 결과 창) */
let runNewly = new Set<string>();
let runGained = 0;
/** 관리자 모드 판: 서버가 미션을 세지 않는다 */
let runAdmin = false;
function renderMisPill() {
  const pill = document.getElementById('misPill');
  if (!pill) return;
  const v = mis.today();
  pill.classList.toggle('hidden', !v);
  if (v) pill.textContent = `🎯 ${v.list.filter((m) => m.done).length}/3`;
}
function openMissions() {
  const v = mis.today();
  if (!v) return;
  sfx('click');
  popup(`${missionsHtml({ ...v, gained: 0, newly: [] }, misText)}<div class="btns"><button class="btn" id="misClose" type="button">닫기</button></div>`,
    (el) => el.querySelector('#misClose')!.addEventListener('click', () => closePop()));
}
/** 서버(또는 테스트 모드) 답의 내 미션 진행 */
function takeMissions(v: MissionView | null) {
  if (!v) return;
  mis.set(v);
  misWatch.rebase(v);
  const now = current ? misTally?.stats[current.me] : undefined;
  misBase = now ? { ...now } : null;
  for (const id of v.newly) runNewly.add(id);
  runGained += v.gained;
  if (v.gained) sfx('coin');
  renderMisPill();
  paintResultMissions();
}
/** 결과 창 미션 칸: 이 판으로 깬 미션이 있으면 카드, 아니면 한 줄 */
function paintResultMissions() {
  const el = document.getElementById('resMis');
  const v = mis.view;
  if (!el || !v) return;
  el.innerHTML = runNewly.size ? missionsHtml({ ...v, newly: [...runNewly], gained: runGained }, misText, { compact: true })
    : `<div class="misline">🎯 오늘의 미션 ${v.list.filter((m) => m.done).length}/3</div>`;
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
      <div class="title-left">
        <div class="logo">시아던전</div>
        <div class="sub">다섯 모험가가 요괴에게 빼앗긴 십이지 땅을 되찾아요</div>
      </div>
      <div class="title-side">
        ${best}
        <div class="menu-btns">
          ${sv ? `<button class="btn primary big" id="resume" type="button">이어하기 ▶ <small>${sv.chapter}장 ${esc(chapterName(sv.region))}${sv.at === 'shop' ? ' 깬 뒤 상점' : sv.at === 'route' ? ' 깬 뒤 갈림길' : ''} · ${esc(CLASSES[sv.cls].name)}</small></button>` : ''}
          <button class="btn ${sv ? '' : 'primary big'}" id="solo" type="button">${sv ? '새로 하기' : '혼자 하기 ▶'}</button>
          <button class="btn" id="duo" type="button">둘이 하기 👫${LOCAL_DUO ? ' <small class="tag">봇 친구</small>' : ''}</button>
          <div class="row">
            <button class="btn" id="howBtn" type="button">🎮 조작법</button>
            ${LOCAL_MODE ? '' : '<button class="btn" id="rankBtn" type="button">🏆 랭킹</button>'}
            <button class="btn" id="soundBtn" type="button">⚙️ 설정</button>
          </div>
        </div>
      </div>
    </div>`, 'title');
  // 🎯 오늘의 미션 알약 (위 띠 오른쪽, 누르면 창)
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'misPill';
  pill.className = 'pill mispill hidden';
  pill.setAttribute('aria-label', '오늘의 미션');
  pill.addEventListener('click', openMissions);
  m.querySelector('.topbar')?.appendChild(pill);
  if (mis.view) renderMisPill(); else void mis.refresh();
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
  m.querySelector('#duo')!.addEventListener('click', () => { sfx('click'); if (LOCAL_DUO || !duoUi) showSelect(true); else void duoUi.open(); });
  m.querySelector('#howBtn')!.addEventListener('click', () => { sfx('click'); showHow(pick); });
  m.querySelector('#soundBtn')!.addEventListener('click', () => openSound());
}

function howHtml(cls: ClassId) {
  const info = HERO_INFO[cls];
  const dash = cls === 'mage' ? '<b>순간 이동</b> — 짧게 사라졌다 나타나요 (요괴를 지나감, 그동안 안 맞음)' : '<b>대시</b> — 조이스틱 방향으로 (가만히 있으면 보는 쪽)';
  const slide = cls === 'thief' ? '대시 중 ⤴️ 구르기 (안 맞고 요괴를 지나감)' : '대시 중 ⤴️ 슬라이딩';
  const extra: Record<ClassId, string> = {
    knight: '',
    mage: '<div><span class="key">🔮</span>보스방 앞에서 주문 횟수가 절반 다시 차요 (명상) · 장마다 한 번 쓰러질 피해를 마력 방패가 막아요</div>',
    elf: '<div><span class="key">🏹</span>주문을 조금씩 (마법 화살 · 치유 · 화염구 · 가속)</div>',
    cleric: '<div><span class="key">☀️</span>망령 · 그림자에게 메이스가 1.5배 · 혼자 할 때 치유 +1번</div>',
    thief: '<div><span class="key">🗡️</span>등 뒤 · 공격하는 틈 · 약해진 요괴를 치면 빈틈 공격 1.5배 (보스 1.25배) · 독침 3개로 시작</div>',
  };
  return `
    <h3>${CLASSES[cls].name} 조작법</h3>
    <div class="how">
      <div><span class="key">⚔️</span>공격 — 누르고 있으면 3연타 콤보 (3타는 넘어뜨림)</div>
      <div><span class="key">⤴️</span>점프 — 점프 중 ⚔️ 점프 공격, 점프 중 ↓+⚔️ 내려찍기</div>
      <div><span class="key">⚔️ 중 ⤴️</span>올려치기 (띄우고 내려찍기까지)</div>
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
      // 직업 고르기: 왼쪽은 글 상자라 모험가들은 오른쪽 카드 위에 선다 (TitleScene 'right')
      game.events.emit('dungeon-lead', pick, 'right');
      render();
    }));
    // 시작: 안드로이드 전체 화면 + 가로 잠금은 이 터치 안에서 바로
    m.querySelector('#go')!.addEventListener('click', () => { enterLandscape(); sfx('click'); startRun(pick, duo); });
  };
  render();
  game.events.emit('dungeon-lead', pick, 'right');
}

// ---------------- 판 ----------------
/** ?route= 의 지역 id → 장 번호 자리 (엔진 plan[장 번호 - 1]) */
function planOf(ids: string[]): string[] {
  const plan: string[] = ROUTES.map(() => '');
  for (const id of ids) { const i = ROUTES.findIndex((r) => r.includes(id)); if (i >= 0) plan[i] = id; }
  return ids.length ? plan : [];
}

function startRun(cls: ClassId, duo: boolean) {
  if (api) {
    // 관리자: 관리자 모드 (최고 레벨 · 금화 무한, 기록은 남지 않음) 로 할지 묻는다
    if (info?.isAdmin) {
      popup(`<h3>관리자 모드로 할까요?</h3><p class="msg">최고 레벨 · 금화 무한으로 시작해요. 최고 점수 · 랭킹에는 남지 않아요.</p>
        <div class="btns"><button class="btn" id="admNo" type="button">보통으로</button><button class="btn primary" id="admYes" type="button">관리자 모드 ▶</button></div>`, (el) => {
        el.querySelector('#admNo')!.addEventListener('click', () => { enterLandscape(); sfx('click'); closePop(); void startServerRun(cls); });
        el.querySelector('#admYes')!.addEventListener('click', () => { enterLandscape(); sfx('click'); closePop(); void startServerRun(cls, undefined, true); });
      });
      return;
    }
    void startServerRun(cls);
    return;
  }
  runAdmin = false;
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
  current = { run, view: run, cls, duo, me: 0, ended: false, endTimer: 0, net, online: null, inputs: () => 0 };
  watchPieces(current);
  enterPlay();
}

/** 둘이 하기 시작 (대기실에서 시작이 맞춰진 뒤 — duo/ui.ts) */
function beginDuo(g: DuoStart) {
  runAdmin = false;
  const s = g.state ? (JSON.parse(JSON.stringify(g.state)) as GameState) : newRunState(g.seed, g.classes);
  s.events = [];
  const run = new Run(s);
  window.clearTimeout(current?.endTimer ?? 0);
  const online: DuoGame = {
    role: g.role, me: g.me, names: g.names, ids: g.ids, room: g.room, run: g.run, host: null, guest: null, lost: false, lostBy: null, quit: false, endK: null, endBy: 0, relay: null, coins: 0,
    offMsg: null, timer: 0, pumpAt: performance.now(),
  };
  let view = run;
  let net: NetRun | null = null;
  // 판 메시지는 짝이 보낸 것만 (DuoRoom.send 가 from 을 붙인다)
  const peer = g.ids[1 - g.me];
  if (g.role === 'host') {
    online.host = new HostSession(g.room, g.run, run, undefined, peer);
    if (api) {
      const sender = new ChunkSender(api, g.run, g.seq);
      net = { run: g.run, sender, coins: 0, answer: null, quit: false };
      const n = net;
      sender.onResult = (r) => { onChunkAnswer(n, r); g.room.send({ t: 'rec', r: g.run, a: r }); };
      sender.onError = (e, fatal) => onChunkError(e, fatal);
    }
  } else {
    const gs = new GuestSession(g.room, g.run, run, g.me, undefined, peer);
    online.guest = gs;
    view = gs.view;
    // 게임 흐름 (장 깸 · 끝 · 팁 · 저주 무기)은 확정 상태에서만 — 화면은 예측 판(gs.view)을 그린다
    run.onTick = (events) => { for (const e of events) onGameEvent(e, run.s); };
  }
  if (info) info.savedDuo = info.savedDuo.filter((v) => v.run !== g.run);
  const cur: Current = { run, view, cls: g.classes[g.me], duo: true, me: g.me, ended: false, endTimer: 0, net, online, inputs: () => 0 };
  current = cur;
  // 손님: 확정 판이 끝남 — 끝 사건을 못 보고 끝난 상태를 'full' 로 받았을 때도 (마지막 줄을 잃음) 끝 화면으로
  if (online.guest) online.guest.onOver = () => { if (current === cur && !cur.ended && !cur.endTimer) cur.endTimer = window.setTimeout(() => { if (current === cur) endRun(); }, 1600); };
  watchPieces(current);
  online.offMsg = g.room.onMsg((m) => onDuoMsg(m));
  online.timer = window.setInterval(() => watchDuo(), 400);
  debugEvent(`판 시작 ${g.role} ${g.resume ? '이어하기 ' : ''}틱 ${s.tick}`);
  enterPlay();
}

/** 서버 판 시작 (resumeRun 이 있으면 그 판을 저장 지점부터 이어하기) */
let starting = false;
async function startServerRun(cls: ClassId, resumeRun?: string, admin = false) {
  if (!api || starting) return;
  starting = true;
  const btns = document.querySelectorAll<HTMLButtonElement>('#go, #resume, #again');
  btns.forEach((b) => { b.disabled = true; });
  // 서버 답이 늦으면 (0.7초 넘게) 기다리는 중임을 알린다 — 단추만 흐려져서는 멈춘 것처럼 보인다
  let waited = false;
  const slow = window.setTimeout(() => { waited = true; toast('⏳ 던전 문을 여는 중…', 20_000); }, 700);
  const waitOff = () => { clearTimeout(slow); if (waited) { waited = false; $('toast').classList.remove('on'); } };
  try {
    const behind = resumeRun ? sendingRuns.get(resumeRun) : undefined;
    if (behind) {
      toast('앞 기록을 서버에 보내는 중이에요… 끝나면 이어서 시작해요');
      const view = $('menu').className;
      await behind;
      // 기다리는 동안 다른 화면으로 갔으면 시작하지 않는다
      if ($('menu').className !== view || !menuOpen) return;
    }
    const st = resumeRun ? await api.load(resumeRun) : await api.start(cls, 'solo', admin);
    waitOff();
    const classes = st.classes.length ? st.classes : [cls];
    // 서버(dungeon-finish)가 만드는 것과 똑같이: 시드 + 직업만 (테스트 모드 값은 쓰지 않는다)
    const s = st.state ?? newRunState(st.seed, classes, st.admin === true);
    s.events = [];
    const sender = new ChunkSender(api, st.run, st.seq);
    const net: NetRun = { run: st.run, sender, coins: 0, answer: null, quit: false };
    sender.onResult = (r) => onChunkAnswer(net, r);
    sender.onError = (e, fatal) => onChunkError(e, fatal);
    if (info) info.saved = null;
    runAdmin = st.admin === true;
    beginRun(s, classes[0], false, net);
  } catch (e) {
    clearTimeout(slow);
    waited = false;
    toast(reasonText(e));
    // 이어할 수 없는 판 (규칙이 바뀜 · 너무 오래됨 · 이미 끝남) → 타이틀을 다시 그린다
    if (resumeRun && e instanceof ApiError) { await refreshInfo(); showTitle(); }
  } finally {
    waitOff();
    starting = false;
    btns.forEach((b) => { b.disabled = false; });
  }
}

/**
 * 결과 화면에서 나간 뒤에도 마저 보내는 판 기록 (판 번호 → 보내기가 끝날 때).
 * 'too fast' 면 20분까지 기다렸다 다시 보내므로 화면은 기다리지 않는다 — 이어하기(dungeon_load)만 이걸 기다린다
 * (불러오면 seq 가 올라가 아직 못 간 조각이 'stale seq' 로 버려지니까).
 */
const sendingRuns = new Map<string, Promise<void>>();
function sendInBackground(net: NetRun) {
  if (sendingRuns.has(net.run)) return;
  const p = net.sender.idle().then(async () => {
    sendingRuns.delete(net.run);
    // 다 보냈으면 저장 지점 · 최고 기록이 바뀌었을 수 있다 → 타이틀을 보고 있으면 다시 그린다
    await refreshInfo();
    if (menuOpen && !popOpen() && $('menu').classList.contains('m-title') && !starting) showTitle();
  });
  sendingRuns.set(net.run, p);
}
/** 잠깐(ms)만 기다린다: 보통은 곧 끝나서 바로 나간 화면에도 새 기록이 보인다 */
const briefly = (p: Promise<void>, ms = 2500) => Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);

/** 서버 기록 상태 다시 읽기 (실패하면 그대로) */
async function refreshInfo() {
  if (!api) return;
  try { info = await api.state(); } catch { /* 그대로 */ }
}

/**
 * 서버 판: 기록 조각은 Run 이 틱마다 정한다 (pieceAfterTick — 장 깸 · 장 시작 = 저장 지점 · 끝 · cutTicks).
 * 그리는 프레임이든 숨긴 탭의 watchDuo 든 판이 돌면 같은 길로 잘리므로, 숨긴 방장 탭의 기록도 서버 한계(chunkTicks)를 넘지 않는다.
 */
function watchPieces(cur: Current) {
  if (!cur.net) return;
  cur.run.onPiece = (kind) => { if (current === cur) sendPiece(cur, kind); };
}

/** 지금까지의 기록 조각을 떼어 서버로 (장 깸 · 장 시작 = 저장 지점 · 끝 · 10분) */
function sendPiece(cur: Current, kind: PieceKind) {
  const net = cur.net;
  if (!net) return;
  const c = cur.run.cut();
  void net.sender.push({ ...c, final: kind === 'final', save: kind === 'save' });
}

function onChunkAnswer(net: NetRun, r: ChunkAnswer) {
  net.answer = r;
  takeMissions(answerMissions(r));
  const mine = r.players[0];
  if (mine?.coins) {
    net.coins += mine.coins;
    toast(`🪙 해피코인 +${mine.coins} (${r.cleared}장까지 깸)`);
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

/** 방장 기기가 전해 준 순위 (다른 기기가 보낸 값이라 숫자만) */
const rankOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);

/** 끝 화면의 서버 기록 줄 */
let resultNet: NetRun | null = null;
function paintServerLine() {
  const el = document.getElementById('srv');
  const net = resultNet;
  // 둘이 하기 손님: 기록은 방장 기기가 보내고, 서버 답을 방장이 알려 준다
  const relay = resultDuo?.role === 'guest' ? resultDuo : current?.online?.role === 'guest' ? current.online : null;
  if (el && !net && relay) {
    const a = relay.relay;
    const mineR = a?.players[relay.me];
    el.innerHTML = mineR
      ? `<span>서버 기록 ✔ <small>(방장 기기가 보냄)</small></span><b>🪙 +${relay.coins}${rankOf(a!.duoRank) ? ` · 둘이 랭킹 ${rankOf(a!.duoRank)}위` : ''}</b>`
      : '<span>서버 기록</span><b>방장 기기가 보내요</b>';
    return;
  }
  if (!el || !net) return;
  const s = net.sender;
  const mine = net.answer?.players[0];
  let html: string;
  if (s.dead) html = `<span>서버 기록</span><b>${esc(reasonText(s.dead))}</b>`;
  else if (s.waiting && s.stalled) html = '<span>서버 기록</span><b>보내지 못했어요 <button class="btn sm" id="srvRetry" type="button">다시 보내기</button></b>';
  else if (s.waiting) html = '<span>서버 기록</span><b>보내는 중…</b>';
  else if (mine) html = `<span>서버 기록 ✔</span><b>🪙 +${net.coins} · 최고 ${mine.best.toLocaleString()}점${net.answer!.duoRank ? ` · 둘이 랭킹 ${net.answer!.duoRank}위` : mine.rank ? ` · 혼자 랭킹 ${mine.rank}위` : ''}</b>`;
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
  $('playUi').classList.toggle('online', !!cur.online);
  $('chatBtn').classList.toggle('hidden', !cur.online);
  $('chips').classList.add('hidden');
  $('netwait').classList.add('hidden');
  showTouch(true);
  hud.setup(cur.view.s, cur.me);
  screens.me = cur.me;
  $('pauseBtn').addEventListener('click', () => { sfx('click'); togglePause(); });
  touch.setSpecial(HERO_INFO[cur.cls].special, HERO_INFO[cur.cls].specialName);
  input.clear();
  input.enabled = true;
  input.onPause = () => togglePause();
  setPauseMenu(false);
  input.pausedNow = () => pauseMenu && !!current && !current.ended && current.run.paused;
  bossCache = {};
  uiCache = {};
  curseSkip.clear();
  // 앞 판에서 남은 것: 성직자 쿨다운 표시 · 줄 서 있던 팁
  touch.setCooldown(0);
  tipQueue.length = 0; window.clearTimeout(tipTimer); tipTimer = 0; nextTip();
  // 하루 미션 판 중 알림: 확정 판의 사건으로 내 통계를 센다 (손님도 확정 판 run.onTick → onGameEvent). 관리자 모드 판은 세지 않는다
  misTally = new MissionTally(cur.run.s.players.length);
  misBase = null;
  runNewly = new Set();
  runGained = 0;
  misWatch = createMissionWatch(MISSIONS, runAdmin ? null : mis.today(), (m) => { toast(`🎯 미션 달성! ${misText(m)}`); sfx('coin'); });
  const memo0: BotMemo = newBotMemo();
  const memo1: BotMemo = newBotMemo();
  const online = cur.online;
  const read = (): Inputs => {
    const s = cur.run.s;
    let i0: number;
    if (LOCAL_BOT) { for (const c of botCommands(s, 0, memo0)) cur.run.queue(0, c.kind, c.value); i0 = botInput(s, 0, memo0); }
    else i0 = input.read();
    if (!cur.duo) return i0;
    for (const c of botCommands(s, 1, memo1)) cur.run.queue(1, c.kind, c.value);
    return [i0, botInput(s, 1, memo1)];
  };
  // 둘이 하기 방: 내 입력 (&bot=1 이면 봇이 내 캐릭터를 — 두 창 확인용; 손님 봇은 예측한 판을 보고 누른다)
  const mine = (): number => {
    if (!LOCAL_BOT) return input.read();
    const s = cur.view.s;
    if (online?.guest) {
      for (const c of botCommands(s, cur.me, memo0)) if (!online.guest.cmds.pending.some((x) => x.kind === c.kind && x.value === c.value)) online.guest.command(c.kind, c.value);
    } else for (const c of botCommands(s, cur.me, memo0)) cur.run.queue(cur.me, c.kind, c.value);
    return botInput(s, cur.me, memo0);
  };
  cur.inputs = online?.host ? online.host.inputs(mine) : online?.guest ? mine : read;
  const begin = () => {
    play()!.begin(cur.view, {
      input: cur.inputs, sfx, me: cur.me, hitstop: !cur.online,
      // 손님은 예측 판을 그리므로 게임 흐름은 확정 판 쪽(run.onTick)에서
      event: online?.guest ? () => {} : (e, s) => onGameEvent(e, s),
      frame: () => { if (online) online.pumpAt = performance.now(); frame(); },
    });
  };
  game.scene.stop('title');
  const sc = play()!;
  sc.events.once('create', begin);
  if (game.scene.isActive('play')) sc.scene.restart();
  else game.scene.start('play');
}

/** 멈춤 창(togglePause)으로 멈춘 상태 — Esc/P 로 다시 풀 수 있다 (링 고르기 등 다른 멈춤과 구분) */
let pauseMenu = false;
/**
 * 혼자 하는 판의 멈춤 창이 떠 있는 동안 Phaser 루프를 재워 둔다 — 판이 멈춰 있어 같은 그림을 초당 60번 다시 그릴 뿐이다 (마지막 그림은 캔버스에 남는다).
 * 둘이 하기 방은 멈추지 않으므로 재우지 않는다. 멈춤 창에서 연 조작법 · 소리 · 그만둘까요 창 동안에도 pauseMenu 는 그대로라 계속 잔다
 */
let resting = false;
function setPauseMenu(on: boolean) {
  pauseMenu = on;
  if (on && current && !current.online && game?.isRunning) {
    if (!resting) { resting = true; game.loop.sleep(); }
  } else if (resting) { resting = false; game.loop.wake(); }
}
// 자는 동안 다른 앱에 다녀오면 휴대폰이 캔버스 그림을 비웠을 수 있다 → 잠깐 깨워 다시 그리고(gl-guard 가 0.4초 안에 그림을 되살린다) 도로 재운다
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !resting) return;
  game.loop.wake();
  setTimeout(() => { if (resting) game.loop.sleep(); }, 700);
});
function togglePause() {
  const cur = current;
  if (!cur || cur.ended) return;
  // 둘이 하기 방은 멈추지 않는다 (메뉴만)
  if (cur.online) {
    // 방장: '친구와 연결이 끊겼어요' 창(판이 멈춘 채 답을 기다림)은 Esc/P · ⏸ 로 닫지 않는다 — 닫으면 판이 멈춘 채 남는다
    if (cur.online.lost && cur.run.paused) return;
    if (popOpen()) closePop(); else duoMenu();
    return;
  }
  if (cur.run.s.phase === 'dead') return;
  if (cur.run.paused) { setPauseMenu(false); cur.run.paused = false; closePop(); input.enabled = true; return; }
  cur.run.paused = true;
  setPauseMenu(true);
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
    el.querySelector('#quit')!.addEventListener('click', () => {
      // 잘못 눌러 판을 잃지 않게 한 번 묻는다 (서버 판은 저장 지점부터만 이어진다)
      const where = cur.net ? `<p class="msg">지금 그만두면 <b>${savePlaceOf(cur.run.s)}</b> 이어할 수 있어요.</p>` : '';
      popup(`<h3>그만둘까요?</h3>${where}
        <div class="btns"><button class="btn" id="qNo" type="button">계속하기 ▶</button><button class="btn danger" id="qYes" type="button">그만두기</button></div>`, (q) => {
        q.querySelector('#qNo')!.addEventListener('click', () => { cur.run.paused = false; togglePause(); });
        q.querySelector('#qYes')!.addEventListener('click', () => { closePop(); endRun(); });
      });
    });
  });
}
document.addEventListener('visibilitychange', () => { if (document.hidden && current && !current.online && !current.run.paused && !current.ended && current.run.s.phase === 'play') togglePause(); });

/** 링 펼치기 (링 칸 길게 누르기 · 정보판 링 칸 누르기) → 바로 고르기 (명령 'ring') */
function openRing() {
  const cur = current;
  if (!cur || cur.ended || cur.run.paused || popOpen()) return;
  const s = cur.view.s;
  const p = s.players[cur.me];
  const kinds = RING_KINDS.map((k, i) => ({ k, i, n: p.ring[i] })).filter((o) => o.n > 0);
  if (!kinds.length) { toast('링이 비었어요'); return; }
  // 둘이 하기 방은 멈추지 않는다
  const hold = !cur.online;
  // 창이 열린 동안 누른 키가 쌓였다가 닫을 때 한꺼번에 나가지 않게 (저주 무기 창과 같게)
  if (hold) { cur.run.paused = true; input.enabled = false; }
  touch.reset();
  const locked = s.spellLock > 0 || !!s.freeze;
  const group = (title: string, list: typeof kinds) => (list.length ? `<div class="rp-group"><small>${title}</small><div class="ringpick">${list.map((o) =>
    `<button class="btn rp ${o.i === p.sel ? 'primary' : ''} ${locked && isCast(o.k) ? 'dim' : ''}" type="button" data-i="${o.i}"><span class="ico">${ringIconHtml(o.k)}</span>${RING_NAMES[o.k]} <b>×${o.n}</b></button>`).join('')}</div></div>` : '');
  const items = kinds.filter((o) => !isCast(o.k));
  const rings = kinds.filter((o) => isMagicRing(o.k));
  const spells = kinds.filter((o) => isCast(o.k) && !rings.includes(o));
  popup(`<h3>링 고르기</h3>${group('아이템', items)}${group('마법 반지', rings)}${group('주문', spells)}<button class="btn sm" id="rpClose" type="button">닫기</button>`, (el) => {
    const close = () => { closePop(); if (hold) { cur.run.paused = false; input.clear(); input.enabled = true; } };
    el.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => { cmd('ring', Number(b.dataset.i)); sfx('click'); close(); }));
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
  const hold = !cur.online;
  if (hold) { cur.run.paused = true; input.enabled = false; touch.reset(); }
  const done = () => { closePop(); if (hold) { cur.run.paused = false; input.enabled = true; } };
  popup(`<h3>🩸 기운이 좋지 않은 무기…</h3>
    <p class="msg">그래도 들까요? 공격은 무기 +2와 같지만 <b>칠 때마다 가끔 체력이 조금 깎여요</b>. 한번 들면 이번 판에서는 다른 무기로 못 바꿔요.<br>
    요괴를 <b>${cur.duo ? EQUIP.curseKillsDuo : EQUIP.curseKillsSolo}마리</b> 쓰러뜨리면 저주가 풀려 성스러운 무기가 돼요.</p>
    <div class="btns"><button class="btn" id="cgold" type="button">금화로 바꾸기 🪙 ${EQUIP.curseGold}</button><button class="btn danger" id="ctake" type="button">들기 🩸</button></div>
    <button class="btn sm" id="cleave" type="button">그냥 두기</button>`, (el) => {
    // 고른 뒤에도 잠깐 다시 묻지 않는다 (손님: 명령이 방장을 거쳐 돌아올 때까지 확정 판이 계속 curseAsk 를 낸다)
    el.querySelector('#ctake')!.addEventListener('click', () => { curseSkip.set(drop, cur.run.s.tick); cmd('curse', 1); done(); });
    el.querySelector('#cgold')!.addEventListener('click', () => { curseSkip.set(drop, cur.run.s.tick); cmd('curse', 0); done(); });
    el.querySelector('#cleave')!.addEventListener('click', () => { curseSkip.set(drop, cur.run.s.tick); done(); });
  });
}

function endRun() {
  const cur = current;
  if (!cur) return;
  // 끝나는 연출 사이에 연 멈춤 · 링 창이 결과 화면 위에 남지 않게
  closePop(); setPauseMenu(false);
  const online = cur.online;
  // 서버 판을 도중에 그만둠: 지금까지를 보내 둔다 (판은 닫지 않는다 — 저장 지점(장 시작 · 상점 · 갈림길 입구)부터 이어할 수 있다).
  // 친구가 나가 혼자 계속하던 둘이 판은 누구도 이어할 수 없으므로 (서버 savedDuo · saved 어디에도 안 나옴) 여기서 닫는다.
  const alone = !!online?.host?.dropped;
  if (cur.net && !cur.run.over) { cur.net.quit = true; sendPiece(cur, alone ? 'final' : 'mid'); }
  if (online) {
    const host = online.host;
    if (host && !host.dropped) {
      // 남은 입력 줄을 먼저 보내고, 'end' 에는 마지막 틱을 적는다 (줄과 'end' 가 다른 길(직접 · 방 채널)로 가 순서가 바뀌어도 손님이 그 틱까지 기다린다)
      host.flush();
      if (cur.run.over) host.finish();
      // 그만둠 · 나중에 둘이 이어하기: 손님이 아직 있으면 알려 준다 (손님 결과 화면에 이어하기 안내)
      else online.room.send({ t: 'end', r: online.run, kind: online.lost ? 'later' : 'quit', k: cur.run.s.tick });
    }
    if (online.role === 'host' && !cur.run.over) online.quit = true;
    stopDuoGame(online);
    duoUi?.ended();
  }
  cur.ended = true;
  window.clearTimeout(cur.endTimer);
  input.enabled = false;
  touch.reset();
  resultNet = cur.net;
  resultDuo = online;
  // 테스트 모드: 하루 미션을 기기에만 (끝난 판이면 판 수 1)
  const tally = misTally;
  misTally = null;
  if (!api && LOCAL_MODE && tally && !online) {
    if (cur.run.over) tally.finish(cur.run.s);
    takeMissions(localMissionsAdd(tally.stats[cur.me] ?? {}));
  }
  showResult(cur.run.s, cur.cls, cur.duo);
  current = null;
  // 둘이 하기 손님: 서버가 방장 한 번으로 두 사람 모두 더했다 — 내 진행은 서버에서 다시 읽는다 (방장이 전해 준 답에는 없다)
  if (online?.role === 'guest' && api) void mis.refresh().then(() => paintResultMissions());
}


// ---------------- 둘이 하기 (방): 판 중 ----------------
let duoUi: DuoUi | null = null;
/** 끝 화면의 둘이 하기 판 (결과 · 대기실로) */
let resultDuo: DuoGame | null = null;
const gameRecvGate = new EmoteGate(EMOTE_RECV_GAP_MS);
// ?debug=1: 아래쪽에 통신 확인 줄 (버전 = 커밋 7자 · 연결 길 · 들은 지 · 앞선 틱 · 되감기 · 지문)
if (new URLSearchParams(location.search).get('debug') === '1') debugOn();

/** 둘이 하기 메뉴: 판은 멈추지 않는다 */
function duoMenu() {
  const cur = current;
  const online = cur?.online;
  if (!cur || !online) return;
  const guest = online.role === 'guest';
  popup(`
    <h3>메뉴 <small class="d">판은 멈추지 않아요</small></h3>
    <div class="col">
      <button class="btn primary" id="resume" type="button">돌아가기 ▶</button>
      <button class="btn" id="how" type="button">🎮 조작법</button>
      <button class="btn" id="psound" type="button">⚙️ 소리</button>
      <button class="btn danger" id="quit" type="button">${guest ? '판에서 나가기' : '그만두기'}</button>
    </div>`, (el) => {
    el.querySelector('#resume')!.addEventListener('click', closePop);
    el.querySelector('#how')!.addEventListener('click', () => showHow(cur.cls));
    el.querySelector('#psound')!.addEventListener('click', () => openSound());
    el.querySelector('#quit')!.addEventListener('click', () => {
      popup(`
        <h3>${guest ? '판에서 나갈까요?' : '그만둘까요?'}</h3>
        <p class="msg">${guest ? '친구는 혼자 계속하거나, 나중에 둘이 이어할 수 있게 끝낼 수 있어요.' : `둘의 판이 여기서 멈춰요. 나중에 둘이 저장한 ${savePlaceOf(cur.run.s)} 이어할 수 있어요.`}</p>
        <div class="btns"><button class="btn" id="no" type="button">아니요</button><button class="btn danger" id="yes" type="button">${guest ? '나가기' : '그만두기'}</button></div>`, (e2) => {
        e2.querySelector('#no')!.addEventListener('click', closePop);
        e2.querySelector('#yes')!.addEventListener('click', () => {
          closePop();
          const c = current;
          if (!c?.online) return;
          if (c.online.role === 'guest') guestLeave('판에서 나왔어요');
          else endRun();
        });
      });
    });
  });
}

function sendGameEmote(i: number) {
  const cur = current;
  if (!cur?.online || cur.ended) return;
  const text = emoteText(i);
  if (text === null || !duoUi?.sendEmote(i)) return;
  toast(`나: ${text}`, 1400);
}
$('chatBtn').addEventListener('click', () => { $('chips').classList.toggle('hidden'); });
$('chips').addEventListener('pointerdown', (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-emo]');
  if (!chip) return;
  e.preventDefault();
  sendGameEmote(Number(chip.dataset.emo));
  $('chips').classList.add('hidden');
});
window.addEventListener('keydown', (e) => {
  if (!current?.online || current.ended || e.repeat) return;
  const m = /^Digit(\d)$/.exec(e.code);
  if (!m) return;
  const i = m[1] === '0' ? 9 : Number(m[1]) - 1;
  if (i < EMOTES.length) sendGameEmote(i);
});

function onDuoMsg(m: NetMsg) {
  const cur = current?.online ? current : null;
  // 판이 끝나 결과 화면이면 current 는 없다 — 서버 기록 답('rec')은 결과 화면의 판(resultDuo)으로 받는다
  const online = cur?.online ?? resultDuo;
  if (!online) return;
  const ended = !cur || cur.ended;
  const other = online.ids[1 - online.me];
  if (m.t === 'emo') {
    const i = readEmote(m, other);
    if (i >= 0 && !ended && gameRecvGate.pass(performance.now())) { toast(`: ${EMOTES[i]}`, 1800, online.names[1 - online.me]); sfx('toggle'); }
    return;
  }
  if (m.r !== online.run) return;
  // 판 메시지는 짝이 보낸 것만 (from 이 없으면 버린다 — DuoRoom.send 가 늘 붙인다)
  if (m.from !== other) return;
  switch (m.t) {
    case 'rec':
      // 방장이 받은 서버 기록 답 (장 깸 → 해피코인)
      if (online.role === 'guest' && m.a && typeof m.a === 'object') {
        const a = m.a as ChunkAnswer;
        online.relay = a;
        const mine: ChunkPlayer | undefined = Array.isArray(a.players) ? a.players[online.me] : undefined;
        if (mine && typeof mine.coins === 'number' && mine.coins > 0) { online.coins += mine.coins; if (!ended) toast(`🪙 해피코인 +${mine.coins}`); }
        if (info && mine && typeof mine.siaCoins === 'number') info.siaCoins = mine.siaCoins;
        paintServerLine();
      }
      break;
    case 'end':
      if (online.role === 'guest' && !ended && cur) {
        online.quit = true;
        // 방장이 적은 마지막 틱까지 받은 뒤에 끝낸다 (길이 달라 줄이 늦게 올 수 있다 — 2.5초까지만 기다림)
        const k = typeof m.k === 'number' && Number.isInteger(m.k) ? m.k : -1;
        if (cur.run.s.tick >= k) endRun();
        else { online.endK = k; online.endBy = performance.now() + 2500; }
      }
      break;
    case 'abort':
      if (online.role === 'guest' && !ended) guestLeave('방장이 판을 열지 못했어요');
      break;
    case 'drop':
      if (online.role === 'guest' && !ended) guestLeave('연결이 끊겨서 이번 판에서 빠졌어요 · 친구 혼자 계속해요');
      break;
    case 'leave':
      if (online.role === 'host' && !ended) {
        if (!online.lost) partnerLost('친구가 판에서 나갔어요', 'leave');
        else if (online.lostBy === 'quiet') online.lostBy = 'leave';
      }
      break;
  }
}

/** 판 도중 끊김 · 숨긴 탭 살피기 (0.4초마다) */
function watchDuo() {
  const cur = current;
  const online = cur?.online;
  if (!cur || !online || cur.ended) return;
  const room = online.room;
  const other = online.ids[1 - online.me];
  const here = room.mates.some((m) => m.id === other);
  // 숨긴 탭: Phaser 가 멈추므로 여기서 판을 계속 돌린다 (방장: 손님 화면이 멈추지 않게 · 손님: 방장이 '끊겼다'고 보지 않게)
  const now = performance.now();
  if (now - online.pumpAt > 300 && !cur.run.paused) {
    let ms = Math.min(now - online.pumpAt, 1000);
    online.pumpAt = now;
    while (ms > 0) { const d = Math.min(ms, 200); cur.view.update(d, cur.inputs); ms -= d; }
  }
  const g = online.guest;
  debugLine(`${online.role} here=${here} p2p=${room.direct ?? '-'} fast=${room.fast()} heard=${Math.round((online.host ?? g)?.lastHeard() ?? -1)}ms 틱=${cur.run.s.tick}${g
    ? ` 앞섬=${g.ahead}틱 되감기=${g.rollbacks}(평균 ${(g.rolledTicks / Math.max(1, g.rollbacks)).toFixed(1)}틱) 1P늦춤=${g.track.delay.toFixed(1)}틱 멈춤=${g.track.stalls} 다시맞춤=${g.resyncs} 지문다름=${g.desyncs}`
    : ` 손님줄=${online.host?.queue.size ?? 0} 전체상태=${online.host?.fulls ?? 0}`}`);
  if (online.role === 'host') {
    const host = online.host!;
    // 판이 끝남: 닫을 때까지 'hold' { k } — 마지막 줄을 잃은 손님이 'need' 로 끝난 상태를 받아 간다
    if (cur.run.over) { host.hold(); return; }
    if (online.lost) {
      if (!cur.run.paused) return;
      // 소식이 끊겨 고르는 중인데 손님 입력이 다시 온다 (아직 판에 있다): 창을 닫고 둘이 이어 간다
      if (online.lostBy === 'quiet' && here && host.lastHeard() < 1000) {
        debugEvent('손님 다시 들림 — 고르기 창 닫음');
        online.lost = false;
        online.lostBy = null;
        closePop();
        cur.run.paused = false;
        toast('친구와 다시 이어졌어요');
        return;
      }
      host.hold('pick');
      return;
    }
    const quiet = host.lastHeard();
    if ((!here && quiet > 4000) || quiet > 12_000) { debugEvent(`손님 끊김 판정 here=${here} 조용=${Math.round(quiet)}ms`); partnerLost('친구와 연결이 끊겼어요', 'quiet'); }
  } else {
    // 방장이 그만둠: 'end' 가 적은 틱까지 받았거나 기다릴 만큼 기다렸으면 끝 화면
    if (online.endK !== null) {
      if (cur.run.s.tick >= online.endK || now > online.endBy) endRun();
      return;
    }
    const quiet = g!.lastHeard();
    // 방장이 판을 멈추고 기다림: 친구가 '혼자 계속 / 나중에 이어하기'를 고르는 중
    const picking = g!.holding() === 'pick';
    const wait = $('netwait');
    const text = picking ? '친구가 고르는 중…' : '방장 기기를 기다리는 중…';
    if (wait.textContent !== text) wait.textContent = text;
    wait.classList.toggle('hidden', !picking && quiet < 2500);
    if ((!here && quiet > 4000) || quiet > 15_000) { debugEvent(`방장 끊김 판정 here=${here} 조용=${Math.round(quiet)}ms`); guestLeave('방장과 연결이 끊겼어요'); }
  }
}

/** 방장: 손님이 끊겼다 → 혼자 계속 (엔진 'leave' — 랭킹 없이 해피코인만) / 나중에 둘이 이어하기 (저장 지점을 남기고 끝냄) */
function partnerLost(why: string, by: 'leave' | 'quiet') {
  debugEvent(`partnerLost: ${why}`);
  const cur = current;
  const online = cur?.online;
  if (!cur || !online?.host) return;
  online.lost = true;
  online.lostBy = by;
  cur.run.paused = true;
  online.host.flush();
  input.clear();
  popup(`
    <h3>${esc(why)}</h3>
    <p class="msg">혼자 계속할까요, 나중에 둘이 이어할까요?<br><small>혼자 계속하면 이 판은 랭킹에 오르지 않고 해피코인만 받아요 · 이어하기는 저장한 ${savePlaceOf(cur.run.s)}</small></p>
    <div class="btns"><button class="btn" id="later" type="button">나중에 둘이 이어하기</button><button class="btn primary" id="cont" type="button">혼자 계속 ▶</button></div>`, (el) => {
    el.querySelector('#cont')!.addEventListener('click', () => {
      closePop();
      if (current !== cur || cur.ended) return;
      // 손님에게 알리고 나서 끊는다 (drop 뒤로는 손님에게 아무것도 보내지 않는다)
      online.room.send({ t: 'drop', r: online.run });
      online.host!.drop();
      online.lost = true;
      cur.run.queue(1, 'leave', 0);
      cur.run.paused = false;
    });
    el.querySelector('#later')!.addEventListener('click', () => { closePop(); if (current === cur && !cur.ended) endRun(); });
  });
}

/** 손님이 판에서 빠진다 (나가기 · 끊김 · 빠짐) — 판은 방장 기기에서만 이어질 수 있다 */
function guestLeave(why: string) {
  debugEvent(`guestLeave: ${why}`);
  const cur = current;
  const online = cur?.online;
  if (!cur || !online || cur.ended) return;
  cur.ended = true;
  window.clearTimeout(cur.endTimer);
  input.enabled = false;
  touch.reset();
  online.room.send({ t: 'leave', r: online.run, from: online.ids[online.me] });
  stopDuoGame(online);
  duoUi?.ended();
  bgm('lose');
  popup(`
    <h3>${esc(why)}</h3>
    <p class="msg">판은 방장 기기에서 이어져요. 방장이 '나중에 둘이 이어하기'를 고르면 저장한 ${savePlaceOf(cur.view.s)} 다시 함께할 수 있어요.<br>깬 장의 해피코인은 함께 받아요.</p>
    <button class="btn primary" id="ok" type="button">대기실로</button>`, (el) => el.querySelector('#ok')!.addEventListener('click', async () => {
    closePop();
    leaveDuoResult();
    current = null;
    // 판을 시작할 때 이 판을 savedDuo 에서 뺐다 — 방장이 '나중에 둘이 이어하기'를 골랐으면 다시 보이게 서버에서 다시 읽는다
    await refreshInfo();
    if (current) return;
    if (duoUi?.inRoom) duoUi.back(); else void duoUi?.open();
  }));
}

/** 판 통신을 멈춘다 (방 메시지 구독은 결과 화면의 기록 'rec' 때문에 leaveDuoResult 까지 둔다) */
function stopDuoGame(online: DuoGame) {
  clearInterval(online.timer);
  online.host?.flush();
  online.host?.dispose();
  online.guest?.dispose();
  if (online.guest) online.guest.sending = false;
  $('netwait').classList.add('hidden');
  $('chips').classList.add('hidden');
}

function leaveDuoResult() {
  const d = resultDuo ?? current?.online ?? null;
  d?.offMsg?.();
  if (d) d.offMsg = null;
  resultDuo = null;
}

/** 테스트 모드 둘이 하기: 서버 없이 시드만 (같은 브라우저 창 두 개) */
const localDuoApi: DuoApi = {
  async start(cls) { return { run: `local-${Math.random().toString(36).slice(2, 10)}`, seed: LOCAL_SEED ?? Math.floor(Math.random() * 2 ** 31), seq: 0, classes: [cls], state: null }; },
  async load() { throw new ApiError('no run'); },
  async join(run) { return { run, seed: 0, seq: 0, classes: [], state: null }; },
};

/** 둘이 하기 화면 만들기 (서버 모드: 로그인한 뒤 · 테스트 모드: 바로) */
function setupDuo(rt: RealtimeClient | null) {
  const meUser = me;
  const id = meUser?.userId ?? `local-${Math.random().toString(36).slice(2, 8)}`;
  const name = meUser?.nickname ?? `테스트${Math.floor(Math.random() * 90 + 10)}`;
  const channel: ChannelFactory = rt
    ? <M,>(n: string, key: string) => new SupaChannel<M>(rt, n, key)
    : <M,>(n: string, key: string) => new LocalChannel<M>(n, key, LOCAL_LAG);
  duoUi = createDuoUi({
    me: { id, name }, api: api ?? localDuoApi, channel, rules: DUNGEON_RULES,
    savedDuo: () => info?.savedDuo ?? [],
    refreshSaved: refreshInfo,
    pick: () => pick, setPick: (c) => { pick = c; }, setMenu, topbar, sfx, showTitle, showHow: (c) => showHow(c), beginGame: beginDuo, enterLandscape,
  });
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
  // 본 팁은 글까지 묶어 기억한다 (장마다 · 직업마다 글이 다른 팁 — 보스 공략 · 특수 버튼 — 이 한 번 본 id 에 막히지 않게)
  const key = `${id}|${text}`;
  if (!text || seenTips.has(key)) return;
  seenTips.add(key);
  saveTips();
  tipQueue.push(`${id}|${text}`);
  if (!tipTimer) nextTip();
}
function nextTip() {
  const t = tipQueue.shift();
  const el = $('tip');
  if (!t) { el.classList.add('hidden'); touch.flash((uiCache.pot || null) as Parameters<TouchUi['flash']>[0]); tipTimer = 0; return; }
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
  if (misTally) {
    misTally.addEvent(e, s);
    const mine = misTally.stats[cur.me];
    if (mine) misWatch.update(misSince(mine));
  }
  if (e.t === 'tip') showTip(e.id, cur.cls, s);
  if (e.t === 'curseAsk' && e.p === cur.me && !LOCAL_BOT) askCurse(e.drop);
  if (e.t === 'cursed' && e.p === cur.me) toast('🩸 저주받은 무기를 들었어요');
  if (e.t === 'holyWeapon' && e.p === cur.me) toast('🌟 성스러운 무기가 되었어요!');
  if (e.t === 'chapter') { tipQueue.length = 0; }
  // 서버 기록 조각은 Run.onPiece (watchPieces) 가 틱 안에서 자른다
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
  const s = cur.view.s;
  const me = s.players[cur.me];
  const ch = chapterOf(s);
  hud.update(s);
  bgm(s.bossRoom && (s.phase === 'play' || s.phase === 'dead') ? 'boss' : 'main');
  updateBossBar($('bossbar'), s, bossCache);
  screens.update(s);
  const between = !!screens.active;
  // 화면 버튼: 장 사이 화면에서는 숨김
  const wantTouch = !between && !cur.ended;
  if (wantTouch !== touchShown) showTouch(wantTouch);
  // 도움말 줄: 장 사이 화면 · 쓰러짐 · 창이 열려 있으면 가린다 (그 창 윗부분에 겹쳐서)
  const tipCover = between || popOpen() || s.phase === 'dead';
  if (uiCache.tipCover !== String(tipCover)) { uiCache.tipCover = String(tipCover); $('tip').classList.toggle('covered', tipCover); }
  setHidden('goHint', !(s.go && !s.lock && s.phase === 'play' && Math.floor(performance.now() / 400) % 2 === 0));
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
  // 체력 30% 아래 + 링에 포션: 💎 (포션이 골라져 있지 않으면 링 칸) 반짝 + '💎 포션!' (화면만)
  const potK = me.ring[RING_KINDS.indexOf('potion')] > 0 || me.ring[RING_KINDS.indexOf('bigPotion')] > 0;
  const pot = me.mode === 'play' && s.phase === 'play' && me.hp * 100 < me.maxHp * 30 && potK
    ? (kind === 'potion' || kind === 'bigPotion' ? 'item' : 'ring') : '';
  if (uiCache.pot !== pot) {
    uiCache.pot = pot;
    setHidden('potHint', !pot);
    if (pot) touch.flash(pot);
    else if (!tipTimer) touch.flash(null);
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
      d.querySelector('#skip')!.addEventListener('click', () => cmd('skip', 0));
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
      el.querySelector('#spCont')?.addEventListener('click', () => { cmd('continue', 1); sfx('click'); });
    }
  }
  // 모두 쓰러짐: 게임이 멈추고 [이어하기] / [끝내기]
  // 답을 보낸 뒤(deadPop = 'sent:<틱>')에는 명령이 들어가 phase · giveUp 이 바뀔 때까지 다시 열지 않는다
  // (60Hz 보다 빠른 화면에서는 명령이 들기 전 프레임이 와서 창이 한 번 번쩍 다시 뜨던 것). 2초가 지나도 그대로면 다시 묻는다
  const sentAt = uiCache.deadPop?.startsWith('sent:') ? Number(uiCache.deadPop.slice(5)) : -1;
  const answered = sentAt >= 0 && s.tick - sentAt < 120;
  if (s.phase === 'dead' && me.mode === 'dead' && !me.giveUp && !answered && !popOpen() && !LOCAL_BOT) {
    input.enabled = false;
    touch.reset();
    uiCache.deadPop = '1';
    popup(`<h3>쓰러졌어요…</h3><p class="msg why">${esc(deathHint(s, me))}</p><p class="msg">이어하면 체력이 가득 찬 채 그 자리에서 일어나요.<br>레벨 · 장비 · 아이템은 그대로, <b>점수는 0부터</b> (최고 점수 ${s.best.toLocaleString()}는 남아요)</p>
      <div class="btns"><button class="btn danger" id="end" type="button">끝내기</button><button class="btn primary" id="cont1" type="button">이어하기 (남은 ${s.continues}번)</button></div>`, (el) => {
      const sent = () => { uiCache.deadPop = `sent:${(current?.view.s ?? s).tick}`; };
      el.querySelector('#cont1')!.addEventListener('click', () => { cmd('continue', 1); closePop(); input.enabled = true; sent(); });
      el.querySelector('#end')!.addEventListener('click', () => { cmd('continue', 0); closePop(); sent(); });
    });
  } else if (uiCache.deadPop && (s.phase !== 'dead' || me.giveUp)) {
    // 둘이 하기에서 친구(봇)가 먼저 이어해서 판이 다시 돌면 창을 닫는다 · 보낸 답이 들어갔으면 표시를 지운다
    if (uiCache.deadPop === '1' && s.phase !== 'dead') { closePop(); input.enabled = true; }
    uiCache.deadPop = '';
  }
}

/** 쓰러짐 창의 이유 · 요령 한 줄 (화면만) */
function deathHint(s: GameState, me: GameState['players'][number]): string {
  const potions = me.ring[RING_KINDS.indexOf('potion')] + me.ring[RING_KINDS.indexOf('bigPotion')];
  if (potions > 0) return `💎 포션이 ${potions}개 남아 있었어요 — 체력이 빨갛게 줄면 💎 로 마셔요`;
  if (s.bossRoom) return '보스가 번쩍이거나 땅에 그림자가 생기면 위아래로 비켜요 — 쉬는 틈에 치기!';
  const near = s.enemies.filter((e) => e.st !== 'dying' && Math.abs(e.x - me.x) < 200 * P && Math.abs(e.y - me.y) < 60 * P).length;
  if (near >= 3) return '둘러싸이면 ⚔️ + ⤴️ 같이 — 메가크래시로 밀어내요';
  return '요괴를 한 줄로 모아 앞쪽에서만 싸우면 덜 맞아요 · 무리를 다 물리치면 체력이 조금 차요';
}

// ---------------- 끝 화면 (엔딩 · 아직 없는 장 · 게임오버 · 그만두기) ----------------
/** 지금 그만두면 이어할 곳: 저장 지점 = 장 시작 · 상점 입구 · 갈림길 입구 (server.ts isSavePoint) — 상점 · 갈림길에서 그만두면 그 입구부터 */
function savePlaceOf(s: GameState) {
  return s.phase === 'shop' ? `${s.chapter}장을 깬 뒤 상점부터` : s.phase === 'route' ? `${s.chapter}장을 깬 뒤 갈림길부터`
    : `${Math.max(1, s.chapter)}장 처음부터`;
}
/** 결과 점수가 0 에서 올라간다 (화면 글자만) */
function countUp(el: HTMLElement | null, to: number, ms = 900) {
  if (!el || to <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now() + 200;
  const step = (now: number) => {
    if (!el.isConnected) return;
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = Math.round(to * (1 - (1 - k) * (1 - k))).toLocaleString();
    if (k < 1) requestAnimationFrame(step);
  };
  step(t0 - 200);
}

function showResult(s: GameState, cls: ClassId, duo: boolean) {
  const net = resultNet;
  const online = resultDuo;
  // 서버 판을 도중에 그만둠 → [이어하기] (저장 지점부터, dungeon_load) — 둘이 하기 방은 대기실의 [이어하기]로
  const quit = !online && !!net && net.quit && !net.sender.dead;
  const duoQuit = !!online && online.quit && !online.host?.dropped && !s.phase.startsWith('end') && s.phase !== 'over';
  const savePlace = savePlaceOf(s);
  toTitleScene();
  game.events.emit('dungeon-lead', cls, 'left');
  const won = s.phase === 'end' && s.won === 1;
  // 엔딩 그림 (TitleScene): 지나온 길로 정해진 지역 배경 + 함께 깬 사람들
  // (엔딩 그림을 못 불러오면 엔진이 정한 지역 배경으로)
  const endRegion = ENDINGS[s.ending]?.bg ?? 'r12';
  game.events.emit('dungeon-ending', won ? endingBgOf(s.ending, endRegion) : '', s.players.filter((p) => p.mode !== 'gone').map((p) => p.cls), endRegion);
  const open = s.phase === 'end' && !won;
  const head = won ? '🎉 엔딩 — 요괴 궁궐을 되찾았어요!' : open ? '여기까지 열려 있어요' : s.phase === 'over' ? '게임 오버' : '그만두었어요';
  const sec = Math.floor(s.chapterT / 60);
  // 장을 깬 뒤 화면 (결과 · 상점 · 갈림길) 에서는 s.chapter 가 아직 깬 장 번호
  const cleared = ['end', 'clear', 'shop', 'route'].includes(s.phase) ? s.chapter : Math.max(0, s.chapter - 1);
  const rows = s.players.map((p, i) => `
          <div class="row"><span><img class="mini" src="${faceUrl(p.cls)}" alt=""> ${online ? `<span data-nobrand>${esc(online.names[i])}</span> · ` : ''}${CLASSES[p.cls].name}${p.mode === 'gone' ? ' (나감)' : ''}</span><b>Lv ${p.lv} · 🪙 ${p.gold}${p.named === 2 ? ' · ⚔️🌟' : ''}</b></div>
          <div class="row"><span>쓰러뜨린 요괴</span><b>${p.kills}</b></div>`).join('');
  const m = setMenu(`
    ${topbar('world')}
    <div class="result">
      ${endingHtml(s)}
      <div class="res-card panel">
        <div class="head ${won || open ? 'win' : ''}">${head}</div>
        ${open ? '<div class="small">다음 장은 준비 중이에요 — 곧 열려요!</div>' : ''}
        <div class="score"><span id="resScore">${s.best.toLocaleString()}</span><small>점 (최고)</small></div>
        <div class="rows">
          <div class="row pathrow"><span>깬 장</span><b>${cleared}장${won ? ` · ${esc(ENDINGS[s.ending]?.title ?? '')}` : ` · ${esc(chapterById(s.path[s.path.length - 1] ?? 'rat').name)}에서 끝`}</b></div>
          <div class="pathrow">${pathMapHtml(s, cleared)}</div>
          <div class="row"><span>이번 장 시간</span><b>${Math.floor(sec / 60)}분 ${sec % 60}초</b></div>
          <div class="row"><span>이어하기</span><b>${s.continuesUsed}번</b></div>
          ${rows}
          ${net || (online && !LOCAL_MODE) ? '<div class="row" id="srv"></div>' : ''}
        </div>
        ${runAdmin ? '' : '<div class="res-mis" id="resMis"></div>'}
        ${quit ? `<div class="small">저장한 ${savePlace} 이어할 수 있어요</div>` : ''}
        ${duoQuit && !LOCAL_MODE ? `<div class="small">대기실에서 [이어하기]를 고르면 둘이 ${savePlace} 다시 할 수 있어요</div>` : ''}
        ${online
    ? '<div class="btns"><button class="btn" id="duoOut" type="button">방에서 나가기</button><button class="btn primary" id="duoBack" type="button">대기실로 ▶</button></div>'
    : `<div class="btns"><button class="btn" id="toTitle" type="button">타이틀</button><button class="btn primary" id="again" type="button">${quit ? '이어하기 ▶' : '다시 하기 ▶'}</button></div>`}
      </div>
    </div>`, 'result');
  sfx(won || open ? 'win' : 'lose');
  bgm(quit ? 'main' : won || open ? 'win' : 'lose');
  countUp(m.querySelector<HTMLElement>('#resScore'), s.best);
  paintServerLine();
  paintResultMissions();
  if (online) {
    const go = async (stay: boolean) => {
      sfx('click');
      // 기록은 뒤에서 마저 보낸다 ('too fast' 면 몇십 분 걸릴 수 있어 화면을 붙잡지 않는다)
      if (net) { sendInBackground(net); await briefly(net.sender.idle()); }
      leaveDuoResult();
      await refreshInfo();
      if (!duoUi) { showTitle(); return; }
      if (stay && duoUi.inRoom) duoUi.back();
      else void duoUi.leave();
    };
    m.querySelector('#duoBack')!.addEventListener('click', () => void go(true));
    m.querySelector('#duoOut')!.addEventListener('click', () => void go(false));
    return;
  }
  m.querySelector('#toTitle')!.addEventListener('click', async () => {
    sfx('click');
    if (net) { sendInBackground(net); await briefly(net.sender.idle()); await refreshInfo(); }
    showTitle();
  });
  m.querySelector('#again')!.addEventListener('click', async () => {
    enterLandscape();
    sfx('click');
    // 이어하기는 startServerRun 이 남은 기록을 다 보낼 때까지 기다린다 (안내 토스트)
    if (quit && net) { sendInBackground(net); void startServerRun(cls, net.run); return; }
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
    // 접속 인원 채널에 들어가는 동안(구독 + 길어야 0.9초) 서버 연결 모듈을 같이 받아 둔다.
    // 기록 읽기(dungeon_state)는 '이어할 수 없게 된 판' 알림을 한 번만 주고 지우므로(서버에 쓰기) 정원 확인 뒤에 한다
    const sb = worldSupabase();
    sb.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    const lobby = await enterLobby(me);
    if (lobby?.full) {
      void lobby.leave();
      message(`지금은 시아던전에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
      return false;
    }
    api = createServerApi(await sb);
    info = await api.state();
    if (info.rules && info.rules !== DUNGEON_RULES) {
      message(`게임이 새로 바뀌었어요.<br/>새로 고침해 주세요.<br/><br/><button class="btn primary" id="reload" type="button">새로 고침</button>`);
      document.getElementById('reload')?.addEventListener('click', () => location.reload());
      return false;
    }
    if (info.staleSave) toast('게임이 새로워져서 저장한 판은 이어할 수 없어요');
    setupDuo(await worldRealtime());
    return true;
  } catch (e) {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>${e instanceof ApiError ? esc(reasonText(e)) : '인터넷 연결을 확인하고 다시 시도해 주세요.'}<br/><br/>
      <button class="btn primary" id="retry" type="button">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    return false;
  }
}

async function main() {
  // 서버 접속(로그인 · 접속 인원 · 기록 읽기)을 기다리지 않고 글꼴과 Phaser(BootScene 이 그림 5 MB 남짓을 내려받는다)를 같이 시작한다.
  // 메뉴는 둘 다 끝난 뒤에 연다 (그때까지는 '불러오는 중')
  const connected = LOCAL_MODE ? Promise.resolve(true) : connect();
  let refused = false;
  void connected.then((ok) => { refused = !ok; });
  try { await Promise.race([document.fonts.load('28px Jua'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* 기본 글꼴 */ }
  // 글꼴을 기다리는 사이 이미 접속에 실패했으면(안내가 떠 있다) 그림을 받지 않는다
  if (refused) return;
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
  guardGl(game, { onRestored: () => setTimeout(() => { try { if (!game.loop.running) game.loop.tick(); } catch { /* 이미 치운 화면 */ } }, 0) }); // 그리기가 자는 동안(멈춤 창) 되살아난 그림은 한 장 다시 그린다 · 휴대폰이 백그라운드에서 지운 그림(캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
  const ready = new Promise<void>((r) => game.events.once('dungeon-ready', () => r()));
  // 접속하지 못했으면(연결 실패 · 사람이 많음 · 새 판본) connect 가 띄운 안내만 남긴다: 받던 그림 · 그리기를 멈춘다
  if (!(await connected)) { game.destroy(true); return; }
  await ready;
  // 화면을 돌리거나 전체 화면 · 주소창이 바뀔 때 캔버스를 다시 맞춘다 (ui/dpr.ts keepFit)
  keepFit(game);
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
    /** 확인용: 둘이 하기 방 판 (그리는 판 · 이 기기 사람 · 통신 수치) */
    get duo() {
      const o = current?.online;
      return o ? { role: o.role, me: o.me, view: current!.view.s, guest: o.guest, host: o.host, direct: o.room.direct } : null;
    },
    openRooms: () => duoUi?.open(),
  } : undefined;
  if (LOCAL_MODE && !LOCAL_DUO) setupDuo(null);
  const qs = new URLSearchParams(location.search);
  const roomCode = qs.get('room');
  if (roomCode && duoUi) { void duoUi.openCode(roomCode); return; }
  // 테스트 모드 &rooms=1: 바로 방 목록 (&bot=1 과 함께 두 창 확인용)
  if (LOCAL_MODE && qs.get('rooms') === '1' && duoUi) { void duoUi.open(); return; }
  if (LOCAL_MODE && LOCAL_BOT) { startRun(pick, LOCAL_DUO); return; }
  showTitle();
}
void main();
