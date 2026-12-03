// 시아팡팡 스테이지 200개 (levels.json — games/pang 의 scripts/calibrate.mjs · easystars.mjs 가 쓴다, 손으로 고치지 않는다).
// 이동 수 · 별 기준은 SQL _pang_stages 에도 있다 (games/pang 에서 npm run sqlrows, tests/sql.test.ts 가 비교).
import RAW from './levels.json' with { type: 'json' };
import type { Level } from './engine.ts';

export interface StageDef extends Level {
  id: number;
  chapter: number;
  name: string;
  boss: boolean;
  stars: number[];
}

export const LEVELS = RAW as unknown as StageDef[];
