import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FOOT_HW, JUMP_DIST, REGION_LIMIT, SIZES, STAGES, STAGE_COUNT, TIER, WALK_RULES, buildStage, minLead, pondRatio, tierOf, verifyRun, type StageDef,
} from '../src/rules.ts';
import { INTRO } from '../scripts/levelgen.ts';

const BOT = JSON.parse(readFileSync(new URL('./fixtures/bot.json', import.meta.url), 'utf8')) as { n: number; ticks: number; score: number; log: string }[];

describe('36판 목록', () => {
  it('12지역 × 3, 번호 · 지역 · 제한시간이 PRD 표대로', () => {
    expect(STAGES.length).toBe(STAGE_COUNT);
    STAGES.forEach((d, i) => {
      expect(d.n).toBe(i + 1);
      expect(d.region).toBe(Math.floor(i / 3) + 1);
      expect(d.stage).toBe((i % 3) + 1);
      expect(d.limit).toBe(REGION_LIMIT[d.region - 1]);
    });
  });

  it('이미 내보낸 판은 그대로 (36판 지문 — 판을 바꾸면 WALK_RULES 를 올리고 이 값도 새로 적는다)', () => {
    const sig = (ls: readonly StageDef[]) => ls.map(d => JSON.stringify([d.limit, d.chunks, d.items])).join('|');
    let h = 0;
    for (const ch of sig(STAGES)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    expect([WALK_RULES, h]).toEqual([2, FINGERPRINT]);
  });

  it('연못 폭 ÷ 최대 점프 거리 ≤ 80 / 88 / 92% (덩굴 · 북 · 발판으로 건너는 연못 빼고), 7지역부터 긴 연못', () => {
    for (const d of STAGES) {
      const cap = TIER[tierOf(d.region)].pondRatio;
      for (const c of d.chunks) {
        if (c[0] === 'pond') expect(pondRatio(c[2] as number), `${d.n}판 ${JSON.stringify(c)}`).toBeLessThanOrEqual(cap + 1e-9);
        if (c[0] === 'stones') expect(pondRatio(c[4] as number), `${d.n}판`).toBeLessThanOrEqual(cap);
        if (c[0] === 'wallpond') expect(pondRatio(c[4] as number), `${d.n}판`).toBeLessThanOrEqual(cap);
        if (c[0] === 'lift') expect(pondRatio(((c[2] as number) - (c[3] as number)) / 2 + 2 * FOOT_HW), `${d.n}판`).toBeLessThanOrEqual(cap);
        // 점프로는 못 건너는 연못은 덩굴 · 북 · 발판이 있는 조각에만
        if (c[0] === 'vine' || c[0] === 'drum') expect((c[2] as number) - 2 * FOOT_HW, `${d.n}판`).toBeGreaterThan(JUMP_DIST);
      }
      if (d.region >= 7) {
        const long = d.chunks.filter(c => c[0] === 'pond' && pondRatio(c[2] as number) >= 0.8);
        if (d.region === 7) expect(long.length, `${d.n}판 긴 연못`).toBeGreaterThan(0);
      }
    }
  });

  it('착지 후 다음 장애물까지 평지 ≥ 0.8 / 0.5 / 0.35초 × 최고 속도', () => {
    for (const d of STAGES) {
      const w = buildStage(d);
      const lead = minLead(tierOf(d.region));
      for (let i = 1; i < w.obstacles.length; i++) {
        expect(w.obstacles[i].x0 - w.obstacles[i - 1].x1, `${d.n}판 ${i}번째 장애물 앞`).toBeGreaterThanOrEqual(lead);
      }
      // 돌다리 돌 폭도 같은 기준
      for (const c of d.chunks) if (c[0] === 'stones') expect(c[3] as number).toBeGreaterThanOrEqual(lead);
    }
  });

  it('지역마다 새 장애물: 그 지역 1스테이지에 나오고, 앞 지역에는 없다 · 모든 판에 돌다리(연속 점프)', () => {
    const kindOf = (c: StageDef['chunks'][number]) => (c[0] === 'fence' ? ((c[2] as number) > SIZES.fenceLow ? 'wall' : 'fence') : c[0]);
    for (const d of STAGES) {
      const kinds = new Set(d.chunks.map(kindOf));
      expect(kinds.has('stones'), `${d.n}판 돌다리`).toBe(true);
      for (const [r, list] of Object.entries(INTRO)) {
        for (const k of list) {
          if (k === 'longpond' || k === 'pond') continue;
          if (Number(r) > d.region) expect(kinds.has(k), `${d.n}판에 ${k} (${r}지역부터)`).toBe(false);
          if (Number(r) === d.region && d.stage === 1) expect(kinds.has(k), `${d.n}판에 ${k}`).toBe(true);
        }
      }
    }
  });

  it('중간 깃발: 9~12지역 3스테이지만 없고 나머지는 하나', () => {
    for (const d of STAGES) {
      const flags = d.chunks.filter(c => c[0] === 'flag').length;
      expect(flags, `${d.n}판`).toBe(tierOf(d.region) === 3 && d.stage === 3 ? 0 : 1);
    }
  });

  it('아이템: 금 복주머니 1개, 방울 · 모래시계는 1~4지역 하나씩 · 5~8지역 둘 중 하나 · 9~12지역 방울 하나', () => {
    for (const d of STAGES) {
      const n = (k: string) => d.items.filter(i => i[0] === k).length;
      expect(n('gold'), `${d.n}판`).toBe(1);
      expect(n('pouch'), `${d.n}판`).toBeGreaterThanOrEqual(6);
      const t = tierOf(d.region);
      if (t === 1) expect([n('bell'), n('hourglass')]).toEqual([1, 1]);
      if (t === 2) expect(n('bell') + n('hourglass')).toBe(1);
      if (t === 3) expect([n('bell'), n('hourglass')]).toEqual([1, 0]);
    }
  });
});

describe('봇 기록 (scripts/levelgen.ts 가 남긴 것)', () => {
  it('모든 판을 노미스 + 금 복주머니(★★★)로 깨고, 여유 시간이 PRD 표(25 / 18 / 12초)에 맞다', () => {
    expect(BOT.length).toBe(STAGE_COUNT);
    for (const b of BOT) {
      const d = STAGES[b.n - 1];
      const v = verifyRun({ stage: b.n, seed: 0 }, { log: b.log, rules: WALK_RULES });
      expect([b.n, v.result, v.misses, v.stars, v.gold]).toEqual([b.n, 'clear', 0, 3, 1]);
      expect(v.ticks).toBe(b.ticks);
      expect(v.score).toBe(b.score);
      const margin = d.limit - v.ticks / 60;
      expect(Math.abs(margin - TIER[tierOf(d.region)].marginSec), `${b.n}판 여유 ${margin.toFixed(1)}초`).toBeLessThanOrEqual(2);
    }
  });
});

/** 36판 지문 (판을 바꾸지 않는 한 그대로) */
const FINGERPRINT = -1870543539;
