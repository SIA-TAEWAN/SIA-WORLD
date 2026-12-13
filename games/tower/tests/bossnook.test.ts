/**
 * 보스방 끼임 공략 (규칙 3, 2026-12-13 신고 "보스방에 지형에 걸치고 보스를 잡을 수 있음"):
 * 기둥 · 물 바로 옆에 서서 칼만 휘두르면, 보스가 그 앞에서 멈춰 서서(비껴 주기가 다른 축 걸음을 되돌림) 주먹은 닿지 않고
 * 칼만 닿았다. 보스방마다 기둥 · 물 둘레 자리에 가만히 서서 보스 쪽으로 칼을 휘두르게 하고(무적, 자리 고정),
 * 그 자리의 "깎은 체력 ÷ (맞은 횟수 + 1)" 이 방 한가운데 쪽 보통 자리보다 크게 좋으면 안 된다.
 * 고치기 전: 까마귀 대왕 방 기둥 밑 30초에 체력 29% 를 깎고 2번 맞음 (보통 자리 28% · 26번) — 9배.
 */
import { describe, expect, it } from 'vitest';
import { T, TILE, generateFloor, walkable } from '../src/game/floorgen';
import { newData } from '../src/game/progress';
import { BODY_UP, createRun, noInput, step } from '../src/game/sim';

const SEC = 20;

function stand(f: number, tx: number, ty: number, ox: number, oy: number) {
  const map = generateFloor(1234, f);
  const d = newData(5);
  Object.assign(d, { level: f, best: f - 1, floor: f });
  const s = createRun(map, d, { god: true });
  const px = tx * TILE + ox;
  const py = ty * TILE + oy;
  s.p.x = px;
  s.p.y = py;
  const boss = s.enemies.find((e) => e.def.boss)!;
  let hurt = 0;
  let start = -1;
  for (let i = 0; i < SEC * 60 && boss.alive; i++) {
    const dx = boss.x - s.p.x;
    const dy = boss.y - (s.p.y - BODY_UP);
    s.p.face = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : dy < 0 ? 3 : 0;
    s.events.length = 0;
    if (start < 0 && boss.active) start = boss.hp;
    step(s, { ...noInput(), attack: true });
    s.p.x = px;
    s.p.y = py;
    hurt += s.events.filter((e) => e.t === 'hurt').length;
  }
  const dealt = (start < 0 ? 0 : start - Math.max(0, boss.hp)) / boss.max;
  return { dealt, hurt, score: dealt / (hurt + 1) };
}

describe('보스방 끼임 공략 (규칙 3)', () => {
  for (const f of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
    it(`${f}층: 기둥 · 물 옆 자리가 보통 자리보다 크게 유리하지 않다`, () => {
      const map = generateFloor(1234, f);
      const room = map.rooms.find((r) => r.kind === 'boss')!;
      const tile = (x: number, y: number) => map.tiles[y * map.w + x];
      const solid = (x: number, y: number) => tile(x, y) === T.PILLAR || tile(x, y) === T.WATER;
      const near: [number, number][] = [];
      const open: [number, number][] = [];
      for (let iy = 1; iy <= 13; iy++) for (let ix = 1; ix <= 19; ix++) {
        const tx = room.x0 + ix;
        const ty = room.y0 + iy;
        if (!walkable(tile(tx, ty))) continue;
        let n = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(tx + dx, ty + dy)) n = true;
        (n ? near : open).push([tx, ty]);
      }
      // 보통 자리: 장애물에서 떨어진 칸 가운데 (칸마다 하나씩 골라 간추린다)
      const base = open.filter((_, i) => i % 4 === 0).map(([x, y]) => stand(f, x, y, 8, 8).score).sort((a, b) => a - b);
      const med = base[Math.floor(base.length / 2)];
      let worst = { at: '', score: 0, dealt: 0, hurt: 0 };
      for (const [x, y] of near) for (const [ox, oy] of [[3, 3], [13, 3], [3, 13], [13, 13], [8, 8]]) {
        const r = stand(f, x, y, ox, oy);
        if (r.score > worst.score) worst = { at: `(${x - room.x0 - 1},${y - room.y0 - 1})+${ox},${oy}`, ...r };
      }
      expect(worst.score / med, `${worst.at} 깎음 ${(worst.dealt * 100).toFixed(1)}% 맞음 ${worst.hurt} · 보통 ${(med * 100).toFixed(2)}`).toBeLessThan(3);
    });
  }
});
