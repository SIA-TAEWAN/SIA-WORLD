import { damageShares, damageTotal, dmgText, type RunBuild } from '../game/build';
import { esc } from './app';
import { icon } from './icons';

/**
 * 무기별 피해 표 (일시정지 창·결과 화면이 함께 쓴다): 많이 준 순으로 아이콘 · 이름 · 막대 · 준 피해 · 비율.
 * 진화 무기는 진화 전 무기가 준 피해까지 한 줄로 합쳐져 있다 (game/build.ts 의 runBuild).
 * 준 피해가 하나도 없으면 빈 문자열.
 */
export function dmgTableHtml(b: RunBuild): string {
  const shares = damageShares(b);
  if (!shares.some((s) => s.dmg > 0)) return '';
  const rows = shares
    .map(
      (s) =>
        `<li class="${s.evolved ? 'evo' : ''}" title="${esc(s.name)} ${s.dmg.toLocaleString('ko-KR')} (${s.pct}%)"><em>${icon('w', s.id)}</em><span class="nm">${esc(s.name)}</span>` +
        `<span class="bar"><i style="width:${s.bar}%"></i></span><span class="amt">${dmgText(s.dmg)}</span><b>${s.pct}%</b></li>`,
    )
    .join('');
  const evoNote = shares.some((s) => s.evolved) ? '<p class="dmg-note">★ 진화 무기는 진화 전에 준 피해까지 더해요</p>' : '';
  return `<h4 class="dmg-head">무기별 피해 <small>총 ${dmgText(damageTotal(b))}</small></h4><ul class="dmg-bars">${rows}</ul>${evoNote}`;
}
