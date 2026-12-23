/**
 * 카드 게임 연출 공용 값 · 이펙트 (맞고 · 포커 · 홀덤 · 블랙잭 · 룰렛).
 * 네 카지노 게임의 타이밍과 이펙트 세기가 같은 느낌이 나도록 숫자는 모두 여기(FX)에 모은다.
 * 이펙트는 화면 위 얇은 층(#fx-layer)에 미리 만들어 둔 조각을 다시 쓴다 (저사양 폰에서 끊기지 않게: 한 번에 만드는 수 제한,
 * transform · opacity 만 움직인다). 움직임 줄이기 설정이면 아무것도 하지 않는다.
 */

export const FX = {
  // ── 카드 ──
  /** 처음 나눠 줄 때 한 장씩 (장당 0.3초) */
  DEAL_GAP: 300,
  /** 판 도중 한 사람에게 한 장 (히트 · 딜러 카드 등): 따라 볼 수 있게 조금 더 */
  DEAL_GAP_SLOW: 650,
  /** 홀덤 올인 뒤 남은 공용 카드: 한 장씩 뜸을 들인다 */
  RUNOUT_GAP: 1100,
  /** 카드 받기 (덱에서 날아와 착지) */
  SLIDE_MS: 420,
  /** 카드 뒤집기 */
  FLIP_MS: 360,
  /** 카드 이동 (패 내기 · 가져가기 · 스플릿) */
  MOVE_MS: 560,
  /** 카드만 오가는 사건(말풍선 없음)이 이어질 때 다음 사건까지: 한 장씩 차례로 날아가게 (앞 카드가 다 내려앉기를 기다리지 않는다) */
  CARD_STEP_MS: 300,
  // ── 행동 ──
  /** AI · 딜러 행동 말풍선 사이 */
  AI_GAP: 850,
  /** 사람 행동 말풍선 뒤 (바로 이어지는 AI 말풍선과 겹치지 않게) */
  HUMAN_GAP: 600,
  /** 바로 다음이 내 차례일 때 AI 말풍선 간격 상한 (기다리지 않게 하되 읽을 수는 있게) */
  MY_TURN_GAP: 650,
  /** 승패 · 정산 걸음 사이 (기본) */
  AFTER_GAP: 800,
  /** 쉬는 시간 배율 (클수록 천천히. 카드가 움직이는 시간은 그대로) */
  PACE: 1.15,
  /** 말풍선이 보이는 시간 (style.css say-pop 과 같다) */
  SAY_MS: 1500,
  /** '새 판 시작!' 알약 */
  BANNER_MS: 1500,
  /** 칩 이동 · 여러 개일 때 간격 */
  CHIP_FLY_MS: 520,
  CHIP_FLY_GAP: 70,
  // ── 결과 ──
  /** 승패 말풍선이 적어도 이만큼 보인 뒤에 결과 창 */
  RESULT_MIN_MS: 2000,
  /** 자동 시작: 결과 창이 저절로 닫히기까지 */
  RESULT_AUTO_MS: 2500,
  /** 결과 창이 뜬 직후에는 탭으로 닫지 않는다 (앞서 누르던 손가락에 바로 넘어가지 않게) */
  RESULT_TAP_GUARD_MS: 600,
  /** 컷인 하나 (style.css cutin 1.2초 + 여유) */
  CUTIN_MS: 1300,
  /** 칩 숫자가 올라가거나 내려가는 시간 */
  COUNT_MS: 700,
  // ── 이펙트 세기 ──
  /** 단계별 파티클 수 (한 번에) */
  BURST: { win: 12, big: 20, jackpot: 28 } as Record<FxLevel, number>,
  /** 미리 만들어 두는 파티클 수 (모자라면 그만큼만 쓴다) */
  POOL: 56,
} as const;

/** 이펙트 세기: 승리 · 큰 승리(블랙잭 · 큰 족보 · 올인 승리) · 잭팟(아주 큰 배당 · 로열) */
export type FxLevel = 'win' | 'big' | 'jackpot';

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let layer: HTMLElement | null = null;
const free: HTMLElement[] = [];
let ringEl: HTMLElement | null = null;
let flashEl: HTMLElement | null = null;
let dimEl: HTMLElement | null = null;

function ensureLayer(): HTMLElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.id = 'fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  free.length = 0;
  for (let i = 0; i < FX.POOL; i++) {
    const p = document.createElement('i');
    p.className = 'fx-p';
    layer.append(p);
    free.push(p);
  }
  ringEl = document.createElement('b');
  ringEl.className = 'fx-ring';
  flashEl = document.createElement('b');
  flashEl.className = 'fx-flash';
  dimEl = document.createElement('b');
  dimEl.className = 'fx-dim';
  layer.append(ringEl, flashEl, dimEl);
  return layer;
}

/** 파티클 모양: 별 · 반짝 · 색종이 (DESIGN.md '승리 = 별·색종이') */
const SHAPES = ['★', '✦', '', '★', ''];
const COLORS = ['var(--primary)', 'var(--pink)', 'var(--sky-top)', 'var(--win)', 'var(--accent)'];

/** 화면 좌표 (x, y) 에서 별 · 색종이가 터진다 */
export function burst(x: number, y: number, level: FxLevel = 'win') {
  if (reduced() || typeof document === 'undefined') return;
  ensureLayer();
  const n = Math.min(FX.BURST[level], free.length);
  const reach = level === 'jackpot' ? 170 : level === 'big' ? 140 : 105;
  for (let i = 0; i < n; i++) {
    const p = free.pop()!;
    const shape = SHAPES[i % SHAPES.length];
    p.textContent = shape;
    p.className = shape ? 'fx-p star' : 'fx-p bit';
    p.style.color = COLORS[i % COLORS.length];
    p.style.background = shape ? '' : COLORS[(i + 2) % COLORS.length];
    // 고르게 퍼지되 조금씩 흔들리게 (매번 같은 모양이 아니게)
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const d = reach * (0.55 + Math.random() * 0.45);
    const dx = Math.cos(a) * d;
    const dy = Math.sin(a) * d - reach * 0.25;
    const rot = (Math.random() - 0.5) * 540;
    const s = shape ? 0.8 + Math.random() * 0.6 : 0.7 + Math.random() * 0.5;
    p.style.display = 'block';
    const anim = p.animate(
      [
        { transform: `translate(${x}px, ${y}px) scale(0.2) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x + dx * 0.8}px, ${y + dy * 0.8}px) scale(${s}) rotate(${rot * 0.7}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x + dx}px, ${y + dy + reach * 0.45}px) scale(${s * 0.8}) rotate(${rot}deg)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 300, easing: 'cubic-bezier(.2,.7,.3,1)', delay: Math.random() * 80, fill: 'both' },
    );
    // 끝나면 조각을 숨기고 다시 쓸 수 있게 돌려놓는다 (cancel 이 fill 로 남은 애니메이션도 지운다)
    anim.oncancel = () => {
      p.style.display = 'none';
      if (!free.includes(p)) free.push(p);
    };
    anim.onfinish = () => anim.cancel();
  }
}

/** 강조 빛: (x, y) 에서 퍼지는 노란 고리 */
export function ring(x: number, y: number, size = 160) {
  if (reduced() || typeof document === 'undefined') return;
  ensureLayer();
  const r = ringEl!;
  r.style.width = r.style.height = `${size}px`;
  r.animate(
    [
      { transform: `translate(${x - size / 2}px, ${y - size / 2}px) scale(0.3)`, opacity: 0.95 },
      { transform: `translate(${x - size / 2}px, ${y - size / 2}px) scale(1.6)`, opacity: 0 },
    ],
    { duration: 650, easing: 'ease-out', fill: 'both' },
  );
}

/** 화면 전체가 살짝 밝아졌다 돌아온다 (과하지 않게: 가장 밝을 때 0.35) */
export function flash(strength = 0.35) {
  if (reduced() || typeof document === 'undefined') return;
  ensureLayer();
  flashEl!.animate([{ opacity: 0 }, { opacity: strength, offset: 0.25 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' });
}

/** 살짝 흔들기 (잭팟만, 4px 이하) */
export function shake(el: HTMLElement | null, px = 4) {
  if (!el || reduced()) return;
  el.animate(
    [
      { transform: 'translate(0, 0)' },
      { transform: `translate(${-px}px, ${px * 0.5}px)` },
      { transform: `translate(${px}px, ${-px * 0.5}px)` },
      { transform: `translate(${-px * 0.6}px, 0)` },
      { transform: `translate(${px * 0.4}px, 0)` },
      { transform: 'translate(0, 0)' },
    ],
    { duration: 300, easing: 'ease-out' },
  );
}

/**
 * 중요한 순간 한 번: 세기에 따라 파티클 + 고리(승리는 작게) → (큰 승리부터) 번쩍 → (잭팟) 흔들기.
 * 네 게임이 같은 세기 단계를 쓴다 (승리 · 블랙잭 · 큰 족보 · 잭팟 · 룰렛 당첨)
 */
export function celebrate(x: number, y: number, level: FxLevel = 'win', shakeEl: HTMLElement | null = null) {
  burst(x, y, level);
  // 보통 승리도 작은 고리 하나 (번쩍 · 흔들기는 큰 승리부터: 단계가 눈에 구분되게)
  ring(x, y, level === 'jackpot' ? 240 : level === 'big' ? 180 : 110);
  if (level === 'win') return;
  flash(level === 'jackpot' ? 0.35 : 0.22);
  if (level === 'jackpot') shake(shakeEl);
}

/**
 * 진 판: 화면이 아주 잠깐 살짝 어두워지고 판이 조금 내려앉았다 돌아온다 (벌주는 느낌 없이 가볍게. 흔들지 않는다)
 */
export function sigh(el: HTMLElement | null = null) {
  if (reduced() || typeof document === 'undefined') return;
  ensureLayer();
  dimEl!.animate([{ opacity: 0 }, { opacity: 0.2, offset: 0.3 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
  el?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(3px)', offset: 0.35 }, { transform: 'translateY(0)' }], { duration: 420, easing: 'ease-out' });
}

/** 요소의 화면 가운데 */
export function centerOf(el: Element | null): { x: number; y: number } {
  if (!el) return { x: innerWidth / 2, y: innerHeight / 2 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** 칩 숫자 세기: 요소의 숫자가 from → to 로 COUNT_MS 동안 올라가거나 내려간다 (render 가 글자를 만든다). 진행 중이면 이어서 */
const counting = new WeakMap<HTMLElement, { raf: number; value: number }>();
/** 세던 숫자를 멈춘다 (그 자리에 다른 글자를 쓸 때) */
export function stopCount(el: HTMLElement) {
  const prev = counting.get(el);
  if (prev) cancelAnimationFrame(prev.raf);
  counting.delete(el);
  el.classList.remove('count-up', 'count-down');
}

export function countTo(el: HTMLElement, from: number, to: number, render: (n: number) => string, ms: number = FX.COUNT_MS) {
  const prev = counting.get(el);
  if (prev) cancelAnimationFrame(prev.raf);
  const start = prev ? prev.value : from;
  if (reduced() || start === to || !Number.isFinite(start) || !Number.isFinite(to)) {
    counting.delete(el);
    el.classList.remove('count-up', 'count-down');
    el.textContent = render(to);
    return;
  }
  const t0 = performance.now();
  const rec = { raf: 0, value: start };
  counting.set(el, rec);
  el.classList.toggle('count-up', to > start);
  el.classList.toggle('count-down', to < start);
  const step = (now: number) => {
    // rAF 의 시각은 그 프레임의 시작이라 t0 보다 앞설 수 있다 → 0 아래로 내려가지 않게 (숫자가 거꾸로 튀지 않게)
    const p = Math.max(0, Math.min(1, (now - t0) / ms));
    const e = 1 - Math.pow(1 - p, 3);
    rec.value = Math.round(start + (to - start) * e);
    el.textContent = render(rec.value);
    if (p < 1 && el.isConnected) rec.raf = requestAnimationFrame(step);
    else {
      counting.delete(el);
      el.textContent = render(to);
      el.classList.remove('count-up', 'count-down');
    }
  };
  rec.raf = requestAnimationFrame(step);
}
