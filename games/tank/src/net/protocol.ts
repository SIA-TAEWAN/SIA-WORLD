import type { Match, MatchSnapshot } from '../game/match';
import type { TurnLog } from '../game/replay';

/** 턴 시간을 이만큼(초) 더 넘겨도 아무 입력이 오지 않으면 기준 기기가 그 턴을 넘긴다 */
export const HOST_OVERDUE = 4;
/** 기준 기기가 그보다 이만큼(초) 더 지나도 턴을 넘기지 않으면 다음 후보 기기가 대신 넘긴다 */
export const BACKUP_OVERDUE = 10;

/**
 * 한 턴의 결과로 주고받는 것: 이동 기록 + 발사 입력(시간 초과면 null) + 바로 쓴 아이템(used · usedAt) + AI 가 쏜 턴(ai).
 * 모양은 서버가 다시 돌리는 턴 기록(_shared/tank/replay.ts TurnLog)과 같다. 판이 끝나면 처음부터의 기록을 tank-finish 로 보낸다.
 */
export interface TurnRecord extends TurnLog {
  /** 보낸 기기. 사람 탱크의 턴은 그 사람 기기가, 시간 초과 · AI 탱크의 턴은 기준 기기가 보낸 것만 받는다 (없으면 받지 않는다) */
  from?: string;
}

/** 조종 중인 기기가 0.12초마다 보내는 진행 상황 (화면 표시용) */
export interface LiveState {
  turn: number;
  runs: number[];
  angle: number;
  facing: 1 | -1;
  power: number;
  charging: boolean;
  weapon: 0 | 1 | 2;
  itemSlot: number | null;
  /** 이번 턴에 바로 쓴 아이템 칸 (수리킷) */
  used?: number[];
  /** used 마다 그 전에 걸은 걸음 수 */
  usedAt?: number[];
  /** 보낸 기기 (지금 턴 탱크의 기기 · AI 탱크면 기준 기기가 보낸 것만 받는다) */
  from?: string;
}

/** 네트워크가 게임 화면에 요청하는 것 */
export interface SceneApi {
  onRemoteLive(l: LiveState): void;
  onRemoteTurn(r: TurnRecord): void;
  loadSnapshot(snap: MatchSnapshot, records: TurnRecord[], elapsed: number, log?: TurnRecord[]): void;
  /** 판 처음부터 이 기기가 적용한 턴 기록 (중간에 받은 판 상태로 이어 왔는데 앞 기록이 없으면 null) */
  fullLog(): TurnRecord[] | null;
  setConn(idx: number, text: string | null): void;
  takeover(idx: number): void;
  readonly matchState: Match;
  /** 화면 시계: 이 화면에서 판이 흐른 시간(초). 멈춰 있던 동안은 빠지고, 화면이 느린 기기에서는 실제보다 천천히 간다 (어느 기기에서나 한 발을 보여 주는 데 같은 만큼 걸린다) */
  readonly clock: number;
}

/** 게임 화면이 네트워크에 요청하는 것 */
export interface NetHooks {
  myIdx: number;
  isHost(): boolean;
  /** 기준 기기가 멈췄을 때 대신 턴을 넘길 기기인가 */
  isBackup(): boolean;
  /** 판 상태를 다시 받는 중이라 화면을 진행하지 않는다 */
  frozen(): boolean;
  /** 기준 기기만 보내는 것(AI 탱크의 턴)을 이 기기가 보냈다고 믿을 수 있는가 (보낸 사람이 없으면 false) */
  trusted(from?: string): boolean;
  /**
   * 지금 턴(탱크 idx, ai = AI 탱크)을 이 기록대로 돌려도 되는가.
   * 남이 두는 턴: 사람 탱크는 그 사람 기기가 보낸 것, 시간 초과로 넘긴 턴 · AI 탱크의 턴은 기준 기기(또는 대신 넘기는 다음 후보)가 보낸 것만.
   * 이 기기가 둘 턴(mine — 내 탱크 · 기준 기기로서 두는 AI): 이미 지나간 턴일 때만 (청해 받아 확인한 기록 · 내가 이미 보낸 기록 · 시간이 지나 넘어간 내 차례).
   * 방송은 보낸 사람을 꾸밀 수 있어, 방송만으로는 내 차례를 대신하지 못한다
   */
  accepts(rec: TurnRecord, idx: number, ai: boolean, mine: boolean): boolean;
  /** 화면이 그 턴의 기록과 다르다 (보여 주던 걸음 live 이 다르다 · 이미 끝난 턴을 아직 두고 있다): 턴의 처음부터 기록대로 다시 그린다 (loadSnapshot). 못 하면 false */
  redraw(rec: TurnRecord): boolean;
  sendLive(l: LiveState): void;
  sendTurn(r: TurnRecord): void;
  /** 턴을 계산한 직후의 상태 지문 */
  turnDone(turn: number, hash: string): void;
  turnStarted(m: Match): void;
  attach(scene: SceneApi): void;
}
