// 시아팡팡 화면: 지도 → 시작 팝업 → 게임(상태 띠·목표·점수·보드·정령 마당) → 결과.
// 기록(별·최고 점수)과 해피코인은 서버(api)가 정한다. 화면은 서버 답을 받기 전에 먼저 보여 주고, 답이 오면 맞춘다.
// 판은 서버가 고른 시드로 만들고, 성공한 바꾸기 순서(moveLog)를 끝에 보낸다 → 서버(pang-finish)가 같은 엔진으로 다시 돌려 기록한다.
// 그래서 엔진을 부르는 차례(step · afterSettle · bonusTick)는 supabase/functions/_shared/pang/verify.ts 의 runUntilInput 과 같아야 한다.
import * as E from '../../../../supabase/functions/_shared/pang/engine.ts';
import * as SPR from '../game/spirits.js';
import * as PangScene from './scene.js';
import { LEVELS } from '../../../../supabase/functions/_shared/pang/levels.ts';
import { isRejected } from '../net/api';
import { leagueArrival, leagueStageOk, withoutLeagueParam } from '../net/league';
import { loadDuel, takeDuelParam } from '../net/world';
import { COLOR, css } from '../theme.js';
import { theme } from './themes.js';
import { lockSprite, sprite, vineSprite } from './blocks.js';
import { isXmas } from '../../../../shared/season.js';
/** 12월 꾸미기 (shared/season.js) */
const XMAS = isXmas();
import { openThemes } from './theme-shop.js';
import { createMissionWatch, missionView, rowText } from '../../../../supabase/functions/_shared/missions.ts';
import { addClear, emptyPlay, MISSIONS, runStats } from '../../../../supabase/functions/_shared/pang/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';

// ---------- 색 (공통 토큰: shared/theme.js 의 PANG · COLOR) ----------
// 보드 바닥 · 칸은 지금 테마(themes.js — 기본은 theme.css 의 --pang-board · --pang-cell · --pang-cell-alt)
/** 판 위 정령 크기 (칸 50 기준 그림을 이만큼 크게) */
const SPIRIT_SCALE = 1.08;
/** 글자·별·외곽선 (DESIGN.md 공통 색) */
const INK = css(COLOR.outline);
const GOLD = css(COLOR.primary);
const GOLD_LIGHT = css(COLOR.primaryLight);
const CREAM = css(COLOR.panelStrong);
const WHITE = css(COLOR.white);
/** 떠오르는 글자 가운데 공통 토큰에 없는 분홍 두 가지 (큰 콤보 · 이동 +) */
const TEXT_PINK = '#FFB3C8';
const TEXT_PINK_DEEP = '#FF9EC4';
/** 방해 블록 그림 (공통 토큰에 없는 시아팡팡 전용 색: 나무 상자 · 쇠 띠 · 덩굴) */
const BLOCK = {
  wood: '#C8894A', woodLine: '#5A3A1E',
  metal: '#9AA4B0', metalLine: '#4A5260', rivet: '#E8EDF2',
  vine: '#3E8A2E', vineLight: '#6FCB52',
  // 시즌2: 열매 · 자물쇠 고리 · 어둠 안개 · 빛 바닥 · 시한 정령 숫자 · 정령 문
  nut: '#A8672E', nutCap: '#6B4423', nutLine: '#4A2E16',
  shackle: '#7A6A58',
  fog: '120,90,170',
  paint: '255,226,120',
  bomb: '#E2483C',
  portal: ['#58C8F2', '#C58AF7'],
};

export function startApp(opts) {
const { api, worldHome, openRanking, local } = opts;
const $ = id => document.getElementById(id);
// ---------- 소리 (공용 shared/sound.js: 켜기/끄기는 HAPPY WORLD 전체가 같이 쓴다. 못 불러오면 소리 없이) ----------
let snd = null;
function sfx(name, o) { try { snd?.play(name, o); } catch { /* 소리는 실패해도 게임은 계속 */ } }
/** 배경음: 지도·보통 판은 main, 보스 판은 boss, 끝나면 win/lose (같은 곡이면 그대로) */
let bgmScene = 'main';
function bgm(scene) { bgmScene = scene; try { snd?.playBgm('pang', scene); } catch { /* 배경음은 없어도 게임은 계속 */ } }
/** ⚙️ 소리 설정 창 (배경음·효과음 따로, 시아레이스와 같은 공용 창) */
function openSound() { try { snd?.openSoundSettings(); } catch { /* 소리 설정이 없어도 게임은 계속 */ } }
opts.loadSound?.().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
const PI2 = Math.PI * 2;
const STAR = '<svg class="star" viewBox="0 0 24 24"><path d="M12 2.5l2.8 6.2 6.7.6-5.1 4.5 1.5 6.6L12 17l-5.9 3.4 1.5-6.6-5.1-4.5 6.7-.6z"/></svg>';
const STAR_OFF = STAR.replace('class="star"', 'class="star off"');
const CH_DESC = ['정령들과 처음 만나는 숲', '얼음 위 정령을 터뜨려 얼음을 깨요', '상자는 옆에서 터뜨려 부숴요', '구멍 뚫린 구름 위의 판', '두 겹 얼음이 기다려요', '덩굴에 감긴 정령을 풀어 주세요', '쇠 띠 상자는 두 번 때려야 해요', '얼음과 상자가 함께 나와요', '장애물이 마구 섞여요', '모든 장애물이 모인 9×9 성',
  // 시즌2
  '열매를 맨 아래까지 내려 보내요', '같은 색 정령으로 자물쇠를 풀어요', '번지는 어둠 안개를 걷어요', '빛 바닥을 판 가득 칠해요', '시한 정령을 0이 되기 전에!', '정령 문으로 떨어지면 짝 문에서 나와요', '새 장애물이 둘씩 셋씩', '꿈속 바다에 장애물이 가득', '구름 위 섬의 마지막 시험', '모든 새 장애물이 모인 9×9 꿈'];
/** 판 수 · 장 수 · 시즌 (1~100 시즌1, 101~200 시즌2 — 서버 144_pang_season2.sql 의 _pang_last 와 같다) */
const LAST = LEVELS.length, CHAPTERS = Math.ceil(LAST / 10), S1_LAST = 100, S1_CHAPTERS = 10;
/** SpriteCook 지도 그림이 있는 장 수 (public/art/maps/chNN.webp). 없는 장은 색 띠로 그린다 */
const MAP_ART = 20;
/** 그림이 없는 장의 지도 카드 색 (위 → 아래). 지금은 20장 모두 그림이 있다 — 시즌3 장을 더할 때 그림 전까지 쓴다 */
const CH_TINT = [['#DDF2C8', '#FFF1D2'], ['#FFE0B8', '#F6C9A0'], ['#C9C3E0', '#9FB3A8'], ['#FFF4C8', '#FFE3A0'], ['#D8C8F0', '#F6C6A8'], ['#B8C6F2', '#7F8FD0'], ['#BFD2F2', '#9AA2D8'], ['#CFE2FF', '#FFD9EA'], ['#BFE3FF', '#F2FAFF'], ['#D9C8FF', '#FFC8E2']];
const COMBO = ['', '', '좋아요', '멋져요', '대단해요'];

// ---------- 기록 ----------
// save = 서버의 내 기록 (pang_state). 결과를 보낸 뒤 서버 답으로 다시 맞춘다
const save = { stars: {}, best: {} };
let siaCoins = 0;
// 목숨 (113_pang_lives.sql): 판을 시작할 때마다 1개, 처음 깬 판이면 1개 돌려받음, 20분마다 1개 참. 관리자는 줄지 않는다
const LIVES_MAX = 5, REGEN_SEC = 1200;
let lives = LIVES_MAX, lifeAt = 0, admin = false;   // lifeAt = 다음 목숨이 차는 때 (Date.now 기준 ms, 0 = 다 참. 아이폰은 잠든 동안 performance.now 가 멈춘다)
function takeLives(n, next) {
  if (Number.isFinite(n)) lives = n;
  lifeAt = next > 0 && lives < LIVES_MAX ? Date.now() + next * 1000 : 0;
  livesPill();
}
/** 화면에서만 시간이 지나 찬 목숨을 셈 (서버가 같은 규칙으로 다시 센다) */
function tickLives() {
  while (lifeAt && Date.now() >= lifeAt) {
    lives = Math.min(LIVES_MAX, lives + 1);
    lifeAt = lives >= LIVES_MAX ? 0 : lifeAt + REGEN_SEC * 1000;
  }
}
function mmss(ms) { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
function livesText() {
  if (admin) return '❤️ 관리자 · 목숨이 줄지 않아요';
  tickLives();
  return '❤️ ' + lives + ' / ' + LIVES_MAX + (lifeAt ? ' · ' + mmss(lifeAt - Date.now()) : '');
}
function livesPill() { const el = $('livesPill'); if (el) el.textContent = livesText(); }
setInterval(() => { livesPill(); const w = $('pop').querySelector('.lifeline'); if (w) w.textContent = startLifeLine(); }, 1000);
function takeState(st) {
  save.stars = { ...(st.stars || {}) }; save.best = { ...(st.best || {}) };
  if (Number.isFinite(st.siaCoins)) siaCoins = st.siaCoins;
  admin = st.admin === true;
  takeLives(st.lives, st.nextLife);
}
takeState(opts.state);

// ---------- 🎯 오늘의 미션 (서버 pang_finish_verified → _mission_add('pang'). 지도 위 카드 · 판 중 알림 · 결과 창) ----------
const misText = m => rowText(MISSIONS, m);
const mis = createMissionStore({
  fetch: () => api.missions(),
  empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => { if (!G) renderHomeMissions($('homeMissions'), mis.today(), misText); },
});
mis.set(opts.missions);
/** 이 판에서 센 강화 정령 · 구슬 · 장애물 · 콤보 (서버 verify.ts 가 다시 돌리며 세는 것과 같은 셈) */
let play = emptyPlay();
let watch = createMissionWatch(MISSIONS, null, () => {});
/** 결과 창에 미션 카드 (서버 답 · 기다리는 동안은 없음) */
function resultMissions(v) {
  const pop = $('pop');
  pop.querySelector('.sia-missions')?.remove();
  if (!v) return;
  const row = pop.querySelector('.row');
  if (!row) return;
  row.insertAdjacentHTML('beforebegin', missionsHtml(v, misText, { compact: true }));
  if (v.gained) sfx('coin', { delay: 300 });
}
/** 서버의 목숨·해피코인으로 다시 맞춘다 (화면에 돌아왔을 때, 목숨 0개로 시작하려 할 때) */
async function syncLives() {
  try { const st = await api.state(); if (Number.isFinite(st.siaCoins)) siaCoins = st.siaCoins; admin = st.admin === true; takeLives(st.lives, st.nextLife); } catch { /* 못 받으면 화면 값 그대로 */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !G) void syncLives(); });
const ALL = admin || (local && /[?&]all=1\b/.test(location.search));
function unlockedUpTo() { if (ALL) return LAST; let n = 1; while (n <= LAST && save.stars[n]) n++; return Math.min(LAST, n); }
/** 실제 진행의 다음 판 (관리자도 깜빡임은 여기에) */
function nextStage() { let n = 1; while (n <= LAST && save.stars[n]) n++; return n; }
/** 지도에 보이는 챕터 수: 앞 챕터 10판을 모두 깨야 다음 챕터가 보인다 (관리자는 모두) */
function shownChapters() {
  if (ALL) return CHAPTERS;
  let ch = 1;
  while (ch < CHAPTERS && LEVELS.filter(l => l.chapter === ch - 1).every(l => save.stars[l.id])) ch++;
  return ch;
}

// ---------- map ----------
/** 챕터 배경 그림의 전체 주소. CSS 변수 안의 상대 주소는 배포 때 CSS 파일(assets/) 기준으로 풀려 404 가 나므로 페이지 주소로 미리 푼다 */
function mapBg(ch) { if (ch >= MAP_ART) return null; return new URL('art/maps/ch' + String(ch + 1).padStart(2, '0') + '.webp', location.href).href; }
function renderMap() {
  const open = unlockedUpTo();
  let total = 0; for (const k in save.stars) total += save.stars[k];
  $('totalStars').innerHTML = STAR + ' ' + total + ' / ' + LAST * 3;
  $('coinPill').textContent = '🪙 ' + siaCoins.toLocaleString();
  livesPill();
  renderHomeMissions($('homeMissions'), mis.today(), misText);
  let html = '';
  const shown = shownChapters();
  // 새 챕터가 맨 위 (10 - 9 - 8 …): 다음 지도를 하려고 아래로 내려가지 않아도 되게. 아직 안 보이는 챕터 카드도 맨 위에
  // 시즌2(11장~)는 한 지도에 이어서 — 100판을 모두 깨면 11장이 열리고, 시즌이 바뀌는 곳에 띠를 하나 둔다
  const band = n => '<div class="seasonband"><span>시즌' + n + '</span></div>';
  if (shown < CHAPTERS) {
    html += shown === S1_CHAPTERS
      ? '<div class="panel chapter hiddench"><h2>시즌2 · 11. ???</h2><p>' + S1_LAST + '판을 모두 깨면 시즌2 가 열려요</p></div>'
      : '<div class="panel chapter hiddench"><h2>' + (shown + 1) + '. ???</h2><p>' + shown + '장의 10판을 모두 깨면 다음 지도가 보여요</p></div>';
  }
  if (shown > S1_CHAPTERS) html += band(2);
  for (let ch = shown - 1; ch >= 0; ch--) {
    if (shown > S1_CHAPTERS && ch === S1_CHAPTERS - 1) html += band(1);
    const list = LEVELS.filter(l => l.chapter === ch);
    const got = list.reduce((s, l) => s + (save.stars[l.id] || 0), 0);
    const bg = mapBg(ch), tint = CH_TINT[(ch - MAP_ART) % CH_TINT.length];
    const style = bg ? '--bg:url(' + bg + ')' : '--bg:linear-gradient(160deg,' + tint[0] + ',' + tint[1] + ')';
    html += '<div class="panel chapter" style="' + style + '"><h2>' + (ch + 1) + '. ' + list[0].name + '<small>' + STAR + ' ' + got + '/30</small></h2><p>' + CH_DESC[ch] + '</p><div class="stages">';
    for (const l of list) {
      const st = save.stars[l.id] || 0, lock = l.id > open, next = l.id === nextStage() && !st;
      const cls = ['stage', l.boss ? 'boss' : '', st ? 'done' : '', lock ? 'lock' : '', next ? 'next' : ''].join(' ');
      const stars = lock ? '' : [1, 2, 3].map(n => n <= st ? STAR : STAR_OFF).join('');
      html += '<button class="' + cls + '" data-id="' + l.id + '" aria-label="스테이지 ' + l.id + (lock ? ' 잠김' : '') + '"' + (lock ? ' aria-disabled="true"' : '') + '><b>' + (lock ? '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="5" y="10" width="14" height="10" rx="2" fill="#B8A584"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#B8A584" stroke-width="2.5"/></svg>' : l.id) + '</b><i>' + stars + '</i></button>';
    }
    html += '</div></div>';
  }
  $('chapters').innerHTML = html;
}
/** 다음 판 버튼이 화면 아래로 밀려 있으면 보이게 (작은 휴대폰: 미션 카드 · 잠긴 챕터 카드에 가려 처음 온 사람이 1판을 못 찾는다) */
function revealNext() {
  const b = $('chapters').querySelector('.stage.next');
  if (!b || $('map').classList.contains('hidden')) return;
  if (b.getBoundingClientRect().bottom > window.innerHeight - 8) b.scrollIntoView({ block: 'center' });
}
$('chapters').addEventListener('click', e => { if (starting) return; /* 시작 답을 기다리는 동안 다른 스테이지를 열지 않게 */ const b = e.target.closest('.stage'); if (!b) return; if (b.classList.contains('lock')) { /* 잠긴 판: 왜 안 열리는지 한 줄 */ sfx('pangNope'); toast('앞 스테이지를 깨면 열려요'); return; } sfx('click'); showStart(+b.dataset.id); });
$('worldLink').href = worldHome();
$('soundBtn').onclick = openSound;
$('themeBtn').onclick = e => { const tb = e.currentTarget; sfx('click'); tb.classList.add('wait'); void openThemes({ api, popup, closePop, toast, sfx, onCoins: n => { if (Number.isFinite(n)) siaCoins = n; if (!G) renderMap(); }, busyElsewhere: () => !!G || !$('overlay').classList.contains('hidden') }).finally(() => tb.classList.remove('wait')); };
$('rankBtn').onclick = async e => { const b = e.currentTarget; sfx('click'); b.classList.add('wait'); const ok = await openRanking(); b.classList.remove('wait'); if (!ok) toast('랭킹을 불러오지 못했어요'); };
function toast(msg, ms) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms || 2000);
}

// ---------- small drawings shared by board and icons ----------
function rr(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function drawIce(x, S, n) {
  // 그림 (없으면 아래 코드 그림): 두 겹은 두꺼운 얼음, 한 겹은 금 간 얇은 얼음
  x.save(); x.globalAlpha *= n > 1 ? 0.95 : 0.8; const art = sprite(x, n > 1 ? 'ice2' : 'ice1', S * 0.94); x.restore();
  if (art) return;
  const p = S * 0.06;
  rr(x, -S / 2 + p, -S / 2 + p, S - 2 * p, S - 2 * p, S * 0.16);
  x.fillStyle = n > 1 ? 'rgba(170,225,255,0.55)' : 'rgba(170,225,255,0.3)'; x.fill();
  x.strokeStyle = 'rgba(230,248,255,' + (n > 1 ? 0.95 : 0.7) + ')'; x.lineWidth = n > 1 ? 2.5 : 1.6; x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = 1.5; x.beginPath();
  x.moveTo(-S * 0.32, -S * 0.12); x.lineTo(-S * 0.14, -S * 0.3);
  if (n > 1) { x.moveTo(S * 0.12, S * 0.32); x.lineTo(S * 0.32, S * 0.12); x.moveTo(-S * 0.3, S * 0.05); x.lineTo(-S * 0.05, -S * 0.2); }
  x.stroke();
}
function drawBox(x, S, n) {
  if (sprite(x, n > 1 ? 'box2' : 'box1', S * 0.92)) return;
  const p = S * 0.08, w = S - 2 * p;
  rr(x, -w / 2, -w / 2, w, w, S * 0.1); x.fillStyle = BLOCK.wood; x.fill();
  x.strokeStyle = BLOCK.woodLine; x.lineWidth = Math.max(2, S * 0.05); x.stroke();
  x.strokeStyle = 'rgba(90,58,30,0.55)'; x.lineWidth = Math.max(1.5, S * 0.03); x.beginPath();
  x.moveTo(-w / 2 + 3, -w / 6); x.lineTo(w / 2 - 3, -w / 6); x.moveTo(-w / 2 + 3, w / 6); x.lineTo(w / 2 - 3, w / 6);
  x.moveTo(-w / 2 + 4, -w / 2 + 4); x.lineTo(w / 2 - 4, w / 2 - 4); x.stroke();
  x.fillStyle = 'rgba(255,230,190,0.35)'; x.fillRect(-w / 2 + 4, -w / 2 + 4, w - 8, 3);
  if (n > 1) {
    x.fillStyle = BLOCK.metal; x.strokeStyle = BLOCK.metalLine; x.lineWidth = 1.5;
    for (const yy of [-w * 0.3, w * 0.22]) { x.fillRect(-w / 2, yy, w, S * 0.1); x.strokeRect(-w / 2, yy, w, S * 0.1); }
    x.fillStyle = BLOCK.rivet; for (const yy of [-w * 0.3, w * 0.22]) for (const xx of [-w * 0.32, w * 0.32]) { x.beginPath(); x.arc(xx, yy + S * 0.05, S * 0.025, 0, PI2); x.fill(); }
  }
}
function drawVine(x, S) {
  const art = vineSprite();
  if (art) { x.drawImage(art, -S * 0.5, -S * 0.5, S, S); return; }
  x.strokeStyle = BLOCK.vine; x.lineWidth = Math.max(2.5, S * 0.07); x.lineCap = 'round';
  x.beginPath(); x.moveTo(-S * 0.45, -S * 0.25); x.bezierCurveTo(-S * 0.1, -S * 0.5, S * 0.1, S * 0.5, S * 0.45, S * 0.25); x.stroke();
  x.beginPath(); x.moveTo(-S * 0.45, S * 0.3); x.bezierCurveTo(-S * 0.1, S * 0.05, S * 0.15, -S * 0.45, S * 0.42, -S * 0.32); x.stroke();
  x.strokeStyle = BLOCK.vineLight; x.lineWidth = Math.max(1, S * 0.025);
  x.beginPath(); x.moveTo(-S * 0.45, -S * 0.25); x.bezierCurveTo(-S * 0.1, -S * 0.5, S * 0.1, S * 0.5, S * 0.45, S * 0.25); x.stroke();
  x.fillStyle = BLOCK.vineLight;
  for (const [a, b, r] of [[-0.25, -0.33, 0.6], [0.28, 0.32, -0.5], [0.05, -0.1, 1.2], [-0.3, 0.2, -1]]) { x.save(); x.translate(a * S, b * S); x.rotate(r); x.beginPath(); x.ellipse(0, 0, S * 0.09, S * 0.045, 0, 0, PI2); x.fill(); x.restore(); }
}
/** 열매 (도토리): 맞출 수 없고, 길의 맨 아래에 닿으면 모인다 */
function drawNut(x, S, T) {
  const s = S / 50, b = Math.sin(T * 3) * 0.6;
  x.save(); x.rotate(b * 0.06);
  if (sprite(x, 'nut', S * 0.86)) { x.restore(); return; }
  x.fillStyle = BLOCK.nut; x.strokeStyle = BLOCK.nutLine; x.lineWidth = 2 * s;
  x.beginPath(); x.ellipse(0, 4 * s, 13 * s, 15 * s, 0, 0, PI2); x.fill(); x.stroke();
  x.fillStyle = 'rgba(255,230,190,0.45)'; x.beginPath(); x.ellipse(-4 * s, 3 * s, 3.5 * s, 7 * s, -0.3, 0, PI2); x.fill();
  x.fillStyle = BLOCK.nutCap; x.beginPath(); x.ellipse(0, -8 * s, 15 * s, 8 * s, 0, Math.PI, 0); x.lineTo(15 * s, -6 * s); x.quadraticCurveTo(0, -2 * s, -15 * s, -6 * s); x.closePath(); x.fill(); x.stroke();
  x.strokeStyle = 'rgba(255,220,170,0.35)'; x.lineWidth = 1.2 * s; x.beginPath(); for (let i = -2; i <= 2; i++) { x.moveTo(i * 5 * s - 3 * s, -12 * s); x.lineTo(i * 5 * s + 3 * s, -5 * s); } x.stroke();
  x.strokeStyle = BLOCK.nutLine; x.lineWidth = 3 * s; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, -15 * s); x.lineTo(2 * s, -20 * s); x.stroke();
  x.restore();
}
/** 색 자물쇠: 칸을 막는다. 그 색 정령을 옆에서 터뜨리거나 강화 효과에 맞으면 풀린다 */
function drawLock(x, S, k, T) {
  const p = S * 0.08, w = S - 2 * p, col = SPR.PC[k] || '220,220,220';
  const art = lockSprite(col);
  if (art) {
    x.drawImage(art, -S * 0.47, -S * 0.47, S * 0.94, S * 0.94);
    x.save(); x.translate(0, S * 0.17); x.scale(S / 50 * 0.36, S / 50 * 0.36); SPR.draw(x, k, T, null); x.restore();
    return;
  }
  x.strokeStyle = BLOCK.shackle; x.lineWidth = Math.max(3, S * 0.09); x.lineCap = 'round';
  x.beginPath(); x.arc(0, -w * 0.18, w * 0.24, Math.PI, 0); x.stroke();
  rr(x, -w / 2, -w * 0.2, w, w * 0.7, S * 0.12);
  x.fillStyle = 'rgb(' + col + ')'; x.fill();
  x.strokeStyle = INK; x.lineWidth = Math.max(2, S * 0.045); x.stroke();
  x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(-w / 2 + 4, -w * 0.2 + 3, w - 8, 3);
  x.save(); x.translate(0, w * 0.15); x.scale(S / 50 * 0.42, S / 50 * 0.42); SPR.draw(x, k, T, null); x.restore();
}
const fogGrad = new WeakMap();   // 캔버스 → Map(칸 크기 → 그라디언트): 매 프레임 다시 만들지 않는다 (칸 가운데로 옮긴 뒤 그리므로 좌표가 같다)
/** 어둠 안개: 정령 위에 덮인다 */
function drawFog(x, S, T, r, c) {
  // 그림: 정령이 비쳐 보이게 옅게, 천천히 일렁인다
  x.save(); x.globalAlpha *= 0.74; x.translate(Math.sin(T * 1.1 + r + c * 0.7) * S * 0.03, Math.cos(T * 0.9 + c) * S * 0.02);
  const art = sprite(x, 'fog', S * (1.02 + 0.03 * Math.sin(T * 1.6 + r * 0.9 + c))); x.restore();
  if (art) return;
  let m = fogGrad.get(x);
  if (!m) { m = new Map(); fogGrad.set(x, m); }
  let g = m.get(S);
  if (!g) {
    g = x.createRadialGradient(0, 0, S * 0.1, 0, 0, S * 0.62);
    g.addColorStop(0, 'rgba(' + BLOCK.fog + ',0.62)'); g.addColorStop(1, 'rgba(' + BLOCK.fog + ',0.18)');
    if (m.size > 8) m.clear();
    m.set(S, g);
  }
  rr(x, -S / 2 + 1, -S / 2 + 1, S - 2, S - 2, S * 0.2); x.fillStyle = g; x.fill();
  x.strokeStyle = 'rgba(225,205,255,0.55)'; x.lineWidth = Math.max(1.2, S * 0.03); x.lineCap = 'round';
  for (let i = 0; i < 2; i++) { const a = T * 1.2 + i * 3 + r + c * 0.7; x.beginPath(); x.arc(Math.cos(a) * S * 0.12, Math.sin(a) * S * 0.1, S * (0.2 + i * 0.1), a, a + 2.2); x.stroke(); }
}
/** 칠해진 빛 바닥 (판 칸 위, 정령 아래) */
function drawPaint(x, S, T, r, c) {
  // 정령에 가려 칸 가장자리만 보이므로 진하게: 금빛 바닥 + 밝은 테두리
  const a = 0.55 + 0.1 * Math.sin(T * 2 + r * 0.7 + c * 0.5);
  x.save(); x.globalAlpha *= a + 0.3; const art = sprite(x, 'paint', S - 3); x.restore();
  if (art) return;
  rr(x, -S / 2 + 1.5, -S / 2 + 1.5, S - 3, S - 3, S * 0.16);
  x.fillStyle = 'rgba(' + BLOCK.paint + ',' + a + ')'; x.fill();
  x.strokeStyle = 'rgba(255,252,225,0.95)'; x.lineWidth = Math.max(2, S * 0.05); x.stroke();
}
/** 시한 정령 숫자 (오른쪽 위). 3 이하면 두근거린다 */
function drawBombBadge(x, S, n, T) {
  const low = n <= 3, z = S * (0.19 + (low ? 0.03 * Math.abs(Math.sin(T * 6)) : 0));
  x.save(); x.translate(S * 0.3, -S * 0.3);
  x.fillStyle = low ? BLOCK.bomb : '#3A3A4A'; x.strokeStyle = WHITE; x.lineWidth = Math.max(1.5, S * 0.04);
  x.beginPath(); x.arc(0, 0, z, 0, PI2); x.fill(); x.stroke();
  x.fillStyle = WHITE; x.font = Math.round(z * 1.25) + "px Jua, 'Apple SD Gothic Neo', sans-serif"; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(n), 0, z * 0.08);
  x.restore();
}
/** 정령 문: a 줄 맨 아래 (들어가는 문) · b 줄 맨 위 (나오는 문) */
function drawPortalMark(x, S, T, col, down) {
  x.save();
  x.save(); x.globalAlpha = 0.85 + 0.15 * Math.sin(T * 4);
  const art = sprite(x, col === BLOCK.portal[0] ? 'portalA' : 'portalB', S * 0.92); x.restore();
  if (art) {
    // 드나드는 방향 화살표만 코드로 얹는다
    const ay = (down ? 1 : -1) * S * 0.03 + Math.sin(T * 5) * S * 0.03;
    x.fillStyle = WHITE; x.globalAlpha = 0.9;
    x.beginPath(); x.moveTo(-S * 0.08, ay - S * 0.045); x.lineTo(S * 0.08, ay - S * 0.045); x.lineTo(0, ay + S * 0.06); x.closePath(); x.fill();
    x.restore(); return;
  }
  x.strokeStyle = col; x.lineWidth = Math.max(2.5, S * 0.07); x.lineCap = 'round';
  x.globalAlpha = 0.85;
  x.beginPath(); x.ellipse(0, 0, S * 0.38, S * 0.11, 0, 0, PI2); x.stroke();
  x.globalAlpha = 0.5 + 0.3 * Math.sin(T * 4);
  x.fillStyle = col; x.beginPath(); x.ellipse(0, 0, S * 0.3, S * 0.07, 0, 0, PI2); x.fill();
  x.globalAlpha = 1; x.fillStyle = col;
  const y = (down ? 1 : -1) * S * 0.04 + Math.sin(T * 5) * S * 0.03;
  x.beginPath(); x.moveTo(-S * 0.09, y - S * 0.05); x.lineTo(S * 0.09, y - S * 0.05); x.lineTo(0, y + S * 0.07); x.closePath(); x.fill();
  x.restore();
}
function drawGoalIcon(x, g, T) {
  const W = 34;
  x.clearRect(0, 0, W, W);
  x.save(); x.translate(W / 2, W / 2);
  if (g.t === 'collect') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); x.scale(0.62, 0.62); SPR.draw(x, g.k, T, null); }
  else if (g.t === 'ice') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); drawIce(x, 30, 2); }
  else if (g.t === 'box') drawBox(x, 32, 1);
  else if (g.t === 'vine') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); drawVine(x, 30); }
  else if (g.t === 'nut') { x.scale(0.62, 0.62); drawNut(x, 50, T); }
  else if (g.t === 'lock') drawLock(x, 34, 'fire', T);
  else if (g.t === 'fog') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); drawFog(x, 32, T, 0, 0); }
  else if (g.t === 'paint') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); drawPaint(x, 32, T, 0, 0); x.fillStyle = 'rgba(255,255,255,0.9)'; x.beginPath(); x.arc(0, 0, 4, 0, PI2); x.fill(); }
  else if (g.t === 'bomb') { x.fillStyle = theme().board; rr(x, -16, -16, 32, 32, 9); x.fill(); x.save(); x.scale(0.55, 0.55); SPR.draw(x, 'bolt', T, null); x.restore(); drawBombBadge(x, 34, 3, T); }
  else { x.scale(1.3, 1.3); x.fillStyle = GOLD; x.strokeStyle = INK; x.lineWidth = 1.6; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 4.5 : 11; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); x.stroke(); }
  x.restore();
}
function goalText(g) {
  if (g.t === 'collect') return E.NAME[g.k] + ' 정령 ' + g.n + '개 모으기';
  if (g.t === 'ice') return '얼음 모두 깨기 (' + g.n + '겹)';
  if (g.t === 'box') return '상자 모두 부수기 (' + g.n + '번)';
  if (g.t === 'vine') return '덩굴 모두 끊기 (' + g.n + '개)';
  if (g.t === 'nut') return '열매 ' + g.n + '개 내리기';
  if (g.t === 'lock') return '자물쇠 모두 풀기 (' + g.n + '개)';
  if (g.t === 'fog') return '어둠 안개 모두 걷기';
  if (g.t === 'paint') return '빛 바닥 모두 칠하기 (' + g.n + '칸)';
  if (g.t === 'bomb') return '시한 정령 ' + g.n + '개 터뜨리기';
  return g.n.toLocaleString() + '점 넘기기';
}
const iconCanvases = [];
function iconCanvas(g) {
  const c = document.createElement('canvas'); const d = window.devicePixelRatio || 1;
  c.width = 34 * d; c.height = 34 * d; const x = c.getContext('2d'); x.scale(d, d);
  iconCanvases.push({ x, g }); return c;
}

// ---------- popups ----------
// 연출 (화면만): 숫자 톡 · 점수 굴림 · 색종이. 움직임 줄이기 설정이면 하지 않는다
const REDUCED = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function bump(el) { if (REDUCED || !el.animate) return; el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' }); }
function countUp(el, to, render, ms = 800) {
  if (REDUCED || !(to > 0)) return;
  const t0 = performance.now();
  const step = now => {
    if (!el.isConnected) return;
    const p = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = render(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step); else bump(el);
  };
  el.textContent = render(0);
  requestAnimationFrame(step);
}
const CONFETTI = ['var(--primary)', 'var(--pink)', 'var(--sky-top)', 'var(--win)', 'var(--white)'];
function confetti(n) {
  if (REDUCED || !document.body.animate) return;
  for (const old of document.querySelectorAll('.confetti')) old.remove();
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const W = innerWidth, H = innerHeight;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.background = CONFETTI[i % CONFETTI.length];
    if (i % 3 === 0) p.style.borderRadius = '50%';
    box.appendChild(p);
    const x0 = W / 2 + (Math.random() - 0.5) * 80, y0 = H * 0.38;
    const dx = (Math.random() - 0.5) * Math.min(W, 480) * 0.95, up = 90 + Math.random() * 170, rot = (Math.random() - 0.5) * 900;
    p.animate([
      { transform: `translate(${x0}px,${y0}px) rotate(0deg) scale(.4)`, opacity: 1 },
      { transform: `translate(${x0 + dx * 0.7}px,${y0 - up}px) rotate(${rot * 0.5}deg) scale(1)`, opacity: 1, offset: 0.35, easing: 'ease-in' },
      { transform: `translate(${x0 + dx}px,${y0 + H * 0.5}px) rotate(${rot}deg) scale(.9)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 700, delay: Math.random() * 180, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both' });
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2700);
}
function popup(html, bind) { $('pop').innerHTML = html; $('overlay').classList.remove('hidden'); bind && bind($('pop')); for (const btn of $('pop').querySelectorAll('.btn')) btn.addEventListener('click', () => sfx('click'), true); const b = $('pop').querySelector('.btn.primary'); if (b) b.focus({ preventScroll: true }); }
function closePop() { $('overlay').classList.add('hidden'); iconCanvases.length = 0; if (G && phase !== 'end') buildGoals(); /* 끝난 판은 그대로: 다시 만들면 다음 창 뒤에서 목표 칸이 비어 보인다 */ }
function goalList(goals, live) {
  const wrap = document.createElement('div'); wrap.className = 'goalist';
  for (const g of goals) {
    const row = document.createElement('div');
    row.appendChild(iconCanvas(g));
    const s = document.createElement('span'); s.textContent = goalText(g);
    if (live) { s.className = g.left <= 0 ? 'ok' : 'no'; if (g.left > 0) s.textContent += ' · ' + g.left.toLocaleString() + ' 남음'; }
    row.appendChild(s); wrap.appendChild(row);
  }
  return wrap;
}
function startLifeLine() {
  if (admin) return '관리자 — 목숨이 줄지 않아요';
  tickLives();
  if (lives < 1) return '목숨이 없어요 · ' + mmss(lifeAt - Date.now()) + ' 뒤 1개 차요';
  return '목숨 1개를 써요 (남은 목숨 ' + lives + '개)';
}
/** 목숨이 없으면 알려 주고 false */
let finishing = null;   // 보내는 중인 결과 (다음 판은 이 답을 받은 뒤 목숨을 센다)
let pendingSend = null; // 통신이 끊겨 못 보낸 결과 (결과 창을 떠나도 다음 판 전에 다시 보낸다)
/** 보내는 중 · 못 보낸 결과를 먼저 보낸다. 다시 보내기도 실패하면 알려 주고 false (새 판이 그 결과를 덮지 않게) */
async function flushPending() {
  if (finishing) await finishing;
  if (pendingSend) {
    const s = pendingSend; pendingSend = null; s(); if (finishing) await finishing;
    // 다시 보내기도 실패: 새 판을 시작하면 그 결과가 덮여 사라진다 → 먼저 보내게 한다
    if (pendingSend) {
      popup('<h3>기록을 아직 못 보냈어요</h3><div class="chap">지난 판 기록을 먼저 보내야 새 판을 시작할 수 있어요.<br>인터넷 연결을 확인하고 다시 시도해 주세요</div><div class="row"><button class="btn primary" data-a="ok">확인</button></div>', p => { p.querySelector('[data-a=ok]').onclick = () => { closePop(); if (G && G.state === 'play' && phase !== 'end') return; /* 멈춤 창의 다시 하기: 하던 판은 그대로 이어서 */ if (G) toMap(); else renderMap(); }; });
      return false;
    }
  }
  return true;
}
async function needLife() {
  if (!(await flushPending())) return false;
  tickLives();
  if (admin || lives >= 1) return true;
  await syncLives();   // 화면 시계가 틀렸을 수 있다 (서버가 정한다)
  tickLives();
  if (admin || lives >= 1) return true;
  popup('<h3>목숨이 없어요</h3><div class="chap">목숨은 20분마다 1개씩 차요</div><div class="info lifeline">' + startLifeLine() + '</div><div class="row"><button class="btn primary" data-a="ok">확인</button></div>', p => { p.querySelector('[data-a=ok]').onclick = () => { closePop(); if (G && G.state === 'play' && phase !== 'end') return; /* 멈춤 창의 다시 하기: 하던 판은 그대로 이어서 */ if (G) toMap(); else renderMap(); }; });
  return false;
}
function showStart(id) {
  const L = LEVELS[id - 1];
  iconCanvases.length = 0;
  const goals = E.createGame(L, 1).goals;
  const best = save.best[id], st = save.stars[id] || 0;
  popup('<h3>스테이지 ' + id + '</h3><div class="chap">' + (L.chapter + 1) + '장 ' + L.name + (L.boss ? ' · 보스' : '') + '</div><div class="gl"></div><div class="info">이동 ' + L.moves + '번 · 정령 ' + L.kinds.length + '종</div>' + (L.intro ? '<div class="intro"></div>' : '') + (best ? '<div class="info">최고 ' + best.toLocaleString() + '점 ' + [1, 2, 3].map(n => n <= st ? STAR : STAR_OFF).join('') + '</div>' : '') + '<div class="info coin lifeline">' + startLifeLine() + '</div>' + (!st && !admin ? '<div class="info coin">처음 깨면 목숨 +1</div>' : '') + '<div class="row"><button class="btn" data-a="close">닫기</button><button class="btn primary" data-a="go">시작</button></div>', p => {
    p.querySelector('.gl').replaceWith(goalList(goals, false));
    if (L.intro) p.querySelector('.intro').textContent = L.intro;
    p.querySelector('[data-a=close]').onclick = () => { closePop(); if (G && phase === 'end') toMap(); }; // 결과 창 → 다음 스테이지 → 닫기: 끝난 판 화면에 갇히지 않게
    // 시작: 목숨 확인(서버) → 판 열기(서버)를 기다리는 동안 단추에 도는 고리 (.wait), 두 번 눌러도 한 번만
    p.querySelector('[data-a=go]').onclick = async e => { const b = e.currentTarget; if (b.classList.contains('wait')) return; b.classList.add('wait'); const ok = await needLife(); b.classList.remove('wait'); if (!ok) return; closePop(); startStage(id); };
  });
}
function showPause() {
  // 목표를 이룬 뒤(보너스 타임·결과 창 기다림)엔 멈추지 않는다: 이 때 지도로 가면 이긴 판이 서버에 가지 않는다
  if (!G || phase === 'end' || G.state !== 'play' || starting) return;
  const lg = !!leagueRun || !!duelRun;   // 리그 · 도전장 판: 다시 하기 없음 (도전 한 번), 나가면 기록 없이 끝 (도전장은 0점)
  popup('<h3>멈춤</h3><div class="chap">' + (duelRun ? '⚔️ 도전장 · ' : lg ? '🏆 퍼즐 주간리그 · ' : '') + '스테이지 ' + L.id + '</div>' + (duelRun ? '<div class="info">지도로 나가면 이 도전장은 0점으로 끝나요</div>' : lg ? '<div class="info">지도로 나가면 이번 주 도전이 기록 없이 끝나요</div>' : '') + '<div class="row"><button class="btn" data-a="map">지도로</button>' + (lg ? '' : '<button class="btn" data-a="retry">다시 하기' + (admin ? '' : ' ❤️-1') + '</button>') + '</div><div class="row"><button class="btn" data-a="snd">' + '⚙️ 소리 설정' + '</button><button class="btn primary" data-a="go">계속하기</button></div>', p => {
    p.querySelector('[data-a=go]').onclick = closePop;
    p.querySelector('[data-a=snd]').onclick = openSound;
    // 멈춤 창이 열린 사이에 목표를 이뤘으면 창만 닫는다 (곧 결과 창이 뜨고 기록을 보낸다)
    const over = () => !G || G.state !== 'play' || phase === 'end';
    const re = p.querySelector('[data-a=retry]');
    if (re) re.onclick = async () => { if (over()) { if (phase !== 'end') closePop(); return; } if (!(await needLife())) return; closePop(); startStage(L.id); };
    p.querySelector('[data-a=map]').onclick = () => { if (over()) { if (phase !== 'end') closePop(); return; } closePop(); toMap(); };
  });
}
function showResult(win) {
  phase = 'end';
  const id = L.id, score = G.score, run = runId, log = moveLog; // 다시 보낼 때도 이 판의 기록 (다음 판이 moveLog 를 새로 만들어도)
  const du = !!duelRun;   // 도전장 판: 리그 판과 같은 길 (별 · 최고 · 목숨 · 해피코인 · 다시 하기 없음), 결과 줄만 도전장
  const lg = !!leagueRun || du;   // 퍼즐 주간리그 판: 별 · 최고 · 목숨 · 해피코인이 없고 다시 하기도 없다 (서버는 리그 기록만)
  const st = win && !lg ? (E.stars(G) || 1) : 0;
  const prevBest = save.best[id] || 0, prevStars = save.stars[id] || 0;
  if (win && !lg) { save.stars[id] = Math.max(save.stars[id] || 0, st); save.best[id] = Math.max(prevBest, score); }
  let html;
  if (lg) {
    html = '<h3>' + (win ? '클리어!' : '아쉬워요') + '</h3><div class="chap">' + (du ? '⚔️ 도전장' : '🏆 퍼즐 주간리그') + ' · 스테이지 ' + id + (win ? '' : ' · ' + (G.loseWhy === 'bomb' ? '시한 정령이 터졌어요' : '이동을 모두 썼어요')) + '</div>' + (win ? '' : '<div class="gl"></div>') + '<div class="score">' + score.toLocaleString() + '점</div><div class="info coin">기록 확인 중…</div><div class="row"><button class="btn primary" data-a="map">지도</button></div>';
  } else if (win) {
    // 시즌 마지막 판: 100판 = 시즌1 엔딩 (그대로) · 200판 = 시즌2 엔딩
    const last = id === LAST;   // 100판 뒤에도 101판이 있으니 '다음 스테이지'는 200판에서만 없앤다
    const title = id === S1_LAST ? '정령왕의 성을 지켰어요!' : id === LAST ? '정령왕의 꿈을 지켰어요!' : '클리어!';
    const sub = id === S1_LAST && !prevStars && LAST > S1_LAST ? '<div class="chap">🎉 시즌2 가 열렸어요! 지도 맨 위 11장에서 이어 가요</div>' : id === LAST ? '<div class="chap">시즌2 완료 — 새 장애물 여섯 가지를 모두 이겼어요</div>' : '';
    html = '<h3>' + title + '</h3>' + sub + (XMAS ? '<div class="chap">🎄 메리 크리스마스!</div>' : '') + '<div class="chap">스테이지 ' + id + '</div><div class="bigstars"><i class="rays"></i>' + [1, 2, 3].map(n => n <= st ? STAR : STAR_OFF).join('') + '</div><div class="score">' + score.toLocaleString() + '점</div><div class="info">' + (score > prevBest ? '최고 기록!' : '최고 ' + save.best[id].toLocaleString() + '점') + '</div><div class="info coin">기록 확인 중…</div>' +
      '<div class="row"><button class="btn" data-a="map">지도</button><button class="btn" data-a="retry">다시 하기</button></div>' + (last ? '' : '<div class="row"><button class="btn primary" data-a="next">다음 스테이지</button></div>');
  } else {
    html = '<h3>아쉬워요</h3><div class="chap">스테이지 ' + id + ' · ' + (G.loseWhy === 'bomb' ? '시한 정령이 터졌어요' : '이동을 모두 썼어요') + '</div><div class="gl"></div><div class="info coin">기록 확인 중…</div><div class="row"><button class="btn" data-a="map">지도</button><button class="btn primary" data-a="retry">다시 하기</button></div>';
  }
  bgm(win ? 'win' : 'lose');
  if (win) { sfx('win'); if (!lg && score > prevBest && prevBest) sfx('newRecord', { delay: 600 }); }
  else sfx('lose');
  iconCanvases.length = 0;
  popup(html, p => {
    const gl = p.querySelector('.gl'); if (gl) gl.replaceWith(goalList(G.goals, true));
    p.querySelector('[data-a=map]').onclick = () => { closePop(); toMap(); };
    const re = p.querySelector('[data-a=retry]'); if (re) re.onclick = async () => { if (!(await needLife())) return; closePop(); startStage(id); };
    const n = p.querySelector('[data-a=next]'); if (n) n.onclick = () => { closePop(); showStart(id + 1); };
  });
  // 클리어 연출: 점수가 굴러 올라가고 색종이가 터진다 (최고 기록이면 더 많이)
  if (win) {
    const sc = $('pop').querySelector('.score');
    if (sc) countUp(sc, score, n => n.toLocaleString() + '점');
    confetti(!lg && score > prevBest ? 44 : 24);
  }
  const line = $('pop').querySelector('.coin');
  // 결과 보내기: 통신이 끊기면 '다시 보내기' (서버가 같은 판을 두 번 받지 않는다). 서버가 거절하면 서버 기록으로 화면을 되돌린다
  let tries = 0;
  const send = () => {
    tries++;
    tickLives(); const livesBefore = lives;
    if (line && line.isConnected) line.textContent = '기록 확인 중…';
    pendingSend = null;
    finishing = api.finish(run, id, { log, won: win, score }).then(async r => {
      if (lg) {
        // 리그 판: 서버가 다시 돌린 점수가 리그 기록 (별 · 최고 · 목숨 · 해피코인은 그대로)
        if (Number.isFinite(r.siaCoins)) siaCoins = r.siaCoins;
        if (!admin) takeLives(r.lives, r.nextLife);
        const el = du ? (r.duel && duelMod ? duelMod.duelResultEl(r.duel) : null) : r.league && leagueMod ? leagueMod.puzzleLeagueResultEl('pang', r.league) : null;
        if (line && line.isConnected) { if (el) line.replaceWith(el); else line.textContent = '기록을 저장했어요'; }
        if (!du) void refreshLeague();
        return;
      }
      save.stars[id] = Math.max(save.stars[id] || 0, r.stars); save.best[id] = Math.max(save.best[id] || 0, r.best);
      // 서버가 다시 돌린 결과가 화면과 다르면 (서버 결과로 기록됐다) 먼저 올려 둔 별을 서버 기록으로 맞춘다
      if (!r.match) { try { takeState(await api.state()); } catch { /* 그대로 */ } if (!G) renderMap(); }
      if (Number.isFinite(r.siaCoins)) siaCoins = r.siaCoins;
      if (!admin) takeLives(r.lives, r.nextLife);
      if (r.gotCoin) sfx('coin');
      if (r.missions) {
        mis.set(r.missions);
        // 결과를 기다리는 사이 새 판을 열었으면 그 판의 알림 기준도 서버 진행으로
        if (runId !== run) watch.rebase(r.missions);
        if (line && line.isConnected) resultMissions(r.missions);
      }
      if (line && line.isConnected) line.textContent = (r.gotCoin ? '🪙 해피코인 +1' : '기록을 저장했어요') + (r.lifeBack && !admin && Number(r.lives) > livesBefore ? ' · ❤️ 목숨 +1' : '');
    }).catch(async err => {
      const why = err && err.message;
      const rejected = isRejected(err);
      if (rejected) {   // 서버에 기록이 없다: 먼저 올려 둔 별을 서버 기록으로 되돌린다
        try { takeState(await api.state()); } catch { /* 그대로 */ }
        if (!G) renderMap();
      }
      if (!rejected) pendingSend = send;   // 통신 오류: 결과 창을 떠나도 다음 판 전에 다시 보낸다
      if (lg && !du && rejected) void refreshLeague();
      if (!line || !line.isConnected) return;
      if (lg && rejected) {   // 다시 보내기에서 온 'bad run' 은 첫 번째가 이미 저장됐을 수 있다 → 리그 카드가 서버 기록을 보여 준다
        line.textContent = why === 'bad run' && tries > 1 ? (du ? '기록은 로비의 도전장 카드에서 확인해 주세요' : '기록은 지도의 리그 카드에서 확인해 주세요') : why === 'old rules' ? '새 버전이 나왔어요. 새로 고쳐 주세요' : du ? '도전장 기록을 저장하지 못했어요' : '리그 기록을 저장하지 못했어요';
        return;
      }
      // 다시 보내기에서 온 'bad run': 첫 번째가 시간초과였지만 서버는 이미 저장했을 수 있다 (서버 기록으로 확인)
      const savedBefore = why === 'bad run' && tries > 1 && (!win || ((save.stars[id] || 0) >= st && (save.best[id] || 0) >= score));
      if (savedBefore) line.textContent = '기록을 저장했어요';
      else if (why === 'too fast') line.textContent = '기록이 너무 빨라 저장하지 않았어요';
      else if (why === 'bad run') line.textContent = '판이 너무 오래돼서 기록을 저장하지 못했어요';
      else if (why === 'old rules') line.textContent = '새 버전이 나왔어요. 새로 고친 뒤 다시 해 주세요';
      else if (rejected) line.textContent = '기록을 저장하지 못했어요';
      else {
        line.innerHTML = '기록을 보내지 못했어요 <button class="btn" data-a="resend" style="font-size:15px;min-height:36px;padding:4px 12px">다시 보내기</button>';
        line.querySelector('[data-a=resend]').onclick = send;
      }
    }).finally(() => { finishing = null; });
  };
  send();
}
// ---------- 퍼즐 주간리그 (shared/puzzle-league.js · net/league.ts) ----------
// 이번 주 리그 게임이 팡팡일 때만 지도 위 카드. 도전은 한 주에 한 번: 확인 창 → puzzle_league_start → 그 주 스테이지 · 시드로 보통 판과 같은 화면
const LG = opts.league || null;
let leagueMod = null, leagueSt = null, leagueBusy = false;
const leagueSlot = document.createElement('div');
leagueSlot.className = 'leagueslot hidden';
$('chapters').before(leagueSlot);
function renderLeague() {
  const card = leagueMod && leagueSt ? leagueMod.puzzleLeagueCard(leagueSt, 'pang', { isAdmin: LG.isAdmin, onStart: () => { sfx('click'); void startLeague(); } }) : null;
  leagueSlot.replaceChildren(...(card ? [card] : []));
  leagueSlot.classList.toggle('hidden', !card);
}
/** 리그 상태를 다시 읽어 카드를 새로 그린다 → 모듈 (못 불러오면 null) */
async function refreshLeague() {
  if (!LG) return null;
  try { leagueMod = await LG.mod(); leagueSt = await leagueMod.loadPuzzleLeagueFor('pang'); renderLeague(); return leagueMod; } catch { return null; }
}
function leagueFail(msg) {
  popup('<h3>퍼즐 주간리그</h3><div class="chap"></div><div class="row"><button class="btn primary" data-a="ok">확인</button></div>', p => { p.querySelector('.chap').textContent = msg; p.querySelector('[data-a=ok]').onclick = closePop; });
}
async function startLeague() {
  if (!LG || leagueBusy || starting || G) return;
  leagueBusy = true;
  try {
    const m = leagueMod || await LG.mod(); leagueMod = m;
    if (!leagueSt) return;
    if (!(await flushPending())) return;   // 지난 판 기록을 먼저
    if (!(await m.confirmPuzzleLeague(leagueSt, 'pang'))) return;   // 도전 한 번 — 확인 없이는 시작하지 않는다
    if (G || starting) return;
    starting = true;
    let r;
    try { r = await m.startPuzzleLeague('pang'); }
    catch (err) { starting = false; leagueFail(m.puzzleLeagueErrorText(err)); void refreshLeague(); return; }
    starting = false;
    const seed = Number(r.seed);
    if (!leagueStageOk(r.stage, LAST) || !Number.isInteger(seed)) { leagueFail('새 버전이 필요해요. 새로 고친 뒤 이어서 해 주세요'); return; }
    leagueRun = { stage: r.stage }; runId = r.run;
    enterStage(r.stage, seed);
  } catch {
    starting = false;
    toast('퍼즐 주간리그를 불러오지 못했어요');
  } finally { leagueBusy = false; }
}
if (LG) void refreshLeague().then(m => {
  if (!LG.arrival) return;
  try { history.replaceState(history.state, '', withoutLeagueParam(location.href)); } catch { /* 주소는 그대로 */ }
  if (!m) return;
  const a = leagueArrival(leagueSt ? m.leagueChance(leagueSt) : null);
  if (a === 'confirm' && !G && $('overlay').classList.contains('hidden')) void startLeague();
  else if (a === 'show') leagueSlot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

// ---------- 도전장 (shared/duel.js · net/world.ts) ----------
// 로비 도전장 카드에서 ?duel=<id> 로 왔으면 확인 창(한 사람 한 번) → duel_start → 그 판 번호 · 시드로 리그 판과 같은 길. 테스트 모드에는 없다
let duelMod = null;
const duelArg = local ? null : takeDuelParam();
if (duelArg) void (async () => {
  try {
    const m = duelMod = await loadDuel();
    const d = await m.getDuel(duelArg);
    const why = m.duelBlockedText(d);
    if (why) { toast(why); return; }
    if (!(await flushPending())) return;   // 지난 판 기록을 먼저
    if (G || starting) return;
    // 지도에서 연 시작 창 (#overlay) 이 남아 있으면 도전장 확인 전에 닫는다 — 남은 창의 '시작' 으로 보통 판이 열려 도전장 판이 버려지지 않게
    if (!$('overlay').classList.contains('hidden')) closePop();
    if (!(await m.confirmDuel(d)) || G || starting) return;
    starting = true;
    let r;
    try { r = await m.startDuel(d.id); }
    catch (err) { starting = false; toast(m.duelErrorText(err)); return; }
    starting = false;
    const seed = Number(r.seed);
    if (!leagueStageOk(r.stage, LAST) || !Number.isInteger(seed)) { toast('새 버전이 필요해요. 새로 고친 뒤 다시 해 주세요'); return; }
    duelRun = { id: d.id, stage: r.stage }; leagueRun = null; runId = r.run;
    enterStage(r.stage, seed);
  } catch (err) {
    starting = false;
    toast(duelMod ? duelMod.duelErrorText(err) : '도전장을 불러오지 못했어요');
  }
})();

$('pauseBtn').onclick = showPause;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('overlay').classList.contains('hidden')) { if (phase !== 'end') closePop(); } else if (G) showPause(); } });

// ---------- game state ----------
let hintCache = null;
/** 이만큼(초) 아무것도 못 하면 가장 좋은 이동을 보여 준다 */
const HINT_AFTER = 3;
let G = null, L = null, phase = 'none', wait = 0, idle = 0, sel = null, down = null, shake = 0;
const sprites = new Map();
let dying = [], parts = [], fx = [], texts = [];
const cv = $('board'), x = cv.getContext('2d');
let S = 50, dpr = 1, BW = 400, BH = 400;
function resize() {
  if (!G) return;
  dpr = window.devicePixelRatio || 1;
  BW = cv.clientWidth || 400; S = BW / G.cols; BH = S * G.rows;
  cv.style.height = BH + 'px';
  cv.width = Math.round(BW * dpr); cv.height = Math.round(BH * dpr);
}
new ResizeObserver(() => resize()).observe(cv);
const scene = PangScene.create($('scene'), SPR);
// 정령 마당: 정령을 누르면 그 정령의 고유 스킬 (불 뿜기·분수·돌풍·벼락·꽃·쿵·빛의 고리·블랙홀·하트)
$('scene').addEventListener('pointerdown', e => {
  if (!scene.st.on) return;
  const r = $('scene').getBoundingClientRect();
  if (scene.tap(e.clientX - r.left, e.clientY - r.top)) { sfx('pangTap', { rate: 0.85 + Math.random() * 0.3 }); try { navigator.vibrate?.(12); } catch { /* 막힌 기기 */ } }
});
function layoutScene() {
  const wrap = $('sceneWrap');
  if (!G) return;
  wrap.classList.remove('hidden');
  const top = wrap.getBoundingClientRect().top + window.scrollY;
  const avail = window.innerHeight - top - 62;
  if (avail < 110) { wrap.classList.add('hidden'); scene.st.on = false; return; }
  const H = Math.min(320, Math.round(avail));
  $('scene').style.height = H + 'px';
  scene.resize($('scene').clientWidth || BW, H);
  scene.st.on = true;
}
window.addEventListener('resize', () => { if (G) layoutScene(); });

function toMap() {
  const wasLeague = !!leagueRun; leagueRun = null; duelRun = null;   // 리그 판 중간에 나가면 기록 없이 이번 주 도전 끝 (서버 줄은 그대로)
  bgm('main'); G = null; phase = 'none'; iconCanvases.length = 0; /* 숨은 판 화면의 목표 그림을 지도에서 매 프레임 다시 그리지 않게 */ $('game').classList.add('hidden'); $('map').classList.remove('hidden'); renderMap(); revealNext();
  void (finishing ?? Promise.resolve()).finally(() => mis.refresh());
  if (wasLeague) void refreshLeague();
}
let runId = null, swaps = 0, starting = false;
/** 지금 판이 퍼즐 주간리그 판이면 { stage } (목숨 · 잠금 없음, 다시 하기 없음) */
let leagueRun = null;
/** 지금 판이 도전장 판이면 { id, stage } (목숨 · 잠금 · 다시 하기 · 별 · 해피코인 없음) */
let duelRun = null;
/** 이 판에서 성공한 바꾸기 [줄, 칸, 줄, 칸] (판 끝에 서버로 보낸다) */
let moveLog = [];
async function startStage(id) {
  if (starting) return;
  starting = true;
  if (G) phase = 'none'; // 다시 하기: 서버 답을 기다리는 동안 옛 판을 더 두지 못하게
  let seed = 0;
  // 서버 답이 늦으면(0.4초 넘게) '여는 중' 한 줄 — 창이 닫힌 뒤 아무 일도 없는 것처럼 보이지 않게
  const slow = setTimeout(() => toast('판을 여는 중…', 15000), 400);
  const opened = () => { clearTimeout(slow); if ($('toast').textContent === '판을 여는 중…') $('toast').classList.remove('on'); };
  try { const r = await api.start(id); runId = r.run; seed = r.seed; leagueRun = null; duelRun = null; if (!admin) takeLives(r.lives, r.nextLife); }
  catch (err) {
    starting = false; opened();
    if (G) phase = 'end'; // 다시 하기가 실패하면 끝난 판 화면에 갇히지 않게 (창을 Esc 로 닫아도 지도로 갈 수 있다)
    const why = err && err.message;
    if (why === 'locked stage') { api.state().then(st => { takeState(st); if (!G) renderMap(); }).catch(() => {}); }
    if (why === 'no lives') { lives = 0; if (!lifeAt) lifeAt = Date.now() + REGEN_SEC * 1000; api.state().then(st => takeLives(st.lives, st.nextLife)).catch(() => {}); }
    popup('<h3>시작하지 못했어요</h3><div class="chap">' + (why === 'locked stage' ? '아직 열리지 않은 스테이지예요' : why === 'no lives' ? '목숨이 없어요. 20분마다 1개씩 차요' : why === 'game closed' ? '지금은 닫혀 있는 게임이에요' : '인터넷 연결을 확인하고 다시 시도해 주세요') + '</div><div class="row"><button class="btn primary" data-a="ok">확인</button></div>', p => { p.querySelector('[data-a=ok]').onclick = () => { closePop(); toMap(); }; });
    return;
  }
  starting = false; opened();
  enterStage(id, seed);
}
/** 판 화면으로 (보통 판 · 리그 판이 같은 길: 서버가 같은 시드 · 같은 엔진 차례로 다시 돌린다) */
function enterStage(id, seed) {
  swaps = 0; moveLog = [];
  play = emptyPlay();
  // 하루 미션은 보통 판만 센다 (리그 판은 서버가 미션에 넣지 않으니 달성 알림도 띄우지 않는다)
  watch = leagueRun || duelRun ? createMissionWatch(MISSIONS, null, () => {}) : createMissionWatch(MISSIONS, mis.today(), m => { toast('🎯 미션 달성! ' + misText(m), 2600); sfx('coin', { delay: 200 }); });
  L = LEVELS[id - 1];
  G = E.createGame(L, seed);   // 시드는 서버가 고른다 (판 끝에 서버가 같은 시드로 다시 돌린다)
  $('map').classList.add('hidden'); $('game').classList.remove('hidden');
  $('stageName').innerHTML = '';
  const a = document.createElement('span'); a.textContent = '스테이지 ' + id; const b = document.createElement('small'); b.textContent = (L.chapter + 1) + '장 ' + L.name + (L.boss ? ' · 보스' : '');
  if (leagueRun || duelRun) { const t = document.createElement('em'); t.className = 'lgtag'; t.textContent = duelRun ? '⚔️ 도전장' : '🏆 리그'; a.append(' ', t); }
  $('stageName').append(a, b);
  sprites.clear(); dying = []; parts = []; fx = []; texts = []; sel = null; down = null; idle = 0; hintCache = null; iconCanvases.length = 0;
  resize();
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) { const t = G.cells[r][c].t; if (t) sprites.set(t.id, { x: c, y: r - G.rows - 1 - (G.cols - c) * 0.15, vy: 0, pop: 0, land: 0 }); }
  buildGoals(); hud();
  const s2 = L.stars[0], s3 = L.stars[1], max = s3 * 1.15;
  $('mk2').innerHTML = STAR; $('mk3').innerHTML = STAR + STAR;
  $('mk2').style.left = (s2 / max * 100) + '%'; $('mk3').style.left = (s3 / max * 100) + '%';
  window.scrollTo({ top: 0 });
  bgm(L.boss ? 'boss' : 'main');
  scene.setup(L.chapter, L.kinds);
  layoutScene();
  phase = 'falling';
}
let goalEls = [];
function buildGoals() {
  if (!G) return;
  const box = $('goals'); box.innerHTML = ''; goalEls = [];
  for (const g of G.goals) {
    const d = document.createElement('div'); d.className = 'goal';
    d.appendChild(iconCanvas(g));
    const n = document.createElement('span'); d.appendChild(n); box.appendChild(d);
    goalEls.push({ d, n, g, last: null });
  }
}
let lastMoves = -1, lastScore = -1;
function hud() {
  if (!G) return;
  if (G.moves !== lastMoves) { lastMoves = G.moves; $('movesNum').textContent = G.moves; $('movesBox').classList.toggle('low', G.moves <= 5); if (G.state === 'play' && G.moves > 0 && G.moves <= 3 && phase !== 'falling') sfx('tick', { rate: 0.8 }); }
  if (G.score !== lastScore) { lastScore = G.score; $('scoreNum').textContent = G.score.toLocaleString(); bump($('scoreNum')); $('scoreFill').style.width = Math.min(100, G.score / (L.stars[1] * 1.15) * 100) + '%'; }
  for (const e of goalEls) {
    const v = e.g.t === 'score' ? Math.max(0, e.g.left) : e.g.left;
    if (v !== e.last) { const wasLeft = e.last !== null && e.last > 0; e.last = v; e.n.textContent = v <= 0 ? '완료' : (e.g.t === 'score' ? v.toLocaleString() : v); e.d.classList.toggle('ok', v <= 0); if (v <= 0 && wasLeft) { e.d.classList.remove('done'); void e.d.offsetWidth; e.d.classList.add('done'); } }
  }
}

// ---------- input ----------
function cellFromEvent(e) {
  const b = cv.getBoundingClientRect();
  const c = Math.floor((e.clientX - b.left) / b.width * G.cols), r = Math.floor((e.clientY - b.top) / b.height * G.rows);
  return [r, c, e.clientX, e.clientY];
}
cv.addEventListener('pointerdown', e => {
  if (!G || phase !== 'idle') return;
  const [r, c, px, py] = cellFromEvent(e);
  if (r < 0 || c < 0 || r >= G.rows || c >= G.cols) return;
  down = { r, c, px, py, moved: false };
  try { cv.setPointerCapture(e.pointerId); } catch (er) { }
});
cv.addEventListener('pointermove', e => {
  if (!down || down.moved || phase !== 'idle') return;
  const b = cv.getBoundingClientRect(), cell = b.width / G.cols;
  const dx = e.clientX - down.px, dy = e.clientY - down.py;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > cell * 0.35) {
    down.moved = true;
    const t = Math.abs(dx) > Math.abs(dy) ? [down.r, down.c + Math.sign(dx)] : [down.r + Math.sign(dy), down.c];
    trySwap([down.r, down.c], t);
  }
});
cv.addEventListener('pointerup', () => {
  if (down && !down.moved && phase === 'idle') {
    const p = [down.r, down.c];
    if (sel && Math.abs(sel[0] - p[0]) + Math.abs(sel[1] - p[1]) === 1) trySwap(sel, p);
    else if (sel && sel[0] === p[0] && sel[1] === p[1]) sel = null;
    else { sel = E.movable(G.cells[p[0]][p[1]]) ? p : null; if (sel) sfx('tick'); }
  }
  down = null;
});
/** 눌렀는데 안 되는 까닭 한 줄 (같은 말은 한 번 들어올 때 세 번까지만 — 화면 글만) */
const whyTold = new Map();
function whyNot(msg) { const n = whyTold.get(msg) || 0; if (n >= 3) return; whyTold.set(msg, n + 1); toast(msg); }
function trySwap(a, b) {
  sel = null; idle = 0;
  if (b[0] < 0 || b[1] < 0 || b[0] >= G.rows || b[1] >= G.cols) return;
  if (!E.canSwap(G, a, b)) { nudge(a, b); sfx('pangNope', { volume: 0.6 }); whyNot('움직일 수 없는 칸이에요'); return; }
  const res = E.swap(G, a, b);
  if (!res.ok) { nudge(a, b); sfx('pangNope'); whyNot('바꿔도 같은 정령 3개가 이어지지 않아요'); return; }
  swaps++;
  moveLog.push([a[0], a[1], b[0], b[1]]);
  sfx('pangSwap');
  phase = res.kind === 'orb' ? 'resolve' : 'swapping';
  if (res.kind === 'orb') { wait = 0; }
}
function nudge(a, b) {
  const A = G.cells[a[0]] && G.cells[a[0]][a[1]], B = cellAt(b);
  const dr = b[0] - a[0], dc = b[1] - a[1];
  if (A && A.t && sprites.get(A.t.id)) sprites.get(A.t.id).nudge = { dr, dc, t: 0 };
  if (B && B.t && sprites.get(B.t.id) && E.movable(B)) sprites.get(B.t.id).nudge = { dr: -dr, dc: -dc, t: 0 };
}
function cellAt(p) { return p[0] >= 0 && p[1] >= 0 && p[0] < G.rows && p[1] < G.cols ? G.cells[p[0]][p[1]] : null; }

// ---------- effects ----------
const PCOL = SPR.PC;
function cxy(r, c) { return [(c + 0.5) * S, (r + 0.5) * S]; }
function burst(k, X, Y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * PI2, sp = (0.6 + Math.random() * 2.4) * S / 50;
    const p = { x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0, l: 1, d: 0.025 + Math.random() * 0.02, z: (2 + Math.random() * 3.5) * S / 50, c: PCOL[k] || '255,255,255', kind: 'dot', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 };
    if (k === 'fire') { p.vy -= 1.2 * S / 50; p.g = -0.04; }
    if (k === 'water') { p.g = 0.14; p.vy -= 1.5; }
    if (k === 'leaf') { p.kind = 'leaf'; p.g = 0.04; p.d *= 0.7; }
    if (k === 'earth') { p.kind = 'rock'; p.g = 0.22; p.vy -= 2; p.d *= 0.8; }
    if (k === 'heart') { p.kind = 'heart'; p.g = -0.02; p.vy -= 1; p.z *= 1.2; }
    if (k === 'light') { p.kind = 'star'; p.z *= 1.4; }
    if (k === 'dark') { p.vx *= 0.6; p.vy *= 0.6; }
    if (k === 'wind') { p.kind = 'streak'; }
    parts.push(p);
  }
}
function chips(X, Y, col, n, kind) {
  for (let i = 0; i < n; i++) { const a = Math.random() * PI2, sp = (1 + Math.random() * 2.5) * S / 50; parts.push({ x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, g: 0.2, l: 1, d: 0.03, z: (2 + Math.random() * 3) * S / 50, c: col, kind: kind || 'rock', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4 }); }
}
function floatText(s, X, Y, size, col) { texts.push({ s, x: X, y: Y, size, col: col || WHITE, l: 1 }); }

function eventSounds(ev) {
  const bonus = G.state === 'bonus';
  // 터뜨림: 콤보가 이어질수록 한 음씩 높아진다 (최대 1.8배)
  if (ev.cleared.length) sfx('pangPop', { rate: Math.min(1.8, 1 + Math.max(0, (ev.combo || 1) - 1) * 0.1), volume: bonus ? 0.6 : 1 });
  if (ev.blasts.some(b => b.k === 'orb')) sfx('pangOrb');
  else if (ev.blasts.length) sfx('pangBlast', { rate: ev.blasts.some(b => b.k === 'earth' || b.k === 'dark') ? 0.8 : 1, volume: bonus ? 0.6 : 1 });
  if (ev.created.length) sfx('pangMake', { rate: ev.created.some(c => c.sp === 'orb') ? 1.25 : 1 });
  if (ev.iceHits.length) sfx('pangIce');
  if (ev.boxHits.length) sfx('pangBox', { rate: ev.boxHits.some(h => h[2]) ? 1.3 : 1 });
  if (ev.vines.length) sfx('pangVine');
  if (ev.locks?.length) sfx('pangBox', { rate: 1.15 });
  if (ev.fogs?.length) sfx('pangIce', { rate: 0.8 });
  if (ev.nuts?.length) sfx('coin');
  if (ev.bombs?.length) sfx('pangMake', { rate: 0.8 });
  if (ev.combo >= 3 && !bonus) sfx('cutin', { volume: 0.6, rate: Math.min(1.5, 0.9 + ev.combo * 0.08) });
  if (ev.movesAdded) sfx('boost');
}
function applyEvent(ev) {
  eventSounds(ev);
  let sx = 0, sy = 0;
  for (const c of ev.cleared) {
    const sp = sprites.get(c.id);
    const X = sp ? (sp.x + 0.5) * S : (c.c + 0.5) * S, Y = sp ? (sp.y + 0.5) * S : (c.r + 0.5) * S;
    dying.push({ x: X, y: Y, k: c.k, sp: c.sp, t: 0 });
    sprites.delete(c.id);
    burst(c.k === 'orb' ? 'light' : c.k, X, Y, c.sp ? 14 : 8);
    sx += X; sy += Y;
  }
  for (const b of ev.blasts) {
    const [X, Y] = cxy(b.r, b.c);
    fx.push({ type: b.k, r: b.r, c: b.c, X, Y, t: 0, dur: b.k === 'orb' ? 0.6 : 0.5, cells: b.cells, targets: b.targets, target: b.target });
    if (b.k === 'earth') shake = Math.max(shake, 10);
    if (b.k === 'dark' || b.k === 'orb' || b.k === 'bolt') shake = Math.max(shake, 5);
  }
  for (const c of ev.created) {
    sprites.set(c.id, { x: c.c, y: c.r, vy: 0, pop: 1, land: 0 });
    const [X, Y] = cxy(c.r, c.c); burst(c.k === 'orb' ? 'light' : c.k, X, Y, 10);
    floatText(c.sp === 'orb' ? '정령왕 구슬!' : '강화 정령!', X, Math.max(S * 0.4, Y - S * 0.9), 15, CREAM);
  }
  for (const [r, c, left] of ev.boxHits) { const [X, Y] = cxy(r, c); chips(X, Y, left ? '154,164,176' : '200,137,74', 8, 'rock'); }
  for (const [r, c] of ev.iceHits) { const [X, Y] = cxy(r, c); chips(X, Y, '200,235,255', 6, 'shard'); }
  for (const [r, c] of ev.vines) { const [X, Y] = cxy(r, c); for (let i = 0; i < 5; i++) burst('leaf', X, Y, 1); }
  for (const [r, c, k] of ev.locks || []) { const [X, Y] = cxy(r, c); chips(X, Y, SPR.PC[k] || '220,220,220', 9, 'rock'); chips(X, Y, '122,106,88', 3, 'rock'); }
  for (const [r, c] of ev.fogs || []) { const [X, Y] = cxy(r, c); for (let i = 0; i < 6; i++) parts.push({ x: X, y: Y, vx: (Math.random() - 0.5) * 2, vy: -0.5 - Math.random(), g: -0.01, l: 1, d: 0.025, z: (3 + Math.random() * 3) * S / 50, c: BLOCK.fog, kind: 'dot' }); }
  for (const [r, c] of ev.painted || []) { const [X, Y] = cxy(r, c); if (Math.random() < 0.5) burst('light', X, Y, 1); }
  for (const [r, c, id] of ev.nuts || []) {
    const sp = sprites.get(id), X = sp ? (sp.x + 0.5) * S : (c + 0.5) * S, Y = sp ? (sp.y + 0.5) * S : (r + 0.5) * S;
    sprites.delete(id); dying.push({ x: X, y: Y, k: E.NUT, sp: null, t: 0 });
    for (let i = 0; i < 10; i++) burst('earth', X, Y, 1);
    floatText('열매!', X, Math.max(S * 0.4, Y - S * 0.8), 16, GOLD_LIGHT);
  }
  for (const [r, c] of ev.bombs || []) { const [X, Y] = cxy(r, c); floatText('휴~', X, Math.max(S * 0.4, Y - S * 0.6), 14, CREAM); }
  const cnt = {};
  for (const c of ev.cleared) if (c.k !== 'orb') cnt[c.k] = (cnt[c.k] || 0) + (c.sp ? 4 : 1);
  for (const b of ev.blasts) if (b.k !== 'orb') cnt[b.k] = (cnt[b.k] || 0) + 6;
  for (const k in cnt) scene.ability(k, cnt[k]);
  if (ev.combo >= 3) scene.cheer();
  if (ev.cleared.length) {
    sx /= ev.cleared.length; sy /= ev.cleared.length;
    let gy = sy + S * 0.15;
    if (ev.combo >= 2 && G.state === 'play') {
      // 콤보 글자(BH*0.38 + 칭찬)와 겹치면 점수 글자를 그 띠 위나 아래로 비킨다
      const size = Math.min(BW * 0.24, 26 + (ev.combo - 1) * 8), sub = Math.min(32, 16 + ev.combo * 2);
      const top = BH * 0.38 - size * 0.6 - 12, bottom = BH * 0.38 + size * 0.55 + sub * 1.2 + 12;
      if (gy > top && gy < bottom) gy = gy < BH * 0.38 && top > S * 0.4 ? top : bottom;
    }
    if (ev.gain) floatText('+' + ev.gain.toLocaleString(), sx, gy, 18);
  }
  if (ev.combo >= 2 && G.state === 'play') {
    // 연쇄 콤보 수 (크게) + 칭찬 (작게)
    const big = ev.combo >= 5, col = big ? TEXT_PINK : GOLD_LIGHT;
    // 진동: 콤보가 길수록 길고 강하게 (navigator.vibrate 가 없는 아이폰 사파리는 아무 일도 없음)
    try { navigator.vibrate?.(big ? [40, 30, 60] : Math.min(50, 15 + ev.combo * 8)); } catch { /* 막힌 기기 */ }
    if (ev.combo >= 3 && !REDUCED) shake = Math.max(shake, Math.min(9, 2 + ev.combo * 1.2));   // 3콤보부터 판이 살짝 흔들린다 (콤보가 길수록 조금 더)
    texts = texts.filter(t => !t.combo);   // 앞 콤보 글자는 지우고 새 수만
    // 콤보가 늘수록 글자도 커진다 (2콤보 34px → 한 번에 8px씩, 판 너비를 넘지 않게)
    const size = Math.min(BW * 0.24, 26 + (ev.combo - 1) * 8), sub = Math.min(32, 16 + ev.combo * 2);
    floatText(ev.combo + ' 콤보!', BW / 2, BH * 0.38, size, col);
    texts[texts.length - 1].combo = true;
    floatText(big ? '정령 폭풍!' : COMBO[ev.combo] + '!', BW / 2, BH * 0.38 + size * 0.55 + sub * 0.7, sub, col);
    texts[texts.length - 1].combo = true;
  }
  if (ev.movesAdded) floatText('이동 +' + ev.movesAdded, BW / 2, BH * 0.25, 26, TEXT_PINK_DEEP);
}

// ---------- update ----------
function syncSprites() {
  for (let c = 0; c < G.cols; c++) {
    const fresh = [];
    for (let r = 0; r < G.rows; r++) { const t = G.cells[r][c].t; if (t && !sprites.has(t.id)) fresh.push([r, t]); }
    fresh.forEach(([r, t], i) => sprites.set(t.id, { x: c, y: i - fresh.length - 0.4, vy: 0, pop: 0, land: 0 }));
  }
}
function targets() {
  const m = new Map();
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) { const t = G.cells[r][c].t; if (t) m.set(t.id, [r, c, t]); }
  return m;
}
let TG = new Map();
function updateSprites(k) {
  TG = targets();
  let moving = false;
  for (const [id, sp] of sprites) {
    const tg = TG.get(id);
    if (!tg) { sprites.delete(id); continue; }
    const [r, c] = tg;
    const dx = c - sp.x; sp.x += dx * Math.min(1, 0.32 * k); if (Math.abs(c - sp.x) < 0.01) sp.x = c; else moving = true;
    if (sp.y < r) { sp.vy += (G.state === 'bonus' ? 0.04 : 0.02) * k; sp.y = Math.min(r, sp.y + sp.vy * k); if (sp.y >= r) { sp.y = r; if (sp.vy > 0.08) sp.land = 1; sp.vy = 0; } else moving = true; }
    else if (sp.y > r) { sp.y += (r - sp.y) * Math.min(1, 0.32 * k); if (Math.abs(r - sp.y) < 0.01) sp.y = r; else moving = true; }
    if (sp.pop > 0) sp.pop = Math.max(0, sp.pop - 0.08 * k);
    if (sp.land > 0) sp.land = Math.max(0, sp.land - 0.12 * k);
    if (sp.nudge) { sp.nudge.t += 0.07 * k; if (sp.nudge.t >= 1) sp.nudge = null; }
  }
  return moving;
}

function step(dt) {
  const k = Math.min(3, dt * 60);
  const moving = updateSprites(k);
  if (phase === 'idle') idle += dt;
  if (phase === 'swapping' || phase === 'falling') { if (!moving) phase = 'resolve'; }
  else if (phase === 'clearing') { wait -= dt; if (wait <= 0) { E.gravity(G); for (const id of G.teleports || []) sprites.delete(id); syncSprites(); phase = 'falling'; } }
  else if (phase === 'wait') { wait -= dt; if (wait <= 0) phase = nextPhase; }
  if (phase === 'resolve') {
    const ev = E.stepClear(G);
    if (ev) { addClear(play, ev, G); watch.update(runStats(play, { stars: 0, fresh: false }, false)); applyEvent(ev); wait = G.state === 'bonus' ? 0.14 : ev.blasts.length ? 0.34 : 0.2; phase = 'clearing'; }
    else afterSettle(E.settle(G));
  }
  hud();
}
let nextPhase = 'idle';
function later(t, p) { wait = t; nextPhase = p; phase = 'wait'; }
function afterSettle(r) {
  if (G.fogSpread) {
    const [, , tr, tc] = G.fogSpread; G.fogSpread = null;
    const [X, Y] = cxy(tr, tc);
    for (let i = 0; i < 8; i++) parts.push({ x: X, y: Y, vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6, g: 0, l: 1, d: 0.03, z: (3 + Math.random() * 3) * S / 50, c: BLOCK.fog, kind: 'dot' });
    floatText('안개가 번졌어요', BW / 2, BH * 0.5, 18, CREAM); sfx('pangNope');
  }
  if (r === 'lose' && G.boom) {
    const [X, Y] = cxy(G.boom[0], G.boom[1]);
    shake = 14; for (let i = 0; i < 24; i++) burst('fire', X, Y, 1);
    floatText('펑!', X, Y, 30, TEXT_PINK); sfx('pangBlast', { rate: 0.7 });
  }
  if (r === 'idle') { phase = 'idle'; idle = 0; }
  else if (r === 'shuffle') { sfx('deal'); floatText('섞는 중', BW / 2, BH / 2, 28); for (const sp of sprites.values()) sp.pop = 1; later(0.8, 'resolve'); }
  else if (r === 'win') {
    // 가운데 '목표 달성!' · '보너스 타임' 과 겹치지 않게 남은 콤보 · 점수 글자를 지운다
    texts = texts.filter(t => t.y < BH * 0.25 || t.y > BH * 0.7);
    sfx('goal'); floatText('목표 달성!', BW / 2, BH * 0.4, 34, GOLD_LIGHT); if (G.moves > 0) floatText('보너스 타임', BW / 2, BH * 0.55, 24, CREAM); later(1.1, 'bonus'); }
  else if (r === 'bonus') phase = 'bonus';
  else if (r === 'done') later(0.6, 'resultWin');
  else if (r === 'lose') later(0.5, 'resultLose');
}
function bonusTick() {
  const bs = E.bonusStep(G, E.bonusCount(G.moves));
  if (bs) { sfx('pangBonus', { rate: 1 + Math.random() * 0.2 }); for (const b of bs) { const [X, Y] = cxy(b.r, b.c); burst('light', X, Y, 10); floatText('+200', X, Math.max(S * 0.4, Y - S * 0.4), 14, CREAM); } later(0.15, 'resolve'); }
  else afterSettle(E.settle(G));
}

// ---------- draw ----------
// 판 위 연출(흔들림 · 사라지는 정령 · 마법 · 조각 · 글자)은 화면 주사율과 상관없이 같은 빠르기 — k = 60fps 한 프레임 기준 배수.
// 그리기 값만 바꾼다: 판 진행(wait · phase)과 서버 재생(verify.ts)은 step(dt) 쪽이라 영향 없음
function drawBoard(T, dt) {
  const k = Math.min(3, dt * 60);
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, BW, BH);
  if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.86, k); } else shake = 0;
  const th = theme();
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const e = G.cells[r][c];
    if (e.hole) continue;
    th.cell(x, c * S, r * S, S, (r + c) % 2 === 1, T, r, c);
    if (G.paintOn && e.paint && !e.lock) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawPaint(x, S, T, r, c); x.restore(); }
    if (e.ice) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawIce(x, S, e.ice); x.restore(); }
  }
  // 정령 문 (판 칸 위에 깔리는 자리 표시)
  (L.portals || []).forEach(([a, b], i) => {
    const col = BLOCK.portal[i % BLOCK.portal.length];
    const bot = lastHolding(a), top = firstHolding(b);
    if (bot != null) { x.save(); x.translate((a + 0.5) * S, (bot + 0.92) * S); drawPortalMark(x, S, T, col, true); x.restore(); }
    if (top != null) { x.save(); x.translate((b + 0.5) * S, (top + 0.08) * S); drawPortalMark(x, S, T, col, false); x.restore(); }
  });
  // hint
  if (phase !== 'idle') hintCache = null;
  else if (idle > HINT_AFTER && !hintCache) hintCache = E.hint(G) || 'none';
  const hint = hintCache && hintCache !== 'none' ? hintCache : null;
  if (hint) {
    // 3초 동안 못 움직이면 가장 좋은 이동: 두 칸을 빛나는 테두리로 감싸고 서로 쪽으로 살짝 다가간다
    const glow = 0.45 + 0.45 * Math.abs(Math.sin(T * 4));
    x.save(); x.globalAlpha = glow; x.strokeStyle = WHITE; x.lineWidth = 3.5; x.shadowColor = GOLD_LIGHT; x.shadowBlur = 12;
    for (const [r, c] of hint) { rr(x, c * S + 2, r * S + 2, S - 4, S - 4, S * 0.18); x.stroke(); }
    x.restore();
  }
  if (sel) { x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 3; rr(x, sel[1] * S + 2, sel[0] * S + 2, S - 4, S - 4, S * 0.18); x.stroke(); }
  x.save(); x.beginPath(); x.rect(0, 0, BW, BH); x.clip();
  const sc = S / 50 * SPIRIT_SCALE;
  for (const [id, sp] of sprites) {
    const tg = TG.get(id); if (!tg) continue;
    const t = tg[2];
    let X = (sp.x + 0.5) * S, Y = (sp.y + 0.5) * S;
    if (sp.nudge) { const a = Math.sin(sp.nudge.t * Math.PI) * 0.3; X += sp.nudge.dc * a * S; Y += sp.nudge.dr * a * S; }
    if (Y < -S) continue;
    let s = sc * (1 - sp.pop * 0.6 + sp.pop * Math.sin(sp.pop * Math.PI) * 0.8);
    let sy = 1;
    if (sp.land) { sy = 1 - Math.sin(sp.land * Math.PI) * 0.12; }
    const hi = !hint ? -1 : hint[0][0] === tg[0] && hint[0][1] === tg[1] ? 0 : hint[1][0] === tg[0] && hint[1][1] === tg[1] ? 1 : -1;
    if (hi >= 0) {
      const o = hint[1 - hi], k = Math.abs(Math.sin(T * 4)) * 0.12 * S;
      X += (o[1] - tg[1]) * k; Y += (o[0] - tg[0]) * k;
      s *= 1 + 0.12 * Math.abs(Math.sin(T * 4));
    }
    x.save(); x.translate(X, Y + (1 - sy) * S * 0.3); x.scale(s, s * sy);
    if (t.k === E.NUT) drawNut(x, 50, T + (id % 7));
    else {
      SPR.draw(x, t.sp === 'orb' ? 'orb' : t.k, T + (id % 17) * 0.37, t.sp === 'line' ? 'line' : null);
      if (th.hat && t.sp !== 'orb') th.hat(x, t.k);
      if (t.bomb) drawBombBadge(x, 50, t.bomb, T);
    }
    x.restore();
  }
  x.restore();
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const e = G.cells[r][c];
    if (e.box) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawBox(x, S, e.box); x.restore(); }
    if (e.vine && e.t) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawVine(x, S); x.restore(); }
    if (e.lock) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawLock(x, S, e.lock, T); x.restore(); }
    if (e.fog) { x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); drawFog(x, S, T, r, c); x.restore(); }
  }
  th.over?.(x, BW, BH, T);
  // dying sprites
  dying = dying.filter(d => d.t < 1);
  for (const d of dying) { d.t += 0.09 * k; x.save(); x.globalAlpha = Math.max(0, 1 - d.t); x.translate(d.x, d.y); const s = sc * (1 + d.t * 0.7); x.scale(s, s); if (d.k === E.NUT) drawNut(x, 50, T); else SPR.draw(x, d.sp === 'orb' ? 'orb' : d.k, T, null); x.restore(); }
  drawFx(T, dt, k);
  drawParts(k);
  drawTexts(k);
}
/** 그 줄에서 정령이 놓이는 맨 아래 · 맨 위 칸 (정령 문 표시 자리) */
function lastHolding(c) { for (let r = G.rows - 1; r >= 0; r--) { const e = G.cells[r][c]; if (!e.hole) return r; } return null; }
function firstHolding(c) { for (let r = 0; r < G.rows; r++) { const e = G.cells[r][c]; if (!e.hole) return r; } return null; }
function jagged(x0, y0, x1, y1, n, amp) { x.moveTo(x0, y0); const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L; for (let i = 1; i < n; i++) { const f = i / n, o = (Math.random() - 0.5) * amp * 2; x.lineTo(x0 + dx * f + nx * o, y0 + dy * f + ny * o); } x.lineTo(x1, y1); }
function drawFx(T, dt, k) {
  fx = fx.filter(f => f.t < f.dur);
  x.save(); x.globalCompositeOperation = 'lighter';
  for (const f of fx) {
    // 한 번만 터지는 조각은 첫 프레임에 (주사율이 높아도 같은 수)
    const first = !f.started; f.started = true;
    f.t += dt; const p = f.t / f.dur, a = 1 - p, X = f.X, Y = f.Y;
    if (f.type === 'fire') {
      const h = S * (0.5 + 0.3 * Math.sin(p * Math.PI)), w = BW * Math.min(1, p * 3);
      const g = x.createLinearGradient(0, Y - h / 2, 0, Y + h / 2); g.addColorStop(0, 'rgba(255,90,20,0)'); g.addColorStop(0.5, 'rgba(255,200,90,' + a + ')'); g.addColorStop(1, 'rgba(255,90,20,0)');
      x.fillStyle = g; x.fillRect(X - w, Y - h / 2, w * 2, h);
      if (Math.random() < 0.8 * k) burst('fire', X + (Math.random() - 0.5) * w * 2, Y, 1);
    } else if (f.type === 'water') {
      const w = S * (0.55 + 0.25 * Math.sin(p * Math.PI)), h = BH * Math.min(1, p * 3);
      const g = x.createLinearGradient(X - w / 2, 0, X + w / 2, 0); g.addColorStop(0, 'rgba(60,140,255,0)'); g.addColorStop(0.5, 'rgba(160,215,255,' + a + ')'); g.addColorStop(1, 'rgba(60,140,255,0)');
      x.fillStyle = g; x.beginPath();
      for (let yy = -h; yy <= h; yy += 8) x.lineTo(X - w / 2 + Math.sin(yy * 0.08 + T * 10) * 4, Y + yy);
      for (let yy = h; yy >= -h; yy -= 8) x.lineTo(X + w / 2 + Math.sin(yy * 0.08 + T * 10 + 1) * 4, Y + yy);
      x.fill();
      if (Math.random() < 0.7 * k) burst('water', X, Y + (Math.random() - 0.5) * h * 2, 1);
    } else if (f.type === 'bolt') {
      x.lineJoin = 'round';
      for (const [w, c] of [[S * 0.22, 'rgba(170,120,255,' + a * 0.4 + ')'], [S * 0.07, 'rgba(255,250,210,' + a + ')']]) {
        x.strokeStyle = c; x.lineWidth = w; x.beginPath(); jagged(0, Y, BW, Y, 12, S * 0.18); jagged(X, 0, X, BH, 12, S * 0.18); x.stroke();
      }
    } else if (f.type === 'light') {
      const L2 = Math.max(BW, BH) * 1.5 * Math.min(1, p * 3);
      x.strokeStyle = 'rgba(255,245,200,' + a + ')'; x.lineCap = 'round';
      for (const [w, al] of [[S * 0.5, 0.25], [S * 0.16, 1]]) { x.globalAlpha = al; x.lineWidth = w; x.beginPath(); x.moveTo(X - L2, Y - L2); x.lineTo(X + L2, Y + L2); x.moveTo(X - L2, Y + L2); x.lineTo(X + L2, Y - L2); x.stroke(); }
      x.globalAlpha = 1;
      if (Math.random() < 0.6 * k) { const d = (Math.random() - 0.5) * L2 * 1.4, s = Math.random() < 0.5 ? 1 : -1; burst('light', X + d, Y + d * s, 1); }
    } else if (f.type === 'leaf') {
      if (first) for (let i = 0; i < 52; i++) burst('leaf', X + (Math.random() - 0.5) * S * 3, Y + (Math.random() - 0.5) * S * 3, 1);
      x.fillStyle = 'rgba(140,230,110,' + a * 0.35 + ')'; rr(x, X - S * 1.5 * (0.6 + p * 0.4), Y - S * 1.5 * (0.6 + p * 0.4), S * 3 * (0.6 + p * 0.4), S * 3 * (0.6 + p * 0.4), S * 0.3); x.fill();
    } else if (f.type === 'dark') {
      const r = S * 2.6 * (1 - p);
      const g = x.createRadialGradient(X, Y, 0, X, Y, S * 2.6); g.addColorStop(0, 'rgba(150,80,230,' + a * 0.6 + ')'); g.addColorStop(1, 'rgba(60,20,120,0)');
      x.fillStyle = g; x.beginPath(); x.arc(X, Y, S * 2.6, 0, PI2); x.fill();
      x.strokeStyle = 'rgba(210,170,255,' + a + ')'; x.lineWidth = 3; x.beginPath(); x.arc(X, Y, Math.max(1, r), 0, PI2); x.stroke();
      for (let i = 0; i < 4 * k; i++) { const an = Math.random() * PI2, rr2 = S * (1 + Math.random() * 1.6); parts.push({ x: X + Math.cos(an) * rr2, y: Y + Math.sin(an) * rr2, vx: -Math.cos(an) * rr2 * 0.06, vy: -Math.sin(an) * rr2 * 0.06, g: 0, l: 1, d: 0.06, z: 2 * S / 50, c: '205,160,255', kind: 'dot' }); }
    } else if (f.type === 'heart') {
      x.strokeStyle = 'rgba(255,170,205,' + a + ')'; x.lineWidth = 4 * a + 1;
      SPR.heartPath(x, X, Y + S * 0.3 * p, S * (0.4 + p * 1.9)); x.stroke();
      if (first) for (let i = 0; i < 28; i++) burst('heart', X, Y, 1);
    } else if (f.type === 'earth') {
      if (first) { for (let i = 0; i < 36; i++) chips(X, Y, i % 2 ? '176,122,70' : '140,92,50', 1); }
      x.strokeStyle = 'rgba(230,170,100,' + a * 0.8 + ')'; x.lineWidth = S * 0.2;
      x.beginPath(); x.moveTo(X - S * 2.5 * Math.min(1, p * 3), Y); x.lineTo(X + S * 2.5 * Math.min(1, p * 3), Y); x.moveTo(X, Y - S * 2.5 * Math.min(1, p * 3)); x.lineTo(X, Y + S * 2.5 * Math.min(1, p * 3)); x.stroke();
    } else if (f.type === 'wind') {
      const tg = f.targets || [];
      for (const [r, c] of tg) {
        const [tx, ty] = cxy(r, c), q = Math.min(1, p * 2.2);
        const mx = (X + tx) / 2 + (ty - Y) * 0.3, my = (Y + ty) / 2 - (tx - X) * 0.3;
        const px = (1 - q) * (1 - q) * X + 2 * (1 - q) * q * mx + q * q * tx, py = (1 - q) * (1 - q) * Y + 2 * (1 - q) * q * my + q * q * ty;
        x.fillStyle = 'rgba(190,255,235,' + a + ')'; x.beginPath(); x.arc(px, py, S * 0.16, 0, PI2); x.fill();
        x.strokeStyle = 'rgba(170,255,230,' + a * 0.8 + ')'; x.lineWidth = 2; x.beginPath(); x.arc(px, py, S * 0.3, T * 8, T * 8 + 4); x.stroke();
      }
    } else if (f.type === 'orb') {
      const tg = f.cells || [];
      x.lineCap = 'round';
      for (const [r, c] of tg) { const [tx, ty] = cxy(r, c); x.strokeStyle = 'rgba(255,255,255,' + a * 0.7 + ')'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(X, Y); x.lineTo(X + (tx - X) * Math.min(1, p * 3), Y + (ty - Y) * Math.min(1, p * 3)); x.stroke(); }
      const g = x.createRadialGradient(X, Y, 0, X, Y, S * 2); g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(X, Y, S * 2, 0, PI2); x.fill();
    }
  }
  x.restore();
}
function drawParts(k) {
  parts = parts.filter(p => p.l > 0);
  if (parts.length > 900) parts.splice(0, parts.length - 900);
  for (const p of parts) {
    p.vy += p.g * k; p.x += p.vx * k; p.y += p.vy * k; p.vx *= Math.pow(0.97, k); p.l -= p.d * k; if (p.vr) p.rot += p.vr * k;
    const a = Math.max(0, Math.min(1, p.l * 1.4));
    if (p.kind === 'dot' || p.kind === 'star' || p.kind === 'streak') {
      x.globalCompositeOperation = 'lighter';
      x.fillStyle = 'rgba(' + p.c + ',' + a * 0.85 + ')';
      if (p.kind === 'star') { const z = p.z * Math.sin(Math.max(0, p.l) * Math.PI); x.beginPath(); x.moveTo(p.x, p.y - z); x.lineTo(p.x + z * 0.25, p.y - z * 0.25); x.lineTo(p.x + z, p.y); x.lineTo(p.x + z * 0.25, p.y + z * 0.25); x.lineTo(p.x, p.y + z); x.lineTo(p.x - z * 0.25, p.y + z * 0.25); x.lineTo(p.x - z, p.y); x.lineTo(p.x - z * 0.25, p.y - z * 0.25); x.closePath(); x.fill(); }
      else if (p.kind === 'streak') { x.strokeStyle = 'rgba(' + p.c + ',' + a * 0.8 + ')'; x.lineWidth = 2; x.lineCap = 'round'; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x - p.vx * 4, p.y - p.vy * 4); x.stroke(); }
      else { x.beginPath(); x.arc(p.x, p.y, Math.max(0.5, p.z * p.l), 0, PI2); x.fill(); }
      x.globalCompositeOperation = 'source-over';
    } else {
      x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.globalAlpha = a;
      if (p.kind === 'leaf') { x.fillStyle = 'rgb(' + p.c + ')'; x.beginPath(); x.ellipse(0, 0, p.z * 1.6, p.z * 0.7, 0, 0, PI2); x.fill(); }
      else if (p.kind === 'heart') { x.fillStyle = 'rgb(' + p.c + ')'; SPR.heartPath(x, 0, 0, p.z); x.fill(); }
      else if (p.kind === 'shard') { x.fillStyle = 'rgba(' + p.c + ',0.9)'; x.beginPath(); x.moveTo(0, -p.z); x.lineTo(p.z * 0.6, p.z * 0.5); x.lineTo(-p.z * 0.5, p.z * 0.6); x.closePath(); x.fill(); }
      else { x.fillStyle = 'rgb(' + p.c + ')'; x.beginPath(); x.moveTo(-p.z, -p.z * 0.4); x.lineTo(0, -p.z); x.lineTo(p.z, -p.z * 0.2); x.lineTo(p.z * 0.5, p.z * 0.8); x.lineTo(-p.z * 0.6, p.z * 0.6); x.closePath(); x.fill(); }
      x.restore();
    }
  }
  x.globalAlpha = 1;
}
function drawTexts(k) {
  texts = texts.filter(t => t.l > 0);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  for (const t of texts) {
    t.l -= 0.016 * k; t.y -= 0.5 * k;
    const a = Math.min(1, t.l * 2.5), pop = t.l > 0.9 ? 1 + (t.l - 0.9) * 3 : 1;
    x.globalAlpha = a;
    x.font = Math.round(t.size * pop) + "px Jua, 'Apple SD Gothic Neo', sans-serif";
    x.strokeStyle = INK; x.lineWidth = Math.max(3, t.size * 0.18); x.strokeText(t.s, t.x, t.y);
    x.fillStyle = t.col; x.fillText(t.s, t.x, t.y);
  }
  x.globalAlpha = 1;
}

// ---------- loop ----------
let last = performance.now(), T0 = 0;
/** 창(멈춤 · 결과)에 가려진 동안 건너뛴 그리기 수 */
let coveredSkip = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; T0 += dt;
  if (G && phase !== 'none') {
    if (phase === 'bonus') bonusTick();
    else if (phase === 'resultWin') showResult(true);
    else if (phase === 'resultLose') showResult(false);
    if (G) {
      if (phase !== 'end' || dying.length || parts.length) step(dt);
      // 멈춤 · 결과 창이 판을 가리고 움직이는 연출이 없으면 판 · 배경을 매 프레임 다시 그리지 않는다 (0.5초에 한 번만 — 늦게 받은 그림 · 화면 크기 변화는 따라간다).
      // 판 진행(step)은 그대로 돈다
      const covered = (phase === 'idle' || phase === 'end') && !dying.length && !parts.length && !texts.length && !shake && !$('overlay').classList.contains('hidden');
      if (!covered || ++coveredSkip >= 30) {
        coveredSkip = 0;
        drawBoard(T0, dt); if (scene.st.on) { scene.update(dt); scene.draw(); }
      }
    }
  }
  for (const ic of iconCanvases) drawGoalIcon(ic.x, ic.g, T0);
  requestAnimationFrame(frame);
}
renderMap();
requestAnimationFrame(revealNext);   // 지도가 그려진 뒤 (main.ts 가 #main 을 막 보이게 했다)
requestAnimationFrame(frame);
if (local) window.__pang = { get texts() { return texts; }, get lives() { return lives; }, get admin() { return admin; }, get G() { return G; }, get phase() { return phase; }, startStage, showStart, LEVELS, trySwap, hint: () => G && E.hint(G) };
}
