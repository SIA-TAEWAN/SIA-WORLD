/** 개발용: 새 기사 뼈대를 단계(★1 · ★2 · ★3)마다 한 화면에 세워 본다. npm run dev → /games/hduel/dev-rigs.html?act=idle|walk|hurt|dead|slash|thrust|slam|cast|combo|spin (빌드에는 들어가지 않는다) */
import Phaser from 'phaser';
import { KnightRig, cutRigTexture, rigTexture, type AttackKind } from '../../idle/src/battle/rig';
import { RIG_URL } from './board/looks';

const KEYS = (new URLSearchParams(location.search).get('k') ?? 'k_lightning,k_nature,k_poison,k_gravity,k_light,k_dark').split(',');
const act = new URLSearchParams(location.search).get('act') ?? 'idle';
class S extends Phaser.Scene {
  rigs: KnightRig[] = [];
  preload(): void { for (const [k, u] of Object.entries(RIG_URL)) this.load.image(rigTexture(k), u); }
  create(): void {
    KEYS.forEach((k, i) => [1, 2, 3].forEach((look, j) => {
      const key = look === 3 ? `${k}_3` : k;
      cutRigTexture(this, key);
      const r = new KnightRig(this, key, look).setHeight(150).setPosition(110 + j * 200, 190 + i * 190);
      this.add.existing(r);
      r.moving = act === 'walk';
      this.rigs.push(r);
    }));
    if (act === 'hurt') this.time.addEvent({ delay: 900, loop: true, callback: () => this.rigs.forEach((r) => r.hurt()) });
    else if (act === 'dead') this.rigs.forEach((r) => { r.dead = true; });
    else if (act !== 'idle' && act !== 'walk') this.time.addEvent({ delay: 900, loop: true, callback: () => this.rigs.forEach((r) => r.attack(act as AttackKind)) });
  }
  update(_t: number, dt: number): void { for (const r of this.rigs) r.step(dt / 1000); }
}
new Phaser.Game({ type: Phaser.CANVAS, parent: 'g', width: 640, height: 190 * KEYS.length + 40, backgroundColor: '#46506e', scene: S });
