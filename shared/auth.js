// HAPPY WORLD 공통 로그인.
// 사용자에게는 아이디만 보이고, Supabase Auth에는 `<아이디>@sia-world.local` 이메일로 넣는다.
import { supabase } from './supabase.js';
import { CARDS_PATH, gameForPath, loadGameOpen, lobbyPath } from './games.js';
import { applyNicknameBrand } from './brand.js';

/** HAPPY WORLD 최상위 주소 (이 파일이 shared/ 안에 있으므로 한 단계 위) */
export const ROOT = new URL('../', import.meta.url);
const EMAIL_DOMAIN = 'sia-world.local';

export const LOGIN_ID_RE = /^[a-z0-9]{4,16}$/;
export const NICKNAME_RE = /^[가-힣a-zA-Z0-9]{2,8}$/;
export const PASSWORD_MIN = 6;

/** 칸 하나에 대한 오류 (field: 'loginId' | 'password' | 'password2' | 'nickname' | 'legacy' | null) */
export class AuthError extends Error {
  constructor(message, field = null) {
    super(message);
    this.field = field;
    /** 로그인은 됐지만 캐릭터가 없다 (signIn) → 새 캐릭터 만들기로 */
    this.needCharacter = false;
  }
}

const toEmail = (loginId) => `${loginId}@${EMAIL_DOMAIN}`;

// ---------- 입력 확인 ----------

export function loginIdProblem(v) {
  if (!LOGIN_ID_RE.test(v)) return '아이디는 영문 소문자·숫자 4~16자예요';
  return null;
}
// 닉네임에 못 쓰는 말 (서버 _bad_words · _bad_name_words 와 같은 목록 — 고칠 때 마이그레이션도 같이. 엘리멘탈 나이츠 balance.words 와 같다)
const BAD_WORDS = ["시발", "씨발", "씨바", "씨팔", "시팔", "쓰발", "ㅅㅂ", "ㅆㅂ", "병신", "븅신", "ㅂㅅ", "개새끼", "개새키", "개색기", "개색끼", "개세끼", "씹새", "씹년", "좆", "존나", "지랄", "ㅈㄹ", "염병", "엿먹", "미친놈", "미친년", "미친새", "썅", "쌍놈", "쌍년", "씨방새", "느금", "니애미", "니미럴", "애미뒤", "창녀", "창년", "개년", "개놈", "닥쳐", "호로새", "후레자", "ㄲㅈ", "ㅗㅗ", "fuck", "shit", "bitch", "asshole", "bastard", "cunt", "pussy", "nigger", "nigga", "motherf"];
const NAME_ONLY_WORDS = ["섹스", "야동", "보지", "자지", "걸레", "자살", "살인", "강간", "sex", "porn"];
const NICKNAME_RULE = '닉네임은 한글·영문·숫자 2~8자예요 (숫자만 · 같은 글자 4번 잇기는 안 돼요)';
const NICKNAME_WORD = '닉네임에 쓸 수 없는 말이 들어 있어요';
/** 닉네임 규칙 (마지막 판정은 서버: profiles 트리거 _profiles_nickname_rules) */
export function nicknameProblem(v) {
  if (!NICKNAME_RE.test(v) || /^[0-9]+$/.test(v) || /(.)\1{3}/.test(v.toLowerCase())) return NICKNAME_RULE;
  const bare = v.toLowerCase().replace(/[0-9]/g, '');
  if ([...BAD_WORDS, ...NAME_ONLY_WORDS].some((w) => bare.includes(w))) return NICKNAME_WORD;
  return null;
}
export function passwordProblem(v) {
  if (v.length < PASSWORD_MIN) return `비밀번호는 ${PASSWORD_MIN}자 이상이에요`;
  return null;
}
/** 아이디와 같은 비밀번호는 받지 않는다 (아이디만 알면 들어올 수 있다) */
const SAME_AS_ID = '비밀번호는 아이디와 다르게 정해 주세요';
const sameAsId = (password, loginId) => !!loginId && password.toLowerCase() === String(loginId).toLowerCase();

const NET_ERROR = '서버와 통신하지 못했어요. 잠시 후 다시 시도해 주세요';
/** 아이디는 남에게 보이지 않는 열이라(098) 서버 함수로만 확인한다 */
export async function isLoginIdTaken(loginId) {
  const { data, error } = await supabase.rpc('login_id_taken', { p_login: loginId });
  if (error) throw new AuthError(NET_ERROR);
  return data === true;
}
export async function isNicknameTaken(nickname) {
  const { count, error } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('nickname', nickname);
  if (error) throw new AuthError(NET_ERROR);
  return (count ?? 0) > 0;
}

/**
 * 예전 시아탱크 랭킹 기록 확인.
 * password를 비우면 '이어받을 기록이 있는지'만 본다 → 'none' | 'wrong'
 * password를 넣으면 예전 비밀번호까지 확인 → 'none' | 'ok' | 'wrong' | 'limit' (너무 많이 틀림: 1시간 뒤에 다시)
 */
export async function checkLegacy(loginId, password = '') {
  const { data, error } = await supabase.rpc('check_legacy', { p_login: loginId, p_pw: password });
  if (error) return 'none'; // 확인을 못 하면 이어받기 없이 진행
  return data;
}

// ---------- 가입 / 로그인 / 로그아웃 ----------

/** 서버(Supabase Auth)가 보낸 원래 문장을 작게 덧붙인다 — 어떤 제한에 걸렸는지 알 수 있게 (주인 2026-12-10) */
const serverSaid = (m) => (m ? ` · 서버: ${String(m).slice(0, 120)}` : '');

/**
 * 회원가입. 성공하면 바로 로그인 상태가 된다.
 * legacyPassword가 있으면 예전 시아탱크 기록을 이어받는다.
 * @returns {Promise<{ user: {userId, loginId, nickname}, claimed: number }>}
 */
export async function signUp({ loginId, password, password2, nickname, legacyPassword = '' }) {
  loginId = loginId.trim();
  nickname = nickname.trim();
  const p =
    (loginIdProblem(loginId) && ['loginId', loginIdProblem(loginId)]) ||
    (passwordProblem(password) && ['password', passwordProblem(password)]) ||
    (sameAsId(password, loginId) && ['password', SAME_AS_ID]) ||
    (password !== password2 && ['password2', '비밀번호가 서로 달라요']) ||
    (nicknameProblem(nickname) && ['nickname', nicknameProblem(nickname)]);
  if (p) throw new AuthError(p[1], p[0]);

  const [idTaken, nickTaken] = await Promise.all([isLoginIdTaken(loginId), isNicknameTaken(nickname)]);
  if (idTaken) throw new AuthError('이미 있는 아이디예요', 'loginId');
  if (nickTaken) throw new AuthError('이미 있는 닉네임이에요', 'nickname');

  // profiles는 DB 트리거가 가입과 함께 만든다 (닉네임은 metadata로 전달)
  const { data, error } = await supabase.auth.signUp({
    email: toEmail(loginId),
    password,
    options: { data: { nickname } },
  });
  if (error) {
    const m = error.message ?? '';
    // 가입 제한 (signup_guard 마이그레이션의 Auth 훅이 돌려주는 이유)
    if (/signup_ip_limit/.test(m)) throw new AuthError('이 인터넷(IP)에서는 오늘 더 가입할 수 없어요. 내일 다시 해 보거나 관리자에게 알려 주세요');
    if (/signup_(hour|day)_limit/.test(m)) throw new AuthError('지금은 새로 가입하는 사람이 많아 잠시 막혀 있어요. 조금 뒤에 다시 해 주세요');
    if (/already registered|already exists/i.test(m)) throw new AuthError('이미 있는 아이디예요', 'loginId');
    if (/database error/i.test(m)) {
      // 확인과 가입 사이에 다른 사람이 같은 닉네임을 가져간 경우
      if (await isNicknameTaken(nickname).catch(() => false)) throw new AuthError('이미 있는 닉네임이에요', 'nickname');
      throw new AuthError('가입하지 못했어요. 아이디·닉네임을 다시 확인해 주세요');
    }
    if (/email/i.test(m) && /invalid|validate/i.test(m)) throw new AuthError('서버가 아이디 형식을 받지 않았어요. 관리자에게 알려 주세요');
    if (/rate limit/i.test(m)) throw new AuthError('잠시 후 다시 시도해 주세요 (요청이 너무 많아요)' + serverSaid(m));
    throw new AuthError('가입하지 못했어요. 잠시 후 다시 시도해 주세요' + serverSaid(m));
  }
  if (!data.session) {
    // 대시보드에서 'Confirm email'이 켜져 있으면 세션이 바로 오지 않는다
    throw new AuthError('가입은 됐지만 바로 로그인하지 못했어요. 관리자에게 알려 주세요 (Confirm email 설정)');
  }

  let claimed = 0;
  if (legacyPassword) {
    const { data: n } = await supabase.rpc('claim_legacy_records', { p_old_pw: legacyPassword });
    claimed = typeof n === 'number' ? n : 0;
  }
  profileCache = null;
  await claimSession(true);
  // 회원 정보를 못 읽으면(통신 실패·아직 없음) 가입은 된 것이므로 로그인을 되돌리고 로그인 화면으로 보낸다
  const { user } = await readUserAfterLogin();
  if (!user) {
    await undoLogin();
    const e = new AuthError('가입은 됐어요. 로그인해 주세요');
    e.toLogin = true;
    e.loginId = loginId;
    throw e;
  }
  return { user, claimed };
}

/** 방금 로그인한 뒤 회원 정보 읽기: 통신 실패면 잠깐 뒤 한 번 더. → { user (없으면 null), failed (마지막이 통신 실패) } */
async function readUserAfterLogin() {
  let user = null;
  let failed = false;
  for (let attempt = 0; attempt < 2 && !user && (attempt === 0 || failed); attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 800));
    failed = false;
    user = await getCurrentUser().catch(() => ((failed = true), null));
  }
  return { user, failed };
}

/** 로그인을 이 브라우저에서만 되돌린다 (로그인된 채 로그인 화면에 남지 않게) */
async function undoLogin() {
  stopWatch();
  dropToken();
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
}

/** 로그인. 실패 이유는 하나로만 알려 준다 */
export async function signIn(loginId, password) {
  loginId = loginId.trim().toLowerCase();
  if (!LOGIN_ID_RE.test(loginId) || !password) throw new AuthError('아이디 또는 비밀번호가 맞지 않아요');
  const { error } = await supabase.auth.signInWithPassword({ email: toEmail(loginId), password });
  if (error) {
    if (/rate limit/i.test(error.message ?? '')) throw new AuthError('잠시 후 다시 시도해 주세요 (요청이 너무 많아요)' + serverSaid(error.message));
    if (/fetch|network/i.test(error.message ?? '')) throw new AuthError('서버와 통신하지 못했어요. 잠시 후 다시 시도해 주세요');
    throw new AuthError('아이디 또는 비밀번호가 맞지 않아요');
  }
  profileCache = null;
  // 이 브라우저를 '지금 접속한 곳'으로 올린다 → 다른 기기에 로그인돼 있던 같은 계정은 곧 로그아웃된다
  // (getCurrentUser보다 먼저: 거기서 시작하는 확인이 예전 표식을 다시 올리지 않게)
  await claimSession(true);
  // 회원 정보를 못 읽으면 한 번 더 읽고, 그래도 안 되면 로그인을 되돌린다 (로그인된 채 로그인 화면에 남지 않게)
  const { user, failed } = await readUserAfterLogin();
  if (!user) {
    if (failed) {
      await undoLogin();
      throw new AuthError(NET_ERROR);
    }
    // 로그인은 맞는데 캐릭터가 없다 (캐릭터를 지운 사람): 로그인은 그대로 두고 화면이 새 캐릭터 만들기를 연다
    const e = new AuthError('새 캐릭터를 만들어 주세요');
    e.needCharacter = true;
    throw e;
  }
  return user;
}

export async function signOut() {
  profileCache = null;
  stopWatch();
  dropToken();
  // 이 브라우저만 로그아웃한다 (다른 기기의 로그인은 건드리지 않는다)
  await supabase.auth.signOut({ scope: 'local' });
}

// ---------- 동시 접속 막기 (한 계정은 한 기기·브라우저에서만) ----------
// 로그인하면 이 브라우저가 표식(token)을 서버에 올린다. 다른 곳에서 같은 계정으로 로그인하면 서버의 표식이 바뀌고,
// 여기서는 그것을 보고(10초마다 · 화면으로 돌아올 때) 스스로 로그아웃한다. 같은 브라우저의 탭들은 표식을 같이 쓴다.

const TOKEN_KEY = 'sia-world-session-token';
const KICK_KEY = 'sia-world-kicked';
const CHECK_MS = 10_000;

function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function dropToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 저장소를 못 써도 계속 */
  }
}
/** UUID v4 (iOS 15.4 미만엔 crypto.randomUUID 가 없다 — 서버 claim_session 은 uuid 형식을 받는다) */
function uuid4() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function newToken() {
  const t = uuid4();
  try {
    localStorage.setItem(TOKEN_KEY, t);
  } catch {
    /* 저장소를 못 쓰면 이 탭에서만 */
  }
  return t;
}

let myToken = null;
/** 이 탭이 표식을 서버에 올리는 중이면 그 Promise (그동안은 서버가 아직 옛 표식이라 밀려난 것으로 보면 안 된다) */
let claiming = null;
/** 이 브라우저를 내 계정의 '지금 접속한 곳'으로 올린다. fresh: 새로 로그인했다 (표식을 새로 만든다) */
function claimSession(fresh) {
  const token = (!fresh && readToken()) || newToken();
  myToken = token;
  const run = (async () => {
    let failed = true;
    try {
      const { error } = await supabase.rpc('claim_session', { p_token: token });
      failed = !!error;
    } catch {
      /* 통신이 안 되면 아래에서 실패로 */
    }
    // 서버에 아직 함수가 없거나 통신이 안 되면 막지 않는다 (표식도 지워 다음에 다시 올린다)
    if (failed && myToken === token) {
      myToken = null;
      if (readToken() === token) dropToken();
    }
  })();
  claiming = run;
  void run.finally(() => {
    if (claiming === run) claiming = null;
  });
  return run;
}

/** 다른 곳에서 로그인해서 밀려났다는 표시를 한 번 꺼낸다 (로그인 화면이 안내에 쓴다) */
export function takeKickedNotice() {
  try {
    const v = sessionStorage.getItem(KICK_KEY);
    sessionStorage.removeItem(KICK_KEY);
    return !!v;
  } catch {
    return false;
  }
}

let watchTimer = null;
let watching = false;
let listening = false;
function stopWatch() {
  if (watchTimer) clearInterval(watchTimer);
  watchTimer = null;
  watching = false;
}
// 로그아웃되면(다른 탭에서 한 것 포함) 지켜보기를 멈추고 표식도 잊는다.
// 로그인 화면에 남은 탭이 옛 표식으로 계속 확인하면, 다른 탭이 다시 로그인하는 사이(여기 저장소는 새 표식, 서버는 아직 옛 표식)
// 밀려난 것으로 보고 같이 쓰는 새 로그인까지 끊는다. 다시 로그인하면 getCurrentUser → ensureSession 이 다시 시작한다
supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  stopWatch();
  myToken = null;
  profileCache = null;
});
async function checkSession() {
  if (!watching) return;
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user?.id;
  if (!uid) return;
  // 이 브라우저의 표식은 서버를 읽기 전에 먼저 읽는다: 읽는 사이 다른 탭이 다시 로그인하면
  // (서버는 옛 표식, 여기는 새 표식으로 엇갈려) 나를 밀려난 것으로 보고 같이 쓰는 로그인까지 끊게 된다
  const before = readToken();
  const { data, error } = await supabase.from('user_sessions').select('token').eq('user_id', uid).maybeSingle();
  if (error || !watching) return; // 못 읽으면 다음에 다시
  const local = readToken();
  if (local !== before) return; // 그 사이 다른 탭이 표식을 바꿨다 → 이번은 건너뛴다 (다음 확인 때 다시)
  // 같은 브라우저의 다른 탭이 새로 로그인했으면 그 표식을 따라간다 (내 표식을 서버에 올리지 못한 상태면 비교하지 않는다)
  let adopted = false;
  if (local && myToken && local !== myToken) {
    myToken = local;
    adopted = true;
  }
  if (!data || !myToken) return void claimSession(false); // 아직 올린 적이 없다 (이 기능 전부터 로그인해 있던 경우 · 올리기에 실패했던 경우)
  if (data.token === myToken) return;
  // 이 탭이 표식을 올리는 중이면 끝나기를 기다렸다가 처음부터 다시 본다
  if (claiming) {
    await claiming.catch(() => {});
    return checkSession();
  }
  // 다른 탭이 방금 바꾼 표식을 지금 따라갔다 → 그 탭이 아직 서버에 올리는 중일 수 있으니 이번은 넘기고 다음 확인 때 본다
  // (다른 기기의 로그인이면 다음 확인에서도 여전히 달라 그때 로그아웃된다)
  if (adopted) return;
  // 다른 기기에서 로그인했다 → 이 브라우저만 로그아웃
  stopWatch();
  profileCache = null;
  dropToken();
  try {
    sessionStorage.setItem(KICK_KEY, '1');
  } catch {
    /* 안내만 못 띄운다 */
  }
  await supabase.auth.signOut({ scope: 'local' });
}
/** 확인이 이미 가는 중이면 그것을 같이 쓴다 (화면으로 돌아올 때 visibilitychange 와 focus 가 같이 와 두 번 묻던 것) */
let checking = null;
function checkSoon() {
  checking ??= checkSession().finally(() => { checking = null; });
  return checking;
}
/** 내 접속이 아직 유효한지 지켜본다 (로그인한 페이지마다 한 번) */
function watchSession() {
  if (watching) return;
  watching = true;
  // 가려진 화면에서는 묻지 않는다 (돌아올 때 바로 확인한다)
  watchTimer = setInterval(() => { if (!document.hidden) void checkSoon(); }, CHECK_MS);
  // 화면으로 돌아올 때의 확인은 한 번만 붙인다 (로그아웃 뒤 다시 로그인해 지켜보기를 다시 시작해도 늘어나지 않게.
  // 지켜보지 않는 동안에는 checkSession 이 바로 돌아간다)
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void checkSoon());
  window.addEventListener('focus', () => void checkSoon());
}

/** 로그인돼 있는 페이지에서: 표식이 없으면 올리고(예전부터 로그인해 있던 브라우저), 지켜보기 시작 */
async function ensureSession() {
  if (watching) return;
  const first = async () => {
    myToken = readToken();
    if (!myToken) await claimSession(false);
  };
  // 같은 브라우저의 탭들이 동시에 처음 올리면 서로 다른 표식이 생긴다 → 한 탭씩 차례로 (먼저 한 탭의 표식을 같이 쓴다)
  if (navigator.locks?.request) await navigator.locks.request('sia-world-session', first).catch(first);
  else await first();
  watchSession();
  void checkSession();
}

// ---------- 현재 사용자 ----------

let profileCache = null;

/**
 * 내 닉네임 바꾸기 (127_nickname_change.sql set_nickname). 규칙은 가입과 같다.
 * 실패하면 AuthError (field 'nickname'). 성공하면 새 닉네임을 돌려준다 — 화면의 게임 이름(brand.js)은 다시 읽어야 새 이름으로 바뀐다.
 */
export async function changeNickname(nickname) {
  nickname = String(nickname ?? '').trim();
  const prob = nicknameProblem(nickname);
  if (prob) throw new AuthError(prob, 'nickname');
  const { data, error } = await supabase.rpc('set_nickname', { p_nickname: nickname });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('nickname taken')) throw new AuthError('이미 있는 닉네임이에요', 'nickname');
    if (m.includes('bad nickname word')) throw new AuthError(NICKNAME_WORD, 'nickname');
    if (m.includes('bad nickname')) throw new AuthError(NICKNAME_RULE, 'nickname');
    throw new AuthError(NET_ERROR);
  }
  if (profileCache) profileCache = { ...profileCache, nickname: data ?? nickname };
  return data ?? nickname;
}

/**
 * 내 비밀번호 바꾸기 (174_change_password.sql change_password). 지금 비밀번호가 맞아야 한다.
 * 실패하면 AuthError (field 'oldpw' | 'newpw' | 'newpw2' | null)
 */
export async function changePassword(oldPassword, newPassword, newPassword2) {
  if (!oldPassword) throw new AuthError('지금 비밀번호를 넣어 주세요', 'oldpw');
  const prob = passwordProblem(newPassword);
  if (prob) throw new AuthError(prob, 'newpw');
  if (newPassword.length > 72) throw new AuthError('비밀번호는 72자까지예요', 'newpw');
  if (sameAsId(newPassword, profileCache?.loginId)) throw new AuthError(SAME_AS_ID, 'newpw');
  if (newPassword !== newPassword2) throw new AuthError('비밀번호가 서로 달라요', 'newpw2');
  const { error } = await supabase.rpc('change_password', { p_old: oldPassword, p_new: newPassword });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('wrong password')) throw new AuthError('지금 비밀번호가 맞지 않아요', 'oldpw');
    if (m.includes('bad password')) throw new AuthError(`비밀번호는 ${PASSWORD_MIN}자 이상이에요`, 'newpw');
    if (m.includes('password is id')) throw new AuthError(SAME_AS_ID, 'newpw');
    throw new AuthError(NET_ERROR);
  }
}

// ---------- 캐릭터 삭제 · 새 캐릭터 (20261217070123_character_delete.sql) ----------
// 캐릭터를 지우면 로그인(아이디 · 비밀번호)만 남고 닉네임 · 기록 · 돈이 모두 지워진다 → 다음엔 새 닉네임으로 처음부터.

/** 시아집사 사진 파일(Storage nyang-photos/<내 id>/…)을 지운다. 실패해도 그냥 넘어간다 (SQL 이 지우지 못하는 곳) */
async function removeMyPhotos(uid) {
  try {
    const bucket = supabase.storage.from('nyang-photos');
    for (let round = 0; round < 20; round++) {
      const { data, error } = await bucket.list(uid, { limit: 100 });
      if (error || !data?.length) return;
      const paths = data.filter((f) => f.name && f.id).map((f) => `${uid}/${f.name}`);
      if (!paths.length) return;
      const { error: rmErr } = await bucket.remove(paths);
      if (rmErr) return;
    }
  } catch {
    /* 사진 파일만 남는다 */
  }
}

/**
 * 내 캐릭터 삭제. 지금 비밀번호가 맞아야 한다. 성공하면 로그인은 그대로이고 캐릭터가 없는 상태가 된다 (→ createCharacter).
 * 실패하면 AuthError (field 'delpw' | null)
 */
export async function deleteMyCharacter(password) {
  if (!password) throw new AuthError('지금 비밀번호를 넣어 주세요', 'delpw');
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user?.id;
  if (!uid) throw new AuthError('로그인이 풀렸어요. 다시 로그인해 주세요');
  // 사진 파일은 서버가 캐릭터를 지운 뒤에 지운다 (비밀번호가 틀렸거나 거절됐을 때 사진만 사라지지 않게. Storage 권한은 로그인만 본다)
  const { error } = await supabase.rpc('delete_my_character', { p_password: password });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('wrong password')) throw new AuthError('비밀번호가 맞지 않아요', 'delpw');
    if (m.includes('delete disabled')) throw new AuthError('캐릭터 삭제는 지금 할 수 없어요');
    if (m.includes('too soon')) throw new AuthError('캐릭터 삭제는 하루에 한 번만 할 수 있어요. 내일 다시 해 주세요');
    if (m.includes('admin cannot')) throw new AuthError('관리자 캐릭터는 지울 수 없어요');
    if (m.includes('in game')) throw new AuthError('다른 사람과 하는 중인 판이 있어요. 판이 끝난 뒤 다시 해 주세요');
    if (m.includes('no character')) throw new AuthError('이미 지운 캐릭터예요');
    throw new AuthError(NET_ERROR);
  }
  await removeMyPhotos(uid);
  profileCache = null;
  stopWatch();
}

/** 관리자만: 그 사람의 캐릭터를 지운다 (관리자 캐릭터는 못 지운다) */
export async function adminDeleteCharacter(userId) {
  const { error } = await supabase.rpc('admin_delete_character', { p_user: userId });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('admin cannot')) throw new AuthError('관리자 캐릭터는 지울 수 없어요');
    if (m.includes('in game')) throw new AuthError('그 사람이 다른 사람과 판을 하는 중이에요. 판이 끝난 뒤 다시 해 주세요');
    if (m.includes('user not found')) throw new AuthError('이미 지운 캐릭터예요');
    throw new AuthError(NET_ERROR);
  }
}

/** 로그인은 돼 있는데 캐릭터(profiles)가 없는가 — 캐릭터를 지운 사람. 통신 실패면 AuthError */
export async function needsCharacter() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;
  return (await getCurrentUser()) === null;
}

/**
 * 새 캐릭터 만들기 (캐릭터를 지운 뒤). 닉네임 규칙은 가입과 같다.
 * 성공하면 { userId, loginId, nickname, isAdmin }, 실패하면 AuthError (field 'nickname' | null)
 */
export async function createCharacter(nickname) {
  nickname = String(nickname ?? '').trim();
  const prob = nicknameProblem(nickname);
  if (prob) throw new AuthError(prob, 'nickname');
  const { error } = await supabase.rpc('create_my_character', { p_nickname: nickname });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('nickname taken')) throw new AuthError('이미 있는 닉네임이에요', 'nickname');
    if (m.includes('bad nickname word')) throw new AuthError(NICKNAME_WORD, 'nickname');
    if (m.includes('bad nickname')) throw new AuthError(NICKNAME_RULE, 'nickname');
    if (!m.includes('has character')) throw new AuthError(NET_ERROR); // 이미 있으면(두 번 누름) 그대로 들어간다
  }
  profileCache = null;
  // 이 브라우저를 '지금 접속한 곳'으로 (캐릭터가 없는 동안은 서버가 표식을 받지 않았다)
  await claimSession(true);
  const user = await getCurrentUser();
  if (!user) throw new AuthError(NET_ERROR);
  return user;
}

// ---------- 관리자: 계정 비밀번호 초기화 (173_admin_reset_password.sql → 20261224234103_sec_accounts.sql) ----------

/** 관리자만: 모든 계정 [{ userId, loginId, nickname }] (아이디 순) */
export async function adminListAccounts() {
  const { data, error } = await supabase.rpc('admin_list_accounts');
  if (error) throw new AuthError(NET_ERROR);
  return (data ?? []).map((r) => ({ userId: r.id, loginId: r.login_id, nickname: r.nickname, isAdmin: !!r.is_admin }));
}
/** 관리자만: 그 계정의 비밀번호를 무작위 임시 비밀번호로 바꾼다. 그 임시 비밀번호를 돌려준다 (이때 한 번만 볼 수 있다 — 본인에게 전한다) */
export async function adminResetPassword(userId) {
  const { data, error } = await supabase.rpc('admin_reset_password', { p_user: userId });
  if (error) throw new AuthError(NET_ERROR);
  return data;
}

// ---------- 관리자: 가입 제한 (20261217061216_signup_guard.sql) ----------

/** 관리자만: { ipDay, hour, day } 지금 한도 + { lastHour, lastDay, requests } 최근 가입 수 · 24시간 가입 요청 수 */
export async function adminSignupGuard() {
  const { data, error } = await supabase.rpc('admin_signup_guard');
  if (error) throw new AuthError(NET_ERROR);
  return data;
}
/** 관리자만: 가입 한도 바꾸기 (같은 IP 24시간 · 전체 1시간 · 전체 24시간). 0 이면 그 가입을 모두 막는다. 바뀐 상태를 돌려준다 */
export async function adminSetSignupLimits(ipDay, hour, day) {
  const { data, error } = await supabase.rpc('set_signup_limits', { p_ip_day: ipDay, p_hour: hour, p_day: day });
  if (error) {
    if ((error.message ?? '').includes('bad value')) throw new AuthError('숫자를 다시 확인해 주세요 (IP당 0~1000 · 1시간 0~10000 · 24시간 0~100000)');
    throw new AuthError(NET_ERROR);
  }
  return data;
}

// ---------- 관리자: 해피코인 보내기 (20261217082758_admin_coin_gift.sql) ----------

/**
 * 관리자만: userId 한 사람에게(null = 관리자를 뺀 모두에게) 해피코인 coins 개(1~1000)씩. { count, coins, total, again }
 * batch = 이 보내기의 uuid: 실패로 보여 같은 batch 로 다시 보내면 서버가 두 번 주지 않는다 (again = true)
 */
export async function adminSendCoins(userId, coins, memo, batch) {
  const { data, error } = await supabase.rpc('admin_send_coins', { p_user: userId, p_coins: coins, p_memo: memo ?? '', p_batch: batch });
  if (error) {
    const m = error.message ?? '';
    if (m.includes('bad coins')) throw new AuthError('해피코인은 한 번에 1개부터 1,000개까지 보낼 수 있어요');
    if (m.includes('no user')) throw new AuthError('그 계정을 찾지 못했어요. 목록을 다시 불러 주세요');
    throw new AuthError(NET_ERROR);
  }
  return data;
}
/** 관리자만: 최근 보낸 기록 [{ at, coins, count, memo, to }] (to = 한 사람에게 보냈을 때의 닉네임) */
export async function adminCoinGifts(limit = 10) {
  const { data, error } = await supabase.rpc('admin_coin_gifts', { p_limit: limit });
  if (error) throw new AuthError(NET_ERROR);
  return Array.isArray(data) ? data : [];
}

// ---------- 관리자: 기록되지 않은 대전 (20261224234417_pvp_disputes.sql · admin_pvp_disputes) ----------

/** 관리자만: 두 기기의 결과가 달라 기록되지 않은 1:1 판 수 [{ nickname, game, n, at }] — 많은 순, 많아야 50줄. 읽기만 한다 */
export async function adminPvpDisputes() {
  const { data, error } = await supabase.rpc('admin_pvp_disputes', { p_limit: 50 });
  if (error) throw new AuthError(NET_ERROR);
  return Array.isArray(data) ? data : [];
}

/** 로그인 상태면 { userId, loginId, nickname, isAdmin }, 아니면 null */
export async function getCurrentUser() {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) return null;
  if (profileCache?.userId === uid) return profileCache;
  // login_id · is_admin 은 남에게 보이지 않는 열이라(098) 내 것만 서버 함수로 읽는다
  const { data: p, error } = await supabase.rpc('my_profile');
  if (error) throw new AuthError(NET_ERROR);
  if (!p) return null;
  profileCache = { userId: uid, loginId: p.login_id, nickname: p.nickname, isAdmin: !!p.is_admin };
  // 화면의 게임 이름을 '해피' 이름으로 고정 (시아집사 → 해피집사, 시아탱크 → 해피탱크, brand.js). 닉네임과 상관없이 모두 같다 (owner 2026-12-23)
  applyNicknameBrand('해피');
  // 동시 접속 확인을 시작한다 (다른 기기에서 로그인하면 여기는 로그아웃)
  void ensureSession();
  return profileCache;
}

/** 로그아웃되면(다른 탭 포함) cb를 부른다. 해제 함수를 돌려준다 */
export function onSignedOut(cb) {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      profileCache = null;
      cb();
    }
  });
  return () => data.subscription.unsubscribe();
}

// ---------- 로그인 요구 / 돌아갈 주소 ----------

/** 지금 페이지를 HAPPY WORLD 최상위 기준 상대 경로로 (쿼리 포함, # 제외) */
function currentRelative() {
  const u = new URL(location.href);
  u.hash = '';
  return u.href.startsWith(ROOT.href) ? u.href.slice(ROOT.href.length) : '';
}

/**
 * 로그인 화면 주소 (돌아올 주소 포함). 두 곳이 계정 · 데이터만 같이 쓰고 서로 다른 곳이다:
 * 해피월드 카지노(cards/ · 맞고 · 카지노 페이지, games.js 의 hidden)에서는 cards/ 의 '해피월드 카지노 로그인' 으로,
 * 그 밖(HAPPY WORLD)에서는 본 로비 index.html 의 로그인 화면으로 간다 — 로그아웃 · 다른 기기 로그인으로 밀려남 · 로그인 안 함 모두 이 주소를 쓴다
 */
export function loginUrl(redirect = currentRelative()) {
  const inCards = redirect.startsWith(CARDS_PATH);
  const casino = inCards || !!gameForPath(redirect)?.hidden;
  const u = new URL(casino ? CARDS_PATH : 'index.html', ROOT);
  if (redirect && !inCards) u.searchParams.set('redirect', redirect);
  return u.href;
}

/**
 * 로그인 상태면 { userId, loginId, nickname }을 돌려준다.
 * 아니면 로그인 화면으로 보내고, 돌아오지 않는 Promise를 돌려준다.
 * 게임 페이지에서 부르면 그 게임이 열려 있는지도 본다: 닫힌 게임은 관리자만 들어갈 수 있다.
 * (들어올 때 한 번만 확인한다 → 닫기 전에 들어와 있던 사람은 그대로 한다)
 * opts.news = false: 그 게임의 소식 그림 팝업을 띄우지 않는다 (바로 판으로 들어가는 페이지)
 */
export async function requireLogin(opts = {}) {
  // 게임 열림 확인은 회원 정보 읽기(my_profile)를 기다리지 않고 같이 보낸다 (서로 기대지 않는다 — 왕복 한 번을 아낀다).
  // 로그인돼 있지 않으면(세션 없음 — 기기 안에서 바로 안다) 보내지 않는다. 관리자면 결과를 쓰지 않을 뿐이다.
  const { data: s } = await supabase.auth.getSession();
  const closed = s.session ? isClosedHere() : null;
  closed?.catch(() => {}); // 아래에서 기다리기 전에(또는 기다리지 않고 끝날 때) 처리 안 된 오류로 남지 않게
  const user = await getCurrentUser();
  if (!user) {
    location.replace(loginUrl());
    return new Promise(() => {});
  }
  if (!user.isAdmin && (await (closed ?? isClosedHere()))) {
    showClosed();
    return new Promise(() => {});
  }
  logVisit();
  if (opts?.news !== false) showNewsHere();
  return user;
}

let newsAsked = false;
/**
 * 그 게임의 소식 그림 팝업 (shared/news-popup.js — 운영자 페이지가 올린다). 페이지마다 한 번, 기다리지 않는다.
 * 카지노 네 테이블은 'casino' 하나로 (gameForPath). 엘리멘탈 나이츠 · ?local=1 은 news-popup.js 가 건너뛴다.
 * 게임이 시작 버튼을 먼저 누르면(이미 놀기 시작) 띄우지 않는다 (firstScreen).
 * 주소가 바로 판으로 들어가는 페이지면 띄우지 않는다: ?room= (맞고 · 카지노 테이블, 대전 방 코드) · ?league=1 (리그 방 · 퍼즐리그)
 * · ?duel= (도전장). 맞고 · 카지노는 방 목록에서만 뜨고, 방 목록에서 방에 들어가는 것은 그 전에 화면을 누르므로 뜨지 않는다.
 */
const PLAY_PARAMS = ['room', 'league', 'duel'];
function showNewsHere() {
  if (newsAsked) return;
  try {
    const game = gameHere();
    if (!game) return;
    const q = new URLSearchParams(location.search);
    if (PLAY_PARAMS.some((k) => q.has(k))) return;
    newsAsked = true;
    import('./news-popup.js').then((m) => m.showGameNews(game.id, { firstScreen: true }), () => {});
  } catch {
    /* 소식을 못 띄워도 계속 */
  }
}

/** 지금 페이지가 속한 게임 (게임 페이지가 아니면 null) */
function gameHere() {
  let rel = currentRelative();
  try {
    // 주소에 %76 같은 표기가 섞여 있어도 같은 게임으로 본다
    rel = decodeURIComponent(rel);
  } catch {
    /* 풀 수 없는 주소는 그대로 */
  }
  return gameForPath(rel);
}

let visitLogged = false;
/**
 * 이 게임에 들어왔다고 서버에 적는다 → 로비가 많이 들어간 게임부터 보여 준다.
 * 페이지마다 한 번, 기다리지 않는다. 실패해도 게임은 그대로 시작한다 (횟수는 서버가 10분에 한 번만 올린다)
 */
function logVisit() {
  if (visitLogged) return;
  try {
    const game = gameHere();
    if (!game) return;
    visitLogged = true;
    void supabase.rpc('log_game_visit', { p_game: game.id }).then(
      () => {},
      () => {},
    );
  } catch {
    /* 기록을 못 해도 계속 */
  }
}

/** 지금 페이지의 게임이 닫혀 있는가 (게임 페이지가 아니거나 확인하지 못하면 false) */
async function isClosedHere() {
  const game = gameHere();
  if (!game) return false;
  // 잠깐 통신이 끊긴 것일 수 있어 한 번 더 읽는다. 그래도 못 읽으면 들여보낸다
  // (목록의 기본값은 실제로 열린 게임도 '닫힘'인 경우가 있어, 그걸 따르면 보통 사용자에게 '준비 중'이 뜬다. 닫기는 가벼운 문일 뿐이다)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return (await loadGameOpen())[game.id] === false;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
  }
  return false;
}

/** 닫힌 게임 안내 (화면 전체) → 로비로 */
function showClosed() {
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;' +
    'padding:24px;text-align:center;' +
    'background:linear-gradient(var(--sky-top, #4aa8ff),var(--sky-mid, #9fd6ff) 300px,var(--sky-bottom, #ffe9b8));color:var(--ink, #2a1a10);' +
    "font:20px var(--font, 'Jua','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif)";
  const msg = document.createElement('p');
  msg.textContent = '지금은 준비 중인 게임이에요';
  msg.style.cssText = 'margin:0;font-size:26px';
  const a = document.createElement('a');
  // 숨긴 게임(맞고 · 카지노)은 카드 페이지(cards/)로, 나머지는 본 로비로
  const home = lobbyPath(gameHere());
  a.href = new URL(home, ROOT).href;
  a.textContent = home === 'index.html' ? '🌏 HAPPY WORLD로' : '← 해피월드 카지노로';
  a.style.cssText =
    'padding:12px 22px;border:3px solid var(--outline, #2a1a10);border-radius:var(--radius-button, 16px);' +
    'background:linear-gradient(var(--primary-light, #ffe066),var(--primary-deep, #f0a500));color:var(--ink, #2a1a10);' +
    'text-decoration:none;box-shadow:0 4px 0 var(--outline, #2a1a10)';
  box.append(msg, a);
  document.body.append(box);
}

/**
 * redirect 값이 HAPPY WORLD 안의 상대 경로일 때만 절대 주소로 바꿔 준다.
 * http:, //, /, \ 로 시작하거나 HAPPY WORLD 밖을 가리키면 null (→ 로비로).
 */
export function safeRedirect(value) {
  if (!value || typeof value !== 'string') return null;
  const v = value.trim();
  if (!v || /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('/') || v.includes('\\')) return null;
  let u;
  try {
    u = new URL(v, ROOT);
  } catch {
    return null;
  }
  if (u.origin !== ROOT.origin || !u.pathname.startsWith(ROOT.pathname)) return null;
  const rest = u.pathname.slice(ROOT.pathname.length);
  if (rest === '' || rest === 'index.html') return null; // 로비 자신
  return u.href;
}
