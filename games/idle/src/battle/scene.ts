/**
 * 전투 화면 (Phaser). 규칙이 계산한 상태를 보여 주기만 한다: 한 마리까지의 진행(acc)으로 걷기 ↔ 싸우기를 나누고,
 * 잡은 수(total)가 오르면 몬스터가 쓰러진다. 보스 싸움(fight)은 서버가 정한 길이 · 승패대로 보여 준다.
 */
import Phaser from 'phaser';
import { B, DUNGEON_NAME, REGIONS, STRONG, isBoss, isRegionBoss, jobOf, regionIndex, regionOf, stageElem, type Elem } from '../../../../supabase/functions/_shared/idle/balance.ts';
import { critChance, killGold, killRate, knightDps, leadElem, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';
import type { Store } from '../game/store';
import { art, fmt } from '../util/fmt';
import { petShown } from '../util/petshow';
import { KnightRig, cutRigTexture, hasRig, rigTexture, rigUrl, type AttackKind } from './rig';

export interface BattleHooks { sfx(name: string): void }
/** 전투 화면을 밖에서 움직이는 손잡이 */
export interface BattleApi {
  /** 던전 한 판을 보여 준다 (보여 주기만: 보상은 끝난 뒤에 부른 쪽이 받는다). 끝나면 풀린다 */
  dungeon(kind: number, lv: number): Promise<void>;
  skipDungeon(): void;
}
interface DungeonRun { kind: number; lv: number; start: number; len: number; over: boolean; done: () => void }
/** 던전 배경은 지역 배경(1~6) 뒤 번호 */
const DG_FIELD = 7;
/** 날아다니는 펫 (나머지는 걷는다): 천사 · 주작 · 청룡 · 악마 */
const PET_FLY = [true, false, false, true, true, true];
interface Pet { img: Phaser.GameObjects.Image; i: number; fly: boolean; slot: number }
const FX = ['slash', 'spark', 'star', 'crit', 'ring', 'smoke', 'water_heal', 'fire_slash', 'water_slash', 'wind_slash', 'earth_slash', 'fire_burst', 'water_burst', 'wind_burst', 'earth_burst', 'ult_phoenix', 'ult_deluge', 'ult_tempest', 'ult_gaia'];
/** 궁극기 효과 그림 */
const ULT_FX: Record<Elem, string> = { fire: 'ult_phoenix', water: 'ult_deluge', wind: 'ult_tempest', earth: 'ult_gaia' };
const ELEM_ORDER: readonly Elem[] = ['fire', 'water', 'wind', 'earth'];
const ELEM_TINT: Record<Elem, number> = { fire: 0xff7a3d, water: 0x5fb4ff, wind: 0x7de08a, earth: 0xd9a25a };
/** 기본 공격 · 기술 동작 */
const MOVES: Record<Elem | 'none', { basic: AttackKind; skill: AttackKind; gap: number; hit: number }> = {
  fire: { basic: 'slash', skill: 'slam', gap: 0.85, hit: 0.13 },
  water: { basic: 'thrust', skill: 'cast', gap: 0.95, hit: 0.17 },
  wind: { basic: 'combo', skill: 'spin', gap: 0.75, hit: 0.12 },
  earth: { basic: 'slam', skill: 'slam', gap: 1.1, hit: 0.28 },
  none: { basic: 'slash', skill: 'slash', gap: 0.9, hit: 0.13 },
};
interface Hero { rig: KnightRig; elem: Elem | null; next: number; skillIn: number; x: number; down: boolean }
interface Foe { img: Phaser.GameObjects.Image; id: string; boss: boolean; poses: boolean; h: number; hurt: number; atk: number; nextAtk: number; serial: string; dying: boolean }

class Battle extends Phaser.Scene {
  private far!: Phaser.GameObjects.TileSprite;
  private near!: Phaser.GameObjects.TileSprite;
  private ground!: Phaser.GameObjects.TileSprite;
  private bars!: Phaser.GameObjects.Graphics;
  private field = 0;
  private wantField = 0;
  private heroes: Hero[] = [];
  private partySig = '';
  private partyBusy = '';
  private foe: Foe | null = null;
  private pending = new Set<string>();
  private lastTotal = -1;
  private lastLevel = -1;
  private lastFightAt = -1;
  private lastUlt: number[] | null = null;
  private revive = 0;
  private banner: Phaser.GameObjects.Text | null = null;
  private dg: DungeonRun | null = null;
  private pets: Pet[] = [];
  private petSig = '';
  private W = 0;
  private H = 0;
  private u = 1;

  constructor(private store: Store, private hooks: BattleHooks) { super('battle'); }

  preload(): void {
    for (const f of FX) this.load.image(`fx:${f}`, art(`fx/${f}.webp`));
  }
  create(): void {
    this.far = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(0);
    this.near = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(1);
    this.ground = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(2);
    for (const t of [this.far, this.near, this.ground]) t.setVisible(false);
    this.bars = this.add.graphics().setDepth(30);
    this.scale.on('resize', () => this.layout());
    this.layout();
    this.lastFightAt = this.store.cur.last?.at ?? 0;
  }
  private layout(): void {
    this.W = this.scale.width;
    this.H = this.scale.height;
    this.u = this.H / 420;
    this.fitField();
    this.placeHeroes();
  }
  private get feetY(): number { return this.H * 0.79; }
  private fitField(): void {
    if (!this.field) return;
    const { W, H } = this;
    const fit = (t: Phaser.GameObjects.TileSprite, key: string, top: number, h: number) => {
      const th = this.textures.get(key).getSourceImage().height;
      t.setPosition(0, top).setSize(W, h).setTileScale(h / th).setVisible(true);
    };
    if (this.field >= DG_FIELD) {
      // 던전: 한 장을 화면에 가득 (가운데 맞춤)
      const src = this.textures.get(`field:${this.field}_far`).getSourceImage();
      // 조금 키워서 그림의 바닥(위에서 2/3쯤)이 기사단의 발 높이에 오게 한다
      const k = Math.max(W / src.width, H / src.height) * 1.2;
      this.far.setPosition(0, 0).setSize(W, H).setTileScale(k).setVisible(true);
      this.far.tilePositionX = (src.width * k - W) / 2 / k;
      this.far.tilePositionY = src.height * 0.012;
      this.near.setVisible(false);
      this.ground.setVisible(false);
      return;
    }
    this.far.tilePositionY = 0;
    fit(this.far, `field:${this.field}_far`, 0, H * 0.86);
    fit(this.near, `field:${this.field}_near`, this.feetY + H * 0.03 - H * 0.5, H * 0.5);
    fit(this.ground, `field:${this.field}_ground`, H * 0.725, H * 0.275);
  }
  /** 그림 하나가 준비됐는가. 아니면 받기 시작한다 */
  private ready(key: string, url: string): boolean {
    if (this.textures.exists(key)) return true;
    if (!this.pending.has(key)) {
      this.pending.add(key);
      this.load.image(key, url);
      this.load.once(`filecomplete-image-${key}`, () => this.pending.delete(key));
      this.load.once(`loaderror`, () => undefined);
      if (!this.load.isLoading()) this.load.start();
    }
    return false;
  }

  // ---------- 던전 ----------
  playDungeon(kind: number, lv: number): Promise<void> {
    return new Promise((done) => {
      if (this.dg) { done(); return; }
      if (this.foe) this.killFoe(this.store.cur, this.foe, true);
      for (const h of this.heroes) { h.down = false; h.rig.dead = false; h.next = 0.3; }
      this.revive = 0;
      this.dg = { kind, lv, start: this.store.now(), len: 5600, over: false, done };
    });
  }
  skipDungeon(): void { const d = this.dg; if (d && !d.over) d.len = Math.max(0, this.store.now() - d.start); }

  // ---------- 배경 ----------
  private syncField(s: IdleState): void {
    const f = this.dg ? DG_FIELD + this.dg.kind : regionOf(s.stage).field;
    if (f === this.field) return;
    this.wantField = f;
    const keys = f >= DG_FIELD ? [[`field:${f}_far`, art(`fields/dg_${f - DG_FIELD}.webp`)]] : ['far', 'near', 'ground'].map((k) => [`field:${f}_${k}`, art(`fields/${f}_${k}.webp`)]);
    let ok = true;
    for (const [k, url] of keys) ok = this.ready(k, url) && ok;
    if (!ok || this.wantField !== f) return;
    this.far.setTexture(keys[0][0]);
    if (keys.length > 1) { this.near.setTexture(keys[1][0]); this.ground.setTexture(keys[2][0]); }
    this.field = f;
    this.fitField();
    if (this.cameras.main) this.cameras.main.fadeIn(260, 16, 14, 40);
  }

  // ---------- 기사 ----------
  private syncParty(s: IdleState): void {
    const job = jobOf(s.level);
    const want = s.knights.length
      ? s.knights.map((k) => {
          const f = s.female[['fire', 'water', 'wind', 'earth'].indexOf(k)] ? '_f' : '';
          const key3 = `${k}${f}_3`;
          return job >= 3 && hasRig(key3) ? { key: key3, look: 3, elem: k as Elem | null } : { key: `${k}${f}`, look: job >= 2 ? 2 : 1, elem: k as Elem | null };
        })
      : [{ key: s.female[4] ? 'apprentice_f' : 'apprentice', look: 1, elem: null as Elem | null }];
    // 선봉이 맨 앞(오른쪽)에 선다
    const lead = s.knights.length ? Math.min(s.lead, s.knights.length - 1) : 0;
    const order = want.map((_, i) => i).filter((i) => i !== lead).concat([lead]);
    const sig = order.map((i) => `${want[i].key}:${want[i].look}`).join('|');
    if (sig === this.partySig) return;
    let ok = true;
    for (const w of want) ok = this.ready(rigTexture(w.key), rigUrl(w.key)) && ok;
    if (!ok) { this.partyBusy = sig; return; }
    this.partyBusy = '';
    for (const h of this.heroes) h.rig.destroy();
    this.heroes = order.map((i, n) => {
      cutRigTexture(this, want[i].key);
      const rig = new KnightRig(this, want[i].key, want[i].look);
      this.add.existing(rig);
      rig.setDepth(10 + n);
      return { rig, elem: want[i].elem, next: 0.2 + n * 0.19, skillIn: 2.5 + n * 1.3, x: 0, down: false };
    });
    this.partySig = sig;
    this.placeHeroes();
  }
  private placeHeroes(): void {
    const n = this.heroes.length;
    this.heroes.forEach((h, i) => {
      // 네 명이면 왼쪽 11% ~ 56%, 혼자면 30%
      h.x = this.W * (n === 1 ? 0.3 : 0.55 - (n - 1 - i) * 0.145);
      h.rig.setPosition(h.x, this.feetY).setHeight(this.H * (n > 2 ? 0.235 : 0.275));
    });
  }

  // ---------- 펫 ----------
  /** 가진 펫 가운데 '데리고 다니기' 를 켠 것이 기사단을 따라다닌다 (꾸밈: 효과는 켜든 끄든 같다) */
  private syncPets(s: IdleState): void {
    const on = petShown();
    const want = s.pets.map((lv, i) => (lv > 0 && on[i] ? `${REGIONS[i].pet}_${lv}` : '')).filter((k) => k);
    const sig = want.join('|');
    if (sig === this.petSig) return;
    let ok = true;
    for (const k of want) ok = this.ready(`pet:${k}`, art(`pets/${k}.webp`)) && ok;
    if (!ok) return;
    for (const p of this.pets) p.img.destroy();
    let fly = 0; let walk = 0;
    this.pets = s.pets.map((lv, i) => ({ lv, i })).filter((p) => p.lv > 0 && on[p.i]).map(({ lv, i }) => {
      const f = PET_FLY[i];
      const img = this.add.image(0, 0, `pet:${REGIONS[i].pet}_${lv}`).setOrigin(0.5, 1).setDepth(f ? 9 : 16);
      return { img, i, fly: f, slot: f ? fly++ : walk++ };
    });
    this.petSig = sig;
  }
  private placePets(now: number, walking: boolean): void {
    const n = this.heroes.length;
    const left = this.W * (n === 1 ? 0.3 : 0.55 - (n - 1) * 0.145);
    for (const p of this.pets) {
      const src = p.img.texture.getSourceImage();
      const h = this.H * (p.fly ? 0.105 : 0.095);
      p.img.setScale(h / Math.max(src.height, 1));
      if (p.fly) {
        // 기사단 머리 위에서 둥실
        const x = this.W * (0.09 + p.slot * 0.125);
        const y = this.feetY - this.H * (0.345 + (p.slot % 2) * 0.045) + Math.sin(now / 420 + p.i * 1.7) * 5 * this.u;
        p.img.setPosition(x, y).setRotation(Math.sin(now / 600 + p.i) * 0.06);
      } else {
        // 기사들 발치에서 종종 (걸을 때는 통통 뛴다)
        const x = n > 1 ? left + this.W * 0.0725 + p.slot * this.W * 0.145 : left - this.W * (0.13 + p.slot * 0.11);
        const hop = walking ? Math.abs(Math.sin(now / 130 + p.i)) * 5 * this.u : Math.abs(Math.sin(now / 520 + p.i)) * 1.5 * this.u;
        p.img.setPosition(x, this.feetY + this.H * 0.035 - hop).setRotation(0);
      }
    }
  }

  // ---------- 몬스터 ----------
  private foeWanted(s: IdleState): { id: string; boss: boolean; h: number; serial: string } {
    const region = regionOf(s.stage);
    if (this.dg) return { id: REGIONS[regionIndex(this.dg.lv)].mobs[this.dg.lv % 3], boss: true, h: 0.33, serial: `d${this.dg.start}` };
    if (s.fight) {
      const big = isRegionBoss(s.fight.stage);
      const r = REGIONS[regionIndex(s.fight.stage)];
      return big ? { id: r.boss, boss: true, h: 0.4, serial: `f${s.fight.start}` } : { id: r.mobs[(s.fight.stage / 10) % 3], boss: true, h: 0.31, serial: `f${s.fight.start}` };
    }
    return { id: region.mobs[s.total % 3], boss: false, h: 0.215, serial: `m${s.total}` };
  }
  private syncFoe(s: IdleState): void {
    const w = this.foeWanted(s);
    if (this.foe && this.foe.serial === w.serial) return;
    const keys = w.boss && isRegionBoss(s.fight?.stage ?? 1) ? [''] : ['', '_hit', '_hurt', '_wind'];
    let ok = true;
    for (const p of keys) ok = this.ready(`mob:${w.id}${p}`, art(`mobs/${w.id}${p}.webp`)) && ok;
    if (this.foe && !this.foe.dying) this.killFoe(s, this.foe);
    if (!ok) return;
    // 원작 몬스터 그림은 모두 오른쪽을 본다 → 뒤집어 기사단(왼쪽)을 보게 한다
    const img = this.add.image(this.W * 1.3, this.feetY, `mob:${w.id}`).setOrigin(0.5, 1).setDepth(8).setFlipX(true);
    const src = img.texture.getSourceImage();
    const h = this.H * w.h;
    img.setScale(h / Math.max(src.height, 1));
    this.foe = { img, id: w.id, boss: w.boss, poses: keys.length > 1, h, hurt: 0, atk: -1, nextAtk: 1.2, serial: w.serial, dying: false };
    if (w.boss) {
      this.hooks.sfx('boss_appear');
      this.say(this.dg ? `${DUNGEON_NAME[this.dg.kind]} ${this.dg.lv}층` : `⚔ ${isRegionBoss(s.fight!.stage) ? REGIONS[regionIndex(s.fight!.stage)].bossName : '대장 등장'}`, 0xffd766, 1.4);
    }
  }
  private killFoe(s: IdleState, f: Foe, quiet = false): void {
    f.dying = true;
    const { img } = f;
    if (!quiet) {
      this.burst(img.x, img.y - f.h * 0.5, 'spark', 0xffffff, f.h * 1.5);
      this.float(`+${fmt(killGold(s) * (f.boss ? B.bossReward : 1))}`, img.x, img.y - f.h * 1.05, '#ffe27a', 17);
      this.hooks.sfx(f.boss ? 'monster_die' : 'kill_pop');
    }
    this.tweens.add({ targets: img, alpha: 0, scaleX: img.scaleX * 1.18, scaleY: img.scaleY * 0.8, y: img.y - 6 * this.u, duration: quiet ? 180 : 260, onComplete: () => img.destroy() });
    if (this.foe === f) this.foe = null;
  }

  // ---------- 효과 ----------
  private burst(x: number, y: number, fx: string, tint: number, size: number, add = true): void {
    if (!this.textures.exists(`fx:${fx}`)) return;
    const img = this.add.image(x, y, `fx:${fx}`).setDepth(20).setTint(tint);
    if (add) img.setBlendMode(Phaser.BlendModes.ADD);
    const k = size / Math.max(img.width, img.height);
    img.setScale(k * 0.55).setRotation((Math.random() - 0.5) * 0.9);
    this.tweens.add({ targets: img, scale: k, alpha: 0, duration: 240, ease: 'Cubic.easeOut', onComplete: () => img.destroy() });
  }
  private float(text: string, x: number, y: number, color: string, size: number, big = false): void {
    y -= Math.random() * 22 * this.u; // 여러 명이 같이 때려도 숫자가 한자리에 겹치지 않게
    const t = this.add.text(x + (Math.random() - 0.5) * 44 * this.u, y, text, {
      fontFamily: 'Pretendard, sans-serif', fontStyle: 'bold', fontSize: `${Math.round(size * this.u)}px`, color, stroke: '#2a1640', strokeThickness: Math.round(4 * this.u),
    }).setOrigin(0.5, 1).setDepth(25);
    if (big) t.setScale(1.5);
    this.tweens.add({ targets: t, y: y - 34 * this.u, scale: 1, duration: big ? 300 : 200, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: 420, duration: 260, onComplete: () => t.destroy() });
  }
  private say(text: string, color: number, sec: number): void {
    this.banner?.destroy();
    const t = (this.banner = this.add.text(this.W / 2, this.H * 0.45, text, {
      fontFamily: 'Pretendard, sans-serif', fontStyle: 'bold', fontSize: `${Math.round(30 * this.u)}px`, color: `#${color.toString(16).padStart(6, '0')}`, stroke: '#1b1240', strokeThickness: Math.round(6 * this.u),
    }).setOrigin(0.5).setDepth(40).setScale(0.6).setAlpha(0));
    this.tweens.add({ targets: t, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: sec * 1000, duration: 300, onComplete: () => { t.destroy(); if (this.banner === t) this.banner = null; } });
  }
  /** 기사 한 명의 한 방 */
  private strike(h: Hero, f: Foe, s: IdleState, dps: number, skill: boolean): void {
    const m = MOVES[h.elem ?? 'none'];
    const kind = skill ? m.skill : m.basic;
    h.rig.attack(kind);
    const hits = kind === 'combo' ? [0.1, 0.26, 0.42] : [skill ? 0.3 : m.hit];
    const crit = Math.random() < critChance(s);
    hits.forEach((at, i) => {
      this.time.delayedCall(at * 1000, () => {
        if (f.dying || !f.img.active) return;
        const tint = h.elem ? ELEM_TINT[h.elem] : 0xffffff;
        const y = f.img.y - f.h * (0.35 + Math.random() * 0.3);
        this.burst(f.img.x - f.h * 0.1, y, skill && h.elem ? `${h.elem}_burst` : h.elem ? `${h.elem}_slash` : 'slash', skill ? 0xffffff : tint, f.h * (skill ? 1.7 : 1.1), !skill);
        f.hurt = 0.16;
        if (i === 0) {
          const dmg = dps * m.gap * (skill ? 2.2 : 1) * (crit ? 1.5 : 1) * (0.9 + Math.random() * 0.2);
          this.float(`${fmt(Math.max(1, dmg))}${crit ? '!' : ''}`, f.img.x, f.img.y - f.h * 0.9, crit ? '#ffb23d' : '#ffffff', crit ? 21 : 15, crit);
          this.hooks.sfx(skill && h.elem ? `skill_${h.elem}` : crit ? 'crit' : 'hit');
        }
      });
    });
    if (skill && h.elem === 'water') {
      // 치유의 물줄기: 기사단 위에 회복
      for (const o of this.heroes) if (!o.down) this.burst(o.x, this.feetY - this.H * 0.16, 'water_heal', 0xffffff, this.H * 0.22, false);
    }
  }

  update(_t: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    const real = this.store.tick();
    const now = this.store.now();
    // 던전을 보여 주는 동안: 진짜 상태 대신 '그 층의 대장과 싸워 이기는 싸움' 을 그린다 (사냥은 뒤에서 그대로 이어진다)
    let s = real;
    const dg = this.dg;
    if (dg) {
      const stage = dg.lv % 20 === 0 ? dg.lv - 1 : dg.lv;
      const hp = 100;
      s = { ...real, stage, fight: dg.over ? null : { start: dg.start, end: dg.start + dg.len, win: true, why: 'win', hp, dps: hp / (Math.max(600, dg.len - 900) / 1000), stage, left: hp, my: 1, inc: 0, from: dg.start + 900, lim: B.dgSec, back: 0, backKills: 0 } };
      if (!dg.over && now >= dg.start + dg.len) {
        dg.over = true;
        if (this.foe) { this.burst(this.foe.img.x, this.foe.img.y - this.foe.h * 0.5, 'spark', 0xffffff, this.foe.h * 1.8); this.killFoe(s, this.foe, true); }
        this.hooks.sfx('monster_die');
        this.say('돌파!', 0xffe27a, 0.9);
        for (const h of this.heroes) h.rig.cheer(1.2);
        this.time.delayedCall(1100, () => { if (this.dg === dg) { this.dg = null; dg.done(); } });
      }
    }
    this.syncField(s);
    this.syncParty(s);
    if (!this.field || !this.heroes.length) return;
    this.syncPets(s);

    // 보스 싸움이 끝났다
    if (s.last && s.last.at !== this.lastFightAt) {
      this.lastFightAt = s.last.at;
      if (dg) { /* 던전을 보는 중에 끝난 보스 싸움: 따로 알리지 않는다 */ }
      else if (s.last.win) {
        this.say('승리!', 0xffe27a, 1.2);
        for (const h of this.heroes) h.rig.cheer(1.6);
        if (this.foe?.boss) this.killFoe(s, this.foe);
      } else {
        this.say(s.last.why === 'dead' ? '기사단이 쓰러졌어요' : '시간 초과', 0xff8a8a, 1.4);
        if (this.foe?.boss) this.killFoe(s, this.foe, true);
        // 쓰러져서 졌으면 모두 쓰러진 모습을 잠깐 보여 준다 (싸움이 짧으면 차례로 쓰러질 틈이 없다)
        if (s.last.why === 'dead') for (const h of this.heroes) { h.down = true; h.rig.dead = true; }
        this.revive = 1.6;
      }
    }
    if (this.revive > 0) {
      this.revive -= dt;
      if (this.revive <= 0) for (const h of this.heroes) { h.down = false; h.rig.dead = false; }
    }
    if (this.lastLevel >= 0 && s.level > this.lastLevel) {
      for (const h of this.heroes) { h.rig.cheer(1.2); this.burst(h.x, this.feetY - this.H * 0.2, 'star', 0xfff2a8, this.H * 0.3); }
      this.float(`Lv.${s.level}`, this.heroes[this.heroes.length - 1].x, this.feetY - this.H * 0.34, '#9fe8ff', 20, true);
      this.hooks.sfx('levelup');
    }
    this.lastLevel = s.level;
    if (!dg?.over) this.syncFoe(s);
    // 궁극기를 썼다 (대기 시각이 뒤로 갔다): 그 기사가 큰 기술을 쓴다
    if (this.lastUlt) {
      ELEM_ORDER.forEach((k, e) => {
        if (s.ult[e] <= this.lastUlt![e]) return;
        const h = this.heroes.find((x) => x.elem === k);
        if (!h || h.down) return;
        h.rig.attack(MOVES[k].skill);
        h.next = 0.6;
        const tx = this.foe && !this.foe.dying ? this.foe.img.x : this.W * 0.78;
        const size = this.H * 0.8;
        this.time.delayedCall(220, () => {
          this.burst(k === 'water' || k === 'earth' ? this.W * 0.33 : tx, this.feetY - size * 0.42, ULT_FX[k], 0xffffff, size, false);
          if (this.foe && !this.foe.dying) this.foe.hurt = 0.3;
          this.cameras.main.shake(240, 0.009);
        });
      });
    }
    this.lastUlt = s.ult.slice();
    this.lastTotal = s.total;

    // 진행: 걷기 ↔ 싸우기
    const rate = killRate(s);
    const walkPart = Math.min(B.walkSec * rate, 0.72);
    const fight = s.fight;
    const fighting = fight ? now - fight.start > 900 : s.acc >= walkPart;
    const approach = fight ? Math.min(1, (now - fight.start) / 900) : Math.min(1, s.acc / walkPart);
    const walking = !fighting && this.revive <= 0;
    const speed = this.W * 0.42;
    if (walking && !dg) {
      this.far.tilePositionX += (speed * 0.08 * dt) / this.far.tileScaleX;
      this.near.tilePositionX += (speed * 0.45 * dt) / this.near.tileScaleX;
      this.ground.tilePositionX += (speed * dt) / this.ground.tileScaleX;
    }
    this.placePets(now, walking && !dg);
    const f = this.foe;
    const foeX = this.W * (f?.boss ? 0.79 : 0.8);
    const dps = knightDps(s);
    const lead = leadElem(s);
    const foeElem = stageElem(s.stage);
    void lead; void foeElem; void STRONG; void isBoss;
    const fightLen = fight ? Math.max(1, fight.end - fight.start) : 1;
    const fightAt = fight ? Math.min(1, Math.max(0, (now - fight.start) / fightLen)) : 0;
    this.heroes.forEach((h, i) => {
      // 보스에게 지는 싸움: 앞에 선 기사부터 차례로 쓰러진다
      if (fight && !fight.win && fight.why === 'dead') {
        const n = this.heroes.length;
        const fallAt = (n - i) / n;
        if (fightAt >= fallAt * 0.98 && !h.down) { h.down = true; h.rig.dead = true; this.hooks.sfx('hurt'); }
      }
      h.rig.moving = walking && !h.down && !dg?.over;
      if (fighting && f && !f.dying && !h.down) {
        h.next -= dt;
        h.skillIn -= dt;
        if (h.next <= 0 && !h.rig.attacking) {
          const m = MOVES[h.elem ?? 'none'];
          const skill = !!h.elem && s.level >= B.jobLevel[0] && h.skillIn <= 0;
          if (skill) h.skillIn = 4.5 + Math.random() * 2.5;
          this.strike(h, f, s, dps[s.knights.length ? s.knights.indexOf(h.elem as Elem) : 0] ?? dps[0], skill);
          h.next = m.gap * (0.9 + Math.random() * 0.25);
        }
      }
      h.rig.step(dt);
    });

    if (f && !f.dying) {
      const bob = Math.sin(now / 260 + f.h) * 2.5 * this.u;
      let x = this.W * 1.28 + (foeX - this.W * 1.28) * approach;
      f.hurt = Math.max(0, f.hurt - dt);
      if (fighting) {
        f.nextAtk -= dt;
        if (f.atk < 0 && f.nextAtk <= 0) { f.atk = 0; f.nextAtk = (f.boss ? 1.5 : 2.2) + Math.random(); }
      }
      let pose = '';
      if (f.atk >= 0) {
        f.atk += dt;
        if (f.atk < 0.28) { pose = '_wind'; x += this.W * 0.02 * (f.atk / 0.28); }
        else if (f.atk < 0.5) {
          pose = '_hit';
          x -= this.W * 0.09 * Math.sin(((f.atk - 0.28) / 0.22) * Math.PI);
          if (f.atk - dt < 0.34 && f.atk >= 0.34) {
            const alive = this.heroes.filter((h) => !h.down);
            const t = alive[alive.length - 1];
            if (t) { t.rig.hurt(); if (f.boss) this.hooks.sfx('hit_heavy'); }
          }
        } else f.atk = -1;
      }
      if (f.hurt > 0) { pose = '_hurt'; x += this.W * 0.012; }
      const key = `mob:${f.id}${f.poses ? pose : ''}`;
      if (f.img.texture.key !== key && this.textures.exists(key)) {
        f.img.setTexture(key);
        // 자세 그림은 크기가 달라도 같은 배율로 그린다 (발이 같은 자리)
        f.img.setScale(f.h / Math.max(this.textures.get(`mob:${f.id}`).getSourceImage().height, 1));
      }
      // 맞을 때: 하얗게 덮지 않고 살짝 붉게만 (네 명이 계속 때리면 내내 하얀 덩어리로 보였다)
      if (f.hurt > 0.08) f.img.setTint(0xffb4b4); else f.img.clearTint();
      const squash = 1 + Math.sin(now / 300 + f.h) * 0.025;
      f.img.setPosition(x, this.feetY + (f.poses ? 0 : bob * 0.4));
      const base = f.h / Math.max(this.textures.get(`mob:${f.id}`).getSourceImage().height, 1);
      f.img.setScale(base / squash, base * squash);
    }

    // 체력 막대
    const g = this.bars;
    g.clear();
    const bar = (x: number, y: number, w: number, frac: number, color: number) => {
      const hgt = Math.max(4, 5 * this.u);
      g.fillStyle(0x1a1433, 0.85).fillRoundedRect(x - w / 2 - 1, y - 1, w + 2, hgt + 2, hgt / 2);
      if (frac > 0) g.fillStyle(color, 1).fillRoundedRect(x - w / 2, y, Math.max(hgt, w * frac), hgt, hgt / 2);
    };
    this.heroes.forEach((h, i) => {
      let hp = 1;
      if (fight) {
        const n = this.heroes.length;
        hp = fight.why === 'dead' ? Math.max(0, 1 - fightAt / ((n - i) / n)) : Math.max(0.25, 1 - fightAt * (fight.why === 'time' ? 0.6 : 0.45) * (i === n - 1 ? 1.2 : 0.8));
      }
      bar(h.x, this.feetY + h.rig.top - 10 * this.u, 46 * this.u, h.down ? 0 : hp, 0xff5d6c);
    });
    if (f && !f.dying && (fighting || approach > 0.6)) {
      // 보스: 마지막으로 다시 계산한 시각(from)의 남은 체력에서 줄어든다 (궁극기를 쓰면 한 번에 깎인다)
      const hp = fight ? Math.max(fight.win ? 0 : 0.03, (fight.left - (fight.dps * Math.max(0, now - fight.from)) / 1000) / fight.hp) : Math.max(0, 1 - (s.acc - walkPart) / (1 - walkPart));
      bar(Math.min(f.img.x, this.W - 62 * this.u), Math.max(f.img.y - f.h - 12 * this.u, this.H * 0.3), (f.boss ? 110 : 50) * this.u, Math.min(1, hp), f.boss ? 0xff8a3d : 0xff5d6c);
    }
    void this.partyBusy; void this.lastTotal;
  }
}

/** 전투 화면을 parent 안에 만든다 (parent 크기에 맞춰 그린다) */
export function createBattle(parent: HTMLElement, store: Store, hooks: BattleHooks): BattleApi {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const size = () => ({ w: Math.max(2, Math.round(parent.clientWidth * dpr)), h: Math.max(2, Math.round(parent.clientHeight * dpr)) });
  const first = size();
  const scene = new Battle(store, hooks);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: first.w,
    height: first.h,
    transparent: true,
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.NONE },
    render: { antialias: true, roundPixels: false },
    scene,
  });
  fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
  guardGl(game); // 휴대폰이 백그라운드에서 지운 그림(캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
  const fit = () => {
    const s = size();
    if (s.w !== game.scale.width || s.h !== game.scale.height) game.scale.resize(s.w, s.h);
    game.canvas.style.width = '100%';
    game.canvas.style.height = '100%';
  };
  new ResizeObserver(fit).observe(parent);
  game.events.once('ready', fit);
  return { dungeon: (kind, lv) => scene.playDungeon(kind, lv), skipDungeon: () => scene.skipDungeon() };
}
