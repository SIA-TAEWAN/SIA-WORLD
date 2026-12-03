/** 장 목록 (M1: 1장 곳간만) */
import { CH01_RAT } from './ch01_rat.ts';
import type { ChapterDef } from './types.ts';

export const CHAPTERS: readonly ChapterDef[] = [CH01_RAT];
export const chapterDef = (n: number): ChapterDef => CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, n - 1))];
export type { ChapterDef, PropDef, SectionDef, SpawnFrom, WaveDef } from './types.ts';
