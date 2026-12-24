/**
 * 뼈대 자료 (부위 그림의 자리 · 관절): rig.ts 가 그린다. Phaser 를 쓰지 않는 파일이라, 그림 주소만 필요한 화면
 * (다른 게임의 목록 · 카드)이 이것만 가져가면 Phaser 를 처음부터 내려받지 않는다.
 */
import RIGS from '../data/rigs.gen.json';

export interface Part { name: string; parent: string; z: number; pivot: number[]; offset: number[]; sole?: number[]; toe?: number; heel?: number }
export interface Extra { name: string; frame: string; bone: string; pos: number[]; z: number; grip?: number[]; scale?: number | number[]; rot?: number; weapon?: boolean; sway?: number; bob?: number; modulate?: string }
export interface RigData { size: number[]; scale: number; frames: Record<string, number[]>; parts: Part[]; extras: Record<string, Extra[]> }
export const DATA = RIGS as unknown as Record<string, RigData>;
/** 다른 게임이 제 뼈대를 더한다 (같은 모양의 rigs.gen.json) */
export function registerRigs(extra: unknown): void { Object.assign(DATA, extra as Record<string, RigData>); }
