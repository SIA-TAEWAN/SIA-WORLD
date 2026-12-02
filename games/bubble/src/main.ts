/**
 * 시아보글: 타이틀 → 캐릭터 · 시작 지역 고르기 → 판 (Phaser PlayScene) → 결과.
 * 화면 글자 · 버튼은 HTML(#app) — shared/brand.js 가 게임 이름을 닉네임으로 바꿀 수 있게. Phaser 캔버스(#game)는 그림만.
 * SIA WORLD 연동 (153_bubble.sql · bubble-finish): 통합 로그인 · 진행(해금)과 최고 점수는 서버 · 판마다 시아코인 +1 ·
 * 고양이는 시아코인 100개(3지역 클리어 후) · 랭킹은 공용 랭킹 창 '🫧 보글'.
 * 가로본능: shared/orientation.js (세로면 '가로로 돌려주세요', 시작 버튼을 누를 때 안드로이드 전체 화면 + 가로 잠금).
 * 테스트 모드 주소 값은 ./net/local.ts (?local=1 &region= &round= &seed= &bot=1 &coins= &lock=1).
 */
import './style.css';
import Phaser from 'phaser';
import { mountSeason } from '../../../shared/season.js';
import { CAT_NEED, LETTERS, REGION_CHAR, createGame, jumpToRound, type GameEvent, type GameState } from './rules.ts';
import { CHAR_IDS, CHAR_INFO, REGIONS } from './assets.ts';
import { BootScene } from './scenes/BootScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { Run } from './game/run.ts';
import { ChunkSender } from './game/chunks.ts';
import { Input } from './game/input.ts';
import { botInput, newBotMemo } from './bot.ts';
import { mountTouch, isTouchDevice } from './ui/touch.ts';
import { ApiError, createLocalApi, createSupabaseApi, localCanBuyCat, reasonText, type BubbleApi, type BubbleInfo } from './net/api.ts';
import { LOCAL_BOT, LOCAL_COINS, LOCAL_LOCKED, LOCAL_MODE, LOCAL_REGION, LOCAL_ROUND, LOCAL_SEED } from './net/local.ts';
import {
  buyCat, enterLandscape, enterLobby, exitLandscape, loadAuth, loadOwnedCharacters, loadSound, mountLandscape, openWorldRanking, worldHome, worldSupabase,
  type SoundModule, type WorldUser,
} from './net/world.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const shared = (p: string) => new URL(`../../shared/${p}`, document.baseURI).href;
const face = (id: string) => shared(`images/zodiac/face/${id}.png`);
const full = (id: string) => shared(`images/zodiac/full/${id}.png`);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';

// ---------------- 화면 틀 ----------------
const app = $('app');
app.innerHTML = `
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="play-ui hidden" id="playUi">
    <button class="iconbtn pause" id="pauseBtn" type="button" aria-label="멈춤">⏸</button>
  </div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="toast" id="toast"></div>`;

let menuOpen = true;
// 계절 꾸미기: 메뉴 화면에만 (판에서는 거품 · 적 탄과 헷갈리지 않게 끈다)
mountSeason({ zIndex: 3, density: 0.8, when: () => menuOpen });
// 가로본능: 세로로 들면 '가로로 돌려주세요'
void mountLandscape();
// SIA WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면 풀기
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);

function toast(msg: string, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(() => t.classList.remove('on'), ms);
}
function popup(html: string, bind?: (el: HTMLElement) => void) {
  $('pop').innerHTML = html;
  $('overlay').classList.remove('hidden');
  bind?.($('pop'));
}
const closePop = () => $('overlay').classList.add('hidden');

// ---------------- 소리 ----------------
let snd: SoundModule | null = null;
let bgmScene = 'main';
const sfx = (name: string, o?: { rate?: number; volume?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없이 */ } };
function bgm(scene: string) { bgmScene = scene; try { snd?.playBgm('bubble', scene); } catch { /* 배경음 없이 */ } }
void loadSound().then((m) => { snd = m; bgm(bgmScene); }).catch(() => {});
window.addEventListener('pointerdown', () => bgm(bgmScene), { once: true });
function openSound(onClose?: () => void) { try { snd ? snd.openSoundSettings(onClose) : toast('소리 설정을 열지 못했어요'); } catch { toast('소리 설정을 열지 못했어요'); } }

// ---------------- 상태 ----------------
let api: BubbleApi;
let me: WorldUser | null = null;
let info: BubbleInfo;
let catOwned = false;
let pick = 'rat';
let region = 1;
let game: Phaser.Game;
const input = new Input();
const touch = mountTouch(app, input);
let touchOn = isTouchDevice();
window.addEventListener('touchstart', () => { if (!touchOn) { touchOn = true; if (current) showTouch(true); } }, { passive: true, once: true });
const showTouch = (on: boolean) => {
  touch.classList.toggle('hidden', !(on && touchOn));
  play()?.setKeysHint(on && !touchOn);
};

interface Current { run: Run; sender: ChunkSender | null; id: string; character: string; startRegion: number; quit: boolean; ended: boolean; bestBefore: number }
let current: Current | null = null;
const play = () => (game?.scene.getScene('play') as PlayScene | undefined) ?? null;

const isOpen = (id: string) => (id === 'cat' ? catOwned : id === 'rat' || info.chars.includes(id));
const regionName = (n: number) => `${n}지역 · ${REGIONS[n - 1].name}`;

// ---------------- 타이틀 ----------------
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
  const left = back === 'world'
    ? `<a class="back" href="${worldHome()}">← SIA WORLD</a>`
    : '<button class="back" type="button" data-back>← 뒤로</button>';
  return `<div class="topbar">${left}<span class="ttl">${title}</span><span class="sp"></span><span class="pill coin">🪙 ${info.siaCoins.toLocaleString()}</span></div>`;
}

function showTitle() {
  toTitleScene();
  bgm('main');
  const best = info.bestSolo > 0 ? `최고 점수 <b>${info.bestSolo.toLocaleString()}</b> · ${info.bestSoloRound}라운드${info.soloRank ? ` · ${info.soloRank}위` : ''}` : '십이지 친구들과 요괴를 거품에 가둬 보세요!';
  const m = setMenu(`
    ${topbar('world')}
    <div class="title-main">
      <div class="logo-wrap">
        <div class="logo">시아보글</div>
        <div class="sub">거품으로 요괴를 가두고 톡! 터뜨려요</div>
        <div class="bestline">${best}</div>
        <div class="regions">${REGIONS.map((r, i) => `<i class="${info.cleared.includes(i + 1) ? 'on' : i + 1 <= info.unlockedRegion ? 'open' : ''}" title="${i + 1}지역 ${r.name}"></i>`).join('')}</div>
      </div>
      <div class="menu-btns">
        <button class="btn primary big" id="solo" type="button">혼자 하기 ▶</button>
        <button class="btn soon" id="duo" type="button">둘이 하기 <small>준비 중</small></button>
        <div class="row">
          <button class="btn" id="rankBtn" type="button">🏆 랭킹</button>
          <button class="btn" id="soundBtn" type="button">⚙️ 설정</button>
        </div>
        <button class="btn sm" id="howBtn" type="button">어떻게 해요?</button>
      </div>
    </div>`, 'title');
  m.querySelector('#solo')!.addEventListener('click', () => { sfx('click'); showSelect(); });
  m.querySelector('#duo')!.addEventListener('click', () => { sfx('click'); toast('둘이 하기는 준비 중이에요. 조금만 기다려 주세요!'); });
  m.querySelector('#rankBtn')!.addEventListener('click', async () => { sfx('click'); if (!(await openWorldRanking(me?.userId ?? null))) toast('랭킹을 열지 못했어요'); });
  m.querySelector('#soundBtn')!.addEventListener('click', () => openSound());
  m.querySelector('#howBtn')!.addEventListener('click', () => showHow());
}

function showHow(onClose?: () => void) {
  popup(`
    <h3>어떻게 해요?</h3>
    <div class="how">
      <div><span class="key">🫧</span>거품을 쏴서 요괴를 가둬요. 갇힌 거품에 몸으로 닿으면 톡! 터져요</div>
      <div><span class="key">연쇄</span>붙어 있는 거품은 함께 터져요. 한 번에 많이 터뜨릴수록 점수가 커져요</div>
      <div><span class="key">⤒</span>거품 위에서 점프를 누르고 있으면 거품을 밟고 올라가요</div>
      <div><span class="key">↓</span>바닥 구멍으로 떨어지면 위에서 다시 나와요</div>
      <div><span class="key">${LETTERS.join('')}</span>글자 거품 네 개를 모으면 목숨 +1</div>
      <div><span class="key">!</span>오래 걸리면 '서둘러!' 뒤에 저승사자가 와요</div>
      <div><span class="key">PC</span>← → 이동 · X / ↑ 점프 · Z / Space 거품 · Esc 멈춤</div>
    </div>
    <button class="btn primary" id="howOk" type="button">알겠어요</button>`, (el) => el.querySelector('#howOk')!.addEventListener('click', () => { closePop(); onClose?.(); }));
}

// ---------------- 캐릭터 · 지역 고르기 ----------------
function showSelect() {
  toTitleScene();
  if (!isOpen(pick)) pick = 'rat';
  region = Math.min(Math.max(1, region || info.unlockedRegion), info.unlockedRegion);
  const render = () => {
    const card = (id: string) => {
      const open = isOpen(id);
      const need = id === 'cat' ? '🪙100' : `${REGION_CHAR.indexOf(id as (typeof REGION_CHAR)[number]) + 1}지역`;
      return `<button class="ch ${open ? '' : 'locked'} ${pick === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${CHAR_INFO[id].nick}">
        <img src="${face(id)}" alt="">${open ? '' : `<span class="lk">${LOCK}<small>${need}</small></span>`}</button>`;
    };
    const c = CHAR_INFO[pick];
    const m = setMenu(`
      ${topbar('title', '캐릭터 고르기')}
      <div class="select">
        <div class="grid">${CHAR_IDS.map(card).join('')}</div>
        <div class="pick panel">
          <img class="big" src="${full(pick)}" alt="">
          <div class="nm">${c.nick} <small>${c.name}</small></div>
          <div class="note">능력은 모두 같아요 · 거품 색과 소리만 달라요</div>
          <div class="reg">
            <button class="arrow" type="button" data-r="-1" ${region <= 1 ? 'disabled' : ''} aria-label="앞 지역">◀</button>
            <div class="rn"><b>${regionName(region)}</b><small>${region === info.unlockedRegion ? '이어서 하기' : '깬 지역부터'} · 라운드 ${(region - 1) * 8 + 1}</small></div>
            <button class="arrow" type="button" data-r="1" ${region >= info.unlockedRegion ? 'disabled' : ''} aria-label="다음 지역">▶</button>
          </div>
          <button class="btn primary go" id="go" type="button">시작 ▶</button>
        </div>
      </div>`, 'select');
    m.querySelector('[data-back]')!.addEventListener('click', () => { sfx('click'); showTitle(); });
    m.querySelectorAll<HTMLElement>('.ch').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id!;
      sfx('click');
      if (!isOpen(id)) { lockedInfo(id, render); return; }
      pick = id;
      game.events.emit('bubble-lead', id);
      render();
    }));
    m.querySelectorAll<HTMLElement>('[data-r]').forEach((b) => b.addEventListener('click', () => {
      region = Math.min(info.unlockedRegion, Math.max(1, region + Number(b.dataset.r)));
      sfx('toggle');
      render();
    }));
    // 시작: 안드로이드 전체 화면 + 가로 잠금은 이 터치 안에서 바로
    m.querySelector('#go')!.addEventListener('click', () => { enterLandscape(); sfx('click'); void startRun(pick, region); });
  };
  render();
  game.events.emit('bubble-lead', pick);
}

function lockedInfo(id: string, done: () => void) {
  if (id !== 'cat') {
    const n = REGION_CHAR.indexOf(id as (typeof REGION_CHAR)[number]) + 1;
    popup(`<div class="unlock"><img src="${face(id)}" alt=""><div><b>${CHAR_INFO[id].nick}</b><br>${n}지역 · ${REGIONS[n - 1].name}을 깨면 함께할 수 있어요</div></div>
      <button class="btn primary" id="ok" type="button">알겠어요</button>`, (el) => el.querySelector('#ok')!.addEventListener('click', closePop));
    return;
  }
  const have = info.cleared.length;
  const ready = api.local ? localCanBuyCat(info) : have >= CAT_NEED;
  popup(`<div class="unlock"><img src="${face('cat')}" alt=""><div><b>야옹이</b> <small>(고양이)</small><br>${ready ? '시아코인 100개로 열 수 있어요' : `지역 ${CAT_NEED}개를 깨면 살 수 있어요 (${have} / ${CAT_NEED})`}
      <small class="d">가진 시아코인 ${info.siaCoins.toLocaleString()}개</small></div></div>
    <div class="btns"><button class="btn" id="no" type="button">닫기</button>${ready ? '<button class="btn primary" id="buy" type="button">🪙 100 열기</button>' : ''}</div>`, (el) => {
    el.querySelector('#no')!.addEventListener('click', closePop);
    el.querySelector('#buy')?.addEventListener('click', async () => {
      if (api.local) {
        if (info.siaCoins < 100) { toast('시아코인이 모자라요'); return; }
        info.siaCoins -= 100; catOwned = true; closePop(); toast('야옹이를 열었어요!'); sfx('coin'); pick = 'cat'; done(); return;
      }
      const { r, text } = await buyCat();
      toast(text);
      if (r.ok || r.reason === 'owned') {
        catOwned = true;
        if (typeof r.siaCoins === 'number') info.siaCoins = r.siaCoins;
        sfx('coin');
        pick = 'cat';
        closePop();
        done();
      }
    });
  });
}

// ---------------- 판 ----------------
function toTitleScene() {
  if (!game) return;
  const p = play();
  if (p) p.run = null;
  if (game.scene.isActive('play')) game.scene.stop('play');
  if (!game.scene.isActive('title')) game.scene.start('title');
}

let starting = false;
async function startRun(character: string, startRegion: number) {
  if (starting) return;
  starting = true;
  const go = document.getElementById('go') as HTMLButtonElement | null;
  if (go) { go.disabled = true; go.textContent = '여는 중…'; }
  try {
    const st = await api.start(character, startRegion);
    const s = createGame({ seed: st.seed, startRegion: st.startRegion, players: [{ character }] });
    if (LOCAL_MODE && LOCAL_ROUND) jumpToRound(s, LOCAL_ROUND);
    const run = new Run(s);
    current = { run, sender: new ChunkSender(api, st.run), id: st.run, character, startRegion: st.startRegion, quit: false, ended: false, bestBefore: info.bestSolo };
    current.sender!.onError = (e, fatal) => { if (current && !current.ended && fatal) toast(`기록을 보내지 못했어요 · ${reasonText(e)}`, 3200); };
    enterPlay();
  } catch (e) {
    toast(e instanceof ApiError ? reasonText(e) : '판을 열지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
    if (go) { go.disabled = false; go.textContent = '시작 ▶'; }
  } finally {
    starting = false;
  }
}

function enterPlay() {
  const cur = current!;
  menuOpen = false;
  $('menu').classList.add('hidden');
  closePop();
  $('playUi').classList.remove('hidden');
  showTouch(true);
  input.clear();
  input.enabled = true;
  const memo = newBotMemo();
  const begin = () => {
    const sc = play()!;
    sc.begin(cur.run, {
      best: info.bestSolo,
      sfx, bgm,
      input: () => (LOCAL_BOT ? botInput(cur.run.s, 0, memo) : input.read()),
      event: (e, s) => onGameEvent(e, s),
      regionNote: (n) => {
        if (n === 1) return info.titles.includes('rat_master') ? null : "칭호 '쥐 대장'을 얻었어요!";
        const id = REGION_CHAR[n - 1];
        return isOpen(id) ? null : `${CHAR_INFO[id].nick}(${CHAR_INFO[id].name})와 함께할 수 있어요!`;
      },
    });
  };
  if (game.scene.isActive('title')) game.scene.stop('title');
  // 장면이 만들어진 뒤 begin (start 가 바로 만들 수도 있어서 먼저 듣는다)
  const sc = play()!;
  sc.events.once('create', begin);
  if (game.scene.isActive('play')) sc.scene.restart();
  else game.scene.start('play');
}

function onGameEvent(e: GameEvent, s: GameState) {
  const cur = current;
  if (!cur) return;
  if (e.t === 'regionClear') {
    const { log, ticks } = cur.run.takeChunk();
    void cur.sender?.push(log, ticks, false);
    // 화면 진행도 바로 (서버 답을 기다리지 않는다)
    if (e.region >= info.unlockedRegion && e.region < 12) info.unlockedRegion = e.region + 1;
    if (!info.cleared.includes(e.region)) info.cleared.push(e.region);
    if (e.region > 1 && !info.chars.includes(REGION_CHAR[e.region - 1])) info.chars.push(REGION_CHAR[e.region - 1]);
    if (e.region === 1 && !info.titles.includes('rat_master')) info.titles.push('rat_master');
  }
  if (e.t === 'over' || e.t === 'ending') {
    void endRun(e.t === 'ending' ? 'ending' : 'over', s);
  }
}

async function endRun(kind: 'over' | 'ending' | 'quit', s: GameState) {
  const cur = current;
  if (!cur || cur.ended) return;
  cur.ended = true;
  input.enabled = false;
  cur.run.paused = true;
  const { log, ticks } = cur.run.takeChunk();
  const sending = cur.sender ? cur.sender.push(log, ticks, true) : Promise.resolve();
  bgm(kind === 'ending' ? 'win' : 'lose');
  // 게임 오버 · 엔딩은 판 위 문구를 조금 보여 준 뒤 결과로
  if (kind !== 'quit') await new Promise((r) => setTimeout(r, kind === 'ending' ? 2600 : 1600));
  showResult(kind, s, sending);
}

function pause(on: boolean) {
  const cur = current;
  if (!cur || cur.ended) return;
  if (on === cur.run.paused) return;
  cur.run.paused = on;
  input.enabled = !on;
  input.clear();
  play()?.setPaused(on);
  if (!on) { closePop(); return; }
  sfx('click');
  popup(`
    <h3>멈춤</h3>
    <div class="col">
      <button class="btn primary" id="resume" type="button">계속하기 ▶</button>
      <button class="btn" id="psound" type="button">⚙️ 소리</button>
      <button class="btn" id="phow" type="button">어떻게 해요?</button>
      <button class="btn danger" id="quit" type="button">그만하기</button>
    </div>`, (el) => {
    el.querySelector('#resume')!.addEventListener('click', () => pause(false));
    el.querySelector('#psound')!.addEventListener('click', () => openSound());
    el.querySelector('#phow')!.addEventListener('click', () => showHow(() => { if (current?.run.paused) { current.run.paused = false; pause(true); } }));
    el.querySelector('#quit')!.addEventListener('click', () => confirmQuit());
  });
}

function confirmQuit() {
  popup(`
    <h3>그만할까요?</h3>
    <p class="msg">지금 점수로 판이 끝나요.<br>다음에는 깨다 만 지역의 1라운드부터 다시 해요.</p>
    <div class="btns"><button class="btn" id="no" type="button">아니요</button><button class="btn danger" id="yes" type="button">그만하기</button></div>`, (el) => {
    el.querySelector('#no')!.addEventListener('click', () => { if (current) { current.run.paused = false; pause(true); } });
    el.querySelector('#yes')!.addEventListener('click', () => { closePop(); if (current) { current.quit = true; void endRun('quit', current.run.s); } });
  });
}

input.onPause = () => { if (current && !current.ended) pause(!current.run.paused); };
$('pauseBtn').addEventListener('click', () => { if (current && !current.ended) pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && current && !current.ended) pause(true); });

// ---------------- 결과 ----------------
function showResult(kind: 'over' | 'ending' | 'quit', s: GameState, sending: Promise<void>) {
  const cur = current!;
  const p = s.players[0];
  const head = kind === 'ending' ? '🎉 엔딩!' : kind === 'quit' ? '판을 마쳤어요' : '게임 오버';
  const cleared = s.regionsCleared;
  const unlocked = cleared.filter((n) => n > 1).map((n) => REGION_CHAR[n - 1]);
  const m = setMenu(`
    ${topbar('title')}
    <div class="result">
      <div class="res-card panel">
        <div class="head ${kind}">${head}</div>
        <img class="hero" src="${full(cur.character)}" alt="">
        <div class="score">${p.score.toLocaleString()}<small>점</small></div>
        <div class="line">라운드 ${s.round} · ${regionName(Math.ceil(s.round / 8))}</div>
        ${kind === 'ending' ? '<div class="line pink">96라운드를 모두 깼어요! 요괴 왕을 물리쳤어요</div>' : ''}
      </div>
      <div class="res-side">
        <div class="panel res-rec" id="rec"><div class="sending">기록을 보내는 중…</div></div>
        ${cleared.length ? `<div class="panel res-unlock"><b>이번 판에 깬 지역</b><div class="chips">${cleared.map((n) => `<span class="chip">${n}지역</span>`).join('')}</div>
          ${unlocked.length ? `<div class="faces">${unlocked.map((id) => `<img src="${face(id)}" alt="" title="${CHAR_INFO[id].nick}">`).join('')}<span>새 친구!</span></div>` : ''}
          ${cleared.includes(1) ? "<div class=\"small\">칭호 '쥐 대장'</div>" : ''}</div>` : ''}
        <div class="btns">
          <button class="btn primary" id="again" type="button">다시 하기 ▶</button>
          <button class="btn" id="home" type="button">처음으로</button>
          <button class="btn" id="rank2" type="button">🏆</button>
        </div>
      </div>
    </div>`, 'resultv');
  m.querySelector('[data-back]')!.addEventListener('click', () => { leaveResult(); showTitle(); });
  m.querySelector('#again')!.addEventListener('click', () => { leaveResult(); showSelect(); });
  m.querySelector('#home')!.addEventListener('click', () => { leaveResult(); showTitle(); });
  m.querySelector('#rank2')!.addEventListener('click', async () => { if (!(await openWorldRanking(me?.userId ?? null))) toast('랭킹을 열지 못했어요'); });
  const rec = () => m.querySelector('#rec') as HTMLElement | null;
  const fill = () => {
    const el = rec();
    if (!el) return;
    const snd = cur.sender;
    if (snd?.finished) {
      const r = snd.last?.players[0];
      const newBest = r ? r.best > cur.bestBefore && r.best === p.score : false;
      el.innerHTML = `
        ${newBest ? '<div class="new">🏅 최고 기록!</div>' : ''}
        <div class="row"><span>최고 점수</span><b>${(r?.best ?? Math.max(p.score, cur.bestBefore)).toLocaleString()}</b></div>
        <div class="row"><span>혼자 랭킹</span><b>${r?.rank ? `${r.rank}위` : '-'}</b></div>
        <div class="row"><span>시아코인</span><b>${r?.gotCoin ? '+1 🪙' : '다음 판에 받아요'}</b></div>`;
      if (r?.gotCoin) sfx('coin');
      if (newBest) sfx('newRecord');
      void refreshInfo();
    } else if (snd?.dead) {
      el.innerHTML = `<div class="err">기록을 보내지 못했어요<br><small>${esc(reasonText(snd.dead))}</small></div>`;
    } else if (snd?.stalled) {
      el.innerHTML = `<div class="err">인터넷이 끊겨서 기록을 보내지 못했어요</div><button class="btn sm" id="resend" type="button">다시 보내기</button>`;
      el.querySelector('#resend')!.addEventListener('click', () => {
        el.innerHTML = '<div class="sending">기록을 보내는 중…</div>';
        void snd.retry().then(fill);
      });
    }
  };
  void sending.then(fill);
}

function leaveResult() {
  current = null;
}

async function refreshInfo() {
  try {
    info = await api.state();
    if (!api.local) { const owned = await loadOwnedCharacters(true); if (owned) catOwned = owned.includes('cat'); }
    const pill = document.querySelector('.topbar .coin');
    if (pill) pill.textContent = `🪙 ${info.siaCoins.toLocaleString()}`;
  } catch { /* 다음에 */ }
}

// ---------------- 시작 ----------------
function message(html: string) {
  const m = $('menu');
  m.className = 'menu boot';
  m.innerHTML = `<div class="connecting">${html}</div>`;
}

async function start() {
  try {
    if (LOCAL_MODE) {
      api = createLocalApi({ coins: LOCAL_COINS, locked: LOCAL_LOCKED, seed: LOCAL_SEED });
    } else {
      const auth = await loadAuth();
      me = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      const lobby = await enterLobby(me);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아보글에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 SIA WORLD로</a>`);
        return;
      }
      api = createSupabaseApi(await worldSupabase());
    }
    info = await api.state();
    region = LOCAL_MODE ? Math.min(LOCAL_REGION ?? 1, info.unlockedRegion) : info.unlockedRegion;
    if (!api.local) { const owned = await loadOwnedCharacters(true); catOwned = !!owned?.includes('cat'); }
  } catch (e) {
    message(`SIA WORLD에 연결하지 못했어요.<br/>${e instanceof ApiError ? esc(reasonText(e)) : '인터넷 연결을 확인하고 다시 시도해 주세요.'}<br/><br/>
      <button class="btn primary" id="retry" type="button">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 SIA WORLD로</a>`);
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    return;
  }
  try { await Promise.race([document.fonts.load('28px Jua'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* 기본 글꼴 */ }
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: 960,
    height: 540,
    backgroundColor: '#4aa8ff',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    // 조작은 HTML 버튼 · 키보드(Input) 로만 받는다 (Phaser 손가락 좌표는 쓰지 않는다)
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: { antialias: true, roundPixels: false },
    scene: [BootScene, TitleScene, PlayScene],
  });
  await new Promise<void>((r) => game.events.once('bubble-ready', () => r()));
  (window as unknown as { __bubble?: unknown }).__bubble = LOCAL_MODE ? { get state() { return current?.run.s ?? null; }, get sender() { return current?.sender ?? null; } } : undefined;
  showTitle();
}

void start();
