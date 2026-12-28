// 숫자가 오르는 순간의 연출: 지갑 숫자가 글자만 바뀌지 않고 잠깐 세어 올라가며 통통 튀고, 옆에 '+N' 이 떠오른다.
// 로비(index.html)의 해피코인 · 카드 페이지(cards/index.html)의 칩 · 냥이 쓴다 (출석 · 이벤트 · 상금 · 무료 충전을 받는 순간).
//   countUp(el, from, to, fmt?)   el 의 글자를 from → to 로 0.6초 동안 올린다 (끝나면 정확히 fmt(to)). 돌려받은 함수를 부르면 그 자리에서 멈추고 끝 값을 적는다
//   floatGain(anchor, text)       anchor(누르는 것이어도 된다) 위에 '+N' 알약이 떠올랐다 사라진다 — anchor 자체는 움직이지 않는다 (E2E 가 누를 수 있게, DESIGN.md 10장 6)
//   coinGain(el, from, to, opts?) 위 둘 + 숫자 통통 + 소리 한 번. 오르지 않았으면 글자만 바꾼다
// '움직임 줄이기'(prefers-reduced-motion)면 글자만 바꾼다. 색 · 모양은 shared/theme.css 의 값만 쓴다 (값이 없는 페이지에서는 옆의 기본값).

const STYLE_ID = 'sia-coinpop-style';
const CSS = `
.sia-coin-bump { display: inline-block; animation: sia-coin-bump .45s cubic-bezier(.2, 1.5, .4, 1); }
@keyframes sia-coin-bump { 0% { transform: scale(1); } 40% { transform: scale(1.28); } 100% { transform: scale(1); } }
.sia-coin-float { position: absolute; right: 4px; top: -12px; z-index: 2; pointer-events: none; white-space: nowrap;
  padding: 0 8px; border-radius: var(--radius-pill, 999px); border: var(--line-thin, 2px) solid var(--outline, #2A1A10);
  background: var(--primary, #FFD34D); color: var(--ink, #2A1A10); font-size: 13px; line-height: 1.5;
  animation: sia-coin-float 1.3s ease-out forwards; }
@keyframes sia-coin-float { 0% { transform: translateY(8px) scale(.6); opacity: 0; } 18% { transform: translateY(0) scale(1.1); opacity: 1; }
  30% { transform: translateY(-2px) scale(1); } 75% { opacity: 1; } 100% { transform: translateY(-18px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .sia-coin-bump, .sia-coin-float { animation: none; } .sia-coin-float { display: none; } }
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const plain = (/** @type {number} */ n) => Math.round(n).toLocaleString('ko-KR');

/** 요소마다 돌고 있는 세기 (새로 시작하면 앞의 것을 멈춘다) @type {WeakMap<Element, () => void>} */
const running = new WeakMap();

/**
 * el 의 글자를 from → to 로 올린다 (0.6초, 끝으로 갈수록 천천히).
 * @param {HTMLElement | null} el
 * @param {number} from
 * @param {number} to
 * @param {(n: number) => string} [fmt]
 * @returns {() => void} 멈추기 (끝 값을 적는다)
 */
export function countUp(el, from, to, fmt = plain) {
  if (!el) return () => {};
  running.get(el)?.();
  const done = () => { el.textContent = fmt(to); };
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to || still() || typeof requestAnimationFrame !== 'function') {
    done();
    return () => {};
  }
  const MS = 600;
  const t0 = performance.now();
  let raf = 0;
  let over = false;
  const stop = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    running.delete(el);
    done();
  };
  const step = (/** @type {number} */ now) => {
    if (over) return;
    const t = Math.min(1, (now - t0) / MS);
    if (t >= 1 || !el.isConnected) return stop();
    el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
    raf = requestAnimationFrame(step);
  };
  running.set(el, stop);
  el.textContent = fmt(from);
  raf = requestAnimationFrame(step);
  // 탭이 가려지면 requestAnimationFrame 이 멈춘다: 그때도 끝 값은 적혀 있게
  setTimeout(stop, MS + 400);
  return stop;
}

/**
 * anchor 위에 '+N' 알약을 띄운다 (1.3초 뒤 스스로 사라진다). anchor 의 position 이 static 이면 relative 로 바꾼다.
 * @param {HTMLElement | null} anchor
 * @param {string} text
 */
export function floatGain(anchor, text) {
  if (!anchor || !text || still()) return;
  ensureStyle();
  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';
  anchor.querySelectorAll(':scope > .sia-coin-float').forEach((x) => x.remove());
  const chip = document.createElement('span');
  chip.className = 'sia-coin-float';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = text;
  anchor.append(chip);
  setTimeout(() => chip.remove(), 1400);
}

/**
 * 숫자가 올랐을 때: 세어 올리기 + 통통 + (anchor 가 있으면) '+N' + 소리. 오르지 않았으면(같거나 줄었으면 · 처음이면) 글자만 바꾼다.
 * @param {HTMLElement | null} el 숫자 글자가 든 요소
 * @param {number | null | undefined} from 지금 보이는 값 (모르면 null)
 * @param {number} to
 * @param {{ fmt?: (n: number) => string, anchor?: HTMLElement | null, sound?: (() => void) | null }} [opts]
 * @returns {boolean} 연출을 했나
 */
export function coinGain(el, from, to, opts = {}) {
  const fmt = opts.fmt ?? plain;
  if (!el) return false;
  if (from == null || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    running.get(el)?.();
    el.textContent = fmt(to);
    return false;
  }
  ensureStyle();
  countUp(el, from, to, fmt);
  if (still()) return false;
  el.classList.remove('sia-coin-bump');
  void el.offsetWidth; // 연달아 받아도 다시 튀게
  el.classList.add('sia-coin-bump');
  setTimeout(() => el.classList.remove('sia-coin-bump'), 500);
  floatGain(opts.anchor ?? null, `+${fmt(to - from)}`);
  try { opts.sound?.(); } catch { /* 소리는 없어도 된다 */ }
  return true;
}
