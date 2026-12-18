// games/block(시아블록)도 이 파일을 그대로 import 한다 — export 를 바꾸면 block 빌드도 확인할 것
// games/swipe · games/box 도 같다. draw 는 언제나 바로(동기) 그린다: 그림(art/spirits.webp)이 아직 없거나 못 불러오면 코드 그림.
// 정령 9종 그리기 (몸 반지름 약 20). 강화 정령('line')·정령왕 구슬('orb') 모양도 여기
// 그림: SpriteCook 시트를 art/spritecook/pang/build.py 가 200px 칸 5 × 4 로 모은 것 (칸 순서 = SPRITE, 아래 두 줄 = 같은 차례의 눈 감은 칸)
const PI2 = Math.PI * 2;
const SPRITE = { fire: 0, water: 1, wind: 2, bolt: 3, leaf: 4, earth: 5, light: 6, dark: 7, heart: 8, orb: 9 };
const SPRITE_CELL = 200, SPRITE_COLS = 5;
/** 그림 반지름 (정령 좌표). 그림이 칸(200px)을 꽉 채우므로 폭이 넓은 정령(구름 · 번개 · 바위 · 하트)은 조금 작게 — 옆 칸을 넘지 않게 */
const SPRITE_R = { orb: 27, bolt: 25, earth: 23, heart: 23, wind: 23 };
let sheet = null;
const artWaiters = [];
if (typeof Image !== 'undefined') {
  try {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { sheet = im; for (const f of artWaiters.splice(0)) { try { f(); } catch { /* 그리는 쪽 사정 */ } } };
    im.src = new URL('./art/spirits.webp', import.meta.url).href;
  } catch { /* 그림 없이 코드 그림으로 */ }
}
/** 정령 그림을 다 불러왔는가 (아니면 draw 는 코드 그림) */
function artReady() { return !!sheet; }
/** 정령 그림을 불러오면 한 번 부른다 (정령을 미리 그려 둔 캐시를 다시 만들 때). 이미 불러왔으면 바로 */
function onArt(f) { if (sheet) f(); else artWaiters.push(f); }
const EYE = { fire: '#4A1A00', water: '#0B2A55', wind: '#1E4A44', bolt: '#3A2266', leaf: '#1F4A17', earth: '#2A1A10', light: '#7A5A10', dark: '#E9D5FF', heart: '#6B1F3A', orb: '#5A4A7A' };
const PC = { fire: '255,150,50', water: '110,185,255', wind: '170,255,230', bolt: '255,240,150', leaf: '120,220,90', earth: '190,135,80', light: '255,245,200', dark: '190,140,255', heart: '255,130,180', orb: '255,255,255' };
const ROCK = [[30, 2], [24, 19], [9, 28], [-10, 27], [-25, 17], [-31, 0], [-24, -18], [-9, -27], [10, -28], [25, -18]];

function rg(x, r, stops, cx, cy) {
  const g = x.createRadialGradient(cx || 0, cy || 0, 0, 0, 0, r);
  stops.forEach((s, i) => g.addColorStop(s[0], s[1]));
  return g;
}
function disc(x, r, stops) { x.fillStyle = rg(x, r, stops); x.beginPath(); x.arc(0, 0, r, 0, PI2); x.fill(); }
function heartPath(x, cx, cy, s) {
  x.beginPath(); x.moveTo(cx, cy + s * 0.9);
  x.bezierCurveTo(cx - s * 1.3, cy + s * 0.1, cx - s * 0.95, cy - s * 1.05, cx, cy - s * 0.42);
  x.bezierCurveTo(cx + s * 0.95, cy - s * 1.05, cx + s * 1.3, cy + s * 0.1, cx, cy + s * 0.9); x.closePath();
}

/** 강화 정령 표시: 도는 점선 고리 + 터지는 방향 화살표 (그림 · 코드 그림 같이 쓴다) */
function lineMark(x, k, T) {
  x.save(); x.rotate(T * 1.5);
  x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 2; x.setLineDash([5, 4]);
  x.beginPath(); x.arc(0, 0, 23, 0, PI2); x.stroke(); x.setLineDash([]); x.restore();
  const dirs = { fire: [0, Math.PI], water: [Math.PI / 2, -Math.PI / 2], bolt: [0, Math.PI / 2, Math.PI, -Math.PI / 2], light: [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4] }[k];
  x.fillStyle = '#FFFFFF';
  if (dirs) for (const a of dirs) { x.save(); x.rotate(a); x.beginPath(); x.moveTo(30, 0); x.lineTo(24, -4.5); x.lineTo(24, 4.5); x.closePath(); x.fill(); x.restore(); }
  else { const p = 1 + 0.12 * Math.sin(T * 6); x.strokeStyle = 'rgba(' + PC[k] + ',0.9)'; x.lineWidth = 2; x.beginPath(); if (k === 'leaf') x.rect(-26 * p, -26 * p, 52 * p, 52 * p); else if (k === 'dark') x.arc(0, 0, 28 * p, 0, PI2); else if (k === 'heart') { heartPath(x, 0, 2, 22 * p); } else if (k === 'earth') { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; x.moveTo(Math.cos(a) * 25, Math.sin(a) * 25); x.lineTo(Math.cos(a) * 31 * p, Math.sin(a) * 31 * p); } } else x.arc(0, 0, 28 * p, 0.3, 5.5); x.stroke(); }
}

/** 눈을 감는 때: 3.7초마다 0.12초. 정령마다 때가 다르다 (T = 0.4 근처는 언제나 뜬 눈 — 블록 · 스와이프가 그때 모습을 미리 그려 둔다) */
function blinking(T, i) { const b = (T * 0.27 + i * 0.137) % 1; return b > 0.968; }
const BEAT = T => { const ph = (T * 1.25) % 1, a = (ph - 0.1) / 0.05, b = (ph - 0.28) / 0.05; return Math.exp(-a * a) + 0.6 * Math.exp(-b * b); };
function dot(x, X, Y, r) { x.beginPath(); x.arc(X, Y, r, 0, PI2); x.fill(); }
/** 그림 뒤 · 앞에 얹는 정령별 작은 움직임 (점 · 선 몇 개뿐 — 판에 수십 개가 그려진다). 칸 안(가운데에서 ±23)에 머문다 — 옆 칸 정령 얼굴에 걸치지 않게 */
function artFx(x, k, T, front) {
  if (k === 'fire') {
    if (front) return;
    // 위로 날아오르는 불티 둘
    for (let i = 0; i < 2; i++) { const ph = (T * 0.9 + i * 0.5) % 1; x.fillStyle = 'rgba(255,190,80,' + (Math.sin(ph * Math.PI) * 0.9).toFixed(3) + ')'; dot(x, (i ? 9 : -8) + Math.sin(T * 5 + i * 2) * 2.5, -13 - ph * 10, 1.7 - ph * 0.8); }
  } else if (k === 'water') {
    if (!front) return;
    // 몸에서 반짝이는 물빛
    const a = Math.max(0, Math.sin(T * 2.3)); x.fillStyle = 'rgba(255,255,255,' + (a * 0.55).toFixed(3) + ')'; dot(x, 8, 9, 1.2 + a * 1.4);
  } else if (k === 'wind') {
    if (front) return;
    // 왼쪽에서 오른쪽으로 흘러가는 바람결 한 줄
    const ph = (T * 0.55) % 1, x0 = -24 + ph * 14, y0 = 17 + Math.sin(T * 1.3) * 1.2;
    x.strokeStyle = 'rgba(200,255,238,' + (Math.sin(ph * Math.PI) * 0.8).toFixed(3) + ')'; x.lineWidth = 2; x.lineCap = 'round';
    x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo(x0 + 10, y0 - 3.5, x0 + 20, y0); x.quadraticCurveTo(x0 + 28, y0 + 3, x0 + 34, y0 - 1); x.stroke();
  } else if (k === 'bolt') {
    if (!front) return;
    // 가끔 튀는 불꽃 한 줄
    const n = Math.floor(T * 5), ph = n % 7;
    if (ph === 0 || ph === 3) {
      const a = (n * 2.4) % PI2;
      x.strokeStyle = 'rgba(255,250,210,0.95)'; x.lineWidth = 1.5; x.lineJoin = 'round'; x.beginPath(); x.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
      x.lineTo(Math.cos(a + 0.25) * 19, Math.sin(a + 0.25) * 19); x.lineTo(Math.cos(a - 0.1) * 24, Math.sin(a - 0.1) * 24); x.stroke();
    }
  } else if (k === 'leaf') {
    // 몸 둘레를 도는 잎 하나 (뒤로 갈 때는 그림 뒤에)
    const a = T * 1.5;
    if ((Math.sin(a) >= 0) !== front) return;
    x.globalCompositeOperation = 'source-over';
    x.save(); x.translate(Math.cos(a) * 20, Math.sin(a) * 8 + 6); x.rotate(a); x.fillStyle = 'rgba(96,176,72,0.95)'; x.beginPath(); x.ellipse(0, 0, 4.5, 2, 0, 0, PI2); x.fill(); x.restore();
  } else if (k === 'earth') {
    // 둘레를 도는 돌멩이 둘
    x.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 2; i++) {
      const a = T * 1.2 + i * Math.PI;
      if ((Math.sin(a) >= 0) !== front) continue;
      x.fillStyle = i ? 'rgba(186,132,80,0.95)' : 'rgba(150,100,58,0.95)'; dot(x, Math.cos(a) * 22, Math.sin(a) * 7 + 9, 2.6);
    }
  } else if (k === 'light') {
    if (!front) return;
    // 번갈아 반짝이는 네 갈래 빛
    const n = Math.floor(T * 0.8), a = Math.sin(((T * 0.8) % 1) * Math.PI), z = 2 + a * 4.5;
    const sx = (n % 3 - 1) * 15, sy = n % 2 ? -15 : 12;
    x.fillStyle = 'rgba(255,255,255,' + (a * 0.95).toFixed(3) + ')';
    x.beginPath(); x.moveTo(sx, sy - z); x.lineTo(sx + z * 0.25, sy - z * 0.25); x.lineTo(sx + z, sy); x.lineTo(sx + z * 0.25, sy + z * 0.25); x.lineTo(sx, sy + z); x.lineTo(sx - z * 0.25, sy + z * 0.25); x.lineTo(sx - z, sy); x.lineTo(sx - z * 0.25, sy - z * 0.25); x.closePath(); x.fill();
  } else if (k === 'dark') {
    if (front) return;
    // 몸으로 빨려 드는 어둠 알갱이 셋
    x.fillStyle = 'rgba(205,160,255,0.85)';
    for (let i = 0; i < 3; i++) { const a = T * 2 + i * 2.09, r = 24 - ((T * 9 + i * 4) % 12); dot(x, Math.cos(a) * r, Math.sin(a) * r * 0.8 + 2, 1.7); }
  } else if (k === 'heart') {
    if (!front) return;
    // 위로 떠오르는 작은 하트
    const fp = (T * 0.6) % 1;
    x.globalAlpha *= Math.sin(fp * Math.PI) * 0.9; x.fillStyle = 'rgba(255,175,210,1)'; heartPath(x, 16 + Math.sin(T * 3) * 2, -9 - fp * 11, 3.2); x.fill();
  }
}

/** 그림 정령: 정령마다 제 버릇대로 움직이고(불 일렁임 · 물 출렁임 · 번개 떨림 …) 가끔 눈을 깜빡이며, 보는 쪽으로 조금 기운다.
    얼굴은 그림에 있다 — 눈 감은 칸은 같은 시트의 아래 두 줄. 그림은 한 프레임에 한 번만 그린다 */
function drawArt(x, k, T, sp, lx, ly) {
  const i = SPRITE[k], R = SPRITE_R[k] || 24;
  x.save();
  x.globalCompositeOperation = 'lighter';
  const p = 0.5 + 0.5 * Math.sin(T * (sp === 'line' ? 6 : 2.2));
  // 뒤에서 은은하게 빛난다 (강화 정령은 크게 두근두근)
  if (sp === 'line') disc(x, 31, [[0, 'rgba(' + PC[k] + ',' + (0.4 + p * 0.3) + ')'], [1, 'rgba(' + PC[k] + ',0)']]);
  else disc(x, k === 'light' ? 29 : 27, [[0, 'rgba(' + PC[k] + ',' + ((k === 'light' ? 0.22 : 0.16) + p * (k === 'light' ? 0.2 : 0.08)) + ')'], [1, 'rgba(' + PC[k] + ',0)']]);
  if (k !== 'orb') artFx(x, k, T, false);
  x.globalCompositeOperation = 'source-over';
  x.save();
  let row = 0;
  if (k === 'orb') x.rotate(T * 0.8);
  else {
    if (blinking(T, i)) row = 2;
    x.translate(lx * 0.45, ly * 0.45);
    x.rotate(lx * 0.012);
    // 발밑(F)을 잡고 움직인다: sx · sy = 늘어남, rot = 기울기, skew = 위쪽만 옆으로 쏠림
    const F = R * 0.8;
    let sx = 1, sy = 1, rot = 0, skew = 0, dy = 0;
    if (k === 'fire') { const f = Math.sin(T * 9) * 0.6 + Math.sin(T * 14.3) * 0.4; sy = 1 + f * 0.05; sx = 1 - f * 0.025; skew = Math.sin(T * 6.1) * 0.05; }
    else if (k === 'water') { const w = Math.sin(T * 3.2); sx = 1 + w * 0.04; sy = 1 - w * 0.04; skew = Math.sin(T * 1.6) * 0.03; }
    else if (k === 'wind') { const w = Math.sin(T * 1.8); rot = w * 0.08; dy = Math.sin(T * 3.6) * 0.7; sx = 1 + Math.sin(T * 2.7) * 0.02; }
    else if (k === 'bolt') { const f = Math.abs(Math.sin(T * 23) * Math.sin(T * 7)); sx = sy = 0.98 + f * 0.07; rot = Math.sin(T * 31) * 0.02 * f; }
    else if (k === 'leaf') { skew = Math.sin(T * 1.7) * 0.07; const b = Math.sin(T * 2.4); sy = 1 + b * 0.02; sx = 1 - b * 0.02; }
    else if (k === 'earth') { const b = Math.abs(Math.sin(T * 1.3)); dy = -b * 1.2; sy = 1 - (1 - b) * 0.035; sx = 1 + (1 - b) * 0.03; }
    else if (k === 'light') { const b = Math.sin(T * 2.6); sx = sy = 1 + b * 0.035; rot = Math.sin(T * 0.9) * 0.1; }
    else if (k === 'dark') { const b = Math.sin(T * 2.1); sx = 1 + b * 0.035; sy = 1 - b * 0.02; skew = Math.sin(T * 3.3) * 0.045; }
    else if (k === 'heart') { const b = BEAT(T); sx = sy = 1 + b * 0.09; }
    if (k === 'bolt' || k === 'light' || k === 'heart') { x.translate(0, dy); x.rotate(rot); x.scale(sx, sy); }
    else { x.translate(0, F + dy); x.rotate(rot); x.transform(sx, 0, skew, sy, 0, 0); x.translate(0, -F); }
  }
  const ci = i + row * SPRITE_COLS;
  x.drawImage(sheet, (ci % SPRITE_COLS) * SPRITE_CELL, Math.floor(ci / SPRITE_COLS) * SPRITE_CELL, SPRITE_CELL, SPRITE_CELL, -R, -R, R * 2, R * 2);
  x.restore();
  if (k !== 'orb') { x.globalCompositeOperation = 'lighter'; artFx(x, k, T, true); x.globalCompositeOperation = 'source-over'; }
  if (sp === 'line') lineMark(x, k, T);
  x.restore();
}

// draws a spirit centred at origin, body radius ~20 units
function draw(x, k, T, sp, look) {
  const lx = look ? look[0] : 0, ly = look ? look[1] : 0;
  if (sheet && SPRITE[k] !== undefined) { drawArt(x, k, T, sp, lx, ly); return; }
  x.save();
  x.globalCompositeOperation = 'lighter';
  if (sp === 'line') {
    const p = 0.5 + 0.5 * Math.sin(T * 6);
    disc(x, 30, [[0, 'rgba(' + PC[k] + ',' + (0.35 + p * 0.25) + ')'], [1, 'rgba(' + PC[k] + ',0)']]);
  }
  let eyeY = -1, eyeGap = 6.5;
  if (k === 'fire') {
    for (let i = -1; i <= 1; i++) {
      const h = 14 + 5 * Math.sin(T * 9 + i * 2), bx = i * 7;
      x.fillStyle = 'rgba(255,160,50,0.55)';
      x.beginPath(); x.moveTo(bx - 5, -4); x.quadraticCurveTo(bx - 3, -h * 0.6, bx + Math.sin(T * 7 + i) * 2, -h - 6); x.quadraticCurveTo(bx + 3, -h * 0.6, bx + 5, -4); x.fill();
    }
    disc(x, 21, [[0, 'rgba(255,255,230,1)'], [0.4, 'rgba(255,190,70,0.85)'], [1, 'rgba(255,100,30,0)']]);
  } else if (k === 'water') {
    x.globalCompositeOperation = 'source-over';
    disc(x, 27, [[0, 'rgba(80,160,255,0.3)'], [0.4, 'rgba(80,160,255,0.12)'], [1, 'rgba(80,160,255,0)']]);
    x.beginPath();
    for (let i = 0; i <= 24; i++) { const th = i / 24 * PI2, r = 22 * (1 + 0.06 * Math.sin(3 * th + T * 3) + 0.04 * Math.sin(5 * th - T * 2)); i ? x.lineTo(Math.cos(th) * r, Math.sin(th) * r) : x.moveTo(r, 0); }
    x.closePath(); x.fillStyle = rg(x, 22, [[0, 'rgba(170,220,255,0.95)'], [0.5, 'rgba(100,180,255,0.75)'], [1, 'rgba(80,160,255,0)']]); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.45)'; x.beginPath(); x.ellipse(-6, -8, 4.5, 2.5, -0.5, 0, PI2); x.fill();
  } else if (k === 'wind') {
    // 살랑이는 바람: 물결 모양 바람결 세 줄이 왼쪽에서 오른쪽으로 흘러가며 나타났다 사라지고, 몸은 좌우로 살짝 기울어진다 (도는 모양 없음 — 강화 정령의 도는 고리와 헷갈리지 않게)
    x.rotate(Math.sin(T * 1.8) * 0.09);
    x.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const ph = (T * 0.55 + i * 0.33) % 1, y0 = -11 + i * 11 + (i === 1 ? 0 : Math.sin(T * 1.3 + i) * 1.2);
      const x0 = -28 + ph * 14, len = 28 + (i === 1 ? 6 : 0);
      x.strokeStyle = 'rgba(190,255,235,' + (Math.sin(ph * Math.PI) * 0.75).toFixed(3) + ')';
      x.lineWidth = i === 1 ? 2.4 : 1.7;
      x.beginPath();
      for (let s = 0; s <= 14; s++) { const u = s / 14, X = x0 + u * len, Y = y0 + Math.sin(u * 5.5 - T * 4 + i * 1.7) * 2.4 * Math.sin(u * Math.PI); s ? x.lineTo(X, Y) : x.moveTo(X, Y); }
      if (i === 1) { const ex = x0 + len; x.quadraticCurveTo(ex + 6, y0 - 1, ex + 4, y0 - 5); x.quadraticCurveTo(ex + 1, y0 - 7, ex - 1, y0 - 4); }
      x.stroke();
    }
    disc(x, 19, [[0, 'rgba(240,255,250,1)'], [0.4, 'rgba(160,255,225,0.6)'], [1, 'rgba(100,220,200,0)']]);
  } else if (k === 'bolt') {
    const f = 0.92 + 0.16 * Math.abs(Math.sin(T * 23) * Math.sin(T * 7));
    disc(x, 22 * f, [[0, 'rgba(255,255,240,0.9)'], [0.35, 'rgba(255,235,130,0.7)'], [1, 'rgba(170,110,255,0)']]);
    x.save(); x.scale(f, f);
    const pts = [[5, -19], [-11, 3], [-1.5, 3], [-6, 19], [12, -5], [2, -5], [8, -19]];
    x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath();
    x.lineJoin = 'round'; x.strokeStyle = 'rgba(180,130,255,0.55)'; x.lineWidth = 5; x.stroke();
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = 'rgba(255,248,190,0.97)'; x.fill();
    x.strokeStyle = 'rgba(255,210,60,0.9)'; x.lineWidth = 1.6; x.stroke();
    x.restore();
    x.globalCompositeOperation = 'lighter';
    const ph = Math.floor(T * 5) % 7;
    if (ph === 0 || ph === 3) {
      const a = (Math.floor(T * 5) * 2.4) % PI2;
      x.strokeStyle = 'rgba(255,250,210,0.9)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
      x.lineTo(Math.cos(a + 0.25) * 20, Math.sin(a + 0.25) * 20); x.lineTo(Math.cos(a - 0.1) * 25, Math.sin(a - 0.1) * 25); x.stroke();
    }
    eyeY = -2; eyeGap = 8;
  } else if (k === 'leaf') {
    disc(x, 20, [[0, 'rgba(230,255,200,1)'], [0.4, 'rgba(130,220,100,0.85)'], [1, 'rgba(60,160,60,0)']]);
    x.globalCompositeOperation = 'source-over';
    x.strokeStyle = '#5FAE4E'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -12); x.lineTo(0, -19); x.stroke();
    x.fillStyle = '#7BD36A'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(s * 5, -20, 5, 2.5, s * 0.6, 0, PI2); x.fill(); }
    const a = T * 1.5;
    x.save(); x.translate(Math.cos(a) * 20, Math.sin(a) * 8); x.rotate(a); x.fillStyle = 'rgba(120,210,90,0.9)'; x.beginPath(); x.ellipse(0, 0, 5, 2.2, 0, 0, PI2); x.fill(); x.restore();
  } else if (k === 'earth') {
    disc(x, 30, [[0, 'rgba(230,160,80,0.25)'], [1, 'rgba(230,160,80,0)']]);
    x.globalCompositeOperation = 'source-over';
    const bob = Math.sin(T * 1.3) * 0.6;
    const orb = [0, 1].map(i => { const a = T * 1.2 + i * Math.PI; return { a, X: Math.cos(a) * 25, Y: Math.sin(a) * 7 + 5 }; });
    const stone = (o, i) => { x.save(); x.translate(o.X, o.Y); x.rotate(o.a * 1.5); x.fillStyle = i ? 'rgba(176,122,70,0.9)' : 'rgba(140,92,50,0.9)'; x.beginPath(); x.moveTo(-4, -2); x.lineTo(-1, -4); x.lineTo(4, -1.5); x.lineTo(3, 3.5); x.lineTo(-3, 3.5); x.closePath(); x.fill(); x.restore(); };
    orb.forEach((o, i) => { if (Math.sin(o.a) < 0) stone(o, i); });
    x.save(); x.translate(0, bob); x.scale(0.72, 0.72);
    x.beginPath(); ROCK.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath();
    x.fillStyle = rg(x, 33, [[0, 'rgba(214,160,100,1)'], [0.55, 'rgba(160,108,60,0.95)'], [0.82, 'rgba(122,78,40,0.55)'], [1, 'rgba(110,70,36,0)']], -6, -8); x.fill();
    x.fillStyle = 'rgba(124,184,90,0.75)'; x.beginPath(); x.ellipse(-7, -24, 11, 4.5, -0.2, 0, PI2); x.fill(); x.beginPath(); x.ellipse(8, -25, 6, 3.5, 0.3, 0, PI2); x.fill();
    x.strokeStyle = 'rgba(70,40,18,0.45)'; x.lineWidth = 2; x.lineCap = 'round';
    x.beginPath(); x.moveTo(17, -12); x.lineTo(11, -5); x.lineTo(16, 3); x.moveTo(-20, 8); x.lineTo(-13, 14); x.stroke();
    x.fillStyle = 'rgba(255,235,200,0.35)'; x.beginPath(); x.ellipse(-13, -12, 6, 3.5, -0.6, 0, PI2); x.fill();
    x.restore();
    orb.forEach((o, i) => { if (Math.sin(o.a) >= 0) stone(o, i); });
    eyeY = -1 + bob;
  } else if (k === 'light') {
    for (let i = 0; i < 6; i++) {
      const a = T * 0.6 + i * Math.PI / 3, L = 24 + 4 * Math.sin(T * 2 + i);
      x.fillStyle = 'rgba(255,240,180,0.16)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a - 0.12) * L, Math.sin(a - 0.12) * L); x.lineTo(Math.cos(a + 0.12) * L, Math.sin(a + 0.12) * L); x.closePath(); x.fill();
    }
    disc(x, 19, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,245,200,0.9)'], [1, 'rgba(255,220,130,0)']]);
  } else if (k === 'dark') {
    disc(x, 27, [[0, 'rgba(110,50,180,0.45)'], [0.4, 'rgba(90,40,160,0.2)'], [1, 'rgba(60,20,120,0)']]);
    for (let i = 0; i < 3; i++) { const a = T * 2 + i * 2.09, r = 22 - ((T * 14 + i * 5) % 14); x.fillStyle = 'rgba(205,160,255,0.8)'; x.beginPath(); x.arc(Math.cos(a) * r, Math.sin(a) * r * 0.7, 1.6, 0, PI2); x.fill(); }
    x.globalCompositeOperation = 'source-over';
    disc(x, 18, [[0, 'rgba(0,0,0,1)'], [0.4, 'rgba(18,6,36,0.95)'], [1, 'rgba(90,40,150,0)']]);
  } else if (k === 'heart') {
    const ph = (T * 1.25) % 1, beat = Math.exp(-Math.pow((ph - 0.1) / 0.05, 2)) + 0.6 * Math.exp(-Math.pow((ph - 0.28) / 0.05, 2));
    const s = 15 * (1 + beat * 0.08);
    disc(x, 30, [[0, 'rgba(255,110,170,0.4)'], [1, 'rgba(255,110,170,0)']]);
    x.globalCompositeOperation = 'source-over';
    heartPath(x, 0, 1, s);
    x.fillStyle = rg(x, s * 1.35, [[0, 'rgba(255,236,244,1)'], [0.45, 'rgba(255,135,182,0.95)'], [0.78, 'rgba(255,95,155,0.5)'], [1, 'rgba(255,80,145,0)']], -3, -4); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(-8, -8, 3.5, 2, -0.7, 0, PI2); x.fill();
    x.fillStyle = 'rgba(255,90,140,0.5)'; for (const sd of [-1, 1]) { x.beginPath(); x.ellipse(sd * 10, 4, 3, 1.8, 0, 0, PI2); x.fill(); }
    const fp = (T * 0.6) % 1;
    x.globalAlpha = Math.sin(fp * Math.PI) * 0.9; x.fillStyle = 'rgba(255,160,200,1)'; heartPath(x, 14 + Math.sin(T * 3) * 2, -8 - fp * 16, 3.2); x.fill(); x.globalAlpha = 1;
    eyeY = -1; eyeGap = 5.5;
  } else if (k === 'orb') {
    disc(x, 28, [[0, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
    const cols = ['255,150,50', '110,185,255', '170,255,230', '255,240,150', '120,220,90', '190,135,80', '255,245,200', '190,140,255', '255,130,180'];
    cols.forEach((c, i) => { const a = T * 2.2 + i * PI2 / 9; x.fillStyle = 'rgba(' + c + ',0.95)'; x.beginPath(); x.arc(Math.cos(a) * 17, Math.sin(a) * 17, 3.2, 0, PI2); x.fill(); });
    disc(x, 15, [[0, 'rgba(255,255,255,1)'], [0.6, 'rgba(240,230,255,0.85)'], [1, 'rgba(200,180,255,0)']]);
  }
  x.globalCompositeOperation = 'source-over';
  const bl = ((T * 60) % 220) < 6;
  x.fillStyle = EYE[k];
  for (const s of [-1, 1]) { x.beginPath(); x.ellipse(s * eyeGap + lx, eyeY + ly, 2.8, bl ? 0.8 : 4.2, 0, 0, PI2); x.fill(); }
  x.strokeStyle = EYE[k]; x.lineWidth = 1.6; x.lineCap = 'round';
  x.beginPath(); x.arc(lx, eyeY + 4.5 + ly, 2.6, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
  if (sp === 'line') lineMark(x, k, T);
  x.restore();
}

const api = { draw, heartPath, PC, EYE, artReady, onArt };
export default api;
export { draw, heartPath, PC, EYE, artReady, onArt };
