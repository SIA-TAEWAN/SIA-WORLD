// 해피코인 지급 · 차감 경로 지킴이 (check-shared.sh — PR CI · 배포가 같이 돈다). 저장소 어디서나:
//   node scripts/check-coin-sources.mjs            검사
//   node scripts/check-coin-sources.mjs --list     지갑의 해피코인을 바꾸는 함수와 그 최신 정의 파일을 보여 준다
//
// 무엇을 지키나: 로비의 '📒 코인 내역'(SQL my_coin_history · 화면 shared/coin-history.js)은 해피코인이 들어오고 나간 까닭을
// 기록 표에서 읽어 보여 준다. 새 지급 경로가 생겼는데 내역에 넣지 않으면 '받았는데 내역에 없는 코인'이 생긴다 (해피코인 1개 = 100원 값).
// 그래서 supabase/migrations/*.sql 을 파일 이름 순으로 읽어 함수마다 최신 정의를 찾고 (create or replace · drop · rename 을 따라간다),
// 본문에서 wallets.sia_coins 를 바꾸는 함수 이름의 집합이 아래 목록(COVERED + NOT_HISTORY)과 정확히 같은지 본다.
//   · 목록에 없는 함수가 해피코인을 바꾼다 → 실패 (내역에 넣고 여기 적는다)
//   · 목록에 있는데 이제 바꾸지 않는다 · 함수가 없어졌다 → 실패 (목록을 고친다)
//   · NOT_HISTORY 의 함수가 '10,000 으로 맞추기' 말고 다른 식으로 바꾼다 → 실패
//   · 함수 밖(마이그레이션 맨 바깥 · do 블록)에서 바꾼다 → ONE_OFF 에 까닭과 함께 적혀 있어야 한다
//   · COVERED 의 종류(k) = my_coin_history 의 최신 정의가 내보내는 종류 = 화면(shared/coin-history.js KIND)이 아는 종류
//   · COVERED 의 함수는 자기 기록 표(RECORD)에 줄을 남기고(insert · update), my_coin_history 는 그 표를 모두 읽는다(from)
// 이 검사는 글자만 본다: 금액이 맞는지, 이미 목록에 있는 함수가 기록 없이 더 주는 길을 새로 갖게 됐는지는 보지 못한다.
// 그것은 scripts/pg-coin-history.ts 가 진짜 함수를 돌려 '내역의 합 = 지갑' 으로 확인한다 (지급 함수를 고치면 그 검사도 돌린다).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'supabase', 'migrations');
const HISTORY_FN = 'my_coin_history';
const SCREEN = 'shared/coin-history.js';

/**
 * 해피코인을 주거나 쓰는 함수 → 내역의 어느 종류(k)로 보이는지.
 * 새 지급 경로를 만들면: ① 새 마이그레이션에서 my_coin_history 가 그 기록 표를 읽게 하고 ② 여기에 적고
 * ③ 화면 글(shared/coin-history.js 의 KIND 와 줄 만들기)을 고친다 — docs/economy.md '코인 내역'.
 */
const COVERED = {
  _grant_sia_coin: 'play',          // 판을 끝낼 때 1개 → sia_coin_logs
  claim_attendance: 'attend',       // 출석 → attendance_logs.sia_bonus
  weekend_event: 'weekend',         // 주말 이벤트 → weekend_claims
  _daily_top_settle: 'top',         // 오늘의 도전 1위 → daily_top_rewards
  _mission_add: 'mission',          // 오늘의 미션 → game_missions
  _block_mission_add: 'mission',    // 시아블록 미션 → block_missions
  _fruit_mission_add: 'mission',    // 시아과일 미션 → fruit_missions (coins + melon_coins)
  idle_commit: 'mission',           // 엘리멘탈 나이츠 키우기 일일 미션 → idle_coin_days
  _league_settle: 'league',         // 카지노 주간리그 상금 → league_prizes
  _pleague_settle: 'pleague',       // 퍼즐 주간리그 상금 → pleague_prizes
  community_event_claim: 'event',   // 함께 이벤트 → community_event_claims
  admin_send_coins: 'gift',         // 운영자가 보낸 코인 → coin_gifts
  _invite_settle: 'invite',         // 친구 초대 → invites (inviter_coins · invitee_coins)
  _spend_sia_coin: 'spend',         // 쓰는 길은 이것 하나 → sia_coin_spends
};

/**
 * 위의 함수 → 그 코인의 기록이 남는 표 (my_coin_history 가 읽는 표).
 * 함수의 최신 정의가 이 표에 줄을 남기는지(insert · update), 내역 함수의 최신 정의가 이 표를 읽는지(from) 본다 —
 * 지급 함수가 기록을 그만 남기거나, 내역 함수를 다시 정의하다 한 갈래를 빠뜨리면 여기서 걸린다.
 */
const RECORD = {
  _grant_sia_coin: 'sia_coin_logs',
  claim_attendance: 'attendance_logs',
  weekend_event: 'weekend_claims',
  _daily_top_settle: 'daily_top_rewards',
  _mission_add: 'game_missions',
  _block_mission_add: 'block_missions',
  _fruit_mission_add: 'fruit_missions',
  idle_commit: 'idle_coin_days',
  _league_settle: 'league_prizes',
  _pleague_settle: 'pleague_prizes',
  community_event_claim: 'community_event_claims',
  admin_send_coins: 'coin_gifts',
  _invite_settle: 'invites',
  _spend_sia_coin: 'sia_coin_spends',
};

/**
 * 해피코인을 바꾸지만 내역에 넣지 않는 함수 → 까닭.
 * 지금은 모두 '관리자 계정 시험용 채우기': 관리자(profiles.is_admin)가 그 게임에 들어오면 지갑을 10,000 으로 맞춘다.
 * 받은 것이 아니라 덮어쓴 값이라 내역의 줄이 될 수 없고, 일반 계정은 이 길을 지나지 않는다 (관리자는 랭킹 · 정산에서도 빠진다).
 * 여기 적힌 함수는 'sia_coins = 10000' 과 is_admin 확인 말고 다른 식으로 해피코인을 바꾸면 실패한다.
 */
const ADMIN_FILL = '관리자 계정 시험용: 들어올 때 지갑을 10,000 으로 맞춘다';
const NOT_HISTORY = {
  card_state: ADMIN_FILL,        // 시아카드배틀
  charge_profile: ADMIN_FILL,    // 시아돌격대
  defense_profile: ADMIN_FILL,   // 시아디펜스
  finger_profile: ADMIN_FILL,    // 시아핑거
  nyang_commit: ADMIN_FILL,      // 시아집사 (판 코인은 _nyang_pay → _grant_sia_coin 이 준다)
  survival_profile: ADMIN_FILL,  // 시아서바이벌
  tower_state: ADMIN_FILL,       // 시아의탑
  twelve_commit: ADMIN_FILL,     // 시아열두길
  village_commit: ADMIN_FILL,    // 시아마을 (쓰는 것은 _spend_sia_coin)
};

/** 함수 밖에서 해피코인을 바꾼 마이그레이션 (한 번 실행되고 끝난 것) → 까닭 */
const ONE_OFF = {
  '175_coin_discount.sql': '값을 20 % 내리며 이미 쓴 코인의 20 % 를 돌려줬다. 같은 문장이 sia_coin_spends.amount 도 새 값으로 고쳐서 쓴 내역의 합과 지갑이 그대로 맞는다',
};

// ---------- SQL 훑기 ----------

/**
 * 주석을 빈칸으로 바꾼 글(code)과, 거기서 따옴표 글 · 달러 따옴표 글의 안쪽까지 빈칸으로 바꾼 글(mask)을 만든다 (길이는 원문과 같다).
 * 달러 따옴표 글($$ … $$ · $tag$ … $tag$)의 자리도 돌려준다 — 그 안의 주석은 그 안을 볼 때 다시 지운다.
 */
function lex(sql) {
  const n = sql.length;
  const code = sql.split('');
  const mask = sql.split('');
  const dollars = [];
  const blank = (arr, from, to) => { for (let k = from; k < to; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  let i = 0;
  while (i < n) {
    const c = sql[i], d = sql[i + 1];
    if (c === '-' && d === '-') {
      const e = sql.indexOf('\n', i);
      const end = e < 0 ? n : e;
      blank(code, i, end); blank(mask, i, end);
      i = end;
    } else if (c === '/' && d === '*') {
      let depth = 1, j = i + 2;
      while (j < n && depth) {
        if (sql[j] === '/' && sql[j + 1] === '*') { depth++; j += 2; }
        else if (sql[j] === '*' && sql[j + 1] === '/') { depth--; j += 2; }
        else j++;
      }
      blank(code, i, j); blank(mask, i, j);
      i = j;
    } else if (c === "'") {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === "'") { if (sql[j + 1] === "'") { j += 2; continue; } break; }
        j++;
      }
      blank(mask, i + 1, Math.min(j, n));
      i = j + 1;
    } else if (c === '"') {
      const e = sql.indexOf('"', i + 1);
      i = e < 0 ? n : e + 1;
    } else if (c === '$') {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 70));
      if (!m) { i++; continue; }
      const tag = m[0];
      const e = sql.indexOf(tag, i + tag.length);
      if (e < 0) throw new Error(`닫히지 않은 달러 따옴표 ${tag}`);
      dollars.push({ start: i, end: e + tag.length, bodyStart: i + tag.length, bodyEnd: e });
      blank(mask, i + tag.length, e);
      i = e + tag.length;
    } else i++;
  }
  return { code: code.join(''), mask: mask.join(''), dollars };
}

/** 여는 괄호 자리 → 짝이 맞는 닫는 괄호 자리 (없으면 -1) */
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

/** 괄호 밖의 쉼표로 나눈다 */
function splitTop(text) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

const MODES = new Set(['in', 'out', 'inout', 'variadic']);
const MULTI = ['double precision', 'timestamp with time zone', 'timestamp without time zone', 'time with time zone', 'time without time zone', 'character varying', 'bit varying'];
const ALIAS = {
  integer: 'int', int4: 'int', int8: 'bigint', int2: 'smallint', bool: 'boolean', float: 'float8', 'double precision': 'float8', float4: 'real',
  'timestamp with time zone': 'timestamptz', 'timestamp without time zone': 'timestamp', 'character varying': 'varchar', decimal: 'numeric',
};
function typeName(raw) {
  let t = raw.toLowerCase().replace(/\s+/g, ' ').trim().replace(/"/g, '');
  let arr = '';
  while (/\[\s*\d*\s*\]$/.test(t)) { arr += '[]'; t = t.replace(/\s*\[\s*\d*\s*\]$/, ''); }
  t = t.replace(/\s*\([^)]*\)/, '').replace(/^(public|pg_catalog)\./, '');
  return (ALIAS[t] ?? t) + arr;
}
/** 인자 목록 글 → 받는 인자의 자료형만 이은 글 (같은 이름의 다른 함수를 가른다). 이름 · 기본값 · out 인자는 뺀다 */
function signature(args) {
  const types = [];
  for (const one of splitTop(args)) {
    const a = one.replace(/\s+default\s[\s\S]*$/i, '').replace(/\s*:?=[\s\S]*$/, '').trim();
    let words = a.split(/\s+/);
    let mode = 'in';
    if (words.length > 1 && MODES.has(words[0].toLowerCase())) { mode = words[0].toLowerCase(); words = words.slice(1); }
    if (mode === 'out') continue;
    const whole = words.join(' ').toLowerCase();
    if (words.length > 1 && !MULTI.some((m) => whole === m || whole.startsWith(`${m}[`) || whole.startsWith(`${m} [`))) words = words.slice(1);
    types.push(typeName(words.join(' ')));
  }
  return types.join(',');
}

const NAME = String.raw`(?:"?([a-z_][a-z0-9_]*)"?\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?`;
const nameOf = (schema, name) => (schema && schema.toLowerCase() !== 'public' ? `${schema.toLowerCase()}.` : '') + name.toLowerCase();
const lineAt = (text, at) => text.slice(0, at).split('\n').length;

// ---------- 해피코인 쓰기 찾기 ----------

/** from 부터 같은 깊이에서 처음 만나는 낱말(words) 또는 문장 끝(; · 닫는 괄호)의 자리 */
function clauseEnd(text, from, words) {
  const re = new RegExp(String.raw`(?:${words.join('|')})(?![a-z0-9_])`, 'iy');
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') { if (depth === 0) return i; depth--; }
    else if (c === ';' && depth === 0) return i;
    else if (depth === 0 && /[a-z]/i.test(c) && !/[a-z0-9_.]/i.test(text[i - 1] ?? ' ')) {
      re.lastIndex = i;
      if (re.test(text)) return i;
    }
  }
  return text.length;
}
/** set 절 글 → 해피코인 열에 넣는 값들 (넣지 않으면 []) */
function coinValues(clause) {
  const out = [];
  for (const a of splitTop(clause)) {
    let depth = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '(') depth++;
      else if (a[i] === ')') depth--;
      else if (a[i] === '=' && depth === 0) {
        if (/\bsia_coins\b/i.test(a.slice(0, i))) out.push(a.slice(i + 1).trim());
        break;
      }
    }
  }
  return out;
}

/**
 * 글(함수 본문 · 문장) 안에서 wallets.sia_coins 를 바꾸는 곳 → { writes: [{ at, how, values }], unknown: [{ at }] }
 *   values = update 가 넣는 값의 글 (예: 'sia_coins + 1' · '10000'), unknown = 'sia_coins =' 모양인데 쓰기인지 비교인지 가릴 수 없는 곳
 */
function coinWrites(text) {
  const writes = [];
  const spans = [];
  const stmtEnd = (from) => { const e = text.indexOf(';', from); return e < 0 ? text.length : e; };
  for (const m of text.matchAll(/\bupdate\s+(?:only\s+)?(?:public\s*\.\s*)?"?wallets"?(?![a-z0-9_])/gi)) {
    const set = /\bset\b/i.exec(text.slice(m.index, stmtEnd(m.index)));
    if (!set) continue;
    const from = m.index + set.index + 3;
    const to = clauseEnd(text, from, ['where', 'from', 'returning']);
    spans.push([from, to]);
    const values = coinValues(text.slice(from, to));
    if (values.length) writes.push({ at: m.index, how: 'update', values });
  }
  for (const m of text.matchAll(/\binsert\s+into\s+(?:public\s*\.\s*)?"?wallets"?(?![a-z0-9_])\s*(?:as\s+[a-z_][a-z0-9_]*\s*)?(\(([^)]*)\))?/gi)) {
    if (!m[1]) writes.push({ at: m.index, how: 'insert (열 목록 없음)', values: [] });
    else if (/\bsia_coins\b/i.test(m[2])) writes.push({ at: m.index, how: 'insert', values: [] });
    const up = /\bdo\s+update\s+set\b/i.exec(text.slice(m.index, stmtEnd(m.index)));
    if (up) {
      const from = m.index + up.index + up[0].length;
      const to = clauseEnd(text, from, ['where', 'returning']);
      spans.push([from, to]);
      const values = coinValues(text.slice(from, to));
      if (values.length) writes.push({ at: m.index, how: 'insert … on conflict do update', values });
    }
  }
  for (const m of text.matchAll(/\bmerge\s+into\s+(?:public\s*\.\s*)?"?wallets"?(?![a-z0-9_])/gi)) writes.push({ at: m.index, how: 'merge', values: [] });
  for (const m of text.matchAll(/\bnew\s*\.\s*sia_coins\s*:?=(?!=)/gi)) {
    writes.push({ at: m.index, how: 'trigger new.sia_coins', values: [] });
    spans.push([m.index, m.index + m[0].length]);
  }
  const unknown = [];
  for (const m of text.matchAll(/\bsia_coins\b\s*=(?!=)/gi)) {
    if (spans.some(([a, b]) => m.index >= a && m.index < b)) continue;
    // 비교: where · and · or · on · if … 바로 뒤, 또는 괄호 · 비교 기호 바로 뒤
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    if (/(?:\b(?:where|and|or|on|if|elsif|when|not|having|case|then|else)\s+|[(<>!]\s*)(?:[a-z_][a-z0-9_]*\s*\.\s*)?$/i.test(before)) continue;
    unknown.push({ at: m.index });
  }
  return { writes, unknown };
}

// ---------- 마이그레이션 읽기 ----------

/** 이름 → (인자 자료형 → { file, line, body }). 파일 이름 순으로 덮어쓴다 = 최신 정의 */
const live = new Map();
/** 함수 밖에서 해피코인을 바꾼 곳 [{ file, line, how }] */
const outside = [];
const problems = [];
let parsed = 0, counted = 0;

const DEF = new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?function\s+${NAME}\s*\(`, 'i');
const DROP = /\bdrop\s+function\s+(?:if\s+exists\s+)?/i;
const ALTER = new RegExp(String.raw`\balter\s+function\s+${NAME}\s*(\(|rename\b)`, 'i');
const ITEM = new RegExp(String.raw`^${NAME}\s*(\()?`, 'i');
const RENAME = /\brename\s+to\s+"?([a-z_][a-z0-9_]*)"?\s*$/i;

/**
 * 글을 문장(;)으로 나눠 함수 정의 · 지우기 · 이름 바꾸기를 따라가고, 그 밖의 문장에서는 해피코인 쓰기를 찾는다.
 * 문장 안의 달러 따옴표 글(do 블록 등)은 다시 문장으로 훑는다 — do 블록 안에서 만드는 함수도 여기서 잡힌다.
 * line0 = 이 글의 첫 줄이 파일의 몇째 줄인지
 */
function scan(sql, file, line0) {
  const { code, mask, dollars } = lex(sql);
  const line = (at) => line0 + lineAt(sql, at) - 1;
  let from = 0;
  while (from < mask.length) {
    let to = mask.indexOf(';', from);
    if (to < 0) to = mask.length;
    const head = mask.slice(from, to);
    const def = DEF.exec(head);
    const drop = def ? null : DROP.exec(head);
    const alter = def || drop ? null : ALTER.exec(head);
    if (def) {
      parsed++;
      const open = from + def.index + def[0].length - 1;
      const close = closeOf(mask, open);
      const name = nameOf(def[1], def[2]);
      if (close < 0 || close > to) problems.push(`${file}:${line(open)}: ${name} 의 인자 목록을 읽지 못했어요`);
      else {
        const body = dollars.find((d) => d.start > close && d.start < to);
        if (!body && /\bbegin\s+atomic\b/i.test(head)) problems.push(`${file}:${line(open)}: ${name} — begin atomic 본문은 이 검사가 읽지 못해요 (달러 따옴표 본문으로 써 주세요)`);
        const text = body ? lex(sql.slice(body.bodyStart, body.bodyEnd)).code : code.slice(close + 1, to);
        if (!live.has(name)) live.set(name, new Map());
        live.get(name).set(signature(mask.slice(open + 1, close)), { file, line: line(body ? body.bodyStart : open), body: text });
      }
    } else if (drop) {
      const list = mask.slice(from + drop.index + drop[0].length, to).replace(/\b(cascade|restrict)\s*$/i, '');
      for (const item of splitTop(list)) {
        const m = ITEM.exec(item);
        if (!m) continue;
        const name = nameOf(m[1], m[2]);
        const sigs = live.get(name);
        if (!sigs) continue;
        if (!m[3]) sigs.clear();
        else {
          const sig = signature(item.slice(m[0].length, closeOf(item, m[0].length - 1)));
          if (sigs.has(sig)) sigs.delete(sig);
          else if (sigs.size === 1) sigs.clear(); // 자료형을 다른 이름으로 적은 경우: 하나뿐이면 그것
          else problems.push(`${file}:${line(from + drop.index)}: drop function ${name}(${sig}) 가 어느 정의를 지우는지 알 수 없어요 (남은 것: ${[...sigs.keys()].map((s) => `(${s})`).join(' ')})`);
        }
        if (!sigs.size) live.delete(name);
      }
    } else if (alter && RENAME.test(head)) {
      const name = nameOf(alter[1], alter[2]);
      const sigs = live.get(name);
      const open = alter[3] === '(' ? from + alter.index + alter[0].length - 1 : -1;
      const sig = open < 0 ? null : signature(mask.slice(open + 1, closeOf(mask, open)));
      const key = !sigs ? null : sig != null && sigs.has(sig) ? sig : sigs.size === 1 ? [...sigs.keys()][0] : null;
      if (sigs && key == null) problems.push(`${file}:${line(from + alter.index)}: alter function ${name} rename 이 어느 정의를 옮기는지 알 수 없어요`);
      else if (sigs) {
        const next = nameOf(alter[1], RENAME.exec(head)[1]);
        if (!live.has(next)) live.set(next, new Map());
        live.get(next).set(key, sigs.get(key));
        sigs.delete(key);
        if (!sigs.size) live.delete(name);
      }
    } else if (/\S/.test(head)) {
      // 그 밖의 문장: 자기 글(달러 따옴표 안은 비우고)에서 찾고, 달러 따옴표 안은 다시 문장으로 훑는다
      const inner = dollars.filter((d) => d.start >= from && d.end <= to);
      let own = code.slice(from, to);
      for (const d of inner) own = own.slice(0, d.bodyStart - from) + sql.slice(d.bodyStart, d.bodyEnd).replace(/[^\n]/g, ' ') + own.slice(d.bodyEnd - from);
      const r = coinWrites(own);
      for (const w of r.writes) outside.push({ file, line: line(from + w.at), how: w.how });
      for (const u of r.unknown) problems.push(`${file}:${line(from + u.at)}: 'sia_coins =' 가 쓰기인지 비교인지 가릴 수 없어요 (함수 밖)`);
      for (const d of inner) scan(sql.slice(d.bodyStart, d.bodyEnd), file, line(d.bodyStart));
    }
    from = to + 1;
  }
}

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
for (const file of files) {
  const sql = fs.readFileSync(path.join(DIR, file), 'utf8');
  // 훑기가 어긋나지 않았는지 보는 셈: 줄 맨 앞의 create function 수 (블록 주석만 지우고 센다)
  counted += (sql.replace(/\/\*[\s\S]*?\*\//g, '').match(/^[ \t]*create\s+(?:or\s+replace\s+)?function\b/gim) ?? []).length;
  try { scan(sql, file, 1); } catch (e) { problems.push(`${file}: ${e.message}`); }
}
if (parsed !== counted) problems.push(`함수 정의 수가 맞지 않아요 (훑어 읽은 것 ${parsed}개 · 줄로 센 것 ${counted}개). 따옴표가 어긋났거나 글자(execute '…') 안에서 함수를 만드는 곳이 있어요 — 그런 정의는 이 검사가 볼 수 없으니 평범한 create function 문장으로 써 주세요`);

/** 해피코인을 바꾸는 함수 이름 → [{ file, line, sig, how, values, admin }] */
const writers = new Map();
for (const [name, sigs] of live) {
  for (const [sig, def] of sigs) {
    const r = coinWrites(def.body);
    for (const u of r.unknown) problems.push(`${def.file}:${def.line + lineAt(def.body, u.at) - 1}: ${name} — 'sia_coins =' 가 쓰기인지 비교인지 가릴 수 없어요`);
    if (!r.writes.length) continue;
    if (!writers.has(name)) writers.set(name, []);
    writers.get(name).push({
      file: def.file, line: def.line, sig,
      how: [...new Set(r.writes.map((w) => w.how))].join(' · '),
      values: r.writes.flatMap((w) => (w.how === 'update' ? w.values : [w.how])),
      admin: /\bis_admin\b/i.test(def.body),
    });
  }
}

if (process.argv.includes('--list')) {
  for (const [name, defs] of [...writers].sort(([a], [b]) => a.localeCompare(b))) {
    for (const d of defs) console.log(`${name}(${d.sig})\t${d.file}:${d.line}\t${d.values.join(' | ')}\t${COVERED[name] ?? (NOT_HISTORY[name] ? '(내역 밖)' : '?? 목록에 없음')}`);
  }
  for (const o of outside) console.log(`(함수 밖)\t${o.file}:${o.line}\t${o.how}\t${ONE_OFF[o.file] ? '(한 번 실행)' : '?? 목록에 없음'}`);
}

// ---------- 목록과 견주기 ----------

const errors = [...problems];
const ME = 'scripts/check-coin-sources.mjs';
const HOW = `이 지급 경로를 내역(${HISTORY_FN})에 넣고 ${ME} 의 COVERED 에 적어 주세요 — 새 마이그레이션에서 ${HISTORY_FN} 를 다시 정의해 그 기록 표를 읽게 하고, 화면 글(${SCREEN})도 함께 고칩니다 (docs/economy.md '코인 내역'). 내역에 넣지 않는 것이 맞다면(관리자 시험용 등) NOT_HISTORY 에 까닭과 함께 적어 주세요`;
for (const name of Object.keys(COVERED)) if (name in NOT_HISTORY) errors.push(`${name}: COVERED 와 NOT_HISTORY 에 둘 다 있어요`);
for (const [name, defs] of writers) {
  const at = defs.map((d) => `${d.file}:${d.line}`).join(', ');
  if (name in NOT_HISTORY) {
    // 내역 밖이라고 적은 함수는 '관리자만 · 10,000 으로 맞추기' 뿐이어야 한다
    for (const d of defs) {
      const odd = d.values.filter((v) => v !== '10000');
      if (odd.length || !d.admin) errors.push(`${name} (${d.file}:${d.line}) 는 NOT_HISTORY 에 '${NOT_HISTORY[name]}' 로 적혀 있는데 다른 식으로도 해피코인을 바꿔요 (${odd.join(' | ') || 'is_admin 확인이 없어요'}). ${HOW}`);
    }
  } else if (!(name in COVERED)) errors.push(`${name} (${at}) 가 지갑의 해피코인(wallets.sia_coins)을 바꾸는데 목록에 없어요. ${HOW}`);
}
for (const name of [...Object.keys(COVERED), ...Object.keys(NOT_HISTORY)]) {
  if (writers.has(name)) continue;
  errors.push(live.has(name)
    ? `${name}: 목록에 있지만 최신 정의는 해피코인을 바꾸지 않아요. ${ME} 의 목록에서 지워 주세요 (지급이 다른 함수로 옮겨 갔다면 그 함수를 적습니다)`
    : `${name}: 목록에 있지만 그런 함수가 없어요 (지워졌거나 이름이 바뀌었어요). ${ME} 의 목록을 고쳐 주세요`);
}
for (const o of outside) {
  if (o.file in ONE_OFF) continue;
  errors.push(`${o.file}:${o.line}: 함수 밖에서 지갑의 해피코인을 바꿔요 (${o.how}). 사람에게 주는 코인이라면 기록이 남는 길(예: coin_gifts 에 줄을 남기는 admin_send_coins)로 주어 내역에 보이게 하고, 한 번 고치는 것이 맞다면 ${ME} 의 ONE_OFF 에 까닭과 함께 적어 주세요`);
}
for (const f of Object.keys(ONE_OFF)) if (!outside.some((o) => o.file === f)) errors.push(`${f}: ONE_OFF 에 있지만 함수 밖에서 해피코인을 바꾸는 곳이 없어요. ${ME} 의 목록에서 지워 주세요`);

// 기록 표: 지급 함수가 자기 표에 줄을 남기는지 (내역 함수가 그 표를 읽는지는 아래에서)
const tableRe = (table) => String.raw`(?:public\s*\.\s*)?"?${table}"?(?![a-z0-9_])`;
for (const name of new Set([...Object.keys(COVERED), ...Object.keys(RECORD)])) {
  if (!(name in COVERED) || !(name in RECORD)) { errors.push(`${name}: ${ME} 의 COVERED 와 RECORD 에 똑같이 있어야 해요 (종류와 기록 표를 함께 적습니다)`); continue; }
  const writes = new RegExp(String.raw`\b(?:insert\s+into|update(?:\s+only)?)\s+${tableRe(RECORD[name])}`, 'i');
  for (const [, def] of live.get(name) ?? []) {
    if (!writes.test(def.body)) errors.push(`${name} (${def.file}:${def.line}): 최신 정의가 기록 표 ${RECORD[name]} 에 줄을 남기지 않아요 (insert · update 가 없어요). 기록이 없으면 '코인 내역'에 보이지 않아요 — 기록을 남기거나, 다른 표로 옮겼다면 ${HISTORY_FN} 와 ${ME} 의 RECORD 를 함께 고쳐 주세요`);
  }
}

// 종류(k): 내역 함수가 내보내는 것 = 목록의 것 = 화면이 아는 것
const kinds = new Set(Object.values(COVERED));
const hist = live.get(HISTORY_FN);
if (!hist) errors.push(`${HISTORY_FN} 함수를 찾지 못했어요`);
else {
  if (hist.size !== 1 || !hist.has('')) errors.push(`${HISTORY_FN} 는 인자 없는 정의 하나여야 해요 (지금: ${[...hist.keys()].map((s) => `(${s})`).join(' ')}) — 남의 내역을 읽는 길이 생기지 않게`);
  const body = [...hist.values()].map((d) => d.body).join('\n');
  const emitted = new Set([...body.matchAll(/'k'\s*,\s*'([a-z_]+)'/g)].map((m) => m[1]));
  for (const k of kinds) if (!emitted.has(k)) errors.push(`${HISTORY_FN} 의 최신 정의가 종류 '${k}' 를 내보내지 않아요 (COVERED 에는 있어요)`);
  for (const k of emitted) if (!kinds.has(k)) errors.push(`${HISTORY_FN} 가 내보내는 종류 '${k}' 가 ${ME} 의 COVERED 에 없어요`);
  for (const table of new Set(Object.values(RECORD))) {
    if (!new RegExp(String.raw`\bfrom\s+${tableRe(table)}`, 'i').test(body)) errors.push(`${HISTORY_FN} 의 최신 정의가 기록 표 ${table} 을 읽지 않아요 (${Object.keys(RECORD).filter((f) => RECORD[f] === table).join(' · ')} 가 준 코인이 내역에서 빠져요)`);
  }
  if (/\b(?:insert\s+into|delete\s+from|truncate|merge\s+into)\b|\bupdate\s+(?:only\s+)?(?:public\s*\.\s*)?[a-z_][a-z0-9_]*\s+(?:(?:as\s+)?[a-z_][a-z0-9_]*\s+)?set\b/i.test(body)) {
    errors.push(`${HISTORY_FN} 는 읽기만 해야 해요 (insert · update · delete 문장이 있어요)`);
  }
}
const screenPath = path.join(ROOT, ...SCREEN.split('/'));
if (!fs.existsSync(screenPath)) errors.push(`${SCREEN} 이 없어요`);
else {
  const src = fs.readFileSync(screenPath, 'utf8');
  const at = src.indexOf('const KIND = {');
  if (at < 0) errors.push(`${SCREEN} 에서 종류 표(const KIND = { … })를 찾지 못했어요`);
  else {
    let depth = 0, end = src.length;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) { end = i; break; }
    }
    const known = new Set([...src.slice(at, end).matchAll(/^ {2}([a-z_]+)\s*:/gm)].map((m) => m[1]));
    for (const k of kinds) if (!known.has(k)) errors.push(`${SCREEN} 의 KIND 에 종류 '${k}' 가 없어요 (화면이 이 줄을 그리지 못해요)`);
    for (const k of known) if (!kinds.has(k)) errors.push(`${SCREEN} 의 KIND 에 있는 종류 '${k}' 가 ${ME} 의 COVERED 에 없어요`);
  }
}

if (errors.length) {
  console.error('해피코인 지급 경로 검사 실패:');
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`해피코인 지급 경로 확인: 지갑을 바꾸는 함수 ${writers.size}개 (내역 ${Object.keys(COVERED).length} · 내역 밖 ${Object.keys(NOT_HISTORY).length}) · 함수 밖 ${outside.length}곳 · 종류 ${kinds.size}가지`);
