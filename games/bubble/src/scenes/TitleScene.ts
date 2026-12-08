/**
 * 메뉴 뒤 배경 (타이틀 · 캐릭터 고르기 · 결과): 1지역(곳간) 배경 위로 거품이 떠오르고, 바닥에서 친구들이 달린다.
 * 배경을 못 불러오면 밤하늘 + 코드 발판.
 * 글자 · 버튼은 HTML (shared/brand.js 가 게임 이름을 바꿀 수 있게) — 이 장면은 그림만.
 */
import Phaser from 'phaser';
import { BOARD_BG, CHAR_IDS, ENEMY_ART, HERO_ORIGIN_Y, REGIONS, RUN_CYCLE, SIDE, bgKey, coverBg, enemyKey } from '../assets.ts';
import type { EnemyType } from '../rules.ts';
import { hiDpi } from '../ui/dpr.ts';

const W = 960, H = 540;
/** 친구들이 달리는 바닥 높이: 배경이 있으면 배경의 땅 띠, 없으면 코드 발판 위 */
const GROUND_BG = H - 34, GROUND_CODE = H - 40;

interface Walker { sp: Phaser.GameObjects.Sprite; dir: number; speed: number; t: number }

export class TitleScene extends Phaser.Scene {
  private walkers: Walker[] = [];
  private bubbles: Phaser.GameObjects.Container[] = [];
  private t = 0;
  /** 고른 캐릭터 (캐릭터 고르기 화면에서 맨 앞 친구를 바꾼다) */
  private lead = 'rat';
  private ground = GROUND_CODE;
  /** 친구들이 달릴 수 있는 오른쪽 끝 (세계 x) — 캐릭터 고르기의 오른쪽 정보 창 밑으로는 가지 않게 */
  private walkMax = W - 40;
  private zoneAt = -1;

  constructor() { super('title'); }

  create() {
    hiDpi(this);
    this.walkers = [];
    this.bubbles = [];
    this.walkMax = W - 40;
    this.zoneAt = -1;
    const hasBg = this.textures.exists(bgKey(1));
    this.ground = hasBg ? GROUND_BG : GROUND_CODE;
    if (hasBg) {
      coverBg(this.add.image(0, 0, bgKey(1)), W, H);
    } else {
      const g = this.add.graphics();
      g.fillGradientStyle(BOARD_BG, BOARD_BG, 0x4a3f7a, 0x4a3f7a, 1);
      g.fillRect(0, 0, W, H);
      // 별
      g.fillStyle(0xffffff, 0.35);
      for (let i = 0; i < 70; i++) g.fillCircle(Phaser.Math.Between(0, W), Phaser.Math.Between(0, H * 0.75), Phaser.Math.FloatBetween(0.6, 2));
      // 바닥 발판
      const look = REGIONS[0];
      for (let x = 0; x < W; x += 20) {
        g.fillStyle(look.edge, 1); g.fillRect(x, H - 40, 20, 40);
        g.fillStyle(look.tile, 1); g.fillRoundedRect(x + 1, H - 39, 18, 37, 4);
        g.fillStyle(look.top, 1); g.fillRect(x + 1, H - 39, 18, 5);
      }
    }
    const picks = ['rat', 'tiger', 'rabbit', 'pig', 'dragon'];
    picks.forEach((id, i) => {
      const sp = this.add.sprite(120 + i * 180, this.ground, `hero-${id}`, SIDE.idle).setOrigin(0.5, HERO_ORIGIN_Y).setScale(0.4);
      this.walkers.push({ sp, dir: i % 2 ? -1 : 1, speed: 0.5 + (i % 3) * 0.2, t: i * 37 });
    });
    this.time.addEvent({ delay: 650, loop: true, callback: () => this.spawnBubble() });
    for (let i = 0; i < 8; i++) this.spawnBubble(Phaser.Math.Between(60, H - 60));
    this.game.events.on('bubble-lead', this.setLead, this);
    this.events.once('shutdown', () => this.game.events.off('bubble-lead', this.setLead, this));
    this.setLead(this.lead);
  }

  private setLead(id: string) {
    this.lead = id;
    const w = this.walkers[0];
    if (w && this.textures.exists(`hero-${id}`)) w.sp.setTexture(`hero-${id}`, SIDE.idle);
  }

  private spawnBubble(y = H + 30) {
    const ids = CHAR_IDS;
    const id = ids[Phaser.Math.Between(0, ids.length - 1)];
    const c = this.add.container(Phaser.Math.Between(30, W - 30), y);
    const size = Phaser.Math.Between(36, 64);
    if (Math.random() < 0.35) {
      const types = Object.keys(ENEMY_ART).filter((t) => t !== 'reaper') as EnemyType[];
      const e = this.add.image(0, 0, enemyKey(types[Phaser.Math.Between(0, types.length - 1)]));
      e.setScale((size * 0.75) / e.width);
      c.add(e);
      c.add(this.add.image(0, 0, 'bub-trap').setDisplaySize(size, size));
    } else c.add(this.add.image(0, 0, `bub-${id}`).setDisplaySize(size, size));
    c.setData('vy', Phaser.Math.FloatBetween(0.3, 0.8));
    c.setData('ph', Math.random() * 6);
    c.setDepth(1);
    this.bubbles.push(c);
  }

  /**
   * 화면의 HTML 창(캐릭터 고르기의 오른쪽 정보 창 .select .pick)이 바닥 띠를 덮으면 그 왼쪽 끝까지만 달린다.
   * 창 위치는 화면 크기 · 메뉴가 바뀔 때 달라지므로 0.5초마다 다시 잰다 (없으면 화면 끝까지).
   */
  private walkZone() {
    if (this.zoneAt >= 0 && this.t - this.zoneAt < 30) return;
    this.zoneAt = this.t;
    let max = W - 40;
    const cv = this.game.canvas;
    const box = document.querySelector<HTMLElement>('.select .pick');
    if (cv && box) {
      const c = cv.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (c.width && c.height && b.width && b.height) {
        const sx = W / c.width, sy = H / c.height;
        const top = (b.top - c.top) * sy, bottom = (b.bottom - c.top) * sy;
        const left = (b.left - c.left) * sx;
        // 친구 키 ≈ 70 (0.4 배) — 바닥 띠(ground - 70 ~ ground)와 겹치면 창 왼쪽 앞에서 돌아선다
        if (bottom > this.ground - 70 && top < this.ground) max = Math.max(80, Math.min(max, left - 36));
      }
    }
    this.walkMax = max;
  }

  update(_time: number, delta: number) {
    const k = Math.min(delta, 50) / 16.67;
    this.t += k;
    this.walkZone();
    for (const w of this.walkers) {
      w.t += k;
      // 창이 새로 생겨 이미 그 밑에 있으면 보이는 곳으로 옮긴다
      if (w.sp.x > this.walkMax + 4) { w.sp.x = Math.max(40, this.walkMax - (w.speed * 60) % 120); w.dir = -1; }
      w.sp.x += w.dir * w.speed * k;
      if (w.sp.x < 40) w.dir = 1;
      if (w.sp.x > this.walkMax) w.dir = -1;
      w.sp.setFlipX(w.dir < 0);
      w.sp.setFrame(RUN_CYCLE[Math.floor(w.t / 6) % RUN_CYCLE.length]);
    }
    this.bubbles = this.bubbles.filter((c) => {
      c.y -= (c.getData('vy') as number) * k;
      c.x += Math.sin(this.t / 40 + (c.getData('ph') as number)) * 0.3 * k;
      const s = 1 + Math.sin(this.t / 12 + (c.getData('ph') as number)) * 0.04;
      c.setScale(s, 2 - s);
      if (c.y < -50) { c.destroy(); return false; }
      return true;
    });
  }
}
