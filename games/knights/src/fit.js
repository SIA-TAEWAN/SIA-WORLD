// 아이폰: 화면의 둥근 모서리 · 노치(다이내믹 아일랜드) · 홈 막대에 게임 화면 가장자리가 잘리지 않게, 캔버스를 그만큼 안쪽에 둔다.
// 엔진의 '창 크기에 맞추기' (canvasResizePolicy 2) 는 늘 창 전체를 쓰므로, 아이폰에서는 엔진이 캔버스 크기를 건드리지 않게 하고
// (policy 0: 엔진은 canvas.width · height 를 그대로 따른다) 여기서 자리와 크기를 정한다. 다른 기기는 예전 그대로다.

/** 안전 영역 가운데 쓰는 몫: 옆은 모서리 곡선을 피할 만큼만 (전부 쓰면 화면이 14% 좁아진다), 아래는 홈 막대의 절반, 위는 전부 */
export const SIDE = 0.7;
export const BOTTOM = 0.5;

/** 창 크기와 안전 영역(px) → 캔버스 자리 { left, top, width, height } (CSS px, 정수) */
export function boxFor(w, h, inset) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const left = Math.round(n(inset.left) * SIDE);
  const right = Math.round(n(inset.right) * SIDE);
  const top = Math.round(n(inset.top));
  const bottom = Math.round(n(inset.bottom) * BOTTOM);
  return { left, top, width: Math.max(1, Math.floor(w) - left - right), height: Math.max(1, Math.floor(h) - top - bottom) };
}

/** 아이폰 · 아이패드인가 (아이패드는 맥으로 소개하므로 터치 수로 가린다) */
export function isApple(nav) {
  return /iPhone|iPad|iPod/i.test(nav.userAgent || '') || (/Macintosh/i.test(nav.userAgent || '') && (nav.maxTouchPoints || 0) > 1);
}

/** 지금의 안전 영역 (CSS env 를 읽으려고 안 보이는 칸 하나를 잰다) */
export function readInsets(doc = document) {
  const p = doc.createElement('div');
  p.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;'
    + 'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  doc.body.append(p);
  const s = getComputedStyle(p);
  const out = { top: parseFloat(s.paddingTop), right: parseFloat(s.paddingRight), bottom: parseFloat(s.paddingBottom), left: parseFloat(s.paddingLeft) };
  p.remove();
  return out;
}

/**
 * 캔버스를 안전 영역 안에 맞추고, 창이 바뀔 때마다 다시 맞춘다.
 * insets: 안전 영역을 돌려주는 함수 (시험에서는 정해 둔 값)
 */
export function keepFitted(canvas, insets = () => readInsets()) {
  const fit = () => {
    const b = boxFor(window.innerWidth, window.innerHeight, insets());
    const dpr = window.devicePixelRatio || 1;
    Object.assign(canvas.style, { left: `${b.left}px`, top: `${b.top}px`, right: 'auto', bottom: 'auto', width: `${b.width}px`, height: `${b.height}px` });
    const pw = Math.round(b.width * dpr);
    const ph = Math.round(b.height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
  };
  fit();
  // 아이폰은 돌린 직후에 안전 영역 값이 늦게 바뀐다 → 조금 뒤에 한 번 더
  const later = () => { fit(); setTimeout(fit, 250); setTimeout(fit, 800); };
  window.addEventListener('resize', later);
  window.addEventListener('orientationchange', later);
  return fit;
}
