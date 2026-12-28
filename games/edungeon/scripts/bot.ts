/**
 * 난이도 재기: 봇이 처음부터 이야기를 따라 층을 깨며 장비를 갈아 끼우고 기술을 찍는다. 규칙(rules.ts)과 전투(world.ts)를 그대로 쓴다.
 *   npx tsx 없이:  node --experimental-strip-types scripts/bot.ts [기사=fire] [최대 판=60] [씨앗=1] [어느 난이도까지=0] [심연 판=0: 이야기 뒤에 이어서]
 * 줄마다: 층 · 레벨 · 전투력 · 걸린 시간 · 남은 체력 · 결과
 */
import { DIFFS, ELEMS, K, KNIGHTS, REGIONS, type Elem } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { canWear, meets, enhanceCost, enhancePct, newState, regionOpen, runAction, nextNode, statPoints, statsOf, type ActionId, type EdState, type Reward } from '../../../supabase/functions/_shared/edungeon/rules.ts';
import { STAT_PLAN } from '../../../supabase/functions/_shared/edungeon/tree.ts';
import { Bot } from '../src/sim/bot.ts';
import { World, type Input } from '../src/sim/world.ts';

const [who = 'fire', maxS = '60', seedS = '1', diffS = '0', deepS = '0'] = process.argv.slice(2);
const rng = new Rng(Number(seedS)), rnd = () => rng.next() / 4294967296;
let now = 1_800_000_000_000, n = 0;
const cx = { get now() { return now; }, rnd: () => rng.next(), uuid: () => `r${n++}` };
let st: EdState = newState(now, 1);
const act = (a: ActionId, ...args: unknown[]) => { const r = runAction(st, a, args, cx); st = r.state; return r.out; };
const attempt = (a: ActionId, ...args: unknown[]) => { try { act(a, ...args); return true; } catch { return false; } };

function outfit(): void {
  if (statPoints(st) > 0) act('statAuto');
  // 더 센 장비로 갈아 끼우고 나머지는 분해, 남는 재료로 무기 · 갑옷 강화, 기술 점수
  for (let again = true; again;) {
    again = false;
    for (const it of st.bag) if (canWear(st, it) && meets(st, it)) for (const key of it.s === 'ring' ? ['ring1', 'ring2'] : [it.s]) if (statsOf(st, { ...st.eq, [key]: it }).power > statsOf(st).power * 1.005) { act('equip', it.id, key); again = true; break; }
  }
  if (st.bag.length) attempt('melt', st.bag.map((x) => x.id));
  for (let i = 0; i < 40; i++) {
    const it = Object.values(st.eq).filter((x) => x.e < 6 && enhancePct(x.e) >= 55).sort((a, b) => a.e - b.e || (a.s === 'weapon' ? -1 : 1))[0];
    if (!it) break;
    const c = enhanceCost(it); if (st.gold < c.gold || st.dust < c.dust) break;
    act('enhance', it.id);
  }
  if (nextNode(st) >= 0) act('skillAuto');
  // 보석: 빈 홈마다 그 칸에서 전투력이 가장 많이 오르는 것을 박는다 (무기 = 공격 · 방어구 = 생존 · 장신구 = 보조). 전투력에 안 잡히는 것(골드)은 남은 홈에
  for (const key of Object.keys(st.eq)) for (;;) {
    const it = st.eq[key], i = it.j.indexOf(''), have = Object.keys(st.gems).filter((g) => st.gems[g] > 0); if (i < 0 || !have.length) break;
    const rank = (g: string) => { const j = [...it.j]; j[i] = g; return statsOf(st, { ...st.eq, [key]: { ...it, j } }).power * 10 + Number(g.slice(-1)); };
    act('gem', it.id, i, have.sort((a, b) => rank(b) - rank(a))[0]);
  }
}
if (process.env.PLAN) STAT_PLAN[who as Elem] = process.env.PLAN.split(',').map(Number); // 능력치를 다르게 찍어 보기
let total = 0, lost = 0, streak = 0;
const maxDiff = Number(diffS);
for (let run = 0; run < Number(maxS); run++) {
  outfit();
  let region = -1, diff = 0;
  for (let d = 0; d <= maxDiff && region < 0; d++) for (let r = 0; r < REGIONS.length; r++) if (regionOpen(st, r, d) && st.cleared[d][r] < K.floors) { region = r; diff = d; break; }
  if (region < 0) { console.log('모두 깼다'); break; }
  // 두 번 이어 지면 한 층 아래(1층 · 3층)에서 키운다
  let floor = Math.min(K.floors, st.cleared[diff][region] + 1);
  if (streak >= 2) { floor = floor > 3 ? 3 : 1; streak = 0; }
  const want = ELEMS.includes(who as Elem) ? (who as Elem) : ELEMS[(region + 1) % 4];
  if (st.knight !== want) attempt('knight', want);
  if (process.env.ARM && st.eq.weapon) st.eq.weapon.b = ELEMS.indexOf(want) * 2 + Number(process.env.ARM);
  if (process.env.LOAD) st.load[want] = [...process.env.LOAD].map(Number);
  act('start', 'story', region, floor, diff);
  const w = new World({ st, run: st.run, rnd }), bot = new Bot(0.7, rnd), inp: Input = { mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null };
  const drops = Object.values(st.run!.drops).map((x) => x.g), lv = st.lv, pw = statsOf(st).power;
  let ticks = 0;
  while (w.endT < 1.5 && ticks++ < 60 * 900) { bot.think(w, inp); w.step(inp); w.events.length = 0; }
  if (!w.done) w.time = Math.min(w.time, 899);
  now += w.time * 1000 + 20_000; total += w.time;
  if (process.env.DBG) console.log(JSON.stringify({ ...w.result(), kills: w.kills.length, picks: w.picks.length }), w.done, ticks, w.floor.mobs.length);
   
  const res = act('finish', st.run!.id, w.result()).reward as Reward;
  if (w.done !== 'won') { lost++; streak++; } else streak = 0;
  console.log(`${REGIONS[region].name.slice(0, 2)} ${DIFFS[diff].name} ${String(floor).padStart(2)}층 Lv${lv}→${st.lv} 힘${pw} ${Math.round(w.time)}초 몹${w.floor.mobs.length} 처치${w.kills.length} 물약${w.result().pots} 체력${Math.round((w.hero.hp / w.stats.hp) * 100)}% ${w.done ?? '시간초과'} 드롭[${drops.sort().join('')}] ${res.unlocked.join(' · ')}`);
}
for (let i = 0; i < Number(deepS); i++) {
  outfit(); const deep = st.abyss.best + 1; if (!attempt('start', 'abyss', deep)) break;
  const w = new World({ st, run: st.run, rnd }), bot = new Bot(0.7, rnd), inp: Input = { mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null }, lv = st.lv;
  while (w.endT < 1.5 && w.time < 900) { bot.think(w, inp); w.step(inp); w.events.length = 0; }
  now += w.time * 1000 + 20_000; total += w.time;  
  act('finish', st.run!.id, w.result()); if (w.done !== 'won') lost++;
  console.log(`심연 ${deep}층 Lv${lv}→${st.lv} 힘${statsOf(st).power} ${Math.round(w.time)}초 ${w.done}`);
}
console.log(`${KNIGHTS[st.knight].name}: ${Math.round(total / 60)}분, 진 판 ${lost}, Lv${st.lv}, 골드 ${st.gold}, 조각 ${st.dust}`);
