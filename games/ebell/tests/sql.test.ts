import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ZONES } from '../src/data/index.ts';

/** 서버의 구역 목록(_ebell_zones)은 게임 데이터와 같아야 한다: 다르면 구역 순서 검사가 틀린다 */
it('SQL 의 구역 목록이 데이터와 같다', () => {
  const dir = join(__dirname, '../../../supabase/migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().filter((f) => /function public\._ebell_zones\(/.test(readFileSync(join(dir, f), 'utf8')));
  const sql = readFileSync(join(dir, files[files.length - 1]), 'utf8');
  const body = sql.slice(sql.indexOf('function public._ebell_zones('));
  const rows = [...body.slice(0, body.indexOf('$$;')).matchAll(/\('([^']+)', (\d+), '(\w+)'\)/g)].map((m) => `${m[1]}:${m[2]}:${m[3]}`);
  expect(rows).toEqual(ZONES.map((z, i) => `${z.id}:${i}:${z.kind}`));
  // 숨은 보스방은 4장을 끝낸 뒤: SQL 의 28 = 5-1 의 순서
  expect(ZONES.findIndex((z) => z.id === '5-1')).toBe(28);
});
