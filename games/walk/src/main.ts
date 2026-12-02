/**
 * 시아산책 화면 자리 (2단계에서 만든다). 지금은 규칙 · 서버 연결이 빌드되는지만 확인하는 자리표시.
 * 화면이 쓸 것: ./rules.ts (createRun · step · LogWriter · 그리기용 platAt · vineTip · emittedAt · yokaiAt), ./net/api.ts (WalkApi).
 */
import { STAGES, VIEW_W, VIEW_H } from './rules.ts';
import { LOCAL_MODE } from './net/api.ts';

const el = document.getElementById('app');
if (el) el.textContent = `시아산책 준비 중 — ${STAGES.length}판 · ${VIEW_W}×${VIEW_H}${LOCAL_MODE ? ' (테스트 모드)' : ''}`;
