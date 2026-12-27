/**
 * 20261225090732_support_block.sql (문의 · 신고 · 차단) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한: anon 은 어느 함수도 못 부르고, 로그인 사용자도 두 표를 직접 읽거나 쓰지 못한다. 관리자 함수는 관리자만
 *   - support_send: 종류 · 글 길이(앞뒤 공백을 뺀 5 ~ 500자) · 게임 형식 · 신고의 대상 / 사유, 하루(KST) 5건 · 30초 간격 · 같은 대상 하루 1건
 *   - support_mine: 내 글만 (남의 글이 섞이지 않는다), 30건, 답이 달린 글이 위로
 *   - 관리자 목록 · 답 → 플레이어의 unseen → support_seen, 답 없이 닫기 · 열어 두기 · 다시 열기, 신고 수 집계(30일)
 *   - 차단: 자기 자신 · 없는 사람 거절, 다시 불러도 같은 결과, 100명 한도, 풀기
 *   - 캐릭터 삭제: 쓴 사람의 글 · 차단 목록은 함께 지워지고, 신고 대상이 지워지면 글은 남되 대상 칸과 닉네임이 비워진다.
 *     그 사람을 차단한 줄은 남아 새 캐릭터에도 이어진다 (20261226152050_support_retention.sql)
 *   - 보관: 마지막 일(쓴 때 · 답한 때)부터 365일이 지난 글만 매일 지운다
 *   - 화면이 따라 적은 숫자 · 목록(shared/support.js 의 SUPPORT · SUPPORT_KINDS · SUPPORT_REASONS, shared/blocks.js 의 BLOCK_MAX)이 서버와 같다
 *   - 차단 ↔ 도전장: 한쪽이라도 차단했으면 duel_create 거절, 차단하는 순간 '그 사람이 보낸 · 내가 아직 시작하지 않은' 도전장만 무효
 *     (기권패가 쌓이지 않고 알림도 없다), 내가 시작한 판 · 내가 보낸 도전장은 그대로, 풀면 다시 보낼 수 있다
 *
 *   node --experimental-strip-types scripts/pg-support.ts <pg 폴더> [마이그레이션 폴더]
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
const signUp = (login: string, nick: string): Promise<string> =>
  one(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id r`, [`${login}@sia-world.local`, { nickname: nick }]);
const ADM = await signUp('admin001', '운영자');
const A = await signUp('user0001', '글쓴이');
const B = await signUp('user0002', '상대방');
const C = await signUp('user0003', '구경꾼');
await q('update public.profiles set is_admin = true where id = $1', [ADM]);
const NOBODY = '00000000-0000-0000-0000-000000000001';

// 날짜가 바뀌는 순간(KST 0시 직후)에 돌면 '오늘 몇 건' 이 흔들린다 → 그 1분은 기다렸다가 시작한다
{
  const sec = Number(await one(`select extract(epoch from (now() at time zone 'Asia/Seoul')::time)::int r`));
  if (sec < 60) await new Promise((r) => setTimeout(r, (60 - sec) * 1000));
}

const SEND = `select public.support_send($1, $2, $3, $4::uuid, $5) r`;
const send = (uid: string | null, kind: unknown, body: unknown, game: unknown = null, target: unknown = null, reason: unknown = null) =>
  as(uid, SEND, [kind, body, game, target, reason]);
const sendErr = (uid: string | null, kind: unknown, body: unknown, game: unknown = null, target: unknown = null, reason: unknown = null) =>
  err(uid, SEND, [kind, body, game, target, reason]);
/** 그 사람의 글을 31초 전 것으로 (30초 간격 제한을 넘기려고 — 날짜는 그대로) */
const rest = (uid: string) => q(`update public.support_tickets set created_at = now() - interval '31 seconds' where user_id = $1 and created_at > now() - interval '31 seconds'`, [uid]);
/** 그 사람의 글을 하루 전으로 (하루 제한을 넘기려고) */
const yesterday = (uid: string) => q(`update public.support_tickets set created_at = created_at - interval '1 day' where user_id = $1`, [uid]);
const count = (where = 'true', params: unknown[] = []) => one(`select count(*)::int r from public.support_tickets where ${where}`, params);
const ticket = async (id: number): Promise<Row> => (await q(`select * from public.support_tickets where id = $1`, [id]))[0];

// ---------- 1. 권한 ----------
const CALLS: [string, string, unknown[]][] = [
  ['support_send', `select public.support_send('ask', '문의 글이에요') r`, []],
  ['support_mine', `select public.support_mine() r`, []],
  ['support_seen', `select public.support_seen(now()) r`, []],
  ['block_user', `select public.block_user($1) r`, [B]],
  ['unblock_user', `select public.unblock_user($1) r`, [B]],
  ['my_blocks', `select public.my_blocks() r`, []],
  ['admin_support_list', `select public.admin_support_list() r`, []],
  ['admin_support_reply', `select public.admin_support_reply(1, '답') r`, []],
];
for (const [name, sql, params] of CALLS) ok(/permission denied/.test(await err(null, sql, params, 'anon')), `anon 은 ${name} 못 부름`);
for (const [name, sql, params] of CALLS) ok(/need login/.test(await err(null, sql, params)), `로그인 없이 ${name} → need login`);
ok(/permission denied/.test(await err(A, `select public._support_target_gone() r`)), '트리거 함수는 못 부름');
for (const t of ['support_tickets', 'user_blocks']) {
  ok(/permission denied/.test(await err(A, `select count(*) r from public.${t}`)), `${t} 는 직접 못 읽음`);
  ok(/permission denied/.test(await err(null, `select count(*) r from public.${t}`, [], 'anon')), `${t} 는 anon 도 못 읽음`);
  ok(/permission denied/.test(await err(A, `delete from public.${t} returning 1 r`)), `${t} 는 직접 못 지움`);
}
ok(/permission denied/.test(await err(A, `insert into public.support_tickets (user_id, kind, body) values ($1, 'ask', '직접 넣기') returning id r`, [A])), 'support_tickets 에 직접 못 넣음');
ok(/permission denied/.test(await err(A, `update public.support_tickets set reply = '내가 쓴 답' returning id r`)), 'support_tickets 를 직접 못 고침');
ok(/permission denied/.test(await err(A, `insert into public.user_blocks (user_id, blocked) values ($1, $2) returning 1 r`, [B, A])), 'user_blocks 에 직접 못 넣음 (남의 이름으로)');
ok(/not admin/.test(await err(A, `select public.admin_support_list() r`)), '관리자가 아니면 목록 → not admin');
ok(/not admin/.test(await err(A, `select public.admin_support_reply(1, '답') r`)), '관리자가 아니면 답 → not admin');
ok((await one(`select relrowsecurity r from pg_class where oid = 'public.support_tickets'::regclass`)) === true
  && (await one(`select relrowsecurity r from pg_class where oid = 'public.user_blocks'::regclass`)) === true, '두 표 모두 RLS 켜짐');
ok((await one(`select count(*)::int r from pg_policies where schemaname = 'public' and tablename in ('support_tickets', 'user_blocks')`)) === 0, '정책은 없음 (함수로만)');

// ---------- 2. 보내기: 종류 · 글 · 게임 ----------
for (const k of [null, '', 'x', 'ASK', 'reports']) ok(/bad kind/.test(await sendErr(A, k, '문의 글이에요')), `종류 ${JSON.stringify(k)} → bad kind`);
for (const b of [null, '', '     ', '네글자다', ' \n 네글자다 \t ', '가'.repeat(501)]) {
  ok(/bad body/.test(await sendErr(A, 'ask', b)), `글 ${b == null ? 'null' : `${[...b].length}자`} → bad body`);
}
for (const g of ['Tank', 'a', 'x'.repeat(21), 'ta nk', '1tank', '탱크', 'tank;']) ok(/bad game/.test(await sendErr(A, 'ask', '문의 글이에요', g)), `게임 ${JSON.stringify(g)} → bad game`);
ok((await count()) === 0, '거절된 것은 아무것도 남기지 않음');

const r1 = await send(A, 'ask', '  \n 안녕하세요\n둘째 줄  \t\n');
const t1 = await ticket(r1.id);
ok(typeof r1.id === 'number' && Object.keys(r1).join() === 'id', `보내기 → { id } (${JSON.stringify(r1)})`);
ok(t1.user_id === A && t1.kind === 'ask' && t1.body === '안녕하세요\n둘째 줄' && t1.status === 'open' && t1.game === null
  && t1.target === null && t1.target_name === null && t1.reason === null && t1.reply === null && t1.seen_at === null, '앞뒤 공백만 빼고 저장 (가운데 줄바꿈은 그대로), 열린 글');
ok(/support wait/.test(await sendErr(A, 'bug', '바로 또 보내기')), '30초 안에 또 보내면 support wait');
await q(`update public.support_tickets set created_at = now() - interval '29 seconds' where id = $1`, [r1.id]);
ok(/support wait/.test(await sendErr(A, 'bug', '29초 뒤에 보내기')), '29초 뒤에도 support wait');
await rest(A);
const r2 = await send(A, 'bug', '다섯글자요', ' tank ');
ok((await ticket(r2.id)).game === 'tank' && (await ticket(r2.id)).body === '다섯글자요', '31초 뒤에는 보냄 · 5자 글 · 게임 id 는 공백을 떼고 저장');
await rest(A);
const r3 = await send(A, 'idea', '가'.repeat(500), '', B, 'chat');
const t3 = await ticket(r3.id);
ok([...t3.body].length === 500 && t3.game === null, '500자 글 · 빈 게임은 null');
ok(t3.target === null && t3.target_name === null && t3.reason === null, '신고가 아니면 대상 · 사유는 버림');
await rest(A);
ok(typeof (await send(A, 'ask', '네 번째 글이에요', 'ace3d')).id === 'number', "게임 id 'ace3d' 는 받음");

// ---------- 3. 하루 5건 ----------
await rest(A);
await send(A, 'ask', '다섯 번째 글이에요');
await rest(A);
ok(/support limit/.test(await sendErr(A, 'ask', '여섯 번째 글이에요')), '하루(KST) 5건을 넘으면 support limit');
ok((await count('user_id = $1', [A])) === 5, '거절된 여섯 번째는 남지 않음');
ok(typeof (await send(B, 'ask', '다른 사람은 보낼 수 있어요')).id === 'number', '한도는 사람마다 따로');
await yesterday(A);
ok(typeof (await send(A, 'ask', '다음 날 첫 글이에요')).id === 'number', '날이 바뀌면 다시 보낼 수 있음');
await yesterday(A);
await yesterday(B);

// ---------- 4. 신고 ----------
ok(/need target/.test(await sendErr(B, 'report', '신고 글이에요', null, null, 'chat')), '신고에 대상이 없으면 need target');
ok(/report self/.test(await sendErr(B, 'report', '신고 글이에요', null, B, 'chat')), '자기 자신 신고 → report self');
ok(/no user/.test(await sendErr(B, 'report', '신고 글이에요', null, NOBODY, 'chat')), '없는 사람 신고 → no user');
for (const rs of [null, '', 'x', 'CHAT']) ok(/bad reason/.test(await sendErr(B, 'report', '신고 글이에요', null, A, rs)), `사유 ${JSON.stringify(rs)} → bad reason`);
const p1 = await send(B, 'report', '채팅에서 욕을 했어요', 'tank', A, 'chat');
const tp1 = await ticket(p1.id);
ok(tp1.kind === 'report' && tp1.target === A && tp1.target_name === '글쓴이' && tp1.reason === 'chat' && tp1.game === 'tank', '신고: 대상 · 신고 당시 닉네임 · 사유 · 게임 저장');
await rest(B);
ok(/already reported/.test(await sendErr(B, 'report', '같은 사람을 또 신고', null, A, 'cheat')), '같은 대상은 하루 1건 (already reported)');
ok(typeof (await send(B, 'report', '다른 사람은 신고할 수 있어요', null, C, 'name')).id === 'number', '다른 대상은 같은 날에도 신고할 수 있음');
await rest(B);
ok(typeof (await send(B, 'ask', '신고한 사람에 대한 문의는 돼요')).id === 'number', '신고가 아닌 글은 대상 제한과 상관없음');
await yesterday(B);
const p2 = await send(B, 'report', '다음 날 같은 사람을 다시 신고', null, A, 'cheat');
ok(typeof p2.id === 'number', '날이 바뀌면 같은 대상을 다시 신고할 수 있음');
// 하루 5건 한도에 걸려 있어도 '이미 신고함' 이 먼저 (까닭을 정확히 알려 준다)
for (const i of [1, 2, 3, 4]) { await rest(B); await send(B, 'ask', `한도를 채우는 글 ${i}`); }
await rest(B);
ok(/already reported/.test(await sendErr(B, 'report', '한도도 찼고 이미 신고도 했어요', null, A, 'etc')), '한도가 찼어도 같은 대상이면 already reported');
ok(/support limit/.test(await sendErr(B, 'report', '한도가 차서 다른 사람도 못 해요', null, C, 'etc')), '한도가 차면 다른 대상 신고도 support limit');

// ---------- 5. 내 문의 ----------
const mineA = await as(A, `select public.support_mine() r`);
ok(Array.isArray(mineA.list) && mineA.list.length === 6 && mineA.unseen === 0, `내 글 6건 · 안 본 답 0 (${mineA.list?.length})`);
ok(mineA.list.every((x: Row) => !/신고|한도|다른 사람/.test(x.body)), '남의 글이 섞이지 않음');
ok(Object.keys(mineA.list[0]).sort().join() === 'at,body,game,id,kind,reason,replied_at,reply,status,target_name,unseen', `줄 모양 (${Object.keys(mineA.list[0]).sort().join()})`);
ok(!('user_id' in mineA.list[0]) && !('target' in mineA.list[0]), '대상 id 는 주지 않음 (닉네임만)');
const mineB = await as(B, `select public.support_mine() r`);
const repB = mineB.list.find((x: Row) => x.id === p1.id);
ok(repB?.kind === 'report' && repB.target_name === '글쓴이' && repB.reason === 'chat' && repB.game === 'tank', '신고 글은 대상 닉네임 · 사유와 함께');
const mineC = await as(C, `select public.support_mine() r`);
ok(Array.isArray(mineC.list) && mineC.list.length === 0 && mineC.unseen === 0, '글이 없으면 빈 목록');
// 30건까지
const D = await signUp('user0004', '많이쓴이');
await q(`insert into public.support_tickets (user_id, kind, body, created_at) select $1, 'ask', '글 ' || i, now() - make_interval(days => i) from generate_series(1, 35) i`, [D]);
const mineD = await as(D, `select public.support_mine() r`);
ok(mineD.list.length === 30 && mineD.list[0].body === '글 1' && mineD.list[29].body === '글 30', '최근 30건만, 새 글부터');

// ---------- 6. 관리자: 목록 ----------
ok(/bad status/.test(await err(ADM, `select public.admin_support_list('closed') r`)), "상태 'closed' → bad status");
const open1 = await as(ADM, `select public.admin_support_list('open', 100) r`);
const total = await count();
ok(open1.open === total && open1.list.length === Math.min(total, 100), `열린 글 ${open1.open}건 (전체 ${total}) · 한 번에 100건까지`);
ok(open1.list.every((x: Row, i: number) => i === 0 || Date.parse(open1.list[i - 1].at) <= Date.parse(x.at)), '열린 글은 오래 기다린 것부터');
ok((await as(ADM, `select public.admin_support_list() r`)).list.length === 50, '기본은 50건');
ok((await as(ADM, `select public.admin_support_list('open', 0) r`)).list.length === 1, 'limit 0 → 1건');
ok((await as(ADM, `select public.admin_support_list('open', 100000) r`)).list.length === Math.min(total, 100), 'limit 은 100 까지');
ok((await as(ADM, `select public.admin_support_list(null, null) r`)).list.length === 50, 'null 이면 기본값 (열린 글 50건)');
const rowP1 = open1.list.find((x: Row) => x.id === p1.id);
ok(Object.keys(rowP1).sort().join() === 'at,body,game,id,kind,name,reason,replied_at,reply,reporters,reports,seen,status,target,target_name,target_was,user', `관리자 줄 모양 (${Object.keys(rowP1).sort().join()})`);
ok(rowP1.user === B && rowP1.name === '상대방' && rowP1.target === A && rowP1.target_name === '글쓴이' && rowP1.target_was === '글쓴이', '쓴 사람 · 신고 대상 닉네임');
// A 가 받은 신고: B 가 2건(어제 · 오늘). C 가 1건 더 → 3건 · 2명
await send(C, 'report', '저도 이 사람을 신고해요', null, A, 'chat');
let rep = (await as(ADM, `select public.admin_support_list('open', 100) r`)).list.find((x: Row) => x.id === p1.id);
ok(rep.reports === 3 && rep.reporters === 2, `대상이 최근 30일에 받은 신고 3건 · 2명 (${rep.reports} · ${rep.reporters})`);
await q(`update public.support_tickets set created_at = now() - interval '31 days' where id = $1`, [p1.id]);
rep = (await as(ADM, `select public.admin_support_list('open', 100) r`)).list.find((x: Row) => x.id === p2.id);
ok(rep.reports === 2 && rep.reporters === 2, '31일 지난 신고는 세지 않음');
const askRow = open1.list.find((x: Row) => x.id === r1.id);
ok(askRow.target === null && askRow.target_name === null && askRow.reports === null && askRow.reporters === null && askRow.name === '글쓴이', '신고가 아닌 글은 대상 칸이 비어 있음');
// 신고 대상이 닉네임을 바꾸면: 지금 닉네임과 신고 당시 닉네임이 따로
await q(`update public.profiles set nickname = '바꾼이름' where id = $1`, [A]);
rep = (await as(ADM, `select public.admin_support_list('open', 100) r`)).list.find((x: Row) => x.id === p2.id);
ok(rep.target_name === '바꾼이름' && rep.target_was === '글쓴이', '대상이 닉네임을 바꿔도 신고 당시 닉네임은 그대로');
ok((await as(B, `select public.support_mine() r`)).list.find((x: Row) => x.id === p2.id).target_name === '글쓴이', '신고한 사람에게도 신고 당시 닉네임');

// ---------- 7. 관리자: 답 → 플레이어 ----------
const REPLY = `select public.admin_support_reply($1, $2, $3) r`;
ok(/bad reply/.test(await err(ADM, REPLY, [r1.id, '답'.repeat(501), true])), '답 501자 → bad reply');
ok(/no ticket/.test(await err(ADM, REPLY, [99999999, '없는 글', true])), '없는 글 → no ticket');
ok((await ticket(r1.id)).status === 'open' && (await ticket(r1.id)).reply === null, '거절된 답은 아무것도 안 바꿈');
const a1 = await as(ADM, REPLY, [r1.id, '  \n확인했어요. 고칠게요!\n ', true]);
ok(a1.id === r1.id && a1.status === 'done' && a1.reply === '확인했어요. 고칠게요!' && typeof a1.replied_at === 'string', `답하면 닫힘 · 앞뒤 공백을 뗌 (${JSON.stringify(a1)})`);
const openN = (await as(ADM, `select public.admin_support_list('open', 100) r`));
ok(openN.open === total + 1 - 1 && !openN.list.some((x: Row) => x.id === r1.id), '답한 글은 열린 목록에서 빠짐');
const done1 = await as(ADM, `select public.admin_support_list('done') r`);
ok(done1.list.length === 1 && done1.list[0].id === r1.id && done1.list[0].seen === false && done1.list[0].reply === '확인했어요. 고칠게요!', '닫힌 목록에 답과 함께 (아직 안 읽음)');
let m = await as(A, `select public.support_mine() r`);
ok(m.unseen === 1 && m.list[0].id === r1.id && m.list[0].unseen === true && m.list[0].reply === '확인했어요. 고칠게요!' && m.list[0].status === 'done', '플레이어: 안 본 답 1 · 답이 달린 글이 맨 위');
ok(m.list.filter((x: Row) => x.unseen).length === 1, '답이 없는 글은 unseen 이 아님');
// support_seen(until): 화면이 그린 답까지만 본 것으로 적는다 (until = support_mine 이 준 값 그대로)
const SEEN = `select public.support_seen($1::timestamptz) r`;
ok(typeof m.until === 'string' && m.until === m.list[0].replied_at, `until = 안 본 답 가운데 가장 늦은 답의 시각 (${m.until})`);
const sb = await as(B, SEEN, [m.until]);
ok(sb.seen === 0 && sb.unseen === 0 && (await as(A, `select public.support_mine() r`)).unseen === 1, '남이 support_seen 을 불러도 내 것은 그대로');
const sNull = await as(A, `select public.support_seen(null) r`);
ok(sNull.seen === 0 && sNull.unseen === 1, 'until 이 없으면 아무것도 적지 않음 (남은 수만 알려 준다)');
const sEarly = await as(A, `select public.support_seen($1::timestamptz - interval '1 second') r`, [m.until]);
ok(sEarly.seen === 0 && sEarly.unseen === 1, '그 시각보다 늦게 달린 답은 본 것으로 적지 않음');
const s1 = await as(A, SEEN, [m.until]);
ok(s1.seen === 1 && s1.unseen === 0, `support_seen(until) → 1줄, 남은 안 본 답 0 (${JSON.stringify(s1)})`);
m = await as(A, `select public.support_mine() r`);
ok(m.unseen === 0 && m.list.every((x: Row) => !x.unseen) && m.list[0].reply === '확인했어요. 고칠게요!', '본 뒤에는 안 본 답 0 (답은 그대로 보임)');
ok(m.until === null, '안 본 답이 없으면 until 은 null');
ok((await as(A, SEEN, [new Date(Date.now() + 60000).toISOString()])).seen === 0, 'support_seen 을 또 불러도 0');
ok((await as(ADM, `select public.admin_support_list('done') r`)).list[0].seen === true, '관리자 목록에 읽음 표시');
// 답을 고쳐 쓰면 다시 안 본 답
await as(ADM, REPLY, [r1.id, '고쳤어요!', true]);
m = await as(A, `select public.support_mine() r`);
ok(m.unseen === 1 && m.list[0].reply === '고쳤어요!', '답을 새로 쓰면 다시 안 본 답');
await as(A, SEEN, [m.until]);
// 답 없이 닫기
await rest(C);
for (const empty of ['', '   \n ', null]) {
  const id = (await send(C, 'ask', `답 없이 닫을 글 ${JSON.stringify(empty)}`)).id;
  await rest(C);
  const c1 = await as(ADM, REPLY, [id, empty, true]);
  ok(c1.status === 'done' && c1.reply === null && c1.replied_at === null, `답 ${JSON.stringify(empty)} → 답 없이 닫힘`);
}
ok((await as(C, `select public.support_mine() r`)).unseen === 0, '답 없이 닫은 글은 안 본 답으로 세지 않음');
// 열어 둔 채 답하기 · 다시 열기 · 닫기만 (답은 남는다)
const a2 = await as(ADM, REPLY, [r2.id, '조금 더 알려 주세요', false]);
ok(a2.status === 'open' && a2.reply === '조금 더 알려 주세요', 'done = false 면 답하고 열어 둠');
ok((await as(A, `select public.support_mine() r`)).unseen === 1, '열어 둔 글의 답도 안 본 답');
const a3 = await as(ADM, REPLY, [r2.id, null, true]);
ok(a3.status === 'done' && a3.reply === '조금 더 알려 주세요' && a3.replied_at === a2.replied_at, '닫기만 하면 앞의 답은 그대로');
const a4 = await as(ADM, REPLY, [r2.id, '', false]);
ok(a4.status === 'open' && a4.reply === '조금 더 알려 주세요', '닫힌 글을 다시 열 수 있음');
ok((await as(ADM, `select public.admin_support_reply($1, $2) r`, [r2.id, '기본값은 닫기'])).status === 'done', 'done 기본값은 true');
ok((await ticket(p2.id)).target_name === '글쓴이', '답 · 닫기는 신고 당시 닉네임을 건드리지 않음');
// 안 본 답이 둘일 때: 화면이 먼저 달린 답만 그렸다면(그 뒤에 달린 답은 읽기 뒤에 왔다) 그 답만 본 것으로 적힌다
await as(ADM, REPLY, [r1.id, '한 번 더 고쳤어요', true]);
// 두 답의 시각이 확실히 다르게 (같은 밀리초에 적히면 둘이 한꺼번에 적힌다)
await q(`update public.support_tickets set replied_at = replied_at - interval '1 minute' where id = $1`, [r2.id]);
m = await as(A, `select public.support_mine() r`);
const tR1 = m.list.find((x: Row) => x.id === r1.id), tR2 = m.list.find((x: Row) => x.id === r2.id);
ok(m.unseen === 2 && tR1.unseen && tR2.unseen && m.until === tR1.replied_at && Date.parse(tR2.replied_at) <= Date.parse(tR1.replied_at), '안 본 답 둘 · until 은 더 늦은 답의 시각');
const sHalf = await as(A, SEEN, [tR2.replied_at]);
ok(sHalf.seen === 1 && sHalf.unseen === 1, `먼저 달린 답까지만 → 1줄 적고 1줄 남음 (${JSON.stringify(sHalf)})`);
m = await as(A, `select public.support_mine() r`);
ok(m.unseen === 1 && m.list.find((x: Row) => x.id === r1.id).unseen === true && m.list.find((x: Row) => x.id === r2.id).unseen === false && m.until === tR1.replied_at, '남은 답은 여전히 새 답');
const sRest = await as(A, SEEN, [m.until]);
ok(sRest.seen === 1 && sRest.unseen === 0, '남은 답까지 보면 0');

// ---------- 8. 차단 ----------
ok(/block self/.test(await err(A, `select public.block_user($1) r`, [A])), '자기 자신 차단 → block self');
ok(/no user/.test(await err(A, `select public.block_user($1) r`, [NOBODY])), '없는 사람 차단 → no user');
ok(/no user/.test(await err(A, `select public.block_user(null) r`)), 'null 차단 → no user');
const b1 = await as(A, `select public.block_user($1) r`, [B]);
ok(b1.id === B && b1.name === '상대방' && typeof b1.at === 'string' && Object.keys(b1).sort().join() === 'at,id,name', `차단 → { id, name, at } (${JSON.stringify(b1)})`);
const b1b = await as(A, `select public.block_user($1) r`, [B]);
ok(b1b.at === b1.at && (await one(`select count(*)::int r from public.user_blocks where user_id = $1`, [A])) === 1, '다시 불러도 같은 결과 (줄은 하나)');
await q(`update public.user_blocks set created_at = created_at - interval '1 minute' where user_id = $1`, [A]);
await as(A, `select public.block_user($1) r`, [C]);
let bl = await as(A, `select public.my_blocks() r`);
ok(bl.length === 2 && bl[0].id === C && bl[0].name === '구경꾼' && bl[1].id === B && Object.keys(bl[0]).sort().join() === 'at,id,name', '차단 목록: 최근에 차단한 사람부터 { id, name, at }');
ok((await as(B, `select public.my_blocks() r`)).length === 0, '차단당한 사람의 목록에는 아무것도 없음 (내 목록은 나만)');
await q(`update public.profiles set nickname = '새상대방' where id = $1`, [B]);
ok((await as(A, `select public.my_blocks() r`))[1].name === '새상대방', '차단한 사람이 닉네임을 바꾸면 목록도 지금 닉네임');
ok((await as(A, `select public.unblock_user($1) r`, [B])) === true, '차단 풀기 → true');
ok((await as(A, `select public.unblock_user($1) r`, [B])) === false, '차단하지 않은 사람 풀기 → false (오류 아님)');
ok((await as(A, `select public.unblock_user($1) r`, [NOBODY])) === false && (await as(A, `select public.unblock_user(null) r`)) === false, '없는 사람 · null 풀기 → false');
bl = await as(A, `select public.my_blocks() r`);
ok(bl.length === 1 && bl[0].id === C, '푼 사람만 빠짐');
ok((await as(C, `select public.unblock_user($1) r`, [A])) === false && (await as(A, `select public.my_blocks() r`)).length === 1, '남이 내 차단을 풀 수 없음');
// 100명 한도
const E = await signUp('user0005', '차단왕');
const many: string[] = [];
for (let i = 1; i <= 101; i++) many.push(await signUp(`blk${String(i).padStart(5, '0')}`, `친구${i}`));
await q(`insert into public.user_blocks (user_id, blocked) select $1, unnest($2::uuid[])`, [E, many.slice(0, 99)]);
ok((await as(E, `select public.block_user($1) r`, [many[99]])).id === many[99], '100번째 차단은 됨');
ok(/block limit/.test(await err(E, `select public.block_user($1) r`, [many[100]])), '101번째 → block limit');
ok((await as(E, `select public.block_user($1) r`, [many[0]])).id === many[0], '한도가 차도 이미 차단한 사람은 같은 결과');
ok((await as(E, `select public.my_blocks() r`)).length === 100, '차단 목록 100명');
await as(E, `select public.unblock_user($1) r`, [many[5]]);
ok((await as(E, `select public.block_user($1) r`, [many[100]])).id === many[100], '하나 풀면 다시 차단할 수 있음');
ok((await as(B, `select public.block_user($1) r`, [A])).id === A, '한도는 사람마다 따로');

// ---------- 9. 캐릭터 삭제 ----------
// X 가 글을 쓰고 · 신고하고 · 신고당하고 · 차단하고 · 차단당한 뒤 캐릭터를 지운다
const X = await signUp('user0006', '떠날사람');
const xAsk = (await send(X, 'ask', '떠나기 전에 남긴 문의')).id;
await rest(X);
const xRep = (await send(X, 'report', '떠나기 전에 한 신고', null, C, 'etc')).id;
await yesterday(C);
const aboutX = (await send(C, 'report', '이 사람 닉네임이 이상해요', 'tank', X, 'name')).id;
await as(X, `select public.block_user($1) r`, [C]);
await as(C, `select public.block_user($1) r`, [X]);
await as(ADM, REPLY, [xAsk, '안녕히 가세요', true]);
ok((await ticket(aboutX)).target === X && (await ticket(aboutX)).target_name === '떠날사람', '지우기 전: X 를 신고한 글에 대상 · 닉네임');
ok((await err(ADM, `select public.admin_delete_character($1) r`, [X])) === '', '관리자가 X 의 캐릭터를 지움');
ok((await count('user_id = $1', [X])) === 0 && (await ticket(xAsk)) === undefined && (await ticket(xRep)) === undefined, 'X 가 쓴 글(문의 · 신고 · 받은 답)은 함께 지워짐');
ok((await one(`select count(*)::int r from public.user_blocks where user_id = $1`, [X])) === 0, 'X 의 차단 목록은 함께 지워짐');
ok((await one(`select count(*)::int r from public.user_blocks where user_id = $1 and blocked = $2`, [C, X])) === 1, 'C 가 X 를 차단한 줄은 남음');
const left = await ticket(aboutX);
ok(left?.user_id === C && left.target === null && left.target_name === null && left.reason === 'name' && left.body === '이 사람 닉네임이 이상해요', 'X 를 신고한 글은 남고 대상 칸 · 신고 당시 닉네임만 비워짐');
ok((await one(`select count(*)::int r from public.support_tickets x where x::text like '%떠날사람%' or x::text like $1`, [`%${X}%`])) === 0, 'support_tickets 어디에도 X 의 id · 옛 닉네임이 남지 않음');
const gone = (await as(ADM, `select public.admin_support_list('open', 100) r`)).list.find((x: Row) => x.id === aboutX);
ok(gone && gone.target === null && gone.target_name === null && gone.target_was === null && gone.reports === null, '관리자 목록: 지워진 대상은 빈 칸');
ok((await as(C, `select public.support_mine() r`)).list.find((x: Row) => x.id === aboutX).target_name === null, '신고한 사람의 목록에서도 닉네임이 비워짐');
ok((await as(C, `select public.my_blocks() r`)).find((x: Row) => x.id === X)?.name === '(지운 캐릭터)', 'C 의 차단 목록에서 X 는 (지운 캐릭터) 로 보임');
// 캐릭터가 없는 로그인 (지운 뒤 새 캐릭터를 만들기 전)
ok(/need login/.test(await sendErr(X, 'ask', '캐릭터 없이 보내기')), '캐릭터가 없으면 보내기 → need login');
ok(/need login/.test(await err(X, `select public.block_user($1) r`, [C])), '캐릭터가 없으면 차단 → need login');
const mineX = await as(X, `select public.support_mine() r`);
ok(mineX.list.length === 0 && mineX.unseen === 0 && (await as(X, `select public.my_blocks() r`)).length === 0, '캐릭터가 없으면 내 문의 · 차단 목록은 비어 있음');
// 같은 로그인으로 새 캐릭터를 만들면 차단이 이어진다
await as(X, `select public.create_my_character('새사람') r`);
ok((await as(C, `select public.my_blocks() r`)).find((x: Row) => x.id === X)?.name === '새사람', '새 캐릭터를 만들면 차단 목록에 새 닉네임으로 보임');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
ok(/duel blocked/.test(await err(X, `select public.duel_create('block', $1) r`, [C])), '새 캐릭터로도 도전장을 보낼 수 없음 → duel blocked');
ok((await as(X, `select public.my_blocks() r`)).length === 0, 'X 의 새 캐릭터는 빈 차단 목록으로 시작');
ok((await as(C, `select public.unblock_user($1) r`, [X])) === true && (await as(C, `select public.my_blocks() r`)).every((x: Row) => x.id !== X), 'C 가 차단을 풀 수 있음');
await as(C, `select public.block_user($1) r`, [X]);
await as(ADM, `select public.admin_delete_character($1) r`, [X]);
ok((await as(C, `select public.unblock_user($1) r`, [X])) === true, '캐릭터가 없는 동안에도 차단을 풀 수 있음');
// 다른 사람의 것은 그대로
ok((await count('user_id = $1', [A])) === 6 && (await as(A, `select public.my_blocks() r`)).length === 1, '다른 사람의 글 · 차단 목록은 그대로');

// ---------- 9-2. 1년 보관 ----------
{
  const before = await count('true', []);
  ok((await one(`select public._support_cleanup() r`)) === 0 && (await count('true', [])) === before, '1년이 안 된 글은 지우지 않음');
  const add = async (days: number, replied: number | null, status: string) =>
    one(`insert into public.support_tickets (user_id, kind, body, created_at, replied_at, reply, status)
         values ($1, 'ask', '오래된 글입니다', now() - make_interval(days => $2::int), now() - make_interval(days => $3::int), case when $3::int is null then null else '답' end, $4) returning id r`, [A, days, replied, status]);
  const oldOpen = await add(366, null, 'open');
  const oldDone = await add(800, 366, 'done');
  const lateReply = await add(800, 364, 'done');
  const young = await add(364, null, 'open');
  ok((await one(`select public._support_cleanup() r`)) === 2, '1년이 지난 글 두 개를 지움');
  ok((await ticket(oldOpen)) === undefined && (await ticket(oldDone)) === undefined, '답 없이 1년이 지난 글 · 답한 지 1년이 지난 글이 지워짐');
  ok((await ticket(lateReply)) !== undefined && (await ticket(young)) !== undefined, '답한 지 1년이 안 된 글 · 쓴 지 1년이 안 된 글은 남음');
  const month = await add(29, null, 'open');
  await one(`select public._support_cleanup(1) r`);
  ok((await ticket(month)) !== undefined, '날수를 잘못 주어도 30일 안의 글은 지우지 않음');
  ok((await one(`select cmd r from cron.jobs where name = 'sia-support-cleanup'`)) === 'select public._support_cleanup(365)', '매일 정리 예약이 있음');
  ok(/permission denied/.test(await err(A, `select public._support_cleanup() r`)), '플레이어는 정리 함수를 부를 수 없음');
}
// ---------- 10. 화면이 따라 적은 숫자 · 목록 (shared/support.js · shared/blocks.js) ----------
// 화면은 서버와 같은 숫자를 적어 두고 안내 글 · 보내기 전 확인에 쓴다. 한쪽만 고치면 여기서 걸린다 (docs/sql-conventions.md)
const supportJs = readFileSync(join(here, '../shared/support.js'), 'utf8');
const blocksJs = readFileSync(join(here, '../shared/blocks.js'), 'utf8');
const SUP = /export const SUPPORT = \{([^}]*)\}/.exec(supportJs)?.[1] ?? '';
const jsNum = (k: string) => Number(new RegExp(`\\b${k}:\\s*(\\d+)`).exec(SUP)?.[1] ?? NaN);
// 위 2 · 3 · 5 · 8절이 SQL 로 확인한 숫자: 글 5 ~ 500자 · 30초 간격 · 하루 5건 · 내 문의 30건 · 차단 100명
ok(jsNum('bodyMin') === 5 && jsNum('bodyMax') === 500 && jsNum('waitSec') === 30 && jsNum('perDay') === 5 && jsNum('mine') === 30,
  `shared/support.js 의 SUPPORT 가 서버와 같음 ({${SUP.trim()}})`);
const blockMax = Number(/export const BLOCK_MAX = (\d+);/.exec(blocksJs)?.[1] ?? NaN);
ok(blockMax === 100, `shared/blocks.js 의 BLOCK_MAX 가 서버와 같음 (${blockMax})`);
// 화면이 보내는 종류 · 신고 사유는 서버가 모두 받는다 (보낼 때마다 새 사람으로 — 하루 5건 · 30초 제한에 걸리지 않게)
const jsIds = (name: string) => [...(new RegExp(`export const ${name} = \\[(.*)\\];`).exec(supportJs)?.[1] ?? '').matchAll(/\['([a-z]+)'/g)].map((m) => m[1]);
const kinds = jsIds('SUPPORT_KINDS');
const reasons = jsIds('SUPPORT_REASONS');
ok(kinds.length >= 2 && kinds.includes('report') && reasons.length >= 1, `화면의 종류 [${kinds.join()}] · 신고 사유 [${reasons.join()}] 를 읽음`);
let screenUsers = 0;
const fresh = () => signUp(`scr${String(++screenUsers).padStart(5, '0')}`, `화면${screenUsers}번`);
for (const k of kinds.filter((k) => k !== 'report')) {
  ok(typeof (await send(await fresh(), k, '화면이 보내는 종류예요')).id === 'number', `화면의 종류 '${k}' 를 서버가 받음`);
}
for (const r of reasons) {
  ok(typeof (await send(await fresh(), 'report', '화면이 보내는 사유예요', null, C, r)).id === 'number', `화면의 신고 사유 '${r}' 를 서버가 받음`);
}

// ---------- 11. 차단 ↔ 도전장 (duel_create · block_user · _duel_outcome) ----------
// 차단한 사람이 보낸 도전장은 내 화면에서 가려진다 (shared/duel.js). 서버가 그대로 받으면 보지도 못한 판으로 기권패가 쌓인다
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
const DU: string[] = [];
for (let i = 1; i <= 6; i++) DU.push(await signUp(`duel${String(i).padStart(4, '0')}`, `도전${i}번`));
const [P, Q, R, S, T, U] = DU; // P = 차단하는 사람
const duelCreate = (u: string, game: string, to: string) => as(u, 'select public.duel_create($1, $2) r', [game, to]);
const duelErr = (u: string, game: string, to: string) => err(u, 'select public.duel_create($1, $2) r', [game, to]);
const duelList = (u: string) => as(u, 'select public.duel_list() r');
const duelRow = async (id: string): Promise<Row> => (await q('select * from public.duels where id = $1', [id]))[0];
const outcome = (id: string) => one('select public._duel_outcome(x) r from public.duels x where x.id = $1', [id]);
const block = (u: string, who: string) => as(u, 'select public.block_user($1) r', [who]);
// 차단하기 전: Q 가 P 에게 셋(블록 · 스와이프 · 팡팡), P 가 Q 에게는 못 보낸다 (같은 두 사람 · 같은 게임 1개) → R 에게 하나
const qBlock = await duelCreate(Q, 'block', P);   // P 가 시작하지 않은 채 차단 → 무효
const qSwipe = await duelCreate(Q, 'swipe', P);   // Q 가 먼저 자기 판을 시작한 뒤 P 가 차단 → 그래도 무효 (P 는 시작하지 않았다)
const qPang = await duelCreate(Q, 'pang', P);     // P 가 이미 시작한 판 → 그대로
const pSent = await duelCreate(P, 'block', R);    // P 가 R 에게 보낸 것 (R 은 차단과 상관없는 사람)
const rSent = await duelCreate(R, 'swipe', P);    // 다른 사람이 P 에게 보낸 것 → 그대로
await as(Q, 'select public.duel_start($1) r', [qSwipe.id]);
await as(P, 'select public.duel_start($1) r', [qPang.id]);
ok((await duelList(P)).received.length === 4 && (await duelList(Q)).sent.length === 3, '차단 전: P 가 받은 도전장 4 · Q 가 보낸 것 3');
const noticesBefore = (await as(Q, 'select public.duel_notices() r')).length;
await block(P, Q);
ok((await outcome(qBlock.id)) === 'void' && (await duelRow(qBlock.id)).void_at !== null, '차단 → Q 가 보낸 · P 가 시작하지 않은 도전장은 무효');
ok((await outcome(qSwipe.id)) === 'void', 'Q 가 자기 판을 시작했어도 P 가 시작하지 않았으면 무효');
ok((await outcome(qPang.id)) === 'pending' && (await duelRow(qPang.id)).void_at === null, 'P 가 이미 시작한 판은 그대로 (차단으로 질 판을 피하지 못한다)');
ok((await outcome(rSent.id)) === 'pending' && (await outcome(pSent.id)) === 'pending', '다른 사람과의 도전장은 그대로');
const lp = await duelList(P);
ok(lp.received.map((d: Row) => d.id).sort().join() === [qPang.id, rSent.id].sort().join(), 'P 의 받은 도전장에는 시작한 판과 다른 사람 것만 남음');
ok(lp.record.lose === 0 && lp.record.win === 0 && lp.record.draw === 0, '무효는 승패에 들어가지 않음');
const lq = await duelList(Q);
ok(lq.sent.map((d: Row) => d.id).join() === qPang.id, 'Q 의 보낸 도전장에서도 무효가 된 둘이 빠짐 (보낼 수 있는 수가 돌아온다)');
ok(lq.recent.filter((d: Row) => d.result === 'void').length === 2, 'Q 에게는 최근 결과에 무효로 보임');
ok((await as(Q, 'select public.duel_notices() r')).length === noticesBefore && (await as(P, 'select public.duel_notices() r')).length === 0, '무효가 된 도전장의 결과 알림은 양쪽 모두 없음 (차단을 알리지 않는다)');
ok(/duel over/.test(await err(Q, 'select public.duel_start($1) r', [qBlock.id])) && /duel over/.test(await err(P, 'select public.duel_start($1) r', [qBlock.id])), '무효가 된 도전장은 어느 쪽도 시작할 수 없음');
// 기한이 지나도 기권패가 되지 않는다 (차단이 없었다면 Q 승 · P 패)
await q(`update public.duels set created_at = created_at - interval '4 days', expires_at = expires_at - interval '4 days' where id = any ($1::uuid[])`, [[qBlock.id, qSwipe.id]]);
ok((await outcome(qBlock.id)) === 'void' && (await outcome(qSwipe.id)) === 'void' && (await duelList(P)).record.lose === 0, '기한이 지나도 무효 그대로 — P 의 패가 쌓이지 않음');
// 보내기 거절 (양쪽 모두 · 어느 게임이든), 다른 사람과는 그대로
ok(/duel blocked/.test(await duelErr(Q, 'block', P)), '차단당한 사람 → 차단한 사람: duel blocked');
ok(/duel blocked/.test(await duelErr(P, 'block', Q)), '차단한 사람 → 차단당한 사람: duel blocked');
ok(/duel blocked/.test(await duelErr(Q, 'swipe', P)), '다른 게임도 duel blocked');
ok(typeof (await duelCreate(Q, 'block', S)).id === 'string' && typeof (await duelCreate(S, 'block', P)).id === 'string', '차단과 상관없는 사람과는 주고받을 수 있음');
ok((await q(`select count(*)::int r from public.duels where from_user = $1 and to_user = $2 and created_at > now() - interval '1 minute'`, [Q, P]))[0].r === 1, '거절된 도전장은 남지 않음 (남은 것은 P 가 시작한 판 하나)');
// 다시 차단해도 (이미 차단) 달라지는 것이 없고, 풀면 다시 보낼 수 있다. 무효가 된 것은 되살아나지 않는다
const voidAt = (await duelRow(qBlock.id)).void_at;
await block(P, Q);
ok(String((await duelRow(qBlock.id)).void_at) === String(voidAt) && (await outcome(qPang.id)) === 'pending', '다시 차단해도 그대로');
ok((await as(P, 'select public.unblock_user($1) r', [Q])) === true && (await outcome(qBlock.id)) === 'void', '차단을 풀어도 무효가 된 도전장은 그대로');
const again = await duelCreate(Q, 'block', P);
ok(typeof again.id === 'string' && (await outcome(again.id)) === 'pending', '차단을 풀면 다시 보낼 수 있음 (무효가 된 것은 진행 중으로 세지 않는다)');
// 내가 보낸 도전장은 차단해도 그대로 (내 화면에 보이고, 내가 한 선택이다)
const tSent = await duelCreate(T, 'block', U);
await block(T, U);
ok((await outcome(tSent.id)) === 'pending' && (await duelList(T)).sent.length === 1, '내가 보낸 도전장은 차단해도 그대로');
// 기한이 이미 지난 것은 건드리지 않는다 (안 한 쪽 기권패 — 차단보다 먼저 난 결과)
const oldId = (await duelCreate(S, 'swipe', T)).id;
await as(S, 'select public.duel_start($1) r', [oldId]);
await q(`update public.duels set created_at = created_at - interval '4 days', expires_at = expires_at - interval '4 days' where id = $1`, [oldId]);
ok((await outcome(oldId)) === 'from', '기한이 지난 도전장: 안 한 쪽(T) 기권패');
await block(T, S);
ok((await outcome(oldId)) === 'from' && (await duelRow(oldId)).void_at === null, '이미 결과가 난 도전장은 차단해도 바뀌지 않음');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
