/**
 * 입양 화면 (PRD 2장): 보호소의 아기 고양이 6마리 (털 색마다 한 마리, 성격은 날마다 바뀐다) → 고르고 이름 짓기 → 입양.
 * 무늬(턱시도 · 삼색) 고양이가 온 날은 그 바탕색 자리의 카드가 무늬 고양이다 ('오늘만' 꼬리표 — balance.ts shelterKittens).
 */
import { CONST, NAME_IDEAS, NAME_RE, PERSONALITY, SPOT_NAME, kstDay, shelterKittens, type ColorId, type PersonalityId } from '../data/balance';
import { errorText, type NyangApi } from '../net/api';
import { worldHome } from '../net/world';
import type { NyangState } from '../game/rules';
import { PATTERNS, artUrl, catArt, coatName } from './catart';
import { buzz, esc, sfx, toast } from './common';

/** more: 이미 함께 사는 고양이 수 (5단계 추가 입양 — 돌아가기 단추가 생긴다) */
export function showAdopt(root: HTMLElement, api: NyangApi, done: (state: NyangState, slot: number) => void, opts: { more?: number; cancel?: () => void } = {}) {
  const kittens = shelterKittens(kstDay(Math.floor(api.now())));
  let pick = -1;
  const nth = ['', '첫', '두', '세', '네'][(opts.more ?? 0) + 1] ?? '새';
  root.innerHTML = `
    <section class="adopt">
      ${opts.cancel ? '<button class="btn small adopt-back" type="button" id="adoptBack">← 집으로</button>' : `<a class="btn small adopt-back" href="${worldHome()}" aria-label="HAPPY WORLD 로 돌아가기">← HAPPY WORLD</a>`}
      <div class="logo">시아집사</div>
      <div class="sub">${opts.more ? `${nth} 번째 가족을 맞이할 수 있어요!<br/>먼저 사는 고양이와 사이좋게 지낼 아이를 골라 주세요` : '보호소에서 기다리는 아기 고양이예요.<br/>함께 살 아이를 골라 주세요'}</div>
      <div class="kittens">${kittens
        .map(
          (k, i) => `<button class="kitten ${k.pattern ? 'rare' : ''}" data-i="${i}" type="button" aria-label="${coatName(k.color, k.pattern)} ${PERSONALITY[k.personality].name}${k.pattern ? ' (오늘만 온 무늬 고양이)' : ''}">
            <span class="kimg"><img alt="" data-color="${k.color}" data-pattern="${k.pattern ?? ''}"/>${k.pattern ? '<em class="kbadge">오늘만</em>' : ''}</span>
            <b>${coatName(k.color, k.pattern)}</b><small>${PERSONALITY[k.personality].name}</small></button>`,
        )
        .join('')}</div>
      <div class="panel adopt-info hidden" id="adoptInfo"></div>
    </section>`;
  root.querySelector('#adoptBack')?.addEventListener('click', () => opts.cancel?.());
  root.querySelectorAll<HTMLImageElement>('.kitten img').forEach((im) => {
    void catArt(im.dataset.color as ColorId, 'sit', im.dataset.pattern || null).then((u) => (im.src = u), () => (im.src = artUrl('art/cat/sit.webp')));
  });
  const info = root.querySelector<HTMLElement>('#adoptInfo')!;
  const ideas = [...NAME_IDEAS].sort(() => Math.random() - 0.5);
  let ideaAt = 0;
  const render = () => {
    const k = kittens[pick];
    const p = PERSONALITY[k.personality as PersonalityId];
    info.classList.remove('hidden');
    info.innerHTML = `
      <div class="ai-head"><span class="tag">${coatName(k.color, k.pattern)}</span><span class="tag pink">${p.name}</span></div>
      ${k.pattern ? `<p class="ai-rare">✨ 오늘만 온 <b>${PATTERNS[k.pattern].name}</b> 고양이 — ${PATTERNS[k.pattern].desc}</p>` : ''}
      <p class="ai-desc">${esc(p.desc)}<br/><small>좋아하는 곳: ${p.likes.map((s) => SPOT_NAME[s]).join(' · ')} · 싫어하는 곳: ${p.dislikes.map((s) => SPOT_NAME[s]).join(' · ')}</small></p>
      <label class="namerow"><span>이름</span><input id="catName" maxlength="${CONST.name_max}" autocomplete="off" placeholder="이름을 지어 주세요" value="${esc(ideas[ideaAt % ideas.length])}"/>
        <button class="btn small" id="dice" type="button" aria-label="다른 이름">🎲</button></label>
      <button class="btn primary wide" id="adoptGo" type="button">입양하기 ▶</button>`;
    info.querySelector('#dice')!.addEventListener('click', () => {
      ideaAt++;
      (info.querySelector('#catName') as HTMLInputElement).value = ideas[ideaAt % ideas.length];
      sfx('click');
    });
    info.querySelector('#adoptGo')!.addEventListener('click', go);
  };
  let busy = false;
  async function go() {
    if (busy) return;
    const name = (info.querySelector('#catName') as HTMLInputElement).value.trim().replace(/\s+/g, ' ');
    if (!name || [...name].length > CONST.name_max || !NAME_RE.test(name)) return toast('이름은 한글 · 영문 · 숫자로 1~8글자예요');
    busy = true;
    const k = kittens[pick];
    try {
      const r = await api.adopt(k.color, k.personality, name, k.pattern);
      sfx('nyangMeow');
      buzz(30);
      done(r.state, r.slot);
    } catch (e) {
      console.error(e);
      toast(errorText(e));
    } finally {
      busy = false;
    }
  }
  root.querySelectorAll<HTMLButtonElement>('.kitten').forEach((b) =>
    b.addEventListener('click', () => {
      pick = Number(b.dataset.i);
      root.querySelectorAll('.kitten').forEach((x) => x.classList.toggle('sel', x === b));
      sfx('nyangMeow', { rate: 1.2 + Math.random() * 0.3 });
      render();
      info.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }),
  );
}
