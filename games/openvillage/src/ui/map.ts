/**
 * 땅 그리기 · 끌어서 움직이기 · 두 손가락 · 휠 확대 · 칸 누르기. 위에서 내려다보는 네모 칸 (시아마을처럼 정면 위 시점의 그림을 칸 아래에 붙인다).
 */
import { BUILDING_BY_ID, DECO_BY_ID } from '../../../../supabase/functions/_shared/openvillage/data.ts';
import { ageOf, defOf, decoOf, pendingOf, type Placed, type World } from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { drawBuilding, drawDeco, drawRoad, drawSite } from './art';

export interface MapView {
  /** 다시 그리기 (상태가 바뀌었을 때) */
  draw(): void;
  /** 이 칸을 가운데로 */
  center(x: number, y: number): void;
  /** 고른 칸 (테두리) */
  select(cell: { x: number; y: number; s: number } | null): void;
  destroy(): void;
}

export interface MapOpts {
  canvas: HTMLCanvasElement;
  world: () => World;
  me: () => string;
  now: () => number;
  onTap: (x: number, y: number) => void;
}

const BASE = 44;

export function createMap(o: MapOpts): MapView {
  const cv = o.canvas;
  const c = cv.getContext('2d')!;
  let cam = { x: 0, y: 0, z: 0.75 };
  let sel: { x: number; y: number; s: number } | null = null;
  let raf = 0;
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  const resize = () => {
    const r = cv.getBoundingClientRect();
    cv.width = Math.round(r.width * dpr());
    cv.height = Math.round(r.height * dpr());
    draw();
  };
  const cell = () => BASE * cam.z;
  /** 칸 → 화면 px (CSS px). r: 캔버스 크기 (paint 는 한 번 읽어 넘긴다 — 칸마다 getBoundingClientRect 를 부르지 않게) */
  const toScreen = (x: number, y: number, r: { width: number; height: number } = cv.getBoundingClientRect()) => {
    return { x: r.width / 2 + (x - cam.x) * cell(), y: r.height / 2 + (y - cam.y) * cell() };
  };
  const toCell = (sx: number, sy: number, r: { width: number; height: number } = cv.getBoundingClientRect()) => {
    return { x: Math.floor(cam.x + (sx - r.width / 2) / cell()), y: Math.floor(cam.y + (sy - r.height / 2) / cell()) };
  };

  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  }

  function paint() {
    const w = o.world();
    const t = o.now();
    const me = o.me();
    const r = cv.getBoundingClientRect();
    c.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    // 땅 밖: 들판
    c.fillStyle = '#5fa772';
    c.fillRect(0, 0, r.width, r.height);
    const s = cell();
    const a = toScreen(-w.r, -w.r, r);
    const span = 2 * w.r * s;
    // 땅: 흙 두께 + 풀밭
    c.fillStyle = '#8d6e4a';
    c.fillRect(a.x, a.y + 6, span, span);
    c.fillStyle = '#9ccc65';
    c.fillRect(a.x, a.y, span, span);
    // 격자 (가까이 볼 때만)
    if (s >= 24) {
      c.strokeStyle = 'rgba(255,255,255,0.18)';
      c.lineWidth = 1;
      c.beginPath();
      const x0 = Math.max(-w.r, toCell(0, 0, r).x), x1 = Math.min(w.r, toCell(r.width, 0, r).x + 1);
      const y0 = Math.max(-w.r, toCell(0, 0, r).y), y1 = Math.min(w.r, toCell(0, r.height, r).y + 1);
      for (let x = x0; x <= x1; x++) {
        const p = toScreen(x, 0, r).x;
        c.moveTo(p, Math.max(a.y, 0));
        c.lineTo(p, Math.min(a.y + span, r.height));
      }
      for (let y = y0; y <= y1; y++) {
        const p = toScreen(0, y, r).y;
        c.moveTo(Math.max(a.x, 0), p);
        c.lineTo(Math.min(a.x + span, r.width), p);
      }
      c.stroke();
    }
    c.strokeStyle = '#5a3b1c';
    c.lineWidth = 3;
    c.strokeRect(a.x, a.y, span, span);

    const items = Object.values(w.items);
    // 바닥 · 도로 먼저
    const roads = new Set(items.filter((p) => DECO_BY_ID[p.t]?.road).map((p) => `${p.x},${p.y}`));
    for (const p of items) {
      const d = DECO_BY_ID[p.t];
      if (!d?.road) continue;
      const q = toScreen(p.x, p.y, r);
      if (q.x > r.width || q.y > r.height || q.x + s < 0 || q.y + s < 0) continue;
      drawRoad(c, d, q.x, q.y, s, [roads.has(`${p.x},${p.y - 1}`), roads.has(`${p.x + 1},${p.y}`), roads.has(`${p.x},${p.y + 1}`), roads.has(`${p.x - 1},${p.y}`)]);
    }
    // 건물 · 장식: 아래쪽(앞)일수록 나중에
    const solid = items.filter((p) => !DECO_BY_ID[p.t]?.road).sort((p, q) => p.y + sizeOf(p) - (q.y + sizeOf(q)) || p.x - q.x);
    for (const p of solid) {
      const size = sizeOf(p) * s;
      const q = toScreen(p.x, p.y, r);
      if (q.x > r.width || q.y > r.height + size || q.x + size < 0 || q.y + size < -size) continue;
      const age = ageOf(w, p.o, t);
      const bd = defOf(p);
      if (bd) {
        const building = !!p.job && p.job.k !== 'up';
        // 재건축 중이면 새 건물 크기의 공사터
        const siteSize = building && p.job?.to ? (BUILDING_BY_ID[p.job.to]?.size ?? 1) * s : size;
        if (building) drawSite(c, q.x, q.y, siteSize, { mine: p.o === me });
        else drawBuilding(c, bd, q.x, q.y, size, { level: p.lv, tint: p.tint, building, upgrading: p.job?.k === 'up', age, mine: p.o === me, onLoad: draw });
        // 내 건물: 수확할 것이 있으면 방울
        if (p.o === me && !building && bd.income > 0) {
          const n = pendingOf(w, p, t);
          if (n > 0) bubble(q.x + size * 0.78, q.y + size * 0.12, Math.max(12, s * 0.32), bd.res === 'wood' ? '🪵' : bd.res === 'stone' ? '🪨' : '💰');
        }
        if (p.o === me) {
          c.fillStyle = '#4aa8ff';
          c.beginPath();
          c.arc(q.x + 5, q.y + 5, Math.max(2.5, s * 0.07), 0, Math.PI * 2);
          c.fill();
        }
      } else {
        const d = decoOf(p);
        if (d) drawDeco(c, d, q.x, q.y, s, age === 'ruin', draw);
      }
    }
    if (sel) {
      const q = toScreen(sel.x, sel.y, r);
      c.strokeStyle = '#ffeb3b';
      c.lineWidth = 3;
      c.setLineDash([6, 4]);
      c.strokeRect(q.x + 1.5, q.y + 1.5, sel.s * s - 3, sel.s * s - 3);
      c.setLineDash([]);
    }
  }
  const sizeOf = (p: Placed) => BUILDING_BY_ID[p.t]?.size ?? 1;

  function bubble(x: number, y: number, r: number, icon: string) {
    c.fillStyle = '#fff';
    c.strokeStyle = '#5a3b1c';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, r / 2, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.font = `${r * 0.6}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(icon, x, y + 1);
  }

  // ---- 입력: 끌기 · 두 손가락 · 휠 · 누르기 ----
  const pts = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let pinch = 0;
  const clampCam = () => {
    const w = o.world();
    cam.x = Math.max(-w.r - 2, Math.min(w.r + 2, cam.x));
    cam.y = Math.max(-w.r - 2, Math.min(w.r + 2, cam.y));
    cam.z = Math.max(0.35, Math.min(2.5, cam.z));
  };
  const local = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (pts.size === 1) moved = 0;
    if (pts.size === 2) {
      const [p, q] = [...pts.values()];
      pinch = Math.hypot(p.x - q.x, p.y - q.y);
    }
  };
  const move = (e: PointerEvent) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    if (pts.size === 1) {
      cam.x -= (now.x - prev.x) / cell();
      cam.y -= (now.y - prev.y) / cell();
      moved += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
    }
    pts.set(e.pointerId, now);
    if (pts.size === 2) {
      const [p, q] = [...pts.values()];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (pinch > 0) cam.z *= d / pinch;
      pinch = d;
      moved += 99;
    }
    clampCam();
    draw();
  };
  const up = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = 0;
    if (p && pts.size === 0 && moved < 8) {
      const g = toCell(p.x, p.y);
      o.onTap(g.x, g.y);
    }
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    cam.z *= e.deltaY < 0 ? 1.12 : 1 / 1.12;
    clampCam();
    draw();
  };
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
  cv.addEventListener('wheel', wheel, { passive: false });
  const ro = new ResizeObserver(resize);
  ro.observe(cv);
  // 공사 시간 · 쌓이는 양: 5초마다 다시 그린다
  const tick = setInterval(draw, 5000);
  resize();

  return {
    draw,
    center(x, y) {
      cam = { ...cam, x: x + 0.5, y: y + 0.5 };
      clampCam();
      draw();
    },
    select(cell) {
      sel = cell;
      draw();
    },
    destroy() {
      clearInterval(tick);
      ro.disconnect();
      cancelAnimationFrame(raf);
    },
  };
}
