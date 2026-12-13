// 계절 꾸미기: 한국 시간 날짜로 정해지는 겉모습만 바꾼다 (게임 규칙 · 점수와는 상관없다). 내리는 것은 코드로 그리고,
// 로비 맨 위 그림 · 마당과 방의 소품 · 시아집사 창밖 풍경은 계절마다 그림이 있다 (themeArt, shared/images/season).
//  - 기본 테마는 4계절: 봄(3~5월) 벚꽃잎 · 여름(6~8월) 비눗방울 · 가을(9~11월) 단풍잎 · 겨울(12~2월) 눈.
//  - 특별 기간 테마(SPECIALS)가 그 날짜에 있으면 계절보다 먼저 쓴다. 겹치면 목록에서 앞에 있는 것.
//    지금: 크리스마스(12/1~31) · 신년(1/1~7) · 발렌타인데이(2/8~14) · 화이트데이(3/8~14) · 빼빼로데이(11/5~11)
//    · 추석(음력이라 해마다 날짜가 달라 CHUSEOK 표 — 추석 일주일 전부터 추석날까지).
//    새 특별 테마는 SPECIALS 에 한 줄 더하고, 그 테마에만 붙는 꾸밈(산타 모자 · 트리 같은)은 isSpecial('<id>') 로 켠다.
//  - 미리보기 · 시험: ?season=spring|summer|autumn|winter (특별 테마는 끈다), ?special=xmas|newyear|valentine|white|pepero|chuseok|none, 옛 ?xmas=1 / ?xmas=0.
// 파는 테마(팡팡 · 블록의 '크리스마스')와는 따로다 — 그 테마는 언제든 사고 계속 쓴다.

const PI2 = Math.PI * 2;

/** @typedef {'snow' | 'petal' | 'bubble' | 'leaf' | 'heart' | 'candy' | 'stick' | 'pouch' | 'songpyeon'} SeasonFx */
/** @typedef {'spring' | 'summer' | 'autumn' | 'winter'} SeasonId */
/** @typedef {{ id: string, name: string, emoji: string, fx: SeasonFx, season: SeasonId, special: boolean }} SeasonTheme */

/** 기본 4계절 */
export const SEASONS = /** @type {const} */ ({
  spring: { name: '봄', emoji: '🌸', fx: 'petal', hello: '봄이 왔어요!' },
  summer: { name: '여름', emoji: '🍉', fx: 'bubble', hello: '신나는 여름!' },
  autumn: { name: '가을', emoji: '🍁', fx: 'leaf', hello: '풍성한 가을!' },
  winter: { name: '겨울', emoji: '⛄', fx: 'snow', hello: '포근한 겨울!' },
});

/** 특별 테마의 그림 (shared/ 폴더 기준 경로) · 인사. 여기 없는 특별 테마는 그 계절 그림을 쓴다 */
const SPECIAL_ART = {
  xmas: { banner: 'images/xmas/banner.webp', prop: 'images/xmas/tree.webp', hello: '메리 크리스마스!' },
  valentine: { banner: 'images/season/banner-valentine.webp', prop: 'images/season/prop-valentine.webp', hello: '해피 발렌타인!' },
  white: { banner: 'images/season/banner-white.webp', prop: 'images/season/prop-white.webp', hello: '달콤한 화이트데이!' },
  pepero: { banner: 'images/season/banner-pepero.webp', prop: 'images/season/prop-pepero.webp', hello: '바삭바삭 빼빼로데이!' },
  newyear: { banner: 'images/season/banner-newyear.webp', prop: 'images/season/prop-newyear.webp', hello: '새해 복 많이 받으세요!' },
  // 추석 그림은 아직 없다 (art/spritecook/REDRAW-QUEUE.md) — 그릴 때까지 가을 그림에 한가위 인사
  chuseok: { banner: 'images/season/banner-autumn.webp', prop: 'images/season/prop-autumn.webp', hello: '풍성한 한가위 보내세요!' },
};

/** 추석(음력 8월 15일)의 양력 날짜 (한국천문연구원 음양력). 표에 없는 해는 추석 테마가 없다 — 2035년이 지나기 전에 늘릴 것 */
export const CHUSEOK = /** @type {Record<number, string>} */ ({
  2027: '09-15', 2028: '10-03', 2029: '09-22', 2030: '09-12', 2031: '10-01',
  2032: '09-19', 2033: '09-08', 2034: '09-27', 2035: '09-16',
});

/**
 * 특별 기간 테마 (한국 시간, 'MM-DD' 양 끝 포함. from 이 to 보다 늦으면 해를 넘는 기간 — 예: '12-30'~'01-02').
 * 음력 명절은 from · to 대신 yearly(해마다의 그날 'MM-DD')와 before(그날 며칠 전부터)를 쓴다.
 * @type {{ id: string, name: string, emoji: string, fx: SeasonFx, from?: string, to?: string, yearly?: Record<number, string>, before?: number }[]}
 */
export const SPECIALS = [
  { id: 'xmas', name: '크리스마스', emoji: '🎅', fx: 'snow', from: '12-01', to: '12-31' },
  // 새해 첫 주 (복주머니가 내린다)
  { id: 'newyear', name: '신년', emoji: '🧧', fx: 'pouch', from: '01-01', to: '01-07' },
  // 기념일은 그날까지 일주일 (하트 · 사탕 · 막대 과자가 내린다)
  { id: 'valentine', name: '발렌타인데이', emoji: '💝', fx: 'heart', from: '02-08', to: '02-14' },
  { id: 'white', name: '화이트데이', emoji: '🍭', fx: 'candy', from: '03-08', to: '03-14' },
  { id: 'pepero', name: '빼빼로데이', emoji: '🍫', fx: 'stick', from: '11-05', to: '11-11' },
  // 추석 일주일 전부터 추석날까지 (송편이 내린다)
  { id: 'chuseok', name: '추석', emoji: '🌕', fx: 'songpyeon', yearly: CHUSEOK, before: 7 },
];

/** @param {number} now @returns {SeasonId} */
function seasonAt(now) {
  const m = new Date(now + 9 * 3600e3).getUTCMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}

/** @param {string} md 'MM-DD' */
const mdNum = (md) => Number(md.slice(0, 2)) * 100 + Number(md.slice(3, 5));

/** 그 날짜에 걸리는 특별 테마 (없으면 null) */
function specialAt(now) {
  const d = new Date(now + 9 * 3600e3);
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const y = d.getUTCFullYear();
  const day = Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) / 864e5;
  return SPECIALS.find((s) => {
    if (s.yearly) {
      const on = s.yearly[y];
      if (!on) return false;
      const t = Date.UTC(y, Number(on.slice(0, 2)) - 1, Number(on.slice(3, 5))) / 864e5;
      return day >= t - (s.before || 0) && day <= t;
    }
    const a = mdNum(s.from || ''), b = mdNum(s.to || '');
    return a <= b ? md >= a && md <= b : md >= a || md <= b;
  }) || null;
}

/** 주소의 미리보기 값 */
function query() {
  try {
    const q = new URLSearchParams(location.search);
    const season = q.get('season');
    let special = q.get('special');
    const xmas = q.get('xmas');
    if (special == null && xmas === '1') special = 'xmas';
    if (special == null && (xmas === '0' || (season && season in SEASONS))) special = 'none';
    return { season: season && season in SEASONS ? /** @type {SeasonId} */ (season) : null, special };
  } catch { return { season: null, special: null }; } // 주소를 못 읽으면 날짜로
}

/**
 * 지금 테마. 특별 기간이면 그 테마, 아니면 계절.
 * @param {number} [now]
 * @returns {SeasonTheme}
 */
export function currentTheme(now = Date.now()) {
  const q = query();
  const season = q.season || seasonAt(now);
  const sp = q.special === 'none' ? null : q.special ? SPECIALS.find((s) => s.id === q.special) || null : specialAt(now);
  if (sp) return { id: sp.id, name: sp.name, emoji: sp.emoji, fx: sp.fx, season, special: true };
  const s = SEASONS[season];
  return { id: season, name: s.name, emoji: s.emoji, fx: s.fx, season, special: false };
}

let fxCache = { at: -Infinity, fx: /** @type {SeasonFx} */ ('snow') };
/** 지금 내리는 것 (눈 · 벚꽃잎 · 비눗방울 · 단풍잎). 매 프레임 불려도 되게 1분에 한 번만 다시 센다 */
export function seasonFx(now = Date.now()) {
  if (Math.abs(now - fxCache.at) > 60e3) fxCache = { at: now, fx: currentTheme(now).fx };
  return fxCache.fx;
}

/** 지금 그 특별 테마 기간인가 */
export function isSpecial(id, now = Date.now()) { return currentTheme(now).id === id; }

/**
 * 지금 테마의 그림과 인사: 로비 맨 위 그림(banner, 1200×480) · 마당과 방에 놓는 소품(prop, 투명 바탕 · 높이 512) · 그림 위 한 줄(hello).
 * 경로는 shared/ 폴더 기준 — 쓰는 쪽에서 제 자리에 맞게 붙인다 (로비 'shared/' + …, 게임 '../../shared/' + …).
 * view: 시아집사 창밖 풍경 파일 꼬리 (view-day-<view> · view-night-<view>).
 * @param {number} [now]
 * @returns {{ banner: string, prop: string, hello: string, view: 'snow' | 'spring' | 'summer' | 'autumn' }}
 */
export function themeArt(now = Date.now()) {
  const t = currentTheme(now);
  const view = t.fx === 'snow' || t.season === 'winter' ? 'snow' : t.season;
  const sp = t.special ? SPECIAL_ART[/** @type {keyof typeof SPECIAL_ART} */ (t.id)] : null;
  if (sp) return { ...sp, view };
  return { banner: `images/season/banner-${t.season}.webp`, prop: `images/season/prop-${t.season}.webp`, hello: SEASONS[t.season].hello, view };
}

/** 크리스마스 기간인가 (산타 모자 · 트리 · 로비 그림 · 사탕 지팡이 띠) */
export function isXmas(now = Date.now()) { return isSpecial('xmas', now); }

const LEAF_COLORS = ['#e8562a', '#f08c2a', '#f2b630', '#c8402a'];
const HEART_COLORS = ['#ff5a7a', '#ff9db5', '#e0303a'];
const CANDY_COLORS = ['#ff9db5', '#8fd3ff', '#ffe27a', '#a8e6a1', '#c9a8ff'];
const STICK_COLORS = ['#6b3a22', '#ff9db5', '#4a2a18'];
const POUCH_COLORS = ['#e0303a', '#ff9db5', '#3a6fd8', '#2f9e5a', '#f2b630'];
const SONGPYEON_COLORS = ['#fbf6e8', '#ffc6da', '#b8dc8c', '#ffe08a'];

/** 한 알 그리기 (px, py 가운데, r 크기, rot 돌림, i 번호 — 색 고르기) */
function piece(x, fx, px, py, r, rot, i) {
  if (fx === 'snow') {
    x.fillStyle = 'rgba(255,255,255,0.95)'; x.strokeStyle = 'rgba(90,130,190,0.45)'; x.lineWidth = 1;
    x.beginPath(); x.arc(px, py, r + 0.6, 0, PI2); x.fill(); x.stroke();
    return;
  }
  if (fx === 'bubble') {
    const R = r * 3.2;
    x.fillStyle = 'rgba(255,255,255,0.25)'; x.strokeStyle = 'rgba(60,140,205,0.75)'; x.lineWidth = 1.4;
    x.beginPath(); x.arc(px, py, R, 0, PI2); x.fill(); x.stroke();
    // 무지갯빛 한 줄 (아래 오른쪽)
    x.strokeStyle = 'rgba(255,140,200,0.6)'; x.lineWidth = 1.2;
    x.beginPath(); x.arc(px, py, R * 0.72, 0.2, 1.4); x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.9)';
    x.beginPath(); x.arc(px - R * 0.38, py - R * 0.38, Math.max(0.8, R * 0.22), 0, PI2); x.fill();
    return;
  }
  if (fx === 'heart') {
    // 하트: 돌지 않고 좌우로 살짝 기운다
    const s = r * 1.5;
    x.save(); x.translate(px, py); x.rotate(Math.sin(rot) * 0.35);
    x.fillStyle = HEART_COLORS[i % HEART_COLORS.length]; x.strokeStyle = 'rgba(150,30,60,0.55)'; x.lineWidth = 0.9;
    x.beginPath(); x.moveTo(0, s * 1.5);
    x.bezierCurveTo(-s * 2.6, -s * 0.2, -s * 1.1, -s * 2, 0, -s * 0.7);
    x.bezierCurveTo(s * 1.1, -s * 2, s * 2.6, -s * 0.2, 0, s * 1.5);
    x.fill(); x.stroke(); x.restore();
    return;
  }
  if (fx === 'candy') {
    // 포장 사탕: 동그란 알 + 양 끝 세모 포장
    const s = r * 1.5;
    x.save(); x.translate(px, py); x.rotate(rot);
    x.fillStyle = CANDY_COLORS[i % CANDY_COLORS.length]; x.strokeStyle = 'rgba(90,70,120,0.5)'; x.lineWidth = 0.9;
    for (const d of [-1, 1]) { x.beginPath(); x.moveTo(d * s * 0.8, 0); x.lineTo(d * s * 2.1, -s * 0.9); x.lineTo(d * s * 2.1, s * 0.9); x.closePath(); x.fill(); x.stroke(); }
    x.beginPath(); x.arc(0, 0, s, 0, PI2); x.fill(); x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.75)'; x.beginPath(); x.arc(-s * 0.35, -s * 0.35, s * 0.3, 0, PI2); x.fill();
    x.restore();
    return;
  }
  if (fx === 'stick') {
    // 막대 과자: 과자 막대 + 초콜릿 옷 (아래 끝은 맨 과자)
    const L = r * 4.2, w = Math.max(1.6, r * 0.75);
    x.save(); x.translate(px, py); x.rotate(rot);
    x.strokeStyle = 'rgba(70,35,15,0.55)'; x.lineWidth = 0.8;
    x.fillStyle = '#e8c07a'; x.fillRect(-w / 2, -L, w, L * 2); x.strokeRect(-w / 2, -L, w, L * 2);
    x.fillStyle = STICK_COLORS[i % STICK_COLORS.length]; x.fillRect(-w / 2 - 0.4, -L, w + 0.8, L * 1.5);
    x.restore();
    return;
  }
  if (fx === 'pouch') {
    // 복주머니: 아래가 둥근 주머니 + 위 주름 + 금색 끈 (돌지 않고 살짝 흔들린다)
    const s = r * 1.5;
    x.save(); x.translate(px, py); x.rotate(Math.sin(rot) * 0.3);
    x.fillStyle = POUCH_COLORS[i % POUCH_COLORS.length]; x.strokeStyle = 'rgba(90,30,20,0.55)'; x.lineWidth = 0.9;
    x.beginPath(); x.moveTo(-s * 0.7, -s * 0.5);
    x.bezierCurveTo(-s * 2.1, s * 0.6, -s * 1.2, s * 1.9, 0, s * 1.9);
    x.bezierCurveTo(s * 1.2, s * 1.9, s * 2.1, s * 0.6, s * 0.7, -s * 0.5); x.closePath(); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(-s * 0.7, -s * 0.5); x.lineTo(-s * 1.1, -s * 1.5); x.lineTo(s * 1.1, -s * 1.5); x.lineTo(s * 0.7, -s * 0.5); x.closePath(); x.fill(); x.stroke();
    x.strokeStyle = '#f2b630'; x.lineWidth = Math.max(1, s * 0.35);
    x.beginPath(); x.moveTo(-s * 0.8, -s * 0.5); x.lineTo(s * 0.8, -s * 0.5); x.stroke();
    x.restore();
    return;
  }
  if (fx === 'songpyeon') {
    // 송편: 반달 모양 떡 + 가운데 솔잎 줄
    const s = r * 1.6;
    x.save(); x.translate(px, py); x.rotate(rot);
    x.fillStyle = SONGPYEON_COLORS[i % SONGPYEON_COLORS.length]; x.strokeStyle = 'rgba(110,80,50,0.55)'; x.lineWidth = 0.9;
    x.beginPath(); x.moveTo(-s * 1.6, s * 0.4);
    x.bezierCurveTo(-s * 1.4, -s * 1.5, s * 1.4, -s * 1.5, s * 1.6, s * 0.4);
    x.quadraticCurveTo(0, s * 0.9, -s * 1.6, s * 0.4); x.closePath(); x.fill(); x.stroke();
    x.strokeStyle = 'rgba(70,130,60,0.6)'; x.lineWidth = 0.8;
    x.beginPath(); x.moveTo(-s * 0.9, -s * 0.2); x.quadraticCurveTo(0, -s * 0.8, s * 0.9, -s * 0.2); x.stroke();
    x.restore();
    return;
  }
  x.save(); x.translate(px, py); x.rotate(rot);
  if (fx === 'petal') {
    // 벚꽃잎: 끝이 살짝 파인 물방울
    const L = r * 2.6, w = r * 1.7;
    x.fillStyle = i % 3 ? '#ffc6da' : '#ffe0ea'; x.strokeStyle = 'rgba(200,90,130,0.55)'; x.lineWidth = 0.9;
    x.beginPath(); x.moveTo(0, L * 0.75);
    x.bezierCurveTo(w, L * 0.2, w * 0.8, -L * 0.9, w * 0.2, -L); x.lineTo(0, -L * 0.75); x.lineTo(-w * 0.2, -L);
    x.bezierCurveTo(-w * 0.8, -L * 0.9, -w, L * 0.2, 0, L * 0.75);
    x.fill(); x.stroke();
  } else {
    // 떨어지는 잎: 뾰족한 타원 + 가운데 잎맥 + 꼭지
    const L = r * 3, w = L * 1.15;
    x.fillStyle = LEAF_COLORS[i % LEAF_COLORS.length]; x.strokeStyle = 'rgba(110,40,20,0.5)'; x.lineWidth = 0.9;
    x.beginPath(); x.moveTo(0, -L);
    x.quadraticCurveTo(w, -L * 0.1, 0, L * 0.8); x.quadraticCurveTo(-w, -L * 0.1, 0, -L);
    x.fill(); x.stroke();
    x.beginPath(); x.moveTo(0, -L * 0.75); x.lineTo(0, L * 1.15); x.stroke();
  }
  x.restore();
}

/** 화면 넓이에 견준 개수 비율 (눈보다 큰 것은 적게) */
const COUNT = { snow: 1, petal: 0.45, bubble: 0.28, leaf: 0.3, heart: 0.3, candy: 0.28, stick: 0.26, pouch: 0.24, songpyeon: 0.26 };

/** 캔버스에 내리는 눈 (W×H 안, T 초). n 송이 — 파는 테마의 눈에도 쓴다 */
export function drawSnow(x, W, H, T, n = Math.round((W * H) / 6000), alpha = 0.8) {
  x.fillStyle = 'rgba(255,255,255,' + alpha + ')';
  for (let i = 0; i < n; i++) {
    const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 6 + W) % W;
    const sy = (i * 41.7 + T * 16 * (0.6 + (i % 5) * 0.15)) % H;
    x.beginPath(); x.arc(sx, sy, 1 + (i % 3) * 0.7, 0, PI2); x.fill();
  }
}

/** 산타 모자 (정령 그림 좌표: 몸 반지름 약 22, 위가 −). 시아팡팡 크리스마스 테마와 같은 모자 */
export function santaHat(x) {
  x.save();
  x.rotate(0.22); x.translate(1, 2); x.scale(0.85, 0.85);
  x.fillStyle = '#e0303a'; x.strokeStyle = '#7a1010'; x.lineWidth = 1.4;
  x.beginPath(); x.moveTo(-13, -15); x.quadraticCurveTo(-4, -36, 14, -34); x.quadraticCurveTo(6, -27, 11, -15); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#ffffff';
  x.beginPath(); x.moveTo(-12, -18); x.arcTo(13, -18, 13, -11.5, 3.2); x.arcTo(13, -11.5, -15, -11.5, 3.2); x.arcTo(-15, -11.5, -15, -18, 3.2); x.arcTo(-15, -18, 13, -18, 3.2); x.closePath(); x.fill();
  x.beginPath(); x.arc(14.5, -34, 4, 0, PI2); x.fill();
  x.restore();
}

/**
 * 캔버스(게임 판 위)에 지금 계절의 것을 옅고 작게 (판 조각과 헷갈리지 않게) (W×H 안, T 초). n 은 눈 기준 개수 — 다른 것은 COUNT 비율만큼 줄인다.
 * 겨울 · 크리스마스는 drawSnow 와 같다.
 */
export function drawSeason(x, W, H, T, n = Math.round((W * H) / 6000), alpha = 0.8) {
  const fx = seasonFx();
  if (fx === 'snow') { drawSnow(x, W, H, T, n, alpha); return; }
  const m = Math.max(1, Math.round(n * COUNT[fx]));
  x.save(); x.globalAlpha = alpha;
  for (let i = 0; i < m; i++) {
    const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 8 + W) % W;
    const run = (i * 41.7 + T * 12 * (0.6 + (i % 5) * 0.15)) % (H + 20);
    const sy = fx === 'bubble' ? H + 10 - run : run - 10;
    piece(x, fx, sx, sy, 1 + (i % 3) * 0.4, T * (0.6 + (i % 4) * 0.2) + i, i);
  }
  x.restore();
}

/**
 * 화면 전체에 지금 계절의 것이 내린다 (맨 위에 얹는 캔버스, 누르기는 아래로 통과). 여름 비눗방울은 아래에서 떠오른다.
 * 움직임 줄이기 설정이면 움직이지 않고 몇 개만 멈춰 있다. 탭이 숨으면 쉰다. 돌려받은 함수로 끈다.
 * when: 있으면 매 프레임 물어서 true 일 때만 보인다 (예: 메뉴 화면일 때만 — 싸우는 화면에서는 적 탄과 헷갈리지 않게 끈다)
 * @param {{ zIndex?: number, density?: number, when?: (() => boolean) | null }} [opts]
 * @returns {() => void}
 */
export function mountSeason({ zIndex = 50, density = 1, when = null } = {}) {
  if (typeof document === 'undefined') return () => {};
  const fx = seasonFx();
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.dataset.noguard = '';
  cv.className = 'season-fx season-' + fx;
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:' + zIndex;
  document.body.appendChild(cv);
  const x = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const up = fx === 'bubble';
  /** @type {{ x: number, y: number, r: number, v: number, p: number, rot: number, w: number, i: number }[]} */
  let flakes = [];
  let W = 0, H = 0, raf = 0, last = 0;
  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.max(1, Math.round(Math.min(140, (W * H) / 9000) * COUNT[fx] * density * (still ? 0.4 : 1)));
    flakes = Array.from({ length: n }, (_, i) => ({
      x: Math.random() * W, y: Math.random() * H, r: (fx === 'snow' ? 1 : 1.8) + Math.random() * 2.2,
      v: (up ? 0.25 : 0.3) + Math.random() * (fx === 'snow' ? 0.7 : 0.5), p: Math.random() * PI2,
      rot: Math.random() * PI2, w: (Math.random() - 0.5) * 0.06, i,
    }));
  };
  const draw = () => {
    x.clearRect(0, 0, W, H);
    for (const f of flakes) piece(x, fx, f.x, f.y, f.r, f.rot, f.i);
  };
  let shown = true;
  const gate = () => {
    if (!when) return true;
    let on = false;
    try { on = !!when(); } catch { on = false; }
    if (on !== shown) { shown = on; cv.style.display = on ? '' : 'none'; }
    return on;
  };
  const sway = fx === 'snow' ? 0.35 : fx === 'bubble' ? 0.25 : 0.7;
  const tick = (t) => {
    const k = last ? Math.min(3, (t - last) / 16.7) : 1; last = t;
    if (!gate()) { raf = requestAnimationFrame(tick); return; }
    for (const f of flakes) {
      f.p += 0.02 * k; f.rot += f.w * k;
      f.y += (up ? -f.v : f.v) * k; f.x += Math.sin(f.p) * sway * k;
      if (!up && f.y > H + 12) { f.y = -12; f.x = Math.random() * W; }
      if (up && f.y < -12) { f.y = H + 12; f.x = Math.random() * W; }
    }
    draw();
    raf = requestAnimationFrame(tick);
  };
  const onVis = () => { cancelAnimationFrame(raf); last = 0; if (!document.hidden && !still) raf = requestAnimationFrame(tick); };
  // 크기를 바꾸면 캔버스가 지워진다 — 움직임 줄이기(still)면 다시 그려 둔다 (화면을 돌리면 멈춘 눈이 사라지던 것)
  const onResize = () => { size(); if (still) draw(); };
  let stopAll = () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis); cv.remove(); };
  size();
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVis);
  if (still) { draw(); if (when) { const id = setInterval(gate, 500); const stop0 = stopAll; stopAll = () => { clearInterval(id); stop0(); }; } }
  else raf = requestAnimationFrame(tick);
  return () => stopAll();
}

/** 옛 이름 (런타임에 이 파일을 부르는 예전 탭용) — 이제 계절 것이 내린다 */
export const mountSnow = mountSeason;

/** 사탕 지팡이 줄무늬 (CSS 배경 값) */
export const CANDY_STRIPE = 'repeating-linear-gradient(-45deg,#e0303a 0 8px,#ffffff 8px 16px)';
