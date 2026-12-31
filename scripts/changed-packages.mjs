// PR 에서 바뀐 파일로 '테스트·빌드할 패키지'를 고른다 (ci.yml).
//   node scripts/changed-packages.mjs <비교할 기준 커밋, 예: origin/main>   → packages=["games/tank", ...]
// 고르는 법
//  - games/<g>/ 가 바뀌면 그 패키지. games/lib · matgo · casino 등 games/ 바로 아래 것은 'games'(맞고·카지노)
//  - 다른 패키지 코드를 상대 경로로 가져오는 패키지도 같이 (예: 블록은 ../../pang/ 을 가져온다)
//  - supabase/migrations 가 바뀌면 테스트가 migrations 를 읽는 패키지, supabase/functions/_shared/<x> 는 그것을 가져오는 패키지
//  - 로비·shared·워크플로·scripts·e2e 처럼 모두에 닿는 파일이면 전부
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';

// 확인용: node scripts/changed-packages.mjs --files games/pang/src/x.js supabase/migrations/137_nyang_x.sql
// 전부: node scripts/changed-packages.mjs --all   (배포 deploy.yml 이 모든 패키지를 빌드할 때)
const args = process.argv.slice(2);
const files = args[0] === '--all' ? []
  : args[0] === '--files'
  ? args.slice(1)
  : cp.execFileSync('git', ['diff', '--name-only', `${args[0] ?? 'origin/main'}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);

const pkgs = ['games', ...fs.readdirSync('games').filter((d) => fs.existsSync(`games/${d}/package.json`)).map((d) => `games/${d}`)];
const ALL = [/^shared\//, /^index\.html$/, /^sw\.js$/, /^manifest\.webmanifest$/, /^offline\.html$/, /^e2e\//, /^scripts\//, /^\.github\//, /^package(-lock)?\.json$/];

// 패키지의 src·tests·scripts 글을 한 번만 읽어 둔다 (node_modules·dist 제외)
const textCache = new Map();
function textOf(pkg) {
  if (textCache.has(pkg)) return textCache.get(pkg);
  let out = '';
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'public', 'art', '.vite'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        // games/ 패키지는 다른 게임 폴더를 건너뛴다
        if (pkg === 'games' && dir === 'games' && fs.existsSync(path.join(p, 'package.json'))) continue;
        walk(p);
      } else if (/\.(ts|js|mjs|json)$/.test(e.name) && !e.name.endsWith('-lock.json')) out += fs.readFileSync(p, 'utf8') + '\n';
    }
  };
  walk(pkg);
  textCache.set(pkg, out);
  return out;
}

const pick = new Set();
let all = args[0] === '--all';
for (const f of files) {
  if (ALL.some((re) => re.test(f))) { all = true; continue; }
  const m = f.match(/^games\/([^/]+)\//);
  if (m && fs.existsSync(`games/${m[1]}/package.json`)) pick.add(`games/${m[1]}`);
  else if (f.startsWith('games/')) pick.add('games');
  else if (f.startsWith('supabase/migrations/')) {
    // 번호 바로 뒤 첫 낱말이 게임 폴더 이름(137_nyang_x.sql → nyang)이거나 그 파일을 이름으로 읽는 패키지.
    // 아무도 안 맞으면(137_review_x.sql 같은 검사 묶음) 전부. '_block' 이 '_blocked' 에 걸리지 않게 낱말 단위로 비교한다
    const file = path.basename(f);
    const first = file.replace(/\.sql$/, '').split('_')[1] ?? '';
    const hit = pkgs.filter((p) => (p !== 'games' && p.split('/')[1] === first) || textOf(p).includes(file));
    if (['matgo', 'gostop', 'casino', 'poker', 'holdem', 'blackjack', 'roulette'].includes(first)) hit.push('games');
    if (hit.length) hit.forEach((p) => pick.add(p));
    else all = true;
  }
  else if (f.startsWith('supabase/functions/')) {
    // _shared/<게임>/… → '_shared/<게임>/' 을 가져오는 패키지, _shared/<파일>.ts(맞고·카지노 엔진 등) → 'games' + 그 이름을 가져오는 패키지,
    // <함수 이름>/… (Edge Function 본체) → 그 함수 폴더를 가져오는 패키지
    const rest = f.slice('supabase/functions/'.length).split('/');
    let key;
    if (rest[0] === '_shared' && rest.length > 2) key = `_shared/${rest[1]}/`;
    // _shared 바로 아래 파일(rng.ts · 맞고·카지노 엔진)은 게임별 규칙도 안에서 가져다 쓸 수 있어 _shared 를 쓰는 패키지 전부
    else if (rest[0] === '_shared') { key = '_shared/'; pick.add('games'); }
    else {
      key = `${rest[0]}/`;
      // <게임>-finish · <게임>-action 폴더는 그 게임 패키지 (nyang-action → games/nyang), 그 밖(game-action · game-timeout)은 맞고·카지노
      // 함수 이름과 패키지 폴더가 다른 것: race-finish → games/running (규칙 폴더도 _shared/race)
      const ALIAS = { race: 'running' };
      const g0 = rest[0].match(/^([a-z]+)-(finish|action)$/)?.[1];
      const g = g0 ? ALIAS[g0] ?? g0 : undefined;
      if (g && g !== 'game' && fs.existsSync(`games/${g}/package.json`)) pick.add(`games/${g}`);
      else pick.add('games');
    }
    for (const p of pkgs) if (textOf(p).includes(key)) pick.add(p);
  }
}
// 다른 패키지를 상대 경로로 가져오는 패키지도 (블록 → 팡팡)
let grew = true;
while (grew) {
  grew = false;
  for (const p of pkgs) {
    if (pick.has(p)) continue;
    for (const q of [...pick]) {
      if (q === 'games') continue;
      const name = q.split('/')[1];
      // src/ 코드든 public/ 그림이든 (트래픽은 ../../twelve/public/art 대원 그림 · 여러 게임의 바닥 그림을 가져온다)
      if (new RegExp(String.raw`(?:\.\./)+` + name + '/(?:src|public)/').test(textOf(p))) { pick.add(p); grew = true; break; }
    }
  }
}

// direct = 공용 파일 때문에 '전부'가 되기 전, 실제로 바뀐 패키지 + 그것을 상대 경로로 가져오는 패키지(블록 → 팡팡).
// 오래 걸리는 봇 시험(시아의탑 등반)은 이 목록에 든 패키지에서만 돈다 (ci.yml 의 SLOW_TESTS)
const direct = pkgs.filter((p) => pick.has(p));
if (all) pkgs.forEach((p) => pick.add(p));

const list = pkgs.filter((p) => pick.has(p));
console.error(`바뀐 파일 ${files.length}개 → ${all ? '모두에 닿는 파일이 있어 전부' : list.join(' ') || '(테스트할 패키지 없음)'}${all && direct.length ? ` (직접: ${direct.join(' ')})` : ''}`);
console.log(`packages=${JSON.stringify(list)}`);
console.log(`direct=${JSON.stringify(direct)}`);
