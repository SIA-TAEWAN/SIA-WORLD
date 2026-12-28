import { describe, expect, it } from 'vitest';
import { TUT_INFO, TUT_LAST, TUT_LINE, tutDone, tutMood, tutNext, tutWanted, setTutDone, type TutStep, type TutWorld } from '../src/tut';

/** 막 첫 기사를 고른 새 계정이 모험 화면에 서 있다 */
const base = (): TutWorld => ({
  replay: false, free10: false, canFill: false, tab: 'adv', teamTab: 'team', slotPicked: false,
  pop: 'none', prepFirst: false, starting: false, battle: false, turn: null, used: { hit: false, skill: false, ult: false },
  won: false, rewardSeen: false, growBtn: false, nextBtn: false, leveled: false, canLevel: false,
});
const at = (o: Partial<TutWorld>): TutStep | null | 'abort' => tutNext({ ...base(), ...o });

describe('튜토리얼이 짚는 곳 (src/tut.ts)', () => {
  it('처음부터 끝까지: 뽑기 → 편성 → 1-1 → 전투 → 보상 → 레벨 → 다음 스테이지', () => {
    const seen: (TutStep | null | 'abort')[] = [];
    const w = base();
    const go = (o: Partial<TutWorld>): void => { Object.assign(w, o); seen.push(tutNext(w)); };
    go({});                                   // 뽑기 탭으로
    go({ tab: 'gacha' });                     // 무료 10번
    go({ free10: true, pop: 'reveal' });      // 결과 확인
    go({ pop: 'none', canFill: true });       // 기사단 탭으로
    go({ tab: 'team' });                      // 빈 자리
    go({ slotPicked: true });                 // 넣을 동료
    go({ slotPicked: false, canFill: false }); // 모험 탭으로
    go({ tab: 'adv' });                       // 1-1
    go({ pop: 'prep', prepFirst: true });     // 전투 시작
    go({ pop: 'story', starting: true });     // 이야기: 비켜 있는다
    go({ pop: 'none', starting: true, battle: true }); // 적의 차례
    go({ turn: { skill: true, ult: false, targeting: false } }); // 적 누르기
    go({ used: { hit: true, skill: false, ult: false } });       // 스킬
    go({ turn: { skill: true, ult: false, targeting: true } });  // 스킬의 대상
    go({ used: { hit: true, skill: true, ult: false }, turn: { skill: false, ult: true, targeting: false } }); // 필살기
    go({ used: { hit: true, skill: true, ult: true }, turn: { skill: false, ult: false, targeting: false } }); // 이제 혼자
    go({ turn: null, pop: 'win', won: true, growBtn: true, nextBtn: true }); // 보상 설명
    go({ rewardSeen: true });                 // 레벨 올리러 가기
    go({ battle: false, starting: false, tab: 'team', pop: 'grow', canLevel: true, growBtn: false, nextBtn: false }); // 레벨업
    go({ leveled: true });                    // 창 닫기
    go({ pop: 'none' });                      // 모험 탭으로
    go({ tab: 'adv' });                       // 다음 스테이지
    expect(seen).toEqual(['tabGacha', 'free10', 'revealOk', 'tabTeam', 'slot', 'bench', 'tabAdv', 'stage', 'go', null, null,
      'hit', 'skill', 'target', 'ult', null, 'reward', 'growGo', 'lv1', 'closeGrow', 'tabAdv', 'nextStage']);
  });
  it('중간에 다시 들어와도 상태에 맞는 곳에서 잇는다', () => {
    expect(at({ free10: true, canFill: true, tab: 'more' })).toBe('tabTeam');
    expect(at({ free10: true, canFill: true, tab: 'team', teamTab: 'chars' })).toBe('segTeam');
    expect(at({ free10: true, tab: 'shop' })).toBe('tabAdv');
    expect(at({ free10: true })).toBe('stage');
  });
  it('다른 창 · 이야기 · 시작하는 중 · 적의 차례에는 가리지 않는다', () => {
    expect(at({ pop: 'other' })).toBeNull();
    expect(at({ pop: 'story' })).toBeNull();
    expect(at({ free10: true, starting: true })).toBeNull();
    expect(at({ free10: true, pop: 'prep', prepFirst: false })).toBeNull();
    expect(at({ battle: true, starting: true })).toBeNull();
    expect(at({ battle: true, pop: 'char', turn: { skill: true, ult: true, targeting: false } })).toBeNull();
    expect(at({ won: true, pop: 'other' })).toBeNull();
  });
  it('전투: 쓸 수 있을 때만 짚고, 해 본 것은 다시 짚지 않는다', () => {
    const t = { skill: false, ult: false, targeting: false };
    expect(at({ battle: true, turn: t })).toBe('hit');
    expect(at({ battle: true, turn: t, used: { hit: true, skill: false, ult: false } })).toBeNull();
    // 필살기가 찼으면 그것부터 (기본 공격을 아직 안 해 봤어도)
    expect(at({ battle: true, turn: { ...t, ult: true } })).toBe('ult');
    expect(at({ battle: true, turn: { skill: true, ult: true, targeting: false }, used: { hit: true, skill: true, ult: true } })).toBeNull();
  });
  it('지면 붙잡지 않고 물러난다', () => {
    expect(at({ battle: true, pop: 'lose' })).toBe('abort');
    expect(at({ won: true, pop: 'lose' })).toBe('abort');
  });
  it('레벨을 올릴 수 없으면 그 단계를 지나간다', () => {
    const won = { free10: true, won: true, rewardSeen: true };
    // 결과 창에 '올리러 가기' 가 없으면 바로 다음 스테이지 단추
    expect(at({ ...won, battle: true, pop: 'win', nextBtn: true })).toBe('next');
    expect(at({ ...won, battle: true, pop: 'win' })).toBe('ok');
    // 성장 창까지 왔는데 재료가 모자라면 닫게 한다 (눌러도 안 되는 단추를 짚지 않는다)
    expect(at({ ...won, pop: 'grow', canLevel: false })).toBe('closeGrow');
    expect(at({ ...won, pop: 'char' })).toBe('closeGrow');
  });
  it('다시 보기 (이미 1-1 을 깬 계정): 뽑기 · 편성을 지나 1-1 부터, 끝은 확인', () => {
    const r = { replay: true, free10: false, canFill: true };
    expect(at({ ...r, tab: 'more' })).toBe('tabAdv');
    expect(at(r)).toBe('stage');
    expect(at({ ...r, battle: true, won: true, pop: 'win', growBtn: true, nextBtn: true })).toBe('reward');
    expect(at({ ...r, battle: true, won: true, pop: 'win', rewardSeen: true, growBtn: true, nextBtn: true })).toBe('ok');
  });
  it('단계마다 말이 한 줄씩 있고 너무 길지 않다', () => {
    for (const [k, line] of Object.entries(TUT_LINE)) { expect(line.length, k).toBeGreaterThan(4); expect(line.length, k).toBeLessThanOrEqual(48); }
    for (const k of [...TUT_INFO, ...TUT_LAST]) expect(TUT_LINE[k]).toBeTruthy();
  });
});

describe('튜토리얼이 저절로 뜨는 때 (tutWanted)', () => {
  const o = { done: false, cleared: false, local: false, flag: false, running: false };
  it('처음 온 계정에만: 이 기기에서 끝냈거나 1-1 을 깼으면 뜨지 않는다', () => {
    expect(tutWanted(o)).toBe(true);
    expect(tutWanted({ ...o, done: true })).toBe(false);
    expect(tutWanted({ ...o, cleared: true })).toBe(false);
    expect(tutWanted({ ...o, running: true })).toBe(false);
  });
  it('테스트 모드 (?local=1 — 화면 스모크 테스트가 쓰는 주소) 에서는 &tut=1 일 때만 뜬다', () => {
    expect(tutWanted({ ...o, local: true })).toBe(false);
    expect(tutWanted({ ...o, local: true, flag: true })).toBe(true);
    // 실제 유저에게는 주소의 표시가 아무 영향도 없다
    expect(tutWanted({ ...o, flag: true, done: true })).toBe(false);
  });
  it('끝낸 표시는 저장소가 없어도 (node) 오류 없이 지나간다', () => {
    expect(() => setTutDone(true)).not.toThrow();
    expect(typeof tutDone()).toBe('boolean');
  });
});

describe('안내 인물의 표정 (tutMood) 과 그 그림', () => {
  const steps = Object.keys(TUT_LINE) as TutStep[];
  it('단계마다 표정이 하나: 여느 줄은 말하기, 놀랄 때 · 응원할 때만 다르다', () => {
    for (const k of steps) expect(['talk', 'wow', 'cheer']).toContain(tutMood(k));
    expect(tutMood('tabGacha')).toBe('talk');
    expect(tutMood('revealOk')).toBe('wow');
    expect(tutMood('ult')).toBe('wow');
    expect(tutMood('reward')).toBe('cheer');
    expect(tutMood('next')).toBe('cheer');
  });
  it('처음 고르는 기사 넷에게 표정 그림 세 장씩 · 손 그림 · 소리 둘이 있다 (없어도 게임은 돌지만, 지워지면 알 수 있게)', async () => {
    const { existsSync } = await import('node:fs');
    const { STARTERS } = await import('../../../supabase/functions/_shared/hsummon/data.ts');
    const at = (p: string): string => new URL('../public/' + p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    for (const c of STARTERS) for (const m of ['talk', 'wow', 'cheer']) expect(existsSync(decodeURIComponent(at(`art/ui/guide_${c.slice(2)}_${m}.webp`))), `${c} ${m}`).toBe(true);
    for (const p of ['art/ui/hand.webp', 'sfx/tut_step.mp3', 'sfx/tut_done.mp3']) expect(existsSync(decodeURIComponent(at(p))), p).toBe(true);
  });
});
