/**
 * 쉼터의 그림 틀 · 단추 (public/art/ui-*.png · camp.webp · tower-scene.webp, art/build.py).
 * 그림을 먼저 받아 보고, 다 받은 것만 쓴다: 틀 · 단추 석 장이 모두 오면 <html class="ui-art"> 를 붙이고 그림 주소가 든 규칙을 넣는다.
 * 하나라도 못 받으면 아무것도 하지 않는다 → 기본 카드 · 버튼(style.css) 그대로.
 * 주소는 여기서 완전한 주소로 넣는다 (배포 빌드는 base './' — CSS 안의 상대 주소는 assets/ 기준으로 풀려 404 가 된다).
 */
import { artUrl } from '../assets';
import { hasArt, type OptionalArt } from '../scenes/art';

const loaded = new Set<OptionalArt>();
/** 받아 둔 그림인가 (장면 그림을 화면에 넣기 전에 묻는다 — 못 받았으면 그림 없는 화면) */
export const skinArt = (name: OptionalArt) => loaded.has(name);
const full = (name: OptionalArt) => new URL(artUrl(name), location.href).href;

const probe = (name: OptionalArt) =>
  new Promise<boolean>((done) => {
    if (!hasArt(name)) return done(false);
    const img = new Image();
    img.onload = () => {
      loaded.add(name);
      done(true);
    };
    img.onerror = () => done(false);
    img.src = full(name);
  });

/** 틀 = ui-panel (420x203, 테두리 34px) · 단추 = ui-btn / ui-btn-gold (240x80, 둥근 끝 36px) · 팻말 = ui-sign (240x145, 위 44px 는 줄) */
const rules = () => `
html.ui-art .card.rest { border: 15px solid transparent; border-image: url("${full('ui-panel')}") 34 fill / 15px stretch; background: none; box-shadow: none; filter: drop-shadow(0 var(--depth-panel) 0 var(--outline)); padding: 3px 4px 5px; }
html.ui-art .rest-row .btn.small { border-style: solid; border-color: transparent; border-width: 10px 15px; border-image: url("${full('ui-btn')}") 27 36 fill / 10px 15px stretch; background: none; box-shadow: none; filter: drop-shadow(0 3px 0 var(--outline)); padding: 0 1px; }
html.ui-art .rest-row .btn.small:active { filter: drop-shadow(0 1px 0 var(--outline)); }
html.ui-art .rest-row .btn.small.cat-row { border-image-source: url("${full('ui-btn-gold')}"); }
html.ui-art .rest-sign { background: url("${full('ui-sign')}") center / 100% 100% no-repeat; }
`;

let started = false;
/** 한 번만: 그림을 받아 보고 쓸 수 있으면 켠다 (화면은 기다리지 않는다) */
export function initSkin() {
  if (started) return;
  started = true;
  void Promise.all([probe('camp'), probe('tower-scene')]);
  void Promise.all((['ui-panel', 'ui-btn', 'ui-btn-gold', 'ui-sign'] as const).map(probe)).then((ok) => {
    if (!ok.every(Boolean)) return;
    const style = document.createElement('style');
    style.textContent = rules();
    document.head.appendChild(style);
    document.documentElement.classList.add('ui-art');
  });
}
