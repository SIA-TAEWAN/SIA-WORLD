/**
 * 멈춤(소프트락) 찾기: 봇이 판을 끝까지 돌리며 '진척'이 60초(게임 시간) 동안 없으면 멈춤으로 본다.
 * 진척 = 화면이 오른쪽으로 감 · 요괴 쓰러뜨림 · 보스 체력이 줄어듦 · 단계 / 장 / 구간 / 무리 / 보스방 / 승강대 무리가 바뀜.
 * 쓰러져 있거나 (이어하기 기다림) 상점 · 갈림길 같은 'play' 밖의 단계는 세지 않는다.
 * noise > 0 이면 봇 입력을 가끔 엉뚱하게 바꾼다 (사람처럼 헤매는 경우) — 엔진 밖의 따로 된 난수라 기록 · 다시 돌리기는 그대로.
 * 쓰는 곳: tests/soak.test.ts (작은 묶음), scripts/soak.ts (`npm run soak -- <판 수>`).
 */
import { botCommands, botInput, newBotMemo } from './bot.ts';
import { ENEMIES, INPUT, P, statuePos, createGame, isOver, resultOf, step, type ClassId, type Command, type GameState } from './rules.ts';

export interface SoakOptions {
  seed: number;
  classes: ClassId[];
  path: string[];
  /** 시작 지역 (path 안의 하나, 기본 path[0]) */
  start?: string;
  /** 이 장 수를 깨면 그만 (기본 끝까지) */
  chapters?: number;
  /** 봇 입력을 엉뚱하게 바꾸는 비율 % (0 = 봇 그대로) */
  noise?: number;
  god?: boolean;
  /** 진척 없이 이 틱이 지나면 멈춤 (기본 60초) */
  stallTicks?: number;
  /** 판 전체 틱 한도 (기본 2시간) */
  maxTicks?: number;
  /** 틱마다 (찾아보기용) */
  onTick?: (s: GameState, inputs: number[]) => void;
}

export interface SoakResult {
  ok: boolean;
  /** 멈춤이면 그 때의 모습 */
  stall: string | null;
  ticks: number;
  /** 이 판에서 깬 장 수 (시작한 장부터) */
  chapters: number;
  phase: string;
  continues: number;
}

function progressKey(s: GameState): string {
  return `${s.phase}|${s.chapter}|${s.section}|${s.wave}|${s.bossRoom}|${s.lock}|${s.lift ? `${s.lift.wave}.${s.lift.arrived}` : '-'}|${s.players.map((p) => p.where).join(',')}`;
}

const bossHp = (s: GameState) => s.enemies.reduce((a, e) => a + (ENEMIES[e.kind].ai === 'boss' ? e.hp : 0), 0);

/** 멈췄을 때 보여 줄 한 줄 */
export function describe(s: GameState): string {
  const ps = s.players.map((p) => `p${p.idx} ${p.cls} ${p.mode}/${p.where} x${Math.round((p.x - s.camX) / P)} y${Math.round(p.y / P)} ${p.act}`).join(' · ');
  const es = s.enemies.map((e) => `${e.kind}:${e.st} x${Math.round((e.x - s.camX) / P)} y${Math.round(e.y / P)} hp${e.hp}`).join(', ');
  return `${s.region} ${s.phase} 구간${s.section} 무리${s.wave}${s.bossRoom ? ' 보스방' : ''} lock${s.lock} go${s.go} cam${Math.round(s.camX / P)} 틱${s.tick}` +
    ` | ${ps} | 요괴 ${s.enemies.length} [${es}] 나올 것 ${s.spawns.length}${s.lift ? ` 승강대 ${JSON.stringify(s.lift)}` : ''}${s.statues.length ? ` 석상 ${s.statues.map((q) => { const o = statuePos(s, q); return `[${q.c},${q.r}] x${Math.round((o.x - s.camX) / P)} y${Math.round(o.y / P)}`; }).join(' ')}` : ''}` +
    ` 소품 ${s.props.filter((q) => !q.broken && Math.abs(q.x - s.camX - 480 * P) < 700 * P).map((q) => `${q.kind}${q.hp > 0 ? '' : '(못깸)'} x${Math.round((q.x - s.camX) / P)} y${Math.round(q.y / P)}`).join(' ')}`;
}

export function soakRun(o: SoakOptions): SoakResult {
  const s = createGame({ seed: o.seed, players: o.classes.map((cls) => ({ cls })), start: o.start ?? o.path[0], plan: o.path, god: o.god });
  const memos = s.players.map(() => newBotMemo());
  const stallTicks = o.stallTicks ?? 60 * 60;
  const maxTicks = o.maxTicks ?? 60 * 60 * 120;
  const noise = o.noise ?? 0;
  let rnd = (o.seed * 2654435761) >>> 0 || 1;
  const next = () => { rnd ^= rnd << 13; rnd >>>= 0; rnd ^= rnd >>> 17; rnd ^= rnd << 5; rnd >>>= 0; return rnd; };
  const noisy = s.players.map(() => ({ left: 0, bits: 0 }));
  const startCh = s.chapter;
  let key = progressKey(s);
  let cam = s.camX;
  let hpB = bossHp(s);
  let still = 0;
  while (!isOver(s) && s.tick < maxTicks) {
    if (o.chapters && s.chapter - startCh >= o.chapters) break;
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi])));
    const inp = s.players.map((_, pi) => {
      const v = botInput(s, pi, memos[pi]);
      if (!noise) return v;
      const n = noisy[pi];
      if (n.left > 0) { n.left--; return n.bits; }
      if (next() % 1000 < noise) {
        // 20~80틱 동안 엉뚱하게: 아무것도 안 누름 · 한쪽으로만 걷기 · 마구 누르기
        n.left = 20 + (next() % 60);
        const k = next() % 4;
        n.bits = k === 0 ? 0 : k === 1 ? INPUT.LEFT | (next() % 2 ? INPUT.UP : INPUT.DOWN) : k === 2 ? INPUT.RIGHT | INPUT.JUMP : next() & 0x1ff;
        return n.bits;
      }
      return v;
    });
    step(s, inp, cmds);
    o.onTick?.(s, inp);
    let moved = false;
    for (const e of s.events) if (e.t === 'kill' || e.t === 'die') moved = true;
    const k2 = progressKey(s);
    if (k2 !== key) { key = k2; moved = true; }
    if (s.camX > cam) { cam = s.camX; moved = true; }
    if (s.camX < cam) cam = s.camX;
    const hb = bossHp(s);
    if (hb < hpB) moved = true;
    hpB = hb;
    const counting = s.phase === 'play' && !s.freeze && s.players.some((p) => p.mode === 'play');
    if (moved || !counting) still = 0;
    else if (++still >= stallTicks) {
      return { ok: false, stall: describe(s), ticks: s.tick, chapters: s.chapter - startCh, phase: s.phase, continues: s.continuesUsed };
    }
  }
  const r = resultOf(s);
  return { ok: true, stall: null, ticks: s.tick, chapters: r.chapters - (startCh - 1), phase: s.phase, continues: s.continuesUsed };
}
