import { describe, expect, it } from 'vitest';
import {
  FOES, HAZARDS, MAPS, T, TILE, ROOM_W, BOSSES, buildWorld, checkMap, joinRows, maxScore, tileAt, type World,
} from '../src/rules.ts';
import { distanceField } from '../src/bot.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { YOKAI_RULES } from '../src/rules.ts';

/** 가장 늦은(파일 이름 순) _yokai_const 정의 */
const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const SQL_CONST = readdirSync(MIG).sort().map(f => readFileSync(new URL(f, MIG), 'utf8')).filter(t => /function public\._yokai_const\(\)/.test(t)).pop()!;
const SQL_MAX: number[] = JSON.parse(/"maxScore": (\[[^\]]*\])/.exec(SQL_CONST)![1]);

it('SQL 규칙 판본 = YOKAI_RULES', () => {
  expect(Number(/"rules": (\d+)/.exec(SQL_CONST)![1])).toBe(YOKAI_RULES);
});

/** (x, y) px 발 아래 칸이 밟히는가 */
const standable = (w: World, x: number, y: number) => {
  if (y % TILE) return false;
  const t = tileAt(w, Math.floor(x / TILE), y / TILE);
  return t === T.solid || t === T.oneway || t === T.ladder || t === T.ice || t === T.convL || t === T.convR || t === T.crumble;
};
const empty = (w: World, x: number, y: number) => tileAt(w, Math.floor(x / TILE), Math.floor((y - 1) / TILE)) === T.empty;

describe('맵 12개', () => {
  it('번호 1~12 · 지역 · 제한 시간 180~240초', () => {
    expect(MAPS.map(m => m.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const m of MAPS) {
      expect(m.region).toBe(m.id);
      expect(m.limit).toBeGreaterThanOrEqual(180);
      expect(m.limit).toBeLessThanOrEqual(240);
      for (const b of m.bosses) expect(BOSSES[b]).toBeTruthy();
    }
    expect(MAPS[11].bosses.length).toBeGreaterThan(1);
  });

  for (const def of MAPS) {
    describe(`${def.id}맵 ${def.name}`, () => {
      it('글자 검사 (줄 수 · 줄 폭 · 모르는 글자 · P K R B D)', () => {
        expect(checkMap(def)).toEqual([]);
        const rows = joinRows(def);
        expect(new Set(rows.map(r => r.length)).size).toBe(1);
        expect(rows.length).toBeGreaterThanOrEqual(22);
      });

      const w = buildWorld(def);
      it('시작 · 중간 지점 2개 · 문 · 보스 방', () => {
        expect(standable(w, w.start.x, w.start.y)).toBe(true);
        expect(w.cps).toHaveLength(2);
        for (const cp of w.cps) { expect(standable(w, cp.x, cp.y)).toBe(true); expect(empty(w, cp.x, cp.y)).toBe(true); }
        expect(w.cps[0].x).toBeLessThan(w.cps[1].x);
        const room = w.room!;
        expect(room).toBeTruthy();
        expect(room.x1 - room.x0).toBe(ROOM_W);
        expect(room.x1).toBeLessThanOrEqual(w.wpx);
        expect(w.cps[1].x).toBeLessThan(room.x0);
        expect(w.door!.x).toBeGreaterThan(room.x0);
        expect(standable(w, w.door!.x, w.door!.y)).toBe(true);
        expect(w.bossAt!.x).toBeGreaterThan(room.x0);
        expect(room.floor).toBe(w.door!.y);
      });

      it('요괴 · 상자 · 함정이 알맞은 칸에 있다', () => {
        for (const f of w.foes) {
          const d = FOES[f.k];
          const where = `${d.id} @ col ${f.x >> 5} row ${(f.y >> 5) - 1}`;
          if (d.kind === 'flyer' || d.air) expect(empty(w, f.x, f.y), where).toBe(true);
          else if (d.kind === 'dropper') expect(tileAt(w, f.x >> 5, (f.y >> 5) - 2), where).toBe(T.solid);
          else expect(standable(w, f.x, f.y), where).toBe(true);
        }
        for (const b of w.boxes) expect(standable(w, b.x, b.y), `box @ ${b.x >> 5}`).toBe(true);
        for (const h of w.hazards) {
          const d = HAZARDS[h.k];
          if (d.kind !== 'drip') expect(standable(w, h.x, h.y), `${d.id} @ ${h.x >> 5}`).toBe(true);
        }
        for (const p of w.plats) {
          expect(p.x + p.w * TILE).toBeLessThanOrEqual(w.wpx);
          if (p.plat === 'h') expect(p.x + p.w * TILE + p.range).toBeLessThanOrEqual(w.wpx);
        }
        expect(def.loot.length).toBe(w.boxes.length);
      });

      it('문까지 빈칸으로 이어진다 (시작 · 중간 지점에서)', () => {
        const f = distanceField(w, w.door!.x >> 5, (w.door!.y >> 5) - 1);
        for (const p of [w.start, ...w.cps]) expect(f[((p.y >> 5) - 1) * w.W + (p.x >> 5)]).toBeGreaterThan(0);
      });

      it('점수 상한이 실제 최대보다 넉넉하다', () => {
        expect(maxScore(def.id)).toBeGreaterThan(100000);
        // 서버는 점수를 _yokai_const().maxScore 로 자른다 → SQL 상한이 엔진의 실제 최대보다 작으면 높은 점수가 조용히 깎인다
        expect(SQL_MAX[def.id - 1]).toBeGreaterThanOrEqual(maxScore(def.id));
      });
    });
  }
});
