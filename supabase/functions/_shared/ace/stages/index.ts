// 아케이드 스테이지 12개 + 보스 러시 · 끝없는 모드 등장표 (화면과 ace-finish 가 같이 쓴다)
import type { StageDef, WaveScript } from '../waves.ts';
import { RUSH } from '../bosses.ts';
import S1 from './stage1.ts';
import S2 from './stage2.ts';
import S3 from './stage3.ts';
import S4 from './stage4.ts';
import S5 from './stage5.ts';
import S6 from './stage6.ts';
import S7 from './stage7.ts';
import S8 from './stage8.ts';
import S9 from './stage9.ts';
import S10 from './stage10.ts';
import S11 from './stage11.ts';
import S12 from './stage12.ts';

export const STAGES: StageDef[] = [S1, S2, S3, S4, S5, S6, S7, S8, S9, S10, S11, S12];

/** 보스 러시: 스테이지 보스 12마리를 차례로 (바닥은 요괴 하늘성) */
export const RUSH_STAGE: StageDef = { id: 0, name: '보스 러시', animal: 'pig', floor: 'floor-castle', ground: 'castle', length: 0, waves: [], rush: RUSH, bulletSpeed: 1 };
/** 끝없는 모드 (바닥은 구름 위) */
export const ENDLESS_STAGE: StageDef = { id: 0, name: '끝없는 모드', animal: 'dragon', floor: 'floor-cloud', ground: 'castle', sky: true, length: 0, waves: [], endless: true, bulletSpeed: 0.9 };
export type { WaveScript };
