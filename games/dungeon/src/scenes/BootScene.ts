/** 그림 불러오기 → 주인공 시트(JSON 을 읽은 뒤 PNG) → 못 불러온 것은 코드 그림 */
import Phaser from 'phaser';
import { makeCodeTextures, makeFallbacks, queueArt, queueHeroSheets } from '../assets.ts';

export class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }

  preload() {
    // 그림 하나가 안 와도 멈추지 않는다 (makeFallbacks 가 채운다)
    this.load.on('loaderror', () => { /* 대체 그림 */ });
    queueArt(this.load);
  }

  create() {
    queueHeroSheets(this, () => {
      makeFallbacks(this);
      makeCodeTextures(this);
      this.game.events.emit('dungeon-ready');
      this.scene.start('title');
    });
  }
}
