/**
 * HTML 카드·부적·물약 모양 (보상·상점·덱 보기). 색은 shared/theme.js 값 (전투 캔버스의 카드와 같은 색).
 * 카드 틀(card-frame)을 읽었으면: 카드 그림 → 틀(그림 칸은 투명) → 종류색 곱하기 → 설명 칸·기력 구슬·글자 순서로 겹친다.
 * 틀을 못 읽었으면 코드 카드(종류색 바탕 + 글자 그림). 그림 하나하나도 못 읽으면 글자로 바뀐다.
 */
import { KIND_NAME, RARITY_NAME, cardCost, cardDef, cardName, cardText, keywordsOf, potionDef, relicDef } from '../game/rules';
import { artState, artUrl, cardPic, hasArt } from '../art';
import { COLOR, css } from '../theme';
import { DESC_BOX, DESC_LINE, fitDesc } from './fit';

/** 설명 글자: 칸에 맞는 크기 (넘치면 shrinkOverflow 가 더 줄인다) */
function descHtml(id: string, up?: boolean): string {
  const text = cardText(id, up);
  const f = fitDesc(text, DESC_BOX.html.w, DESC_BOX.html.h);
  return `<span class="gc-text" style="font-size:${f.size}px;line-height:${DESC_LINE}">${text}</span>`;
}

const KIND_CSS: Record<string, string> = {
  atk: css(COLOR.cardRed),
  def: css(COLOR.teamA),
  skill: css(COLOR.win),
  power: css(COLOR.accent),
  curse: css(COLOR.draw),
};
/** 등급 색 — 오른쪽 위 보석과 바깥 테두리 (기본은 표시 없음 · 일반은 회색 보석만 · 고급부터 굵은 테두리 · 내림카드는 보석 없이 회색 테두리) */
const RING_CSS: Record<string, string> = {
  basic: css(COLOR.lineSoft),
  common: css(COLOR.draw),
  uncommon: css(COLOR.teamA),
  legend: css(COLOR.primary),
  hero: css(COLOR.pink),
  hero2: css(COLOR.pink),
  curse: css(COLOR.draw),
};
const KIND_GLYPH: Record<string, string> = { atk: '⚔️', def: '🛡️', skill: '✨', power: '☀️', curse: '💀' };

/** 그림 한 장 (못 읽으면 대신 글자) */
export function artImg(name: string | null | undefined, fallback: string, cls = ''): string {
  if (!hasArt(name)) return `<span class="art-box noimg ${cls}"><i class="fb">${fallback}</i></span>`;
  return `<span class="art-box ${cls}"><img src="${artUrl(name)}" alt="" draggable="false" onerror="this.parentNode.classList.add('noimg')"><i class="fb">${fallback}</i></span>`;
}

/** 카드 그림 칸: 삽화(c-<id>)가 있으면 칸을 꽉 채우고, 못 읽으면 예전 아이콘 → 글자 순으로 바뀐다 */
function cardPicHtml(id: string, art: string, fallback: string): string {
  const pic = cardPic(id);
  if (!pic || !hasArt(pic)) return `<span class="gc-pic">${artImg(art, fallback)}</span>`;
  const old = hasArt(art) ? artUrl(art) : '';
  const onerr = `var p=this.closest('.gc-pic');if(p)p.classList.remove('full');if(this.dataset.old){this.src=this.dataset.old;this.dataset.old=''}else this.parentNode.classList.add('noimg')`;
  return `<span class="gc-pic full"><span class="art-box"><img src="${artUrl(pic)}" data-old="${old}" alt="" draggable="false" onerror="${onerr}"><i class="fb">${fallback}</i></span></span>`;
}

export function cardHtml(id: string, up?: boolean, extra = ''): string {
  const d = cardDef(id);
  const cost = cardCost(id, up);
  const costCls = up && cost < d.cost ? ' down' : '';
  const style = `--kind:${KIND_CSS[d.kind]};--ring:${RING_CSS[d.rarity]}`;
  const name = cardName(id, up);
  const ringed = d.rarity !== 'basic' && d.rarity !== 'common';
  const rar = `${ringed ? ' ringed' : ''}${d.rarity === 'legend' ? ' legend' : ''}`;
  const gem = d.rarity === 'basic' || d.rarity === 'curse' ? '' : '<span class="gc-gem"></span>';
  if (artState.frame) {
    const frame = artUrl('card-frame');
    return `<div class="gcard framed${up ? ' up' : ''}${rar}" style="${style};--frame:url('${frame}')" ${extra}>
      ${cardPicHtml(id, d.art, KIND_GLYPH[d.kind])}
      <img class="gc-frame" src="${frame}" alt="" draggable="false">
      <span class="gc-tint"></span>
      <span class="gc-desc"></span>
      <span class="gc-cost${costCls}">${hasArt('energy') ? `<img src="${artUrl('energy')}" alt="" draggable="false">` : ''}<b>${cost}</b></span>
      ${gem}
      <span class="gc-name${name.length > 5 ? ' long' : ''}">${name}</span>
      <span class="gc-kind">${KIND_NAME[d.kind]} · ${RARITY_NAME[d.rarity]}</span>
      ${descHtml(id, up)}
      ${d.rarity === 'legend' ? '<span class="gc-shine"></span>' : ''}
    </div>`;
  }
  return `<div class="gcard${up ? ' up' : ''}${rar}" style="${style}" ${extra}>
    <span class="gc-cost${costCls}">${cost}</span>
    ${gem}
    <span class="gc-name">${name}</span>
    <span class="gc-art">${artImg(d.art, KIND_GLYPH[d.kind])}</span>
    <span class="gc-kind">${KIND_NAME[d.kind]} · ${RARITY_NAME[d.rarity]}</span>
    ${descHtml(id, up)}
  </div>`;
}

/** 카드 묶음 아래 낱말 풀이 (소멸 · 젖음 …) — 나오는 낱말이 없으면 빈 글. relics·potions = 같이 보여 주는 부적·물약 */
export function keywordsHtml(cards: { id: string; up?: boolean }[], relics: string[] = [], potions: string[] = []): string {
  const list = keywordsOf(cards, [...relics.map((id) => relicDef(id).text), ...potions.map((id) => potionDef(id).text)]);
  if (!list.length) return '';
  return `<ul class="kw-list">${list.map((k) => `<li><b>${k.name}</b>${k.help}</li>`).join('')}</ul>`;
}

/** 부적 동그라미 (그림 · 못 읽으면 첫 글자) */
export function relicIcon(id: string, cls = 'relic-dot'): string {
  const r = relicDef(id);
  return `<span class="${cls} has-art">${artImg(r.art, r.name.slice(0, 1))}</span>`;
}

/** tail = 칸 안 오른쪽 끝에 붙일 것 (상점 가격) */
export function relicHtml(id: string, extra = '', tail = ''): string {
  const r = relicDef(id);
  const tag = r.rarity === 'boss' ? '<em class="tag">보스</em>' : r.rarity === 'uncommon' ? '<em class="tag blue">고급</em>' : '';
  return `<div class="item" ${extra}>${relicIcon(id)}<span class="item-main"><b>${r.name} ${tag}</b><small>${r.text}</small></span>${tail}</div>`;
}

export function potionIcon(id: string, cls = 'potion-dot'): string {
  return `<span class="${cls} has-art">${artImg(potionDef(id).art, '🧪')}</span>`;
}

export function potionHtml(id: string, extra = '', tail = ''): string {
  const p = potionDef(id);
  return `<div class="item" ${extra}>${potionIcon(id)}<span class="item-main"><b>${p.name}</b><small>${p.text}</small></span>${tail}</div>`;
}
