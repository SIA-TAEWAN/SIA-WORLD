/**
 * 장 목록 · 갈림길 (PRD 「장 구성과 갈림길」). 새 장은 CHAPTER_LIST 에 넣기만 하면 된다 —
 * 갈림길에서 아직 없는 지역은 '준비 중'으로 보이고 고를 수 없으며, 다음 장이 하나도 없으면 판이 거기서 끝난다 ('end').
 */
import { CH01_RAT } from './ch01_rat.ts';
import { CH02_OX } from './ch02_ox.ts';
import { CH02_TIGER } from './ch02_tiger.ts';
import { CH03_RABBIT } from './ch03_rabbit.ts';
import { CH03_SNAKE } from './ch03_snake.ts';
import { CH04_DRAGON } from './ch04_dragon.ts';
import { CH05_HORSE } from './ch05_horse.ts';
import { CH05_SHEEP } from './ch05_sheep.ts';
import { CH06_MONKEY } from './ch06_monkey.ts';
import { CH06_ROOSTER } from './ch06_rooster.ts';
import { CH07_DOG } from './ch07_dog.ts';
import { CH08_PIG } from './ch08_pig.ts';
import type { ChapterDef } from './types.ts';

/** 12지역 모두 (장 번호 순). 한 판은 ROUTES 의 갈림길로 이 가운데 8곳을 지난다 (길 16가지) */
export const CHAPTER_LIST: ChapterDef[] = [
  CH01_RAT, CH02_OX, CH02_TIGER, CH03_RABBIT, CH03_SNAKE, CH04_DRAGON, CH05_HORSE, CH05_SHEEP, CH06_MONKEY, CH06_ROOSTER, CH07_DOG, CH08_PIG,
];
const BY_ID: Record<string, ChapterDef> = {};
for (const c of CHAPTER_LIST) BY_ID[c.id] = c;

/** 장 번호(1~8) → 갈 수 있는 지역 id (두 길이면 두 개). 지역 이름 · 배경은 REGIONS */
export const ROUTES: readonly (readonly string[])[] = [
  ['rat'], ['ox', 'tiger'], ['rabbit', 'snake'], ['dragon'], ['horse', 'sheep'], ['monkey', 'rooster'], ['dog'], ['pig'],
];
export const CHAPTER_COUNT = 8;
/** 지역 표 (갈림길 지도 · 아직 없는 장의 이름) — 이름은 장 데이터 name 과 같게 (규칙 19 때 배경에 맞춰 바꿈, 2026-12-13) */
export const REGIONS: Readonly<Record<string, { name: string; zodiac: string; bg: string }>> = {
  rat: { name: '곳간 땅굴', zodiac: '쥐', bg: 'r01' }, ox: { name: '노을 논두렁', zodiac: '소', bg: 'r02' }, tiger: { name: '도깨비불 대숲', zodiac: '호랑이', bg: 'r03' },
  rabbit: { name: '달빛 억새 언덕', zodiac: '토끼', bg: 'r04' }, dragon: { name: '연못 아래 용궁', zodiac: '용', bg: 'r05' }, snake: { name: '불뱀 수정굴', zodiac: '뱀', bg: 'r06' },
  horse: { name: '바람 들판', zodiac: '말', bg: 'r07' }, sheep: { name: '구름 위 목장', zodiac: '양', bg: 'r08' }, monkey: { name: '산사 높은 탑', zodiac: '원숭이', bg: 'r09' },
  rooster: { name: '노을 장터 지붕', zodiac: '닭', bg: 'r10' }, dog: { name: '등불 밤골목', zodiac: '개', bg: 'r11' }, pig: { name: '요괴 궁궐', zodiac: '돼지', bg: 'r12' },
};

export const hasChapter = (id: string) => !!BY_ID[id];

/** 갈 수 있는 길 전부 (장 id 8개씩, 16가지) — 시험 · 봇 · 지도 */
export function allPaths(): string[][] {
  let out: string[][] = [[]];
  for (const opts of ROUTES) out = out.flatMap((p) => opts.map((id) => [...p, id]));
  return out;
}
export function chapterById(id: string): ChapterDef {
  const c = BY_ID[id];
  if (!c) throw new Error(`unknown chapter ${id}`);
  return c;
}
/** 시험용 장 (tests) — 같은 id 면 바꿔 끼운다 */
export function registerChapter(c: ChapterDef) {
  BY_ID[c.id] = c;
}
/** 하위 호환: 장 번호 → 그 번호의 첫 지역 */
export const chapterDef = (n: number): ChapterDef => chapterById(ROUTES[Math.max(0, Math.min(ROUTES.length - 1, n - 1))].find(hasChapter) ?? 'rat');
export const CHAPTERS: readonly ChapterDef[] = CHAPTER_LIST;
export type { BullDef, Cell, ChapterDef, LedgeDef, PropDef, PropKind, PuzzleDef, SectionDef, SpawnDef, SpawnFrom, WaveDef } from './types.ts';
