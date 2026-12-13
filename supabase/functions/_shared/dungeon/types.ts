/**
 * 시아던전 상태 모양. 모든 칸은 정수 · 짧은 글자 · 숫자 배열뿐 (JSON 으로 저장 · 해시, 둘이 하기 롤백이 가볍게 복사 — cloneState).
 * 좌표 단위는 config.ts 의 P (1px = 16). x = 길 방향, y = 깊이 (0 = 뒤), z = 높이.
 * 새 칸을 넣으면 engine.ts cloneState 도 같이 본다 (배열 · 객체 칸은 거기서 복사).
 */
import type { ClassId } from './data/classes.ts';
import type { EnemyKind } from './data/enemies.ts';
import type { PropKind } from './chapters/types.ts';

export type { PropKind };

/** 사람 동작 */
export type HeroAct =
  | 'none' | 'atk' | 'upper' | 'jatk' | 'downAtk' | 'land' | 'dash' | 'tele' | 'dashAtk' | 'slide' | 'mega'
  | 'guard' | 'guardEnd' | 'shoot' | 'turn' | 'pick' | 'throw' | 'drink' | 'cast' | 'castEnd'
  | 'hurt' | 'down' | 'getup' | 'grabbed' | 'frozen' | 'dead' | 'win';

/** 사람이 있는 화면: 'main' 길 · 'room' 숨은 방 (동굴 절벽 턱) · 'wait' 숨은 방에서 나와 승강대 도착을 기다림 */
export type Where = 'main' | 'room' | 'wait';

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
  /** 'play' 움직임 · 'dead' 쓰러짐 (이어하기를 기다림 / 둘이 하기면 지켜봄) · 'gone' 둘이 하기에서 나감 */
  mode: 'play' | 'dead' | 'gone';
  where: Where;
  act: HeroAct;
  /** 이 동작에서 지난 틱 */
  actT: number;
  /** 지금 · 마지막 콤보 타 (0~2) */
  combo: number;
  queued: number;
  chainT: number;
  /** 이번 동작이 이미 맞힌 것 id (한 동작에 한 번씩) */
  hitIds: number[];
  comboHits: number;
  /** 맞은 연속 횟수 · 마지막으로 맞은 틱 */
  hits: number;
  lastHitT: number;
  /** 무적 남은 틱 */
  inv: number;
  mvx: number;
  mvy: number;
  /** 막기를 든 틱 (기사) */
  guard: number;
  jatkUsed: number;
  /** 지난 틱 입력 (누른 순간 찾기) */
  prev: number;
  atkEdge: number;
  jumpEdge: number;
  /** 링 칸 개수 (RING_KINDS 순서) · 고른 칸 · 준비 중인 주문 칸 (-1 = 없음) */
  ring: number[];
  sel: number;
  casting: number;
  kills: number;
  // ---- 장비 ----
  /** 무기 레벨 0~3 (EQUIP.wpnPct) · 갑옷 0~2 */
  wpn: number;
  arm: number;
  /** 장신구 (ACCESSORIES id, 최대 3) */
  acc: string[];
  /** 이름 있는 무기: 0 없음 · 1 저주받은 무기 · 2 성스러운 무기 (성검) */
  named: number;
  /** 저주가 풀릴 때까지 남은 처치 수 */
  curse: number;
  /** 부활 깃털 (최대 1) · 이 판에 상점에서 산 깃털 수 */
  feather: number;
  feathersBought: number;
  /** 이 판에서 이 사람이 쓴 이어하기 수 (점수가 0 이 됨 — 저장 지점에서 이어하기 할 때 server.ts resume 이 본다) */
  conts: number;
  // ---- 잠깐 걸린 것 (틱) ----
  haste: number;
  bless: number;
  holy: number;
  /** 특수 버튼 기다리는 시간 (성직자 언데드 없애기) */
  spCd: number;
  /** 다음 던지기까지 남은 틱 (규칙 9) */
  itemCd: number;
  /** 마법사 마력 방패 (장마다 1) */
  manaShield: number;
  /** 붙잡힘: 빠져나오는 데 남은 누름 · 붙잡은 요괴 id */
  grab: number;
  grabBy: number;
  // ---- 장 사이 ----
  shopDone: number;
  /** 갈림길에서 고른 번호 (-1 = 아직) */
  routePick: number;
  /** 쓰러진 채 [끝내기] 를 누름 (둘이 하기: 둘 다 누르면 게임오버) */
  giveUp: number;
}

export type EnemyState =
  | 'enter' | 'sleep' | 'idle' | 'chase' | 'turn' | 'wind' | 'recover' | 'hurt' | 'air' | 'down' | 'getup' | 'dying' | 'flee'
  | 'gwind' | 'grab' | 'swoop' | 'rise' | 'tele' | 'held'
  /** 돌진 도깨비가 들이받는 중 (aimX = 맞힌 사람 비트) */
  | 'rush'
  | 'bWarn' | 'bCharge' | 'bDizzy' | 'bGap' | 'bUp' | 'bAir' | 'bThrow' | 'bStomp' | 'bSummon' | 'bStag'
  /** 보스 기술 (3장부터): 탄 여러 발 · 사라졌다 등 뒤에서 베기 (aimX 1 = 사라진 중) · 번개 자리 (aimX/aimY 가운데) · 줄 불길 · 바람 · 꼬리 휩쓸기 */
  | 'bVolley' | 'bBlink' | 'bBolt' | 'bBreath' | 'bGust' | 'bSweep'
  /** 규칙 19: 떨어지는 것 (aimX/aimY 첫 자리, left 시드) · 탄 벽 (aimX 비운 줄 0~4) */
  | 'bRain' | 'bWall';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  vz: number;
  vx: number;
  dir: 1 | -1;
  hp: number;
  maxHp: number;
  st: EnemyState;
  t: number;
  cd: number;
  alert: number;
  target: number;
  postX: number;
  postY: number;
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
  /** 점수 · 경험치 · 금화 · 저주 처치 수를 주지 않는다 (보스가 부른 것 · 늪 요괴 조각 · 도망) */
  noReward: number;
  /** 독침으로 약해짐 (틱) */
  weak: number;
  /** 붙잡기 · 얼음 · 언데드 없애기로 멈춤 (틱) — held 상태에서 */
  hold: number;
  /** 망령: 이미 한 번 일어남 · 늪 요괴: 갈라진 횟수 */
  revived: number;
  /** 같은 무리 번호 (대장이 쓰러지면 도망) */
  wave: number;
  /** 막은 틱 (화면 표시) */
  blockT: number;
}

export type ShotKind =
  | 'rock' | 'dagger' | 'orb' | 'arrow' | 'knife' | 'sarrow' | 'hammer' | 'oil' | 'dart' | 'efire' | 'eice' | 'boulder';
export interface Shot {
  id: number;
  kind: ShotKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** 쏜 사람 (-1 = 요괴) */
  owner: number;
  dmg: number;
  life: number;
  /** 망치: 돌아오는 중 (1) · 날아간 거리 */
  ret: number;
  dist: number;
  /** 망치가 이번 길에 맞힌 요괴 id */
  hits: number[];
}

export type DropKind = 'gold' | 'gem' | 'food' | 'item' | 'cursed';
export interface Drop {
  id: number;
  kind: DropKind;
  x: number;
  y: number;
  z: number;
  vz: number;
  /** 금화 · 체력 · 개수 */
  value: number;
  /** item: 물건 글자 (data/spells.ts) */
  item: string;
  /** 남은 틱 (0 = 안 사라짐) */
  life: number;
  /** 숨은 방 안 (1) */
  room: number;
}

export interface Prop {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  /** 0 = 안 부서짐 */
  hp: number;
  items: string[];
  /** 도적에게 반짝임 · 숨은 보물 */
  glint: number;
  hidden: number;
  /** 덫 0 없음 · 1 독 가스 · 2 폭발 */
  trap: number;
  /** 높이 (px, 다락 상자) */
  alt: number;
  /** 불붙는 건초 */
  fuel: number;
  /** 불 뿜는 석상: 방향 · 간격 · 거리 (px) */
  dir: number;
  every: number;
  range: number;
  /** 구간 번호 */
  sec: number;
  broken: number;
  /** 봉인된 상자 (석상 기믹을 풀면 열림, 그 전에는 부서지지도 따지지도 않음) — 없으면 0 */
  sealed?: number;
  hitT: number;
}

/** 미는 석상 (정수 칸) */
export interface Statue {
  id: number;
  sec: number;
  c: number;
  r: number;
  c0: number;
  r0: number;
}

/** 장치: 황소 돌진 · 기름병 불길 · 불붙은 건초 · 불 뿜기 · 덫 */
export interface Hazard {
  id: number;
  /** rider = 말 탄 요괴 돌진 (초원, 사람만 맞음) · breath 는 불 뿜는 석상과 보스 불길 (보스 것은 r 이 화면 폭) */
  kind: 'bull' | 'fire' | 'burn' | 'breath' | 'trap' | 'rider';
  x: number;
  y: number;
  /** 지난 틱 (음수 = 아직 기다림) */
  t: number;
  /** 남는 틱 */
  life: number;
  dir: number;
  /** 줄 (황소 · 불 뿜기) · 반지름 · 거리 (px) */
  lane: number;
  r: number;
  /** 이미 맞은 사람 (비트) · 요괴 id */
  hitP: number;
  hitE: number[];
  /** 피해 (없으면 장치 기본값 — 보스 불길만 씀) */
  dmg?: number;
}

/** 아직 안 나온 요괴 (무리에서 차례로) */
export interface Spawn {
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  postX: number;
  postY: number;
  delay: number;
  alert: number;
  wave: number;
}

/** 주문 화면 멈춤: 쓴 사람 · 링 칸 번호 */
export interface Freeze {
  t: number;
  p: number;
  k: number;
}

/** 승강 구간 */
export interface Lift {
  /** 움직인 틱 (배경 흐름) */
  t: number;
  /** 다음 무리까지 기다리는 틱 */
  next: number;
  arrived: number;
  /** 절벽 턱: 남은 틱 (0 = 아직, -1 = 지나감) */
  ledge: number;
  /** 다음에 나올 무리 번호 · 숨은 방 물건을 놓았음 (1) */
  wave: number;
  room: number;
}

/** 장 결과 (경험치 · 금화 정산 화면) */
export interface ChapterResult {
  xp: number;
  gold: number;
  timeBonus: number;
  noContinue: number;
  /** 장을 시작할 때 레벨 (사람마다) */
  lv0: number[];
  sec: number;
}

/** 틱 입력과 따로 기록하는 선택 (그 틱의 step 앞에서 적용) */
export type CommandKind = 'ring' | 'continue' | 'skip' | 'buy' | 'shopDone' | 'route' | 'curse' | 'leave';
export interface Command {
  tick: number;
  p: number;
  kind: CommandKind;
  value: number;
}

export type GameEvent =
  | { t: 'swing'; p: number; n: number }
  | { t: 'hit'; p: number; e: number; dmg: number; x: number; y: number; z: number; down: boolean; kind: string; gap?: boolean; weak?: boolean }
  | { t: 'eblock'; e: number; x: number; y: number; z: number }
  | { t: 'kill'; p: number; e: number; kind: EnemyKind }
  | { t: 'rise'; e: number }
  | { t: 'split'; e: number; piece: number }
  | { t: 'fall'; e: number }
  | { t: 'flee' }
  | { t: 'hurt'; p: number; dmg: number; down: boolean }
  | { t: 'block'; p: number }
  | { t: 'jump'; p: number }
  | { t: 'dash'; p: number; tele: boolean }
  | { t: 'mega'; p: number }
  | { t: 'shoot'; p: number; kind: ShotKind }
  | { t: 'turn'; p: number; x: number; y: number; targets: number[] }
  | { t: 'throw'; p: number; kind: ShotKind }
  | { t: 'heal'; p: number; hp: number }
  | { t: 'cast'; p: number; k: number }
  | { t: 'castCancel'; p: number }
  | { t: 'freeze'; p: number; k: number }
  | { t: 'spell'; p: number; k: number; x: number; y: number; targets: number[] }
  /** 주문이 닿은 순간 (규칙 14): 마법 화살 한 발 (x, y = 맞은 요괴) · 화염구 폭발 (가운데) · 대폭발 유성 하나 (i = 칸) */
  | { t: 'blast'; p: number; spell: 'arrow' | 'fireball' | 'meteor'; x: number; y: number; i: number; targets: number[] }
  | { t: 'buff'; p: number; kind: 'haste' | 'bless' | 'holy' | 'cloak' }
  | { t: 'pick'; p: number; kind: DropKind; value: number; item: string }
  | { t: 'break'; prop: number; kind: PropKind }
  | { t: 'open'; prop: number; p: number }
  | { t: 'trap'; prop: number; x: number; y: number }
  | { t: 'burn'; prop: number }
  | { t: 'levelUp'; p: number; lv: number }
  | { t: 'rock'; e: number }
  | { t: 'grab'; p: number; e: number }
  | { t: 'escape'; p: number }
  | { t: 'thrown'; p: number }
  | { t: 'eTele'; e: number }
  | { t: 'bossWarn'; kind: 'charge' | 'slam' | 'throw' | 'stomp' | 'volley' | 'blink' | 'bolt' | 'breath' | 'gust' | 'sweep' | 'rain' | 'wall' }
  /** 번개가 떨어진 자리 · 보스 불길 시작 · 바람 (dir 쪽으로 밀림) · 꼬리 휩쓸기 · 다음 보스 (연전) */
  | { t: 'bolt'; x: number; y: number }
  /** 규칙 19: 보스가 떨어뜨린 것이 땅에 닿은 자리 */
  | { t: 'rain'; x: number; y: number }
  /** 규칙 19: 큰 방망이 도깨비의 땅 내려치기 (r = 반지름 px) */
  | { t: 'quake'; x: number; y: number; r: number }
  | { t: 'bossBreath'; x: number; y: number; dir: number }
  | { t: 'gust'; dir: number }
  | { t: 'sweep'; x: number; y: number }
  | { t: 'bossNext'; kind: EnemyKind }
  | { t: 'unseal'; prop: number }
  | { t: 'bossSlam'; x: number; y: number }
  | { t: 'stomp'; x: number; y: number }
  | { t: 'dizzy' }
  | { t: 'summon' }
  | { t: 'stagger' }
  | { t: 'phase'; n: number }
  | { t: 'bull'; lane: number; dir: number; rider?: boolean }
  | { t: 'breath'; prop: number }
  | { t: 'push'; statue: number }
  | { t: 'plates'; sec: number; on: number; all: number }
  | { t: 'solved'; sec: number }
  | { t: 'bell'; sec: number }
  | { t: 'wake'; e: number }
  | { t: 'curseAsk'; p: number; drop: number }
  | { t: 'cursed'; p: number }
  | { t: 'holyWeapon'; p: number; from: 'lifted' }
  | { t: 'feather'; p: number }
  | { t: 'manaShield'; p: number }
  | { t: 'meditate'; p: number }
  | { t: 'wave'; section: number; wave: number }
  | { t: 'go' }
  | { t: 'pull'; p: number }
  | { t: 'tip'; id: string }
  | { t: 'section'; section: number }
  | { t: 'stairs'; dir: 'up' | 'down' }
  | { t: 'ledge' }
  | { t: 'room'; p: number; enter: boolean }
  | { t: 'arrive' }
  | { t: 'boss' }
  | { t: 'die'; p: number }
  | { t: 'continue'; p: number }
  | { t: 'clear' }
  | { t: 'shop' }
  | { t: 'buy'; p: number; code: string }
  | { t: 'route'; options: string[] }
  | { t: 'routed'; id: string; random: boolean }
  | { t: 'chapter'; no: number; id: string }
  | { t: 'leave'; p: number }
  | { t: 'end'; won: boolean; ending: string; trueEnd: boolean }
  | { t: 'over' };

export type Phase = 'intro' | 'play' | 'door' | 'stairs' | 'dead' | 'clear' | 'shop' | 'route' | 'end' | 'over';

/**
 * 날아가는 중인 주문 하나 (규칙 14). t 틱 뒤에 닿는다 (play 틱마다 1씩).
 * arrow: e = 노리는 요괴 id (없어졌으면 빗나감) · fireball: x, y = 떨어지는 곳 · meteor: e ≥ 0 이면 그 요괴, -1 이면 유성 칸 i (x = 칸 가운데)
 */
export interface SpellHit { t: number; p: number; spell: 'arrow' | 'fireball' | 'meteor'; dmg: number; e: number; x: number; y: number; i: number; srcX: number }

export interface GameState {
  rules: number;
  seed: number;
  rng: number;
  tick: number;
  /**
   * 'intro' 들어가기 대사 · 'play' · 'door' 보스방으로 · 'stairs' 층 넘어가기 · 'dead' 모두 쓰러져 이어하기를 기다림 ·
   * 'clear' 장 결과 · 'shop' 상점 · 'route' 갈림길 · 'end' 판 끝 (다 깸 / 아직 없는 장) · 'over' 게임오버
   */
  phase: Phase;
  phaseT: number;
  /** 몇 장 (1~8) · 지역 id · 지나온 지역 */
  chapter: number;
  region: string;
  path: string[];
  /** ?route= 시험용 갈 길 (갈림길에서 저절로) */
  plan: string[];
  /** 지금 구간 (장 데이터 sections 번호, 마지막 다음 = 보스방) */
  section: number;
  wave: number;
  /** 무리와 싸우는 중 (화면 고정) */
  lock: number;
  go: number;
  /** 화면 왼쪽 끝 (단위) — 엔진 상태 (요괴 나오는 때가 화면 위치에 달려 있어서) */
  camX: number;
  bossRoom: number;
  /** 층 (층 넘어가기 · 승강 구간을 지날 때마다 ±1, 화면 배경 높이) */
  floor: number;
  players: Hero[];
  enemies: Enemy[];
  shots: Shot[];
  drops: Drop[];
  props: Prop[];
  statues: Statue[];
  hazards: Hazard[];
  spawns: Spawn[];
  freeze: Freeze | null;
  lift: Lift | null;
  /** 석상 기믹을 푼 구간 (비트) */
  solved: number;
  /** 주문 금지 남은 틱 (두 사람 모두) */
  spellLock: number;
  /** 아직 닿지 않은 주문 (규칙 14: 마법 화살 · 화염구 · 대폭발은 날아가 닿는 순간 피해) — 판이 멈추면 같이 멈추고, play 가 아니면 버린다 */
  spellHits: SpellHit[];
  /** 구간에서 아무 요괴도 안 맞은 틱 */
  noHit: number;
  /** 둘이 하기 GO: 뒤 사람이 오른쪽 절반에 안 온 틱 */
  straggle: number;
  /** 남은 이어하기 (혼자 2 · 둘이 함께 4) · 쓴 수 */
  continues: number;
  continuesUsed: number;
  /** 이 판에서 가장 높았던 점수 (둘이 하기는 합) — 랭킹 */
  best: number;
  /** 이 장에서 지난 틱 (시간 보너스) */
  chapterT: number;
  /** 이 장을 시작할 때 사람별 [경험치, 금화] (장 결과 정산) */
  chapterStart: number[];
  result: ChapterResult | null;
  /** 갈림길에 보일 지역 id (장 표 ROUTES 그대로 — 없는 장도 보이고 못 고름) */
  routeOpts: string[];
  /** 보여 준 팁 id */
  tips: string[];
  /** 끝: 1 = 8장까지 다 깸 */
  won: number;
  /** 1 = 진짜 엔딩 (둘이 하기에서 지켜보는 사람 없이 둘이 함께 최종 보스를 깸) */
  trueEnd: number;
  /** 엔딩 그림 · 글 id (chapters/endings.ts ENDINGS, 지나온 길로 정함). 다 깨기 전에는 '' */
  ending: string;
  /** 시험용: 안 죽음 (?god=1, 테스트 모드만 — 기록에도 같이 남는다) */
  god: number;
  /** 처음 사람 수 (둘이 하기 = 2, 한 명이 나가도 그대로) */
  duo: number;
  nextId: number;
  events: GameEvent[];
}
