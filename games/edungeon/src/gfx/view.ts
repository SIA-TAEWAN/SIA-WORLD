/**
 * 화면: 직교 카메라, 아래로 45도, 돌지 않는다. 기기 해상도 그대로(화소 비율 2 까지) 부드럽게 그린다.
 * 숫자 · 작은 지도는 2D 캔버스(hud)에 그린다.
 * 느리면 그림자 → 이펙트 수와 해상도 → 해상도 더 낮춤 순으로 저절로 낮춘다 (한 번 낮추면 그 판 동안 유지).
 */
import * as T from 'three';
import { GRADES, REGIONS, SHRINES, TRAITS, type Role } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { SET_C } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import type { Ev, Loot, Mob, Pal, Pet, Tell, Thing, World } from '../sim/world.ts';
import { TRAP } from '../sim/world.ts';
import { calm, set } from '../settings';
import { HUES } from '../../../../supabase/functions/_shared/edungeon/foes.ts';
import { wildOf } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { Fx, TONE } from './fx';
import { G, Herd, build, glow, skin, softTex, type Bit } from './kit';
import { GRADE, Post } from './post';
import { Mirror } from './mirror';
import { onPicture } from './prop3d';
import { Knight } from './knight';
import { Hero3D, loadHero } from './hero3d';
import { loadBoss, loadPal } from './boss3d';
import { loadMob, mobName, ownLook, peekMob } from './mob3d';
import './more3d';
import { boss, chest, cursedChest, mobGeo, npc, orb, pet, portal, sealStone, shrine, townDecor, wardBall, type BossModel, type NpcId } from './models';
import { TOWN, buildStage, type Stage } from './stage';
import chestUrl from '../art/ic-chest.webp?url';
import gemUrl from '../art/ic-gem-fire.webp?url';
import heartUrl from '../art/ic-st1.webp?url';
import coinUrl from '../../../idle/public/art/items/coin.webp?url';

/** 화면 세로에 들어오는 길이 (칸) */
const VIEW_H = 18;
const SQ = Math.SQRT1_2;
/** 고르는 화면에서 캐릭터를 뒤로 눕히는 각: 카메라가 위에서 45도로 보므로 45도를 눕히면 똑바로 정면이다 */
const FRONT = -Math.PI / 4;
/** 피해 숫자의 글자판: 테두리 있는 글자를 장면마다 새로 그리면 숫자가 많을 때 느리다. 색 · 크기마다 한 번 그려 두고 찍는다 (윗줄 테두리 · 아랫줄 속) */
interface Glyphs { c: HTMLCanvasElement; x: Record<string, number>; w: Record<string, number>; adv: Record<string, number>; h: number; pad: number; /** 화면 1 에 대한 그림의 배율 */ k: number }
const GLYPHS = new Map<string, Glyphs>(), PLAIN = /^[0-9+-]+$/, FONT = "'Jua','Jua Rest',sans-serif";
function glyphs(color: string, size: number, dpr: number): Glyphs | null {
  const key = color + size + '@' + dpr, had = GLYPHS.get(key); if (had) return had;
  // 글꼴을 받기 전에 그려 두면 다른 글꼴로 굳는다
  if (!document.fonts?.check(`${size}px 'Jua'`)) return null;
  const k = dpr * 1.5, px = Math.round(size * k), pad = Math.ceil(3 * k), h = Math.ceil(px * 1.3) + pad * 2, c = document.createElement('canvas'), g = c.getContext('2d'); if (!g) return null;
  g.font = `${px}px ${FONT}`; const chars = [...'0123456789+-'], adv: Record<string, number> = {}, x: Record<string, number> = {}, w: Record<string, number> = {}; let at = 0;
  for (const ch of chars) { adv[ch] = g.measureText(ch).width; w[ch] = Math.ceil(adv[ch]) + pad * 2; x[ch] = at; at += w[ch] + 2; }
  c.width = at; c.height = h * 2; g.font = `${px}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4 * k; g.strokeStyle = 'rgba(20,8,10,.9)'; g.fillStyle = color;
  for (const ch of chars) { g.strokeText(ch, x[ch] + pad, h / 2); g.fillText(ch, x[ch] + pad, h * 1.5); }
  for (const ch of chars) { adv[ch] /= k; } const out: Glyphs = { c, x, w, adv, h, pad: pad / k, k }; GLYPHS.set(key, out); return out;
}
interface Num { x: number; y: number; z: number; t: number; s: string; c: string; size: number; dx: number; hurt?: number; /** 치명타: 더 크게 튀고 떨린다 */ crit?: boolean }
export interface TownSpot { id: NpcId; x: number; z: number; name: string }

/** 떨어진 장비의 색: 세트는 세트 색, 나머지는 등급 색 */
const lootC = (l: Loot): string => (l.set ? SET_C : GRADES[l.g].c);
/** 정예의 색 (TRAITS 차례) */
/** 악몽 · 지옥의 제 모습을 못 받았을 때 보통 모습을 물들이는 정도 (보통 · 악몽 · 지옥) */
const BOSS_HUE = [[0, 0.5, 2.6], [0, 1.1, -2.2], [0, -0.7, 1.5], [0, -0.6, 2.4], [0, 0.7, -1.4]];
const TRAIT_C = ['', '#6fe0ff', '#ffd45e', '#ff7ae8', '#ff9a3a', '#ff4a68', '#7dff9a', '#b98aff', '#d8e05a', '#5a9cff'], UP = new T.Vector3(0, 1, 0);
export class View {
  readonly gl: T.WebGLRenderer; private scene = new T.Scene(); private cam = new T.OrthographicCamera(-5, 5, 10, -10, 0.1, 120);
  private sun = new T.DirectionalLight('#fff', 3.1); private sky = new T.HemisphereLight('#fff', '#444', 1.55); private torch = new T.PointLight('#ffb35a', 14, 9, 1.6);
  /** 빛 번짐 · 색 보정 */ private post: Post; private mirror: Mirror; /** 끄면 전처럼 바로 그린다 */ fancy = true;
  private stage: Stage | null = null; private knight: Knight | Hero3D | null = null; /** 모델(mobName)마다 한 무리 */ private herds: Record<string, Herd | undefined> = {}; private blobs: T.InstancedMesh; private auras: T.InstancedMesh; private bossM: BossModel | null = null; readonly fx = new Fx(); /** 기사 모델을 기다린 시간 */ private waitT = 0; /** 맞은 연출을 마지막으로 그린 때 */ private hurtT = -1;
  private tells = new Map<Tell, { a: T.Mesh; b: T.Mesh }>(); private loots = new Map<Loot, T.Group>(); private shotM: T.InstancedMesh; private zoneM: T.InstancedMesh; private npcs: T.Group[] = []; private rings: T.Mesh; private shieldM: T.Mesh; private heroW: World | null = null;
  /** 떨어지는 운석 · 검은 구멍의 가운데 */ private rocks: T.InstancedMesh; private hole: T.Mesh;
  /** 떠도는 구슬 · 봉인의 막 */ private orbs3: T.Group[] = []; private ward: T.Mesh | null = null;
  /** 상자 · 성소 · 함께 싸우는 것 */ private things = new Map<Thing, T.Group>(); private pets = new Map<Pet, T.Group>(); /** 데리고 다니는 펫 (나와 동료) */ private pals3 = new Map<Pal, { m: BossModel; t: number }>(); /** 솟는 바위 · 굴러가는 덩어리 · 회오리 */ private spikes: T.InstancedMesh; private balls: T.InstancedMesh; private lances: T.InstancedMesh; private funnel: T.Group;
  /** 같이 하는 사람들 (ui/app.ts 가 매 순간 넣는다). w 는 그 사람의 껍데기 판 (net/coop.ts ghost) */ mates: { id: string; name: string; w: World; dead: boolean; away: boolean; hp: number; /** 일으키는 정도 */ help: number }[] = []; private pals = new Map<string, { m: Knight | Hero3D; ring: T.Mesh; w: World }>();
  private hud: CanvasRenderingContext2D; private nums: Num[] = []; private map: HTMLCanvasElement | null = null; private seen: Uint8Array = new Uint8Array(0);
  private corpses: { m: Mob; t: number; x: number; z: number; spin: number; /** 맞은 쪽으로 날아가는 빠르기 · 뜨는 높이 (화면만) */ vx: number; vz: number; up: number }[] = []; /** 맞는 순간 카메라가 때린 쪽으로 밀렸다 돌아온다 (칸) */ private kx = 0; private kz = 0; private numK = 0; private chunks = 0; private bossDie = -1; private world: World | null = null; private calmT = 0;
  /** 기사 고르기: 기사를 가까이서 비춘다 */ close = false; /** 그때 캐릭터가 설 빈 곳 (화면 픽셀) */ area = { x: 0, y: 0, w: 0, h: 0 };
  private shake = 0; private t = 0; private cx = 0; private cz = 0; private W = 1; private H = 1; private dpr = 1; 
  /** 0 모두 · 1 그림자 끔 · 2 이펙트 반 · · 해상도 조금 낮춤 · 3 해상도 많이 낮춤 */ level = 0; private slow = 0; private at = 0; private crawl = 0; private trail = 0; /** 화면을 잠깐 당긴다 */ punch = 0; /** 기사 대신 비출 곳 */ focus: { x: number; z: number } | null = null; /** 할 말이 있는 사람 */ marks = new Set<string>(); private ms = 16; spots: TownSpot[] = []; mapOn = true; labels = true; /** 거점 사람의 한마디 */ say: { id: NpcId; text: string; t: number } | null = null; private sat = 0; private lost = false;

  constructor(readonly canvas: HTMLCanvasElement, private hudC: HTMLCanvasElement) {
    this.gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.gl.debug.checkShaderErrors = import.meta.env.DEV; upload = onPicture.up = (t) => this.gl.initTexture(t); this.gl.toneMapping = T.NeutralToneMapping; this.gl.toneMappingExposure = 1.05; this.gl.shadowMap.type = T.PCFSoftShadowMap; this.gl.shadowMap.enabled = true;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => { this.lost = false; });
    this.hud = hudC.getContext('2d')!; this.post = new Post(this.gl); this.post.grade(GRADE); this.mirror = new Mirror(this.gl);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); const s = this.sun.shadow.camera; s.left = s.bottom = -13; s.right = s.top = 13; s.near = 1; s.far = 40; this.sun.shadow.bias = -0.0012; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target, this.sky, this.torch, this.fx.group); this.fx.calm = calm;
    const disc = new T.PlaneGeometry(2.7, 2.7); disc.rotateX(-Math.PI / 2);
    { const g = new T.RingGeometry(0.8, 1, 6, 1); g.rotateX(-Math.PI / 2); this.auras = new T.InstancedMesh(g, glow({ opacity: 0.55 }), 40); this.auras.setColorAt(0, C.set('#fff')); this.auras.count = 0; this.auras.frustumCulled = false; this.scene.add(this.auras); }
    this.blobs = new T.InstancedMesh(disc, new T.MeshBasicMaterial({ color: '#000', map: softTex, transparent: true, opacity: 0.8, depthWrite: false }), 330); this.blobs.frustumCulled = false; this.scene.add(this.blobs);
    this.shotM = new T.InstancedMesh(new T.IcosahedronGeometry(1, 3), new T.MeshBasicMaterial(), 150); this.shotM.frustumCulled = false; this.shotM.setColorAt(0, C.set('#fff')); this.scene.add(this.shotM);
    const zd = new T.PlaneGeometry(2, 2); zd.rotateX(-Math.PI / 2); this.zoneM = new T.InstancedMesh(zd, glow({ map: zoneTex(), opacity: 0.6 }), 40); this.zoneM.frustumCulled = false; this.zoneM.setColorAt(0, C.set('#fff')); this.scene.add(this.zoneM);
    const rg = new T.RingGeometry(0.66, 0.71, 48); rg.rotateX(-Math.PI / 2); this.rings = new T.Mesh(rg, glow({ opacity: 0.55 })); this.scene.add(this.rings);
    this.shieldM = new T.Mesh(new T.IcosahedronGeometry(1.15, 5), glow({ color: '#ffd77a', opacity: 0.22 })); this.scene.add(this.shieldM);
    this.rocks = new T.InstancedMesh(build([{ g: G.rock(), c: '#3a2450', s: 1 }, { g: G.ball(1), c: '#e06cff', p: [0, -0.16, 0], s: 0.82, e: 1 }]), skin(), 6); this.rocks.frustumCulled = false; this.rocks.count = 0; this.scene.add(this.rocks);
    this.hole = new T.Mesh(G.ball(2), new T.MeshBasicMaterial({ color: '#0c0414' })); this.hole.add(new T.Mesh(G.ball(2), new T.MeshBasicMaterial({ color: '#d65cff', side: T.BackSide }))); this.hole.children[0].scale.setScalar(1.14); this.hole.visible = false; this.scene.add(this.hole);
    const inst = (b: Bit[], n: number) => { const m = new T.InstancedMesh(build(b), skin(), n); m.frustumCulled = false; m.count = 0; m.castShadow = true; this.scene.add(m); return m; };
    this.spikes = inst([{ g: G.rock(), c: '#7d6a4c', p: [0, 0.1, 0], s: [1.5, 0.5, 1.4] }, { g: G.cone(5), c: '#a08a62', p: [0, 0.85, 0], r: [0.1, 0, 0.06], s: [0.8, 1.9, 0.8] }, { g: G.cone(5), c: '#8a7450', p: [0.44, 0.55, 0.16], r: [0.1, 0, -0.42], s: [0.5, 1.25, 0.5] }, { g: G.cone(5), c: '#8a7450', p: [-0.42, 0.5, -0.1], r: [-0.1, 0, 0.45], s: [0.5, 1.15, 0.5] }, { g: G.gem(), c: '#ffc23a', p: [0.05, 0.4, 0.42], s: [0.2, 0.6, 0.16], e: 1 }], 12);
    this.balls = inst([{ g: G.rock(), c: '#5a2418', s: 1.7 }, { g: G.ball(2), c: '#ff6a1f', p: [0, 0, 0], s: 1.56, e: 1 }, ...[0, 1, 2, 3, 4].map((i) => ({ g: G.ball(1), c: '#ffd84a', p: [Math.sin(i * 1.257) * 0.6, Math.cos(i * 1.257) * 0.6, i % 2 ? 0.4 : -0.4], s: 0.5, e: 1 }) as Bit)], 10);
    this.lances = inst([{ g: G.gem(), c: '#5a1fa8', s: [0.62, 0.62, 3.4], e: 0.5 }, { g: G.gem(), c: '#e06cff', s: [0.34, 0.34, 3.7], e: 1 }, ...[-1, 1].flatMap((k) => [{ g: G.cone(4), c: '#a04cff', p: [0.34 * k, 0, 0.5], r: [-1.9, 0, 0.5 * k], s: [0.16, 0.9, 0.2], e: 0.8 }]) as Bit[]], 4);
    this.funnel = new T.Group(); this.funnel.visible = false; for (let i = 0; i < 5; i++) { const r = new T.Mesh(new T.TorusGeometry(0.34 + i * 0.2, 0.12 + i * 0.03, 8, 26, 5.2), glow({ color: ['#2fae78', '#6fe3a8', '#d2ffe4', '#6fe3a8', '#a8f4cc'][i], opacity: 0.55 })); r.rotation.x = Math.PI / 2; r.position.y = 0.3 + i * 0.48; this.funnel.add(r); } this.scene.add(this.funnel);
    this.cam.rotation.x = -Math.PI / 4; if (set.gfx === 'low') this.level = 3; else if (set.gfx === 'auto' && soft(this.gl)) this.lower(3); this.resize();
  }
  resize(): void {
    this.sat = parseFloat(getComputedStyle(document.querySelector('#top') ?? document.body).paddingTop) || 0;
    this.dpr = Math.min(3, window.devicePixelRatio || 1); this.W = Math.max(1, this.canvas.clientWidth || innerWidth); this.H = Math.max(1, this.canvas.clientHeight || innerHeight);
    // 화소 비율은 2 까지, 세로는 1,800픽셀까지만 (그 위는 눈에 안 보이고 뜨거워지기만 한다)
    const k = [1, 1, 0.75, 0.55][this.level] * Math.min(2, this.dpr), z = Math.min(1, 1800 / (this.H * k)), h = Math.ceil(this.H * k * z), w = Math.ceil(this.W * k * z);
    this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); const a = w / h; this.cam.top = VIEW_H / 2; this.cam.bottom = -VIEW_H / 2; this.cam.right = (VIEW_H * a) / 2; this.cam.left = -this.cam.right; this.cam.updateProjectionMatrix();
    this.hudC.width = Math.round(this.W * this.dpr); this.hudC.height = Math.round(this.H * this.dpr);
  }
  /** 새 판 (또는 거점) */
  load(w: World, region: number, seed: number, spots: TownSpot[] = []): void {
    this.world = w;
    // 앞 판의 재질은 새 판을 다 만든 뒤에 버린다 (같은 셰이더를 다시 만들지 않게)
    this.shadeWait = null; const oldStage = this.stage, oldHerds = Object.values(this.herds).filter((h): h is Herd => !!h); if (oldStage) this.scene.remove(oldStage.group); for (const h of oldHerds) this.scene.remove(h.mesh); this.herds = {}; this.corpses = []; this.bossDie = -1; this.calmT = 0;
    if (this.bossM) { this.scene.remove(this.bossM.root); drop(this.bossM.root); this.bossM = null; }
    for (const n of this.npcs) { this.scene.remove(n); drop(n); } this.npcs = []; for (const [, g] of this.loots) this.scene.remove(g); this.loots.clear(); for (const [, m] of this.tells) this.scene.remove(m.a, m.b); this.tells.clear(); this.nums = [];
    for (const m of [this.things, this.pets]) { for (const g of m.values()) { this.scene.remove(g); drop(g); } m.clear(); }
    for (const q of this.pals3.values()) { this.scene.remove(q.m.root); drop(q.m.root); } this.pals3.clear();
    this.stage = buildStage(w.floor, region, seed, spots.map((s) => ({ x: s.x, z: s.z, r: 2.6 })), this.level < 2); this.scene.add(this.stage.group); this.post.air.set(this.stage.air, this.stage.lamps);
    const th = this.stage.theme; this.scene.background = new T.Color(th.bg); this.sky.color.set(th.sky); this.sky.groundColor.set(th.ground); this.sun.color.set(th.sun); this.torch.color.set(th.lamp);
    this.mates = []; this.drawMates(0);
    this.hero(w);
    if (region < TOWN) { for (const r of ['rush', 'shoot', 'shield', 'bomb'] as const) this.putHerd(w, region, r, 0); for (const m of w.mobs) if (m.role !== 'boss' && !this.herds[mobName(m.kin, m.role, m.v)]) this.putHerd(w, m.kin, m.role, m.v); this.putBoss(w, region); }
    for (const g of this.orbs3) { this.scene.remove(g); drop(g); } this.orbs3 = w.orbs.map(() => { const g = orb(TONE[REGIONS[region]?.elem ?? 'fire'][1]); this.scene.add(g); return g; });
    for (const o of w.things) { const g = o.kind === 'chest' ? (o.curse ? cursedChest() : chest(o.v === 1)) : o.kind === 'seal' ? sealStone(SEAL_C) : o.kind === 'gate' ? portal(GATE_C) : shrine(SHRINES[o.v].c); g.position.set(o.x, 0, o.z); if (o.kind === 'chest') g.rotation.y = !w.open(o.x - 1.6, o.z) ? 0.9 : !w.open(o.x + 1.6, o.z) ? -0.9 : 0; this.things.set(o, g); this.scene.add(g); }
    this.spots = spots; for (const s of spots) { const g = npc(s.id); g.position.set(s.x, 0, s.z); this.npcs.push(g); this.scene.add(g); } if (spots.length) { const g = townDecor(w.floor.start.x, w.floor.start.z); this.npcs.push(g); this.scene.add(g); }
    this.cx = w.hero.x; this.cz = w.hero.z; this.drawMap(w); this.torch.visible = true;
    // 싸우는 도중에 멈칫하지 않게 미리 준비한다: 처음 떨어지는 전리품 · 번쩍임 · 공격 예고
    const warm = new T.Group(); for (const kind of ['gold', 'orb', 'gem', 'item'] as const) for (const g of kind === 'item' ? [0, 1, 4] : [0]) warm.add(lootMesh({ x: 0, z: 0, kind, mob: 0, g, v: 0, t: 0, gone: false, want: false })); if (!tellMats.length) tellMats.push(tellMat()); warm.add(new T.Mesh(halo, tellMats[0])); warm.position.set(this.cx, 0, this.cz); this.scene.add(warm); this.fx.warm(this.cx, this.cz);
    for (const [c, size] of [['#ffffff', 15], ['#ffe14a', 21], ['#ff5a5a', 17], ['#ffb27a', 15], ['#a9b4c6', 15], ['#ff9a6a', 11]] as const) { const a = glyphs(c, size, this.dpr); if (a) this.hud.drawImage(a.c, 0, 0, 2, 2, 0, 0, 1, 1); }
    this.gl.compile(this.scene, this.cam); this.post.warm(); if (this.level < 1) { this.mirror.render(this.scene, this.cam, 0, this.stage.wet); this.mirror.off(); } // 비친 모습용 셰이더도 지금 준비한다
    this.scene.traverse((o) => { const q = (o as T.Mesh).material as (T.Material & { map?: T.Texture | null }) | T.Material[] | undefined; if (q && !Array.isArray(q) && q.map?.image) this.gl.initTexture(q.map); });
    this.scene.remove(warm); oldStage?.dispose(); for (const h of oldHerds) h.dispose();
  }
  /** 몬스터: 3D 모델을 받는 동안은 코드로 만든 모양 (변종은 보통 모델이 이미 있으면 그것을 물들인 모습) */
  private putHerd(w: World, region: number, role: Exclude<Role, 'boss'>, v?: number): Herd {
    const key = mobName(region, role, v), own = loadMob(key, () => { if (this.herds[key]?.wait && this.world === w && !(mobName(region, role, v) !== key && this.herds[mobName(region, role)])) this.putHerd(w, region, role, v); }), m = own ?? peekMob(mobName(region, role)), old = this.herds[key], g = m ? m.geo : mobGeo(region, role), h = new Herd(g, role === 'goblin' ? 4 : 160, m?.map);
    h.wait = !own; if (!m) g.dispose(); if (old) { this.scene.remove(old.mesh); old.dispose(); } this.herds[key] = h; this.scene.add(h.mesh); h.begin(); return h;
  }
  /** 보스: 3D 모델을 받는 동안은 임시 모델. 보스가 없는 층에서도 미리 받아 둔다 */
  private putBoss(w: World, region: number): void {
    const m = loadBoss(region, () => { if (this.bossM && !this.bossM.rig && this.bossDie < 0 && w.run?.region === region && this.world === w) this.putBoss(w, region); }, BOSS_HUE[region][w.run ? wildOf(w.run) : 0], w.run ? wildOf(w.run) : 0); if (!w.boss) return;
    if (this.bossM) { this.scene.remove(this.bossM.root); drop(this.bossM.root); } this.bossM = m ?? boss(region); this.scene.add(this.bossM.root);
  }
  /** 기사 모델을 다 받았는가 (못 받았으면 가방은 얼굴 그림을 보여 준다) */
  get heroReady(): boolean { return !(this.knight instanceof Knight); }
  hero(w: World): void { if (this.heroW !== w) this.waitT = 0; this.heroW = w; if (this.knight) { this.scene.remove(this.knight.root); this.knight.dispose(); } const m = loadHero(w.elem, w.sex, () => { if (this.heroW === w && !(this.knight instanceof Hero3D)) this.hero(w); }); this.knight = m ? new Hero3D(w.elem, m, w.sex, w.stats.arm) : new Knight(w.elem, w.stats.arm); this.scene.add(this.knight.root); (this.rings.material as T.MeshBasicMaterial).color.set(TONE[w.elem][1]); }

  /** 카메라를 기사 자리로 바로 옮긴다 */
  jump(w: World): void { this.cx = w.hero.x; this.cz = w.hero.z; }
  /** 동료의 모델: 들어오면 만들고 나가면 버린다 */
  private drawMates(dt: number): void {
    for (const [id, p] of this.pals) if (!this.mates.some((m) => m.id === id && m.w === p.w)) { this.scene.remove(p.m.root, p.ring); p.m.dispose(); (p.ring.material as T.Material).dispose(); this.pals.delete(id); }
    for (const q of this.mates) {
      const w = q.w, h = w.hero, tone = TONE[w.elem]; let p = this.pals.get(q.id);
      if (!p || !(p.m instanceof Hero3D)) { const g = loadHero(w.elem, w.sex, () => undefined); if (!p || g) { if (p) { this.scene.remove(p.m.root); p.m.dispose(); } const m = g ? new Hero3D(w.elem, g, w.sex, w.stats.arm) : new Knight(w.elem, w.stats.arm); if (p) p.m = m; else { const ring = new T.Mesh(this.rings.geometry, glow({ color: '#7fe0ff', opacity: 0.6 })); this.scene.add(ring); this.pals.set(q.id, (p = { m, ring, w })); } this.scene.add(m.root); } }
      p.m.pose(w, dt); if (h.dash?.land) { const u = Math.min(1, Math.max(0, 1 - h.dash.t / (h.dash.len || 0.42))); p.m.root.position.y += Math.sin(u * Math.PI) * 2.8; }
      p.m.root.visible = !q.away; p.ring.position.set(h.x, 0.05, h.z); p.ring.visible = !h.dead && !q.away; if (q.away) continue;
      if (h.dash) this.fx.spark(h.x, 0.6, h.z, 2, tone[1], { v: 1, up: 1.5, s: 0.22, life: 0.35, spread: 0.4 }); if (h.buff && Math.random() < 0.5) this.fx.spark(h.x, 0.6, h.z, 1, tone[1], { v: 0.8, up: 2, g: 0, s: 0.26, life: 0.45, spread: 0.6 });
      if (h.dead && Math.random() < dt * 10) this.fx.spark(h.x, 0.2, h.z, 1, '#7fe0ff', { v: 0.5, up: 2.4, g: 0, s: 0.16, life: 0.9, spread: 0.6 });
    }
  }
  /** 화면 좌표(CSS px) → 바닥 */
  ground(sx: number, sy: number): { x: number; z: number } { const u = VIEW_H / this.H, x = (sx - this.W / 2) * u, y = (this.H / 2 - sy) * u; return { x: this.cx + x, z: this.cz - y / SQ }; }
  /** 자리 → 화면 좌표(CSS px) */
  project(x: number, y: number, z: number): { x: number; y: number } { const u = this.H / VIEW_H; return { x: this.W / 2 + (x - this.cx) * u, y: this.H / 2 + ((z - this.cz) * SQ - y * SQ) * u }; }

  /** 사냥 중 레벨 업의 빛기둥 (화면만: 능력치는 그대로다) */
  levelUp(w: World): void { const h = w.hero, fx = this.fx; fx.column(h.x, h.z, 1.9, 9, '#ffd76a', 1); fx.column(h.x, h.z, 0.8, 7, '#fff6d0', 0.7); fx.ringAt(h.x, h.z, 3, '#ffe9a8', 0.6); fx.ringAt(h.x, h.z, 4.2, '#ffd76a', 0.7, 0.12); fx.spark(h.x, 0.5, h.z, 30, '#ffd76a', { v: 3, up: 7, g: 1, s: 0.2, life: 0.9 }); this.nums.push({ x: h.x, y: 2.6, z: h.z, t: 0, s: '레벨 업!', c: '#ffe07a', size: 24, dx: 0 }); }
  /** 맞는 순간: 카메라가 때린 쪽(dir)으로 v 칸 밀렸다가 곧 돌아온다. '화면 흔들림'을 끄면 하지 않는다 */
  kick(dir: number, v: number): void { if (!set.shake || calm) return; const x = this.kx + Math.sin(dir) * v, z = this.kz + Math.cos(dir) * v, l = Math.hypot(x, z), m = l > 0.34 ? 0.34 / l : 1; this.kx = x * m; this.kz = z * m; }
  on(e: Ev, w: World): void {
    const [a, b, c] = TONE[w.elem], h = w.hero, fx = this.fx;
    switch (e.t) {
      case 'swing': if (e.far) { fx.muzzle(w.elem, e.x, e.z, e.dir, e.n === 3); if (e.full) fx.slash(w.elem, e.x, e.z, e.dir, 2.8, 3, true); break; }
        fx.slash(w.elem, e.x, e.z, e.dir, e.r, e.n, e.full); fx.spark(e.x + Math.sin(e.dir) * e.r * 0.7, 0.8, e.z + Math.cos(e.dir) * e.r * 0.7, e.n === 3 ? 6 : 3, b, { dir: e.dir, arc: 1.8, v: 5, up: 2, g: 3, s: 0.15, life: 0.25 }); break;
      case 'hit': {
        if (e.kind === 'dot') fx.spark(e.x, 0.7, e.z, 1, b, { v: 4, up: 3, s: 0.14, life: 0.3 }); else fx.hitAt(w.elem, e.x, e.z, Math.atan2(e.x - h.x, e.z - h.z), e.crit);
        if (this.nums.length < (e.kind === 'dot' ? 10 : 26)) { const dot = e.kind === 'dot', k = dot ? 2 : this.numK++ % 5; // 연타: 다섯 갈래로 번갈아 흩어져 겹치지 않는다
          this.nums.push({ x: e.x + (Math.random() - 0.5) * (w.boss ? 2.4 : 0.5), y: 1.3 + (w.boss ? Math.random() * 1.6 : dot ? Math.random() * 0.4 : (k % 3) * 0.24), z: e.z, t: 0, s: String(Math.max(1, Math.round(e.dmg))), c: e.crit ? '#ffd23a' : e.kind === 'good' ? '#ffb27a' : e.kind === 'bad' ? '#a9b4c6' : dot ? '#ff9a6a' : '#ffffff', size: e.crit ? 25 : dot ? 11 : 15, dx: dot ? (Math.random() - 0.5) * 1.1 : (k - 2) * 0.44 + (Math.random() - 0.5) * 0.3, crit: e.crit }); }
        break;
      }
      case 'kill': { if (e.mob.role === 'boss') this.bossDie = 0; else if (e.mob.st !== 'fuse' && this.corpses.length < 40) { const q = Math.atan2(e.x - h.x, e.z - h.z) + (Math.random() - 0.5) * 0.5, v = (e.mob.trait ? 2.2 : 3.6) * (0.75 + Math.random() * 0.5); this.corpses.push({ m: e.mob, t: 0, x: e.x, z: e.z, spin: (Math.random() - 0.5) * 2.6, vx: Math.sin(q) * v, vz: Math.cos(q) * v, up: 0.5 + Math.random() * 0.35 }); }
        const big = e.mob.role === 'boss' ? 5 : e.mob.trait ? 2.4 : 1; fx.killAt(REGIONS[e.mob.kin]?.elem ?? w.foe, e.x, e.z, big);
        // 파편: 맞은 쪽으로 무겁게 튄다 (한 장면에 여섯 마리까지)
        if (this.chunks++ < 6) { const tn = TONE[REGIONS[e.mob.kin]?.elem ?? w.foe], q = Math.atan2(e.x - h.x, e.z - h.z); fx.spark(e.x, 0.7, e.z, big > 1 ? 9 : 5, tn[0], { dir: q, arc: 1.3, v: 6.5, up: 5, g: 24, s: 0.27, life: 0.6 }); fx.spark(e.x, 0.9, e.z, 3, '#ffffff', { dir: q, arc: 0.8, v: 9, up: 2, g: 6, s: 0.12, life: 0.2 }); }
        if (big > 1 && set.shake && !calm) this.shake = Math.max(this.shake, big > 3 ? 0.65 : 0.24); break; }
      case 'hurt': { // 한꺼번에 맞은 것은 숫자 하나로 합친다
        const o = this.nums.find((n) => n.hurt && n.t < 0.3), v = e.dmg + (o?.hurt ?? 0), s = '-' + Math.max(1, Math.round(v)); if (o) { o.hurt = v; o.s = s; } else this.nums.push({ x: h.x, y: 2, z: h.z, t: 0, s, c: '#ff5a5a', size: 17, dx: 0, hurt: v }); if (this.t - this.hurtT > 0.14) { this.hurtT = this.t; fx.hurtAt(w.foe, h.x, h.z); if (set.shake && !calm) this.shake = Math.max(this.shake, Math.min(0.3, 0.1 + (e.dmg / w.stats.hp) * 1.4)); } break; }
      case 'heal': this.nums.push({ x: h.x, y: 2.1, z: h.z, t: 0, s: '+' + Math.round(e.v), c: '#8dff9a', size: 16, dx: 0 }); fx.spark(h.x, 0.4, h.z, 5, '#8dff9a', { v: 1, up: 4, g: 1, life: 0.6 }); break;
      case 'shake': if (set.shake && !calm) this.shake = Math.max(this.shake, e.v); break;
      case 'skill': this.skill(e, w); break;
      case 'cut': fx.slash(w.elem, e.x, e.z, e.dir, 2, 1, false); fx.slash(w.elem, e.x, e.z, e.dir + 2.2, 1.7, 2, false); fx.glint(e.x, 0.9, e.z, 1.5, c, 0.16); fx.spark(e.x, 0.8, e.z, 6, c, { v: 5, up: 2.5, s: 0.16, life: 0.25 }); break;
      case 'pet': fx.spark(e.x, 1.2, e.z, 4, c, { v: 2, up: 2, s: 0.16, life: 0.3 }); break;
      case 'pal': { const [p0, p1, p2] = TONE[e.elem]; if (e.far) for (let i = 1; i < 6; i++) fx.spark(e.x + ((e.tx - e.x) * i) / 6, 0.8, e.z + ((e.tz - e.z) * i) / 6, 2, i % 2 ? p1 : p2, { v: 0.7, up: 0.8, g: 0, s: 0.2, life: 0.28 }); fx.ringAt(e.tx, e.tz, 0.9, p1, 0.2); fx.spark(e.tx, 0.7, e.tz, 6, p0, { v: 3, up: 2.5, s: 0.17, life: 0.3 }); break; }
      case 'seal': fx.column(e.x, e.z, 1.2, 8, SEAL_C, 0.8); fx.ringAt(e.x, e.z, 3.4, SEAL_C, 0.5); fx.spark(e.x, 1.3, e.z, 34, SEAL_C, { v: 4.2, up: 5, s: 0.2, life: 0.8 }); break;
      case 'unseal': fx.column(e.x, e.z, 2.2, 11, '#ffe9a0', 1); fx.ringAt(e.x, e.z, 5, SEAL_C, 0.7); fx.spark(e.x, 1.2, e.z, 44, '#e6ccff', { v: 5.5, up: 6, s: 0.22, life: 0.9 }); break;
      case 'sealed': fx.ringAt(e.x, e.z, 2, SEAL_C, 0.3); fx.spark(e.x, 1, e.z, 8, SEAL_C, { v: 3, up: 2, s: 0.16, life: 0.35 }); break;
      case 'curse': fx.discAt(e.x, e.z, 4.2, '#7a2cff', 0.6, 0.55); fx.ringAt(e.x, e.z, 4.6, '#b45cff', 0.6); fx.column(e.x, e.z, 1.4, 8, '#b45cff', 0.8); break;
      case 'uncurse': fx.column(e.x, e.z, 1.6, 9, '#ffd34a', 0.9); fx.ringAt(e.x, e.z, 3.6, '#ffe9a0', 0.6); fx.spark(e.x, 1, e.z, 30, '#ffd34a', { v: 4, up: 6, s: 0.2, life: 0.9 }); break;
      case 'gate': for (const [x, z] of [[e.x, e.z], [e.tx, e.tz]]) { fx.column(x, z, 1.1, 7, GATE_C, 0.6); fx.ringAt(x, z, 2.6, GATE_C, 0.45); fx.spark(x, 1, z, 22, '#dffbff', { v: 3.5, up: 4, s: 0.18, life: 0.6 }); } break;
      case 'blade': fx.ringAt(e.x, e.z, 1.6, TONE[w.foe][1], 0.3); fx.spark(e.x, 0.9, e.z, 14, TONE[w.foe][2], { v: 4, up: 3, s: 0.18, life: 0.4 }); break;
      case 'chest': { const col = e.v ? '#ffd34a' : '#ffb45e'; fx.column(e.x, e.z, 1.3, 7, col, 0.9); fx.ringAt(e.x, e.z, 2.4, '#fff0b0', 0.5); fx.spark(e.x, 0.8, e.z, 30, col, { v: 3.4, up: 7, s: 0.2, life: 0.9 }); e.items.forEach((g, i) => { if (g >= 2) fx.column(e.x + (i - 0.5) * 1.2, e.z + 0.7, 0.8, 9, GRADES[g].c, 1.1); }); break; }
      case 'shrine': { const col = SHRINES.find((x) => x.id === e.id)!.c; fx.column(h.x, h.z, 1.8, 9, col, 0.9); fx.ringAt(e.x, e.z, 4, col, 0.6); fx.discAt(e.x, e.z, 3, col, 0.5, 0.6); fx.spark(h.x, 0.6, h.z, 26, col, { v: 3, up: 6, s: 0.2, life: 0.8 }); break; }
      case 'goblin': if (e.how === 'got') { fx.column(w.hero.x, w.hero.z, 1.4, 8, '#ffd34a', 0.9); fx.spark(h.x, 1, h.z, 24, '#ffd34a', { v: 4, up: 7, s: 0.2, life: 0.9 }); } break;
      case 'warp': fx.spark(e.x, 0.8, e.z, 8, '#c79bff', { v: 2.4, up: 3, s: 0.16, life: 0.35 }); fx.column(e.tx, e.tz, 0.8, 4, '#c79bff', 0.35); fx.ringAt(e.tx, e.tz, 1.3, '#c79bff', 0.3); break;
      case 'drain': fx.ringAt(e.x, e.z, 1.4, '#ff5a78', 0.35); fx.spark(e.x, 0.6, e.z, 8, '#ff5a78', { v: 1.4, up: 4, s: 0.16, life: 0.5 }); break;
      case 'block': this.nums.push({ x: h.x, y: 2, z: h.z, t: 0, s: '막음', c: '#9fe0ff', size: 16, dx: 0 }); fx.ringAt(h.x, h.z, 1.4, '#9fe0ff', 0.2); break;
      case 'revive': fx.column(h.x, h.z, 2.2, 9, '#ffb13a', 1); this.shake = Math.max(this.shake, set.shake && !calm ? 0.4 : 0); break;
      case 'zap': fx.zap(e.x, e.z, e.tx, e.tz, b, c); fx.discAt(e.tx, e.tz, 0.8, a, 0.25, 0.6); fx.glint(e.tx, 0.9, e.tz, 1.1, c, 0.12); break;
      case 'shoot': { const tc = TONE[w.foe]; if (Math.abs(e.x - this.cx) < this.cam.right + 2 && Math.abs(e.z - this.cz) < 16) { fx.spark(e.x, 0.8, e.z, 4, tc[1], { v: 2.4, up: 2, s: 0.16, life: 0.25 }); fx.glint(e.x, 0.9, e.z, 0.8, tc[2], 0.12); } break; }
      case 'blast': { // 보스의 큰 공격: 예고한 모양 그대로 터진다
        const t = e.tell, E1 = w.foe, sin = Math.sin, cos = Math.cos, tc = TONE[E1];
        if (t.shape === 'beam') { const n = 9; for (let i = 0; i < n; i++) { const d = ((i + 0.7) / n) * Math.min(t.r, 13), o = (i % 2 ? 0.45 : -0.45) * t.w; fx.gush(E1, t.x + sin(t.dir) * d + cos(t.dir) * o, t.z + cos(t.dir) * d - sin(t.dir) * o, 0.8 + t.w * 0.22); fx.discAt(t.x + sin(t.dir) * d, t.z + cos(t.dir) * d, t.w * 1.15, i % 2 ? tc[0] : tc[1], 0.5, 0.85); } }
        else if (t.shape === 'ring') { const m = (t.w + t.r) / 2; fx.ringAt(t.x, t.z, t.r * 1.1, tc[1], 0.7); fx.ringAt(t.x, t.z, m, tc[2], 0.5); for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283, d = i % 2 ? m + 1.4 : m - 1; fx.gush(E1, t.x + sin(a) * d, t.z + cos(a) * d, 1); } }
        else if (t.shape === 'cone') { for (let i = 0; i < 3; i++) for (let q = 0; q <= i + 1; q++) { const a = t.dir + (q / (i + 1) - 0.5) * t.w * 1.6, d = ((i + 0.8) / 3) * t.r; fx.gush(E1, t.x + sin(a) * d, t.z + cos(a) * d, 0.85 + i * 0.16); fx.discAt(t.x + sin(a) * d, t.z + cos(a) * d, 1.1 + i * 0.35, tc[0], 0.45, 0.7); } }
        else { const big = t.r > 2.5; fx.boom(E1, t.x, t.z, t.r); fx.discAt(t.x, t.z, t.r, tc[0], 0.7, 0.9); fx.gush(E1, t.x, t.z, big ? 1.8 : 1.35); if (big) for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; fx.gush(E1, t.x + sin(a) * t.r * 0.68, t.z + cos(a) * t.r * 0.68, 0.85); } }
        break;
      }
      case 'burst': { // 몬스터의 기술: 예고한 모양 그대로 원소가 솟는다
        const t = e.tell, E1 = t.e ?? w.foe, tc = TONE[E1], sin = Math.sin, cos = Math.cos, low = fx.rate < 1, k = E1 === 'wind' ? 1.5 : 1; if (Math.abs(t.x - this.cx) > this.cam.right + 8 || Math.abs(t.z - this.cz) > 22) break;
        if (t.shape === 'beam') { const n = Math.ceil(t.r / (low ? 2.6 : 1.7)); for (let i = 0; i < n; i++) { const d = ((i + 0.6) / n) * t.r, x = t.x + sin(t.dir) * d, z = t.z + cos(t.dir) * d; fx.gush(E1, x, z, (0.55 + t.w * 0.25) * k); if (E1 === 'wind') fx.ringAt(x, z, 0.9, '#ffffff', 0.3); fx.discAt(x, z, t.w * 1.5, tc[i & 1], 0.35, 0.7); } }
        else if (t.shape === 'cone') for (let i = 0; i < 2; i++) for (let q = 0; q < 2 + i; q++) { const a = t.dir + (q / (1 + i) - 0.5) * t.w * 1.5, d = (0.45 + i * 0.42) * t.r, x = t.x + sin(a) * d, z = t.z + cos(a) * d; fx.gush(E1, x, z, (0.65 + i * 0.12) * k); fx.discAt(x, z, 0.95, tc[i], 0.4, 0.7); }
        else { fx.gush(E1, t.x, t.z, (0.55 + t.r * 0.32) * k); fx.discAt(t.x, t.z, t.r, tc[0], 0.42, 0.75); fx.ringAt(t.x, t.z, t.r * 1.15, tc[1], 0.34); if (t.r > 1.9 && !low) for (let i = 0; i < 4; i++) { const a = i * 1.571 + t.x; fx.gush(E1, t.x + sin(a) * t.r * 0.66, t.z + cos(a) * t.r * 0.66, 0.55); } }
        if (t.sky || t.r > 2) this.shake = Math.max(this.shake, set.shake && !calm ? 0.12 : 0); break;
      }
      case 'claw': fx.slash(e.elem, e.x, e.z, e.dir, e.r, Math.random() < 0.5 ? 1 : 2, false); fx.spark(e.x + Math.sin(e.dir) * e.r * 0.8, 0.7, e.z + Math.cos(e.dir) * e.r * 0.8, 5, TONE[e.elem][1], { v: 3, up: 2.5, s: 0.18, life: 0.3 }); break;
      case 'pop': fx.ringAt(e.x, e.z, 0.9, TONE[e.elem][1], 0.2); fx.spark(e.x, 0.7, e.z, 7, TONE[e.elem][1], { v: 3.2, up: 2.4, s: 0.18, life: 0.3 }); break;
      case 'boom': fx.boom(e.elem, e.x, e.z, e.r); break;
      case 'drop': if (e.loot.kind === 'item' && e.loot.g >= 2) fx.column(e.loot.x, e.loot.z, 0.9, 9, lootC(e.loot), 0.7); break;
      case 'pick': if (e.loot.kind !== 'gold') fx.spark(h.x, 1, h.z, 5, e.loot.kind === 'item' ? lootC(e.loot) : '#fff', { v: 1.6, up: 3, s: 0.12 }); break;
      case 'rise': fx.column(h.x, h.z, 1.4, 6, '#7fe0ff', 0.7); fx.ringAt(h.x, h.z, 2.2, '#c8f2ff', 0.5); fx.spark(h.x, 0.4, h.z, 20, '#7fe0ff', { v: 2.4, up: 6, g: 1, life: 0.8 }); break;
      case 'mana': fx.column(h.x, h.z, 1, 3, '#5aa8ff', 0.5); fx.spark(h.x, 0.4, h.z, 12, '#9ccfff', { v: 1.4, up: 5, g: 2, life: 0.7 }); break;
      case 'potion': fx.column(h.x, h.z, 1, 3, '#ff6a7a', 0.5); fx.spark(h.x, 0.4, h.z, 12, '#ff9aa6', { v: 1.4, up: 5, g: 2, life: 0.7 }); break;
      case 'step': fx.spark(h.x, 0.05, h.z, 2, '#a89a90', { v: 0.8, up: 0.9, s: 0.11, life: 0.3 }); break;
      case 'phase': if (w.boss) { fx.boom(w.foe, w.boss.x, w.boss.z, 5); fx.column(w.boss.x, w.boss.z, 2.6, 8, TONE[w.foe][0], 0.9); } break;
      case 'end': if (e.won) { fx.column(h.x, h.z, 1.4, 10, a, 1); fx.ringAt(h.x, h.z, 5, b, 0.7); } break;
    }
  }
  private skill(e: Extract<Ev, { t: 'skill' }>, w: World): void {
    const fx = this.fx, [a, b, c] = TONE[w.elem], s = w.skills[e.i], h = w.hero, dx = Math.sin(e.dir), dz = Math.cos(e.dir);
    fx.ringAt(h.x, h.z, 1.4, c, 0.2);
    if (s.shape === 'nova' || s.shape === 'guard') {
      fx.discAt(e.x, e.z, e.r, a, 0.4, 0.75); fx.ringAt(e.x, e.z, e.r, s.ult ? b : c, 0.32); fx.ringAt(e.x, e.z, e.r * 1.12, s.ult ? a : b, 0.5); fx.spark(e.x, 0.4, e.z, 26, b, { v: e.r * 2.4, up: 5, s: 0.24, life: 0.6 });
      if (s.id === 'ice_prison') { for (let i = 0; i < 16; i++) { const q = i * 2.4, rr = e.r * Math.sqrt((i + 1) / 17); fx.column(e.x + Math.sin(q) * rr, e.z + Math.cos(q) * rr, 0.5, 2.6 + (i % 3), i % 2 ? b : c, 0.7 + (i % 4) * 0.12); } }
      if (s.ult) { fx.column(e.x, e.z, 1.8, 9, b, 0.6); for (let i = 0; i < 10; i++) { const q = (i / 10) * 6.283; fx.column(e.x + Math.sin(q) * e.r * 0.62, e.z + Math.cos(q) * e.r * 0.62, 0.7, 4.5, i % 2 ? a : b, 0.45 + (i % 3) * 0.08); } fx.spark(e.x, 1, e.z, 40, a, { v: e.r * 1.8, up: 8, s: 0.3, life: 0.8 }); }
    } else if (s.shape === 'roll') { fx.discAt(h.x, h.z, 1.5, a, 0.3, 0.6); fx.spark(h.x, 0.6, h.z, 12, b, { v: 5, up: 2, s: 0.18, life: 0.3 }); }
    else if (s.shape === 'blink') { fx.column(h.x, h.z, 1.1, 4.5, a, 0.45); fx.spark(h.x, 0.8, h.z, 18, b, { v: 2.4, up: 4, s: 0.24, life: 0.5 }); }
    else if (s.shape === 'wave') { fx.slash(w.elem, h.x, h.z, e.dir, 2.2, 3, false); fx.spark(h.x + dx, 0.9, h.z + dz, 16, b, { v: 4, up: 3, s: 0.24, life: 0.4 }); }
    else if (s.shape === 'buff' || s.shape === 'summon') { fx.column(e.x, e.z, 1.5, 7, a, 0.6); fx.ringAt(e.x, e.z, 2.4, b, 0.45); fx.spark(e.x, 0.4, e.z, 22, b, { v: 3, up: 6, s: 0.22, life: 0.7 }); }
    else if (s.shape === 'cuts' || s.shape === 'barrage') { fx.discAt(h.x, h.z, s.shape === 'cuts' ? e.r : 3, a, 0.5, 0.5); fx.ringAt(h.x, h.z, s.shape === 'cuts' ? e.r : 3, c, 0.45); fx.column(h.x, h.z, 1.4, 7, b, 0.5); }
    else if (s.shape === 'leap' || s.shape === 'spikes') { fx.discAt(h.x, h.z, 1.8, a, 0.35, 0.7); fx.spark(h.x, 0.2, h.z, 16, b, { v: 4, up: 3, s: 0.24, life: 0.4 }); }
    else if (s.shape === 'storm') { fx.ringAt(e.x, e.z, e.r, c, 0.4); fx.column(e.x, e.z, e.r * 0.6, 6, a, 0.6); fx.slash(w.elem, e.x, e.z, e.dir, e.r, 1, true); fx.slash(w.elem, e.x, e.z, e.dir + 3.14, e.r * 0.7, 2, true); }
    else if (s.shape === 'twister') { const x = h.x + dx * 1.2, z = h.z + dz * 1.2; fx.slash(w.elem, x, z, e.dir, 2.2, 1, true); fx.slash(w.elem, x, z, e.dir + 3.14, 1.5, 2, true); fx.column(x, z, 0.9, 5, b, 0.45); fx.ringAt(x, z, 2.4, c, 0.35); fx.spark(x, 0.6, z, 14, c, { dir: e.dir, arc: 1.2, v: 6, up: 4, g: 4, s: 0.2, life: 0.45 }); }
    else if (s.shape === 'chain') { fx.muzzle(w.elem, h.x, h.z, e.dir, true); fx.column(h.x, h.z, 0.5, 6, b, 0.25); }
    else if (s.shape === 'meteor') { fx.ringAt(e.x, e.z, e.r, c, 0.5); fx.column(h.x, h.z, 1, 6, a, 0.5); fx.discAt(e.x, e.z, e.r, a, 0.5, 0.45); fx.suck(e.x, e.z, e.r * 1.3, b, 0.4, 0.1); fx.suck(e.x, e.z, e.r * 1.3, c, 0.4, 0.3); }
    else if (s.shape === 'jet' && w.elem === 'lightning') { const L = e.r, tx = h.x + dx * L, tz = h.z + dz * L; for (let i = 0; i < 3; i++) fx.zap(h.x, h.z, tx, tz, i ? b : a, c, 0.18 + i * 0.07); for (let i = 0; i < 8; i++) { const q = (i + 0.6) * (L / 8); fx.spark(h.x + dx * q, 0.8, h.z + dz * q, 3, i % 2 ? b : c, { v: 2.6, up: 2.4, s: 0.18, life: 0.4, spread: 0.4 }); fx.discAt(h.x + dx * q, h.z + dz * q, 1.1, a, 0.3, 0.5); } }
    else if (s.shape === 'zone') { fx.ringAt(e.x, e.z, e.r, c, 0.4); fx.column(e.x, e.z, e.r * 0.7, 5, a, 0.5); fx.discAt(e.x, e.z, e.r, a, 0.4, 0.6); fx.glint(e.x, 1, e.z, e.r * 0.7, c, 0.2, true); fx.spark(e.x, 0.4, e.z, 16, b, { v: e.r * 1.6, up: 5, s: 0.22, life: 0.5 }); if (s.pull) { fx.suck(e.x, e.z, e.r * 1.5, b, 0.35, 0.08); fx.suck(e.x, e.z, e.r * 1.5, c, 0.35, 0.24); } else fx.ringAt(e.x, e.z, e.r * 1.3, b, 0.45, 0.1); }
    else if (s.shape === 'jet') for (let i = 0; i < 9; i++) { const q = (i + 0.5) * (e.r / 9); fx.spark(h.x + dx * q, 0.7, h.z + dz * q, 5, i % 2 ? b : c, { v: 2.4, up: 3, s: 0.24, life: 0.45, spread: 0.5 }); if (i % 2) fx.discAt(h.x + dx * q, h.z + dz * q, 1.5, a, 0.35, 0.6); }
    else if (s.shape === 'shots') { fx.slash(w.elem, h.x, h.z, e.dir, 2.4, 1, false); fx.slash(w.elem, h.x, h.z, e.dir, 1.8, 2, false); fx.muzzle(w.elem, h.x, h.z, e.dir, true); fx.spark(h.x + dx, 0.9, h.z + dz, 12, c, { dir: e.dir, arc: 1.3, v: 9, up: 1.2, g: 1, s: 0.18, life: 0.3 }); }
    else if (s.shape === 'dash') { fx.discAt(h.x, h.z, 1.6, a, 0.35, 0.6); for (let i = 0; i < 6; i++) { const q = (i / 6) * e.r; fx.spark(h.x + dx * q, 0.4, h.z + dz * q, 4, b, { v: 1.6, up: 2.6, s: 0.2, life: 0.5, spread: 0.4 }); fx.glint(h.x + dx * q, 0.9, h.z + dz * q, 1.3, i % 2 ? c : b, 0.14, false, i * 0.035); } fx.spark(h.x, 0.8, h.z, 10, c, { dir: e.dir + 3.14, arc: 0.8, v: 7, up: 1.5, g: 2, s: 0.18, life: 0.3 }); }
    // 궁극기: 둘레로 충격파가 겹쳐 퍼진다 (nova · guard 는 위에서 따로 크게 그린다)
    if (s.ult && s.shape !== 'nova' && s.shape !== 'guard') { fx.ultAt(w.elem, h.x, h.z); if (set.shake && !calm) this.shake = Math.max(this.shake, 0.3); }
  }

  render(w: World, dt: number, near: NpcId | null = null): void {
    this.t += dt; if (this.lost || !this.stage || !this.knight) return;
    this.tune();
    const h = w.hero;
    // 카메라: 바로 따라가되 살짝 부드럽게, 부드럽게
    const k = 1 - Math.exp(-dt / (this.focus ? 0.16 : 0.07)), fo = this.focus ?? h; this.cx += (fo.x - this.cx) * k; this.cz += (fo.z + (w.run ? 0.4 : -0.6) - this.cz) * k; this.punch *= Math.exp(-dt * 5);
    // 고르는 화면: 제목과 설명 칸 사이의 빈 곳 한가운데에, 누구나 같은 키로 세운다
    const A = this.area, tall = this.knight instanceof Hero3D ? this.knight.tall : 2.4, fit = this.close && A.h > 0 ? Math.min((A.h * 0.84) / tall, (A.w * 0.9) / 2.6) : 0, zoom = fit ? (fit * VIEW_H) / this.H : 1 + (this.punch > 0.02 && !calm ? this.punch * 0.13 : 0); if (this.cam.zoom !== zoom) { this.cam.zoom = zoom; this.cam.updateProjectionMatrix(); }
    { const f = Math.exp(-dt * 13); this.kx *= f; this.kz *= f; this.chunks = 0; }
    this.shake = Math.max(0, this.shake - dt * 1.6); const sh = this.shake * this.shake * 2.2, sx = (fit ? h.x - (A.x + A.w / 2 - this.W / 2) / fit : this.cx + this.kx) + (Math.random() - 0.5) * sh, sy = (fit ? -h.z * SQ + tall / 2 - (this.H / 2 - A.y - A.h / 2) / fit : -(this.cz + this.kz) * SQ) + (Math.random() - 0.5) * sh;
    // 카메라의 위쪽 축 = (0, √½, −√½): 그 축을 따라 sy 만큼
    // 그 자리에서 뒤(0, √½, √½)로 물러난 곳
    const far = 40 + this.cz * SQ; this.cam.position.set(sx, (sy + far) * SQ, (far - sy) * SQ);
    this.sun.position.set(h.x - 7, 14, h.z + 6); this.sun.target.position.set(h.x, 0, h.z); this.torch.position.set(h.x, 2.6, h.z + 1); this.torch.intensity = 7.5 + Math.sin(this.t * 9) * 0.7;
    if (this.stage.flames) (this.stage.flames.material as T.MeshBasicMaterial).opacity = 0.5 + Math.sin(this.t * 6) * 0.05 + Math.sin(this.t * 17) * 0.02;
    this.stage.spikes((i) => { const p = (w.time + w.floor.traps[i].off * 0.36) % TRAP.every - TRAP.warn; return p < -0.5 ? 0 : p < 0 ? 0.14 : p < 0.08 ? 0.14 + p * 11 : p < 0.55 ? 1 : Math.max(0, 1 - (p - 0.55) * 3); }); // 끝이 살짝 비치면 곧 솟는다
    if (this.stage.pool) this.stage.pool.offset.set(Math.sin(this.t * 0.16) * 0.12 + this.t * 0.012, this.t * 0.02);
    this.knight.pose(w, w.stop > 0 ? 0 : dt);
    if (this.close) { if (this.knight instanceof Hero3D) this.knight.front(FRONT, h.atkT <= 0, dt); else this.knight.root.rotation.set(FRONT, 0, 0); }
    for (let i = 0; i < this.spots.length; i++) this.npcs[i].visible = !this.close; // 고르는 화면에는 고르는 캐릭터만
    // 고르는 화면: 모델을 받는 동안은 임시 모델 대신 빛이 돈다 (30초가 지나도 못 받으면 임시 모델이라도)
    if (this.close && this.knight instanceof Knight) { this.waitT += dt; this.knight.root.visible = this.waitT > 30; if (this.waitT <= 30) for (let i = 0; i < 2; i++) { const a = this.t * 5 + i * 3.14; this.fx.spark(h.x + Math.sin(a) * 0.6, 0.3 + ((this.t * 0.9 + i * 0.5) % 1) * 1.5, h.z + Math.cos(a) * 0.6, 1, TONE[w.elem][i], { v: 0.1, up: 0.5, g: 0, s: 0.2, life: 0.5 }); } } else { this.waitT = 0; this.knight.root.visible = true; }
    this.drawMates(dt);
    if (h.dash?.land) { const q = Math.min(1, Math.max(0, 1 - h.dash.t / (h.dash.len || 0.42))); this.knight.root.position.y += Math.sin(q * Math.PI) * 2.8; }
    if (h.dash && !h.dash.land && (this.trail += dt) > 0.03) { this.trail = 0; const q = TONE[w.elem]; this.fx.discAt(h.x, h.z, 1.15, q[0], 0.5, 0.75); this.fx.column(h.x, h.z, 0.5, 2.2, q[1], 0.35); this.fx.spark(h.x, 0.7, h.z, 4, q[2], { v: 1.6, up: 2.6, s: 0.24, life: 0.5, spread: 0.4 }); }
    if (h.buff && (this.trail += dt) > 0.4) { this.trail = 0; this.fx.ringAt(h.x, h.z, 1.7, TONE[w.elem][1], 0.6); }
    if (h.buff) for (let i = 0; i < 2; i++) { const a = this.t * 7 + i * 3.14; this.fx.spark(h.x + Math.sin(a) * 0.85, 0.5 + Math.sin(this.t * 3 + i) * 0.3, h.z + Math.cos(a) * 0.85, 1, TONE[w.elem][i], { v: 0.3, up: 1.6, g: 0, s: 0.34, life: 0.45 }); }
    if (h.buff) this.fx.spark(h.x + Math.sin(h.dir) * 0.5, 0.9, h.z + Math.cos(h.dir) * 0.5, 1, TONE[w.elem][1 + ((this.t * 20) & 1)], { v: 1, up: 3, g: 0, s: 0.2, life: 0.4, spread: 0.45 });
    if (h.bless && Math.random() < 0.5) this.fx.spark(h.x, 0.2, h.z, 1, SHRINES.find((x) => x.id === h.bless!.id)!.c, { v: 0.7, up: 2.6, g: 0, s: 0.15, life: 0.7, spread: 0.5 });
    this.rings.position.set(h.x, 0.05, h.z); this.rings.visible = !h.dead; this.shieldM.visible = h.shield > 0; this.shieldM.position.set(h.x, 0.95, h.z); this.shieldM.rotation.y = this.t;
    if (h.dash) this.fx.spark(h.x, 0.6, h.z, 3, TONE[w.elem][1], { v: 1, up: 1.5, s: 0.24, life: 0.4, spread: 0.4 });
    if (h.rage > 0 || h.haste > 0) this.fx.spark(h.x, 0.2, h.z, 1, h.rage > 0 ? '#ff6a4a' : '#c8ffe6', { v: 0.6, up: 2.4, g: 0, s: 0.12 });
    this.drawMobs(w, w.stop > 0 ? 0 : dt); this.dropBoss(w, dt); this.drawTells(w); this.drawLoot(w); this.drawShots(w); this.drawThings(w, dt); this.drawPals(w, dt);
    for (const n of this.npcs) { const id = n.getObjectByName('idle'), hm = n.getObjectByName('hammer'); if (id) { const q = Math.sin(this.t * 2.4 + n.position.x); id.scale.set(1 - q * 0.012, 1 + q * 0.025, 1 - q * 0.012); id.rotation.y = Math.sin(this.t * 0.7 + n.position.x) * 0.12; }
      if (hm) { const q = (this.t * 0.85) % 1, was = hm.userData.q as number ?? 0; hm.rotation.x = q < 0.55 ? -0.5 * Math.sin((q / 0.55) * 1.571) : q < 0.68 ? -0.5 + ((q - 0.55) / 0.13) * 1.75 : 1.25 * (1 - (q - 0.68) / 0.32); if (q >= 0.67 && was < 0.67) this.fx.spark(n.position.x + 0.1, 0.75, n.position.z + 1, 7, '#ffc04a', { v: 2.6, up: 3, s: 0.13, life: 0.35 }); hm.userData.q = q; if (Math.random() < 0.12) this.fx.spark(n.position.x - 0.65, 2.5, n.position.z - 1.5, 1, '#ff9a4a', { v: 0.4, up: 2, g: -0.3, s: 0.12, life: 1.1, spread: 0.15 }); }
      const f = n.getObjectByName('float'); if (f) { f.position.y = 1.7 + Math.sin(this.t * 2) * 0.1; f.rotation.y = this.t; } const p = n.getObjectByName('portal'); if (p) { p.rotation.z = -this.t * 0.8; if (Math.random() < 0.2) this.fx.spark(n.position.x, 1.5, n.position.z + 0.2, 1, '#ffb03a', { v: 1.2, up: 1.8, g: -0.5, s: 0.13, life: 1, spread: 0.7 }); } }
    // 떠다니는 불티 · 눈
    if (Math.random() < dt * 9 * this.fx.rate) this.fx.spark(this.cx + (Math.random() - 0.5) * 12, 0.1 + Math.random() * 2, this.cz + (Math.random() - 0.5) * 22, 1, this.stage.theme.mote, { v: 0.5, up: 0.9, g: -0.2, s: 0.08, life: 1.8 });
    this.fx.update(w.stop > 0 ? dt * 0.3 : dt);
    this.shadeStep(); this.gl.shadowMap.enabled = this.sun.castShadow = this.shade;
    const fine = this.fancy && this.level < 2, st = this.stage;
    // 젖은 바닥 · 물에 비친 모습 (가장 좋은 화질에서만)
    if (fine && this.level < 1) this.mirror.render(this.scene, this.cam, 0, st.wet); else this.mirror.off();
    if (fine) { this.post.air.on = !this.close; this.post.air.aim(this.cam, this.t, this.cx, this.cz); this.post.render(this.scene, this.cam); } else this.gl.render(this.scene, this.cam);
    this.drawHud(w, dt, near);
  }
  /** 느려지면 한 단계씩 낮춘다. 진짜 시간으로 잰다: 한 장에 0.1초가 넘는 기기에서 장면 수로 세면 다 내려가는 데 1분이 걸린다 */
  private tune(): void {
    const now = performance.now(), dt = (now - this.at) / 1000; this.at = now; if (set.gfx !== 'auto' || document.hidden || dt > 3) { this.crawl = 0; return; }
    this.crawl = dt > 0.09 ? this.crawl + 1 : 0; if (this.crawl >= 5 && this.level < 3) { this.crawl = 0; this.lower(3); return; } if (dt > 0.2) return;
    this.ms += (dt * 1000 - this.ms) * 0.03; if (this.ms > 23) this.slow += dt; else this.slow = Math.max(0, this.slow - dt * 2); if (this.slow > 2.5 && this.level < 3) this.lower(this.level + 1);
  }
  private lower(to: number): void { this.level = to; this.slow = 0; this.ms = 17; this.fx.rate = to >= 2 ? 0.45 : 1; if (to >= 2) this.resize(); }
  /** 그림자를 끄면 모든 재질의 셰이더가 바뀐다. 그 자리에서 바꾸면 싸우다가 크게 멈추므로, 그림자 없는 셰이더를 뒤에서 먼저 준비하고 다 되면 끈다 */
  private shade = true; private shadeWait: { isReady(): boolean }[] | null = null; private shadeAt = 0; private shadeAsk = 0;
  private shadeStep(): void {
    if (this.level < 1) { this.shade = true; this.shadeWait = null; this.shadeAsk = 0; return; } if (!this.shade) return; if (!this.stage) { this.shade = false; return; }
    // 준비가 끝나도 바꾸는 순간에는 조금 멈춘다: 곁에 깨어 있는 몬스터가 없을 때 한다 (싸움이 길면 20초만 기다린다)
    const now = performance.now(); this.shadeAsk ||= now; const calm = this.calmT > 0.3 || now - this.shadeAsk > 20000;
    if (!this.shadeWait) { if (!calm) return; const had = new Set(this.gl.info.programs ?? []); this.gl.shadowMap.enabled = this.sun.castShadow = false; this.gl.compile(this.scene, this.cam); this.gl.shadowMap.enabled = this.sun.castShadow = true; this.shadeWait = (this.gl.info.programs ?? []).filter((q) => !had.has(q)) as unknown as { isReady(): boolean }[]; this.shadeAt = now; return; }
    if (now - this.shadeAt > 8000 || (calm && this.shadeWait.every((q) => q.isReady()))) { this.shade = false; this.shadeWait = null; }
  }
  private drawThings(w: World, dt: number): void {
    for (const [o, g] of this.things) {
      if (o.kind === 'seal') { const c = g.getObjectByName('core')!; c.rotation.y = this.t * 1.1; if (o.used) { c.scale.setScalar(Math.max(0.001, 1 - o.used * 2.6)); c.visible = o.used < 0.38; } else { c.position.y = 1.35 + Math.sin(this.t * 2 + o.i) * 0.1; if (Math.random() < 0.16) this.fx.spark(o.x, 1.3, o.z, 1, SEAL_C, { v: 0.6, up: 1.6, g: -0.3, s: 0.14, life: 1, spread: 0.35 }); } continue; }
      if (o.kind === 'gate') { const on = w.gateT > 0 && Math.hypot(o.x - w.hero.x, o.z - w.hero.z) < 0.9; g.getObjectByName('spin')!.rotation.y += dt * (on ? 14 : 2.4); if (on) this.fx.spark(o.x, 0.2, o.z, 2, '#ffffff', { v: 0.6, up: 4, g: 0, s: 0.16, life: 0.5, spread: 0.8 }); if (Math.random() < 0.2) this.fx.spark(o.x, 0.2, o.z, 1, GATE_C, { v: 0.4, up: 2.4, g: 0, s: 0.13, life: 0.9, spread: 0.7 }); continue; }
      const hex = g.getObjectByName('hex'); if (hex) { hex.visible = o.wave !== 9; hex.rotation.y = this.t * 0.7; if (hex.visible && Math.random() < 0.1) this.fx.spark(o.x, 0.3, o.z, 1, '#b45cff', { v: 0.5, up: 1.8, g: 0, s: 0.13, life: 0.9, spread: 1.1 }); }
      const f = g.getObjectByName('float'), lid = g.getObjectByName('lid');
      if (f) { f.rotation.y = this.t * 1.4; if (o.used) { f.position.y += (1.35 - f.position.y) * Math.min(1, dt * 3); f.scale.setScalar(Math.max(0.35, 1 - o.used * 0.8)); } else { f.position.y = 1.72 + Math.sin(this.t * 2.2) * 0.1; if (Math.random() < 0.18) this.fx.spark(o.x, 1.5, o.z, 1, SHRINES[o.v].c, { v: 0.7, up: 1.8, g: -0.4, s: 0.14, life: 1, spread: 0.3 }); } }
      if (lid) { const q = Math.min(1, o.used / 0.35), e = 1 - (1 - q) * (1 - q); lid.rotation.x = -1.9 * e - (q > 0 && q < 1 ? 0.2 * Math.sin(q * 9) : 0); g.getObjectByName('coins')!.visible = o.used > 0 && o.used < 6; if (!o.used && Math.random() < 0.06) this.fx.spark(o.x, 0.9, o.z, 1, '#ffe9a0', { v: 0.4, up: 1.6, g: 0, s: 0.12, life: 0.9, spread: 0.45 }); }
    }
    w.orbs.forEach((o, i) => { const g = this.orbs3[i]; if (!g) return; g.position.set(o.x, 0, o.z); const s = g.getObjectByName('spin')!; s.rotation.y = this.t * 5; s.rotation.x = this.t * 2.3; if (Math.random() < 0.5) this.fx.spark(o.x, 0.85, o.z, 1, TONE[w.foe][2], { v: 0.5, up: 0.6, g: 0, s: 0.16, life: 0.4, spread: 0.25 }); });
    // 봉인된 목표를 감싼 막 · 열쇠지기의 머리 위 표시
    { const sealed = !!w.run && !w.seal.open && !w.done, gm = sealed ? w.mobs.find((m) => m.id === w.floor.mobs.length - 1 && !m.summoned && !m.dead) : undefined;
      if (gm) { this.ward ??= (() => { const m = wardBall(); this.scene.add(m); return m; })(); const k = gm.r * 2.1 + 0.5 + Math.sin(this.t * 3) * 0.05; this.ward.visible = true; this.ward.position.set(gm.x, gm.r * 1.3, gm.z); this.ward.scale.set(k, k * 1.15, k); this.ward.rotation.y = this.t * 0.6; } else if (this.ward) this.ward.visible = false;
      if (sealed && w.seal.kind === 'keys') for (const m of w.mobs) if (m.key && !m.dead && Math.random() < 0.35) this.fx.spark(m.x, m.r * 2.4 + 0.9, m.z, 1, SEAL_C, { v: 0.3, up: 0.9, g: 0, s: 0.2, life: 0.5, spread: 0.2 }); }
    const all = this.mates.length ? [...w.pets, ...this.mates.flatMap((m) => m.w.pets)] : w.pets;
    for (const [p, g] of this.pets) if (!all.includes(p)) { this.scene.remove(g); drop(g); this.pets.delete(p); this.fx.boom(p.elem, p.x, p.z, 1.2); }
    for (const p of all) {
      let g = this.pets.get(p); if (!g) { g = pet(p.elem); this.pets.set(p, g); this.scene.add(g); }
      const born = Math.min(1, (p.max - p.t) / 0.3), hit = Math.sin(Math.min(1, p.hit / 0.3) * Math.PI), fly = p.elem === 'water' ? 0.35 + Math.sin(this.t * 3) * 0.12 : p.elem === 'dark' ? 0.12 + Math.sin(this.t * 4) * 0.07 : p.elem === 'earth' ? Math.abs(Math.sin(p.walk * 2)) * 0.1 : 0;
      g.position.set(p.x + Math.sin(p.dir) * hit * (p.elem === 'lightning' ? 0 : 0.4), fly, p.z + Math.cos(p.dir) * hit * (p.elem === 'lightning' ? 0 : 0.4)); g.rotation.set(p.elem === 'lightning' ? 0 : hit * 0.45, p.elem === 'lightning' ? this.t * 0.6 : p.dir, p.elem === 'earth' ? Math.sin(p.walk * 2) * 0.07 : 0, 'YXZ'); g.scale.setScalar(born * (p.t < 0.3 ? p.t / 0.3 : 1) * (p.elem === 'lightning' ? 1 + hit * 0.08 : 1));
      if (Math.random() < 0.3 * this.fx.rate) this.fx.spark(p.x, 0.5 + fly, p.z, 1, TONE[p.elem][1], { v: 0.6, up: 1.8, g: 0, s: 0.14, life: 0.5, spread: 0.4 });
    }
  }
  private drawPals(w: World, dt: number): void {
    const all: [Pal, World][] = []; if (w.pal && !this.close) all.push([w.pal, w]); for (const q of this.mates) if (q.w.pal && !q.away) all.push([q.w.pal, q.w]);
    for (const [p, q] of this.pals3) if (!all.some(([x]) => x === p)) { this.scene.remove(q.m.root); drop(q.m.root); this.pals3.delete(p); }
    for (const [p, o] of all) {
      let q = this.pals3.get(p); if (!q) { const m = loadPal(p.i, p.rare, () => undefined); if (!m) continue; q = { m, t: 0 }; this.pals3.set(p, q); this.scene.add(m.root); }
      q.t += dt; const r = q.m.root, t = this.t + p.i, k = r.userData.k ??= r.scale.x, a = q.m.parts, hit = Math.sin(Math.min(1, p.hit / 0.35) * Math.PI), step = Math.sin(p.walk * 5), hop = Math.abs(step) * 0.14, breathe = Math.sin(t * 2.6), fly = p.i === 2 ? 0.45 + breathe * 0.09 : p.i >= 3 ? 0.2 + breathe * 0.07 : hop, sq = p.i === 1 ? 1 + Math.sin(t * 3 + p.walk * 5) * 0.07 : 1, s = k * Math.min(1, q.t / 0.25);
      r.position.set(p.x + Math.sin(p.dir) * hit * 0.45, fly, p.z + Math.cos(p.dir) * hit * 0.45); r.rotation.set(hit * 0.35 + (o.hero.dead ? 0.25 : 0), p.dir, p.i < 2 ? step * 0.05 : 0, 'YXZ'); r.scale.set(s / Math.sqrt(sq), s * sq, s / Math.sqrt(sq));
      if (a.head) a.head.rotation.x = breathe * 0.05 - hit * 0.3 + (o.hero.dead ? 0.4 : 0); if (a.legL) { a.legL.rotation.x = -step * 0.5; a.legR.rotation.x = step * 0.5; } if (a.armL) { a.armL.rotation.x = step * 0.45 - hit * 1.1; a.armR.rotation.x = -step * 0.45 - hit * 1.1; }
      if (a.wingL) { const f = Math.sin(t * 9) * 0.4; a.wingL.rotation.z = -f; a.wingR.rotation.z = f; } if (a.tail) a.tail.rotation.y = Math.sin(t * 4) * 0.45; if (a.halo) a.halo.rotation.z = t * 0.8; if (a.gems) a.gems.rotation.y = t * 1.2;
      if (p.rare && Math.random() < 0.12 * this.fx.rate) this.fx.spark(p.x, 0.5, p.z, 1, '#fff2b0', { v: 0.5, up: 1.5, g: 0, s: 0.13, life: 0.8, spread: 0.5 });
    }
  }
  private drawMobs(w: World, dt: number): void {
    for (const h of Object.values(this.herds)) h!.begin();
    let n = 0, an = 0; const blob = (x: number, z: number, r: number) => { if (n < 330) this.blobs.setMatrixAt(n++, M.compose(P.set(x, 0.025, z), Q.identity(), S.set(r, 1, r * 0.85))); };
    if (this.level >= 1) blob(w.hero.x, w.hero.z, 0.5); for (const p of this.pals3.keys()) blob(p.x, p.z, 0.42);
    for (const m of w.mobs) {
      if (m.dead || Math.abs(m.x - this.cx) > this.cam.right + 3 || Math.abs(m.z - this.cz) > 18) continue;
      if (m.role === 'boss') { this.drawBoss(m, w); if (this.level >= 1) blob(m.x, m.z, 2); continue; }
      const herd = this.herds[mobName(m.kin, m.role, m.v)] ?? this.putHerd(w, m.kin, m.role, m.v); // 싸우는 중에 불려 나온 종류는 그때 만든다
      // 때리기: 몸을 뒤로 젖혔다가(wind) 앞으로 내지른다(jab)
      const wind = m.st === 'wind' ? 1 - Math.min(1, m.t / 0.4) * 0.8 : 0, q0 = m.st === 'rest' ? (0.55 - m.t) / 0.4 : 1, jab = q0 >= 0 && q0 < 1 ? Math.sin(Math.pow(q0, 0.45) * Math.PI) : 0, sc = m.scale * (m.st === 'fuse' ? 1 + (1 - m.t) * 0.4 : 1), hop = m.role === 'rush' || m.role === 'bomb' ? Math.abs(Math.sin(m.walk * 2.4)) * 0.12 : Math.sin(this.t * 3 + m.id) * 0.03 + 0.03, hk = m.st === 'fuse' ? 0 : Math.min(1, m.flash * 11), sq = (1 + Math.sin(m.walk * 4.8 + m.id) * 0.05) * (1 - hk * 0.34), ax = hk ? m.x - w.hero.x : 0, az = hk ? m.z - w.hero.z : 0, al = hk ? (0.2 * hk) / (Math.hypot(ax, az) || 1) : 0;
      const lunge = m.role === 'shoot' ? jab * -0.2 : jab * 0.5 - wind * 0.2;
      M.compose(P.set(m.x + Math.sin(m.dir) * lunge + ax * al, hop, m.z + Math.cos(m.dir) * lunge + az * al), Q.setFromEuler(E.set(m.st === 'stun' ? 0.2 - hk * 0.2 : jab * (m.role === 'shoot' ? -0.25 : 0.42) - wind * 0.34 - hk * 0.3, m.dir, m.st === 'stun' ? Math.sin(this.t * 12) * 0.12 : 0, 'YXZ')), S.set(sc / Math.sqrt(sq), sc * sq * (1 - wind * 0.1), sc / Math.sqrt(sq)));
      const tint = m.trait ? C.set(TRAIT_C[m.trait]).lerp(C2.set('#fff'), 0.42).multiplyScalar(1.3) : m.led && m.led > w.time ? C.setRGB(1.35, 1.0, 0.72) : m.v && (herd.wait || !ownLook(mobName(m.kin, m.role, m.v))) ? C.set(HUES[m.kin][m.v - 1]).lerp(C2.set('#fff'), 0.3).multiplyScalar(1.35) : C.setRGB(1, 1, 1); if (m.stat > 0) tint.lerp(C2.set(TONE[w.elem][1]), 0.35 + Math.sin(this.t * 14 + m.id) * 0.12);
      herd.add(M, tint, m.walk * 4.4, m.st === 'move' ? 0.75 : 0, Math.min(1, m.flash * 11), this.t * 3.4 + m.id); blob(m.x, m.z, m.r * 1.12);
      if (m.stat > 0 && Math.random() < 0.05 * this.fx.rate) this.fx.spark(m.x, 0.6, m.z, 1, TONE[w.elem][1], { v: 0.6, up: 2, g: 0, s: 0.12 });
      if (m.trait && an < 40) { this.auras.setMatrixAt(an, M.compose(P.set(m.x, 0.04, m.z), Q.setFromAxisAngle(UP, this.t * 1.4), S.setScalar(m.r * 2 + Math.sin(this.t * 4 + m.id) * 0.06))); this.auras.setColorAt(an++, C.set(TRAIT_C[m.trait])); }
      if (m.art && w.stop <= 0) { const tn = TONE[REGIONS[m.kin].elem], a = Math.random() * 6.283, q = 0.5 + m.r * 1.6; for (let i = 0; i < (m.trait ? 2 : 1); i++) this.fx.spark(m.x + Math.sin(a + i * 3) * q, 0.2, m.z + Math.cos(a + i * 3) * q, 1, tn[1 + i], { v: 0.3, up: 4.5, g: -2, s: m.trait ? 0.34 : 0.24, life: 0.4 }); }
      if (m.trait && Math.random() < 0.12) this.fx.spark(m.x, 0.3, m.z, 1, TRAIT_C[m.trait], { v: 0.7, up: 2, g: 0, s: 0.12, spread: 0.4 });
    }
    // 쓰러짐: 맞은 쪽으로 밀리며 뒤로 넘어지고, 작아지며 사라진다
    this.corpses = this.corpses.filter((c) => {
      const p = (c.t += dt) / 0.6, herd = this.herds[mobName(c.m.kin, c.m.role as 'rush', c.m.v)]; if (p >= 1 || !herd) return false;
      c.x += (c.m.kx * 0.7 + c.vx) * dt; c.z += (c.m.kz * 0.7 + c.vz) * dt; const f = Math.exp(-dt * 6); c.m.kx *= f; c.m.kz *= f; c.vx *= f; c.vz *= f;
      const tip = 1 - Math.pow(1 - Math.min(1, p / 0.55), 2), out = Math.max(0, (p - 0.62) / 0.38), s = c.m.scale * (1 - out);
      M.compose(P.set(c.x, Math.sin(Math.min(1, p / 0.5) * Math.PI) * c.up + tip * 0.12, c.z), Q.setFromEuler(E.set(-tip * 1.45, c.m.dir + c.spin * tip, 0, 'YXZ')), S.set(s, s, s)); herd.add(M, C.setRGB(0.8, 0.76, 0.8), 0, 0, Math.max(0, 0.8 - p * 5)); blob(c.x, c.z, c.m.r * (1 - out)); return true;
    });
    for (const h of Object.values(this.herds)) h!.end(); this.blobs.count = n; this.blobs.instanceMatrix.needsUpdate = true; this.auras.count = an; this.auras.instanceMatrix.needsUpdate = true; if (this.auras.instanceColor) this.auras.instanceColor.needsUpdate = true;
  }
  private drawBoss(m: Mob, w: World): void {
    const b = this.bossM; if (!b) return; const p = b.parts, t = this.t, wind = m.st === 'wind' ? 1 - Math.max(0, m.t) : 0, weak = w.weak > 0 ? 1 : 0, R = w.run!.region, /** 떠 있는 보스 */ fl = R >= 3 && !b.rig;
    // 공격마다 다른 몸짓: 준비 e (0 → 1), 터진 직후 hit (1 → 0)
    const mv = m.mv === 'cross' ? 'ring' : m.mv === 'march' ? 'slam' : m.mv === 'spiral' ? 'rain' : m.mv, q = m.st === 'wind' && mv ? 1 - Math.max(0, m.t) / (m.mvLen || 1) : 0, e = q * q * (3 - 2 * q), hit = m.st === 'rest' && mv ? Math.max(0, 1 - (2 - m.t) / 0.55) : 0, jump = mv === 'slam' ? 1.9 : mv === 'ring' ? 1.1 : 0;
    const pitch = mv === 'slam' ? hit * 0.32 - e * 0.22 : mv === 'cone' ? hit * 0.4 - e * 0.34 : mv === 'beam' ? hit * 0.2 - e * 0.16 : mv === 'rain' || mv === 'call' ? -e * 0.2 : 0, fwd = mv === 'cone' ? hit * 1 - e * 0.5 : mv === 'beam' ? -hit * 0.5 : 0, yaw = mv === 'ring' ? e * 6.283 : mv === 'cone' ? Math.sin(hit * 6.28) * 0.35 : 0;
    const headX = mv === 'beam' ? hit * 0.45 - e * 0.35 : mv === 'rain' || mv === 'call' ? -e * 0.55 : 0, armX = mv === 'slam' ? hit * 0.8 - e * 1.2 : mv === 'rain' || mv === 'call' ? -e * 1.1 : mv === 'cone' ? hit * 0.6 : 0, press = 1 - (jump ? hit * 0.2 : 0) - (jump && q < 0.25 ? Math.sin(q * 12.56) * 0.12 : 0);
    if (wind && w.stop <= 0) { const tn = TONE[w.foe]; for (let i = 0; i < 2; i++) { const a = Math.random() * 6.283, d = 2.6 * (1.15 - wind); this.fx.spark(m.x + Math.sin(a) * d, 0.3 + Math.random() * 2, m.z + Math.cos(a) * d, 1, tn[i], { v: 0.3, up: 3.5, g: -3, s: 0.4, life: 0.4 }); } }
    b.root.visible = true; b.root.position.set(m.x + Math.sin(m.dir) * fwd, (fl ? 0.25 + Math.sin(t * 2) * 0.12 : 0) - weak * 0.12 + jump * Math.max(0, (e - 0.2) / 0.8), m.z + Math.cos(m.dir) * fwd); b.root.rotation.set(weak * 0.12 + pitch, m.dir + yaw, weak ? Math.sin(t * 9) * 0.03 : 0, 'YXZ'); b.root.scale.set(1 / Math.sqrt(press), press, 1 / Math.sqrt(press));
    b.mat.flash.value = Math.max(w.phase ? 0.06 + Math.sin(t * 8) * 0.05 : 0, Math.min(0.22, m.flash * 2.6)); const step = Math.sin(m.walk * 2.2), breathe = Math.sin(t * 2.4);
    if (p.head) p.head.rotation.set(weak * 0.35 - wind * 0.3 + breathe * 0.03 + headX - (b.rig ? [0.24, 0, 0.16, 0.2, 0.1][R] : 0), 0, 0); if (p.halo) { p.halo.rotation.z = t * (w.phase ? 1.6 : 0.6) + e * 5; p.halo.scale.setScalar(1 + e * 0.25); }
    if (p.armL) { p.armL.rotation.x = armX - wind * 0.5 + step * 0.2; p.armR.rotation.x = armX - wind * 0.5 - step * 0.2; } if (fl) { p.armL.position.y = 1.3 + breathe * 0.12 + wind * 1.6 - hit * 0.7; p.armR.position.y = 1.3 - breathe * 0.12 + wind * 1.6 - hit * 0.7; }
    if (b.rig) { // 3D 모델: 네 발은 엇갈려 걷고, 탑의 주인과 별을 삼킨 자는 두 팔을 머리 위로 든다
      if (p.legL) { p.legL.rotation.x = -step * 0.35; p.legR.rotation.x = step * 0.35; } if (R >= 3) for (const [a, k] of [[p.armL, -1], [p.armR, 1]] as const) { a.rotation.x = armX * 2 - wind * 0.4 + step * 0.3 * k; a.rotation.z = k * (e * 0.35 + breathe * 0.03); }
      if (R === 1) for (const [a, k] of [[p.armL, -1], [p.armR, 1]] as const) { a.position.y = -0.11 + breathe * 0.012 * k; a.rotation.x *= 0.6; } if (p.gems) { p.gems.rotation.y = t * (w.phase ? 1.8 : 0.8) + e * 4; p.gems.position.y = 2.5 + breathe * 0.12; }
    }
    if (p.wingL) { const f = Math.sin(t * (wind ? 14 : 4)) * 0.3; p.wingL.rotation.z = -f - wind * 0.3; p.wingR.rotation.z = f + wind * 0.3; } if (p.tail) p.tail.rotation.y = Math.sin(t * 2) * 0.35;
    if (R === 1) { const s = 1 + Math.sin(t * 3 + m.walk * 3) * 0.05 - wind * 0.22; b.root.scale.x /= Math.sqrt(s); b.root.scale.y *= s; b.root.scale.z /= Math.sqrt(s); }
  }
  /** 보스가 쓰러진다: 떨다가 넘어지고, 빛과 함께 사라진다 */
  private dropBoss(w: World, dt: number): void {
    const b = this.bossM; if (!b || this.bossDie < 0 || !b.root.visible) return; const t = (this.bossDie += dt), R = w.run!.region, tip = Math.pow(Math.min(1, Math.max(0, (t - 0.45) / 0.55)), 2), out = Math.max(0, (t - 1.25) / 0.35), r = b.root;
    r.rotation.z = tip * (R === 2 ? 1.2 : R === 1 ? 0 : 0.5) + (t < 0.5 ? Math.sin(t * 60) * 0.05 : 0); r.rotation.x = R === 0 || R >= 3 ? tip * 0.5 : 0; r.position.y = R >= 3 && !b.rig ? 0.25 * (1 - tip) - tip * 0.4 : -tip * 0.15;
    const s = Math.max(0.001, 1 - out); r.scale.set(s * (R === 1 ? 1 + tip * 0.6 : 1), s * (R === 1 ? 1 - tip * 0.72 : 1), s * (R === 1 ? 1 + tip * 0.6 : 1)); b.mat.flash.value = t < 0.5 ? 0.25 : out * 0.7; if (b.parts.head) b.parts.head.rotation.x = 0.3 + tip * 0.5;
    if (Math.random() < dt * 16) { const a = Math.random() * 6.28; this.fx.boom(w.foe, r.position.x + Math.sin(a) * 1.6, r.position.z + Math.cos(a) * 1.6, 1.1); }
    if (out >= 1) { r.visible = false; this.fx.boom(w.foe, r.position.x, r.position.z, 4.5); this.fx.column(r.position.x, r.position.z, 2.4, 10, TONE[w.foe][1], 0.9); }
  }
  private drawTells(w: World): void {
    for (const [t, m] of this.tells) if (!w.tells.includes(t)) { this.scene.remove(m.a, m.b); m.a.geometry.dispose(); m.b.geometry.dispose(); tellMats.push(m.a.material as T.MeshBasicMaterial, m.b.material as T.MeshBasicMaterial); this.tells.delete(t); }
    for (const t of w.tells) {
      // 떨어지는 공격: 하늘에서 꼬리를 끌며 온다
      if ((t.sky || (w.boss?.mv === 'rain' && t.from === w.boss.id)) && t.dmg && t.r < 2.5 && t.t < 0.5 && w.stop <= 0) { const q = t.t / 0.5, x = t.x + q * 3, tn = TONE[t.e ?? w.foe]; this.fx.spark(x, 0.6 + q * 10, t.z, 2, tn[2], { v: 0.5, up: 2, g: 0, s: 0.62, life: 0.22 }); this.fx.spark(x, 0.8 + q * 10, t.z, 2, tn[0], { v: 0.9, up: 4, g: 0, s: 0.5, life: 0.4, spread: 0.2 }); }
      let m = this.tells.get(t);
      if (!m) {
        const g = () => { const q = t.shape === 'circle' ? new T.CircleGeometry(t.r, 64) : t.shape === 'ring' ? new T.RingGeometry(t.w, t.r, 72) : t.shape === 'cone' ? new T.CircleGeometry(t.r, 24, -Math.PI / 2 - t.w, t.w * 2) : new T.PlaneGeometry(t.w * 2, t.r).translate(0, -t.r / 2, 0); return q.rotateX(-Math.PI / 2); };
        const mk = (o: number, y: number, c: string) => { const q = tellMats.pop() ?? tellMat(); q.color.set(c); q.opacity = o; const x = new T.Mesh(g(), q); x.position.set(t.x, y, t.z); x.rotation.y = t.dir; this.scene.add(x); return x; };
        m = { a: mk(0.34, 0.05, '#ff2a2a'), b: mk(0.5, 0.06, '#ff5a3a') }; this.tells.set(t, m);
      }
      const p = 1 - Math.max(0, t.t) / t.max; (m.a.material as T.MeshBasicMaterial).opacity = 0.28 + Math.sin(this.t * 16) * 0.08;
      if (t.shape === 'ring') (m.b.material as T.MeshBasicMaterial).opacity = p * 0.6; else if (t.shape === 'beam') m.b.scale.set(Math.max(0.01, p), 1, 1); else m.b.scale.setScalar(Math.max(0.01, p));
    }
  }
  private drawLoot(w: World): void {
    for (const [l, g] of this.loots) if (l.gone || !w.loot.includes(l)) { this.scene.remove(g); this.loots.delete(l); }
    for (const l of w.loot) {
      let g = this.loots.get(l); if (!g) { g = lootMesh(l); this.loots.set(l, g); this.scene.add(g); }
      const pop = Math.min(1, l.t / 0.35); g.position.set(l.x, Math.sin(pop * Math.PI) * 1.1, l.z); const m = g.children[0]; m.position.y = 0.42 + Math.sin(this.t * 3 + l.mob) * 0.06; if (g.children[1]) (((g.children[1] as T.Mesh).material as T.MeshBasicMaterial).opacity = 0.32 + Math.sin(this.t * 4) * 0.08); g.scale.setScalar(l.want ? 1 : 0.8);
    }
  }
  /** 내 것과 동료의 것을 함께 (색은 쏜 사람의 원소) */
  private drawShots(me: World): void {
    const ws = [me, ...this.mates.map((m) => m.w)]; let bn = 0, ln = 0; for (const w of ws) for (const s of w.shots) if (s.wave) { // 굴러가는 불덩이 · 어둠의 창
      const dir = Math.atan2(s.vx, s.vz), fire = w.elem === 'fire', tone = TONE[w.elem];
      if (fire && bn < 4) this.balls.setMatrixAt(bn++, M.compose(P.set(s.x, s.r * 0.72, s.z), Q.setFromEuler(E.set(this.t * 9, dir, 0, 'YXZ')), S.setScalar(s.r * 0.86))); else if (!fire && ln < 4) this.lances.setMatrixAt(ln++, M.compose(P.set(s.x, 0.95, s.z), Q.setFromEuler(E.set(0, dir, this.t * 6, 'YXZ')), S.setScalar(0.62 + s.r * 0.4)));
      this.fx.tail(s.x, 0.5, s.z, dir, 2.6 + s.r * 1.4, s.r * 1.6, tone[0]); this.fx.tail(s.x, 0.55, s.z, dir, 1.6 + s.r, s.r * 0.8, tone[1]);
      this.fx.spark(s.x - s.vx * 0.06, 0.8, s.z - s.vz * 0.06, 3, tone[1], { v: 1.6, up: 2.6, g: 2, s: 0.34, life: 0.45, spread: s.r * 0.5 }); this.fx.spark(s.x - s.vx * 0.1, 0.6, s.z - s.vz * 0.1, 1, tone[0], { v: 1, up: 2, g: 0, s: 0.4, life: 0.6, spread: s.r * 0.5 });
    }
    this.balls.count = bn; this.balls.instanceMatrix.needsUpdate = true; this.lances.count = ln; this.lances.instanceMatrix.needsUpdate = true;
    let n = 0; for (const w of ws) for (const s of w.shots) { if (n >= 150) break; if (s.wave) continue; const big = s.mine && !s.basic && !s.arrow, r = s.mine ? s.r * (big ? 1.9 : 1.1) : 0.24 + Math.sin(this.t * 22 + n) * 0.03, orb = s.mine && !!s.basic && !s.arrow; this.shotM.setMatrixAt(n, M.compose(P.set(s.x, s.mine ? 0.85 : 0.7, s.z), Q.setFromEuler(E.set(0, Math.atan2(s.vx, s.vz), s.arrow ? 0 : this.t * 12)), s.arrow ? S.set(0.07 + r * 0.12, 0.07 + r * 0.12, 0.62 + r * 0.7) : orb ? S.setScalar(r * (0.75 + Math.sin(this.t * 30 + n) * 0.08)) : S.set(r, r * (s.mine ? 0.35 : 1), r * 1.5))); this.shotM.setColorAt(n++, C.set(s.mine ? TONE[w.elem][2] : s.e ? TONE[s.e][1] : '#ff5a4a')); { const yaw = Math.atan2(s.vx, s.vz); if (s.mine) { this.fx.tail(s.x, 0.8, s.z, yaw, s.arrow ? 2.6 : big ? 3 : 1.7, s.arrow ? 0.34 : big ? r * 0.62 : r * 1.7, TONE[w.elem][big ? 0 : 1]); if (big || s.arrow) this.fx.tail(s.x, 0.82, s.z, yaw, s.arrow ? 1.3 : 1.6, s.arrow ? 0.2 : r * 0.32, TONE[w.elem][2]); } else this.fx.tail(s.x, 0.66, s.z, yaw, 1.3, 0.42, TONE[s.e ?? w.foe][0]); } if (big) { this.fx.spark(s.x, 0.85, s.z, 2, TONE[w.elem][1], { v: 0.7, up: 1, g: 1, s: 0.34, life: 0.4, spread: 0.15 }); this.fx.spark(s.x, 0.85, s.z, 1, TONE[w.elem][0], { v: 0.3, up: 0.6, g: 0, s: 0.44, life: 0.5 }); } else if (!s.mine) { if (Math.random() < 0.8 * this.fx.rate) { const tn = TONE[s.e ?? w.foe]; this.fx.spark(s.x - s.vx * 0.03, 0.7, s.z - s.vz * 0.03, 1, tn[Math.random() < 0.6 ? 0 : 1], { v: 0.5, up: 0.7, g: -0.5, s: 0.26, life: 0.4, spread: 0.08 }); } } else if (Math.random() < (orb ? 0.75 : 0.3) * this.fx.rate) this.fx.spark(s.x, s.mine ? 0.85 : 0.7, s.z, 1, orb && Math.random() < 0.5 ? TONE[w.elem][0] : s.mine ? TONE[w.elem][1] : '#ff9a5a', { v: 0.5, up: 0.6, g: 1, s: 0.12, life: 0.3 }); }
    this.shotM.count = n; this.shotM.instanceMatrix.needsUpdate = true; if (this.shotM.instanceColor) this.shotM.instanceColor.needsUpdate = true; this.fx.tailsEnd();
    n = 0; let rk = 0, sn = 0; this.hole.visible = this.funnel.visible = false;
    for (const w of ws) for (const z of w.zones) { if (n >= 38) break; const tone = TONE[w.elem];
      if (z.kind === 'spike') { const u = z.up ?? 0; if (u > 0 && sn < 12) { const k = u < 0.1 ? u / 0.1 : z.t < 0.25 ? Math.max(0, z.t / 0.25) : 1; if (u < 0.03) this.fx.spark(z.x, 0.2, z.z, 10, tone[1], { v: 3.5, up: 5, s: 0.22, life: 0.5 }); this.spikes.setMatrixAt(sn++, M.compose(P.set(z.x, (k - 1) * 1.6, z.z), Q.setFromEuler(E.set(0, z.x * 7, 0)), S.setScalar(z.r * 0.95))); } continue; }
      if (z.vx !== undefined) { this.funnel.visible = true; this.funnel.position.set(z.x, 0, z.z); this.funnel.scale.setScalar(z.r / 1.35); this.funnel.children.forEach((c, i) => { c.rotation.z = -this.t * (13 - i * 1.4); c.position.x = Math.sin(this.t * 5 + i) * 0.1 * i * 0.6; }); } const p = 1 + Math.sin(this.t * 14) * 0.04; this.zoneM.setMatrixAt(n, M.compose(P.set(z.x, 0.07, z.z), Q.identity(), S.set(z.r * p, 1, z.r * p))); this.zoneM.setColorAt(n++, C.set(tone[0])); this.zoneM.setMatrixAt(n, M.compose(P.set(z.x, 0.08, z.z), Q.identity(), S.set(z.r * 0.6 * p, 1, z.r * 0.6 * p))); this.zoneM.setColorAt(n++, C.set(tone[1]));
      if (z.kind === 'meteor') { // 비스듬히 떨어진다
        const q = Math.min(1, Math.max(0, z.next / 0.6)), s = z.small ? (w.elem === 'fire' ? 1.15 : 0.8) : 1.7, y = 0.5 + q * 11, x = z.x + q * 4; if (z.next < 0.7 && w.elem === 'fire' && bn < 10) this.balls.setMatrixAt(bn++, M.compose(P.set(x, y, z.z), Q.setFromEuler(E.set(this.t * 5, this.t * 3, 0)), S.setScalar(s * 0.55))); else if (z.next < 0.7 && rk < 6) { this.rocks.setMatrixAt(rk++, M.compose(P.set(x, y, z.z), Q.setFromEuler(E.set(this.t * 5, this.t * 3, 0)), S.setScalar(s))); this.fx.spark(x, y, z.z, 3, tone[1], { v: 1.4, up: 3, g: -2, s: 0.4, life: 0.35, spread: s * 0.3 }); this.fx.spark(x, y, z.z, 1, tone[0], { v: 1, up: 4, g: -2, s: 0.5, life: 0.5, spread: s * 0.3 }); }
      } else if (z.kind === 'skill') { if (z.pull && !z.follow && w.elem === 'dark') { this.hole.visible = true; this.hole.position.set(z.x, 0.9, z.z); this.hole.scale.setScalar(1.25 + Math.sin(this.t * 20) * 0.06); }
        if (w.elem === 'lightning') { if (Math.random() < 0.4) { const q = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * z.r * 0.9, x = z.x + Math.sin(q) * rr, y = z.z + Math.cos(q) * rr; this.fx.column(x, y, 0.22, 7, Math.random() < 0.6 ? tone[1] : tone[0], 0.2); this.fx.spark(x, 0.2, y, 4, tone[2], { v: 3, up: 3, s: 0.16, life: 0.25 }); this.fx.ringAt(x, y, 0.7, tone[1], 0.2); } } else if (z.pull) { const a = this.t * 9; for (let i = 0; i < 3; i++) { const q = a + i * 2.09, rr = z.r * (0.5 + 0.45 * Math.random()); this.fx.spark(z.x + Math.sin(q) * rr, 0.3 + Math.random() * 1.6, z.z + Math.cos(q) * rr, 1, tone[1 + (i & 1)], { v: 1, up: 2, s: 0.2, life: 0.35 }); } } else for (let i = 0; i < 3; i++) this.fx.spark(z.x, 0.2, z.z, 1, tone[i], { v: 0.8, up: 6, g: 5, s: 0.28, life: 0.5, spread: z.r * 0.7 }); } else if (Math.random() < 0.25) this.fx.spark(z.x, 0.1, z.z, 1, tone[1], { v: 0.4, up: 3, g: 2, s: 0.18, spread: z.r * 0.6 }); }
    this.balls.count = bn; this.balls.instanceMatrix.needsUpdate = true; this.spikes.count = sn; this.spikes.instanceMatrix.needsUpdate = true;
    this.rocks.count = rk; this.rocks.instanceMatrix.needsUpdate = true;
    this.zoneM.count = n; this.zoneM.instanceMatrix.needsUpdate = true; if (this.zoneM.instanceColor) this.zoneM.instanceColor.needsUpdate = true;
  }

  // ── 2D 겹침 ──
  private drawMap(w: World): void { const f = w.floor, c = document.createElement('canvas'); c.width = f.w; c.height = f.h; this.map = c; this.seen = new Uint8Array(f.rooms.length); }
  private reveal(w: World): void {
    const f = w.floor, h = w.hero, g = this.map!.getContext('2d')!;
    f.rooms.forEach((r, i) => { if (!this.seen[i] && h.x > r.x - 3 && h.x < r.x + r.w + 3 && h.z > r.z - 3 && h.z < r.z + r.h + 3) { this.seen[i] = 1; const x0 = Math.max(0, r.cx - 14), z0 = Math.max(0, r.cz - 14); g.fillStyle = 'rgba(255,238,205,.62)'; for (let z = z0; z < Math.min(f.h, r.cz + 14); z++) for (let x = x0; x < Math.min(f.w, r.cx + 14); x++) { const v = f.cells[z * f.w + x]; if (v) { g.clearRect(x, z, 1, 1); g.fillStyle = v === 3 ? this.stage!.poolC + '88' : v === 2 ? 'rgba(160,140,120,.5)' : 'rgba(255,238,205,.62)'; g.fillRect(x, z, 1, 1); } } } });
  }
  private drawHud(w: World, dt: number, near: NpcId | null): void {
    const g = this.hud, d = this.dpr; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, this.W, this.H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const m of w.mobs) if (m.trait && m.st !== 'idle' && !m.dead) { const p = this.project(m.x, 1.9 * m.scale, m.z), W = 46; if (p.x < -40 || p.x > this.W + 40) continue; g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(p.x - W / 2 - 1, p.y - 1, W + 2, 7); g.fillStyle = TRAIT_C[m.trait]; g.fillRect(p.x - W / 2, p.y, W * Math.max(0, m.hp / m.max), 5); g.font = "700 11px 'Pretendard',sans-serif"; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.75)'; const s = TRAITS[m.trait]; g.strokeText(s, p.x, p.y - 8); g.fillStyle = '#fff'; g.fillText(s, p.x, p.y - 8); }
    this.nums = this.nums.filter((n) => {
      n.t += dt; const L = n.crit ? 0.95 : 0.75; if (n.t > L) return false; const p = this.project(n.x + n.dx * Math.min(1, n.t * 3), n.y + 1.3 * Math.sin(Math.min(1, n.t / 0.45) * 1.57), n.z), top = n.crit ? 1.95 : 1.55, k = n.t < 0.05 ? 0.7 + (n.t / 0.05) * (top - 0.7) : n.t < 0.15 ? top - ((n.t - 0.05) / 0.1) * (top - 0.9) : n.t < 0.22 ? 0.9 + ((n.t - 0.15) / 0.07) * 0.1 : 1; g.globalAlpha = n.t > L - 0.25 ? 1 - (n.t - (L - 0.25)) / 0.25 : 1;
      if (n.crit && n.t < 0.24 && !calm) { const j = (1 - n.t / 0.24) * 3.5; p.x += Math.sin(n.t * 95) * j; p.y += Math.cos(n.t * 80) * j * 0.6; } // 치명타는 잠깐 떨린다
      const a = PLAIN.test(n.s) ? glyphs(n.c, n.size, d) : null;
      if (a) { const q = k / a.k, hh = a.h * q; let W = 0; for (const ch of n.s) W += a.adv[ch]; const x0 = p.x - (W * k) / 2;
        for (let row = 0; row < 2; row++) { let cx = x0; for (const ch of n.s) { g.drawImage(a.c, a.x[ch], row * a.h, a.w[ch], a.h, cx - a.pad * k, p.y - hh / 2, a.w[ch] * q, hh); cx += a.adv[ch] * k; } } return true; }
      g.font = `${Math.round(n.size * k)}px 'Jua','Jua Rest',sans-serif`; g.lineWidth = 4; g.strokeStyle = 'rgba(20,8,10,.9)'; g.strokeText(n.s, p.x, p.y); g.fillStyle = n.c; g.fillText(n.s, p.x, p.y); return true;
    }); g.globalAlpha = 1;
    for (const m of this.mates) { if (m.away) continue; // 이름표. 화면 밖이면 가장자리에 방향
      const h = m.w.hero, p = this.project(h.x, h.dead ? 1.3 : 2.75, h.z), c = this.project(h.x, 0.9, h.z), off = c.x < 6 || c.x > this.W - 6 || c.y < this.sat + 40 || c.y > this.H - 30, x = off ? Math.max(34, Math.min(this.W - 34, p.x)) : p.x, y = off ? Math.max(this.sat + 150, Math.min(this.H - 190, p.y)) : p.y; g.font = "700 12px 'Pretendard',sans-serif"; g.lineWidth = 3.5; g.strokeStyle = 'rgba(8,14,22,.85)';
      if (off) { const a = Math.atan2(p.y - y, p.x - x); g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(17, 0); g.lineTo(6, -8); g.lineTo(6, 8); g.closePath(); g.fillStyle = m.dead ? '#ff8a7a' : '#7fe0ff'; g.stroke(); g.fill(); g.restore(); }
      const ty = off ? y + 16 : y; g.strokeText(m.name, x, ty); g.fillStyle = m.dead ? '#ffb0a4' : '#c8f2ff'; g.fillText(m.name, x, ty); if (!off && !m.dead) { g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(x - 19, ty + 8, 38, 5); g.fillStyle = '#6fe08a'; g.fillRect(x - 18, ty + 9, 36 * Math.max(0, Math.min(1, m.hp)), 3); }
      if (m.dead) this.helpRing(h.x, h.z, m.help); }
    if (w.hero.dead && this.mates.length && !w.done) this.helpRing(w.hero.x, w.hero.z, w.help);
    for (const l of w.loot) if (l.kind === 'item' && !l.want && Math.hypot(l.x - w.hero.x, l.z - w.hero.z) < 7) { const p = this.project(l.x, 0.95, l.z); g.font = "700 12px 'Pretendard',sans-serif"; const s = l.set ? '세트' : GRADES[l.g].n; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(s, p.x, p.y); g.fillStyle = lootC(l); g.fillText(s, p.x, p.y); }
    if (!w.run) { if (this.labels) for (const s of this.spots) { const p = this.project(s.x, s.id === 'gate' ? -0.6 : s.id === 'shop' ? 3 : 2.3, s.z); g.font = `${near === s.id ? 17 : 15}px 'Jua','Jua Rest',sans-serif`; g.lineWidth = 4; g.strokeStyle = 'rgba(14,10,20,.9)'; g.strokeText(s.name, p.x, p.y); g.fillStyle = near === s.id ? '#ffd45e' : '#fff3dc'; g.fillText(s.name, p.x, p.y); if (this.marks.has(s.id)) { const y = p.y - 30 + Math.sin(this.t * 5) * 4; g.font = "30px 'Jua',sans-serif"; g.lineWidth = 6; g.strokeText('!', p.x, y); g.fillStyle = '#ffd45e'; g.fillText('!', p.x, y); } }
      if (this.labels && this.say && (this.say.t -= dt) > 0) { const s = this.spots.find((x) => x.id === this.say!.id)!, p = this.project(s.x, s.id === 'shop' ? 4 : 3.4, s.z), T0 = this.say.text; g.globalAlpha = Math.min(1, this.say.t * 2); g.font = "600 13px 'Pretendard',sans-serif"; const W = g.measureText(T0).width + 22, x = Math.max(6, Math.min(this.W - W - 6, p.x - W / 2)), y = p.y - 26; g.fillStyle = '#fff6e2'; g.beginPath(); g.roundRect(x, y, W, 26, 10); g.fill(); g.beginPath(); g.moveTo(p.x - 6, y + 25); g.lineTo(p.x + 6, y + 25); g.lineTo(p.x, y + 33); g.fill(); g.fillStyle = '#3a2430'; g.fillText(T0, x + W / 2, y + 14); g.globalAlpha = 1; }
      return; }
    // 둘레에 싸우는 적이 없으면 목표 쪽으로 발밑 화살표
    this.calmT = w.done || w.mobs.some((m) => m.st !== 'idle' && Math.hypot(m.x - w.hero.x, m.z - w.hero.z) < 11) ? 0 : this.calmT + dt;
    const way = this.calmT > 0.8 ? w.guide() : null;
    if (way !== null) {
      const sn = Math.sin(way), cs = Math.cos(way), at = (f: number, s: number) => this.project(w.hero.x + sn * f + cs * s, 0.05, w.hero.z + cs * f - sn * s); g.lineCap = 'round';
      for (let i = 0; i < 2; i++) { const f = 1.5 + i * 0.5, a = at(f, 0.42), b = at(f + 0.42, 0), c = at(f, -0.42); g.globalAlpha = Math.min(1, (this.calmT - 0.8) * 3) * (0.45 + 0.5 * Math.max(0, Math.sin(this.t * 6 - i * 1.2))); for (const [lw, col] of [[8, 'rgba(20,10,8,.7)'], [4.5, '#ffd45e']] as [number, string][]) { g.lineWidth = lw; g.strokeStyle = col; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.stroke(); } }
      g.globalAlpha = 1;
    }
    if (!this.mapOn || !this.map) return; this.reveal(w);
    const size = 86, x0 = this.W - size - 10, y0 = 58 + this.sat, f = w.floor, z = 1.55; g.save(); g.beginPath(); g.roundRect(x0, y0, size, size, 10); g.fillStyle = 'rgba(12,8,14,.62)'; g.fill(); g.clip(); g.imageSmoothingEnabled = false;
    g.translate(x0 + size / 2 - w.hero.x * z, y0 + size / 2 - w.hero.z * z); g.drawImage(this.map, 0, 0, f.w * z, f.h * z);
    for (const m of w.mobs) if (!m.dead && this.seen[m.room]) { g.fillStyle = m.role === 'boss' ? '#ff3a3a' : m.role === 'goblin' ? '#7fff6a' : m.trait ? '#ff9a2a' : '#ff6a5a'; const s = m.role === 'boss' ? 7 : m.trait || m.role === 'goblin' ? 5 : 2.2; g.fillRect(m.x * z - s / 2, m.z * z - s / 2, s, s); }
    // 목표를 푸는 것은 가 보지 않은 방에 있어도 보인다
    for (const o of w.things) if (o.kind === 'seal' ? !o.used : o.kind === 'gate' && this.seen[o.room]) { const c = o.kind === 'seal' ? SEAL_C : GATE_C; g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1.5; g.beginPath(); g.arc(o.x * z, o.z * z, o.kind === 'seal' ? 3.4 : 3, 0, 7); if (o.kind === 'seal') g.fill(); else g.stroke(); }
    if (w.run && !w.seal.open && w.seal.kind === 'keys') for (const m of w.mobs) if (m.key && !m.dead) { g.fillStyle = SEAL_C; g.beginPath(); g.arc(m.x * z, m.z * z, 3.4, 0, 7); g.fill(); }
    for (const o of w.things) if (!o.used && this.seen[o.room] && (o.kind === 'chest' || o.kind === 'shrine')) { g.fillStyle = o.kind === 'chest' ? (o.curse && o.wave !== 9 ? '#b45cff' : '#ffd34a') : SHRINES[o.v].c; if (o.kind === 'chest') g.fillRect(o.x * z - 3, o.z * z - 2, 6, 4.5); else { g.beginPath(); g.moveTo(o.x * z, o.z * z - 4); g.lineTo(o.x * z + 3.2, o.z * z); g.lineTo(o.x * z, o.z * z + 4); g.lineTo(o.x * z - 3.2, o.z * z); g.fill(); } }
    for (const l of w.loot) if (l.kind === 'item') { g.fillStyle = lootC(l); g.fillRect(l.x * z - 1.5, l.z * z - 1.5, 3, 3); }
    for (const m of this.mates) if (!m.away) { g.fillStyle = m.dead ? '#ff8a7a' : '#5fd8ff'; g.beginPath(); g.arc(m.w.hero.x * z, m.w.hero.z * z, 3, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(w.hero.x * z, w.hero.z * z, 3, 0, 7); g.fill(); g.restore(); g.strokeStyle = 'rgba(255,214,140,.4)'; g.lineWidth = 1; g.beginPath(); g.roundRect(x0, y0, size, size, 10); g.stroke();
  }
  /** 쓰러진 사람 둘레의 일으키는 고리 */
  private helpRing(x: number, z: number, v: number): void { const g = this.hud, p = this.project(x, 0.3, z); g.lineCap = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(8,14,22,.6)'; g.beginPath(); g.arc(p.x, p.y, 30, 0, 6.284); g.stroke(); if (v > 0) { g.lineWidth = 5; g.strokeStyle = '#7fe0ff'; g.beginPath(); g.arc(p.x, p.y, 30, -1.571, -1.571 + 6.283 * v); g.stroke(); } }
  info() { const i = this.gl.info.render; return { calls: i.calls, triangles: i.triangles, knight: this.knight?.triangles, size: [this.canvas.width, this.canvas.height], level: this.level }; }
}
const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), E = new T.Euler(), C = new T.Color(), C2 = new T.Color();
/** 장판 무늬: 테두리가 밝고 안쪽은 옅은 원소 무늬 */
function zoneTex(): T.CanvasTexture {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!; g.translate(N / 2, N / 2); const d = g.createRadialGradient(0, 0, 0, 0, 0, N / 2); for (const [a, o] of [[0, 0.28], [0.6, 0.2], [0.86, 0.5], [0.93, 1], [0.96, 0.5], [1, 0]]) d.addColorStop(a, `rgba(255,255,255,${o})`); g.fillStyle = d; g.beginPath(); g.arc(0, 0, N / 2, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, N * 0.36, 0, 7); g.stroke(); for (let i = 0; i < 12; i++) { const a = i * 0.5236; g.beginPath(); g.moveTo(Math.cos(a) * N * 0.37, Math.sin(a) * N * 0.37); g.lineTo(Math.cos(a) * N * 0.43, Math.sin(a) * N * 0.43); g.stroke(); }
  return new T.CanvasTexture(c);
}
/** 봉인 · 차원문의 색 */
const SEAL_C = '#c78bff', GATE_C = '#5fe0ff';
const drop = (o: T.Object3D): void => o.traverse((x) => { x.userData.off = true; if (x instanceof T.Mesh && !x.geometry.userData.keep) x.geometry.dispose(); });
/** 그래픽 장치 없이 CPU 로 그리는 기기 */
const soft = (r: T.WebGLRenderer): boolean => { const g = r.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return /swiftshader|llvmpipe|software|basic render/i.test(String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER))); };
/** 공격 예고의 재질: 버리지 않고 돌려쓴다 (예고가 뜰 때마다 새로 준비하면 그때마다 멈칫한다) */ const tellMats: T.MeshBasicMaterial[] = [], tellMat = (): T.MeshBasicMaterial => new T.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.3, depthWrite: false, side: T.DoubleSide, forceSinglePass: true });
/** 받은 그림을 바로 그래픽 카드에 올린다: 처음 떨어지는 순간에 올리면 그때 멈칫한다 */ let upload: (t: T.Texture) => void = () => undefined;
/** 떨어진 것은 화면의 아이콘과 같은 그림으로 */ const lootMat = new Map<Loot['kind'], T.SpriteMaterial>(); const beams = new Map<string, T.MeshBasicMaterial>(), beamG = new T.CylinderGeometry(0.12, 0.2, 7, 14, 1, true).translate(0, 3.5, 0), halo = new T.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2);
function lootMesh(l: Loot): T.Group {
  const g = new T.Group(); let q = lootMat.get(l.kind); if (!q) { const t = new T.TextureLoader().load({ gold: coinUrl, orb: heartUrl, gem: gemUrl, item: chestUrl }[l.kind], (x) => upload(x)); t.colorSpace = T.SRGBColorSpace; lootMat.set(l.kind, (q = new T.SpriteMaterial({ map: t, alphaTest: 0.4, toneMapped: false }))); }
  const pic = new T.Sprite(q); pic.scale.setScalar({ gold: 0.5, orb: 0.62, gem: 0.72, item: 0.84 }[l.kind]); g.add(pic);
  if (l.kind === 'item' && l.g >= 1) { const c = lootC(l); let m = beams.get(c); if (!m) beams.set(c, (m = glow({ color: c, opacity: 0.35 }))); const b = new T.Mesh(l.g >= 2 ? beamG : halo, m); if (l.g < 2) b.position.y = 0.04; if (l.g === 4) b.scale.set(1.8, 1.4, 1.8); g.add(b); }
  return g;
}
