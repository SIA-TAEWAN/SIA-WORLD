/** 내용 데이터가 틀에 맞는지: 없는 적 · 없는 장면 · 겹친 id · 구역 밖 자리 · 틀린 do / if */
import { describe, expect, it } from 'vitest';
import { AFTER_ALL, CHAPTERS, ENDINGS, HIDDEN, NOTES, SIDES, SIDE_SCENES, ZONES, sceneOf } from '../src/data/index.ts';
import { ACC_IDS } from '../src/data/items.ts';
import { PEOPLE } from '../src/data/people.ts';
import { BOSSES, DEPTH, FACES, FOES, KNIGHTS, LOOKS, THEMES, type Scene, type Step, type Thing, type Zone } from '../src/data/types.ts';

const bad: string[] = [];
const knights = new Set<string>(KNIGHTS), flagsSet = new Set<string>(), flagsUsed = new Map<string, string>();
const sideIds = new Set(SIDES.map((s) => s.id)), noteIds = new Set(NOTES.map((n) => n.id)), zoneIds = new Set(ZONES.map((z) => z.id));
const ENDING_IDS = ['noon', 'one', 'ashen', 'six'];

function checkDo(d: string, at: string): void {
  const [k, a, b] = d.split(':');
  if (k === 'flag') { if (!a) bad.push(`${at}: 빈 flag`); flagsSet.add(a); }
  else if (k === 'unflag') { if (!a) bad.push(`${at}: 빈 unflag`); }
  else if (k === 'join' || k === 'weapon' || k === 'skill') { if (!knights.has(a)) bad.push(`${at}: ${d} 없는 기사`); }
  else if (k === 'give') { if (!(a === 'potion' || ((a === 'ore' || a === 'gold') && Number(b) > 0) || (a === 'acc' && ACC_IDS.includes(b)))) bad.push(`${at}: ${d} 틀린 give`); }
  else if (k === 'note') { if (!noteIds.has(a)) bad.push(`${at}: ${d} 없는 쪽지`); }
  else if (k === 'fix') { if (a !== 'none' && !(a ?? '').split(',').every((x) => knights.has(x))) bad.push(`${at}: ${d} 틀린 fix`); }
  else if (k === 'bell') { /* 종을 울릴 수 있다 */ }
  else if (k === 'side') { if (!sideIds.has(a) && SIDES.length) bad.push(`${at}: ${d} 없는 서브 이야기`); }
  else if (k === 'ending') { if (!ENDING_IDS.includes(a)) bad.push(`${at}: ${d} 없는 엔딩`); }
  else bad.push(`${at}: 모르는 do '${d}'`);
}
function checkIf(c: string, at: string): void {
  const neg = c.startsWith('!'), [k, a] = (neg ? c.slice(1) : c).split(':');
  if (k === 'f') { if (!a) bad.push(`${at}: 빈 조건`); flagsUsed.set(a, at); }
  else if (k === 'k' || k === 'a') { if (!knights.has(a)) bad.push(`${at}: ${c} 없는 기사`); }
  else if (k === 'ch') { if (!(Number(a) >= 1 && Number(a) <= 8)) bad.push(`${at}: ${c} 틀린 장`); }
  else if (k === 'z') { if (!zoneIds.has(a) && CHAPTERS.length === 8) bad.push(`${at}: ${c} 없는 구역`); }
  else if (k === 's') { const [id, n] = (a ?? '').split('='); if ((SIDES.length && !sideIds.has(id)) || !(Number(n) >= 0)) bad.push(`${at}: ${c} 틀린 서브 단계`); }
  else if (k === 'sd') { if (SIDES.length && !sideIds.has(a)) bad.push(`${at}: ${c} 없는 서브 이야기`); }
  else bad.push(`${at}: 모르는 조건 '${c}'`);
}
function checkSay(s: unknown, at: string): void {
  if (!Array.isArray(s) || s.length !== 3 || typeof s[0] !== 'string' || !FACES.includes(s[1]) || typeof s[2] !== 'string' || !s[2]) { bad.push(`${at}: 틀린 대사 ${JSON.stringify(s)}`); return; }
  const lines = (s[2] as string).split('\n'); if (lines.length > 2) bad.push(`${at}: 두 줄이 넘는 대사 "${s[2]}"`);
  for (const l of lines) if ([...l].length > 30) bad.push(`${at}: 너무 긴 줄 (${[...l].length}자) "${l}"`);
}
function checkSteps(steps: Step[], at: string): void {
  if (!Array.isArray(steps)) { bad.push(`${at}: steps 가 없다`); return; }
  steps.forEach((s, i) => {
    const here = `${at}[${i}]`;
    if (Array.isArray(s)) checkSay(s, here);
    else if ('do' in s) s.do.forEach((d) => checkDo(d, here));
    else if ('ask' in s) { if (s.opts.length < 2) bad.push(`${here}: 고를 것이 둘은 있어야 한다`); for (const o of s.opts) { (o.do ?? []).forEach((d) => checkDo(d, here)); if (o.then) checkSteps(o.then, here + '>' + o.text); } }
    else if ('if' in s) { s.if.forEach((c) => checkIf(c, here)); checkSteps(s.then, here + '.then'); if (s.else) checkSteps(s.else, here + '.else'); }
    else bad.push(`${here}: 모르는 단계`);
  });
}
function checkScene(sc: Scene | undefined, at: string): void { if (!sc) { bad.push(`${at}: 장면이 없다`); return; } if (!sc.skip) bad.push(`${at}: skip 한 줄이 없다`); checkSteps(sc.steps, at); }
const lookOk = (l: string): boolean => (LOOKS as readonly string[]).includes(l) || /^knight:(fire|water|wind|earth|lightning|dark):[mf]$/.test(l);
function checkWave(w: { at: number; foes: [string, number, number][] }, z: Zone, at: string): void {
  if (w.foes.length < 1 || w.foes.length > 8) bad.push(`${at}: 한 무리는 1 … 8마리 (${w.foes.length})`);
  for (const [f, x, zz] of w.foes) { if (!(FOES as readonly string[]).includes(f)) bad.push(`${at}: 없는 적 '${f}'`); if (!(x >= 1 && x <= z.w - 1 && Math.abs(zz) <= 4)) bad.push(`${at}: 구역 밖의 적 (${x}, ${zz})`); }
}
function checkThing(t: Thing, z: Zone, at: string): void {
  if (!(t.x >= 1 && t.x <= z.w - 1 && Math.abs(t.z) <= DEPTH)) bad.push(`${at}: 구역 밖 (${t.x}, ${t.z})`);
  if (t.look && !lookOk(t.look)) bad.push(`${at}: 없는 모습 '${t.look}'`);
  if (t.t !== 'save' && !t.look) bad.push(`${at}: 모습(look)이 없다`);
  (t.if ?? []).forEach((c) => checkIf(c, at)); (t.give ?? []).forEach((d) => checkDo(d, at)); (t.say ?? []).forEach((s) => checkSay(s, at));
  if (t.t === 'npc') {
    if (!t.name) bad.push(`${at}: 이름이 없다`);
    if (t.still) { if (!t.say?.length) bad.push(`${at}: 멈춘 사람은 say 가 있어야 한다`); }
    else if (!t.talk?.length) bad.push(`${at}: talk 가 없다`);
    else { if (t.talk[t.talk.length - 1].if?.length) bad.push(`${at}: talk 의 마지막 줄은 조건이 없어야 한다`); for (const k of t.talk) { (k.if ?? []).forEach((c) => checkIf(c, at)); if (!sceneOf(k.scene, z.id)) bad.push(`${at}: 없는 장면 '${k.scene}'`); } }
  }
  if (t.t === 'search' || t.t === 'gate') { if (!t.name) bad.push(`${at}: 버튼 이름이 없다`); if (!t.say?.length) bad.push(`${at}: 한마디(say)가 없다`); }
  if (t.t === 'gate' && !t.need) bad.push(`${at}: need 가 없다`);
  if (t.owner) { if (!z.things?.some((o) => o.id === t.owner!.npc && o.t === 'npc')) bad.push(`${at}: 주인 '${t.owner.npc}' 가 이 구역에 없다`); t.owner.say.forEach((s) => checkSay(s, at)); }
  if (t.t === 'fight') { if (!t.wave?.foes.length) bad.push(`${at}: wave 가 없다`); else checkWave(t.wave, z, at); if (t.after && !sceneOf(t.after, z.id)) bad.push(`${at}: 없는 장면 '${t.after}'`); }
}

describe('내용 데이터', () => {
  it('틀에 맞는다', () => {
    const seen = new Set<string>();
    function checkZone(z: Zone, n: number): void {
      const at = `구역 ${z.id}`;
      if (seen.has(z.id)) bad.push(`${at}: 겹친 구역 id`); seen.add(z.id);
      if (n && !z.id.startsWith(`${n}-`)) bad.push(`${at}: ${n}장의 구역 id 가 아니다`);
      if (!(THEMES as readonly string[]).includes(z.theme)) bad.push(`${at}: 없는 배경 '${z.theme}'`);
      if (!(z.w >= 20 && z.w <= 100) || !(z.lv >= 1 && z.lv <= 40)) bad.push(`${at}: 틀린 w / lv`);
      if (z.kind === 'boss') { if (!z.boss || !(BOSSES as readonly string[]).includes(z.boss)) bad.push(`${at}: 보스가 없다`); }
      else if (z.kind !== 'town' && !z.waves?.length) bad.push(`${at}: 무리가 없다`);
      if (z.kind === 'town' && z.waves?.length) bad.push(`${at}: 마을에는 무리를 두지 않는다`);
      let last = 0; for (const [i, w] of (z.waves ?? []).entries()) { if (!(w.at > last && w.at < z.w - 4)) bad.push(`${at} 무리 ${i}: at 은 앞 무리보다 크고 w − 4 보다 작아야 한다`); last = w.at; checkWave(w, z, `${at} 무리 ${i}`); }
      for (const k of ['intro', 'outro'] as const) if (z[k] && !sceneOf(z[k]!, z.id)) bad.push(`${at}: 없는 장면 '${z[k]}'`);
      const ids = new Set<string>(); for (const t of z.things ?? []) { if (ids.has(t.id)) bad.push(`${at}: 겹친 것 '${t.id}'`); ids.add(t.id); checkThing(t, z, `${at} ${t.id}`); }
      for (const b of z.barks ?? []) { (b.if ?? []).forEach((c) => checkIf(c, at)); b.lines.forEach((s) => checkSay(s, at + ' bark')); if (!(b.at > 0 && b.at < z.w)) bad.push(`${at}: bark 자리`); }
    }
    for (const c of CHAPTERS) {
      for (const [id, sc] of Object.entries(c.scenes)) checkScene(sc, `${c.n}장 장면 ${id}`);
      for (const z of c.zones) checkZone(z, c.n);
    }
    if (HIDDEN) checkZone(HIDDEN, 0);
    for (const [id, sc] of Object.entries(SIDE_SCENES)) checkScene(sc, `서브 장면 ${id}`);
    for (const s of SIDES) {
      const at = `서브 ${s.id}`; s.open.forEach((c) => checkIf(c, at)); s.reward.forEach((d) => checkDo(d, at)); s.epilogue.forEach((x) => checkSay(x, at));
      if (s.kind === 'knight' && (!s.knight || !s.reward.includes(`skill:${s.knight}`))) bad.push(`${at}: 기사 이야기는 skill:<기사> 를 준다`);
      if (s.steps.length < 3) bad.push(`${at}: 단계가 셋은 있어야 한다 (대화 · 탐색 · 싸움)`);
      if (!s.steps.some((p) => p.thing.t === 'fight')) bad.push(`${at}: 싸움이 하나는 있어야 한다`);
      s.steps.forEach((p, i) => {
        const z = ZONES.find((q) => q.id === p.zone); if (!p.goal) bad.push(`${at} 단계 ${i}: goal 이 없다`);
        if (!z) { if (CHAPTERS.length === 8) bad.push(`${at} 단계 ${i}: 없는 구역 '${p.zone}'`); return; }
        if (z.things?.some((t) => t.id === p.thing.id)) bad.push(`${at} 단계 ${i}: 구역의 것과 겹친 id '${p.thing.id}'`); checkThing(p.thing, z, `${at} 단계 ${i}`);
      });
    }
    for (const e of ENDINGS) checkScene(e.scene, `엔딩 ${e.id}`);
    if (AFTER_ALL) checkScene(AFTER_ALL, '모두 끝낸 뒤 장면');
    const nid = new Set<string>(); for (const n of NOTES) { if (nid.has(n.id)) bad.push(`겹친 쪽지 ${n.id}`); nid.add(n.id); }
    // 쓰는 분기 값은 어디선가 켜져야 한다 (다른 파일이 켜는 값은 다 모인 뒤에 본다)
    if (CHAPTERS.length === 8 && SIDES.length) for (const [f, at] of flagsUsed) if (!flagsSet.has(f)) bad.push(`${at}: 켜지는 곳이 없는 분기 값 '${f}'`);
    expect(bad).toEqual([]);
  });
  it('인물 도감: id 가 겹치지 않고, 만나는 조건이 있는 구역 · 기사 · 보스 · 서브 이야기 단계를 가리킨다', () => {
    if (CHAPTERS.length < 8 || !SIDES.length) return; const bad: string[] = [], ids = new Set<string>();
    for (const p of PEOPLE) {
      if (ids.has(p.id)) bad.push(`겹친 인물 ${p.id}`); ids.add(p.id); if (!p.name || !p.text || !p.pic || !p.at.length) bad.push(`${p.id}: 빈 칸`); if (p.text.length > 48) bad.push(`${p.id}: 소개가 길다 (${p.text.length}자)`);
      for (const c of p.at) { const [k, a, n] = c.split(':'); const side = SIDES.find((q) => q.id === a);
        const good = k === 'k' ? (KNIGHTS as readonly string[]).includes(a) : k === 'foe' ? (BOSSES as readonly string[]).includes(a) || (FOES as readonly string[]).includes(a) : k === 'side' ? !!side && Number(n) >= 0 && Number(n) < side.steps.length : ZONES.some((z) => z.id === c);
        if (!good) bad.push(`${p.id}: 없는 조건 '${c}'`); }
    }
    expect(bad).toEqual([]);
  });
  it('다 모이면: 8장 56구역 · 서브 12 · 엔딩 4', () => {
    if (CHAPTERS.length < 8) return;
    expect(CHAPTERS.map((c) => c.zones.length)).toEqual([5, 7, 8, 8, 6, 8, 8, 6]);
    if (SIDES.length) { expect(SIDES.filter((s) => s.kind === 'knight').length).toBe(6); expect(SIDES.filter((s) => s.kind === 'era').length).toBe(6); expect(HIDDEN?.boss).toBe('echo'); }
    if (ENDINGS.length) expect(ENDINGS.map((e) => e.id).sort()).toEqual(['ashen', 'noon', 'one', 'six']);
  });
});
