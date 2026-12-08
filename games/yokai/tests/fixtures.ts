import { readFileSync } from 'node:fs';
import type { CharId } from '../src/rules.ts';

/** scripts/bot-fixtures.ts 가 만든 봇 기록: 모든 맵에 깨는 길이 있다는 증거 (맵 · 규칙을 바꾸면 다시 만든다) */
export interface Fixture { map: number; char: CharId; god: boolean; seed: number; rules: number; ticks: number; score: number; log: string }
export const FIX = JSON.parse(readFileSync(new URL('./fixtures/bot.json', import.meta.url), 'utf8')) as Fixture[];
