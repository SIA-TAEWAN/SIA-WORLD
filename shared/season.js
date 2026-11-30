// 12월 꾸미기: 12월 1일~31일(한국 시간)에만 켜진다. 새 그림 없이 코드로 그리는 눈 · 산타 모자 · 사탕 지팡이 줄무늬만 쓴다.
// 게임 규칙 · 점수와는 상관없다. ?xmas=1 / ?xmas=0 이면 날짜와 상관없이 켜고 끈다 (미리보기 · 시험).
// 파는 테마(팡팡 · 블록의 '크리스마스')와는 따로다 — 그 테마는 언제든 사고 계속 쓴다.

const PI2 = Math.PI * 2;

/** 지금 12월인가 (한국 시간) */
export function isXmas(now = Date.now()) {
  try {
    const q = new URLSearchParams(location.search).get('xmas');
    if (q === '1') return true;
    if (q === '0') return false;
  } catch { /* 주소를 못 읽으면 날짜로 */ }
  return new Date(now + 9 * 3600e3).getUTCMonth() === 11;
}

/** 캔버스에 내리는 눈 (W×H 안, T 초). n 송이 */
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
 * 화면 전체에 내리는 눈 (맨 위에 얹는 캔버스, 누르기는 아래로 통과).
 * 움직임 줄이기 설정이면 내리지 않고 몇 송이만 멈춰 있다. 탭이 숨으면 쉰다. 돌려받은 함수로 끈다.
 * when: 있으면 매 프레임 물어서 true 일 때만 보인다 (예: 메뉴 화면일 때만 — 싸우는 화면에서는 적 탄과 헷갈리지 않게 끈다)
 * @param {{ zIndex?: number, density?: number, when?: (() => boolean) | null }} [opts]
 * @returns {() => void}
 */
export function mountSnow({ zIndex = 50, density = 1, when = null } = {}) {
  if (typeof document === 'undefined') return () => {};
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.className = 'season-snow';
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:' + zIndex;
  document.body.appendChild(cv);
  const x = cv.getContext('2d');
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, flakes = [], raf = 0, last = 0;
  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(140, (W * H) / 9000) * density * (still ? 0.4 : 1));
    flakes = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.2, v: 0.3 + Math.random() * 0.7, p: Math.random() * PI2 }));
  };
  const draw = () => {
    x.clearRect(0, 0, W, H);
    // 밝은 하늘에서도 보이게 옅은 파란 테두리
    x.fillStyle = 'rgba(255,255,255,0.95)'; x.strokeStyle = 'rgba(90,130,190,0.45)'; x.lineWidth = 1;
    for (const f of flakes) { x.beginPath(); x.arc(f.x, f.y, f.r + 0.6, 0, PI2); x.fill(); x.stroke(); }
  };
  let shown = true;
  const gate = () => {
    if (!when) return true;
    let on = false;
    try { on = !!when(); } catch { on = false; }
    if (on !== shown) { shown = on; cv.style.display = on ? '' : 'none'; }
    return on;
  };
  const tick = (t) => {
    const k = last ? Math.min(3, (t - last) / 16.7) : 1; last = t;
    if (!gate()) { raf = requestAnimationFrame(tick); return; }
    for (const f of flakes) {
      f.p += 0.02 * k; f.y += f.v * k; f.x += Math.sin(f.p) * 0.35 * k;
      if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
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

/** 사탕 지팡이 줄무늬 (CSS 배경 값) */
export const CANDY_STRIPE = 'repeating-linear-gradient(-45deg,#e0303a 0 8px,#ffffff 8px 16px)';
