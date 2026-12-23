/**
 * 지도 위를 걸어 다니는 주민 (화면만 — 서버 · 규칙과 상관없다, Math.random 을 써도 된다).
 * 다 지은 집마다 사는 주민(내 집은 들인 몬스터 먼저, 나머지는 십이지 · 고양이)이 집에서 3칸 안의 도로 · 빈 칸을 천천히 돌아다닌다.
 * 성능: 화면에 보이는 집만, 화면 가운데에서 가까운 순으로 WALK_MAX 명까지. 멀리서 볼 때(칸이 작을 때)는 map.ts 가 아예 돌리지 않는다.
 * 그림: 십이지 = 공용 옆모습 시트 shared/images/side/<id>.png (192px 칸 5×2, 오른쪽을 본다 — 0 서기 · 1~4 달리기),
 *       몬스터 = 디펜스 · 카드배틀 그림 한 장 (art.ts monsterArt). 못 불러오면 코드로 그린 작은 사람.
 */
import { DECO_BY_ID, VILLAGERS, homesAt } from '../../../../supabase/functions/_shared/openvillage/data.ts';
import { ageOf, defOf, inCoop, inLand, isReady, type Placed, type World } from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { zodiacSide } from '../net/world';
import { image, monsterArt } from './art';

/** 한 번에 걸어 다니는 주민 수 · 집 하나에서 나오는 수 */
export const WALK_MAX = 14;
const PER_HOME = 2;
/** 집에서 이 칸 수 안에서만 */
const RANGE = 3;
/** 초당 칸 */
const SPEED = 0.45;
const FRAME_MS = 150;
const SIDE_CELL = 192;
const SIDE_FEET = 186;
const SIDE_TALL = 168;
const RUN = [1, 4, 2, 3, 4, 2];

export interface Walker {
  key: string;
  home: { x: number; y: number; s: number };
  /** 십이지 id 또는 몬스터 id */
  zodiac: string | null;
  monster: string | null;
  /** 지금 자리 (칸 좌표, 칸의 왼쪽 위 기준 — 소수) */
  x: number;
  y: number;
  /** 가는 칸 · 온 칸 */
  tx: number;
  ty: number;
  px: number;
  py: number;
  moving: boolean;
  wait: number;
  dir: 1 | -1;
}

export interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
}

const hashOf = (s: string) => {
  let h = 11;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

export function createWalkers(o: { world: () => World; now: () => number; monstersAt: (homeId: string) => string[] }) {
  let list: Walker[] = [];
  let blocked = new Set<string>();
  let roads = new Set<string>();

  const canWalk = (w: World, x: number, y: number) => inLand(w, x, y) && !blocked.has(`${x},${y}`) && !inCoop(w, x, y);
  const nearHome = (k: Walker, x: number, y: number) =>
    Math.max(k.home.x - x, x - (k.home.x + k.home.s - 1), k.home.y - y, y - (k.home.y + k.home.s - 1)) <= RANGE;

  /** 화면에 보이는 집에 맞춰 주민을 다시 고른다 (있던 주민은 자리를 그대로 둔다) */
  function sync(v: View) {
    const w = o.world();
    const t = o.now();
    blocked = new Set();
    roads = new Set();
    const homes: Placed[] = [];
    for (const p of Object.values(w.items)) {
      if (DECO_BY_ID[p.t]?.road) {
        roads.add(`${p.x},${p.y}`);
        continue;
      }
      const d = defOf(p);
      const s = d?.size ?? 1;
      for (let dx = 0; dx < s; dx++) for (let dy = 0; dy < s; dy++) blocked.add(`${p.x + dx},${p.y + dy}`);
      if (d?.kind === 'home' && isReady(p) && ageOf(w, p.o, t) !== 'ruin' && p.x + s > v.x0 && p.x < v.x1 && p.y + s > v.y0 && p.y < v.y1) homes.push(p);
    }
    homes.sort((a, b) => Math.hypot(a.x - v.cx, a.y - v.cy) - Math.hypot(b.x - v.cx, b.y - v.cy));
    const old = new Map(list.map((k) => [k.key, k]));
    const next: Walker[] = [];
    for (const h of homes) {
      if (next.length >= WALK_MAX) break;
      const d = defOf(h)!;
      const monsters = o.monstersAt(h.id);
      const n = Math.min(PER_HOME, homesAt(d, h.lv), WALK_MAX - next.length);
      for (let i = 0; i < n; i++) {
        const monster = monsters[i] ?? null;
        const zodiac = monster ? null : VILLAGERS[(hashOf(h.id) + i * 5) % VILLAGERS.length];
        const key = `${h.id}:${i}:${monster ?? zodiac}`;
        const kept = old.get(key);
        if (kept && canWalk(w, kept.tx, kept.ty)) {
          next.push(kept);
          continue;
        }
        // 집 둘레의 걸을 수 있는 칸에서 나온다
        const ring: [number, number][] = [];
        for (let x = h.x - 1; x <= h.x + d.size; x++) for (let y = h.y - 1; y <= h.y + d.size; y++) if (canWalk(w, x, y)) ring.push([x, y]);
        if (!ring.length) continue;
        const [x, y] = ring[(hashOf(key) + i) % ring.length];
        next.push({ key, home: { x: h.x, y: h.y, s: d.size }, zodiac, monster, x, y, tx: x, ty: y, px: x, py: y, moving: false, wait: 300 + Math.random() * 2500, dir: Math.random() < 0.5 ? 1 : -1 });
      }
    }
    list = next;
  }

  /** dt ms 만큼 움직인다 */
  function step(dt: number) {
    const w = o.world();
    for (const k of list) {
      if (k.wait > 0) {
        k.wait -= dt;
        continue;
      }
      if (!k.moving) {
        const opts: [number, number, number][] = [];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const x = k.tx + dx, y = k.ty + dy;
          if (!canWalk(w, x, y) || !nearHome(k, x, y)) continue;
          // 도로를 좋아하고, 방금 온 칸으로는 잘 돌아가지 않는다
          opts.push([x, y, (roads.has(`${x},${y}`) ? 4 : 1) * (x === k.px && y === k.py ? 0.15 : 1)]);
        }
        if (!opts.length) {
          k.wait = 2000;
          continue;
        }
        let r = Math.random() * opts.reduce((a, b) => a + b[2], 0);
        const pick = opts.find((p) => (r -= p[2]) <= 0) ?? opts[0];
        k.px = k.tx;
        k.py = k.ty;
        k.tx = pick[0];
        k.ty = pick[1];
        if (k.tx !== k.px) k.dir = k.tx > k.px ? 1 : -1;
        k.moving = true;
      }
      const dx = k.tx - k.x, dy = k.ty - k.y;
      const left = Math.hypot(dx, dy);
      const go = (SPEED * dt) / 1000;
      if (left <= go) {
        k.x = k.tx;
        k.y = k.ty;
        k.moving = false;
        if (Math.random() < 0.4) k.wait = 500 + Math.random() * 2500;
      } else {
        k.x += (dx / left) * go;
        k.y += (dy / left) * go;
      }
    }
  }

  /** 주민 하나 그리기: sx, sy = 그 자리 칸의 왼쪽 위 (화면 px), s = 칸 크기 px */
  function draw(c: CanvasRenderingContext2D, k: Walker, sx: number, sy: number, s: number, onLoad: () => void) {
    const cx = sx + s / 2, foot = sy + s * 0.84;
    const tall = s * 0.66;
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.beginPath();
    c.ellipse(cx, foot, s * 0.2, s * 0.06, 0, 0, Math.PI * 2);
    c.fill();
    const now = Date.now();
    if (k.zodiac) {
      const sheet = image(zodiacSide(k.zodiac), onLoad);
      if (sheet) {
        const f = k.moving ? RUN[Math.floor(now / FRAME_MS) % RUN.length] : 0;
        const scale = tall / SIDE_TALL;
        const size = SIDE_CELL * scale;
        c.save();
        c.translate(cx, foot - SIDE_FEET * scale);
        c.scale(k.dir, 1);
        c.drawImage(sheet, (f % 5) * SIDE_CELL, Math.floor(f / 5) * SIDE_CELL, SIDE_CELL, SIDE_CELL, -size / 2, 0, size, size);
        c.restore();
        return;
      }
    } else if (k.monster) {
      const img = image(monsterArt(k.monster), onLoad);
      if (img) {
        const bob = k.moving ? Math.abs(Math.sin(now / FRAME_MS)) * s * 0.06 : 0;
        const h = tall, wd = (img.naturalWidth / img.naturalHeight) * h;
        c.save();
        c.translate(cx, foot - h - bob);
        c.scale(k.dir, 1);
        c.drawImage(img, -wd / 2, 0, wd, h);
        c.restore();
        return;
      }
    }
    // 그림이 없을 때: 코드로 그린 작은 사람 (몸통 + 머리, 걸을 때 까딱)
    const bob = k.moving ? Math.abs(Math.sin(now / FRAME_MS)) * s * 0.05 : 0;
    c.lineWidth = Math.max(1, s * 0.035);
    c.strokeStyle = '#2a1a10';
    c.fillStyle = k.monster ? '#9575cd' : '#ffb74d';
    c.beginPath();
    c.ellipse(cx, foot - tall * 0.3 - bob, tall * 0.2, tall * 0.28, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = k.monster ? '#b39ddb' : '#ffe0b2';
    c.beginPath();
    c.arc(cx, foot - tall * 0.72 - bob, tall * 0.2, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#2a1a10';
    c.beginPath();
    c.arc(cx + k.dir * tall * 0.08, foot - tall * 0.74 - bob, tall * 0.035, 0, Math.PI * 2);
    c.fill();
  }

  return {
    sync,
    step,
    draw,
    /** 아래쪽(앞)일수록 나중에 그리도록 y 순 */
    sorted: () => [...list].sort((a, b) => a.y - b.y),
    count: () => list.length,
    clear() {
      list = [];
    },
  };
}
