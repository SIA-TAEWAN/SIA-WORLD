/**
 * 20261217070123_character_delete.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한 (anon · 남 · 관리자 아님), 틀린 비밀번호, 관리자는 못 지움 · 관리자 대상 거절, 24시간 제한, 게임 중인 카드 방
 *   - 지운 뒤 public 의 어느 표에도 그 사람의 uuid · 옛 닉네임이 남지 않는다 (아래 KEEP 에 적은 것만 예외)
 *   - 다른 사람의 데이터는 그대로 · 같이 쓰던 방 · AI 자리 · 오픈빌리지 땅은 정리된다
 *   - create_my_character 로 새 캐릭터 (새 닉네임, 옛 닉네임은 남이 쓸 수 있음, my_profile, 지갑은 처음부터)
 *   - 사람을 가리키는 이름의 열(user_id · host · guest · owner …)이 FK 없이 새로 생기면 실패 (지우기에서 빠지지 않게)
 *
 *   node --experimental-strip-types scripts/pg-character-delete.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

type Row = Record<string, any>;
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema extensions;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb,
    encrypted_password text, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  create schema cron; create table cron.jobs (name text primary key, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
  create schema net; create table net.calls (id serial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id::bigint $$;
`);
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
async function err(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<string> {
  try {
    await as(uid, sql, params, role);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}
const q = async (sql: string, params: unknown[] = []): Promise<Row[]> => (await db.query(sql, params)).rows as Row[];
const one = async (sql: string, params: unknown[] = []): Promise<any> => (await q(sql, params))[0]?.r;
console.log(`마이그레이션 적용 끝 (${migDir})`);

/** 가입: auth.users 에 넣으면 트리거가 profiles 를 만든다 */
async function signUp(login: string, nick: string, pw = 'secret1'): Promise<string> {
  return one(
    `insert into auth.users (email, raw_user_meta_data, encrypted_password) values ($1, $2, extensions.crypt($3, extensions.gen_salt('bf', 4))) returning id r`,
    [`${login}@sia-world.local`, { nickname: nick }, pw],
  );
}
const A = await signUp('victim01', '지울사람');
const B = await signUp('bystand1', '구경꾼');
const C = await signUp('friend01', '같이놀기');
const ADM = await signUp('admin001', '관리자');
await q('update public.profiles set is_admin = true where id = $1', [ADM]);

// ---------- 사람을 가리키는 열 지도 ----------
const fkCols = await q(`
  select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) and array_length(c.conkey, 1) = 1`);
const tables = (await q(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.t as string);
const bare = (t: string) => t.replace(/^public\./, '');

// ---------- 1. 데이터 채우기: 사람 열이 있는 표마다 한 줄씩 자동으로 ----------
// 다른 열은 형식에 맞는 값(검사 제약의 첫 글자 값 · 아래 한계 숫자)으로. 다른 표를 가리키는 줄은 못 넣을 수 있다 (건너뜀)
const colsOf = async (t: string) =>
  q(
    `select a.attname as c, format_type(a.atttypid, a.atttypmod) as ty, a.attnotnull as nn, a.atthasdef as def, a.attidentity <> '' or a.attgenerated <> '' as gen
     from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`,
    [`public.${t}`],
  );
const checksOf = async (t: string) =>
  (await q(`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = $1::regclass and contype = 'c'`, [`public.${t}`])).map((r) => r.d as string);
function valueFor(col: string, ty: string, defs: string[]): string | null {
  const mine = defs.filter((d) => new RegExp(`\\b${col}\\b`).test(d));
  if (/^(text|character varying)/.test(ty)) {
    for (const d of mine) {
      const m = d.match(/'([^']*)'::text/);
      if (m) return `'${m[1]}'`;
      if (/~/.test(d)) return `'abcd'`;
    }
    return `'x'`;
  }
  if (/^(integer|bigint|smallint|numeric|real|double)/.test(ty)) {
    for (const d of mine) {
      const m = d.match(/>= *\(?'?(-?\d+)/) ?? d.match(/BETWEEN *\(?'?(-?\d+)/i) ?? d.match(/> *\(?'?(-?\d+)/);
      if (m) return String(Number(m[1]) + (/>(?!=)/.test(m[0]) ? 1 : 0));
    }
    return '1';
  }
  if (ty === 'boolean') return 'false';
  if (ty === 'uuid') return 'gen_random_uuid()';
  if (/^timestamp/.test(ty)) return 'now()';
  if (ty === 'date') return 'current_date';
  if (/^jsonb?$/.test(ty)) return `'{}'`;
  if (/\[\]$/.test(ty)) return `'{}'`;
  if (ty === 'interval') return `'0'`;
  return null;
}
/** 표 t 에 사람 열 col = who 인 줄을 넣어 본다 (같은 표의 다른 사람 열은 partner) */
async function autoInsert(t: string, col: string, who: string, partner: string): Promise<boolean> {
  const cols = await colsOf(t);
  const defs = await checksOf(t);
  const userCols = new Set(fkCols.filter((f) => bare(f.tbl) === t).map((f) => f.col));
  const names: string[] = [];
  const vals: string[] = [];
  for (const c of cols) {
    if (c.gen) continue;
    if (c.c === col) {
      names.push(c.c);
      vals.push(`'${who}'`);
    } else if (userCols.has(c.c) && c.nn) {
      names.push(c.c);
      vals.push(`'${partner}'`);
    } else if (c.nn && !c.def) {
      const v = valueFor(c.c, c.ty, defs);
      if (v == null) return false;
      names.push(c.c);
      vals.push(v);
    }
  }
  try {
    await db.exec(`insert into public.${t} (${names.map((n) => `"${n}"`).join(', ')}) values (${vals.join(', ')})`);
    return true;
  } catch {
    return false;
  }
}
const filled = new Set<string>();
const missed: string[] = [];
for (const f of fkCols) {
  const t = bare(f.tbl);
  if (t === 'profiles' || t === 'character_resets') continue;
  // A 의 줄 (짝은 C), B 의 줄 (짝은 B 자신이 아닌 ADM — 관리자는 지우지 않는다)
  const a = await autoInsert(t, f.col, A, C);
  await autoInsert(t, f.col, B, ADM);
  if (a) filled.add(`${t}.${f.col}`);
  else missed.push(`${t}.${f.col}`);
}
console.log(`자동으로 채운 열 ${filled.size}개 / 못 채운 열 ${missed.length}개: ${missed.join(', ')}`);
ok(filled.size >= 100, `사람 열의 대부분을 채움 (${filled.size}/${fkCols.length})`);

// ---------- 2. 직접 채우기: 자동으로 안 되는 것 · FK 없는 곳 ----------
await q(`select public._ensure_wallet($1)`, [A]);
await q(`select public._ensure_wallet($1)`, [B]);
await q(`update public.wallets set sia_coins = 777, chips = 123456 where user_id = $1`, [A]);
const freshCoins = await one(`select sia_coins r from public.wallets where user_id = $1`, [B]);
// 카드 방 1: A 혼자 (+ AI) — 기다리는 중 → 방째로 없어진다
const room1 = await one(`insert into public.game_rooms (game, name, base_unit, host_id) values ('matgo', '방1', 100, $1) returning id r`, [A]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar) values ($1, 0, $2, '지울사람', 'rat')`, [room1, A]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ai_stack) values ($1, 1, null, 'AI 소', 'ox', 1000)`, [room1]);
// 카드 방 2: C 가 사람, 'AI 지울사람' 자리 (ai_user = A)
const room2 = await one(`insert into public.game_rooms (game, name, base_unit, host_id) values ('poker', '방2', 100, $1) returning id r`, [C]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar) values ($1, 0, $2, '같이놀기', 'dog')`, [room2, C]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ai_user, ai_stack) values ($1, 1, null, 'AI 지울사람', 'tiger', $2, 5000)`, [room2, A]);
await q(`update public.game_rooms set ai_used = array[$2::uuid] where id = $1`, [room2, A]);
await q(`update public.room_seats set nickname = 'AI 지울사람', ai_user = $2, ai_stack = 5000 where room_id = $1 and seat_no = 1`, [room2, A]);
// 카드 방 3: A 와 B 가 판을 하는 중 → 'in game'
const room3 = await one(`insert into public.game_rooms (game, name, base_unit, host_id, status) values ('blackjack', '방3', 100, $1, 'playing') returning id r`, [B]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, left_game) values ($1, 0, $2, '지울사람', 'rat', true)`, [room3, A]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar) values ($1, 1, $2, '구경꾼', 'pig')`, [room3, B]);
// 카드 방 4: 관리자가 판을 하는 중, A 는 다음 판을 기다리는 예약만 → 막지 않고 예약만 지운다
const room4 = await one(`insert into public.game_rooms (game, name, base_unit, host_id, status) values ('matgo', '방4', 100, $1, 'playing') returning id r`, [ADM]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar) values ($1, 0, $2, '관리자', 'ox')`, [room4, ADM]);
await q(`insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ai_stack, pending_user_id, pending_nickname, pending_avatar)
         values ($1, 1, null, 'AI 말', 'horse', 1000, $2, '지울사람', 'rat')`, [room4, A]);
// 시아탱크 대기실 (FK 없음): A 가 방장인 방 · C 가 방장이고 A 가 있는 방
const pl = (id: string, name: string) => ({ id, name, tank: 'rat', team: 0, items: [] });
const tankA = await one(`insert into public.rooms (lobby, name, players, host_id) values ('main', '탱크A', $1, $2) returning id r`, [JSON.stringify([pl(A, '지울사람'), pl(C, '같이놀기')]), A]);
const tankC = await one(`insert into public.rooms (lobby, name, players, host_id) values ('main', '탱크C', $1, $2) returning id r`, [JSON.stringify([pl(C, '같이놀기'), pl(A, '지울사람')]), C]);
await q(`insert into public.tank_matches (room_id, game_no, seed, rules, map, mode, wind, players) values ($1, 1, 1, 1, 'valley', 'team', 'calm', $2)`,
  [tankC, JSON.stringify([pl(C, '같이놀기'), pl(A, '지울사람')])]);
const tmC = await one(`insert into public.tank_matches (room_id, game_no, seed, rules, map, mode, wind, players) values ($1, 2, 1, 1, 'valley', 'team', 'calm', $2) returning id r`,
  [tankC, JSON.stringify([pl(C, '같이놀기'), pl(B, '구경꾼')])]);
// 시아배구: A 와 C 의 판 (C 가 A 를 상대로 지목)
await q(`insert into public.volleyball_matches (room_key, match_no, left_user_id, right_user_id, right_claim, left_claim) values ('vb', 1, $1, $2, $1, $2)`, [A, C]);
// 오픈빌리지 같이 쓰는 땅
const world = {
  r: 10,
  items: { i1: { id: 'i1', o: A, t: 'house' }, i2: { id: 'i2', o: C, t: 'house' } },
  seen: { [A]: 1, [C]: 2 },
  joined: { [A]: 1, [C]: 2 },
  mail: { [A]: [{ t: 1, text: '내 것' }], [C]: [{ t: 1, by: A, text: '서리당했어요' }, { t: 2, text: '그대로' }] },
  net: { [A]: ['h1'], [C]: ['h2'] },
};
await q(`update public.ov_world set state = $1 where id = 1`, [JSON.stringify(world)]);
const ovVer = await one(`select version r from public.ov_world where id = 1`);
await q(`insert into public.ov_profiles (user_id, state) values ($1, $2) on conflict (user_id) do update set state = excluded.state`,
  [C, JSON.stringify({ news: [{ t: 1, text: '알바생', by: A }, { t: 2, text: '다른 소식', by: B }] })]);
// 시아레이스 라운드: A 만 달린 라운드 (지움) · C 도 달린 라운드 (남김)
await q(`insert into public.race_rounds (room_key, round, ready_at, go_at, created_by) values ('ra', 1, now(), now(), $1), ('rb', 1, now(), now(), $1)`, [A]);
await q(`insert into public.race_runs (room_key, round, user_id, time_ms) values ('ra', 1, $1, 20000), ('rb', 1, $1, 20000), ('rb', 1, $2, 21000)`, [A, C]);
// 오늘의 도전 · 리그 · 소식 반응 등은 위 자동 채우기에 들어 있다. 실제 함수로 출석도
await as(A, 'select public.claim_attendance() r').catch((e) => console.log(`  (출석 함수 건너뜀: ${(e as Error).message})`));

// B 의 줄 수 (지운 뒤와 비교)
async function rowsWith(text: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of tables) {
    const n = Number(await one(`select count(*)::int r from public.${t} x where x::text like $1`, [`%${text}%`]));
    if (n) out[t] = n;
  }
  return out;
}
const bBefore = await rowsWith(B);
const aBefore = await rowsWith(A);
console.log(`A 가 들어 있는 표 ${Object.keys(aBefore).length}개, B ${Object.keys(bBefore).length}개`);

// ---------- 3. 권한 · 거절 ----------
ok(/permission denied/.test(await err(null, `select public.delete_my_character('secret1') r`, [], 'anon')), 'anon 은 delete_my_character 못 부름');
ok(/permission denied/.test(await err(null, `select public.admin_delete_character($1) r`, [A], 'anon')), 'anon 은 admin_delete_character 못 부름');
ok(/permission denied/.test(await err(null, `select public.create_my_character('새이름') r`, [], 'anon')), 'anon 은 create_my_character 못 부름');
ok(/permission denied/.test(await err(A, `select public._delete_character($1, false) r`, [B])), '로그인 사용자도 _delete_character 는 못 부름');
ok(/permission denied/.test(await err(A, `select count(*) r from public.character_resets`)), 'character_resets 는 못 읽음');
ok(/not logged in/.test(await err(null, `select public.delete_my_character('secret1') r`)), '로그인 없이 → not logged in');
ok(/not admin/.test(await err(C, `select public.admin_delete_character($1) r`, [A])), '관리자가 아니면 남의 캐릭터를 못 지움');
ok(/delete disabled/.test(await err(A, `select public.delete_my_character('secret1') r`)), '본인 삭제는 기본으로 꺼져 있음 (delete disabled)');
ok((await one(`select count(*)::int r from public.profiles where id = $1`, [A])) === 1, '꺼져 있으면 아무것도 지우지 않음');
// 아래는 켰을 때의 동작 (app_settings character_self_delete = true)
await q(`update public.app_settings set value = 'true'::jsonb where key = 'character_self_delete'`);
ok(/wrong password/.test(await err(A, `select public.delete_my_character('nope123') r`)), '틀린 비밀번호 → wrong password');
ok(/wrong password/.test(await err(A, `select public.delete_my_character('') r`)), '빈 비밀번호 → wrong password');
ok(/admin cannot/.test(await err(ADM, `select public.delete_my_character('secret1') r`)), '관리자는 자기 캐릭터를 못 지움');
ok(/admin cannot/.test(await err(ADM, `select public.admin_delete_character($1) r`, [ADM])), '관리자 대상은 거절');
ok(/user not found/.test(await err(ADM, `select public.admin_delete_character(gen_random_uuid()) r`)), '없는 사람 → user not found');
ok(/has character/.test(await err(A, `select public.create_my_character('새이름') r`)), '캐릭터가 있으면 create_my_character 거절');
ok(/in game/.test(await err(A, `select public.delete_my_character('secret1') r`)), '다른 사람과 판이 도는 카드 방이 있으면 in game');
ok((await one(`select count(*)::int r from public.profiles where id = $1`, [A])) === 1, 'in game 이면 아무것도 지우지 않음');
await q(`update public.game_rooms set status = 'waiting' where id = $1`, [room3]);

// ---------- 4. 지우기 ----------
// 오늘의 도전 1위 보상: 받은 사람이 지워도 (게임, 날) 줄은 남아야 한다 (사라지면 다음 정산이 그날 보상을 또 준다)
await q(`insert into public.daily_top_rewards (game, day, user_id, score, coins) values ('zz-check', '2026-12-01', $1, 1, 50) on conflict (game, day) do update set user_id = excluded.user_id`, [A]);
// Supabase 로그인 표(auth.identities · auth.sessions …)도 auth.users 를 cascade 로 가리킨다 — 지우면 안 된다 (운영 DB 에 10개)
await q(`create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade)`);
await q(`insert into auth.identities (user_id) values ($1)`, [A]);
ok((await err(A, `select public.delete_my_character('secret1') r`)) === '', '본인 캐릭터 삭제');
ok((await as(A, 'select public.my_profile() r')) == null, 'my_profile() → null');
ok((await one(`select count(*)::int r from auth.users where id = $1`, [A])) === 1, '로그인(auth.users)은 남음');
ok((await one(`select count(*)::int r from public.daily_top_rewards where game = 'zz-check' and day = '2026-12-01' and user_id is null`)) === 1, '오늘의 도전 1위 보상 줄은 남고 받은 사람만 비움');
ok((await one(`select count(*)::int r from auth.identities where user_id = $1`, [A])) === 1, 'auth 스키마의 로그인 표(auth.identities)는 건드리지 않음');
ok((await as(null, `select public.login_id_taken('victim01') r`, [], 'anon')) === true, '그 아이디로 새로 가입할 수 없음 (login_id_taken)');

// 남은 곳 찾기: KEEP 에 적은 것만 허용
const KEEP: Record<string, string> = {
  character_resets: '삭제 기록 (24시간 제한에 쓴다)',
  user_blocks: '남이 A 를 차단한 줄 (로그인을 따라 남는다 — 바로 아래에서 확인)',
  coin_gifts: '관리자였을 때 남에게 보낸 해피코인 기록의 sent_by (받은 것은 지워진다 — 바로 아래에서 확인)',
};
const aAfter = await rowsWith(A);
ok((await one(`select count(*)::int r from public.coin_gifts where user_id = $1`, [A])) === 0, '받은 해피코인 선물 기록(coin_gifts.user_id)은 지워짐');
ok((await one(`select count(*)::int r from public.user_blocks where user_id = $1`, [A])) === 0, 'A 의 차단 목록(user_blocks.user_id)은 지워짐');
const leftA = Object.keys(aAfter).filter((t) => !KEEP[t]);
ok(leftA.length === 0, `public 어디에도 A 의 uuid 가 남지 않음${leftA.length ? ' — 남은 표: ' + leftA.map((t) => `${t}(${aAfter[t]})`).join(', ') : ''}`);
const nickLeft = Object.keys(await rowsWith('지울사람')).filter((t) => !KEEP[t]);
ok(nickLeft.length === 0, `옛 닉네임도 남지 않음${nickLeft.length ? ' — ' + nickLeft.join(', ') : ''}`);
ok(Object.keys(aBefore).length >= 100, `지우기 전에는 A 가 ${Object.keys(aBefore).length}개 표에 있었음`);
const bAfter = await rowsWith(B);
// race_rounds: A 가 만들고 B 도 달린 라운드는 created_by 가 B 로 바뀐다 (그 라운드의 B 기록을 지키려고 — 위에서 따로 확인)
const bDiff = [...new Set([...Object.keys(bBefore), ...Object.keys(bAfter)])].filter((t) => bBefore[t] !== bAfter[t] && t !== 'race_rounds');
ok(bDiff.length === 0, `다른 사람(B)의 줄은 그대로${bDiff.length ? ' — 바뀐 표: ' + bDiff.map((t) => `${t} ${bBefore[t]}→${bAfter[t]}`).join(', ') : ''}`);
ok((await one(`select count(*)::int r from public.character_resets where user_id = $1 and not by_admin`, [A])) === 1, 'character_resets 에 한 줄');

// 같이 쓰던 곳
ok((await one(`select count(*)::int r from public.game_rooms where id = $1`, [room1])) === 0, 'A 혼자 있던 카드 방은 없어짐');
const seat = (await q(`select nickname, ai_user, ai_stack from public.room_seats where room_id = $1 and seat_no = 1`, [room2]))[0];
const tigerAi = await one(`select 'AI ' || public._zodiac_name('tiger') r`);
ok(seat?.nickname === tigerAi &&seat.ai_user == null && Number(seat.ai_stack) === 5000, `'AI 지울사람' 자리는 띠 이름 AI 로, 돈은 그대로 (${JSON.stringify(seat)})`);
ok((await one(`select count(*)::int r from public.room_seats where room_id = $1 and user_id = $2`, [room2, C])) === 1, 'C 의 카드 방 자리는 그대로');
ok((await one(`select count(*)::int r from public.room_seats where room_id = $1 and user_id = $2`, [room3, B])) === 1, 'B 의 카드 방 자리는 그대로');
const s4 = (await q(`select pending_user_id, pending_nickname from public.room_seats where room_id = $1 and seat_no = 1`, [room4]))[0];
ok(s4 && s4.pending_user_id == null && s4.pending_nickname == null, '판이 도는 방의 예약만 있던 자리는 예약만 지움 (in game 아님)');
ok((await one(`select count(*)::int r from public.room_seats where room_id = $1 and user_id = $2`, [room4, ADM])) === 1, '그 방의 다른 사람 자리는 그대로');
const ta = (await q(`select players, host_id from public.rooms where id = $1`, [tankA]))[0];
ok(ta && ta.players.length === 1 && ta.players[0].id === C && ta.host_id === C, 'A 가 방장이던 탱크 방: A 만 빠지고 방장은 남은 사람에게');
const tm1 = (await q(`select players, claims, paid, state from public.tank_matches where room_id = $1 and game_no = 1`, [tankC]))[0];
ok(tm1 && tm1.players.length === 1 && tm1.players[0].id === C && tm1.state === 'open', 'A 가 있던 탱크 판 기록: 줄은 남고 A 만 빠짐 (같이 한 사람이 결과를 받을 수 있게)');
const tc = await one(`select players r from public.rooms where id = $1`, [tankC]);
ok(Array.isArray(tc) && tc.length === 1 && tc[0].id === C, 'C 의 탱크 방에서는 A 만 빠짐');
ok((await one(`select count(*)::int r from public.tank_matches where id = $1`, [tmC])) === 1, 'A 가 없던 탱크 판 기록은 그대로');
const vb = (await q(`select left_user_id, right_user_id, right_claim, left_claim from public.volleyball_matches where room_key = 'vb'`))[0];
ok(vb && vb.left_user_id == null && vb.right_user_id === C && vb.right_claim == null && vb.left_claim === C, '배구 판: A 칸만 비움');
const w2 = await one(`select state r from public.ov_world where id = 1`);
ok(!w2.items.i1 && !!w2.items.i2 && !(A in w2.seen) && C in w2.seen && !(A in w2.mail) && !(A in w2.net), '오픈빌리지 땅: A 의 건물 · 표시만 빠짐');
ok(w2.mail[C].length === 2 && !('by' in w2.mail[C][0]) && w2.mail[C][0].text === '서리당했어요' && w2.mail[C][1].text === '그대로', 'C 의 우편: 글은 그대로, by(A)만 빠짐 · 순서 그대로');
ok(Number(await one(`select version r from public.ov_world where id = 1`)) === Number(ovVer) + 1, '오픈빌리지 땅 version 이 올라감');
const cNews = (await one(`select state r from public.ov_profiles where user_id = $1`, [C])).news;
ok(!('by' in cNews[0]) && cNews[1].by === B, 'C 의 소식: A 의 by 만 빠짐');
ok((await one(`select created_by r from public.race_rounds where room_key = 'rb'`)) === C, '다른 사람이 달린 레이스 라운드는 남기고 만든 사람을 그 사람으로');
ok((await one(`select count(*)::int r from public.race_rounds where room_key = 'ra'`)) === 0, 'A 만 달린 레이스 라운드는 지움');
ok((await one(`select count(*)::int r from public.race_runs where room_key = 'rb' and user_id = $1`, [C])) === 1, 'C 의 레이스 기록은 그대로');

// ---------- 5. 새 캐릭터 ----------
ok(/bad nickname/.test(await err(A, `select public.create_my_character('a') r`)), '닉네임 규칙 → bad nickname');
ok(/nickname taken/.test(await err(A, `select public.create_my_character('구경꾼') r`)), '남의 닉네임 → nickname taken');
ok((await as(C, `select public.set_nickname('지울사람') r`)) === '지울사람', '옛 닉네임은 다른 사람이 쓸 수 있음');
await as(C, `select public.set_nickname('같이놀기') r`);
ok((await as(A, `select public.create_my_character(' 새사람 ') r`)) === '새사람', 'create_my_character 로 새 캐릭터');
const mp = await as(A, 'select public.my_profile() r');
ok(mp?.nickname === '새사람' && mp.login_id === 'victim01' && mp.is_admin === false, `my_profile() 이 새 캐릭터 (${JSON.stringify(mp)})`);
ok((await one(`select count(*)::int r from public.wallets where user_id = $1`, [A])) === 0, '지갑은 없음 (처음 쓸 때 새로 만든다)');
await q(`select public._ensure_wallet($1)`, [A]);
ok(Number(await one(`select sia_coins r from public.wallets where user_id = $1`, [A])) === Number(freshCoins), '새 지갑은 새로 가입한 사람과 같음');
ok(/has character/.test(await err(A, `select public.create_my_character('또다른') r`)), '두 번 만들 수 없음');

// ---------- 6. 하루 제한 · 관리자 ----------
ok(/too soon/.test(await err(A, `select public.delete_my_character('secret1') r`)), '24시간 안에 다시 지우면 too soon');
await q(`update public.character_resets set at = at - interval '25 hours' where user_id = $1`, [A]);
ok((await err(A, `select public.delete_my_character('secret1') r`)) === '', '24시간 지나면 다시 지울 수 있음');
await as(A, `select public.create_my_character('또새사람') r`);
ok((await err(ADM, `select public.admin_delete_character($1) r`, [A])) === '', '관리자는 하루 제한 없이 지움');
ok((await one(`select count(*)::int r from public.character_resets where user_id = $1 and by_admin`, [A])) === 1, '관리자 삭제는 by_admin');
await as(A, `select public.create_my_character('세번째') r`);
await q(`update public.character_resets set at = at - interval '25 hours' where user_id = $1 and not by_admin`, [A]);
ok((await err(A, `select public.delete_my_character('secret1') r`)) === '', '관리자가 지운 것은 본인의 하루 제한에 들지 않음');
ok(/no character/.test(await err(A, `select public.delete_my_character('secret1') r`)), '캐릭터가 없으면 no character');
ok(/user not found/.test(await err(ADM, `select public.admin_delete_character($1) r`, [A])), '이미 지운 사람 → user not found');

// ---------- 7. 지우기에서 빠질 수 있는 열 ----------
// 사람을 가리키는 이름인데 profiles · auth.users 로 가는 FK 가 없는 열. 새로 생기면 _delete_character 에서 정리하고 여기에 적는다
const NO_FK_OK: Record<string, string> = {
  'rooms.host_id': '시아탱크 대기실 (text) — _delete_character 4',
  'room_seats.ai_user': "'AI <닉네임>' 자리 — _delete_character 3",
  'dodge_pvp.winner': '줄이 host · guest FK 로 같이 지워진다',
  'siege_matches.recorded_by': '줄이 host · guest FK 로 같이 지워진다',
  'league_weeks.picked_by': "'auto' · 'admin' 글자 (사람 아님)",
  'pleague_weeks.picked_by': "'auto' · 'admin' 글자 (사람 아님)",
  'weekend_events.picked_by': "'auto' · 'admin' 글자 (사람 아님)",
};
// (village_buildings · village_requests · village_residents · village_praises 는 village_profiles 로 가는 FK cascade 라 여기 없다)
const anyFk = new Set(
  (await q(`select c.conrelid::regclass::text || '.' || a.attname as k from pg_constraint c
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) where c.contype = 'f'`)).map((r) => bare(r.k)),
);
const suspects = (await q(`
  select table_name || '.' || column_name as k from information_schema.columns c
  where table_schema = 'public' and (data_type in ('uuid', 'text') or udt_name in ('_uuid', '_text'))
    and exists (select 1 from information_schema.tables t where t.table_schema = 'public' and t.table_name = c.table_name and t.table_type = 'BASE TABLE')
    and column_name ~ '^(user_id|user|uid|owner|owner_id|host|host_id|guest|guest_id|winner|winner_id|loser|loser_id|player_id|author|created_by|recorded_by|picked_by|ai_user|target)$|^(from|to)_user|_user_id$|_user$|_by$'`))
  .map((r) => r.k as string)
  .filter((k) => !anyFk.has(k) && !NO_FK_OK[k] && k !== 'app_settings.updated_by');
ok(suspects.length === 0, `FK 없는 사람 열이 없음${suspects.length ? ' — ' + suspects.join(', ') + ' (_delete_character 에서 정리하고 NO_FK_OK 에 적기)' : ''}`);

// 다른 확인 스크립트가 쓰는 함수가 그대로인지 (가입 트리거)
const D = await signUp('newcomer', '새로온');
ok((await one(`select nickname r from public.profiles where id = $1`, [D])) === '새로온', '가입 트리거는 그대로');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
