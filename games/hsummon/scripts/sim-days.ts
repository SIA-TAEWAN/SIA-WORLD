/**
 * 진행 · 경제 시뮬레이터 (하루씩 돌리는 것). 실제 규칙(runAction)과 실제 전투 엔진(autoPlay → finish 재생)으로 계정을 하루씩 돌려
 * 언제 어느 지역 · 난이도를 깨는지, 어디서 며칠 막히는지, 재화가 어디서 들어와 어디로 나가는지를 본다. 아레나는 돌리지 않는다.
 * 지역 · 어려움 · 지옥의 배율(K.rHp · K.rAtk · HARD · HELL)과 레벨업 값은 이것으로 맞췄다 — 그 숫자를 바꾸면 다시 돌린다.
 *
 *   node --experimental-strip-types scripts/sim-days.ts [label] [seeds=12] [days=30, 30 이상]
 *     ONLY=f2p,ev,casual,heavy,light,mid,gear  돌릴 묶음 (없으면 전부 — 오래 걸린다. 보통은 ONLY=f2p)
 *     OVR='{"K":{"lvBand":[1,2,4,6,14]},"HELL":{"hp":[...]}}'  숫자를 바꿔 보기
 *     OUT=<폴더>  결과를 out-<label>.txt · .json 으로도 남긴다 (없으면 화면에만)
 *     FLOG=<파일>  싸운 판마다 한 줄씩 남긴다 (JSON: seed · day · k · id · tier · win · rounds · my)
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RULES = import.meta.dirname + '/../../../supabase/functions/_shared/hsummon';
const LABEL = process.argv[2] ?? 'run';
const SEEDS = Number(process.argv[3]) || 12;
const DAYS = Math.max(30, Number(process.argv[4]) || 30); // 표가 22 ~ 30일 구간을 읽는다 — 30일보다 짧게는 돌리지 않는다
const imp = (f: string): Promise<any> => import(pathToFileURL(RULES + '/' + f).href);
const D = await imp('data.ts');
const R = await imp('rules.ts');
const B = await imp('battle.ts');
const E = await imp('events.ts');
const DL = await imp('daily.ts');
const { Rng } = await imp('rng.ts');
const RECO = await import(pathToFileURL(import.meta.dirname + '/../src/reco.ts').href);
const { K, CHAR, GEAR, ROLE, BOSSES, KNIGHTS, STAGES } = D;
// 실험용 덮어쓰기: OVR='{"K":{"lvBand":[1,2,4,6,14]},"HARD":{"hp":[...]},"HELL":{"atk":[...]}}'
if (process.env.OVR) { const o = JSON.parse(process.env.OVR); for (const t of ['K', 'HARD', 'HELL']) for (const [k, v] of Object.entries(o[t] ?? {})) (D[t] as any)[k] = v; }

/** FLOG=<파일>: 싸운 판마다 한 줄 (누가 · 어디서 · 이겼나) — 준비 창의 필요한 전투력이 맞는지 볼 때 쓴다 (scripts/need-check.ts) */
const FLOG: string[] | null = process.env.FLOG ? [] : null;
const MON = D.dayOf(Date.UTC(2027, 0, 4, 3)); // 2027-01-04 는 월요일
if (D.dowOf(MON) !== 1) throw new Error('base day is not Monday');

export interface Opt { seed: number; days: number; budget: number; events: boolean; payer: 0 | 1 | 2; startDow: number; starter: string; gearPct: number }
const PREF_BOSS = ['b_shade', 'b_sphinx', 'b_fallen', 'b_guardian', 'b_giant', 'b_dragon', 'b_sky', 'b_tower', 'b_serpent', 'b_treant', 'b_slime', 'b_kraken', 'b_queen'];

class Sim {
  s: any; now: number; rng: any; o: Opt; d0: number; day = 1;
  ev: { open: number; pulls: [number, number] };
  budget = 0; coins = 0;
  led: Record<string, Record<string, number>> = { dia: {}, gold: {}, exp: {}, stone: {} };
  spent: Record<string, Record<string, number>> = { dia: {}, gold: {}, exp: {}, stone: {} };
  firstLegend = 0; firstLegendPull = 0; secondCopyDay = 0;
  snaps: any[] = []; walls: any[] = []; notes: string[] = [];
  failToday: Record<string, number> = {};
  battles = 0; idleBudget = 0;
  wk = { end: { gold: 0, exp: 0, stone: 0, runs: 0 }, day: { gold: 0, exp: 0, stone: 0, runs: 0 } };
  nbDay: number[] = [];
  constructor(o: Opt) {
    this.o = o;
    this.rng = new Rng(o.seed * 7919 + 13);
    this.d0 = MON + ((o.startDow - 1 + 7) % 7);
    this.now = E.dayStart(this.d0) + 3 * 3_600_000;
    this.s = R.newState(this.now);
    this.ev = o.events ? { open: E.dayStart(this.d0), pulls: [E.dayStart(this.d0), E.dayStart(this.d0 + 14)] } : { open: 0, pulls: [0, 0] };
  }
  rnd = (): number => this.rng.next();
  act(a: string, ...args: unknown[]): any {
    const s = this.s;
    const b = { dia: s.dia, gold: s.gold, exp: s.exp, stone: s.stone };
    const kind = a === 'finish' && s.run ? 'finish:' + s.run.k : a;
    let r: any;
    try { r = R.runAction(s, a, args, { now: this.now, rnd: this.rnd, ev: this.ev }); }
    catch (e) { if (e instanceof R.RuleError) return null; throw e; }
    this.now += 500;
    if ((kind === 'dgSweep' || kind === 'finish:dg') && (r.out.reward)) this.wk[R.isWeekend(s.day) ? 'end' : 'day'].runs++;
    this.coins += r.spend;
    for (const k of ['dia', 'gold', 'exp', 'stone'] as const) {
      const d = s[k] - b[k];
      if (d > 0) this.led[k][kind] = (this.led[k][kind] ?? 0) + d;
      if (d > 0 && k !== 'dia' && (kind === 'dgSweep' || kind === 'finish:dg')) this.wk[R.isWeekend(s.day) ? 'end' : 'day'][k] += d;
      if (d < 0) this.spent[k][kind] = (this.spent[k][kind] ?? 0) - d;
    }
    return r;
  }

  // ── 캐릭터 보기 ──
  kinds(): Map<string, any[]> {
    const m = new Map<string, any[]>();
    for (const c of this.s.chars) { if (!m.has(c.c)) m.set(c.c, []); m.get(c.c)!.push(c); }
    for (const l of m.values()) l.sort((a, z) => z.st - a.st || z.lv - a.lv || a.u - z.u);
    return m;
  }
  nextStage(): number { return R.cleared(this.s); }
  horizon(): number {
    const st = Math.min(this.nextStage(), STAGES - 1);
    if (this.nextStage() >= 60) return 100;
    return Math.min(100, Math.max(20, D.stageLevel(st) + 10));
  }
  /** 종류별 점수: 지금 가진 장수로 목표 레벨 T 에서 낼 수 있는 전투력 */
  score(list: any[], T: number): number {
    const def = CHAR[list[0].c];
    const copies = list.reduce((a, c) => a + c.st, 0);
    const ach = Math.min(D.maxStage(def), copies);
    let st = 1; while (st < ach && K.lvCap[st - 1] < T) st++;
    const main = list[0];
    st = Math.max(st, main.st);
    const lv = Math.max(main.lv, Math.min(T, K.lvCap[st - 1]));
    return D.powerOf({ c: def.id, st, lv, tr: main.tr, dex: 0 });
  }
  /** 키울 캐릭터: 점수가 높은 순서로 넷. 탱커는 하나, 지원 · 제어도 하나까지만 (나머지는 딜러) — 사람이 고르는 평범한 구성 */
  core(): any[] {
    const T = this.horizon();
    const all = [...this.kinds().values()].map((l) => ({ main: l[0], list: l, sc: this.score(l, T), c: l[0].c })).sort((a, z) => z.sc - a.sc);
    const role = (x: any): string => CHAR[x.c].role;
    const pick: any[] = [];
    let tanks = 0, helps = 0;
    for (const x of all) {
      if (pick.length >= 4) break;
      const r = role(x);
      if (r === 'tank') { if (tanks >= 1) continue; tanks++; }
      if (r === 'support' || r === 'control') { if (helps >= 1) continue; helps++; }
      pick.push(x);
    }
    for (const x of all) { if (pick.length >= 4) break; if (!pick.includes(x)) pick.push(x); }
    return pick;
  }
  /** 화면의 '추천 편성' (app.ts recommendTeam) 과 같은 계산 */
  recommend(f: any): number[] { return process.env.OLDRECO ? this.recommendOld(f) : RECO.recommend(this.s, f); }
  recommendOld(f: any): number[] {
    const s = this.s;
    const foes: string[] = f.waves.flat().map((x: any) => CHAR[x.c].elem);
    const best = new Map<string, { u: number; c: string; score: number }>();
    for (const ch of s.chars) {
      const e = CHAR[ch.c].elem;
      const adv = foes.reduce((a, fe) => a + D.edge(e, fe) - D.edge(fe, e), 0) / Math.max(1, foes.length * 2);
      const score = Math.floor((D.powerOf(R.specOf(s, ch)) * (100 + Math.round(K.edge * adv))) / 100);
      const old = best.get(ch.c);
      if (!old || score > old.score) best.set(ch.c, { u: ch.u, c: ch.c, score });
    }
    const all = [...best.values()].sort((a, z) => z.score - a.score);
    const pick = all.slice(0, 4);
    const rest = all.slice(4);
    const melee = (x: { c: string }): boolean => !ROLE[CHAR[x.c].role].ranged;
    const helper = (x: { c: string }): boolean => CHAR[x.c].role === 'support' || CHAR[x.c].role === 'control';
    const swapIn = (ok: (x: { c: string }) => boolean, floor: number): void => {
      if (pick.length < 4 || pick.some(ok)) return;
      const cand = rest.find(ok);
      const last = pick[pick.length - 1];
      if (!cand || cand.score * 100 < last.score * floor) return;
      const i = [...pick.keys()].reverse().find((k) => !(melee(pick[k]) && pick.filter(melee).length === 1)) ?? pick.length - 1;
      rest.splice(rest.indexOf(cand), 1);
      pick[i] = cand;
    };
    swapIn(melee, 0);
    swapIn(helper, 70);
    pick.sort((a, z) => D.frontRank(a.c) - D.frontRank(z.c));
    const team = pick.map((x) => x.u);
    while (team.length < 4) team.push(0);
    return team;
  }
  setTeam(t: number[]): void {
    if (t.every((u, i) => u === this.s.team[i])) return;
    this.act('team', t);
    if (R.gearOpen(this.s)) this.act('autoEquipTeam');
  }
  /** 실제 전투 한 판: start → 자동 전투 → finish(서버 재생) */
  fight(k: 'stage' | 'tower' | 'dg', id: number, tier = 0, team?: number[]): boolean | null {
    const f = k === 'stage' ? D.stageFight(id, tier === 1) : k === 'tower' ? D.towerFight(id) : D.dgFight(id, tier);
    this.setTeam(team ?? this.recommend(f));
    if (!this.act('start', k, id, tier)) return null;
    const run = this.s.run;
    const fr = R.fightOf(run);
    const { inputs, result } = B.autoPlay(run.my, fr.waves, run.seed, { rule: fr.rule, limit: fr.limit });
    this.now += R.fightMinMs(result.acts); // 전투에 걸리는 시간 (바로 낸 승리는 서버가 'too fast' 로 거절한다)
    const r = this.act('finish', inputs);
    this.budget--; this.battles++;
    if (!r || r.out.bad) throw new Error('replay refused');
    FLOG?.push(JSON.stringify({ seed: this.o.seed, day: this.day, k, id, tier, win: r.out.win ? 1 : 0, rounds: r.out.rounds, my: run.my }));
    if (process.env.TRACE && Number(process.env.TRACE) === this.o.seed && this.day <= Number(process.env.TRACED ?? 1)) console.log(`d${this.day} ${k} ${k === 'dg' ? id + ':' + tier : k === 'stage' ? D.stageName(id) : id} ${r.out.win ? 'WIN' : 'lose'} r${r.out.rounds} dead${r.out.deaths} | ${run.my.filter(Boolean).map((x: any) => x.c + ':' + x.st + ':' + x.lv + (x.gear?.length ? 'g' + x.gear.length : '')).join(' ')} | gold ${this.s.gold} exp ${this.s.exp} dia ${this.s.dia}`);
    return !!r.out.win;
  }

  // ── 성장 ──
  material(a: any): any | null {
    const s = this.s;
    const same = s.chars.filter((m: any) => m.c === a.c && R.canFeed(s, a, m)).sort((x: any, y: any) => x.st - y.st || x.lv - y.lv);
    if (same.length) return same[0];
    if (a.st === 3 && CHAR[a.c].kind !== 'mob') {
      const alt = s.chars.filter((m: any) => R.canFeed(s, a, m));
      if (alt.length) return alt[0];
    }
    return null;
  }
  grow(): boolean {
    const s = this.s;
    let any = false;
    for (let guard = 0; guard < 400; guard++) {
      let changed = false;
      const core = this.core();
      for (const k of core) {
        const a = k.main;
        if (R.canTrans(a) && s.gold >= K.trGold) {
          const m = s.chars.find((x: any) => x.u !== a.u && x.c === a.c && x.st === 4 && !x.lk && !s.team.includes(x.u));
          if (m ? this.act('trans', a.u, m.u) : s.ess >= K.trEss && this.act('trans', a.u, 0)) changed = true;
        }
        if (R.canFuse(a)) {
          const m = this.material(a);
          if (m && s.gold >= (a.st + 1) * K.fuseGold && this.act('fuse', a.u, m.u)) changed = true;
        }
      }
      const up = core.map((k) => k.main).filter((a) => a.lv < K.lvCap[a.st - 1]).sort((a, z) => a.lv - z.lv)[0];
      if (up) {
        const c = R.lvCost(up.lv + 1);
        // 진급을 기다리는 코어가 있으면 그 골드는 남긴다
        const wait = core.map((k) => k.main).filter((a) => R.canFuse(a) && this.material(a)).reduce((t, a) => t + (a.st + 1) * K.fuseGold, 0);
        if (s.gold - wait >= c.gold && s.exp >= c.exp && this.act('level', up.u, 1)) changed = true;
      }
      if (!changed) break;
      any = true;
    }
    if (R.gearOpen(s)) any = this.gearUp() || any;
    return any;
  }
  gearUp(): boolean {
    const s = this.s;
    let any = false;
    const core = this.core();
    for (const k of core) if (this.act('autoEquip', k.main.u)?.out.changed) any = true;
    if (this.act('enhAll')) any = true;
    // 레벨업에 쓸 골드는 남기고 (코어가 모두 상한이면 다 써도 된다)
    const needLv = core.some((k) => k.main.lv < K.lvCap[k.main.st - 1]);
    for (let guard = 0; guard < 200; guard++) {
      const worn = core.flatMap((k) => k.main.g).filter((u: number) => u).map((u: number) => R.gearOf(s, u)).filter((g: any) => g && g.p < K.maxPlus)
        .sort((a: any, z: any) => a.p - z.p || GEAR[z.g].grade - GEAR[a.g].grade);
      const g = worn[0];
      if (!g) break;
      const gold = K.stoneGold * (g.p + 1);
      if (s.stone < g.p + 1 || s.gold < gold + (needLv ? 20000 : 0)) break;
      if (!this.act('enh', g.u)) break;
      any = true;
    }
    return any;
  }
  /** 남는 여벌을 내보낸다: 종류마다 최고 단계까지 필요한 장수만 남긴다 */
  sell(): void {
    const ids: number[] = [];
    for (const [c, list] of this.kinds()) {
      const def = CHAR[c];
      if (def.kind !== 'mob') continue;
      let copies = 0;
      for (const ch of list) {
        if (copies >= D.maxStage(def)) { if (!ch.lk && !this.s.team.includes(ch.u)) ids.push(ch.u); }
        copies += ch.st;
      }
    }
    if (ids.length) this.act('sell', ids);
  }
  /** 남는 골드 · 물약으로 도감 칸 채우기 (2단계 · 3단계): 코어가 모두 막혔을 때만 */
  dexSink(): void {
    const s = this.s;
    const core = this.core();
    const blocked = core.every((k) => k.main.lv >= K.lvCap[k.main.st - 1]);
    if (!blocked) return;
    const coreIds = new Set(core.map((k) => k.c));
    for (let guard = 0; guard < 60; guard++) {
      if (s.gold < 60000 || s.exp < 400) return;
      // 여벌이 있는 종류 가운데 가장 싼 것
      let best: any = null;
      for (const [c, list] of this.kinds()) {
        if (coreIds.has(c)) continue;
        const a = list[0];
        if (a.st >= D.maxStage(CHAR[c]) || list.length < 2) continue;
        if (!best || a.st < best.st || (a.st === best.st && a.lv > best.lv)) best = a;
      }
      if (!best) return;
      const cap = K.lvCap[best.st - 1];
      if (best.lv < cap) { if (!this.act('level', best.u, cap - best.lv)) return; continue; }
      const m = this.material(best);
      if (!m || !this.act('fuse', best.u, m.u)) return;
    }
  }

  // ── 뽑기 ──
  pulls(): void {
    const s = this.s;
    for (let guard = 0; guard < 200; guard++) {
      let did = false;
      if (s.tc >= 10) did = !!this.act('pull', 'c', 10, true);
      else if (s.dia >= K.pullC * 10) {
        const gear = this.o.gearPct > 0 && R.gearOpen(s) && this.rng.int(100) < this.o.gearPct;
        did = !!this.act('pull', gear ? 'g' : 'c', 10, false);
      } else if (s.tg >= 1 && R.gearOpen(s)) did = !!this.act('pull', 'g', s.tg >= 10 ? 10 : 1, true);
      else if (!s.dm.c[2] && s.dm.p[2] < 1) did = !!(s.tc >= 1 ? this.act('pull', 'c', 1, true) : s.dia >= K.pullC ? this.act('pull', 'c', 1, false) : null);
      this.picks();
      if (!did) break;
    }
    this.sell();
  }
  picks(): void {
    const s = this.s;
    const copies = (id: string): number => s.chars.filter((c: any) => c.c === id).reduce((a: number, c: any) => a + c.st, 0);
    const choose = (ids: string[], pref: string[]): string => ids.slice().sort((a, z) => {
      const ca = copies(a), cz = copies(z);
      const va = ca >= 4 ? -1 : ca, vz = cz >= 4 ? -1 : cz;
      return vz - va || pref.indexOf(a) - pref.indexOf(z);
    })[0];
    while (s.pickC > 0) { if (!this.act('pick', 'c', choose(BOSSES, PREF_BOSS))) break; }
    while (s.hsel > 0) { if (!this.act('hero', choose(KNIGHTS, [s.starter, 'k_water', 'k_earth', 'k_fire', 'k_light', 'k_lightning', 'k_wind', 'k_dark', 'k_nature', 'k_gravity', 'k_poison']))) break; }
    while (s.pickG > 0) {
      const have = (id: string): number => s.gears.filter((g: any) => g.g === id).length;
      const id = ['w_l1', 'a_l2', 'x_l1', 'w_l2', 'a_l1', 'x_l2'].slice().sort((a, z) => have(a) - have(z))[0];
      if (!this.act('pick', 'g', id)) break;
    }
    if (!this.firstLegend && s.chars.some((c: any) => CHAR[c.c].grade === 2)) { this.firstLegend = this.day; this.firstLegendPull = R.cnt(s, 'pulls'); }
    if (!this.secondCopyDay && BOSSES.some((b: string) => copies(b) >= 2)) this.secondCopyDay = this.day;
  }
  claims(): void {
    const s = this.s;
    this.act('attend');
    if (R.evOpenReady(s, this.now)) this.act('evOpen');
    if (s.mail.length) this.act('mailAll');
    this.act('missionAll'); this.act('pass'); this.act('achAll'); this.act('dexAll');
    for (let i = 0; i < R.ATT_TOTAL.length; i++) if (!s.att.got.includes(i) && s.att.total >= R.ATT_TOTAL[i].days) this.act('attendTotal', i);
    for (let i = 0; i < R.NEWBIE.length; i++) if (!s.nb.includes(i) && this.act('newbie', i)) this.nbDay[i] = this.day;
    for (let i = 0; i < E.EV.pulls.steps.length; i++) this.act('evPulls', i);
    this.picks();
  }

  // ── 하루 ──
  payFirst(): void {
    if (this.o.payer >= 1) { this.act('buyPkg'); this.act('buySub', 'n'); this.act('passBuy', 'n'); }
    if (this.o.payer >= 2) { this.act('buySub', 'p'); this.act('passBuy', 'p'); }
  }
  pushStages(): void {
    const s = this.s;
    while (this.budget > 0 && this.nextStage() < STAGES) {
      const id = this.nextStage();
      const key = 's' + id;
      if ((this.failToday[key] ?? 0) >= 2) break;
      const win = this.fight('stage', id);
      if (win) { this.claims(); this.pulls(); this.grow(); }
      else this.failToday[key] = (this.failToday[key] ?? 0) + 1;
    }
    void s;
  }
  /** 어려움: 열린 지역마다 다음 스테이지 (앞 지역부터). 오늘 두 번 진 곳은 건너뛴다 */
  pushHard(): void {
    const s = this.s;
    if (!R.hardOpen || process.env.NOHARD) return;
    for (let guard = 0; guard < 80 && this.budget > 0; guard++) {
      let id = -1;
      for (let r = 0; r < STAGES / 10 && id < 0; r++) {
        if (!R.hardRegionOpen(s, r)) continue;
        for (let k = 0; k < 10; k++) { const x = r * 10 + k; if (s.hstars[x] > 0) continue; if (R.hardOpen(s, x) && (this.failToday['H' + x] ?? 0) < 2) id = x; break; }
      }
      if (id < 0) break;
      const win = this.fight('stage', id, 1);
      if (win) { this.claims(); this.pulls(); this.grow(); }
      else this.failToday['H' + id] = (this.failToday['H' + id] ?? 0) + 1;
    }
    // 어려움 소탕: 별 3개인 가장 뒤 스테이지
    let best = -1;
    for (let i = STAGES - 1; i >= 0; i--) if (s.hstars[i] >= 3) { best = i; break; }
    if (best >= 0) for (let i = s.sweep.h; i < K.hSweepDay; i++) if (!this.act('sweep', best, 1, 1)) break;
  }
  pushHell(): void {
    const s = this.s;
    if (process.env.NOHELL) return;
    for (let guard = 0; guard < 80 && this.budget > 0; guard++) {
      let id = -1;
      for (let r = 0; r < STAGES / 10 && id < 0; r++) {
        if (!R.hellRegionOpen(s, r)) continue;
        for (let k = 0; k < 10; k++) { const x = r * 10 + k; if (s.xstars[x] > 0) continue; if (R.hellOpen(s, x) && (this.failToday['X' + x] ?? 0) < 2) id = x; break; }
      }
      if (id < 0) break;
      const win = this.fight('stage', id, 2);
      if (win) { this.claims(); this.pulls(); this.grow(); }
      else this.failToday['X' + id] = (this.failToday['X' + id] ?? 0) + 1;
    }
    let best = -1;
    for (let i = STAGES - 1; i >= 0; i--) if (s.xstars[i] >= 3) { best = i; break; }
    if (best >= 0) for (let i = s.sweep.x; i < K.xSweepDay; i++) if (!this.act('sweep', best, 1, 2)) break;
  }
  pushTower(): void {
    const s = this.s;
    if (!R.towerOpen(s)) return;
    while (this.budget > 0) {
      const f = s.tower.best + 1;
      const key = 't' + f;
      if ((this.failToday[key] ?? 0) >= 2) break;
      const win = this.fight('tower', f);
      if (win) { this.claims(); this.pulls(); this.grow(); }
      else this.failToday[key] = (this.failToday[key] ?? 0) + 1;
    }
  }
  dungeons(): void {
    const s = this.s;
    if (!R.dgOpen(s)) return;
    for (let kind = 0; kind < 3; kind++) {
      if (!R.dgOpenToday(kind, s.day)) continue;
      let triedUp = 0;
      while (s.dg.used[kind] < R.dgMax(s, this.now) && this.budget > 0) {
        const next = s.dg.best[kind] + 1;
        if (next <= K.dgTiers && triedUp < 1) {
          const win = this.fight('dg', kind, next);
          if (!win) triedUp++;
          continue;
        }
        if (s.dg.best[kind] < 1) break;
        if (!this.act('dgSweep', kind, s.dg.best[kind])) break;
      }
    }
  }
  sweeps(): void {
    const s = this.s;
    let id = -1;
    for (let i = STAGES - 1; i >= 0; i--) if (s.stars[i] >= 3) { id = i; break; }
    if (id < 0) return;
    const left = R.sweepMax(s, this.now) - s.sweep.used;
    for (let i = 0; i < left; i++) if (!this.act('sweep', id, 1)) break;
  }
  needsLoot(): boolean {
    const s = this.s;
    const core = this.core();
    if (core.some((k) => k.main.lv < K.lvCap[k.main.st - 1])) return true;
    if (core.some((k) => R.canFuse(k.main) && this.material(k.main) && s.gold < (k.main.st + 1) * K.fuseGold)) return true;
    return false;
  }
  farm(n: number): void {
    let id = this.nextStage() - 1;
    if (id < 0) return;
    for (let i = 0; i < n && this.budget > 0; i++) {
      const win = this.fight('stage', id);
      if (!win) id = Math.max(0, id - 3);
    }
  }
  starHunt(): void {
    const s = this.s;
    let tries = 0;
    for (let id = 0; id < this.nextStage() && this.budget > 0 && tries < 6; id++) {
      if (s.stars[id] >= 3 || this.failToday['h' + id]) continue;
      // 지금 팀이 넉넉히 센 곳만 (10레벨 넘게 아래)
      const lv = Math.max(...this.core().map((k) => k.main.lv));
      if (D.stageLevel(id) > lv - 5) break;
      this.fight('stage', id); tries++;
      if (s.stars[id] < 3) this.failToday['h' + id] = 1;
    }
  }
  duoOnce(): void {
    const s = this.s;
    if (R.cnt(s, 'duo') > 0 || this.day < 6 || R.newbieDay(s, this.now) > K.newbieDays || this.budget <= 0) return;
    const by = new Map<string, any[]>();
    for (const l of this.kinds().values()) { const e = CHAR[l[0].c].elem; if (!by.has(e)) by.set(e, []); by.get(e)!.push(l[0]); }
    const pair = [...by.values()].filter((l) => l.length >= 2).map((l) => l.sort((a, z) => z.lv - a.lv).slice(0, 2)).sort((a, z) => z[0].lv + z[1].lv - a[0].lv - a[1].lv)[0];
    if (!pair) return;
    const others = this.core().map((k) => k.main).filter((a) => !pair.some((p) => p.c === a.c)).slice(0, 2);
    const team = [...others, ...pair].sort((a, z) => D.frontRank(a.c) - D.frontRank(z.c)).map((a) => a.u);
    while (team.length < 4) team.push(0);
    this.fight('stage', 0, 0, team);
  }
  lvMission(): void {
    const s = this.s;
    for (let guard = 0; guard < 6 && s.dm.p[3] < 3; guard++) {
      const cand = s.chars.filter((c: any) => c.lv < K.lvCap[c.st - 1]).sort((a: any, z: any) => a.lv - z.lv)[0];
      if (!cand || !this.act('level', cand.u, 3 - s.dm.p[3])) break;
    }
  }
  /** 오늘의 도전 (조건에 맞는 팀을 짤 수 있으면 한 번) · 주간 보스 (하루 두 번). NOCH=1 이면 하지 않는다 */
  challenges(): void {
    if (process.env.NOCH) return;
    const s = this.s;
    const one = (k: string): any => {
      if (!this.act('start', k)) return null;
      const run = s.run, fr = R.fightOf(run);
      const { inputs, result } = B.autoPlay(run.my, fr.waves, run.seed, { rule: fr.rule, limit: fr.limit });
      this.now += R.fightMinMs(result.acts);
      const r = this.act('finish', inputs);
      this.battles++;
      if (!r || r.out.bad) throw new Error('replay refused');
      return r;
    };
    const d = DL.dailyOf(s.day, s.stars);
    if (d && !DL.dcOf(s.dc, s.day).done) {
      const base = this.recommend(DL.dcFight(d.stage));
      const cOf = (u: number): string => s.chars.find((x: any) => x.u === u)?.c ?? '';
      let team = base.slice();
      if (d.k === 'trio') team = base.slice(0, 3);
      else if (d.k === 'mobs' || d.k === 'prism') {
        // 가진 캐릭터 가운데 전투력이 높은 순으로 조건을 채운다
        const own = [...s.chars].sort((x: any, y: any) => D.powerOf(R.specOf(s, y)) - D.powerOf(R.specOf(s, x)));
        const pick: any[] = [];
        if (d.k === 'mobs') { for (const c of own) if (D.CHAR[c.c].kind === 'mob' && pick.length < 2 && !pick.some((p) => p.c === c.c)) pick.push(c); for (const c of own) if (pick.length < 4 && !pick.some((p) => p.c === c.c)) pick.push(c); }
        else for (const c of own) if (pick.length < 4 && !pick.some((p) => D.CHAR[p.c].elem === D.CHAR[c.c].elem)) pick.push(c);
        team = pick.map((c) => c.u);
      }
      if (DL.dcTeamOk(d.k, team.map(cOf).filter(Boolean))) {
        this.setTeam([...team, 0, 0, 0, 0].slice(0, 4));
        const r = one('daily');
        this.ch.tries++; if (r?.out.reward) this.ch.done++;
      } else this.ch.skip++;
    }
    if (DL.wbOpen(s.stars)) {
      this.setTeam(this.recommend(DL.wbFight(D.weekOf(s.day), 1)));
      for (let i = 0; i < DL.WB.tries; i++) { const r = one('wboss'); if (!r) break; this.ch.wb++; this.ch.pts += r.out.pts ?? 0; if (r.out.reward) this.ch.steps++; }
    }
  }
  ch = { tries: 0, done: 0, skip: 0, wb: 0, pts: 0, steps: 0 };

  runDay(day: number): void {
    const s = this.s;
    this.day = day;
    this.now = E.dayStart(this.d0 + day - 1) + 3 * 3_600_000;
    this.budget = this.o.budget;
    this.failToday = {};
    const stage0 = this.nextStage(), tower0 = s.tower.best;
    const prog0 = this.nextStage() + R.hardCleared(s) + R.hellCleared(s) + s.tower.best;
    const lvups0 = R.cnt(s, 'lvups');
    if (!s.starter) { this.act('starter', this.o.starter); this.act('free10'); this.payFirst(); }
    if (this.o.events && day === 15) { R.give(s, { ...E.EV.back.r }); this.led.dia.back = (this.led.dia.back ?? 0) + (E.EV.back.r.dia ?? 0); }
    this.act('ping');
    this.claims(); this.pulls(); this.grow();
    this.dungeons(); this.sweeps(); this.claims(); this.pulls(); this.grow();
    this.challenges();
    for (let round = 0; round < 8 && this.budget > 0; round++) {
      const b0 = this.budget;
      this.pushStages();
      this.pushHard();
      this.pushHell();
      this.pushTower();
      this.duoOnce();
      if (this.budget <= 0) break;
      if (this.needsLoot()) {
        this.farm(4);
        if (this.grow()) { delete this.failToday['s' + this.nextStage()]; delete this.failToday['t' + (s.tower.best + 1)]; }
      } else if (this.budget === b0) break;
    }
    // 하루 미션에 모자란 판 (스테이지 3번 · 탑 1번은 위에서 채워진다)
    while (this.budget > 0 && s.dm.p[0] < 3 && this.nextStage() > 0) this.farm(1);
    this.starHunt();
    this.lvMission();
    this.dexSink();
    this.claims(); this.pulls(); this.grow(); this.claims();
    this.idleBudget += Math.max(0, this.budget);
    this.snap(stage0, tower0, lvups0);
    const sn = this.snaps[this.snaps.length - 1];
    sn.prog = this.nextStage() + R.hardCleared(s) + R.hellCleared(s) + s.tower.best - prog0;
  }
  snap(stage0: number, tower0: number, lvups0: number): void {
    const s = this.s;
    const core = this.core();
    const t = this.recommend(D.stageFight(Math.min(this.nextStage(), STAGES - 1))).map((u) => R.charOf(s, u)).filter(Boolean);
    const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
    const kinds = this.kinds();
    const legends = [...kinds.keys()].filter((c) => CHAR[c].grade === 2);
    const heroes = [...kinds.keys()].filter((c) => CHAR[c].grade === 1);
    const copies = (c: string): number => kinds.get(c)!.reduce((a, x) => a + x.st, 0);
    let why = '';
    const stuck = this.nextStage() === stage0 && stage0 < STAGES;
    if (stuck) {
      const mains = core.map((k) => k.main);
      const low = mains.filter((a) => a.lv < K.lvCap[a.st - 1]).sort((a, z) => a.lv - z.lv)[0];
      if (low) { const c = R.lvCost(low.lv + 1); why = (s.exp < c.exp ? 'exp ' : '') + (s.gold < c.gold ? 'gold ' : ''); if (!why) why = 'fight'; }
      else if (mains.some((a) => R.canFuse(a) && this.material(a))) why = 'gold(fuse)';
      else why = mains.every((a) => a.st >= D.maxStage(CHAR[a.c])) ? 'maxed' : 'dup';
      if (this.budget <= 0 && why !== 'dup') why += ' time';
    }
    this.snaps.push({
      day: this.day, dow: D.dowOf(s.day), stage: this.nextStage(), tower: s.tower.best, dg: s.dg.best.slice(),
      team: t.map((c: any) => `${c.c}:${c.st}:${c.lv}`), teamLv: t.length ? Math.round(t.reduce((a: number, c: any) => a + c.lv, 0) / t.length) : 0,
      teamSt: t.length ? +(t.reduce((a: number, c: any) => a + c.st, 0) / t.length).toFixed(2) : 0,
      teamPow: t.reduce((a: number, c: any) => a + D.powerOf(R.specOf(s, c)), 0),
      teamGrade: t.map((c: any) => CHAR[c.c].grade).join(''),
      diaIn: sum(this.led.dia), diaOut: sum(this.spent.dia), dia: s.dia, pulls: R.cnt(s, 'pulls'), tc: s.tc, tg: s.tg,
      legends: legends.length, legendCopies: legends.reduce((a, c) => a + copies(c), 0), heroes: heroes.length, heroCopies: heroes.reduce((a, c) => a + copies(c), 0),
      gold: s.gold, exp: s.exp, stone: s.stone, goldIn: sum(this.led.gold), goldOut: sum(this.spent.gold), expIn: sum(this.led.exp), expOut: sum(this.spent.exp), stoneIn: sum(this.led.stone), stoneOut: sum(this.spent.stone),
      stars: R.totalStars(s), dex: R.dexCount(s), pass: R.passLevel(s), battles: this.battles, left: Math.max(0, this.budget),
      dmAll: s.dm.all, dm: s.dm.c.join(''), stuck, why, dStage: this.nextStage() - stage0, dTower: s.tower.best - tower0, lvups: R.cnt(s, 'lvups') - lvups0,
      gearPlus: core.flatMap((k) => k.main.g).filter((u: number) => u).map((u: number) => R.gearOf(s, u)).reduce((a: number, g: any) => a + g.p, 0),
      gearGrades: core.slice(0, 4).flatMap((k) => k.main.g).filter((u: number) => u).map((u: number) => GEAR[R.gearOf(s, u).g].grade).join(''),
      bag: s.chars.length, gears: s.gears.length, pc: s.pc, hard: s.hstars ? R.hardCleared(s) : 0, hstars: s.hstars ? R.hardStars(s) : 0, hreg: s.hstars.filter((x: number, i: number) => i % 10 === 9 && x > 0).length,
      hell: R.hellCleared(s), xreg: s.xstars.filter((x: number, i: number) => i % 10 === 9 && x > 0).length, ess: s.ess, tr: t.reduce((a: number, c: any) => a + c.tr, 0),
    });
  }
  run(): any {
    for (let d = 1; d <= this.o.days; d++) this.runDay(d);
    return {
      opt: this.o, snaps: this.snaps, led: this.led, spent: this.spent, firstLegend: this.firstLegend, firstLegendPull: this.firstLegendPull, secondCopyDay: this.secondCopyDay,
      ch: this.ch, coins: this.coins, nbDay: this.nbDay, wk: this.wk, idle: this.idleBudget, ach: this.s.ach, cnt: this.s.cnt,
    };
  }
}

// ── 묶어서 돌리기 ──
const med = (a: number[]): number => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const mm = (a: number[]): string => `${med(a)} (${Math.min(...a)}–${Math.max(...a)})`;
const MILE = [1, 2, 3, 5, 7, 10, 12, 14, 17, 21, 25, 30, 35, 40, 45, 50, 60, 75, 90, 100, 120].filter((d) => d <= DAYS);
const HMILE = [10, 14, 21, 28, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100, 120].filter((d) => d <= DAYS);
const STARTERS = ['k_fire', 'k_water', 'k_wind', 'k_earth'];
function batch(name: string, base: Partial<Opt>): any {
  const runs: any[] = [];
  for (let i = 0; i < SEEDS; i++) {
    const o: Opt = { seed: i + 1, days: DAYS, budget: 40, events: false, payer: 0, startDow: (i % 7), starter: STARTERS[i % 4], gearPct: 0, ...base };
    runs.push(new Sim(o).run());
  }
  const out: string[] = [];
  out.push(`\n=== ${name} (${SEEDS} seeds, ${base.budget ?? 40} battles/day) ===`);
  out.push('day | stage cleared | tower | teamLv | teamSt | grades(4) | pulls | dia in | dia out | legends kinds/copies | hero copies | gold left | exp left | stone left | pass | dex');
  for (const d of MILE) {
    const at = runs.map((r) => r.snaps[d - 1]);
    const g = (k: string): number[] => at.map((x) => x[k]);
    const gradeAvg = at.reduce((a, x) => a + [...x.teamGrade].filter((c: string) => c === '2').length, 0) / at.length;
    const heroAvg = at.reduce((a, x) => a + [...x.teamGrade].filter((c: string) => c === '1').length, 0) / at.length;
    out.push([String(d).padStart(3), mm(g('stage')), mm(g('tower')), mm(g('teamLv')), med(g('teamSt')), `L${gradeAvg.toFixed(1)} H${heroAvg.toFixed(1)}`, mm(g('pulls')), med(g('diaIn')), med(g('diaOut')),
      `${med(g('legends'))}/${med(g('legendCopies'))}`, med(g('heroCopies')), med(g('gold')), med(g('exp')), med(g('stone')), med(g('pass')), med(g('dex'))].join(' | '));
  }
  // 다이아 수입 구간별 (하루 평균)
  const span = (a: number, b: number, k: string): number => med(runs.map((r) => (r.snaps[Math.min(b, DAYS) - 1][k] - (a > 1 ? r.snaps[a - 2][k] : 0)) / (Math.min(b, DAYS) - a + 1)));
  out.push('challenges (per run, whole period): daily tried ' + med(runs.map((r) => r.ch.tries)) + ' · cleared ' + med(runs.map((r) => r.ch.done)) + ' · no team ' + med(runs.map((r) => r.ch.skip)) + ' | weekly boss plays ' + med(runs.map((r) => r.ch.wb)) + ' · pts/play ' + med(runs.map((r) => Math.round(r.ch.pts / Math.max(1, r.ch.wb)))) + ' · steps ' + med(runs.map((r) => r.ch.steps)));
  out.push('dia income per day: d1 ' + span(1, 1, 'diaIn').toFixed(0) + ' · d2-3 ' + span(2, 3, 'diaIn').toFixed(0) + ' · d4-7 ' + span(4, 7, 'diaIn').toFixed(0) + ' · d8-14 ' + span(8, 14, 'diaIn').toFixed(0) + ' · d15-21 ' + span(15, 21, 'diaIn').toFixed(0) + ' · d22-30 ' + span(22, 30, 'diaIn').toFixed(0));
  out.push('pulls per day:      d1 ' + span(1, 1, 'pulls').toFixed(1) + ' · d2-3 ' + span(2, 3, 'pulls').toFixed(1) + ' · d4-7 ' + span(4, 7, 'pulls').toFixed(1) + ' · d8-14 ' + span(8, 14, 'pulls').toFixed(1) + ' · d15-21 ' + span(15, 21, 'pulls').toFixed(1) + ' · d22-30 ' + span(22, 30, 'pulls').toFixed(1));
  const srcs = (k: 'dia' | 'gold' | 'exp' | 'stone', which: 'led' | 'spent'): string => {
    const keys = new Set<string>(); for (const r of runs) for (const x of Object.keys(r[which][k])) keys.add(x);
    return [...keys].map((x) => [x, Math.round(runs.reduce((a, r) => a + (r[which][k][x] ?? 0), 0) / runs.length)] as [string, number]).sort((a, z) => z[1] - a[1]).map(([x, v]) => `${x} ${v}`).join(' · ');
  };
  out.push(`dia sources (${DAYS}d avg): ` + srcs('dia', 'led'));
  out.push('dia spent: ' + srcs('dia', 'spent'));
  out.push('gold sources: ' + srcs('gold', 'led'));
  out.push('gold spent: ' + srcs('gold', 'spent'));
  out.push('exp sources: ' + srcs('exp', 'led'));
  out.push('exp spent: ' + srcs('exp', 'spent'));
  out.push('stone sources: ' + srcs('stone', 'led') + '  | spent: ' + srcs('stone', 'spent'));
  out.push('first legend day: ' + runs.map((r) => r.firstLegend || '-').join(' ') + '  (pull # ' + runs.map((r) => r.firstLegendPull || '-').join(' ') + ')');
  out.push('second copy of a legend, day: ' + runs.map((r) => r.secondCopyDay || '-').join(' '));
  out.push('newbie 7 claimed on day: ' + [0, 1, 2, 3, 4, 5, 6].map((i) => `#${i + 1}:${med(runs.map((r) => r.nbDay[i] ?? 99))}(max ${Math.max(...runs.map((r) => r.nbDay[i] ?? 99))})`).join(' '));
  // 벽: 같은 스테이지에 머문 날
  const wall = new Map<number, { days: number; runs: Set<number>; why: Record<string, number>; max: number }>();
  runs.forEach((r, ri) => {
    let streak = 0, cur = -1;
    for (const x of r.snaps) {
      if (!x.stuck) { streak = 0; cur = -1; continue; }
      if (cur !== x.stage) { cur = x.stage; streak = 0; }
      streak++;
      const w = wall.get(x.stage) ?? { days: 0, runs: new Set<number>(), why: {}, max: 0 };
      w.days++; w.runs.add(ri); w.max = Math.max(w.max, streak);
      for (const y of (x.why || '?').trim().split(' ')) w.why[y] = (w.why[y] ?? 0) + 1;
      wall.set(x.stage, w);
    }
  });
  out.push('walls (next stage → runs stuck / avg days stuck in those runs / longest streak / reasons):');
  for (const [st, w] of [...wall.entries()].sort((a, z) => a[0] - z[0])) {
    if (st >= STAGES) continue;
    if (w.max < 3) continue;
    if (w.days / w.runs.size < 1.5 && w.runs.size < SEEDS / 3) continue;
    out.push(`  ${D.stageName(st)} (Lv${D.stageLevel(st)}): ${w.runs.size}/${SEEDS} runs · ${(w.days / w.runs.size).toFixed(1)} d · max ${w.max} · ${Object.entries(w.why).map(([k, v]) => k + ' ' + v).join(', ')}`);
  }
  out.push('HARD day | hard stages cleared | hard regions | hell stages | hell regions | essence left | team tr sum | teamLv | tower | dia in');
  for (const d of HMILE) { const at = runs.map((r) => r.snaps[d - 1]); const g = (k: string): number[] => at.map((x) => x[k]); out.push('H ' + [String(d).padStart(3), mm(g('hard')), mm(g('hreg')), mm(g('hell')), mm(g('xreg')), med(g('ess')), mm(g('tr')), mm(g('teamLv')), mm(g('tower')), med(g('diaIn'))].join(' | ')); }
  const RN = STAGES / 10;
  const dayOfK = (k: string, n: number): string => { const ds = runs.map((r) => r.snaps.find((x: any) => x[k] >= n)?.day ?? 999); return `${med(ds)}(${Math.min(...ds)}–${Math.max(...ds)})`; };
  out.push('normal region boss day: ' + Array.from({ length: RN }, (_, i) => `R${i + 1}:` + dayOfK('stage', (i + 1) * 10)).join(' '));
  out.push('hard region boss day:   ' + Array.from({ length: RN }, (_, i) => `H${i + 1}:` + dayOfK('hreg', i + 1)).join(' '));
  out.push('hard all done day: ' + dayOfK('hard', STAGES));
  out.push('hell region boss day (count): ' + Array.from({ length: RN }, (_, i) => `X${i + 1}:` + dayOfK('xreg', i + 1)).join(' '));
  out.push('hell stages cleared at end: ' + runs.map((r) => r.snaps[DAYS - 1].hell).join(' '));
  out.push('longest streak of days with no progress anywhere (stage/hard/hell/tower), per run: ' + runs.map((r) => { let b = 0, c = 0, at = 0; r.snaps.forEach((x: any) => { if (x.prog > 0) c = 0; else { c++; if (c > b) { b = c; at = x.day; } } }); return b + '@' + at; }).join(' '));
  out.push('same, only until hell is all done or day 60: ' + runs.map((r) => { let b = 0, c = 0; r.snaps.forEach((x: any) => { if (x.day > 60) return; if (x.prog > 0) c = 0; else { c++; if (c > b) b = c; } }); return b; }).join(' '));
  out.push('hard all 70 cleared on day: ' + runs.map((r) => r.snaps.find((x: any) => x.hard >= STAGES)?.day ?? '-').join(' '));
  out.push('hard region boss cleared on day (median, range): ' + [1, 2, 3, 4, 5, 6, 7].map((n) => { const ds = runs.map((r) => r.snaps.find((x: any) => x.hreg >= n)?.day ?? 99); return `H${n}:${med(ds)}(${Math.min(...ds)}–${Math.max(...ds)})`; }).join(' '));
  const done = runs.map((r) => r.snaps.find((x: any) => x.stage >= STAGES)?.day ?? 0);
  out.push('all 70 stages cleared on day: ' + done.map((x) => x || '-').join(' '));
  out.push('region boss cleared on day (median): ' + [10, 20, 30, 40, 50, 60, 70].map((n) => { const ds = runs.map((r) => r.snaps.find((x: any) => x.stage >= n)?.day ?? 99); return `R${n / 10}:${med(ds)}(${Math.min(...ds)}–${Math.max(...ds)})`; }).join(' '));
  out.push('daily all-missions bonus got (share of days): ' + (runs.reduce((a, r) => a + r.snaps.filter((x: any) => x.dmAll).length, 0) / (runs.length * DAYS)).toFixed(2)
    + ' · unused battle budget/day ' + (runs.reduce((a, r) => a + r.idle, 0) / (runs.length * DAYS)).toFixed(1)
    + ' · coins spent ' + med(runs.map((r) => r.coins)));
  const wsum = (w: 'end' | 'day', k: string): number => runs.reduce((a, r) => a + r.wk[w][k], 0);
  out.push('daily dungeons, weekend (Sat+Sun) share of the loot: gold ' + Math.round(wsum('end', 'gold') * 100 / Math.max(1, wsum('end', 'gold') + wsum('day', 'gold'))) + '% · exp ' + Math.round(wsum('end', 'exp') * 100 / Math.max(1, wsum('end', 'exp') + wsum('day', 'exp'))) + '% · stone ' + Math.round(wsum('end', 'stone') * 100 / Math.max(1, wsum('end', 'stone') + wsum('day', 'stone'))) + '% · runs ' + Math.round(wsum('end', 'runs') * 100 / Math.max(1, wsum('end', 'runs') + wsum('day', 'runs'))) + '%');
  out.push('dungeon best tier [gold, exp, gear] (median) on day 7 / 14 / 30: ' + [7, 14, 30].filter((d) => d <= DAYS).map((d) => [0, 1, 2].map((k) => med(runs.map((r) => r.snaps[d - 1].dg[k]))).join(',')).join(' / '));
  out.push('pass level at day 28 (median, range): ' + (DAYS >= 28 ? mm(runs.map((r) => Math.max(...r.snaps.slice(0, 28).map((x: any) => x.pass)))) : '-') + '  (highest level seen within the first 28 days)');
  const dmMiss = [0, 1, 2, 3, 4].map((i) => (runs.reduce((a, r) => a + r.snaps.filter((x: any) => x.dm[i] !== '1').length, 0) / (runs.length * DAYS)).toFixed(2));
  out.push('daily mission missed share [stage3, dg2, pull1, lvup3, tower1]: ' + dmMiss.join(' '));
  out.push('sample run (seed 1) end team: ' + runs[0].snaps[DAYS - 1].team.join(' ') + ' gear grades ' + runs[0].snaps[DAYS - 1].gearGrades + ' gear+ ' + runs[0].snaps[DAYS - 1].gearPlus);
  out.push('sample run (seed 1) per day: ' + runs[0].snaps.map((x: any) => `${x.day}:${x.stage}/${x.tower}${x.stuck ? '[' + x.why.trim() + ']' : ''}`).join(' '));
  return { name, text: out.join('\n'), runs };
}

const all: any[] = [];
const only = process.env.ONLY?.split(',');
const want = (k: string): boolean => !only || only.includes(k);
if (want('f2p')) all.push(batch('F2P, no events', {}));
if (want('ev')) all.push(batch('F2P, open attendance + cumulative pulls (14d) + return gift on day 15', { events: true }));
if (want('casual')) all.push(batch('F2P casual (15 battles/day), no events', { budget: 15 }));
if (want('heavy')) all.push(batch('F2P heavy (120 battles/day), events', { budget: 120, events: true }));
if (want('light')) all.push(batch('Light payer (first package 33 + normal sub 49 + normal pass 99 = 181 coins), events', { payer: 1, events: true }));
if (want('mid')) all.push(batch('Mid payer (light + premium sub 99 + premium pass 149 = 429 coins), events', { payer: 2, events: true }));
if (want('gear')) all.push(batch('F2P, events, 30% of dia 10-pulls on gear', { events: true, gearPct: 30 }));
const text = all.map((b) => b.text).join('\n');
console.log(text);
if (FLOG) writeFileSync(process.env.FLOG!, FLOG.join('\n') + '\n');
const dir = process.env.OUT;
if (dir) {
  writeFileSync(`${dir}/out-${LABEL}.txt`, text + '\n');
  writeFileSync(`${dir}/out-${LABEL}.json`, JSON.stringify(all.map((b) => ({ name: b.name, runs: b.runs }))));
}
