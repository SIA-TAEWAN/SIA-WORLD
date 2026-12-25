/**
 * 게임 화면: 가운데 판(32 × 26칸, 한 칸 20px) + 왼쪽 1P 정보판 · 오른쪽 라운드 정보판 (둘이 하기: 오른쪽은 2P, 라운드는 왼쪽 아래 작은 판).
 * 엔진은 Run 이 고정 60틱으로 돌리고, 여기서는 prev → 지금 사이를 보간해 그린다 (run.lerp).
 * 소리 · 배경음 · 지역 클리어 조각 보내기 · 게임 끝은 hooks 로 바깥(main.ts)에 알린다.
 */
import Phaser from 'phaser';
import {
  BODY, BOSS_BODY, BUBBLE, CROSS, FREE_LIFE_ROUNDS, LETTERS, REGION_CHAR, SCORE, TILE, TIMES, freeLife, roundDef,
  type Bubble, type Enemy, type GameEvent, type GameState, type Item, type Player,
} from '../rules.ts';
import {
  BOARD_H, BOARD_W, CHAR_INFO, FRAME_EDGE, HERO_ORIGIN_Y, LETTER_COLORS, PANEL_SLICE, REGIONS, RUN_CYCLE, SIDE, TILE_PX,
  bgKey, bossKey, charRate, coverBg, drawBoard, enemyKey, heroAct, HEART_H, HEART_W, itemKey, loadRegionBg,
} from '../assets.ts';
import type { Inputs, Run, TickInfo } from '../game/run.ts';
import { hiDpi } from '../ui/dpr.ts';
import { Particles, chainColor, hex } from './fx.ts';
import { phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';

/** pixelfx 효과 (shared/images/pixelfx, 실행 중 주소): 요괴 거품 터짐 · 십자가 처치 · 천둥 번개 */
const pfxUrl = (n: string) => new URL(`shared/images/pixelfx/${n}.webp`, new URL('../../', document.baseURI)).href;
const PFX_DEPTH = 14;

const W = 960;
/** 판 왼쪽 위 (화면 좌표) */
export const BX = 160, BY = 10;
const PX = TILE_PX / TILE;
const sx = (x: number) => BX + x * PX;
const sy = (y: number) => BY + y * PX;
const FONT = 'Jua, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const INK = '#2a1a10';
const BUB_PX = 46;
/** 옆모습 시트(서 있는 키 168)를 화면에서 54px 쯤 (열두길 시트 0.29 배 때와 같은 키) */
const HERO_SCALE = 0.32;
/** 캐릭터 머리 위 '나' · '1P' 표시 높이 */
const TAG_DY = 66;
const FOE_PX = 46;
/** 정보판 글자 칸 k 의 가운데 x (x0 = 정보판 왼쪽, 폭 144 에 다섯 칸 — 나무 테 안쪽에 들어가게) */
const letterX = (x0: number, k: number) => x0 + 22 + k * 25;
/** 정보판 왼쪽 x: 1P(왼쪽) · 2P / 라운드(오른쪽). 판 테두리 그림과 겹치지 않게 판에서 조금 떨어뜨린다 */
const HUD_L = 4, HUD_R = 812;

export interface PlayHooks {
  sfx(name: string, opts?: { rate?: number; volume?: number }): void;
  bgm(scene: 'main' | 'boss'): void;
  /** 엔진 사건 (게임 흐름: regionClear · over · ending) */
  event(e: GameEvent, s: GameState): void;
  /** 지역 n 을 깼을 때 배너 아랫줄 (새로 열린 친구 등). 없으면 null */
  regionNote(n: number): string | null;
  /** 이번 틱 입력 (main 이 Input 또는 봇에서). 둘이 하기 방장은 [1P, 2P] */
  input(): Inputs;
  /** 프레임마다 먼저 (둘이 하기 손님: 받은 줄 돌리기 + 내 입력 보내기 + 그릴 판 예측 — 장면의 run 은 예측 판). true 를 돌려주면 run.update 를 하지 않는다 */
  frame?(deltaMs: number): boolean;
  best: number;
  /** 둘이 하기: 이 기기 사람 자리 · 두 사람 닉네임 */
  duo?: { me: number; names: string[] };
}

interface PlayerHud {
  face: Phaser.GameObjects.Image; nick: Txt; score: Txt; lives: Txt;
  letters: { bg: Phaser.GameObjects.Arc; t: Txt }[]; items: Phaser.GameObjects.Image[]; watch: Txt;
  last: { score: number; lives: number; letters: number; items: string; mode: string };
}

type Txt = Phaser.GameObjects.Text;
const text = (scene: Phaser.Scene, x: number, y: number, s: string, size: number, color = '#ffffff', stroke = 5) =>
  scene.add.text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: INK, strokeThickness: stroke }).setOrigin(0.5);

/** 움직임 줄이기를 켠 기기: 새로 넣은 터짐 · 번쩍임을 뺀다 */
const CALM = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class PlayScene extends Phaser.Scene {
  run: Run | null = null;
  hooks: PlayHooks | null = null;
  private boardImg!: Phaser.GameObjects.Image;
  private fx!: Phaser.GameObjects.Graphics;
  private heroes: Phaser.GameObjects.Sprite[] = [];
  private rideBub: Phaser.GameObjects.Image[] = [];
  private bubbles = new Map<number, Phaser.GameObjects.Container>();
  private foes = new Map<number, Phaser.GameObjects.Image>();
  private items = new Map<number, Phaser.GameObjects.Image>();
  private shots = new Map<number, Phaser.GameObjects.Image>();
  private fireballs = new Map<number, Phaser.GameObjects.Image>();
  private boss: Phaser.GameObjects.Image | null = null;
  private bossBar!: Phaser.GameObjects.Graphics;
  private bossName!: Txt;
  private hurryTxt!: Txt;
  private dim!: Phaser.GameObjects.Rectangle;
  private drawnRound = 0;
  private fireT = [0, 0];
  /** 이번 프레임 예측 그림 (손님만) */
  private landT = [0, 0];
  private wasGrounded = [true, true];
  private frame = 0;
  /** 지역 배경 (shared/images/regions) — 못 불러오면 숨기고 하늘 그라데이션 그대로 */
  private bgImg!: Phaser.GameObjects.Image;
  private bgShade!: Phaser.GameObjects.Rectangle;
  private bgRegion = 0;
  private wantRegion = 0;
  // 정보판 (판마다 새로: 혼자 / 둘이 모양이 다르다)
  private hudObjs: Phaser.GameObjects.GameObject[] = [];
  private pHud: PlayerHud[] = [];
  private rHud!: { round: Txt; region: Txt; bossLine: Txt; best: Txt | null };
  private lastRound = -1;
  /** 캐릭터 위 1P · 2P 표시와 말풍선 (둘이 하기) */
  private tags: Txt[] = [];
  private says: ({ box: Phaser.GameObjects.Container; until: number } | undefined)[] = [];
  /** 진짜 시간 (Phaser 의 delta 는 고르게 다듬어져 느린 기기에서 게임 시간이 늦어진다) */
  private lastNow = 0;
  /** 입자 연출 (돌려 쓰는 이미지) · 판 번쩍임 */
  private parts = new Particles(this, 13);
  private flash!: Phaser.GameObjects.Rectangle;
  /** 대장이 맞았을 때 마지막으로 흔든 시각 (연출만) */
  private bossHitAt = 0;
  private frameMs = 16;

  constructor() { super('play'); }

  create() {
    hiDpi(this);
    phaserLoadFx(this, ['poof', 'smite', 'bolt'], pfxUrl);
    this.load.start();
    this.bubbles.clear(); this.foes.clear(); this.items.clear(); this.shots.clear(); this.fireballs.clear();
    this.boss = null; this.drawnRound = 0; this.heroes = []; this.rideBub = []; this.tags = []; this.says = [];
    this.hudObjs = []; this.pHud = []; this.lastRound = -1; this.lastNow = 0;
    this.cameras.main.setBackgroundColor('#9fd6ff');
    // 바탕 (판 밖): 하늘 그라데이션
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x4aa8ff, 0x4aa8ff, 0xffe9b8, 0xffe9b8, 1);
    bg.fillRect(0, 0, W, 540);
    // 지역 배경 (판 뒤까지 꽉 차게, 판 안은 drawBoard 가 반투명으로 덮는다) + 판 밖 글자가 읽히게 살짝 어둡게
    this.bgImg = this.add.image(W / 2, 270, '__DEFAULT').setVisible(false);
    this.bgShade = this.add.rectangle(0, 0, W, 540, 0x2a1a10, 0.12).setOrigin(0).setVisible(false);
    this.bgRegion = 0; this.wantRegion = 0;
    // 판 테두리 (안쪽은 비워 둔다: 배경이 판 바탕 너머로 비친다)
    // 그림 테두리(나무 액자 + 모서리 방울): 판 밖 10px + 판 안 10px 을 덮고, 판 위 것들(요괴 · 거품)보다 위에 그린다 — 아래 구멍으로 떨어지는 캐릭터가 액자 뒤로 지나간다.
    // 그림을 못 읽으면 예전 갈색 줄
    if (this.textures.exists('ui-frame')) {
      this.add.image(BX - FRAME_EDGE, BY - FRAME_EDGE, 'ui-frame').setOrigin(0).setDisplaySize(BOARD_W + FRAME_EDGE * 2, BOARD_H + FRAME_EDGE * 2).setDepth(8);
    } else {
      this.add.graphics().lineStyle(6, 0x2a1a10, 1).strokeRoundedRect(BX - 3, BY - 3, BOARD_W + 6, BOARD_H + 6, 9);
    }
    this.boardImg = this.add.image(BX, BY, '__DEFAULT').setOrigin(0);
    this.fx = this.add.graphics().setDepth(6);
    this.bossBar = this.add.graphics().setDepth(9);
    this.bossName = text(this, BX + BOARD_W / 2, BY + 14, '', 15, '#ffffff', 4).setDepth(9);
    this.hurryTxt = text(this, BX + BOARD_W / 2, BY + BOARD_H / 2 - 60, '서둘러!', 54, '#ff4d6d', 8).setDepth(12).setVisible(false);
    this.parts.reset();
    this.flash = this.add.rectangle(BX, BY, BOARD_W, BOARD_H, 0xffffff, 1).setOrigin(0).setDepth(14).setAlpha(0).setVisible(false);
    this.dim = this.add.rectangle(BX, BY, BOARD_W, BOARD_H, 0x2a1a10, 0.45).setOrigin(0).setDepth(20).setVisible(false);
    // 키보드 안내 (터치 기기는 화면 버튼이 그 자리에 온다 — main 이 setKeysHint)
    this.add.text(80, 455, '← → 이동\nX · ↑ 점프\nZ · Space 거품\nEsc 멈춤', {
      fontFamily: FONT, fontSize: '14px', color: '#ffffff', align: 'center', lineSpacing: 6, stroke: INK, strokeThickness: 4,
    }).setOrigin(0.5).setName('keysHint').setVisible(false);
  }

  /** 새 판 (run 을 받은 뒤) */
  begin(run: Run, hooks: PlayHooks) {
    this.run = run;
    this.hooks = hooks;
    for (const h of this.heroes) h.destroy();
    for (const b of this.rideBub) b.destroy();
    for (const t of this.tags) t.destroy();
    for (const b of this.says) b?.box.destroy();
    this.says = [];
    this.heroes = run.s.players.map((p) => this.add.sprite(0, 0, `hero-${p.character}`, SIDE.idle).setOrigin(0.5, HERO_ORIGIN_Y).setScale(HERO_SCALE).setDepth(4));
    this.rideBub = run.s.players.map((p) => this.add.image(0, 0, `bub-${p.character}`).setDisplaySize(64, 64).setDepth(5).setVisible(false));
    this.tags = hooks.duo ? run.s.players.map((_, i) => text(this, 0, 0, i === hooks.duo!.me ? '나' : `${i + 1}P`, 13, i === 0 ? '#9fd0ff' : '#ffb3d9', 4).setDepth(7)) : [];
    this.makeHud(run.s.players, hooks);
    this.clearPools();
    this.drawnRound = 0;
    this.livesSeen = run.s.players.map((pl) => pl.lives);
    run.onTick = (t) => this.onTick(t);
    this.roundStart(run.s.round, true);
  }

  setPaused(on: boolean) { this.dim.setVisible(on); }

  /** 루프를 재웠다 깨울 때: 잔 시간을 지나간 시간으로 치지 않는다 */
  skipTime() { this.lastNow = performance.now(); }

  private clearPools() {
    for (const m of [this.bubbles, this.foes, this.items, this.shots, this.fireballs] as Map<number, Phaser.GameObjects.GameObject>[]) {
      for (const o of m.values()) o.destroy();
      m.clear();
    }
    this.boss?.destroy();
    this.boss = null;
    for (const b of this.boltFx) b.destroy();
    this.boltFx = [];
  }

  // ---------------- 정보판 ----------------

  /** 정보판 바탕 (x · y · w · h = 크림 판, 아래 두께 5px 은 그 밑에). 그림(ui-panel)이 있으면 나무 테 9조각, 없으면 코드 그림 */
  private panel(x: number, y: number, w: number, h: number): Phaser.GameObjects.GameObject {
    // NineSlice 는 WebGL 에서만 그려진다 — Canvas 로 도는 기기는 코드 그림
    if (this.textures.exists('ui-panel') && this.game.renderer.type === Phaser.WEBGL) {
      // 그림은 화면 크기의 2배 → 두 배 크기로 늘린 뒤 절반으로 그린다
      return this.add.nineslice(x, y, 'ui-panel', undefined, w * 2, (h + 5) * 2, PANEL_SLICE, PANEL_SLICE, PANEL_SLICE, PANEL_SLICE).setOrigin(0).setScale(0.5);
    }
    const g = this.add.graphics();
    g.fillStyle(0x2a1a10, 1).fillRoundedRect(x, y + 5, w, h, 18);
    g.fillStyle(0xfff8e8, 1).fillRoundedRect(x, y, w, h, 18);
    g.lineStyle(3, 0x2a1a10, 1).strokeRoundedRect(x, y, w, h, 18);
    return g;
  }

  private makeHud(players: readonly Player[], hooks: PlayHooks) {
    for (const o of this.hudObjs) o.destroy();
    this.hudObjs = [];
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T) => { this.hudObjs.push(o); return o; };
    const t = (x: number, y: number, str: string, size: number, color = '#ffffff', stroke = 5) => keep(text(this, x, y, str, size, color, stroke));
    const panel = (x: number, y: number, w: number, h: number) => keep(this.panel(x, y, w, h));
    const duo = !!hooks.duo;
    // 사람 정보판: 1P 왼쪽 · 2P 오른쪽
    const playerPanel = (i: number, x0: number) => {
      const p = players[i];
      panel(x0, 10, 144, 300);
      const pill = keep(this.add.graphics());
      const col = i === 0 ? 0x3d8bff : 0xff6fb0;
      pill.fillStyle(col, 1).fillRoundedRect(x0 + 14, 21, 40, 24, 12).lineStyle(2, 0x2a1a10, 1).strokeRoundedRect(x0 + 14, 21, 40, 24, 12);
      t(x0 + 34, 33, `${i + 1}P`, 16, '#ffffff', 3);
      const name = duo ? hooks.duo!.names[i] ?? '' : CHAR_INFO[p.character]?.nick ?? '';
      const nick = t(x0 + 94, 33, name.length > 6 ? `${name.slice(0, 6)}…` : name, 15, INK, 0);
      const face = keep(this.add.image(x0 + 72, 80, `hero-${p.character}`, SIDE.idle).setScale(0.4));
      t(x0 + 72, 146, '점수', 14, '#8a6a4a', 0);
      const score = t(x0 + 72, 170, '0', 26, '#ffd34d', 5);
      keep(this.add.image(x0 + 50, 206, 'heart').setDisplaySize(HEART_W, HEART_H));
      const lives = t(x0 + 84, 206, '×2', 20, INK, 0);
      const letters = LETTERS.map((ch, k) => {
        const bg = keep(this.add.circle(letterX(x0, k), 244, 11, 0xeee2c8).setStrokeStyle(2, 0x2a1a10));
        return { bg, t: t(letterX(x0, k), 245, ch, 15, '#c9b48e', 0) };
      });
      const items = ['item-shoes', 'item-candyRange', 'item-candySpeed', 'item-candyRate'].map((k, n) => keep(this.add.image(x0 + 24 + n * 32, 282, k).setDisplaySize(27, 27).setAlpha(0.18)));
      const watch = t(x0 + 72, 92, '지켜보는 중', 18, '#ffffff', 5).setDepth(3).setVisible(false);
      this.pHud.push({ face, nick, score, lives, letters, items, watch, last: { score: -1, lives: -1, letters: -1, items: '', mode: '' } });
    };
    this.pHud = [];
    playerPanel(0, HUD_L);
    if (duo) {
      playerPanel(1, HUD_R);
      // 라운드: 왼쪽 아래 작은 판
      const cx = HUD_L + 72;
      panel(HUD_L, 320, 144, 84);
      const round = t(cx, 343, '라운드 1', 20, '#ffffff', 5);
      const region = t(cx, 368, '', 14, INK, 0);
      const bossLine = t(cx, 388, '', 13, '#ff4d6d', 0);
      this.rHud = { round, region, bossLine, best: null };
    } else {
      const cx = HUD_R + 72;
      panel(HUD_R, 64, 144, 246);
      t(cx, 88, '라운드', 15, '#8a6a4a', 0);
      const round = t(cx, 120, '1', 40, '#ffffff', 6);
      const region = t(cx, 160, '', 16, INK, 0);
      const bossLine = t(cx, 184, '', 14, '#ff4d6d', 0);
      t(cx, 224, '최고 점수', 14, '#8a6a4a', 0);
      const best = t(cx, 248, hooks.best.toLocaleString(), 20, INK, 0);
      this.rHud = { round, region, bossLine, best };
    }
    this.lastRound = -1;
  }

  /** 키보드 안내 보이기 (터치 기기가 아니면) */
  setKeysHint(on: boolean) {
    (this.children.getByName('keysHint') as Txt | null)?.setVisible(on);
  }

  /** 둘이 하기 대화: idx 사람 캐릭터 위에 말풍선 (지켜보는 중이면 그 사람 정보판 위) */
  say(idx: number, msg: string) {
    this.says[idx]?.box.destroy();
    const tx = this.add.text(0, 0, msg, { fontFamily: FONT, fontSize: '17px', color: INK }).setOrigin(0.5);
    const w = Math.max(40, tx.width + 20), h = 30;
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 12).lineStyle(2, 0x2a1a10, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
    g.fillStyle(0xffffff, 1).fillTriangle(-6, h / 2 - 1, 6, h / 2 - 1, 0, h / 2 + 8);
    g.lineStyle(2, 0x2a1a10, 1).lineBetween(-6, h / 2, 0, h / 2 + 8).lineBetween(6, h / 2, 0, h / 2 + 8);
    const box = this.add.container(0, 0, [g, tx]).setDepth(18);
    this.tweens.add({ targets: box, scale: { from: 0.5, to: 1 }, duration: 180, ease: 'Back.Out' });
    this.says[idx] = { box, until: performance.now() + 2500 };
    this.placeSays();
  }

  private placeSays() {
    const s = this.run?.s;
    const now = performance.now();
    this.says.forEach((b, i) => {
      if (!b) return;
      if (now > b.until) { b.box.destroy(); this.says[i] = undefined; return; }
      const sp = this.heroes[i];
      const pl = s?.players[i];
      if (sp && sp.visible && pl && pl.mode !== 'out') b.box.setPosition(Phaser.Math.Clamp(sp.x, BX + 50, BX + BOARD_W - 50), Math.max(BY + 20, sp.y - 64));
      else b.box.setPosition((i === 0 ? HUD_L : HUD_R) + 72, 64);
    });
  }

  private updateHud(s: GameState) {
    s.players.forEach((p, i) => {
      const H = this.pHud[i];
      if (!H) return;
      const L = H.last;
      if (p.score !== L.score) {
        if (L.score >= 0) this.tweens.add({ targets: H.score, scale: { from: 1.18, to: 1 }, duration: 160 });
        L.score = p.score;
        H.score.setText(p.score.toLocaleString());
      }
      if (p.lives !== L.lives) { L.lives = p.lives; H.lives.setText(`×${p.lives}`); }
      if (p.letters !== L.letters) {
        L.letters = p.letters;
        H.letters.forEach((l, k) => {
          const on = !!(p.letters & (1 << k));
          l.bg.setFillStyle(on ? LETTER_COLORS[k] : 0xeee2c8);
          l.t.setColor(on ? '#ffffff' : '#c9b48e');
        });
      }
      const it = `${+p.shoes}${+p.candyRange}${+p.candySpeed}${+p.candyRate}`;
      if (it !== L.items) {
        L.items = it;
        [p.shoes, p.candyRange, p.candySpeed, p.candyRate].forEach((on, k) => H.items[k].setAlpha(on ? 1 : 0.18));
      }
      if (p.mode !== L.mode) {
        L.mode = p.mode;
        const out = p.mode === 'out' && s.players.length > 1;
        H.watch.setVisible(out);
        H.face.setAlpha(out ? 0.35 : 1);
      }
    });
    if (s.round !== this.lastRound) {
      this.lastRound = s.round;
      const def = roundDef(s.round);
      const R = this.rHud;
      R.round.setText(R.best ? String(s.round) : `라운드 ${s.round}`);
      R.region.setText(`${def.region}지역 · ${REGIONS[def.region - 1].name}`);
      R.bossLine.setText(def.boss ? `대장전 · ${REGIONS[def.region - 1].boss}` : `${def.region}-${((s.round - 1) % 8) + 1}`);
      R.bossLine.setColor(def.boss ? '#ff4d6d' : '#8a6a4a');
    }
    const p0 = s.players[0];
    if (this.rHud.best && this.hooks && p0.score > this.hooks.best) this.rHud.best.setText(p0.score.toLocaleString());
  }

  // ---------------- 사건 ----------------

  private onTick(t: TickInfo) {
    const s = this.run!.s;
    const h = this.hooks!;
    s.players.forEach((pl, i) => {
      if (this.fireT[i] > 0) this.fireT[i]--;
      if (this.landT[i] > 0) this.landT[i]--;
      if (pl.mode === 'play' && pl.grounded && !this.wasGrounded[i]) this.landT[i] = 8;
      this.wasGrounded[i] = pl.grounded;
    });
    if (!t.roundChanged) {
      const popped: Bubble[] = [];
      for (const b of t.gone) {
        const big = b.kind !== 'empty';
        if (b.age >= (b.kind === 'trap' ? 99999 : BUBBLE.emptyLife) - 1) continue; // 저절로 사라진 것은 작게
        this.burst(sx(b.x + BODY / 2), sy(b.y + BODY / 2), b.kind === 'trap' ? 0xffd34d : b.kind === 'empty' ? CHAR_INFO[s.players[Math.max(0, b.owner)]?.character ?? 'rat']?.color ?? 0xffffff : 0xffffff, big ? 9 : 5, big ? 34 : 22);
        popped.push(b);
      }
      for (const e of t.goneEnemies) if (e.type !== 'reaper') this.burst(sx(e.x + BODY / 2), sy(e.y + BODY / 2), 0xffffff, 8, 30);
      for (const it of t.goneItems) if (it.ttl > 1) this.sparkle(sx(it.x + BODY / 2), sy(it.y + BODY / 2));
      this.popped = popped;
    }
    t.events.forEach((e, i) => this.onEvent(e, s, t.events, i));
    this.livesSeen = s.players.map((pl) => pl.lives);
    for (const e of t.events) h.event(e, s);
  }
  private popped: Bubble[] = [];
  /** 지난 틱이 끝났을 때 사람마다 목숨 ('extend' 가 정말 목숨을 늘렸는지 보는 데 쓴다) */
  private livesSeen: number[] = [];
  /** 글자 네 개로 라운드를 건너뛴 틱 (그 틱의 'skip' 띠는 네 글자 연출이 대신한다) */
  private letterSkip = -1;
  /** 떠 있는 번개 효과 (다음 라운드 시작 때 지운다) */
  private boltFx: { solid: Phaser.GameObjects.Sprite; destroy(): void }[] = [];

  /** evs · i = 이번 틱 사건 줄과 그 안의 자리 (엔진은 네 글자 완성을 letter → extend → (skip) 바로 붙여 넣는다) */
  private onEvent(e: GameEvent, s: GameState, evs: readonly GameEvent[], i: number) {
    const h = this.hooks!;
    const p = 'p' in e ? s.players[e.p] : null;
    if (e.t === 'fire' || e.t === 'jump') { this.fireJump(e, p); return; }
    switch (e.t) {
      case 'trap': h.sfx('bubbleTrap'); break;
      case 'pop': {
        h.sfx('bubblePop', { rate: 1 + Math.min(6, e.enemies) * 0.12 });
        const traps = this.popped.filter((b) => b.kind === 'trap');
        const at = traps.length ? traps : this.popped;
        let x = p ? sx(p.x + BODY / 2) : BX + BOARD_W / 2, y = p ? sy(p.y) : BY + BOARD_H / 2;
        if (at.length) { x = at.reduce((a, b) => a + sx(b.x + BODY / 2), 0) / at.length; y = at.reduce((a, b) => a + sy(b.y + BODY / 2), 0) / at.length; }
        if (e.enemies > 0) {
          this.chainFx(x, y, e.enemies, e.score);
          for (const b of traps.slice(0, 6)) phaserFx(this, 'poof', sx(b.x + BODY / 2), sy(b.y + BODY), { scale: 0.75, depth: PFX_DEPTH });
        }
        break;
      }
      case 'escape': h.sfx('bubbleEscape'); break;
      case 'eat':
        {
          const snack = e.kind === 'food' || e.kind === 'diamond';
          h.sfx(snack ? 'bubbleEat' : 'bubbleItem', { rate: snack ? 1 + Math.min(e.value, 10000) / 20000 : 1 });
          if (p && e.value > 0) this.popup(sx(p.x + BODY / 2), sy(p.y) - 6, `+${e.value.toLocaleString()}`, e.kind === 'diamond' ? 20 : 16, e.kind === 'diamond' ? '#bff4ff' : '#ffffff');
          if (p && e.kind === 'diamond') this.burst(sx(p.x + BODY / 2), sy(p.y + BODY / 2), 0x9fefff, 10, 30);
          // 아이템을 먹었다: 몸에서 고리가 퍼지고 별이 튄다
          if (p && !snack && !CALM) {
            const ix = sx(p.x + BODY / 2), iy = sy(p.y + BODY / 2);
            this.parts.emit({ key: 'ring', x: ix, y: iy, life: 320, color: 0xffe066, s0: 0.3, s1: 1.7, alpha: 1 });
            this.parts.emit({ key: 'flare', x: ix, y: iy, life: 220, color: 0xfff4c2, s0: 0.6, s1: 1.6, alpha: 0.8, add: true });
            this.burst(ix, iy, 0xffe066, 8, 26);
          }
          const cross = CROSS_LOOK[e.kind];
          if (cross && !roundDef(s.round).boss) {
            // 십자가: 큰 띠 + 빛 (물 · 천둥은 판 전체 연출이 이어진다)
            h.sfx('bubbleCross');
            this.banner(cross.big, cross.small, cross.color, 1500);
            this.flashBoard(0.45, 320, cross.flash);
            if (p) for (let k = 0; k < 14; k++) {
              const a = (k / 14) * Math.PI * 2;
              this.parts.emit({ key: 'star', x: sx(p.x + BODY / 2), y: sy(p.y + BODY / 2), vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, drag: 0.05, life: 600, color: cross.flash, s0: 0.9, s1: 0.2, spin: 400 });
            }
            if (e.kind === 'waterCross') h.sfx('bubbleFlood');
          } else if (p && !snack) this.popup(sx(p.x + BODY / 2), sy(p.y) - 28, ITEM_NAME[e.kind] ?? '', 16, '#ffd34d');
        }
        break;
      case 'crossKill': {
        // 십자가로 사라진 요괴: 빛 + 반짝 (다이아몬드가 떨어진다)
        const x = sx(e.x + BODY / 2), y = sy(e.y + BODY / 2);
        h.sfx('bubblePop', { rate: 1.6, volume: 0.6 });
        this.parts.emit({ key: 'flare', x, y, life: 360, color: 0xbff4ff, s0: 1.2, s1: 2.2, alpha: 0.9, add: true });
        this.burst(x, y, 0x9fefff, 8, 30);
        phaserFx(this, 'smite', x, y + 20, { scale: 0.55, depth: PFX_DEPTH });
        this.popup(x, y - 14, `+${SCORE.crossKill.toLocaleString()}`, 14, '#bff4ff');
        break;
      }
      case 'strike': {
        // CLEAR 중에는 번개 효과를 건너뛴다 (화면만 — 엔진은 그대로)
        if (s.phase === 'clear') break;
        h.sfx('bubbleStrike');
        const bolt = phaserFx(this, 'bolt', sx(e.x + CROSS.strikeW / 2), BY + BOARD_H - 4, { scale: 2, depth: PFX_DEPTH });
        if (bolt) {
          this.boltFx = this.boltFx.filter((b) => b.solid.active);
          this.boltFx.push(bolt);
        }
        this.cameras.main.shake(140, 0.006);
        this.flashBoard(0.35, 220, 0xfff4c2);
        for (let k = 0; k < 8; k++) {
          this.parts.emit({ key: 'dot', x: sx(e.x + CROSS.strikeW / 2) + (Math.random() - 0.5) * 30, y: BY + BOARD_H - 6, vx: (Math.random() - 0.5) * 220, vy: -120 - Math.random() * 160, g: 500, life: 500, color: 0xffe066, s0: 0.6, s1: 0.2 });
        }
        break;
      }
      case 'item': h.sfx('bubbleItem', { volume: 0.5 }); break;
      case 'letter': h.sfx('bubbleLetter', { rate: 1 + e.letter * 0.1 }); if (p) this.popup(sx(p.x + BODY / 2), sy(p.y) - 10, LETTERS[e.letter], 30, hex(LETTER_COLORS[e.letter])); break;
      case 'extend':
        h.sfx('bubbleExtend');
        // 엔진은 목숨이 이미 MAX_LIVES 여도 'extend' 를 보낸다 → 이번 틱 앞까지 본 목숨(livesSeen)과 비교해 정말 늘었을 때만 '+1'.
        // (사건 줄에 표시를 넣지 않는 까닭: hashState 가 events 까지 담으므로 엔진 상태를 바꾸지 않는다)
        {
          const seen = this.livesSeen[e.p] ?? (p ? p.lives - 1 : 0);
          const gained = !!p && p.lives > seen;
          if (gained) this.livesSeen[e.p] = seen + 1;
          // 바로 앞 사건이 같은 사람의 글자 = H·A·P·P·Y 다섯 개 완성 (점수로 늘어난 목숨은 작은 글자).
          // 같은 틱 다른 점수로 늘어난 목숨과 헷갈리지 않게 '바로 앞'만 본다. 건너뜀도 바로 뒤 'skip' 으로만 안다
          const prev = evs[i - 1], next = evs[i + 1];
          if (prev?.t === 'letter' && prev.p === e.p) {
            const skip = next?.t === 'skip';
            this.letterSkip = skip ? s.tick : -1;
            this.lettersFx(e.p, s, skip, gained);
          } else this.banner(gained ? '목숨 +1!' : '보너스!', '', '#ff9ad5');
          if (gained) this.heartPop(e.p);
        }
        break;
      case 'hurry': h.sfx('bubbleHurry'); h.bgm('boss'); this.flashHurry(); break;
      case 'reaper': h.sfx('survBossWarn'); this.popup(BX + BOARD_W / 2, BY + 60, '저승사자가 와요!', 22, '#ff4d6d'); break;
      case 'die':
      {
        // 엔진은 목숨을 줄인 뒤 'die'. 1지역(연습 라운드)은 일반 요괴·탄이면 줄이지 않고, 저승사자면 줄인다 (규칙 7).
        // 사건에는 까닭이 없으므로 (hashState 가 events 까지 담는다) 이번 틱 앞까지 본 목숨과 비교해 안다
        const seen = this.livesSeen[e.p];
        const lost = seen !== undefined && p ? p.lives < seen : !freeLife(s.round);
        if (lost && seen !== undefined) this.livesSeen[e.p] = seen - 1;
        h.sfx('bubbleDie');
        // 쓰러진 까닭 · 목숨: 그 자리에 짧게 (처음 하는 사람이 왜 다시 나왔는지 알게)
        const msg = lost ? (freeLife(s.round) ? '저승사자! 목숨 -1' : '아야! 목숨 -1') : '아야! 1지역은 목숨 그대로';
        if (p) this.popup(sx(p.x + BODY / 2), sy(p.y) - 10, msg, 18, lost ? '#ff9ab0' : '#ffffff');
        this.cameras.main.shake(220, 0.006);
        // 쓰러진 자리: 터지는 빛과 조각 + 판이 붉게 번쩍
        if (p && !CALM) {
          const dx = sx(p.x + BODY / 2), dy = sy(p.y + BODY / 2);
          this.blast(dx, dy, 0xff6f8d, 60, 10, 240);
          this.burst(dx, dy, 0xffffff, 10, 34);
          this.flashBoard(0.24, 220, 0xff4d6d);
        }
        // 목숨을 잃었을 때만 저승사자가 물러가고 서둘러 시간이 처음부터 (목숨 그대로면 서둘러는 계속)
        if (lost) {
          if (!roundDef(s.round).boss) h.bgm('main');
          this.hurryTxt.setVisible(false);
        }
        break;
      }
      case 'out': break;
      case 'special': h.sfx(e.kind === 'thunder' ? 'bubbleThunder' : e.kind === 'water' ? 'bubbleWater' : 'bubbleFire'); break;
      case 'bossHit': {
        h.sfx('bubbleBossHit');
        // 대장이 맞았다: 맞은 자리에 불꽃, 판이 살짝 번쩍이고 흔들린다 (연달아 맞을 때는 간격을 둔다)
        const b = this.boss;
        if (b && !CALM) {
          this.blast(b.x + (Math.random() - 0.5) * 50, b.y + (Math.random() - 0.5) * 50, 0xfff4c2, 44, 7, 220);
          if (this.time.now - this.bossHitAt > 220) {
            this.bossHitAt = this.time.now;
            this.cameras.main.shake(90, 0.004);
            this.flashBoard(0.14, 140);
          }
        }
        break;
      }
      case 'bossDown': {
        h.sfx('survBossDown'); this.cameras.main.shake(400, 0.01); this.banner('대장을 물리쳤어요!', `+50,000`, '#ffd34d');
        // 대장이 쓰러진다: 몸 여기저기서 차례로 터지고 마지막에 크게 한 번
        const b = this.boss;
        if (b && !CALM) {
          const bx = b.x, by = b.y;
          const cols = [0xffd34d, 0xff6fb0, 0xffffff, 0xff8a3a, 0x4dd2ff];
          this.flashBoard(0.5, 300);
          for (let k = 0; k < 6; k++) this.time.delayedCall(k * 110, () => this.blast(bx + (Math.random() - 0.5) * 110, by + (Math.random() - 0.5) * 110, cols[k % cols.length], 60, 9, 260));
          this.time.delayedCall(700, () => { this.blast(bx, by, 0xfff4c2, 170, 30, 460); this.burst(bx, by, 0xffd34d, 16, 60); this.flashBoard(0.6, 420, 0xfff4c2); this.cameras.main.shake(260, 0.009); });
        }
        break;
      }
      case 'clear': h.sfx('bubbleClear'); this.hurryTxt.setVisible(false); this.clearFx(roundDef(e.round).boss); break;
      case 'skip': if (this.letterSkip !== s.tick) this.banner(`${e.to}라운드로 휙!`, '', '#9fd6ff'); break;
      case 'round': this.roundStart(e.round, false); break;
      case 'regionClear': {
        h.sfx('newRecord');
        const note = h.regionNote(e.region);
        this.banner(`${e.region}지역 클리어!`, note ?? `${REGIONS[e.region - 1].name}의 요괴를 모두 물리쳤어요`, '#ffd34d', 2600);
        this.confetti();
        break;
      }
      case 'over': break;
      case 'ending': this.confetti(); break;
    }
  }

  private roundStart(n: number, first: boolean) {
    const def = roundDef(n);
    if (this.drawnRound !== n) { this.drawRoundBoard(n); this.drawnRound = n; }
    this.showRegionBg(def.region, def.boss);
    this.clearPools();
    this.hurryTxt.setVisible(false);
    this.hooks?.bgm(def.boss ? 'boss' : 'main');
    const look = REGIONS[def.region - 1];
    if (def.boss) this.banner('대장전!', look.boss, '#ff4d6d', 1600);
    // 1지역은 연습 라운드 (쓰러져도 목숨 그대로) · 그다음 지역 첫 라운드에서 목숨이 줄기 시작한다고 알린다
    else if (n === 1) this.banner(`${def.region}지역 · ${look.name}`, `라운드 1 · 1지역은 쓰러져도 목숨이 줄지 않아요 (저승사자는 빼고)`, '#ffd34d', 2200);
    else if (n === FREE_LIFE_ROUNDS + 1) this.banner(`${def.region}지역 · ${look.name}`, `라운드 ${n} · 이제부터 쓰러지면 목숨 -1`, '#ffd34d', 2200);
    else if (first || (n - 1) % 8 === 0) this.banner(`${def.region}지역 · ${look.name}`, `라운드 ${n}`, '#ffd34d', 1600);
    else this.banner(`라운드 ${n}`, '', '#ffffff', 1200);
  }

  /** 판 그림 (지역 배경이 지금 보이면 판 바탕을 반투명으로) */
  private drawRoundBoard(n: number) {
    const def = roundDef(n);
    drawBoard(this, def, this.bgRegion === def.region && this.bgImg.visible);
    this.boardImg.setTexture('board').setDisplaySize(BOARD_W, BOARD_H);
  }

  /** 지역 배경 보이기 (처음이면 불러온 뒤). 대장전이면 다음 지역 배경도 미리 불러 둔다 */
  private showRegionBg(region: number, boss: boolean) {
    if (this.bgRegion !== region) {
      this.wantRegion = region;
      // 지금 보이는 배경(this.bgRegion)은 새 배경이 올 때까지 지우지 않는다
      loadRegionBg(this, region, (ok) => {
        if (this.wantRegion !== region || !this.bgImg.active) return;
        this.bgRegion = region;
        if (ok) coverBg(this.bgImg.setTexture(bgKey(region)).setVisible(true), W, 540);
        else this.bgImg.setVisible(false);
        this.bgShade.setVisible(ok);
        if (this.drawnRound && roundDef(this.drawnRound).region === region) this.drawRoundBoard(this.drawnRound);
      }, [this.bgRegion]);
    }
    if (boss && region < REGIONS.length) loadRegionBg(this, region + 1, () => {}, [region, this.bgRegion]);
  }

  // ---------------- 연출 조각 ----------------

  private banner(big: string, small: string, color: string, ms = 1400) {
    const cx = BX + BOARD_W / 2, cy = BY + BOARD_H / 2 - 30;
    const a = text(this, cx, cy, big, 44, color, 8).setDepth(15);
    const b = small ? text(this, cx, cy + 44, small, 20, '#ffffff', 5).setDepth(15) : null;
    const objs = b ? [a, b] : [a];
    this.tweens.add({ targets: objs, scale: { from: 0.4, to: 1 }, duration: 260, ease: 'Back.Out' });
    this.tweens.add({ targets: objs, alpha: 0, delay: ms, duration: 300, onComplete: () => objs.forEach((o) => o.destroy()) });
  }

  private popup(x: number, y: number, s: string, size: number, color: string) {
    if (!s) return;
    const t = text(this, x, y, s, size, color, 4).setDepth(14);
    this.tweens.add({ targets: t, y: y - 34, alpha: { from: 1, to: 0 }, duration: 900, ease: 'Cubic.Out', onComplete: () => t.destroy() });
  }

  private burst(x: number, y: number, color: number, n: number, dist: number) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const v = dist * 3.2;
      this.parts.emit({
        key: i % 2 ? 'dot' : 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.02,
        life: 380 + Math.random() * 160, color, s0: 0.5 + Math.random() * 0.5, s1: 0.2, spin: 470,
      });
    }
  }

  private sparkle(x: number, y: number) {
    const d = this.add.image(x, y, 'star').setTint(0xffe066).setDepth(13);
    this.tweens.add({ targets: d, scale: { from: 1.4, to: 0 }, angle: 120, duration: 360, onComplete: () => d.destroy() });
  }

  private confetti(n = 40) {
    const cols = [0xff4d6d, 0xffd34d, 0x4cb86a, 0x3d8bff, 0xff9ad5];
    for (let i = 0; i < n; i++) {
      const x = BX + Math.random() * BOARD_W;
      this.parts.emit({
        key: i % 3 ? 'dot' : 'star', x, y: BY - 10 - Math.random() * 60, vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 120,
        g: 140, drag: 0.7, life: 1600 + Math.random() * 1000, color: cols[i % cols.length], s0: 0.55, s1: 0.4, spin: (Math.random() - 0.5) * 720,
      });
    }
  }

  /** 판 전체가 잠깐 하얗게 (color 로 다른 빛) */
  private flashBoard(alpha: number, ms: number, color = 0xffffff) {
    this.tweens.killTweensOf(this.flash);
    this.flash.setFillStyle(color, 1).setVisible(true).setAlpha(alpha);
    this.tweens.add({ targets: this.flash, alpha: 0, duration: ms, ease: 'Quad.Out', onComplete: () => this.flash.setVisible(false) });
  }

  /** 퍼지는 고리 + 빛 + 불꽃 (x, y 화면 좌표) */
  private blast(x: number, y: number, color: number, r: number, sparks: number, speed: number) {
    this.parts.emit({ key: 'flare', x, y, life: 260, color, s0: r / 40, s1: r / 18, alpha: 0.9, add: true });
    this.parts.emit({ key: 'ring', x, y, life: 420, color, s0: 0.3, s1: r / 28, alpha: 1 });
    for (let i = 0; i < sparks; i++) {
      const a = (i / sparks) * Math.PI * 2 + Math.random() * 0.5;
      const v = speed * (0.55 + Math.random() * 0.6);
      this.parts.emit({
        key: i % 3 ? 'dot' : 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25, g: 420, drag: 0.15,
        life: 420 + Math.random() * 320, color: i % 4 ? color : 0xffffff, s0: 0.45 + Math.random() * 0.45, s1: 0.1, spin: (Math.random() - 0.5) * 900,
      });
    }
  }

  /**
   * 한 번에 요괴 n 마리: 1 = 작게 (고리 · 불꽃 몇 개 · 점수), 2부터 'n연쇄!' 글자 · 흔들림 · 색이 커진다.
   * 4 이상은 번쩍임 + 고리 여러 겹 + 칭찬 한마디.
   */
  private chainFx(x: number, y: number, n: number, score: number) {
    const k = Math.min(n, 7);
    const col = chainColor(k);
    this.blast(x, y, col, 26 + k * 14, 6 + k * 5, 150 + k * 45);
    for (let i = 1; i < Math.min(k - 1, 3); i++) {
      this.time.delayedCall(90 * i, () => this.parts.emit({ key: 'ring', x, y, life: 460, color: col, s0: 0.4, s1: (34 + k * 16 + i * 14) / 28, alpha: 0.85 }));
    }
    const cx = Phaser.Math.Clamp(x, BX + 60, BX + BOARD_W - 60);
    const cy = Math.max(BY + 70, y);
    this.popup(cx, cy - 10, `+${score.toLocaleString()}`, 18 + k * 2, k >= 2 ? hex(col) : '#ffffff');
    if (n >= 2) {
      const t = text(this, cx, cy - 44, `${n}연쇄!`, 22 + k * 4, hex(col), 5 + Math.min(k, 5)).setDepth(15);
      this.tweens.add({ targets: t, scale: { from: 0.3, to: 1 }, angle: { from: -12, to: 0 }, duration: 240, ease: 'Back.Out' });
      this.tweens.add({ targets: t, y: cy - 78, alpha: 0, delay: 520 + k * 60, duration: 420, ease: 'Cubic.In', onComplete: () => t.destroy() });
      this.cameras.main.shake(70 + k * 30, 0.0015 + k * 0.0012);
    }
    if (n >= 4) {
      this.flashBoard(0.12 + Math.min(k - 4, 3) * 0.06, 260);
      const word = n >= 6 ? '최고예요!!' : n >= 5 ? '굉장해요!' : '대단해요!';
      this.popup(cx, cy - 104, word, 20 + k * 2, '#ffffff');
    }
  }

  /** 정보판의 목숨 하트가 '퐁' (idx 사람) */
  private heartPop(idx: number) {
    const H = this.pHud[idx];
    if (!H) return;
    const x0 = idx === 0 ? HUD_L : HUD_R;
    const hx = x0 + 50, hy = 206;
    const heart = this.add.image(hx, hy, 'heart').setDepth(17).setDisplaySize(HEART_W, HEART_H);
    this.tweens.add({ targets: heart, scale: { from: heart.scaleX, to: heart.scaleX * 3 }, alpha: { from: 1, to: 0 }, duration: 700, ease: 'Cubic.Out', onComplete: () => heart.destroy() });
    this.tweens.add({ targets: H.lives, scale: { from: 1.8, to: 1 }, duration: 420, ease: 'Back.Out' });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.parts.emit({ key: i % 2 ? 'star' : 'dot', x: hx, y: hy, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, drag: 0.05, life: 520, color: 0xff6fb0, s0: 0.6, s1: 0.1, spin: 400 });
    }
  }

  /**
   * H·A·P·P·Y 다섯 글자 완성: 정보판의 글자 자리에서 다섯 글자가 판 위쪽 가운데로 날아와 크게 줄 서고 (칸마다 LETTER_COLORS), 무지개 빛 · 불꽃,
   * '보너스! 목숨 +1' (목숨이 이미 가득이면 '+1' 없이, 둘이 하기: 누가), 라운드를 건너뛰면 '다음 라운드로!'. 엔진은 1초 뒤 다음 라운드로 가므로
   * 그 라운드 시작 글자(판 가운데)와 겹치지 않게 위쪽에 두고, 다음 라운드 시작 연출 동안 사라진다.
   */
  private lettersFx(idx: number, s: GameState, skip: boolean, gained: boolean) {
    const cols = LETTER_COLORS;
    const n = LETTERS.length;
    const rainbow = [0xff4d6d, 0xff9a3c, 0xffd34d, 0x4cb86a, 0x4dd2ff, 0x3d8bff, 0xb388ff];
    const x0 = idx === 0 ? HUD_L : HUD_R;
    const cx = BX + BOARD_W / 2, cy = BY + 88;
    this.flashBoard(0.45, 480, 0xfff0a8);
    this.time.delayedCall(160, () => this.flashBoard(0.25, 380, 0xffc2e6));
    const objs: Phaser.GameObjects.GameObject[] = [];
    LETTERS.forEach((ch, k) => {
      const tx = cx + (k - (n - 1) / 2) * 96;
      const t = text(this, letterX(x0, k), 244, ch, 64, hex(cols[k]), 10).setDepth(17).setScale(0.3);
      objs.push(t);
      this.tweens.add({
        targets: t, x: tx, y: cy, scale: 1, duration: 520, delay: k * 110, ease: 'Back.Out',
        onComplete: () => {
          this.parts.emit({ key: 'flare', x: tx, y: cy, life: 700, color: cols[k], s0: 1.2, s1: 2.6, alpha: 0.9, add: true });
          this.blast(tx, cy, cols[k], 46, 8, 220);
          // 도착한 뒤 차례로 통통
          this.tweens.add({ targets: t, y: cy - 16, duration: 160, delay: (n - 1 - k) * 70 + 120, yoyo: true, repeat: 2, ease: 'Sine.Out' });
        },
      });
      // 날아가는 길에 반짝이 꼬리
      for (let j = 1; j <= 4; j++) {
        this.time.delayedCall(k * 110 + j * 90, () => this.parts.emit({ key: 'star', x: t.x, y: t.y, life: 380, color: cols[k], s0: 0.8, s1: 0.1, spin: 300 }));
      }
    });
    // 무지개 고리가 차례로 퍼진다
    rainbow.forEach((c, i) => this.time.delayedCall(560 + i * 70, () => this.parts.emit({ key: 'ring', x: cx, y: cy, life: 620, color: c, s0: 0.6, s1: (150 + i * 26) / 28, alpha: 0.9 })));
    this.time.delayedCall(600, () => {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const v = 260 + Math.random() * 200;
        this.parts.emit({ key: i % 2 ? 'star' : 'dot', x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, g: 380, drag: 0.2, life: 900, color: rainbow[i % rainbow.length], s0: 0.8, s1: 0.15, spin: 600 });
      }
    });
    const who = s.players.length > 1 ? `${idx + 1}P ` : '';
    const bonus = text(this, cx, cy + 66, gained ? `${who}보너스! 목숨 +1` : `${who}보너스!`, 30, '#ff9ad5', 7).setDepth(17).setScale(0);
    objs.push(bonus);
    this.tweens.add({ targets: bonus, scale: 1, delay: 560, duration: 300, ease: 'Back.Out' });
    if (skip) {
      const go = text(this, cx, cy + 102, '다음 라운드로!', 24, '#9fd6ff', 6).setDepth(17).setAlpha(0);
      objs.push(go);
      this.tweens.add({ targets: go, alpha: 1, x: { from: cx - 40, to: cx }, delay: 850, duration: 260, ease: 'Cubic.Out' });
    }
    this.confetti(50);
    this.cameras.main.shake(200, 0.004);
    this.tweens.add({ targets: objs, y: '-=30', alpha: 0, delay: 2300, duration: 450, ease: 'Cubic.In', onComplete: () => objs.forEach((o) => o.destroy()) });
  }

  /** 라운드 클리어: 번쩍 + 'CLEAR!' 도장 + 판 여기저기 불꽃 · 꽃가루. 대장 라운드는 더 크게 (아래 지역 클리어 글자와 겹치지 않게 위쪽에) */
  private clearFx(boss: boolean) {
    this.flashBoard(boss ? 0.75 : 0.5, boss ? 520 : 360);
    const cx = BX + BOARD_W / 2, cy = BY + BOARD_H / 2 - (boss ? 150 : 40);
    const big = text(this, cx, cy, 'CLEAR!', boss ? 84 : 68, boss ? '#ff6fb0' : '#ffd34d', boss ? 12 : 10).setDepth(16);
    const small = boss ? null : text(this, cx, cy + 50, '라운드 클리어!', 24, '#ffffff', 6).setDepth(16);
    const objs = small ? [big, small] : [big];
    this.tweens.add({ targets: big, scale: { from: 2.6, to: 1 }, angle: { from: -14, to: -4 }, duration: 380, ease: 'Back.Out' });
    if (small) this.tweens.add({ targets: small, scale: { from: 0, to: 1 }, delay: 160, duration: 260, ease: 'Back.Out' });
    this.tweens.add({ targets: big, scale: 1.08, delay: 420, duration: 260, yoyo: true, repeat: 1, ease: 'Sine.InOut' });
    this.tweens.add({ targets: objs, y: `-=40`, alpha: 0, delay: boss ? 1900 : 1500, duration: 420, ease: 'Cubic.In', onComplete: () => objs.forEach((o) => o.destroy()) });
    // 글자 뒤 빛 + 불꽃
    this.blast(cx, cy, boss ? 0xff6fb0 : 0xffd34d, boss ? 150 : 110, boss ? 36 : 24, boss ? 420 : 330);
    // 판 여기저기 터지는 불꽃 (시간차)
    const cols = [0xffd34d, 0xff6fb0, 0x4dd2ff, 0x4cb86a, 0xb388ff];
    const n = boss ? 8 : 5;
    for (let i = 0; i < n; i++) {
      this.time.delayedCall(140 + i * (boss ? 150 : 170), () => {
        const x = BX + 70 + Math.random() * (BOARD_W - 140), y = BY + 80 + Math.random() * (BOARD_H - 200);
        this.blast(x, y, cols[i % cols.length], boss ? 70 : 55, boss ? 14 : 10, boss ? 260 : 210);
      });
    }
    this.confetti(boss ? 70 : 36);
    if (boss) this.time.delayedCall(600, () => this.flashBoard(0.35, 360));
    this.cameras.main.shake(boss ? 320 : 160, boss ? 0.008 : 0.003);
  }

  private flashHurry() {
    this.hurryTxt.setVisible(true).setAlpha(1).setScale(1);
    this.tweens.add({ targets: this.hurryTxt, scale: { from: 1.3, to: 1 }, duration: 300, yoyo: false });
    this.tweens.add({ targets: this.hurryTxt, alpha: 0, delay: 1600, duration: 300, onComplete: () => this.hurryTxt.setVisible(false) });
  }

  // ---------------- 그리기 ----------------

  update() {
    const t0 = this.lastNow;
    const ok = this.advance(250);
    this.frameMs = t0 ? this.lastNow - t0 : 16;
    this.parts.update(this.frameMs);
    if (!ok) return;
    this.frame++;
    this.render(this.run!.s);
    if (this.says.length) this.placeSays();
  }

  /** 거품 쏘기 · 점프: 소리 + 쏘는 자세 */
  private fireJump(e: GameEvent & { t: 'fire' | 'jump' }, p: Player | null) {
    const h = this.hooks!;
    if (e.t === 'jump') { h.sfx('jump', { volume: 0.6 }); return; }
    this.fireT[e.p] = 10;
    if (p?.fireCross) h.sfx('bubbleFire', { rate: 1.6, volume: 0.7 });
    else h.sfx('bubbleShoot', { rate: charRate(p?.character ?? 'rat') });
  }

  /** 시간만큼 판을 돌린다 (그리지 않는다). 판이 있으면 true */
  private advance(maxFrame: number): boolean {
    const run = this.run;
    const now = performance.now();
    const delta = this.lastNow ? now - this.lastNow : 0;
    this.lastNow = now;
    if (!run || !this.hooks) return false;
    if (this.hooks.frame?.(delta)) return true;
    run.update(delta, () => this.hooks!.input(), maxFrame);
    return true;
  }

  /**
   * 탭을 숨겨 Phaser 가 멈춘 동안 (둘이 하기 방장): 바깥 타이머가 불러 판을 계속 돌린다 — 손님 화면이 멈추지 않게.
   * 숨긴 탭의 타이머는 1초에 한 번쯤만 불리므로 한 번에 1초까지 따라잡는다.
   */
  pump() { this.advance(1000); }

  private render(s: GameState) {
    const run = this.run!;
    if (this.drawnRound !== s.round) this.roundStart(s.round, false);
    const tick = s.tick + run.alpha;
    this.fx.clear();
    this.renderItems(s, run, tick);
    this.renderFoes(s, run, tick);
    this.renderBoss(s, run, tick);
    this.renderPlayers(s, run, tick);
    this.renderBubbles(s, run, tick);
    this.renderShots(s, run, tick);
    this.renderEffects(s, tick);
    this.renderCrosses(s, run, tick);
    this.updateHud(s);
    if (s.hurry && s.phase === 'play' && !this.hurryTxt.visible && (s.tick % 120) < 2) {
      // 서둘러 중에는 판 테두리가 붉게 깜빡
      const m = this.textures.exists('ui-frame') ? FRAME_EDGE + 2 : 2; // 그림 테두리가 판 안쪽을 덮는 만큼 안으로
      this.fx.lineStyle(4, 0xff4d6d, 0.8).strokeRect(BX + m, BY + m, BOARD_W - m * 2, BOARD_H - m * 2);
    }
  }

  private sync<T extends { id: number }, O extends Phaser.GameObjects.GameObject>(
    pool: Map<number, O>, list: readonly T[], make: (v: T) => O, draw: (o: O, v: T) => void,
  ) {
    const seen = new Set<number>();
    for (const v of list) {
      seen.add(v.id);
      let o = pool.get(v.id);
      if (!o) { o = make(v); pool.set(v.id, o); }
      draw(o, v);
    }
    for (const [id, o] of pool) if (!seen.has(id)) { o.destroy(); pool.delete(id); }
  }

  private renderItems(s: GameState, run: Run, tick: number) {
    this.sync(this.items, s.items, (it: Item) => this.add.image(0, 0, itemKey(it.kind, it.value)).setDepth(2).setDisplaySize(30, 30), (o, it) => {
      const p = run.lerp(`i${it.id}`, it.x, it.y);
      o.setPosition(sx(p.x + BODY / 2), sy(p.y + BODY / 2) + 2 + (it.grounded ? Math.sin((s.tick + it.id * 7) / 10) * 1.5 : 0));
      o.setAlpha(it.ttl < 120 && (s.tick >> 2) & 1 ? 0.35 : 1);
      const look = CROSS_LOOK[it.kind];
      if (it.kind === 'diamond' || look) {
        // 반짝이는 것: 크기가 숨 쉬듯 · 가끔 별
        const k = (look ? 38 : 32) * (1 + Math.sin(tick / 5 + it.id) * 0.1);
        o.setDisplaySize(k, k);
        if (this.frame % 9 === it.id % 9) {
          this.parts.emit({ key: 'star', x: o.x + (Math.random() - 0.5) * 26, y: o.y + (Math.random() - 0.5) * 26, life: 420, color: look?.flash ?? 0xffffff, s0: 0.55, s1: 0, spin: 300 });
        }
      }
    });
  }

  private renderFoes(s: GameState, run: Run, tick: number) {
    this.sync(this.foes, s.enemies, (e: Enemy) => {
      const im = this.add.image(0, 0, enemyKey(e.type)).setDepth(3);
      im.setData('base', (e.type === 'reaper' ? FOE_PX + 10 : FOE_PX) / Math.max(im.width, im.height));
      return im;
    }, (o, e) => {
      const p = run.lerp(`e${e.id}`, e.x, e.y);
      const base = o.getData('base') as number;
      const flyer = e.type === 'ghost' || e.type === 'wing' || e.type === 'wisp' || e.type === 'laser' || e.type === 'reaper';
      const ph = tick / 6 + e.id;
      let sxk = 1, syk = 1, dy = 0;
      if (s.freeze > 0) { /* 멈춤 */ } else if (flyer) dy = Math.sin(ph / 1.5) * 2.5;
      else if (e.grounded && e.vx !== 0) { const k = Math.abs(Math.sin(ph)); syk = 1 - 0.08 * k; sxk = 1 + 0.06 * k; dy = -k * 2; }
      else if (!e.grounded) { syk = 1.08; sxk = 0.94; }
      o.setPosition(sx(p.x + BODY / 2), sy(p.y + BODY) - (FOE_PX / 2) * syk + 2 + dy);
      o.setScale(base * sxk, base * syk);
      o.setFlipX(e.dir < 0);
      if (s.freeze > 0) o.setTint(0x9fd6ff);
      else if (e.type === 'reaper') { o.clearTint(); o.setAlpha(0.75 + Math.sin(tick / 5) * 0.2); }
      else if (e.angry) o.setTint((tick >> 3) & 1 ? 0xff6a6a : 0xff9a9a);
      else o.clearTint();
    });
  }

  private renderBoss(s: GameState, run: Run, tick: number) {
    const bo = s.boss;
    this.bossBar.clear();
    if (!bo) {
      if (this.boss) { this.boss.destroy(); this.boss = null; }
      this.bossName.setText('');
      return;
    }
    if (!this.boss) {
      this.boss = this.add.image(0, 0, bossKey(bo.region)).setDepth(3);
      this.boss.setData('base', (BOSS_BODY * PX * 1.3) / Math.max(this.boss.width, this.boss.height));
    }
    const im = this.boss;
    const p = run.lerp('boss', bo.x, bo.y);
    const base = im.getData('base') as number;
    const wob = Math.sin(tick / 8) * 0.04;
    im.setPosition(sx(p.x + BOSS_BODY / 2), sy(p.y + BOSS_BODY / 2));
    im.setScale(base * (1 + wob), base * (1 - wob));
    im.setFlipX(bo.vx < 0);
    if (bo.dying) { im.setAngle(bo.dying * 6); im.setAlpha(Math.max(0, 1 - bo.dying / 120)); }
    else { im.setAngle(Math.sin(tick / 20) * 4); im.setAlpha(1); }
    if (bo.flash > 0) im.setTintFill(0xffffff); else if (s.freeze > 0) im.setTint(0x9fd6ff); else im.clearTint();
    // 체력 줄 (판 위쪽)
    const w = 260, x = BX + (BOARD_W - w) / 2, y = BY + 26;
    this.bossBar.fillStyle(0x2a1a10, 0.85).fillRoundedRect(x - 3, y - 3, w + 6, 16, 8);
    this.bossBar.fillStyle(0xeee2c8, 1).fillRoundedRect(x, y, w, 10, 5);
    const k = bo.maxHp ? bo.hp / bo.maxHp : 0;
    if (k > 0) this.bossBar.fillStyle(0xff4d6d, 1).fillRoundedRect(x, y, Math.max(10, w * k), 10, 5);
    this.bossName.setText(REGIONS[bo.region - 1].boss).setPosition(BX + BOARD_W / 2, BY + 14);
  }

  private renderPlayers(s: GameState, run: Run, tick: number) {
    s.players.forEach((real: Player, i) => {
      const sp = this.heroes[i];
      const ride = this.rideBub[i];
      const tag = this.tags[i];
      if (!sp) return;
      // 둘이 하기 손님: 예측이 고쳐진 상대는 몇 프레임에 걸쳐 다가간다 (GuestSession.smoothed)
      const guess = s.phase === 'play' ? run.override?.(i) ?? null : null;
      const pl = guess ?? real;
      if (pl.mode === 'out') { sp.setVisible(false); ride.setVisible(false); tag?.setVisible(false); return; }
      sp.setVisible(true);
      const p = guess ? { x: guess.x, y: guess.y } : run.lerp(`p${i}`, pl.x, pl.y);
      let x = sx(p.x + BODY / 2), y = sy(p.y + BODY) + 1;
      let frame: number = SIDE.idle;
      // 보글 전용 동작 (거품 불기 · 만세 · 어질어질 · 앉기): 그림이 있을 때만, 없으면 공용 시트 칸 그대로
      let act: [string, number] | null = null;
      let scx = 1, scy = 1, angle = 0, alpha = 1;
      ride.setVisible(false);
      if (s.phase === 'intro') {
        // 거품을 타고 위에서 내려온다
        const k = Math.min(1, (s.phaseT + run.alpha) / TIMES.intro);
        const e = 1 - Math.pow(1 - k, 3);
        y = BY - 30 + (y - (BY - 30)) * e;
        ride.setVisible(k < 0.98).setPosition(x, y - 18).setAlpha(1 - k * 0.6);
        if (k < 0.98) { frame = SIDE.jumpDown; act = heroAct(this, pl.character, 'sit'); }
      } else if (pl.mode === 'dead') {
        frame = SIDE.hurt;
        act = heroAct(this, pl.character, 'dizzy');
        angle = Math.sin(tick / 3) * 14 * (pl.dir < 0 ? -1 : 1);
        const k = 1 - pl.timer / TIMES.dead;
        y -= Math.sin(Math.min(1, k * 2) * Math.PI) * 30;
        alpha = pl.timer < 30 ? pl.timer / 30 : 1;
      } else {
        const moving = pl.vx !== 0;
        if (this.fireT[i] > 0) { frame = SIDE.attack; act = heroAct(this, pl.character, 'blow'); }
        else if (!pl.grounded) frame = pl.vy < 0 ? SIDE.jumpUp : SIDE.jumpDown;
        else if (moving) frame = RUN_CYCLE[Math.floor(tick / 5) % RUN_CYCLE.length];
        else if (s.phase === 'clear' && (act = heroAct(this, pl.character, 'cheer'))) {
          // 라운드 클리어: 가만히 서 있으면 만세하며 폴짝폴짝 (화면만)
          y -= Math.abs(Math.sin(tick / 7 + i)) * 9;
        }
        if (!pl.grounded) { const up = pl.vy < 0; scy = up ? 1.08 : 1.02; scx = up ? 0.94 : 0.98; }
        if (this.landT[i] > 0) { const k = this.landT[i] / 8; scy = 1 - 0.14 * k; scx = 1 + 0.12 * k; }
        if (pl.invuln > 0 && (Math.floor(tick) >> 2) & 1) alpha = 0.35;
        if (pl.carried) { frame = SIDE.hurt; act = heroAct(this, pl.character, 'dizzy'); angle = Math.sin(tick / 3) * 20; }
      }
      if (act) sp.setTexture(act[0], act[1]); else sp.setTexture(`hero-${pl.character}`, frame);
      sp.setPosition(x, y).setScale(HERO_SCALE * scx, HERO_SCALE * scy).setAngle(angle).setAlpha(alpha);
      sp.setFlipX(pl.dir < 0);
      tag?.setVisible(true).setPosition(x, y - TAG_DY).setAlpha(alpha);
    });
  }

  private renderBubbles(s: GameState, run: Run, tick: number) {
    this.sync(this.bubbles, s.bubbles, (b: Bubble) => this.makeBubble(s, b), (c, b) => {
      if (c.getData('kind') !== b.kind) {
        // 빈 거품이 요괴를 가뒀다 → 새로
        c.removeAll(true);
        this.fillBubble(c, s, b);
      }
      const p = run.lerp(`b${b.id}`, b.x, b.y);
      let x = sx(p.x + BODY / 2), y = sy(p.y + BODY / 2);
      const grow = b.phase === 'shot' ? 0.55 + 0.45 * Math.min(1, b.age / 8) : 1;
      const wob = Math.sin(tick / 9 + b.id) * 0.045;
      let warn = false;
      if (b.kind === 'empty' && b.age > BUBBLE.emptyLife - 150) warn = true;
      if (b.kind === 'trap' && b.age > BUBBLE.trapLife - 150) { warn = true; x += Math.sin(tick * 1.7) * 1.6; }
      c.setPosition(x, y).setScale(grow * (1 + wob), grow * (1 - wob));
      const ring = c.getData('ring') as Phaser.GameObjects.Image;
      if (b.kind === 'empty' || b.kind === 'trap') {
        const key = warn && (Math.floor(tick) >> 3) & 1 ? 'bub-warn' : (c.getData('ringKey') as string);
        if (ring.texture.key !== key) ring.setTexture(key);
      }
      const foe = c.getData('foe') as Phaser.GameObjects.Image | undefined;
      if (foe) {
        foe.setAngle(Math.sin(tick / 7 + b.id) * 12);
        if (warn) foe.setTint(0xff9a9a); else foe.clearTint();
      }
    });
  }

  private makeBubble(s: GameState, b: Bubble) {
    const c = this.add.container(0, 0).setDepth(5);
    this.fillBubble(c, s, b);
    return c;
  }

  private fillBubble(c: Phaser.GameObjects.Container, s: GameState, b: Bubble) {
    c.setData('kind', b.kind);
    c.setData('foe', undefined);
    let key: string;
    if (b.kind === 'trap') {
      key = 'bub-trap';
      const foe = this.add.image(0, 0, enemyKey(b.enemy ?? 'wisp'));
      foe.setScale((BUB_PX * 0.72) / Math.max(foe.width, foe.height));
      c.add(foe);
      c.setData('foe', foe);
    } else if (b.kind === 'letter') key = `bub-letter-${b.letter}`;
    else if (b.kind === 'empty') key = `bub-${s.players[b.owner]?.character ?? 'rat'}`;
    else key = `bub-${b.kind}`;
    const ring = this.add.image(0, 0, key).setDisplaySize(BUB_PX, BUB_PX);
    c.add(ring);
    c.setData('ring', ring);
    c.setData('ringKey', key);
  }

  private renderShots(s: GameState, run: Run, tick: number) {
    this.sync(this.shots, s.shots.filter((o) => o.kind !== 'laser'), (o) => {
      const im = this.add.image(0, 0, `shot-${o.kind}`).setDepth(6);
      if (o.kind === 'fire') im.setDisplaySize(o.w * PX * 1.1, o.h * PX * 1.8);
      else im.setDisplaySize(Math.max(o.w, o.h) * PX * 1.2, Math.max(o.w, o.h) * PX * 1.2);
      return im;
    }, (im, o) => {
      const p = run.lerp(`s${o.id}`, o.x, o.y);
      im.setPosition(sx(p.x + o.w / 2), sy(p.y + o.h / 2));
      if (o.kind === 'fire') { im.setFlipX(o.vx < 0); im.setAlpha(0.8 + Math.sin(tick) * 0.2); }
      else if (o.kind === 'orb') im.setScale(im.scaleX, im.scaleX).setAngle(tick * 8);
      else im.setAngle(tick * (o.vx >= 0 ? 12 : -12));
    });
    // 레이저: 기둥
    for (const o of s.shots) {
      if (o.kind !== 'laser') continue;
      const x = sx(o.x), y = sy(o.y), w = o.w * PX, h = o.h * PX;
      this.fx.fillStyle(0xff4d6d, 0.35).fillRect(x - 3, y, w + 6, h);
      this.fx.fillStyle(0xffffff, 0.9).fillRect(x + w * 0.3, y, w * 0.4, h);
    }
  }

  private renderEffects(s: GameState, tick: number) {
    const g = this.fx;
    for (const w of s.waters) {
      for (let i = 0; i < w.trail.length; i += 2) {
        const x = sx(w.trail[i] + BODY / 2), y = sy(w.trail[i + 1] + BODY / 2) + 6;
        g.fillStyle(0x3d8bff, 0.55).fillCircle(x, y, 12);
        g.fillStyle(0x8fd3f5, 0.8).fillCircle(x - 2, y - 3, 7);
      }
      g.fillStyle(0xffffff, 0.9).fillCircle(sx(w.x + BODY / 2) - 3, sy(w.y + BODY / 2) + 2, 4);
    }
    for (const b of s.bolts) {
      const x = sx(b.x), y = sy(b.y + BODY / 2), len = BODY * PX;
      g.lineStyle(6, 0xf0a500, 0.6);
      this.zigzag(g, x, y, len, tick);
      g.lineStyle(3, 0xfff4c2, 1);
      this.zigzag(g, x, y, len, tick);
    }
    for (const f of s.flames) {
      if (f.falling) {
        const x = sx(f.x + BODY / 2), y = sy(f.y + BODY / 2);
        g.fillStyle(0xff8a3a, 0.9).fillCircle(x, y, 10);
        g.fillStyle(0xffe066, 1).fillCircle(x, y + 2, 5);
      } else {
        const x0 = sx(f.x), y0 = sy(f.y + 2 * TILE), w = f.w * PX;
        const n = Math.max(1, Math.round(w / 10));
        for (let i = 0; i < n; i++) {
          const fx = x0 + (i + 0.5) * (w / n);
          const hgt = 14 + Math.sin(tick / 3 + i * 1.7) * 5;
          g.fillStyle(0xff4d6d, 0.85).fillTriangle(fx - 6, y0, fx + 6, y0, fx, y0 - hgt);
          g.fillStyle(0xffe066, 0.95).fillTriangle(fx - 3, y0, fx + 3, y0, fx, y0 - hgt * 0.55);
        }
      }
    }
  }

  /** 십자가 효과: 불꽃 · 불 두른 사람 · 대홍수 · 번개 기둥 (엔진 상태만 보고 그린다 → 둘이 하기 손님도 같게) */
  private renderCrosses(s: GameState, run: Run, tick: number) {
    const g = this.fx;
    this.sync(this.fireballs, s.fireballs, () => this.add.image(0, 0, 'fireball').setDepth(6).setDisplaySize(58, 32), (im, f) => {
      const p = run.lerp(`f${f.id}`, f.x, f.y);
      const x = sx(p.x + BODY / 2), y = sy(p.y + BODY / 2);
      im.setPosition(x, y).setFlipX(f.vx < 0).setAlpha(0.85 + Math.sin(tick * 1.3) * 0.15);
      if (this.frame % 2 === 0) {
        this.parts.emit({ key: 'dot', x: x - Math.sign(f.vx) * 16, y: y + (Math.random() - 0.5) * 12, vx: -Math.sign(f.vx) * 40, vy: -30 - Math.random() * 40, life: 260, color: Math.random() < 0.5 ? 0xff8a3a : 0xffe066, s0: 0.7, s1: 0.1 });
      }
    });
    // 불십자가를 먹은 사람: 발밑에서 불꽃이 너울
    s.players.forEach((pl, i) => {
      if (!pl.fireCross || pl.mode !== 'play') return;
      const hero = this.heroes[i];
      if (!hero?.visible) return;
      const x = hero.x, y = hero.y;
      for (let k = 0; k < 5; k++) {
        const fx = x - 16 + k * 8;
        const hgt = 10 + Math.sin(tick / 2.5 + k * 1.9) * 5;
        g.fillStyle(0xff4d3d, 0.7).fillTriangle(fx - 5, y, fx + 5, y, fx, y - hgt);
        g.fillStyle(0xffe066, 0.85).fillTriangle(fx - 2.5, y, fx + 2.5, y, fx, y - hgt * 0.55);
      }
    });
    // 대홍수: 위에서부터 물이 차오르고 (TIMES.flood), 다 찬 뒤 빠진다 (TIMES.floodEnd 까지)
    const fl = s.flood;
    if (fl) {
      const t = fl.t + run.alpha;
      const fill = Math.min(1, t / TIMES.flood);
      const fade = t <= TIMES.flood ? 1 : Math.max(0, 1 - (t - TIMES.flood) / (TIMES.floodEnd - TIMES.flood));
      const level = BOARD_H * fill;
      g.fillStyle(0x2f7fff, 0.42 * fade).fillRect(BX, BY, BOARD_W, level);
      g.fillStyle(0x8fd3f5, 0.25 * fade).fillRect(BX, BY, BOARD_W, Math.min(level, 18));
      // 물마루 (물결) + 거품 방울
      if (fill < 1) {
        g.fillStyle(0xd8f4ff, 0.9 * fade);
        for (let x = 0; x < BOARD_W; x += 16) g.fillCircle(BX + x + 8, BY + level + Math.sin((x + tick * 9) / 22) * 5, 9);
        g.fillStyle(0x2f7fff, 0.6 * fade);
        for (let x = 0; x < BOARD_W; x += 16) g.fillCircle(BX + x, BY + level - 4 + Math.sin((x + tick * 9) / 22 + 1) * 4, 7);
      }
      for (let k = 0; k < 14; k++) {
        const bx = BX + ((k * 97 + tick * 3) % BOARD_W);
        const by = BY + level - ((k * 53 + tick * 4) % Math.max(1, level));
        g.fillStyle(0xffffff, 0.5 * fade).fillCircle(bx, by, 2 + (k % 3));
      }
    }
    // 번개 기둥: 경고 (깜빡이는 기둥 + 위 먹구름) → 내리침 (지그재그 + 빛)
    // CLEAR 중에는 번개 기둥을 그리지 않는다 (화면만)
    for (const k of s.phase === 'clear' ? [] : s.strikes) {
      const x0 = sx(k.x), w = CROSS.strikeW * PX, cx = x0 + w / 2;
      if (k.t < TIMES.strikeWarn) {
        const blink = (Math.floor(tick / 3) & 1) ? 0.28 : 0.12;
        g.fillStyle(0xfff07a, blink).fillRect(x0, BY, w, BOARD_H);
        g.lineStyle(2, 0xfff07a, 0.7);
        for (let y = BY; y < BY + BOARD_H; y += 16) { g.lineBetween(x0, y, x0, y + 8); g.lineBetween(x0 + w, y, x0 + w, y + 8); }
        g.fillStyle(0x4a4a6a, 0.85).fillEllipse(cx, BY + 8, w + 26, 22);
        g.fillStyle(0x6b6b8f, 0.9).fillEllipse(cx - 10, BY + 4, w * 0.7, 16);
      } else {
        const a = 1 - (k.t - TIMES.strikeWarn) / TIMES.strikeShow;
        g.fillStyle(0xfff4c2, 0.45 * a).fillRect(x0, BY, w, BOARD_H);
        const seg = 13;
        for (const [lw, col, al] of [[14, 0xf0a500, 0.5], [7, 0xffe066, 0.9], [3, 0xffffff, 1]] as const) {
          g.lineStyle(lw, col, al * a);
          g.beginPath();
          g.moveTo(cx, BY);
          for (let i = 1; i <= seg; i++) {
            const off = i === seg ? 0 : ((((k.id * 31 + i * 17) % 7) - 3) / 3) * (w * 0.32);
            g.lineTo(cx + off, BY + (BOARD_H * i) / seg);
          }
          g.strokePath();
        }
        g.fillStyle(0xffffff, 0.8 * a).fillEllipse(cx, BY + BOARD_H - 4, w + 20, 14);
      }
    }
  }

  private zigzag(g: Phaser.GameObjects.Graphics, x: number, y: number, len: number, tick: number) {
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 1; i <= 6; i++) g.lineTo(x + (len * i) / 6, y + ((i + Math.floor(tick / 2)) % 2 ? -7 : 7));
    g.strokePath();
  }
}

/** 십자가 먹었을 때 띠 · 빛 색 (아이템 반짝임에도) */
const CROSS_LOOK: Record<string, { big: string; small: string; color: string; flash: number }> = {
  fireCross: { big: '불십자가!', small: '불꽃 발사', color: '#ff8a3a', flash: 0xff8a3a },
  waterCross: { big: '물십자가!', small: '대홍수', color: '#5ec8ff', flash: 0x5ec8ff },
  thunderCross: { big: '천둥십자가!', small: '번개 폭풍', color: '#ffe066', flash: 0xfff07a },
};

const ITEM_NAME: Record<string, string> = {
  shoes: '빨라졌어요!', candyRange: '거품이 멀리!', candySpeed: '거품이 빨리!', candyRate: '연사!', umbrella: '라운드 건너뛰기!', clock: '요괴가 멈췄어요!',
};

/** 지역 n 을 깨면 열리는 띠 캐릭터 id (1지역은 칭호) */
export const regionUnlock = (n: number) => (n === 1 ? null : REGION_CHAR[n - 1]);
