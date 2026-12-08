#!/usr/bin/env node
// PreToolUse 훅: 이미 main 에 들어간(= 배포된) 마이그레이션 파일을 고치거나 지우지 못하게 막는다.
// 루트 CLAUDE.md: "Never edit a migration that has already been pushed; add a new file."
// - Edit · Write · MultiEdit · NotebookEdit: 대상 파일이 supabase/migrations/*.sql 이고 origin/main 에 있으면 거절
// - Bash: sed -i · perl -i · rm · mv · git mv · truncate · '>' 로 그런 파일을 건드리면 거절
// 새 파일(아직 main 에 없는 내 마이그레이션)은 자유롭게 고칠 수 있다. origin/main 을 모르면 막지 않는다.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const cwd = input.cwd || process.cwd();
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let root;
try { root = git('rev-parse', '--show-toplevel'); } catch { process.exit(0); }
try { git('rev-parse', '--verify', '--quiet', 'origin/main'); } catch { process.exit(0); }

const MIG = /^supabase\/migrations\/[^/]+\.sql$/;
const rel = (p) => path.relative(root, path.resolve(cwd, p)).split(path.sep).join('/');
const onMain = (r) => { try { git('cat-file', '-e', `origin/main:${r}`); return true; } catch { return false; } };

const ti = input.tool_input || {};
let hits = [];
if (input.tool_name === 'Bash') {
  const cmd = String(ti.command || '');
  const names = [...cmd.matchAll(/[\w./\\:-]*supabase[\\/]migrations[\\/][\w.-]+\.sql/g)].map((m) => m[0]);
  const destructive = /\b(sed|perl)\s+(-\w*\s+)*-i|\b(rm|mv|truncate|unlink)\b|\bgit\s+(mv|rm)\b/.test(cmd);
  const redirect = names.filter((n) => new RegExp(`>>?\\s*["']?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(cmd));
  const targets = destructive ? names : redirect;
  hits = targets.map(rel).filter((r) => MIG.test(r) && onMain(r));
} else {
  const file = ti.file_path || ti.notebook_path;
  if (file) {
    const r = rel(file);
    if (MIG.test(r) && onMain(r)) hits = [r];
  }
}
if (!hits.length) process.exit(0);

const reason = `이미 main 에 들어간(배포된) 마이그레이션은 고치지 않는다: ${[...new Set(hits)].join(', ')}. `
  + '운영 DB 에는 옛 내용이 이미 돌았다. 바꿀 내용은 새 파일로: node scripts/new-migration.mjs <이름> '
  + '(같은 함수를 다시 정의할 때는 가장 최근 정의를 찾아 그 위에 create or replace).';
process.stdout.write(JSON.stringify({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
}));
