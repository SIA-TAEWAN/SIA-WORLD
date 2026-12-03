/** 장 데이터 모양 (PRD 「장 데이터 예시」를 TS 로 — Deno · Node · Vite 어디서나 import 만으로 읽힌다) */
import type { ClassId } from '../data/classes.ts';
import type { EnemyKind } from '../data/enemies.ts';
import type { PropKind } from '../types.ts';

export type SpawnFrom = 'right' | 'left' | 'back' | 'sides' | 'door';

export interface WaveDef {
  /** 앞사람이 구간 시작부터 이 x(px) 에 오면 화면이 멈추고 나온다 */
  at: number;
  /** 처음부터 알아본 채로 (달려 나오기 등) */
  alert?: boolean;
  /** 나올 때 보여 줄 팁 */
  tip?: string;
  /** 다 물리친 뒤 보여 줄 팁 */
  after?: string;
  spawn: { e: EnemyKind; n: number; from: SpawnFrom }[];
}

export interface PropDef {
  t: PropKind;
  x: number;
  /** 줄 번호 0~4 */
  y: number;
  items: string[];
  glint?: boolean;
}

export interface SectionDef {
  id: string;
  name: string;
  /** 구간 길이 (px) */
  length: number;
  props: PropDef[];
  waves: WaveDef[];
  /** 끝(출구) 가까이에서 보여 줄 말풍선 */
  exitTip?: string;
}

export interface ChapterDef {
  id: string;
  name: string;
  /** 길 · 보스방 배경 (shared/images/regions/<id>.webp) */
  bg: string;
  bossBg: string;
  /** 이 안에 깨면 시간 보너스 (초) */
  targetSec: number;
  intro: string[];
  sections: SectionDef[];
  boss: { e: EnemyKind; summon?: { e: EnemyKind; n: number; times: number } };
  /** 팁 글 (id → 한 줄). 화면이 보여 준다 */
  tips: Record<string, string>;
  /** 특수 버튼 팁 (직업마다) */
  specialTips: Partial<Record<ClassId, string>>;
}
