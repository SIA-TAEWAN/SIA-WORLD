/** 이야기 진행: 처음부터 끝까지 화면 없이 걸어 본다 */
import { describe, expect, it } from 'vitest';
import { CHAPTERS, ENDINGS, SIDES, ZONES, zoneOf } from '../src/data/index.ts';
import type { Opt, Step } from '../src/data/types.ts';
import { RUSH_REST, apply, chapterDone, clearZone, clock, endingAtBell, fixSave, metPerson, rushNote, rushOpen, rushRest, rushZones, members, newSave, nextZone, ok, runScene, sceneKey, sideCount, sideStep, sidesNow, talkOf, thingsOf, upgrade, wear, type Save } from '../src/game/state.ts';

const hasDo = (steps: Step[] | undefined, word: string): boolean => (steps ?? []).some((st) => (Array.isArray(st) ? false : 'do' in st ? st.do.some((d) => d.startsWith(word)) : 'ask' in st ? st.opts.some((o) => o.do?.some((d) => d.startsWith(word)) || hasDo(o.then, word)) : hasDo(st.then, word) || hasDo(st.else, word)));
/** 엔딩으로 가는 고르기는 피한다 (5-6 의 제안은 거절) */
const refuse = (_a: string, opts: Opt[]): number => { const i = opts.findIndex((o) => !o.do?.some((d) => d.startsWith('ending:')) && !hasDo(o.then, 'ending:')); return i < 0 ? 0 : i; };
/** 한 구역에서 할 수 있는 것을 다 한다 */
function visit(s: Save, id: string, sides: boolean): string | undefined {
  const z = zoneOf(id)!; s.zone = id; if (!s.seen.includes(id)) s.seen.push(id); let ending: string | undefined;
  const scene = (sc: string | undefined | null): void => { if (!sc) return; const o = runScene(s, sc, id, refuse); ending ??= o.ending; };
  if (z.intro && !s.scenes.includes(sceneKey(z.intro, id))) scene(z.intro);
  for (let round = 0; round < 12; round++) {
    let did = false;
    for (const active of s.party) for (const p of thingsOf(s, z, active)) {
      const t = p.thing; if (p.side && !sides) continue; if (p.used && t.t !== 'npc') continue;
      if (t.t === 'npc') { const sc = t.still ? null : talkOf(s, t, active); if (p.side || !s.used.includes(p.key)) { scene(sc); if (!p.side) s.used.push(p.key); did = true; } }
      else if (t.t === 'search') { apply(s, t.give); s.used.push(p.key); did = true; }
      else if (t.t === 'gate') { if (t.need && !s.knights.includes(t.need)) continue; if (t.need && active !== t.need) continue; apply(s, t.give); s.used.push(p.key); did = true; }
      else if (t.t === 'fight') { scene(t.after); if (!p.side) s.used.push(p.key); did = true; }
      else continue;
      if (p.side) sideStep(s, p.side);
    }
    if (!did) break;
  }
  if (z.kind !== 'town' || z.outro) { const { first } = clearZone(s, z, 0); if (first) scene(z.outro); } else clearZone(s, z, 0);
  return ending;
}
function walk(sides: boolean): Save {
  const s = newSave(1); let id: string | null = '1-1';
  while (id) { const e = visit(s, id, sides); expect(e, `엔딩이 ${id} 에서 나오면 안 된다`).toBeUndefined(); id = nextZone(id); }
  return s;
}

describe('이야기를 끝까지 걷는다', () => {
  const s = walk(false);
  it('구역 56개를 다 깨고 8장이 끝난다', () => { expect(ZONES.filter((z) => z.id !== 'x-1').length).toBe(56); expect(chapterDone(s, 8)).toBe(true); });
  it('여섯 기사가 약속한 곳에서 합류한다', () => { expect(s.knights).toEqual(['kai', 'rina', 'silphy', 'gron', 'belion', 'serael']); });
  it('두 번째 무기를 모두 얻는다 (보스방 밖 탐색은 다 한다고 치고)', () => { for (const k of s.knights) expect(s.tier[k], k).toBe(1); });
  it('마지막에는 편성이 자유롭고 종을 울릴 수 있다', () => { expect(s.fix).toBeNull(); expect(s.bell).toBe(true); expect(s.lv).toBe(40); });
  it('서브 이야기를 안 하면 잿빛 기사를 남기는 엔딩', () => { expect(endingAtBell(s)).toBe('ashen'); });
  it('5장에서 제안을 받아들이면 그 자리에서 끝난다', () => {
    const q = newSave(1); let id: string | null = '1-1', end: string | undefined;
    while (id && !end) { const z = zoneOf(id)!; q.zone = id; if (z.intro) runScene(q, z.intro, id); clearZone(q, z, 0); if (z.outro) end = runScene(q, z.outro, id, () => 0).ending; if (id === '5-6') break; id = nextZone(id); }
    expect(end).toBe('noon');
  });
  it('여섯이 모이기 전에 종을 울리면 혼자의 종', () => { const q = newSave(1, ['ashen']); expect(q.bell).toBe(true); expect(endingAtBell(q)).toBe('one'); });
});

describe('서브 이야기', () => {
  it('끝까지 걸은 뒤 돌아다니면 12개를 모두 끝낼 수 있고, 진엔딩이 된다', () => {
    const s = walk(true);
    for (let round = 0; round < 8 && s.sideDone.length < SIDES.length; round++) for (const z of ZONES) if (z.id !== 'x-1') visit(s, z.id, true);
    const left = SIDES.filter((q) => !s.sideDone.includes(q.id)).map((q) => `${q.id}@${s.sides[q.id] ?? 0}(${ok(s, q.open) ? '열림' : '닫힘'})`);
    expect(left, '끝나지 않은 서브 이야기').toEqual([]); expect(sideCount(s)).toEqual({ knight: 6, era: 6 }); expect(endingAtBell(s)).toBe('six');
    expect(s.hidden.length).toBe(6); for (const f of ['era_pilot', 'era_well', 'era_bread', 'era_song', 'era_bridge', 'era_prison']) expect(s.flags, f).toContain(f);
    expect(sidesNow(s)).toEqual([]);
  });
});

describe('저장 값', () => {
  it('깨진 값은 버리고, 범위를 벗어난 값은 맞춘다', () => {
    expect(fixSave(null)).toBeNull(); expect(fixSave({ v: 1, zone: '없는 곳' })).toBeNull();
    const s = fixSave({ v: 1, zone: '1-1', lv: 999, potions: 99, gold: -5, knights: ['rina', 'x'], party: ['x'], tier: { kai: 7, rina: 1 }, plus: { kai: 99 }, accs: ['slide', '없음'], worn: { kai: ['slide', 'guard'] }, endings: ['six', '가짜'] })!;
    expect(s.lv).toBe(40); expect(s.potions).toBe(5); expect(s.gold).toBe(0); expect(s.knights).toEqual(['kai', 'rina']); expect(s.party.length).toBeGreaterThan(0); expect(s.tier).toEqual({ rina: 1 }); expect(s.plus.kai).toBe(5); expect(s.accs).toEqual(['slide']); expect(s.worn.kai).toEqual(['slide']); expect(s.endings).toEqual(['six']);
  });
  it('인물 도감: 가 본 구역 · 합류한 기사 · 싸워 본 적 · 지난 서브 이야기 단계로 만난 사람을 가린다', () => {
    const s = newSave(); expect(metPerson(s, ['k:kai'])).toBe(true); expect(metPerson(s, ['k:rina'])).toBe(false); expect(metPerson(s, ['1-1'])).toBe(false); s.seen.push('1-1'); expect(metPerson(s, ['2-2', '1-1'])).toBe(true);
    expect(metPerson(s, ['foe:ashen'])).toBe(false); s.foes.push('ashen'); expect(metPerson(s, ['foe:ashen'])).toBe(true);
    expect(metPerson(s, ['side:k_kai:1'])).toBe(false); s.sides.k_kai = 1; expect(metPerson(s, ['side:k_kai:0'])).toBe(true); expect(metPerson(s, ['side:k_kai:1'])).toBe(false); s.sides.k_kai = 2; expect(metPerson(s, ['side:k_kai:1'])).toBe(true);
    s.sides = {}; s.sideDone.push('k_kai'); expect(metPerson(s, ['side:k_kai:1'])).toBe(true);
  });
  it('다시 읽어도 같은 값이다', () => { const s = walk(false); expect(fixSave(JSON.parse(JSON.stringify(s)))).toEqual(s); });
  it('강화는 재료와 골드가 있어야 하고 5까지', () => { const s = newSave(); expect(upgrade(s, 'kai')).toBe(false); s.ore = 99; s.gold = 99999; for (let i = 0; i < 5; i++) expect(upgrade(s, 'kai')).toBe(true); expect(upgrade(s, 'kai')).toBe(false); expect(members(s)[0].atk).toBeGreaterThan(members(newSave())[0].atk); });
  it('장신구는 하나뿐이라 다른 기사가 끼면 넘어간다', () => { const s = newSave(); s.knights.push('rina'); s.accs = ['slide']; wear(s, 'kai', 'slide'); wear(s, 'rina', 'slide'); expect(s.worn.kai).toEqual([]); expect(s.worn.rina).toEqual(['slide']); });
  it('엔딩 네 개와 장 여덟 개가 있다', () => { expect(ENDINGS.map((e) => e.id).sort()).toEqual(['ashen', 'noon', 'one', 'six']); expect(CHAPTERS.length).toBe(8); });
});

describe('보스 연속 도전', () => {
  it('이긴 보스만, 이야기 순서로. 둘은 이겨야 열린다', () => {
    const s = newSave(); expect(rushZones(s)).toEqual([]); expect(rushOpen(s)).toBe(false);
    s.cleared.push('2-7'); expect(rushOpen(s)).toBe(false);
    s.cleared.push('1-5', '1-1'); expect(rushZones(s).map((z) => z.id)).toEqual(['1-5', '2-7']); expect(rushOpen(s)).toBe(true);
    const all = walk(false); expect(rushZones(all).map((z) => z.boss)).toEqual(['golem', 'hydra', 'griffon', 'giant', 'ashen', 'judge', 'serael', 'mu']);
  });
  it('기록: 더 여러 번째까지 갔거나 같은 곳까지 더 빨리 갔을 때만 바뀐다', () => {
    const s = newSave(); expect(s.rush).toBeNull(); expect(rushNote(s, 0, 10)).toBe(false);
    expect(rushNote(s, 2, 80.4)).toBe(true); expect(s.rush).toEqual({ n: 2, secs: 80 });
    expect(rushNote(s, 1, 10)).toBe(false); expect(rushNote(s, 2, 90)).toBe(false); expect(rushNote(s, 2, 80)).toBe(false);
    expect(rushNote(s, 2, 70)).toBe(true); expect(rushNote(s, 3, 500)).toBe(true); expect(s.rush).toEqual({ n: 3, secs: 500 });
  });
  it('보스를 이기면 잃은 체력의 절반을 되찾는다 (쓰러진 기사도 절반으로 일어난다)', () => {
    expect(rushRest(100, 100)).toBe(1); expect(rushRest(50, 100)).toBeCloseTo(0.5 + 0.5 * RUSH_REST); expect(rushRest(0, 100)).toBeCloseTo(RUSH_REST); expect(rushRest(-5, 0)).toBeCloseTo(RUSH_REST);
  });
  it('기록은 저장 값에 들어가고, 깨진 값은 버린다', () => {
    const s = newSave(); rushNote(s, 4, 321); expect(fixSave(JSON.parse(JSON.stringify(s)))!.rush).toEqual({ n: 4, secs: 321 });
    expect(fixSave({ v: 1, zone: '1-1' })!.rush).toBeNull(); expect(fixSave({ v: 1, zone: '1-1', rush: { n: 'x', secs: 3 } })!.rush).toBeNull(); expect(fixSave({ v: 1, zone: '1-1', rush: { n: 999, secs: -4 } })!.rush).toEqual({ n: 20, secs: 1 });
    expect(JSON.stringify(s).length).toBeLessThan(60000); // 서버의 저장 크기 한도 안 (새 표 없이 저장 값에 넣는다)
  });
  it('시간 적기', () => { expect(clock(9.4)).toBe('9초'); expect(clock(192)).toBe('3분 12초'); expect(clock(60)).toBe('1분 0초'); });
});
