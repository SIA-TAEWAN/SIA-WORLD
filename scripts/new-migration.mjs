// 새 마이그레이션 파일 만들기 · 이름 옮기기 (이름 규칙은 scripts/check-migrations.mjs 맨 위).
//   node scripts/new-migration.mjs <이름>            supabase/migrations/<지금 UTC 시각>_<이름>.sql 을 만든다
//   node scripts/new-migration.mjs --rename <파일>    그 파일을 지금 시각 이름으로 (예전 번호 이름으로 만든 것 바꾸기)
//   node scripts/new-migration.mjs --bump [기준]      기준(기본 origin/main)에 없는 내 새 파일을 모두 지금 시각으로 옮긴다 (순서는 그대로)
//                                                    — check-migrations 의 순서 검사에 걸렸을 때. 옮기기 전에 main 을 머지한다.
// 파일 이름을 주석 · 문서에 적었다면 같이 고친다 (옮긴 이름을 알려 준다).
import fs from 'node:fs';
import cp from 'node:child_process';

const DIR = 'supabase/migrations';
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
const restOf = (f) => f.replace(/^\d+_/, '');

/** 지금부터 1초씩 뒤로, 아직 없는 판본 */
function freshStamps(count) {
  const used = new Set(fs.readdirSync(DIR).map((f) => /^(\d+)_/.exec(f)?.[1]));
  const out = [];
  for (let t = Date.now(); out.length < count; t += 1000) {
    const s = stamp(new Date(t));
    if (!used.has(s)) { used.add(s); out.push(s); }
  }
  return out;
}

function rename(list) {
  const stamps = freshStamps(list.length);
  list.forEach((f, i) => {
    const to = `${stamps[i]}_${restOf(f)}`;
    fs.renameSync(`${DIR}/${f}`, `${DIR}/${to}`);
    console.log(`${f} → ${to}`);
  });
}

const [a, b] = process.argv.slice(2);
if (!a) {
  console.error('쓰는 법: node scripts/new-migration.mjs <이름> | --rename <파일> | --bump [기준]');
  process.exit(1);
} else if (a === '--rename') {
  const f = (b ?? '').split(/[\\/]/).pop();
  if (!f || !fs.existsSync(`${DIR}/${f}`)) { console.error(`${DIR}/${f} 가 없어요`); process.exit(1); }
  rename([f]);
} else if (a === '--bump') {
  const base = b ?? 'origin/main';
  const onBase = new Set(cp.execFileSync('git', ['ls-tree', '--name-only', base, `${DIR}/`], { encoding: 'utf8' }).split('\n').map((p) => p.split('/').pop()));
  const mine = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && !onBase.has(f)).sort();
  if (!mine.length) console.log(`${base} 에 없는 새 파일이 없어요`);
  rename(mine);
} else {
  const name = a.replace(/\.sql$/, '').replace(/^\d+_/, '');
  if (!/^[a-z0-9_]+$/.test(name)) { console.error('이름은 영어 소문자 · 숫자 · _ 만 (예: fruit_rules2)'); process.exit(1); }
  const file = `${DIR}/${freshStamps(1)[0]}_${name}.sql`;
  fs.writeFileSync(file, `-- ${name}\n`);
  console.log(file);
}
