/**
 * 링 칸 · 물건 · 주문 아이콘과 이름 (HTML 정보판 · 링 고르기 · 상점 · 터치 버튼 · 줍기 글자).
 * 그림 (public/art/icon, 96×96 — assets.ts iconUrl · spellIconUrl) 을 <img> 로 얹고, 못 불러오면 이모지가 그대로 보인다.
 */
import {
  ACCESSORIES, MAGIC_RINGS, RING_NAMES, isMagicRing, isSpell, ringItemOf, type AccId, type RingId, type RingKind, type SpellId,
} from '../rules.ts';
import { ICON_READY, iconUrl, spellIconUrl } from '../assets.ts';

export const SPELL_ICON: Record<SpellId, string> = {
  arrow: '✨', fireball: '🔥', bolt: '⚡', ice: '❄️', haste: '💨', meteor: '☄️', heal: '💚', hold: '⛓️', bless: '🙏', holy: '🌟',
};
const ITEM_ICON: Record<string, string> = {
  dagger: '🗡️', sarrow: '🏹', hammer: '🔨', oil: '🛢️', dart: '📍', potion: '🧪', bigPotion: '⚗️', cloak: '🧥',
};

/** 링 칸 종류 → 주문 (반지는 그 주문, 주문이 아니면 null) */
export function spellOf(k: RingKind): SpellId | null {
  if (isMagicRing(k)) return MAGIC_RINGS[k as RingId].spell;
  if (isSpell(k)) return k as SpellId;
  return null;
}

/** 이모지 한 글자 (반지는 그 주문 그림) */
export function ringEmoji(k: RingKind): string {
  const sp = spellOf(k);
  return sp ? SPELL_ICON[sp] : ITEM_ICON[k] ?? '•';
}
/**
 * 아이콘 한 칸: 이모지 위에 그림을 얹는다. 그림이 불러와지면 (.ok) 이모지를 감춘다 — 이미 불러온 주소는 처음부터 .ok.
 * 주소는 전체 주소 (배포 base './' 에서도 같은 파일을 가리키게).
 */
export function iconHtml(code: string, emoji: string, u: string | null = iconUrl(code)): string {
  if (!u) return `<span class="emo">${emoji}</span>`;
  return `<span class="icw${ICON_READY.has(u) ? ' ok' : ''}"><span class="emo">${emoji}</span><img src="${u}" alt="" draggable="false" data-ico></span>`;
}
/** 문서에 한 번: 아이콘 그림이 오면 이모지를 감추고, 못 오면 그림을 치운다 (load · error 는 번지지 않아 capture 로 듣는다) */
export function watchIcons(root: Document | HTMLElement = document) {
  root.addEventListener('load', (e) => { const t = e.target; if (t instanceof HTMLImageElement && t.dataset.ico !== undefined) { ICON_READY.add(t.src); t.parentElement?.classList.add('ok'); } }, true);
  root.addEventListener('error', (e) => { const t = e.target; if (t instanceof HTMLImageElement && t.dataset.ico !== undefined) { t.parentElement?.classList.remove('ok'); t.remove(); } }, true);
}
/** 링 칸 HTML: 반지 · 던지는 것 · 주문 그림 (이모지일 때 반지는 오른쪽 아래 작은 💍) */
export function ringIconHtml(k: RingKind): string {
  const emo = isMagicRing(k) ? `${ringEmoji(k)}<i class="ringmark">💍</i>` : ringEmoji(k);
  return iconHtml(k, emo, isSpell(k) ? spellIconUrl(k) : iconUrl(k));
}
/** 주문 그림 (직업 고르기의 주문 목록) */
export const spellIconHtml = (id: SpellId) => iconHtml(id, SPELL_ICON[id], spellIconUrl(id));
/** 상점 · 물건 그림: 물건 글자 → 그림 (없으면 emoji) */
export function itemIconHtml(code: string, emoji: string): string {
  const ri = ringItemOf(code);
  if (ri) return ringIconHtml(ri.k);
  return iconHtml(code, emoji);
}

/** 물건 글자 → { 아이콘, 이름 } (상자 · 떨어진 것 · 상점) */
export function itemInfo(code: string): { icon: string; name: string } {
  const ri = ringItemOf(code);
  if (ri) return { icon: isMagicRing(ri.k) ? `${ringEmoji(ri.k)}💍` : ringEmoji(ri.k), name: ri.n > 1 ? `${RING_NAMES[ri.k]} ${ri.n}개` : RING_NAMES[ri.k] };
  if (code.startsWith('weapon')) return { icon: '⚔️', name: `무기 +${code.slice(6)}` };
  if (code.startsWith('armor')) return { icon: '🛡️', name: `갑옷 +${code.slice(5)}` };
  if (code.startsWith('acc:')) { const a = ACCESSORIES[code.slice(4) as AccId]; return a ? { icon: a.icon, name: a.name } : { icon: '💠', name: '장신구' }; }
  if (code === 'feather') return { icon: '🪶', name: '부활 깃털' };
  if (code === 'cursed') return { icon: '🩸', name: '저주받은 무기' };
  if (code === 'holy') return { icon: '🌟', name: '성스러운 무기' };
  return { icon: '🎁', name: code };
}
