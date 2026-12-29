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
import { CALM, Fx, type Bits } from './fx';

export interface BattleHooks {
  /** rate = 음높이 배율 (연타 · 되풀이가 똑같이 들리지 않게), vol = 음량 배율. 'syn:' 으로 시작하는 이름은 코드로 만드는 낮은 울림 (util/synth.ts) */
  sfx(name: string, rate?: number, vol?: number): void;
  /** 전리품이 튀어나왔다: 전투 화면 안의 자리(0~1) 와 개수 */
  loot?(fx: number, fy: number, n: number): void;
  /** 축하할 일: 보스 승리 · 레벨 업 · 새 지역 */
  cheer?(kind: 'win' | 'level' | 'region', text: string): void;
}
/** 전투 화면을 밖에서 움직이는 손잡이 */
export interface BattleApi {
  /** 던전 한 판을 보여 준다 (보여 주기만: 보상은 끝난 뒤에 부른 쪽이 받는다). 끝나면 풀린다 */
  dungeon(kind: number, lv: number): Promise<void>;
  skipDungeon(): void;
}
interface DungeonRun { kind: number; lv: number; start: number; len: number; over: boolean; done: () => void }
/** 던전 배경은 지역 배경(1~6) 뒤 번호 */
/** 전투 화면 글자: 화면과 같은 주아 (src/skin/skin.css) */
const F_UI = 'Jua, "Jua Rest", "HS Sym", Pretendard, sans-serif';
const DG_FIELD = 7;
/** 날아다니는 펫 (나머지는 걷는다): 천사 · 주작 · 청룡 · 악마 */
const PET_FLY = [true, false, false, true, true, true];
interface Pet { img: Phaser.GameObjects.Image; i: number; fly: boolean; slot: number }
/** 처음에 받는 효과 그림: 어느 기사단에나 쓰는 것. 원소마다의 것은 지금 기사단의 원소만 (FX_ELEM), 나머지는 쓰일 때 받는다 (fxReady) */
const FX_COMMON = ['rune_circle', 'slash', 'spark', 'star', 'crit', 'ring', 'water_heal', 'smoke'];
const FX_ELEM = ['pillar', 'ring', 'slash', 'burst', 'bolt'];
/** 궁극기 효과 그림 */
const ULT_FX: Record<Elem, string> = { fire: 'ult_phoenix', water: 'ult_deluge', wind: 'ult_tempest', earth: 'ult_gaia' };
/** 기술이 맞았을 때 몬스터 위에 잠깐 뜨는 표시 그림 (art/show): 화상 · 둔화 · 기절 · 도발. 보이기만 한다 — 규칙에는 그런 효과가 없다 */
const ST_MARK: Record<Elem, string> = { fire: 'st_burn', water: 'st_slow', wind: 'st_stun', earth: 'st_taunt' };
const ELEM_ORDER: readonly Elem[] = ['fire', 'water', 'wind', 'earth'];
const ELEM_TINT: Record<Elem, number> = { fire: 0xff7a3d, water: 0x5fb4ff, wind: 0x7de08a, earth: 0xd9a25a };
/** 기술 피해 숫자 색 (원소의 옅은 색) */
const ELEM_TEXT: Record<Elem, string> = { fire: '#ffc08a', water: '#a8dcff', wind: '#b8f5c0', earth: '#f0d09a' };
/**
 * 원소마다 다른 타격: 기본 공격이 날려 보내는 것(그림 · 화면 높이에 대한 크기 · 나는 시간 · 포물선) 과 꼬리 색, 맞았을 때 튀는 알갱이.
 * 불 = 피어오르는 불티, 물 = 튀었다 떨어지는 물방울, 바람 = 뻗는 바람결, 땅 = 떨어지는 돌 조각.
 */
const ELEM_FX: Record<Elem | 'none', { shot: string; size: number; ms: number; arc: number; trail: number; bit: Pick<Bits, 'tex' | 'mode' | 'tint'> }> = {
  fire: { shot: 'fire_slash', size: 0.15, ms: 100, arc: 0, trail: 0xff9a3d, bit: { mode: 'up', tint: 0xffa040 } },
  water: { shot: 'water_bolt', size: 0.24, ms: 110, arc: 0, trail: 0x8fd0ff, bit: { mode: 'fall', tint: 0x9fdcff } },
  wind: { shot: 'wind_slash', size: 0.12, ms: 85, arc: 0, trail: 0xb8ffd0, bit: { tex: 'streak', mode: 'line', tint: 0xb8ffd0 } },
  earth: { shot: 'earth_bolt', size: 0.2, ms: 150, arc: 0.07, trail: 0xe2b877, bit: { tex: 'shard', mode: 'fall', tint: 0xc79a5a } },
  none: { shot: 'slash', size: 0.12, ms: 100, arc: 0, trail: 0xffffff, bit: { mode: 'out', tint: 0xffffff } },
};
/** 기본 공격 · 기술 동작 */
const MOVES: Record<Elem | 'none', { basic: AttackKind; skill: AttackKind; gap: number; hit: number }> = {
  fire: { basic: 'slash', skill: 'slam', gap: 0.85, hit: 0.13 },
  water: { basic: 'thrust', skill: 'cast', gap: 0.95, hit: 0.17 },
  wind: { basic: 'combo', skill: 'spin', gap: 0.75, hit: 0.12 },
  earth: { basic: 'slam', skill: 'slam', gap: 1.1, hit: 0.28 },
  none: { basic: 'slash', skill: 'slash', gap: 0.9, hit: 0.13 },
};
/** 떠다니는 것 (지역 1~6 · 던전 7~9): 색 · 빛나는가 · 옆/위아래 속도(화면 높이/초) · 크기 · 개수 */
const AMBIENT: Record<number, { tint: number[]; add: boolean; vx: [number, number]; vy: [number, number]; size: [number, number]; n: number }> = {
  1: { tint: [0xffc4dc, 0xffffff, 0xc8f59a], add: false, vx: [-0.06, -0.02], vy: [0.02, 0.06], size: [0.012, 0.022], n: 14 },
  2: { tint: [0xfff59a, 0xc8ff8a], add: true, vx: [-0.02, 0.02], vy: [-0.03, 0.01], size: [0.014, 0.026], n: 16 },
  3: { tint: [0x8fd8ff, 0xc9b8ff], add: true, vx: [-0.01, 0.01], vy: [-0.025, -0.005], size: [0.012, 0.024], n: 16 },
  4: { tint: [0xffe2a8, 0xf5c77a], add: false, vx: [-0.22, -0.1], vy: [-0.01, 0.02], size: [0.008, 0.016], n: 18 },
  5: { tint: [0xffffff, 0xdff3ff], add: false, vx: [-0.05, -0.01], vy: [0.06, 0.13], size: [0.01, 0.022], n: 24 },
  6: { tint: [0xff9a3d, 0xffd36a, 0xff5a2a], add: true, vx: [-0.02, 0.02], vy: [-0.14, -0.05], size: [0.01, 0.022], n: 22 },
  7: { tint: [0xffe27a, 0xffffff], add: true, vx: [-0.01, 0.01], vy: [-0.02, 0.02], size: [0.012, 0.026], n: 20 },
  8: { tint: [0x8affc8, 0xc8ff8a], add: true, vx: [-0.02, 0.02], vy: [-0.04, -0.01], size: [0.012, 0.026], n: 20 },
  9: { tint: [0xff9a3d, 0xffd36a], add: true, vx: [-0.02, 0.02], vy: [-0.12, -0.04], size: [0.01, 0.02], n: 18 },
};
interface Mote { img: Phaser.GameObjects.Image; vx: number; vy: number; age: number; life: number; ph: number }
/** 기사들의 혼잣말 */
const TALK = {
  walk: ['가자!', '다음은 어디지?', '배고파…', '오늘도 힘내자', '발이 가볍네', '♪'],
  fight: ['받아라!', '이얍!', '물러서지 마!', '하나 더!'],
  boss: ['조심해!', '함께 간다!', '지지 않아!', '버텨!'],
};
/** off = 제자리에서 벗어난 거리 (움츠렸다 내딛고 돌아온다), hitIn = 이번 공격이 닿기까지 남은 시간, lunge = 닿는 순간 내딛는 거리, swings = 휘두른 횟수 (베는 각도를 번갈아 바꾼다) */
interface Hero { rig: KnightRig; elem: Elem | null; next: number; skillIn: number; x: number; down: boolean; off: number; hitIn: number; lunge: number; swings: number }
/** push = 맞고 밀린 거리 (곧 돌아온다), flash = 하얗게 번쩍이는 남은 시간, by = 마지막으로 때린 기사의 원소 (쓰러질 때 그 색으로 터진다), sq · sqT = 맞고 눌렸다 튕기는 세기와 그 뒤 흐른 시간 */
interface Foe { img: Phaser.GameObjects.Image; id: string; boss: boolean; poses: boolean; h: number; hurt: number; atk: number; nextAtk: number; serial: string; dying: boolean; push: number; flash: number; by: Elem | null; sq: number; sqT: number }
/**
 * 타격의 세기 단계: 기본 공격 < 치명타 < 기술 < 궁극기 < 대장 막타.
 * stop = 멈칫(초; 기본 공격은 걸지 않는다), shake = 흔들림 [ms, 세기], push = 밀림(화면 폭에 대한 비율), flash = 하얗게 번쩍(초), sq = 눌림.
 * 보이는 것만 바꾼다 — 규칙의 피해 · 속도와는 상관없다.
 */
const HIT = {
  basic: { stop: 0, shake: [0, 0], push: 0.012, flash: 0, sq: 0.07 },
  crit: { stop: 0.07, shake: [120, 0.006], push: 0.03, flash: 0.08, sq: 0.18 },
  skill: { stop: 0.09, shake: [160, 0.008], push: 0.04, flash: 0.08, sq: 0.22 },
  ult: { stop: 0.12, shake: [460, 0.017], push: 0.07, flash: 0.11, sq: 0.28 },
} as const;
/** 작은 멈칫(치명타 · 처치)끼리는 이만큼 띄운다 (ms): 넷이 잇달아 치명타를 내도 화면이 내내 끊기지 않게 */
const STOP_GAP = 380;
/** 한꺼번에 떠 있는 피해 숫자 상한 (넘으면 작은 숫자부터 건너뛴다) */
const TEXT_MAX = 14;

class Battle extends Phaser.Scene {
  private far!: Phaser.GameObjects.TileSprite;
  private near!: Phaser.GameObjects.TileSprite;
  private ground!: Phaser.GameObjects.TileSprite;
  private bars!: Phaser.GameObjects.Graphics;
  private fx!: Fx;
  /** 궁극기 때 배경을 잠깐 어둡게 덮는 막 (하나를 돌려 쓴다) */
  private veil!: Phaser.GameObjects.Rectangle;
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
  private motes: Mote[] = [];
  private moteField = 0;
  private stop = 0;
  /** 마지막으로 멈칫한 때 (performance.now) */
  private stopAt = -1e9;
  /** 대장 막타 뒤의 느린 화면이 남은 시간 (초) */
  private slow = 0;
  /** 대장 막타 뒤 흐른 시간 (초; 화면이 당겨졌다 돌아온다). 음수 = 없음 */
  private fin = -1;
  /** 피해 숫자: 다 쓴 글자를 돌려 쓴다 */
  private texts: Phaser.GameObjects.Text[] = [];
  private textLive = 0;
  private lane = 0;
  private talkIn = 5;
  private lastStage = -1;
  private W = 0;
  private H = 0;
  private u = 1;

  constructor(private store: Store, private hooks: BattleHooks) { super('battle'); }

  preload(): void {
    // 전에는 효과 그림 28장을 첫 장면 앞에 다 받았다. 지금 기사단이 쓰는 것만 먼저, 나머지 (새 기사 · 궁극기 · 보스 폭발) 는 쓰일 때
    const want = new Set(FX_COMMON);
    for (const k of this.store.cur.knights) for (const f of FX_ELEM) want.add(`${k}_${f}`);
    for (const f of want) this.load.image(`fx:${f}`, art(`fx/${f}.webp`));
  }
  /** 효과 그림이 준비됐는가. 아니면 받기 시작하고, 이번 한 번은 그 효과 없이 지나간다 */
  private fxReady(fx: string): boolean { return this.ready(`fx:${fx}`, art(`fx/${fx}.webp`)); }
  /** 첫 장면을 막지 않고 뒤에서 받아 둔다: 기사단 원소의 효과 · 궁극기 그림 (누른 순간에 없으면 안 되므로), 보스가 터질 때의 불꽃 */
  private warmFx(elems: (Elem | null)[]): void {
    for (const k of elems) { if (!k) { this.fxReady('water_pillar'); continue; } for (const f of FX_ELEM) this.fxReady(`${k}_${f}`); this.fxReady(ULT_FX[k]); this.ready(`show:${ST_MARK[k]}`, art(`show/${ST_MARK[k]}.webp`)); }
    this.fxReady('fire_burst');
  }
  create(): void {
    this.far = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(0);
    this.near = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(1);
    this.ground = this.add.tileSprite(0, 0, 8, 8, '__DEFAULT').setOrigin(0, 0).setDepth(2);
    for (const t of [this.far, this.near, this.ground]) t.setVisible(false);
    this.bars = this.add.graphics().setDepth(30);
    this.fx = new Fx(this);
    this.veil = this.add.rectangle(0, 0, 8, 8, 0x0a0820, 1).setOrigin(0, 0).setDepth(6).setAlpha(0).setVisible(false);
    this.scale.on('resize', () => this.layout());
    this.layout();
    this.lastFightAt = this.store.cur.last?.at ?? 0;
  }
  private layout(): void {
    this.W = this.scale.width;
    this.H = this.scale.height;
    this.u = this.H / 420;
    this.fx.u = this.u;
    this.veil.setSize(this.W, this.H);
    this.fitField();
    this.placeHeroes();
  }
  private get feetY(): number { return this.H * 0.79; }
  private fitField(): void {
    if (!this.field) return;
    const { W, H } = this;
    const fit = (t: Phaser.GameObjects.TileSprite, key: string, top: number, h: number, minW = 0) => {
      const src = this.textures.get(key).getSourceImage();
      const k = Math.max(h / (src.height - 2), minW / src.width);
      t.setPosition(0, top).setSize(W, h).setTileScale(k).setVisible(true);
      // 위아래를 똑같이, 적어도 한 줄씩은 자른다: 맨 끝 줄에는 반대쪽 끝이 번져 옅은 가로선이 보인다
      t.tilePositionY = (src.height - h / k) / 2;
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
    // 먼 풍경 한 장은 화면보다 해의 폭만큼 더 넓게 둔다: 좁으면 되풀이되어 해가 둘로 보인다
    fit(this.far, `field:${this.field}_far`, 0, H * 0.86, W * 1.16);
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
    this.warmFx(want.map((w) => w.elem));
    for (const h of this.heroes) h.rig.destroy();
    this.heroes = order.map((i, n) => {
      cutRigTexture(this, want[i].key);
      const rig = new KnightRig(this, want[i].key, want[i].look);
      this.add.existing(rig);
      rig.setDepth(10 + n);
      return { rig, elem: want[i].elem, next: 0.2 + n * 0.19, skillIn: 2.5 + n * 1.3, x: 0, down: false, off: 0, hitIn: 0, lunge: 0, swings: n };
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
    this.foe = { img, id: w.id, boss: w.boss, poses: keys.length > 1, h, hurt: 0, atk: -1, nextAtk: 1.2, serial: w.serial, dying: false, push: 0, flash: 0, by: null, sq: 0, sqT: 0 };
    if (w.boss) {
      this.hooks.sfx('boss_appear');
      // 대장 등장: 붉게 번쩍, 바닥에 마법진, 화면이 훅 당겨진다
      this.glare(260, 120, 20, 40);
      this.punch(0, 260, 0.006);
      this.shock(this.W * 0.79, this.feetY + this.H * 0.02, 'rune_circle', 0xff7a7a, h * 2.6);
      this.fx.gather(this.W * 0.79, this.feetY - h * 0.5, 0xff7a7a, 12, h * 1.1, 360);
      if (!CALM) this.tweens.add({ targets: this.cameras.main, zoom: 1.07, duration: 150, yoyo: true, ease: 'Sine.easeOut' });
      this.say(this.dg ? `${DUNGEON_NAME[this.dg.kind]} ${this.dg.lv}층` : `⚔ ${isRegionBoss(s.fight!.stage) ? REGIONS[regionIndex(s.fight!.stage)].bossName : '대장 등장'}`, 0xffd766, 1.4);
    }
  }
  /** quiet = 조용히 사라진다 (졌을 때 · 던전에 들어갈 때). show = 터지는 연출만, 골드 · 전리품 없이 (던전 돌파: 보상은 끝난 뒤에 따로 받는다) */
  private killFoe(s: IdleState, f: Foe, quiet = false, show = false): void {
    f.dying = true;
    const { img } = f;
    if (!quiet) {
      const cy = img.y - f.h * 0.5;
      const c = f.by ? ELEM_TINT[f.by] : 0xffe27a;
      this.burst(img.x, cy, 'spark', 0xffffff, f.h * (f.boss ? 2.2 : 1.6));
      this.spray(img.x, cy, 0xffe27a, f.boss ? 26 : 9, f.h * (f.boss ? 1.5 : 1.1));
      this.shock(img.x, img.y, 'ring', 0xfff2c0, f.h * (f.boss ? 3.2 : 1.8));
      // 마지막으로 때린 원소의 색으로 터지고, 속도선이 뻗고, 연기가 남는다
      this.fx.bits(img.x, cy, { ...ELEM_FX[f.by ?? 'none'].bit, tint: c, n: f.boss ? 14 : 6, power: f.h * (f.boss ? 1.3 : 0.95) });
      this.fx.bits(img.x, cy, { tex: 'streak', mode: 'line', tint: 0xfff2c0, n: f.boss ? 16 : 7, power: f.h * (f.boss ? 1.9 : 1.2), size: f.boss ? 1.5 : 1 });
      if (this.fxReady('ring')) this.fx.ring('fx:ring', img.x, cy, c, f.h * (f.boss ? 3 : 1.7), false, 360);
      if (this.fxReady('smoke')) this.fx.puff(img.x, img.y - f.h * 0.3, 0xffffff, f.h * (f.boss ? 1.5 : 1.1));
      // 마지막 한 칼: 몸을 가로지르는 베인 자국 (대장은 엇갈린 두 줄), 바닥에 튀었다 떨어지는 금빛 조각
      const rot = Math.random() < 0.5 ? -0.6 : 0.6;
      this.fx.claw(img.x, cy, 0xffffff, f.h * (f.boss ? 2.4 : 1.7), 1, rot);
      if (f.boss) this.fx.claw(img.x, cy, c, f.h * 2.4, 1, -rot);
      this.fx.bits(img.x, cy, { tex: 'shard', mode: 'fall', tint: 0xffd766, n: f.boss ? 10 : 4, power: f.h * (f.boss ? 1.2 : 0.9) });
      if (f.boss) this.finisher();
      if (!show) {
        this.float(`+${fmt(killGold(s) * (f.boss ? B.bossReward : 1))}`, img.x, img.y - f.h * 1.05, '#ffe27a', f.boss ? 24 : 17, f.boss);
        // 처치 소리는 조금씩 다른 높이로. 대장 막타에는 낮게 깔리는 울림을 겹친다
        if (f.boss) { this.hooks.sfx('monster_die'); this.hooks.sfx('syn:boom'); } else this.hooks.sfx('kill_pop', 0.92 + Math.random() * 0.2);
        this.hooks.loot?.(Math.min(0.92, img.x / this.W), cy / this.H, f.boss ? 14 : 3);
      }
      if (f.boss) {
        // 대장: 연달아 터지고 화면이 하얗게 번쩍
        if (!show) { this.punch(0.11, 420, 0.014); this.glare(220, 255, 244, 200); }
        const x = img.x;
        const h = f.h;
        for (let i = 1; i <= 4; i++) this.time.delayedCall(i * 110, () => {
          const ox = (Math.random() - 0.5) * h * 0.9;
          const oy = (Math.random() - 0.5) * h * 0.7;
          this.burst(x + ox, cy + oy, i % 2 ? 'fire_burst' : 'star', 0xffffff, h * 1.3, i % 2 === 0);
          this.spray(x + ox, cy + oy, 0xffb23d, 8, h);
          if (i % 2 && this.fxReady('smoke')) this.fx.puff(x + ox, cy + oy, 0xffe0c0, h * 0.9);
          if (i === 4 && this.fxReady('ring')) this.fx.ring('fx:ring', x, cy, 0xffffff, h * 4.2, false, 520);
        });
      }
    }
    // 맞고 뒤로 튕겨 나가며 사라진다
    if (quiet) this.tweens.add({ targets: img, alpha: 0, scaleX: img.scaleX * 1.18, scaleY: img.scaleY * 0.8, y: img.y - 6 * this.u, duration: 180, onComplete: () => img.destroy() });
    else {
      img.setTintFill(0xffffff);
      this.time.delayedCall(60, () => { if (img.active) img.clearTint(); });
      if (f.boss) this.tweens.add({ targets: img, x: img.x + this.W * 0.06, y: img.y - this.H * 0.02, angle: 8, alpha: 0, scaleX: img.scaleX * 1.3, scaleY: img.scaleY * 1.3, duration: 620, ease: 'Cubic.easeOut', onComplete: () => img.destroy() });
      else {
        // 얻어맞아 뒤로 튕겨 오른 뒤 빙글 돌며 떨어진다 (칠 때마다 높이 · 도는 쪽이 조금씩 다르다)
        const far = 0.17 + Math.random() * 0.09;
        this.tweens.add({
          targets: img, duration: 400, onComplete: () => img.destroy(),
          props: {
            x: { value: img.x + this.W * far, ease: 'Cubic.easeOut' },
            y: { value: img.y + this.H * 0.03, ease: 'Back.easeIn', easeParams: [4 + Math.random() * 3] },
            angle: { value: (Math.random() < 0.75 ? 1 : -1) * (60 + Math.random() * 70), ease: 'Linear' },
            scaleX: { value: img.scaleX * 0.75, ease: 'Linear' },
            scaleY: { value: img.scaleY * 0.75, ease: 'Linear' },
            alpha: { value: 0, ease: 'Expo.easeIn' },
          },
        });
      }
    }
    if (this.foe === f) this.foe = null;
  }

  // ---------- 떠다니는 것 ----------
  private syncMotes(dt: number): void {
    const a = AMBIENT[this.field];
    if (!a) return;
    if (this.moteField !== this.field) {
      for (const m of this.motes) m.img.destroy();
      this.motes = [];
      this.moteField = this.field;
      for (let i = 0; i < a.n; i++) {
        const img = this.add.image(0, 0, 'glow').setDepth(i % 3 === 0 ? 19 : 3);
        if (a.add) img.setBlendMode(Phaser.BlendModes.ADD);
        const m: Mote = { img, vx: 0, vy: 0, age: 0, life: 0, ph: Math.random() * 6 };
        this.motes.push(m);
        this.spawnMote(m, true);
      }
    }
    for (const m of this.motes) {
      m.age += dt;
      if (m.age >= m.life) this.spawnMote(m, false);
      const t = m.age / m.life;
      m.img.x += (m.vx * this.H + Math.sin(m.age * 1.7 + m.ph) * 6 * this.u) * dt;
      m.img.y += m.vy * this.H * dt;
      m.img.setAlpha(Math.sin(Math.PI * t) * (a.add ? 0.85 + Math.sin(m.age * 5 + m.ph) * 0.15 : 0.8));
    }
  }
  private spawnMote(m: Mote, first: boolean): void {
    const a = AMBIENT[this.field];
    const r = (p: [number, number]) => p[0] + Math.random() * (p[1] - p[0]);
    m.vx = r(a.vx);
    m.vy = r(a.vy);
    m.life = 3 + Math.random() * 4;
    m.age = first ? Math.random() * m.life : 0;
    m.img.setPosition(Math.random() * this.W * 1.1, this.H * (0.12 + Math.random() * 0.72));
    m.img.setTint(a.tint[Math.floor(Math.random() * a.tint.length)]);
    m.img.setScale((r(a.size) * this.H) / 32 * 2).setAlpha(0);
  }

  // ---------- 혼잣말 ----------
  private talk(h: Hero, text: string): void {
    const pad = 6 * this.u;
    const t = this.add.text(0, 0, text, { fontFamily: F_UI, fontSize: `${Math.round(13 * this.u)}px`, color: '#3b2a14' }).setOrigin(0.5);
    const w = t.width + pad * 2.4;
    const hh = t.height + pad * 1.4;
    const g = this.add.graphics();
    g.fillStyle(0xfffaf0, 0.96).fillRoundedRect(-w / 2, -hh / 2, w, hh, hh / 2);
    g.fillTriangle(-5 * this.u, hh / 2 - 1, 5 * this.u, hh / 2 - 1, 0, hh / 2 + 7 * this.u);
    const c = this.add.container(Math.max(w / 2 + 4, h.x), this.feetY + h.rig.top - 26 * this.u, [g, t]).setDepth(26).setScale(0.3).setAlpha(0);
    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 180, ease: 'Back.easeOut' });
    this.tweens.add({ targets: c, alpha: 0, y: c.y - 8 * this.u, delay: 1500, duration: 260, onComplete: () => c.destroy() });
  }

  // ---------- 효과 ----------
  /** 불꽃이 사방으로 튄다 */
  private spray(x: number, y: number, tint: number, n: number, power: number): void {
    this.fx.bits(x, y, { tint, n, power });
  }
  /** 퍼지는 충격 고리 (바닥에 눕힌 모양) */
  private shock(x: number, y: number, fx: string, tint: number, size: number): void {
    if (this.fxReady(fx)) this.fx.ring(`fx:${fx}`, x, y, tint, size);
  }
  /** 솟는 기둥 */
  private pillar(x: number, fx: string, h: number): void {
    if (this.fxReady(fx)) this.fx.pillar(`fx:${fx}`, x, this.feetY + this.H * 0.03, h);
  }
  /** 화면이 멈칫 + 흔들 ('움직임 줄이기' 에서는 하지 않는다) */
  private punch(stop: number, ms: number, power: number): void {
    if (CALM) return;
    this.freeze(stop);
    // 큰 흔들림은 이미 흔들리는 중이어도 새로 건다 (작은 것은 겹치면 넘어간다)
    if (ms > 0) this.cameras.main.shake(ms, power, power >= 0.012);
  }
  /** 멈칫만. 0.1초보다 짧은 것은 STOP_GAP 안에 다시 걸리지 않는다: 화면의 공격 박자가 늘어지지 않게 */
  private freeze(sec: number): void {
    if (CALM || sec <= 0) return;
    const t = performance.now();
    if (sec < 0.1 && t - this.stopAt < STOP_GAP) return;
    this.stopAt = t;
    this.stop = Math.max(this.stop, sec);
  }
  /** 대장 막타: 멈칫 → 느린 화면 한 박자 + 화면이 대장 쪽으로 당겨졌다 돌아온다 + 진동 (큰 순간에만) */
  private finisher(): void {
    if (CALM) return;
    this.stop = Math.max(this.stop, 0.11);
    this.stopAt = performance.now();
    this.slow = 0.42;
    this.fin = 0;
    try { if (!document.hidden) navigator.vibrate?.([24, 50, 70]); } catch { /* 진동이 없는 기기 */ }
  }
  /** 화면이 한 색으로 번쩍 ('움직임 줄이기' 에서는 하지 않는다) */
  private glare(ms: number, r: number, g: number, b: number): void {
    if (!CALM) this.cameras.main.flash(ms, r, g, b);
  }
  private burst(x: number, y: number, fx: string, tint: number, size: number, add = true, spin = 0, ms = 240): void {
    if (this.fxReady(fx)) this.fx.burst(`fx:${fx}`, x, y, tint, size, add, spin, ms);
  }
  /** 기술 표시: 몬스터 머리 옆에 통 튀어나왔다가 떠오르며 사라진다. 그림을 아직 못 받았으면 이번은 건너뛴다 */
  private mark(f: Foe, k: Elem): void {
    const key = `show:${ST_MARK[k]}`;
    if (!this.ready(key, art(`show/${ST_MARK[k]}.webp`))) return;
    const size = Math.max(this.H * 0.07, Math.min(f.h * 0.42, this.H * 0.13));
    const img = this.fx.take(key, f.img.x - f.h * 0.32, f.img.y - f.h * 1.02, 22);
    if (!img) return;
    const s = size / 96;
    img.setScale(s * 0.3);
    this.tweens.add({ targets: img, scaleX: s, scaleY: s, duration: 170, ease: 'Back.easeOut' });
    this.fx.go(img, { y: img.y - size * 0.5, alpha: 0, delay: 650, duration: 300, ease: 'Sine.easeIn' });
  }
  /** 맞은 몬스터: 밀리고 (대장은 절반) 세게 맞았으면 하얗게 번쩍, 눌렸다가 튕겨 돌아온다 (sq) */
  private knock(f: Foe, push: number, flash = 0, sq = 0): void {
    f.push = Math.max(f.push, this.W * push * (f.boss ? 0.5 : 1));
    if (CALM) return;
    f.flash = Math.max(f.flash, flash);
    const left = f.sq * Math.exp(-f.sqT * 9);
    if (sq >= left) { f.sq = sq * (f.boss ? 0.6 : 1); f.sqT = 0; }
  }
  /** 떠오르는 숫자. crit = 치명타: 더 굵은 붉은 테두리로 크게 튀어나와 기울었다가 바로 선다 */
  private float(text: string, x: number, y: number, color: string, size: number, big = false, hold = 420, crit = false): void {
    if (this.textLive >= TEXT_MAX && !big) return;
    // 여러 명이 같이 때려도 숫자가 한자리에 겹치지 않게: 다섯 줄을 차례로 돌아가며 쓴다 (옆으로 · 위아래로 어긋난다)
    const lane = (this.lane = (this.lane + 1) % 5);
    x += ((lane * 2) % 5 - 2) * 15 * this.u + (Math.random() - 0.5) * 8 * this.u;
    y -= (lane % 2) * 15 * this.u + Math.random() * 6 * this.u;
    // 글자는 만들고 버리지 않고 돌려 쓴다 (글자 하나가 캔버스 하나다)
    const t = this.texts.pop() ?? this.add.text(0, 0, '', { fontFamily: F_UI }).setOrigin(0.5, 1);
    this.textLive++;
    t.style.setStyle({ fontFamily: F_UI, fontSize: `${Math.round(size * this.u)}px`, color, stroke: crit ? '#8a1408' : '#3a2208', strokeThickness: Math.round((crit ? 6 : 4) * this.u) }, false);
    if (t.text === text) t.updateText(); else t.setText(text);
    // 화면 끝의 몬스터 위에서도 숫자가 잘리지 않게 안쪽으로 당긴다 (크게 튀어나올 때도, 제 크기로 돌아온 뒤에도)
    const at = x, fit = (scale: number): number => { const half = (t.width * scale) / 2 + 4; return half * 2 >= this.W ? this.W / 2 : Math.min(this.W - half, Math.max(half, at)); };
    const from = CALM ? 1 : big ? (crit ? 2.2 : 1.55) : 0.55;
    x = fit(1);
    t.setPosition(fit(from), y).setDepth(crit ? 26 : 25).setAlpha(1).setAngle(0).setVisible(true);
    // 작게 튀어나와 제 크기로 (살짝 넘쳤다 돌아온다). 치명타 · 기술은 크게 튀어나와 줄어든다
    t.setScale(from);
    if (crit && !CALM) t.setAngle(Math.random() < 0.5 ? -10 : 10);
    this.tweens.add({ targets: t, x, y: y - (crit ? 44 : 34) * this.u, scale: 1, angle: 0, duration: big ? 300 : 220, ease: 'Back.easeOut' });
    // 치명타: 자리를 잡은 뒤 부르르 떤다
    if (crit && !CALM) this.tweens.add({ targets: t, x: x + 3.5 * this.u, delay: 300, duration: 38, yoyo: true, repeat: 2, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: crit ? hold + 180 : hold, duration: 260, onComplete: () => {
      this.textLive--;
      t.setVisible(false);
      if (this.texts.length < TEXT_MAX) this.texts.push(t); else t.destroy();
    } });
  }
  private say(text: string, color: number, sec: number): void {
    this.banner?.destroy();
    // 작은 폰에서는 위쪽 스테이지 칸 · 던전 띠 (화면 위에서 102px 까지) 에 가리지 않게 그 아래에
    const css = this.H / (this.game.canvas.clientHeight || this.H);
    const t = (this.banner = this.add.text(this.W / 2, Math.max(this.H * 0.45, 104 * css + 20 * this.u), text, {
      fontFamily: F_UI, fontSize: `${Math.round(30 * this.u)}px`, color: `#${color.toString(16).padStart(6, '0')}`, stroke: '#3a2208', strokeThickness: Math.round(6 * this.u),
    }).setOrigin(0.5).setDepth(40).setScale(0.6).setAlpha(0));
    this.tweens.add({ targets: t, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: sec * 1000, duration: 300, onComplete: () => { t.destroy(); if (this.banner === t) this.banner = null; } });
  }
  /** 기사가 무기를 휘두르는 자리 (날려 보내는 것이 여기서 나간다) */
  private muzzle(h: Hero): { x: number; y: number } { return { x: h.x + this.W * 0.045, y: this.feetY + h.rig.top * 0.52 }; }
  /** 기술을 쓰는 동안: 기사 발밑에 원소 마법진, 몸에 빛이 모인다 */
  private charge(h: Hero, k: Elem): void {
    this.shock(h.x, this.feetY + this.H * 0.02, 'rune_circle', ELEM_TINT[k], this.W * 0.34);
    this.fx.gather(h.x, this.feetY + h.rig.top * 0.5, ELEM_TINT[k], 7, this.H * 0.11, 240);
  }
  /** 기술이 맞기 전에 날아가는 것 (원소마다 다르다). at = 맞는 때(초) */
  private skillShot(h: Hero, f: Foe, k: Elem, at: number): void {
    const { H, W } = this;
    const m = this.muzzle(h);
    const later = (sec: number, fn: () => void) => this.time.delayedCall(Math.max(0, sec) * 1000, () => { if (!f.dying && f.img.active) fn(); });
    const ty = () => f.img.y - f.h * 0.5;
    if (k === 'fire') {
      // 큰 불덩이가 포물선으로
      later(at - 0.19, () => { if (this.fxReady('fire_bolt')) this.fx.shot(m.x, m.y - H * 0.03, f.img.x - f.h * 0.15, ty(), { key: 'fx:fire_bolt', size: H * 0.3, ms: 190, arc: H * 0.09, trail: 0xff9a3d }); });
    } else if (k === 'water') {
      // 물화살 셋이 잇달아
      [0, 1, 2].forEach((i) => later(at - 0.2 + i * 0.04, () => {
        if (this.fxReady('water_bolt')) this.fx.shot(m.x, m.y + (i - 1) * H * 0.045, f.img.x - f.h * 0.15, ty() + (i - 1) * f.h * 0.22, { key: 'fx:water_bolt', size: H * 0.26, ms: 120, trail: 0x8fd0ff });
      }));
    } else if (k === 'wind') {
      // 회오리가 바닥을 타고 달려간다
      later(at - 0.25, () => {
        if (!this.fxReady('wind_pillar')) return;
        const foot = this.feetY + H * 0.01 - H * 0.11;
        this.fx.shot(h.x + W * 0.05, foot, f.img.x - f.h * 0.2, foot, { key: 'fx:wind_pillar', size: H * 0.22, ms: 250, trail: 0xb8ffd0, spin: 0.0001, add: true });
      });
    } else {
      // 땅에서 돌 가시가 차례로 솟으며 다가간다
      [0, 1, 2].forEach((i) => later(at - 0.22 + i * 0.07, () => {
        const x = h.x + W * 0.07 + (f.img.x - f.h * 0.35 - h.x - W * 0.07) * ((i + 0.6) / 3.2);
        if (this.fxReady('earth_pillar')) this.fx.pillar('fx:earth_pillar', x, this.feetY + H * 0.03, H * (0.13 + i * 0.045), false);
        this.fx.bits(x, this.feetY, { tex: 'shard', mode: 'fall', tint: 0xc79a5a, n: 3, power: H * 0.07 });
      }));
    }
  }
  /** 기술이 맞은 자리: 원소마다 다른 마무리 */
  private skillHit(f: Foe, k: Elem, y: number): void {
    const { H } = this;
    const x = f.img.x;
    const c = ELEM_TINT[k];
    if (k === 'fire') {
      // 불기둥이 솟고 불티가 피어오른다
      this.pillar(x, 'fire_pillar', f.h * 1.7);
      this.fx.bits(x, f.img.y - f.h * 0.2, { mode: 'up', tint: 0xffa040, n: 12, power: f.h * 1.1, size: 1.2 });
      this.fx.bits(x, y, { tex: 'streak', mode: 'line', tint: 0xffd36a, n: 7, power: f.h * 1.3 });
    } else if (k === 'water') {
      // 물기둥이 솟고 물방울이 쏟아진다
      this.pillar(x, 'water_pillar', f.h * 1.8);
      this.fx.bits(x, y, { mode: 'fall', tint: 0x9fdcff, n: 14, power: f.h * 1.1 });
      if (this.fxReady('water_ring')) this.fx.ring('fx:water_ring', x, y, 0xffffff, f.h * 1.9, false, 360);
    } else if (k === 'wind') {
      // 돌개바람이 돌고 칼바람이 엇갈려 벤다
      this.burst(x, y, 'wind_burst', 0xffffff, f.h * 2.1, true, 4.5, 420);
      this.fx.bits(x, y, { tex: 'streak', mode: 'line', tint: 0xb8ffd0, n: 12, power: f.h * 1.5, size: 1.3 });
      this.fx.claw(x, y, 0xd8ffe4, f.h * 1.5, 2, -0.7);
      this.time.delayedCall(70, () => this.fx.claw(x, y, 0xd8ffe4, f.h * 1.5, 2, 0.7));
    } else {
      // 바위 가시가 솟고 돌 조각 · 흙먼지가 튄다
      if (this.fxReady('earth_pillar')) this.fx.pillar('fx:earth_pillar', x, this.feetY + H * 0.03, f.h * 1.6, false);
      this.fx.bits(x, f.img.y - f.h * 0.25, { tex: 'shard', mode: 'fall', tint: 0xc79a5a, n: 12, power: f.h * 1.1, size: 1.3 });
      if (this.fxReady('smoke')) { this.fx.puff(x - f.h * 0.4, f.img.y - f.h * 0.1, 0xe8d2b0, f.h * 0.9); this.fx.puff(x + f.h * 0.4, f.img.y - f.h * 0.1, 0xe8d2b0, f.h * 0.9); }
    }
    this.spray(x, y, c, 8, f.h * 1.1);
  }
  /** 궁극기: 배경이 어두워지고 큰 그림이 원소마다 다르게 움직인다 (불새가 날아들고, 해일이 쓸고, 돌개바람이 돌고, 바위산이 솟는다) */
  private ultimate(k: Elem, tx: number): void {
    const { W, H } = this;
    const c = ELEM_TINT[k];
    const ground = this.feetY + H * 0.03;
    const size = H * 0.8;
    if (!CALM) {
      this.veil.setVisible(true).setAlpha(0);
      this.tweens.killTweensOf(this.veil);
      this.tweens.add({ targets: this.veil, alpha: 0.5, duration: 110, yoyo: true, hold: 520, onComplete: () => this.veil.setVisible(false) });
    }
    if (this.fxReady(ULT_FX[k])) {
      const img = this.fx.take(`fx:${ULT_FX[k]}`, tx, ground, 20);
      if (img) {
        const sc = size / Math.max(img.width, img.height);
        if (k === 'fire') {
          // 불새: 기사단 쪽에서 비스듬히 날아들어 덮친다
          img.setPosition(W * 0.2, this.feetY - H * 0.5).setScale(sc * 0.5).setAlpha(0.2);
          this.tweens.add({ targets: img, x: tx, y: this.feetY - size * 0.42, scale: sc, alpha: 1, duration: 260, ease: 'Cubic.easeOut' });
          this.fx.go(img, { alpha: 0, scale: sc * 1.25, delay: 520, duration: 280 });
        } else if (k === 'water') {
          // 해일: 왼쪽에서 일어나 몬스터를 쓸고 지나간다 (그림은 왼쪽으로 말려 있어 뒤집는다)
          img.setOrigin(0.5, 1).setFlipX(true).setPosition(W * 0.4, ground).setScale(sc * 0.6, sc * 0.3);
          this.tweens.add({ targets: img, scaleX: sc, scaleY: sc, duration: 200, ease: 'Back.easeOut' });
          this.tweens.add({ targets: img, x: tx + W * 0.06, duration: 560, ease: 'Sine.easeInOut' });
          this.fx.go(img, { alpha: 0, scaleY: sc * 0.5, delay: 560, duration: 260 });
        } else if (k === 'wind') {
          // 돌개바람: 몬스터를 감고 좌우로 흔들리며 커진다
          img.setOrigin(0.5, 1).setPosition(tx, ground).setScale(sc * 0.3, sc * 0.5).setAlpha(0.6);
          this.tweens.add({ targets: img, scaleX: sc, scaleY: sc, alpha: 1, duration: 220, ease: 'Cubic.easeOut' });
          this.tweens.add({ targets: img, x: tx - W * 0.03, angle: -5, duration: 110, yoyo: true, repeat: 2, ease: 'Sine.easeInOut' });
          this.fx.go(img, { alpha: 0, scaleX: sc * 1.4, delay: 600, duration: 260 });
        } else {
          // 바위산: 몬스터 발밑에서 치솟는다
          // (앞에 선 기사를 가리지 않게 조금 작게, 오른쪽으로)
          const gs = sc * 0.8;
          img.setOrigin(0.5, 1).setPosition(tx + W * 0.05, ground).setScale(gs * 0.9, gs * 0.1);
          this.tweens.add({ targets: img, scaleX: gs, scaleY: gs, duration: 170, ease: 'Back.easeOut' });
          this.fx.go(img, { alpha: 0, y: ground + H * 0.03, delay: 620, duration: 280 });
        }
      }
    }
    const f = this.foe;
    if (f && !f.dying) { f.hurt = 0.3; f.by = k; this.knock(f, HIT.ult.push, HIT.ult.flash, HIT.ult.sq); }
    this.hooks.sfx('syn:slam', 0.85);
    // 원소 빛으로 번쩍, 멈칫, 기둥 셋이 차례로 솟고 고리가 퍼진다
    this.glare(240, (c >> 16) & 255, (c >> 8) & 255, c & 255);
    this.punch(HIT.ult.stop, HIT.ult.shake[0], HIT.ult.shake[1]);
    this.shock(tx, this.feetY + H * 0.02, `${k}_ring`, 0xffffff, W * 0.7);
    this.shock(tx, this.feetY + H * 0.02, 'rune_circle', c, W * 0.5);
    this.spray(tx, this.feetY - H * 0.2, c, 24, H * 0.4);
    this.fx.bits(tx, this.feetY - H * 0.2, { tex: 'streak', mode: 'line', tint: 0xffffff, n: 14, power: H * 0.5, size: 1.8 });
    if (this.fxReady('ring')) this.fx.ring('fx:ring', tx, this.feetY - H * 0.2, c, H * 0.9, false, 480);
    [-0.1, 0.02, 0.12].forEach((ox, n) => this.time.delayedCall(n * 90, () => { this.pillar(tx + W * ox, `${k}_pillar`, H * (0.6 + n * 0.08)); this.spray(tx + W * ox, this.feetY - H * 0.1, c, 6, H * 0.22); }));
    // 원소마다 다른 여운: 불티 · 소나기 · 휩쓰는 바람 · 쏟아지는 돌
    this.time.delayedCall(160, () => {
      if (k === 'fire') this.fx.bits(tx, this.feetY - H * 0.05, { mode: 'up', tint: 0xffa040, n: 22, power: H * 0.42, size: 1.3 });
      else if (k === 'water') this.fx.bits(W * 0.55, H * 0.36, { tex: 'streak', mode: 'sweep', dir: 1.9, tint: 0x9fdcff, n: 20, power: H * 0.4 });
      else if (k === 'wind') this.fx.bits(W * 0.5, this.feetY - H * 0.22, { tex: 'streak', mode: 'sweep', dir: 0, tint: 0xc8ffdc, n: 18, power: H * 0.42, size: 1.6 });
      else {
        this.fx.bits(tx, H * 0.3, { tex: 'shard', mode: 'sweep', dir: Math.PI / 2, tint: 0xc79a5a, n: 14, power: H * 0.3, size: 1.5 });
        if (this.fxReady('smoke')) for (const ox of [-0.12, 0, 0.12]) this.fx.puff(tx + W * ox, this.feetY - H * 0.02, 0xe8d2b0, H * 0.3);
      }
    });
  }
  /** 기사 한 명의 한 방 */
  private strike(h: Hero, f: Foe, s: IdleState, dps: number, skill: boolean): void {
    const m = MOVES[h.elem ?? 'none'];
    const ef = ELEM_FX[h.elem ?? 'none'];
    const kind = skill ? m.skill : m.basic;
    h.rig.attack(kind);
    const hits = kind === 'combo' ? [0.1, 0.26, 0.42] : [skill ? 0.3 : m.hit];
    const crit = Math.random() < critChance(s);
    // 몸의 무게: 닿기 전까지 살짝 움츠렸다가 닿는 순간 내딛는다 (마법을 쏘는 동작은 반동으로 물러난다)
    h.hitIn = hits[0];
    h.lunge = this.W * (kind === 'cast' ? -0.012 : skill ? 0.034 : kind === 'combo' ? 0.016 : 0.024);
    const swing = h.swings++;
    if (skill && h.elem) { this.charge(h, h.elem); this.skillShot(h, f, h.elem, hits[0]); }
    hits.forEach((at, i) => {
      // 기본 공격: 맞는 때에 닿도록 조금 먼저 원소의 칼바람 · 화살 · 돌을 날려 보낸다 (맞는 때는 그대로)
      if (!skill) this.time.delayedCall(Math.max(0, at * 1000 - ef.ms), () => {
        if (f.dying || !f.img.active || !this.fxReady(ef.shot)) return;
        const from = this.muzzle(h);
        const ty = f.img.y - f.h * (0.35 + Math.random() * 0.3);
        this.fx.shot(from.x, from.y + (i - 1) * this.H * 0.02, f.img.x - f.h * 0.2, ty, { key: `fx:${ef.shot}`, size: this.H * ef.size, ms: ef.ms, arc: this.H * ef.arc, trail: ef.trail, add: h.elem !== 'earth' });
      });
      this.time.delayedCall(at * 1000, () => {
        if (f.dying || !f.img.active) return;
        const tint = h.elem ? ELEM_TINT[h.elem] : 0xffffff;
        const y = f.img.y - f.h * (0.35 + Math.random() * 0.3);
        // 베인 자국: 칠 때마다 올려 베기 · 내려 베기가 번갈아 (연타는 한 대마다 뒤집힌다)
        const cut = ((swing + i) % 2 ? -1 : 1) * (0.5 + Math.random() * 0.35);
        if (!skill) this.fx.claw(f.img.x - f.h * 0.05, y, i === 0 && crit ? 0xffffff : tint, f.h * (i === 0 && crit ? 1.5 : 0.95), 1, cut);
        this.burst(f.img.x - f.h * 0.1, y, skill && h.elem ? `${h.elem}_burst` : h.elem ? `${h.elem}_slash` : 'slash', skill ? 0xffffff : tint, f.h * (skill ? 1.7 : 1.1), !skill);
        f.hurt = 0.16;
        f.by = h.elem;
        if (skill) {
          // 기술: 원소 고리가 바닥에 퍼지고, 원소마다 다른 마무리가 터진다
          this.shock(f.img.x, f.img.y, h.elem ? `${h.elem}_ring` : 'ring', 0xffffff, f.h * 2.6);
          if (h.elem) { this.skillHit(f, h.elem, y); if (i === 0) this.mark(f, h.elem); } else this.spray(f.img.x, y, tint, 12, f.h * 1.1);
          // 땅의 기술은 더 묵직하게 울린다
          this.punch(HIT.skill.stop, HIT.skill.shake[0] + (h.elem === 'earth' ? 40 : 0), HIT.skill.shake[1] + (h.elem === 'earth' ? 0.002 : 0));
          this.knock(f, HIT.skill.push, HIT.skill.flash, HIT.skill.sq);
        } else if (crit && i === 0) {
          // 치명타: 별이 터지고 금빛 고리 · 속도선, 몬스터가 하얗게 번쩍이며 밀린다
          this.burst(f.img.x, y, 'crit', 0xffffff, f.h * 1.7, false);
          this.spray(f.img.x, y, 0xffd36a, 7, f.h * 0.9);
          this.fx.bits(f.img.x, y, { tex: 'streak', mode: 'line', tint: 0xffe27a, n: 8, power: f.h * 1.3, size: 1.2 });
          if (this.fxReady('ring')) this.fx.ring('fx:ring', f.img.x, y, 0xffd36a, f.h * 1.8, false, 300);
          this.fx.claw(f.img.x, y, 0xffe27a, f.h * 1.5, 1, -cut);
          this.punch(HIT.crit.stop, HIT.crit.shake[0], HIT.crit.shake[1]);
          this.knock(f, HIT.crit.push, HIT.crit.flash, HIT.crit.sq);
        } else {
          this.fx.bits(f.img.x - f.h * 0.1, y, { ...ef.bit, n: 5, power: f.h * 0.7 });
          this.knock(f, HIT.basic.push, 0, HIT.basic.sq);
        }
        if (i === 0) {
          const dmg = dps * m.gap * (skill ? 2.2 : 1) * (crit ? 1.5 : 1) * (0.9 + Math.random() * 0.2);
          this.float(`${fmt(Math.max(1, dmg))}${crit ? '!' : ''}`, f.img.x, f.img.y - f.h * 0.9, crit ? '#ffd83d' : skill && h.elem ? ELEM_TEXT[h.elem] : '#ffffff', crit ? 27 : skill ? 20 : 15, crit || skill, 420, crit);
          // 소리: 같은 타격음이 똑같이 되풀이되지 않게 높이를 조금씩 바꾸고, 치명타 · 기술에는 낮은 울림을 겹친다
          if (skill && h.elem) { this.hooks.sfx(`skill_${h.elem}`); this.hooks.sfx('syn:slam', h.elem === 'earth' ? 0.8 : 1); }
          else if (crit) { this.hooks.sfx('crit', 0.96 + Math.random() * 0.1); this.hooks.sfx('syn:thud'); }
          else this.hooks.sfx('hit', 0.92 + Math.random() * 0.18);
        } else if (!skill) this.hooks.sfx('hit', 1 + i * 0.1, 0.55); // 연타의 둘째 · 셋째: 차츰 높게, 조금 작게
      });
    });
    if (skill && h.elem === 'water') {
      // 치유의 물줄기: 기사단 위에 회복 꽃이 피고 빛이 피어오른다
      for (const o of this.heroes) if (!o.down) {
        this.burst(o.x, this.feetY - this.H * 0.16, 'water_heal', 0xffffff, this.H * 0.22, false);
        this.fx.bits(o.x, this.feetY - this.H * 0.06, { mode: 'up', tint: 0x9ff5d0, n: 4, power: this.H * 0.13 });
      }
    }
  }

  update(_t: number, deltaMs: number): void {
    let dt = Math.min(deltaMs / 1000, 0.1);
    this.syncMotes(dt);
    // 멈칫: 세게 맞은 순간 잠깐 느려진다
    // 대장 막타 뒤에는 한 박자 느리게. 둘 다 이 장면의 시간(동작 · 효과 · 예약된 타격)만 늦춘다 — 게임 진행(store)의 시계는 그대로다
    let pace = 1;
    if (this.stop > 0) { this.stop -= dt; pace = 0.05; }
    else if (this.slow > 0) { this.slow -= dt; pace = 0.35; }
    if (this.tweens.timeScale !== pace) { this.tweens.timeScale = pace; this.time.timeScale = pace; }
    if (this.fin >= 0) {
      // 화면이 대장 쪽으로 훅 당겨졌다가 천천히 돌아온다 (실제 시간으로)
      this.fin += dt;
      const k = this.fin < 0.07 ? this.fin / 0.07 : this.fin < 0.5 ? 1 : Math.max(0, 1 - (this.fin - 0.5) / 0.3);
      const e = k * k * (3 - 2 * k);
      this.cameras.main.setZoom(1 + 0.11 * e).setScroll(this.W * 0.04 * e, this.H * 0.02 * e);
      if (this.fin >= 0.8) { this.fin = -1; this.cameras.main.setZoom(1).setScroll(0, 0); }
    }
    dt *= pace;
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
        if (this.foe) this.killFoe(s, this.foe, false, true); // 대장이 터지는 모습만 (보상은 끝난 뒤에)
        this.hooks.sfx('monster_die');
        this.say('돌파!', 0xffe27a, 0.9);
        this.hooks.cheer?.('win', '');
        this.punch(0.12, 360, 0.012);
        this.glare(200, 255, 244, 200);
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
        this.hooks.cheer?.('win', '');
        for (const h of this.heroes) h.rig.cheer(2.6);
        this.time.delayedCall(700, () => { const h = this.heroes[Math.floor(Math.random() * this.heroes.length)]; if (h && !h.down) this.talk(h, '해냈다!'); });
        if (this.foe?.boss) this.killFoe(s, this.foe);
      } else {
        this.say(s.last.why === 'dead' ? '기사단이 쓰러졌어요' : '시간 초과', 0xff8a8a, 1.4);
        this.hooks.sfx('hurt');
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
      for (const h of this.heroes) {
        h.rig.cheer(1.6);
        this.burst(h.x, this.feetY - this.H * 0.2, 'star', 0xfff2a8, this.H * 0.34);
        this.pillar(h.x, `${h.elem ?? 'water'}_pillar`, this.H * 0.5);
        this.shock(h.x, this.feetY + this.H * 0.02, 'rune_circle', 0xfff2a8, this.W * 0.2);
        this.spray(h.x, this.feetY - this.H * 0.18, 0xfff2a8, 8, this.H * 0.16);
      }
      this.hooks.cheer?.('level', `Lv.${s.level}`);
      this.float(`Lv.${s.level}`, this.heroes[this.heroes.length - 1].x, this.feetY - this.H * 0.34, '#9fe8ff', 20, true);
      this.hooks.sfx('levelup');
    }
    this.lastLevel = s.level;
    // 스테이지를 넘었다 (던전 · 보스 싸움 중이 아닐 때): 새 지역이면 크게, 아니면 작게
    if (!dg && !real.fight) {
      if (this.lastStage > 0 && real.stage > this.lastStage) {
        if (regionIndex(real.stage) !== regionIndex(this.lastStage)) this.hooks.cheer?.('region', regionOf(real.stage).name);
        else if (!this.banner) {
          const lead = this.heroes[this.heroes.length - 1];
          // 머리 바로 위에 (더 위는 스테이지 이름 띠에 가려 안 보인다), 읽을 수 있을 만큼 크게 · 조금 더 오래
          this.float('STAGE UP', lead.x, this.feetY - this.H * 0.24, '#9cf27a', 24, true, 900);
          this.burst(lead.x, this.feetY - this.H * 0.3, 'star', 0xc8ff8a, this.H * 0.22);
        }
      }
      this.lastStage = real.stage;
    }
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
        this.charge(h, k);
        this.time.delayedCall(220, () => this.ultimate(k, tx));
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
    // 혼잣말: 가끔 한 명이 한마디
    this.talkIn -= dt;
    if (this.talkIn <= 0) {
      this.talkIn = 7 + Math.random() * 6;
      const up = this.heroes.filter((h) => !h.down);
      const h = up[Math.floor(Math.random() * up.length)];
      const lines = fight ? TALK.boss : fighting ? TALK.fight : TALK.walk;
      if (h && !this.banner) this.talk(h, lines[Math.floor(Math.random() * lines.length)]);
    }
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
      // 움츠림 → 내딛기 → 제자리
      if (h.hitIn > 0) {
        h.hitIn -= dt;
        if (h.hitIn <= 0) h.off = CALM ? 0 : h.lunge;
        else if (!CALM) h.off += (-this.W * 0.012 - h.off) * Math.min(1, dt * 16);
      } else h.off = Math.abs(h.off) < 0.3 ? 0 : h.off * Math.max(0, 1 - dt * 8);
      if (h.down) h.off = 0;
      h.rig.x = h.x + h.off;
    });

    if (f && !f.dying) {
      const bob = Math.sin(now / 260 + f.h) * 2.5 * this.u;
      let x = this.W * 1.28 + (foeX - this.W * 1.28) * approach;
      f.hurt = Math.max(0, f.hurt - dt);
      if (fighting) {
        f.nextAtk -= dt;
        if (f.atk < 0 && f.nextAtk <= 0) {
          f.atk = 0; f.nextAtk = (f.boss ? 1.5 : 2.2) + Math.random();
          // 공격을 모으는 낌새: 붉은 빛이 몸으로 모여든다 (대장은 더 크게)
          this.fx.gather(f.img.x - f.h * 0.15, f.img.y - f.h * 0.5, 0xff6a5a, f.boss ? 10 : 4, f.h * (f.boss ? 0.8 : 0.6), 260);
        }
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
            if (t) {
              t.rig.hurt();
              if (!CALM) { t.hitIn = 0; t.off = -this.W * (f.boss ? 0.03 : 0.014); } // 맞고 뒤로 밀렸다 돌아온다
              // 맞은 기사: 붉은 베임 + 할퀸 자국 + 튀는 불꽃. 대장의 공격은 바닥이 울리고 흙먼지가 인다
              const hy = this.feetY - this.H * 0.12;
              this.burst(t.x + this.W * 0.03, hy, 'slash', 0xff8a8a, this.H * (f.boss ? 0.3 : 0.18));
              this.fx.claw(t.x + this.W * 0.01, hy, 0xff6a6a, this.H * (f.boss ? 0.24 : 0.15), 3, 2.2);
              this.spray(t.x, hy, 0xff8a8a, f.boss ? 9 : 4, this.H * (f.boss ? 0.16 : 0.1));
              if (f.boss) {
                this.hooks.sfx('hit_heavy');
                this.punch(0.04, 130, 0.006);
                this.shock(t.x, this.feetY + this.H * 0.02, 'ring', 0xff8a8a, this.W * 0.3);
                if (this.fxReady('smoke')) this.fx.puff(t.x + this.W * 0.04, this.feetY - this.H * 0.01, 0xe8d2c0, this.H * 0.16);
              }
            }
          }
        } else f.atk = -1;
      }
      if (f.hurt > 0) { pose = '_hurt'; x += this.W * 0.012; }
      // 맞고 밀렸다가 곧 제자리로
      x += f.push;
      f.push = f.push < 0.5 ? 0 : f.push * Math.max(0, 1 - dt * 13);
      f.flash = Math.max(0, f.flash - deltaMs / 1000);
      const key = `mob:${f.id}${f.poses ? pose : ''}`;
      if (f.img.texture.key !== key && this.textures.exists(key)) {
        f.img.setTexture(key);
        // 자세 그림은 크기가 달라도 같은 배율로 그린다 (발이 같은 자리)
        f.img.setScale(f.h / Math.max(this.textures.get(`mob:${f.id}`).getSourceImage().height, 1));
      }
      // 맞을 때: 하얗게 덮지 않고 살짝 붉게만 (네 명이 계속 때리면 내내 하얀 덩어리로 보였다)
      // 세게 맞은 순간(치명타 · 기술 · 궁극기)에만 잠깐 하얗게
      if (f.flash > 0) f.img.setTintFill(0xffffff); else if (f.hurt > 0.08) f.img.setTint(0xffb4b4); else f.img.clearTint();
      const squash = 1 + Math.sin(now / 300 + f.h) * 0.025;
      f.img.setPosition(x, this.feetY + (f.poses ? 0 : bob * 0.4));
      const base = f.h / Math.max(this.textures.get(`mob:${f.id}`).getSourceImage().height, 1);
      // 맞은 순간 옆으로 눌리고 위로 늘었다가, 출렁이며 제 모양으로 (멈칫하는 동안에는 눌린 채 멈춰 있다)
      f.sqT += dt;
      const sq = f.sq > 0.004 ? f.sq * Math.exp(-f.sqT * 9) * Math.cos(f.sqT * 27) : 0;
      if (f.sq > 0 && f.sqT > 0.6) f.sq = 0;
      f.img.setScale((base / squash) * (1 - sq), base * squash * (1 + sq * 0.8));
      // 밀린 만큼 뒤로 젖혀진다 (발이 축)
      f.img.setRotation(Math.min(0.16, (f.push / this.W) * 3.2));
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
