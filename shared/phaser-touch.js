/**
 * 아이폰: 손가락이 닿은 HTML 단추(HUD · 창)가 누르는 사이 다시 그려지면 그 손가락의 touchend 가
 * 창(window)까지 오지 않아 Phaser 손가락이 눌린 채로 남는다. 그러면 다음 손가락부터 두 손가락으로 보이거나,
 * 손가락 칸(activePointers)이 다 차서 화면이 아무것도 안 눌린다 (2026-11-30 시아마을에서 확인).
 * 새 손가락이 닿을 때마다 그 순간 화면에 있는 손가락 목록(e.touches)에 없는 Phaser 손가락을 놓아 준다.
 *
 * 쓰는 법: new Phaser.Game(...) 바로 뒤에 fixStaleTouches(game). 게임이 destroy 되면 저절로 빠진다.
 */
const games = new Set();
let listening = false;

function prune(e) {
  const live = new Set(Array.from(e.touches, (t) => t.identifier));
  for (const g of games) {
    const ps = g.input && g.input.pointers;
    if (!ps) continue;
    // 0번은 마우스, 1번부터 손가락
    for (let i = 1; i < ps.length; i++) {
      const q = ps[i];
      if (q.active && !live.has(q.identifier)) Object.assign(q, { active: false, isDown: false, buttons: 0, primaryDown: false });
    }
  }
}

/** @template T @param {T} game @returns {T} */
export function fixStaleTouches(game) {
  if (!game || typeof window === 'undefined') return game;
  games.add(game);
  game.events?.once?.('destroy', () => games.delete(game));
  if (!listening) {
    listening = true;
    window.addEventListener('touchstart', prune, { capture: true, passive: true });
  }
  return game;
}
