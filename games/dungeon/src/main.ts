/**
 * 시아던전 (M1 혼자 하기): 타이틀 → 직업 고르기 → 판 (Phaser PlayScene) → 결과.
 * 화면 글자 · 버튼 · 정보판은 HTML(#app) — shared/brand.js 가 게임 이름을 닉네임으로 바꿀 수 있게. Phaser 캔버스(#game)는 그림만.
 * 가로본능: shared/orientation.js (세로면 '가로로 돌려주세요', 시작 버튼을 누를 때 안드로이드 전체 화면 + 가로 잠금).
 * M1은 서버 연결이 없다 (로그인 · 저장 · 랭킹 · 시아코인은 M4). 테스트 모드 주소 값은 ./net/local.ts.
 */
import './style.css';
import Phaser from 'phaser';
import {
  CHAPTERS, CLASSES, RING_KINDS, RING_NAMES, chapterOf, createGame, isSpell, type ClassId, type GameEvent, type GameState,
} from './rules.ts';
import { HERO_IDS, HERO_INFO, faceUrl, type HeroId } from './assets.ts';
import { BootScene } from './scenes/BootScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { Run } from './game/run.ts';
import { Input } from './game/input.ts';
import { botInput, newBotMemo } from './bot.ts';
import { mountTouch, isTouchDevice, type TouchUi } from './ui/touch.ts';
import { $, closePop, esc, popOpen, popup, toast } from './ui/dom.ts';
import { LOCAL_BOT, LOCAL_CLASS, LOCAL_GOD, LOCAL_LV, LOCAL_MODE, LOCAL_SEED } from './net/local.ts';
import { enterLandscape, exitLandscape, loadSound, mountLandscape, worldHome, type SoundModule } from './net/world.ts';
import { GAME_H, GAME_W, RES } from './ui/dpr.ts';

// ---------------- 화면 틀 ----------------
const app = $('app');
app.innerHTML = `
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="play-ui hidden" id="playUi">
    <div class="hud" id="hud">
      <div class="card" id="card">
        <div class="face"><img id="face" alt=""></div>
        <div class="stats">
          <div class="r1"><b id="cls">기사</b><span class="lv" id="lv">Lv 1</span><span class="gold" id="gold">🪙 0</span></div>
          <div class="bar hp"><i id="hpFill"></i><span id="hpText">0/0</span></div>
          <div class="bar xp"><i id="xpFill"></i></div>
        </div>
        <div class="slot" id="slot"><b id="slotIcon">—</b><small id="slotName">비었음</small></div>
      </div>
      <div class="mid">
        <div class="cont" id="cont">이어하기 ×2</div>
        <div class="score" id="score">0</div>
      </div>
      <button class="iconbtn pause" id="pauseBtn" type="button" aria-label="멈춤">⏸</button>
    </div>
    <div class="bossbar hidden" id="bossbar"><b>큰 도깨비불</b><div class="bar"><i id="bossFill"></i><em style="left:50%"></em></div></div>
    <div class="go hidden" id="go">GO →</div>
    <div class="tipbox hidden" id="tip"></div>
    <div class="dialog hidden" id="dialog"></div>
    <div class="keys hidden" id="keys">←→↑↓ 이동 · Z 공격(누르고 있기) · X 점프 · V 특수 · C 아이템 · A/S 링 · Shift(또는 방향키 두 번) 대시 · Z+X 메가크래시 · Esc 멈춤</div>
  </div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="toast" id="toast"></div>`;

void mountLandscape();
// SIA WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면 풀기
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);
window.addEventListener('pagehide', () => exitLandscape());

// ---------------- 소리 ----------------
let snd: SoundModule | null = null;
const sfx = (name: string, o?: { rate?: number; volume?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없이 */ } };
void loadSound().then((m) => { snd = m; }).catch(() => {});
function openSound(onClose?: () => void) { try { snd ? snd.openSoundSettings(onClose) : toast('소리 설정을 열지 못했어요'); } catch { toast('소리 설정을 열지 못했어요'); } }

// ---------------- 상태 ----------------
let game: Phaser.Game;
let pick: ClassId = LOCAL_CLASS ?? 'knight';
const input = new Input();
let touchOn = isTouchDevice();
let current: { run: Run; cls: ClassId; ended: boolean; endTimer: number } | null = null;
const touch: TouchUi = mountTouch(app, input, () => openRing());
window.addEventListener('touchstart', () => { if (!touchOn) { touchOn = true; if (current) showTouch(true); } }, { passive: true, once: true });
function showTouch(on: boolean) {
  touch.root.classList.toggle('hidden', !(on && touchOn));
  $('keys').classList.toggle('hidden', !(on && !touchOn));
}
const play = () => (game?.scene.getScene('play') as PlayScene | undefined) ?? null;

/** 한 번 본 팁 (M1: 이 기기에 적어 둔다 — M4에서 계정으로) */
const TIP_STORE = 'sia:dungeon:tips';
const seenTips = new Set<string>(LOCAL_MODE ? [] : (() => { try { return JSON.parse(localStorage.getItem(TIP_STORE) ?? '[]') as string[]; } catch { return []; } })());
const saveTips = () => { try { localStorage.setItem(TIP_STORE, JSON.stringify([...seenTips])); } catch { /* 저장 못 해도 계속 */ } };

const RING_ICON: Record<string, string> = { dagger: '🗡️', potion: '🧪', arrow: '✨', fireball: '🔥' };
const STARS: Record<HeroId, number[]> = { knight: [5, 4, 4, 2], cleric: [4, 3, 4, 2], elf: [3, 3, 3, 4], thief: [2, 3, 2, 5], mage: [1, 2, 1, 3] };
const SPELLS: Record<HeroId, string> = { knight: '없음', mage: '마법 화살(1) · 화염구(4) …', elf: '마법·성스러운 주문 조금', cleric: '치유 · 붙잡기 · 축복 …', thief: '없음' };

// ---------------- 메뉴 ----------------
function setMenu(html: string, cls: string) {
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
  return `<div class="topbar">${left}<span class="ttl">${title}</span><span class="sp"></span>${LOCAL_MODE ? '<span class="pill">테스트 모드</span>' : ''}</div>`;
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
  game.events.emit('dungeon-lead', '', 'left');
  const m = setMenu(`
    ${topbar('world')}
    <div class="title-main">
      <div></div>
      <div class="title-side">
        <div class="logo">시아던전</div>
        <div class="sub">다섯 모험가가 요괴에게 빼앗긴 십이지 땅을 되찾아요</div>
        <div class="menu-btns">
          <button class="btn primary big" id="solo" type="button">혼자 하기 ▶</button>
          <button class="btn soon" id="duo" type="button" disabled>둘이 하기 👫 <small>준비 중</small></button>
          <div class="row">
            <button class="btn" id="howBtn" type="button">🎮 조작법</button>
            <button class="btn" id="soundBtn" type="button">⚙️ 설정</button>
          </div>
        </div>
      </div>
    </div>`, 'title');
  m.querySelector('#solo')!.addEventListener('click', () => { sfx('click'); showSelect(); });
  m.querySelector('#howBtn')!.addEventListener('click', () => { sfx('click'); showHow(pick); });
  m.querySelector('#soundBtn')!.addEventListener('click', () => openSound());
}

function howHtml(cls: ClassId) {
  const sp = cls === 'knight' ? '<b>🛡️ 막기</b> — 누르고 있는 동안 앞에서 오는 공격을 막아요 (천천히 걸을 수 있음)' : '<b>🔮 마법 구슬</b> — 약한 구슬이 화면 끝까지. 누르고 있으면 계속, 횟수 없음';
  const dash = cls === 'mage' ? '<b>💨 순간 이동</b> — 짧게 사라졌다 나타나요 (요괴를 지나감, 그동안 안 맞음)' : '<b>💨 대시</b> — 조이스틱 방향으로 (가만히 있으면 보는 쪽)';
  return `
    <h3>${CLASSES[cls].name} 조작법</h3>
    <div class="how">
      <div><span class="key">⚔️</span>공격 — 누르고 있으면 3연타 콤보 (3타는 넘어뜨림)</div>
      <div><span class="key">⤴️</span>점프 — 점프 중 ⚔️ 점프 공격, 점프 중 ↓+⚔️ 내려찍기</div>
      <div><span class="key">⚔️ 중 ⤴️</span>올려치기 (띄움)</div>
      <div><span class="key">⚔️+⤴️</span>메가크래시 — 둘레를 쳐 밀어내요 (체력을 조금 씀, 맞는 중에도 나감)</div>
      <div><span class="key">💨</span>${dash} · 대시 중 ⚔️ 대시 공격 · 대시 중 ⤴️ 슬라이딩</div>
      <div><span class="key">${HERO_INFO[cls].special}</span>${sp}</div>
      <div><span class="key">💎</span>지금 고른 링 칸 쓰기 (단검 · 포션 · 주문). 그 위 링 칸: 누르면 다음, 길게 누르면 고르기</div>
      <div><span class="key">✨</span>주문은 화면이 1초 멈추고 풀릴 때 효과가 들어가요 (그 뒤 1.5초는 주문 못 씀)</div>
      <div><span class="key">PC</span>←→↑↓ 이동 · Z 공격 · X 점프 · V 특수 · C 아이템 · A/S 링 · Shift 또는 방향키 두 번 대시 · Esc 멈춤</div>
    </div>`;
}
function showHow(cls: ClassId, onClose?: () => void) {
  popup(`${howHtml(cls)}<button class="btn primary" id="howOk" type="button">알겠어요</button>`, (el) => el.querySelector('#howOk')!.addEventListener('click', () => { closePop(); onClose?.(); }));
}

function showSelect() {
  toTitleScene();
  const render = () => {
    const card = (id: HeroId) => {
      const open = id === 'knight' || id === 'mage';
      return `<button class="ch ${open ? '' : 'locked'} ${pick === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${HERO_INFO[id].name}">
        <img src="${faceUrl(id)}" alt=""><span class="nm">${HERO_INFO[id].name}</span>${open ? '' : '<span class="lk">준비 중</span>'}</button>`;
    };
    const info = HERO_INFO[pick];
    const st = STARS[pick];
    const star = (n: number) => '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i>';
    const m = setMenu(`
      ${topbar('title', '직업 고르기')}
      <div class="select">
        <div class="pick panel">
          <div class="nm">${info.name}</div>
          <table class="stars">
            <tr><th>체력</th><td>${star(st[0])}</td><th>공격</th><td>${star(st[1])}</td></tr>
            <tr><th>방어</th><td>${star(st[2])}</td><th>속도</th><td>${star(st[3])}</td></tr>
          </table>
          <div class="note">특수 ${info.special} ${info.specialName} · 주문 ${SPELLS[pick]}</div>
          <div class="btns"><button class="btn sm" id="how" type="button">🎮 조작법</button><button class="btn primary start" id="go" type="button">1장 곳간 ▶</button></div>
        </div>
        <div class="grid">${HERO_IDS.map(card).join('')}</div>
      </div>`, 'select');
    m.querySelector('[data-back]')!.addEventListener('click', () => { sfx('click'); showTitle(); });
    m.querySelector('#how')!.addEventListener('click', () => showHow(pick));
    m.querySelectorAll<HTMLElement>('.ch').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id as HeroId;
      sfx('click');
      if (id !== 'knight' && id !== 'mage') { toast(`${HERO_INFO[id].name}은 준비 중이에요`); return; }
      pick = id;
      game.events.emit('dungeon-lead', id, 'left');
      render();
    }));
    // 시작: 안드로이드 전체 화면 + 가로 잠금은 이 터치 안에서 바로
    m.querySelector('#go')!.addEventListener('click', () => { enterLandscape(); sfx('click'); startRun(pick); });
  };
  render();
  game.events.emit('dungeon-lead', pick, 'left');
}

// ---------------- 판 ----------------
function startRun(cls: ClassId) {
  const seed = LOCAL_SEED ?? Math.floor(Math.random() * 2 ** 31);
  const s = createGame({ seed, players: [{ cls }], lv: LOCAL_LV ?? 1, god: LOCAL_GOD });
  const run = new Run(s);
  current = { run, cls, ended: false, endTimer: 0 };
  enterPlay();
}

function enterPlay() {
  const cur = current!;
  $('menu').classList.add('hidden');
  closePop();
  $('playUi').classList.remove('hidden');
  showTouch(true);
  touch.setSpecial(HERO_INFO[cur.cls].special, HERO_INFO[cur.cls].specialName);
  ($('face') as HTMLImageElement).src = faceUrl(cur.cls);
  $('cls').textContent = CLASSES[cur.cls].name;
  input.clear();
  input.enabled = true;
  input.onPause = () => togglePause();
  const memo = newBotMemo();
  const read = () => (LOCAL_BOT ? botInput(cur.run.s, 0, memo) : input.read());
  hudCache = {};
  const begin = () => {
    play()!.begin(cur.run, { input: read, sfx, event: (e, s) => onGameEvent(e, s), frame: () => frame() });
  };
  if (game.scene.isActive('title')) game.scene.stop('title');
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
$('pauseBtn').addEventListener('click', () => { sfx('click'); togglePause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && current && !current.run.paused && !current.ended && current.run.s.phase === 'play') togglePause(); });

/** 링 펼치기 (링 칸 길게 누르기) → 바로 고르기 (명령 'ring') */
function openRing() {
  const cur = current;
  if (!cur || cur.ended) return;
  const p = cur.run.s.players[0];
  const kinds = RING_KINDS.map((k, i) => ({ k, i, n: p.ring[i] })).filter((o) => o.n > 0);
  if (!kinds.length) { toast('링이 비었어요'); return; }
  cur.run.paused = true;
  touch.reset();
  popup(`<h3>링 고르기</h3><div class="ringpick">${kinds.map((o) => `<button class="btn ${o.i === p.sel ? 'primary' : ''}" type="button" data-i="${o.i}">${RING_ICON[o.k]} ${RING_NAMES[o.k]} ×${o.n}</button>`).join('')}</div>`, (el) => {
    el.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => {
      cur.run.queue(0, 'ring', Number(b.dataset.i));
      closePop();
      cur.run.paused = false;
    }));
  });
}

function endRun() {
  const cur = current;
  if (!cur) return;
  cur.ended = true;
  input.enabled = false;
  touch.reset();
  showResult(cur.run.s, cur.cls);
  current = null;
}

// ---------------- 사건 → 화면 (팁 · 쓰러짐 · 끝) ----------------
let tipTimer = 0;
const tipQueue: string[] = [];
const TIP_BUTTON: Record<string, Parameters<TouchUi['flash']>[0]> = { combo: 'atk', dash: 'dash', jump: 'jump', special: 'special', ring: 'ring', spell: 'item', upper: 'jump', mega: 'mega', break: 'atk' };
function showTip(id: string, cls: ClassId, s: GameState) {
  const ch = chapterOf(s);
  let text = id === 'special' ? ch.specialTips[cls] ?? '' : ch.tips[id] ?? '';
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
  const [id, text] = t.split('|');
  el.textContent = text;
  el.classList.remove('hidden');
  touch.flash(TIP_BUTTON[id] ?? null);
  tipTimer = window.setTimeout(nextTip, 4800);
}

function onGameEvent(e: GameEvent, s: GameState) {
  const cur = current;
  if (!cur) return;
  if (e.t === 'tip') showTip(e.id, cur.cls, s);
  if (e.t === 'clear' || e.t === 'over') {
    // 연출을 조금 보여 주고 결과로
    cur.endTimer = window.setTimeout(() => { if (current === cur) endRun(); }, e.t === 'clear' ? 2600 : 1600);
  }
}

// ---------------- 정보판 (프레임마다, 바뀐 것만) ----------------
let hudCache: Record<string, string> = {};
function setText(id: string, v: string) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setStyle(id: string, prop: 'width' | 'display', v: string) { const k = `${id}.${prop}`; if (hudCache[k] !== v) { hudCache[k] = v; ($(id).style as unknown as Record<string, string>)[prop] = v; } }
function setHidden(id: string, hide: boolean) { const k = `${id}.h`; const v = hide ? '1' : '0'; if (hudCache[k] !== v) { hudCache[k] = v; $(id).classList.toggle('hidden', hide); } }

function frame() {
  const cur = current;
  if (!cur) return;
  const s = cur.run.s;
  const p = s.players[0];
  const ch = chapterOf(s);
  setText('lv', `Lv ${p.lv}`);
  setText('gold', `🪙 ${p.gold}`);
  setStyle('hpFill', 'width', `${Math.round((p.hp / p.maxHp) * 100)}%`);
  setText('hpText', `${p.hp}/${p.maxHp}`);
  const XP = [0, 100, 260, 480, 760, 1100, 1500, 1960, 2480, 3060, 3700, 4400, 5160, 5980, 6860, 7800, 8800, 9860, 10980, 12160];
  const a = XP[p.lv - 1] ?? 0, b = XP[p.lv] ?? a + 1;
  setStyle('xpFill', 'width', `${Math.min(100, Math.round(((p.xp - a) / Math.max(1, b - a)) * 100))}%`);
  const kind = RING_KINDS[p.sel];
  const has = p.ring[p.sel] > 0;
  const dim = has && isSpell(kind) && (s.spellLock > 0 || !!s.freeze);
  setText('slotIcon', has ? RING_ICON[kind] : '—');
  setText('slotName', has ? `${RING_NAMES[kind]} ×${p.ring[p.sel]}` : '비었음');
  const k = `${has ? kind : ''}|${p.ring[p.sel]}|${dim}`;
  if (hudCache.ring !== k) { hudCache.ring = k; touch.setRing(has ? RING_ICON[kind] : null, p.ring[p.sel], dim); $('slot').classList.toggle('dim', dim); }
  setText('cont', `이어하기 ×${s.continues}`);
  setText('score', p.score.toLocaleString());
  const boss = s.enemies.find((e) => e.kind === 'bigWisp');
  setHidden('bossbar', !boss);
  if (boss) setStyle('bossFill', 'width', `${Math.round((boss.hp / boss.maxHp) * 100)}%`);
  setHidden('go', !(s.go && !s.lock && s.phase === 'play' && Math.floor(performance.now() / 400) % 2 === 0));
  // 들어가기 대사
  const intro = s.phase === 'intro';
  if (hudCache.intro !== String(intro)) {
    hudCache.intro = String(intro);
    const d = $('dialog');
    d.classList.toggle('hidden', !intro);
    if (intro) {
      d.innerHTML = `<div class="lines">${ch.intro.map((l) => `<p>${esc(l)}</p>`).join('')}</div><button class="btn sm" id="skip" type="button">건너뛰기 ▶</button>`;
      d.querySelector('#skip')!.addEventListener('click', () => cur.run.queue(0, 'skip', 0));
    }
  }
  // 쓰러짐: 혼자는 게임이 멈추고 [이어하기] / [끝내기]
  if (s.phase === 'dead' && !popOpen()) {
    input.enabled = false;
    touch.reset();
    popup(`<h3>쓰러졌어요…</h3><p class="msg">이어하면 체력이 가득 찬 채 그 자리에서 일어나요.<br>레벨 · 아이템은 그대로, <b>점수는 0부터</b> (최고 점수 ${s.best.toLocaleString()}는 남아요)</p>
      <div class="btns"><button class="btn danger" id="end" type="button">끝내기</button><button class="btn primary" id="cont1" type="button">이어하기 (남은 ${s.continues}번)</button></div>`, (el) => {
      el.querySelector('#cont1')!.addEventListener('click', () => { cur.run.queue(0, 'continue', 1); closePop(); input.enabled = true; });
      el.querySelector('#end')!.addEventListener('click', () => { cur.run.queue(0, 'continue', 0); closePop(); });
    });
  }
}

// ---------------- 결과 ----------------
function showResult(s: GameState, cls: ClassId) {
  toTitleScene();
  game.events.emit('dungeon-lead', cls, 'left');
  const clear = s.phase === 'clear';
  const p = s.players[0];
  const sec = Math.floor(s.chapterT / 60);
  const m = setMenu(`
    ${topbar('world')}
    <div class="result">
      <div></div>
      <div class="res-card panel">
        <div class="head ${clear ? 'win' : ''}">${clear ? '1장 곳간 클리어!' : '게임 오버'}</div>
        <div class="score">${s.best.toLocaleString()}<small>점 (최고)</small></div>
        <div class="rows">
          <div class="row"><span>지금 점수</span><b>${p.score.toLocaleString()}</b></div>
          <div class="row"><span>레벨</span><b>Lv ${p.lv}</b></div>
          <div class="row"><span>금화</span><b>🪙 ${p.gold}</b></div>
          <div class="row"><span>쓰러뜨린 요괴</span><b>${p.kills}</b></div>
          <div class="row"><span>걸린 시간</span><b>${Math.floor(sec / 60)}분 ${sec % 60}초</b></div>
          <div class="row"><span>이어하기</span><b>${s.continuesUsed}번</b></div>
        </div>
        ${clear ? '<div class="small">다음 장 · 상점 · 갈림길은 준비 중이에요</div>' : ''}
        <div class="btns"><button class="btn" id="toTitle" type="button">타이틀</button><button class="btn primary" id="again" type="button">다시 하기 ▶</button></div>
      </div>
    </div>`, 'result');
  sfx(clear ? 'win' : 'lose');
  m.querySelector('#toTitle')!.addEventListener('click', () => { sfx('click'); showTitle(); });
  m.querySelector('#again')!.addEventListener('click', () => { enterLandscape(); sfx('click'); startRun(cls); });
}

// ---------------- 시작 ----------------
async function main() {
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
    /** 확인용: 자동 플레이가 지금 누를 입력 비트 (Playwright 가 이것을 키 · 버튼으로 누른다) */
    botBits: (() => { const memo = newBotMemo(); return () => (current ? botInput(current.run.s, 0, memo) : 0); })(),
  } : undefined;
  showTitle();
}
void main();
