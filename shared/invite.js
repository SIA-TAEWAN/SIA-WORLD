// 친구 초대 해피코인 이벤트 (SQL 20261218004232_invite_event.sql): 내 초대 링크(로비 주소 + ?inv=<코드>)로 친구가 가입하면
// 나는 50개, 친구는 100개, 한 사람이 5명까지. 코인은 친구의 새 계정 잠금(가입 3일 뒤 + 10판)이 풀릴 때 두 사람에게 함께 들어온다.
// 로비(index.html)만 쓴다: 들어올 때 rememberInvite(), 가입한 직후 acceptInvite(), 로비에서 loadInvite() → inviteCard · inviteNotice.
import { supabase } from './supabase.js';
import { rewardLockText } from './attendance.js';

const KEY = 'sia:inv';
const CODE = /^[a-z0-9]{10}$/;

/** 주소의 ?inv=<코드> 를 이 기기에 적어 둔다 (가입할 때까지. 주소의 쿼리는 로그인하면 지워진다) */
export function rememberInvite(search = location.search) {
  try {
    const c = new URLSearchParams(search).get('inv');
    if (c && CODE.test(c)) localStorage.setItem(KEY, c);
  } catch { /* 저장을 못 하면 초대 없이 가입한다 */ }
}

/** 적어 둔 초대 코드 (없으면 '') */
export function pendingInvite() {
  try {
    const c = localStorage.getItem(KEY) ?? '';
    return CODE.test(c) ? c : '';
  } catch {
    return '';
  }
}

/**
 * 가입한 직후: 적어 둔 초대 코드를 서버에 적는다 → 초대한 사람 닉네임 (없거나 안 되면 '').
 * 서버가 답한 것(됨 · 안 되는 코드 · 늦음 · 다 참)은 코드를 지우고, 통신이 끊긴 것만 남겨 둔다.
 */
export async function acceptInvite() {
  const code = pendingInvite();
  if (!code) return '';
  try {
    const { data, error } = await supabase.rpc('invite_accept', { p_code: code });
    if (error && !/bad invite|invite late|invite full|need character/.test(error.message ?? '')) return '';
    localStorage.removeItem(KEY);
    return !error && data?.ok && typeof data.nick === 'string' ? data.nick : '';
  } catch {
    return '';
  }
}

/** 로비: 줄 수 있게 된 보상을 받고 내 초대 상태를 읽는다. 못 읽으면 null */
export async function loadInvite() {
  try {
    const { data, error } = await supabase.rpc('invite_status');
    return !error && data && typeof data.code === 'string' && CODE.test(data.code) ? data : null;
  } catch {
    return null;
  }
}

/** 초대 링크: base(로비 주소) + ?inv=<코드>. 코드를 모르면 base 그대로 */
export function inviteLink(base, code) {
  return code && CODE.test(code) ? `${base}?inv=${code}` : base;
}

/** 다른 사람 닉네임: brand.js 가 건드리지 않게 따로 싼다 */
function nickEl(nick) {
  const b = document.createElement('b');
  b.setAttribute('data-nobrand', '');
  b.textContent = String(nick ?? '친구');
  return b;
}

/** 보상을 받았다는 알림 한 줄 (로비 .notice 모양) */
export function inviteNotice(r) {
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  const coins = Math.floor(Number(r?.coins)) || 0;
  if (r?.kind === 'invitee') div.append('🎉 ', nickEl(r.nick), ` 님의 초대로 가입한 보상 · 해피코인 ${coins}개를 받았어요`);
  else div.append('🎉 초대한 친구 ', nickEl(r?.nick), ` 님 덕분에 해피코인 ${coins}개를 받았어요`);
  return div;
}

/**
 * 로비의 이벤트 카드. st = loadInvite() 의 값 (null 이면 설명과 버튼만), onCopy = 초대 링크 복사 버튼.
 * 글자는 모두 DOM 글자로 넣는다.
 * @param {any} st
 * @param {{ onCopy?: () => void }} [opts]
 */
export function inviteCard(st, { onCopy } = {}) {
  const num = (v, d) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d);
  const a = num(st?.inviterCoins, 50);
  const b = num(st?.inviteeCoins, 100);
  const max = num(st?.max, 5);
  const card = document.createElement('section');
  card.className = 'invite-card';
  card.setAttribute('aria-labelledby', 'invite-card-title');
  const pic = document.createElement('span');
  pic.className = 'pic'; pic.setAttribute('aria-hidden', 'true'); pic.textContent = '🎁';
  const txt = document.createElement('div');
  txt.className = 'txt';
  const tag = document.createElement('span');
  tag.className = 'tag'; tag.textContent = '이벤트';
  const h = document.createElement('h3');
  h.id = 'invite-card-title'; h.textContent = '친구 초대하고 해피코인 받기';
  const p1 = document.createElement('p');
  p1.textContent = `내 초대 링크로 친구가 가입하면 나는 ${a}개, 친구는 ${b}개를 받아요 (최대 ${max}명).`;
  const p2 = document.createElement('p');
  p2.className = 'sub';
  p2.textContent = '해피코인은 친구가 가입하고 3일이 지나 게임 10판을 끝내면 두 사람에게 함께 들어와요.';
  txt.append(tag, h, p1, p2);
  if (st) {
    const paid = Math.max(0, num(st.paid, 0));
    const waiting = Array.isArray(st.waiting) ? st.waiting.filter((n) => typeof n === 'string') : [];
    const state = document.createElement('p');
    state.className = 'state';
    state.append(`초대한 친구 ${Math.min(max, paid + waiting.length)}/${max}명`);
    if (paid > 0) state.append(` · 받은 해피코인 ${paid * a}개`);
    if (waiting.length) {
      state.append(' · 기다리는 중: ');
      waiting.forEach((n, i) => state.append(...(i ? [', '] : []), nickEl(n)));
    }
    txt.append(state);
    if (st.mine && st.mine.paid === false) {
      const mine = document.createElement('p');
      mine.className = 'state';
      mine.append(nickEl(st.mine.from), ` 님의 초대로 가입했어요 · 조건을 채우면 ${b}개를 받아요`);
      const lock = rewardLockText(st.mine.lock);
      if (lock) { const s = document.createElement('small'); s.textContent = lock; mine.append(s); }
      txt.append(mine);
    }
  }
  const full = !!st && num(st.left, 1) <= 0;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small';
  btn.textContent = full ? `${max}명을 모두 초대했어요` : '🔗 내 초대 링크 복사';
  btn.disabled = full;
  btn.addEventListener('click', () => onCopy?.());
  txt.append(btn);
  card.append(pic, txt);
  return card;
}
