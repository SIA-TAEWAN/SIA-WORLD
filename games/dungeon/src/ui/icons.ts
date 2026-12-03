/** 링 칸 · 물건 · 주문 아이콘과 이름 (HTML 정보판 · 링 고르기 · 상점 · 줍기 글자). 그림 세트는 나중에 SpriteCook (ASSETS.md 6). */
import {
  ACCESSORIES, MAGIC_RINGS, RING_NAMES, isMagicRing, isSpell, ringItemOf, type AccId, type RingId, type RingKind, type SpellId,
} from '../rules.ts';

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
/** HTML (반지는 오른쪽 아래 작은 💍) */
export function ringIconHtml(k: RingKind): string {
  return isMagicRing(k) ? `<span class="emo">${ringEmoji(k)}</span><i class="ringmark">💍</i>` : `<span class="emo">${ringEmoji(k)}</span>`;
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
