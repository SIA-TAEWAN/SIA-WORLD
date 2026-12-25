/**
 * 5단계 앨범 · 행동 도감 (PRD 5 · 8장).
 * 사진 = 찍은 순간의 방 화면 그대로(captureRoom → JPEG, Storage nyang-photos) + 서버(nyang_album)의 고양이 · 행동 · 시각.
 * 그림이 없는 사진(12-07 이전 · 올리기 실패)은 예전처럼 다시 그린다:
 *   찍은 시각의 창밖 하늘(아침 · 낮 · 노을 · 밤) + 바닥 + 고양이 자세 그림(털 색 바꾸기 그대로) + 같이 찍힌 고양이.
 * 도감은 모든 고양이가 본 행동을 합쳐서 보여 주고, 못 본 것은 그림자(같은 자세를 까맣게)로.
 * 사진 한 장은 PNG 로 만들어 기기의 공유 창에 넘기거나 내려받을 수 있다 (photoPng · ui/share.ts — 누를 때만, 올리는 곳 없음).
 */
import { BEHAVIOR, BEHAVIORS, CONST, isColorId, kstHour, type ColorId, type PoseId } from '../data/balance';
import type { Photo } from '../game/rules';
import { errorText } from '../net/api';
import { POSE_IMAGE, catArt } from './catart';
import { buzz, esc, sfx, toast } from './common';
import type { RoomCtx } from './ctx';
import { browserShareEnv, deviceSharesImages, photoFileName, shareOrSave } from './share';
/** 방 사진 찍기 모듈 (modern-screenshot) — 첫 화면 번들에서 빼고 방이 열린 뒤 받아 둔다 (preloadCapture) */
let shotMod: Promise<typeof import('modern-screenshot')> | null = null;
const loadShot = () => {
  shotMod ??= import('modern-screenshot');
  shotMod.catch(() => (shotMod = null));
  return shotMod;
};
export const preloadCapture = () => void loadShot().catch(() => undefined);

/** 사진 id → 그림 주소 (방금 찍은 것은 기기의 그림, 나머지는 서명된 주소) */
const shots = new Map<number, { url: string; until: number }>();
/** 기기에서 만든 blob: 주소는 버릴 때 풀어 준다 */
const dropShot = (id: number) => {
  const u = shots.get(id)?.url;
  if (u?.startsWith('blob:')) URL.revokeObjectURL(u);
  shots.delete(id);
};
export const setShot = (id: number, url: string) => (dropShot(id), shots.set(id, { url, until: Infinity }));
/** 서명된 주소는 1시간 — 50분이 지나면 다시 받는다. 그림이 없는 사진도 url '' 로 그동안 다시 묻지 않는다 */
const SIGNED_MS = 50 * 60_000;
const shotUrl = (id: number) => {
  const x = shots.get(id);
  return x && x.until > Date.now() ? x.url : undefined;
};

/** 방 화면을 그대로 JPEG 로 (가로 640px 쯤; 번쩍임은 빼고, 글꼴은 기기 글꼴 — 한글 웹 글꼴은 너무 크다) */
export async function captureRoom(room: HTMLElement): Promise<Blob> {
  // 가로 640px · 세로 1000px 안으로 (버킷 한도 512 KB)
  const scale = Math.min(2, 640 / Math.max(1, room.clientWidth), 1000 / Math.max(1, room.clientHeight));
  const { domToJpeg } = await loadShot();
  const url = await domToJpeg(room, {
    scale, quality: 0.82, font: false,
    // 여러 번 다시 그리기(그림마다 0.1초)는 Safari(아이폰은 모든 브라우저) · Firefox 의 SVG 그림 풀기 문제 때문 — Chrome 은 한 번이면 된다
    features: { fixSvgXmlDecode: !/Chrome\//.test(navigator.userAgent) }, drawImageInterval: 10,
    filter: (n) => !(n instanceof HTMLElement && n.classList.contains('flash')),
  });
  return (await fetch(url)).blob();
}

const blobDataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error ?? new Error('read'));
    r.readAsDataURL(b);
  });
/** 그림이 다 뜰 때까지 (못 뜨면 실패). 다시 그리는 사진의 고양이 그림은 털 색을 바꾼 뒤에야 주소가 들어온다 */
const imgReady = (im: HTMLImageElement) =>
  new Promise<void>((ok, no) => {
    if (im.complete && im.naturalWidth > 0) return ok();
    const t = setTimeout(() => no(new Error('image timeout')), 8000);
    im.addEventListener('load', () => (clearTimeout(t), ok()), { once: true });
    im.addEventListener('error', () => (clearTimeout(t), no(new Error('image'))), { once: true });
  });

/**
 * 크게 보는 사진 한 장(.photo.big — 그림 + 아래 글띠: 행동 · 고양이 이름 · 날짜)을 화면에 보이는 그대로 PNG 로.
 * 찍은 사진(그림 파일)도 다시 그린 사진(CSS 로 짠 하늘 · 바닥 · 고양이)도 같은 길: 방 사진을 찍을 때 쓰는 modern-screenshot.
 * 찍은 사진의 그림은 먼저 우리가 받아서(못 받으면 실패 — 빈 그림을 내보내지 않는다) 넘겨 준다. 어디에도 올리지 않는다.
 */
export async function photoPng(el: HTMLElement): Promise<Blob> {
  await Promise.all([...el.querySelectorAll('img')].map(imgReady));
  const shot = el.querySelector<HTMLImageElement>('img.pshot');
  let shotData = '';
  if (shot) {
    const get = (init?: RequestInit) => fetch(shot.src, init).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`image ${r.status}`))));
    // 화면의 <img> 가 받아 둔 것을 다시 쓰고, 그 응답으로 안 되면 새로 받는다
    shotData = await blobDataUrl(await get().catch(() => get({ cache: 'reload' })));
  }
  const { domToBlob } = await loadShot();
  const blob = await domToBlob(el, {
    type: 'image/png',
    // 가로 960px 쯤 (찍은 사진의 원본이 640px 쯤이라 더 키워도 흐려질 뿐이다)
    scale: Math.max(1, Math.min(3, 960 / Math.max(1, el.offsetWidth))),
    font: false,
    features: { fixSvgXmlDecode: !/Chrome\//.test(navigator.userAgent) },
    drawImageInterval: 10,
    // 화면의 둥근 모서리 · 바깥 테두리 그림자는 빼고 네모난 한 장으로
    // position: 라이브러리가 맨 바깥 칸의 position 을 지워서, 그대로 두면 안쪽 절대 위치(바닥 · 고양이 · 글띠)가 테두리만큼 어긋난다
    style: { borderRadius: '0', boxShadow: 'none', margin: '0', position: 'relative' },
    fetchFn: async (url) => (shot && shotData && (url === shot.src || url === shot.getAttribute('src')) ? shotData : false),
  });
  if (!blob || blob.size === 0) throw new Error('empty image');
  return blob;
}

const TOD = (t: number) => {
  const h = kstHour(t);
  return h >= 6 && h < 10 ? 'morning' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
};
const when = (t: number) => {
  const d = new Date((t + 9 * 3600) * 1000);
  const h = d.getUTCHours();
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
const asColor = (c: string): ColorId => (isColorId(c) ? c : 'white');
const asPose = (p: string): PoseId => (p in POSE_IMAGE ? (p as PoseId) : 'sit');

/** 그림을 다 만든 뒤 img 에 넣는다 (털 색 바꾸기는 비동기) */
function fillCats(root: HTMLElement) {
  for (const im of root.querySelectorAll<HTMLImageElement>('img[data-cat]')) {
    const [color, pose, pattern] = im.dataset.cat!.split(':');
    void catArt(asColor(color), POSE_IMAGE[asPose(pose)], pattern || null).then((u) => (im.src = u), () => undefined);
  }
}

/** 지금 함께 사는 고양이의 무늬 (자리 → 무늬). 사진에는 무늬를 남기지 않는다 — 고양이는 자리를 떠나지 않고 무늬도 바뀌지 않아 지금 것을 쓴다 */
export type PatternOf = (slot: number) => string | null;

/** 사진 한 장 (다시 그리기) */
export function photoHtml(p: Photo, big = false, patternOf: PatternOf = () => null): string {
  const shot = shotUrl(p.id);
  if (shot)
    return `<div class="photo shot ${big ? 'big' : ''}" data-photo="${p.id}"><img class="pshot" src="${esc(shot)}" alt="" draggable="false">
    <div class="pcap"><b>${esc(BEHAVIOR[p.behavior]?.name ?? p.behavior)}</b><small>${esc(p.name)} · ${when(p.at)}</small></div></div>`;
  const cat = (slot: number, color: string, pose: string, face: number, cls: string) =>
    `<img class="pcat ${cls}" data-cat="${esc(color)}:${esc(pose)}:${esc(patternOf(slot) ?? '')}" alt="" draggable="false" style="--face:${face}">`;
  return `<div class="photo t-${TOD(p.at)} ${big ? 'big' : ''}" data-photo="${p.id}">
    <div class="pfloor"></div>
    ${p.mate ? cat(p.mate.slot, p.mate.color, p.mate.pose, -p.face, 'mate') : ''}
    ${cat(p.slot, p.color, p.pose, p.face, p.mate ? 'main two' : 'main')}
    <div class="pcap"><b>${esc(BEHAVIOR[p.behavior]?.name ?? p.behavior)}</b><small>${esc(p.name)} · ${when(p.at)}</small></div></div>`;
}

/** 그림을 못 불러온 사진(파일이 없는 서명 주소 등)은 그동안 다시 그린 사진으로 바꾼다 */
function watchBrokenShots(root: HTMLElement, find: (id: number) => Photo | undefined, patternOf: PatternOf) {
  root.addEventListener(
    'error',
    (e) => {
      const im = e.target;
      if (!(im instanceof HTMLImageElement) || !im.classList.contains('pshot')) return;
      const box = im.closest<HTMLElement>('[data-photo]');
      const id = Number(box?.dataset.photo);
      const p = find(id);
      dropShot(id);
      shots.set(id, { url: '', until: Date.now() + SIGNED_MS });
      if (!box || !p) return;
      const tmp = document.createElement('div');
      tmp.innerHTML = photoHtml(p, box.classList.contains('big'), patternOf);
      const el = tmp.firstElementChild as HTMLElement;
      box.replaceWith(el);
      fillCats(el);
    },
    true,
  );
}

export function openAlbum(ctx: RoomCtx, tab0: 'album' | 'book' = 'album') {
  if (document.querySelector('.album-dim')) return;
  let tab = tab0;
  let armed = 0;
  const dim = document.createElement('div');
  dim.className = 'dim sheet-dim album-dim';
  dim.innerHTML = `<div class="sheet panel album" role="dialog" aria-label="앨범">
    <div class="shop-head"><h3>📖 앨범 · 도감</h3><button class="btn iconbtn" type="button" data-close aria-label="닫기">✕</button></div>
    <div class="shop-tabs" role="tablist"><button type="button" data-tab="album">앨범</button><button type="button" data-tab="book">행동 도감</button></div>
    <div class="shop-body"></div></div>`;
  document.body.append(dim);
  sfx('click');
  const body = dim.querySelector<HTMLElement>('.shop-body')!;
  const close = () => dim.remove();
  const findPhoto = (id: number) => ctx.state().album.find((x) => x.id === id);
  const patternOf: PatternOf = (slot) => ctx.state().cats.find((c) => c.slot === slot)?.pattern ?? null;
  watchBrokenShots(dim, findPhoto, patternOf);

  function paint() {
    const s = ctx.state();
    for (const b of dim.querySelectorAll<HTMLElement>('[data-tab]')) b.classList.toggle('sel', b.dataset.tab === tab);
    const n = s.album.length;
    // 도감 그림은 그 행동을 처음 본 고양이의 모습으로 (털 색 + 무늬)
    const seen = new Map<string, { color: ColorId; pattern: string | null }>();
    for (const c of s.cats) for (const id of c.seen) if (!seen.has(id)) seen.set(id, { color: c.color, pattern: c.pattern });
    dim.querySelector('[data-tab="album"]')!.textContent = `앨범 ${n}/${CONST.album_max}`;
    dim.querySelector('[data-tab="book"]')!.textContent = `행동 도감 ${[...seen.keys()].filter((k) => BEHAVIOR[k]).length}/${BEHAVIORS.length}`;
    if (tab === 'album') {
      body.innerHTML = n
        ? `<p class="likes">고양이를 누르고 [📷 사진] · 아래 띠의 📷 로 찍어요. ${CONST.album_max}장까지 (눌러서 크게 보기 · 저장 · 지우기)</p>
           <div class="album-grid">${[...s.album].reverse().map((p) => photoHtml(p, false, patternOf)).join('')}</div>`
        : '<p class="likes empty-note">아직 사진이 없어요.<br/>고양이가 귀여운 행동을 할 때 📷 를 눌러 찍어 보세요</p>';
    } else {
      const lv = Math.max(1, ...s.cats.map((c) => ctx.level(c.slot)));
      body.innerHTML = `<p class="likes">처음 본 행동이 모여요. 못 본 행동은 그림자로 보여요 (가구 · 친밀도 · 고양이 친구가 늘면 새 행동)</p>
        <div class="book-grid">${BEHAVIORS.map((b) => {
          const col = seen.get(b.id);
          const locked = !col && lv < b.level;
          return `<div class="bcell ${col ? 'on' : 'off'}"><div class="bimg"><img data-cat="${col?.color ?? 'white'}:${b.pose}:${col?.pattern ?? ''}" alt="" draggable="false"></div>
            <b>${col ? esc(b.name) : '???'}</b><small>${col ? '' : locked ? `친밀도 ${b.level}단계` : '아직 못 봤어요'}</small></div>`;
        }).join('')}</div>`;
    }
    fillCats(body);
  }
  paint();
  // 그림 주소를 받아 오면 다시 그린다 (못 받으면 다시 그린 사진 그대로)
  const need = ctx.state().album.map((p) => p.id).filter((id) => !((shots.get(id)?.until ?? 0) > Date.now()));
  if (need.length)
    void ctx.api.photoImages(need).then((m) => {
      for (const id of need) shots.set(id, { url: m.get(id) ?? '', until: Date.now() + SIGNED_MS });
      if (m.size && dim.isConnected && tab === 'album') paint();
    }, () => undefined);

  function viewPhoto(id: number) {
    const p = ctx.state().album.find((x) => x.id === id);
    if (!p) return;
    // 저장 · 공유: 누를 때만 그림(PNG)을 만든다. 기기의 공유 창이 파일을 받으면 그리로, 아니면 파일로 내려받는다
    const shareLabel = deviceSharesImages() ? '📤 저장 · 공유' : '💾 사진 저장';
    /** 만들어 둔 그림 (어느 사진 칸으로 만들었나 — 못 불러온 사진은 다시 그린 칸으로 바뀐다) */
    let made: { el: Element; file: File } | null = null;
    let sharing = false;
    async function sharePhoto(btn: HTMLElement) {
      const el = v.querySelector<HTMLElement>('.photo.big');
      if (!el || sharing) return;
      sharing = true;
      const late = made?.el !== el;
      try {
        if (late) {
          btn.textContent = '사진 만드는 중…';
          made = { el, file: new File([await photoPng(el)], photoFileName(id), { type: 'image/png' }) };
        }
        const out = await shareOrSave(made!.file, browserShareEnv(), late);
        if (out === 'saved') toast('사진을 내려받았어요');
        else if (out === 'failed') toast('사진을 저장하지 못했어요. 잠시 뒤 다시 해 주세요');
        btn.textContent = out === 'again' ? '📤 한 번 더 눌러 공유' : shareLabel;
      } catch {
        // 그림을 못 만들었다 (그림 파일을 못 받음 · 기기가 못 그림)
        made = null;
        btn.textContent = shareLabel;
        toast('사진을 만들지 못했어요. 잠시 뒤 다시 해 주세요');
      } finally {
        sharing = false;
      }
    }
    const v = document.createElement('div');
    v.className = 'dim photo-dim';
    v.innerHTML = `<div class="photo-view">${photoHtml(p, true, patternOf)}
      <div class="photo-btns"><button class="btn" type="button" data-share>${shareLabel}</button><button class="btn primary" type="button" data-close>닫기</button>
        <button class="btn small" type="button" data-del>🗑️ 지우기</button></div></div>`;
    document.body.append(v);
    watchBrokenShots(v, findPhoto, patternOf);
    fillCats(v);
    // 사진을 열 때마다 '한 번 더' 를 처음부터 (예전엔 닫았다 다시 열면 한 번만 눌러도 지워졌다)
    armed = 0;
    let deleting = false;
    v.addEventListener('click', async (e) => {
      const t = e.target as HTMLElement;
      if (t === v || t.closest('[data-close]')) return v.remove();
      const sh = t.closest<HTMLElement>('[data-share]');
      if (sh) return void sharePhoto(sh);
      const d = t.closest<HTMLElement>('[data-del]');
      if (!d || deleting) return;
      if (armed !== id) {
        armed = id;
        d.textContent = '한 번 더 누르면 지워요';
        sfx('click');
        return;
      }
      deleting = true;
      try {
        ctx.apply(await ctx.api.deletePhoto(id));
        dropShot(id);
        sfx('nyangDrop');
        buzz(10);
        toast('사진을 지웠어요');
        v.remove();
        paint();
      } catch (er) {
        toast(errorText(er));
        deleting = false;
      }
    });
  }

  dim.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === dim || t.closest('[data-close]')) return close();
    const tb = t.closest<HTMLElement>('[data-tab]');
    if (tb) {
      tab = tb.dataset.tab as 'album' | 'book';
      sfx('toggle');
      body.scrollTop = 0;
      return paint();
    }
    const ph = t.closest<HTMLElement>('[data-photo]');
    if (ph) viewPhoto(Number(ph.dataset.photo));
  });
}

/** 찰칵: 방에 하얀 번쩍임 + 작은 사진이 앨범 쪽으로 */
export function flash(room: HTMLElement) {
  const f = document.createElement('div');
  f.className = 'flash';
  room.append(f);
  setTimeout(() => f.remove(), 500);
}
