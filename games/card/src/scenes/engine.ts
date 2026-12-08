/**
 * 전투 화면 묶음 (Phaser + BattleScene). 메뉴 화면은 Phaser 가 필요 없어서 ui/app.ts 가 전투를 열 때
 * 동적 import 로 받는다 — 첫 화면 번들에서 Phaser(약 1.2MB)를 뺀다. 처음 화면이 뜬 뒤 한가할 때 미리 받아 둔다.
 */
import Phaser from 'phaser';

export { Phaser };
export { BattleScene } from './BattleScene';
