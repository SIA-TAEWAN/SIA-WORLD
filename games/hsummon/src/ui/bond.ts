/**
 * 인연 (PRD '인연'): 캐릭터 창의 '인연' 탭 — 소개 한 줄 · 인사 말풍선 · 이야기 세 편 (잠김 · 새 이야기 · 읽음).
 * 규칙 (열리는 레벨 · 보상 · bond 동작) 은 bonds.ts, 글은 bonds-text.ts. 이야기는 스토리와 같은 대화 창 (fight.ts 의 playLines) 으로 보여 준다.
 * 처음 읽으면 bond 동작을 불러 다이아를 받고, 다시 읽기는 서버를 부르지 않는다.
 */
import { CHAR, DG, REGIONS, dayOf } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { BOND, BOND_N, bondRead, bondSt } from '../../../../supabase/functions/_shared/hsummon/bonds.ts';
import { BOND_TEXT } from '../../../../supabase/functions/_shared/hsummon/bonds-text.ts';
import type { Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { bgOf, faceOf } from '../battle/looks';
import { G, call, cur, esc, gotToast, icon, now, showToast } from './core';
import { playLines, type TalkLine } from './fight';

/** 이야기 속의 '나': 플레이어는 얼굴 대신 소환 문양으로 나온다 */
const SUMMONER = '소환사';

/** 그 캐릭터의 새 이야기를 지금 읽을 수 있나 (탭의 빨간 점) */
export const bondNew = (c: string): boolean => { const n = bondRead(G.s, c); return n < BOND_N && bondSt(G.s, c, n) === 'ready'; };
/** 오늘의 인사 (둘이면 날마다 번갈아): 창을 다시 그려도 바뀌지 않는다 */
export function bondHi(c: string): string {
  const l = BOND_TEXT[c]?.hi ?? [];
  return l.length ? l[(dayOf(now()) + c.length) % l.length] : '';
}
/** 이야기가 펼쳐지는 곳: 몬스터와 지역 보스는 제 지역 · 탑과 던전의 보스는 그곳 · 기사는 초원의 야영지 */
function sceneOf(c: string): { far: string; ground?: string } {
  const region = CHAR[c].region || REGIONS.findIndex((r) => r.boss === c) + 1;
  if (region) return bgOf('stage', (region - 1) * 10);
  if (c === 'b_tower') return bgOf('tower', 1);
  const dg = DG.findIndex((d) => d.boss === c);
  return dg >= 0 ? bgOf('dg', dg) : bgOf('stage', 0);
}

/** '인연' 탭의 내용: 소개 한 줄 + 이야기 세 줄 (읽음 = 체크 · 새 이야기 = 금빛 줄과 빨간 점 · 잠김 = 자물쇠와 필요한 레벨) */
export function bondBody(c: string): string {
  const t = BOND_TEXT[c];
  if (!t) return '<p class="rule soft">이야기를 준비하고 있어요</p>';
  const rows = t.ch.map((ch, i) => {
    const st = bondSt(G.s, c, i);
    const mark = st === 'read' ? '<i class="chk on"></i>' : st === 'ready' ? `<b class="bno">${i + 1}</b>` : `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
    const note = st === 'read' ? '다시 보기' : st === 'ready' ? '새 이야기' : st === 'wait' ? '앞 이야기를 먼저 읽어요' : `Lv.${BOND.lv[i]}에 열려요`;
    return `<button class="row plate bch ${st}" type="button" data-bch="${i}">${mark}<span><b>${esc(ch.t)}</b><small>${note}</small></span>${st === 'read' ? '' : cur('dia', BOND.dia[i])}${st === 'ready' ? '<i class="dot"></i>' : ''}</button>`;
  }).join('');
  return `<p class="bintro">${esc(t.intro)}</p><div class="list bondl">${rows}</div>`;
}
/** 이야기 줄을 누르면: 읽을 수 있으면 보여 주고, 처음이면 읽었다고 적어 보상을 받는다. back = 캐릭터 창을 다시 그린다 */
export function onBond(p: ParentNode, c: string, st: number, back: () => void): void {
  for (const b of p.querySelectorAll<HTMLElement>('[data-bch]')) b.onclick = () => {
    const i = Number(b.dataset.bch);
    const state = bondSt(G.s, c, i);
    if (state === 'lock' || state === 'wait') { G.d.sfx('ui_deny'); return showToast(state === 'wait' ? '앞 이야기를 먼저 읽어요' : `${CHAR[c].name} Lv.${BOND.lv[i]}에 열려요`); }
    void play(c, i, st, back);
  };
}
async function play(c: string, i: number, st: number, back: () => void): Promise<void> {
  const ch = BOND_TEXT[c]?.ch[i];
  if (!ch) return;
  const first = bondSt(G.s, c, i) === 'ready';
  G.d.sfx('ui_open');
  await playLines(ch.l.map(([who, text]): TalkLine => {
    if (who === 'me') return { cls: 'sum', face: icon('gacha'), name: SUMMONER, text };
    // 그 캐릭터는 지금 모습으로, 잠깐 나오는 다른 캐릭터는 처음 모습으로
    const id = who !== 'it' && CHAR[who] ? who : c;
    return { cls: id === c ? 'it' : 'guest', face: faceOf(id, id === c ? st : 1), name: CHAR[id].name, text };
  }), sceneOf(c));
  // 창을 바로 다시 연다 (서버의 답을 기다리는 동안 뒤 화면이 비치지 않게). 그동안은 눌리지 않는다 (body.busy)
  back();
  if (!first) return;
  const r = await call('bond', [c, i]);
  // 실패는 call 이 알린다: 줄은 '새 이야기'로 남아 다시 읽으면 된다
  if (!r) return;
  if (document.querySelector('.pop .bondl')) back();
  gotToast(r.out.reward as Reward);
}
