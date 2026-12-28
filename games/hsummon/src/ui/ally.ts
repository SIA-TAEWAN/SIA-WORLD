/**
 * 도우미: 다른 소환사의 대표 캐릭터를 스테이지에 데려간다. 규칙 · 숫자는 supabase/functions/_shared/hsummon/helper.ts.
 * 스테이지 준비 창의 한 줄 (allyRow) → 고르는 창 (allyPop: 후보 셋과 내 대표).
 */
import { CHAR, powerOf } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { HP, hpCap, hpLeft, hpRep, type Helper } from '../../../../supabase/functions/_shared/hsummon/helper.ts';
import { charOf, specOf, type HsState } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { $, G, call, charCard, esc, ic, num, ownCard, pop, showToast, title } from './core';

const asSpan = (h: string): string => h.replace('<button', '<span').replace('</button>', '</span>');
/** 준비 창의 한 줄. 데려가는 중이면 누구의 캐릭터인지와 '빼기' */
export function allyRow(s: HsState, help?: Helper): string {
  const left = hpLeft(s);
  return `<button class="row plate hprow${help ? ' on' : ''}" type="button" id="hpBtn"${!help && left <= 0 ? ' disabled' : ''}>${ic('party')}<span><b>${help ? `${esc(help.n)}의 ${CHAR[help.s.c].name}` : left > 0 ? '도우미 데려가기' : '오늘은 도우미를 다 불렀어요'}</b></span><em>${help ? '빼기' : `${left}/${HP.tries}`}</em></button>`;
}
/** 후보와 내 대표. 고르면 pick(후보), 그냥 돌아가면 pick() */
export async function allyPop(pick: (x?: Helper) => void): Promise<void> {
  if (!(await call('hpFind'))) return;
  const s = G.s, hp = s.hp;
  if (!hp) return;
  const top = s.chars.reduce((a, c) => Math.max(a, c.lv), 1);
  const rows = hp.list.map((x) => {
    const c = hpCap(x.s, top);
    return `<div class="row plate hpone">${asSpan(charCard(c.c, { st: c.st, lv: c.lv, tr: c.tr, cls: 'small' }))}<span><b>${esc(x.n)}</b><small>${CHAR[c.c].name}${x.i < 0 ? ' · 용병' : ''}<br/>${ic('power', '전투력')}${num(powerOf(c))}</small></span><button class="btn" type="button" data-hp="${x.i}">함께</button></div>`;
  }).join('');
  const rep = hp.off ? undefined : hpRep(s, { specOf, charOf });
  const p = pop(`${title('도우미', 'party')}<p class="hint">한 명을 데려가요 · 오늘 ${hpLeft(s)}번 남음</p><div class="list">${rows}</div>
    <div class="sec">내 대표<small>빌려주면 골드 ${num(HP.reward.gold)} · 하루 ${HP.pay}번까지</small></div>
    <div class="row plate hpone">${rep ? asSpan(ownCard(rep, { cls: 'small' })) : ic('lock')}<span><b>${rep ? CHAR[rep.c].name : '내놓지 않았어요'}</b><small>${rep ? '다른 소환사가 데려갈 수 있어요' : '아무도 데려가지 않아요'}</small></span><button class="btn quiet" type="button" id="hpRep">바꾸기</button></div>
    <button class="btn quiet" type="button" id="back">돌아가기</button>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-hp]')) b.onclick = () => { G.d.sfx('equip'); pick(hp.list.find((x) => x.i === Number(b.dataset.hp))); };
  $('#hpRep', p).onclick = () => { G.d.sfx('button'); repPop(pick); };
  $('#back', p).onclick = () => pick();
}
/** 내 대표 고르기 */
function repPop(pick: (x?: Helper) => void): void {
  const s = G.s;
  const now = s.hp?.off ? undefined : hpRep(s, { specOf, charOf });
  const own = s.chars.slice().sort((x, y) => powerOf(specOf(s, y)) - powerOf(specOf(s, x))).map((ch) => ownCard(ch, { cls: ch.u === now?.u ? 'sel' : '' })).join('');
  const p = pop(`${title('내 대표', 'party')}<p class="hint">닉네임과 이 캐릭터만 보여요</p><div class="cards five arpick">${own}</div>
    <div class="two"><button class="btn quiet" type="button" id="back">돌아가기</button><button class="btn quiet" type="button" id="hpOff"${s.hp?.off ? ' disabled' : ''}>내놓지 않기</button></div>`, { wide: true });
  const set = async (u: number, say: string): Promise<void> => { if (await call('hpSet', [u])) { G.d.sfx('equip'); showToast(say); void allyPop(pick); } };
  for (const b of p.querySelectorAll<HTMLElement>('.arpick [data-u]')) b.onclick = () => void set(Number(b.dataset.u), '대표를 바꿨어요');
  $('#hpOff', p).onclick = () => void set(-1, '이제 아무도 데려가지 않아요');
  $('#back', p).onclick = () => void allyPop(pick);
}
