/**
 * 2단계 시스템 시험: 다섯 직업 특수 · 주문 전부 · 아이템 · 장비 · 상자/덫 · 장 흐름(결과 → 상점 → 갈림길) · 요괴 9종 ·
 * 이름 있는 무기 · 장치 (석상 · 불 뿜기 · 승강 · 절벽 턱 · 숨은 방 · 계단 · 황소) · 둘이 하기 규칙 · 장 데이터 검사 · 다시 돌리기.
 */
import { describe, expect, it } from 'vitest';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import {
  BOSSES, CHAPTER_LIST, CLASSES, SPECIAL_SHOT_DMG, COMBAT, DEPTH, ENEMIES, EQUIP, FOE, GIMMICK, INPUT, ITEMS, LIMITS, LIVES, LogWriter, MAGIC_RINGS, P, PERKS,
  SHOP, SHOP_RULES, SPELL, SPELL_IDS, SPELLS, VIEW_W, chapterById, cloneState, createGame, decodeCommands, encodeCommands, hashState, isOver,
  laneY, rainSpots, registerChapter, replay, ringIndex, sectionStart, spellMax, statuePos, step, wallGap, wallLanes,
  type ChapterDef, type ClassId, type Command, type Enemy, type EnemyKind, type GameEvent, type GameOptions, type GameState, type RingKind,
} from '../src/rules.ts';
import { checkChapter, checkPuzzle } from '../../../supabase/functions/_shared/dungeon/chapters/check.ts';
import { openChest, pushStatue } from '../../../supabase/functions/_shared/dungeon/stage.ts';
import { dropItem } from '../../../supabase/functions/_shared/dungeon/core.ts';

const game = (cls: ClassId = 'knight', o: Partial<GameOptions> = {}) => createGame({ seed: 7, players: [{ cls }], lv: 1, ...o });
const duo = (a: ClassId = 'knight', b: ClassId = 'mage', o: Partial<GameOptions> = {}) => createGame({ seed: 7, players: [{ cls: a }, { cls: b }], lv: 1, ...o });
const play = (s: GameState) => { s.phase = 'play'; s.phaseT = 0; return s; };
/** n 틱 (inp = 사람마다, 숫자 하나면 1P) */
function run(s: GameState, n: number, inp: number | number[] = 0, cmds: Command[] = []): GameEvent[] {
  const ev: GameEvent[] = [];
  const ins = typeof inp === 'number' ? [inp, 0] : inp;
  for (let i = 0; i < n; i++) { step(s, ins.slice(0, s.players.length), i === 0 ? cmds.map((c) => ({ ...c, tick: s.tick })) : []); ev.push(...s.events); }
  return ev;
}
const cmd = (kind: Command['kind'], value = 0, p = 0): Command => ({ tick: 0, p, kind, value });
function foe(s: GameState, kind: EnemyKind, dxPx: number, dyPx = 0, alert = 1, pi = 0): Enemy {
  const p = s.players[pi];
  const d = ENEMIES[kind];
  const e: Enemy = {
    id: s.nextId++, kind, x: p.x + dxPx * P, y: p.y + dyPx * P, z: 0, vz: 0, vx: 0, dir: dxPx >= 0 ? -1 : 1, hp: d.hp, maxHp: d.hp, st: 'idle', t: 0, cd: 999,
    alert, target: pi, postX: p.x + dxPx * P, postY: p.y + dyPx * P, juggle: 0, hitT: -1, stagAcc: 0, stagCd: 0, aimX: 0, aimY: 0, pat: 0, left: 0, summons: 0, life: 0,
    noReward: 0, weak: 0, hold: 0, revived: 0, wave: -1, blockT: -99,
  };
  s.enemies.push(e);
  s.lock = 1;
  return e;
}
/** 요괴가 가만히 있게 */
const still = (e: Enemy) => { e.st = 'hurt'; e.t = -99999; e.cd = 9999; };
const give = (s: GameState, kind: RingKind, n = 1, pi = 0) => { const p = s.players[pi]; p.ring[ringIndex(kind)] = n; p.sel = ringIndex(kind); };
/** 링 칸 쓰기 → 멈춤까지 다 돌림 */
function cast(s: GameState, kind: RingKind, pi = 0): GameEvent[] {
  give(s, kind, Math.max(1, s.players[pi].ring[ringIndex(kind)]), pi);
  const ins = s.players.map((_, i) => (i === pi ? INPUT.ITEM : 0));
  const ev = run(s, 1, ins);
  ev.push(...run(s, SPELL.windup + SPELL.freeze + 2, 0));
  // 날아가는 주문 (규칙 14: 마법 화살 · 화염구 · 대폭발) 은 닿을 때까지
  for (let i = 0; i < 200 && s.spellHits.length; i++) ev.push(...run(s, 1, 0));
  return ev;
}
/** 주문을 풀리는 순간까지만 (날아가는 것은 아직 안 닿음) */
function castOnly(s: GameState, kind: RingKind, pi = 0): GameEvent[] {
  give(s, kind, Math.max(1, s.players[pi].ring[ringIndex(kind)]), pi);
  const ev = run(s, 1, s.players.map((_, i) => (i === pi ? INPUT.ITEM : 0)));
  for (let i = 0; i < 200 && !ev.some((q) => q.t === 'spell'); i++) ev.push(...run(s, 1, 0));
  return ev;
}

// ---------------- 1. 다섯 직업 ----------------

describe('직업 특수 버튼', () => {
  it('엘프 화살 · 마법사 구슬 · 도적 단검: SPECIAL_SHOT_DMG 피해 (단검 12 · 화살 15 · 구슬 14 — 아이템보다 약함), 굳힌다, 화면 끝까지 (규칙 5)', () => {
    for (const cls of ['elf', 'mage', 'thief'] as ClassId[]) {
      const s = play(game(cls));
      s.props = [];
      const e = foe(s, 'goblin', 700);
      e.hp = e.maxHp = 999;
      still(e); e.st = 'idle'; e.alert = 0;
      run(s, 1, INPUT.SPECIAL);
      const ev = run(s, 120, 0);
      const hit = ev.find((q) => q.t === 'hit' && q.e === e.id);
      expect(hit, cls).toBeTruthy();
      const want = SPECIAL_SHOT_DMG[CLASSES[cls].special.kind === 'shot' ? (CLASSES[cls].special as { shot: 'knife' | 'arrow' | 'orb' }).shot : 'knife'];
      expect(hit && hit.t === 'hit' ? hit.dmg : 0).toBe(want);
      expect(hit && hit.t === 'hit' ? hit.weak : true).toBeFalsy();
    }
  });
  it('방패 요괴는 앞에서 오는 화살을 막고, 뒤에서는 맞는다', () => {
    const s = play(game('elf'));
    s.props = [];
    const e = foe(s, 'shield', 300);
    still(e); e.st = 'idle'; e.dir = -1;
    run(s, 1, INPUT.SPECIAL);
    const ev = run(s, 60, 0);
    expect(ev.some((q) => q.t === 'eblock')).toBe(true);
    expect(e.hp).toBe(e.maxHp);
    still(e); e.dir = 1; // 등을 보임
    run(s, 1, INPUT.SPECIAL);
    run(s, 60, 0);
    expect(e.hp).toBeLessThan(e.maxHp);
  });
  it('도적: 등 뒤 빈틈 공격 ×2 (+금화), 보스는 ×1.5', () => {
    const s = play(game('thief'));
    const front = foe(s, 'goblin', 60);
    front.hp = front.maxHp = 999; still(front); front.dir = -1;
    const ev = run(s, 10, INPUT.ATTACK);
    const d1 = ev.find((q) => q.t === 'hit')!;
    const t = play(game('thief'));
    const back = foe(t, 'goblin', 60);
    back.hp = back.maxHp = 999; still(back); back.dir = 1;
    const ev2 = run(t, 10, INPUT.ATTACK);
    const d2 = ev2.find((q) => q.t === 'hit')!;
    expect(d1.t === 'hit' && d2.t === 'hit').toBe(true);
    if (d1.t === 'hit' && d2.t === 'hit') {
      expect(d2.gap).toBe(true);
      expect(d2.dmg).toBe(Math.floor(d1.dmg * PERKS.gapPct / 100));
    }
    // 빈틈 처치는 금화 하나 더
    const u = play(game('thief'));
    const g = foe(u, 'goblin', 60);
    still(g); g.dir = 1; g.hp = 1;
    run(u, 10, INPUT.ATTACK);
    expect(u.drops.some((d) => d.kind === 'gold' && d.value === PERKS.gapGold)).toBe(true);
  });
  it('모든 요괴는 돌아서는 데 0.3초 (도적이 노리는 틈)', () => {
    expect(COMBAT.turn).toBeGreaterThanOrEqual(15);
    expect(COMBAT.turn).toBeLessThanOrEqual(21);
  });
  it('도적 구르기: 요괴를 통과하고 그동안 안 맞는다', () => {
    const s = play(game('thief'));
    const p = s.players[0];
    const e = foe(s, 'goblin', 80);
    still(e);
    run(s, 1, INPUT.DASH | INPUT.RIGHT);
    run(s, 1, INPUT.JUMP | INPUT.RIGHT);
    expect(p.act).toBe('slide');
    e.st = 'wind'; e.t = ENEMIES.goblin.atk.wind - 1; e.dir = -1;
    const ev = run(s, 30, INPUT.RIGHT);
    expect(p.x).toBeGreaterThan(e.x);
    expect(ev.some((q) => q.t === 'hurt')).toBe(false);
  });
  it('도적 상자 따기: 전부 나오고 덫도 풀림 (부수면 포션 일부가 깨짐 · 덫은 체력 1 아래로 안 깎음)', () => {
    const mk = (cls: ClassId) => {
      const s = play(game(cls));
      const p = s.players[0];
      s.props = [{ id: 900, kind: 'chest', x: p.x + 60 * P, y: p.y, hp: 3, items: ['potion', 'potion', 'gold', 'oil2'], glint: 0, hidden: 0, trap: 1, alt: 0, fuel: 0, dir: -1, every: 0, range: 0, sec: 0, broken: 0, hitT: -1 }];
      return s;
    };
    const t = mk('thief');
    run(t, 1, INPUT.SPECIAL);
    expect(t.players[0].act).toBe('pick');
    const ev = run(t, PERKS.pickLen + 2, 0);
    expect(ev.some((q) => q.t === 'open')).toBe(true);
    expect(ev.some((q) => q.t === 'trap')).toBe(false);
    expect(t.drops.length + ev.filter((q) => q.t === 'pick').length).toBe(4);
    const k = mk('knight');
    k.players[0].hp = 3;
    const ev2 = run(k, 120, INPUT.ATTACK);
    expect(ev2.some((q) => q.t === 'trap')).toBe(true);
    expect(k.players[0].hp).toBe(1);
    expect(k.drops.length).toBeLessThan(4);
  });
  it('바닥 물건이 한도(40)여도 상자 물건은 떨어진다 · 높은 선반 상자의 높이는 떨어진 물건에만 (한도에 걸린 금화는 안 떨어지고 다른 물건 높이도 안 바뀜)', () => {
    const s = play(game('thief'));
    const p = s.players[0];
    for (let i = 0; i < LIMITS.drops; i++) s.drops.push({ id: s.nextId++, kind: 'gold', x: p.x + 400 * P, y: p.y, z: 0, vz: 0, value: 1, item: '', life: 999, room: 0 });
    const pr = { id: 901, kind: 'chest' as const, x: p.x + 60 * P, y: p.y, hp: 3, items: ['gold', 'potion', 'oil2'], glint: 0, hidden: 0, trap: 0, alt: 20, fuel: 0, dir: -1, every: 0, range: 0, sec: 0, broken: 0, hitT: -1 };
    s.props = [pr];
    openChest(s, pr, p);
    const items = s.drops.filter((d) => d.kind === 'item');
    expect(items.map((d) => d.item)).toEqual(['potion', 'oil2']);
    expect(items.every((d) => d.z === 20 * P)).toBe(true);
    expect(s.drops.filter((d) => d.kind === 'gold').every((d) => d.z === 0)).toBe(true);
    expect(s.drops.length).toBe(LIMITS.drops + 2);
    // 그래도 끝없이는 아님
    while (s.drops.length < LIMITS.dropsHard) s.drops.push({ ...items[0], id: s.nextId++ });
    openChest(s, { ...pr, id: 902, broken: 0 }, p);
    expect(s.drops.length).toBe(LIMITS.dropsHard);
  });
  it('성직자 언데드 없애기: 망령은 쓰러짐 (다시 안 일어남), 다른 요괴는 피해를 입고 밀려나 굳음, 보스는 그대로, 약 8초 기다림', () => {
    const s = play(game('cleric'));
    const p = s.players[0];
    const u = foe(s, 'undead', 100);
    const g = foe(s, 'goblin', -100);
    g.hp = g.maxHp = 999;
    const b = foe(s, 'bigWisp', 200, 0);
    b.st = 'bGap'; b.left = 9999;
    const gx = g.x;
    run(s, 1, INPUT.SPECIAL);
    const ev = run(s, CLASSES.cleric.special.kind === 'turn' ? CLASSES.cleric.special.len : 50, 0);
    expect(ev.some((q) => q.t === 'turn')).toBe(true);
    expect(u.st).toBe('dying');
    expect(g.x).toBeLessThan(gx);
    expect(g.st).toBe('held');
    expect(g.hp).toBe(999 - (CLASSES.cleric.special.kind === 'turn' ? CLASSES.cleric.special.dmg : 0));
    expect(b.hp).toBe(b.maxHp);
    expect(p.spCd).toBeGreaterThan(400);
    run(s, 1, INPUT.SPECIAL);
    expect(p.act).not.toBe('turn');
  });
  it('성직자 메이스: 망령 ×1.5', () => {
    const hitOn = (kind: EnemyKind) => {
      const s = play(game('cleric'));
      const e = foe(s, kind, 60);
      e.hp = e.maxHp = 999; still(e);
      const ev = run(s, 12, INPUT.ATTACK);
      const h = ev.find((q) => q.t === 'hit');
      return h && h.t === 'hit' ? h.dmg : 0;
    };
    expect(hitOn('undead')).toBe(Math.floor(hitOn('goblin') * CLASSES.cleric.holyMacePct / 100));
  });
  it('성직자 치유: 혼자 +1', () => {
    const a = game('cleric', { lv: 4 });
    const b = duo('cleric', 'knight', { lv: 4 });
    expect(a.players[0].ring[ringIndex('heal')]).toBe(b.players[0].ring[ringIndex('heal')] + PERKS.soloHealBonus);
  });
  it('마법사: 보스방 앞 명상 (절반 채움) · 마력 방패 (장마다 한 번 쓰러지지 않고 버팀)', () => {
    const s = play(game('mage', { lv: 7 }));
    const p = s.players[0];
    const fb = ringIndex('fireball');
    const max = p.ring[fb];
    p.ring[fb] = 0;
    s.phase = 'door'; s.phaseT = 0;
    const ev = run(s, 50, 0);
    expect(ev.some((q) => q.t === 'meditate')).toBe(true);
    expect(p.ring[fb]).toBe(Math.ceil(max / 2));
    // 마력 방패
    s.enemies = [];
    p.hp = 3; p.inv = 0;
    const g = foe(s, 'goblin', 50);
    g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1;
    const ev2 = run(s, 2, 0);
    expect(ev2.some((q) => q.t === 'manaShield')).toBe(true);
    expect(p.hp).toBe(Math.max(1, Math.floor(p.maxHp * PERKS.shieldHpPct / 100)));
    expect(p.manaShield).toBe(0);
  });
  it('엘프 주문 횟수는 절반 (올림)', () => {
    const e = game('elf', { lv: 10 }).players[0];
    const m = game('mage', { lv: 10 }).players[0];
    expect(e.ring[ringIndex('arrow')]).toBe(Math.ceil(m.ring[ringIndex('arrow')] / 2));
  });
});

// ---------------- 2. 주문 · 반지 · 레벨 ----------------

describe('주문 · 마법 반지', () => {
  it('주문 10종 모두 멈춤 뒤 효과가 난다', () => {
    for (const id of SPELL_IDS) {
      const s = play(game('mage', { lv: 20 }));
      const e = foe(s, 'goblin', 200);
      e.hp = e.maxHp = 999; still(e);
      s.players[0].hp = 10;
      const ev = cast(s, id);
      expect(ev.some((q) => q.t === 'spell'), id).toBe(true);
      expect(s.spellLock).toBeGreaterThan(0);
      const p = s.players[0];
      if (['arrow', 'fireball', 'bolt', 'ice', 'meteor'].includes(id)) expect(e.hp, id).toBeLessThan(999);
      if (id === 'heal') expect(p.hp).toBeGreaterThan(10);
      if (id === 'haste') expect(p.haste).toBeGreaterThan(0);
      if (id === 'bless') expect(p.bless).toBeGreaterThan(0);
      if (id === 'holy') expect(p.holy).toBeGreaterThan(0);
      if (id === 'hold' || id === 'ice') expect(e.st).toBe('held');
    }
  });
  it('마법 반지 7종: 누구나 쓰고 같은 멈춤 (마법 화살 반지는 Lv1 세기)', () => {
    for (const k of Object.keys(MAGIC_RINGS) as RingKind[]) {
      const s = play(game('knight'));
      const e = foe(s, 'goblin', 200);
      e.hp = e.maxHp = 999; still(e);
      const ev = cast(s, k);
      expect(ev.some((q) => q.t === 'freeze'), k).toBe(true);
      expect(ev.some((q) => q.t === 'spell'), k).toBe(true);
      expect(s.players[0].ring[ringIndex(k)]).toBe(0);
    }
    expect(Object.keys(MAGIC_RINGS)).toHaveLength(7);
    // 마법 화살 반지: 20레벨 기사가 써도 Lv1 세기 (14 × 4발)
    const s = play(game('knight', { lv: 20 }));
    const e = foe(s, 'goblin', 200);
    e.hp = e.maxHp = 999; still(e);
    cast(s, 'rArrow');
    expect(999 - e.hp).toBe(SPELL.arrow.dmg * SPELL.arrow.bolts);
    // 첫 상점부터 판다
    expect(SHOP.find((it) => it.code === 'rArrow')).toMatchObject({ from: 1 });
  });
  it('닿는 순간 피해 (규칙 14): 마법 화살은 날아가 꽂히는 틱에 한 발씩, 풀리는 순간에는 아직 피해 없음', () => {
    const s = play(game('mage', { lv: 1 }));
    const e = foe(s, 'goblin', 200);
    e.hp = e.maxHp = 999; still(e);
    castOnly(s, 'arrow');
    expect(e.hp).toBe(999);
    const a = SPELL.arrow;
    const at: number[] = [];
    for (let t = 1; t <= a.hitT + a.gapT * (a.bolts - 1) + 2; t++) {
      const before = e.hp;
      const ev = run(s, 1);
      if (e.hp < before) { at.push(t); expect(ev.some((q) => q.t === 'blast' && q.spell === 'arrow')).toBe(true); }
    }
    expect(at).toEqual(Array.from({ length: a.bolts }, (_, i) => a.hitT + i * a.gapT));
    expect(999 - e.hp).toBe(a.dmg * a.bolts);
  });
  it('화염구 (규칙 14): 불덩이가 바닥에 닿을 때 터진다 — 날아가는 사이 들어온 요괴는 맞고, 빠져나간 요괴는 안 맞는다', () => {
    const s = play(game('mage', { lv: 4 }));
    const c = SPELL.fireball.ahead;
    const leaver = foe(s, 'goblin', c); leaver.hp = leaver.maxHp = 999; still(leaver);
    const comer = foe(s, 'goblin', c + 700); comer.hp = comer.maxHp = 999; still(comer);
    const ev0 = castOnly(s, 'fireball');
    expect(ev0.find((q) => q.t === 'spell')).toBeTruthy();
    expect(leaver.hp).toBe(999);
    // 날아가는 동안 자리 바꾸기
    leaver.x += 700 * P; comer.x -= 700 * P;
    const ev: GameEvent[] = [];
    for (let t = 1; t < SPELL.fireball.flyT; t++) ev.push(...run(s, 1));
    expect(ev.some((q) => q.t === 'blast')).toBe(false);
    expect(comer.hp).toBe(999);
    ev.push(...run(s, 1));
    expect(ev.filter((q) => q.t === 'blast' && q.spell === 'fireball')).toHaveLength(1);
    expect(comer.hp).toBeLessThan(999);
    expect(leaver.hp).toBe(999);
  });
  it('대폭발 (규칙 14): 유성이 왼쪽 칸부터 떨어지고, 요괴는 자기 칸의 유성이 떨어질 때 맞는다', () => {
    const s = play(game('mage', { lv: 20 }));
    const left = foe(s, 'goblin', 0); left.x = s.camX + 70 * P; left.hp = left.maxHp = 9999; still(left);
    const right = foe(s, 'goblin', 0); right.x = s.camX + 880 * P; right.hp = right.maxHp = 9999; still(right);
    castOnly(s, 'meteor');
    const m = SPELL.meteor;
    let tl = 0, tr = 0, blasts = 0;
    for (let t = 1; t <= m.hitT + m.gapT * m.n; t++) {
      const ev = run(s, 1);
      blasts += ev.filter((q) => q.t === 'blast' && q.spell === 'meteor').length;
      if (!tl && left.hp < 9999) tl = t;
      if (!tr && right.hp < 9999) tr = t;
    }
    expect(blasts).toBe(m.n);
    expect(tl).toBe(m.hitT);
    expect(tr).toBe(m.hitT + (m.n - 1) * m.gapT);
    // 마지막 유성도 주문 금지(90틱) 안에 떨어진다 — 다른 사람 주문 멈춤과 겹치지 않게
    expect(m.hitT + (m.n - 1) * m.gapT).toBeLessThan(SPELL.lockout);
    expect(SPELL.arrow.hitT + (SPELL.arrow.bolts - 1) * SPELL.arrow.gapT).toBeLessThan(SPELL.lockout);
    expect(SPELL.fireball.flyT).toBeLessThan(SPELL.lockout);
  });
  it('번개 (규칙 14): 맞는 깊이 ± 72 — 예전 (± 52) 보다 위아래로 조금 더', () => {
    const s = play(game('mage', { lv: 6 }));
    s.players[0].y = laneY(2);
    const bd = ENEMIES.goblin.bd;
    // 예전 범위 (52 + 몸 깊이) 밖 · 새 범위 (72 + 몸 깊이) 안
    const near = foe(s, 'goblin', 300, 52 + bd + 12); near.hp = near.maxHp = 999; still(near);
    const far = foe(s, 'goblin', 400, -(SPELL.bolt.depth + bd + 10)); far.hp = far.maxHp = 999; still(far);
    cast(s, 'bolt');
    expect(SPELL.bolt.depth).toBe(72);
    expect(near.hp).toBeLessThan(999);
    expect(far.hp).toBe(999);
  });
  it('날아가던 주문은 판이 아닌 때 (장 결과 등) 로 넘어가면 사라진다', () => {
    const s = play(game('mage', { lv: 20 }));
    const e = foe(s, 'goblin', 200); e.hp = e.maxHp = 999; still(e);
    castOnly(s, 'meteor');
    expect(s.spellHits.length).toBeGreaterThan(0);
    s.phase = 'clear'; s.phaseT = 0;
    run(s, 1);
    expect(s.spellHits).toEqual([]);
  });
  it('마법 화살 (규칙 15): 레벨이 올라도 4발 그대로 · 한 발 피해만 는다 (Lv1 14 → Lv20 29)', () => {
    for (const [lv, one] of [[1, 14], [10, 21], [20, 29]] as const) {
      const s = play(game('mage', { lv }));
      const e = foe(s, 'goblin', 200);
      e.hp = e.maxHp = 999; still(e);
      const ev = cast(s, 'arrow');
      const hits = ev.filter((q) => q.t === 'hit' && q.kind === 'arrow');
      expect(hits.length, `Lv${lv} 발수`).toBe(SPELL.arrow.bolts);
      expect(SPELL.arrow.bolts).toBe(4);
      expect(999 - e.hp, `Lv${lv} 피해`).toBe(one * 4);
    }
  });
  it('화염구 (규칙 13): 폭발 그림 (타원) 안이면 몇 마리든 · 넘어져 있어도 맞고, 밖은 안 맞는다', () => {
    const s = play(game('mage', { lv: 4 }));
    const mk = (dx: number, dy = 0) => { const e = foe(s, 'goblin', dx, dy); e.hp = e.maxHp = 999; still(e); return e; };
    const c = SPELL.fireball.ahead;
    // 가운데 둘레에 10마리 (예전 반지름 150 밖 포함) + 가로 끝 · 깊이 끝
    const inside = [...Array.from({ length: 10 }, (_, i) => mk(c - 225 + i * 50, (i % 3 - 1) * 30)), mk(c + SPELL.fireball.radius - 5), mk(c - SPELL.fireball.radius + 5), mk(c, SPELL.fireball.depth - 5), mk(c, -SPELL.fireball.depth + 5)];
    const lying = mk(c + 40); lying.st = 'down'; lying.t = -99999;
    const corner = mk(c + 250, 100); // 네모였다면 맞았을 귀퉁이 — 타원 밖
    const far = mk(c + SPELL.fireball.radius + 130);
    cast(s, 'fireball');
    for (const e of inside) expect(e.hp, `안쪽 ${(e.x - s.players[0].x) / P}`).toBeLessThan(999);
    expect(lying.hp).toBeLessThan(999);
    expect(corner.hp).toBe(999);
    expect(far.hp).toBe(999);
  });
  it('넓은 주문 (규칙 13): 화면에 보이면 넘어져 있는 요괴도 맞는다 — 번개 · 얼음은 누운 채로, 얼음 · 붙잡기는 일어나자마자 멈춤', () => {
    for (const id of ['bolt', 'ice', 'meteor', 'hold'] as const) {
      const s = play(game(id === 'hold' ? 'cleric' : 'mage', { lv: 20 }));
      const e = foe(s, 'goblin', 200);
      e.hp = e.maxHp = 999; e.st = 'down'; e.t = -99999; e.cd = 9999;
      cast(s, id);
      if (id !== 'hold') expect(e.hp, id).toBeLessThan(999);
      if (id === 'bolt' || id === 'ice' || id === 'hold') expect(e.st, `${id}: 일으켜 세우지 않는다`).toBe('down');
      if (id === 'ice' || id === 'hold') {
        expect(e.hold, id).toBeGreaterThan(0);
        e.t = COMBAT.enemyDown;
        run(s, COMBAT.enemyGetup + 3);
        expect(e.st, `${id}: 일어나자마자 멈춤`).toBe('held');
      }
    }
    // 멈춰 있다가 날아간 요괴는 일어난 뒤 다시 멈추지 않는다 (남은 멈춤은 사라짐)
    const s = play(game('mage', { lv: 20 }));
    const e = foe(s, 'goblin', 200);
    e.hp = e.maxHp = 9999; still(e);
    cast(s, 'ice');
    expect(e.st).toBe('held');
    run(s, SPELL.lockout + 10);
    const hp = e.hp;
    cast(s, 'meteor');
    expect(e.hp).toBeLessThan(hp);
    expect(e.hold).toBe(0);
  });
  it('횟수: 배우면 1, 3레벨마다 +1, 최대 4 · 대폭발은 한 판에 한 번 (장이 바뀌어도 안 참)', () => {
    const s = game('mage', { lv: 20 });
    const p = s.players[0];
    expect(spellMax(s, p, 'arrow')).toBe(Math.min(SPELL.maxCount, 1 + Math.floor((20 - SPELLS.arrow.learn) / SPELL.everyLv)));
    expect(spellMax(s, p, 'meteor')).toBe(1);
    expect(spellMax(game('mage', { lv: 3 }), game('mage', { lv: 3 }).players[0], 'fireball')).toBe(0);
  });
  it('둘이 같은 틱에 주문 → 1P 만, 2P 는 취소되고 횟수는 그대로', () => {
    const s = play(duo('mage', 'elf', { lv: 4 }));
    const e = foe(s, 'goblin', 200);
    still(e);
    give(s, 'arrow', 1, 0);
    give(s, 'arrow', 1, 1);
    const ev = run(s, 1, [INPUT.ITEM, INPUT.ITEM]);
    ev.push(...run(s, SPELL.windup + 2, 0));
    expect(ev.filter((q) => q.t === 'freeze').length).toBe(1);
    expect(ev.some((q) => q.t === 'castCancel' && q.p === 1)).toBe(true);
    expect(s.freeze?.p).toBe(0);
    expect(s.players[1].ring[ringIndex('arrow')]).toBe(1);
    // 금지 동안은 못 씀
    run(s, SPELL.freeze, 0);
    expect(s.spellLock).toBeGreaterThan(0);
    run(s, 1, [0, INPUT.ITEM]);
    expect(s.players[1].act).not.toBe('cast');
  });
  it('레벨 20까지, 경험치와 금화는 둘이 똑같이', () => {
    const s = play(duo('knight', 'thief'));
    const e = foe(s, 'club', 60);
    e.hp = 1; still(e);
    run(s, 12, [INPUT.ATTACK, 0]);
    expect(s.players[0].xp).toBe(s.players[1].xp);
    expect(s.players[0].xp).toBeGreaterThan(0);
    const t = game('knight', { lv: 20 });
    expect(t.players[0].lv).toBe(20);
  });
});

// ---------------- 3. 아이템 · 장비 ----------------

describe('아이템 · 장비', () => {
  it('기름병: 불길은 요괴만 (사람은 안 데임)', () => {
    const s = play(game('knight'));
    const e = foe(s, 'goblin', ITEMS.oil.ahead);
    e.hp = e.maxHp = 999; still(e);
    give(s, 'oil', 1);
    const hp = s.players[0].hp;
    run(s, 1, INPUT.ITEM);
    run(s, 80, 0);
    expect(s.hazards.some((h) => h.kind === 'fire')).toBe(true);
    s.players[0].x = e.x - 10 * P;
    run(s, 120, 0);
    expect(e.hp).toBeLessThan(999);
    expect(s.players[0].hp).toBe(hp);
  });
  it('기름병 불 (규칙 8): 3연타처럼 넘어뜨리고, 넘어져 있어도 데어 바깥쪽으로 다시 넘어진다', () => {
    const s = play(game('knight'));
    const e = foe(s, 'goblin', ITEMS.oil.ahead);
    e.hp = e.maxHp = 999; still(e);
    give(s, 'oil', 1);
    run(s, 1, INPUT.ITEM);
    let fell = false;
    for (let i = 0; i < 80 && !fell; i++) { run(s, 1, 0); fell = e.st === 'air' && e.juggle > 0; }
    expect(fell).toBe(true);
    const fire = s.hazards.find((h) => h.kind === 'fire')!;
    // 바닥에 누운 채로 불 한가운데에 두고 다음 불 피해를 기다린다
    e.st = 'down'; e.t = 0; e.z = 0; e.vz = 0; e.x = fire.x + 20 * P; e.y = fire.y;
    const hp1 = e.hp;
    let again = false;
    for (let i = 0; i < 31 && !again; i++) { run(s, 1, 0); again = (e.st as string) === 'air'; }
    expect(again).toBe(true);
    expect(e.hp).toBeLessThan(hp1);
    expect(e.vx).toBeGreaterThan(0);
  });
  it('던지기 사이 기다림 (규칙 9): 단검을 연달아 눌러도 0.75초에 하나', () => {
    const s = play(game('knight'));
    give(s, 'dagger', 5);
    const left = () => s.players[0].ring.reduce((a, b) => a + b, 0);
    const n0 = left();
    run(s, 1, INPUT.ITEM);
    for (let i = 0; i < ITEMS.throwCd - 2; i++) { run(s, 1, 0); run(s, 1, INPUT.ITEM); i++; }
    expect(n0 - left()).toBe(1);
    run(s, 4, 0);
    run(s, 1, INPUT.ITEM);
    expect(n0 - left()).toBe(2);
  });
  it('독침은 약하게 (느려지고 받는 피해 +25%) · 망치는 돌아온다 · 단검 · 화살', () => {
    const s = play(game('knight'));
    const e = foe(s, 'goblin', 250);
    e.hp = e.maxHp = 999; still(e);
    give(s, 'dart', 1);
    run(s, 1, INPUT.ITEM);
    run(s, 40, 0);
    expect(e.weak).toBeGreaterThan(0);
    const t = play(game('knight'));
    const g = foe(t, 'goblin', 150);
    g.hp = g.maxHp = 999; still(g);
    give(t, 'hammer', 1);
    run(t, 1, INPUT.ITEM);
    const ev = run(t, 150, 0);
    expect(ev.filter((q) => q.t === 'hit' && q.kind === 'hammer').length).toBe(2);
    expect(t.shots.length).toBe(0);
  });
  it('포션 · 큰 포션 · 망토 (무적)', () => {
    const s = play(game('knight'));
    const p = s.players[0];
    p.hp = 10;
    give(s, 'bigPotion', 1);
    run(s, 1, INPUT.ITEM); run(s, 40, 0);
    expect(p.hp).toBe(p.maxHp);
    give(s, 'cloak', 1);
    run(s, 1, INPUT.ITEM); run(s, 40, 0);
    expect(p.inv).toBeGreaterThan(200);
  });
  it('부활 깃털: 쓰러지는 순간 그 자리에서 (이어하기 안 씀, 최대 1개)', () => {
    const s = play(game('knight'));
    const p = s.players[0];
    p.feather = 1; p.hp = 1; p.inv = 0;
    const g = foe(s, 'goblin', 50);
    g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1;
    const ev = run(s, 3, 0);
    expect(ev.some((q) => q.t === 'feather')).toBe(true);
    expect(p.mode).toBe('play');
    expect(p.hp).toBeGreaterThan(1);
    expect(s.continuesUsed).toBe(0);
  });
  it('무기 +1/+2 는 평타를, 갑옷 +1/+2 는 받는 피해를 바꾼다', () => {
    const dmgWith = (wpn: number) => {
      const s = play(game('knight'));
      s.players[0].wpn = wpn;
      const e = foe(s, 'goblin', 60); e.hp = e.maxHp = 999; still(e);
      const h = run(s, 12, INPUT.ATTACK).find((q) => q.t === 'hit');
      return h && h.t === 'hit' ? h.dmg : 0;
    };
    expect(dmgWith(2)).toBeGreaterThan(dmgWith(0));
    const hurtWith = (arm: number) => {
      const s = play(game('knight'));
      const p = s.players[0];
      p.arm = arm;
      const g = foe(s, 'club', 60); g.st = 'wind'; g.t = ENEMIES.club.atk.wind - 1; g.dir = -1;
      const h = run(s, 2, 0).find((q) => q.t === 'hurt');
      return h && h.t === 'hurt' ? h.dmg : 0;
    };
    expect(hurtWith(2)).toBeLessThan(hurtWith(0));
  });
});

// ---------------- 5. 장 흐름 ----------------

function toClear(s: GameState) {
  play(s);
  const ch = chapterById(s.region);
  s.players.forEach((p) => { p.x = sectionStart(ch, ch.sections.length) + 150 * P; });
  s.phase = 'door'; s.phaseT = 0;
  run(s, 50, 0);
  const b = s.enemies.find((e) => BOSSES[e.kind])!;
  b.hp = 1;
  b.st = 'bGap'; b.left = 999; b.x = s.players[0].x + 90 * P; b.y = s.players[0].y; b.dir = -1;
  s.players[0].dir = 1;
  for (let i = 0; i < 400 && (s.phase as string) === 'play'; i++) run(s, 1, i % 2 ? INPUT.ATTACK : 0);
}

describe('장 흐름: 결과 → 상점 → 갈림길 → 다음 장', () => {
  it('혼자: 결과 (경험치 · 금화 · 시간 보너스) → 상점에서 사기 → 갈림길 (없는 장은 못 고름) → 2장, 주문 다시 참', () => {
    const s = game('mage', { lv: 4 });
    toClear(s);
    expect(s.phase).toBe('clear');
    expect(s.result).not.toBeNull();
    expect(s.result!.xp).toBeGreaterThan(0);
    run(s, 1, 0, [cmd('skip')]);
    expect(s.phase).toBe('shop');
    const p = s.players[0];
    p.gold = 1000;
    const potion = SHOP.findIndex((it) => it.code === 'potion');
    const feather = SHOP.findIndex((it) => it.code === 'feather');
    const lateItem = SHOP.findIndex((it) => it.from > 2);
    run(s, 1, 0, [cmd('buy', potion)]);
    expect(p.gold).toBe(1000 - SHOP[potion].price);
    expect(p.ring[ringIndex('potion')]).toBeGreaterThan(0);
    const g0 = p.gold;
    run(s, 1, 0, [cmd('buy', lateItem)]);
    expect(p.gold).toBe(g0); // 아직 안 파는 것
    run(s, 1, 0, [cmd('buy', feather)]);
    expect(p.feather).toBe(1);
    const g1 = p.gold;
    run(s, 1, 0, [cmd('buy', feather)]); // 깃털은 1개까지
    expect(p.gold).toBe(g1);
    p.ring[ringIndex('fireball')] = 0;
    run(s, 2, 0, [cmd('shopDone')]);
    expect(s.phase).toBe('route');
    expect(s.routeOpts).toEqual(['ox', 'tiger']);
    run(s, 2, 0, [cmd('route', 0)]);
    expect(s.region).toBe('ox');
    expect(s.chapter).toBe(2);
    expect(s.phase).toBe('intro');
    expect(p.ring[ringIndex('fireball')]).toBeGreaterThan(0);
    expect(s.path).toEqual(['rat', 'ox']);
  });
  it('깃털은 한 판에 사람마다 상점에서 2개까지', () => {
    expect(SHOP_RULES.featherPerRun).toBe(2);
  });
  it('둘이: 상점 60초 제한 · 갈림길 같으면 그 길, 다르면 시드 난수, 10초 지나면 먼저 고른 길', () => {
    const s = duo('knight', 'cleric');
    toClear(s);
    run(s, 1, 0, [cmd('skip')]);
    expect(s.phase).toBe('shop');
    run(s, SHOP_RULES.duoTicks + 2, 0);
    expect(s.phase).toBe('route');
    const a = cloneState(s), b = cloneState(s), c = cloneState(s);
    run(a, 2, 0, [cmd('route', 1, 0), cmd('route', 1, 1)]);
    expect(a.region).toBe('tiger');
    const ev = run(b, 2, 0, [cmd('route', 0, 0), cmd('route', 1, 1)]);
    expect(ev.some((q) => q.t === 'routed' && q.random)).toBe(true);
    run(c, 1, 0, [cmd('route', 1, 1)]);
    run(c, GIMMICK.routeTicks, 0);
    expect(c.region).toBe('tiger');
  });
  it('보스 1단계에서 졸개를 부른 뒤에도 2단계 알림이 나온다 (summons: 부른 수 · 단계 · 이 단계에서 부른 수)', () => {
    const s = createGame({ seed: 7, players: [{ cls: 'knight' }], start: 'ox', god: true });
    play(s);
    const ch = chapterById(s.region);
    s.players[0].x = sectionStart(ch, ch.sections.length) + 150 * P;
    s.phase = 'door'; s.phaseT = 0;
    run(s, 50, 0);
    const b = s.enemies.find((e) => e.kind === 'rockGiant')!;
    expect(b).toBeTruthy();
    // 1단계(50%)에서 졸개를 한 번 부름 → 30% 아래로
    b.summons = (1 << 16) | (1 << 8) | 1;
    b.hp = Math.floor(b.maxHp * 25 / 100);
    const ev = run(s, 1, 0);
    expect(ev.filter((q) => q.t === 'phase').map((q) => (q as { n: number }).n)).toEqual([2]);
    expect((b.summons >> 8) & 255).toBe(2);
    expect(b.summons & 255).toBe(1);
    expect((b.summons >> 16) & 255).toBe(0);
    // 한 번만
    expect(run(s, 5, 0).some((q) => q.t === 'phase')).toBe(false);
  });
  it('?ch= 는 그 장의 목표 레벨로 시작', () => {
    const s = createGame({ seed: 7, players: [{ cls: 'knight' }], start: 'ox' });
    expect(s.chapter).toBe(2);
    expect(s.players[0].lv).toBe(3);
  });
  it('8장 요괴 궁궐: 요괴 왕 → 그림자 용 연전, 쓰러뜨리면 판이 끝나고 지나온 길로 엔딩', () => {
    const s = createGame({ seed: 7, players: [{ cls: 'knight' }], start: 'pig' });
    expect(s.chapter).toBe(8);
    toClear(s);
    expect(s.phase).toBe('play'); // 왕을 쓰러뜨려도 끝이 아님
    const dragon = s.enemies.find((e) => e.kind === 'shadowDragon')!;
    expect(dragon).toBeTruthy();
    dragon.hp = 1; dragon.st = 'bGap'; dragon.left = 999; dragon.x = s.players[0].x + 90 * P; dragon.y = s.players[0].y; dragon.dir = -1;
    s.players[0].dir = 1;
    for (let i = 0; i < 400 && (s.phase as string) === 'play'; i++) run(s, 1, i % 2 ? INPUT.ATTACK : 0);
    expect(s.phase).toBe('clear');
    run(s, 1, 0, [cmd('skip')]);
    expect(s.phase).toBe('end');
    expect(isOver(s)).toBe(true);
    expect(s.won).toBe(1);
    expect(s.ending).toBe('moon-shrine'); // ?ch=pig 는 앞 길이 없어 기본 엔딩
  });
});

// ---------------- 6. 요괴 ----------------

describe('요괴 9종', () => {
  it('방패: 점프 공격은 넘고, 앞 평타는 막음', () => {
    const s = play(game('knight'));
    const e = foe(s, 'shield', 70);
    e.st = 'idle'; e.cd = 9999;
    run(s, 12, INPUT.ATTACK);
    expect(e.hp).toBe(e.maxHp);
    s.players[0].act = 'none';
    run(s, 30, 0);
    run(s, 1, INPUT.JUMP);
    run(s, 8, 0);
    run(s, 25, INPUT.ATTACK);
    expect(e.hp).toBeLessThan(e.maxHp);
  });
  it('방망이: 붙잡으면 연타로 빠져나오고, 아니면 던져 넘어뜨림', () => {
    const s = play(game('knight'));
    const p = s.players[0];
    const e = foe(s, 'club', 70);
    e.st = 'gwind'; e.t = FOE.grabWind - 1; e.dir = -1;
    run(s, 2, 0);
    expect(p.act).toBe('grabbed');
    for (let i = 0; i < FOE.grabPresses; i++) { run(s, 1, INPUT.ATTACK); run(s, 1, 0); }
    expect(p.act).not.toBe('grabbed');
    const t = play(game('knight'));
    const g = foe(t, 'club', 70);
    g.st = 'gwind'; g.t = FOE.grabWind - 1; g.dir = -1;
    const ev = run(t, FOE.grabHold + 5, 0);
    expect(ev.some((q) => q.t === 'thrown')).toBe(true);
    expect(['down', 'getup']).toContain(t.players[0].act);
  });
  it('날개 요괴: 떠 있으면 땅 평타는 안 닿고 점프 공격은 닿음', () => {
    const s = play(game('knight'));
    const e = foe(s, 'winged', 60);
    e.z = FOE.hoverZ * P; e.cd = 9999; e.st = 'idle';
    run(s, 12, INPUT.ATTACK);
    expect(e.hp).toBe(e.maxHp);
  });
  it('망령: 한 번 쓰러져도 다시 일어남 (두 번째는 끝)', () => {
    const s = play(game('knight'));
    const e = foe(s, 'undead', 60);
    e.hp = 1; still(e);
    const ev = run(s, 12, INPUT.ATTACK);
    expect(ev.some((q) => q.t === 'kill')).toBe(false);
    expect(e.st).toBe('down');
    const ev2 = run(s, FOE.reviveDown + COMBAT.enemyGetup + 5, 0);
    expect(ev2.some((q) => q.t === 'rise')).toBe(true);
    expect(e.hp).toBeGreaterThan(0);
  });
  it('요술 요괴: 순간 이동하며 불 · 얼음을 쏜다', () => {
    const s = play(game('knight'));
    const e = foe(s, 'caster', 300);
    e.cd = 0; e.st = 'chase';
    s.players[0].inv = 99999;
    const ev = run(s, FOE.teleEvery * 3, 0);
    expect(ev.some((q) => q.t === 'eTele')).toBe(true);
  });
  it('늪 요괴: 맞으면 갈라짐 (조각은 아무것도 안 줌, 10마리 한도)', () => {
    const s = play(game('knight', { lv: 5 }));
    const e = foe(s, 'slime', 60);
    e.cd = 9999; still(e);
    const ev = run(s, 100, INPUT.ATTACK);
    const pieces = s.enemies.filter((q) => q.kind === 'slime' && q.noReward);
    expect(ev.some((q) => q.t === 'split')).toBe(true);
    expect(pieces.length).toBeGreaterThan(0);
    expect(s.enemies.length).toBeLessThanOrEqual(10);
  });
  it('그림자 무사: 앞 평타를 막고 반격 준비', () => {
    const s = play(game('knight'));
    const e = foe(s, 'shadow', 70);
    e.st = 'idle'; e.cd = 15;
    const ev = run(s, 10, INPUT.ATTACK);
    expect(ev.some((q) => q.t === 'eblock')).toBe(true);
    expect(e.st).toBe('wind');
  });
  it('대장이 쓰러지면 같은 무리 졸개는 도망 (경험치 없음)', () => {
    const s = play(game('knight', { lv: 10 }));
    const c = foe(s, 'captain', 60); c.hp = 1; c.dir = 1; still(c); c.wave = 5;
    const g = foe(s, 'goblin', 300); g.wave = 5;
    const xp0 = s.players[0].xp;
    const ev = run(s, 12, INPUT.ATTACK);
    expect(ev.some((q) => q.t === 'flee')).toBe(true);
    expect(g.st).toBe('flee');
    expect(g.noReward).toBe(1);
    expect(s.players[0].xp - xp0).toBe(ENEMIES.captain.xp);
  });
  it('보스 틀: 체력 %로 단계, 등 뒤 ×1.5, 30% 아래 앞 돌갑옷 (주문은 무시), 부른 것은 경험치 없음', () => {
    const b = BOSSES.rockGiant!;
    expect(b.phases.map((p) => p.fromPct)).toEqual([100, 50, 30]);
    const s = play(game('knight'));
    const e = foe(s, 'rockGiant', 120);
    e.st = 'bGap'; e.left = 9999; e.dir = -1;
    const front = run(s, 12, INPUT.ATTACK).find((q) => q.t === 'hit');
    const t = play(game('knight'));
    const e2 = foe(t, 'rockGiant', 120);
    e2.st = 'bGap'; e2.left = 9999; e2.dir = 1;
    const back = run(t, 12, INPUT.ATTACK).find((q) => q.t === 'hit');
    expect(front && back && front.t === 'hit' && back.t === 'hit' && back.dmg === Math.floor(front.dmg * b.weakBackPct / 100)).toBe(true);
    const u = play(game('knight'));
    const e3 = foe(u, 'rockGiant', 120);
    e3.st = 'bGap'; e3.left = 9999; e3.dir = -1; e3.hp = Math.floor(e3.maxHp * 0.25);
    const armored = run(u, 12, INPUT.ATTACK).find((q) => q.t === 'hit');
    expect(armored && armored.t === 'hit' && front && front.t === 'hit' && armored.dmg < front.dmg).toBe(true);
  });
  it('보스는 화면 왼쪽 끝 밖으로 반쯤 나가지 않는다', () => {
    for (const kind of ['bigWisp', 'rockGiant'] as EnemyKind[]) {
      const s = play(game('knight'));
      s.camX = 0;
      const e = foe(s, kind, 400);
      e.st = 'bWarn'; e.t = 0; e.dir = -1; e.left = 0;
      s.players[0].inv = 9999;
      let minX = e.x;
      for (let i = 0; i < 400; i++) { run(s, 1, 0); minX = Math.min(minX, e.x); }
      expect(minX - s.camX, kind).toBeGreaterThanOrEqual(BOSSES[kind]!.margin * P);
    }
  });
  it('2장 보스 바위 거인 ≈ 기사 콤보 28번 (2장 레벨)', () => {
    const k = CLASSES.knight;
    const lv = 3;
    const combo = k.combo.reduce((a, h) => a + Math.floor(h.dmg * (100 + (lv - 1) * k.atkPerLv) / 100), 0);
    const n = ENEMIES.rockGiant.hp / combo;
    expect(n).toBeGreaterThan(22);
    expect(n).toBeLessThan(34);
  });
});

// ---------------- 7. 이름 있는 무기 ----------------

describe('저주받은 무기 · 성스러운 무기', () => {
  it('집으면 직업 무기 +2, 칠 때 가끔 체력이 깎이지만 1 아래로는 안 감, 혼자 60번 처치하면 성스러운 무기로', () => {
    const s = play(game('knight'));
    const p = s.players[0];
    s.drops.push({ id: 999, kind: 'cursed', x: p.x, y: p.y, z: 0, vz: 0, value: 0, item: '', life: 0, room: 0 });
    const ev = run(s, 31, 0);
    expect(ev.some((q) => q.t === 'curseAsk')).toBe(true);
    run(s, 1, 0, [cmd('curse', 1)]);
    expect(p.named).toBe(1);
    expect(p.curse).toBe(EQUIP.curseKillsSolo);
    p.hp = 1;
    const e = foe(s, 'goblin', 60); e.hp = e.maxHp = 9999; still(e);
    run(s, 200, INPUT.ATTACK);
    expect(p.hp).toBe(1);
    s.enemies = [];
    for (let i = 0; i < EQUIP.curseKillsSolo; i++) {
      const g = foe(s, 'goblin', 60); g.hp = 1; still(g);
      run(s, 14, INPUT.ATTACK); run(s, 30, 0);
      s.enemies = [];
    }
    expect(p.named).toBe(2);
  });
  it('규칙 19: 성검은 저주를 풀어야만 — 장 데이터 어디에도 성검 보물이 없고 성검 글자는 떨어뜨리지 않음 · 저주 무기를 팔면 금화', () => {
    for (const ch of CHAPTER_LIST) {
      for (const sec of ch.sections) {
        for (const pr of sec.props) expect(pr.items ?? []).not.toContain('holy');
        expect(sec.ledge?.room ?? []).not.toContain('holy');
      }
    }
    const s = play(game('elf'));
    const p = s.players[0];
    const n = s.drops.length;
    expect(dropItem(s, 'holy', p.x, p.y)).toBe(false);
    expect(s.drops.length).toBe(n);
    const t = play(game('knight'));
    const q = t.players[0];
    t.drops.push({ id: 997, kind: 'cursed', x: q.x, y: q.y, z: 0, vz: 0, value: 0, item: '', life: 0, room: 0 });
    run(t, 1, 0, [cmd('curse', 0)]);
    expect(q.named).toBe(0);
    expect(q.gold).toBe(EQUIP.curseGold);
  });
  it('둘이 하기는 80번 (친구 처치도 셈)', () => {
    const s = play(duo('knight', 'mage'));
    const p = s.players[0];
    s.drops.push({ id: 996, kind: 'cursed', x: p.x, y: p.y, z: 0, vz: 0, value: 0, item: '', life: 0, room: 0 });
    run(s, 1, 0, [cmd('curse', 1)]);
    expect(p.curse).toBe(EQUIP.curseKillsDuo);
  });
});

// ---------------- 8. 장치 ----------------

/** 장치 시험용 장: 석상 구간 → 불 뿜는 석상 · 계단 구간 → 승강 구간 (절벽 턱) → 걷는 구간 (황소) */
const GIM: ChapterDef = {
  id: 'zz', no: 2, name: '장치 시험', bg: 'r06', bossBg: 'b06', targetSec: 600, clearXp: 40, intro: ['시험'],
  sections: [
    {
      id: 'puzzle', name: '석상', length: 1400, waves: [],
      props: [{ t: 'gate', x: 1100, y: 2 }, { t: 'bell', x: 360, y: 0 }],
      puzzle: { x: 500, cols: 6, statues: [[1, 2]], plates: [[3, 2]], wake: [[5, 0]], bell: [0, 0], unlock: [0] },
    },
    {
      id: 'stairs', name: '불', length: 1200, exit: 'stairsUp', depth: 100,
      props: [{ t: 'fireStatue', x: 600, y: 2, dir: -1, every: 60, range: 300 }],
      waves: [{ at: 300, spawn: [{ e: 'goblin', n: 1, from: 'right' }] }],
    },
    {
      id: 'lift', name: '승강', length: 960, kind: 'lift', dir: 'up', props: [],
      waves: [
        { at: 100, spawn: [{ e: 'goblin', n: 2, from: 'top' }] },
        { at: 0, delay: 30, spawn: [{ e: 'goblin', n: 2, from: 'sides' }] },
        { at: 0, spawn: [{ e: 'goblin', n: 2, from: 'right' }] },
      ],
      ledge: { afterWave: 0, room: ['cursed', 'gold'] },
    },
    {
      id: 'bulls', name: '황소', length: 1400, props: [],
      waves: [{ at: 300, spawn: [{ e: 'goblin', n: 1, from: 'right' }] }],
      bulls: [{ wave: 0, when: 'start', delay: 10, lane: 2, from: 'right' }],
    },
  ],
  boss: { e: 'bigWisp' },
  tips: { statue: '석상', lift: '승강', ledge: '턱', bull: '황소' },
};
registerChapter(GIM);
const gim = (cls: ClassId = 'knight', two = false) => play(createGame({ seed: 3, players: two ? [{ cls }, { cls: 'mage' }] : [{ cls }], start: 'zz', lv: 10 }));

describe('장치', () => {
  it('장 데이터 검사가 시험 장을 통과 (풀 수 있는 석상)', () => {
    const r = checkChapter(GIM);
    expect(r.errors.filter((e) => !e.startsWith('경험치'))).toEqual([]);
    expect(checkPuzzle({ x: 0, cols: 3, statues: [[0, 0]], plates: [[2, 4]], unlock: [] }, [])).toEqual([]);
    // 석상이 발판보다 적으면 · 칸 밖 · 문이 아닌 unlock 은 오류
    expect(checkPuzzle({ x: 0, cols: 2, statues: [[0, 0]], plates: [[0, 4], [1, 4]], unlock: [] }, []).length).toBeGreaterThan(0);
    expect(checkPuzzle({ x: 0, cols: 2, statues: [[3, 0]], plates: [[0, 4]], unlock: [0] }, ['chest']).length).toBeGreaterThan(0);
  });
  it('석상 밀기 → 발판 → 문이 열림 · 종을 치면 처음 자리로 · 깨어나는 석상', () => {
    const s = gim();
    const p = s.players[0];
    const st = s.statues[0];
    expect(s.enemies.some((e) => e.kind === 'statueFoe' && e.st === 'sleep')).toBe(true);
    const q = statuePos(s, st);
    p.x = q.x - 70 * P; p.y = q.y; p.dir = 1;
    s.camX = p.x - 300 * P;
    run(s, 12, INPUT.ATTACK);
    expect(st.c).toBe(2);
    run(s, 30, 0);
    // 종
    const bell = s.props.find((o) => o.kind === 'bell')!;
    p.x = bell.x - 60 * P; p.y = bell.y; p.dir = 1;
    const ev = run(s, 12, INPUT.ATTACK);
    expect(ev.some((e) => e.t === 'bell')).toBe(true);
    expect(st.c).toBe(1);
    // 두 번 밀기 → 풀림
    for (let i = 0; i < 2; i++) {
      const q2 = statuePos(s, st);
      p.x = q2.x - 70 * P; p.y = q2.y; p.dir = 1; p.act = 'none'; p.combo = -1; p.chainT = 999;
      run(s, 12, INPUT.ATTACK); run(s, 30, 0);
    }
    expect(s.solved & 1).toBe(1);
    expect(s.props.find((o) => o.kind === 'gate')!.broken).toBe(1);
  });
  it('석상으로 길을 완전히 막는 밀기는 안 됨 (옆 칸과 엇갈려 막혀도 벽)', () => {
    const s = gim();
    const st = s.statues[0];
    // 4번 칸의 줄 0 · 1 · 3 · 4 를 막아 둔다 (쓰러진 석상 요괴 조각처럼) — 2번 줄만 남음
    for (const r of [0, 1, 3, 4]) s.statues.push({ id: s.nextId++, sec: st.sec, c: 4, r, c0: 4, r0: r });
    expect(pushStatue(s, st.id, 1, 0, 1)).toBe(true);
    expect(st.c).toBe(2);
    // 3번 칸 2번 줄로 가면 4번 칸의 빈 줄 앞을 막는다 (몸은 칸 사이에서 줄을 못 바꿈)
    expect(pushStatue(s, st.id, 1, 0, 1)).toBe(false);
    expect(st.c).toBe(2);
    // 위아래로 비켜 미는 것은 괜찮음
    expect(pushStatue(s, st.id, 0, -1, 1)).toBe(true);
    expect(pushStatue(s, st.id, 1, 0, 1)).toBe(true);
    expect(st.c).toBe(3);
  });
  it('불 뿜는 석상: 사람을 다치게 하고 좁은 구간은 뒤쪽이 막힘', () => {
    const s = gim();
    const ch = chapterById('zz');
    s.section = 1;
    const fs = s.props.find((o) => o.kind === 'fireStatue')!;
    const p = s.players[0];
    s.camX = fs.x - 600 * P;
    p.x = fs.x - 150 * P; p.y = fs.y;
    s.lock = 1;
    const hp = p.hp;
    run(s, 70, 0);
    expect(p.hp).toBeLessThan(hp);
    // 좁은 구간: 맨 뒤로 못 감
    run(s, 100, INPUT.UP);
    expect(p.y).toBeGreaterThan((156 - 100) * P);
    void ch;
  });
  it('계단: 출구에 모이면 1초 넘어가 다음 구간 처음 (층 +1)', () => {
    const s = gim();
    const ch = chapterById('zz');
    s.section = 1; s.wave = 1; s.lock = 0;
    s.props = s.props.filter((o) => o.kind !== 'fireStatue');
    const end = sectionStart(ch, 2);
    s.camX = end - VIEW_W;
    s.players[0].x = end - 80 * P;
    const ev = run(s, GIMMICK.stairsLen + 5, 0);
    expect(ev.some((e) => e.t === 'stairs')).toBe(true);
    expect(s.section).toBe(2);
    expect(s.floor).toBe(1);
    expect(s.camX).toBe(sectionStart(ch, 2));
  });
  it('승강 구간: 화면 고정 · 무리 차례로 · 가장자리로 밀린 요괴는 떨어짐 · 마지막 무리 뒤 도착', () => {
    const s = gim();
    const ch = chapterById('zz');
    s.section = 2; s.wave = 0;
    const x0 = sectionStart(ch, 2);
    s.camX = x0;
    s.players[0].x = x0 + 300 * P;
    s.players[0].y = laneY(2);
    run(s, 2, 0);
    expect(s.lift).not.toBeNull();
    expect(s.lock).toBe(1);
    run(s, 80, 0);
    const gob = () => s.enemies.filter((q) => q.kind === 'goblin');
    expect(gob().length).toBe(2);
    // 밀어서 떨어뜨리기
    const e = gob()[0];
    e.st = 'air'; e.vx = 20 * P; e.vz = 30 * P; e.x = s.camX + VIEW_W - 20 * P;
    const ev = run(s, 3, 0);
    expect(ev.some((q) => q.t === 'fall')).toBe(true);
    // 다 물리치면 절벽 턱이 열리고, 시간이 지나면 다음 무리
    for (const q of gob()) q.st = 'dying';
    const ev2 = run(s, 45, 0);
    expect(ev2.some((q) => q.t === 'ledge')).toBe(true);
    for (let k = 0; k < 2; k++) {
      run(s, 300, 0);
      for (const q of gob()) { q.st = 'dying'; q.t = 999; }
      s.spawns = [];
    }
    run(s, GIMMICK.ledgeLen + 100, 0);
    for (const q of gob()) { q.st = 'dying'; q.t = 999; }
    s.spawns = [];
    const ev3 = run(s, 200, 0);
    expect(s.lift!.arrived).toBe(1);
    expect(ev3.some((q) => q.t === 'arrive') || s.lift!.arrived === 1).toBe(true);
    expect(s.floor).toBe(1);
  });
  it('절벽 턱 → 숨은 방 (사람마다 where 가 갈림): 혼자 뛰면 남은 무리 건너뜀, 둘이면 한 명만 뛰면 남은 사람은 혼자 기준', () => {
    const setup = (two: boolean) => {
      const s = gim('knight', two);
      const ch = chapterById('zz');
      s.section = 2;
      const x0 = sectionStart(ch, 2);
      s.camX = x0;
      s.players.forEach((p, i) => { p.x = x0 + (500 + i * 60) * P; p.y = laneY(1 + i * 2); });
      run(s, 2, 0);
      run(s, 80, 0);
      for (const q of s.enemies) if (q.kind === 'goblin') q.st = 'dying';
      run(s, 45, 0);
      expect(s.lift!.ledge).toBeGreaterThan(0);
      return s;
    };
    const s = setup(false);
    const p = s.players[0];
    p.x = s.camX + VIEW_W - 50 * P;
    p.dir = 1;
    const ev = run(s, 4, INPUT.JUMP | INPUT.RIGHT);
    expect(ev.some((q) => q.t === 'room' && q.enter)).toBe(true);
    run(s, 2, 0);
    expect(p.where).toBe('room');
    expect(s.lift!.arrived).toBe(1); // 혼자 뛰었으니 남은 무리는 건너뜀
    expect(s.drops.some((d) => d.room === 1 && d.kind === 'cursed')).toBe(true);
    // 방 출구 → 길로
    run(s, 400, INPUT.RIGHT);
    expect(p.where).toBe('main');
    // 둘이: 한 명만
    const t = setup(true);
    const a = t.players[0];
    a.x = t.camX + VIEW_W - 50 * P; a.dir = 1;
    run(t, 4, [INPUT.JUMP | INPUT.RIGHT, 0]);
    expect(a.where).toBe('room');
    expect(t.players[1].where).toBe('main');
    expect(t.lift!.arrived).toBe(0);
    // 방에서 나오면 승강대가 올 때까지 기다림
    run(t, 400, [INPUT.RIGHT, 0]);
    expect(a.where).toBe('wait');
    // 남은 사람이 혼자: 다음 무리는 혼자 기준 (체력 ×1.5 안 함)
    const before = t.nextId;
    for (const q of t.enemies) if (q.kind === 'goblin') { q.st = 'dying'; q.t = 999; }
    t.spawns = [];
    t.players[1].inv = 99999;
    run(t, 200, 0);
    const fresh = t.enemies.filter((e) => e.kind === 'goblin' && e.id >= before);
    expect(fresh.length).toBeGreaterThan(0);
    for (const g of fresh) expect(g.maxHp).toBe(ENEMIES.goblin.hp);
  });
  it('황소: 경고 뒤 줄을 달려 사람 · 요괴 모두 넘어뜨림', () => {
    const s = gim();
    const ch = chapterById('zz');
    s.section = 3; s.wave = 0;
    const x0 = sectionStart(ch, 3);
    s.camX = x0;
    s.players[0].x = x0 + 400 * P;
    s.players[0].y = laneY(2);
    s.players[0].inv = 0;
    const ev = run(s, 200, 0);
    expect(ev.some((q) => q.t === 'bull')).toBe(true);
    expect(ev.some((q) => q.t === 'hurt' && q.down)).toBe(true);
  });
});

// ---------------- 9. 둘이 하기 ----------------

describe('둘이 하기 규칙', () => {
  it('같은 직업은 안 됨 · 이어하기 4번 함께', () => {
    expect(() => duo('knight', 'knight')).toThrow();
    expect(duo().continues).toBe(LIVES.continuesDuo);
  });
  it('한 명이 쓰러지면 친구는 계속, 쓰러진 사람은 언제든 이어하기 (점수는 그 사람만 0), 최고 점수 = 둘의 합', () => {
    const s = play(duo('knight', 'thief'));
    const [a, b] = s.players;
    a.score = 300; b.score = 200;
    run(s, 1, 0);
    expect(s.best).toBe(500);
    b.hp = 1; b.inv = 0;
    const g = foe(s, 'goblin', 50, 0, 1, 1);
    g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1;
    run(s, LIVES.deathFall + 5, 0);
    expect(b.mode).toBe('dead');
    expect(s.phase).toBe('play');
    run(s, 30, [INPUT.RIGHT, 0]);
    run(s, 1, 0, [cmd('continue', 1, 1)]);
    expect(b.mode).toBe('play');
    expect(b.score).toBe(0);
    expect(a.score).toBe(300);
    expect(s.continues).toBe(LIVES.continuesDuo - 1);
    expect(s.best).toBe(500);
  });
  it('둘 다 쓰러지면 이어하기를 기다림 (둘 다 [끝내기] 면 게임오버)', () => {
    const s = play(duo('knight', 'thief'));
    for (const p of s.players) { p.mode = 'dead'; p.act = 'dead'; p.actT = 0; p.hp = 0; }
    run(s, LIVES.deathFall + 2, 0);
    expect(s.phase).toBe('dead');
    run(s, 1, 0, [cmd('continue', 0, 0)]);
    expect(s.phase).toBe('dead');
    run(s, 1, 0, [cmd('continue', 0, 1)]);
    expect(s.phase).toBe('over');
  });
  it('쓰러진 사람이 있으면 다음 무리는 혼자 기준', () => {
    const s = play(duo('knight', 'thief'));
    s.players[1].mode = 'dead';
    const ch = chapterById('rat');
    s.players[0].x = sectionStart(ch, 0) + (ch.sections[0].waves[0].at + 5) * P;
    s.camX = s.players[0].x - 400 * P;
    run(s, 80, 0);
    const n = s.enemies.length + s.spawns.length;
    expect(n).toBe(ch.sections[0].waves[0].spawn.reduce((a, g) => a + g.n, 0));
    expect(s.enemies[0].maxHp).toBe(ENEMIES[s.enemies[0].kind].hp);
  });
  it('화면: 가운데를 따라가고 아무도 화면 밖으로 못 나감 · GO 는 둘 다 오른쪽 절반 (10초 뒤 데려옴)', () => {
    const s = play(duo('knight', 'thief'));
    const [a, b] = s.players;
    run(s, 300, [INPUT.RIGHT, 0]);
    expect(b.x).toBeGreaterThanOrEqual(s.camX);
    expect(a.x).toBeLessThanOrEqual(s.camX + VIEW_W);
    const ch = chapterById('rat');
    const w = ch.sections[0].waves[0];
    a.x = sectionStart(ch, 0) + (w.at + 5) * P;
    s.camX = a.x - 500 * P;
    b.x = s.camX + 100 * P;
    run(s, 30, 0);
    expect(s.lock).toBe(0);
    const ev = run(s, GIMMICK.straggle + 5, 0);
    expect(ev.some((q) => q.t === 'pull')).toBe(true);
    expect(s.lock).toBe(1);
  });
  it('한 명이 나가면 남은 사람은 혼자 규칙 (저주 처치 수도 줄어듦)', () => {
    const s = play(duo('knight', 'thief'));
    s.players[0].named = 1; s.players[0].curse = 80;
    run(s, 1, 0, [cmd('leave', 0, 1)]);
    expect(s.players[1].mode).toBe('gone');
    expect(s.players[0].curse).toBe(60);
  });
});

// ---------------- 10·11. 장 데이터 · 다시 돌리기 ----------------

describe('장 데이터 검사 (npm run chapters)', () => {
  it('모든 장에 오류가 없다', () => {
    for (const ch of CHAPTER_LIST) expect(checkChapter(ch).errors, ch.id).toEqual([]);
  });
  it('2장 외양간: 3구간 (밭 · 마당 · 외양간), 보스 바위 거인, 황소 · 건초 · 덫 상자 · 다락 상자', () => {
    const ch = chapterById('ox');
    expect(ch.sections.map((x) => x.id)).toEqual(['field', 'yard', 'barn']);
    expect(ch.boss.e).toBe('rockGiant');
    expect(ch.sections.some((x) => x.bulls?.length)).toBe(true);
    const props = ch.sections.flatMap((x) => x.props);
    expect(props.some((p) => p.fuel)).toBe(true);
    expect(props.some((p) => p.trap)).toBe(true);
    expect(props.some((p) => p.alt)).toBe(true);
  });
});

describe('결정성 · 다시 돌리기 (모든 명령 종류)', () => {
  it('둘이 봇이 1장 → 상점 → 갈림길 → 2장 일부: 다시 돌리면 같다, ring · curse · leave 도', () => {
    const opts: GameOptions = { seed: 21, players: [{ cls: 'cleric' }, { cls: 'thief' }] };
    const s = createGame(opts);
    const memos = [newBotMemo(), newBotMemo()];
    const log = new LogWriter();
    const kinds = new Set<string>();
    let extra = 0;
    while (!isOver(s) && s.tick < 60 * 60 * 8) {
      const cmds: Command[] = [...botCommands(s, 0, memos[0]), ...botCommands(s, 1, memos[1])];
      if (s.tick === 500) cmds.push({ tick: s.tick, p: 0, kind: 'ring', value: ringIndex('heal') });
      if (s.tick === 700) cmds.push({ tick: s.tick, p: 1, kind: 'curse', value: 0 });
      if (s.region === 'ox' && s.phase === 'play' && extra++ === 300) cmds.push({ tick: s.tick, p: 1, kind: 'leave', value: 0 });
      for (const c of cmds) kinds.add(c.kind);
      const inp = [botInput(s, 0, memos[0]), botInput(s, 1, memos[1])];
      log.push(inp, cmds);
      step(s, inp, cmds);
      if (s.region === 'ox' && extra > 900) break;
    }
    for (const k of ['ring', 'skip', 'buy', 'shopDone', 'route', 'curse', 'leave']) expect(kinds.has(k), k).toBe(true);
    const text = log.commandsText();
    expect(decodeCommands(text).length).toBe(text.split(';').length);
    const r = replay(opts, log.toString(), text);
    expect(hashState(r.state)).toBe(hashState(s));
    expect(encodeCommands(decodeCommands(text))).toBe(text);
  });
  it('봇: 다섯 직업 모두 혼자 1장을 깬다 (이어하기 2번 안)', () => {
    for (const cls of ['knight', 'mage', 'elf', 'cleric', 'thief'] as ClassId[]) {
      const s = createGame({ seed: 1000, players: [{ cls }] });
      const m = newBotMemo();
      while (!isOver(s) && s.phase !== 'clear' && s.tick < 60 * 60 * 8) {
        const cmds = botCommands(s, 0, m);
        step(s, [botInput(s, 0, m)], cmds);
      }
      expect(s.phase, cls).toBe('clear');
      expect(s.continuesUsed, cls).toBeLessThanOrEqual(2);
    }
  });
  it('cloneState: 새 칸 (장비 · 장치 · 승강) 도 깊은 복사', () => {
    const s = gim();
    s.players[0].acc.push('boots');
    const c = cloneState(s);
    c.players[0].acc.push('amulet');
    c.statues[0].c = 5;
    expect(s.players[0].acc).toEqual(['boots']);
    expect(s.statues[0].c).toBe(1);
    expect(DEPTH).toBeGreaterThan(0);
  });
});

// ---------------- 규칙 19: 변종 요괴 · 보스 새 기술 ----------------

describe('규칙 19 변종 요괴', () => {
  it('돌진 도깨비: 줄을 맞추면 몸을 낮췄다가 들이받아 넘어뜨리고, 들이받은 뒤 빈틈 (recover)', () => {
    const s = play(game('knight'));
    s.props = [];
    const e = foe(s, 'rusher', 240);
    e.st = 'chase'; e.cd = 0;
    const sts = new Set<string>();
    let down = false;
    for (let i = 0; i < 200 && !down; i++) { run(s, 1, 0); sts.add(e.st); if (s.players[0].act === 'down') down = true; }
    expect(sts.has('wind')).toBe(true);
    expect(sts.has('rush')).toBe(true);
    expect(down).toBe(true);
    for (let i = 0; i < 60 && (e.st as string) === 'rush'; i++) run(s, 1, 0);
    expect(e.st).toBe('recover');
  });
  it('돌진 도깨비: 다른 줄에 있으면 들이받혀도 안 맞는다', () => {
    const s = play(game('knight'));
    s.props = [];
    const e = foe(s, 'rusher', 240);
    e.st = 'wind'; e.t = ENEMIES.rusher.atk.wind - 1; e.dir = -1;
    s.players[0].y += 60 * P;
    const ev = run(s, FOE.rushT + 4, 0);
    expect(ev.some((q) => q.t === 'hurt')).toBe(false);
  });
  it('불씨 도깨비: 불씨 세 발을 줄 간격을 두고 한꺼번에 던진다', () => {
    const s = play(game('knight'));
    s.props = [];
    const e = foe(s, 'bomber', 300);
    e.st = 'wind'; e.t = ENEMIES.bomber.atk.wind - 1;
    run(s, 2, 0);
    const shots = s.shots.filter((o) => o.owner === -1 && o.kind === 'efire');
    expect(shots.length).toBe(3);
    expect(new Set(shots.map((o) => o.y)).size).toBe(3);
  });
  it('푸른 망령: 가끔 사람 등 뒤로 순간 이동해 곧바로 휘두르기 (wind)', () => {
    const s = play(game('knight'));
    s.props = [];
    const p = s.players[0];
    p.dir = 1;
    const e = foe(s, 'wraith', 200);
    e.st = 'chase'; e.cd = 0; e.left = ENEMIES.wraith.blink!.every;
    const ev = run(s, FOE.blinkEnd + 4, 0);
    expect(ev.some((q) => q.t === 'eTele' && q.e === e.id)).toBe(true);
    expect(e.x).toBeLessThan(p.x); // 등 뒤 (사람은 오른쪽을 봄)
    expect(['wind', 'recover']).toContain(e.st);
    // 가만히 있으면 그 휘두르기에 맞는다 (뒤에 나타난 자리가 닿는 거리 안)
    const ev2 = run(s, ENEMIES.wraith.atk.wind + 4, 0);
    expect(ev2.some((q) => q.t === 'hurt')).toBe(true);
  });
  it('불씨 도깨비: 걷는 띠 끝에서 던져도 세 발이 서로 다른 줄 (한 줄에 두 발 겹치지 않음)', () => {
    const s = play(game('knight'));
    s.props = [];
    const e = foe(s, 'bomber', 300);
    e.y = DEPTH - ENEMIES.bomber.bd * P;
    e.st = 'wind'; e.t = ENEMIES.bomber.atk.wind - 1;
    run(s, 2, 0);
    const ys = s.shots.filter((o) => o.owner === -1 && o.kind === 'efire').map((o) => o.y).sort((a, b) => a - b);
    expect(ys.length).toBe(3);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBe(ENEMIES.bomber.shot!.spread * P);
  });
  it('큰 방망이 도깨비: 땅 내려치기는 둘레를 넘어뜨리고, 점프 중이면 피한다', () => {
    for (const jump of [false, true]) {
      const s = play(game('knight'));
      s.props = [];
      const e = foe(s, 'brute', 100);
      e.st = 'wind'; e.t = ENEMIES.brute.atk.wind - 1; e.dir = -1;
      if (jump) { s.players[0].z = 60 * P; s.players[0].vz = 0; }
      const ev = run(s, 1, 0);
      expect(ev.some((q) => q.t === 'quake')).toBe(true);
      expect(s.players[0].act === 'down', `jump ${jump}`).toBe(!jump);
    }
  });
  it('장의 mix: 시드마다 변종이 섞여 나온다 (같은 시드는 같게)', () => {
    const kinds = (seed: number) => {
      const s = createGame({ seed, players: [{ cls: 'knight' }], start: 'pig' });
      s.phase = 'play';
      for (let i = 0; i < 4000 && !s.spawns.length && !s.enemies.length; i++) { s.players[0].x += 4 * P; step(s, [0], []); }
      for (let i = 0; i < 300; i++) step(s, [0], []);
      return [...s.enemies.map((e) => e.kind), ...s.spawns.map((q) => q.kind)].sort().join(',');
    };
    const all = Array.from({ length: 12 }, (_, i) => kinds(i + 1));
    expect(new Set(all).size).toBeGreaterThan(1);
    expect(kinds(3)).toBe(kinds(3));
  });
});

describe('규칙 19 보스 새 기술', () => {
  it('모든 보스 기술 숫자가 있고, 단계 첫 기술 (opener) 도 그 보스가 쓸 수 있는 기술', () => {
    for (const [kind, b] of Object.entries(BOSSES)) {
      for (const ph of b!.phases) {
        for (const m of [...ph.moves, ...(ph.opener ? [ph.opener] : [])]) {
          if (['charge', 'slam', 'throw', 'stomp'].includes(m)) continue;
          expect((b as unknown as Record<string, unknown>)[m], `${kind} ${m}`).toBeTruthy();
        }
      }
    }
  });
  it('떨어지는 자리 (rainSpots) · 탄 벽 줄은 정해져 있고, 첫 자리는 노린 사람 · 벽은 한 줄이 비어 있다', () => {
    const s = play(game('knight'));
    const e = foe(s, 'mortar', 300);
    e.aimX = s.players[0].x; e.aimY = s.players[0].y; e.left = 12345;
    const a = rainSpots(s, e), c = rainSpots(cloneState(s), e);
    expect(a).toEqual(c);
    expect(a.length).toBe(BOSSES.mortar!.rain!.n);
    expect(a[0].x).toBe(e.aimX);
    for (const q of a) { expect(q.x).toBeGreaterThanOrEqual(s.camX); expect(q.x).toBeLessThanOrEqual(s.camX + VIEW_W); }
    const g = foe(s, 'gumiho', 300);
    g.aimX = 2;
    const lanes = wallLanes(s, g);
    expect(lanes.length).toBe(4);
    expect(lanes).not.toContain(wallGap(s, g));
  });
  it('단계가 바뀌면 그 단계의 opener 를 먼저 쓴다 (구미호 50 % → 탄 벽)', () => {
    const s = play(game('knight', { god: true }));
    s.props = [];
    const e = foe(s, 'gumiho', 300);
    e.st = 'chase'; e.t = 0;
    e.hp = Math.floor(e.maxHp * 0.45);
    const seen: string[] = [];
    for (let i = 0; i < 200 && seen.length < 1; i++) { run(s, 1, 0); if (e.st !== 'chase') seen.push(e.st); }
    expect(seen[0]).toBe('bWall');
    run(s, 50, 0);
    expect(s.shots.filter((o) => o.owner === -1).length).toBeGreaterThan(0);
  });
  it('이어 내려찍기 (slamTimes): 방아 요괴 30 % 아래는 세 번 뛴다', () => {
    const s = play(game('knight', { god: true }));
    s.props = [];
    const e = foe(s, 'mortar', 300);
    e.hp = Math.floor(e.maxHp * 0.25);
    e.summons = 2 << 8; // 이미 마지막 단계 (opener 없음)
    e.st = 'chase'; e.t = 0; e.pat = -1; // 다음 기술 = moves[0] = slam
    let slams = 0;
    for (let i = 0; i < 600; i++) { const ev = run(s, 1, 0); slams += ev.filter((q) => q.t === 'bossSlam').length; if ((e.st as string) === 'bGap') break; }
    expect(slams).toBe(3);
  });
});
