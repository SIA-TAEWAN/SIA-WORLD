import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FOOT_HW, JUMP_DIST, MODE, PHYS, REGION_LIMIT, SIZES, STAGES, STAGE_COUNT, SUB, TIER, WALK_RULES, buildChunks, cloneState, createRun, minLead,
  pondRatio, pondWidth, step, tierOf, verifyRun, VINE, VINE2, type ChunkSpec, type Run, type StageDef,
} from '../src/rules.ts';
import { INTRO, minSpare } from '../scripts/levelgen.ts';
import { RUN_PX, footprint, needFlat, stoneNeed } from '../scripts/gaps.ts';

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
    expect([WALK_RULES, h]).toEqual([4, FINGERPRINT]);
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
        // (북은 북 + 연못: 북을 안 밟고는 북 앞에서 떼야 한다, 규칙 3)
        if (c[0] === 'vine') expect((c[2] as number) - 2 * FOOT_HW, `${d.n}판`).toBeGreaterThan(JUMP_DIST);
        // 규칙 4: 덩굴 두 번은 VINE2 수치 그대로 (tests/sim.test.ts 가 놓는 때를 확인한 값) · 계단은 3~4칸 오르기, 칸 16~24px
        if (c[0] === 'vine2') expect(c.slice(2), `${d.n}판`).toEqual([VINE2.gap + 2 * VINE2.side, ...VINE, c[6], VINE2.gap, VINE2.dphase, VINE2.rise]);
        if (c[0] === 'stairs') expect([c[2] >= 3 && c[2] <= 4, c[3] >= 16 && c[3] <= 24], `${d.n}판 ${JSON.stringify(c)}`).toEqual([true, true]);
        if (c[0] === 'drum') expect(SIZES.drumW + (c[2] as number) - 2 * FOOT_HW, `${d.n}판`).toBeGreaterThan(JUMP_DIST);
      }
      if (d.region >= 7) {
        const long = d.chunks.filter(c => c[0] === 'pond' && pondRatio(c[2] as number) >= 0.8);
        if (d.region === 7) expect(long.length, `${d.n}판 긴 연못`).toBeGreaterThan(0);
      }
    }
  });

  it('착지 후 다음 점프까지 ≥ 0.6 / 0.5 / 0.35초 (걷는 속도, scripts/gaps.ts 의 가장 짧게 넘는 점프 기준) — 그보다 길게 두지 않는다', () => {
    for (const d of STAGES) {
      // 장애물 조각 사이 평지 ≥ 필요한 평지 (앞 착지 넘친 거리 + 다음 도움닫기 + 최소 간격)
      expect(minSpare(d), `${d.n}판`).toBeGreaterThanOrEqual(0);
      const tier = tierOf(d.region);
      // 돌다리 돌 위에서도 같은 간격
      for (const c of d.chunks) if (c[0] === 'stones') expect(c[3] as number, `${d.n}판 돌`).toBeGreaterThanOrEqual(stoneNeed(c[4] as number, tier));
      // 첫 조각 앞은 출발해서 속도를 올릴 땅
      const first = d.chunks.find(c => c[0] !== 'run' && c[0] !== 'flag')!;
      expect(first[1] as number).toBeGreaterThanOrEqual(minLead(tier));
      // 바닥값 + 덤(0~8px) 이상으로 길게 두지 않는다 (시간 맞추기 평지 'run' ≤ 64px 는 따로)
      let prev: ChunkSpec | null = null;
      for (const c of d.chunks) {
        if (c[0] === 'run' || c[0] === 'flag') continue;
        if (prev) expect((c[1] as number) - needFlat(prev, c, tier), `${d.n}판 ${JSON.stringify(c)}`).toBeLessThanOrEqual(8);
        prev = c;
      }
    }
  });

  it('간격 계산이 시뮬레이션과 맞다: 앞 장애물을 가장 짧게 넘어 착지 → 최소 간격 틱만 달리고 → 뛰어 다음 장애물을 넘는다', () => {
    const R = 2;
    const kinds: ChunkSpec[] = [
      ['pond', 0, pondWidth(40)], ['pond', 0, pondWidth(80)], ['pond', 0, pondWidth(92)], ['fence', 0, SIZES.fenceLow, SIZES.fenceW],
      ['fence', 0, SIZES.fenceHigh, SIZES.fenceW + 8], ['drum', 0, pondWidth(80)], ['drum', 0, pondWidth(92)], ['drumwall', 0, SIZES.fenceTall],
    ];
    const lead = (c: ChunkSpec, v: number): ChunkSpec => [c[0], v, ...c.slice(2)] as ChunkSpec;
    const clean = (r: Run) => r.s.misses === 0 && r.s.stumbles === 0 && !r.s.result;
    for (const tier of [1, 2, 3] as const) {
      for (const A of kinds) for (const B of kinds) {
        const a = lead(A, 400);
        const w = buildChunks([a, lead(B, needFlat(a, B, tier))], 600);
        const nA = buildChunks([a]).obstacles.length;
        const run = createRun(w);
        const fa = footprint(a);
        const label = `묶음 ${tier}: ${JSON.stringify(A)} → ${JSON.stringify(B)}`;
        // 걷는 속도로 떼는 자리까지 (북은 그냥 걸어서 밟는다)
        const xs = fa.hold ? w.obstacles[0].x0 - fa.runup : w.obstacles[0].x0 - 300;
        run.s.x = (xs - 20 * RUN_PX) * SUB;
        run.s.vx = PHYS.walkSpeed;
        for (let i = 0; i < 20; i++) step(run, R, null);
        if (fa.hold) for (let i = 0; i < fa.hold; i++) step(run, R | 4, null);
        let n = 0;
        // 앞 조각의 마지막 착지 (북+담은 담 너머)
        while ((run.s.mode !== MODE.ground || run.s.x < (w.obstacles[nA - 1].x1 - FOOT_HW) * SUB) && n++ < 400) step(run, R, null);
        expect(clean(run), label).toBe(true);
        // 착지한 틱부터 최소 간격 틱 동안 땅 위를 걷는다 (북이면 그동안 밟지 않는다)
        for (let i = 0; i < TIER[tier].minGapTicks; i++) { step(run, R, null); expect(run.s.mode, `${label} ${i}틱`).toBe(MODE.ground); }
        expect(clean(run), label).toBe(true);
        expect(run.s.obsIdx, label).toBe(nA);
        // 그다음: 북이면 걸어서, 아니면 누르는 틱 하나를 골라 넘는다
        const ok = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20].some(h => {
          const r: Run = { world: w, s: cloneState(run.s) };
          for (let i = 0; i < h; i++) step(r, R | 4, null);
          let k = 0;
          while (r.s.obsIdx < w.obstacles.length && clean(r) && k++ < 400) step(r, R, null);
          return clean(r) && r.s.obsIdx === w.obstacles.length;
        });
        expect(ok, label).toBe(true);
      }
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
const FINGERPRINT = -511125626;
