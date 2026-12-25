/**
 * 필살기 컷인 (전투 화면 위에 잠깐): 원소 색 띠가 비스듬히 열리고, 속도선이 지나가고, 캐릭터 그림이 밀려 들어오고, 이름표가 반대쪽에서 들어온다.
 * 그림은 카드에 쓰는 그 그림 (faceOf) — 새 그림 없음. 꾸밈은 cutin.css. 움직임 줄이기 · 컷인 끄기 · ×3 이면 fight.ts 가 부르지 않는다.
 */
import type { BU } from '../../../../supabase/functions/_shared/hsummon/battle.ts';
import { ELEM_CSS, faceOf } from '../battle/looks';
import './cutin.css';

/**
 * el (#cutin) 에 컷인을 그린다. ms = 떠 있는 시간 (배속으로 나눈 값): 그 뒤에 숨기는 것은 부른 쪽이 한다.
 * say = 그 캐릭터의 한마디 (인연의 필살기 대사, 없으면 안 그린다): 스킬 이름 아래에 작은 말풍선으로. 이름표와 함께 움직일 뿐 시간을 늘리지 않는다
 */
export function showCutin(el: HTMLElement, u: BU, name: string, ms: number, say = ''): void {
  el.textContent = '';
  const box = document.createElement('div');
  box.className = 'ux' + (u.side ? ' foe' : '');
  box.style.setProperty('--el', ELEM_CSS[u.elem] ?? '#ffd766');
  box.style.setProperty('--d', Math.round(ms) + 'ms');
  const img = document.createElement('img');
  img.className = 'ux-face';
  img.alt = '';
  img.src = faceOf(u.c, Math.min(u.st, 4));
  const plate = document.createElement('div');
  plate.className = 'ux-name' + (say ? ' says' : '');
  const b = document.createElement('b');
  b.textContent = name;
  plate.append(Object.assign(document.createElement('small'), { textContent: u.def.name }), b);
  if (say) plate.append(Object.assign(document.createElement('q'), { className: 'ux-say', textContent: say }));
  for (const c of ['ux-flash', 'ux-wipe', 'ux-lines']) box.append(Object.assign(document.createElement('i'), { className: c }));
  box.append(img, plate);
  el.append(box);
}
