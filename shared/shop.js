// HAPPY WORLD 해피코인 꾸미기 상점 — 그림 파일 없이 CSS 로만 그리는 꾸미기.
// 값(가격)과 자리는 서버 한 곳: 20261207020517_achievements_profile_shop.sql 의 _cosmetic_items(). 여기는 이름 · 모양만 (id 는 SQL 과 같게).
// 사기(buy_cosmetic)는 서버가 잔액 확인 · 차감 · sia_coin_spends(game 'shop') 기록 · 이미 산 것 막기를 한다. 사면 바로 단다.
// 꾸미기는 프로필 · 랭킹 줄 · 로비 닉네임 알약에 보인다 (shared/profile.js 가 붙인다).
// 색은 DESIGN.md · shared/theme.css 의 값만 쓴다. 이 CSS 는 게임 화면(랭킹 창)에서도 쓰여 theme.css 변수 대신 같은 값을 적는다
// (시아탱크는 --panel 같은 변수를 다른 뜻으로 쓴다 — ranking-dialog.js 와 같은 까닭).
import { supabase } from './supabase.js';

/** 꾸미기 자리 (화면 순서) */
export const SLOTS = [
  { id: 'name', name: '닉네임 색', icon: '🖍️' },
  { id: 'emoji', name: '닉네임 장식', icon: '✨' },
  { id: 'badge', name: '칭호 배지', icon: '🎗️' },
  { id: 'row', name: '랭킹 줄', icon: '📜' },
  { id: 'card', name: '프로필 무늬', icon: '🖼️' },
  { id: 'lobby', name: '로비 배경', icon: '🏞️' },
];

/** id → { slot, name, desc, emoji? } */
export const COSMETICS = {
  'name-sky': { slot: 'name', name: '하늘색 닉네임', desc: '닉네임을 진한 하늘색으로' },
  'name-pink': { slot: 'name', name: '분홍 닉네임', desc: '닉네임을 분홍색으로' },
  'name-green': { slot: 'name', name: '초록 닉네임', desc: '닉네임을 초록색으로' },
  'name-gold': { slot: 'name', name: '금빛 닉네임', desc: '닉네임을 반짝이는 금빛으로' },
  'name-rainbow': { slot: 'name', name: '무지개 닉네임', desc: '파랑 · 초록 · 노랑 · 분홍 무지개' },
  'emoji-clover': { slot: 'emoji', name: '네잎클로버', desc: '닉네임 옆에 🍀', emoji: '🍀' },
  'emoji-heart': { slot: 'emoji', name: '하트', desc: '닉네임 옆에 💖', emoji: '💖' },
  'emoji-star': { slot: 'emoji', name: '별', desc: '닉네임 옆에 ⭐', emoji: '⭐' },
  'emoji-fire': { slot: 'emoji', name: '불꽃', desc: '닉네임 옆에 🔥', emoji: '🔥' },
  'emoji-crown': { slot: 'emoji', name: '왕관', desc: '닉네임 옆에 👑', emoji: '👑' },
  'badge-sun': { slot: 'badge', name: '해님 배지', desc: '칭호를 노란 배지로' },
  'badge-mint': { slot: 'badge', name: '민트 배지', desc: '칭호를 민트 배지로' },
  'badge-pink': { slot: 'badge', name: '분홍 배지', desc: '칭호를 분홍 배지로' },
  'badge-candy': { slot: 'badge', name: '사탕 배지', desc: '분홍 줄무늬 사탕 배지' },
  'badge-shine': { slot: 'badge', name: '반짝 배지', desc: '빛이 지나가는 금빛 배지' },
  'row-gold': { slot: 'row', name: '금빛 줄', desc: '랭킹에서 내 줄을 노랗게' },
  'row-sky': { slot: 'row', name: '하늘 줄', desc: '랭킹에서 내 줄을 하늘색으로' },
  'row-twinkle': { slot: 'row', name: '반짝이는 줄', desc: '랭킹에서 내 줄이 반짝반짝' },
  'card-dots': { slot: 'card', name: '물방울 무늬', desc: '프로필 카드에 물방울' },
  'card-stripe': { slot: 'card', name: '노랑 줄무늬', desc: '프로필 카드에 줄무늬' },
  'card-check': { slot: 'card', name: '담요 체크', desc: '프로필 카드에 초록 체크' },
  'card-star': { slot: 'card', name: '밤하늘 별', desc: '프로필 카드에 별이 뜬 밤하늘' },
  'lobby-dots': { slot: 'lobby', name: '물방울 하늘', desc: '로비 배경에 물방울' },
  'lobby-check': { slot: 'lobby', name: '체크 하늘', desc: '로비 배경에 체크 무늬' },
  'lobby-wave': { slot: 'lobby', name: '구름 물결', desc: '로비 배경에 구름 물결' },
  'lobby-sunset': { slot: 'lobby', name: '노을 하늘', desc: '로비 배경을 노을빛으로' },
};

const STYLE_ID = 'sia-cosmetic-style';
// 값: shared/theme.css 그대로 (하늘 #4aa8ff · #9fd6ff · #ffe9b8 · 진한 하늘 #1f6fd1 · 크림 #fff8e8 · #fff4c2 · 외곽선 #2a1a10 ·
//   노랑 #ffd34d · #ffe066 · #f0a500 · 분홍 #ff4d6d · 초록 #4cb86a · 팀 파랑 #3d8bff · 담요 #7cc08a · #8fcc9b · 룰렛 가을 #a9ddc6 ·
//   팡팡 밤하늘 #2b2350 · 집사 저녁 하늘 #f7a07a · #ffd38a)
const CSS = `
.sia-nick { min-width: 0; }
.sia-nick.name-sky { color: #1f6fd1; }
.sia-nick.name-pink { color: #ff4d6d; }
.sia-nick.name-green { color: #4cb86a; }
.sia-nick.name-gold { color: #f0a500; }
.sia-nick.name-rainbow { background: linear-gradient(90deg, #3d8bff, #4cb86a, #f0a500, #ff4d6d); -webkit-background-clip: text; background-clip: text;
  color: transparent; -webkit-text-fill-color: transparent; }
/* 어두운 알약(로비 닉네임) 위: 색 글자에 갈색 외곽선 (흐림 없는 drop-shadow 네 방향) */
.sia-on-dark .sia-nick[class*='name-'] { filter: drop-shadow(1px 0 0 #2a1a10) drop-shadow(-1px 0 0 #2a1a10) drop-shadow(0 1px 0 #2a1a10) drop-shadow(0 -1px 0 #2a1a10); }
.sia-nick-emoji { flex: 0 0 auto; margin-left: 2px; font-style: normal; }
.sia-title { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle;
  font-size: 11px; line-height: 1.35; padding: 0 7px; border-radius: 999px; border: 2px solid #2a1a10; background: #fff; color: #2a1a10; font-style: normal; }
.sia-title.badge-sun { background: #ffd34d; }
.sia-title.badge-mint { background: #a9ddc6; }
.sia-title.badge-pink { background: #ff4d6d; color: #fff; }
.sia-title.badge-candy { background: repeating-linear-gradient(-45deg, #ff4d6d 0 6px, #fff 6px 12px); color: #2a1a10;
  text-shadow: 1px 0 0 #fff, -1px 0 0 #fff, 0 1px 0 #fff, 0 -1px 0 #fff; }
.sia-title.badge-shine { background: linear-gradient(100deg, #ffd34d 0 40%, #fff8e8 50%, #ffd34d 60% 100%) 0 0 / 300% 100%; animation: sia-shine 2.4s linear infinite; }
@keyframes sia-shine { from { background-position: 100% 0; } to { background-position: 0 0; } }
/* 랭킹 줄 */
.sia-rank tr.row-gold > td { background: #fff4c2; }
.sia-rank tr.row-gold > td:first-child { box-shadow: inset 4px 0 0 #ffd34d; }
.sia-rank tr.row-sky > td { background: rgba(159, 214, 255, .35); }
.sia-rank tr.row-sky > td:first-child { box-shadow: inset 4px 0 0 #4aa8ff; }
.sia-rank tr.row-twinkle > td { animation: sia-twinkle 1.6s ease-in-out infinite; }
.sia-rank tr.row-twinkle > td:first-child { box-shadow: inset 4px 0 0 #ff4d6d; }
@keyframes sia-twinkle { 0%, 100% { background-color: #fff8e8; } 50% { background-color: #ffe066; } }
/* 프로필 카드 무늬 (프로필 머리 칸 · 상점 미리보기) */
.cos-card-dots { background: radial-gradient(circle, rgba(255,255,255,.75) 0 5px, transparent 6px) 0 0 / 22px 22px, #9fd6ff; }
.cos-card-stripe { background: repeating-linear-gradient(-45deg, #ffe066 0 12px, #fff4c2 12px 24px); }
.cos-card-check { background: repeating-conic-gradient(#8fcc9b 0 25%, #7cc08a 0 50%) 0 0 / 28px 28px; }
.cos-card-star { background: radial-gradient(circle, #ffd34d 0 1.5px, transparent 2.5px) 0 0 / 26px 26px,
  radial-gradient(circle, #fff8e8 0 1px, transparent 2px) 13px 13px / 26px 26px, #2b2350; }
/* 로비 배경 무늬 (html.cos-lobby-*) — 하늘 그라데이션 위에 */
.cos-swatch.cos-lobby-dots { background: radial-gradient(circle, rgba(255,255,255,.35) 0 7px, transparent 8px) 0 0 / 46px 46px, linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8); }
.cos-swatch.cos-lobby-check { background: repeating-conic-gradient(rgba(255,255,255,.16) 0 25%, transparent 0 50%) 0 0 / 56px 56px, linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8); }
.cos-swatch.cos-lobby-wave { background: radial-gradient(circle at 50% 100%, rgba(255,255,255,.4) 0 18px, transparent 19px) 0 0 / 60px 40px,
  linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8); }
.cos-swatch.cos-lobby-sunset { background: linear-gradient(#f7a07a, #ffd38a 320px, #ffe9b8); }
html.cos-lobby-dots body { background: radial-gradient(circle, rgba(255,255,255,.35) 0 7px, transparent 8px) 0 0 / 46px 46px fixed, linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8) fixed; }
html.cos-lobby-check body { background: repeating-conic-gradient(rgba(255,255,255,.16) 0 25%, transparent 0 50%) 0 0 / 56px 56px fixed, linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8) fixed; }
html.cos-lobby-wave body { background: radial-gradient(circle at 50% 100%, rgba(255,255,255,.4) 0 18px, transparent 19px) 0 0 / 60px 40px fixed,
  linear-gradient(#4aa8ff, #9fd6ff 300px, #ffe9b8) fixed; }
html.cos-lobby-sunset body { background: linear-gradient(#f7a07a, #ffd38a 320px, #ffe9b8) fixed; }
@media (prefers-reduced-motion: reduce) { .sia-title.badge-shine, .sia-rank tr.row-twinkle > td { animation: none; } }
`;

/** 꾸미기 CSS 를 한 번만 넣는다 */
export function ensureCosmeticStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/** 장착 값 { 자리: id } 에서 그 자리의 알려진 물건 id (모르는 값은 null) */
export function equipped(style, slot) {
  const id = style && typeof style === 'object' ? style[slot] : null;
  return typeof id === 'string' && COSMETICS[id]?.slot === slot ? id : null;
}

/**
 * 닉네임 · 장식 · 칭호 배지를 그린 조각 (DOM). 칭호 · 닉네임 글자는 data-nobrand 아래 (brand.js 가 바꾸지 않게).
 *   titleText: 칭호 글자 ('' 이면 배지 없음), opts.suffix: 닉네임 뒤에 붙일 글자 (예: '님')
 * → { name: 닉네임 줄(span), badge: 칭호 배지(span | null) }
 */
export function nameParts(nickname, style, titleText, opts = {}) {
  ensureCosmeticStyle();
  const name = document.createElement('span');
  name.className = 'sia-nick-line';
  name.dataset.nobrand = '';
  const nick = document.createElement('span');
  nick.className = 'sia-nick' + (equipped(style, 'name') ? ` ${equipped(style, 'name')}` : '');
  nick.textContent = String(nickname ?? '') + (opts.suffix ?? '');
  name.append(nick);
  const em = equipped(style, 'emoji');
  if (em) {
    const e = document.createElement('i');
    e.className = 'sia-nick-emoji';
    e.textContent = COSMETICS[em].emoji;
    e.setAttribute('aria-hidden', 'true');
    name.append(e);
  }
  let badge = null;
  if (titleText) {
    badge = document.createElement('span');
    badge.className = 'sia-title' + (equipped(style, 'badge') ? ` ${equipped(style, 'badge')}` : '');
    badge.dataset.nobrand = '';
    badge.textContent = titleText;
  }
  return { name, badge };
}

/** 로비 배경 무늬를 단다 (null 이면 뗀다) */
export function applyLobbyStyle(style) {
  if (typeof document === 'undefined') return;
  ensureCosmeticStyle();
  const root = document.documentElement;
  for (const c of [...root.classList]) if (c.startsWith('cos-lobby-')) root.classList.remove(c);
  const id = equipped(style, 'lobby');
  if (id) root.classList.add(`cos-${id}`);
}

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || fn);
  return data;
}
const shopJson = (r) => ({
  owned: Array.isArray(r?.owned) ? r.owned : [],
  equip: r?.equip && typeof r.equip === 'object' ? r.equip : {},
  prices: r?.prices && typeof r.prices === 'object' ? r.prices : {},
  siaCoins: Number(r?.siaCoins) || 0,
  ok: r?.ok,
  reason: r?.reason,
});
/** 상점 상태 → { owned: [id], equip: { 자리: id }, prices: { id: 가격 }, siaCoins } */
export const loadShop = async () => shopJson(await rpc('shop_state'));
/** 사기 → 상점 상태 + ok · reason ('owned' | 'coin') */
export const buyCosmetic = async (id) => shopJson(await rpc('buy_cosmetic', { p_item: id }));
/** 달기 · 떼기 (id 가 null 이면 그 자리를 비운다) → 상점 상태 */
export const equipCosmetic = async (slot, id) => shopJson(await rpc('equip_cosmetic', { p_slot: slot, p_item: id ?? null }));
