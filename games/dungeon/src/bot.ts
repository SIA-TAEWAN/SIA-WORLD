/**
 * 자동 플레이 봇 (npm run bot · 테스트 · ?duo=bot 의 2P). 엔진 상태만 보고 입력 비트를 낸다 — 사람처럼 누른 값이 그대로 기록된다.
 * 가까운 요괴 옆 (같은 깊이) 으로 가서 ⚔️, 날아오는 것은 점프, 보스 패턴은 피하고 빈틈에 친다.
 * 직업마다: 기사 막기 · 마법사 구슬 · 엘프 화살 · 도적 단검 · 상자 따기 · 성직자 언데드 없애기, 주문은 요괴가 많을 때.
 * 명령(이어하기 · 장 결과 건너뛰기 · 상점 · 갈림길 · 저주 무기)은 botCommands 가 낸다.
 */
import {
  BOSSES, CLASSES, COMBAT, DEPTH, ENEMIES, GIMMICK, HERO_BODY, INPUT, P, RING_KINDS, SHOP, VIEW_W, bossPhase, boltSpots, rainSpots, wallGap, isCast, ringIndex, spellMax, statuePos, yMinAt,
  type BossDef, type Command, type Enemy, type GameState, type Hero, type RingKind,
} from './rules.ts';

/** 봇이 고르는 본길 (PRD M3a 한 길): 곳간 → 외양간 → 동굴 → 용궁 → 초원 → 산속 사원 → 밤 골목 → 요괴 궁궐 */
export const MAIN_PATH = ['rat', 'ox', 'snake', 'dragon', 'horse', 'monkey', 'dog', 'pig'];

/** 보스 단계의 빠르기를 넣은 틱 */
function pacedOf(e: Enemy, b: BossDef, v: number) {
  const pace = bossPhase(e, b).ph.pacePct;
  return pace ? Math.trunc((v * pace) / 100) : v;
}

/** back: 석상 사이에 끼었을 때 왼쪽으로 물러나는 남은 틱 */
/**
 * novice: 초보 흉내 (난이도 맞추기용, `npm run novice`) — 가장 가까운 요괴 쪽으로 걸어가 ⚔️ 만 누르고 있는다.
 * 점프 · 막기 · 대시 · 특수 버튼 · 주문 · 던지기 · 메가크래시 · 피하기 없음, 체력 30% 아래면 포션 (있을 때). 상점은 포션만.
 * 요괴가 없을 때 길 찾기 (석상 비켜 가기 · 승강대 턱 점프 · 소품 부수기) 는 보통 봇과 같다.
 */
export interface BotMemo { t: number; last: number; stuck: number; lastX: number; bought: number; back: number; lastY: number; yStuck: number; novice?: boolean }
export const newBotMemo = (novice = false): BotMemo => ({ t: 0, last: 0, stuck: 0, lastX: 0, bought: 0, back: 0, lastY: 0, yStuck: 0, ...(novice ? { novice } : {}) });

const hittable = (e: Enemy) => e.st !== 'dying' && e.st !== 'down' && e.st !== 'getup' && !(e.st === 'enter' && e.z > 0 && ENEMIES[e.kind].ai !== 'winged') && e.st !== 'bUp' && e.st !== 'bAir' && e.st !== 'sleep' && e.st !== 'flee';
const isBossKind = (e: Enemy) => ENEMIES[e.kind].ai === 'boss';

/** 이 틱의 명령 (봇 하나 몫) */
export function botCommands(s: GameState, pi: number, m: BotMemo): Command[] {
  const p = s.players[pi];
  const out: Command[] = [];
  if (!p || p.mode === 'gone') return out;
  const c = (kind: Command['kind'], value: number) => out.push({ tick: s.tick, p: pi, kind, value });
  if (p.mode === 'dead' && p.actT >= 70 && s.continues > 0 && (s.phase === 'dead' || s.players.length === 2)) c('continue', 1);
  if (s.phase === 'clear' && s.phaseT === 60 && pi === 0) c('skip', 0);
  if (s.phase === 'shop' && !p.shopDone) {
    // 살 것: 무기 · 갑옷 → 포션 → 그 직업에 맞는 반지
    const hasW = p.wpn, hasA = p.arm;
    const want = m.novice ? ['potion', 'potion'] : [
      ...(hasW < 2 ? ['weapon2'] : []), ...(hasA < 2 ? ['armor2'] : []), ...(hasW < 1 ? ['weapon1'] : []), ...(hasA < 1 ? ['armor1'] : []),
      ...(p.feather ? [] : ['feather']), ...(p.acc.includes('hpRing') ? [] : ['acc:hpRing']), 'bigPotion', 'potion', 'potion', 'dagger5',
    ];
    const code = want.find((w, i) => i >= m.bought && SHOP.some((it) => it.code === w && it.price <= p.gold && s.chapter >= it.from));
    if (code && s.phaseT % 5 === pi) { m.bought = want.indexOf(code) + 1; c('buy', SHOP.findIndex((it) => it.code === code)); }
    else if (s.phaseT > 20) { c('shopDone', 0); m.bought = 0; }
  }
  if (s.phase === 'route' && p.routePick < 0 && s.phaseT > 10) {
    const want = s.plan[s.chapter] ?? MAIN_PATH[s.chapter];
    c('route', Math.max(0, s.routeOpts.indexOf(want)));
  }
  // 저주받은 무기는 집는다 (봇은 금화보다 힘)
  if (s.phase === 'play' && p.mode === 'play' && s.tick % 30 === 5 && s.drops.some((d) => d.kind === 'cursed' && Math.abs(d.x - p.x) < 50 * P && Math.abs(d.y - p.y) < 30 * P)) c('curse', 1);
  return out;
}

function ringAt(p: Hero, kind: RingKind) { return p.ring[ringIndex(kind)]; }

/**
 * 석상 · 잠든 석상 요괴 · 친구가 오른쪽 길을 막을 때 지나갈 깊이 (단위). 막히지 않았으면 지금 깊이, 갈 수 있는 줄이 없으면 null (물러난다).
 * 지금 옆에 겹쳐 선 것은 위아래로 가는 길을 막고, 바로 앞 (40px 안) 의 것은 오른쪽 길을 막는다.
 */
function freeLane(s: GameState, p: Hero): number | null {
  const obs: { x: number; y: number; bw: number; bd: number }[] = s.statues.map((q) => ({ ...statuePos(s, q), bw: GIMMICK.statueBw, bd: GIMMICK.statueBd }));
  for (const q of s.players) if (q !== p && q.mode === 'play' && q.where === p.where) obs.push({ x: q.x, y: q.y, bw: HERO_BODY.bw, bd: HERO_BODY.bd });
  // 잠든 석상 요괴도 몸이 길을 막는다 (봇은 잠든 요괴를 노리지 않음)
  for (const e of s.enemies) if (e.st === 'sleep') obs.push({ x: e.x, y: e.y, bw: ENEMIES[e.kind].bw, bd: ENEMIES[e.kind].bd });
  if (!obs.length) return p.y;
  let lo = yMinAt(s, p.x) + HERO_BODY.bd * P, hi = DEPTH - HERO_BODY.bd * P;
  const ahead: typeof obs = [];
  for (const o of obs) {
    const wx = (o.bw + HERO_BODY.bw + 2) * P, gap = (o.bd + HERO_BODY.bd + 2) * P;
    if (Math.abs(o.x - p.x) < wx) {
      if (Math.abs(o.y - p.y) < gap) continue;
      if (o.y < p.y) lo = Math.max(lo, o.y + gap); else hi = Math.min(hi, o.y - gap);
    } else if (o.x > p.x && o.x - p.x < wx + 40 * P) ahead.push(o);
  }
  const ok = (y: number) => ahead.every((o) => Math.abs(o.y - y) >= (o.bd + HERO_BODY.bd + 2) * P);
  if (ok(p.y)) return p.y;
  for (let d = 4 * P; d < DEPTH; d += 4 * P) {
    if (p.y - d >= lo && ok(p.y - d)) return p.y - d;
    if (p.y + d <= hi && ok(p.y + d)) return p.y + d;
  }
  return null;
}

/** 봇이 보스를 칠 때 (그 밖에는 피하기가 먼저) */
const BOSS_OPEN: readonly string[] = ['bGap', 'bStag', 'bDizzy', 'chase', 'bSummon', 'bVolley', 'bBreath', 'bGust', 'bBolt', 'bRain', 'bWall'];

export function botInput(s: GameState, pi: number, m: BotMemo): number {
  m.t++;
  const p = s.players[pi];
  if (!p || p.mode !== 'play') return 0;
  if (s.phase === 'intro') return m.t % 2 ? INPUT.ATTACK : 0;
  if (s.phase !== 'play' || s.freeze) return 0;
  const cls = CLASSES[p.cls];
  let v = 0;
  const tap = (bit: number) => { if (!(m.last & bit)) v |= bit; };
  const done = () => { m.last = v; return v; };
  // 붙잡히면 연타
  if (p.act === 'grabbed') { tap(INPUT.ATTACK); return done(); }
  // 숨은 방: 오른쪽 출구로
  if (p.where === 'room') { v |= INPUT.RIGHT; return done(); }
  if (p.where === 'wait') return 0;

  // 링 칸 고르기 → 쓰기
  const useKind = (kind: RingKind) => {
    const k = ringIndex(kind);
    if (p.sel !== k) { tap(INPUT.RING_NEXT); return done(); }
    tap(INPUT.ITEM);
    return done();
  };
  const nov = !!m.novice;
  if (nov && p.hp * 100 < p.maxHp * 30 && p.act === 'none') {
    if (ringAt(p, 'bigPotion') > 0) return useKind('bigPotion');
    if (ringAt(p, 'potion') > 0) return useKind('potion');
  }
  const lowHp = p.hp * 100 < p.maxHp * 35;
  if (!nov && lowHp && p.act === 'none') {
    if (ringAt(p, 'bigPotion') > 0) return useKind('bigPotion');
    if (ringAt(p, 'potion') > 0) return useKind('potion');
    if (cls.spells.includes('heal') && ringAt(p, 'heal') > 0 && s.spellLock === 0) return useKind('heal');
    if (ringAt(p, 'rHeal') > 0 && s.spellLock === 0) return useKind('rHeal');
  }
  // 날아오는 것은 점프
  if (!nov) for (const o of s.shots) {
    if (o.owner >= 0) continue;
    const ahead = (p.x - o.x) * Math.sign(o.vx);
    const eta = ahead / Math.max(1, Math.abs(o.vx));
    if (ahead > 0 && eta >= (o.kind === 'boulder' ? 4 : 3) && eta <= (o.kind === 'boulder' ? 12 : 16) && Math.abs(o.y - p.y) < (o.kind === 'boulder' ? 40 : 30) * P && p.z === 0 && (p.act === 'none' || p.act === 'shoot')) { v = 0; tap(INPUT.JUMP); return done(); }
  }
  // 황소 · 말 탄 요괴 줄 피하기
  if (!nov) for (const h of s.hazards) {
    if ((h.kind !== 'bull' && h.kind !== 'rider') || Math.abs(h.y - p.y) > 30 * P) continue;
    v |= h.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
    return done();
  }
  // 규칙 19 변종: 돌진 도깨비가 몸을 낮추면 (wind · rush) 줄에서 비킴, 큰 방망이 도깨비 내려치기 직전엔 점프
  if (!nov) for (const e of s.enemies) {
    const d = ENEMIES[e.kind];
    if (d.ai === 'rusher' && (e.st === 'wind' || e.st === 'rush') && (p.x - e.x) * e.dir > 0 && Math.abs(p.y - e.y) < 34 * P && Math.abs(p.x - e.x) < 420 * P) {
      v |= e.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
      return done();
    }
    if (d.quake && e.st === 'wind' && e.t >= d.atk.wind - 12 && Math.abs(p.x - e.x) < (d.quake.radius + 80) * P && Math.abs(p.y - e.y) < 70 * P && p.z === 0 && p.act === 'none') { tap(INPUT.JUMP); return done(); }
  }
  // 불길 (불 뿜는 석상 · 보스 불길) 줄에서 비킴
  if (!nov) for (const h of s.hazards) {
    if (h.kind !== 'breath' || h.hitP & (1 << p.idx)) continue;
    const ahead = (p.x - h.x) * h.dir;
    if (ahead > -20 * P && ahead <= h.r * P + 30 * P && Math.abs(p.y - h.y) <= 34 * P) {
      v |= h.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
      return done();
    }
  }
  // 불 뿜는 석상 앞 줄: 곧 뿜으면 그 줄에 들어가지 않음
  if (!nov) for (const pr of s.props) {
    if (pr.kind !== 'fireStatue' || pr.broken) continue;
    const every = Math.max(30, pr.every);
    const soon = every - (s.tick % every);
    const ahead = (p.x - pr.x) * pr.dir;
    if (soon < 50 && ahead > 0 && ahead <= pr.range * P + 30 * P && Math.abs(p.y - pr.y) <= 34 * P) {
      v |= pr.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
      return done();
    }
  }

  const foes = s.enemies.filter((e) => e.st !== 'dying' && e.st !== 'sleep' && e.x > s.camX - 20 * P && e.x < s.camX + VIEW_W + 20 * P);
  const boss = foes.find(isBossKind);
  if (boss && !nov) {
    // 돌진 줄 피하기
    if ((boss.st === 'bWarn' || boss.st === 'bCharge') && Math.abs(boss.y - p.y) < 70 * P) {
      // 위 · 아래 가운데 갈 수 있는 쪽으로 (화면 끝에서 오가며 멈추지 않게)
      const up = boss.y - 72 * P >= 22 * P && (boss.y >= p.y || boss.y + 72 * P > 150 * P);
      v |= up ? INPUT.UP : INPUT.DOWN;
      if (Math.abs(boss.x - p.x) < 150 * P) v |= boss.x >= p.x ? INPUT.LEFT : INPUT.RIGHT;
      if (p.act === 'atk') tap(INPUT.DASH);
      return done();
    }
    if ((boss.st === 'bAir' || boss.st === 'bUp') && Math.abs(boss.aimX - p.x) < 190 * P && Math.abs(boss.aimY - p.y) < 80 * P) {
      let left = boss.aimX >= p.x;
      if (left && p.x < s.camX + 120 * P) left = false;
      if (!left && p.x > s.camX + VIEW_W - 120 * P) left = true;
      v |= left ? INPUT.LEFT : INPUT.RIGHT;
      const sl = BOSSES[boss.kind]?.slam;
      const ry = Math.trunc((sl?.radius ?? 120) * 45 / 100 + 18) * P;
      const yUp = boss.aimY - ry, yDown = boss.aimY + ry;
      const ty = yUp < 22 * P ? yDown : yDown > 150 * P ? yUp : (Math.abs(yUp - p.y) <= Math.abs(yDown - p.y) ? yUp : yDown);
      if (Math.abs(ty - p.y) > 3 * P) v |= ty < p.y ? INPUT.UP : INPUT.DOWN;
      if (p.act === 'atk') tap(INPUT.DASH);
      return done();
    }
    // 바위 던지기: 다른 줄로 비켜섬
    if (boss.st === 'bThrow' && Math.abs(boss.y - p.y) < 50 * P) {
      v |= boss.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
      return done();
    }
    // 땅 울리기: 점프
    if (boss.st === 'bStomp' && boss.t >= 40 && p.z === 0) { tap(INPUT.JUMP); return done(); }
    const b = BOSSES[boss.kind];
    if (b) {
      // 줄 불길 · 회오리 바람: 예고 동안 보스 줄에서 비킴
      if ((boss.st === 'bBreath' || (boss.st === 'bGust' && (p.x - boss.x) * boss.dir > 0)) && Math.abs(boss.y - p.y) < 62 * P) {
        if (p.act === 'atk') tap(INPUT.DASH);
        v |= boss.y >= 78 * P ? INPUT.UP : INPUT.DOWN;
        if (p.y < 30 * P) v = (v & ~INPUT.UP) | INPUT.DOWN;
        if (p.y > 126 * P) v = (v & ~INPUT.DOWN) | INPUT.UP;
        return done();
      }
      // 탄 여러 발: 보스 앞이면 서서 기다렸다가 탄이 닿기 직전에 점프 (땅에 깔린 탄)
      if (boss.st === 'bVolley' && b.volley && (p.x - boss.x) * boss.dir > 0 && Math.abs(boss.y - p.y) < 110 * P) {
        const vo = b.volley;
        const wind = pacedOf(boss, b, vo.wind);
        const travel = Math.max(0, Math.trunc((Math.abs(p.x - boss.x) - (ENEMIES[boss.kind].bw + 10) * P) / (vo.speed * P)));
        const n = vo.every === 0 ? 1 : vo.n;
        for (let i = 0; i < n; i++) {
          const arrive = wind + i * vo.every + travel;
          if (boss.t >= arrive - 9 && boss.t <= arrive - 3 && p.z === 0 && p.act === 'none') { tap(INPUT.JUMP); return done(); }
        }
        if (p.act === 'atk' && boss.t >= wind + travel - 14) tap(INPUT.DASH);
        return done();
      }
      // 번개: 예고 자리에서 벗어남
      // 떨어지는 것 (규칙 19 rain) 도 같은 식으로
      const zone = boss.st === 'bBolt' && b.bolt ? { rad: b.bolt.radius, k: 60, spots: boltSpots(s, boss) }
        : boss.st === 'bRain' && b.rain ? { rad: b.rain.radius, k: 55, spots: rainSpots(s, boss) } : null;
      if (zone) {
        const r = (zone.rad + 24) * P, ry = Math.trunc(zone.rad * P * zone.k / 100) + 16 * P;
        const spots = zone.spots;
        const safe = (x: number, y: number) => spots.every((q) => Math.abs(x - q.x) > r || Math.abs(y - q.y) > ry);
        if (!safe(p.x, p.y)) {
          // 가장 빨리 닿는 안전한 자리 (옆으로 1px = 앞뒤로 1.4px 쯤)
          let best: [number, number] | null = null, bestCost = 1e9;
          for (let dx = -240; dx <= 240; dx += 20) for (let dy = -90; dy <= 90; dy += 10) {
            const x = p.x + dx * P, y = p.y + dy * P;
            if (x < s.camX + 50 * P || x > s.camX + VIEW_W - 50 * P || y < 20 * P || y > 150 * P || !safe(x, y)) continue;
            const cost = Math.max(Math.abs(dx) * 10, Math.abs(dy) * 14);
            if (cost < bestCost) { bestCost = cost; best = [x, y]; }
          }
          if (best) {
            if (Math.abs(best[0] - p.x) > 6 * P) v |= best[0] > p.x ? INPUT.RIGHT : INPUT.LEFT;
            if (Math.abs(best[1] - p.y) > 3 * P) v |= best[1] > p.y ? INPUT.DOWN : INPUT.UP;
            // 칼질 중이거나 멀면 대시로 끊고 빠져나감
            if (Math.abs(best[0] - p.x) > 40 * P || p.act === 'atk') tap(INPUT.DASH);
            return done();
          }
        }
      }
      // 탄 벽 (규칙 19): 보스 앞이면 빈 줄로 (못 가면 날아오는 탄은 위에서 점프)
      if (boss.st === 'bWall' && b.wall && (p.x - boss.x) * boss.dir > 0) {
        const gy = wallGap(s, boss);
        if (Math.abs(gy - p.y) > 6 * P) {
          v |= gy > p.y ? INPUT.DOWN : INPUT.UP;
          if (p.act === 'atk') tap(INPUT.DASH);
          return done();
        }
      }
      // 휩쓸기: 때맞춰 점프
      if (boss.st === 'bSweep' && b.sweep && Math.abs(p.x - boss.x) <= (b.sweep.radius + 60) * P && Math.abs(p.y - boss.y) <= 80 * P) {
        const warn = pacedOf(boss, b, b.sweep.warn);
        // 휘두르던 칼이 끝난 뒤에 뛴다 (칼질 중 점프 = 올려치기라 안 뜸)
        if (boss.t >= warn - 20 && p.z === 0 && p.act === 'none') { tap(INPUT.JUMP); return done(); }
        return done();
      }
      // 사라졌다 등 뒤에서 베기: 나타나면 거리를 벌림
      if (boss.st === 'bBlink' && b.blink && boss.aimX === 0 && boss.t < b.blink.out + pacedOf(boss, b, b.blink.wind) + 2) {
        if (cls.special.kind === 'guard' && Math.abs(boss.y - p.y) < 40 * P) { v |= INPUT.SPECIAL; if ((boss.x - p.x) * p.dir < 0) v |= boss.x > p.x ? INPUT.RIGHT : INPUT.LEFT; return done(); }
        v |= boss.y >= p.y ? INPUT.UP : INPUT.DOWN;
        if (p.y < 30 * P) v = (v & ~INPUT.UP) | INPUT.DOWN;
        if (p.y > 126 * P) v = (v & ~INPUT.DOWN) | INPUT.UP;
        return done();
      }
    }
  }

  // 주문: 요괴가 많거나 보스 빈틈
  const visible = foes.filter(hittable);
  if (!nov && p.act === 'none' && s.spellLock === 0) {
    const attack: RingKind[] = ['meteor', 'fireball', 'bolt', 'ice', 'arrow', 'hold', 'rFireball', 'rBolt', 'rIce', 'rArrow'];
    const many = visible.length >= 3 || (boss && (boss.st === 'bGap' || boss.st === 'bDizzy' || boss.st === 'bStag'));
    if (many) for (const k of attack) if (ringAt(p, k) > 0 && (k !== 'hold' || !boss)) return useKind(k);
    if (visible.length >= 2) for (const k of ['haste', 'bless', 'holy'] as RingKind[]) if (ringAt(p, k) > 0 && p.haste === 0 && p.bless === 0 && p.holy === 0) return useKind(k);
  }
  // 성직자: 언데드 · 둘러싸이면 언데드 없애기
  if (!nov && cls.special.kind === 'turn' && p.spCd === 0 && p.act === 'none') {
    const close = visible.filter((e) => !isBossKind(e) && Math.abs(e.x - p.x) < 200 * P && Math.abs(e.y - p.y) < 60 * P);
    if (close.some((e) => ENEMIES[e.kind].undead) || close.length >= 3) { tap(INPUT.SPECIAL); return done(); }
  }
  // 둘러싸이면 메가크래시
  const near = visible.filter((e) => Math.abs(e.x - p.x) < 110 * P && Math.abs(e.y - p.y) < 40 * P).length;
  if (!nov && near >= 3 && p.hp * 100 > p.maxHp * 40 && (p.act === 'none' || p.act === 'hurt')) {
    if (!(m.last & (INPUT.ATTACK | INPUT.JUMP))) { v = INPUT.ATTACK | INPUT.JUMP; return done(); }
  }

  let tgt: Enemy | null = null;
  let bd = 0;
  for (const e of visible) {
    const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y) * 2;
    if (!tgt || d < bd) { tgt = e; bd = d; }
  }
  // 도적: 상자 따기
  if (!nov && p.cls === 'thief' && !tgt) {
    const chest = s.props.find((o) => !o.broken && o.kind === 'chest' && !o.alt && !o.sealed && Math.abs(o.x - p.x) < 300 * P && o.x > s.camX && o.x < s.camX + VIEW_W);
    if (chest) {
      if (Math.abs(chest.x - p.x) < 70 * P && Math.abs(chest.y - p.y) < 24 * P) { if (p.act !== 'pick') tap(INPUT.SPECIAL); return done(); }
      v |= chest.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
      if (Math.abs(chest.y - p.y) > 6 * P) v |= chest.y > p.y ? INPUT.DOWN : INPUT.UP;
      return done();
    }
  }
  const prop = s.props.find((o) => !o.broken && o.hp > 0 && !o.alt && Math.abs(o.x - p.x) < 90 * P && Math.abs(o.y - p.y) < 26 * P && (o.x - p.x) * p.dir > 0);
  if (!tgt) {
    if (prop) { v |= INPUT.ATTACK; return done(); }
    // 석상 기믹: 문 앞이면 석상을 밀어 본다 (봇은 칸을 풀지 않음 — 모든 석상을 오른쪽으로)
    if (s.lock && !s.lift) return done();
    // 승강대 절벽 턱: 오른쪽 끝에서 오른쪽으로 점프
    if (s.lift && s.lift.ledge > 0 && pi === 0) {
      v |= INPUT.RIGHT;
      if (p.x > s.camX + VIEW_W - 80 * P) tap(INPUT.JUMP);
      return done();
    }
    if (s.lift && !s.lift.arrived) return done();
    v |= INPUT.RIGHT;
    const mid = 78 * P;
    if (p.x === m.lastX) m.stuck++; else m.stuck = 0;
    m.lastX = p.x;
    // 석상이 앞을 막으면: 막히지 않은 줄로 비켜 간다 (그 줄에 닿을 때까지는 오른쪽으로 밀지 않음)
    if (m.back > 0) {
      m.back--;
      v = INPUT.LEFT | (p.y < mid ? INPUT.DOWN : INPUT.UP);
      return done();
    }
    const lane = freeLane(s, p);
    if (lane === null) { m.back = 40; return done(); }
    if (Math.abs(lane - p.y) > 2 * P) {
      v &= ~INPUT.RIGHT;
      v |= lane > p.y ? INPUT.DOWN : INPUT.UP;
      if (m.stuck > 60) m.back = 40;
      return done();
    }
    if (m.stuck > 10) v |= (m.t >> 5) % 2 ? INPUT.UP : INPUT.DOWN;
    else if (Math.abs(p.y - mid) > 30 * P) v |= p.y < mid ? INPUT.DOWN : INPUT.UP;
    // 2P 는 1P 를 따라감
    // (석상 사이에서는 기다리지 않음 — 좁은 틈을 막고 서 있지 않게)
    if (pi === 1 && s.players[0].mode === 'play' && p.x > s.players[0].x + 60 * P && !s.statues.length) v &= ~INPUT.RIGHT;
    return done();
  }
  // 길을 막는 소품은 부순다
  if (prop && (tgt.x - p.x) * p.dir > 0 && Math.abs(prop.x - p.x) < Math.abs(tgt.x - p.x)) { if (m.stuck > 3 || Math.abs(prop.y - tgt.y) < 40 * P) { v |= INPUT.ATTACK; return done(); } }
  if (p.x === m.lastX) m.stuck++; else m.stuck = 0;
  m.lastX = p.x;
  const d = ENEMIES[tgt.kind];
  const adx = Math.abs(tgt.x - p.x);
  const isBoss = isBossKind(tgt);
  // 멀리서 쏘는 직업: 멀면 특수 버튼 (방패 요괴 앞은 안 쏨)
  const lo = Math.min(p.x, tgt.x), hi = Math.max(p.x, tgt.x);
  const clear = !s.props.some((o) => !o.broken && !o.alt && !o.hidden && o.x > lo && o.x < hi && Math.abs(o.y - p.y) < 46 * P);
  if (!nov && cls.special.kind === 'shot' && clear && !isBoss && !d.guardFront && Math.abs(tgt.y - p.y) <= COMBAT.tol * P && adx > 150 * P && adx < 520 * P) {
    if ((tgt.x - p.x) * p.dir < 0) v |= tgt.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
    else v |= INPUT.SPECIAL;
    return done();
  }
  // 던지는 아이템 (단검 등)
  if (!nov && adx > 140 * P && adx < 420 * P && Math.abs(tgt.y - p.y) <= COMBAT.tol * P && p.act === 'none' && (tgt.x - p.x) * p.dir > 0) {
    for (const k of ['dagger', 'sarrow', 'dart', 'hammer'] as RingKind[]) if (ringAt(p, k) > 0 && !isCast(k)) return useKind(k);
  }
  const side = p.x >= tgt.x ? 1 : -1;
  const reach = Math.min(70, cls.combo[0].reach);
  // 방패 · 그림자: 등 뒤로 돌아가 친다 · 도적은 언제나 등 뒤를 노림
  // 같은 줄로 가려는데 깊이가 안 바뀜 = 요괴 몸에 막혀 위아래로 못 감 (등 뒤로 지나가다 요괴가 먼저 돌아서면 서로 맴돈다):
  // 잠깐은 대시로 지나가 보고, 그래도 안 되면 등 뒤를 포기하고 옆에서 친다
  if (Math.abs(tgt.y - p.y) > 4 * P && p.y === m.lastY && p.act === 'none') m.yStuck++; else if (p.y !== m.lastY) m.yStuck = Math.max(0, m.yStuck - 30);
  m.lastY = p.y;
  const wantBack = !nov && (d.guardFront || (p.cls === 'thief' && d.ai === 'melee')) && !isBoss && m.stuck < 30 && m.yStuck < 90;
  const backSide = -tgt.dir;
  const s2 = wantBack ? backSide : side;
  const wantX = tgt.x + s2 * (reach + d.bw - 20) * P;
  const dx = wantX - p.x;
  const dy = tgt.y - p.y;
  const aligned = Math.abs(dy) <= (COMBAT.tol - 4) * P;
  const inRange = adx <= (reach + d.bw) * P;
  const facing = (tgt.x - p.x) * p.dir > 0;
  // 날개 요괴: 점프 공격
  if (d.ai === 'winged' && tgt.z > 40 * P && aligned && adx < (reach + d.bw + 20) * P) {
    if (p.z === 0) tap(INPUT.JUMP); else tap(INPUT.ATTACK);
    if (!facing) v |= tgt.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
    return done();
  }
  // 기사: 보스 돌진 · 던지기 앞에서는 막기
  if (!nov && cls.special.kind === 'guard' && tgt.st === 'wind' && inRange && aligned && facing && d.atk.dmg >= 14 && !d.guardFront) { v |= INPUT.SPECIAL; return done(); }
  if (aligned && inRange && (!wantBack || Math.abs(dx) < 24 * P || (tgt.st !== 'idle' && tgt.st !== 'chase'))) {
    if (!facing) v |= tgt.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
    if (nov || !isBoss || BOSS_OPEN.includes(tgt.st)) v |= INPUT.ATTACK;
    return done();
  }
  if (Math.abs(dx) > 6 * P) v |= dx > 0 ? INPUT.RIGHT : INPUT.LEFT;
  if (m.stuck > 20) v |= (m.t >> 6) % 2 ? INPUT.UP : INPUT.DOWN;
  else if (Math.abs(dy) > 4 * P) v |= dy > 0 ? INPUT.DOWN : INPUT.UP;
  // 초보도 오래 막히면 옆으로 비켜 걸어 본다 (돌아가는 길)
  if (nov) {
    if (m.stuck > 120) { m.back = 90; m.stuck = 0; }
    if (m.back > 0) { m.back--; v = (v & ~(INPUT.LEFT | INPUT.RIGHT)) | (m.back > 45 ? INPUT.RIGHT : 0); }
    return done();
  }
  if (Math.abs(dx) > 260 * P && Math.abs(dy) < 20 * P && p.act === 'none' && !isBoss) tap(INPUT.DASH);
  else if (wantBack && m.yStuck > 12 && m.yStuck % 20 === 13 && Math.abs(dx) > 30 * P && p.act === 'none') tap(INPUT.DASH);
  return done();
}

export { RING_KINDS, spellMax };
