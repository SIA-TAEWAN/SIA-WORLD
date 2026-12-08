/**
 * 십이지 얼굴 (shared/images/zodiac/face/<id>.webp — 이미 있는 그림만 쓴다).
 * 그림을 못 읽으면 그 띠를 기억해 두고 코드로 그린 돌(얼굴)만 보여 준다.
 */
import { zodiacFace } from '../net/world';

export const ZODIAC = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
export type ZodiacId = (typeof ZODIAC)[number];
export type Side = 'mine' | 'theirs';

/** 내 말은 늘 찍찍이(쥐) */
export const MY_FACE: ZodiacId = 'rat';

/** 상대 · AI 말: 판(방) 번호로 정한다 (같은 판은 늘 같은 얼굴, 내 얼굴과는 다르게) */
export function oppFace(gameId: string): ZodiacId {
  let h = 2166136261;
  for (let i = 0; i < gameId.length; i++) h = Math.imul(h ^ gameId.charCodeAt(i), 16777619);
  const others = ZODIAC.filter((z) => z !== MY_FACE);
  return others[(h >>> 0) % others.length];
}

/** 읽지 못한 그림 */
const bad = new Set<string>();
/** 그림을 쓸 수 있으면 주소, 아니면 null (코드로 그린 얼굴만) */
export const faceHref = (id: ZodiacId): string | null => (bad.has(id) ? null : zodiacFace(id));

let wired = false;
/** 얼굴 그림(.zface)이 깨지면 그 그림을 싼 .zwrap 을 지워 아래의 코드 그림이 보이게 한다 (error 는 위로 안 올라와서 capture 로 듣는다) */
export function wireFaces() {
  if (wired) return;
  wired = true;
  document.addEventListener('error', (e) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el?.classList.contains('zface')) return;
    const id = el.getAttribute('data-z');
    if (id) bad.add(id);
    (el.closest('.zwrap') ?? el).remove();
  }, true);
}

/** 코드로 그린 돌 얼굴 (HTML 아바타 바탕) */
const FALLBACK = `<svg viewBox="-20 -20 40 40" aria-hidden="true"><ellipse cx="-7" cy="-9" rx="6" ry="4" fill="var(--white)" opacity="0.5"/>
  <circle cx="-6" cy="1" r="2.8" fill="var(--outline)"/><circle cx="6" cy="1" r="2.8" fill="var(--outline)"/>
  <path d="M-4 8 Q0 11.5 4 8" stroke="var(--outline)" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>`;

/** 동그란 아바타 (팀 색 테두리 + 얼굴). 그림이 없으면 팀 색 돌 */
export function avatar(id: ZodiacId | null, side: Side, cls = ''): string {
  const href = id ? faceHref(id) : null;
  const img = href ? `<span class="zwrap"><img class="zface" data-z="${id}" src="${href}" alt="" draggable="false"/></span>` : '';
  return `<span class="ava ${side} ${cls}">${FALLBACK}${img}</span>`;
}
