/**
 * 데이터 파일의 표를 SQL 의 values 줄로 뽑는다:  npm run sqlrows
 * 148 뒤 SQL 에 남은 표는 둘뿐이다 (규칙이 아니라 순서 · 목록): _village_residents(주민 순서 — _village_json · _village_visit_json)
 * 와 _village_monument_defs(기념물 목록 · 순서 — village_load 의 '아직 안 열린 기념물' · _village_json).
 * 주민 · 기념물을 더하거나 순서를 바꾸면 이 줄들을 새 마이그레이션에 붙여 넣는다 (두 곳이 같은지는 tests/sql.test.ts 가 본다).
 */
import { MONUMENTS } from '../src/data/monuments';
import { RESIDENTS } from '../src/data/residents';

const q = (v: string) => `'${v}'`;
const rows = (list: string[]) => list.map((r, i) => `    (${r})${i < list.length - 1 ? ',' : ''}`).join('\n');

console.log('-- _village_residents');
console.log(rows(RESIDENTS.map((r, i) => [q(r.id), i + 1, r.level, q(r.work)].join(', '))));
console.log('\n-- _village_monument_defs');
console.log(rows(MONUMENTS.map((m, i) => [q(m.id), i + 1, q(m.stat), m.need].join(', '))));
