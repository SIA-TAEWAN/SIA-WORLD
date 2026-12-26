// 관리자: 문의 · 신고 읽고 답하기 (로비 '관리자 설정' 안, 관리자만 이 파일을 받는다 — shared/hsummon-admin.js 와 같은 방식).
// 서버: supabase/migrations/20261225090732_support_block.sql
//   admin_support_list(p_status = 'open' | 'done', p_limit = 50)  → { list: [...], open: 열린 글 전체 수 }
//       줄: { id, kind, game, reason, body, at, status, reply, replied_at, seen, user, name, target, target_name, target_was, reports, reporters }
//   admin_support_reply(p_id, p_reply, p_done = true)             → { id, status, reply, replied_at }  (p_reply 를 비우면 답 없이 닫는다)
// 두 함수 모두 서버가 관리자인지 다시 확인한다 (화면을 숨기는 것은 편의일 뿐).
// 신고는 운영자가 참고하는 정보다: 여기에는 제재 단추가 없고, 서버도 신고로 누구를 저절로 제재하지 않는다.
//
// 보안 — 꼭 지킬 것: 여기에 보이는 글 · 닉네임은 플레이어가 마음대로 쓴 것이다. 반드시 textContent / append(문자열) 로만 넣는다.
//   innerHTML 로 넣으면 플레이어가 보낸 글이 관리자 로그인으로 스크립트를 돌린다 (e2e/tests/lobby-support.spec.ts 가 <img onerror> 글로 확인한다).
import { GAMES } from './games.js';
import { kindName, reasonName } from './support.js';

/** 한 번에 읽는 글 수 (서버는 100 까지 준다) */
const LIMIT = 50;
/** 답 글자 수 (admin_support_reply 와 같은 숫자) */
const REPLY_MAX = 500;
/** '한 번 더' 를 기다리는 시간: 물음을 읽을 만큼 (hsummon-admin.js 와 같다) */
const ARM_MS = 8000;

/** 서버가 거절한 말 → 화면 글 */
export function errorText(error) {
  const m = String(error?.message ?? error ?? '');
  if (m.includes('not admin')) return '관리자만 할 수 있어요';
  if (m.includes('need login')) return '로그인이 풀렸어요. 다시 로그인해 주세요';
  if (m.includes('bad reply')) return `답은 ${REPLY_MAX}자까지 적을 수 있어요`;
  if (m.includes('no ticket')) return '그 글을 찾지 못했어요. 목록을 다시 불러 주세요';
  if (m.includes('bad status')) return '목록을 다시 골라 주세요';
  return '서버에 닿지 못했어요. 잠시 후 다시 시도해 주세요';
}

const pad = (n) => String(n).padStart(2, '0');
/** '12/25 14:03' (올해가 아니면 앞에 연도. 읽지 못하는 값은 '') */
function whenText(iso) {
  const d = new Date(typeof iso === 'string' ? iso : NaN);
  if (!Number.isFinite(d.getTime())) return '';
  const y = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}/`;
  return `${y}${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const count = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

const STYLE_ID = 'sup-admin-style';
const CSS = `
.sup-admin { margin: 0 0 16px; }
.sup-admin > p { margin: 0 0 10px; color: var(--ink-soft); font-size: 14px; }
.sup-admin .sa-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
.sup-admin .sa-tabs .btn { min-height: 40px; }
.sup-admin .sa-tabs .btn[aria-pressed='true'] { background: var(--primary-gradient); }
.sup-admin .hint { margin: 6px 0 4px; }
.sup-admin .sa-ticket { padding: 10px 0; border-top: var(--line-thin) solid var(--line-soft); min-width: 0; }
.sup-admin .sa-head { font-size: 15px; color: var(--ink); word-break: keep-all; overflow-wrap: anywhere; }
.sup-admin .sa-head b { display: inline-block; margin-right: 6px; padding: 0 8px; font-weight: normal; font-size: 13px; background: var(--panel-strong);
  border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); }
.sup-admin .sa-head b.report { background: var(--pink); color: var(--white); }
.sup-admin .sa-head small, .sup-admin .sa-sub { color: var(--ink-soft); font-size: 13px; }
.sup-admin .sa-sub { margin: 4px 0 0; word-break: keep-all; overflow-wrap: anywhere; }
.sup-admin .sa-body, .sup-admin .sa-reply { margin: 6px 0 0; padding: 8px 10px; border-radius: var(--radius-item); font-size: 15px; color: var(--ink);
  white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.sup-admin .sa-body { background: var(--white); border: var(--line-thin) solid var(--outline); }
.sup-admin .sa-reply { background: var(--panel-strong); border: var(--line-thin) dashed var(--empty-line); }
.sup-admin textarea { display: block; width: 100%; min-height: 76px; margin: 8px 0 0; box-sizing: border-box; padding: 8px 10px; resize: vertical;
  border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); font-family: inherit; font-size: 16px; line-height: 1.4;
  background: var(--white); color: var(--ink); outline: none; }
.sup-admin textarea:focus { box-shadow: 0 0 0 var(--line) var(--primary); }
.sup-admin .sa-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0 0; }
.sup-admin .sa-btns .btn { min-height: 40px; }
.sup-admin .sa-btns small { margin-left: auto; color: var(--ink-soft); font-size: 13px; }
.sup-admin .sa-empty { margin: 8px 0; color: var(--ink-soft); font-size: 14px; }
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
/** 플레이어가 쓴 글 · 닉네임 칸: 글자로만 넣고 brand.js 가 바꾸지 않게 표시한다 @returns {any} */
const userText = (tag, className, text) => {
  const el = h(tag, { className, textContent: String(text ?? '') });
  el.dataset.nobrand = '';
  return el;
};
const say = (el, text, bad = false) => { el.textContent = text; el.classList.toggle('bad', bad); };

/** 관리자 화면을 지운다 (로그아웃 · 다른 사람) */
export function clearSupportAdmin(slot) {
  slot?.replaceChildren();
}

/**
 * 관리자 설정 안에 '문의 · 신고' 를 그린다: 열린 글(오래 기다린 것부터) · 답 보내기 · 답 없이 닫기 · 닫힌 글 보기.
 * slot: 넣을 자리, supabase: 로비의 클라이언트, isCurrent: 아직 같은 사람이 로비에 있나 (기다리는 사이 로그아웃하면 그리지 않는다)
 */
export async function mountSupportAdmin({ slot, supabase, isCurrent = () => true }) {
  if (!slot) return;
  ensureStyle();
  /** @param {string} name @param {Record<string, unknown>} [args] */
  const rpc = async (name, args) => {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  };

  let status = 'open';
  let seq = 0;
  const topHint = h('p', { className: 'hint' });
  topHint.setAttribute('role', 'status');
  const openBtn = h('button', { type: 'button', className: 'btn small', textContent: '열린 글' });
  const doneBtn = h('button', { type: 'button', className: 'btn small', textContent: '닫힌 글 보기' });
  const again = h('button', { type: 'button', className: 'btn small', textContent: '다시 불러오기' });
  const listBox = h('div');

  // '한 번 더' 확인: 한 번에 한 단추만 기다린다 (다른 관리자 줄과 같은 규칙)
  /** @type {{ btn: HTMLButtonElement, text: string, timer: ReturnType<typeof setTimeout> } | null} */
  let armed = null;
  const disarm = () => {
    if (!armed) return;
    clearTimeout(armed.timer);
    armed.btn.textContent = armed.text;
    armed = null;
  };
  /** 처음 누르면 물어보고 false, 시간 안에 같은 단추를 다시 누르면 true */
  const confirmed = (btn, hintEl, question) => {
    if (armed?.btn === btn) { disarm(); return true; }
    disarm();
    armed = { btn, text: btn.textContent, timer: setTimeout(() => { disarm(); say(hintEl, ''); }, ARM_MS) };
    btn.textContent = '한 번 더';
    say(hintEl, `${question} 한 번 더 누르면 진행해요`);
    return false;
  };
  const lock = (on) => slot.querySelectorAll('button, textarea').forEach((b) => { b.disabled = on; });

  /** 답을 보내거나(reply 가 글) 답 없이 닫는다(reply 가 null) → 목록을 새로 읽는다 */
  async function act(id, reply, hintEl) {
    lock(true);
    let failed = '';
    try {
      await rpc('admin_support_reply', { p_id: id, p_reply: reply, p_done: true });
    } catch (err) {
      failed = errorText(err);
    }
    if (!isCurrent()) return;
    if (failed) {
      lock(false);
      return say(hintEl, failed, true);
    }
    const ok = await load();
    if (!isCurrent()) return;
    lock(false);
    const done = reply ? '답을 보냈어요. 그 사람의 로비에 알림이 떠요' : '답 없이 닫았어요';
    say(topHint, ok ? done : `${done}. 다만 목록을 다시 읽지 못했어요 ('다시 불러오기' 를 눌러 주세요)`, !ok);
  }

  function ticketEl(t) {
    const id = Number(t.id);
    const report = t.kind === 'report';
    const game = typeof t.game === 'string' && t.game ? (GAMES.find((g) => g.id === t.game)?.name ?? t.game) : '';
    const art = h('article', { className: 'sa-ticket' });
    art.dataset.id = String(id);
    // 게임 이름은 글자 그대로 (brand.js 가 '시아' 를 '해피' 로 바꾼다) · 닉네임은 userText 로
    art.append(h('div', { className: 'sa-head' },
      h('b', { className: report ? 'report' : '', textContent: kindName(t.kind) }),
      userText('span', '', typeof t.name === 'string' && t.name ? t.name : '(알 수 없는 사람)'),
      h('small', { textContent: ` · ${whenText(t.at)}${game ? ` · ${game}` : ''}` })));
    if (report) {
      const sub = h('p', { className: 'sa-sub' }, '신고 대상: ');
      if (typeof t.target === 'string' && t.target) {
        sub.append(userText('span', '', typeof t.target_name === 'string' && t.target_name ? t.target_name : '(이름 없음)'));
        if (typeof t.target_was === 'string' && t.target_was && t.target_was !== t.target_name) {
          sub.append(' (신고 당시 닉네임: ', userText('span', '', t.target_was), ')');
        }
      } else {
        sub.append('캐릭터를 지운 사람');
      }
      const reason = reasonName(t.reason);
      if (reason) sub.append(` · 사유: ${reason}`);
      if (t.reports != null) sub.append(` · 이 사람이 최근 30일 동안 받은 신고 ${count(t.reports)}건 (신고한 사람 ${count(t.reporters)}명)`);
      art.append(sub);
    }
    art.append(userText('p', 'sa-body', t.body));
    const hasReply = typeof t.reply === 'string' && t.reply !== '';
    if (hasReply) {
      const seen = t.status === 'done' ? (t.seen === true ? ' · 플레이어가 읽었어요' : ' · 플레이어가 아직 읽지 않았어요') : '';
      art.append(h('p', { className: 'sa-sub', textContent: `보낸 답 (${whenText(t.replied_at)})${seen}` }), userText('p', 'sa-reply', t.reply));
    } else if (t.status === 'done') {
      art.append(h('p', { className: 'sa-sub', textContent: '답 없이 닫은 글이에요' }));
    }
    if (t.status === 'done') return art;

    const ta = h('textarea', { maxLength: REPLY_MAX, rows: 3, placeholder: '답을 적어 주세요' });
    ta.setAttribute('aria-label', `${id}번 글에 보낼 답`);
    const n = h('small', { textContent: `0 / ${REPLY_MAX}자` });
    const send = h('button', { type: 'button', className: 'btn small primary', textContent: '답 보내기' });
    const shut = h('button', { type: 'button', className: 'btn small', textContent: '답 없이 닫기' });
    const hint = h('p', { className: 'hint' });
    hint.setAttribute('role', 'status');
    ta.addEventListener('input', () => {
      disarm(); // 물어본 뒤에 답을 고쳤으면 다시 묻는다
      n.textContent = `${[...ta.value.trim()].length} / ${REPLY_MAX}자`;
    });
    send.addEventListener('click', () => {
      const reply = ta.value.trim();
      const len = [...reply].length;
      if (len < 1) { disarm(); return say(hint, '답을 적어 주세요 (답 없이 끝내려면 \'답 없이 닫기\')', true); }
      if (len > REPLY_MAX) { disarm(); return say(hint, errorText('bad reply'), true); }
      if (!confirmed(send, hint, '이 답을 보내고 글을 닫을까요?')) return;
      void act(id, reply, hint);
    });
    shut.addEventListener('click', () => {
      if (!confirmed(shut, hint, '답 없이 닫을까요? 플레이어에게는 \'확인 완료\' 로만 보여요.')) return;
      void act(id, null, hint);
    });
    art.append(ta, h('div', { className: 'sa-btns' }, send, shut, n), hint);
    return art;
  }

  /** 목록을 읽어 그린다. 읽었으면 true (못 읽었거나 그 사이 다른 것을 읽기 시작했으면 false) @returns {Promise<boolean>} */
  async function load() {
    const my = ++seq;
    disarm();
    openBtn.setAttribute('aria-pressed', String(status === 'open'));
    doneBtn.setAttribute('aria-pressed', String(status === 'done'));
    listBox.replaceChildren(h('p', { className: 'sa-empty', textContent: '불러오는 중…' }));
    let data;
    try {
      data = await rpc('admin_support_list', { p_status: status, p_limit: LIMIT });
    } catch (err) {
      if (my !== seq || !isCurrent()) return false;
      listBox.replaceChildren();
      say(topHint, `글을 읽지 못했어요. ${errorText(err)}`, true);
      return false;
    }
    if (my !== seq || !isCurrent()) return false;
    const rows = Array.isArray(data?.list) ? data.list.filter((t) => t && typeof t === 'object' && Number.isFinite(Number(t.id))) : [];
    const open = data && Number.isFinite(Number(data.open)) ? count(data.open) : status === 'open' ? rows.length : null;
    openBtn.textContent = open == null ? '열린 글' : `열린 글 ${open}`;
    say(topHint, '');
    const kids = rows.length ? rows.map(ticketEl) : [h('p', { className: 'sa-empty', textContent: status === 'open' ? '기다리는 글이 없어요' : '닫힌 글이 없어요' })];
    if (status === 'open' && open != null && open > rows.length) {
      kids.push(h('p', { className: 'sa-empty', textContent: `오래 기다린 글부터 ${rows.length}건만 보여요 (열린 글은 모두 ${open}건). 답하거나 닫으면 다음 글이 보여요` }));
    } else if (status === 'done' && rows.length >= LIMIT) {
      kids.push(h('p', { className: 'sa-empty', textContent: `최근에 닫은 ${LIMIT}건만 보여요` }));
    }
    listBox.replaceChildren(...kids);
    return true;
  }
  openBtn.addEventListener('click', () => { status = 'open'; void load(); });
  doneBtn.addEventListener('click', () => { status = 'done'; void load(); });
  again.addEventListener('click', () => void load());

  slot.replaceChildren(h('div', { className: 'sup-admin' },
    h('h3', { textContent: '📮 문의 · 신고' }),
    h('p', { textContent: '플레이어가 로비에서 보낸 문의 · 오류 제보 · 건의 · 신고예요. 답을 보내면 그 사람의 로비에 알림이 떠요. 신고는 참고하는 정보예요 (저절로 제재되지 않아요).' }),
    h('div', { className: 'sa-tabs' }, openBtn, doneBtn, again),
    topHint, listBox));
  await load();
}
