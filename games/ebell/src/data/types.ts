/**
 * 멈춘 종의 내용 데이터 틀: 장 · 구역 · 대사 · 서브 이야기 · 엔딩.
 * 능력치 · 적 배치 · 대사 · 분기 조건은 코드에 박지 않고 이 틀의 데이터 파일(ch1.ts … ch8.ts, side.ts, endings.ts)에 둔다.
 * 틀에 맞는지는 tests/data.test.ts 가 본다 (없는 적 · 없는 장면 · 겹친 id · 구역 밖 자리).
 */
export type Elem = 'fire' | 'water' | 'wind' | 'earth' | 'lightning' | 'dark';
export const KNIGHTS = ['kai', 'rina', 'silphy', 'gron', 'belion', 'serael'] as const;
export type KnightId = (typeof KNIGHTS)[number];
export type Era = 'now' | 'past' | 'future';
export type Role = 'rush' | 'shield' | 'shoot' | 'fly';
export const FACES = ['calm', 'smile', 'angry', 'sad', 'shock'] as const;
export type Face = (typeof FACES)[number];

/** 구역의 세로 폭: z 는 −DEPTH … DEPTH (위쪽이 −). 가로는 0 … zone.w */
export const DEPTH = 4.5;

/**
 * 배경 꾸밈 (gfx/stage.ts). 시대의 색은 zone.era 가 따로 정한다.
 * lumen 루멘 마을 · tower 종탑 안 · sewer 지하 수로 · airship 비공정 갑판 · skyfort 하늘 요새 · ruin 폐허 · wall 성벽
 * volcano 화산길 · crater 분화구 · prison 지하 감옥 · temple 시간의 신전 · bell 종 아래
 */
export const THEMES = ['lumen', 'tower', 'sewer', 'airship', 'skyfort', 'ruin', 'wall', 'volcano', 'crater', 'prison', 'temple', 'bell'] as const;
export type Theme = (typeof THEMES)[number];

/** 적 (data/foes.ts 에 능력치). 구역의 lv 에 맞춰 세진다 */
export const FOES = [
  // 땅 (종탑): 멧돼지 · 수호 갑옷 · 모래 도마뱀 · 버섯 요정
  'boar', 'armor', 'lizard', 'shroom',
  // 물 (수로): 슬라임 · 거품 소라게 · 물방울 정령 · 가시 복어
  'slime', 'crab', 'drop', 'puffer',
  // 바람 (하늘): 눈 늑대 · 얼음 골렘 · 뿔토끼 · 바람 정령
  'wolf', 'icegolem', 'hare', 'sylph',
  // 불 (화산): 화염 멧돼지 · 용암 슬라임 · 화염 도마뱀 · 불꽃 임프
  'fboar', 'lava', 'flizard', 'imp',
  // 어둠 (재의 시대 · 감옥): 밤 사냥개 · 묘지 기사 · 저주 호박 · 떠도는 눈
  'hound', 'grave', 'pumpkin', 'eye',
  // 번개 (신전): 번개 늑대 · 신전 갑옷 · 번개 도마뱀 · 번개 정령
  'vwolf', 'sentinel', 'vlizard', 'spark',
  // 무의 조각 (8장): 달려드는 · 막는 · 쏘는 · 떠다니는
  'nrush', 'nshield', 'nshoot', 'nfly',
] as const;
export type FoeId = (typeof FOES)[number];
/** 보스 (data/bosses.ts). echo 는 숨은 보스 */
export const BOSSES = ['golem', 'hydra', 'griffon', 'giant', 'ashen', 'judge', 'serael', 'mu', 'echo'] as const;
export type BossId = (typeof BOSSES)[number];

/**
 * 소품의 모습 (엘리멘탈 나이츠: 원소의 심연의 3D 소품).
 * 뒤질 수 있는 것: crate 상자 · barrel 통 · pot 항아리 · books 책장 · chest0 나무 궤짝 · chest1 금 궤짝 · rack 무기 걸이 · shield 방패 걸이 · anvil 모루
 *   grave 비석 · altar 제단 · shrine 작은 사당 · board 알림판 · stall 가판대 · tent 천막 · fire 모닥불 · forge 화덕 · bones 뼈 무더기 · stub 그루터기 · crystal 수정
 * 사람: clerk 접수원 · merchant 상인 · smith 대장장이 · cat 고양이, 그리고 기사 모델 'knight:<속성>:<m|f>' (예: 'knight:wind:f')
 */
export const LOOKS = ['crate', 'barrel', 'pot', 'books', 'chest0', 'chest1', 'rack', 'shield', 'anvil', 'grave', 'altar', 'shrine', 'board', 'stall', 'tent', 'fire', 'forge', 'bones', 'stub', 'crystal', 'clerk', 'merchant', 'smith', 'cat'] as const;

/**
 * 대사 한 줄: [말하는 사람, 표정, 글].
 * 말하는 사람: 기사 id(kai …) · 'ashen'(잿빛 기사) · 'narr'(해설, 이름 없이 가운데에) · 그 밖에는 화면에 그대로 보이는 이름('빵집 아주머니').
 * 글은 한 번에 두 줄, 한 줄 20자 안팎 (줄을 나누려면 \n).
 */
export type Say = [who: string, face: Face, text: string];

/**
 * 일어나는 일 (do). 한 줄에 하나:
 *  flag:<이름> · unflag:<이름>        분기 값을 켠다 · 끈다
 *  join:<기사>                         기사가 합류한다
 *  weapon:<기사>                       두 번째 무기로 넘어간다 (카이: 장검 → 대검)
 *  skill:<기사>                        숨은 기술이 열린다 (기사 이야기의 보상)
 *  give:potion · give:ore:<n> · give:gold:<n> · give:acc:<장신구 id>   물건을 준다 (ACCS 에 있는 id)
 *  note:<쪽지 id>                      쪽지 · 일기를 도감에 넣는다 (NOTES 에 있는 id)
 *  fix:<기사>,<기사> · fix:<기사> · fix:none   데려가는 기사를 고정한다 · 푼다 (fix:kai = 카이 혼자, 교대 없음)
 *  bell                                종을 울릴 수 있게 된다 (5장 뒤)
 *  side:<서브 이야기 id>                서브 이야기를 시작한다
 *  ending:<엔딩 id>                    엔딩으로 간다 (ENDINGS 의 id)
 */
export type Do = string;
/**
 * 조건 (if). 모두 맞아야 한다:
 *  f:<분기 값> · !f:<분기 값>
 *  k:<기사> · !k:<기사>                합류했는지
 *  ch:<n> · !ch:<n>                    n 장을 끝냈는지
 *  z:<구역 id> · !z:<구역 id>          구역을 깼는지
 *  s:<서브 id>=<단계> · sd:<서브 id> · !sd:<서브 id>   서브 이야기가 그 단계인지 (0 부터) · 끝났는지
 *  a:<기사>                            지금 앞에 나와 있는 기사인지
 */
export type Cond = string;

export interface Opt { text: string; do?: Do[]; then?: Step[] }
export type Step =
  | Say
  | { do: Do[] }
  /** 고르기. warn = 되돌릴 수 없는 선택 (먼저 알리고 따로 저장한다) */
  | { ask: string; opts: Opt[]; warn?: boolean }
  | { if: Cond[]; then: Step[]; else?: Step[] };
/** 장면. skip = 건너뛰었을 때 보여 주는 줄거리 한 줄. 건너뛰어도 do 는 모두 일어난다 (고르기는 건너뛸 수 없다) */
export interface Scene { skip: string; steps: Step[] }

/** 한 무리: 기사가 가로 at 을 넘으면 나타난다. [적, 가로, 세로] — 가로는 구역 기준, 세로는 −4 … 4 */
export interface Wave { at: number; foes: [foe: FoeId, x: number, z: number][] }

export interface Thing {
  /** 구역 안에서 겹치지 않는 이름. 한 번 쓴 것은 '구역 id:이 id' 로 저장된다 */
  id: string;
  /**
   * npc 말을 걸 수 있는 사람 · search 뒤질 수 있는 곳 (한 번만) · gate 그 기사만 열 수 있는 길 (한 번만)
   * save 저장 지점 (체력 · 물약을 채우고 기사를 바꾼다) · fight 서브 이야기의 싸움 (누르면 wave 가 나오고, 다 잡으면 after 장면)
   */
  t: 'npc' | 'search' | 'gate' | 'save' | 'fight';
  x: number; z: number;
  /** 모습 (LOOKS 또는 'knight:<속성>:<m|f>'). save 는 없어도 된다 */
  look?: string;
  /** 머리 위 이름 (npc) · 버튼에 보이는 말 (search: '서랍', gate: '덩굴') */
  name?: string;
  /** 이 조건일 때만 있다 */
  if?: Cond[];
  /** npc: 위에서부터 처음 맞는 장면을 튼다. 마지막 줄은 조건 없이 둔다 */
  talk?: { if?: Cond[]; scene: string }[];
  /** npc: 멈춰 있는 사람 (2장). 말을 걸면 talk 대신 기사들이 한마디 한다 (say) */
  still?: boolean;
  /** search · gate: 얻는 것 */
  give?: Do[];
  /** search · gate · 멈춘 npc: 그때 나오는 짧은 대사 (빈 곳에도 한마디) */
  say?: Say[];
  /** search: 같은 구역에 이 npc 가 있으면 주인이 한마디 한다 */
  owner?: { npc: string; say: Say[] };
  /** gate: 이 기사가 앞에 나와 있어야 열린다 (카이: 덩굴 · 횃불, 리나: 물길, 실피: 벌어진 틈, 그론: 금 간 바닥, 벨리온: 그림자 벽, 세라엘: 먼 장치) */
  need?: KnightId;
  /** fight: 나오는 적 (at 은 쓰지 않는다) · 다 잡은 뒤의 장면 */
  wave?: Wave;
  after?: string;
}

export interface Zone {
  /** '장-번호' (예: '3-2'). 숨은 보스방은 'x-1' */
  id: string;
  name: string;
  era: Era;
  /** town 싸움 없는 마을 · field · dungeon 무리를 다 잡아야 오른쪽 끝이 열린다 · boss 보스방 */
  kind: 'town' | 'field' | 'dungeon' | 'boss';
  theme: Theme;
  /** 가로 길이 (칸). town 30 … 60, field · dungeon 50 … 90, boss 26 */
  w: number;
  /** 알맞은 레벨 (1 … 40). 적이 여기에 맞춰 세진다 */
  lv: number;
  waves?: Wave[];
  boss?: BossId;
  things?: Thing[];
  /** 처음 들어올 때 · 깼을 때의 장면 (보스방은 intro = 등장 장면, outro = 쓰러뜨린 뒤) */
  intro?: string;
  outro?: string;
  /** 걷는 중에 틈의 기사가 건네는 말: 가로 at 을 처음 넘을 때 화면 위에 뜬다 (게임은 멈추지 않는다) */
  barks?: { at: number; if?: Cond[]; lines: Say[] }[];
}

export interface Chapter {
  n: number;
  name: string;
  /** 시대 지도와 이어하기에 보이는 한 줄 */
  blurb: string;
  zones: Zone[];
  scenes: Record<string, Scene>;
  /** 이 장에서 얻는 쪽지 · 일기 (note:<id>). id 는 게임 전체에서 겹치지 않게 'n<장>_<이름>' */
  notes?: Note[];
}

/** 서브 이야기의 한 단계: 그 구역에 이 단계일 때만 thing 이 놓인다. npc 는 말을 다 들으면, search 는 뒤지면, fight 는 다 잡으면 다음 단계 */
export interface SideStep { zone: string; goal: string; thing: Thing }
export interface Side {
  id: string;
  kind: 'knight' | 'era';
  knight?: KnightId;
  name: string;
  /** 열리는 조건 */
  open: Cond[];
  /** 시대 지도에 보이는, 어디서 시작하는지 한 줄 */
  hint: string;
  steps: SideStep[];
  /** 끝냈을 때 (기사 이야기: skill:<기사>, 시대 이야기: flag:era_<이름>) */
  reward: Do[];
  /** 끝냈을 때 한 줄 (얻은 것 · 미래에서 달라진 것) */
  done: string;
  /** 엔딩 끝에 나오는 뒷이야기 한 장면 */
  epilogue: Say[];
}

export interface Ending {
  id: 'noon' | 'one' | 'ashen' | 'six';
  name: string;
  /** 엔딩 도감에 보이는 조건 한 줄 */
  how: string;
  scene: Scene;
  /** 제작진 화면 앞의 마지막 글 */
  last: string;
}

export interface Note { id: string; name: string; text: string }
export interface Acc { id: string; name: string; text: string }
