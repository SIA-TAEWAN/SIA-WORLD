/** 메뉴 뒤 그림 (타이틀 · 직업 고르기 · 결과): 곳간 길 배경 + 다섯 모험가가 서 있다. 고른 직업은 앞으로 나와 밝게 */
import Phaser from 'phaser';
import { HERO_IDS, SHEETS, animOf, bgKey, heroKey } from '../assets.ts';
import { hiDpi } from '../ui/dpr.ts';

export class TitleScene extends Phaser.Scene {
  private heroes: Phaser.GameObjects.Sprite[] = [];
  private lead = '';
  private side: 'left' | 'right' = 'left';

  constructor() { super('title'); }

  create() {
    hiDpi(this);
    this.cameras.main.setBackgroundColor('#4aa8ff');
    if (this.textures.exists(bgKey('r01'))) {
      const img = this.add.image(480, 270, bgKey('r01'));
      img.setScale(Math.max(960 / img.width, 540 / img.height));
    }
    this.add.rectangle(480, 270, 960, 540, 0x1a1030, 0.28);
    this.heroes = HERO_IDS.map((id) => {
      const sh = SHEETS[id]!;
      return this.add.sprite(0, 0, heroKey(id), animOf(sh, 'idle').start).setOrigin(sh.cx / sh.fw, sh.foot / sh.fh);
    });
    this.layout();
    this.game.events.on('dungeon-lead', this.onLead, this);
    this.events.once('shutdown', () => this.game.events.off('dungeon-lead', this.onLead, this));
  }

  private onLead(id: string, side: 'left' | 'right' = 'left') { this.lead = id; this.side = side; this.layout(); }

  private layout() {
    const n = this.heroes.length;
    const x0 = this.side === 'left' ? 90 : 560, gap = 78;
    this.heroes.forEach((h, i) => {
      const id = HERO_IDS[i];
      const on = id === this.lead;
      h.setPosition(x0 + i * gap + (on ? 0 : 0), on ? 520 : 490 - (i % 2) * 10).setDepth(on ? 10 : i);
      h.setAlpha(this.lead && !on ? 0.55 : 1).setScale(on ? 1.08 : 0.92);
      h.setTint(this.lead && !on ? 0x8888aa : 0xffffff);
    });
    void n;
  }

  update(time: number) {
    this.heroes.forEach((h, i) => {
      const sh = SHEETS[HERO_IDS[i]]!;
      const a = animOf(sh, 'idle');
      h.setFrame(a.start + (Math.floor(time / 240 + i) % a.count));
    });
  }
}
