// shared/*.js 를 TypeScript(checkJs)로 검사해, 기준선(scripts/shared-types-baseline.txt)에 없는 '새' 오류가 있으면 실패한다.
// shared/*.js 는 빌드 없이 모든 게임이 실행 중에 불러오므로, 여기서 틀리면 모든 게임이 같이 깨진다.
//   node scripts/check-shared-types.mjs            검사
//   node scripts/check-shared-types.mjs --update   지금 오류를 기준선으로 저장 (오류를 고쳐 줄었을 때)
// 기준선은 줄 번호 없이 '파일 · 오류 번호 · 메시지' 별 개수로 적어 두어, 다른 줄을 고쳐도 흔들리지 않는다.
// TypeScript 는 e2e/node_modules 의 것을 쓴다 (cd e2e && npm ci).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(path.join(root, 'e2e', 'package.json'));
const ts = require('typescript');

const cfgPath = path.join(here, 'tsconfig.shared.json');
const cfg = ts.getParsedCommandLineOfConfigFile(cfgPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); } });
if (cfg.errors.length) throw new Error(cfg.errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
if (!cfg.fileNames.length) throw new Error('타입 검사할 shared 파일을 하나도 찾지 못했어요 (tsconfig.shared.json include)');
const program = ts.createProgram(cfg.fileNames, cfg.options);
const diags = ts.getPreEmitDiagnostics(program);

const now = new Map();
const where = new Map();
for (const d of diags) {
  const file = d.file ? path.relative(root, d.file.fileName).split(path.sep).join('/') : '(설정)';
  const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ').replace(/\s+/g, ' ');
  const key = `${file}\tTS${d.code}\t${msg}`;
  now.set(key, (now.get(key) ?? 0) + 1);
  if (d.file && d.start != null) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    (where.get(key) ?? where.set(key, []).get(key)).push(`${file}:${line + 1}:${character + 1}`);
  }
}

const basePath = path.join(here, 'shared-types-baseline.txt');
const dump = (m) => [...m].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${n}\t${k}`).join('\n') + '\n';

if (process.argv.includes('--update')) {
  fs.writeFileSync(basePath, '# shared/*.js 타입 검사 기준선 — node scripts/check-shared-types.mjs --update 로만 고친다\n# 개수\t파일\t오류\t메시지\n' + dump(now));
  console.log(`기준선 저장: 오류 ${diags.length}개`);
  process.exit(0);
}

const base = new Map();
if (fs.existsSync(basePath))
  // Windows 체크아웃은 줄 끝이 CRLF 일 수 있다 (core.autocrlf) → \r 까지 떼고 읽는다
  for (const line of fs.readFileSync(basePath, 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [n, ...rest] = line.split('\t');
    base.set(rest.join('\t'), Number(n));
  }

const added = [];
let fixed = 0;
for (const [k, n] of now) if (n > (base.get(k) ?? 0)) added.push([k, n - (base.get(k) ?? 0)]);
for (const [k, n] of base) if ((now.get(k) ?? 0) < n) fixed += n - (now.get(k) ?? 0);

if (added.length) {
  console.error('shared/*.js 에 새 타입 오류가 생겼어요:');
  for (const [k, n] of added) {
    const [, code, msg] = k.split('\t');
    console.error(`  ${(where.get(k) ?? [k.split('\t')[0]]).slice(-n).join(', ')}  ${code} ${msg}`);
  }
  console.error('고칠 수 없는 경우(브라우저 API 등)는 JSDoc 로 타입을 알려 주세요. 예: /** @type {HTMLInputElement} */ (el)');
  process.exit(1);
}
console.log(`shared/*.js 타입 검사 통과 (기준선 오류 ${diags.length}개${fixed ? `, 기준선보다 ${fixed}개 줄었어요 → --update 로 기준선을 낮춰 주세요` : ''})`);
