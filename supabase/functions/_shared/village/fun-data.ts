import type { ResId } from './balance.ts';
import type { BuildingType } from './buildings.ts';
import { RESIDENT_IDS, isResidentId, type ResidentId } from './residents.ts';

/**
 * 마을 일 (2026-12-15 재미 업데이트: 떠돌이 손님 · 요괴 습격 · 주민 이야기 · 서리 지키기 · 주민 탐험 · 마을 축제)의 표와 저장 모양.
 * 저장은 village_profiles.fun (jsonb) 한 칸 = profile.fun. 규칙은 fun.ts, 습격 싸움은 siege.ts.
 * 이 파일은 rules.ts 를 부르지 않는다 (rules.ts 가 이것을 부른다).
 */

export const FUN = {
  /** 손님: 이 마을 레벨부터 · 머무는 시간 · 보낸 뒤(그냥 떠난 뒤) 다음 손님까지 (ms) */
  guest_level: 3,
  guest_stay: 6 * 3600_000,
  guest_gap: 3 * 3600_000,
  guest_miss_gap: 3600_000,
  /** 다툼: 이 마을 레벨부터 · 머무는 시간 · 다음 다툼까지 · 한쪽 편을 들 때 · 떡을 나눌 때의 친밀도 · 나눌 떡 */
  quarrel_level: 4,
  quarrel_stay: 24 * 3600_000,
  quarrel_gap: 22 * 3600_000,
  quarrel_side: 6,
  quarrel_both: 4,
  quarrel_cake: 3,
  /** 멍뭉이 밤 지키기: 떡 guard_cake 개로 guard_ms 동안 서리 성공 확률 − guard_pct */
  guard_cake: 3,
  guard_ms: 12 * 3600_000,
  guard_pct: 15,
  /** 덫이 있는 마을에서 들키면 더 물어주는 엽전 */
  snare_fine: 30,
  /** 되갚기: 서리당한 뒤 이 시간 동안 · 성공 확률 + · 목록 최대 */
  grudge_ms: 48 * 3600_000,
  grudge_pct: 15,
  grudge_max: 5,
  /** 탐험: 이 마을 레벨부터 · 한 번에 최대 · 보물 확률(%) = base + per × 친밀도 단계 합 */
  trip_level: 4,
  trip_crew: 3,
  trip_pct: 15,
  trip_pct_per: 3,
  /** 요괴 습격: 이 마을 레벨부터 · 마지막 단계 · 전리품을 주는 하루 승리 수 */
  siege_level: 5,
  siege_stages: 30,
  siege_wins: 3,
  /** 축제: 이 마을 레벨부터 · 하루에 낼 수 있는 떡 · 보상을 받으려면 낸 떡 */
  fest_level: 5,
  fest_day_cap: 60,
  fest_min: 10,
} as const;

// ───────────────────────── 떠돌이 손님 ─────────────────────────

export const GUEST_IDS = ['dokkaebi', 'child', 'yeot', 'monk', 'singer', 'traveler', 'carpenter', 'fox'] as const;
export type GuestId = (typeof GUEST_IDS)[number];
export interface GuestChoice {
  label: string;
  /** 내는 것 (레벨에 따라 amt 로 커진다. 없으면 공짜) */
  pay?: { res: ResId; n: number };
  /** 받는 것: 엽전 · 경험치 · 자원 (모두 amt) · 모든 주민 친밀도 · 짓는 시간 줄이기(ms) · 보물 확률(%, 안 나오면 coin) */
  coin?: number;
  exp?: number;
  res?: { res: ResId; n: number };
  aff?: number;
  hurry?: number;
  treasure?: number;
  /** luck % 로 coin, 아니면 miss */
  luck?: number;
  miss?: number;
  /** 고른 뒤 손님의 한마디 (luck 이 빗나가면 bad) */
  say: string;
  bad?: string;
}
export interface GuestDef {
  id: GuestId;
  name: string;
  level: number;
  hello: string;
  choices: [GuestChoice, GuestChoice];
}
export const GUESTS: GuestDef[] = [
  { id: 'dokkaebi', name: '도깨비 상인', level: 5, hello: '히히, 이 상자에 뭐가 들었게? 열어 보기 전엔 나도 몰라!', choices: [
    { label: '수수께끼 상자 사기', pay: { res: 'coin', n: 30 }, luck: 50, coin: 80, miss: 8, say: '대박이잖아! 배 아파라~', bad: '에구, 돌멩이랑 엽전 몇 닢뿐이네. 다음엔 잘 골라 봐!' },
    { label: '떡 대접하기', pay: { res: 'cake', n: 2 }, coin: 16, say: '떡이다, 떡! 이건 답례야. 히히!' }] },
  { id: 'child', name: '길 잃은 아이', level: 3, hello: '훌쩍… 집에 가는 길을 모르겠어요. 배도 고파요…', choices: [
    { label: '밥 차려 주기', pay: { res: 'rice', n: 15 }, aff: 1, exp: 3, say: '잘 먹었습니다! 이 마을 사람들, 정말 따뜻해요!' },
    { label: '집까지 바래다주기', coin: 5, say: '우리 집이다! 엄마가 이거 드리래요. 고맙습니다!' }] },
  { id: 'yeot', name: '엿장수', level: 3, hello: '철컥철컥! 고물도 나무도 받아요~ 맛 좋은 엿이 왔어요!', choices: [
    { label: '나무와 바꾸기', pay: { res: 'wood', n: 16 }, coin: 14, say: '좋은 나무일세! 값은 넉넉히 쳐 드리지.' },
    { label: '엿 사서 나눠 먹기', pay: { res: 'coin', n: 12 }, aff: 1, say: '이야, 온 마을에 단내가 나는구먼! 철컥철컥!' }] },
  { id: 'monk', name: '스님', level: 4, hello: '나무아미타불. 지나는 길에 잠시 쉬어 가도 되겠습니까?', choices: [
    { label: '쌀 시주하기', pay: { res: 'rice', n: 20 }, exp: 8, say: '이 공덕으로 마을이 더욱 자라날 것입니다.' },
    { label: '돌탑에 돌 보태기', pay: { res: 'stone', n: 6 }, exp: 4, coin: 4, say: '하나하나 쌓은 돌이 마을을 지켜 줄 것입니다.' }] },
  { id: 'singer', name: '소리꾼', level: 5, hello: '얼쑤! 목이 근질근질한데, 한 곡 뽑아 볼까요?', choices: [
    { label: '떡 주고 한마당 부탁하기', pay: { res: 'cake', n: 3 }, aff: 2, say: '지화자 좋다~! 다들 어깨춤이 절로 나지요?' },
    { label: '손뼉만 쳐 주기', exp: 3, say: '얼쑤! 추임새가 좋으니 소리가 절로 나는구려!' }] },
  { id: 'traveler', name: '나그네', level: 4, hello: '해가 저물었는데 묵을 곳이 없구려. 하룻밤 신세 져도 되겠소?', choices: [
    { label: '재워 주기', pay: { res: 'rice', n: 18 }, treasure: 30, coin: 14, say: '덕분에 잘 쉬었소. 길에서 얻은 것인데, 받아 주시오.' },
    { label: '주막 길 알려 주기', coin: 5, say: '고맙소! 이건 길값이오.' }] },
  { id: 'carpenter', name: '늙은 목수', level: 4, hello: '내 평생 지은 집이 백 채라네. 손이 놀고 있으니 좀이 쑤시는구먼!', choices: [
    { label: '짓는 일 맡기기', pay: { res: 'coin', n: 12 }, hurry: 2 * 3600_000, say: '뚝딱뚝딱! 두 시간 몫은 거뜬히 해치웠네!' },
    { label: '나무를 돌과 바꾸기', pay: { res: 'wood', n: 14 }, res: { res: 'stone', n: 10 }, say: '마침 깎을 나무가 필요했는데, 잘됐구먼!' }] },
  { id: 'fox', name: '구미호 낭자', level: 7, hello: '후훗, 겁먹지 말아요. 달콤한 과일 냄새에 이끌려 왔을 뿐이에요.', choices: [
    { label: '과일 대접하기', pay: { res: 'fruit', n: 6 }, luck: 60, coin: 22, miss: 2, say: '마음에 들어요. 이건 진짜 엽전이랍니다. 후훗.', bad: '후훗… 엽전이 나뭇잎으로 변했네요? 장난이에요, 장난!' },
    { label: '정중히 배웅하기', exp: 4, say: '예의 바른 마을이네요. 다음에 또 놀러 올게요.' }] },
];
export const GUEST: Record<GuestId, GuestDef> = Object.fromEntries(GUESTS.map((g) => [g.id, g])) as Record<GuestId, GuestDef>;
/** 마을 레벨에 따른 양 (레벨 1 = 그대로, 레벨 30 = 약 6.8배) */
export const amt = (base: number, level: number) => base + Math.floor((base * (level - 1)) / 5);

// ───────────────────────── 보물 · 탐험 ─────────────────────────

export const TREASURES = [
  { id: 'mushroom', name: '영지버섯' },
  { id: 'feather', name: '봉황 깃털' },
  { id: 'mask', name: '옛 탈' },
  { id: 'mirror', name: '청동 거울' },
  { id: 'ginseng', name: '산삼' },
  { id: 'club', name: '도깨비 방망이' },
  { id: 'shell', name: '무지개 조개' },
  { id: 'pearl', name: '여의주 조각' },
] as const;
export type TreasureId = (typeof TREASURES)[number]['id'];
export const TREASURE_IDS: readonly TreasureId[] = TREASURES.map((t) => t.id);
export const TREASURE_NAME = Object.fromEntries(TREASURES.map((t) => [t.id, t.name])) as Record<TreasureId, string>;
/** 보물을 이만큼 모으면 장식물 */
export const TREASURE_PRIZES: readonly { n: number; type: BuildingType }[] = [{ n: 4, type: 'prize_ginseng' }, { n: 8, type: 'prize_shell' }];

export interface TripDef {
  id: string;
  name: string;
  level: number;
  hours: number;
  /** 도시락 (한 명마다, amt) */
  pack: { res: ResId; n: number };
  /** 한 명이 가져오는 것 (amt) */
  loot: { res: ResId; n: number }[];
  treasures: TreasureId[];
  say: string;
}
export const TRIPS: TripDef[] = [
  { id: 'hill', name: '뒷산', level: 4, hours: 1, pack: { res: 'rice', n: 6 }, loot: [{ res: 'wood', n: 8 }, { res: 'coin', n: 2 }], treasures: ['mushroom'], say: '가까운 산길. 금방 다녀와요' },
  { id: 'bamboo', name: '대나무 숲', level: 6, hours: 3, pack: { res: 'rice', n: 10 }, loot: [{ res: 'wood', n: 14 }, { res: 'coin', n: 4 }], treasures: ['mushroom', 'feather'], say: '봉황이 쉬어 간다는 숲' },
  { id: 'temple', name: '옛 절터', level: 9, hours: 6, pack: { res: 'cake', n: 1 }, loot: [{ res: 'stone', n: 12 }, { res: 'coin', n: 6 }], treasures: ['mask', 'mirror'], say: '오래된 물건이 묻혀 있어요' },
  { id: 'valley', name: '깊은 계곡', level: 12, hours: 8, pack: { res: 'cake', n: 1 }, loot: [{ res: 'fruit', n: 8 }, { res: 'coin', n: 8 }], treasures: ['ginseng', 'club'], say: '도깨비가 나온다는 골짜기' },
  { id: 'cave', name: '바닷가 동굴', level: 15, hours: 8, pack: { res: 'cake', n: 1 }, loot: [{ res: 'fish', n: 5 }, { res: 'coin', n: 9 }], treasures: ['shell', 'mirror'], say: '파도 소리가 울리는 동굴' },
  { id: 'palace', name: '용궁 어귀', level: 18, hours: 12, pack: { res: 'cake', n: 2 }, loot: [{ res: 'stone', n: 12 }, { res: 'coin', n: 13 }], treasures: ['pearl', 'shell'], say: '용왕님이 사는 바닷속 들머리' },
];
export const tripOf = (id: unknown): TripDef | null => TRIPS.find((t) => t.id === id) ?? null;

// ───────────────────────── 주민 이야기 ─────────────────────────

export interface StoryDef {
  id: string;
  who: ResidentId;
  /** 열리는 친밀도 단계 */
  aff: number;
  title: string;
  lines: string[];
}
/** 이야기를 처음 다 읽으면 받는 엽전 (친밀도 2 · 4단계) */
export const STORY_COIN = { 2: 60, 4: 200 } as Record<number, number>;
const TALES: [ResidentId, string, string[], string, string[]][] = [
  ['rat', '찍찍이의 비밀 창고', ['있잖아, 나 사실 쌀을 조금씩 모으고 있어.', '훔친 거 아니야! 바닥에 떨어진 낟알만 주운 거라고.', '겨울에 누가 배고프면 나눠 주려고. 비밀이야, 찍!'],
    '첫째가 된 날', ['열두 띠 달리기에서 내가 1등을 했잖아.', '우직이 등에 몰래 타고 있다가 폴짝 뛰어내린 거야.', '그날 일을 사과했더니, 우직이가 웃으며 말했어. “알고 있었네.”', '그래서 우린 지금도 제일 친한 친구야.']],
  ['ox', '느려도 괜찮아', ['다들 나더러 느리다고 하지.', '하지만 천천히 갈면 흙이 더 부드러워진다네.', '서두르지 말게. 벼는 자기 속도로 자라니까.'],
    '달빛 아래 논두렁', ['가끔 밤에 혼자 논을 걷는다네.', '개구리 소리를 들으면 어릴 적 할아버지 생각이 나지.', '그분이 그러셨어. “땅은 거짓말을 안 한다.”', '자네가 일군 이 마을을 보면, 참 맞는 말씀이야.']],
  ['tiger', '호랑이와 곶감', ['어흥! 나는 세상에서 무서운 게 없다!', '……곶감만 빼고.', '우는 아이가 곶감 소리에 뚝 그쳤다니까? 얼마나 무서운 놈이겠어!'],
    '사실은 말이지', ['저번에 네가 준 과일 바구니에 곶감이 있더라.', '눈 딱 감고 한 입 먹어 봤어.', '……달더라. 엄청 달더라!', '무서운 줄만 알았는데, 먼저 다가가 보길 잘했어. 어흥!']],
  ['rabbit', '달나라 떡방아', ['저 달 보여? 저기서 떡 찧는 게 우리 이모야!', '그래서 우리 집 떡이 그렇게 찰진 거라고.', '깡총! 이모한테 손 흔들어 줘!'],
    '떡 한 조각의 편지', ['보름달이 뜨면 떡을 하나 남겨서 지붕에 올려놔.', '아침이면 없어지거든. 이모가 가져가는 거야!', '……찍찍이가 배부른 얼굴인 건 우연이겠지?', '괜찮아. 나눠 먹으면 더 맛있으니까!']],
  ['dragon', '구름을 잃어버린 용', ['예전엔 구름을 타고 다녔지.', '어느 날 낮잠을 자다가 구름을 놓쳤다네.', '그래서 걸어 보니, 땅 위에도 볼 게 참 많더군.'],
    '비를 부르는 노래', ['가뭄이 들면 이 노래를 부르게. 흠, 흠흠~', '사실 노래로 비가 오는 건 아니야.', '다 같이 부르다 보면 기다릴 힘이 생기는 거지.', '자네 덕에 오랜만에 여럿이서 불러 봤네. 고맙네.']],
  ['snake', '차가운 손', ['스르르… 내 손이 차갑다고 다들 놀라.', '그래도 열이 난 아이 이마에 얹어 주면 좋아한단다.', '누구나 잘하는 게 하나씩은 있는 법이야.'],
    '된장이 익는 시간', ['장독 뚜껑을 열고 가만히 들어 봐. 뽀글뽀글.', '급하게 열면 맛이 달아나. 기다리는 것도 일이란다.', '허물을 벗을 때도 그래. 억지로 벗으면 아프거든.', '너도 천천히 자라렴. 스르르…']],
  ['horse', '장터까지 한달음', ['따각따각! 오늘도 장터까지 한달음에 다녀왔어!', '바람이 갈기를 스칠 때가 제일 좋아.', '너도 언제 한번 태워 줄게. 꽉 잡아야 해!'],
    '돌아오는 길', ['멀리 달릴 수 있으면 뭐가 좋은지 알아?', '세상 구경? 그것도 좋지.', '근데 말이야, 돌아올 집이 있다는 게 제일 좋더라.', '저 멀리 우리 마을 굴뚝 연기가 보이면, 발이 저절로 빨라져.']],
  ['sheep', '구름 같은 낮잠', ['매애~ 정자에서 자는 낮잠은 구름 위 같아.', '잠이 안 오면 나를 세어 봐. 하나, 둘…', '…쿨쿨.'],
    '솜이불 한 채', ['겨울마다 털을 조금씩 모아 두었어.', '마을에 새로 이사 오는 친구에게 이불을 만들어 주려고.', '처음 온 날 밤은 누구나 조금 춥잖아.', '네 것도 있어. 자, 포근하지?']],
  ['monkey', '나무 꼭대기에서', ['끼끼! 꼭대기에 올라가면 온 마을이 다 보여!', '누가 낮잠 자는지, 누가 몰래 떡 먹는지도!', '걱정 마. 네 비밀은 안 말할게. 끼끼!'],
    '떨어진 날', ['나도 나무에서 떨어진 적 있어. 엄청 아팠지.', '다들 “원숭이도 떨어지네!” 하고 웃는데, 네가 먼저 달려왔잖아.', '그날부터 네 앞에서는 잘난 척 안 하기로 했어.', '…조금만 할게. 끼끼!']],
  ['rooster', '새벽을 깨우는 일', ['꼬끼오! 내가 안 울면 해가 안 뜬다고!', '…라고 믿었는데, 감기 걸린 날에도 해는 떴어.', '그래도 다들 내 목소리를 기다렸대. 그거면 됐지!'],
    '가장 먼저 보는 것', ['해가 뜨기 직전이 제일 어두워. 나만 아는 시간이지.', '그때마다 생각해. “오늘도 좋은 날이 될 거야.”', '그리고 크게 외치는 거야. 꼬끼오!', '네 하루가 늘 좋은 날로 시작되면 좋겠어.']],
  ['dog', '기다리는 건 자신 있어', ['멍! 나는 기다리는 걸 잘해.', '문 앞에서 발소리만 들어도 누군지 알아!', '네 발소리는 제일 먼저 외웠어. 멍멍!'],
    '밤을 지키는 까닭', ['밤에 안 무섭냐고? 사실 조금 무서워.', '바람 소리만 나도 꼬리가 쑥 들어가.', '그래도 네가 푹 잤으면 좋겠어서 지키는 거야.', '아침에 “잘 잤다!” 하는 얼굴, 그게 내 간식이거든. 멍!']],
  ['pig', '복스러운 점심', ['꿀꿀! 점심 먹기 전에 간식, 간식 먹고 점심!', '많이 먹는 게 아니라 복을 채우는 거야.', '복은 나눠야 커진대. 자, 한 입!'],
    '꿀꿀이의 저금통', ['내가 먹기만 하는 줄 알지? 매일 엽전 한 닢씩 모아.', '언젠가 마을에 큰 잔칫상을 차릴 거야.', '누구도 혼자 먹지 않는 커다란 상으로!', '그때 네 자리는 내 옆이야. 꿀꿀!']],
  ['cat', '금관의 무게', ['이 금관? 흥, 무겁기만 하다냥.', '그래도 벗으면 허전하다냥.', '특별히 너만 한 번 써 보게 해 줄게. 5초만이다냥.'],
    '열세 번째 자리', ['열두 자리에 내 이름이 없어서 예전엔 조금 쓸쓸했다냥.', '늦잠을 자서 달리기에 못 갔거든.', '그런데 너는 자리가 없어도 집을 지어 줬다냥.', '…고맙다냥. 한 번만 말하는 거다냥!']],
];
export const STORIES: StoryDef[] = TALES.flatMap(([who, t1, l1, t2, l2]) => [
  { id: `${who}1`, who, aff: 2, title: t1, lines: l1 },
  { id: `${who}2`, who, aff: 4, title: t2, lines: l2 },
]);
/** 다툼의 까닭 (a · b 두 주민의 말) */
export const QUARRELS: { why: string; a: string; b: string }[] = [
  { why: '마지막 남은 떡 하나를 두고', a: '내가 먼저 봤단 말이야!', b: '먼저 집은 건 나라고!' },
  { why: '빨랫줄 자리를 두고', a: '여긴 해가 제일 잘 드는 내 자리야!', b: '어제도 네가 썼잖아!' },
  { why: '밤새 부른 노래 때문에', a: '내 노래가 얼마나 좋은데!', b: '한숨도 못 잤다고!' },
  { why: '윷놀이 판에서', a: '방금 그건 모였어!', b: '아니야, 윷이었어!' },
  { why: '평상에 먼저 눕겠다고', a: '낮잠은 나이순이야!', b: '온 순서지!' },
  { why: '꽃밭에 난 발자국을 두고', a: '누가 내 꽃을 밟았어!', b: '내 발은 이렇게 안 크다고!' },
  { why: '빌려 간 호미를 두고', a: '돌려준 줄 알았는데…', b: '벌써 열흘째야!' },
  { why: '누가 더 부지런한지를 두고', a: '새벽부터 일한 건 나야!', b: '밤까지 일한 건 나라고!' },
];

/** 습격을 처음 이긴 단계의 상 */
export const SIEGE_PRIZES: readonly { stage: number; type: BuildingType }[] = [{ stage: 5, type: 'prize_drum' }, { stage: 15, type: 'prize_beacon' }, { stage: 30, type: 'prize_haetae' }];

// ───────────────────────── 마을 축제 ─────────────────────────

/** 모두가 낸 떡이 이만큼 모이면 (모든 마을이 같이) */
export const FEST_GOALS = [200, 600, 1200] as const;
const FEST_NAMES = ['새해 떡국 잔치', '정월 대보름 잔치', '삼짇날 꽃잔치', '봄나들이 잔치', '푸른 오월 잔치', '단오 그네 잔치', '칠석 별빛 잔치', '백중 씨름 잔치', '한가위 송편 잔치', '가을걷이 잔치', '김장 잔치', '동지 팥죽 잔치'];
const FEST_DECOR: readonly BuildingType[] = ['fest_lantern', 'fest_kite', 'fest_mask', 'fest_arch'];
/** 한국 시간의 달 번호 (202612 꼴) · 지난달 */
export function festMonth(now: number): number {
  const d = new Date(now + 9 * 3600_000);
  return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
}
export const prevMonth = (m: number) => (m % 100 === 1 ? m - 89 : m - 1);
export const festName = (m: number) => FEST_NAMES[(m % 100) - 1] ?? '';
export const festDecor = (m: number) => FEST_DECOR[(m % 100) % FEST_DECOR.length];

// ───────────────────────── 저장 모양 ─────────────────────────

export interface FestMine {
  /** 달 (202612). 0 = 없음 */
  id: number;
  gave: number;
  /** 받은 단계 수 (0 ~ 3) */
  got: number;
}
export interface Fun {
  /** 와 있는 손님 · 떠나는 때 (없으면 null) · 다음 손님이 올 수 있는 때 · 만난 손님 */
  guest: { id: GuestId; until: number } | null;
  guestNext: number;
  met: GuestId[];
  /** 다툼 (a · b 주민, k = QUARRELS 번호) · 다음 다툼이 날 수 있는 때 */
  quarrel: { a: ResidentId; b: ResidentId; k: number; until: number } | null;
  quarrelNext: number;
  /** 읽은 이야기 */
  stories: string[];
  /** 멍뭉이가 지키는 때까지 · 되갚을 수 있는 이웃 */
  guardUntil: number;
  grudges: { who: string; nick: string; until: number }[];
  /** 탐험 중 · 모은 보물 · 다녀온 횟수 */
  trip: { to: string; crew: ResidentId[]; from: number; until: number } | null;
  treasures: TreasureId[];
  trips: number;
  /** 습격: 막아 낸 가장 높은 단계 · 전리품을 받은 날과 그날의 수 */
  siege: number;
  siegeDay: number;
  siegeWins: number;
  /** 축제: 이번 달 · 지난달 (지난달 보상은 이번 달 안에 받는다) · 오늘 낸 떡 */
  fest: FestMine;
  festOld: FestMine;
  festDay: number;
  festToday: number;
}
const noFest = (): FestMine => ({ id: 0, gave: 0, got: 0 });
export const newFun = (): Fun => ({
  guest: null, guestNext: 0, met: [], quarrel: null, quarrelNext: 0, stories: [], guardUntil: 0, grudges: [], trip: null, treasures: [], trips: 0,
  siege: 0, siegeDay: 0, siegeWins: 0, fest: noFest(), festOld: noFest(), festDay: 0, festToday: 0,
});
export const cloneFun = (f: Fun): Fun => ({
  ...f, guest: f.guest && { ...f.guest }, met: [...f.met], quarrel: f.quarrel && { ...f.quarrel }, stories: [...f.stories], grudges: f.grudges.map((g) => ({ ...g })),
  trip: f.trip && { ...f.trip, crew: [...f.trip.crew] }, treasures: [...f.treasures], fest: { ...f.fest }, festOld: { ...f.festOld },
});

/** 서버(또는 기기)가 준 fun 칸을 믿을 수 있는 모양으로 (모르는 값은 처음 값) */
export function cleanFun(raw: unknown): Fun {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const num = (v: unknown, max = 1e15) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
  };
  const r = obj(raw) ?? {};
  const g = obj(r.guest);
  const q = obj(r.quarrel);
  const t = obj(r.trip);
  const fest = (v: unknown): FestMine => {
    const f = obj(v);
    return f ? { id: num(f.id, 999999), gave: num(f.gave, 1e9), got: num(f.got, FEST_GOALS.length) } : noFest();
  };
  const crew = t ? RESIDENT_IDS.filter((id) => arr(t.crew).includes(id)) : [];
  return {
    guest: g && (GUEST_IDS as readonly unknown[]).includes(g.id) ? { id: g.id as GuestId, until: num(g.until) } : null,
    guestNext: num(r.guestNext),
    met: GUEST_IDS.filter((id) => arr(r.met).includes(id)),
    quarrel: q && isResidentId(q.a) && isResidentId(q.b) && q.a !== q.b ? { a: q.a, b: q.b, k: num(q.k, QUARRELS.length - 1), until: num(q.until) } : null,
    quarrelNext: num(r.quarrelNext),
    stories: STORIES.map((s) => s.id).filter((id) => arr(r.stories).includes(id)),
    guardUntil: num(r.guardUntil),
    grudges: arr(r.grudges).map(obj).filter((x): x is Record<string, unknown> => !!x && typeof x.who === 'string').slice(0, FUN.grudge_max)
      .map((x) => ({ who: x.who as string, nick: typeof x.nick === 'string' ? x.nick : '', until: num(x.until) })),
    trip: t && tripOf(t.to) && crew.length > 0 ? { to: t.to as string, crew, from: num(t.from), until: num(t.until) } : null,
    treasures: TREASURE_IDS.filter((id) => arr(r.treasures).includes(id)),
    trips: num(r.trips, 1e9),
    siege: num(r.siege, FUN.siege_stages), siegeDay: num(r.siegeDay, 1e6), siegeWins: num(r.siegeWins, 1e6),
    fest: fest(r.fest), festOld: fest(r.festOld), festDay: num(r.festDay, 1e6), festToday: num(r.festToday, 1e6),
  };
}
