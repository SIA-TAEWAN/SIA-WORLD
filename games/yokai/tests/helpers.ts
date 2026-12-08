/** 시험용 작은 맵 · 입력 도우미 */
import {
  IN_ATTACK, IN_DOWN, IN_JUMP, IN_LEFT, IN_RIGHT, IN_UP, SUB, createRun, step, type CharId, type MapDef, type PlatSpec, type Run, type RunOptions, type YokaiEvent,
} from '../src/rules.ts';

export const L = IN_LEFT, R = IN_RIGHT, U = IN_UP, D = IN_DOWN, J = IN_JUMP, A = IN_ATTACK;

/**
 * 80칸 × 22줄 시험 맵: 땅 줄 18, 칸 0~39 = 시험 구역 (draw 로 칸을 고침), 칸 40~79 = 보스 방.
 * draw(grid) 에서 grid[줄][칸] = 글자.
 */
export function testMap(draw: (g: string[][]) => void = () => {}, more: Partial<MapDef> = {}): MapDef {
  const g: string[][] = Array.from({ length: 22 }, (_, r) => Array.from({ length: 80 }, () => (r >= 18 ? '#' : '.')));
  g[17][2] = 'P';
  g[17][30] = 'K';
  g[17][38] = 'K';
  g[17][40] = 'R';
  g[17][72] = 'B';
  g[17][77] = 'D';
  draw(g);
  const rows = g.map(r => r.join(''));
  return {
    id: 99, name: '시험', theme: 'test', region: 1, limit: 240, loot: '', bosses: ['dokkaebi'],
    sections: [rows.map(r => r.slice(0, 40)), rows.map(r => r.slice(40))], ...more,
  };
}

export function run(def: MapDef, char: CharId = 'rat', opts: RunOptions = {}): Run {
  return createRun(def, char, 1, opts);
}

/** n 틱 같은 입력. 사건 모음을 돌려준다 */
export function hold(r: Run, bits: number, n: number): YokaiEvent[] {
  const ev: YokaiEvent[] = [];
  for (let i = 0; i < n; i++) step(r, bits, ev);
  return ev;
}

export const px = (v: number) => Math.floor(v / SUB);
export type { PlatSpec };
