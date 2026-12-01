/** 시아상자 자리 표시 화면 (게임 화면은 3단계에서). 지금은 판 수만 보여 준다 */
import { LEVELS } from './rules.ts';

const app = document.getElementById('app')!;
app.style.cssText = 'max-width:480px;margin:30vh auto 0;text-align:center;font:20px/1.5 sans-serif;color:#2a1a10';
app.textContent = `시아상자 준비 중이에요 (판 ${LEVELS.length}개)`;
