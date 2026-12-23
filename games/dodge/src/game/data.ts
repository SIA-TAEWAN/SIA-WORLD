/**
 * 시아피구 데이터: 선수(십이지 13 + 요괴) 능력치 · 필살슛 · 리그 요괴 팀 · AI 성향 · 경기 숫자.
 * 능력치 4가지는 1~5, 십이지 · 고양이는 합이 모두 12 (PRD 4장). 숫자를 바꾸면 `npm run balance` 로 승률을 다시 본다.
 * 체력은 없다: 내야 선수는 한 번 맞으면 바로 탈락 (받으면 산다). 예전 '체력' 칸은 '버티기'(센 공 받기)로 바뀌었다.
 */

/** 필살슛이 날아가는 모양 (sim.ts flightPos) */
export type ShotKind =
  | 'straight' | 'zigzag' | 'wave' | 'drop' | 'lob' | 'skip' | 'crawl' | 'orbit' | 'decoy'
  | 'blink' | 'pulse' | 'kink' | 'kink2' | 'spiral' | 'homing' | 'float' | 'cannon' | 'rapid'
  /** 2026-12-08 더함 (주인: "필살기를 다양하게"): 멈칫 · 상대 뒤로 돌아오기 · 옆줄 튕김 · 하늘에서 내리꽂기 · 점점 커짐 · 크게 휨 · 셋으로 갈라짐 */
  | 'stop' | 'boomerang' | 'ricochet' | 'meteor' | 'grow' | 'curve' | 'split';
/** 맞았을 때 덧붙는 효과 */
export type ShotEffect = 'none' | 'quake' | 'stun' | 'blast' | 'pierce' | 'slow' | 'freeze';

export interface Special {
  name: string;
  kind: ShotKind;
  effect: ShotEffect;
  /** 공 빠르기 배수 (기본 필살 속도 기준) */
  speed: number;
  /** 날아가는 공의 색 (그림 꼬리 · 빛) */
  color: string;
  /** 짧은 설명 (선수 화면) */
  desc: string;
}

export interface Stats {
  /** 힘: 던진 공 빠르기 */
  pow: number;
  /** 빠르기: 걷기 · 달리기 */
  spd: number;
  /** 받기: 받기 타이밍 여유 (모든 공) */
  cat: number;
  /** 버티기: 센 공(달리기 슛 · 필살 · 대포)을 받을 때 여유가 덜 줄고 덜 밀린다 (예전 '체력' 자리) */
  tuf: number;
}

export interface PlayerDef {
  id: string;
  name: string;
  /** 'zodiac' = 공용 옆모습 시트, 'yokai' = 열두길 요괴 그림 한 장 */
  art: 'zodiac' | 'yokai';
  /** 요괴 그림 이름 (열두길 public/art/<img>.png) */
  img?: string;
  stats: Stats;
  /** 걸음 필살슛 걸음 수 (5~7) */
  step: number;
  stepShot: Special;
  jumpShot: Special;
  emoji: string;
}

const sp = (name: string, kind: ShotKind, effect: ShotEffect, color: string, desc: string, speed = 1): Special => ({ name, kind, effect, speed, color, desc });

export const ZODIAC_IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
export const CHAR_IDS = [...ZODIAC_IDS, 'cat'] as const;
export type CharId = (typeof CHAR_IDS)[number];
export const isCharId = (v: unknown): v is CharId => typeof v === 'string' && (CHAR_IDS as readonly string[]).includes(v);

/** 처음부터 쓸 수 있는 선수 */
export const BASE_CHARS: readonly CharId[] = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
/** 리그 승리 수(모든 난이도 합)로 여는 순서: 1승 말 … 6승 돼지 (SQL 과 같다) */
export const UNLOCK_ORDER: readonly CharId[] = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];
/** 고양이를 살 수 있는 리그 승리 수 (_cat_progress_dodge) */
export const CAT_NEED = 3;

/**
 * 유니폼 색 (꾸미기만, 능력치와 무관). 선수 테두리 · 머리 위 표시 · HUD 의 팀 색이 된다.
 * 빨강은 목록에 없다: AI 팀과, 대전에서 두 사람이 같은 색일 때의 상대 색으로 남겨 둔다.
 * 열리는 조건은 서버가 본다 (SQL _dodge_uniforms 와 같게): need 는 화면에 보일 글.
 */
export interface Uniform { id: string; name: string; color: string; need: string }
export const UNIFORMS: readonly Uniform[] = [
  { id: 'blue', name: '파랑', color: '#3D8BFF', need: '처음부터' },
  { id: 'green', name: '초록', color: '#2DBE6C', need: '리그 쉬움 우승' },
  { id: 'purple', name: '보라', color: '#9B5DE5', need: '리그 보통 우승' },
  { id: 'gold', name: '금색', color: '#FFC83D', need: '리그 어려움 우승' },
  { id: 'orange', name: '주황', color: '#FF8A3D', need: '1:1 대전 5승' },
  { id: 'pink', name: '분홍', color: '#FF7AC8', need: '1:1 대전 20승' },
  { id: 'teal', name: '청록', color: '#19C6C6', need: '연승전 3연승' },
  { id: 'white', name: '하양', color: '#F4F4F8', need: '연승전 7연승' },
];
/** 상대 팀 색 (AI 팀, 대전에서 색이 겹칠 때) */
export const RIVAL_COLOR = '#FF4D6D';
export const uniformOf = (id: unknown): Uniform => UNIFORMS.find((u) => u.id === id) ?? UNIFORMS[0];
/** 열린 유니폼 id (테스트 모드 · 서버 규칙과 같은 셈) */
export function uniformsOpen(p: { champs: Record<Level, number>; pvpWins: number; streakBest: number; all?: boolean }): string[] {
  if (p.all) return UNIFORMS.map((u) => u.id);
  const o = ['blue'];
  if (p.champs.easy >= 1) o.push('green');
  if (p.champs.normal >= 1) o.push('purple');
  if (p.champs.hard >= 1) o.push('gold');
  if (p.pvpWins >= 5) o.push('orange');
  if (p.pvpWins >= 20) o.push('pink');
  if (p.streakBest >= 3) o.push('teal');
  if (p.streakBest >= 7) o.push('white');
  return o;
}
/**
 * 경기의 팀 색 [팀 0, 팀 1]: 내 쪽(side)은 내 유니폼, 상대는 상대 유니폼 — 같은 색이면 상대를 빨강으로 (두 기기 저마다 그렇게 본다).
 * 상대가 AI 면 theirs 는 null.
 */
export function teamColors(mine: unknown, theirs: unknown, side: 0 | 1): [string, string] {
  const a = uniformOf(mine);
  const b = theirs == null ? null : uniformOf(theirs);
  const rival = !b || b.id === a.id ? RIVAL_COLOR : b.color;
  return side === 0 ? [a.color, rival] : [rival, a.color];
}

/** 연승전 n 번째 경기(1부터)의 단계 (SQL _dodge_streak_level 과 같게): 1~2 쉬움 · 3~5 보통 · 6~ 어려움 */
export const streakLevel = (n: number): Level => (n <= 2 ? 'easy' : n <= 5 ? 'normal' : 'hard');

/** 리그 승리 수 → 쓸 수 있는 십이지 (고양이 빼고) */
export function unlockedByWins(wins: number): CharId[] {
  return [...BASE_CHARS, ...UNLOCK_ORDER.slice(0, Math.max(0, Math.min(UNLOCK_ORDER.length, wins)))];
}

const Z = (id: CharId, name: string, emoji: string, s: [number, number, number, number], step: number, a: Special, b: Special): PlayerDef => ({
  id, name, emoji, art: 'zodiac', stats: { pow: s[0], spd: s[1], cat: s[2], tuf: s[3] }, step, stepShot: a, jumpShot: b,
});

export const CHARS: Record<CharId, PlayerDef> = {
  rat: Z('rat', '쥐', '🐭', [2, 4, 4, 2], 5,
    sp('분신슛', 'decoy', 'none', '#7FD3FF', '공이 셋으로 보여요. 진짜는 하나!'),
    sp('찍찍 낙하슛', 'drop', 'none', '#9FE3FF', '높이 솟았다가 머리 위로 똑 떨어져요')),
  ox: Z('ox', '소', '🐮', [4, 1, 2, 5], 7,
    sp('돌진 쇠뿔슛', 'grow', 'none', '#9BE27A', '날아오며 점점 커지는 무거운 공. 받아도 크게 밀려나요', 0.95),
    sp('땅울림슛', 'drop', 'quake', '#C8A060', '땅에 꽂히며 옆 선수까지 흔들어요')),
  tiger: Z('tiger', '호랑이', '🐯', [5, 3, 2, 2], 6,
    sp('발톱 지그재그슛', 'zigzag', 'none', '#FFB347', '위아래로 꺾이며 날아가요'),
    sp('포효 부메랑슛', 'boomerang', 'stun', '#FF8A3C', '상대 뒤로 크게 돌아 들어와요. 둘레 선수까지 어질어질', 1.1)),
  rabbit: Z('rabbit', '토끼', '🐰', [2, 4, 3, 3], 5,
    sp('달토끼 깡총슛', 'skip', 'none', '#FF9AD5', '땅을 두 번 튀어도 아파요. 점프로 피해요'),
    sp('보름달슛', 'lob', 'none', '#FFE680', '크게 솟았다 떨어져요')),
  dragon: Z('dragon', '용', '🐲', [4, 2, 2, 4], 6,
    sp('승천 물결슛', 'wave', 'none', '#6FE0C8', 'S자 물결로 날아가요'),
    sp('여의주 유성슛', 'meteor', 'blast', '#5FC8FF', '하늘 높이 솟았다가 내리꽂혀 터져요. 옆 선수도 탈락!')),
  snake: Z('snake', '뱀', '🐍', [2, 3, 5, 2], 6,
    sp('뱀꼬리슛', 'crawl', 'none', '#C6EC6A', '땅을 기다가 바로 앞에서 튀어 올라요'),
    sp('똬리슛', 'orbit', 'none', '#A8D85A', '상대 둘레를 한 바퀴 돌고 맞혀요', 0.95)),
  horse: Z('horse', '말', '🐴', [3, 5, 2, 2], 7,
    sp('천리마슛', 'straight', 'none', '#FFD34D', '가장 빠른 직선', 1.45),
    sp('질풍 곡선슛', 'curve', 'pierce', '#FFF08A', '활처럼 크게 휘어 두 명을 연달아 맞혀요', 1.2)),
  sheep: Z('sheep', '양', '🐑', [2, 2, 4, 4], 6,
    sp('뭉게구름슛', 'float', 'none', '#D9C7FF', '느리게 둥둥 오다가 갑자기 빨라져요'),
    sp('양털 튕김슛', 'ricochet', 'slow', '#F0E8FF', '옆줄에 튕겨 꺾여 와요. 둘레 선수가 느려져요')),
  monkey: Z('monkey', '원숭이', '🐵', [3, 4, 3, 2], 5,
    sp('여의봉슛', 'pulse', 'none', '#FFA07A', '공이 커졌다 작아졌다 해서 받기 헷갈려요'),
    sp('분신 원숭이슛', 'split', 'none', '#FFC08A', '공이 셋으로 갈라졌다가 하나로 모여요')),
  rooster: Z('rooster', '닭', '🐔', [3, 3, 3, 3], 6,
    sp('새벽 멈칫슛', 'stop', 'freeze', '#FF7A7A', '공중에서 멈칫했다가 번개처럼! 옆 선수도 멈춰요', 1.05),
    sp('회오리 날개슛', 'spiral', 'none', '#FFB0B0', '회오리처럼 돌며 날아가요')),
  dog: Z('dog', '개', '🐶', [2, 3, 2, 5], 6,
    sp('추적슛', 'homing', 'none', '#E0B98A', '빈틈이 가장 큰 상대를 따라가요', 0.85),
    sp('멍멍 연타슛', 'rapid', 'none', '#F0D0A0', '작은 공이 연달아 날아와요')),
  pig: Z('pig', '돼지', '🐷', [4, 2, 1, 5], 7,
    sp('대포슛', 'cannon', 'none', '#FFB6C8', '크고 무거운 공. 받기 어렵고 받아도 한참 밀려나요', 0.9),
    sp('엉덩방아슛', 'kink', 'quake', '#FF9AB0', '한 번 꺾여 들어와 쿵! 둘레에 충격파')),
  cat: Z('cat', '고양이', '🐱', [3, 4, 4, 1], 5,
    sp('번개 발톱슛', 'blink', 'none', '#FFE066', '중간에 사라졌다가 바로 앞에서 나타나요', 1.1),
    sp('고양이 펀치슛', 'kink2', 'none', '#FFD0F0', '공중에서 두 번 튕기듯 꺾여요')),
};

// ---------------------------------------------------------------- 요괴

const Y = (id: string, name: string, img: string, s: [number, number, number, number], step: number, a: Special, b: Special): PlayerDef => ({
  id, name, img, art: 'yokai', emoji: '👹', stats: { pow: s[0], spd: s[1], cat: s[2], tuf: s[3] }, step, stepShot: a, jumpShot: b,
});

/** 요괴 선수 (그림: 열두길 public/art) */
export const YOKAI: Record<string, PlayerDef> = {
  imp: Y('imp', '꼬마 도깨비', 'e-imp', [2, 2, 2, 3], 6, sp('방망이슛', 'straight', 'none', '#8FD0FF', ''), sp('뚝딱슛', 'lob', 'none', '#B0E0FF', '')),
  acorn: Y('acorn', '도토리 요괴', 'e-acorn', [2, 2, 1, 3], 6, sp('데굴슛', 'crawl', 'none', '#C89A5A', ''), sp('꿀밤슛', 'drop', 'none', '#D9B07A', '')),
  mud: Y('mud', '진흙 요괴', 'e-mud', [2, 1, 2, 4], 6, sp('철퍽슛', 'float', 'none', '#9A7A5A', ''), sp('진흙탕슛', 'lob', 'slow', '#7A5A3A', '')),
  club: Y('club', '방망이 도깨비', 'e-club', [3, 2, 2, 3], 6, sp('뚝딱 방망이슛', 'cannon', 'none', '#FF9A6A', ''), sp('금 나와라슛', 'meteor', 'none', '#FFD34D', '')),
  wisp: Y('wisp', '도깨비불', 'e-wisp', [3, 4, 2, 2], 6, sp('도깨비불슛', 'wave', 'none', '#7FE0FF', '', 1.1), sp('푸른 불꽃슛', 'straight', 'none', '#5FC8FF', '', 1.2)),
  wisp2: Y('wisp2', '큰 도깨비불', 'e-wisp-elite', [3, 4, 2, 3], 6, sp('불꽃 회오리슛', 'spiral', 'none', '#4FB0FF', '', 1.1), sp('불덩이슛', 'straight', 'blast', '#3F90FF', '')),
  firecart: Y('firecart', '불수레', 'e-firecart', [4, 3, 1, 3], 7, sp('불바퀴슛', 'skip', 'none', '#FF7A3C', '', 1.1), sp('불수레 돌진슛', 'stop', 'none', '#FF5A2C', '')),
  bomber: Y('bomber', '폭탄 요괴', 'e-bomber', [4, 3, 2, 2], 6, sp('펑펑슛', 'rapid', 'none', '#FF6A6A', ''), sp('대폭발슛', 'lob', 'blast', '#FF3A3A', '')),
  water: Y('water', '물귀신', 'e-water', [3, 2, 3, 3], 6, sp('물결슛', 'wave', 'none', '#5FA8FF', ''), sp('소용돌이슛', 'orbit', 'none', '#3F88DF', '')),
  catfish: Y('catfish', '메기 요괴', 'e-catfish', [3, 2, 2, 4], 6, sp('수염 채찍슛', 'zigzag', 'none', '#8FB0C8', ''), sp('흙탕물슛', 'ricochet', 'quake', '#6F90A8', '')),
  toad: Y('toad', '두꺼비 요괴', 'e-toad', [3, 2, 2, 4], 6, sp('개굴 점프슛', 'skip', 'none', '#8FD08F', ''), sp('혀 낚시슛', 'kink', 'none', '#6FB06F', '')),
  ferryman: Y('ferryman', '뱃사공', 'e-ferryman', [3, 3, 3, 2], 6, sp('노 젓기슛', 'straight', 'none', '#9FB8D0', '', 1.15), sp('물안개슛', 'blink', 'none', '#CFE0F0', '')),
  fox: Y('fox', '여우 요괴', 'e-fox', [3, 4, 2, 2], 5, sp('여우불슛', 'decoy', 'none', '#FFB060', ''), sp('홀림슛', 'split', 'none', '#FF9040', '')),
  lynx: Y('lynx', '살쾡이', 'e-lynx', [4, 4, 1, 2], 5, sp('할퀴기슛', 'zigzag', 'none', '#D09060', '', 1.1), sp('덮치기슛', 'boomerang', 'stun', '#B07040', '')),
  fox2: Y('fox2', '불여우', 'e-fox-elite', [4, 4, 2, 2], 5, sp('여우 분신슛', 'decoy', 'none', '#FF8040', '', 1.1), sp('여우 구슬슛', 'kink2', 'none', '#FF6020', '')),
  spirit: Y('spirit', '숲 정령', 'e-spirit', [3, 3, 3, 3], 6, sp('나뭇잎슛', 'spiral', 'none', '#8FE08F', ''), sp('바람슛', 'curve', 'none', '#BFF0BF', '', 1.25)),
  skeleton: Y('skeleton', '해골 병사', 'e-skeleton', [3, 2, 2, 3], 6, sp('뼈다귀슛', 'straight', 'none', '#E8E0D0', '', 1.1), sp('뼈 부수기슛', 'drop', 'quake', '#D0C8B8', '')),
  skeleton2: Y('skeleton2', '해골 대장', 'e-skeleton-elite', [4, 2, 2, 4], 6, sp('해골 대포슛', 'cannon', 'none', '#C8C0B0', ''), sp('저승 낙하슛', 'meteor', 'stun', '#A8A090', '')),
  shade: Y('shade', '그림자 요괴', 'e-shade', [3, 3, 3, 2], 6, sp('그림자슛', 'blink', 'none', '#7A6A9A', ''), sp('어둠 꼬임슛', 'kink2', 'none', '#5A4A7A', '')),
  sleeper: Y('sleeper', '잠꾸러기 요괴', 'e-sleeper', [2, 2, 3, 4], 6, sp('하품슛', 'float', 'none', '#B8A8E0', ''), sp('졸음슛', 'lob', 'slow', '#9888C0', '')),
  guard: Y('guard', '수문장', 'e-guard', [3, 2, 4, 3], 6, sp('창 찌르기슛', 'straight', 'none', '#D0A050', '', 1.2), sp('성벽슛', 'grow', 'none', '#B08030', '')),
  guard2: Y('guard2', '수문장 대장', 'e-guard-elite', [3, 2, 5, 3], 6, sp('문지기슛', 'zigzag', 'none', '#E0B060', ''), sp('철벽슛', 'drop', 'stun', '#C09040', '')),
  yaksha: Y('yaksha', '야차', 'e-yaksha', [4, 3, 3, 3], 6, sp('야차 연타슛', 'rapid', 'none', '#FF7070', '', 1.1), sp('야차 회오리슛', 'spiral', 'stun', '#E05050', '')),
  bamboo: Y('bamboo', '대나무 요괴', 'e-bamboo', [3, 3, 4, 2], 6, sp('죽창슛', 'straight', 'none', '#8FD06F', '', 1.25), sp('대숲슛', 'wave', 'none', '#6FB04F', '')),
  spirit2: Y('spirit2', '큰 숲 정령', 'e-spirit-elite', [4, 4, 3, 3], 5, sp('꽃보라슛', 'spiral', 'none', '#FF9FD0', '', 1.1), sp('나무뿌리슛', 'crawl', 'stun', '#8FD08F', '')),
  lynx2: Y('lynx2', '큰 살쾡이', 'e-lynx-elite', [5, 4, 2, 3], 5, sp('번개 발톱슛', 'blink', 'none', '#FFE060', '', 1.1), sp('맹수 덮치기슛', 'drop', 'stun', '#E0A040', '')),
  gumiho: Y('gumiho', '구미호', 'b-gumiho', [5, 4, 3, 4], 5, sp('아홉 꼬리 분신슛', 'decoy', 'none', '#FF70B0', '', 1.15), sp('여우 구슬 폭발슛', 'kink2', 'blast', '#FF4090', '')),
  yeomra: Y('yeomra', '염라대왕', 'b-yeomra', [5, 3, 4, 5], 6, sp('저승 심판슛', 'homing', 'none', '#FF5050', '', 1.05), sp('지옥불 폭발슛', 'drop', 'blast', '#FF3030', '')),
  reaper: Y('reaper', '저승사자', 'b-reaper', [5, 4, 3, 3], 6, sp('명부슛', 'blink', 'none', '#B0B0D0', '', 1.15), sp('저승길슛', 'orbit', 'stun', '#9090B0', '')),
  tiger2: Y('tiger2', '장산범', 'b-jangsanbeom', [5, 4, 3, 4], 6, sp('흰 털 회오리슛', 'spiral', 'none', '#F0F0F0', '', 1.15), sp('산울림슛', 'straight', 'freeze', '#D0D0E0', '', 1.2)),
};

// 제 것(own)만 본다: 상대 기기가 보낸 id 가 '__proto__' · 'constructor' 여도 호랑이로 (그리기가 멈추지 않게)
export const playerDef = (id: string): PlayerDef => (Object.hasOwn(CHARS, id) ? (CHARS as Record<string, PlayerDef>)[id] : Object.hasOwn(YOKAI, id) ? YOKAI[id] : CHARS.tiger);

// ---------------------------------------------------------------- AI 성향

/** AI 한 팀의 실력 (0~1, 높을수록 잘함) */
export interface AiSkill {
  /** 공을 보고 움직이기까지 틱 */
  react: number;
  /** 받기를 시도해 성공하는 정도 */
  catchSkill: number;
  /** 피하기(옆으로 · 점프)를 잘 고르는 정도 */
  dodge: number;
  /** 필살 걸음을 맞추는 정도 */
  special: number;
  /** 달려서 던지려는 비율 */
  dash: number;
  /** 패스를 섞는 비율 */
  pass: number;
  /** 던질 때까지 고민하는 틱 */
  hold: number;
  /** 받기에 성공할 때 저스트 캐치(창 가운데)로 맞추는 비율 (없으면 0 — 옛 값) */
  just?: number;
}

export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];
export const LEVEL_NAME: Record<Level, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };
export const LEVEL_NUM: Record<Level, number> = { easy: 1, normal: 2, hard: 3 };

/** 난이도별 기본 AI (리그 팀 · 연습 상대). 가장 어려운 단계도 받기를 100% 하지 않는다 */
export const AI_LEVEL: Record<Level, AiSkill> = {
  easy: { react: 22, catchSkill: 0.22, dodge: 0.2, special: 0.15, dash: 0.35, pass: 0.15, hold: 60, just: 0.05 },
  normal: { react: 15, catchSkill: 0.42, dodge: 0.38, special: 0.35, dash: 0.55, pass: 0.25, hold: 40, just: 0.15 },
  hard: { react: 10, catchSkill: 0.62, dodge: 0.55, special: 0.6, dash: 0.7, pass: 0.3, hold: 28, just: 0.3 },
};
/** 내 팀의 같은 편 AI (내가 조종하지 않는 선수) */
export const AI_MATE: AiSkill = { react: 12, catchSkill: 0.45, dodge: 0.5, special: 0.4, dash: 0.5, pass: 0.2, hold: 30, just: 0.15 };

/** 팀 특성 (리그 요괴 팀) */
export type TeamTrait = 'none' | 'slippery' | 'revive' | 'catcher' | 'specials' | 'fastball' | 'passer' | 'boss';

export interface LeagueTeam {
  name: string;
  /** 짧은 설명 */
  desc: string;
  /** 내야 3 + 외야 1 (마지막이 외야) */
  members: [string, string, string, string];
  trait: TeamTrait;
  /** 난이도에 더하는 AI 조정 */
  ai: Partial<AiSkill>;
  emoji: string;
}

export const LEAGUE: readonly LeagueTeam[] = [
  { name: '꼬마 도깨비단', desc: '느리고 단순해요. 연습 상대', members: ['imp', 'acorn', 'mud', 'club'], trait: 'none', ai: { react: 8, catchSkill: -0.12, special: -0.1, dash: -0.15 }, emoji: '👺' },
  { name: '도깨비불단', desc: '공이 빨라요. 필살슛은 거의 안 써요', members: ['wisp', 'wisp2', 'firecart', 'bomber'], trait: 'fastball', ai: { special: -0.2, dash: -0.2 }, emoji: '🔥' },
  { name: '물귀신단', desc: '미끌미끌 몸을 잘 피해요', members: ['water', 'catfish', 'toad', 'ferryman'], trait: 'slippery', ai: { dodge: 0.2 }, emoji: '💧' },
  { name: '여우불단', desc: '패스를 자주 돌려 빈틈을 노려요', members: ['fox', 'lynx', 'fox2', 'spirit'], trait: 'passer', ai: { pass: 0.3 }, emoji: '🦊' },
  { name: '해골 병사단', desc: '쓰러져도 한 명은 한 번 되살아나요', members: ['skeleton', 'skeleton2', 'shade', 'sleeper'], trait: 'revive', ai: {}, emoji: '💀' },
  { name: '수문장단', desc: '받기를 아주 잘해요', members: ['guard', 'guard2', 'yaksha', 'bamboo'], trait: 'catcher', ai: { catchSkill: 0.18 }, emoji: '🛡️' },
  { name: '구미호단', desc: '필살슛을 자주 써요', members: ['gumiho', 'fox2', 'lynx2', 'spirit2'], trait: 'specials', ai: { special: 0.2, dash: 0.25 }, emoji: '🌙' },
  { name: '염라 대왕단', desc: '모든 게 강해요. 최종전!', members: ['yeomra', 'reaper', 'tiger2', 'yaksha'], trait: 'boss', ai: { react: -3, catchSkill: 0.1, special: 0.15, dash: 0.1 }, emoji: '👑' },
];

/** 리그 팀 + 난이도 → AI 실력 */
export function leagueSkill(level: Level, stage: number): AiSkill {
  const base = AI_LEVEL[level];
  const t = LEAGUE[stage - 1];
  const add = t?.ai ?? {};
  // 뒤 팀일수록 조금씩 더 잘한다
  const k = (stage - 1) / 7;
  const clamp = (v: number) => Math.max(0, Math.min(0.85, v));
  return {
    react: Math.max(6, Math.round(base.react + (add.react ?? 0) - k * 3)),
    catchSkill: clamp(base.catchSkill + (add.catchSkill ?? 0) + k * 0.08),
    dodge: clamp(base.dodge + (add.dodge ?? 0) + k * 0.08),
    special: clamp(base.special + (add.special ?? 0) + k * 0.06),
    dash: clamp(base.dash + (add.dash ?? 0)),
    pass: clamp(base.pass + (add.pass ?? 0)),
    hold: Math.max(18, Math.round(base.hold + (add.hold ?? 0) - k * 10)),
    just: clamp((base.just ?? 0) + (add.just ?? 0) + k * 0.05),
  };
}

// ---------------------------------------------------------------- 경기 숫자

export const TICK_HZ = 60;
/** 한 판 3분 */
export const MATCH_TICKS = 180 * TICK_HZ;
/** 공을 들고 이만큼 안 던지면 상대 공 (5초) */
export const HOLD_LIMIT = 5 * TICK_HZ;
/** 한 팀이 상대에게 던지지 않고(패스만 돌리며) 공을 가질 수 있는 시간 (15초) — 넘으면 상대 공 */
export const TEAM_HOLD_LIMIT = 15 * TICK_HZ;
/** 달리기 한 걸음 틱 */
export const STEP_TICKS = 8;
/** 필살 걸음 · 점프 꼭대기 앞뒤 여유 (0.1초) */
export const SPECIAL_WINDOW = 6;
/** 필살슛 화면 멈춤 (0.8초) · 짧게 */
export const FREEZE_FULL = 48;
export const FREEZE_SHORT = 18;
/**
 * 저스트 캐치 (2026-12-23): 받기를 누른 뒤 공이 닿은 때가 받기 창의 한가운데 ± JUST_HALF 틱이면 'perfect'.
 * 화면이 JUST_FREEZE 틱 멈췄다가 JUST_SLOW 틱 동안 절반 빠르기로 가고, 그 선수는 JUST_TICKS 틱 안에 던지면 자동 반격슛
 * (걸음을 맞추지 않아도 보통 공의 JUST_SPEED 배 빠르기 · 받는 쪽 여유는 JUST_CATCH_K 배). 필살슛을 저스트로 잡으면 예전처럼 필살 카운터.
 */
export const JUST_HALF = 1;
export const JUST_TICKS = 3 * TICK_HZ;
export const JUST_FREEZE = 8;
export const JUST_SLOW = 24;
export const JUST_SPEED = 1.35;
export const JUST_CATCH_K = 0.7;

/**
 * 코트 (세계 좌표): x 0~780 (가운데 선 390), y 0~234 (0 = 먼 쪽). 바깥 벽.
 * 예전 1200×360 을 COURT_K 배로 줄였다 — 선수 몸(키 90 · 맞는 범위)은 그대로라 화면에서 선수가 1.5배쯤 크게 보인다.
 * 코트 안 자리 · 거리(AI 자리, 공 궤적 너비 …)는 모두 COURT 나 COURT_K 에서 셈한다.
 */
export const COURT_K = 0.65;
/** 달리기 · 공 · 패스 빠르기 배수: 코트와 거의 같이 줄여서 필살 걸음 거리 · 공이 날아오는 시간(틱)이 예전과 비슷하게 */
export const SPEED_K = 0.68;
/** 걷기 · 밀려나기 배수: 몸 크기(맞는 범위)는 그대로라 거의 줄이지 않는다 — 옆으로 비켜 피하기가 예전만큼 되게 */
export const WALK_K = 0.9;
export const COURT = { w: 780, h: 234, mid: 390, wallX0: -70, wallX1: 850, wallY0: -56, wallY1: 290 } as const;

/** 능력치 → 실제 값 */
export const walkSpeed = (s: Stats) => (2.3 + s.spd * 0.25) * WALK_K;
export const dashSpeed = (s: Stats) => (5.2 + s.spd * 0.35) * SPEED_K;
/** 받기 여유 (틱) */
export const catchWindow = (s: Stats) => 7 + s.cat * 2;
/** 던진 공 빠르기: 힘이 크고, 빠르기가 조금 더한다 */
export const throwSpeed = (s: Stats) => (9.8 + s.pow * 0.35 + s.spd * 0.15) * SPEED_K;
/** 센 공(필살)을 받을 때 받기 여유를 나누는 수: 버티기 1 → 2.7, 5 → 1.9 (예전엔 모두 2.5) */
export const strongDiv = (s: Stats) => 2.9 - s.tuf * 0.2;
