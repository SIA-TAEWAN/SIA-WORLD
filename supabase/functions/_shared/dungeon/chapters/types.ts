/**
 * 장 데이터 모양 — 3~8장을 쓰는 사람은 이 파일과 ch01_rat.ts · ch02_ox.ts 만 보면 된다 (엔진을 안 읽어도 되게).
 * TS 객체로 쓴다 (Deno · Node · Vite 어디서나 import 만으로 읽힘). 새 장은 chapters/index.ts 의 CHAPTER_LIST 에 넣으면
 * 갈림길(ROUTES) · 검사(`npm run chapters`) · 화면이 저절로 쓴다.
 *
 * ─ 좌표 ─
 *   x  : 구간 시작부터 px (화면 폭 960). 구간들은 가로로 이어 붙는다 (구간 2의 x 0 = 구간 1의 끝).
 *   y  : 줄 번호 0~4 (0 = 맨 뒤, 4 = 맨 앞). 엔진이 깊이 좌표로 바꾼다. 좁은 구간(depth)이면 그 폭 안에서 5등분.
 *   석상 기믹만 정수 칸 [c, r] (c = 가로 칸, 칸 폭 GIMMICK.cell = 56px · r = 줄 번호).
 *
 * ─ 숫자는 혼자 기준 ─ 둘이 하기는 엔진이 무리 수 +30%(올림) · 체력 ×1.5 로 맞춘다.
 *   혼자 · 둘이 배치가 아예 다르면 무리에 `solo` / `duo` 를 따로 적는다 (그때는 +30% 를 하지 않음).
 *   한 사람이 쓰러져 지켜보는 동안 나오는 무리는 혼자 기준.
 *   한 화면 요괴 최대 10마리 (둘이 하기 +30% 뒤에도) — `npm run chapters` 가 검사한다.
 *
 * ─ 무리(wave) ─
 *   걷는 구간: 앞사람이 `at` px 에 오면 화면이 멈추고(고정) 무리가 나온다. 다 물리치면 'GO →'.
 *     둘이 하기는 두 사람 모두 화면 오른쪽 절반에 와야 다음 무리가 나온다 (10초 지나면 뒤 사람을 데려옴).
 *   승강 구간(kind 'lift'): 화면이 처음부터 끝까지 고정. 첫 무리는 `at` 에, 다음 무리는 앞 무리를 물리친 뒤 `delay` 틱(기본 60) 뒤.
 *     모두 `alert` 로 다룬다. 마지막 무리를 물리치면 발판이 도착하고 'GO →'. 길이(length)는 화면 폭 960 그대로 둔다.
 *   from: 'right' 오른쪽 화면 밖에서 걸어 들어옴 · 'left' · 'sides' 양쪽 번갈아 · 'back' 뒤 줄로 오른쪽에서 ·
 *         'door' 화면 오른쪽 뒤 문에서 차례로 · 'top' 위(다락 · 하늘 · 승강대 위)에서 떨어짐 (그림자 예고, 깔리면 조금 다침) ·
 *         'front' 화면 앞쪽 줄로 오른쪽에서.
 *   lanes: 줄 번호를 직접 (없으면 엔진이 2 · 3 · 1 · 4 · 0 차례로).
 *   tip: 나올 때 보여 줄 팁 id (아래 tips) · after: 다 물리친 뒤 팁 id.
 *   요괴 kind 는 data/enemies.ts ENEMIES 의 이름 (goblin · thrower · shield · captain · club · winged · undead · caster · slime ·
 *   shadow · statueFoe, 규칙 19 변종 rusher 돌진 도깨비 · bomber 불씨 도깨비 · wraith 푸른 망령 · brute 큰 방망이 도깨비). captain(대장)을 쓰러뜨리면 같은 무리 남은 졸개는 도망 (경험치 없음).
 *
 * ─ 소품(props) ─  t: PropKind (아래). items: 부서지거나 열리면 나오는 것 (data/spells.ts 의 물건 글자 —
 *   'gold' 'bigGold' 'pouch' 'gem' 'bigGem' 'food' 'bigFood' 'potion' 'bigPotion' 'dagger5' 'sarrow10' 'oil2' 'hammer2' 'dart3' 'cloak'
 *   'rFireball' … 'weapon1' 'armor1' 'acc:boots' 'feather' 'cursed'). 성검은 저주받은 무기를 풀어야만 나온다 (규칙 19 — 'holy' 글자는 없앰).
 *   상자(chest): 부수면 포션 · 병(BREAKABLE)이 반쯤 깨짐, 도적이 특수 버튼으로 따면 전부 + 덫 해제. trap 'gas' | 'boom' = 덫 상자 (붉은 자물쇠).
 *   hidden: 숨은 보물 (도적에게만 반짝임). glint: 도적에게 반짝임만 (숨은 보물 맛보기). alt: 높이 px (다락 상자 — 점프 공격으로,
 *   수레 옆에서 뛰면 높이 뜀). fuel: 불(기름병 · 화염구)이 닿으면 3초 타며 둘레 요괴에게 피해 (건초 — 사람은 안 데임).
 *   fireStatue: dir(1 오른쪽 · -1 왼쪽) 으로 every 틱마다 range px 불을 뿜음 (사람 · 요괴 모두). 밀 수 있는 석상이 그 줄 앞에 있으면 막힘.
 *   sealed: 봉인된 상자 (석상 기믹을 풀어야 열림 — 부술 수도 딸 수도 없음, 길은 막지 않는 '숨은 방' 보물). 산사 석상 방 보물 · 용궁 장비 상자.
 *   solo / duo: true 면 그 사람 수일 때만 놓는다.
 *
 * ─ 장치 ─
 *   bulls: 성난 황소 돌진 — wave 번호의 무리가 'start'(나올 때) / 'clear'(다 물리쳤을 때) 부터 delay 틱 뒤, lane 줄을 from 쪽에서
 *     화면 끝까지 (경고 1초). 사람 · 요괴 모두 맞음. 시드 난수 없이 정해진 때 · 줄.
 *     rider: true 면 황소 대신 '말 탄 요괴' (초원) — 같은 돌진이지만 사람만 맞는다 (요괴 편이라).
 *   gravityPct: 그 구간 중력 % (달나라 낮은 중력 60 — 점프가 높고 길다, 띄운 요괴도 오래 뜸). 보스방은 장의 bossGravityPct.
 *   scroll: 지붕 위 추격 (장터 지붕) — 무리와 싸우지 않는 동안 화면이 이 빠르기(px/틱 × 10)로 저절로 오른쪽으로 간다.
 *     뒤처진 사람은 화면 왼쪽 끝에 밀려 따라온다.
 *   puzzle: 석상 기믹 (구간에 하나). x = 칸 0 의 왼쪽 px, cols = 가로 칸 수 (줄은 0~4 다섯). statues = 미는 석상 칸,
 *     plates = 발판 칸 (모두 눌리면 unlock 의 소품이 열림 — gate 는 문이 열리고, sealed 상자는 봉인이 풀려 안의 것이 나옴), wake = 깨어나는 석상 요괴 칸 (도적에게 반짝임),
 *     bell = 종 칸 (치면 석상이 처음 자리로). solo / duo 에 statues · plates 를 따로 적을 수 있다 (둘이: 발판 하나 더, 혼자: 석상 하나 더).
 *     ⚔️ 한 대 = 한 칸 (대시 공격 두 칸), 공격할 때 ↑/↓ 를 누르고 있으면 앞뒤로 민다. 벽 · 다른 석상에서 멈춤.
 *   ledge: 동굴 절벽 턱 (승강 구간만). afterWave 번째 무리를 물리친 직후 240틱 동안 오른쪽 끝에서 오른쪽으로 점프하면 숨은 방.
 *     숨은 방 = 작은 고정 화면, room 에 놓을 물건 (보통 ['cursed']). 혼자 · 둘 다 뛰면 남은 무리는 건너뜀.
 *
 * ─ 구간 모양 ─
 *   kind 'walk'(기본) | 'lift' (dir 'up' | 'down') · exit 'stairsUp' | 'stairsDown' (구간 끝 계단 → 1초 세로로 넘어가 다음 구간.
 *     마지막 구간에 적으면 보스방으로 가는 큰 계단 — 문 대신 계단 연출, 층 +1) ·
 *   depth: 걷는 폭 px (기본 156, 좁은 실내는 100 안팎) · dark: 배경 어둡게 0~100 (화면만).
 *
 * ─ 보스 ─  boss.e = data/enemies.ts 의 보스 kind (패턴 · 약점 · 갑옷 · 부르기는 BOSSES 표). 보스방 = 화면 하나, 들어서면 바로 알아봄.
 *   마법사는 보스방 문 앞에서 주문 횟수 절반이 다시 찬다(명상) — 장 데이터에 적을 것 없음.
 *   보스 연전 (요괴 궁궐): BOSSES 의 next 로 — 첫 보스가 쓰러지면 쉬지 않고 다음 보스가 나온다.
 *
 * ─ 장 난이도 ─  foeHpPct · foeDmgPct: 이 장 요괴(보스 빼고) 체력 % · 요괴 · 보스 · 장치 피해 % (기본 100).
 *   레벨 · 장비가 오른 만큼 '졸개 = 콤보 1번' 을 지키려고 뒤 장일수록 올린다. 보스 체력은 ENEMIES 표에 장 레벨 기준으로 직접.
 */
import type { ClassId } from '../data/classes.ts';
import type { EnemyKind } from '../data/enemies.ts';

export type SpawnFrom = 'right' | 'left' | 'back' | 'sides' | 'door' | 'top' | 'front';
export type PropKind = 'sack' | 'chest' | 'jar' | 'cart' | 'hay' | 'barrel' | 'well' | 'fence' | 'gate' | 'bell' | 'fireStatue';
/** 석상 칸 [가로 칸, 줄] */
export type Cell = readonly [number, number];

export interface SpawnDef {
  e: EnemyKind;
  n: number;
  from: SpawnFrom;
  lanes?: readonly number[];
}

export interface WaveDef {
  /** 걷는 구간: 앞사람이 구간 시작부터 이 x(px) 에 오면. 승강 구간: 첫 무리만 */
  at: number;
  /** 승강 구간: 앞 무리를 물리친 뒤 기다리는 틱 */
  delay?: number;
  /** 처음부터 알아본 채로 (달려 나오기 · 떨어지기 등) */
  alert?: boolean;
  tip?: string;
  after?: string;
  spawn: readonly SpawnDef[];
  /** 사람 수별 배치 (적으면 spawn 대신, +30% 안 함) */
  solo?: readonly SpawnDef[];
  duo?: readonly SpawnDef[];
}

export interface PropDef {
  t: PropKind;
  x: number;
  /** 줄 번호 0~4 */
  y: number;
  items?: readonly string[];
  glint?: boolean;
  hidden?: boolean;
  trap?: 'gas' | 'boom';
  alt?: number;
  fuel?: boolean;
  dir?: 1 | -1;
  every?: number;
  range?: number;
  solo?: boolean;
  duo?: boolean;
  /** 봉인된 상자 (석상 기믹의 unlock 으로만 열림) */
  sealed?: boolean;
}

export interface BullDef { wave: number; when: 'start' | 'clear'; delay: number; lane: number; from: 'left' | 'right'; rider?: boolean }

export interface PuzzleDef {
  x: number;
  cols: number;
  statues: readonly Cell[];
  plates: readonly Cell[];
  wake?: readonly Cell[];
  bell?: Cell;
  solo?: { statues?: readonly Cell[]; plates?: readonly Cell[] };
  duo?: { statues?: readonly Cell[]; plates?: readonly Cell[] };
  /** 다 풀면 열리는 소품 (이 구간 props 의 번호, 보통 gate) */
  unlock: readonly number[];
}

export interface LedgeDef { afterWave: number; room: readonly string[] }

export interface SectionDef {
  id: string;
  name: string;
  /** 구간 길이 (px) — 승강 구간은 960 */
  length: number;
  kind?: 'walk' | 'lift';
  dir?: 'up' | 'down';
  exit?: 'stairsUp' | 'stairsDown';
  depth?: number;
  dark?: number;
  props: readonly PropDef[];
  waves: readonly WaveDef[];
  bulls?: readonly BullDef[];
  puzzle?: PuzzleDef;
  ledge?: LedgeDef;
  /** 중력 % (달나라 낮은 중력) */
  gravityPct?: number;
  /** 저절로 가는 화면 (px/틱 × 10, 지붕 위 추격) */
  scroll?: number;
  /** 끝(출구) 가까이에서 보여 줄 팁 id */
  exitTip?: string;
}

export interface ChapterDef {
  /** 지역 id (rat · ox · tiger · rabbit · dragon · snake · horse · sheep · monkey · rooster · dog · pig) */
  id: string;
  /** 몇 장 (1~8) */
  no: number;
  name: string;
  /** 길 · 보스방 배경 (shared/images/regions/<id>.webp) */
  bg: string;
  bossBg: string;
  /** 이 안에 깨면 시간 보너스 (초) */
  targetSec: number;
  /** 장 클리어 경험치 (레벨 목표 곡선을 맞추는 몫) */
  clearXp: number;
  intro: readonly string[];
  sections: readonly SectionDef[];
  boss: { e: EnemyKind };
  /** 보스방 걷는 폭 (px, 기본 156) */
  bossDepth?: number;
  /** 보스방 중력 % (기본 100) */
  bossGravityPct?: number;
  /** 요괴 체력 % · 피해 % (기본 100) — 위 「장 난이도」 */
  foeHpPct?: number;
  foeDmgPct?: number;
  /** 팁 글 (id → 한 줄). 화면이 보여 준다. 요괴 첫 등장 팁은 'foe:<kind>' */
  tips: Readonly<Record<string, string>>;
  /**
   * 변종 섞기 (규칙 19): 무리에서 from 요괴가 나올 때마다 pct % 로 to 요괴 (시드 난수 — 판마다 조금씩 다름). 종류마다 첫 줄만 본다.
   * 경험치 검사 (chapterXp) 는 섞기 전 종류로 센다. to 의 팁 'foe:<to>' 도 tips 에 적는다.
   */
  mix?: readonly { from: EnemyKind; to: EnemyKind; pct: number }[];
  /** 특수 버튼 팁 (직업마다) */
  specialTips?: Partial<Record<ClassId, string>>;
}
