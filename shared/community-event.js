// 로비 '함께 이벤트' 카드 (첫 번째: 크리스마스 함께 이벤트 xmas2026).
// 경쟁이 아니라 모두 같이 채우는 목표: 누구든 게임 한 판을 끝내면 선물 1개가 모두의 더미에 쌓이고,
// 합계가 목표 단계에 닿으면 자기 선물이 몇 개 이상인 사람이 단계마다 한 번 해피코인을 받는다.
// SQL 20261210091828_community_event.sql
//   community_event_status()     → { events: [...] } 진행 중이거나, 끝났어도 받기 기한 안에 내가 받을 단계가 남은 이벤트
//   community_event_claim(event) → { granted, tiers, siaCoins, event } 닿은 단계 중 안 받은 것을 한 번에
// 이벤트를 보일지 · 목표 · 보상 · 기간은 모두 서버 응답(community_events 한 줄)으로만 정한다. 계절 모듈은 꾸미기만.
// 남의 닉네임은 data-nobrand 아래에 둔다 (shared/brand.js 가 '시아' 를 바꾸지 않게).
import { isSpecial } from './season.js';
import { supabase } from './supabase.js';

/** 지금 보일 이벤트 목록. 못 읽으면 빈 목록 (카드는 없어도 되는 것이라 조용히) */
export async function loadCommunityEvents() {
  try {
    const { data, error } = await supabase.rpc('community_event_status');
    if (error || !data || !Array.isArray(data.events)) return [];
    return data.events;
  } catch {
    return [];
  }
}

/** 받기 → { granted, tiers, siaCoins, event } (실패하면 예외) */
export async function claimCommunityEvent(id) {
  const { data, error } = await supabase.rpc('community_event_claim', { p_event: id });
  if (error) throw error;
  return data;
}

const num = (v) => Math.max(0, Math.floor(Number(v) || 0)).toLocaleString();
/** '2027-01-07' → '1월 7일' */
const dayText = (s) => (typeof s === 'string' && s.length >= 10 ? `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일` : '');

const STYLE_ID = 'sia-community-style';
const CSS = `
.ce-card { position: relative; overflow: hidden; background: var(--panel); border: var(--line) solid var(--outline); border-radius: var(--radius-item);
  padding: 12px 14px 12px; margin: 0 0 14px; box-shadow: 0 3px 0 var(--outline); color: var(--ink); }
.ce-card.xmas { padding-top: 18px; }
.ce-card.xmas::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 7px; border-bottom: var(--line-thin) solid var(--outline);
  background: repeating-linear-gradient(-45deg, var(--pink) 0 8px, var(--white) 8px 16px, var(--win) 16px 24px, var(--white) 24px 32px); }
.ce-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ce-tag { padding: 1px 10px; border-radius: var(--radius-pill); border: var(--line-thin) solid var(--outline);
  background: var(--pink); color: var(--white); font-size: 14px; white-space: nowrap; }
.ce-left { margin-left: auto; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.ce-desc { margin: 6px 0 0; font-size: 16px; line-height: 1.35; word-break: keep-all; }
.ce-desc small { display: block; font-size: 12px; color: var(--ink-soft); }
.ce-bar { position: relative; height: 18px; margin: 12px 0 48px; border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); background: var(--track); }
.ce-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: var(--radius-pill); min-width: 0;
  background: repeating-linear-gradient(-45deg, var(--primary-light) 0 8px, var(--primary) 8px 16px); border-right: var(--line-thin) solid var(--outline);
  transition: width .6s ease-out; }
.ce-fill.empty { border-right: 0; }
.ce-tick { position: absolute; top: -4px; width: 0; height: 26px; }
.ce-tick::before { content: ''; position: absolute; left: -1px; top: 0; height: 26px; border-left: var(--line-thin) dashed var(--outline); }
.ce-tick i { position: absolute; top: 28px; transform: translateX(-50%); font-style: normal; font-size: 12px; line-height: 1.2; color: var(--ink-soft);
  white-space: nowrap; text-align: center; }
.ce-tick.last i { transform: translateX(-100%); text-align: right; }
.ce-tick.on i { color: var(--ink); }
.ce-tick.got i { color: var(--win); }
.ce-sum { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; font-size: 15px; }
.ce-sum b { font-weight: normal; color: var(--accent); }
.ce-sum .ce-hint { flex-basis: 100%; font-size: 12px; color: var(--ink-soft); }
.ce-friends { margin: 8px 0 0; font-size: 13px; color: var(--ink-soft); }
.ce-friends ol { display: inline-flex; flex-wrap: wrap; gap: 4px 6px; margin: 0 0 0 6px; padding: 0; list-style: none; vertical-align: middle; }
.ce-friends li { padding: 0 8px; border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); background: var(--panel-strong);
  color: var(--ink); white-space: nowrap; }
.ce-friends li em { font-style: normal; color: var(--accent); margin-left: 3px; }
.ce-act { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin: 10px 0 0; }
.ce-act .ce-msg { flex: 1 1 auto; min-width: 0; font-size: 14px; color: var(--ink-soft); word-break: keep-all; }
.ce-act .ce-msg.good { color: var(--win); }
.ce-act .btn { flex: 0 0 auto; white-space: nowrap; }
.ce-card.done { background: var(--panel-strong); }
.ce-card.done .ce-act .ce-msg { color: var(--win); }
@media (prefers-reduced-motion: reduce) { .ce-fill { transition: none; } }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/** 오류 → 보일 글 */
function claimError(e, ev) {
  const m = String(e?.message ?? '');
  if (m.includes('not enough gifts')) return `내 선물이 ${num(ev.minGifts)}개가 되면 받을 수 있어요`;
  if (m.includes('claim closed')) return '받기 기간이 지났어요';
  if (m.includes('reward locked')) return '🔒 새 계정은 가입 3일 뒤 · 10판을 하면 받을 수 있어요';
  if (m.includes('event not started')) return '아직 이벤트 전이에요';
  return '받지 못했어요. 잠시 뒤에 다시 눌러 주세요';
}

/**
 * 이벤트 카드 하나를 그린다 (서버 응답 ev 그대로). 받기를 누르면 같은 자리에 새 응답으로 다시 그린다.
 * @param {any} ev community_event_status 의 events 한 칸
 * @param {{ onCoins?: (n: number) => void, isCurrent?: () => boolean, note?: string, good?: boolean }} [opts]
 */
export function communityEventCard(ev, opts = {}) {
  const goals = Array.isArray(ev?.goals) ? ev.goals.map(Number) : [];
  const rewards = Array.isArray(ev?.rewards) ? ev.rewards.map(Number) : [];
  if (!ev || typeof ev.id !== 'string' || !goals.length) return null;
  ensureStyle();
  const total = Math.max(0, Number(ev.total) || 0);
  const mine = Math.max(0, Number(ev.mine) || 0);
  const minGifts = Math.max(0, Number(ev.minGifts) || 0);
  const claimed = new Set(Array.isArray(ev.claimed) ? ev.claimed.map(Number) : []);
  const claimable = Math.max(0, Number(ev.claimableCoins) || 0);
  const top = Array.isArray(ev.top) ? ev.top : [];
  const max = goals[goals.length - 1] || 1;
  const allGot = goals.every((_, i) => claimed.has(i + 1));
  const active = ev.active === true;

  const card = el('section', 'ce-card' + (isSpecial('xmas') ? ' xmas' : '') + (allGot ? ' done' : ''));
  card.setAttribute('aria-label', String(ev.name ?? '함께 이벤트'));

  const head = el('div', 'ce-head');
  head.append(el('span', 'ce-tag', `🎁 ${ev.name ?? '함께 이벤트'}`));
  head.append(el('span', 'ce-left', active ? `~${dayText(ev.to)}까지` : `받기는 ${dayText(ev.claimUntil)}까지`));
  card.append(head);

  const desc = el('p', 'ce-desc', '게임 한 판을 끝내면 선물 1개 · 모두 함께 모아요');
  desc.append(el('small', '', `키우기 게임은 '한 판'이 없어 세지 않아요 · 한 사람 하루 ${num(ev.dayCap)}개까지`));
  card.append(desc);

  // 진행 막대 + 단계 눈금
  const bar = el('div', 'ce-bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(max));
  bar.setAttribute('aria-valuenow', String(Math.min(total, max)));
  bar.setAttribute('aria-label', `함께 모은 선물 ${num(total)}개`);
  const fill = el('div', 'ce-fill' + (total <= 0 ? ' empty' : ''));
  fill.style.width = `${Math.min(100, (total / max) * 100)}%`;
  bar.append(fill);
  goals.forEach((g, i) => {
    const t = el('span', 'ce-tick' + (total >= g ? ' on' : '') + (claimed.has(i + 1) ? ' got' : '') + (i === goals.length - 1 ? ' last' : ''));
    t.style.left = `${Math.min(100, (g / max) * 100)}%`;
    const mark = claimed.has(i + 1) ? '✅' : total >= g ? '🎁' : '🎀';
    const lab = el('i');
    lab.append(`${mark}${num(g)}`, document.createElement('br'), `+${num(rewards[i])}`);
    t.append(lab);
    bar.append(t);
  });
  card.append(bar);

  const sum = el('p', 'ce-sum');
  const tot = el('span', '', '함께 모은 선물 ');
  tot.append(el('b', '', `${num(total)}개`));
  const next = goals.find((g) => total < g);
  const me = el('span', '', '내 선물 ');
  me.append(el('b', '', `${num(mine)}개`));
  sum.append(tot, me);
  if (ev.admin === true) sum.append(el('span', 'ce-hint', '관리자 판은 세지 않아요'));
  else if (mine < minGifts) sum.append(el('span', 'ce-hint', `내 선물이 ${num(minGifts)}개가 되면 닿은 단계 보상을 받을 수 있어요`));
  else if (next != null && active) sum.append(el('span', 'ce-hint', `다음 목표까지 ${num(next - total)}개`));
  card.append(sum);

  if (top.length) {
    const fr = el('p', 'ce-friends', '함께 모은 친구');
    const ol = el('ol');
    ol.dataset.nobrand = '';
    for (const t of top) {
      if (typeof t?.nickname !== 'string' || !t.nickname) continue;
      const li = el('li', '', t.nickname);
      li.append(el('em', '', `${num(t.gifts)}`));
      ol.append(li);
    }
    fr.append(ol);
    card.append(fr);
  }

  const act = el('div', 'ce-act');
  const msg = el('span', 'ce-msg' + (opts.good ? ' good' : ''));
  if (opts.note) msg.textContent = opts.note;
  else if (allGot) msg.textContent = '✅ 보상을 다 받았어요 · 함께해 줘서 고마워요';
  else if (claimable > 0) msg.textContent = active ? '목표에 닿았어요!' : '이벤트가 끝났어요 · 보상을 받아 가세요';
  else if (!active) msg.textContent = '이벤트가 끝났어요';
  act.append(msg);
  if (claimable > 0) {
    card.dataset.foldNew = ''; // 받을 보상이 있다: 로비 '이벤트·출석' 버튼에 빨간 점
    const btn = el('button', 'btn small primary', `받기 +${num(claimable)}`);
    /** @type {HTMLButtonElement} */ (btn).type = 'button';
    btn.addEventListener('click', async () => {
      /** @type {HTMLButtonElement} */ (btn).disabled = true;
      let res;
      try {
        res = await claimCommunityEvent(ev.id);
      } catch (e) {
        if (opts.isCurrent && !opts.isCurrent()) return;
        msg.textContent = claimError(e, ev);
        msg.classList.remove('good');
        /** @type {HTMLButtonElement} */ (btn).disabled = false;
        return;
      }
      if (opts.isCurrent && !opts.isCurrent()) return;
      const got = Math.max(0, Number(res?.granted) || 0);
      if (got > 0 && Number.isFinite(Number(res?.siaCoins))) opts.onCoins?.(Number(res.siaCoins));
      const again = communityEventCard(res?.event ?? ev, {
        ...opts, note: got > 0 ? `🌟 해피코인 +${num(got)}을 받았어요!` : '이미 받았어요', good: got > 0,
      });
      if (again) card.replaceWith(again);
    });
    act.append(btn);
  }
  if (act.textContent || claimable > 0) card.append(act);
  return card;
}

/**
 * 로비 보상 자리용: 빈 자리를 바로 돌려주고, 이벤트를 읽어 그 안에 카드를 그린다 (shared/rewards.js).
 * @param {{ isCurrent?: () => boolean, onCoins?: (n: number) => void }} [opts]
 */
export function mountCommunityEvent(opts = {}) {
  const slot = el('div', 'ce-slot');
  void loadCommunityEvents().then((events) => {
    if (opts.isCurrent && !opts.isCurrent()) return;
    slot.replaceChildren(...events.map((ev) => communityEventCard(ev, opts)).filter((c) => c !== null));
  });
  return slot;
}
