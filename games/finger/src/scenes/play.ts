/**
 * 판 화면 묶음 (Phaser + GameScene). 메인·메뉴 화면은 Phaser 가 필요 없어서 ui/app.ts 가 판을 열 때
 * 동적 import 로 받는다 — 첫 화면 번들에서 Phaser(약 1MB)를 뺀다. 메인이 뜬 뒤 한가할 때 미리 받아 둔다.
 */
import Phaser from 'phaser';

export { Phaser };
export { GameScene, H, W } from './GameScene';
