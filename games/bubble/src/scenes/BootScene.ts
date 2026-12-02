/** 그림 불러오기 → 못 불러온 것은 코드 그림 → 코드로 그리는 그림 → 타이틀 배경 */
import Phaser from 'phaser';
import { makeCodeTextures, makeFallbacks, queueArt } from '../assets.ts';

export class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }

  preload() {
    // 그림 하나가 안 와도 멈추지 않는다 (makeFallbacks 가 채운다)
    this.load.on('loaderror', () => { /* 대체 그림 */ });
    queueArt(this.load);
  }

  create() {
    makeFallbacks(this);
    makeCodeTextures(this);
    this.game.events.emit('bubble-ready');
    this.scene.start('title');
  }
}
