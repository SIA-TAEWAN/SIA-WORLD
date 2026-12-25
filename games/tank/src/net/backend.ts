import type { ItemId, TankChoice } from '../game/data';
import type { TurnLog } from '../game/replay';
import type { MapId } from '../data/maps';
import type { GameMode, WindMode } from '../game/match';
import { LOCKED_MSG } from '../game/unlock';

export interface RoomPlayer {
  id: string;
  name: string;
  /** 'random'이면 게임 시작 때 정해진다 */
  tank: TankChoice;
  team: 0 | 1;
  items: ItemId[];
  /** 방장이 아닌 사람의 준비 완료 */
  ready?: boolean;
}

export interface Room {
  id: string;
  lobby: string;
  name: string;
  map: MapId | 'random';
  status: 'waiting' | 'playing';
  players: RoomPlayer[];
  seed: number | null;
  /** 방장 (맵·시작 권한, 게임 중엔 기준 기기) */
  host_id: string | null;
  game_no: number;
  created_at: string;
  /** 게임 중에 [나가기]로 나간 사람 */
  gone?: string[];
  /** 게임 속도 (1 또는 1.5) */
  speed?: number;
  /** 바람이 바뀌는 빠르기 */
  wind?: WindMode;
  /** 게임 모드 (없으면 일반) */
  mode?: GameMode;
  /** 마지막으로 방에 사람이 있다는 신호가 온 때 */
  updated_at?: string | number;
}

export interface Member<M> {
  key: string;
  meta: M;
}

/** 실시간 채널 하나 (Presence + Broadcast) */
export interface Channel<M> {
  onPresence(cb: (members: Member<M>[]) => void): void;
  onMessage(cb: (msg: NetMsg) => void): void;
  /** 끊겼던 연결이 다시 이어졌을 때 (처음 join 은 빼고). 다시 이어지는 일이 없는 채널(로컬)은 없어도 된다 */
  onReconnect?(cb: () => void): void;
  /** 구독하고 내 정보를 올린다 */
  join(meta: M): Promise<void>;
  track(meta: M): Promise<void>;
  send(msg: NetMsg): void;
  leave(): Promise<void>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NetMsg = { t: string; [k: string]: any };

/**
 * 랭킹 한 줄. key는 사람마다 다른 값(가입자는 user_id, 아직 이어받지 않은 예전 기록은 'legacy:ID'),
 * name은 화면에 보일 이름(가입자는 닉네임, 예전 기록은 예전 ID)
 */
export interface RankEntry {
  key: string;
  name: string;
  points: number;
  wins: number;
  losses: number;
}
export interface TargetEntry {
  key: string;
  name: string;
  best: number;
}

export interface Backend {
  kind: 'supabase' | 'local';
  channel<M>(name: string, key: string): Channel<M>;
  listRooms(lobby: string): Promise<Room[]>;
  /** 게임방 테이블이 바뀌면 cb를 부른다. 해제 함수를 돌려준다 */
  watchRooms(lobby: string, cb: () => void): () => void;
  createRoom(lobby: string, name: string, player: RoomPlayer): Promise<Room>;
  joinRoom(id: string, player: RoomPlayer): Promise<Room>;
  leaveRoom(id: string, playerId: string): Promise<void>;
  /** 방장이 다른 사람을 내보낸다 (대기 중일 때만) */
  kickPlayer(id: string, host: string, target: string): Promise<void>;
  updatePlayer(id: string, player: RoomPlayer): Promise<void>;
  setMap(id: string, playerId: string, map: MapId | 'random'): Promise<void>;
  /** 게임 속도·바람 빠르기 (방장만) */
  setOptions(id: string, playerId: string, speed: number, wind: WindMode): Promise<void>;
  /** 게임 모드 (방장만) */
  setMode(id: string, playerId: string, mode: GameMode): Promise<void>;
  startGame(id: string, host: string, seed: number): Promise<Room>;
  /** 판 정산 (winner: 이긴 팀, 무승부·모름은 null) */
  endGame(id: string, gameNo: number, present: string[], winner?: number | null): Promise<void>;
  /** 사용자별 포인트 (없으면 1000) */
  getPoints(userId: string): Promise<number>;
  /** 대기실 최대 동시 접속 인원 (운영 설정, 없으면 LOBBY_MAX) */
  getLobbyMax(): Promise<number>;
  /** 대기실 최대 인원 바꾸기 (관리자만, 2~200) → 저장된 값 */
  setLobbyMax(n: number): Promise<number>;
  /** 포인트 랭킹 (포인트 높은 순) */
  getRanking(): Promise<RankEntry[]>;
  /** 백발백중 혼자(1) · 한 기기 둘이서(2) 판 시작: 서버가 씨앗을 정한다 (185_tank_verify.sql tank_target_start) */
  targetStart(players: 1 | 2): Promise<TargetRun>;
  /** 백발백중 판 끝: 턴 기록을 tank-finish 가 다시 돌려 1P 점수를 정하고 기록한다 */
  finishTarget(runId: string, log: TurnLog[]): Promise<TargetFinish>;
  /** 온라인 판 끝: 내가 본 턴 기록을 tank-finish 가 다시 돌려 결과를 정한다 (판은 서버가 start_game 에서 연 tank_matches) */
  finishMatch(roomId: string, gameNo: number, log: TurnLog[]): Promise<MatchFinish>;
  /**
   * AI 1:1 판 끝 (187_tank_ai_verify.sql): tank-finish 가 내 턴은 기록대로, AI 턴은 직접 돌려 맞는지 보고 결과를 정한다.
   * 긴 판은 여러 번 나눠 부른다 (한 번에 AI 턴 10개). → ai_match_finish_verified 의 답 ({ status: 'done' | 'draw', ... })
   */
  finishAi(id: string, log: TurnLog[]): Promise<Record<string, unknown>>;
  /** 백발백중 랭킹 (최고 점수 높은 순) */
  getTargetRanking(): Promise<TargetEntry[]>;
  /**
   * 게임 중 나가기 (모두 나가면 방이 사라진다).
   * chose: [나가기]를 눌러 스스로 나갔다 — 그때만 서버가 '이 사람은 결과를 보내지 않는다'로 적는다 (tank_quit).
   * 내 탱크를 AI 가 넘겨받았다는 방 메시지로 내보내진 것 · 다시 들어오지 못한 것 · 오래된 방 정리는 false (방 메시지는 꾸밀 수 있다)
   */
  quitGame(id: string, playerId: string, chose?: boolean): Promise<void>;
  /** 방에 아직 사람이 있다는 신호 */
  touchRoom(id: string, playerId: string): Promise<void>;
  /** 2분 넘게 신호가 없는 방 정리 */
  sweepRooms(lobby: string): Promise<void>;
}

export interface TargetRun {
  id: string;
  seed: number;
}
export interface TargetFinish {
  /** 서버가 다시 돌려 정한 점수 */
  score: number;
  best: number;
}
export interface MatchFinish {
  /** 이 판의 승패가 기록됐다 */
  recorded: boolean;
  /** 이긴 쪽만 결과를 보내 잠깐 기다리는 중 (곧 기록된다) */
  pending: boolean;
  /** 기기마다 결과가 달라 기록하지 않았다 */
  disputed: boolean;
  /** 서버가 정한 이긴 팀 (무승부 -1) */
  winner: number | null;
  /** 백발백중 방: 내 점수 · 최고 점수 */
  score?: number;
  best?: number;
  /** 하루 미션 (이번 호출로 판이 주어졌을 때만, ui/missions.ts 가 읽는다) */
  missions?: unknown;
}

/** 서버(tank-finish)가 거절한 까닭 (4xx). 다시 보내도 같다 */
export class RejectError extends Error {}

export class NetError extends Error {}

/** 서버 오류 메시지를 사람이 읽을 말로 */
export function friendly(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (m.includes('game closed')) return '지금은 닫혀 있는 게임이에요';
  if (m.includes('locked character')) return LOCKED_MSG;
  if (m.includes('bad item')) return '아이템은 3칸 · 1,000포인트 안에서 고를 수 있어요';
  if (m.includes('need login')) return '로그인이 풀렸어요. HAPPY WORLD에서 다시 로그인해 주세요';
  if (m.includes('room is full')) return '게임방이 가득 찼어요 (최대 4명)';
  if (m.includes('room is playing') || m.includes('already playing')) return '이미 게임이 진행 중인 방이에요';
  if (m.includes('room not found')) return '게임방이 사라졌어요';
  if (m.includes('need 2')) return '2명 이상이어야 시작할 수 있어요';
  if (m.includes('teams')) return '한 팀에 모두 몰려 있으면 시작할 수 없어요';
  if (m.includes('not host')) return '방장만 할 수 있어요';
  if (m.includes('not ready')) return '아직 레디하지 않은 사람이 있어요';
  if (m.includes('too many rooms')) return '게임방이 너무 많아요. 잠시 후 다시 시도해주세요';
  return '서버와 통신하지 못했어요. 잠시 후 다시 시도해주세요';
}

/** 방장: host_id가 방에 있으면 그 사람, 아니면 첫 번째 사람 */
export function hostOf(r: Room): string | undefined {
  return r.host_id && r.players.some((p) => p.id === r.host_id) ? r.host_id : r.players[0]?.id;
}

/** 방장 말고 모두 레디했는가 */
export function allReady(r: Room): boolean {
  const h = hostOf(r);
  return r.players.every((p) => p.id === h || p.ready);
}
