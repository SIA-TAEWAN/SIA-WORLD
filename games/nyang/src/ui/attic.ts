/**
 * 다락방 (두 번째 방, 첫 고양이 친밀도 CONST.attic_need 단계): 방 화면(room.ts)에 붙는 다락방 부분만 모았다.
 * - 아래 띠(.nav)의 🪜 단추로 거실 ↔ 다락방 (잠겨 있으면 자물쇠 + "첫 고양이 친밀도 CONST.attic_need 단계에 열려요")
 * - 다락방 벽(박공 그림 attic-wall, 양옆 판자 벽 포함)을 벽 높이에 맞춰 가운데에 두고, 오려 낸 두 창 뒤에 창밖 풍경(view-*)
 * - 고양이들은 집사를 따라 지금 보는 방에 있다 (같은 상태). 밥그릇 · 물그릇 · 화장실은 거실에만 — 다락방에서는 CSS 로 숨기고,
 *   돌봐야 할 때 안내 글은 "거실로 내려가" 로 바꾼다. 다락방 배치는 rules.ts 의 atticItems (꾸미기는 deco.ts 의 where: 'attic').
 */
import { CONST } from '../data/balance';
import { ATTIC_GLASS, WORLD_ART, type WorldArt } from '../data/world.gen';
import { atticItems, atticOpen, layoutItems, type NyangState, type Placed } from '../game/rules';
import { bgLayer, ico } from './art';
import { buzz, sfx, toast } from './common';
import type { CatView } from './ctx';

export type Place = 'living' | 'attic';

/** 다락방 가구 그림 · 방 너비에 대한 그림 너비 (deco.ts 의 ART 에 더한다) */
export const ATTIC_ART: Record<string, { art: WorldArt; svg: string; w: number }> = {
  // 고양이(CAT_SIZE 0.6 — 앉은 키 ≈ 방 너비 0.19, 잠든 몸 ≈ 0.22)에 맞춘 크기 (2026-11-30 · 캣타워 0.32 가 고양이 키의 약 2배):
  // 소파는 고양이 둘이 누울 만큼 · 해먹은 하나가 누울 만큼 · 흔들의자는 사람 의자(고양이보다 큼) · 캣휠은 안에서 달릴 만큼 ·
  // 트렁크는 고양이가 쏙 들어갈 만큼 · 어항은 고양이 앉은 키 정도 (벽 가구는 벽 격자 칸에 맞춘다)
  hammock: { art: 'furniture-hammock', svg: '🛏️', w: 0.4 },
  cat_wheel: { art: 'furniture-cat-wheel', svg: '🎡', w: 0.36 },
  sofa: { art: 'furniture-sofa', svg: '🛋️', w: 0.42 },
  trunk: { art: 'furniture-trunk', svg: '🧳', w: 0.27 },
  fish_bowl: { art: 'furniture-fish-bowl', svg: '🐠', w: 0.14 },
  rocking_chair: { art: 'furniture-rocking-chair', svg: '🪑', w: 0.36 },
  cat_steps: { art: 'furniture-cat-steps', svg: '🪜', w: 0.24 },
  star_lights: { art: 'furniture-star-lights', svg: '⭐', w: 0.24 },
  book_lamp: { art: 'furniture-book-lamp', svg: '📚', w: 0.14 },
  plant_stand: { art: 'furniture-plant-stand', svg: '🪴', w: 0.17 },
  knit_rug: { art: 'furniture-knit-rug', svg: '🧶', w: 0.31 },
  blanket_nest: { art: 'furniture-blanket-nest', svg: '🧺', w: 0.3 },
};

/** 벽 안에 넣는 다락방 벽 층 (창밖 풍경 → 유리를 오린 벽 그림) */
export const ATTIC_WALL_HTML = `<div class="attic-wall" id="atticWall">${ATTIC_GLASS.map(() => '<div class="attic-view"></div>').join('')}<div class="attic-wall-art" id="atticWallArt"></div></div>`;
/** 바닥 안에 넣는 다락방 바닥 층 */
export const ATTIC_FLOOR_HTML = '<div class="attic-floor" id="atticFloor"></div>';
/** 방 옮기기 단추 (아래 띠 .nav — 방 위에 두면 키 큰 가구 · 캣타워 위 고양이를 가렸다) */
export const ATTIC_BTN_HTML = '<button class="btn navbtn roombtn" id="roomBtn" type="button"></button>';

export interface AtticHost {
  root: HTMLElement;
  room: HTMLElement;
  views: CatView[];
  state(): NyangState;
  /** 지금 방을 옮겨도 되는지 (연출 · 꾸미기 · 베란다 · 마중 중이 아님) */
  canSwitch(): boolean;
  /** 연출 중이던 고양이를 놓아준다 */
  freeCat(v: CatView): void;
  later(fn: () => void, ms: number): void;
  /** 방을 옮긴 뒤: 가구를 다시 만들고(force) 자리 · 그림을 다시 잡는다 */
  redraw(): void;
  /** 옮겨 놓은 자리가 새 방의 가구 안이면 근처 빈 바닥으로 */
  unblock(v: CatView): void;
}

/** 방을 옮기면 고양이들이 방 앞쪽에 모인다 (집사를 따라 올라오고 내려온다) */
const ARRIVE = [{ x: 0.5, y: 0.86 }, { x: 0.36, y: 0.92 }, { x: 0.64, y: 0.92 }, { x: 0.24, y: 0.8 }];

/** 고양이가 올려다보는 다락방 창: 박공 가운데 창 (ATTIC_GLASS 0번 — 1번은 지붕 경사에 난 천창이라 바닥에서 보기 어렵다) */
const LOOK_GLASS = 0;

export function mountAttic(h: AtticHost, start: Place) {
  /** 창 아래 바닥 자리 (바닥 좌표 x · 창 반 너비). 창이 방 밖으로 잘렸으면 null — layout() 이 정한다 */
  let win: { x: number; half: number } | null = null;
  let place: Place = start;
  let switching = false;
  let btnKey = '';
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => h.root.querySelector<T>(sel)!;
  const btn = $('#roomBtn');
  const viewEls = [...h.root.querySelectorAll<HTMLElement>('.attic-view')];
  h.room.classList.toggle('attic', place === 'attic');
  bgLayer($('#atticWallArt'), 'attic-wall');
  bgLayer($('#atticFloor'), 'attic-floor');
  viewEls.forEach((el, i) => {
    const [gx, gy, gw, gh] = ATTIC_GLASS[i];
    el.style.cssText = `left:${gx * 100}%;top:${gy * 100}%;width:${gw * 100}%;height:${gh * 100}%`;
  });

  function paint() {
    const open = atticOpen(h.state());
    const key = `${place}:${open}`;
    if (key === btnKey) return;
    btnKey = key;
    btn.classList.toggle('locked', !open);
    btn.setAttribute('aria-label', place === 'attic' ? '거실로 내려가기' : open ? '다락방으로 올라가기' : '다락방 (잠김)');
    btn.innerHTML = place === 'attic'
      ? `<span class="rb-ico">${ico('furniture-sofa', '🛋️')}</span><small>거실</small>`
      : `<span class="rb-ico">${ico('icons-ladder', '🪜')}${open ? '' : '<i class="rb-lock">🔒</i>'}</span><small>다락방</small>`;
  }

  function switchTo(to: Place) {
    if (to === place || switching || !h.canSwitch()) return;
    if (to === 'attic' && !atticOpen(h.state())) {
      sfx('click', { rate: 0.7 });
      buzz(15);
      btn.classList.remove('nope');
      void btn.offsetWidth;
      btn.classList.add('nope');
      toast(`첫 고양이 친밀도 ${CONST.attic_need}단계에 열려요`);
      return;
    }
    switching = true;
    sfx('click');
    buzz(10);
    h.room.classList.add('switching');
    h.later(() => {
      place = to;
      h.room.classList.toggle('attic', to === 'attic');
      // 고양이들은 집사를 따라 이 방으로 (하던 가구 연출은 놓아주고 앞쪽에 모인다)
      h.views.forEach((v, i) => {
        if (v.scene && v.scene !== 'social' && v.scene !== 'furn') return;
        h.freeCat(v);
        v.actor.pos = { ...ARRIVE[i % ARRIVE.length] };
        v.actor.act = { kind: 'pose', pose: 'sit', until: performance.now() + 900 + i * 400 };
      });
      h.redraw();
      // 모이는 자리(ARRIVE)에 새 방 가구가 있으면 가구 그림 속에 앉지 않게 근처 빈 바닥으로
      h.views.forEach((v) => {
        if (!v.scene) h.unblock(v);
      });
      paint();
      h.room.classList.remove('switching');
      switching = false;
      if (to === 'attic' && !h.state().profile.attic.items?.length) toast('다락방이에요! 🛋️ 꾸미기로 가구를 놓아 보세요', 2600);
    }, 220);
  }
  btn.addEventListener('click', () => switchTo(place === 'attic' ? 'living' : 'attic'));
  paint();

  return {
    place: () => place,
    switchTo,
    paint,
    /** 창밖 풍경 층 (room.ts 가 시간대마다 거실 창과 같이 바꾼다) */
    viewEls,
    /** 지금 보는 방에 놓인 가구 */
    items: (): Placed[] => (place === 'attic' ? atticItems(h.state().profile) : layoutItems(h.state().profile)),
    /** 벽 층 자리: 그림을 벽 높이에 맞춰 가운데 — 방이 넓으면 너비에 맞추고 위를 조금 자른다 */
    layout(W: number, wallH: number) {
      const [iw, ih] = WORLD_ART['attic-wall'];
      const k = Math.max(W / iw, wallH / ih);
      const aw = $('#atticWall');
      aw.style.width = `${iw * k}px`;
      aw.style.height = `${ih * k}px`;
      aw.style.left = `${(W - iw * k) / 2}px`;
      aw.style.top = `${wallH - ih * k}px`;
      // 창 가운데 아래 바닥 x (방 바닥은 너비 0.06 ~ 0.94 — room.ts floorRect)
      const [gx, , gw] = ATTIC_GLASS[LOOK_GLASS];
      const cx = ((W - iw * k) / 2 + (gx + gw / 2) * iw * k) / W;
      const x = (cx - 0.06) / 0.88, half = (gw * iw * k) / 2 / W / 0.88;
      win = W > 0 && x > 0.08 && x < 0.92 ? { x, half } : null;
    },
    /** 다락방 창 아래 바닥 자리 (behavior.ts 창가 행동) */
    windowAt: () => win,
    /** 아래 안내 글: 다락방에서 밥 · 물 · 화장실이 필요하면 거실로 내려가라고 */
    hint(text: string, care: boolean) {
      if (place !== 'attic' || !care) return text;
      const i = text.indexOf(' — ');
      return `${i > 0 ? text.slice(0, i) : text} — 🛋️ 거실로 내려가 돌봐 줘요`;
    },
  };
}
export type Attic = ReturnType<typeof mountAttic>;
