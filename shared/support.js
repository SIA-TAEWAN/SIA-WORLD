// HAPPY WORLD 문의 · 신고 창과 차단 목록 창 (누를 때 받는다: 로비 바닥 줄 · 프로필 창 · blocks.js 의 openBlockList).
//   openSupport({ kind?, target?, game?, tab? })
//        탭 둘 — '보내기': 종류 고르기 → (신고면 대상 · 사유) → 관련 게임 → 글 → 보내기 / '내 문의': 내 글과 운영자 답
//        kind:   처음 골라 둘 종류 'ask' 문의 · 'bug' 오류 제보 · 'idea' 건의 · 'report' 신고
//        target: { id, name } 신고할 사람 (주면 창에서 바꿀 수 없다. 없으면 닉네임으로 찾는다)
//        game:   관련 게임 id (shared/games.js),  tab: 'send' | 'mine'
//   openBlockListDialog()   차단 목록: 닉네임 · '차단 풀기' · 닉네임으로 차단하기
// 서버: supabase/migrations/20261225090732_support_block.sql
//   support_send · support_mine · support_seen (제한: 글 5~500자 · 하루 5건 · 30초 간격 · 같은 사람 신고는 하루 1건)
//   닉네임으로 사람 찾기는 이미 있는 get_public_profiles 를 쓴다 (정확히 같은 닉네임만).
// 안 본 답 수가 바뀌면 window 에 'sia:support' ({ detail: { unseen } }) 를 보낸다 — 로비가 듣고 점 · 알림을 맞춘다.
//
// 보안: 플레이어의 글 · 닉네임 · 운영자 답처럼 서버에서 온 글은 모두 textContent / append(문자열) 로만 넣는다 (innerHTML 금지).
//   남의 글 · 닉네임 칸에는 data-nobrand 를 단다 (shared/brand.js 가 글자를 바꾸지 않게). 게임 이름 칸에는 달지 않는다 ('시아' → '해피').
// 색 · 글꼴은 shared/theme.css 값을 그대로 적는다 (게임 화면에는 theme.css 가 없다 — profile.js 와 같은 까닭).
// 약관 · 답변 기한 · 연락처 같은 글은 여기에 적지 않는다 (정해진 것이 없다).
import { supabase } from './supabase.js';
import { GAMES, VISIBLE_GAMES, loadGameOpen } from './games.js';
import { faceUrl } from './characters.js';
import { BLOCK_MAX, BLOCK_HIDES, BLOCK_STOPS, loadBlocks, blocksLoaded, isBlocked, blockedList, blockUser, unblockUser, onBlocksChange, blockErrorText } from './blocks.js';

/** 서버와 같은 숫자 (support_send · support_mine) */
export const SUPPORT = { bodyMin: 5, bodyMax: 500, perDay: 5, waitSec: 30, mine: 30 };
/** 종류 [id, 단추 글, 짧은 이름] */
export const SUPPORT_KINDS = [['ask', '💬 문의', '문의'], ['bug', '🐞 오류 제보', '오류 제보'], ['idea', '💡 건의', '건의'], ['report', '🚨 신고', '신고']];
/** 신고 사유 [id, 글] */
export const SUPPORT_REASONS = [['chat', '욕설 · 불쾌한 말'], ['cheat', '부정 행위'], ['name', '닉네임 · 방 이름'], ['etc', '그 밖의 일']];
// 서버에서 온 글자를 객체의 열쇠로 쓰지 않는다 ('constructor' 같은 글자에 속지 않게 목록에서 찾는다)
/** 종류의 짧은 이름 (모르는 종류는 '문의') */
export const kindName = (id) => SUPPORT_KINDS.find(([k]) => k === id)?.[2] ?? '문의';
/** 신고 사유 글 (모르는 사유는 '') */
export const reasonName = (id) => SUPPORT_REASONS.find(([k]) => k === id)?.[1] ?? '';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 닉네임 꼴 (shared/auth.js NICKNAME_RE 와 같다) */
const NICK_RE = /^[가-힣a-zA-Z0-9]{2,8}$/;
const PLACEHOLDER = [
  ['ask', '궁금한 점을 적어 주세요'],
  ['bug', '어느 게임에서 무엇을 하다가 어떻게 됐는지 적어 주세요'],
  ['idea', '이런 것이 있으면 좋겠다 싶은 것을 적어 주세요'],
  ['report', '언제 · 어디서 · 무슨 일이 있었는지 적어 주세요'],
];
const NOTE = '운영자에게 보내는 글이에요. 운영자가 확인하는 데 시간이 걸릴 수 있어요.';
const NOTE_REPORT = '신고는 운영자가 살펴볼 때 참고해요. 채팅 내용은 서버에 남지 않으니 무슨 일이 있었는지 적어 주세요. 운영자가 확인하는 데 시간이 걸릴 수 있어요.';

/** 서버가 거절한 말 → 화면 글 */
export function supportErrorText(error) {
  const m = String(error?.message ?? error ?? '');
  if (m.includes('need login')) return '로그인이 필요해요. 다시 로그인해 주세요';
  if (m.includes('bad kind')) return '종류를 다시 골라 주세요';
  if (m.includes('bad body')) return `글은 ${SUPPORT.bodyMin}자에서 ${SUPPORT.bodyMax}자까지 적을 수 있어요`;
  if (m.includes('bad game')) return '관련 게임을 다시 골라 주세요';
  if (m.includes('need target')) return '신고할 사람을 먼저 찾아 주세요';
  if (m.includes('report self')) return '나 자신은 신고할 수 없어요';
  if (m.includes('no user')) return '그 사람을 찾지 못했어요 (캐릭터를 지웠을 수 있어요)';
  if (m.includes('bad reason')) return '신고 사유를 골라 주세요';
  if (m.includes('support wait')) return `방금 보냈어요. ${SUPPORT.waitSec}초 뒤에 다시 보내 주세요`;
  if (m.includes('already reported')) return '이 사람은 오늘 이미 신고했어요 (같은 사람은 하루에 한 번)';
  if (m.includes('support limit')) return `오늘은 더 보낼 수 없어요 (하루 ${SUPPORT.perDay}건까지)`;
  return '보내지 못했어요. 잠시 후 다시 시도해 주세요';
}

const pad = (n) => String(n).padStart(2, '0');
/** '12/25 14:03' (올해가 아니면 앞에 연도. 읽지 못하는 값은 '') */
function whenText(iso) {
  const d = new Date(typeof iso === 'string' ? iso : NaN);
  if (!Number.isFinite(d.getTime())) return '';
  const y = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}/`;
  return `${y}${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** 이 페이지에서 보이는 게임의 이름 (숨긴 게임 · 모르는 id 는 '') */
const gameName = (id) => VISIBLE_GAMES.find((g) => g.id === id)?.name ?? '';

/** 지금 로그인한 사람의 id (없으면 null) @returns {Promise<string | null>} */
async function myId() {
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.user?.id ?? null;
  } catch {
    return null;
  }
}
/**
 * 닉네임으로 사람 찾기 (정확히 같은 닉네임). 없으면 null, 서버에 닿지 못하면 던진다.
 * @param {string} name @returns {Promise<{ id: string, name: string } | null>}
 */
async function findUser(name) {
  const { data, error } = await supabase.rpc('get_public_profiles', { p_ids: [], p_names: [name] });
  if (error) throw error;
  const p = (Array.isArray(data) ? data : []).find((x) => x && typeof x.id === 'string' && UUID_RE.test(x.id) && x.nickname === name);
  return p ? { id: p.id, name } : null;
}
/** 안 본 답 수를 로비에 알린다 */
function announce(unseen) {
  try {
    window.dispatchEvent(new CustomEvent('sia:support', { detail: { unseen } }));
  } catch { /* 알리지 못해도 창은 그대로 */ }
}

// ---------- 공통: 창 틀 ----------
const STYLE_ID = 'sia-support-style';
const CSS = `
.sia-sup-dim { position: fixed; inset: 0; z-index: 1150; display: grid; place-items: center; box-sizing: border-box;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr); background: rgba(42, 26, 16, 0.55);
  padding: calc(12px + env(safe-area-inset-top, 0px)) calc(12px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) calc(12px + env(safe-area-inset-left, 0px));
  font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; overscroll-behavior: contain; }
.sia-sup { box-sizing: border-box; width: min(460px, 100%); max-height: 100%; min-height: 0; display: flex; flex-direction: column;
  background: #fff8e8; color: #2a1a10; border: 4px solid #2a1a10; border-radius: 28px; box-shadow: 0 8px 0 #2a1a10; padding: 14px;
  font-size: 16px; line-height: 1.35; text-align: left; word-break: keep-all; overflow-wrap: anywhere; }
.sia-sup * { box-sizing: border-box; }
.sia-sup [hidden] { display: none !important; }
.sia-sup p { margin: 0; }
.sia-sup ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sia-sup button, .sia-sup input, .sia-sup select, .sia-sup textarea { font: inherit; color: #2a1a10; margin: 0; }
.sia-sup button { cursor: pointer; touch-action: manipulation; }
.sia-sup button:disabled { opacity: .55; cursor: default; }
.sia-sup button:focus-visible { outline: 3px solid #1f6fd1; outline-offset: 2px; }
.sia-sup .sp-head { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; min-width: 0; }
.sia-sup .sp-head img { flex: 0 0 auto; width: 44px; height: 44px; object-fit: cover; border-radius: 50%; border: 3px solid #2a1a10; background: #9fd6ff; }
.sia-sup .sp-head h3 { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 20px; font-weight: normal; line-height: 1.2; }
.sia-sup .sp-tabs { flex: 0 0 auto; display: flex; gap: 6px; margin: 10px 0 0; }
.sia-sup .sp-tabs button { position: relative; flex: 1 1 0; min-width: 0; min-height: 42px; font-size: 16px; background: #fff; border: 2px solid #2a1a10;
  border-radius: 12px; padding: 6px 4px; white-space: nowrap; }
.sia-sup .sp-tabs button[aria-selected='true'] { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-sup .sp-tabs button.new::before { content: ''; position: absolute; top: -6px; right: -4px; width: 14px; height: 14px; border-radius: 50%;
  background: #ff4d6d; border: 2px solid #2a1a10; }
.sia-sup .sp-body { flex: 1 1 auto; min-height: 96px; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  margin-top: 10px; border-top: 2px dashed #e2d3b5; padding: 10px 6px 8px; }
.sia-sup .sp-col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.sia-sup .sp-note { font-size: 14px; color: #8a6a4a; }
.sia-sup .sp-label { display: block; margin: 0 0 4px 2px; font-size: 14px; color: #8a6a4a; }
.sia-sup .sp-picks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.sia-sup .sp-picks button { min-height: 44px; background: #fff; border: 2px solid #e2d3b5; border-radius: 12px; padding: 6px; font-size: 15px; line-height: 1.2; }
.sia-sup .sp-picks button[aria-pressed='true'] { border-color: #2a1a10; background: #fff4c2; box-shadow: inset 0 0 0 2px #ffd34d; }
.sia-sup .sp-report { display: flex; flex-direction: column; gap: 4px; padding: 10px; background: #fff4c2; border: 2px solid #2a1a10; border-radius: 12px; }
.sia-sup .sp-report .sp-label { color: #2a1a10; }
.sia-sup .sp-report .sp-label:not(:first-child) { margin-top: 6px; }
.sia-sup .sp-report .sp-picks button[aria-pressed='true'] { background: #ffd34d; box-shadow: none; }
.sia-sup input, .sia-sup select, .sia-sup textarea { display: block; width: 100%; min-width: 0; font-size: 16px; background: #fff; border: 2px solid #2a1a10;
  border-radius: 12px; padding: 8px 10px; outline: none; }
.sia-sup input, .sia-sup select { min-height: 44px; }
.sia-sup textarea { min-height: 112px; resize: vertical; line-height: 1.4; }
.sia-sup input:focus, .sia-sup select:focus, .sia-sup textarea:focus { box-shadow: 0 0 0 3px #ffd34d; }
.sia-sup .sp-count { margin: 4px 4px 0; text-align: right; font-size: 13px; color: #8a6a4a; }
.sia-sup .sp-row { display: flex; gap: 6px; align-items: center; min-width: 0; }
.sia-sup .sp-row > input { flex: 1 1 auto; width: auto; }
.sia-sup .sp-who { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: normal; font-size: 17px; }
.sia-sup .sp-btn { flex: 0 0 auto; min-height: 44px; background: #fff; border: 3px solid #2a1a10; border-radius: 12px; padding: 4px 12px;
  box-shadow: 0 3px 0 #2a1a10; font-size: 15px; white-space: nowrap; }
.sia-sup .sp-btn:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 #2a1a10; }
.sia-sup .sp-go { min-height: 48px; font-size: 18px; background: linear-gradient(#ffe066, #f0a500); border: 3px solid #2a1a10; border-radius: 16px;
  box-shadow: 0 4px 0 #2a1a10; padding: 8px; }
.sia-sup .sp-go:active:not(:disabled) { transform: translateY(3px); box-shadow: 0 1px 0 #2a1a10; }
.sia-sup .sp-hint { min-height: 20px; text-align: center; font-size: 14px; color: #8a6a4a; }
.sia-sup .sp-hint.bad { color: #ff4d6d; }
.sia-sup .sp-close { flex: 0 0 auto; margin-top: 10px; min-height: 44px; font-size: 18px; background: #fff; border: 3px solid #2a1a10; border-radius: 16px;
  padding: 8px; box-shadow: 0 3px 0 #2a1a10; }
.sia-sup .sp-msg { text-align: center; color: #8a6a4a; font-size: 15px; padding: 16px 4px; }
.sia-sup .sp-msg.bad { color: #ff4d6d; }
.sia-sup .sp-big { text-align: center; font-size: 22px; padding-top: 8px; }
.sia-sup .sp-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sia-sup .sp-two .sp-btn { white-space: normal; }
.sia-sup .sp-ticket { background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 8px 10px; min-width: 0; }
.sia-sup .sp-ticket.new { background: #fff4c2; box-shadow: inset 0 0 0 2px #ffd34d; }
.sia-sup .sp-thead { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 15px; }
.sia-sup .sp-thead b { font-weight: normal; }
.sia-sup .sp-thead small { font-size: 13px; color: #8a6a4a; }
.sia-sup .sp-state { margin-left: auto; font-size: 13px; padding: 0 8px; border: 2px solid #2a1a10; border-radius: 999px; background: #fff8e8; white-space: nowrap; }
.sia-sup .sp-state.done { background: #4cb86a; }
.sia-sup .sp-about { margin-top: 4px; font-size: 14px; color: #8a6a4a; }
.sia-sup .sp-text { margin-top: 6px; font-size: 15px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.sia-sup .sp-reply { margin-top: 8px; padding: 8px 10px; background: #fff8e8; border: 2px dashed #c9b48e; border-radius: 12px; }
.sia-sup .sp-ticket.new .sp-reply { background: #fff; border: 2px solid #2a1a10; }
.sia-sup .sp-reply > b { font-weight: normal; font-size: 14px; }
.sia-sup .sp-reply > b i { font-style: normal; margin-left: 6px; padding: 0 8px; font-size: 12px; color: #fff; background: #ff4d6d; border: 2px solid #2a1a10; border-radius: 999px; }
.sia-sup .sp-reply small { margin-left: 6px; font-size: 13px; color: #8a6a4a; }
.sia-sup .sp-blocked { display: flex; align-items: center; gap: 8px; background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 6px 6px 6px 12px; min-width: 0; }
.sia-sup .sp-blocked .sp-id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.sia-sup .sp-blocked .sp-who { flex: 0 0 auto; font-size: 16px; }
.sia-sup .sp-blocked small { font-size: 12px; color: #8a6a4a; }
.sia-sup .sp-blocked .sp-btn { min-height: 40px; border-width: 2px; box-shadow: 0 2px 0 #2a1a10; }
.sia-sup .sp-empty { padding: 14px; text-align: center; color: #8a6a4a; font-size: 14px; border: 2px dashed #c9b48e; border-radius: 12px; }
@media (max-width: 400px) { .sia-sup { padding: 12px; } }
@media (max-height: 520px) { .sia-sup { padding: 10px; border-radius: 22px; } .sia-sup textarea { min-height: 72px; } .sia-sup .sp-tabs, .sia-sup .sp-body, .sia-sup .sp-close { margin-top: 6px; }
  .sia-sup .sp-head img { width: 32px; height: 32px; border-width: 2px; } .sia-sup .sp-head h3 { font-size: 18px; } .sia-sup .sp-close { min-height: 40px; padding: 4px 8px; font-size: 16px; } }
/* 낮고 넓은 화면(가로로 든 게임 화면): 창을 넓히고 고르는 단추를 한 줄로 놓아 내용 자리를 번다 */
@media (max-height: 520px) and (min-width: 640px) { .sia-sup { width: min(620px, 100%); } .sia-sup .sp-picks { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .sia-sup .sp-btn:active, .sia-sup .sp-go:active { transform: none; } }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}
/** 요소 만들기. props 는 textContent · className 같은 속성만 (innerHTML 은 쓰지 않는다), kids 의 문자열은 글자로 들어간다 @returns {any} */
const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.filter((k) => k != null && k !== false));
  return el;
};
/** 남의 글 · 닉네임 칸: 글자로만 넣고 brand.js 가 바꾸지 않게 표시한다 @returns {any} */
const userText = (tag, className, text) => {
  const el = h(tag, { className, textContent: String(text ?? '') });
  el.dataset.nobrand = '';
  return el;
};
const say = (el, text, bad = false) => { el.textContent = text; el.classList.toggle('bad', bad); };

/** 이 모듈이 열어 둔 창의 닫기 (새 창을 열 때 먼저 부른다) */
/** @type {null | (() => void)} */
let closeOpen = null;
/**
 * 창 틀을 만들어 화면에 올린다: 어두운 바탕 · 머리 · 탭 자리 · 내용 자리 · 닫기.
 * Esc · 바깥 누르기 · 닫기 로 닫힌다. Esc 는 이 창만 닫는다 (밑에 열린 프로필 · 랭킹 창은 그대로 — profile.js 가 [data-sia-modal] 을 보고 양보한다).
 * 창이 떠 있는 동안 키는 이 창의 것이다 (keepKey).
 */
function openShell({ label, title, face }) {
  ensureStyle();
  closeOpen?.();
  const dim = h('div', { className: 'sia-sup-dim' });
  dim.dataset.siaModal = '';
  const box = h('div', { className: 'sia-sup' });
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  const img = h('img', { alt: '', src: faceUrl(face) });
  img.addEventListener('error', () => img.remove()); // 그림을 못 읽으면 글자만
  const tabs = h('div', { className: 'sp-tabs' });
  const body = h('div', { className: 'sp-body' });
  const closeBtn = h('button', { type: 'button', className: 'sp-close', textContent: '닫기' });
  box.append(h('div', { className: 'sp-head' }, img, h('h3', { textContent: title })), tabs, body, closeBtn);
  dim.append(box);
  const opener = document.activeElement;
  const prevOverflow = document.body.style.overflow;
  document.body.append(dim);
  document.body.style.overflow = 'hidden';
  let closed = false;
  /** @type {(() => void)[]} */
  const after = [];
  const close = () => {
    if (closeOpen === close) closeOpen = null;
    if (closed) return;
    closed = true;
    dim.remove();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    document.body.style.overflow = prevOverflow;
    for (const f of after) { try { f(); } catch { /* 무시 */ } }
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  };
  closeOpen = close;
  // 이 창은 게임 안에서도 뜨고(랭킹 줄 → 프로필 → 신고) 게임은 window 에서 키를 듣는다. 키가 그리로 새어 나가면 글을 쓰는 동안 뒤의 판이 움직이거나,
  // 게임이 잡아 둔 키(Phaser 의 Space · 방향키)가 글 칸에 써지지 않는다. 전파만 멈춘다 — 글자 쓰기 · Tab 같은 기본 동작은 그대로다.
  /** 이 창이 뜬 뒤에 누른 키. 그 전에 누르고 있던 키를 떼는 것은 지나가게 둔다 (게임이 그 키를 계속 눌린 것으로 알지 않게) @type {Set<string>} */
  const pressed = new Set();
  const keepKey = (e) => {
    if (e.type === 'keydown' && !e.repeat) pressed.add(e.code);
    if (e.type === 'keyup' && !pressed.delete(e.code)) return;
    e.stopPropagation();
  };
  dim.addEventListener('keydown', keepKey);
  dim.addEventListener('keyup', keepKey);
  const onKey = (e) => {
    if (e.type === 'keydown' && e.key === 'Escape' && !e.isComposing) {
      e.stopImmediatePropagation();
      e.preventDefault();
      close();
      return;
    }
    // 포커스가 창 밖(바탕 · 이 창을 연 단추)에 있을 때 누른 키도 뒤로 보내지 않는다. 창 안의 것은 글 칸 · 단추가 먼저 듣고 dim 에서 멈춘다
    if (!(e.target instanceof Node && dim.contains(e.target))) keepKey(e);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  closeBtn.addEventListener('click', close);
  // 바깥을 '눌렀다 뗀' 것만 닫는다 (글 칸에서 끌어 고르다가 바깥에서 손을 떼도 닫히지 않게)
  let downOutside = false;
  dim.addEventListener('pointerdown', (e) => { downOutside = e.target === dim; });
  dim.addEventListener('click', (e) => {
    if (e.target === dim && downOutside) close();
    downOutside = false;
  });
  return { box, tabs, body, closeBtn, close, isClosed: () => closed, onClose: (f) => { after.push(f); } };
}

// ---------- 문의 · 신고 ----------
/** 쓰다 만 글 (바깥을 잘못 눌러 닫아도 다시 열면 그대로. 보내면 비운다 · 새로 읽으면 사라진다) */
let draft = '';
// 로그아웃되면(다른 탭에서 한 것 포함) 쓰다 만 글을 잊고 열린 창을 닫는다 — 앞 사람의 글 · 차단 목록이 다음 사람에게 보이지 않게
try {
  supabase.auth.onAuthStateChange((event) => {
    if (event !== 'SIGNED_OUT') return;
    draft = '';
    setTimeout(() => closeOpen?.(), 0); // 알림 안에서 바로 닫지 않고 한 박자 뒤에
  });
} catch { /* 듣지 못해도 창은 그대로 쓴다 */ }
// 로비가 사람을 바꿀 때도 같다: 다른 탭에서 계정이 바뀐 채 뒤로 가기로 돌아온 로비는 로그아웃 알림 없이 다음 사람을 그린다 (index.html 의 clearWallet 이 알린다)
window.addEventListener('sia:user-gone', () => { draft = ''; closeOpen?.(); });

/**
 * 문의 · 신고 창을 연다.
 * @param {{ kind?: string, target?: { id: string, name?: string } | null, game?: string | null, tab?: string }} [opts]
 */
export function openSupport(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  /** 부른 쪽이 정해 준 신고 대상 (프로필 창의 🚨 신고) — 창에서 바꿀 수 없다 */
  const fixed = o.target && typeof o.target.id === 'string' && UUID_RE.test(o.target.id)
    ? { id: o.target.id, name: typeof o.target.name === 'string' ? o.target.name : '' } : null;
  const shell = openShell({ label: '문의 · 신고', title: '📮 문의 · 신고', face: 'tiger' });
  const st = {
    tab: o.tab === 'mine' ? 'mine' : 'send',
    kind: SUPPORT_KINDS.some(([k]) => k === o.kind) ? String(o.kind) : fixed ? 'report' : 'ask',
    /** @type {{ id: string, name: string } | null} */
    target: fixed,
    reason: '',
    busy: false,
    sent: false,
  };
  // ----- 탭 -----
  const tabSend = h('button', { type: 'button', textContent: '✏️ 보내기' });
  const tabMine = h('button', { type: 'button', textContent: '📬 내 문의' });
  shell.tabs.setAttribute('role', 'tablist');
  for (const b of [tabSend, tabMine]) b.setAttribute('role', 'tab');
  shell.tabs.append(tabSend, tabMine);
  const setDot = (on) => {
    tabMine.classList.toggle('new', on);
    if (on) tabMine.setAttribute('aria-label', '내 문의 (새 답 있음)');
    else tabMine.removeAttribute('aria-label');
  };

  // ----- 보내기 -----
  const note = h('p', { className: 'sp-note' });
  const hint = h('p', { className: 'sp-hint' });
  hint.setAttribute('role', 'status');
  const kindBtns = SUPPORT_KINDS.map(([id, label]) => {
    const b = h('button', { type: 'button', textContent: label });
    b.addEventListener('click', () => { st.kind = id; say(hint, ''); syncSend(); });
    return /** @type {[string, any]} */ ([id, b]);
  });
  const kindBox = h('div', { className: 'sp-picks' }, ...kindBtns.map(([, b]) => b));
  kindBox.setAttribute('role', 'group');
  kindBox.setAttribute('aria-label', '종류');

  const targetBox = h('div');
  const reasonBtns = SUPPORT_REASONS.map(([id, label]) => {
    const b = h('button', { type: 'button', textContent: label });
    b.addEventListener('click', () => { st.reason = id; say(hint, ''); syncSend(); });
    return /** @type {[string, any]} */ ([id, b]);
  });
  const reasonBox = h('div', { className: 'sp-picks' }, ...reasonBtns.map(([, b]) => b));
  reasonBox.setAttribute('role', 'group');
  reasonBox.setAttribute('aria-label', '신고 사유');
  const reportBox = h('div', { className: 'sp-report' },
    h('span', { className: 'sp-label', textContent: '신고할 사람' }), targetBox,
    h('span', { className: 'sp-label', textContent: '신고 사유' }), reasonBox);

  const gameSel = h('select');
  const gameField = h('label', {}, h('span', { className: 'sp-label', textContent: '관련 게임 (고르지 않아도 돼요)' }), gameSel);
  /** 게임 고르기: 이 페이지에서 보이는(숨기지 않은) 게임 중 열려 있는 것 + 부른 쪽이 알려 준 게임 @param {Record<string, boolean> | null} open */
  const fillGames = (open) => {
    const want = gameSel.options.length ? gameSel.value : (typeof o.game === 'string' ? o.game : '');
    const list = VISIBLE_GAMES.filter((g) => (open ? open[g.id] !== false : g.open));
    const extra = GAMES.find((g) => g.id === want && !list.includes(g));
    // 게임 이름은 글자 그대로 넣는다 (data-nobrand 를 달지 않는다 — brand.js 가 '시아' 를 '해피' 로 바꾼다)
    gameSel.replaceChildren(h('option', { value: '', textContent: '고르지 않음' }),
      ...[...(extra ? [extra] : []), ...list].map((g) => h('option', { value: g.id, textContent: g.name })));
    gameSel.value = [...gameSel.options].some((x) => x.value === want) ? want : '';
  };
  fillGames(null);
  void loadGameOpen().then((m) => { if (!shell.isClosed()) fillGames(m); }, () => {});

  const text = h('textarea', { maxLength: SUPPORT.bodyMax, rows: 4, value: draft }); // 4줄: 360×700 화면에서 문의 칸이 스크롤 없이 한눈에 들어온다
  text.setAttribute('aria-label', '보낼 글');
  const count = h('p', { className: 'sp-count' });
  const paintCount = () => { count.textContent = `${[...text.value.trim()].length} / ${SUPPORT.bodyMax}자`; };
  text.addEventListener('input', () => { draft = text.value; paintCount(); });
  const go = h('button', { type: 'button', className: 'sp-go', textContent: '보내기' });
  const form = h('div', { className: 'sp-col' }, note, kindBox, reportBox, gameField, h('div', {}, text, count), hint, go);

  function paintTarget() {
    if (st.target) {
      const kids = [userText('b', 'sp-who', st.target.name || '(이름 없음)')];
      if (!fixed) {
        const change = h('button', { type: 'button', className: 'sp-btn', textContent: '바꾸기' });
        change.addEventListener('click', () => { st.target = null; paintTarget(); });
        kids.push(change);
      }
      targetBox.replaceChildren(h('div', { className: 'sp-row' }, ...kids));
      return;
    }
    const input = h('input', { type: 'text', maxLength: 8, placeholder: '닉네임', autocomplete: 'off', enterKeyHint: 'search' });
    input.setAttribute('aria-label', '신고할 사람의 닉네임');
    const find = h('button', { type: 'button', className: 'sp-btn', textContent: '찾기' });
    const run = async () => {
      const name = input.value.trim();
      if (!NICK_RE.test(name)) return say(hint, '닉네임을 정확히 적어 주세요 (2~8자)', true);
      find.disabled = true;
      say(hint, '찾는 중…');
      try {
        const [p, uid] = await Promise.all([findUser(name), myId()]);
        if (shell.isClosed()) return;
        if (!p) say(hint, '그 닉네임을 찾지 못했어요. 글자를 다시 확인해 주세요', true);
        else if (p.id === uid) say(hint, supportErrorText('report self'), true);
        else { st.target = p; say(hint, ''); paintTarget(); }
      } catch {
        say(hint, '찾지 못했어요. 잠시 후 다시 시도해 주세요', true);
      } finally {
        find.disabled = false;
      }
    };
    find.addEventListener('click', () => void run());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void run(); } });
    targetBox.replaceChildren(h('div', { className: 'sp-row' }, input, find));
  }
  function syncSend() {
    for (const [id, b] of kindBtns) b.setAttribute('aria-pressed', String(id === st.kind));
    for (const [id, b] of reasonBtns) b.setAttribute('aria-pressed', String(id === st.reason));
    const report = st.kind === 'report';
    reportBox.hidden = !report;
    note.textContent = report ? NOTE_REPORT : NOTE;
    text.placeholder = PLACEHOLDER.find(([k]) => k === st.kind)?.[1] ?? '';
    paintCount();
  }
  async function send() {
    if (st.busy) return;
    const body = text.value.trim();
    const n = [...body].length;
    if (n < SUPPORT.bodyMin || n > SUPPORT.bodyMax) return say(hint, supportErrorText('bad body'), true);
    const report = st.kind === 'report';
    if (report && !st.target) return say(hint, supportErrorText('need target'), true);
    if (report && !st.reason) return say(hint, supportErrorText('bad reason'), true);
    st.busy = true;
    go.disabled = true;
    say(hint, '보내는 중…');
    let error = null;
    try {
      const res = await supabase.rpc('support_send', {
        p_kind: st.kind, p_body: body, p_game: gameSel.value || null,
        p_target: report && st.target ? st.target.id : null, p_reason: report ? st.reason : null,
      });
      error = res.error;
    } catch (e) {
      error = e ?? new Error('send');
    }
    st.busy = false;
    go.disabled = false;
    if (error) return say(hint, supportErrorText(error), true);
    draft = '';
    text.value = '';
    say(hint, '');
    st.sent = true;
    if (!shell.isClosed()) show();
  }
  go.addEventListener('click', () => void send());

  // ----- 보낸 뒤 -----
  const toMine = h('button', { type: 'button', className: 'sp-btn', textContent: '내 문의 보기' });
  const again = h('button', { type: 'button', className: 'sp-btn', textContent: '하나 더 쓰기' });
  const sentBox = h('div', { className: 'sp-col' },
    h('p', { className: 'sp-big', textContent: '📮 보냈어요!' }),
    h('p', { className: 'sp-note', textContent: '운영자가 확인하는 데 시간이 걸릴 수 있어요. 답이 달리면 로비에서 알려 드려요.' }),
    h('div', { className: 'sp-two' }, toMine, again));
  sentBox.setAttribute('role', 'status');
  toMine.addEventListener('click', () => { st.tab = 'mine'; show(); });
  again.addEventListener('click', () => { st.sent = false; show(); text.focus(); });

  // ----- 내 문의 -----
  const mineBox = h('div', { className: 'sp-col' });
  /**
   * 내 문의를 읽는다. 부를 때마다 서버에서 새로 읽는다 — 읽어 둔 것을 다시 쓰면 그 사이 달린 답이 화면에 없는 채로 '본 것' 이 된다.
   * until: 이 읽기에 보인 안 본 답 가운데 가장 늦은 것의 시각 (서버가 준 글자 그대로 support_seen 에 돌려준다)
   * @returns {Promise<{ rows: any[], unseen: number, until: string | null }>}
   */
  const fetchMine = async () => {
    const { data, error } = await supabase.rpc('support_mine');
    if (error) throw error;
    const rows = Array.isArray(data?.list) ? data.list.filter((r) => r && typeof r === 'object') : [];
    const n = Number(data?.unseen);
    return {
      rows,
      unseen: Math.max(rows.filter((r) => r.unseen === true).length, Number.isFinite(n) && n > 0 ? Math.floor(n) : 0),
      until: typeof data?.until === 'string' && data.until ? data.until : null,
    };
  };
  function ticketEl(r) {
    const unseen = r.unseen === true;
    const hasReply = typeof r.reply === 'string' && r.reply !== '';
    const done = r.status === 'done';
    const li = h('li', { className: 'sp-ticket' + (unseen ? ' new' : '') });
    const g = gameName(r.game);
    li.append(h('div', { className: 'sp-thead' },
      h('b', { textContent: kindName(r.kind) }),
      g ? h('span', { textContent: g }) : null,
      h('small', { textContent: whenText(r.at) }),
      h('span', { className: 'sp-state' + (done ? ' done' : ''), textContent: done ? (hasReply ? '답변 완료' : '확인 완료') : hasReply ? '답이 왔어요' : '접수됨' })));
    if (r.kind === 'report') {
      const reason = reasonName(r.reason);
      li.append(h('p', { className: 'sp-about' }, '신고 대상: ',
        typeof r.target_name === 'string' && r.target_name ? userText('span', '', r.target_name) : '캐릭터를 지운 사람',
        reason ? ` · ${reason}` : null));
    }
    li.append(userText('p', 'sp-text', r.body));
    if (hasReply) {
      li.append(h('div', { className: 'sp-reply' },
        h('b', {}, '🧑‍💼 운영자 답', unseen ? h('i', { textContent: '새 답' }) : null),
        h('small', { textContent: whenText(r.replied_at) }),
        userText('p', 'sp-text', r.reply)));
    }
    return li;
  }
  let mineSeq = 0;
  async function loadMine() {
    const my = ++mineSeq;
    mineBox.replaceChildren(h('p', { className: 'sp-msg', textContent: '불러오는 중…' }));
    let got;
    try {
      got = await fetchMine();
    } catch {
      if (my !== mineSeq || shell.isClosed()) return;
      const retry = h('button', { type: 'button', className: 'sp-btn', textContent: '다시 불러오기' });
      retry.addEventListener('click', () => void loadMine());
      mineBox.replaceChildren(h('p', { className: 'sp-msg bad', textContent: '내 문의를 불러오지 못했어요' }), retry);
      return;
    }
    if (my !== mineSeq || shell.isClosed()) return;
    const head = h('p', { className: 'sp-note', textContent: `최근에 보낸 글 ${SUPPORT.mine}건까지 보여요. 운영자가 답하면 여기에 보여요.` });
    mineBox.replaceChildren(head, got.rows.length ? h('ul', {}, ...got.rows.map(ticketEl)) : h('p', { className: 'sp-empty', textContent: '아직 보낸 글이 없어요' }));
    if (got.unseen <= 0 || !got.until) {
      // 방금 읽은 수를 그대로 따른다 (탭을 연달아 눌러, 앞의 읽기가 이미 본 것으로 적은 뒤에 온 읽기도 여기서 점을 끈다)
      setDot(got.unseen > 0);
      announce(got.unseen);
      return;
    }
    // 열어 봤으니 본 것으로 적는다 (이번에 보는 동안의 '새 답' 표시는 그대로 둔다).
    // 지금 화면에 그린 답까지만: 읽은 뒤에 달린 답은 서버가 남겨 두고, 남은 수를 돌려준다 → 점과 로비 알림은 그 수를 따른다
    let left = 0;
    try {
      const { data, error } = await supabase.rpc('support_seen', { p_until: got.until });
      if (error) return;
      const n = Number(data?.unseen);
      left = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    } catch {
      return;
    }
    if (my !== mineSeq) return; // 그 사이 다시 읽기 시작했다 — 점은 그 읽기가 정한다
    if (!shell.isClosed()) setDot(left > 0);
    announce(left);
  }

  function show() {
    tabSend.setAttribute('aria-selected', String(st.tab === 'send'));
    tabMine.setAttribute('aria-selected', String(st.tab === 'mine'));
    if (st.tab === 'mine') {
      shell.body.replaceChildren(mineBox);
      void loadMine();
    } else {
      shell.body.replaceChildren(st.sent ? sentBox : form);
    }
    shell.body.scrollTop = 0;
  }
  tabSend.addEventListener('click', () => { st.tab = 'send'; st.sent = false; show(); });
  tabMine.addEventListener('click', () => { st.tab = 'mine'; show(); });

  paintTarget();
  syncSend();
  show();
  // 보내기 탭으로 열었어도 안 본 답이 있으면 '내 문의' 탭에 점
  if (st.tab !== 'mine') void fetchMine().then((m) => { if (!shell.isClosed()) setDot(m.unseen > 0); announce(m.unseen); }, () => {});
  // 처음 초점: 고른 종류 단추 (낮은 가로 화면에서 초점 때문에 안내 글이 위로 밀려 잘리지 않게 스크롤은 그대로 둔다)
  (st.tab === 'mine' ? shell.closeBtn : kindBtns.find(([id]) => id === st.kind)?.[1] ?? shell.closeBtn).focus({ preventScroll: true });
}

// ---------- 차단 목록 ----------
/** 차단 목록 창을 연다 (blocks.js 의 openBlockList 가 부른다) */
export function openBlockListDialog() {
  const shell = openShell({ label: '차단 목록', title: '🚫 차단 목록', face: 'dog' });
  shell.tabs.remove();
  const hint = h('p', { className: 'sp-hint' });
  hint.setAttribute('role', 'status');
  hint.dataset.nobrand = ''; // 닉네임이 들어간다
  const input = h('input', { type: 'text', maxLength: 8, placeholder: '닉네임', autocomplete: 'off', enterKeyHint: 'done' });
  input.setAttribute('aria-label', '차단할 사람의 닉네임');
  const add = h('button', { type: 'button', className: 'sp-btn', textContent: '차단' });
  const listBox = h('div', { className: 'sp-col' });
  shell.body.append(h('div', { className: 'sp-col' },
    h('p', { className: 'sp-note', textContent: `차단한 사람은 ${BLOCK_HIDES}에서 보이지 않고, ${BLOCK_STOPS}. 상대방에게 따로 알리지는 않아요.` }),
    h('div', {}, h('span', { className: 'sp-label', textContent: '닉네임으로 차단하기' }), h('div', { className: 'sp-row' }, input, add)),
    hint, listBox));

  let ready = false;
  function paint() {
    if (!ready) return;
    const list = blockedList();
    const rows = list.map((b) => {
      const name = b.name || '(이름 없음)';
      const un = h('button', { type: 'button', className: 'sp-btn', textContent: '차단 풀기' });
      un.setAttribute('aria-label', `${name} 차단 풀기`);
      un.addEventListener('click', async () => {
        un.disabled = true;
        try {
          await unblockUser(b.id);
        } catch (e) {
          un.disabled = false;
          return say(hint, e instanceof Error ? e.message : blockErrorText(e), true);
        }
        if (shell.isClosed()) return;
        say(hint, `${name}님의 차단을 풀었어요`);
        (listBox.querySelector('button') ?? shell.closeBtn).focus();
      });
      const when = whenText(b.at);
      return h('li', { className: 'sp-blocked' },
        h('div', { className: 'sp-id' }, userText('span', 'sp-who', name), when ? h('small', { textContent: `${when.split(' ')[0]} 차단` }) : null), un);
    });
    listBox.replaceChildren(
      h('p', { className: 'sp-label', textContent: `차단한 사람 ${list.length} / ${BLOCK_MAX}명` }),
      rows.length ? h('ul', {}, ...rows) : h('p', { className: 'sp-empty', textContent: '차단한 사람이 없어요' }));
  }
  async function load() {
    ready = false;
    listBox.replaceChildren(h('p', { className: 'sp-msg', textContent: '불러오는 중…' }));
    await loadBlocks({ fresh: true }); // 다른 기기 · 탭에서 바꿨을 수 있다
    if (shell.isClosed()) return;
    if (!blocksLoaded()) {
      const retry = h('button', { type: 'button', className: 'sp-btn', textContent: '다시 불러오기' });
      retry.addEventListener('click', () => void load());
      listBox.replaceChildren(h('p', { className: 'sp-msg bad', textContent: '차단 목록을 불러오지 못했어요' }), retry);
      return;
    }
    ready = true;
    paint();
  }
  shell.onClose(onBlocksChange(paint));

  const run = async () => {
    const name = input.value.trim();
    if (!NICK_RE.test(name)) return say(hint, '닉네임을 정확히 적어 주세요 (2~8자)', true);
    add.disabled = true;
    say(hint, '찾는 중…');
    try {
      let p, uid;
      try {
        [p, uid] = await Promise.all([findUser(name), myId()]);
      } catch {
        return say(hint, '찾지 못했어요. 잠시 후 다시 시도해 주세요', true);
      }
      if (!p) return say(hint, '그 닉네임을 찾지 못했어요. 글자를 다시 확인해 주세요', true);
      if (p.id === uid) return say(hint, blockErrorText('block self'), true);
      if (isBlocked(p.id)) return say(hint, `${p.name}님은 이미 차단했어요`);
      try {
        await blockUser(p.id);
      } catch (e) {
        return say(hint, e instanceof Error ? e.message : blockErrorText(e), true);
      }
      input.value = '';
      say(hint, `${p.name}님을 차단했어요`);
    } finally {
      add.disabled = false;
    }
  };
  add.addEventListener('click', () => void run());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void run(); } });

  void load();
  shell.closeBtn.focus();
}
