// 스테이지 JSON 도구.
//   npm run stages -- gen [n,n]   테마 규칙으로 등장표를 만들어 supabase/functions/_shared/ace/stages/stage<n>.ts 에 쓴다 (stage1 은 손으로 만든 것이라 건너뜀)
//                                 (서버 ace-finish 가 같은 등장표로 판을 다시 돌려 본다 — 바꾸면 ACE_RULES 를 올린다)
//   npm run stages -- check       모든 스테이지 검사 (패턴·보스 이름, 시간 순서, 화면 안 위치)
//   npm run stages -- show <n>    등장표를 10초 단위로 요약해 보여 준다
// 같은 씨앗이면 같은 결과라 다시 만들어도 바뀌지 않는다. 손으로 고친 뒤에는 gen 을 다시 돌리지 말 것.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PATTERNS, type PatternName } from '../src/game/patterns';
import { BOSSES } from '../src/data/bosses';
import { rng } from '../src/game/sim';
import type { StageDef, Wave } from '../src/data/waves';
import { STAGES } from '../src/data/stages';

const DIR = fileURLToPath(new URL('../../../supabase/functions/_shared/ace/stages/', import.meta.url));

/** 스테이지마다 다른 것: 이름 · 바닥 · 특징 · 중형기 패턴 · 보스 */
interface Theme {
  id: number; name: string; animal: string; floor: string; ground: string;
  sea?: StageDef['sea']; sky?: boolean; fog?: boolean; snow?: boolean; lava?: boolean; wind?: number;
  mid: string; boss: string;
  medium: PatternName[];
  /** 특징 */
  rise?: boolean; groundMany?: boolean; bolts?: boolean; curve?: boolean; popup?: boolean; pillars?: boolean;
}
export const THEMES: Theme[] = [
  { id: 2, name: '넓은 바다', animal: 'ox', floor: 'floor-sea', ground: 'gunboat', sea: 'full', mid: 'diver', boss: 'carrier', medium: ['aim3', 'rise8', 'ring16', 'aimRing'], rise: true },
  { id: 3, name: '대나무 숲', animal: 'tiger', floor: 'floor-r05', ground: 'bamboo', mid: 'kites', boss: 'tanuki', medium: ['aim3', 'fan9', 'medMix', 'swingFan'], groundMany: true },
  { id: 4, name: '벚꽃 계곡', animal: 'rabbit', floor: 'floor-r08', ground: 'castle', mid: 'petals', boss: 'gumiho', medium: ['petal', 'petalFan', 'aim3', 'twist'], curve: true },
  { id: 5, name: '구름 위', animal: 'dragon', floor: 'floor-cloud', ground: 'castle', sky: true, mid: 'cloudship', boss: 'raijin', medium: ['aim3', 'ring16', 'aim5', 'cross4'], bolts: true },
  { id: 6, name: '독안개 늪', animal: 'snake', floor: 'floor-r06', ground: 'swamp', fog: true, mid: 'fogfort', boss: 'imugi', medium: ['slowRing', 'aim5', 'medMix', 'twist'], rise: true },
  { id: 7, name: '사막 협곡', animal: 'horse', floor: 'floor-r03', ground: 'sandtank', mid: 'tanks', boss: 'sandworm', medium: ['aim5', 'fan9', 'bigAim', 'swingFan'], groundMany: true },
  { id: 8, name: '바람 고원', animal: 'sheep', floor: 'floor-r02', ground: 'castle', wind: 3, mid: 'windmill', boss: 'tornado', medium: ['ring16', 'aim5', 'spiral4', 'spin3'] },
  { id: 9, name: '얼음 산맥', animal: 'monkey', floor: 'floor-r11', ground: 'ice', snow: true, mid: 'snowfog', boss: 'yeti', medium: ['slowRing', 'aim5', 'ring16', 'aimRing'] },
  { id: 10, name: '폐허 성곽', animal: 'rooster', floor: 'floor-r07', ground: 'ruin', mid: 'riders', boss: 'skeleton', medium: ['aim5', 'medMix', 'bigAim', 'cross4'], popup: true, groundMany: true },
  { id: 11, name: '불타는 화산', animal: 'dog', floor: 'floor-lava', ground: 'lava', lava: true, mid: 'lavaship', boss: 'volcano', medium: ['fan9', 'aim5', 'ring16', 'swingFan'], pillars: true },
  { id: 12, name: '요괴 하늘성', animal: 'pig', floor: 'floor-castle', ground: 'castle', mid: 'generals', boss: 'king', medium: ['petal', 'medMix', 'aim5', 'slowRing', 'spiral4', 'spin3', 'twist'], rise: true, bolts: true, curve: true },
];

/** 중형기 패턴마다 기본 발사 간격 (스텝, 탄 수에 맞춰). 전에는 테마에 spiral4 가 있으면 모든 중형기가 10 이었다 (8 · 12 스테이지의 조준 5-way 가 7스텝마다) — 규칙 4 에서 패턴별로 */
const MEDIUM_EVERY: Partial<Record<PatternName, number>> = { spiral4: 10, spin3: 12, swingFan: 60, cross4: 60, aimRing: 90, twist: 100 };

/** 테마로 등장표 만들기. 잡몹 편대 → 중간 보스(약 52초) → 탄이 더 많은 잡몹 → 보스 */
export function generate(th: Theme, seed = th.id * 7919): StageDef {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const waves: Wave[] = [];
  const length = 112 + th.id * 2, midAt = 52;
  const dense = (t: number) => (t > midAt ? 0.78 : 1) * (1 - (th.id - 2) * 0.05);
  const fe = (base: number, t: number) => Math.round(base * dense(t));
  let carrier = 0;
  // 편대 사이 간격 평균 2.3초 (2026-11-30 난이도 올림: 3.3초 → 2.8초 → 2.3초)
  for (let t = 2; t < length - 4; t += 1.8 + r() * 1.0) {
    const at = Math.round(t * 10) / 10;
    if (at > midAt - 4 && at < midAt + 2) continue;
    const roll = r();
    if ((th.bolts || th.pillars) && roll < (th.id === 12 ? 0.1 : 0.2)) {
      waves.push({ at, kind: th.pillars ? 'pillar' : 'bolt', path: 'dive', x: 0.15 + r() * 0.7, w: 80 });
    } else if (th.rise && roll < 0.3) {
      const n = 2 + Math.floor(r() * 2);
      waves.push({ at, kind: 'medium', path: 'rise', x: 0.2 + r() * 0.2, dx: 170, count: n, y: 0.18 + r() * 0.25, fire: th.id === 6 ? 'slowRing' : 'rise8', fireEvery: fe(70, at), hp: 0.5 });
    } else if (roll < (th.groundMany ? 0.42 : 0.3)) {
      const two = r() < 0.5;
      const x = two ? 0.2 : 0.15 + r() * 0.7;
      waves.push({ at, kind: 'ground', path: th.popup ? 'popup' : 'ground', x, count: two ? 2 : 1, dx: 430, fire: pick(['aim1', 'aim3'] as PatternName[]), fireEvery: th.popup ? fe(60, at) : fe(110, at) });
    } else if (roll < 0.48) {
      const fire = pick(th.medium);
      waves.push({ at, kind: 'medium', path: 'hover', x: 0.25 + r() * 0.5, fire, fireEvery: fe(MEDIUM_EVERY[fire] ?? 70, at) });
    } else if (at - carrier > 22 && roll < 0.56) {
      carrier = at;
      waves.push({ at, kind: 'carrier', path: 'cross', x: r() < 0.5 ? 0 : 1, drop: r() < 0.5 ? 'B' : 'P' });
    } else {
      // 규칙 4: 경로 7가지 (물결 · 옆에서 반원 · 멈칫 · V자 편대) · 소형기 탄 3가지 (2발짜리는 간격을 늘려 탄 수는 비슷하게)
      const path = pick(['dive', 'swoopL', 'swoopR', 'dive', 'sine', 'arc', 'pause'] as const);
      const vform = (path === 'dive' || path === 'sine') && r() < 0.35;
      const wide = path === 'dive' && !vform && r() < 0.4;
      const fire: PatternName = th.curve && r() < 0.4 ? 'petalFan' : pick(['aim1', 'aim1', 'aimLine', 'down2'] as PatternName[]);
      const every = fire === 'petalFan' ? 220 : fire === 'aim1' ? 150 : 240;
      const shot = at > 6 ? { fire, fireEvery: fe(every, at) } : {};
      if (path === 'arc') {
        waves.push({ at, kind: 'small', path, x: r() < 0.5 ? 0.1 : 0.9, y: Math.round((0.08 + r() * 0.2) * 100) / 100, count: 4 + Math.floor(r() * 3), gap: 12, ...shot });
      } else if (vform) {
        waves.push({ at, kind: 'small', path, x: 0.35 + r() * 0.3, count: r() < 0.5 ? 5 : 7, dx: 70, gap: 10, v: true, ...shot });
      } else {
        waves.push({
          at, kind: 'small', path, x: wide ? 0.12 : path === 'sine' ? 0.25 + r() * 0.5 : 0.2 + r() * 0.6, count: wide ? 6 : 5 + Math.floor(r() * 4),
          ...(wide ? { dx: 96 } : { gap: 10 + Math.floor(r() * 4) }),
          ...shot,
        });
      }
    }
  }
  return {
    id: th.id, name: th.name, animal: th.animal, floor: th.floor, ground: th.ground,
    ...(th.sea ? { sea: th.sea } : {}), ...(th.sky ? { sky: true } : {}), ...(th.fog ? { fog: true } : {}),
    ...(th.snow ? { snow: true } : {}), ...(th.lava ? { lava: true } : {}), ...(th.wind ? { wind: th.wind } : {}),
    bulletSpeed: Math.round((0.85 + th.id * 0.03) * 100) / 100, length, midboss: { at: midAt, id: th.mid }, boss: th.boss, waves,
  };
}

/** 스테이지 하나 검사. 문제 목록을 돌려준다 */
export function check(st: StageDef): string[] {
  const bad: string[] = [];
  let last = 0;
  if (st.midboss && !BOSSES[st.midboss.id]) bad.push(`중간 보스 없음: ${st.midboss.id}`);
  if (st.boss && !BOSSES[st.boss]) bad.push(`보스 없음: ${st.boss}`);
  for (const w of st.waves) {
    if (w.at < last) bad.push(`시간 순서가 거꾸로: ${w.at}`);
    last = w.at;
    if (w.fire && !(w.fire in PATTERNS)) bad.push(`패턴 없음: ${w.fire} (${w.at}초)`);
    const span = ((w.count ?? 1) - 1) * (w.dx ?? 0) / 720;
    const xs = w.v ? [w.x - span / 2, w.x + span / 2] : [w.x, w.x + span];
    if (w.path !== 'cross' && w.path !== 'arc' && xs.some(x => x < 0 || x > 1)) bad.push(`화면 밖 위치: ${w.at}초 x=${xs.map(v => v.toFixed(2))}`);
    if (w.at > st.length) bad.push(`길이보다 늦음: ${w.at}`);
  }
  return bad;
}

function load(n: number): StageDef { return STAGES[n - 1]; }

function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'gen') {
    const only = arg ? arg.split(',').map(Number) : null;
    for (const th of THEMES) {
      if (only && !only.includes(th.id)) continue;
      const st = generate(th);
      const body = JSON.stringify(st, null, 2).replace(/\n {6,}/g, ' ').replace(/\{ /g, '{ ');
      writeFileSync(DIR + `stage${th.id}.ts`, `// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)\nimport type { StageDef } from '../waves.ts';\n\nconst S: StageDef = ${body};\nexport default S;\n`);
      console.log(`stage${th.id}.ts  ${st.waves.length}줄  ${st.length}초  중간 ${st.midboss!.id} · 보스 ${st.boss}`);
    }
  } else if (cmd === 'show') {
    const st = load(Number(arg));
    console.log(`${st.id}. ${st.name}  (${st.length}초, 탄 속도 ×${st.bulletSpeed})`);
    for (let t = 0; t < st.length; t += 10) {
      const ws = st.waves.filter(w => w.at >= t && w.at < t + 10);
      const mid = st.midboss && st.midboss.at >= t && st.midboss.at < t + 10 ? `  ★중간 보스 ${BOSSES[st.midboss.id].name}` : '';
      console.log(`${String(t).padStart(3)}s  ${ws.map(w => `${w.kind}${(w.count ?? 1) > 1 ? '×' + w.count : ''}${w.fire ? ':' + w.fire : ''}`).join(', ')}${mid}`);
    }
    console.log(`끝   보스 ${st.boss ? BOSSES[st.boss].name : '-'}`);
  } else {
    let ok = true;
    for (const st of STAGES) {
      const bad = check(st);
      const f = `stage${st.id}`;
      console.log(`${f}  ${bad.length ? '✗ ' + bad.join(' / ') : '✓'}`);
      if (bad.length) ok = false;
    }
    if (!ok) process.exit(1);
  }
}

// 테스트(vitest)에서 불러올 때는 실행하지 않는다
if (!process.env.VITEST) main();
