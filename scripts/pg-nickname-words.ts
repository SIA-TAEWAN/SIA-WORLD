/**
 * 20261218054649_nickname_words.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 닉네임 규칙: 가입 · set_nickname 에서 숫자만 · 같은 글자 4번 잇기 · 욕설을 거절, 이미 있는 닉네임은 그대로
 *   - 욕설 가리기: _mask_words, 마을 이름이 가려져 저장됨
 *   - 서버 목록과 shared/auth.js 의 목록이 같음
 *
 *   node --experimental-strip-types scripts/pg-nickname-words.ts <pg 폴더> [마이그레이션 폴더]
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
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, created_at timestamptz default now());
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
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
console.log(`마이그레이션 적용 끝 (${migDir})`);

let seq = 0;
const signup = async (nick: string): Promise<string> => {
  const login = `nwuser${++seq}`;
  try {
    await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [`${login}@sia-world.local`, { nickname: nick }]);
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
const uidOf = async (nick: string): Promise<string> => one('select id r from public.profiles where nickname = $1', [nick]);

ok((await signup('루멘기사')) === '' && !!(await uidOf('루멘기사')), '보통 닉네임은 가입됨');
ok((await signup('가가가기사')) === '', '같은 글자 세 번까지는 됨');
for (const [nick, why] of [['12345', 'bad nickname'], ['가가가가', 'bad nickname'], ['aaAA기사', 'bad nickname'], ['시발기사', 'bad nickname word'], ['시1발기사', 'bad nickname word'], ['FuCk기사', 'bad nickname word'], ['섹스왕', 'bad nickname word']]) {
  const e = await signup(nick);
  ok(e.includes(why) && !(await uidOf(nick)), `가입 거절 (${why}): ${nick}`);
}
const A = await uidOf('루멘기사');
ok((await err(A, 'select public.set_nickname($1) r', ['병신'])).includes('bad nickname word'), '닉네임 바꾸기: 욕설 거절');
ok((await err(A, 'select public.set_nickname($1) r', ['7777'])).includes('bad nickname'), '닉네임 바꾸기: 숫자만 거절');
ok((await as(A, 'select public.set_nickname($1) r', ['새이름'])) === '새이름', '닉네임 바꾸기: 보통 이름은 됨');
// 이미 있는 닉네임은 그대로: 트리거를 끄고 넣은 옛 닉네임의 다른 열을 고쳐도 막지 않는다
await db.exec(`alter table public.profiles disable trigger profiles_nickname_rules`);
ok((await signup('1234')) === '', '(준비) 옛 닉네임');
await db.exec(`alter table public.profiles enable trigger profiles_nickname_rules`);
const OLD = await uidOf('1234');
ok((await db.query('update public.profiles set nickname = nickname where id = $1', [OLD])).affectedRows === 1, '옛 닉네임은 그대로 둘 수 있음 (바꿀 때만 본다)');

const mask = async (t: string): Promise<string> => one('select public._mask_words($1) r', [t]);
ok((await mask('야 시발 뭐해')) === '야 ** 뭐해' && (await mask('FUCK you')) === '**** you', '욕설을 별표로 (대소문자 없이)');
ok((await mask('시1발 시.발')) === '** **', '글자 사이에 숫자 · 기호가 끼어도 가림');
ok((await mask('다시 발견한 보물')) === '다시 발견한 보물' && (await mask('즐거운 한판')) === '즐거운 한판', '보통 말은 그대로');
await db.query(`insert into public.village_profiles (user_id, village_name) values ($1, '시발 마을') on conflict (user_id) do update set village_name = excluded.village_name`, [A]);
ok((await one('select village_name r from public.village_profiles where user_id = $1', [A])) === '** 마을', '마을 이름의 욕설이 가려져 저장됨');
for (const t of ['rooms', 'game_rooms', 'nyang_cats', 'village_profiles']) {
  ok((await one(`select count(*)::int r from pg_trigger where tgname = $1 and not tgisinternal`, [`${t}_mask_name`])) === 1, `${t}: 이름을 가리는 트리거`);
}

const js = readFileSync(join(here, '../shared/auth.js'), 'utf8');
const list = (name: string): string[] => JSON.parse(new RegExp(`const ${name} = (\\[[^\\]]*\\]);`).exec(js)![1]);
ok(JSON.stringify(list('BAD_WORDS')) === JSON.stringify(await one('select public._bad_words() r')), '욕설 목록이 shared/auth.js 와 같음');
ok(JSON.stringify(list('NAME_ONLY_WORDS')) === JSON.stringify(await one('select public._bad_name_words() r')), '이름 전용 목록이 shared/auth.js 와 같음');
ok((await err(A, 'select public._mask_words($1) r', ['x'])).includes('permission denied'), '속 함수는 직접 못 부름');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
