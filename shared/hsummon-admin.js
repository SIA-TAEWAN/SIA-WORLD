// 관리자: 엘리멘탈 소환사 이벤트 · 기간 한정 픽업 · 쿠폰 (로비 '관리자 설정' 안, 관리자만 이 파일을 받는다).
// 서버: supabase/migrations/20261224165927_hsummon_events.sql · 20261225050753_hsummon_pickup.sql
//   admin_hsummon_events()                         → { open: 시작 ms, pulls: [시작 ms, 끝 ms], pick: { c: 보스 글자, from: 시작 ms, to: 끝 ms } } (0 · '' = 꺼짐, pick 칸은 없을 수도 있다)
//   admin_hsummon_set_event(p_key, p_from, p_to)   → 바뀐 설정. 켜져 있는 이벤트의 시작을 바꾸려 하면 'turn off first'
//   admin_hsummon_set_pickup(p_char, p_from, p_to) → 바뀐 설정. 셋 다 null 이면 끈다. 'bad char' (글자 꼴) · 'bad period' (끝 ≤ 시작 · 이미 지남 · 60일 초과)
//   admin_hsummon_coupons()                        → [{ code, title, reward, startsAt, expiresAt, maxUses, used }]
//   admin_hsummon_coupon(code, title, reward, expires, max_uses, starts) · admin_hsummon_coupon_off(code)
// 모든 함수는 서버가 관리자인지 다시 확인한다 (화면을 숨기는 것은 편의일 뿐).
// 이 파일은 다른 모듈을 가져오지 않는다: Supabase 클라이언트는 로비가 넘겨주고, scripts/pg-hsummon.ts 가 아래 숫자를 규칙 · SQL 과 견준다
// (픽업 보스 명단 · 주간 픽업 계산 · 픽업 칸 읽기는 games/hsummon/tests/pickup.test.ts 도 규칙과 견준다).

/** 서버 · 규칙에서 옮겨 적은 숫자 (scripts/pg-hsummon.ts 가 EV · _hsummon_reward_cap() 과 같은지 본다) */
export const HS_ADMIN = {
  /** 오픈 출석 기간 (게임의 하루 = 새벽 5시 KST) — EV.open.days */
  openDays: 14,
  /** 누적 뽑기가 끝난 뒤 받기만 되는 날 — EV.pulls.graceDays */
  graceDays: 3,
  /** 누적 뽑기 최대 기간 (admin_hsummon_set_event) */
  pullsMaxDays: 90,
  /** 쿠폰 보상 한 통의 상한 — _hsummon_reward_cap() = EV.coupon.cap */
  cap: { dia: 1000, gold: 1000000, exp: 5000, stone: 100, tc: 30, tg: 30, hsel: 1, pick: 1 },
  codeMin: 4, codeMax: 24, titleMax: 40,
  /** 쿠폰은 지금부터 이 날수 안에 끝나야 한다 (admin_hsummon_coupon) */
  expiryMaxDays: 366,
  /** 기간 한정 픽업의 최대 기간 (admin_hsummon_set_pickup) — EV.pick.maxDays */
  pickMaxDays: 60,
  /** 기간 한정 픽업 기간의 기본값 (끝 칸에 채워 둔다) — EV.pick.days */
  pickDays: 7,
  /** 전설이 나왔을 때 픽업 보스일 몫 [분자, 분모]: 기간 한정 픽업 — EV.pick.op */
  pickShare: [3, 4],
  /** 같은 몫: 주간 픽업 — EV.pick.rot */
  rotShare: [1, 2],
};
/**
 * 픽업으로 올릴 수 있는 전설 보스 [글자, 이름] — 규칙 data.ts 의 BOSSES 와 같은 순서 · 같은 이름 (이 순서가 주간 픽업이 도는 순서이기도 하다).
 * 이 파일은 규칙을 가져오지 않아 옮겨 적었다: games/hsummon/tests/pickup.test.ts 와 scripts/pg-hsummon.ts 가 규칙과 하나라도 다르면 실패한다.
 */
export const HS_PICKUP = [
  ['b_slime', '킹 슬라임'], ['b_treant', '고목 트렌트'], ['b_serpent', '지하 호수의 대뱀'], ['b_sphinx', '태양 스핑크스'], ['b_dragon', '서리 드래곤'],
  ['b_fallen', '타락한 원소 기사'], ['b_tower', '탑의 주인'], ['b_giant', '결정을 삼킨 거인'], ['b_guardian', '정령성의 수호 거신'], ['b_sky', '천공의 군주'],
  ['b_kraken', '심해의 크라켄'], ['b_queen', '정원의 여왕'], ['b_shade', '결정의 그림자'],
];
/** 보상 칸 이름 (games/hsummon/src/ui/core.ts 의 CUR 과 같은 말) */
export const REWARD_NAMES = {
  dia: '다이아', gold: '골드', exp: '경험치 물약', stone: '강화석', tc: '캐릭터 뽑기권', tg: '장비 뽑기권', hsel: '영웅 선택권', pick: '전설 보스 선택권',
};

const HOUR = 3_600_000;
const DAY = 86_400_000;
const KST = 9 * HOUR;
const pad = (n) => String(n).padStart(2, '0');
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** ms → datetime-local 값 'YYYY-MM-DDTHH:mm' (한국 시간. 보는 기기의 시간대와 상관없다) */
export function kstInput(ms) {
  const d = new Date(ms + KST);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** datetime-local 값(한국 시간으로 읽는다) → ms. 비었거나 이상하면 0 */
export function kstParse(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(text ?? '').trim());
  if (!m) return 0;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - KST;
  return Number.isFinite(t) && t > 0 ? t : 0;
}
/** ms → '1/4(월) 05:00' (한국 시간. 올해가 아니면 앞에 연도) */
export function kstText(ms, now = Date.now()) {
  const d = new Date(ms + KST);
  const y = d.getUTCFullYear() === new Date(now + KST).getUTCFullYear() ? '' : `${d.getUTCFullYear()}/`;
  return `${y}${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]}) ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** 지금 다음에 오는 새벽 5시 KST (게임의 하루가 바뀌는 때) */
export function nextFiveKst(now) {
  return (Math.floor((now + 4 * HOUR) / DAY) + 1) * DAY - 4 * HOUR;
}
/** 오픈 출석이 끝나는 시각 (events.ts 의 openEnd 와 같다: 시작한 게임 날 + openDays 의 새벽 5시) */
export function openEndOf(start) {
  return start > 0 ? (Math.floor((start + 4 * HOUR) / DAY) + HS_ADMIN.openDays) * DAY - 4 * HOUR : 0;
}
/** 그 글자의 보스 이름. 명단에 없으면 '' (서버에서 온 글자를 객체의 열쇠로 쓰지 않는다 — 'constructor' 같은 글자에 속지 않게 명단에서 찾는다) */
export function pickupName(id) {
  return HS_PICKUP.find(([c]) => c === id)?.[1] ?? '';
}
/** 그때의 주간 픽업 보스 글자 (규칙의 pickupOf(weekOf(dayOf(now))) 와 같다: 월요일 새벽 5시 KST 에 다음 보스로) */
export function rotationOf(now) {
  const week = Math.floor((Math.floor((now + 4 * HOUR) / DAY) + 3) / 7), n = HS_PICKUP.length;
  return HS_PICKUP[((week % n) + n) % n][0];
}
/** 몫 [분자, 분모] → '75%' @param {number[]} share */
export const shareText = (share) => `${Math.round((share[0] * 1000) / share[1]) / 10}%`;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** 규칙 cleanCfg 의 ms() 와 같은 판정: 양의 정수만 */
const whole = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
/**
 * 서버 설정을 { open, pulls: [a, b], pick: { c, from, to }, pickBad } 로 (이상한 값은 꺼짐).
 * pick 은 규칙의 cleanCfg 와 같은 판정이다 (tests/pickup.test.ts 가 견준다): 명단에 없는 글자 · 이상한 기간이면 꺼짐 = 게임에서 실제로 도는 모습.
 * pickBad = 꺼짐이 아닌 무언가가 적혀 있는데 읽지 못했다 (SQL 편집기로 잘못 넣은 값) → 화면이 그렇다고 알려 준다.
 */
export function cleanEvents(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const a = Array.isArray(r.pulls) ? num(r.pulls[0]) : 0;
  const b = Array.isArray(r.pulls) ? num(r.pulls[1]) : 0;
  const p = r.pick && typeof r.pick === 'object' && !Array.isArray(r.pick) ? r.pick : null;
  const from = p ? whole(p.from) : 0, to = p ? whole(p.to) : 0;
  const ok = !!p && typeof p.c === 'string' && pickupName(p.c) !== '' && from > 0 && to > from;
  const off = r.pick == null || (!!p && p.c === '' && p.from === 0 && p.to === 0);
  return { open: num(r.open), pulls: a > 0 && b > a ? [a, b] : [0, 0], pick: ok ? { c: String(p.c), from, to } : { c: '', from: 0, to: 0 }, pickBad: !ok && !off };
}
/**
 * 이벤트 하나의 지금 모습: { st: 'off' | 'soon' | 'on' | 'claim' | 'done', from, to }
 * claim = 누적 뽑기가 끝났고 받기만 되는 며칠, done = 끝났는데 아직 꺼 두지 않음
 */
export function eventState(key, cfg, now) {
  if (key === 'open') {
    const from = cfg.open, to = openEndOf(from);
    if (!from) return { st: 'off', from: 0, to: 0 };
    return { st: now < from ? 'soon' : now < to ? 'on' : 'done', from, to };
  }
  const [from, to] = cfg.pulls;
  if (!from) return { st: 'off', from: 0, to: 0 };
  const claimEnd = to + HS_ADMIN.graceDays * DAY;
  return { st: now < from ? 'soon' : now < to ? 'on' : now < claimEnd ? 'claim' : 'done', from, to };
}
const STATE_TEXT = { off: '꺼짐', soon: '예약됨', on: '진행 중', claim: '받기만 가능', done: '끝남', bad: '잘못된 값' };
/**
 * 기간 한정 픽업의 지금 모습: { st: 'off' | 'soon' | 'on' | 'done' | 'bad', c, from, to }
 * done = 기간이 끝났는데 아직 지우지 않음 (게임은 이미 주간 픽업으로 돌아갔다), bad = 서버에 읽지 못하는 값이 적혀 있다 (게임에서는 꺼짐)
 */
export function pickupState(cfg, now) {
  const p = cfg.pick;
  if (!p.c) return { st: cfg.pickBad ? 'bad' : 'off', c: '', from: 0, to: 0 };
  return { st: now < p.from ? 'soon' : now < p.to ? 'on' : 'done', c: p.c, from: p.from, to: p.to };
}
/**
 * 픽업 저장 칸 검사. 괜찮으면 { ok: true, args: { c, from, to } }, 아니면 { ok: false, error: 화면 글 }
 * f = { c, from, to } (입력칸의 글 그대로). 서버(admin_hsummon_set_pickup)와 같은 기준에 명단 확인을 더한다 (명단은 서버가 모른다)
 */
export function checkPickup(f, now) {
  const bad = (error) => ({ ok: false, error });
  const c = String(f.c ?? '');
  if (!pickupName(c)) return bad('픽업 보스를 골라 주세요');
  const from = kstParse(f.from), to = kstParse(f.to);
  if (!from) return bad('시작하는 때를 골라 주세요');
  if (!to || to <= from) return bad('끝은 시작보다 뒤로 골라 주세요');
  if (to - from > HS_ADMIN.pickMaxDays * DAY) return bad(`기간 한정 픽업은 최대 ${HS_ADMIN.pickMaxDays}일까지 열 수 있어요`);
  if (to <= now) return bad('끝이 이미 지났어요. 날짜를 다시 골라 주세요');
  return { ok: true, args: { c, from, to } };
}

/** 보상 { dia: 100, tc: 3 } → '다이아 100 · 캐릭터 뽑기권 3' */
export function rewardText(reward) {
  const r = reward && typeof reward === 'object' ? reward : {};
  const parts = Object.keys(REWARD_NAMES).filter((k) => num(r[k]) > 0).map((k) => `${REWARD_NAMES[k]} ${num(r[k]).toLocaleString('ko-KR')}`);
  return parts.length ? parts.join(' · ') : '보상 없음';
}
/** 쿠폰 하나의 지금 모습: 'soon' 예약 · 'on' 사용 중 · 'full' 다 씀 · 'done' 끝남 */
export function couponState(c, now) {
  const from = Date.parse(c?.startsAt ?? ''), to = Date.parse(c?.expiresAt ?? '');
  if (!(to > now)) return 'done';
  if (c.maxUses != null && num(c.used) >= c.maxUses) return 'full';
  return from > now ? 'soon' : 'on';
}
const COUPON_TEXT = { soon: '예약됨', on: '사용 중', full: '다 씀', done: '끝남' };

// 헷갈리는 글자(0 · O · 1 · I)를 뺀 32자: 손으로 옮겨 적어도 틀리지 않게
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 무작위 쿠폰 글자 'XXXX-XXXX-XXXX' (글자 12개 = 60비트). bytes: 0~255 숫자 12개 이상 (없으면 기기의 난수) */
export function randomCode(bytes) {
  const b = bytes ?? crypto.getRandomValues(new Uint8Array(12));
  let out = '';
  for (let i = 0; i < 12; i++) out += (i && i % 4 === 0 ? '-' : '') + CODE_CHARS[b[i] & 31]; // 256 = 32 × 8 이라 한쪽으로 쏠리지 않는다
  return out;
}

/** 서버가 거절한 말 → 화면 글 */
export function errorText(error) {
  const m = String(error?.message ?? error ?? '');
  if (m.includes('turn off first')) return '켜져 있는 이벤트는 시작 시각을 바꿀 수 없어요. 먼저 끄고 다시 시작해 주세요 (시작 시각이 달라지면 모두 처음부터 다시 받아요)';
  if (m.includes('not admin')) return '관리자만 할 수 있어요';
  if (m.includes('need login')) return '로그인이 풀렸어요. 다시 로그인해 주세요';
  if (m.includes('bad code')) return `쿠폰 글자는 영어 대문자 · 숫자 · 줄표(-)로 ${HS_ADMIN.codeMin}~${HS_ADMIN.codeMax}자예요`;
  if (m.includes('bad title')) return `우편 제목은 1~${HS_ADMIN.titleMax}자로 적어 주세요`;
  if (m.includes('bad reward')) return '보상을 다시 확인해 주세요 (하나 이상, 칸마다 최대 수량까지)';
  if (m.includes('bad expiry')) return '끝나는 때를 다시 확인해 주세요 (지금 · 시작보다 뒤, 1년 안)';
  if (m.includes('coupon exists')) return '이미 있는 쿠폰 글자예요. 다른 글자로 만들어 주세요';
  if (m.includes('no coupon')) return '그 쿠폰을 찾지 못했어요. 목록을 다시 불러 주세요';
  if (m.includes('bad value')) return '날짜나 숫자를 다시 확인해 주세요';
  if (m.includes('bad char')) return '픽업 보스를 다시 골라 주세요';
  if (m.includes('bad period')) return `픽업 기간을 다시 확인해 주세요 (끝은 시작 · 지금보다 뒤, 최대 ${HS_ADMIN.pickMaxDays}일)`;
  return '서버에 닿지 못했어요. 잠시 후 다시 시도해 주세요';
}

/**
 * 쿠폰 만들기 칸 검사. 괜찮으면 { ok: true, args }, 아니면 { ok: false, error: 화면 글 }
 * f = { code, title, reward: { dia: '100', … }, expires, maxUses, starts } (모두 입력칸의 글 그대로)
 */
export function checkCoupon(f, now) {
  const bad = (error) => ({ ok: false, error });
  const code = String(f.code ?? '').trim().toUpperCase();
  if (!new RegExp(`^[A-Z0-9-]{${HS_ADMIN.codeMin},${HS_ADMIN.codeMax}}$`).test(code)) return bad(errorText('bad code'));
  if (code.replace(/-/g, '').length < 10) return bad('쿠폰 글자가 너무 짧아요. 줄표를 빼고 10자 이상으로 적거나 무작위 만들기를 눌러 주세요');
  const title = String(f.title ?? '').trim();
  if ([...title].length < 1 || [...title].length > HS_ADMIN.titleMax) return bad(errorText('bad title'));
  /** @type {Record<string, number>} */
  const reward = {};
  for (const k of Object.keys(HS_ADMIN.cap)) {
    const raw = String(f.reward?.[k] ?? '').trim();
    if (!raw || raw === '0') continue;
    const n = Number(raw);
    if (!/^\d{1,7}$/.test(raw) || n < 1 || n > HS_ADMIN.cap[k]) return bad(`${REWARD_NAMES[k]}: 1부터 ${HS_ADMIN.cap[k].toLocaleString('ko-KR')}까지 적을 수 있어요`);
    reward[k] = n;
  }
  if (!Object.keys(reward).length) return bad('보상을 하나 이상 적어 주세요');
  const starts = String(f.starts ?? '').trim() ? kstParse(f.starts) : null;
  if (starts === 0) return bad('시작하는 때를 다시 골라 주세요');
  const expires = kstParse(f.expires);
  if (!expires) return bad('끝나는 때를 골라 주세요');
  if (expires <= now || expires <= (starts ?? now)) return bad('끝나는 때는 지금 · 시작보다 뒤여야 해요');
  if (expires > now + HS_ADMIN.expiryMaxDays * DAY) return bad('끝나는 때는 1년 안으로 골라 주세요');
  const rawMax = String(f.maxUses ?? '').trim();
  if (rawMax && (!/^\d{1,9}$/.test(rawMax) || Number(rawMax) < 1)) return bad('전체 사용 횟수는 1 이상의 숫자로 적거나 비워 주세요');
  return { ok: true, args: { code, title, reward, expires, maxUses: rawMax ? Number(rawMax) : null, starts } };
}

// ---------- 화면 ----------

const STYLE_ID = 'hs-admin-style';
const CSS = `
.hs-admin > p { margin: 0 0 10px; color: var(--ink-soft); font-size: 14px; }
.hs-admin .row { flex-wrap: wrap; }
.hs-admin .row span { flex: 1 1 180px; word-break: keep-all; overflow-wrap: anywhere; }
.hs-admin .row .soon { color: var(--accent); }
.hs-admin .row small.bad { color: var(--pink); }
.hs-admin .row code { font: inherit; letter-spacing: .5px; user-select: all; }
.hs-admin .warn { margin: 0 0 10px; padding: 8px 12px; border: var(--line-thin) solid var(--pink); border-radius: var(--radius-item);
  background: var(--white); color: var(--ink); font-size: 14px; word-break: keep-all; }
.hs-admin .warn b { color: var(--pink); font-weight: normal; }
.hs-admin form.admin-signup { padding: 4px 0 2px; }
.hs-admin form.admin-signup input { width: 100%; min-width: 0; box-sizing: border-box; font-family: inherit; }
.hs-admin form.admin-signup label { flex: 1 1 130px; min-width: 0; }
.hs-admin form.admin-signup label.when { flex: 1 1 200px; }
.hs-admin form.admin-signup label.full { flex: 1 1 100%; }
.hs-admin .hs-code { display: flex; gap: 8px; align-items: stretch; }
.hs-admin .hs-code input { flex: 1 1 auto; text-transform: uppercase; }
.hs-admin .hs-code .btn { flex: 0 0 auto; min-height: 40px; white-space: nowrap; }
.hs-admin fieldset { flex: 1 1 100%; min-width: 0; margin: 0; padding: 8px 10px 10px; border: var(--line-thin) solid var(--line-soft); border-radius: var(--radius-item);
  display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px 10px; }
.hs-admin fieldset legend { padding: 0 6px; font-size: 13px; color: var(--ink-soft); }
.hs-admin .hint { margin: 6px 0 10px; }
.hs-admin .sub { margin: 12px 0 4px; padding-top: 10px; border-top: var(--line-thin) solid var(--line-soft); color: var(--ink); font-size: 15px; }
.hs-admin .more { margin: 6px 0 0; color: var(--ink-soft); font-size: 13px; }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}
/** @returns {any} */
const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.filter((k) => k != null));
  return el;
};
/** 끝난 쿠폰은 이만큼만 보여 준다 (나머지는 개수만) */
const DONE_SHOWN = 5;
/** '한 번 더' 를 기다리는 시간: 경고 글을 읽을 만큼 */
const ARM_MS = 8000;

/** 관리자 화면을 지운다 (로그아웃 · 다른 사람) */
export function clearHsummonAdmin(slot) {
  slot?.replaceChildren();
}

/**
 * 관리자 설정 안에 '엘리멘탈 소환사 이벤트 · 기간 한정 픽업 · 쿠폰' 을 그린다.
 * slot: 넣을 자리, supabase: 로비의 클라이언트, isCurrent: 아직 같은 사람이 로비에 있나 (기다리는 사이 로그아웃하면 그리지 않는다)
 */
export async function mountHsummonAdmin({ slot, supabase, isCurrent = () => true, now = () => Date.now() }) {
  if (!slot) return;
  ensureStyle();
  /** @param {string} name @param {Record<string, unknown>} [args] */
  const rpc = async (name, args) => {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  };

  let cfg = cleanEvents(null);
  /** @type {any[]} */
  let coupons = [];
  // 이 화면에서 끈 이벤트의 시작 시각: 같은 시각으로 다시 켜면 진행이 이어지므로 입력칸에 그대로 채워 둔다
  /** @type {Record<string, number[]>} */
  const last = {};

  const evBox = h('div');
  const evHint = h('p', { className: 'hint' });
  const pkBox = h('div');
  const pkHint = h('p', { className: 'hint' });
  // 서버가 저장을 거절했을 때 고르던 픽업 값을 다시 채워 준다 (화면은 서버 값으로 다시 그려지므로)
  /** @type {{ c: string, from: number, to: number } | null} */
  let draft = null;
  const cpBox = h('div');
  const cpHint = h('p', { className: 'hint' });
  const say = (el, text, bad = false) => { el.textContent = text; el.classList.toggle('bad', bad); };

  // '한 번 더' 확인: 한 번에 한 단추만 기다린다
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
  const lock = (on) => slot.querySelectorAll('button').forEach((b) => { b.disabled = on; });

  const whenInput = (value, label) => {
    const input = h('input', { type: 'datetime-local', value, step: 60 });
    input.setAttribute('aria-label', label);
    input.addEventListener('input', disarm);
    return input;
  };

  function eventRow(key, name, obj, note) {
    const t = now();
    const s = eventState(key, cfg, t);
    const state = h('b', { className: s.st === 'on' ? 'on' : s.st === 'soon' ? 'soon' : 'off', textContent: STATE_TEXT[s.st] });
    const span = h('span', {}, `${name} · `, state);
    span.append(h('small', { textContent: s.st === 'off' ? note : `${kstText(s.from, t)} ~ ${kstText(s.to, t)}${key === 'pulls' && s.st !== 'off' ? ` (받기는 ${HS_ADMIN.graceDays}일 더)` : ''}` }));
    const row = h('div', { className: 'row' }, span);
    row.dataset.ev = key;
    if (s.st !== 'off') {
      const off = h('button', { type: 'button', className: 'btn small', textContent: '끄기' });
      off.addEventListener('click', async () => {
        const q = s.st === 'on' || s.st === 'claim'
          ? `${obj} 지금 끌까요? 플레이어 화면에서 사라져요 (같은 시작 시각으로 다시 켜면 이어져요).`
          : `${obj} 끌까요?`;
        if (!confirmed(off, evHint, q)) return;
        await change(async () => {
          const before = key === 'open' ? [cfg.open] : cfg.pulls.slice();
          cfg = cleanEvents(await rpc('admin_hsummon_set_event', { p_key: key, p_from: null, p_to: null }));
          last[key] = before;
          return `${obj} 껐어요`;
        });
      });
      row.append(off);
      return [row];
    }
    // 꺼져 있을 때만 시작 칸을 보인다 (켜져 있는 이벤트의 시작은 서버도 바꾸지 못하게 한다)
    const from0 = last[key]?.[0] || nextFiveKst(t);
    const from = whenInput(kstInput(from0), `${name} 시작`);
    const form = h('form', { className: 'admin-signup', noValidate: true }, h('label', { className: 'when' }, '시작 (한국 시간)', from));
    form.dataset.ev = key;
    /** @type {HTMLInputElement | null} */
    let to = null;
    if (key === 'pulls') {
      to = whenInput(kstInput(last[key]?.[1] || from0 + 14 * DAY), `${name} 끝`);
      form.append(h('label', { className: 'when' }, `끝 (최대 ${HS_ADMIN.pullsMaxDays}일)`, to));
    }
    const go = h('button', { className: 'btn small', textContent: '시작' });
    form.append(go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      const t2 = now();
      const a = kstParse(from.value), b = to ? kstParse(to.value) : 0;
      if (!a) { disarm(); return say(evHint, '시작하는 때를 골라 주세요', true); }
      if (to) {
        if (!b || b <= a) { disarm(); return say(evHint, '끝은 시작보다 뒤로 골라 주세요', true); }
        if (b - a > HS_ADMIN.pullsMaxDays * DAY) { disarm(); return say(evHint, `누적 뽑기는 최대 ${HS_ADMIN.pullsMaxDays}일까지 열 수 있어요`, true); }
        if (b <= t2) { disarm(); return say(evHint, '끝이 이미 지났어요. 날짜를 다시 골라 주세요', true); }
      } else if (openEndOf(a) <= t2) { disarm(); return say(evHint, '그 날짜에 시작하면 이미 끝난 이벤트예요. 날짜를 다시 골라 주세요', true); }
      const span2 = `${kstText(a, t2)} ~ ${kstText(to ? b : openEndOf(a), t2)}`;
      const q = `${name}: ${span2}${a <= t2 ? ' (이미 지난 시각이라 바로 시작)' : ''}. 전에 열었던 때와 시작 시각이 다르면 모두 처음부터 다시 받아요. 시작할까요?`;
      if (!confirmed(go, evHint, q)) return;
      await change(async () => {
        cfg = cleanEvents(await rpc('admin_hsummon_set_event', { p_key: key, p_from: new Date(a).toISOString(), p_to: to ? new Date(b).toISOString() : null }));
        return `${obj} ${a <= t2 ? '시작했어요' : '예약했어요'} (${span2})`;
      });
    });
    return [row, form];
  }
  /** 이벤트 · 픽업 바꾸기 공통: 잠그고 → 서버 → 다시 그리기. 실패하면 서버 값을 다시 읽어 화면을 맞춘다. hintEl = 결과를 적을 곳 */
  async function change(run, hintEl = evHint) {
    disarm();
    lock(true);
    let text = '', bad = false;
    try {
      text = await run();
    } catch (err) {
      text = errorText(err);
      bad = true;
      try { cfg = cleanEvents(await rpc('admin_hsummon_events')); } catch { /* 못 읽으면 지금 값 그대로 */ }
    }
    if (!isCurrent()) return;
    repaint();
    say(hintEl, text, bad);
  }
  /** 서버 일이 끝난 뒤: 목록들을 다시 그리고 잠갔던 단추를 푼다 */
  function repaint() {
    paintEvents();
    paintPickup();
    paintCoupons();
    lock(false);
  }
  function paintEvents() {
    evBox.replaceChildren(
      ...eventRow('open', '오픈 기념 출석', '오픈 기념 출석을', `시작하면 ${HS_ADMIN.openDays}일 동안 하루 한 번 출석 보상`),
      ...eventRow('pulls', '누적 뽑기', '누적 뽑기를', '기간 동안 뽑은 횟수에 따라 보상'),
    );
  }

  /**
   * 기간 한정 픽업: 지금 모습 한 줄 (+ 끄기) 과 저장 칸. 오픈 출석 · 누적 뽑기와 달리 사람마다의 진행이 없어서
   * 예약되었거나 진행 중인 픽업을 그대로 바꿔 저장할 수 있다 (저장 칸이 늘 보인다).
   */
  function paintPickup() {
    const t = now();
    const s = pickupState(cfg, t);
    const rot = pickupName(rotationOf(t));
    const state = h('b', { className: s.st === 'on' ? 'on' : s.st === 'soon' ? 'soon' : 'off', textContent: STATE_TEXT[s.st] });
    const span = h('span', {}, '기간 한정 픽업 · ', state);
    if (s.c) span.append(h('small', { textContent: `${pickupName(s.c)} · ${kstText(s.from, t)} ~ ${kstText(s.to, t)}` }));
    if (s.st === 'bad') span.append(h('small', { className: 'bad', textContent: '서버에 읽지 못하는 값이 적혀 있어요 (게임에서는 꺼진 것으로 돌아요). 끄거나 새로 저장해 주세요' }));
    span.append(h('small', { textContent: s.st === 'on' ? `끝나면 주간 픽업으로 돌아가요 (이번 주: ${rot})` : `지금 게임에 보이는 것은 주간 픽업: ${rot}` }));
    const row = h('div', { className: 'row' }, span);
    row.dataset.ev = 'pick';
    if (s.st !== 'off') {
      const off = h('button', { type: 'button', className: 'btn small', textContent: '끄기' });
      off.addEventListener('click', async () => {
        const q = s.st === 'on' ? `${pickupName(s.c)} 픽업을 지금 끌까요? 바로 주간 픽업(${rot})으로 돌아가요.`
          : s.st === 'soon' ? `예약한 ${pickupName(s.c)} 픽업을 지울까요?` : '기간 한정 픽업 설정을 지울까요?';
        if (!confirmed(off, pkHint, q)) return;
        await change(async () => {
          cfg = cleanEvents(await rpc('admin_hsummon_set_pickup', { p_char: null, p_from: null, p_to: null }));
          return '기간 한정 픽업을 껐어요';
        }, pkHint);
      });
      row.append(off);
    }
    // 저장 칸: 고르던 값 → 예약 · 진행 중인 픽업 → 기본값 (보스는 고르지 않은 채, 다음 새벽 5시부터 pickDays 일)
    const from0 = nextFiveKst(t);
    const v = draft ?? (s.st === 'soon' || s.st === 'on' ? { c: s.c, from: s.from, to: s.to } : { c: '', from: from0, to: from0 + HS_ADMIN.pickDays * DAY });
    const pick = h('select', {}, h('option', { value: '', textContent: '고르기' }), ...HS_PICKUP.map(([id, name]) => h('option', { value: id, textContent: name })));
    pick.value = v.c;
    const from = whenInput(kstInput(v.from), '픽업 시작');
    const to = whenInput(kstInput(v.to), '픽업 끝');
    const save = h('button', { className: 'btn small', textContent: '저장' });
    const form = h('form', { className: 'admin-signup', noValidate: true },
      h('label', { className: 'full' }, `픽업 보스 (전설 보스 ${HS_PICKUP.length}종)`, pick),
      h('label', { className: 'when' }, '시작 (한국 시간)', from),
      h('label', { className: 'when' }, `끝 (최대 ${HS_ADMIN.pickMaxDays}일)`, to),
      save,
    );
    form.dataset.form = 'pickup';
    form.addEventListener('input', disarm);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      const t2 = now();
      const c = checkPickup({ c: pick.value, from: from.value, to: to.value }, t2);
      if (!c.ok) { disarm(); return say(pkHint, c.error, true); }
      const a = c.args, name = pickupName(a.c);
      const span2 = `${kstText(a.from, t2)} ~ ${kstText(a.to, t2)}`;
      const cur = pickupState(cfg, t2);
      const q = `${name} 픽업: ${span2}${a.from <= t2 ? ' (이미 지난 시각이라 바로 시작)' : ''}. 이 기간에는 주간 픽업 대신 이 보스가 전설의 ${shareText(HS_ADMIN.pickShare)}를 차지해요.`
        + `${cur.st === 'on' || cur.st === 'soon' ? ` 지금 저장된 ${pickupName(cur.c)} 픽업은 이것으로 바뀌어요.` : ''} 저장할까요?`;
      if (!confirmed(save, pkHint, q)) return;
      draft = { c: a.c, from: a.from, to: a.to };
      await change(async () => {
        cfg = cleanEvents(await rpc('admin_hsummon_set_pickup', { p_char: a.c, p_from: new Date(a.from).toISOString(), p_to: new Date(a.to).toISOString() }));
        draft = null;
        return `${name} 픽업을 ${a.from <= t2 ? '시작했어요' : '예약했어요'} (${span2})`;
      }, pkHint);
    });
    pkBox.replaceChildren(row, form);
  }

  function paintCoupons() {
    const t = now();
    const live = coupons.filter((c) => couponState(c, t) !== 'done');
    const done = coupons.filter((c) => couponState(c, t) === 'done');
    const row = (c) => {
      const st = couponState(c, t);
      const state = h('b', { className: st === 'on' ? 'on' : st === 'soon' ? 'soon' : 'off', textContent: COUPON_TEXT[st] });
      const span = h('span', {}, h('code', { textContent: c.code }), ' · ', state,
        h('small', { textContent: `${c.title} — ${rewardText(c.reward)}` }),
        h('small', { textContent: `사용 ${num(c.used).toLocaleString('ko-KR')}${c.maxUses != null ? ` / ${Number(c.maxUses).toLocaleString('ko-KR')}` : '번 (제한 없음)'} · ${kstText(Date.parse(c.startsAt), t)} ~ ${kstText(Date.parse(c.expiresAt), t)}` }));
      const r = h('div', { className: 'row' }, span);
      r.dataset.coupon = c.code;
      if (st !== 'done') {
        const stop = h('button', { type: 'button', className: 'btn small', textContent: '중지' });
        stop.addEventListener('click', async () => {
          if (!confirmed(stop, cpHint, `쿠폰 ${c.code}: 지금 멈출까요? 이미 받은 사람은 그대로이고, 다시 켤 수는 없어요.`)) return;
          disarm();
          lock(true);
          let text = `쿠폰 ${c.code}: 멈췄어요`, bad = false;
          try {
            coupons = listOf(await rpc('admin_hsummon_coupon_off', { p_code: c.code }));
          } catch (err) {
            text = errorText(err);
            bad = true;
            try { coupons = listOf(await rpc('admin_hsummon_coupons')); } catch { /* 지금 목록 그대로 */ }
          }
          if (!isCurrent()) return;
          repaint();
          say(cpHint, text, bad);
        });
        r.append(stop);
      }
      return r;
    };
    const kids = [...live, ...done.slice(0, DONE_SHOWN)].map(row);
    if (!kids.length) kids.push(h('p', { className: 'more', textContent: '만든 쿠폰이 없어요' }));
    if (done.length > DONE_SHOWN) kids.push(h('p', { className: 'more', textContent: `끝난 쿠폰 ${done.length - DONE_SHOWN}개 더 있어요` }));
    cpBox.replaceChildren(...kids);
  }
  const listOf = (data) => (Array.isArray(data) ? data.filter((c) => c && typeof c.code === 'string') : []);

  // 쿠폰 만들기
  const code = h('input', { maxLength: HS_ADMIN.codeMax, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: '무작위 만들기를 눌러요' });
  code.setAttribute('aria-label', '쿠폰 글자');
  const rnd = h('button', { type: 'button', className: 'btn small', textContent: '무작위 만들기' });
  rnd.addEventListener('click', () => { disarm(); code.value = randomCode(); say(cpHint, ''); });
  const title = h('input', { maxLength: HS_ADMIN.titleMax, autocomplete: 'off', placeholder: '예: 오픈 축하 쿠폰' });
  /** @type {Record<string, HTMLInputElement>} */
  const rewardIn = {};
  const rewards = h('fieldset', {}, h('legend', { textContent: '보상 (줄 것만 적어요)' }));
  for (const k of Object.keys(HS_ADMIN.cap)) {
    rewardIn[k] = h('input', { type: 'number', inputMode: 'numeric', min: '1', max: String(HS_ADMIN.cap[k]), placeholder: `최대 ${HS_ADMIN.cap[k].toLocaleString('ko-KR')}` });
    rewardIn[k].dataset.reward = k;
    rewards.append(h('label', {}, REWARD_NAMES[k], rewardIn[k]));
  }
  // 기본: 30일 뒤 자정에 끝난다
  const expires = whenInput(kstInput(Math.floor((now() + KST) / DAY) * DAY - KST + 31 * DAY), '쿠폰 끝나는 때');
  const maxUses = h('input', { type: 'number', inputMode: 'numeric', min: '1', placeholder: '제한 없음' });
  const starts = whenInput('', '쿠폰 시작하는 때');
  const make = h('button', { className: 'btn small', textContent: '쿠폰 만들기' });
  const form = h('form', { className: 'admin-signup', noValidate: true },
    h('label', { className: 'full' }, '쿠폰 글자 (플레이어가 입력해요)', h('div', { className: 'hs-code' }, code, rnd)),
    h('label', { className: 'full' }, '우편 제목', title),
    rewards,
    h('label', { className: 'when' }, '끝나는 때 (한국 시간)', expires),
    h('label', { className: 'when' }, '시작 (비우면 지금부터)', starts),
    h('label', {}, '전체 사용 횟수', maxUses),
    make,
  );
  form.dataset.form = 'coupon';
  form.addEventListener('input', disarm);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (make.disabled) return;
    const t = now();
    const c = checkCoupon({
      code: code.value, title: title.value, expires: expires.value, maxUses: maxUses.value, starts: starts.value,
      reward: Object.fromEntries(Object.keys(rewardIn).map((k) => [k, rewardIn[k].value])),
    }, t);
    if (!c.ok) { disarm(); return say(cpHint, c.error, true); }
    const a = c.args;
    if (coupons.some((x) => x.code === a.code)) { disarm(); return say(cpHint, errorText('coupon exists'), true); }
    const q = `쿠폰 ${a.code} — ${rewardText(a.reward)} · ${a.starts ? `${kstText(a.starts, t)}부터 ` : ''}${kstText(a.expires, t)}까지 · ${a.maxUses ? `선착순 ${a.maxUses.toLocaleString('ko-KR')}번` : '횟수 제한 없음'}. 만든 뒤에는 고칠 수 없고 멈추기만 돼요. 만들까요?`;
    if (!confirmed(make, cpHint, q)) return;
    disarm();
    lock(true);
    let text = `쿠폰 ${a.code}: 만들었어요. 이 글자를 플레이어에게 알려 주세요`, bad = false;
    try {
      await rpc('admin_hsummon_coupon', {
        p_code: a.code, p_title: a.title, p_reward: a.reward, p_expires: new Date(a.expires).toISOString(),
        p_max_uses: a.maxUses, p_starts: a.starts ? new Date(a.starts).toISOString() : null,
      });
    } catch (err) {
      text = errorText(err);
      bad = true;
    }
    // 응답만 끊겼을 수도 있다: 목록을 다시 읽어 만들어졌는지 보여 준다
    try { coupons = listOf(await rpc('admin_hsummon_coupons')); } catch { /* 지금 목록 그대로 */ }
    if (!isCurrent()) return;
    if (bad && coupons.some((x) => x.code === a.code)) { text = `쿠폰 ${a.code}: 만들어져 있어요 (위 목록)`; bad = false; }
    if (!bad) {
      code.value = '';
      title.value = '';
      for (const k of Object.keys(rewardIn)) rewardIn[k].value = '';
      maxUses.value = '';
      starts.value = '';
    }
    repaint();
    say(cpHint, text, bad);
  });

  const head = h('h3', { textContent: '🎪 엘리멘탈 소환사 이벤트 · 쿠폰' });
  head.style.marginTop = '14px';
  const box = h('div', { className: 'hs-admin' },
    head,
    h('p', { textContent: '바꾼 내용은 플레이어 화면에 5분 안에 보여요. 시각은 모두 한국 시간이에요.' }),
    h('p', { className: 'warn' }, h('b', { textContent: '주의 ' }), '시작 시각이 이벤트의 이름표예요. 같은 시작 시각으로 다시 켜면 진행이 이어지고, ', h('b', { textContent: '다른 시작 시각으로 켜면 모두 처음부터 다시 받아요.' }), ' 일찍 끝내려면 끄기만 하세요.'),
    evBox, evHint,
    h('h3', { textContent: '🌟 기간 한정 픽업' }),
    h('p', { textContent: `고른 전설 보스가 그 기간 동안 캐릭터 뽑기의 픽업이 돼요: 전설이 나오면 ${shareText(HS_ADMIN.pickShare)}가 그 보스 (주간 픽업은 ${shareText(HS_ADMIN.rotShare)}). 전설 확률 · 천장 · 선택권은 그대로예요.` }),
    pkBox, pkHint,
    h('h3', { textContent: '🎟️ 쿠폰' }),
    h('p', { textContent: '한 계정이 쿠폰 하나를 한 번만 받고, 보상은 게임 우편으로 가요. 글자는 길고 무작위로 만들어 주세요.' }),
    cpBox,
    h('p', { className: 'sub', textContent: '➕ 새 쿠폰 만들기' }),
    form, cpHint,
  );
  box.dataset.nobrand = '';

  let loaded;
  try {
    loaded = await Promise.all([rpc('admin_hsummon_events'), rpc('admin_hsummon_coupons')]);
  } catch (err) {
    if (!isCurrent()) return;
    // 읽지 못했으면 다시 불러 보는 단추만 (칸을 보여 주면 지금 상태를 모른 채 바꾸게 된다)
    const again = h('button', { type: 'button', className: 'btn small', textContent: '다시 불러오기' });
    again.addEventListener('click', () => void mountHsummonAdmin({ slot, supabase, isCurrent, now }));
    const failHead = h('h3', { textContent: '🎪 엘리멘탈 소환사 이벤트 · 쿠폰' });
    failHead.style.marginTop = '14px';
    slot.replaceChildren(h('div', { className: 'hs-admin' }, failHead, h('p', { className: 'hint bad', textContent: `이벤트 설정을 읽지 못했어요. ${errorText(err)}` }), again));
    return;
  }
  if (!isCurrent()) return;
  cfg = cleanEvents(loaded[0]);
  coupons = listOf(loaded[1]);
  paintEvents();
  paintPickup();
  paintCoupons();
  slot.replaceChildren(box);
}
