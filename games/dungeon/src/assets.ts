/**
 * 시아던전 그림 — 모든 그림은 이 파일에서 이름(텍스처 키)으로 부른다 (ASSETS.md 대응표).
 *
 *  - 주인공: public/art/hero/<직업>.png + .json (같은 크기 칸 격자, 오른쪽을 봄, 발 기준선 foot). 1배로 그린다.
 *    동작 이름이 없으면 ANIM_FALLBACK 순서로 대신하고, 파일이 아예 없으면 코드로 그린 사람 (makeFallbacks).
 *  - 요괴 · 보스 · 소품 · 아이템: 다른 게임 public/art 그림을 빌드할 때 가져온다 (import.meta.glob → 이 패키지의 해시 붙은 파일, 복사 안 함).
 *  - 지역 배경: 공용 shared/images/regions/<id>.webp (1920×960) 를 실행 중 주소로 (loadRegionBg — 지금 것만 남기고 지운다).
 *  그림을 못 불러오면 코드 대체 그림.
 */
import Phaser from 'phaser';
import type { ClassId, DropKind, EnemyKind, PropKind } from './rules.ts';

// ---------------- 주인공 ----------------

export const HERO_IDS = ['knight', 'mage', 'elf', 'cleric', 'thief'] as const;
export type HeroId = (typeof HERO_IDS)[number];
export const HERO_INFO: Record<HeroId, { name: string; color: number; special: string; specialName: string }> = {
  knight: { name: '기사', color: 0x4aa8ff, special: '🛡️', specialName: '막기' },
  mage: { name: '마법사', color: 0xb388ff, special: '🔮', specialName: '마법 구슬' },
  elf: { name: '엘프', color: 0x3fbf5f, special: '🏹', specialName: '화살' },
  cleric: { name: '성직자', color: 0xff9ad5, special: '☀️', specialName: '언데드 없애기' },
  thief: { name: '도적', color: 0xff4d6d, special: '🗡️', specialName: '단검 던지기' },
};

export interface HeroAnim { start: number; count: number }
export interface HeroSheet { fw: number; fh: number; foot: number; cx: number; cols: number; anims: Record<string, HeroAnim>; fallback?: boolean }
/** 불러온 시트 정보 (Boot 에서 채움) */
export const SHEETS: Partial<Record<string, HeroSheet>> = {};
export const heroKey = (cls: string) => `hero-${cls}`;
export const heroJsonKey = (cls: string) => `hero-json-${cls}`;
export const faceUrl = (cls: string) => new URL(`art/hero/face-${cls}.png`, document.baseURI).href;

/** 없는 동작은 이 순서로 대신한다 */
export const ANIM_FALLBACK: Record<string, string[]> = {
  idle: [],
  walk: ['idle'],
  dash: ['walk', 'idle'],
  atk1: ['atk2', 'atk3', 'idle'],
  atk2: ['atk1', 'atk3', 'idle'],
  atk3: ['atk2', 'atk1', 'idle'],
  jump: ['idle'],
  jumpAtk: ['atk1', 'jump'],
  downAtk: ['atk3', 'jump'],
  dashAtk: ['atk3', 'atk1'],
  slide: ['dash', 'walk'],
  upper: ['atk3', 'atk1'],
  guard: ['special', 'idle'],
  special: ['cast', 'throw', 'item', 'atk1'],
  cast: ['bigCast', 'item', 'throw', 'special', 'idle'],
  bigCast: ['cast', 'item', 'throw', 'idle'],
  blink: ['dash', 'idle'],
  throw: ['item', 'atk1'],
  potion: ['item', 'idle'],
  item: ['throw', 'idle'],
  mega: ['atk3'],
  hurt: ['idle'],
  down: ['hurt', 'idle'],
  getup: ['idle'],
  dead: ['down', 'hurt'],
  win: ['idle'],
};
/** 이름 → 실제 있는 동작 */
export function animOf(sheet: HeroSheet, name: string): HeroAnim {
  const a = sheet.anims[name];
  if (a) return a;
  for (const n of ANIM_FALLBACK[name] ?? []) if (sheet.anims[n]) return sheet.anims[n];
  return sheet.anims.idle ?? { start: 0, count: 1 };
}

// ---------------- 요괴 · 보스 · 소품 · 아이템 (다른 게임 그림, 빌드 때 가져옴) ----------------

const ART = import.meta.glob(
  [
    '../../twelve/public/art/e-imp.png', '../../twelve/public/art/e-acorn.png', '../../twelve/public/art/e-wisp.png',
    '../../twelve/public/art/b-bigDokkaebi.png', '../../twelve/public/art/b-bigDokkaebi-atk.png', '../../twelve/public/art/p-burr.png',
    '../../twelve/public/art/chest.png', '../../twelve/public/art/ic-coin.png', '../../twelve/public/art/ic-hp.png', '../../twelve/public/art/ic-stone.png',
    '../../finger/public/art/e-imp-hit.png', '../../card/public/art/b-bigDokkaebi-hit.png', '../../card/public/art/e-wisp-hit.png',
    '../../village/public/art/b-straw-1.png', '../../village/public/art/b-jar-1.png',
    '../../bubble/public/art/food-apple.png', '../../bubble/public/art/food-peach.png', '../../defense/public/art/p-shuriken.png',
  ],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const artUrl = (path: string) => ART[`../../${path}.png`] ?? null;

/** 요괴 그림: 키 · 파일 · 화면 키(px) · 그림이 바라보는 쪽(1 = 오른쪽) · 대체 색 */
export interface EnemyLook { key: string; hit: string | null; atk: string | null; height: number; faces: 1 | -1; color: number }
export const ENEMY_LOOK: Record<EnemyKind, EnemyLook> = {
  goblin: { key: 'en-goblin', hit: 'en-goblin-hit', atk: null, height: 112, faces: 1, color: 0xff4d4d },
  thrower: { key: 'en-thrower', hit: null, atk: null, height: 124, faces: -1, color: 0x7a4a2a },
  bigWisp: { key: 'en-boss', hit: 'en-boss-hit', atk: 'en-boss-atk', height: 300, faces: -1, color: 0xff9ad5 },
  wisp: { key: 'en-wisp', hit: 'en-wisp-hit', atk: null, height: 62, faces: 1, color: 0x6fb8ff },
};
const ENEMY_FILES: Record<string, string> = {
  'en-goblin': 'twelve/public/art/e-imp', 'en-goblin-hit': 'finger/public/art/e-imp-hit',
  'en-thrower': 'twelve/public/art/e-acorn',
  'en-boss': 'twelve/public/art/b-bigDokkaebi', 'en-boss-hit': 'card/public/art/b-bigDokkaebi-hit',
  'en-wisp': 'twelve/public/art/e-wisp', 'en-wisp-hit': 'card/public/art/e-wisp-hit',
};
/** 그림의 실제 몸 높이 비율 (투명 여백 빼고) */
export const ART_FILL: Record<string, number> = { 'en-goblin': 0.9, 'en-goblin-hit': 0.9, 'en-thrower': 0.97, 'en-boss': 0.9, 'en-boss-hit': 0.9, 'en-boss-atk': 0.95, 'en-wisp': 0.9, 'en-wisp-hit': 0.9 };

export const PROP_LOOK: Record<PropKind, { key: string; file: string | null; height: number }> = {
  sack: { key: 'prop-sack', file: 'village/public/art/b-straw-1', height: 104 },
  jar: { key: 'prop-jar', file: 'village/public/art/b-jar-1', height: 96 },
  chest: { key: 'prop-chest', file: 'twelve/public/art/chest', height: 70 },
  cart: { key: 'prop-cart', file: null, height: 84 },
};
export const DROP_LOOK: Record<DropKind | 'bigFood', { key: string; file: string; size: number }> = {
  gold: { key: 'drop-gold', file: 'twelve/public/art/ic-coin', size: 30 },
  gem: { key: 'drop-gem', file: 'twelve/public/art/ic-stone', size: 32 },
  food: { key: 'drop-food', file: 'bubble/public/art/food-apple', size: 36 },
  bigFood: { key: 'drop-bigfood', file: 'bubble/public/art/food-peach', size: 44 },
  potion: { key: 'drop-potion', file: 'twelve/public/art/ic-hp', size: 34 },
  dagger: { key: 'drop-dagger', file: 'defense/public/art/p-shuriken', size: 30 },
};
export const SHOT_KEYS = { rock: 'shot-rock', dagger: 'drop-dagger' } as const;

// ---------------- 배경 ----------------

/** 지역 배경 모양: 바닥 시작 (그림 높이 비율 — 0.5배로 그릴 때) · 이어 그릴 바닥 색 */
export interface RegionLook { name: string; groundAt: number; floor: number; floor2: number; dim: number }
export const REGION_LOOK: Record<string, RegionLook> = {
  r01: { name: '곳간 길', groundAt: 0.79, floor: 0x8fca62, floor2: 0x7cb956, dim: 0 },
  b01: { name: '곳간 안', groundAt: 0.76, floor: 0x5a4030, floor2: 0x4c3628, dim: 0 },
};
export const bgKey = (id: string) => `bg-${id}`;
const worldRoot = () => new URL('../../', document.baseURI);
export const bgUrl = (id: string) => new URL(`shared/images/regions/${id}.webp`, worldRoot()).href;

/** 지역 배경을 불러온다 (이미 있으면 바로). keep 말고는 지운다 (1920×960 한 장 ≈ 7MB) */
export function loadRegionBg(scene: Phaser.Scene, id: string, done: (ok: boolean) => void, keep: string[] = []) {
  const want = new Set([id, ...keep]);
  for (const k of Object.keys(REGION_LOOK)) if (!want.has(k) && scene.textures.exists(bgKey(k))) scene.textures.remove(bgKey(k));
  const key = bgKey(id);
  if (scene.textures.exists(key)) { done(true); return; }
  const load = scene.load;
  const off = () => { load.off(`filecomplete-image-${key}`, ok); load.off('loaderror', bad); };
  const ok = () => { off(); done(scene.textures.exists(key)); };
  const bad = (f: Phaser.Loader.File) => { if (f.key === key) { off(); done(false); } };
  load.once(`filecomplete-image-${key}`, ok);
  load.on('loaderror', bad);
  load.image(key, bgUrl(id));
  if (!load.isLoading()) load.start();
}

// ---------------- 불러오기 ----------------

export function queueArt(load: Phaser.Loader.LoaderPlugin) {
  for (const id of HERO_IDS) load.json(heroJsonKey(id), `art/hero/${id}.json`);
  for (const [key, f] of Object.entries(ENEMY_FILES)) { const u = artUrl(f); if (u) load.image(key, u); }
  const atk = artUrl('twelve/public/art/b-bigDokkaebi-atk');
  if (atk) load.spritesheet('en-boss-atk', atk, { frameWidth: 448, frameHeight: 448 });
  const burr = artUrl('twelve/public/art/p-burr');
  if (burr) load.image(SHOT_KEYS.rock, burr);
  for (const p of Object.values(PROP_LOOK)) if (p.file) { const u = artUrl(p.file); if (u) load.image(p.key, u); }
  for (const d of Object.values(DROP_LOOK)) { const u = artUrl(d.file); if (u) load.image(d.key, u); }
  load.image(bgKey('r01'), bgUrl('r01'));
}

/** 시트 JSON 이 오면 그 PNG 를 칸 크기대로 */
export function queueHeroSheets(scene: Phaser.Scene, done: () => void) {
  let n = 0;
  for (const id of HERO_IDS) {
    const j = scene.cache.json.get(heroJsonKey(id)) as HeroSheet | undefined;
    if (!j || !(j.fw > 0) || !(j.fh > 0) || !j.anims) continue;
    SHEETS[id] = { fw: j.fw, fh: j.fh, foot: j.foot, cx: j.cx, cols: j.cols, anims: j.anims };
    scene.load.spritesheet(heroKey(id), `art/hero/${id}.png`, { frameWidth: j.fw, frameHeight: j.fh });
    n++;
  }
  if (!n) { done(); return; }
  scene.load.once('complete', done);
  scene.load.start();
}

type Ctx = CanvasRenderingContext2D;
const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const INK = '#2a1a10';
function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (x: Ctx) => void) {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext());
  t.refresh();
}

/** 못 불러온 그림은 코드 그림으로 */
export function makeFallbacks(scene: Phaser.Scene) {
  // 주인공: 칸 하나짜리 사람 (모든 동작이 이 칸)
  for (const id of HERO_IDS) {
    if (scene.textures.exists(heroKey(id)) && SHEETS[id]) continue;
    const c = HERO_INFO[id].color;
    canvasTex(scene, heroKey(id), 120, 160, (x) => {
      x.lineWidth = 4; x.strokeStyle = INK;
      x.fillStyle = hex(c); x.beginPath(); x.roundRect(34, 60, 52, 70, 14); x.fill(); x.stroke();
      x.fillStyle = '#ffe0c2'; x.beginPath(); x.arc(60, 40, 24, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = INK; x.beginPath(); x.arc(68, 38, 3, 0, Math.PI * 2); x.fill();
      x.fillStyle = hex(c); x.fillRect(40, 128, 14, 28); x.fillRect(66, 128, 14, 28); x.strokeRect(40, 128, 14, 28); x.strokeRect(66, 128, 14, 28);
      x.strokeStyle = '#d9e2ec'; x.lineWidth = 6; x.beginPath(); x.moveTo(84, 96); x.lineTo(114, 60); x.stroke();
    });
    SHEETS[id] = { fw: 120, fh: 160, foot: 156, cx: 60, cols: 1, anims: { idle: { start: 0, count: 1 } }, fallback: true };
  }
  for (const [k, look] of Object.entries(ENEMY_LOOK) as [EnemyKind, EnemyLook][]) {
    if (scene.textures.exists(look.key)) continue;
    canvasTex(scene, look.key, 128, 128, (x) => {
      x.fillStyle = hex(look.color); x.strokeStyle = INK; x.lineWidth = 5;
      x.beginPath(); x.ellipse(64, 72, 44, 50, 0, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(50, 62, 9, 0, Math.PI * 2); x.arc(78, 62, 9, 0, Math.PI * 2); x.fill();
      x.fillStyle = INK; x.beginPath(); x.arc(52, 63, 4, 0, Math.PI * 2); x.arc(80, 63, 4, 0, Math.PI * 2); x.fill();
      if (k === 'goblin' || k === 'bigWisp') { x.fillStyle = '#ffd34d'; x.beginPath(); x.moveTo(56, 26); x.lineTo(64, 4); x.lineTo(72, 26); x.fill(); x.stroke(); }
    });
  }
  if (!scene.textures.exists(SHOT_KEYS.rock)) canvasTex(scene, SHOT_KEYS.rock, 48, 48, (x) => { x.fillStyle = '#7a8a3a'; x.strokeStyle = INK; x.lineWidth = 3; x.beginPath(); x.arc(24, 24, 16, 0, Math.PI * 2); x.fill(); x.stroke(); });
  // 수레 (코드 그림 — ASSETS.md 「SpriteCook으로 그릴 것」 7)
  canvasTex(scene, PROP_LOOK.cart.key, 180, 120, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5;
    x.fillStyle = '#b07a46'; x.beginPath(); x.roundRect(14, 30, 152, 52, 8); x.fill(); x.stroke();
    x.strokeStyle = 'rgba(42,26,16,.45)'; x.lineWidth = 3;
    for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(14 + i * 30, 34); x.lineTo(14 + i * 30, 78); x.stroke(); }
    x.strokeStyle = INK; x.lineWidth = 5;
    for (const cx of [52, 128]) { x.fillStyle = '#8a5a3a'; x.beginPath(); x.arc(cx, 92, 24, 0, Math.PI * 2); x.fill(); x.stroke(); x.fillStyle = INK; x.beginPath(); x.arc(cx, 92, 6, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = '#e2b07a'; x.beginPath(); x.ellipse(70, 30, 26, 14, 0, Math.PI, 0); x.fill(); x.stroke();
    x.beginPath(); x.ellipse(112, 30, 24, 13, 0, Math.PI, 0); x.fill(); x.stroke();
  });
  for (const p of Object.values(PROP_LOOK)) {
    if (scene.textures.exists(p.key)) continue;
    canvasTex(scene, p.key, 120, 120, (x) => { x.fillStyle = '#c98f58'; x.strokeStyle = INK; x.lineWidth = 5; x.beginPath(); x.roundRect(14, 20, 92, 92, 12); x.fill(); x.stroke(); });
  }
  const dropColor: Record<string, string> = { 'drop-gold': '#ffd34d', 'drop-gem': '#4aa8ff', 'drop-food': '#ff6b6b', 'drop-bigfood': '#ff9ad5', 'drop-potion': '#ff4d6d', 'drop-dagger': '#d9e2ec' };
  for (const d of Object.values(DROP_LOOK)) {
    if (scene.textures.exists(d.key)) continue;
    canvasTex(scene, d.key, 48, 48, (x) => { x.fillStyle = dropColor[d.key] ?? '#fff'; x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.arc(24, 24, 18, 0, Math.PI * 2); x.fill(); x.stroke(); });
  }
}

/** 코드로 그리는 작은 그림 (그림자 · 구슬 · 반짝이) */
export function makeCodeTextures(scene: Phaser.Scene) {
  canvasTex(scene, 'shadow', 64, 24, (x) => { x.fillStyle = 'rgba(30,20,10,.32)'; x.beginPath(); x.ellipse(32, 12, 30, 10, 0, 0, Math.PI * 2); x.fill(); });
  canvasTex(scene, 'orb', 48, 48, (x) => {
    const g = x.createRadialGradient(24, 24, 2, 24, 24, 22);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(214,170,255,1)'); g.addColorStop(1, 'rgba(140,80,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 48, 48);
  });
  canvasTex(scene, 'glow', 64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  });
}

export const CLASS_OF = (id: string): ClassId | null => (id === 'knight' || id === 'mage' ? id : null);
