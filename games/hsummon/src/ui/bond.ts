/**
 * 인연 (PRD '인연'): 캐릭터 창의 '인연' 탭 — 소개 한 줄 · 인사 말풍선 · 이야기 세 편 (잠김 · 새 이야기 · 읽음).
 * 규칙 (열리는 레벨 · 보상 · bond 동작) 은 bonds.ts, 글은 bonds-text.ts. 이야기는 스토리와 같은 대화 창 (fight.ts 의 playLines) 으로 보여 준다.
 * 처음 읽으면 bond 동작을 불러 다이아를 받고, 다시 읽기는 서버를 부르지 않는다.
 */
import { CHAR, DG, K, REGIONS, dayOf } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { BOND, BOND_N, bondRead, bondSt } from '../../../../supabase/functions/_shared/hsummon/bonds.ts';
import { BOND_TEXT } from '../../../../supabase/functions/_shared/hsummon/bonds-text.ts';
import type { Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { bgOf, faceOf } from '../battle/looks';
import { G, call, cur, esc, gotToast, ic, icon, now, showToast } from './core';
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

/**
 * '인연' 탭의 내용: 소개 한 줄 + 인연 길 (하트 세 칸을 잇는 줄 — 읽은 만큼 금빛) + 이야기 카드 세 장.
 * 카드 한 장 = 그 이야기가 펼쳐지는 곳의 그림 위에 나오는 인물들이 나란히 (소환사 문양 — 하트 — 그 캐릭터 · 잠깐 나오는 캐릭터는 작게, 아직 없는 캐릭터는 그림자),
 * 아래에 제목과 상태 (읽음 = 체크 띠 · 새 이야기 = 금빛 테와 빨간 점 + 받을 다이아 · 잠김 = 어두운 그림자와 자물쇠 + 필요한 레벨). 셋을 다 읽으면 길 전체가 빛난다.
 */
export function bondBody(c: string): string {
  const t = BOND_TEXT[c];
  if (!t) return '<p class="rule soft">이야기를 준비하고 있어요</p>';
  const st = G.s.chars.filter((x) => x.c === c).reduce((m, x) => Math.max(m, x.st), 1);
  const bg = sceneOf(c);
  const read = bondRead(G.s, c);
  const has = (id: string): boolean => G.s.chars.some((x) => x.c === id);
  const rows = t.ch.map((ch, i) => {
    const state = bondSt(G.s, c, i);
    const guests = [...new Set(ch.l.map(([who]) => who).filter((who) => who !== 'me' && who !== 'it' && who !== c && CHAR[who]))].slice(0, 2);
    const note = state === 'read' ? '다시 보기' : state === 'ready' ? '새 이야기' : state === 'wait' ? '앞 이야기 먼저' : `Lv.${BOND.lv[i]}`;
    const cast = `<span class="bcast"><img class="sum" alt="${SUMMONER}" src="${icon('gacha')}" /><i class="bheart"></i><img class="it" alt="${esc(CHAR[c].name)}" src="${faceOf(c, Math.min(st, 4))}" />${guests.map((g) => `<img class="gst${has(g) ? '' : ' no'}" alt="${esc(CHAR[g].name)}" src="${faceOf(g)}" />`).join('')}</span>`;
    const badge = state === 'read' ? '<i class="chk on"></i>' : state === 'ready' ? '<i class="dot"></i>' : `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
    return `<button class="bch bcard ${state}" type="button" data-bch="${i}"><span class="bpic" style="background-image:url('${bg.far}')">${cast}<em>${i + 1}</em>${badge}</span><b>${esc(ch.t)}</b><small>${note}</small>${state === 'read' ? '' : cur('dia', BOND.dia[i])}</button>`;
  }).join('');
  const track = `<div class="btrack${read >= BOND_N ? ' full' : ''}" aria-label="인연 ${read}/${BOND_N}">${t.ch.map((_, i) => `<i class="${i < read ? 'on' : ''}"></i>`).join('<u></u>')}<b>${read >= BOND_N ? '깊은 인연' : `인연 ${read}/${BOND_N}`}</b></div>`;
  // 깊은 인연의 보상: 세 편을 모두 읽으면 그 캐릭터가 조금 강해지고 칭호가 붙는다 (data.ts K.bondStat)
  const full = read >= BOND_N;
  const rew = `<p class="brew${full ? ' on' : ''}">${ic('promote')}<span><b>${full ? `칭호 · ${esc(CHAR[c].name)}의 벗` : '세 편을 모두 읽으면'}</b><small>체력 · 공격 +${K.bondStat}%${full ? ' 적용 중' : ' · 칭호'}</small></span>${full ? '<i class="chk on"></i>' : ''}</p>`;
  return `<p class="bintro">${esc(t.intro)}</p>${track}${rew}<div class="list bondl bcards${read >= BOND_N ? ' full' : ''}">${rows}</div>`;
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
  if (bondRead(G.s, c) >= BOND_N && i === BOND_N - 1) window.setTimeout(() => { G.d.sfx('claim'); showToast(`깊은 인연! ${CHAR[c].name}의 체력 · 공격 +${K.bondStat}%`, 2800); }, 1500);
}
