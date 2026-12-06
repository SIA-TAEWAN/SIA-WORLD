/**
 * 시아던전 규칙 엔진 (화면 · 서버 공용, 1인 · 2인 같은 엔진).
 *
 *   const s = createGame({ seed, players: [{ cls: 'knight' }] });
 *   step(s, [input1P, input2P?], commands?);   // 1틱 (1/60초). s 를 그 자리에서 바꾸고 s 를 돌려준다
 *
 * 입력은 사람마다 11비트 (config.ts INPUT). 명령(링 · 이어하기 · 건너뛰기 · 상점 · 갈림길 · 저주 무기 · 나가기)은
 * 이 틱의 step 앞에서 적용한다. 모든 계산은 정수. 상태는 숫자 · 짧은 글자 · 배열뿐 (cloneState — 둘이 하기 롤백).
 *
 * 파일 나눔: core.ts (몸 칸 · 맞히기 · 맞기 · 장비 · 경험치) · hero.ts (사람) · foes.ts (요괴 · 보스) ·
 * magic.ts (주문 · 아이템 · 투사체) · stage.ts (구간 · 장치 · 무리 · 화면) · 이 파일 (만들기 · 명령 · 한 틱 · 장 사이 흐름).
 */
import {
  CLASSES, DUNGEON_RULES, EQUIP, INPUT, KIT_AT_CHAPTER, LIVES, LV_AT_CHAPTER, MAX_LV, P, RING_KINDS, SCORE, SHOP, SHOP_RULES, ringItemOf, GIMMICK, XP_AT,
  clamp, idiv, ringIndex, type ClassId,
} from './config.ts';
import { randInt, seedState } from './rng.ts';
import { CHAPTER_COUNT, ROUTES, chapterById, hasChapter } from './chapters/index.ts';
import { endingOf } from './chapters/endings.ts';
import {
  active, alive, bdef, chapterOf, clampHero, duoNow, emit, fixSel, gainXp, giveItem, isBoss, ringRoom, laneOf, makeHoly, maxHpOf, refillSpells, revive, separate,
  setAct, spellMax, tip,
} from './core.ts';
import { heroStep, dropStep } from './hero.ts';
import { enemyStep } from './foes.ts';
import { resolveSpell, shotStep, spellHitStep } from './magic.ts';
import { cameraStep, enterBoss, hazardStep, placeProps, roomStep, sectionStep, spawnBoss, spawnStep, takeStairs } from './stage.ts';
import type { Command, GameState, Hero } from './types.ts';

export interface GameOptions {
  seed: number;
  players: { cls: ClassId }[];
  /** 시작 지역 id (?ch= 시험용, 기본 'rat'). 1장이 아니면 그 장 목표 레벨 · 금화 · 장비를 채워 시작 */
  start?: string;
  /** 시작 레벨 (?lv=) */
  lv?: number;
  /** 시작 금화 (?gold=) */
  gold?: number;
  /** 갈림길에서 저절로 고를 지역 (?route=) */
  plan?: string[];
  /** 안 죽음 (?god=1) */
  god?: boolean;
}

// ---------------- 만들기 ----------------

function newHero(idx: number, cls: ClassId, lv: number): Hero {
  const c = CLASSES[cls];
  const ring = RING_KINDS.map(() => 0);
  const h: Hero = {
    idx, cls, x: 0, y: 0, z: 0, vz: 0, dir: 1, hp: 1, maxHp: 1, lv, xp: XP_AT[lv - 1] ?? 0, gold: 0, score: 0, mode: 'play', where: 'main',
    act: 'none', actT: 0, combo: -1, queued: 0, chainT: 999, hitIds: [], comboHits: 0, hits: 0, lastHitT: -999, inv: 0,
    mvx: 0, mvy: 0, guard: 0, jatkUsed: 0, prev: 0, atkEdge: -99, jumpEdge: -99, ring, sel: 0, casting: -1, kills: 0,
    wpn: 0, arm: 0, acc: [], named: 0, curse: 0, feather: 0, feathersBought: 0, conts: 0, haste: 0, bless: 0, holy: 0, spCd: 0, itemCd: 0, manaShield: 0,
    grab: 0, grabBy: 0, shopDone: 0, routePick: -1, giveUp: 0,
  };
  for (const [k, n] of Object.entries(c.start)) h.ring[ringIndex(k as never)] += n ?? 0;
  h.maxHp = h.hp = maxHpOf(h);
  return h;
}

export function createGame(o: GameOptions): GameState {
  const start = o.start && hasChapter(o.start) ? o.start : 'rat';
  const no = chapterById(start).no;
  if (o.players.length === 2 && o.players[0].cls === o.players[1].cls) throw new Error('same class');
  const lv = clamp(o.lv ?? LV_AT_CHAPTER[no - 1] ?? 1, 1, MAX_LV);
  const kit = KIT_AT_CHAPTER[no - 1] ?? KIT_AT_CHAPTER[0];
  const players = o.players.slice(0, 2).map((pl, i) => {
    const h = newHero(i, pl.cls, lv);
    h.gold = o.gold ?? kit.gold;
    h.wpn = kit.wpn;
    h.arm = kit.arm;
    return h;
  });
  const s: GameState = {
    rules: DUNGEON_RULES, seed: o.seed, rng: seedState(o.seed), tick: 0, phase: 'intro', phaseT: 0, chapter: no - 1, region: start, path: [],
    plan: (o.plan ?? []).slice(0, CHAPTER_COUNT), section: 0, wave: 0, lock: 0, go: 0, camX: 0, bossRoom: 0, floor: 0,
    players, enemies: [], shots: [], drops: [], props: [], statues: [], hazards: [], spawns: [], freeze: null, lift: null, solved: 0,
    spellLock: 0, spellHits: [], noHit: 0, straggle: 0, continues: players.length === 2 ? LIVES.continuesDuo : LIVES.continuesSolo, continuesUsed: 0,
    best: 0, chapterT: 0, chapterStart: [], result: null, routeOpts: [], tips: [], won: 0, trueEnd: 0, ending: '', god: o.god ? 1 : 0, duo: players.length,
    nextId: 1, events: [],
  };
  startChapter(s, start);
  s.events = [];
  return s;
}

/** 장 시작: 지역 바꾸기 · 소품 · 주문 다시 채우기 · 체력 채우기 */
function startChapter(s: GameState, id: string) {
  const ch = chapterById(id);
  s.chapter++;
  s.region = id;
  s.path.push(id);
  s.phase = 'intro';
  s.phaseT = 0;
  s.section = 0; s.wave = 0; s.lock = 0; s.go = 0; s.camX = 0; s.bossRoom = 0; s.floor = 0;
  s.enemies = []; s.shots = []; s.drops = []; s.props = []; s.statues = []; s.hazards = []; s.spawns = [];
  s.freeze = null; s.lift = null; s.solved = 0; s.spellLock = 0; s.spellHits = []; s.noHit = 0; s.straggle = 0;
  s.chapterT = 0;
  s.result = null;
  s.routeOpts = [];
  s.chapterStart = [];
  s.players.forEach((p, i) => {
    s.chapterStart.push(p.xp, p.gold);
    p.x = (160 + i * 40) * P;
    p.y = laneOf(ch, 0, s.players.length === 2 ? 1 + i * 2 : 2);
    p.z = 0; p.vz = 0; p.dir = 1; p.where = 'main';
    p.shopDone = 0; p.routePick = -1; p.giveUp = 0;
    p.haste = 0; p.bless = 0; p.holy = 0; p.spCd = 0; p.itemCd = 0; p.grab = 0; p.grabBy = 0;
    p.manaShield = p.cls === 'mage' ? 1 : 0;
    if (p.mode === 'play') { p.hp = p.maxHp; setAct(p, 'none'); }
    refillSpells(s, p);
  });
  placeProps(s, ch);
  emit(s, { t: 'chapter', no: s.chapter, id });
}

/** 가볍게 복사 (둘이 하기 롤백 · 시험) */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    path: s.path.slice(),
    plan: s.plan.slice(),
    players: s.players.map((p) => ({ ...p, ring: p.ring.slice(), hitIds: p.hitIds.slice(), acc: p.acc.slice() })),
    enemies: s.enemies.map((e) => ({ ...e })),
    shots: s.shots.map((o) => ({ ...o, hits: o.hits.slice() })),
    drops: s.drops.map((d) => ({ ...d })),
    props: s.props.map((p) => ({ ...p, items: p.items.slice() })),
    statues: s.statues.map((o) => ({ ...o })),
    hazards: s.hazards.map((h) => ({ ...h, hitE: h.hitE.slice() })),
    spawns: s.spawns.map((o) => ({ ...o })),
    freeze: s.freeze ? { ...s.freeze } : null,
    spellHits: s.spellHits.map((h) => ({ ...h })),
    lift: s.lift ? { ...s.lift } : null,
    result: s.result ? { ...s.result, lv0: s.result.lv0.slice() } : null,
    chapterStart: s.chapterStart.slice(),
    routeOpts: s.routeOpts.slice(),
    tips: s.tips.slice(),
    events: s.events.slice(),
  };
}

// ---------------- 장 사이 흐름 ----------------

function clearChapter(s: GameState) {
  const ch = chapterOf(s);
  s.phase = 'clear';
  s.phaseT = 0;
  const left = ch.targetSec - idiv(s.chapterT, 60);
  const timeBonus = left > 0 ? left * SCORE.timePerSec : 0;
  const lv0 = s.players.map((p) => p.lv);
  for (const p of s.players) {
    if (p.mode === 'gone') continue;
    p.score += SCORE.chapterClear + timeBonus;
    if (s.continuesUsed === 0) p.score += SCORE.noContinue;
    // 공중에서 장이 끝나면 (올려치기 · 점프 중) 땅에 내려 세운다
    if (p.mode === 'play') { p.z = 0; p.vz = 0; setAct(p, 'win'); }
  }
  gainXp(s, ch.clearXp);
  const p0 = s.players[0];
  s.result = {
    xp: p0.xp - (s.chapterStart[0] ?? 0), gold: p0.gold - (s.chapterStart[1] ?? 0), timeBonus, noContinue: s.continuesUsed === 0 ? SCORE.noContinue : 0,
    lv0, sec: idiv(s.chapterT, 60),
  };
  emit(s, { t: 'clear' });
}

function toShop(s: GameState) {
  // 마지막 장 뒤에는 상점 없이 엔딩으로
  if (s.chapter >= CHAPTER_COUNT) { toRoute(s); return; }
  s.phase = 'shop';
  s.phaseT = 0;
  for (const p of s.players) { p.shopDone = p.mode === 'gone' ? 1 : 0; if (p.mode === 'play') setAct(p, 'none'); }
  emit(s, { t: 'shop' });
}

function toRoute(s: GameState) {
  if (s.chapter >= CHAPTER_COUNT) { endRun(s, true); return; }
  const opts = ROUTES[s.chapter] ?? [];
  if (!opts.some(hasChapter)) { endRun(s, false); return; }
  s.phase = 'route';
  s.phaseT = 0;
  s.routeOpts = opts.slice();
  for (const p of s.players) p.routePick = -1;
  emit(s, { t: 'route', options: s.routeOpts });
  // ?route= 시험용: 저절로
  const want = s.plan[s.chapter];
  if (want && opts.includes(want) && hasChapter(want)) goRoute(s, want, false);
  else if (opts.filter(hasChapter).length === 1 && s.plan.length) goRoute(s, opts.find(hasChapter)!, false);
}

function goRoute(s: GameState, id: string, random: boolean) {
  emit(s, { t: 'routed', id, random });
  startChapter(s, id);
}

/** 갈림길: 둘 다 고르면 (같으면 그 길, 다르면 시드 난수) · 10초 지나면 먼저 고른 길 (아무도 안 고르면 난수) */
function routeStep(s: GameState) {
  const live = s.players.filter((p) => p.mode !== 'gone');
  const picks = live.map((p) => p.routePick).filter((v) => v >= 0);
  if (picks.length === live.length && picks.length > 0) {
    if (picks.every((v) => v === picks[0])) goRoute(s, s.routeOpts[picks[0]], false);
    else goRoute(s, s.routeOpts[picks[randInt(s, picks.length)]], true);
    return;
  }
  if (s.phaseT >= GIMMICK.routeTicks) {
    if (picks.length) goRoute(s, s.routeOpts[picks[0]], false);
    else { const av = s.routeOpts.filter(hasChapter); goRoute(s, av[randInt(s, av.length)], true); }
  }
}

function endRun(s: GameState, won: boolean) {
  s.phase = 'end';
  s.phaseT = 0;
  s.won = won ? 1 : 0;
  if (won) s.ending = endingOf(s.path);
  emit(s, { t: 'end', won, ending: s.ending, trueEnd: s.trueEnd === 1 });
}

function gameOver(s: GameState) {
  s.phase = 'over';
  s.phaseT = 0;
  emit(s, { t: 'over' });
}

// ---------------- 명령 ----------------

/** 명령 하나 적용 (이 틱의 step 앞) */
function applyCommand(s: GameState, c: Command) {
  const p = s.players[c.p];
  if (!p || s.phase === 'over' || s.phase === 'end') return;
  switch (c.kind) {
    case 'ring':
      if (c.value >= 0 && c.value < RING_KINDS.length && p.ring[c.value] > 0) p.sel = c.value;
      return;
    case 'skip':
      if (s.phase === 'intro') { s.phase = 'play'; s.phaseT = 0; }
      else if (s.phase === 'clear') toShop(s);
      return;
    case 'continue': {
      // 쓰러진 사람은 언제든 이어하기 (둘이 하기: 친구가 싸우는 중에도) · 0 = 끝내기
      if (p.mode !== 'dead') return;
      if (c.value === 1 && s.continues > 0) {
        s.continues--;
        s.continuesUsed++;
        p.conts++;
        revive(s, p);
        if (s.phase === 'dead') { s.phase = 'play'; s.phaseT = 0; }
        emit(s, { t: 'continue', p: p.idx });
      } else if (c.value === 0) {
        p.giveUp = 1;
        if (s.players.every((q) => q.mode !== 'play' && (q.mode === 'gone' || q.giveUp))) gameOver(s);
      }
      return;
    }
    case 'buy': {
      if (s.phase !== 'shop' || p.mode === 'gone' || p.shopDone) return;
      const it = SHOP[c.value];
      if (!it || p.gold < it.price || s.chapter < it.from) return;
      if (it.code === 'feather' && p.feathersBought >= SHOP_RULES.featherPerRun) return;
      // 링 물건 묶음은 다 들어갈 때만 판다 (칸이 모자라 일부만 받고 값을 다 내지 않게, 규칙 11)
      const ri = ringItemOf(it.code);
      if (ri && ringRoom(p, ri.k) < ri.n) return;
      if (!giveItem(s, p, it.code)) return;
      p.gold -= it.price;
      if (it.code === 'feather') p.feathersBought++;
      emit(s, { t: 'buy', p: p.idx, code: it.code });
      return;
    }
    case 'shopDone':
      if (s.phase === 'shop') p.shopDone = 1;
      return;
    case 'route':
      if (s.phase === 'route' && p.mode !== 'gone' && c.value >= 0 && c.value < s.routeOpts.length && hasChapter(s.routeOpts[c.value])) p.routePick = c.value;
      return;
    case 'curse': {
      // 저주받은 무기: 1 = 집음 (그 직업 무기 +2, 못 바꿈) · 0 = 금화로 (500)
      const d = s.drops.find((q) => q.kind === 'cursed' && Math.abs(q.x - p.x) <= 60 * P && Math.abs(q.y - p.y) <= 40 * P);
      if (!d || p.mode !== 'play' || (p.where === 'room') !== (d.room === 1)) return;
      d.value = -1;
      s.drops = s.drops.filter((q) => q !== d);
      if (c.value === 1 && p.named === 0) {
        p.named = 1;
        p.curse = duoNow(s) ? EQUIP.curseKillsDuo : EQUIP.curseKillsSolo;
        emit(s, { t: 'cursed', p: p.idx });
      } else if (c.value === 1 && p.named === 1) {
        // 이미 저주받았으면 두 번째는 성검이 아님 — 금화
        p.gold += EQUIP.curseGold;
      } else {
        for (const q of s.players) if (q.mode !== 'gone') q.gold += EQUIP.curseGold;
      }
      return;
    }
    case 'leave': {
      // 둘이 하기에서 한 사람이 나감: 남은 사람은 혼자 규칙 (저주 처치 수도 혼자 기준으로 줄임)
      if (s.players.length < 2 || p.mode === 'gone') return;
      p.mode = 'gone';
      p.where = 'main';
      p.shopDone = 1;
      if (p.grabBy) { const g = s.enemies.find((q) => q.id === p.grabBy); if (g) g.st = 'recover'; p.grabBy = 0; }
      emit(s, { t: 'leave', p: p.idx });
      for (const q of s.players) if (q.named === 1) q.curse = Math.max(1, idiv(q.curse * EQUIP.curseKillsSolo, EQUIP.curseKillsDuo));
      if (s.players.every((q) => q.mode === 'gone')) gameOver(s);
      return;
    }
  }
}

// ---------------- 한 틱 ----------------

/**
 * 한 틱. inputs = [1P, 2P?] (사람 수만큼), commands = 이 틱에 적용할 명령 (부르는 쪽이 tick 을 맞춰 준다).
 */
export function step(s: GameState, inputs: readonly number[], commands: readonly Command[] = []): GameState {
  s.events = [];
  for (const c of commands) applyCommand(s, c);
  s.phaseT++;
  switch (s.phase) {
    case 'over':
    case 'end':
      break;
    case 'intro': {
      let go = s.phaseT >= 600;
      s.players.forEach((p, i) => {
        const inp = inputs[i] ?? 0;
        if (inp & ~p.prev & (INPUT.ATTACK | INPUT.JUMP)) go = true;
        p.prev = inp;
      });
      if (go) { s.phase = 'play'; s.phaseT = 0; }
      break;
    }
    case 'clear':
      if (s.phaseT >= GIMMICK.resultLen) toShop(s);
      break;
    case 'shop': {
      const done = s.players.every((p) => p.shopDone);
      if (done || (s.players.length === 2 && s.phaseT >= SHOP_RULES.duoTicks)) toRoute(s);
      break;
    }
    case 'route':
      routeStep(s);
      break;
    case 'dead':
      break;
    case 'door':
      if (s.phaseT >= 45) { enterBoss(s); s.phase = 'play'; s.phaseT = 0; }
      break;
    case 'stairs':
      if (s.phaseT >= GIMMICK.stairsLen) { takeStairs(s); s.phase = 'play'; s.phaseT = 0; }
      break;
    case 'play':
      if (s.freeze) {
        // 화면 멈춤: 모두 멈춘다
        s.freeze.t--;
        if (s.freeze.t <= 0) resolveSpell(s);
        break;
      }
      playTick(s, inputs);
      break;
  }
  // 판이 아닌 때 (장 결과 · 문 · 계단 · 쓰러짐) 로 넘어가면 날아가던 주문은 사라진다 (규칙 14)
  if (s.phase !== 'play' && s.spellHits.length) s.spellHits = [];
  s.tick++;
  finishTick(s);
  return s;
}

function playTick(s: GameState, inputs: readonly number[]) {
  s.chapterT++;
  if (s.spellLock > 0) s.spellLock--;
  spellHitStep(s);
  s.players.forEach((p, i) => heroStep(s, p, inputs[i] ?? 0));
  for (const e of s.enemies) enemyStep(s, e);
  let bossGone = false;
  let nextBoss: GameState['enemies'][number]['kind'] | undefined;
  s.enemies = s.enemies.filter((e) => {
    if (e.st !== 'dying') return true;
    const len = isBoss(e) ? 120 : 40;
    if (e.t < len) return true;
    if (isBoss(e)) {
      // 보스 연전 (요괴 궁궐): 다음 보스가 있으면 장은 아직 안 끝남
      const nx = bdef(e)?.next;
      if (nx && !e.noReward) nextBoss = nx; else bossGone = true;
    }
    return false;
  });
  if (nextBoss) {
    spawnBoss(s, nextBoss);
    emit(s, { t: 'bossNext', kind: nextBoss });
    tip(s, 'bossNext');
  }
  spawnStep(s);
  shotStep(s);
  hazardStep(s);
  separate(s);
  dropStep(s);
  roomStep(s);
  sectionStep(s);
  cameraStep(s);
  for (const p of s.players) if (active(p)) clampHero(s, p);
  if (bossGone) {
    for (const e of s.enemies) if (e.st !== 'dying') { e.st = 'dying'; e.t = 0; e.noReward = 1; }
    // 진짜 엔딩: 둘이 하기에서 지켜보는 사람 없이 둘이 함께 최종 보스를 깸
    if (s.chapter >= CHAPTER_COUNT && s.players.length === 2 && s.players.every((p) => p.mode === 'play')) s.trueEnd = 1;
    clearChapter(s);
    return;
  }
  // 모두 쓰러짐 → 이어하기를 기다림 · 없으면 게임오버
  const inGame = s.players.filter((p) => p.mode !== 'gone');
  if (s.phase === 'play' && inGame.every((p) => p.mode === 'dead' && p.actT >= LIVES.deathFall)) {
    if (s.continues > 0) { s.phase = 'dead'; s.phaseT = 0; } else gameOver(s);
  }
  // 쓰러진 사람 actT (넘어지는 그림)
  for (const p of s.players) if (p.mode === 'dead') p.actT++;
}

function finishTick(s: GameState) {
  let total = 0;
  for (const p of s.players) total += p.score;
  if (total > s.best) s.best = total;
}

export { alive, fixSel, makeHoly, spellMax };
