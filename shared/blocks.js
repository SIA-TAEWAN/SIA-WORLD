// HAPPY WORLD 차단 목록: 내가 차단한 사람을 '내 화면에서' 가린다 (계정에 저장 — 기기를 바꿔도 그대로).
//   loadBlocks()               Promise<{ ids: Set<string>, names: Set<string> }>
//                              계정마다 한 번 읽어 둔다. 로그인이 없거나 읽지 못하면 빈 집합 — 절대 던지지 않는다 (못 읽은 것은 다음에 다시 읽는다).
//                              세션을 읽지 못해 누구인지 알 수 없을 때는 지금 목록을 그대로 둔다 (비우지 않는다)
//   isBlocked(id?, name?)      boolean (바로 답한다. 읽기 전에는 false). id 를 알면 id 로만, 모르면 닉네임으로 본다
//   onBlocksChange(fn)         목록이 바뀔 때마다 fn() — 돌려받은 함수를 부르면 그만 듣는다
//   blockUser(id) · unblockUser(id)   서버에 적고, 성공하면 목록을 고친 뒤 알린다. 실패하면 화면에 그대로 보여 줄 한국어 Error
//   blockedList()              차단한 사람들 [{ id, name, at }] (최근에 차단한 사람부터) · blocksLoaded() 다 읽었나
//   openBlockList()            차단 목록 창 (창 코드는 shared/support.js — 열 때 받는다)
// 서버: supabase/migrations/20261225090732_support_block.sql — block_user · unblock_user · my_blocks (한 사람이 100명까지).
// 서버는 목록을 보관하고 가리는 일은 화면이 한다 → 이 모듈로 거르는 곳만 가려진다 (어디가 가려지고 어디가 안 가려지는지: docs/lobby.md '문의 · 신고 · 차단').
// 서버가 직접 막는 것은 셋이다 (한쪽이라도 차단했으면):
//   도전장 — 서로 보낼 수 없고, 차단하는 순간 그 사람이 보낸 · 내가 아직 하지 않은 도전장은 무효가 된다 (duel_create)
//   빠른 대전 짝짓기 — 벽바둑 · 대전 · 탱크에서 둘을 짝지어 주지 않는다 (wall-action · _quick_seek)
//   엘리멘탈 나이츠: 원소의 심연 같이 하기 — 상대의 판에 들어갈 수 없다 (edungeon_party)
//
// 게임에서 쓰는 법 (채팅 · 대기실 · 방 목록):
//   import { loadBlocks, isBlocked, onBlocksChange } from '<shared>/blocks.js';
//   void loadBlocks();                                  // 들어올 때 한 번 (기다리지 않아도 된다)
//   if (isBlocked(senderId, senderName)) return;        // 그릴 때마다 — id 를 모르면 isBlocked(null, name)
//   const off = onBlocksChange(() => 다시 그리기());      // 읽기가 끝났거나 차단 · 풀기를 했을 때. 여기서 서버를 다시 읽지는 말 것
// 이 파일은 supabase.js 만 가져온다 (게임이 받아도 가볍게).
import { supabase } from './supabase.js';

/** 한 사람이 차단할 수 있는 수 (서버 block_user 와 같은 숫자) */
export const BLOCK_MAX = 100;
/** 차단하면 가려지는 곳 (차단 목록 창 · 프로필 창의 안내에 그대로 쓴다. 가리는 곳이 늘면 여기도 고친다) */
export const BLOCK_HIDES = '로비의 접속 중 목록 · 받은 도전장 · 친구 소식 · 탱크 채팅';
/** 차단하면 서버가 막는 것 (duel_create 의 'duel blocked' · 빠른 대전 짝짓기 wall-action · _quick_seek · edungeon_party). 안내 글에 BLOCK_HIDES 와 함께 쓴다 — '…보이지 않고, <이 글>.' 로 이어진다 */
export const BLOCK_STOPS = '서로 도전장을 보낼 수 없고, 빠른 대전 · 원소의 심연 같이 하기에서 짝이 되지 않아요';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @typedef {{ id: string, name: string, at: string }} Blocked */

/** @type {Set<string>} */
const ids = new Set();
/** @type {Set<string>} */
const names = new Set();
/** 밖에 내주는 모습: 언제나 같은 두 집합 (목록이 바뀌면 그 자리에서 고친다 → 한 번 받아 둔 것을 계속 써도 된다) */
const view = { ids, names };
/** @type {Blocked[]} */
let list = [];
/** 이 목록의 주인 (로그인한 사람의 id. 없으면 null) */
/** @type {string | null} */
let owner = null;
/** 주인의 목록을 서버에서 다 읽었나 (못 읽었으면 다음 loadBlocks 가 다시 읽는다) */
let loaded = false;
/** 읽는 중인 요청 */
/** @type {{ uid: string, p: Promise<void> } | null} */
let pending = null;
/** 차단 · 풀기를 마칠 때마다 1씩 는다. 그보다 먼저 시작한 읽기의 답은 옛 모습일 수 있어 버리고 다시 읽는다 */
let writes = 0;
/** @type {Set<() => void>} */
const listeners = new Set();

const sig = () => list.map((b) => `${b.id} ${b.name}`).sort().join('\n');
/** 목록을 바꾼다. 실제로 달라졌을 때만 알린다 @param {Blocked[]} next */
function apply(next) {
  const before = sig();
  list = next;
  ids.clear();
  names.clear();
  for (const b of next) {
    ids.add(b.id);
    if (b.name) names.add(b.name);
  }
  if (sig() === before) return;
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* 듣는 쪽의 오류가 다른 쪽을 막지 않게 */ }
  }
}
/** 서버가 준 것 → 목록 (모양이 이상한 줄은 버린다) @returns {Blocked[]} */
function clean(data) {
  if (!Array.isArray(data)) return [];
  /** @type {Blocked[]} */
  const out = [];
  const seen = new Set();
  for (const x of data) {
    if (!x || typeof x.id !== 'string' || !UUID_RE.test(x.id)) continue;
    const id = x.id.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: typeof x.name === 'string' ? x.name : '', at: typeof x.at === 'string' ? x.at : '' });
  }
  return out;
}
/**
 * 지금 로그인한 사람의 id (기기에 저장된 세션을 읽는다).
 * null = 로그인이 없다. undefined = 알 수 없다 (세션을 읽지 못했다 — 예: 만료된 토큰을 새로 받으려다 네트워크가 끊긴 순간).
 * 둘을 가른다: '알 수 없음' 을 로그아웃으로 치면 목록이 비워져, 차단한 사람이 잠깐 다시 보인다.
 * @returns {Promise<string | null | undefined>}
 */
async function sessionUid() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return undefined;
    return data?.session?.user?.id ?? null;
  } catch {
    return undefined;
  }
}
/** 주인이 바뀌었으면(다른 계정 · 로그아웃) 앞 사람의 목록을 버린다 @param {string | null} uid */
function setOwner(uid) {
  if (uid === owner) return;
  owner = uid;
  loaded = false;
  pending = null;
  apply([]);
}
/**
 * 서버의 목록으로 바꾼다. 읽는 사이 차단 · 풀기가 끝났으면 받은 답은 그 전의 모습일 수 있으므로 버리고 다시 읽는다
 * (느린 읽기의 답이 늦게 와서, 방금 차단한 사람이 목록에서 빠지거나 방금 푼 사람이 되살아나지 않게).
 * @param {string} uid
 */
async function read(uid) {
  try {
    for (let tries = 0; tries < 3; tries++) {
      const before = writes;
      const { data, error } = await supabase.rpc('my_blocks');
      if (error || owner !== uid) return; // 못 읽었거나 그 사이 다른 계정
      if (before !== writes) continue;
      apply(clean(data));
      loaded = true;
      return;
    }
  } catch { /* 다음에 다시 읽는다 */ }
}

/**
 * 차단 목록을 읽어 둔다 (계정마다 한 번. fresh: true 면 다시 읽는다 — 다른 탭 · 기기에서 바꿨을 수 있을 때).
 * 로그인이 없거나 읽지 못하면 빈 집합. 절대 던지지 않는다. 세션을 읽지 못해 누구인지 모를 때는 지금 목록을 그대로 둔다.
 * @param {{ fresh?: boolean }} [opts]
 * @returns {Promise<{ ids: Set<string>, names: Set<string> }>}
 */
export async function loadBlocks({ fresh = false } = {}) {
  try {
    const uid = await sessionUid();
    if (uid === undefined) return view; // 누구인지 알 수 없으면 지금 목록 그대로 (다음에 다시 본다)
    setOwner(uid);
    if (!uid || (loaded && !fresh)) return view;
    if (!pending || pending.uid !== uid) {
      const job = { uid, p: read(uid) };
      pending = job;
      void job.p.then(() => { if (pending === job) pending = null; });
    }
    await pending.p;
  } catch { /* 빈 집합 그대로 */ }
  return view;
}

/**
 * 차단한 사람인가 (바로 답한다. loadBlocks 가 끝나기 전에는 false).
 * id 를 알면 id 로만 본다 (차단한 사람이 닉네임을 바꾼 뒤 다른 사람이 그 닉네임을 써도 엉뚱한 사람을 가리지 않게).
 * id 를 모를 때만 닉네임으로 본다.
 * @param {string | null} [id] @param {string | null} [name]
 */
export function isBlocked(id, name) {
  if (typeof id === 'string' && UUID_RE.test(id)) return ids.has(id.toLowerCase());
  return typeof name === 'string' && name !== '' && names.has(name);
}

/** 목록이 바뀔 때마다 부른다. 돌려받은 함수를 부르면 그만 듣는다 @param {() => void} fn @returns {() => void} */
export function onBlocksChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 차단한 사람들 (최근에 차단한 사람부터. 받은 배열을 고쳐도 목록은 그대로다) @returns {Blocked[]} */
export function blockedList() {
  return list.map((b) => ({ ...b }));
}
/** 지금 로그인한 사람의 목록을 서버에서 다 읽었나 (loadBlocks 는 못 읽어도 던지지 않으므로, 못 읽은 것과 빈 목록을 가릴 때 쓴다) */
export function blocksLoaded() {
  return loaded;
}

/** 서버가 거절한 말 → 화면 글 */
export function blockErrorText(error) {
  const m = String(error?.message ?? error ?? '');
  if (m.includes('block self')) return '나 자신은 차단할 수 없어요';
  if (m.includes('no user')) return '그 사람을 찾지 못했어요';
  if (m.includes('block limit')) return `차단은 ${BLOCK_MAX}명까지 할 수 있어요. 차단 목록에서 몇 명을 풀어 주세요`;
  if (m.includes('need login')) return '로그인이 필요해요. 다시 로그인해 주세요';
  return '서버에 닿지 못했어요. 잠시 후 다시 시도해 주세요';
}
/** @param {string} name @param {Record<string, unknown>} args */
async function call(name, args) {
  let res;
  try {
    res = await supabase.rpc(name, args);
  } catch (e) {
    throw new Error(blockErrorText(e));
  }
  if (res.error) throw new Error(blockErrorText(res.error));
  return res.data;
}

/** 차단한다 (이미 차단한 사람이면 그대로). 실패하면 화면 글이 담긴 Error @param {string} id @returns {Promise<void>} */
export async function blockUser(id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) throw new Error(blockErrorText('no user'));
  const key = id.toLowerCase();
  await loadBlocks(); // 목록을 먼저 읽어 둔다 (읽지 못했어도 차단은 한다)
  const uid = owner;
  const data = await call('block_user', { p_user: key });
  if (owner !== uid) return; // 기다리는 사이 다른 계정
  writes++;
  const b = { id: key, name: typeof data?.name === 'string' ? data.name : '', at: typeof data?.at === 'string' ? data.at : new Date().toISOString() };
  apply([b, ...list.filter((x) => x.id !== key)]);
}

/** 차단을 푼다 (차단하지 않은 사람이면 그대로). 실패하면 화면 글이 담긴 Error @param {string} id @returns {Promise<void>} */
export async function unblockUser(id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) return;
  const key = id.toLowerCase();
  await loadBlocks();
  const uid = owner;
  await call('unblock_user', { p_user: key });
  if (owner !== uid) return;
  writes++;
  apply(list.filter((x) => x.id !== key));
}

/**
 * 차단 목록 창을 연다: 닉네임 · '차단 풀기' · 닉네임으로 차단하기 (창은 shared/support.js 가 그린다).
 * 창 코드를 받지 못하면 거절된다 (부른 쪽이 알림을 띄운다).
 * @returns {Promise<void>}
 */
export function openBlockList() {
  return import('./support.js').then((m) => m.openBlockListDialog());
}
