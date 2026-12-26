import type { ItemId, TankChoice } from '../game/data';
import type { TurnLog } from '../game/replay';
import type { MapId } from '../data/maps';
import type { GameMode, WindMode } from '../game/match';
import { LOCKED_MSG } from '../game/unlock';
import { RATING_START } from '../game/rating';
import { normalizeQuick, type QuickAnswer } from './quickSearch';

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
  /** 마지막으로 방에 사람이 있다는 신호가 온 때 (서버 시각 — 기기의 시계와 견주지 않는다: net/comeback.ts) */
  updated_at?: string | number;
  /**
   * 빠른 대전 방 (서버가 짝지은 두 사람의 방 — tank_quick_seat 이 만든다). 대기실 목록에 나오지 않고 대기 화면도 없다:
   * 두 사람이 앉으면 바로 시작하고, 맵 · 모드 · 바람 · 속도 · 팀은 서버가 정하며 아이템은 없다. 이 방의 판에만 실력 점수가 걸린다
   */
  quick_code?: string | null;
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
  /** 지금 이어져 있는가 (끊겼거나 다시 잇는 중이면 false). 끊기는 일이 없는 채널(로컬)은 없어도 된다 */
  connected?(): boolean;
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
  /**
   * 판이 끝났다: 방을 대기 중으로 (winner: 이긴 팀, 무승부·모름은 null).
   * 빠른 대전 방은 부른 사람만 나간 것으로 적힌다 — 두 기기가 다 부르면 방이 지워진다 (20261226093819_tank_quick_guard.sql)
   */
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
  /**
   * 빠른 대전 찾기 한 걸음 (tank_quick — 화면이 2초마다) · how 'stop' 그만 찾기 · 'rest' 쉬기 (화면을 가렸다).
   * 내가 낀 빠른 대전 판이 이미 시작됐으면 무엇을 물었든 { state: 'play', room }.
   * 통신 실패 · 알 수 없는 답은 null (다음 걸음에 다시 묻는다), 서버가 일부러 거절한 것(닫힌 게임 등)은 RejectError 로 던진다
   */
  quick(ver: number, o?: { how?: 'stop' | 'rest'; drop?: string | null }): Promise<QuickStep | null>;
  /**
   * 짝이 된 방에 앉는다 (tank_quick_seat): 첫 사람이면 방이 생긴다. 팀 · 이름은 서버가 정하고 아이템은 없다 → 그 방.
   * 고른 탱크는 판이 시작될 때 방에 적힌다 (그 전에는 두 자리 모두 'random' 으로 보인다 — 상대의 탱크를 보고 고르지 못하게)
   */
  quickSeat(code: string, tank: TankChoice): Promise<Room>;
  /**
   * 내가 낀, 지금 하고 있는 빠른 대전 판의 방 (tank_quick_room, 없으면 null) — 새로고침한 기기가 판으로 돌아갈 때.
   * 신호가 오래 끊긴 방은 서버가 서버 시각으로 걸러 준다. 읽지 못했으면 던진다 ('없다'와 다르다 — net/comeback.ts)
   */
  quickRoom(): Promise<Room | null>;
  /** 방 하나 (없으면 null). 빠른 대전 방은 대기실 목록(listRooms)에 없어서 따로 읽는다 */
  getRoom(id: string): Promise<Room | null>;
  /** 내가 낀 온라인 판이 지금 어떻게 됐나 (tank_match_status). 서버의 답을 받지 못했으면 null — 자리를 비웠다 돌아온 기기가 묻는다 (net/online.ts) */
  matchStatus(roomId: string, gameNo: number): Promise<MatchStatus | null>;
}

/**
 * 서버가 아는 온라인 판의 지금:
 * open = 아무도 결과를 보내지 않았다 · claimed = 다른 사람의 결과만 와 있다 · sent = 내 결과는 이미 보냈다 ·
 * win · lose = 전적에 들어간 판의 내 승패 · draw = 무승부 · disputed = 기기마다 결과가 달라 기록하지 않았다 · none = 그런 판이 없다 (또는 내가 낀 판이 아니다)
 */
export const MATCH_STATUS = ['open', 'claimed', 'sent', 'win', 'lose', 'draw', 'disputed', 'none'] as const;
export type MatchStatus = (typeof MATCH_STATUS)[number];

/** 빠른 대전 찾기 한 걸음의 답: 찾기 제어기가 아는 답(none · wait · pair), 또는 내가 낀 판이 이미 시작됐다(play) */
export type QuickStep = QuickAnswer | { state: 'play'; room: Room; mine: number };
/** 빠른 대전 판의 내 실력 점수: 바뀐 값 · 점수에 들어가지 않은 까닭 ('pair' = 같은 상대와 오늘 판이 많다) */
export type Rated = { before: number; after: number } | { skip: string };

/** 서버가 준 방 줄 (id 와 자리 목록이 있어야 방으로 친다) */
export function roomOf(d: unknown): Room | null {
  const o = (d ?? null) as Partial<Room> | null;
  return o && typeof o === 'object' && typeof o.id === 'string' && !!o.id && Array.isArray(o.players) ? (o as Room) : null;
}

/** tank_quick 의 답 다듬기 (모양이 온전하지 않으면 null — 통신 실패처럼 다음에 다시 묻는다) */
export function quickStepOf(d: unknown): QuickStep | null {
  const o = (d ?? null) as Record<string, unknown> | null;
  if (o && typeof o === 'object' && o.state === 'play') {
    const room = roomOf(o.room);
    return room ? { state: 'play', room, mine: typeof o.mine === 'number' && Number.isFinite(o.mine) ? o.mine : RATING_START } : null;
  }
  return normalizeQuick(d);
}

/**
 * tank_match_report_verified 가 준 rated 에서 내 것만: {"by": [[팀 0 전, 후], [팀 1 전, 후]]} 의 내 팀 줄,
 * 점수에 들어가지 않았으면 {"skip": 까닭}. 아직 기록 전(또는 점수 판이 아님)이면 null
 */
export function ratedOf(v: unknown, team: unknown): Rated | null {
  const o = (v ?? null) as { by?: unknown; skip?: unknown } | null;
  if (!o || typeof o !== 'object') return null;
  if (typeof o.skip === 'string') return { skip: o.skip };
  const mine: unknown = Array.isArray(o.by) && (team === 0 || team === 1) ? o.by[team] : null;
  return Array.isArray(mine) && typeof mine[0] === 'number' && typeof mine[1] === 'number' && Number.isFinite(mine[0]) && Number.isFinite(mine[1])
    ? { before: mine[0], after: mine[1] }
    : null;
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
  /** 빠른 대전 판이다 (서버가 짝지어 연 판 — 실력 점수가 걸린다) */
  quick?: boolean;
  /** 내 실력 점수 변화 (판이 기록될 때 서버가 정한다. 아직 기록 전이면 null) */
  rated?: Rated | null;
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
  if (m.includes('no pair')) return '상대와 만나지 못했어요';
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
