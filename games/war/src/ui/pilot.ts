/**
 * 전투 안 🤖 자동 (순수 로직 — tests/pilot.test.ts).
 *
 * 전투는 늘 실시간 전투 화면으로 들어가고, 내 진영 입력은 틱마다 Pilot.bits() 가 정한다:
 *   자동 켜짐(처음) = 자동 AI(BattleAi, 난이도 PLAYER_AI, 스스로 후퇴는 안 함)의 입력 · 꺼짐 = 내가 누른 버튼 입력.
 *   후퇴는 어느 쪽이든 내가 정한다 (RETREAT 비트를 더한다).
 * 기록(LogWriter)에는 이렇게 실제로 쓴 입력이 들어가므로 war-finish 는 자동을 몰라도 그대로 다시 돌린다.
 *
 * 자동 AI 난이도 = 'normal': 혼자 하기의 적 AI 는 고른 난이도(쉬움 · 보통 · 어려움)로 싸우는데,
 *   내 자동이 '어려움'이면 손대지 않아도 너무 쉽게 이기고, '쉬움'이면 포를 엉뚱하게 쏴서 답답하다.
 *   보통 = 쉬움 상대는 대체로 이기고, 어려움 상대는 대체로 져서 직접 조종할 까닭이 남는다 (npm run sweep ⑥).
 */
import { BattleAi, RETREAT, mixSeed, type Battle, type Difficulty } from '../rules.ts';

export const PLAYER_AI: Difficulty = 'normal';

/** 내 진영(team)을 대신 싸우는 자동 AI. 씨앗은 전투 씨앗에서 (적 AI 와 다른 갈래) */
export function playerAi(team: 0 | 1, seed: number): BattleAi {
  return new BattleAi(team, PLAYER_AI, mixSeed(seed, 41 + team), { retreat: false });
}

export class Pilot {
  /** 자동 켜짐 (처음 켜짐) */
  auto = true;
  readonly ai: BattleAi;
  constructor(team: 0 | 1, seed: number, auto = true) {
    this.ai = playerAi(team, seed);
    this.auto = auto;
  }
  /** 이번 틱 내 입력: 자동이면 AI, 아니면 manual. retreat = 후퇴를 눌렀다 */
  bits(b: Battle, manual: number, retreat = false): number {
    const v = this.auto ? this.ai.next(b) & ~RETREAT : manual;
    return retreat ? v | RETREAT : v;
  }
}

/**
 * 1:1 방장 기기의 상대(손님) 자리: 손님이 'in' 으로 보낸 입력 · 자동 여부를 받아 틱마다 상대 입력을 정한다.
 * 손님이 자동이거나 자리에 없으면(나감 · 숨김) 그 자리 자동 AI (후퇴만은 손님이 누른 그대로).
 * 손님이 사라지면 받은 입력을 버리고 자동으로 돌린다 — 손으로 조종하다 새로고침한 손님이 돌아왔을 때
 * 예전 버튼 입력(멈춘 채 눌린 전진 등)을 몇 초씩 쓰지 않게, 돌아온 뒤 새 'in' 이 올 때까지 자동.
 */
export class RemoteSeat {
  /** 손님이 보낸 입력 (0~127) */
  input = 0;
  /** 손님 자동 켜짐 (처음 켜짐) */
  auto = true;
  private here = true;
  readonly ai: BattleAi;
  constructor(team: 0 | 1, seed: number) {
    this.ai = playerAi(team, seed);
  }
  /** 손님이 지금 방에 있고 탭을 보고 있는가 (없어지면 받은 입력을 버린다) */
  present(here: boolean): void {
    if (!here) {
      this.input = 0;
      this.auto = true;
    }
    this.here = here;
  }
  /** 손님의 'in' (자리에 없을 때 늦게 온 것은 버린다) */
  receive(bits: number, auto: boolean): void {
    if (!this.here) return;
    this.input = bits & 127;
    this.auto = auto;
  }
  /** 이번 틱 상대 입력 */
  bits(b: Battle): number {
    return this.auto || !this.here ? (this.ai.next(b) & ~RETREAT) | (this.input & RETREAT) : this.input;
  }
}
