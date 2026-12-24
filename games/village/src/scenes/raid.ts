import Phaser from 'phaser';
import { Siege, TICK_MS, TILE, YOKAI, siegeSides, type Hero, type Foe, type Post, type SiegeSetup, type YokaiId } from '../game/fun';
import type { ResidentId } from '../data/residents';
import { COLOR, FONT, css } from '../theme';
import { CELL } from './art';

/**
 * 요괴 습격의 그림 (2026-12-15): 자리 잡기(주민 표시 · 요괴가 오는 쪽 화살표) → 싸움 다시 보기.
 * 결과는 서버가 이미 정했다. 여기서는 같은 설정(SiegeSetup)으로 siege.ts 의 Siege 를 초당 10틱씩 돌리며 사이를 부드럽게 잇는다.
 * 밤 그늘(depth 70000, 곱하기) 위에 그려 어두운 밤에도 싸움이 잘 보인다.
 */

const FOE_ART = import.meta.glob('../../../defense/public/art/{e-imp,e-wisp,e-skeleton,e-fox,e-water,e-club,b-bigDokkaebi,b-gumiho,b-bulgasal,b-imugi,b-gangcheori}.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const foeUrl = (id: YokaiId) => FOE_ART[`../../../defense/public/art/${YOKAI[id].boss ? 'b' : 'e'}-${id}.png`];
/** 요괴의 키 (장면 좌표) */
const foeSize = (id: YokaiId) => (YOKAI[id].boss ? 190 : id === 'club' ? 108 : 82);
const K = CELL / TILE;
const DEPTH = 71000;
/** 이미 부른 요괴 그림 (습격을 다시 열어도 두 번 부르지 않게) */
const asked = new Set<YokaiId>();
/** 움직임 줄이기 설정이면 화면을 흔들지 않는다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Doll {
  box: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image | null;
  bar: Phaser.GameObjects.Graphics;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hp: number;
  /** 때리는 · 맞는 몸짓이 남은 시간 */
  act: number;
}

export interface RaidHooks {
  /** 주민 그림 (옆모습 시트가 있으면 그것, 없으면 전신) */
  heroArt(id: ResidentId): Phaser.GameObjects.Image | null;
  fightTick(v: { hall: number; max: number; left: number }): void;
  fightEnd(): void;
  hit(kind: 'hit' | 'die' | 'hall'): void;
}

export class Raid {
  posts: Post[];
  picked: ResidentId | null = null;
  speed = 1;
  private sim: Siege | null = null;
  private acc = 0;
  /** 넓은 땅은 멀리서 보니 인물을 그만큼 크게 */
  private readonly big: number;
  private over = false;
  private readonly layer: Phaser.GameObjects.Container;
  private readonly arrows: Phaser.GameObjects.Container;
  private readonly mark: Phaser.GameObjects.Graphics;
  private readonly walls: Phaser.GameObjects.Graphics;
  private dolls = new Map<ResidentId, Doll>();
  private foes = new Map<number, Doll>();
  /** 아직 서 있는 돌담의 칸 */
  private standing = new Set<number>();
  private snareMarks = new Map<number, Phaser.GameObjects.Text>();
  private shookAt = -1e9;

  constructor(private readonly scene: Phaser.Scene, private readonly hooks: RaidHooks, stage: number, land: { x0: number; size: number }, posts: Post[]) {
    this.posts = posts;
    this.big = Math.max(1, land.size / 12);
    this.layer = scene.add.container(0, 0).setDepth(DEPTH);
    this.mark = scene.add.graphics().setDepth(DEPTH - 2);
    this.walls = scene.add.graphics().setDepth(DEPTH - 1);
    this.arrows = scene.add.container(0, 0).setDepth(DEPTH + 2);
    const mid = (land.x0 + land.size / 2) * CELL;
    const lo = land.x0 * CELL;
    const hi = (land.x0 + land.size) * CELL;
    for (const side of siegeSides(stage)) {
      const [x, y, t] = side === 0 ? [mid, lo + 6, '▼'] : side === 1 ? [hi - 6, mid, '◀'] : side === 2 ? [mid, hi - 6, '▲'] : [lo + 6, mid, '▶'];
      const a = scene.add.text(x, y, t, { fontFamily: FONT, fontSize: '64px', color: css(COLOR.pink), stroke: css(COLOR.outline), strokeThickness: 10 }).setOrigin(0.5).setResolution(2);
      this.arrows.add(a);
      scene.tweens.add({ targets: a, scale: 1.25, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    // 요괴 그림은 자리 잡는 동안 받는다 (못 받으면 동그라미, 다음 습격에서 다시 받는다)
    if (asked.size === 0) scene.load.on('loaderror', (f: { key: string }) => asked.delete(f.key.replace('yo-', '') as YokaiId));
    for (const id of Object.keys(YOKAI) as YokaiId[]) {
      if (scene.textures.exists(`yo-${id}`) || asked.has(id)) continue;
      asked.add(id);
      scene.load.image(`yo-${id}`, foeUrl(id));
    }
    if (!scene.load.isLoading()) scene.load.start();
    this.paintPosts();
  }

  get fighting(): boolean {
    return this.sim !== null;
  }

  /** 세워 둔 주민을 다시 그린다 (자리 잡기) */
  paintPosts() {
    if (this.sim) return;
    for (const [id, d] of this.dolls) {
      if (this.posts.some((p) => p.id === id)) continue;
      d.box.destroy();
      this.dolls.delete(id);
    }
    this.mark.clear();
    for (const p of this.posts) {
      const x = (p.x + 0.5) * CELL;
      const y = (p.y + 0.5) * CELL;
      const on = p.id === this.picked;
      this.mark.fillStyle(on ? COLOR.primary : COLOR.white, on ? 0.75 : 0.4).fillRoundedRect(p.x * CELL + 4, p.y * CELL + 4, CELL - 8, CELL - 8, 14);
      this.mark.lineStyle(on ? 7 : 4, COLOR.outline, 1).strokeRoundedRect(p.x * CELL + 4, p.y * CELL + 4, CELL - 8, CELL - 8, 14);
      let d = this.dolls.get(p.id);
      if (!d) this.dolls.set(p.id, (d = this.doll(x, y, this.hooks.heroArt(p.id))));
      d.x0 = d.x1 = x;
      d.y0 = d.y1 = y;
      d.box.setPosition(x, y + 30);
    }
    this.layer.sort('y');
  }
  /** 늦게 받은 주민 그림을 붙인다 */
  heroReady(id: ResidentId) {
    const d = this.dolls.get(id);
    const a = d && !d.img ? this.hooks.heroArt(id) : null;
    if (!d || !a) return;
    d.img = a;
    d.box.addAt(a, 0);
  }

  private doll(x: number, y: number, img: Phaser.GameObjects.Image | null): Doll {
    const bar = this.scene.add.graphics();
    const box = this.scene.add.container(x, y + 30, img ? [img, bar] : [bar]);
    box.setScale(this.big);
    this.layer.add(box);
    return { box, img, bar, x0: x, y0: y, x1: x, y1: y, hp: 1, act: 0 };
  }

  start(setup: SiegeSetup) {
    this.picked = null;
    this.paintPosts();
    this.mark.clear();
    this.arrows.destroy();
    this.sim = new Siege(setup);
    this.standing = new Set(this.sim.walls.keys());
    for (const h of this.sim.heroes) this.bar(this.dolls.get(h.id), h, -96, false);
    for (const i of this.sim.snares) {
      const c = this.sim.cellOf(i);
      this.snareMarks.set(i, this.scene.add.text((c.x + 0.5) * CELL, (c.y + 0.2) * CELL, '✦', { fontFamily: FONT, fontSize: '26px', color: css(COLOR.primary), stroke: css(COLOR.outline), strokeThickness: 6 }).setOrigin(0.5).setDepth(DEPTH - 1));
    }
    this.hooks.fightTick({ hall: this.sim.hall.hp, max: this.sim.hall.max, left: this.sim.left });
  }
  /** 끝까지 건너뛴다 */
  skip() {
    if (!this.sim || this.over) return;
    while (!this.sim.done) this.sim.step();
    this.finish();
  }
  private finish() {
    if (this.over) return;
    this.over = true;
    const s = this.sim!;
    this.hooks.fightTick({ hall: s.hall.hp, max: s.hall.max, left: s.foes.length });
    this.hooks.fightEnd();
  }
  /** 쓰러진 주민 수 */
  get down(): number {
    return this.sim ? this.sim.heroes.filter((h) => h.hp <= 0).length : 0;
  }

  update(dt: number) {
    const s = this.sim;
    if (!s || this.over) return;
    this.acc += dt * this.speed;
    let n = 0;
    while (this.acc >= TICK_MS && !s.done && n++ < 6) {
      this.acc -= TICK_MS;
      this.tick(s);
    }
    if (n >= 6) this.acc = 0;
    const k = Math.min(1, this.acc / TICK_MS);
    for (const d of this.dolls.values()) this.move(d, k, dt);
    for (const d of this.foes.values()) this.move(d, k, dt);
    this.layer.sort('y');
    if (s.done) this.finish();
  }
  private move(d: Doll, k: number, dt: number) {
    d.act = Math.max(0, d.act - dt * this.speed);
    d.box.setPosition(d.x0 + (d.x1 - d.x0) * k, d.y0 + (d.y1 - d.y0) * k + 30);
    if (!d.img) return;
    const dx = d.x1 - d.x0;
    if (Math.abs(dx) > 1) d.img.setFlipX(dx < 0);
    if (d.img.texture.key.startsWith('side-')) {
      const run = [1, 4, 2, 3, 4, 2];
      const frame = d.hp <= 0 ? 7 : d.act > 0 ? 8 : Math.hypot(dx, d.y1 - d.y0) > 1 ? run[Math.floor(this.scene.time.now / 95) % 6] : 0;
      if (String(d.img.frame.name) !== String(frame)) d.img.setFrame(frame);
    } else d.img.setAngle(d.act > 0 ? (d.img.flipX ? -14 : 14) : Math.sin(this.scene.time.now / 130) * 4);
  }

  private tick(s: Siege) {
    const before = new Map(s.heroes.map((h) => [h.id, h.cool]));
    const fcool = new Map(s.foes.map((f) => [f.n, f.cool]));
    s.step();
    for (const h of s.heroes) {
      const d = this.dolls.get(h.id);
      if (!d) continue;
      if (h.cool > (before.get(h.id) ?? 0)) d.act = 260;
      this.follow(d, h, -96, false);
      if (h.hp <= 0) d.box.setAlpha(0.45);
    }
    const seen = new Set<number>();
    for (const f of s.foes) {
      seen.add(f.n);
      let d = this.foes.get(f.n);
      if (!d) this.foes.set(f.n, (d = this.foeDoll(f)));
      if (f.cool > (fcool.get(f.n) ?? f.cool)) d.act = 220;
      this.follow(d, f, -foeSize(f.id) - 12, true);
      d.img?.setTint(f.stun > 0 ? COLOR.primary : f.slow > 0 ? COLOR.skyMid : 0xffffff);
    }
    for (const [n, d] of this.foes) {
      if (seen.has(n)) continue;
      this.foes.delete(n);
      this.scene.tweens.add({ targets: d.box, alpha: 0, y: d.box.y - 20, duration: 260, onComplete: () => d.box.destroy() });
    }
    for (const [i, m] of this.snareMarks) if (!s.snares.has(i)) {
      m.destroy();
      this.snareMarks.delete(i);
    }
    this.effects(s);
    this.hooks.fightTick({ hall: s.hall.hp, max: s.hall.max, left: s.left });
  }
  private follow(d: Doll, u: Hero | Foe, barY: number, foe: boolean) {
    d.x0 = d.x1;
    d.y0 = d.y1;
    d.x1 = u.x * K;
    d.y1 = u.y * K;
    if (u.hp !== d.hp) this.bar(d, u, barY, foe);
  }
  private bar(d: Doll | undefined, u: Hero | Foe, y: number, foe: boolean) {
    if (!d) return;
    d.hp = u.hp;
    const boss = foe && YOKAI[(u as Foe).id].boss;
    const w = boss ? 130 : 56;
    d.bar.clear();
    if (u.hp <= 0) return;
    d.bar.fillStyle(COLOR.outline, 1).fillRoundedRect(-w / 2 - 3, y - 3, w + 6, 14, 7);
    d.bar.fillStyle(foe ? COLOR.pink : COLOR.win, 1).fillRoundedRect(-w / 2, y, Math.max(6, (w * u.hp) / u.max), 8, 4);
  }
  private foeDoll(f: Foe): Doll {
    const key = `yo-${f.id}`;
    const h = foeSize(f.id);
    let img: Phaser.GameObjects.Image | null = null;
    if (this.scene.textures.exists(key)) {
      img = this.scene.add.image(0, YOKAI[f.id].fly ? -34 : 0, key).setOrigin(0.5, 0.95);
      img.setDisplaySize((h * img.width) / img.height, h);
    }
    const d = this.doll(f.x * K, f.y * K, img);
    if (!img) d.box.addAt(this.scene.add.circle(0, -h / 3, h / 3, COLOR.pink).setStrokeStyle(5, COLOR.outline), 0);
    d.hp = -1;
    return d;
  }

  private effects(s: Siege) {
    let hit = 0;
    for (const e of s.events) {
      if (e.k === 'shot') {
        const c = e.kind === 'arrow' ? COLOR.panel : e.kind === 'orb' ? COLOR.skyTop : e.kind === 'venom' ? COLOR.win : COLOR.draw;
        const x0 = e.x0 * K;
        const y0 = e.y0 * K - 30;
        const x1 = e.x1 * K;
        const y1 = e.y1 * K - 20;
        const o = e.kind === 'arrow'
          ? this.scene.add.rectangle(x0, y0, 34, 7, c).setStrokeStyle(2, COLOR.outline).setRotation(Math.atan2(y1 - y0, x1 - x0))
          : this.scene.add.circle(x0, y0, e.kind === 'orb' ? 14 : 9, c).setStrokeStyle(3, COLOR.outline);
        o.setDepth(DEPTH + 1);
        this.scene.tweens.add({ targets: o, x: x1, y: y1, duration: 170 / this.speed, onComplete: () => o.destroy() });
      } else if (e.k === 'hit') {
        if (hit++ < 6) {
          this.pop(e.x * K, e.y * K - 60, String(e.n), e.foe ? COLOR.white : COLOR.pink, 26);
          this.flash(e.foe ? this.foes.values() : this.dolls.values(), e.x * K, e.y * K);
        }
        this.hooks.hit('hit');
      } else if (e.k === 'die') {
        this.puff(e.x * K, e.y * K, 10, true);
        this.hooks.hit('die');
      } else if (e.k === 'heal') this.pop(e.x * K, e.y * K - 90, '♥', COLOR.win, 34);
      else if (e.k === 'snare') this.pop(e.x * K, e.y * K - 70, '덫!', COLOR.primary, 34);
      else if (e.k === 'wall') this.puff(e.x * K, e.y * K, 3);
      else if (e.k === 'hall') {
        this.pop(s.hall.x * K + (s.t % 5) * 14 - 28, s.hall.y * K - 80, `−${e.n}`, COLOR.pink, 38);
        this.hooks.hit('hall');
        // 회관이 맞으면 화면이 흔들린다 (잇달아 맞아도 0.25초에 한 번)
        if (!CALM && this.scene.time.now - this.shookAt > 250) {
          this.shookAt = this.scene.time.now;
          this.scene.cameras.main.shake(160, 0.006);
        }
      }
    }
    // 무너진 돌담은 어둡게 덮는다
    for (const i of this.standing) {
      if (s.walls.has(i)) continue;
      this.standing.delete(i);
      const c = s.cellOf(i);
      this.walls.fillStyle(COLOR.outline, 0.6).fillRoundedRect(c.x * CELL + 6, c.y * CELL + 6, CELL - 12, CELL - 12, 10);
    }
  }
  private pop(x: number, y: number, text: string, color: number, size: number) {
    const t = this.scene.add.text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color: css(color), stroke: css(COLOR.outline), strokeThickness: 7 }).setOrigin(0.5).setDepth(DEPTH + 3);
    this.scene.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 620 / this.speed, onComplete: () => t.destroy() });
  }
  /** 맞은 쪽(그 자리에 가장 가까운 인형)이 하얗게 번쩍 */
  private flash(dolls: Iterable<Doll>, x: number, y: number) {
    let best: Doll | null = null;
    let near = CELL * CELL;
    for (const d of dolls) {
      const q = (d.x1 - x) ** 2 + (d.y1 - y) ** 2;
      if (q < near) {
        near = q;
        best = d;
      }
    }
    const img = best?.img;
    if (!img) return;
    img.setTintFill(0xffffff);
    this.scene.time.delayedCall(70, () => img.active && img.clearTint());
  }
  /** 연기. big = 쓰러질 때: 더 멀리 퍼지고 고리가 번진다 */
  private puff(x: number, y: number, n = 6, big = false) {
    const far = big ? 1.6 : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = this.scene.add.circle(x, y - 20, big && i % 2 ? 9 : 13, big && i % 2 ? COLOR.primary : COLOR.white, 0.9).setStrokeStyle(3, COLOR.outline).setDepth(DEPTH + 1);
      this.scene.tweens.add({ targets: c, x: x + Math.cos(a) * 46 * far, y: y - 20 + Math.sin(a) * 30 * far, scale: 0.2, alpha: 0, duration: big ? 460 : 360, ease: 'Cubic.easeOut', onComplete: () => c.destroy() });
    }
    if (!big) return;
    const ring = this.scene.add.circle(x, y - 20, 18).setStrokeStyle(6, COLOR.white, 0.9).setDepth(DEPTH + 1);
    this.scene.tweens.add({ targets: ring, scale: 3.4, alpha: 0, duration: 380, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
  }

  destroy() {
    this.over = true;
    if (this.arrows.active) {
      this.scene.tweens.killTweensOf(this.arrows.list);
      this.arrows.destroy();
    }
    for (const m of this.snareMarks.values()) m.destroy();
    this.layer.destroy();
    this.mark.destroy();
    this.walls.destroy();
  }
}
