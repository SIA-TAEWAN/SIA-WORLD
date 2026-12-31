/** 게임별 규칙 엔진 목록 */
import { matgo } from './matgo.ts';
import { gostop } from './gostop.ts';
import { poker } from './poker.ts';
import { blackjack } from './blackjack.ts';
import { holdem } from './holdem.ts';
import { roulette } from './roulette.ts';
import type { AnyEngine, GameId } from './runner.ts';

export const ENGINES: Record<GameId, AnyEngine> = { matgo, gostop, poker, blackjack, holdem, roulette };
