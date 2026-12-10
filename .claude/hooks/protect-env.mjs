#!/usr/bin/env node
// PreToolUse 훅 (Edit · Write · MultiEdit · NotebookEdit): 비밀값 파일(.env · .env.local …)을 고치지 못하게 막는다.
// 루트 CLAUDE.md: FREESOUND_API_KEY 는 .env.local 에 있고 출력·커밋하지 않는다. 값은 사용자가 직접 넣는다.
// 견본 파일(.env.example · .env.sample)은 막지 않는다.
import path from 'node:path';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const ti = input.tool_input || {};
const file = ti.file_path || ti.notebook_path;
if (!file) process.exit(0);

const name = path.basename(String(file).split('\\').join('/'));
if (!/^\.env(\..+)?$/.test(name) || /\.(example|sample)$/.test(name)) process.exit(0);

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `${name} 은 비밀값 파일이라 편집하지 않는다. 필요한 값은 사용자에게 직접 넣어 달라고 한다.`,
  },
}));
