// PostToolUse (Edit|Write|MultiEdit): 사이트 전체가 쓰는 공용 스크립트의 문법을 바로 확인한다.
// shared/*.js 또는 sw.js 를 고친 뒤 node --check 가 실패하면 exit 2 로 Claude 에게 알려 고치게 한다.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try { input = JSON.parse(raw); } catch { process.exit(0); }

const file = input.tool_input?.file_path;
if (!file) process.exit(0);
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const abs = path.resolve(root, file);
const rel = path.relative(root, abs).split(path.sep).join('/');
if (!/^shared\/[^/]+\.js$/.test(rel) && rel !== 'sw.js') process.exit(0);

try {
  execFileSync(process.execPath, ['--check', abs], { stdio: ['ignore', 'ignore', 'pipe'] });
} catch (e) {
  process.stderr.write(`node --check 실패: ${rel} (공용 파일 — 모든 게임이 깨집니다)\n${e.stderr?.toString() || e.message}\n`);
  process.exit(2);
}
process.exit(0);
