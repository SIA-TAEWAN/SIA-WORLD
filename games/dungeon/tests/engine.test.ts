import { describe, expect, it } from 'vitest';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import {
  CHAPTERS, CLASSES, COMBAT, DEPTH, ENEMIES, INPUT, LIMITS, LIVES, LogWriter, P, RING_KINDS, SPELL, cloneState, createGame, decodeCommands,
  encodeCommands, hashState, laneY, replay, sectionStart, step,
  type ClassId, type Command, type Enemy, type EnemyKind, type GameEvent, type GameState,
} from '../src/rules.ts';

const solo = (cls: ClassId = 'knight', seed = 7, lv = 1) => createGame({ seed, players: [{ cls }], lv });
/** 들어가기 대사를 건너뛰고 바로 */
const play = (s: GameState) => { s.phase = 'play'; s.phaseT = 0; return s; };
const run = (s: GameState, n: number, inp = 0, cmds: Command[] = []) => {
  const ev: GameEvent[] = [];
  for (let i = 0; i < n; i++) { step(s, [inp], i === 0 ? cmds : []); ev.push(...s.events); }
  return ev;
};
/** 요괴 하나를 사람 앞에 놓는다 */
function foe(s: GameState, kind: EnemyKind, dxPx: number, dyPx = 0, alert = 1): Enemy {
  const p = s.players[0];
  const d = ENEMIES[kind];
  const e: Enemy = {
    id: s.nextId++, kind, x: p.x + dxPx * P, y: p.y + dyPx * P, z: 0, vz: 0, vx: 0, dir: dxPx >= 0 ? -1 : 1, hp: d.hp, maxHp: d.hp, st: 'idle', t: 0, cd: 999,
    alert, target: 0, postX: p.x + dxPx * P, postY: p.y + dyPx * P, juggle: 0, hitT: -1, stagAcc: 0, stagCd: 0, aimX: 0, aimY: 0, pat: 0, left: 0, summons: 0, life: 0, noReward: 0,
    weak: 0, hold: 0, revived: 0, wave: -1, blockT: -99,
  };
  s.enemies.push(e);
  s.lock = 1; // 무리와 싸우는 중처럼 (다음 무리가 나오지 않게)
  return e;
}
/** 봇으로 장 끝까지 (기록도 같이) */
function botRun(seed: number, cls: ClassId = 'knight', maxTicks = 60 * 60 * 12) {
  const opts = { seed, players: [{ cls }] };
  const s = createGame(opts);
  const memo = newBotMemo();
  const log = new LogWriter();
  while (s.phase !== 'over' && s.phase !== 'clear' && s.tick < maxTicks) {
    const cmds: Command[] = botCommands(s, 0, memo);
    const inp = [botInput(s, 0, memo)];
    log.push(inp, cmds);
    step(s, inp, cmds);
  }
  return { s, log, opts };
}

describe('장 데이터', () => {
  it('1장: 2구간 · 무리 3개씩 · 한 화면 요괴 10마리 한도 (둘이 하기 +30% 뒤에도)', () => {
    const ch = CHAPTERS[0];
    expect(ch.sections.length).toBe(2);
    for (const sec of ch.sections) {
      expect(sec.waves.length).toBe(3);
      for (const w of sec.waves) {
        expect(w.at).toBeLessThan(sec.length);
        const n = w.spawn.reduce((a, g) => a + Math.ceil(g.n * 1.3), 0);
        expect(n).toBeLessThanOrEqual(LIMITS.enemies);
        for (const g of w.spawn) expect(ENEMIES[g.e]).toBeTruthy();
      }
      for (const pr of sec.props) { expect(pr.x).toBeLessThan(sec.length); expect(pr.y).toBeGreaterThanOrEqual(0); expect(pr.y).toBeLessThanOrEqual(4); }
    }
    expect(ch.boss.e).toBe('bigWisp');
  });
});

describe('결정성 · 다시 돌리기', () => {
  it('같은 시드 + 같은 입력 → 같은 해시, 다른 시드는 (떨어뜨리는 것이 달라) 대개 다름', () => {
    const a = botRun(11, 'knight', 6000).s;
    const b = botRun(11, 'knight', 6000).s;
    expect(hashState(a)).toBe(hashState(b));
  });
  it('기록을 처음부터 다시 돌리면 실제로 한 판과 같다 (명령 포함)', () => {
    const { s, log, opts } = botRun(3);
    expect(['clear', 'over']).toContain(s.phase);
    const r = replay(opts, log.toString(), log.commandsText());
    expect(hashState(r.state)).toBe(hashState(s));
    expect(r.result.best).toBe(s.best);
  });
  it('cloneState 는 깊은 복사: 복사본을 돌려도 원래 상태는 그대로', () => {
    const s = play(solo());
    run(s, 30, INPUT.RIGHT);
    const h = hashState(s);
    const c = cloneState(s);
    run(c, 40, INPUT.ATTACK);
    expect(hashState(s)).toBe(h);
    // 같은 곳에서 같은 입력이면 복사본과 원본이 같은 결과
    const c2 = cloneState(s);
    run(s, 50, INPUT.ATTACK | INPUT.DOWN);
    run(c2, 50, INPUT.ATTACK | INPUT.DOWN);
    expect(hashState(c2)).toBe(hashState(s));
  });
  it('명령 글자 왕복', () => {
    const cmds: Command[] = [{ tick: 5, p: 0, kind: 'ring', value: 2 }, { tick: 900, p: 1, kind: 'continue', value: 1 }, { tick: 901, p: 0, kind: 'skip', value: 0 }];
    expect(decodeCommands(encodeCommands(cmds))).toEqual(cmds);
    expect(() => decodeCommands('zz.0.hack.1')).toThrow();
  });
  it('봇 기사는 1장을 깬다 (이어하기 2번 안)', () => {
    const { s } = botRun(1000);
    expect(s.phase).toBe('clear');
    expect(s.continuesUsed).toBeLessThanOrEqual(2);
    expect(s.players[0].lv).toBeGreaterThanOrEqual(3);
  });
});

describe('콤보 · 동작', () => {
  it('⚔️ 를 누르고 있으면 1타 27틱 → 2타 27틱 → 3타 36틱 → 0.2초 쉬고 다시 1타', () => {
    const s = play(solo());
    const swings: number[] = [];
    for (let i = 0; i < 140; i++) {
      step(s, [INPUT.ATTACK]);
      for (const e of s.events) if (e.t === 'swing') swings.push(s.tick);
    }
    const [k] = CLASSES.knight.combo;
    expect(swings.length).toBeGreaterThanOrEqual(4);
    expect(swings[1] - swings[0]).toBe(k.len);
    expect(swings[2] - swings[1]).toBe(CLASSES.knight.combo[1].len);
    expect(swings[3] - swings[2]).toBeGreaterThanOrEqual(CLASSES.knight.combo[2].len + CLASSES.knight.comboRest);
  });
  it('연타로 눌러도 누르고 있을 때보다 빠르지 않다', () => {
    const s = play(solo());
    let n = 0;
    for (let i = 0; i < 120; i++) { step(s, [i % 2 ? INPUT.ATTACK : 0]); n += s.events.filter((e) => e.t === 'swing').length; }
    expect(n).toBeLessThanOrEqual(4);
  });
  it('3타는 요괴를 넘어뜨리고, 넘어진 요괴는 일어날 때까지 맞지 않는다', () => {
    const s = play(solo());
    const e = foe(s, 'goblin', 70);
    e.hp = 999; e.maxHp = 999;
    run(s, 92, INPUT.ATTACK);
    expect(['air', 'down']).toContain(e.st);
    run(s, 30, 0);
    expect(e.st).toBe('down');
    const hp = e.hp;
    s.players[0].dir = 1;
    run(s, 30, INPUT.ATTACK);
    expect(e.hp).toBe(hp);
  });
  it('콤보 중 ⤴️ = 올려치기, ⚔️+⤴️ 같이 = 메가크래시 (체력 5% 소모)', () => {
    const s = play(solo());
    run(s, 5, INPUT.ATTACK);
    const ev = run(s, 2, INPUT.ATTACK | INPUT.JUMP);
    expect(s.players[0].act).toBe('upper');
    expect(ev.some((e) => e.t === 'mega')).toBe(false);
    const t = play(solo());
    const hp = t.players[0].hp;
    const ev2 = run(t, 1, INPUT.ATTACK | INPUT.JUMP);
    expect(ev2.some((e) => e.t === 'mega')).toBe(true);
    expect(t.players[0].hp).toBe(hp - Math.ceil(hp * 5 / 100));
  });
  it('올려치기는 한 동작: 띄움 → 따라 뛰어오름 → 내려찍어 꽂음 → 착지 (규칙 12)', () => {
    for (const cls of Object.keys(CLASSES) as ClassId[]) {
      const s = play(solo(cls));
      const p = s.players[0];
      const e = foe(s, 'goblin', 50);
      e.hp = 999; e.maxHp = 999;
      run(s, 5, INPUT.ATTACK);
      run(s, 1, INPUT.ATTACK | INPUT.JUMP);
      expect(p.act).toBe('upper');
      const hp0 = e.hp;
      // ⤴️ 한 번 뒤로는 아무것도 누르지 않는다
      const acts: string[] = [];
      const kinds: string[] = [];
      let topZ = 0, spikedAir = false, eTop = 0;
      for (let i = 0; i < 90 && !(acts.includes('land') && p.act === 'none'); i++) {
        step(s, [0]);
        for (const ev of s.events) if (ev.t === 'hit' && ev.e === e.id) kinds.push(ev.kind);
        if (acts[acts.length - 1] !== p.act) acts.push(p.act);
        topZ = Math.max(topZ, p.z);
        eTop = Math.max(eTop, e.z);
        if (p.act === 'downAtk' && e.st === 'air' && e.vz < 0 && e.juggle >= COMBAT.juggleMax) spikedAir = true;
      }
      expect(acts, cls).toEqual(['upper', 'downAtk', 'land', 'none']);
      expect(topZ, cls).toBeGreaterThan(50 * P);
      expect(eTop, cls).toBeGreaterThan(50 * P);
      expect(spikedAir, cls).toBe(true);
      expect(p.z).toBe(0);
      // 올려치기 + 내려찍기 두 번 맞고 (착지 충격파는 같은 요괴를 또 때리지 않는다) 넘어져 있다
      expect(kinds, cls).toEqual(['upper', 'downAtk']);
      expect(e.hp, cls).toBeLessThan(hp0);
      expect(['down', 'getup']).toContain(e.st);
    }
  });
  it('올려치기가 헛쳐도 내려찍기까지 이어지고, 착지 충격파가 둘레 요괴를 넘어뜨린다', () => {
    const s = play(solo());
    const p = s.players[0];
    // 등 뒤 가까이 (휘두르기에는 안 맞고 착지 범위 안)
    const e = foe(s, 'goblin', -60);
    e.hp = 999; e.maxHp = 999;
    run(s, 5, INPUT.ATTACK);
    run(s, 1, INPUT.ATTACK | INPUT.JUMP);
    const hp0 = e.hp;
    const acts: string[] = [];
    for (let i = 0; i < 90 && !(acts.includes('land') && p.act === 'none'); i++) { step(s, [0]); if (acts[acts.length - 1] !== p.act) acts.push(p.act); }
    expect(acts).toEqual(['upper', 'downAtk', 'land', 'none']);
    expect(e.hp).toBeLessThan(hp0);
    expect(['air', 'down', 'getup']).toContain(e.st);
  });
  it('공격을 시작하면 앞쪽 가까운 요괴 깊이 쪽으로 끌려간다', () => {
    const s = play(solo());
    const p = s.players[0];
    const e = foe(s, 'goblin', 80, 25);
    const y0 = p.y;
    run(s, 1, INPUT.ATTACK);
    expect(p.y).toBeGreaterThan(y0);
    expect(Math.abs(e.y - p.y)).toBeLessThanOrEqual(COMBAT.tol * P);
  });
  it('마법사 대시 = 순간 이동 (요괴를 지나간다)', () => {
    const s = play(solo('mage'));
    const p = s.players[0];
    foe(s, 'goblin', 60);
    const x0 = p.x;
    run(s, 1, INPUT.DASH | INPUT.RIGHT);
    run(s, 20, 0);
    expect(p.x - x0).toBeGreaterThan(100 * P);
  });
});

describe('몸 겹침 없음', () => {
  it('요괴에게 걸어가면 몸 칸에서 멈춘다', () => {
    const s = play(solo());
    const p = s.players[0];
    const e = foe(s, 'goblin', 100);
    e.st = 'hurt'; e.t = -9999; // 가만히
    run(s, 80, INPUT.RIGHT);
    expect(e.x - p.x).toBeGreaterThanOrEqual((ENEMIES.goblin.bw + 20) * P - 2 * P);
  });
  it('요괴끼리도 한 점에 뭉치지 않는다', () => {
    const s = play(solo());
    const a = foe(s, 'goblin', 200), b = foe(s, 'goblin', 205), c = foe(s, 'goblin', 210);
    a.cd = b.cd = c.cd = 0;
    run(s, 200, 0);
    const es = [a, b, c].filter((e) => e.st !== 'down' && e.st !== 'dying' && e.st !== 'air');
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const overlap = Math.abs(es[i].x - es[j].x) < 36 * P - 4 * P && Math.abs(es[i].y - es[j].y) < 18 * P - 4 * P;
      expect(overlap).toBe(false);
    }
  });
});

describe('주문 · 화면 멈춤', () => {
  it('준비 16틱 → 60틱 멈춤 (요괴도 멈춤) → 풀릴 때 효과 (마법 화살은 날아가 꽂힐 때 피해, 규칙 14) → 90틱 주문 금지', () => {
    const s = play(solo('mage'));
    const p = s.players[0];
    const arrow = RING_KINDS.indexOf('arrow');
    expect(p.ring[arrow]).toBe(1);
    p.sel = arrow;
    const e = foe(s, 'goblin', 300, 0, 1);
    e.cd = 0;
    run(s, 1, INPUT.ITEM);
    run(s, SPELL.windup - 1, 0);
    expect(s.freeze).toBeNull();
    run(s, 1, 0);
    expect(s.freeze).not.toBeNull();
    expect(p.ring[arrow]).toBe(0);
    const ex = e.x;
    const ev = run(s, SPELL.freeze - 1, INPUT.RIGHT);
    expect(e.x).toBe(ex);
    expect(ev.some((q) => q.t === 'spell')).toBe(false);
    const ev2 = run(s, 1, 0);
    expect(ev2.some((q) => q.t === 'spell')).toBe(true);
    expect(s.spellLock).toBe(SPELL.lockout);
    // 풀리는 순간에는 아직 안 맞음 → 첫 화살이 꽂히는 틱에 피해
    expect(e.hp).toBe(ENEMIES.goblin.hp);
    e.cd = 9999;
    run(s, SPELL.arrow.hitT, 0);
    expect(e.hp).toBeLessThan(ENEMIES.goblin.hp);
  });
  it('저주받은 무기의 체력 깎임은 시전자가 살아 있을 때만 — 쓰러진 뒤 날아가던 주문이 닿아도 체력 0 그대로 (규칙 16)', () => {
    const hitMany = (mode: 'play' | 'dead') => {
      // 둘이 하기: 한 사람이 쓰러져도 판은 'play' 로 이어진다
      const s = play(createGame({ seed: 7, players: [{ cls: 'mage' }, { cls: 'knight' }] }));
      const p = s.players[0];
      p.named = 1;
      p.mode = mode;
      if (mode === 'dead') p.hp = 0;
      const hp0 = p.hp;
      const e = foe(s, 'goblin', 300, 0, 1);
      for (let i = 0; i < 200; i++) {
        e.hp = 1_000_000; e.st = 'idle';
        s.spellHits.push({ t: 1, p: 0, spell: 'arrow', dmg: 1, e: e.id, x: e.x, y: e.y, i: 0, srcX: p.x } as GameState['spellHits'][number]);
        e.cd = 9999;
        step(s, [0, 0], []);
        expect(s.phase).toBe('play');
      }
      return { hp0, hp: p.hp };
    };
    const dead = hitMany('dead');
    expect(dead.hp).toBe(0);
    const alive = hitMany('play');
    expect(alive.hp).toBeLessThan(alive.hp0);
  });
  it('걸어 들어오는 요괴 (enter) 도 맞는다 — 위에서 떨어지는 중에는 안 맞음 (규칙 17)', () => {
    const swing = (z: number) => {
      const s = play(solo('knight'));
      const e = foe(s, 'goblin', 50);
      e.st = 'enter'; e.z = z * P; e.hp = e.maxHp = 1_000_000;
      e.postX = e.x + 400 * P; // 아직 제자리에 못 옴
      const ev = [...run(s, 1, INPUT.ATTACK), ...run(s, 30)];
      return ev.some((q) => q.t === 'hit' && q.e === e.id);
    };
    expect(swing(0)).toBe(true);
    expect(swing(320)).toBe(false);
  });
  it('준비 중에 맞으면 주문은 취소되고 횟수는 그대로', () => {
    const s = play(solo('mage'));
    const p = s.players[0];
    p.sel = RING_KINDS.indexOf('arrow');
    run(s, 1, INPUT.ITEM);
    const g = foe(s, 'goblin', 50);
    g.dir = -1; g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1;
    run(s, 20, 0);
    expect(s.freeze).toBeNull();
    expect(p.ring[RING_KINDS.indexOf('arrow')]).toBe(1);
  });
  it('화염구는 4레벨부터 (마법사)', () => {
    expect(solo('mage', 1, 1).players[0].ring[RING_KINDS.indexOf('fireball')]).toBe(0);
    expect(solo('mage', 1, 4).players[0].ring[RING_KINDS.indexOf('fireball')]).toBe(1);
  });
});

describe('요괴 인식 · 맞는 규칙', () => {
  it('졸개는 가까이 가야 덤비고, 맞으면 알아본다', () => {
    const s = play(solo());
    const e = foe(s, 'goblin', 600, 0, 0);
    run(s, 30, 0);
    expect(e.alert).toBe(0);
    s.players[0].x = e.x - 200 * P;
    run(s, 2, 0);
    expect(e.alert).toBe(1);
  });
  it('20초 동안 아무 요괴도 안 맞으면 남은 요괴가 모두 알아본다', () => {
    const s = play(solo());
    const e = foe(s, 'goblin', 700, 0, 0);
    s.players[0].x -= 0;
    run(s, COMBAT.wakeAll + 2, 0);
    expect(e.alert).toBe(1);
  });
  it('사람은 연속 3대에 넘어지고, 일어난 뒤 잠깐 무적', () => {
    const s = play(solo());
    const p = s.players[0];
    const g = foe(s, 'goblin', 50);
    let downs = 0;
    for (let i = 0; i < 3; i++) {
      g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1; g.x = p.x + 50 * P; g.y = p.y;
      const ev = run(s, 1, 0);
      downs += ev.filter((q) => q.t === 'hurt' && q.down).length;
      if (i < 2) run(s, 5, 0);
    }
    expect(downs).toBe(1);
    expect(p.act).toBe('down');
    run(s, COMBAT.downLen + COMBAT.getupLen + 2, 0);
    expect(p.inv).toBeGreaterThan(0);
  });
});

describe('이어하기', () => {
  it('혼자: 쓰러지면 멈추고 [이어하기] → 체력 가득 · 점수 0 · 횟수 -1, 다 쓰면 게임오버', () => {
    const s = play(solo());
    const p = s.players[0];
    p.score = 500;
    s.best = 500;
    for (let k = 0; k < LIVES.continuesSolo; k++) {
      p.hp = 1;
      const g = foe(s, 'goblin', 50);
      g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1; g.x = p.x + 50 * P; g.y = p.y; p.inv = 0; p.act = 'none';
      run(s, LIVES.deathFall + 3, 0);
      expect(s.phase).toBe('dead');
      const before = s.tick;
      run(s, 30, INPUT.RIGHT);
      expect(p.x).toBeGreaterThan(0);
      expect(s.tick - before).toBe(30);
      run(s, 1, 0, [{ tick: s.tick, p: 0, kind: 'continue', value: 1 }]);
      expect(s.phase).toBe('play');
      expect(p.hp).toBe(p.maxHp);
      expect(p.score).toBe(0);
      s.enemies = [];
    }
    expect(s.continues).toBe(0);
    expect(s.best).toBe(500);
    p.hp = 1; p.inv = 0; p.act = 'none';
    const g = foe(s, 'goblin', 50);
    g.st = 'wind'; g.t = ENEMIES.goblin.atk.wind - 1; g.dir = -1; g.x = p.x + 50 * P; g.y = p.y;
    run(s, LIVES.deathFall + 3, 0);
    expect(s.phase).toBe('over');
  });
});

describe('구간 · 보스', () => {
  it('구간 1 첫 무리 자리에 오면 화면이 멈추고 졸개 2마리가 나온다', () => {
    const s = play(solo());
    const ch = CHAPTERS[0];
    s.players[0].x = sectionStart(ch, 0) + (ch.sections[0].waves[0].at + 5) * P;
    s.players[0].y = laneY(2);
    s.camX = s.players[0].x - 400 * P;
    run(s, 80, 0);
    expect(s.lock).toBe(1);
    expect(s.enemies.filter((e) => e.kind === 'goblin').length).toBe(2);
    expect(s.players[0].y).toBeLessThanOrEqual(DEPTH);
  });
  it('보스는 피해가 8% 쌓일 때만 굳는다', () => {
    const s = play(solo());
    const b = foe(s, 'bigWisp', 140);
    b.st = 'chase'; b.t = 0;
    const ev: GameEvent[] = [];
    for (let i = 0; i < 400 && b.hp > b.maxHp * 0.8; i++) { step(s, [INPUT.ATTACK]); ev.push(...s.events); b.st = b.st === 'bStag' ? 'bStag' : 'chase'; b.t = 0; b.x = s.players[0].x + 140 * P; b.y = s.players[0].y; s.players[0].hp = 100; }
    const stag = ev.filter((q) => q.t === 'stagger').length;
    const dealt = b.maxHp - b.hp;
    expect(stag).toBeGreaterThan(0);
    expect(stag).toBeLessThanOrEqual(Math.ceil(dealt / (b.maxHp * 0.08)));
  });
});
