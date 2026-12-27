/**
 * 이 게임만의 뼈 없는 모델: 적(src/art/foe) · 마을 사람(src/art/folk) · 건물과 큰 소품(src/art/build).
 * 파일은 던전의 scripts/knight-glb.mjs 로 만든다 (적 · 사람은 mob, 건물은 still). 적은 던전의 mob3d.plant 로 다리와 흔들림을 심어 Herd 로 그린다.
 * 마을 사람 가운데 src/art/live 에 뼈대와 동작이 든 파일(scripts/folk-glb.mjs)이 있는 사람은 그것으로 서서 움직인다 (idle 서 있기, 있으면 talk 말하기 · walk 걷기).
 * 못 받으면 'none' 을 돌려주고, 부르는 쪽이 전에 쓰던 모습(던전 모델 · 코드로 만든 모양)으로 계속 한다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { KEEP, RIM, toon } from '../../../edungeon/src/gfx/kit';
import { plant } from '../../../edungeon/src/gfx/mob3d';
import { stand } from '../../../edungeon/src/gfx/prop3d';

const FILES = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/{foe,folk,build}/*.{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice('../art/'.length), v]));
type MobLook = Parameters<typeof plant>[1];
export interface Model { geo: T.BufferGeometry; map: T.Texture }
const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const top = (from: number, k = 0.05) => (_x: number, y: number): number => ss(from, 1, y) * k, tail = (from: number, k = 0.07) => (_x: number, y: number, z: number): number => ss(from, from - 0.3, z) * ss(0.2, 0.5, y) * k;

/** 적: h 키 · yaw 앞(+z)을 보게 돌리는 각 · up 떠 있는 높이 · hip 다리가 도는 높이(키의 비율) · four 네 발 · sway 흔들림 */
const FOES: Record<string, MobLook> = {
  vwolf: { h: 1.3, hip: 0.3, four: true, sway: tail(-0.3) }, sentinel: { h: 1.75, hip: 0.3 }, vlizard: { h: 1.15, hip: 0.3, four: true, sway: tail(-0.3) }, spark: { h: 1.3, up: 0.25, sway: top(0.65, 0.06) },
  nrush: { h: 1.35, hip: 0.3, four: true }, nshield: { h: 1.75, hip: 0.3 }, nshoot: { h: 1.4, hip: 0.13 }, nfly: { h: 1.3, up: 0.2, sway: (x) => Math.abs(x) * 0.12 },
};
/** 서 있는 것: h 키 · yaw 앞을 보게 돌리는 각 */
interface Still { h: number; yaw?: number }
const FOLK: Record<string, Still> = {
  woman: { h: 2 }, granny: { h: 1.8 }, elder: { h: 1.95 }, child: { h: 1.5 }, smith: { h: 2.15 }, guard: { h: 2.25 }, merchant: { h: 2 }, bard: { h: 2.1 }, pilot: { h: 2 }, aerin: { h: 2.05 }, cat: { h: 0.85 },
};
export const BUILD: Record<string, Still> = {
  house1: { h: 3.2 }, house2: { h: 3 }, belltower: { h: 3.8 }, fountain: { h: 1.9 }, oldhouse: { h: 3.4 }, oldtower: { h: 3.5 }, windmill: { h: 3.4 },
  ruin1: { h: 2.6 }, ruin2: { h: 2.4 }, ruintower: { h: 3 }, deadtree: { h: 3.6 }, watch: { h: 3.8 }, barricade: { h: 1.3 }, statue: { h: 2.7 }, pipe: { h: 2.6 },
  mast: { h: 3.7 }, engine: { h: 2.2 }, turret: { h: 3.3 }, spire: { h: 3.6 }, basalt: { h: 2.4 }, cage: { h: 2.8 }, clock: { h: 3.6 }, hourglass: { h: 2.8 }, timecrystal: { h: 2.8 },
};

const got: Record<string, Model | undefined> = {}, asked: Record<string, Promise<void> | undefined> = {}, bad = new Set<string>();
function load(key: string, fit: (g: T.BufferGeometry) => T.BufferGeometry, done: () => void): Model | null | 'none' {
  const f = [FILES[key + '.glb'], FILES[key + '.webp']]; if (!f[0] || !f[1] || bad.has(key)) return 'none'; if (got[key]) return got[key]!;
  asked[key] ??= Promise.all([new GLTFLoader().loadAsync(f[0]), new T.TextureLoader().loadAsync(f[1])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; let geo: T.BufferGeometry | null = null; g.scene.traverse((o) => { if (o instanceof T.Mesh) geo = o.geometry as T.BufferGeometry; });
    if (!geo) throw new Error(key); got[key] = { geo: fit(geo), map };
  }).catch(() => { bad.add(key); });
  void asked[key]!.then(done); return null;
}
export const hasFoe = (n: string): boolean => !!FOES[n] && !!FILES[`foe/${n}.glb`] && !bad.has('foe/' + n);
/** 적의 모델 (Herd 에 넣는다). 아직이면 null (받는 대로 done) */
export const loadFoe = (n: string, done: () => void): Model | null | 'none' => (FOES[n] ? load('foe/' + n, (g) => plant(g, FOES[n]), done) : 'none');

const mats = new Map<string, T.MeshToonMaterial>();
/** 1 보다 밝은 색도 된다 (시대의 빛으로 물들일 때) */
/** lit: 스스로 밝다 (뒷벽 너머 건물은 벽 그림자에 묻히므로 빛을 덜 탄다) */
function paint(map: T.Texture, c = '#ffffff', k = 1, lit = false): T.MeshToonMaterial {
  const key = map.uuid + c + k + lit; let m = mats.get(key); if (m) return m;
  const col = new T.Color(c).multiplyScalar(k); m = toon({ map, color: new T.Color(lit ? '#8e8a8a' : '#c4bebe').multiply(col), emissive: new T.Color(lit ? '#7c7c82' : '#3a3a40').multiply(lit ? col.clone().lerp(new T.Color('#ffffff'), 0.35) : col), emissiveMap: map, side: T.DoubleSide });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', KEEP + RIM + '\n#include <opaque_fragment>'); }; mats.set(key, m); return m;
}
export interface Tint { c?: string; k?: number }
// ── 움직이는 마을 사람 ──
const LIVE = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/live/*.{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice('../art/live/'.length), v]));
/** 끝 자세가 처음과 달라, 되감으며 잇는 사람 */
const BACK_FORTH = new Set(['elder']);
interface Live { scene: T.Object3D; clips: Record<string, T.AnimationClip>; map: T.Texture; /** 키 1 로 맞추는 배수 · 발바닥 높이 */ k: number; foot: number }
/** 서 있는 한 사람: 동작들 · 지금 동작 · 몸 · 보는 쪽 (처음 · 가려는) */
interface Mover { mx: T.AnimationMixer; slot: T.Group; acts: Record<string, T.AnimationAction>; cur: string; body: T.Object3D; yaw0: number; yaw: number; /** 화면이 바라는 동작 · 바라볼 곳 · 멈춘 시간 속인가 */ want: string; face: number | null; frozen: boolean; /** 거닐기: 제자리 · 거기서 벗어난 거리 · 가려는 거리 · 쉬는 시간 */ home: number | null; rx: number; rto: number; rest: number }
/** 거니는 빠르기 (1초에 가는 거리) · 걷는 동작의 빠르기 */
const STROLL = 0.85, WALK_RATE = 0.8;
const lives: Record<string, Live | undefined> = {}, liveAsked: Record<string, Promise<void> | undefined> = {}, moving = new Set<Mover>();
function loadLive(n: string, done: () => void): Live | null {
  if (lives[n]) return lives[n]!; const f = [LIVE[n + '.glb'], LIVE[n + '.webp']]; if (!f[0] || !f[1]) return null;
  liveAsked[n] ??= Promise.all([new GLTFLoader().loadAsync(f[0]), new T.TextureLoader().loadAsync(f[1])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; const clips = Object.fromEntries(g.animations.map((c) => [c.name, c])); if (!clips.idle) throw new Error(n);
    const box = new T.Box3().setFromObject(g.scene); lives[n] = { scene: g.scene, clips, map, k: 1 / Math.max(0.01, box.max.y - box.min.y), foot: box.min.y };
  }).catch(() => { delete LIVE[n + '.glb']; });
  void liveAsked[n]!.then(done); return null;
}
/** 움직이는 사람들의 동작을 dt 만큼 돌린다 (화면이 한 번 부른다). 치운 사람은 여기서 빠진다 */
export function tickFolk(dt: number): void {
  for (const m of moving) {
    if (m.slot.userData.off) { m.mx.stopAllAction(); moving.delete(m); continue; }
    if (m.frozen) continue;
    let act = m.want, yaw = m.face ?? m.yaw0; const roam = m.slot.userData.roam as [number, number] | undefined;
    // 걷는 동작이 있고 곁이 비어 있는 사람은 제자리 둘레를 좌우로 거닌다. 기사가 다가오거나 말하는 동안에는 선 자리에서 멈춘다
    if (roam && m.acts.walk) {
      m.home ??= m.slot.position.x;
      if (act === 'idle' && m.face === null) {
        if (m.rest > 0) { m.rest -= dt; if (m.rest <= 0) { let to = roam[0] + Math.random() * (roam[1] - roam[0]); if (Math.abs(to - m.rx) < 0.6) to = m.rx < (roam[0] + roam[1]) / 2 ? roam[1] : roam[0]; m.rto = to; } }
        if (m.rest <= 0) { const d = m.rto - m.rx, step = STROLL * dt; if (Math.abs(d) <= step) { m.rx = m.rto; m.rest = 2.5 + Math.random() * 5; } else { m.rx += Math.sign(d) * step; act = 'walk'; yaw = d > 0 ? Math.PI / 2 : -Math.PI / 2; } }
      }
      m.slot.position.x = m.home + m.rx;
    }
    if (act !== m.cur) { const a = m.acts[act], b = m.acts[m.cur]; a.reset().play(); b.crossFadeTo(a, 0.25, false); m.cur = act; }
    m.yaw = yaw; m.mx.update(dt); const d = Math.atan2(Math.sin(m.yaw - m.body.rotation.y), Math.cos(m.yaw - m.body.rotation.y)); if (Math.abs(d) > 0.002) m.body.rotation.y += d * Math.min(1, dt * 7);
  }
}
/** 사람에게 바라는 동작 (없는 동작이면 서 있기). face = 바라볼 곳의 각 (없으면 제 방향), frozen = 멈춘 시간 속의 사람 (굳은 채로 있다) */
export function folkAct(slot: T.Object3D, act: string, face: number | null, frozen = false): void {
  const m = slot.userData.live as Mover | undefined; if (!m) return; m.want = m.acts[act] ? act : 'idle'; m.face = face; m.frozen = frozen;
}
/** 자리 하나: 받는 동안은 temp 가 서 있고, 다 받으면 모델로 바뀐다. 모델이 없으면 temp 그대로 */
export function still(kind: 'folk' | 'build', n: string, temp: () => T.Object3D, t: Tint = {}): T.Group {
  const slot = new T.Group(), L = (kind === 'folk' ? FOLK : BUILD)[n], key = kind + '/' + n;
  const put = (m: Model): void => { slot.clear(); const o = new T.Mesh(m.geo, paint(m.map, t.c, t.k, kind === 'build')); o.castShadow = kind === 'folk'; slot.add(o); };
  const live = (v: Live): void => {
    slot.clear(); const o = cloneSkinned(v.scene), mat = paint(v.map, t.c, t.k), k = v.k * L.h; o.scale.setScalar(k); o.position.y = -v.foot * k; o.rotation.y = L.yaw ?? 0;
    o.traverse((q) => { if (q instanceof T.Mesh) { q.material = mat; q.castShadow = true; q.frustumCulled = false; } }); slot.add(o);
    const mx = new T.AnimationMixer(o), acts = Object.fromEntries(Object.entries(v.clips).map(([k, c]) => [k, mx.clipAction(c)])), a = acts.idle; if (BACK_FORTH.has(n)) a.setLoop(T.LoopPingPong, Infinity); a.play(); a.time = Math.random() * v.clips.idle.duration; mx.update(0); if (acts.walk) acts.walk.timeScale = WALK_RATE;
    const m: Mover = { mx, slot, acts, cur: 'idle', body: o, yaw0: o.rotation.y, yaw: o.rotation.y, want: 'idle', face: null, frozen: false, home: null, rx: 0, rto: 0, rest: 1 + Math.random() * 6 }; moving.add(m); slot.userData.live = m;
  };
  if (kind === 'folk' && L && LIVE[n + '.glb']) { const v = loadLive(n, () => { const q = lives[n]; if (q && !slot.userData.off) live(q); }); if (v) { live(v); return slot; } }
  const m = L ? load(key, (g) => stand(g, L), () => { const q = got[key]; if (q && !slot.userData.off && !(kind === 'folk' && lives[n])) put(q); }) : 'none';
  if (m && m !== 'none') put(m); else slot.add(temp()); return slot;
}
export const hasStill = (kind: 'folk' | 'build', n: string): boolean => !!(kind === 'folk' ? FOLK : BUILD)[n] && ((kind === 'folk' && !!LIVE[n + '.glb']) || (!!FILES[`${kind}/${n}.glb`] && !bad.has(kind + '/' + n)));
