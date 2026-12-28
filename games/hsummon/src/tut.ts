/**
 * 손잡고 끌어 주는 튜토리얼의 '지금 무엇을 짚을까' (PRD '처음 온 사람 안내'). 화면 안내일 뿐이다 — 규칙 · 보상 · 기록과 상관없다.
 * 여기는 판단만 한다 (DOM 을 모른다 · tests/tut.test.ts): 화면을 읽어 TutWorld 로 넘기고 가림막을 그리는 일은 ui/tut.ts.
 * 단계를 차례로 세지 않고 그때그때의 상태에서 고른다 — 중간에 새로 고침해도, 서버 답이 늦어도 맞는 자리에서 이어진다.
 */

/** 짚는 곳 하나. 순서: 뽑기 → 편성 → 1-1 전투 → 보상 → 레벨 → 다음 스테이지 */
export type TutStep =
  | 'tabGacha' | 'free10' | 'revealOk'
  | 'tabTeam' | 'segTeam' | 'slot' | 'bench'
  | 'tabAdv' | 'stage' | 'go'
  | 'hit' | 'skill' | 'target' | 'ult'
  | 'reward' | 'growGo' | 'lv1' | 'closeGrow' | 'nextStage' | 'next' | 'ok';
/** 떠 있는 창: reveal 뽑기 결과 · prep 준비 창 · story 대화 · win / lose 결과 · grow 캐릭터 창의 성장 탭 · char 그 밖의 캐릭터 창 */
export type TutPop = 'none' | 'reveal' | 'prep' | 'story' | 'win' | 'lose' | 'grow' | 'char' | 'other';

export interface TutWorld {
  /** 다시 보기 (이미 1-1 을 깬 계정): 뽑기 · 편성은 지나가고, 끝에 다음 스테이지로 보내지 않는다 */
  replay: boolean;
  /** 무료 10번을 이미 썼나 */
  free10: boolean;
  /** 팀에 빈 자리가 있고, 넣을 수 있는 동료가 있다 (한 명을 손으로 넣은 뒤에는 나머지를 대신 채우므로 false) */
  canFill: boolean;
  tab: string;
  /** 기사단의 작은 탭 (team · chars · gears) */
  teamTab: string;
  /** 편성 화면에서 자리를 골라 둔 상태 (넣을 동료 목록이 떠 있다) */
  slotPicked: boolean;
  pop: TutPop;
  /** 준비 창이 1-1 (보통) 의 것인가 */
  prepFirst: boolean;
  /** 전투를 시작하는 중 (이야기 · 그림을 기다림) 또는 전투 중 */
  starting: boolean;
  battle: boolean;
  /** 내 차례에 고를 수 있는 것. 내 차례가 아니면 null */
  turn: { skill: boolean; ult: boolean; targeting: boolean } | null;
  /** 이 전투에서 이미 해 본 것 */
  used: { hit: boolean; skill: boolean; ult: boolean };
  /** 튜토리얼의 전투를 이겼다 (그 뒤는 보상 → 레벨 → 다음 스테이지) */
  won: boolean;
  /** 보상 설명을 읽고 '다음' 을 눌렀다 */
  rewardSeen: boolean;
  /** 결과 창에 '레벨 올리러 가기' · '다음 스테이지' 단추가 있나 */
  growBtn: boolean;
  nextBtn: boolean;
  /** 이긴 뒤에 레벨을 한 번 올렸다 */
  leveled: boolean;
  /** 지금 보는 캐릭터의 레벨을 올릴 수 있다 (성장 탭에 레벨업 단추가 있고 재료가 된다) */
  canLevel: boolean;
}

/** 지금 짚을 곳. null = 잠깐 비켜 있는다 (적의 차례 · 이야기 · 다른 창) · 'abort' = 조용히 그만둔다 (이번에만) */
export function tutNext(w: TutWorld): TutStep | null | 'abort' {
  if (w.pop === 'story' || w.pop === 'other') return null;
  if (!w.won) {
    if (w.battle) {
      // 졌다: 붙잡지 않는다 (결과 창의 '다시 도전' 은 그대로 쓸 수 있다)
      if (w.pop === 'lose') return 'abort';
      if (w.pop !== 'none' || !w.turn) return null;
      if (w.turn.targeting) return 'target';
      if (w.turn.ult && !w.used.ult) return 'ult';
      if (!w.used.hit) return 'hit';
      if (w.turn.skill && !w.used.skill) return 'skill';
      return null;
    }
    if (w.starting) return null;
    if (w.pop === 'reveal') return 'revealOk';
    if (w.pop === 'prep') return w.prepFirst ? 'go' : null;
    if (w.pop !== 'none') return null;
    if (!w.replay) {
      if (!w.free10) return w.tab === 'gacha' ? 'free10' : 'tabGacha';
      if (w.canFill) return w.tab !== 'team' ? 'tabTeam' : w.teamTab !== 'team' ? 'segTeam' : w.slotPicked ? 'bench' : 'slot';
    }
    return w.tab === 'adv' ? 'stage' : 'tabAdv';
  }
  if (w.pop === 'win') {
    if (!w.rewardSeen) return 'reward';
    if (!w.replay && w.growBtn && !w.leveled) return 'growGo';
    return !w.replay && w.nextBtn ? 'next' : 'ok';
  }
  if (w.pop === 'lose') return 'abort';
  if (w.pop === 'grow') return !w.leveled && w.canLevel ? 'lv1' : 'closeGrow';
  if (w.pop === 'char') return 'closeGrow';
  if (w.pop !== 'none' || w.battle || w.starting) return null;
  return w.tab === 'adv' ? 'nextStage' : 'tabAdv';
}

/** 눌러도 화면이 바뀌지 않는 설명 단계 (말풍선의 '다음' 으로 넘긴다) */
export const TUT_INFO: ReadonlySet<TutStep> = new Set<TutStep>(['reward']);
/** 이 단계를 누르면 튜토리얼이 끝난다 (다시 보기의 'ok' 도 — ui/tut.ts) */
export const TUT_LAST: ReadonlySet<TutStep> = new Set<TutStep>(['next', 'nextStage']);

/** 한 줄씩 (처음 고른 기사가 소환사에게 하는 말 — 이야기의 말투 그대로) */
export const TUT_LINE: Record<TutStep, string> = {
  tabGacha: '소환사, 먼저 함께 싸울 동료를 부르자! 아래 뽑기를 눌러 줘.',
  free10: '처음 10번은 무료야. 눌러서 동료를 소환해 봐!',
  revealOk: '든든한 동료들이 왔어! 확인을 눌러 줘.',
  tabTeam: '이제 팀을 짜자. 기사단으로 가 줘.',
  segTeam: '팀을 눌러 줘.',
  slot: '빈 자리를 눌러 봐.',
  bench: '이 동료를 팀에 넣자!',
  tabAdv: '준비 끝! 모험으로 떠나자.',
  stage: '첫 조각의 기운은 1-1에 있어. 눌러 줘.',
  go: '팀은 이대로 좋아. 전투 시작!',
  hit: '빨간 화살표가 뜬 적을 눌러 공격해!',
  skill: '스킬은 더 세. 쓰고 나면 잠시 쉬어야 해.',
  target: '누구에게 쓸지 눌러 줘.',
  ult: '게이지가 가득 찼어. 금빛 필살기를 눌러!',
  reward: '이겼다! 골드와 다이아를 받았어. 별 3개로 깨면 다음부터 소탕도 할 수 있어.',
  growGo: '받은 것으로 더 세질 수 있어. 레벨을 올리러 가자!',
  lv1: '레벨업을 눌러 봐!',
  closeGrow: '좋아, 더 세졌어! 창을 닫자.',
  nextStage: '다음 스테이지야. 이제 혼자서도 할 수 있지? 가자!',
  next: '이제 혼자서도 할 수 있지? 다음 스테이지로 가자!',
  ok: '잘했어! 확인을 눌러 줘.',
};

/**
 * 그 줄을 말할 때의 표정 (안내 인물의 얼굴 그림 public/art/ui/guide_<기사>_<표정>.webp — ASSETS.md). 적지 않은 단계는 'talk' (웃으며 말하기).
 * wow = 놀람 (새 동료 · 가득 찬 게이지 · 레벨업), cheer = 응원 (출발 · 승리 · 잘했어)
 */
export type TutMood = 'talk' | 'wow' | 'cheer';
const MOOD: Partial<Record<TutStep, TutMood>> = {
  revealOk: 'wow', ult: 'wow', lv1: 'wow',
  bench: 'cheer', tabAdv: 'cheer', go: 'cheer', reward: 'cheer', closeGrow: 'cheer', nextStage: 'cheer', next: 'cheer', ok: 'cheer',
};
export const tutMood = (k: TutStep): TutMood => MOOD[k] ?? 'talk';

/** 끝냈거나 건너뛴 기기 (이 기기에만 적어 둔다) */
const KEY = 'sia:hsummon:tut';
export const tutDone = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function setTutDone(on: boolean): void { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* 적지 못해도 이번에는 끝난다 */ } }

/**
 * 저절로 시작할까: 이 기기에서 끝내지 않았고, 아직 1-1 을 깨지 않은 계정에만.
 * 테스트 모드 (?local=1) 에서는 &tut=1 을 붙였을 때만 — 화면 스모크 테스트 (e2e) 와 개발 중의 다른 확인이 가림막에 막히지 않게.
 */
export function tutWanted(o: { done: boolean; cleared: boolean; local: boolean; flag: boolean; running: boolean }): boolean {
  if (o.running) return false;
  if (o.local) return o.flag;
  return !o.done && !o.cleared;
}

/** 튜토리얼이 켜져 있는 동안 (ui/fight.ts 의 한 줄 안내가 같은 말을 겹쳐 하지 않게) */
export const TUT = { on: false };
