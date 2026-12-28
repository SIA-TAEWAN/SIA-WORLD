/**
 * 알바 미니게임 4가지 (한 판 10 ~ 30초). 점수 0 ~ 100 을 돌려준다 (그만두면 null).
 * 음식 · 물건 · 상자는 SpriteCook 아이콘 (src/art/food-<n> · goods-<n> · box, art/build.py). 못 불러오면 이모지 · 코드 그림.
 */
import { MINIGAME_NAMES, type MiniGame } from '../../../../supabase/functions/_shared/openvillage/data.ts';
import { ownArt } from './art';
import { bump, calm, countTo } from './fx';

const FOODS = ['🍙', '🍜', '🥟', '🍡', '🍶', '🍵', '🍪', '🥐', '🍰', '🍱', '🍢', '🫓'];
const GOODS: [string, number][] = [['🥛', 1200], ['🍞', 2500], ['🍎', 800], ['🧃', 1500], ['🍫', 1000], ['🥚', 3000], ['🧻', 4000], ['🍜', 900]];

/** 이모지 → 아이콘 그림 (FOODS · GOODS 순서 = 시트 칸 순서). 그림이 없거나 못 불러오면 이모지 그대로 */
const FOOD_ICON: Record<string, string | null> = Object.fromEntries(FOODS.map((f, i) => [f, ownArt(`food-${i}`)]));
const GOODS_ICON: Record<string, string | null> = Object.fromEntries(GOODS.map(([g], i) => [g, ownArt(`goods-${i}`)]));
const ico = (e: string, from = FOOD_ICON) => (from[e] ? `<img class="mg-ico" src="${from[e]}" alt="${e}" onerror="this.replaceWith(this.alt)" />` : e);

const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** sfx: 효과음 (shared/sound.js 의 이름 — 못 불러왔으면 아무 일도 없다) */
export function playMinigame(kind: MiniGame, shopName: string, sfx: (name: string) => void = () => undefined): Promise<number | null> {
  return new Promise((done) => {
    const wrap = document.createElement('div');
    wrap.className = 'mg-wrap';
    wrap.innerHTML = `<div class="mg"><div class="mg-head"><b>${MINIGAME_NAMES[kind]}</b><small>${shopName} 알바</small><button class="x" aria-label="그만두기">✕</button></div>
      <div class="mg-info"></div><div class="mg-body"></div></div>`;
    (document.querySelector('#stage') ?? document.body).appendChild(wrap);
    const info = wrap.querySelector<HTMLElement>('.mg-info')!;
    const body = wrap.querySelector<HTMLElement>('.mg-body')!;
    let over = false;
    const cleanups: (() => void)[] = [];
    const finish = (score: number | null) => {
      if (over) return;
      over = true;
      cleanups.forEach((f) => f());
      if (score === null) {
        wrap.remove();
        return done(null);
      }
      const s = Math.max(0, Math.min(100, Math.round(score)));
      info.textContent = '';
      body.innerHTML = `<div class="mg-result"><div class="big">0점</div><p>${s >= 80 ? '최고의 알바생!' : s >= 50 ? '수고했어요!' : '다음엔 더 잘할 거예요'}</p><button class="btn primary" id="mgOk">품삯 받기</button></div>`;
      // 점수: 세어 올린다 (화면만)
      countTo(body.querySelector<HTMLElement>('.big')!, 0, s, (n) => `${Math.round(n)}점`, 700);
      sfx(s >= 50 ? 'goal' : 'rankShow');
      body.querySelector('#mgOk')!.addEventListener('click', () => {
        wrap.remove();
        done(s);
      });
    };
    // 결과가 나온 뒤의 ✕ 는 [품삯 받기]와 같다 (그만두기로 두면 눌러도 아무 일이 없다)
    wrap.querySelector('.x')!.addEventListener('click', () => (over ? wrap.querySelector<HTMLButtonElement>('#mgOk')?.click() : finish(null)));
    const ctx = { info, body, finish, sfx, onClean: (f: () => void) => cleanups.push(f) };
    ({ order, checkout, stack, timing })[kind](ctx);
  });
}

interface Ctx {
  info: HTMLElement;
  body: HTMLElement;
  finish: (score: number | null) => void;
  sfx: (name: string) => void;
  onClean: (f: () => void) => void;
}

/** 주문 맞추기: 손님 주문 3개를 순서대로 누르기 × 3명, 20초 */
function order(c: Ctx) {
  let round = 0, good = 0, total = 0, left = 20;
  const timer = setInterval(() => {
    left -= 1;
    if (left <= 0) c.finish((good / Math.max(9, total)) * 100);
    else drawInfo();
  }, 1000);
  // 마지막 주문을 맞힌 순간 시간이 다 되면, 늦게 온 next 가 결과 화면을 지우지 않게 같이 멈춘다
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  c.onClean(() => {
    clearInterval(timer);
    clearTimeout(nextTimer);
  });
  let want: string[] = [];
  let got = 0;
  // 처음 하는 사람도 알게: 무엇을 누르는지까지
  const drawInfo = () => (c.info.textContent = `손님 ${round + 1}/3 · 위 주문을 왼쪽부터 골라요 · ${left}초`);
  const next = () => {
    if (round >= 3) return c.finish(Math.min(100, (good / 9) * 100 + left * 1.5));
    want = shuffle([...FOODS]).slice(0, 3);
    got = 0;
    const opts = shuffle([...want, ...shuffle(FOODS.filter((f) => !want.includes(f))).slice(0, 5)]);
    c.body.innerHTML = `<div class="mg-order">${want.map((f, i) => `<span data-i="${i}">${ico(f)}</span>`).join('')}</div>
      <div class="mg-grid">${opts.map((f) => `<button class="mg-cell" data-f="${f}">${ico(f)}</button>`).join('')}</div>`;
    drawInfo();
    c.body.querySelectorAll<HTMLButtonElement>('.mg-cell').forEach((b) =>
      b.addEventListener('click', () => {
        total += 1;
        if (b.dataset.f === want[got]) {
          good += 1;
          const slot = c.body.querySelector(`.mg-order [data-i="${got}"]`);
          slot?.classList.add('ok');
          bump(slot, 'fx-good');
          bump(b, 'fx-good');
          c.sfx('pangPop');
          got += 1;
          b.disabled = true;
          if (got >= 3) {
            round += 1;
            nextTimer = setTimeout(next, 250);
          }
        } else {
          b.classList.add('bad');
          bump(b, 'fx-shake');
          c.sfx('pangNope');
        }
      }),
    );
  };
  next();
}

/** 계산대: 물건값을 더해 맞는 합계 고르기 × 4번 */
function checkout(c: Ctx) {
  let round = 0, good = 0;
  const next = () => {
    if (round >= 4) return c.finish((good / 4) * 100);
    const items = shuffle([...GOODS]).slice(0, 2 + (round > 1 ? 1 : 0));
    const sum = items.reduce((a, [, p]) => a + p, 0);
    const wrong = new Set<number>();
    while (wrong.size < 3) {
      const d = pick([-1000, -500, -200, 200, 500, 1000, 300, -300]);
      if (sum + d > 0) wrong.add(sum + d);
    }
    const opts = shuffle([sum, ...wrong]);
    let answered = false;
    c.info.textContent = `손님 ${round + 1}/4 · 합계를 골라요`;
    c.body.innerHTML = `<div class="mg-receipt">${items.map(([e, p]) => `<div>${ico(e, GOODS_ICON)}<span>${p.toLocaleString()}원</span></div>`).join('')}</div>
      <div class="mg-opts">${opts.map((v) => `<button class="btn" data-v="${v}">${v.toLocaleString()}원</button>`).join('')}</div>`;
    c.body.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) =>
      b.addEventListener('click', () => {
        // 한 손님에 한 번만 (빠르게 두 번 누르면 다음 손님을 건너뛰었다)
        if (answered) return;
        answered = true;
        if (Number(b.dataset.v) === sum) {
          good += 1;
          b.classList.add('ok');
          bump(b, 'fx-good');
          c.sfx('coin');
        } else {
          b.classList.add('bad');
          bump(b, 'fx-shake');
          c.sfx('pangNope');
        }
        round += 1;
        setTimeout(next, 350);
      }),
    );
  };
  next();
}

/** 상자 쌓기: 좌우로 움직이는 상자를 눌러 떨어뜨리기 × 6개. 아래 상자와 겹친 만큼 점수 */
function stack(c: Ctx) {
  c.body.innerHTML = '<canvas class="mg-canvas" width="300" height="360"></canvas><p class="mg-tip">눌러서 상자를 떨어뜨려요</p>';
  const cv = c.body.querySelector('canvas')!;
  const g = cv.getContext('2d')!;
  const W = 300, BOX = 34, START = 90;
  // 색은 shared/theme.css 의 값 (캔버스라 변수를 읽어 온다)
  const css = getComputedStyle(document.documentElement);
  const tok = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const COL = { bg: tok('--track', '#EEE2C8'), moving: tok('--primary-light', '#FFE066'), box: tok('--charge-crate', '#D9A05B'), line: tok('--outline', '#2A1A10') };
  const placed: { x: number; w: number }[] = [{ x: (W - START) / 2, w: START }];
  let x = 0, dir = 1, speed = 2.2, score = 0, raf = 0;
  /** 방금 내려앉은 상자의 움직임 (화면만): 시작 시각 · 잘 맞았나 */
  let landAt = 0, landGood = false;
  const still = calm();
  const step = () => {
    const w = placed[placed.length - 1].w;
    x += dir * speed;
    if (x < 0 || x + w > W) dir *= -1;
    g.clearRect(0, 0, W, 360);
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, W, 360);
    const k = still || !landAt ? 1 : Math.min(1, (performance.now() - landAt) / 260);
    placed.forEach((p, i) => {
      const by = 360 - (i + 1) * BOX;
      if (i !== placed.length - 1 || k >= 1 || i === 0) return box(p.x, by, p.w);
      // 내려앉기: 위에서 떨어져 눌렸다가 펴진다 + 양옆 먼지
      const drop = (1 - Math.min(1, k / 0.35)) * 12;
      const sq = k < 0.35 ? 0 : Math.sin(((k - 0.35) / 0.65) * Math.PI) * 0.22 * (1 - k);
      g.save();
      g.translate(p.x + p.w / 2, by + BOX - 2);
      g.scale(1 + sq, 1 - sq);
      g.translate(-(p.x + p.w / 2), -(by + BOX - 2));
      box(p.x, by - drop, p.w);
      g.restore();
      if (k > 0.3) {
        const d = (k - 0.3) / 0.7;
        g.fillStyle = landGood ? `rgba(255, 224, 102, ${0.9 * (1 - d)})` : `rgba(255, 255, 255, ${0.8 * (1 - d)})`;
        for (const side of [-1, 1]) {
          g.beginPath();
          g.arc(p.x + p.w / 2 + side * (p.w / 2 + d * 14), by + BOX - 4 - d * 6, 4 * (1 - d) + 1, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
    box(x, 360 - (placed.length + 1) * BOX - 10, w, true);
    raf = requestAnimationFrame(step);
  };
  // 상자 그림: 폭에 맞춰 상자를 나란히 (잘린 폭은 그만큼만 보이게). 못 불러오면 색 칸
  const boxImg = new Image();
  const boxUrl = ownArt('box');
  if (boxUrl) boxImg.src = boxUrl;
  const box = (bx: number, by: number, bw: number, moving = false) => {
    g.fillStyle = moving ? COL.moving : COL.box;
    g.strokeStyle = COL.line;
    g.lineWidth = 2;
    g.fillRect(bx, by, bw, BOX - 2);
    if (boxImg.complete && boxImg.naturalWidth) {
      g.save();
      g.beginPath();
      g.rect(bx, by, bw, BOX - 2);
      g.clip();
      if (moving) g.globalAlpha = 0.92;
      for (let x0 = bx; x0 < bx + bw; x0 += BOX - 2) g.drawImage(boxImg, x0, by - 1, BOX - 2, BOX);
      g.restore();
    }
    g.strokeRect(bx, by, bw, BOX - 2);
  };
  const drop = () => {
    const last = placed[placed.length - 1];
    const l = Math.max(x, last.x), r = Math.min(x + last.w, last.x + last.w);
    const w = Math.max(0, r - l);
    score += (w / last.w) * (100 / 6);
    if (w <= 4) {
      c.sfx('blockNope');
      return c.finish(score);
    }
    placed.push({ x: l, w });
    landAt = performance.now();
    landGood = w / last.w >= 0.9;
    c.sfx(landGood ? 'blockClear' : 'blockPlace');
    bump(c.info);
    x = 0;
    speed += 0.5;
    c.info.textContent = `${placed.length - 1}/6 쌓음`;
    if (placed.length > 6) c.finish(score);
  };
  c.info.textContent = '0/6 쌓음';
  cv.addEventListener('pointerdown', drop);
  step();
  c.onClean(() => cancelAnimationFrame(raf));
}

/** 타이밍 맞추기: 바늘이 초록 칸에 올 때 누르기 × 5번 */
function timing(c: Ctx) {
  c.body.innerHTML = '<div class="mg-bar"><div class="zone"></div><div class="needle"></div></div><button class="btn primary big" id="mgHit">지금!</button>';
  const bar = c.body.querySelector<HTMLElement>('.mg-bar')!;
  const zone = bar.querySelector<HTMLElement>('.zone')!;
  const needle = bar.querySelector<HTMLElement>('.needle')!;
  let tries = 0, score = 0, pos = 0, dir = 1, speed = 0.9, zl = 40, zw = 18, raf = 0;
  const setZone = () => {
    zw = Math.max(9, 18 - tries * 2);
    zl = 10 + Math.random() * (80 - zw);
    zone.style.left = `${zl}%`;
    zone.style.width = `${zw}%`;
  };
  const step = () => {
    pos += dir * speed;
    if (pos <= 0 || pos >= 100) dir *= -1;
    needle.style.left = `${pos}%`;
    raf = requestAnimationFrame(step);
  };
  setZone();
  const tip = (n: number) => (c.info.textContent = `${n}/5 · 바늘이 초록 칸에 오면 '지금!'`);
  tip(1);
  c.body.querySelector('#mgHit')!.addEventListener('click', () => {
    const mid = zl + zw / 2;
    const off = Math.abs(pos - mid);
    const hit = off <= zw / 2;
    if (hit) score += 20 * (1 - (off / (zw / 2)) * 0.5);
    // 맞음: 초록 테두리 + 통통 · 빗나감: 빨간 테두리 + 흔들
    bar.classList.remove('hit', 'miss');
    bar.classList.add(hit ? 'hit' : 'miss');
    bump(bar, hit ? 'fx-good' : 'fx-shake');
    setTimeout(() => bar.classList.remove('hit', 'miss'), 320);
    c.sfx(hit ? 'pangPop' : 'pangNope');
    tries += 1;
    speed += 0.25;
    if (tries >= 5) return c.finish(score);
    tip(tries + 1);
    setZone();
  });
  step();
  c.onClean(() => cancelAnimationFrame(raf));
}
