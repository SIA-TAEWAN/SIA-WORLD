/** 아이콘 · 초상: 엘리멘탈 키우기와 엘리멘탈 나이츠: 원소의 심연의 그림을 빌드 때 같이 쓴다. 없으면 글자로 대신한다 */
import { KNIGHT } from '../data/knights.ts';
import type { KnightId } from '../data/types.ts';

const url = (g: Record<string, string>, cut: (k: string) => string): Record<string, string> => Object.fromEntries(Object.entries(g).map(([k, v]) => [cut(k), v]));
const name = (k: string): string => k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.'));
const SK = { ...url(import.meta.glob<string>('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }), name), ...url(import.meta.glob<string>('../../../edungeon/src/art/sk-*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3)) };
const IC = url(import.meta.glob<string>('../../../edungeon/src/art/ic-{sword,great,spear,glaive,twin,dagger,hammer,axe,staff,tome,bow,xbow,potion,key,book,charm,codex,crown}.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3));
const PIC = url(import.meta.glob<string>('../../../edungeon/src/art/pic-hero-*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(9));
const EL = url(import.meta.glob<string>('../../../idle/public/art/icons/el_*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3));

export const skillIcon = (id: string): string | null => SK[id] ?? null;
export const icon = (id: string): string | null => IC[id] ?? null;
export const portrait = (id: KnightId): string | null => PIC[`${KNIGHT[id].elem}-${KNIGHT[id].sex}`] ?? null;
export const portraitOf = (elem: string, sex: string): string | null => PIC[`${elem}-${sex}`] ?? null;
export const elemIcon = (e: string): string | null => EL[e] ?? null;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const img = (src: string | null, alt = ''): string => (src ? `<img src="${src}" alt="${esc(alt)}" draggable="false" />` : '');
