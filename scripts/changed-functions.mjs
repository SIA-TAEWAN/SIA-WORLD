// 배포에서 '다시 올릴 Edge Function'을 고른다 (deploy.yml 의 plan → functions).
//   node scripts/changed-functions.mjs <마지막으로 성공한 배포 커밋>   → functions=block-finish pang-finish
//   node scripts/changed-functions.mjs --all                          → 전부
//   node scripts/changed-functions.mjs --files supabase/functions/_shared/pang/rules.ts   (확인용)
// 고르는 법
//  - 함수마다 index.ts 에서 상대 경로 import 를 따라가 '이 함수에 묶여 올라가는 파일'을 모은다 (.ts · .json)
//  - 그 파일 가운데 하나라도, 또는 함수 폴더 안의 어떤 파일이든 바뀌었으면 그 함수
//  - 모두에 닿는 파일(deploy.yml · 이 스크립트 · supabase/config.toml · deno.json · import_map)이 바뀌면 전부
// 기준 커밋이 '성공한 배포'라서, 함수 배포가 실패한 배포 뒤에는 그때 못 올린 함수가 다음 배포에 다시 들어온다.
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';

const ROOT = 'supabase/functions';
const args = process.argv.slice(2);
let all = args[0] === '--all' || args.length === 0;
const files = all ? []
  : args[0] === '--files'
  ? args.slice(1)
  : cp.execFileSync('git', ['diff', '--name-only', `${args[0]}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
const changed = new Set(files.map((f) => f.replace(/\\/g, '/')));

const ALL = [/^\.github\/workflows\/deploy\.yml$/, /^scripts\/changed-functions\.mjs$/, /^supabase\/config\.toml$/, /^supabase\/functions\/[^/]*\.(json|jsonc|toml)$/, /(^|\/)(deno\.jsonc?|import_map\.json)$/];
if ([...changed].some((f) => ALL.some((re) => re.test(f)))) all = true;

const fns = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('_') && fs.existsSync(`${ROOT}/${e.name}/index.ts`))
  .map((e) => e.name).sort();

// index.ts 에서 시작해 상대 경로 import 를 끝까지 따라간다 (Deno 규칙이라 확장자가 붙어 있다)
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g;
function closure(entry) {
  const seen = new Set();
  const todo = [entry];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!/\.(ts|js|mjs)$/.test(f)) continue;
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; } // 지워진 파일을 가리키는 import 는 타입 검사가 잡는다
    for (const m of text.matchAll(IMPORT)) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
  }
  return seen;
}

const pick = fns.filter((fn) => {
  if (all) return true;
  const dir = `${ROOT}/${fn}/`;
  if ([...changed].some((f) => f.startsWith(dir))) return true;
  for (const f of closure(`${dir}index.ts`)) if (changed.has(f)) return true;
  return false;
});

console.error(`바뀐 파일 ${files.length}개 → 올릴 함수: ${all ? '전부' : pick.join(' ') || '(없음)'}`);
console.log(`functions=${pick.join(' ')}`);
