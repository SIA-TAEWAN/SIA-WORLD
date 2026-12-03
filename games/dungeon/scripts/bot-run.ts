/**
 * 자동 플레이로 판 돌려 보기: npm run bot -- [판 수=3] [직업=knight] [2P 직업] [--start=rat] [--route=rat,ox,snake,…] [--god] [--quiet]
 * 판마다 깬 장 · 장마다 틱 · 레벨 · 점수 · 이어하기 · 받은 피해 · 틱당 계산 시간, 그리고 기록을 처음부터 다시 돌린 시간 · 결과가 같은지 찍는다.
 * --route 가 없으면 봇은 본길 (곳간 → 외양간 → 동굴 → 용궁 → 초원 → 산속 사원 → 밤 골목 → 요괴 궁궐) 로 간다.
 * 장마다 다시 돌리기 시간 (서버가 장 단위로 다시 돌릴 때) 도 잰다: 장이 시작할 때 상태를 복사해 두고 그 장의 기록만 이어서 돌린다.
 */
import { RING_KINDS, botCommands, botInput, newBotMemo, MAIN_PATH } from '../src/bot.ts';
import {
  LogWriter, cloneState, createGame, hashState, isOver, replay, replayInto, resultOf, step, type ClassId, type Command, type GameOptions, type GameState,
} from '../src/rules.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const flags = all.filter((a) => a.startsWith('--'));
const args = all.filter((a) => !a.startsWith('--'));
const runs = Number(args[0] ?? 3);
const cls = (args[1] ?? 'knight') as ClassId;
const cls2 = args[2] as ClassId | undefined;
const start = flags.find((f) => f.startsWith('--start='))?.slice(8);
const route = flags.find((f) => f.startsWith('--route='))?.slice(8).split(',');
const god = flags.includes('--god');
const quiet = flags.includes('--quiet');
const trace = flags.includes('--trace');
const secFlag = flags.includes('--sections');
// 구간 · 보스방별 평균 틱 (--sections)
const secT = new Map<string, { n: number; t: number }>();
const seed0 = Number(flags.find((f) => f.startsWith('--seed='))?.slice(7) ?? 1000);

interface ChapterRow { id: string; ticks: number; cont: number; lv: number; replayMs: number; dmg: number; bossDmg: number; bossT: number }
const rows: ChapterRow[][] = [];
let clears = 0, wins = 0, contTotal = 0, usTotal = 0;
// 직업 비교용 합계 (1P 몫): 준 피해 (종류별) · 싸운 틱 (play 중 살아 있는 틱) · 주문 · 특수 버튼 · 받은 피해 · 쓰러짐 · 깬 장
const tot = { dealt: 0, byKind: {} as Record<string, number>, fightT: 0, spells: 0, shots: 0, taken: 0, deaths: 0, chapters: 0, chTicks: 0 };
for (let i = 0; i < runs; i++) {
  const seed = seed0 + i;
  const opts: GameOptions = { seed, players: cls2 ? [{ cls }, { cls: cls2 }] : [{ cls }], start, god, plan: route ?? MAIN_PATH };
  const s = createGame(opts);
  const memos = s.players.map(() => newBotMemo());
  const log = new LogWriter();
  const t0 = performance.now();
  const chRows: ChapterRow[] = [];
  let chStart = 0;
  let contStart = 0;
  let dmg = 0;
  let chDmg = 0, chBoss = 0, bossT0 = 0;
  let phase = s.phase;
  // 장 단위 다시 돌리기 재기: 장 시작 상태 + 그 장의 기록
  let snap: GameState = cloneState(s);
  let chLog = new LogWriter();
  while (!isOver(s) && s.tick < 60 * 60 * 90) {
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi])));
    const inp = s.players.map((_, pi) => botInput(s, pi, memos[pi]));
    log.push(inp, cmds);
    chLog.push(inp, cmds);
    step(s, inp, cmds);
    for (const e of s.events) {
      if (e.t === 'hurt') { dmg += e.dmg; chDmg += e.dmg; if (s.bossRoom) chBoss += e.dmg; }
      if (e.t === 'boss') bossT0 = s.tick;
      if (e.t === 'hit' && e.p === 0 && e.dmg > 0) { tot.dealt += e.dmg; tot.byKind[e.kind] = (tot.byKind[e.kind] ?? 0) + e.dmg; }
      if (e.t === 'freeze' && e.p === 0) tot.spells++;
      if (e.t === 'shoot' && e.p === 0) tot.shots++;
      if (e.t === 'hurt' && e.p === 0) tot.taken += e.dmg;
      if (e.t === 'die' && e.p === 0) tot.deaths++;
      if (trace && (e.t === 'die' || e.t === 'feather' || e.t === 'manaShield')) {
        const p = s.players[e.p];
        const near = s.enemies.filter((q) => Math.abs(q.x - p.x) < 300 * 16 && q.st !== 'dying').map((q) => `${q.kind}:${q.st}`).join(',');
        const hz = s.hazards.map((h) => h.kind).join(',');
        console.log(`  [${e.t}] p${e.p} ${s.region} 구간${s.section} 무리${s.wave}${s.bossRoom ? ' 보스방' : ''} 틱${s.tick - chStart} 근처 ${near} 장치 ${hz} 탄${s.shots.filter((o) => o.owner < 0).length} 체력${p.hp}/${p.maxHp} 포션${p.ring[RING_KINDS.indexOf('potion')]}+${p.ring[RING_KINDS.indexOf('bigPotion')]} 금화${p.gold} 갑옷${p.arm} 행동${p.act}`);
      }
    }
    if (s.phase === 'play' && !s.freeze && s.players[0].mode === 'play') tot.fightT++;
    if (secFlag && (s.phase === 'play' || s.phase === 'door')) {
      const k = `${s.region}:${s.bossRoom ? 'boss' : s.section}${s.bossRoom ? '' : s.lock ? '싸움' : '걷기'}`;
      const a = secT.get(k) ?? { n: 0, t: 0 };
      a.t++; secT.set(k, a);
    }
    if (s.phase === 'clear' && phase !== 'clear') {
      tot.chapters++; tot.chTicks += s.tick - chStart;
      const t1 = performance.now();
      const r = cloneState(snap);
      replayInto(r, chLog.toString(), chLog.commandsText());
      const rms = performance.now() - t1;
      if (hashState(r) !== hashState(s)) console.log(`  !! ${s.region} 장 단위 다시 돌리기가 다름`);
      chRows.push({ id: s.region, ticks: s.tick - chStart, cont: s.continuesUsed - contStart, lv: s.players[0].lv, replayMs: rms, dmg: chDmg, bossDmg: chBoss, bossT: bossT0 ? s.tick - bossT0 : 0 });
    }
    if (s.phase === 'intro' && phase !== 'intro') {
      chStart = s.tick; contStart = s.continuesUsed; chDmg = 0; chBoss = 0; bossT0 = 0;
      snap = cloneState(s);
      chLog = new LogWriter();
    }
    phase = s.phase;
  }
  const ms = performance.now() - t0;
  const text = log.toString();
  const cmdText = log.commandsText();
  const t1 = performance.now();
  const r = replay(opts, text, cmdText);
  const rms = performance.now() - t1;
  const same = hashState(r.state) === hashState(s);
  const res = resultOf(s);
  clears += res.chapters;
  if (res.won) wins++;
  contTotal += s.continuesUsed;
  rows.push(chRows);
  const us = ms / s.tick * 1000;
  usTotal += us;
  if (!quiet) {
    const ps = s.players.map((p) => `${p.cls} Lv${p.lv} 체력 ${p.hp}/${p.maxHp} 금화 ${p.gold} 처치 ${p.kills}${p.named ? (p.named === 2 ? ' 성검' : ' 저주') : ''}`).join(' · ');
    console.log(
      `시드 ${seed}: ${res.chapters}장 깸 (${res.path.join('→')}) · ${s.phase}${res.won ? ` 엔딩 ${res.ending}${res.trueEnd ? ' (진짜)' : ''}` : ''} · 이어하기 ${s.continuesUsed} · 받은 피해 ${dmg} · 최고 ${s.best}\n` +
      `   장별 ${chRows.map((c) => `${c.id} ${c.ticks}틱(${(c.ticks / 3600).toFixed(1)}분) Lv${c.lv} 피해${c.dmg}(보스${c.bossDmg})${c.cont ? ` 이어${c.cont}` : ''} 다시${c.replayMs.toFixed(0)}ms`).join(' / ')}\n` +
      `   ${ps}\n` +
      `   계산 ${us.toFixed(1)}µs/틱 · 기록 ${text.length}자 + 명령 ${cmdText.length}자 · 처음부터 다시 돌리기 ${rms.toFixed(0)}ms (${s.tick}틱) ${same ? '같음' : '다름!'}`,
    );
  }
}
// 장마다 평균
const byId = new Map<string, { n: number; t: number; c: number; lv: number; rms: number; b: number; d: number }>();
for (const rs of rows) for (const c of rs) {
  const a = byId.get(c.id) ?? { n: 0, t: 0, c: 0, lv: 0, rms: 0, b: 0, d: 0 };
  a.n++; a.b += c.bossT; a.d += c.dmg; a.t += c.ticks; a.c += c.cont; a.lv += c.lv; a.rms = Math.max(a.rms, c.replayMs);
  byId.set(c.id, a);
}
console.log(`합계 ${cls}${cls2 ? `+${cls2}` : ''}: ${runs}판 · 판당 깬 장 ${(clears / runs).toFixed(2)} · 끝까지 ${wins}/${runs} · 이어하기 합 ${contTotal} · 계산 평균 ${(usTotal / runs).toFixed(1)}µs/틱`);
console.log(`   장별 평균: ${[...byId.entries()].map(([id, a]) => `${id} ${Math.round(a.t / a.n)}틱(${(a.t / a.n / 3600).toFixed(1)}분) Lv${(a.lv / a.n).toFixed(1)} 보스${Math.round(a.b / a.n / 60)}초 피해${Math.round(a.d / a.n)} 이어${a.c} 다시≤${a.rms.toFixed(0)}ms ×${a.n}`).join(' · ')}`);
const per = (v: number) => (v / Math.max(1, tot.chapters)).toFixed(1);
console.log(`   1P: 장당 ${(tot.chTicks / Math.max(1, tot.chapters) / 3600).toFixed(2)}분 · 받은 피해/장 ${per(tot.taken)} · 쓰러짐 ${tot.deaths} · 준 피해/초 ${(tot.dealt / Math.max(1, tot.fightT) * 60).toFixed(1)} · 주문/장 ${per(tot.spells)} · 특수 쏘기/장 ${per(tot.shots)}`);
console.log(`   준 피해 종류별: ${Object.entries(tot.byKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v * 100 / Math.max(1, tot.dealt))}%`).join(' · ')}`);
if (secFlag) console.log(`   구간별 평균 초: ${[...secT.entries()].map(([k, a]) => `${k} ${Math.round(a.t / runs / 60)}`).join(' · ')}`);
