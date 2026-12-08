/**
 * 조작 설정 (이 기기에만, localStorage 'siayokai:controls'): 버튼 크기 S/M/L · 왼손잡이(좌우 바꾸기) · 진동.
 * body 의 data-pad / data-hand 로 CSS 가 크기 · 자리를 바꾼다.
 */
export interface ControlSettings { size: 'S' | 'M' | 'L'; left: boolean; vibe: boolean }

const KEY = 'siayokai:controls';
const DEF: ControlSettings = { size: 'M', left: false, vibe: true };

export function loadControls(): ControlSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v === 'object') {
      return { size: v.size === 'S' || v.size === 'L' ? v.size : 'M', left: v.left === true, vibe: v.vibe !== false };
    }
  } catch { /* 기본값 */ }
  return { ...DEF };
}

export function saveControls(c: ControlSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* 저장 못 함 */ }
  applyControls(c);
}

export function applyControls(c: ControlSettings = loadControls()): void {
  document.body.dataset.pad = c.size;
  document.body.dataset.hand = c.left ? 'left' : 'right';
}

/** 조작 설정 창 안의 HTML (app.ts 가 창에 넣고 bindControls 로 잇는다) */
export function controlsHtml(c: ControlSettings): string {
  const seg = (v: string, label: string) => `<button type="button" class="seg${c.size === v ? ' sel' : ''}" data-size="${v}">${label}</button>`;
  return `<div class="setrows">
    <div class="setrow"><span>🎮 버튼 크기</span><div class="segs">${seg('S', '작게')}${seg('M', '보통')}${seg('L', '크게')}</div></div>
    <div class="setrow"><span>🤚 왼손잡이 (좌우 바꾸기)</span><button type="button" class="tog${c.left ? ' on' : ''}" data-tog="left">${c.left ? '켜짐' : '꺼짐'}</button></div>
    <div class="setrow"><span>📳 누를 때 진동</span><button type="button" class="tog${c.vibe ? ' on' : ''}" data-tog="vibe">${c.vibe ? '켜짐' : '꺼짐'}</button></div>
    <p class="hint">키보드: ← → ↑ ↓ / WASD 이동 · Z · Space 점프 · X · J 공격 · Esc 멈춤 · 게임패드: A 점프 · B 공격</p>
  </div>`;
}

export function bindControls(root: HTMLElement, onChange?: () => void): void {
  const c = loadControls();
  const redraw = () => {
    root.querySelectorAll<HTMLElement>('[data-size]').forEach(b => b.classList.toggle('sel', b.dataset.size === c.size));
    root.querySelectorAll<HTMLElement>('[data-tog]').forEach(b => {
      const on = c[b.dataset.tog as 'left' | 'vibe'];
      b.classList.toggle('on', on);
      b.textContent = on ? '켜짐' : '꺼짐';
    });
  };
  root.querySelectorAll<HTMLElement>('[data-size]').forEach(b => b.addEventListener('click', () => {
    c.size = b.dataset.size as ControlSettings['size'];
    saveControls(c); redraw(); onChange?.();
  }));
  root.querySelectorAll<HTMLElement>('[data-tog]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.tog as 'left' | 'vibe';
    c[k] = !c[k];
    saveControls(c); redraw(); onChange?.();
  }));
}
