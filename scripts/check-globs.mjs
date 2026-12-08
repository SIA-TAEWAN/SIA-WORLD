#!/usr/bin/env node
// import.meta.glob 으로 가져오는 그림 중 이름을 그대로 적은 것(* 없는 패턴, {a,b} 는 펼친다)이 실제로 있는지 본다.
// glob 은 없는 파일을 조용히 건너뛰어서, 다른 게임 그림을 png → webp 로 바꾸면 빌드 · E2E 는 통과하고 그림만 코드 도형으로 바뀐다
// (12-08 시아에이스 엽전 그림 → 시아요괴행). check-shared.sh 에서 부른다.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');
const SKIP = new Set(['node_modules', 'dist', 'public', 'art', 'tests', 'scripts']);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* files(p);
    else if (/\.(ts|js|mjs)$/.test(name) && !name.endsWith('.d.ts')) yield p;
  }
}

/** {a,b} 펼치기 (겹친 중괄호는 바깥부터) */
function expand(pat) {
  const m = /\{([^{}]*)\}/.exec(pat);
  if (!m) return [pat];
  return m[1].split(',').flatMap((alt) => expand(pat.slice(0, m.index) + alt + pat.slice(m.index + m[0].length)));
}

/** import.meta.glob( 뒤 첫 인자(문자열 또는 문자열 배열)의 문자열들 */
function globArgs(src) {
  const out = [];
  const re = /import\.meta\.glob\s*(?:<[^>]*>)?\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    while (/\s/.test(src[i])) i++;
    let end;
    if (src[i] === '[') end = src.indexOf(']', i);
    else if (src[i] === "'" || src[i] === '"' || src[i] === '`') end = src.indexOf(src[i], i + 1);
    else continue;
    const arg = src.slice(i, end + 1);
    for (const s of arg.matchAll(/(['"`])([^'"`]+)\1/g)) out.push(s[2]);
  }
  return out;
}

const missing = [];
let checked = 0;
for (const pkg of readdirSync(gamesDir)) {
  const src = join(gamesDir, pkg, 'src');
  if (!existsSync(src)) continue;
  for (const f of files(src)) {
    const text = readFileSync(f, 'utf8');
    if (!text.includes('import.meta.glob')) continue;
    for (const pat of globArgs(text)) {
      if (pat.startsWith('!')) continue;
      // 끝이 .{png,webp} 처럼 확장자 고르기면 그중 하나만 있으면 된다
      const ext = /\.\{([\w,]+)\}$/.exec(pat);
      const exts = ext ? ext[1].split(',') : [''];
      const base = ext ? pat.slice(0, ext.index) : pat;
      for (const p of expand(base)) {
        if (/[*?[]/.test(p)) continue;
        checked++;
        const abs = p.startsWith('/') ? join(root, p) : resolve(dirname(f), p);
        if (!exts.some((e) => existsSync(e ? `${abs}.${e}` : abs))) missing.push(`${relative(root, f)}: ${p}${ext ? `.{${ext[1]}}` : ''}`);
      }
    }
  }
}

if (missing.length) {
  console.error(`import.meta.glob 이 가리키는 파일이 없음 (${missing.length}개):\n  ${missing.join('\n  ')}`);
  process.exit(1);
}
console.log(`import.meta.glob 이름 그대로 적은 파일 ${checked}개 확인`);
