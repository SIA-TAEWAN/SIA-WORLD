/**
 * 시아의탑 한 층 기록 · 다시 돌리기 (기기 · 서버 tower-finish · 테스트가 같이 쓴다).
 *
 * 한 층 = 한 판 (시아던전의 장처럼 자연스러운 조각): tower_begin 이 판 번호 · 씨앗을 주고 그때의 진행(data)을 판 처음 상태로 적어 둔다.
 * 기기는 간격(STEP = 1/60초)마다 넣은 입력을 Recorder 로 적고(같은 입력이 이어지면 한 줄), 메뉴·상점에서 한 일(장착 · 각성 · 소지품 쓰기 · 사기)은
 * 그 간격 번호와 함께 명령으로 적는다. 층이 끝나면(깸 · 쓰러짐) 또는 메뉴·상점에서 바꾼 것을 저장할 때(save) 기록을 보내고,
 * 서버는 판 처음 상태 + 씨앗에서 같은 규칙(sim.ts)으로 다시 돌려 나온 진행을 저장한다 — 기기가 보낸 숫자는 받지 않는다.
 *
 * 규칙이 바뀌어 같은 기록이 다른 결과를 내게 되면 TOWER_RULES 를 올린다 (_tower_rules 와 같이 — 처음 181_tower_verify.sql, 지금 20261213005328_tower_rules_boss.sql).
 */
import { generateFloor } from './floorgen.ts';
import { awakenWithShards, buy, clearFloor, clone, die, equipOrb, normalize, type TowerData } from './progress.ts';
import { createRun, step, useItem, type Input, type RunState } from './sim.ts';
import { BAG_ITEMS, ITEMS, ORBS, type ItemId } from './data/index.ts';

/** 2 (12-10): 난이도 완화 — 받는 피해 hurtMul · 독 statusMul · 보스 체력 bossHp · 1~2층 구성(floors early) · 층 보너스 clearBonusAt (20261210025221_tower_rules_easy.sql) */
/** 3 (12-13): 보스 체력 절반 bossHp 0.75 → 0.375 · 보스방 끼임 막기 (sim.ts 적 비껴 주기 · bossChase · jabReach) (20261213005328_tower_rules_boss.sql) */
export const TOWER_RULES = 3;
/** 한 층 기록의 최대 간격 수 (40분). 넘으면 기기가 그 층을 그만두고 저장한다 (app.ts) */
export const MAX_TICKS = 60 * 60 * 40;
/** 조이스틱 값은 1/Q 단위로 (이동은 4방향 — 부호와 0.25 · 1.3배 비교만 쓰니 느낌은 그대로) */
const Q = 20;
const SPAN = 2 * Q + 1;
const BUTTONS = ['attack', 'skill', 'awaken', 'interact', 'potion', 'mana'] as const;

export class ReplayError extends Error {}

export type CmdKind = 'equip' | 'awaken' | 'use' | 'buy';
export interface Cmd {
  /** 이 간격 수까지 돈 뒤 (다음 step 앞) */
  t: number;
  k: CmdKind;
  id: string | null;
}
export interface TowerLog {
  rules: number;
  ticks: number;
  /** "<입력 36진수>:<이어진 간격 수 36진수>" 를 ',' 로 */
  inputs: string;
  /** "<간격 36진수>.<종류>.<id 또는 ->" 를 ';' 로 */
  cmds: string;
}
export type RunEnd = 'clear' | 'dead' | 'save';

const qv = (v: number) => Math.max(-Q, Math.min(Q, Math.round((Number(v) || 0) * Q)));
export function encodeInput(i: Input): number {
  let code = qv(i.mx) + Q + (qv(i.my) + Q) * SPAN;
  BUTTONS.forEach((b, k) => {
    if (i[b]) code += (1 << k) * SPAN * SPAN;
  });
  return code;
}
export function decodeInput(code: number): Input {
  const mx = (code % SPAN) - Q;
  const my = (Math.floor(code / SPAN) % SPAN) - Q;
  const bits = Math.floor(code / (SPAN * SPAN));
  const i: Input = { mx: mx / Q, my: my / Q, attack: false, skill: false, awaken: false, interact: false, potion: false, mana: false };
  BUTTONS.forEach((b, k) => {
    i[b] = !!(bits & (1 << k));
  });
  return i;
}
const MAX_CODE = SPAN * SPAN * (1 << BUTTONS.length);

const ORB_IDS = new Set(ORBS.map((o) => o.id));
const ITEM_IDS = new Set<string>(ITEMS.map((i) => i.id));
const USE_IDS = new Set<string>(BAG_ITEMS);

/** 메뉴·상점에서 한 일 하나를 판에 (기기와 서버가 같은 함수). 못 하면 까닭 */
export function applyCmd(s: RunState, k: CmdKind, id: string | null): string | null {
  switch (k) {
    case 'equip':
      if (id !== null && !ORB_IDS.has(id)) return '없는 구슬이에요';
      return equipOrb(s.data, id);
    case 'awaken':
      if (!id || !ORB_IDS.has(id)) return '없는 구슬이에요';
      return awakenWithShards(s.data, id);
    case 'use':
      if (!id || !USE_IDS.has(id)) return '여기서 쓰는 물건이 아니에요';
      return useItem(s, id as ItemId);
    case 'buy':
      if (!id || !ITEM_IDS.has(id)) return '팔지 않는 물건이에요';
      return buy(s.data, id as ItemId, s.map.floor);
  }
  return '모르는 명령';
}

/** 한 층 판 만들기 (기기 · 서버가 같게). data = 판 처음 진행 (서버 tower_begin 이 준 것), seed = 판 씨앗 */
export function startRun(data: TowerData, seed: number, opts: { god?: boolean } = {}): RunState {
  const floor = data.floor;
  const map = generateFloor(data.seed, floor);
  if (data.mapped.includes(floor)) (map as { mapped?: boolean }).mapped = true;
  return createRun(map, data, { seed: seed >>> 0, god: opts.god });
}

/** 기기: 입력과 명령을 적으면서 판을 돌린다 */
export class Recorder {
  private codes: number[] = [];
  private counts: number[] = [];
  private cmdList: Cmd[] = [];
  constructor(readonly s: RunState) {}
  /** 한 간격. 기록에 넣은 그대로의 입력(줄인 값)으로 돌린다 → 서버가 다시 돌려도 같다 */
  step(input: Input) {
    if (this.s.over || this.s.tick >= MAX_TICKS) return;
    const code = encodeInput(input);
    const n = this.codes.length;
    if (n && this.codes[n - 1] === code) this.counts[n - 1]++;
    else {
      this.codes.push(code);
      this.counts.push(1);
    }
    step(this.s, decodeInput(code));
  }
  /** 메뉴·상점의 일. 된 것만 적는다 → 못 하면 까닭 */
  cmd(k: CmdKind, id: string | null): string | null {
    const why = applyCmd(this.s, k, id);
    if (!why) this.cmdList.push({ t: this.s.tick, k, id });
    return why;
  }
  get full() {
    return this.s.tick >= MAX_TICKS;
  }
  log(): TowerLog {
    return {
      rules: TOWER_RULES,
      ticks: this.s.tick,
      inputs: this.codes.map((c, i) => `${c.toString(36)}:${this.counts[i].toString(36)}`).join(','),
      cmds: this.cmdList.map((c) => `${c.t.toString(36)}.${c.k}.${c.id ?? '-'}`).join(';'),
    };
  }
}

function parseInputs(v: unknown): [number, number][] {
  if (typeof v !== 'string' || v.length > 4_000_000) throw new ReplayError('bad log');
  if (!v) return [];
  const out: [number, number][] = [];
  let total = 0;
  for (const part of v.split(',')) {
    const m = /^([0-9a-z]{1,4}):([0-9a-z]{1,5})$/.exec(part);
    if (!m) throw new ReplayError('bad log');
    const code = parseInt(m[1], 36);
    const n = parseInt(m[2], 36);
    if (code >= MAX_CODE || n < 1) throw new ReplayError('bad log');
    total += n;
    if (total > MAX_TICKS) throw new ReplayError('bad log');
    out.push([code, n]);
  }
  return out;
}
const CMD_KINDS = new Set<string>(['equip', 'awaken', 'use', 'buy']);
function parseCmds(v: unknown): Cmd[] {
  if (v === undefined || v === null || v === '') return [];
  if (typeof v !== 'string' || v.length > 20_000) throw new ReplayError('bad commands');
  const out: Cmd[] = [];
  for (const part of v.split(';')) {
    const m = /^([0-9a-z]{1,5})\.([a-z]+)\.([A-Za-z-]{1,20})$/.exec(part);
    if (!m || !CMD_KINDS.has(m[2])) throw new ReplayError('bad commands');
    const t = parseInt(m[1], 36);
    if (out.length && t < out[out.length - 1].t) throw new ReplayError('bad commands');
    out.push({ t, k: m[2] as CmdKind, id: m[3] === '-' ? null : m[3] });
  }
  if (out.length > 2000) throw new ReplayError('bad commands');
  return out;
}

export interface Verified {
  /** 서버가 저장할 진행 (층을 깼으면 다음 층 · 쓰러졌으면 그 층 처음부터) */
  data: TowerData;
  /** 깬 층 (처음 깨면 해피코인) */
  cleared: number | null;
  ticks: number;
  s: RunState;
  /** 다시 돌리며 센 사건 (하루 미션 — missions.ts floorStats): 맞은 횟수(피해 있음) · 연 상자 · 쓰러뜨린 보스 */
  seen: Seen;
}
export interface Seen {
  hurt: number;
  chest: number;
  boss: number;
}
/** 한 간격의 사건을 센다 (규칙 결과에는 영향 없음 → TOWER_RULES 와 상관없다) */
export function countEvents(seen: Seen, events: RunState['events']) {
  for (const e of events) {
    if (e.t === 'hurt' && e.dmg > 0) seen.hurt++;
    else if (e.t === 'chest') seen.chest++;
    else if (e.t === 'bossDown') seen.boss++;
  }
}

/**
 * 서버(tower-finish): 판 처음 진행 + 씨앗 + 기록 → 다시 돌린 결과. 기록이 끝(end)과 맞지 않으면 ReplayError.
 *   clear = 기록 끝에서 층을 깼다 · dead = 쓰러졌다 · save = 아직 층 안 (메뉴·상점에서 바꾼 것 · 층 안 진행 저장)
 */
export function verifyRun(startData: unknown, seed: number, log: unknown, end: RunEnd, opts: { god?: boolean } = {}): Verified {
  const lg = (log ?? {}) as Partial<TowerLog>;
  if (lg.rules !== TOWER_RULES) throw new ReplayError('old rules');
  if (!Number.isInteger(lg.ticks) || (lg.ticks as number) < 0 || (lg.ticks as number) > MAX_TICKS) throw new ReplayError('bad log');
  const runs = parseInputs(lg.inputs);
  const cmds = parseCmds(lg.cmds);
  const data = normalize(startData);
  const floor = data.floor;
  const s = startRun(data, seed, { god: opts.god });
  let ci = 0;
  const seen: Seen = { hurt: 0, chest: 0, boss: 0 };
  const applyDue = () => {
    while (ci < cmds.length && cmds[ci].t === s.tick) {
      const c = cmds[ci++];
      if (applyCmd(s, c.k, c.id)) throw new ReplayError('bad commands');
    }
    if (ci < cmds.length && cmds[ci].t < s.tick) throw new ReplayError('bad commands');
  };
  for (const [code, n] of runs) {
    const input = decodeInput(code);
    for (let i = 0; i < n; i++) {
      if (s.over) throw new ReplayError('bad log');
      applyDue();
      step(s, input);
      countEvents(seen, s.events);
      s.events.length = 0;
    }
  }
  if (!s.over) applyDue();
  if (ci < cmds.length) throw new ReplayError('bad commands');
  if (s.tick !== lg.ticks) throw new ReplayError('bad log');
  if (end === 'clear' ? s.over !== 'clear' : end === 'dead' ? s.over !== 'dead' : s.over !== null) throw new ReplayError('bad result');
  const out = clone(s.data);
  let cleared: number | null = null;
  if (end === 'clear') cleared = clearFloor(out, floor);
  else if (end === 'dead') die(out, floor);
  else out.floor = floor;
  return { data: out, cleared, ticks: s.tick, s, seen };
}
