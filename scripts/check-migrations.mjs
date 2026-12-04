// supabase/migrations 파일 이름 검사 (check-shared.sh · ci.yml · deploy.yml).
//   node scripts/check-migrations.mjs            이름 모양 · 같은 번호 두 개 · 번호 이름을 새로 만들지 않았는지
//   node scripts/check-migrations.mjs <기준 커밋>  + 기준 뒤로 새로 생긴 파일이 '같은 것을 다시 정의하는 더 뒤 파일'보다 앞에 있지 않은지
//
// 이름 규칙 (2026-12-04 부터)
//  - 새 파일은 시각 이름: <UTC 년월일시분초 14자리>_<이름>.sql — `node scripts/new-migration.mjs <이름>` 으로 만든다.
//    세션마다 다음 번호를 맞출 필요가 없다 (같은 초에 만들지 않는 한 겹치지 않는다).
//  - 예전 세 자리 번호(001 ~ LAST_NUMBERED)는 그대로 둔다. 그보다 큰 번호 이름은 새로 만들지 않는다:
//    Supabase CLI 는 파일 이름 순서와 판본(글자 비교) 순서를 같이 쓰는데, '202_x.sql' 은 파일 순서로는 '2026…_y.sql' 뒤,
//    판본 순서로는 앞이라 서로 어긋난다 (db push 가 '원격에만 있는 판본'으로 잘못 본다).
//  - 배포는 `supabase db push --include-all`: 늦게 머지된 앞선 시각의 파일도 그대로 실행된다.
//    그래서 운영 DB 에 실행되는 순서 = 머지 순서이고, 파일 이름 순서(테스트 · PGlite 검사 · '마지막 정의가 이긴다')와 다를 수 있다.
//    둘이 달라서 문제가 되는 때는 '같은 함수 · 뷰 · 테이블을 두 파일이 건드릴 때'뿐 → 그때만 막는다 (아래 순서 검사):
//    새 파일보다 이름이 뒤인 기존 파일이 같은 것을 정의하면 실패. main 을 머지해 그 정의를 바탕으로 고친 뒤
//    `node scripts/new-migration.mjs --bump` 로 내 파일을 지금 시각으로 옮긴다.
import fs from 'node:fs';
import cp from 'node:child_process';

const DIR = 'supabase/migrations';
/** 세 자리 번호 이름의 마지막 (이 뒤로는 시각 이름만) */
const LAST_NUMBERED = 201;

const versionOf = (f) => /^(\d+)_.+\.sql$/.exec(f)?.[1] ?? null;

/** 파일이 만들거나 바꾸는 것의 이름들 (함수 · 뷰 · 테이블 · 트리거 · 정책 · 타입 · 인덱스) */
function definedNames(sql) {
  const text = sql.replace(/--[^\n]*/g, ' ');
  const names = new Set();
  const id = String.raw`(?:public\.)?"?([a-z_][a-z0-9_]*)"?`;
  const res = [
    new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:materialized\s+)?(function|view|table|type)\s+(?:if\s+not\s+exists\s+)?${id}`, 'gi'),
    new RegExp(String.raw`\b(?:alter|drop)\s+(?:materialized\s+)?(function|view|table|type)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?${id}`, 'gi'),
    new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:constraint\s+)?(trigger|policy)\s+${id}`, 'gi'),
    new RegExp(String.raw`\bcreate\s+(?:unique\s+)?(index)\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?${id}`, 'gi'),
  ];
  for (const re of res) for (const m of text.matchAll(re)) names.add(`${m[1].toLowerCase()} ${m[2].toLowerCase()}`);
  return names;
}

function main() {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  const errors = [];
  const seen = new Map();
  for (const f of files) {
    const v = versionOf(f);
    if (!v || !/^(\d{3}|\d{14})$/.test(v)) { errors.push(`${f}: 이름은 <UTC 년월일시분초 14자리>_<이름>.sql 이어야 해요 (node scripts/new-migration.mjs <이름>)`); continue; }
    if (v.length === 3 && Number(v) > LAST_NUMBERED) errors.push(`${f}: 번호 이름은 ${LAST_NUMBERED} 까지예요. 시각 이름으로 바꿔 주세요 (node scripts/new-migration.mjs --rename ${f})`);
    if (seen.has(v)) errors.push(`${f}: ${seen.get(v)} 와 판본(${v})이 같아요`);
    seen.set(v, f);
  }

  const base = process.argv[2];
  if (base) {
    const added = cp.execFileSync('git', ['diff', '--name-only', '--diff-filter=A', base, 'HEAD', '--', DIR], { encoding: 'utf8' })
      .split('\n').filter(Boolean).map((p) => p.split('/').pop()).filter((f) => files.includes(f));
    const names = new Map(files.map((f) => [f, definedNames(fs.readFileSync(`${DIR}/${f}`, 'utf8'))]));
    for (const f of added) {
      for (const g of files) {
        if (g <= f || added.includes(g)) continue;
        const both = [...names.get(f)].filter((n) => names.get(g).has(n));
        if (both.length) errors.push(`${f}: 이름이 더 뒤인 ${g} 도 같은 것을 정의해요 (${both.slice(0, 5).join(', ')}${both.length > 5 ? ' …' : ''}). main 을 머지해 그 정의를 바탕으로 고친 뒤 node scripts/new-migration.mjs --bump`);
      }
    }
    console.log(`새 마이그레이션 ${added.length}개 순서 확인 (기준 ${base})`);
  }

  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`마이그레이션 이름 ${files.length}개 확인`);
}

main();
