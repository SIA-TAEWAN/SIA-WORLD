// 144_pang_season2.sql 의 스테이지 표 (1~200판)(-- <gen:stages> ~ -- </gen:stages>)를 supabase/functions/_shared/pang/levels.json 으로 다시 쓴다.
//   node scripts/sqlrows.mjs          → 파일을 고친다
//   node scripts/sqlrows.mjs --print  → 표만 출력
// tests/sql.test.ts 가 같은 줄을 만들어 파일과 비교한다 (levels.json 을 바꾸고 이걸 안 돌리면 테스트가 실패한다)
import { readFileSync, writeFileSync } from 'node:fs';

const LEVELS = JSON.parse(readFileSync(new URL('../../../supabase/functions/_shared/pang/levels.json', import.meta.url), 'utf8'));
// 스테이지 표의 최신 정의는 144 (111 · 113 · 144 는 배포됨). 판을 다시 다듬을 때는 새 번호 마이그레이션을 만들고 SQL_FILE 을 그쪽으로 옮긴다 — 배포된 파일을 고치지 않는다
export const SQL_FILE = new URL('../../../supabase/migrations/144_pang_season2.sql', import.meta.url);

export function stageRows(levels = LEVELS) {
  return levels.map((L) => `  (${L.id}, ${L.moves}, ${L.stars[0]}, ${L.stars[1]})`).join(',\n');
}
export function stageBlock(levels = LEVELS) {
  return `-- <gen:stages>\ninsert into public._pang_stages (stage, moves, star2, star3) values\n${stageRows(levels)}\non conflict (stage) do update set moves = excluded.moves, star2 = excluded.star2, star3 = excluded.star3;\n-- </gen:stages>`;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  if (process.argv.includes('--print')) console.log(stageBlock());
  else {
    const sql = readFileSync(SQL_FILE, 'utf8');
    const next = sql.replace(/-- <gen:stages>[\s\S]*?-- <\/gen:stages>/, stageBlock());
    writeFileSync(SQL_FILE, next);
    console.log('144_pang_season2.sql 스테이지 표를 고쳤어요');
  }
}
