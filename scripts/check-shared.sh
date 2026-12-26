#!/usr/bin/env bash
# 로비·공용 코드 검사 (deploy.yml · ci.yml 이 같이 쓴다). 저장소 맨 위에서 돈다.
# shared/*.js · index.html · sw.js 는 빌드를 거치지 않고 그대로 올라간다 → 문법 오류만이라도 배포 전에 잡는다
set -euo pipefail
cd "$(dirname "$0")/.."
for f in shared/*.js; do node --check "$f" || exit 1; done
# 앱(PWA) 서비스 워커: 최상위 sw.js 도 빌드 없이 그대로 올라간다
node --check sw.js
# 새 게임 등록에서 빠진 곳 (묶음 · 채널 · 랭킹 탭 · game_open · E2E · 배경음 · PWA · CLAUDE.md)
node scripts/check-games.mjs
# 공용 그림 PNG 옆의 webp (실행 중에는 webp 를 받는다): 있는지 · 크기 같은지 · PNG 만 다시 그리지 않았는지
node scripts/check-webp.mjs
# 다른 게임 그림을 import.meta.glob 으로 가져올 때 이름 그대로 적은 파일이 있는지 (없으면 조용히 코드 도형이 된다)
node scripts/check-globs.mjs
# 마이그레이션 파일 이름 (시각 이름 · 같은 판본 두 개 없음)
node scripts/check-migrations.mjs
# 해피코인 지급 경로: 지갑의 해피코인을 바꾸는 함수가 '코인 내역'(my_coin_history · shared/coin-history.js)의 목록과 같은지 (새 지급 경로가 내역에서 빠지지 않게)
node scripts/check-coin-sources.mjs
grep -q "__SW_VERSION__" sw.js || { echo 'sw.js 에 판본 자리(__SW_VERSION__)가 없어요'; exit 1; }
node -e "JSON.parse(require('fs').readFileSync('manifest.webmanifest','utf8'))"
# index.html · cards/index.html (카드 페이지) · legal/index.html (약관 · 정책 페이지) 의 인라인 스크립트를 꺼내 파일로 쓰고 각각 node --check (type=module 은 .mjs)
node --input-type=module <<'JS'
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cp from 'node:child_process';
for (const page of ['index.html', 'cards/index.html', 'legal/index.html']) {
  const html = fs.readFileSync(page, 'utf8');
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  let i = 0;
  while ((m = re.exec(html))) {
    const attrs = m[1] ?? '';
    if (/\ssrc\s*=/.test(attrs) || !m[2].trim()) continue;
    const ext = /type\s*=\s*["']?module/i.test(attrs) ? 'mjs' : 'cjs';
    const f = path.join(os.tmpdir(), `${page.replace(/\W/g, '-')}-inline-${i++}.${ext}`);
    fs.writeFileSync(f, m[2]);
    cp.execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
  }
  if (!i) throw new Error(`${page} 에서 인라인 스크립트를 찾지 못했어요`);
  console.log(`${page} 인라인 스크립트 ${i}개 문법 확인`);
}
JS
# index.html·cards/index.html·legal/index.html·shared/*.js 가 이름으로 가져오는 것이 그 공용 파일에 실제로 있는지 (없으면 브라우저에서 모듈 전체가 안 열린다)
node --input-type=module <<'JS'
import fs from 'node:fs';
import path from 'node:path';
// 이름을 붙여 가져오는 것(import { a, b as c } from './shared/x.js')이 그 파일에 실제로 export 돼 있는지
const exportsOf = new Map();
const exportNames = (file) => {
  if (exportsOf.has(file)) return exportsOf.get(file);
  const src = fs.readFileSync(file, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/^\s*export\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([\w$]+)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^\s*export\s*\{([^}]*)\}/gm))
    for (const part of m[1].split(',')) {
      const p = part.trim().split(/\s+as\s+/);
      if (p[0]) names.add((p[1] ?? p[0]).trim());
    }
  exportsOf.set(file, names);
  return names;
};
const sources = ['index.html', 'cards/index.html', 'legal/index.html'].map((f) => [f, fs.readFileSync(f, 'utf8')]);
for (const f of fs.readdirSync('shared')) if (f.endsWith('.js')) sources.push([`shared/${f}`, fs.readFileSync(`shared/${f}`, 'utf8')]);
const bad = [];
let n = 0;
for (const [from, src] of sources) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/\bimport\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*['"](\.{1,2}\/[^'"]+\.js)['"]/g)) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), m[2]));
    if (!target.startsWith('shared/')) continue;
    if (!fs.existsSync(target)) {
      bad.push(`${from}: ${m[2]} 파일이 없어요`);
      continue;
    }
    const names = exportNames(target);
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (!name) continue;
      n++;
      if (!names.has(name)) bad.push(`${from}: '${name}' 이(가) ${target} 에 export 돼 있지 않아요`);
    }
  }
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
if (!n) throw new Error('가져오는 이름을 하나도 찾지 못했어요');
console.log(`공용 모듈 가져오기 ${n}개 확인`);
JS
# shared/*.js 타입 검사: 기준선에 없는 새 오류만 막는다 (TypeScript 는 e2e/node_modules — 먼저 cd e2e && npm ci)
node scripts/check-shared-types.mjs
# deploy.yml: 게임 패키지는 matrix 로 저절로 (changed-packages.mjs --all) → 패키지마다 npm ci 할 package-lock.json 이 있는지,
# Edge Function 폴더마다 배포 줄(deploy_fn <이름>)이 있는지 (빠지면 머지 뒤 배포에서야 막히거나 함수가 안 올라간다)
node - <<'JS'
const fs = require('fs');
const yml = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
const miss = [];
if (!yml.includes('changed-packages.mjs --all')) miss.push('plan: changed-packages.mjs --all 로 패키지 찾기');
if (!yml.includes('pkg: ${{ fromJSON(needs.plan.outputs.packages) }}')) miss.push('package: matrix pkg');
const pkgs = ['games', ...fs.readdirSync('games').map((d) => 'games/' + d)].filter((p) => fs.existsSync(p + '/package.json'));
for (const p of pkgs) if (!fs.existsSync(p + '/package-lock.json')) miss.push(p + ': package-lock.json (npm ci)');
const fns = fs.readdirSync('supabase/functions').filter((d) => !d.startsWith('_') && fs.existsSync(`supabase/functions/${d}/index.ts`));
for (const f of fns) if (!new RegExp(`deploy_fn ${f} `).test(yml)) miss.push(`Edge Function ${f}: deploy_fn 줄`);
if (miss.length) { console.error('deploy.yml 확인 실패:\n' + miss.join('\n')); process.exit(1); }
console.log(`deploy.yml 확인: 패키지 ${pkgs.length}개 · 함수 ${fns.length}개`);
JS
