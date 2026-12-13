/**
 * 휴대폰에서 다른 앱에 오래 갔다 오면 게임 그림이 사라지던 것 (2026-12-13 시아의탑 신고: 캐릭터 · 버튼은 보이는데
 * 바닥 타일과 미니맵이 빈 갈색). 백그라운드에서 휴대폰이 GPU 메모리를 거둬 가면
 *  - 2D 캔버스(코드로 그린 그림판 · 화면 밖 그림 캐시 · Phaser 의 캔버스 텍스처 원본 · 미니맵)가 투명하게 비워지고
 *  - WebGL 컨텍스트를 잃는다. Phaser 는 되살아날 때 텍스처를 '원본'에서 다시 올리는데, 원본 캔버스가 이미 비었으니 빈 그림이 된다.
 * (Phaser 의 RenderTexture · DynamicTexture 내용도 잃지만 지금 우리 게임은 쓰지 않는다 — generateTexture 는 캔버스 텍스처라 여기서 지킨다.)
 *
 * 그래서 화면이 가려지는 순간(visibilitychange → hidden: 아직 그림이 멀쩡하다) 지킬 캔버스를 ImageData(자바스크립트 메모리 —
 * 휴대폰이 거둬 가지 않는다)로 복사해 두고, 다시 보이거나 WebGL 이 되살아나면 비어 버린 캔버스에만 그 복사를 되돌린다.
 * 장면 · 판을 다시 시작하지 않으니 진행 중인 판은 그대로다.
 *
 * 쓰는 법 (빌드 때 번들된다 — shared/phaser-touch.js 처럼 상대 경로 import. 화면 전용, 규칙 · 기록에는 닿지 않는다):
 *  - Phaser 게임: new Phaser.Game(...) 바로 뒤에 guardGl(game, { canvases?: () => [미니맵 캔버스], onRestored?: () => 다시 그리기 }).
 *    캔버스 텍스처 원본 + canvases 를 지키고, 되돌린 뒤 텍스처를 GPU 에 다시 올리고 Text 글자를 다시 그린다.
 *    WebGL 이 끝내 돌아오지 않으면 opts.onFail (없으면 '다시 불러오기' 안내). 게임이 destroy 되면 저절로 빠진다.
 *  - Canvas 2D 게임: 시작할 때(그림을 만들기 전) guardCanvases({ onRestored? }) 한 번. 그 뒤 getContext('2d') 를 부른
 *    모든 캔버스(화면 밖 캐시 포함)를 지킨다.
 */

/** 한 번에 복사해 둘 캔버스 넓이의 합 상한 (픽셀 수, 4바이트씩 — 약 64MB). 넘는 캔버스는 건너뛴다 */
const MAX_PX = 16e6;
/**
 * 다시 보인 뒤 비었는지 보는 때 (ms). 사람이 아직 아무것도 누르기 전에만 본다 — 그 뒤에는 게임이 일부러 비운 캔버스
 * (멈춘 눈 내리기 · 효과 덧그림)를 옛 그림으로 덮을 수 있다. 크롬은 2D 캔버스를 조금 늦게 되살리며 그 캔버스에 contextrestored 를
 * 보내니 그 캔버스는 그때 따로, Phaser 는 restorewebgl 때 따로 본다.
 */
const RECHECK = [0, 400];
/** 다시 보인 뒤 복사를 놓는 때 (ms) — 늦게 오는 contextrestored · restorewebgl 을 기다린다 */
const KEEP = 15000;
/** 다시 보인 뒤 이만큼 지나도 WebGL 이 잃은 채면 실패로 본다 (ms) */
const FAIL_AFTER = 5000;

/**
 * @typedef {HTMLCanvasElement | OffscreenCanvas} AnyCanvas
 * @typedef {{ canvases?: () => (HTMLCanvasElement | null | undefined)[], onRestored?: () => void, onFail?: () => void }} GuardOpts
 * @typedef {{ game: any, opts: GuardOpts, list: () => Set<AnyCanvas>, snaps: Map<AnyCanvas, ImageData>, glRestored: boolean, failTimer: number }} Guard
 */

/** @type {Set<Guard>} */
const guards = new Set();
/** contextrestored 를 이미 듣고 있는 캔버스 @type {WeakSet<object>} */
const heard = new WeakSet();
let listening = false;

/** 읽기 전용 빈 캔버스 (원본을 직접 getImageData 하면 크롬이 그 캔버스를 느린 CPU 그리기로 바꿀 수 있어 여기에 옮겨 읽는다) */
/** @type {{ cv: HTMLCanvasElement, g: CanvasRenderingContext2D } | null} */
let scratch = null;
/** 2D 캔버스 getContext 원래 함수 (guardCanvases 가 바꾸기 전) */
const origGetContext = typeof HTMLCanvasElement !== 'undefined' ? HTMLCanvasElement.prototype.getContext : null;

/** @param {AnyCanvas} c @returns {ImageData | null} */
function read(c) {
  if (!c.width || !c.height) return null;
  if (!scratch) {
    const cv = document.createElement('canvas');
    const g = /** @type {CanvasRenderingContext2D | null} */ (origGetContext && origGetContext.call(cv, '2d', { willReadFrequently: true }));
    if (!g) return null;
    scratch = { cv, g };
  }
  const { cv, g } = scratch;
  if (cv.width < c.width || cv.height < c.height) {
    cv.width = Math.max(cv.width, c.width);
    cv.height = Math.max(cv.height, c.height);
  } else g.clearRect(0, 0, c.width, c.height);
  try {
    g.drawImage(c, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  } catch {
    return null; // 다른 출처 그림이 섞여 못 읽는 캔버스
  }
}
/** 한 번 다 읽었으면 읽기용 캔버스 메모리를 놓는다 */
function dropScratch() {
  if (scratch) scratch.cv.width = scratch.cv.height = 0;
  scratch = null;
}

/** @param {AnyCanvas} c @returns {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null} */
function ctx2d(c) {
  // 텍스처 원본 · 넘겨받은 캔버스 · 추적한 캔버스는 이미 2D 라 새 컨텍스트를 만들지 않는다 (WebGL 캔버스면 null)
  const g = /** @type {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null} */ (c.getContext('2d'));
  if (!g) return null;
  const lost = /** @type {{ isContextLost?: () => boolean }} */ (/** @type {unknown} */ (g)).isContextLost;
  return lost && lost.call(g) ? null : g;
}

/** @param {ImageData} d */
function blank(d) {
  const a = d.data;
  for (let i = 3; i < a.length; i += 4) if (a[i]) return false;
  return true;
}

/** 가려지는 순간: 지금 그림을 복사해 둔다 @param {Guard} g */
function snapshot(g) {
  // 앞서 둔 복사는 새로 제대로 읽힌 캔버스만 바꾼다: 되살리기 전에(비었거나 컨텍스트를 잃은 채) 다시 가려지면
  // 예전 복사를 지켜야 돌아왔을 때 되돌릴 수 있다
  const list = g.list();
  for (const c of [...g.snaps.keys()]) if (!list.has(c)) g.snaps.delete(c);
  let px = 0;
  for (const c of list) {
    // 매 장면 새로 그리는 덮개 캔버스(계절 눈 등, data-noguard)는 되살리지 않는다: 지난 장면이 멈춰 남는다
    if (/** @type {HTMLCanvasElement} */ (c).dataset && /** @type {HTMLCanvasElement} */ (c).dataset.noguard != null) continue;
    const n = c.width * c.height;
    if (!n || px + n > MAX_PX || !ctx2d(c)) {
      const keep = g.snaps.get(c);
      if (keep) px += keep.width * keep.height;
      continue;
    }
    const d = read(c);
    if (!d || blank(d)) {
      const keep = g.snaps.get(c);
      if (keep) px += keep.width * keep.height;
      continue;
    }
    g.snaps.set(c, d);
    stats.snapped++;
    px += n;
    // 크롬: 2D 캔버스가 되살아나면(비워진 채) 그 캔버스에 contextrestored 가 온다 (화면 밖 캔버스라 캔버스마다 듣는다)
    if (!heard.has(c)) {
      heard.add(c);
      c.addEventListener('contextrestored', () => setTimeout(() => repairAll(new Set([c])), 0));
    }
  }
}

/**
 * 비어 버린 캔버스를 되돌린다
 * @param {Guard} g @param {Set<AnyCanvas>} [only] 이 캔버스들만 @returns {Set<AnyCanvas>} 되돌린 캔버스
 */
function restoreSnaps(g, only) {
  /** @type {Set<AnyCanvas>} */
  const fixed = new Set();
  for (const [c, d] of g.snaps) {
    if (only && !only.has(c)) continue;
    if (c.width !== d.width || c.height !== d.height) continue;
    const x = ctx2d(c);
    if (!x) continue;
    const now = read(c);
    if (!now || !blank(now)) continue;
    x.putImageData(d, 0, 0);
    stats.restored++;
    fixed.add(c);
  }
  return fixed;
}

/** @param {Guard} g @param {Set<AnyCanvas>} [only] */
function repair(g, only) {
  const fixed = restoreSnaps(g, only);
  const game = g.game;
  if (game) {
    if (!game.textures || (game.renderer && game.renderer.contextLost)) return; // WebGL 이 돌아오면 restorewebgl 에서 다시
    if (!fixed.size && !g.glRestored) return;
    const list = game.textures.list;
    for (const key of Object.keys(list)) {
      for (const s of list[key].source || []) {
        if (s.isCanvas && s.image && (fixed.has(s.image) || g.glRestored)) {
          try {
            s.update();
          } catch {
            /* 이미 지운 텍스처 */
          }
        }
      }
    }
    // Text 오브젝트는 저마다 캔버스를 가진다 (텍스처 목록에 없다) → 글자를 다시 그려 올린다
    /** @param {any[]} objs */
    const walk = (objs) => {
      for (const o of objs || []) {
        if (o && o.type === 'Text' && typeof o.updateText === 'function') o.updateText();
        if (o && o.list) walk(o.list);
      }
    };
    for (const sc of (game.scene && game.scene.scenes) || []) if (sc.sys && sc.sys.displayList) walk(sc.sys.displayList.list);
    g.glRestored = false;
  } else if (!fixed.size) return;
  try {
    g.opts.onRestored?.();
  } catch (e) {
    console.warn('gl-guard onRestored', e);
  }
}

/** @param {Set<AnyCanvas>} [only] */
function repairAll(only) {
  for (const g of guards) repair(g, only);
  dropScratch();
}

/** @param {Guard} g */
function fail(g) {
  if (g.opts.onFail) return g.opts.onFail();
  if (document.getElementById('sia-gl-fail')) return;
  const box = document.createElement('div');
  box.id = 'sia-gl-fail';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);font-family:inherit');
  box.innerHTML =
    '<div style="background:#fff;border-radius:18px;padding:20px 22px;max-width:280px;text-align:center;color:#333;line-height:1.5">' +
    '<p style="margin:0 0 14px">오래 쉬는 사이 휴대폰이 게임 그림을 지웠어요.<br>화면을 다시 불러올게요.</p>' +
    '<button type="button" style="font:inherit;font-weight:700;border:0;border-radius:12px;padding:10px 22px;background:#ffc93c;color:#333">다시 불러오기</button></div>';
  box.querySelector('button')?.addEventListener('click', () => location.reload());
  document.body.appendChild(box);
}

function onVisibility() {
  if (document.visibilityState === 'hidden') {
    for (const g of guards) {
      clearTimeout(g.failTimer);
      snapshot(g);
    }
    dropScratch();
    return;
  }
  for (const ms of RECHECK) setTimeout(() => repairAll(), ms);
  // 다 본 뒤 복사를 놓는다 (복사가 화면 밖 캔버스를 붙잡아 두지 않게). WebGL 이 아직 잃은 채면 되살아날 때까지 둔다
  const gen = ++shown;
  setTimeout(() => gen === shown && guards.forEach(release), KEEP);
  for (const g of guards) {
    clearTimeout(g.failTimer);
    if (!g.game) continue;
    g.failTimer = window.setTimeout(() => {
      if (guards.has(g) && document.visibilityState === 'visible' && g.game.renderer && g.game.renderer.contextLost) fail(g);
    }, FAIL_AFTER);
  }
}

/** 다시 보인 횟수 — 놓기 예약이 그 사이 다시 가렸다 보인 뒤의 새 복사를 놓지 않게 */
let shown = 0;

/** @param {Guard} g */
function release(g) {
  if (document.visibilityState === 'hidden') return;
  if (!(g.game && g.game.renderer && g.game.renderer.contextLost)) g.snaps.clear();
}

/** @param {Guard} g */
function add(g) {
  guards.add(g);
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', onVisibility);
  }
  expose();
}

/**
 * Phaser 게임을 지킨다.
 * @template T
 * @param {T} game Phaser.Game
 * @param {GuardOpts} [opts]
 * @returns {T}
 */
export function guardGl(game, opts = {}) {
  if (!game || typeof document === 'undefined') return game;
  const anyGame = /** @type {any} */ (game);
  /** @type {Guard} */
  const g = {
    game: anyGame,
    opts,
    list: () => {
      /** @type {Set<AnyCanvas>} */
      const out = new Set();
      const list = anyGame.textures && anyGame.textures.list;
      if (list) for (const key of Object.keys(list)) for (const s of list[key].source || []) if (s.isCanvas && s.image) out.add(s.image);
      for (const c of (opts.canvases && opts.canvases()) || []) if (c instanceof HTMLCanvasElement) out.add(c);
      return out;
    },
    snaps: new Map(),
    glRestored: false,
    failTimer: 0,
  };
  const r = anyGame.renderer;
  if (r && typeof r.on === 'function') {
    // Phaser 가 텍스처를 원본에서 다시 올린 뒤 — 원본이 비었으면 되돌려 한 번 더 올린다
    r.on('restorewebgl', () => {
      g.glRestored = true;
      // 늦게라도 돌아오면 '다시 불러오기' 창을 걷는다 (판을 잃지 않게)
      clearTimeout(g.failTimer);
      document.getElementById('sia-gl-fail')?.remove();
      repair(g);
      dropScratch();
      const gen = shown;
      setTimeout(() => gen === shown && release(g), KEEP);
    });
  }
  anyGame.events?.once?.('destroy', () => {
    clearTimeout(g.failTimer);
    g.snaps.clear();
    guards.delete(g);
    expose();
  });
  add(g);
  return game;
}

/** guardCanvases 가 모은 2D 캔버스 (사라진 캔버스는 저절로 빠진다) @type {Set<WeakRef<AnyCanvas>>} */
const tracked = new Set();
/** 이미 모은 캔버스 (getContext 를 프레임마다 부르는 게임이 많아 빨리 거른다) @type {WeakSet<object>} */
const seen = new WeakSet();
let tracking = false;

/**
 * Canvas 2D 게임을 지킨다: 이 뒤로 getContext('2d') 를 부른 모든 캔버스를 모아 둔다. 여러 번 불러도 한 번만.
 * @param {{ onRestored?: () => void }} [opts] 비어 버린 캔버스를 되돌린 뒤 부른다 (다시 그리기)
 */
export function guardCanvases(opts = {}) {
  if (tracking || typeof document === 'undefined' || typeof WeakRef === 'undefined' || !origGetContext) return;
  tracking = true;
  /** @param {AnyCanvas} c */
  const remember = (c) => {
    if (seen.has(c) || (scratch && c === scratch.cv)) return;
    seen.add(c);
    tracked.add(new WeakRef(c));
  };
  const orig = origGetContext;
  /** @this {HTMLCanvasElement} @param {string} type @param {any} [o] */
  const patched = function (type, o) {
    const ctx = orig.call(this, /** @type {any} */ (type), o);
    if (ctx && type === '2d') remember(this);
    return ctx;
  };
  HTMLCanvasElement.prototype.getContext = /** @type {any} */ (patched);
  if (typeof OffscreenCanvas !== 'undefined') {
    const oo = OffscreenCanvas.prototype.getContext;
    /** @this {OffscreenCanvas} @param {string} type @param {any} [o] */
    const patchedOff = function (type, o) {
      const ctx = oo.call(this, /** @type {any} */ (type), o);
      if (ctx && type === '2d') remember(this);
      return ctx;
    };
    OffscreenCanvas.prototype.getContext = /** @type {any} */ (patchedOff);
  }
  add({
    game: null,
    opts,
    list: () => {
      /** @type {Set<AnyCanvas>} */
      const out = new Set();
      for (const r of tracked) {
        const c = r.deref();
        if (c) out.add(c);
        else tracked.delete(r);
      }
      return out;
    },
    snaps: new Map(),
    glRestored: false,
    failTimer: 0,
  });
}

/** 몇 장 복사했고 몇 장 되돌렸는지 (e2e 확인용) */
const stats = { snapped: 0, restored: 0 };

/** 테스트(e2e: 컨텍스트 잃기 단계)가 지금 지키는 게임 · 캔버스를 찾을 수 있게 */
function expose() {
  /** @type {any} */ (window).__glGuard = {
    games: [...guards].filter((x) => x.game).map((x) => x.game),
    list: () => [...guards].flatMap((x) => [...x.list()]),
    stats,
  };
}
