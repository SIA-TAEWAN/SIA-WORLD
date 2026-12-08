// 기체 능력치는 서버(ace-finish)와 같이 쓰려고 supabase/functions/_shared/ace/ships.ts 에 있고, 여기서는 화면용 색만 더한다
import { SHIPS as BASE, type Ship as BaseShip, type ShipId } from '../../../../supabase/functions/_shared/ace/ships.ts';
import { CHARGE, COLOR, MATGO, TABLE } from '../theme';
export { SHIP_ORDER } from '../../../../supabase/functions/_shared/ace/ships.ts';
export type { BombKind, ChargeKind, OptionKind, ShipId, ShotKind, ShotSpec } from '../../../../supabase/functions/_shared/ace/ships.ts';

export interface Ship extends BaseShip {
  /** 임시 그림 색 (몸통 · 날개). 받은 그림(public/art/ship-<id>.webp)을 못 읽을 때만 */
  color: [number, number];
}
const COLORS: Record<ShipId, [number, number]> = {
  rat: [TABLE.blackjack, COLOR.skyDeep], ox: [CHARGE.crate, CHARGE.log], dragon: [TABLE.matgo, MATGO.matDark],
  tiger: [COLOR.white, COLOR.primaryDeep], rabbit: [0xffb3c8, 0xff8fb1], snake: [TABLE.poker, 0x3f9a8a],
  horse: [0xf9a873, 0xe08a4f], sheep: [COLOR.panel, COLOR.lineSoft], monkey: [0xe0a060, 0xb87a3a],
  rooster: [COLOR.lose, 0xc04a3a], dog: [0xd9a05b, 0xb07a3a], pig: [0xffb3c8, 0xf08aa8], cat: [0xc9b0f0, 0x9a7ad8],
};
export const SHIPS = Object.fromEntries(Object.entries(BASE).map(([id, s]) => [id, { ...s, color: COLORS[id as ShipId] }])) as Record<ShipId, Ship>;
