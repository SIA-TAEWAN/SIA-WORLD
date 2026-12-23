/**
 * 땅 그리기 · 끌어서 움직이기 · 두 손가락 · 휠 확대 · 칸 누르기. 위에서 내려다보는 네모 칸 (시아마을처럼 정면 위 시점의 그림을 칸 아래에 붙인다).
 */
import { BUILDING_BY_ID, CONST, DECO_BY_ID } from '../../../../supabase/functions/_shared/openvillage/data.ts';
import { ageOf, defOf, decoOf, eventNow, isWanted, pendingOf, type Placed, type World } from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { createWalkers } from './walkers';
import { drawBuilding, drawDeco, drawEvent, drawMarks, drawPoster, drawRoad, drawSite, drawThief, roundRect } from './art';

export interface MapView {
  /** 다시 그리기 (상태가 바뀌었을 때) */
  draw(): void;
  /** 이 칸을 가운데로 */
  center(x: number, y: number): void;
  /** 고른 칸 (테두리) */
  select(cell: { x: number; y: number; s: number } | null): void;
  /** 아래 cover px 이 창에 가려질 때, 이 칸이 가려지면 위로 올려 보이게 한다 */
  reveal(cell: { x: number; y: number; s: number }, cover: number, topCover?: number): void;
  /** reveal 로 올린 지도를 제자리로 (그사이 지도를 끌거나 확대했으면 그대로 둔다) */
  settle(): void;
  destroy(): void;
}

export interface MapOpts {
  canvas: HTMLCanvasElement;
  world: () => World;
  me: () => string;
  now: () => number;
  onTap: (x: number, y: number) => void;
  /** 내 집에 사는 몬스터 주민 id 들 (걸어 다니는 주민 — 남의 집은 십이지만) */
  monstersAt?: (homeId: string) => string[];
  /** 걸어 다니는 주민을 멈춘다 (창 · 미니게임이 떠 있을 때) */
  paused?: () => boolean;
}

const BASE = 44;
/** 걸어 다니는 주민: 칸이 이보다 작게 보이면(멀리서 볼 때) 그리지 않는다 · 움직임 간격 ms · 주민을 다시 고르는 간격 ms */
const WALK_MIN_CELL = 22;
const WALK_TICK = 125;
const WALK_SYNC = 2000;

export function createMap(o: MapOpts): MapView {
  const cv = o.canvas;
  const c = cv.getContext('2d')!;
  let cam = { x: 0, y: 0, z: 0.75 };
  /** reveal 이 올리기 전의 자리와 올린 뒤의 자리 (창을 닫을 때 되돌리려고) */
  let lifted: { from: number; to: number } | null = null;
  let sel: { x: number; y: number; s: number } | null = null;
  let raf = 0;
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  // ---- 걸어 다니는 주민 (화면만) ----
  const walkers = createWalkers({ world: o.world, now: o.now, monstersAt: (id) => o.monstersAt?.(id) ?? [] });
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let walkSync = 0;
  let walkWorld: World | null = null;
  const walkOn = () => !calm && cell() >= WALK_MIN_CELL && document.visibilityState === 'visible' && !o.paused?.();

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
      drawRoad(c, d, q.x, q.y, s, [roads.has(`${p.x},${p.y - 1}`), roads.has(`${p.x + 1},${p.y}`), roads.has(`${p.x},${p.y + 1}`), roads.has(`${p.x - 1},${p.y}`)], draw);
    }
    // 함께 짓는 축제탑 자리 (3×3 공사 터 + 모인 %)
    if (w.coop) {
      const q = toScreen(w.coop.x, w.coop.y, r);
      const size = 3 * s;
      if (!(q.x > r.width || q.y > r.height || q.x + size < 0 || q.y + size < 0)) {
        drawSite(c, q.x, q.y, size, { mine: false, cells: 3, onLoad: draw, label: '함께 짓는 축제탑' });
        const need = w.coop.need, got = w.coop.got;
        const pct = Math.floor(((got.m / Math.max(1, need.m) + got.w / Math.max(1, need.w) + got.s / Math.max(1, need.s)) / 3) * 100);
        tag(q.x + size / 2, q.y + size - Math.max(9, s * 0.2), Math.max(11, s * 0.3), `🎪 ${pct}%`);
      }
    }
    // 걸어 다니는 주민: 화면에 보이는 집만 (2초마다 · 땅이 바뀌면 다시 고른다)
    if (walkOn()) {
      if (w !== walkWorld || Date.now() - walkSync > WALK_SYNC) {
        walkWorld = w;
        walkSync = Date.now();
        const a0 = toCell(0, 0, r), a1 = toCell(r.width, r.height, r);
        walkers.sync({ x0: a0.x, y0: a0.y, x1: a1.x + 1, y1: a1.y + 1, cx: cam.x, cy: cam.y });      }
    } else if (walkers.count() && !o.paused?.()) walkers.clear(); // 창이 떠 있는 동안은 그 자리에 멈춰 있는다
    const walking = walkers.sorted();
    let wi = 0;
    const drawWalkersUpTo = (bottom: number) => {
      for (; wi < walking.length && walking[wi].y + 1 <= bottom; wi++) {
        const k = walking[wi];
        const q = toScreen(k.x, k.y, r);
        if (q.x > r.width || q.y > r.height || q.x + s < 0 || q.y + s < 0) continue;
        walkers.draw(c, k, q.x, q.y, s, draw);
      }
    };
    // 건물 · 장식: 아래쪽(앞)일수록 나중에 (주민도 같은 순서에 끼워 그린다 — 건물 뒤로 지나가게)
    const solid = items.filter((p) => !DECO_BY_ID[p.t]?.road).sort((p, q) => p.y + sizeOf(p) - (q.y + sizeOf(q)) || p.x - q.x);
    for (const p of solid) {
      drawWalkersUpTo(p.y + sizeOf(p));
      const size = sizeOf(p) * s;
      const q = toScreen(p.x, p.y, r);
      if (q.x > r.width || q.y > r.height + size || q.x + size < 0 || q.y + size < -size) continue;
      const age = ageOf(w, p.o, t);
      const bd = defOf(p);
      if (bd) {
        const building = !!p.job && p.job.k !== 'up';
        // 재건축 중이면 새 건물 크기의 공사터
        const siteSize = building && p.job?.to ? (BUILDING_BY_ID[p.job.to]?.size ?? 1) * s : size;
        if (building) {
          drawSite(c, q.x, q.y, siteSize, { mine: p.o === me, cells: Math.round(siteSize / s), onLoad: draw });
          // 내 공사: 남은 시간을 터 아래에 (눌러 보지 않아도 언제 끝나는지 알게)
          if (p.o === me && p.job) timeTag(q.x + siteSize / 2, q.y + siteSize - Math.max(9, s * 0.2), Math.max(11, s * 0.3), p.job.end - t);
        }
        else drawBuilding(c, bd, q.x, q.y, size, { level: p.lv, tint: p.tint, building, upgrading: p.job?.k === 'up', age, mine: p.o === me, onLoad: draw });
        // 내 건물: 수확할 것이 있으면 방울
        if (p.o === me && !building && bd.income > 0) {
          const n = pendingOf(w, p, t);
          if (n > 0) bubble(q.x + size * 0.78, q.y + size * 0.12, Math.max(12, s * 0.32), bd.res === 'wood' ? '🪵' : bd.res === 'stone' ? '🪨' : '💰');
        }
        if (!building && p.marks?.length) drawMarks(c, p.marks, q.x, q.y, size);
        // 수배된 사람(지난 주 서리왕)의 건물: 지붕에 전단
        if (!building && isWanted(w, p.o, t)) drawPoster(c, q.x + size * 0.82, q.y + size * 0.34, Math.max(6, Math.min(16, s * 0.2)));
        // 서리 중: 도둑과 남은 초 (누구에게나 보인다)
        if (p.heist && p.heist.at + CONST.heist_ms > t) drawThief(c, q.x + size / 2, q.y + size * 0.3, Math.max(16, Math.min(40, s * 0.6)), Math.ceil((p.heist.at + CONST.heist_ms - t) / 1000));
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
    drawWalkersUpTo(Infinity);
    // 오늘의 마을 이벤트 (낮 12시 ~ 자정): 아직 아무도 안 가져간 황금 작물 · 떠돌이 상인 — 건물 위에 그린다 (나중에 그 칸에 무엇이 지어져도 보이게)
    const ev = eventNow(w, t);
    if (ev && !(ev.k === 'gold' && ev.by)) {
      const q = toScreen(ev.x, ev.y, r);
      if (!(q.x > r.width || q.y > r.height || q.x + s < 0 || q.y + s < 0)) drawEvent(c, ev.k, q.x, q.y, s, (Math.sin(Date.now() / 400) + 1) / 2);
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

  /** 공사 남은 시간 꼬리표 (가운데 x, 가운데 y, 글자 크기 px, 남은 ms) */
  function timeTag(x: number, y: number, fs: number, left: number) {
    const m = Math.max(0, Math.ceil(left / 60_000));
    tag(x, y, fs, left <= 0 ? '곧 끝나요' : m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
  }
  /** 갈색 알약 꼬리표 */
  function tag(x: number, y: number, fs: number, text: string) {
    c.font = `${fs}px Jua, sans-serif`;
    const w = c.measureText(text).width + fs * 0.8;
    const h = fs * 1.35;
    c.fillStyle = '#5a3b1c';
    roundRect(c, x - w / 2, y - h / 2, w, h, h / 2);
    c.fill();
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, x, y + 1);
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
  /** 화면의 (sx, sy) 아래 땅이 제자리에 남도록 f 배 확대 · 축소 */
  const zoomAt = (f: number, sx: number, sy: number) => {
    const r = cv.getBoundingClientRect();
    const wx = cam.x + (sx - r.width / 2) / cell(), wy = cam.y + (sy - r.height / 2) / cell();
    cam.z = Math.max(0.35, Math.min(2.5, cam.z * f));
    cam.x = wx - (sx - r.width / 2) / cell();
    cam.y = wy - (sy - r.height / 2) / cell();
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
      // 두 손가락 가운데를 기준으로
      if (pinch > 0) zoomAt(d / pinch, (p.x + q.x) / 2, (p.y + q.y) / 2);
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
    // 마우스 아래를 기준으로
    const r = cv.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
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
  // 주민 걷기: 보이는 주민이 있을 때만 다시 그린다 (없으면 2초마다 한 번 집을 찾아본다)
  let idle = 0;
  const walkTick = setInterval(() => {
    if (!walkOn()) return;
    if (!walkers.count()) {
      idle += WALK_TICK;
      if (idle >= WALK_SYNC) {
        idle = 0;
        draw();
      }
      return;
    }
    walkers.step(WALK_TICK);
    draw();
  }, WALK_TICK);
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
    reveal(g, cover, topCover = 0) {
      const r = cv.getBoundingClientRect();
      const visH = r.height - cover;
      const s = cell();
      if (visH - topCover < g.s * s + 4) return; // 칸 하나도 안 들어가는 틈이면 그대로 둔다
      const top = toScreen(g.x, g.y, r).y, bot = top + g.s * s;
      if (top >= topCover + 8 && bot <= visH - 8) return;
      // 고른 칸의 가운데를 가려지지 않은 부분(위 띠 아래 ~ 창 위)의 가운데로
      const from = lifted && Math.abs(cam.y - lifted.to) < 1e-6 ? lifted.from : cam.y;
      cam.y += ((top + bot) / 2 - (topCover + visH) / 2) / s;
      clampCam();
      lifted = { from, to: cam.y };
      draw();
    },
    settle() {
      const l = lifted;
      lifted = null;
      if (!l || Math.abs(cam.y - l.to) > 1e-6) return;
      cam.y = l.from;
      clampCam();
      draw();
    },
    destroy() {
      clearInterval(tick);
      clearInterval(walkTick);
      ro.disconnect();
      cancelAnimationFrame(raf);
    },
  };
}
