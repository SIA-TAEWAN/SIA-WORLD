/**
 * 시아던전 상태 모양. 모든 칸은 정수 · 짧은 글자 · 숫자 배열뿐 (JSON 으로 저장 · 해시, 둘이 하기 롤백이 가볍게 복사).
 * 좌표 단위는 config.ts 의 P (1px = 16). x = 길 방향, y = 깊이 (0 = 뒤), z = 높이.
 */
import type { ClassId } from './data/classes.ts';
import type { EnemyKind } from './data/enemies.ts';

/** 사람 동작 */
export type HeroAct =
  | 'none' | 'atk' | 'upper' | 'jatk' | 'downAtk' | 'land' | 'dash' | 'tele' | 'dashAtk' | 'slide' | 'mega'
  | 'guard' | 'guardEnd' | 'orb' | 'throw' | 'drink' | 'cast' | 'castEnd' | 'hurt' | 'down' | 'getup' | 'dead' | 'win';

export interface Hero {
  idx: number;
  cls: ClassId;
  x: number;
  y: number;
  z: number;
  vz: number;
  dir: 1 | -1;
  hp: number;
  maxHp: number;
  lv: number;
  xp: number;
  gold: number;
  score: number;
  /** 'play' 움직임 · 'dead' 쓰러짐 (이어하기를 기다림 / 둘이 하기면 지켜봄) */
  mode: 'play' | 'dead';
  act: HeroAct;
  /** 이 동작에서 지난 틱 */
  actT: number;
  /** 지금 · 마지막 콤보 타 (0~2) */
  combo: number;
  /** 다음 타를 눌러 둠 */
  queued: number;
  /** 콤보 타가 끝난 뒤 지난 틱 */
  chainT: number;
  /** 이번 동작이 이미 맞힌 요괴 id (한 동작에 한 번씩) */
  hitIds: number[];
  /** 이번 콤보에서 맞힌 타 수 (3타 다 맞히면 보너스) */
  comboHits: number;
  /** 맞은 연속 횟수 · 마지막으로 맞은 틱 */
  hits: number;
  lastHitT: number;
  /** 무적 남은 틱 */
  inv: number;
  /** 대시 · 미끄러지기 방향 (단위/틱) */
  mvx: number;
  mvy: number;
  /** 막기를 든 틱 (기사) */
  guard: number;
  /** 이번 점프에서 점프 공격을 썼다 */
  jatkUsed: number;
  /** 지난 틱 입력 (누른 순간 찾기) */
  prev: number;
  /** 마지막으로 ⚔️ · ⤴️ 를 누른 틱 (메가크래시 = 거의 같이) */
  atkEdge: number;
  jumpEdge: number;
  /** 링 칸 개수 (RING_KINDS 순서: 단검 · 포션 · 마법 화살 · 화염구) */
  ring: number[];
  /** 고른 링 칸 (RING_KINDS 번호) */
  sel: number;
  /** 준비 중인 주문 (RING_KINDS 번호, -1 = 없음) */
  casting: number;
  kills: number;
}

export type EnemyState =
  | 'enter' | 'idle' | 'chase' | 'turn' | 'wind' | 'recover' | 'hurt' | 'air' | 'down' | 'getup' | 'dying'
  | 'bWarn' | 'bCharge' | 'bGap' | 'bUp' | 'bAir' | 'bSummon' | 'bStag';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  vz: number;
  /** 넘어질 때 미끄러짐 (단위/틱) */
  vx: number;
  dir: 1 | -1;
  hp: number;
  maxHp: number;
  st: EnemyState;
  t: number;
  cd: number;
  /** 알아봄 (사람을 쫓아 공격) */
  alert: number;
  /** 쫓는 사람 */
  target: number;
  /** 나와서 서 있을 자리 */
  postX: number;
  postY: number;
  /** 공중에서 더 맞은 수 */
  juggle: number;
  /** 마지막으로 맞은 틱 (-1 = 없음, 화면 체력 막대) */
  hitT: number;
  /** 보스: 쌓인 피해 · 다시 굳지 않는 틱 · 노리는 자리 · 패턴 순서 · 남은 돌진 · 부른 횟수 */
  stagAcc: number;
  stagCd: number;
  aimX: number;
  aimY: number;
  pat: number;
  left: number;
  summons: number;
  /** 도깨비불: 남은 틱 */
  life: number;
  /** 점수 · 경험치를 주지 않는다 (보스가 부른 것) */
  noReward: number;
}

export type ShotKind = 'rock' | 'dagger' | 'orb';
export interface Shot {
  id: number;
  kind: ShotKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  /** 쏜 사람 (-1 = 요괴) */
  owner: number;
  dmg: number;
  life: number;
}

export type DropKind = 'gold' | 'gem' | 'food' | 'potion' | 'dagger';
export interface Drop {
  id: number;
  kind: DropKind;
  x: number;
  y: number;
  z: number;
  vz: number;
  /** 금화 · 체력 · 개수 */
  value: number;
  /** 남은 틱 (0 = 안 사라짐) */
  life: number;
}

export type PropKind = 'sack' | 'chest' | 'jar' | 'cart';
export interface Prop {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  hp: number;
  /** 부서지면 떨어뜨릴 것 ('gold' · 'gem' · 'food' · 'bigFood' · 'potion' · 'dagger5') */
  items: string[];
  /** 도적에게 반짝임 (M3a) */
  glint: number;
  /** 부서짐 · 맞은 틱 */
  broken: number;
  hitT: number;
}

/** 아직 안 나온 요괴 (무리에서 차례로) */
export interface Spawn {
  kind: EnemyKind;
  x: number;
  y: number;
  postX: number;
  postY: number;
  delay: number;
  alert: number;
}

/** 주문 화면 멈춤 */
export interface Freeze {
  t: number;
  /** 쓴 사람 */
  p: number;
  /** RING_KINDS 번호 */
  k: number;
}

/** 틱 입력과 따로 기록하는 선택 (그 틱의 step 앞에서 적용) */
export type CommandKind = 'ring' | 'continue' | 'skip';
export interface Command {
  tick: number;
  p: number;
  kind: CommandKind;
  value: number;
}

export type GameEvent =
  | { t: 'swing'; p: number; n: number }
  | { t: 'hit'; p: number; e: number; dmg: number; x: number; y: number; z: number; down: boolean; kind: string }
  | { t: 'kill'; p: number; e: number; kind: EnemyKind }
  | { t: 'hurt'; p: number; dmg: number; down: boolean }
  | { t: 'block'; p: number }
  | { t: 'jump'; p: number }
  | { t: 'dash'; p: number; tele: boolean }
  | { t: 'mega'; p: number }
  | { t: 'orb'; p: number }
  | { t: 'throw'; p: number }
  | { t: 'heal'; p: number; hp: number }
  | { t: 'cast'; p: number; k: number }
  | { t: 'castCancel'; p: number }
  | { t: 'freeze'; p: number; k: number }
  | { t: 'spell'; p: number; k: number; x: number; y: number; targets: number[] }
  | { t: 'pick'; p: number; kind: DropKind; value: number }
  | { t: 'break'; prop: number; kind: PropKind }
  | { t: 'levelUp'; p: number; lv: number }
  | { t: 'rock'; e: number }
  | { t: 'bossWarn'; kind: 'charge' | 'slam' }
  | { t: 'bossSlam'; x: number; y: number }
  | { t: 'summon' }
  | { t: 'stagger' }
  | { t: 'wave'; section: number; wave: number }
  | { t: 'go' }
  | { t: 'tip'; id: string }
  | { t: 'section'; section: number }
  | { t: 'boss' }
  | { t: 'die'; p: number }
  | { t: 'continue'; p: number }
  | { t: 'clear' }
  | { t: 'over' };

export interface GameState {
  rules: number;
  seed: number;
  rng: number;
  tick: number;
  /** 'intro' 들어가기 대사 · 'play' · 'door' 보스방으로 · 'dead' 쓰러져 이어하기를 기다림 · 'clear' 장 클리어 · 'over' 게임오버 */
  phase: 'intro' | 'play' | 'door' | 'dead' | 'clear' | 'over';
  phaseT: number;
  chapter: number;
  /** 지금 구간 (장 데이터 sections 번호, 마지막 다음 = 보스방) */
  section: number;
  /** 이 구간에서 다음에 나올 무리 */
  wave: number;
  /** 무리와 싸우는 중 (화면 고정) */
  lock: number;
  /** 'GO →' 표시 */
  go: number;
  /** 화면 왼쪽 끝 (단위) — 엔진 상태 (요괴 나오는 때가 화면 위치에 달려 있어서) */
  camX: number;
  /** 보스방에 있음 */
  bossRoom: number;
  players: Hero[];
  enemies: Enemy[];
  shots: Shot[];
  drops: Drop[];
  props: Prop[];
  spawns: Spawn[];
  freeze: Freeze | null;
  /** 주문 금지 남은 틱 (두 사람 모두) */
  spellLock: number;
  /** 구간에서 아무 요괴도 안 맞은 틱 */
  noHit: number;
  /** 남은 이어하기 (혼자 2 · 둘이 함께 4) · 쓴 수 */
  continues: number;
  continuesUsed: number;
  /** 이 판에서 가장 높았던 점수 (둘이 하기는 합) — 랭킹 */
  best: number;
  /** 이 장에서 지난 틱 (시간 보너스) */
  chapterT: number;
  /** 보여 준 팁 (비트) */
  tips: number;
  /** 시험용: 안 죽음 (?god=1, 테스트 모드만 — 기록에도 같이 남는다) */
  god: number;
  nextId: number;
  events: GameEvent[];
}
