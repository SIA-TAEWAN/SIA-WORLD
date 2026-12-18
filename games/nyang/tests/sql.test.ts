import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRAISE_LIST_MAX, PRAISE_PER_DAY } from '../src/game/visit';
import { BASE_FURNITURE, BASE_STYLE, DEFAULT_ITEMS, TOYS, kstDay } from '../src/data/balance';

/**
 * 서버 SQL 에 남은 것(저장 · 권한 · 돈 · 이웃집 구경 · 칭찬 · 집사 랭킹)을 본다. 규칙은 supabase/functions/_shared/nyang/ 한 벌뿐이고
 * (Edge Function nyang-action), 예전 RPC 와 규칙 SQL(수치 · 계산)은 147 에서 지웠다.
 * 뒤 마이그레이션이 같은 함수를 다시 정의하면 아래 목록에 그 파일을 더한다 (뒤 파일의 정의가 실제 값이다).
 */
export const FILES = ['123_nyang.sql', '126_nyang_admin.sql', '134_nyang_attic.sql', '135_nyang_visit.sql', '136_nyang_flip.sql', '137_nyang_action.sql', '147_nyang_drop_old_rpcs.sql', '20261218014025_nyang_release.sql'];
const read = (f: string) => readFileSync(fileURLToPath(new URL(`../../../supabase/migrations/${f}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const sql = FILES.map(read).join('\n');
const m147 = read('147_nyang_drop_old_rpcs.sql');

/** 함수 하나의 (마지막) 본문 */
function body(name: string): string {
  const at = sql.lastIndexOf(`create or replace function public.${name}(`);
  expect(at, name).toBeGreaterThan(0);
  return sql.slice(at, sql.indexOf('$$;', at));
}
/** 147 뒤에도 남는 함수 (저장 · 돈 · 구경 · 칭찬) — scripts/pg-action-check.ts 의 KEEP 과 같다 */
const KEEP = ['_nyang_day', '_nyang_json', '_nyang_now', '_nyang_pay', '_nyang_praise_per_day', '_nyang_room_items', '_nyang_visit_json',
  'nyang_commit', 'nyang_load', 'nyang_praise', 'nyang_praise_inbox', 'nyang_praise_seen', 'nyang_visit'];
/** 화면(로그인한 사용자)이 직접 부르는 함수 */
const PUB = ['nyang_praise', 'nyang_praise_inbox', 'nyang_praise_seen', 'nyang_visit'];

describe('147: 예전 RPC · 규칙 SQL 을 지웠다', () => {
  it('123 ~ 137 이 만든 함수 중 KEEP 밖의 것은 모두 147 이 같은 인자로 지운다', () => {
    const made = new Map<string, string>();
    for (const m of sql.matchAll(/(?:revoke all|grant execute) on function public\.(\w+)\(([^)]*)\)/g)) made.set(m[1], m[2]);
    const dropped = new Map([...m147.matchAll(/^drop function if exists public\.(\w+)\(([^)]*)\);$/gm)].map((m) => [m[1], m[2]] as const));
    for (const [name, args] of made) {
      if (KEEP.includes(name)) expect(dropped.has(name), name).toBe(false);
      else expect(dropped.get(name), name).toBe(args);
    }
    expect([...dropped.keys()].filter((n) => !made.has(n))).toEqual([]);
    expect([...made.keys()].filter((n) => KEEP.includes(n)).sort()).toEqual([...KEEP].sort());
    // 147 은 남는 두 함수만 다시 정의한다
    expect([...m147.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1])).toEqual(['_nyang_json', '_nyang_room_items']);
  });

  it('남은 함수 · 랭킹 뷰가 지운 함수를 부르지 않는다', () => {
    const gone = [...m147.matchAll(/^drop function if exists public\.(\w+)\(/gm)].map((m) => m[1]);
    expect(gone.length).toBeGreaterThan(50);
    // public. 를 붙이지 않고 부른 것(search_path = public)도 — 이름 앞뒤가 글자 · 숫자 · _ 가 아닐 때
    //   SQL 주석(-- …)은 빼고 본다
    const call = (g: string) => new RegExp(`(?<!\\w)${g}(?!\\w)`);
    const code = (s: string) => s.replace(/--[^\n]*/g, '');
    expect('select _nyang_ids(1)').toMatch(call('_nyang_ids'));
    expect('select x_nyang_ids(1)').not.toMatch(call('_nyang_ids'));
    for (const f of KEEP) for (const g of gone) expect(code(body(f)), `${f} → ${g}`).not.toMatch(call(g));
    const t132 = code(read('132_admin_in_ranking.sql'));
    for (const g of gone) expect(t132, g).not.toMatch(call(g));
  });

  it('상태 JSON: atticOpen 은 빼고 (규칙이 계산) 다락방 배치는 그대로', () => {
    expect(body('_nyang_json')).not.toContain('atticOpen');
    expect(body('_nyang_json')).toContain("'attic', pr.attic");
  });
});

describe('남은 SQL 이 규칙 · 데이터와 같다', () => {
  it('이웃집 구경 · 칭찬 (135 · 147): 하루 칭찬 수 · 기본 배치 · 기본 무늬 · 목록 수가 visit.ts · balance.ts 와 같다', () => {
    expect(body('_nyang_praise_per_day')).toContain(`select ${PRAISE_PER_DAY} `);
    const ri = body('_nyang_room_items');
    expect([...ri.matchAll(/\((\d+), '(\w+)', (\d+), (\d+)\)/g)].map((m) => ({ id: m[2], x: Number(m[3]), y: Number(m[4]) }))).toEqual(DEFAULT_ITEMS);
    // 가진 가구 (rules.ts 의 ownsFurniture): 처음부터 가진 것 · 상자는 장난감 상자(공짜 장난감이 아니다) · 나머지는 furniture
    expect(ri).toContain(`d.id in (${BASE_FURNITURE.map((x) => `'${x}'`).join(', ')})`);
    expect(TOYS.box.free).toBe(false);
    expect(ri).toContain("(d.id = 'box' and coalesce((pr.items->>'toy:box')::int, 0) > 0)");
    expect(ri).toContain("(d.id <> 'box' and pr.furniture ? d.id)");
    const vj = body('_nyang_visit_json');
    for (const [k, v] of Object.entries(BASE_STYLE)) expect(vj).toContain(`coalesce(pr.layout->>'${k}', '${v}')`);
    // 엽전 · 보관함 · 정원은 주지 않는다
    for (const no of ['pr.coins', 'pr.items', 'pr.furniture', 'nyang_pots', 'fed_at', 'sia_']) expect(vj).not.toContain(no);
    expect(body('nyang_praise_inbox')).toContain(`limit ${PRAISE_LIST_MAX}`);
    const pr = body('nyang_praise');
    expect(pr).toContain("raise exception 'self'");
    expect(pr).toContain("raise exception 'already praised'");
    expect(pr).toContain("raise exception 'praise limit'");
    // 칭찬은 엽전 · 해피코인을 주고받지 않는다
    expect(pr).not.toMatch(/_grant_sia_coin|_nyang_add|coins/);
    expect(sql).toContain('create policy nyang_praises_read_own on public.nyang_praises for select using (auth.uid() = from_user_id or auth.uid() = to_user_id);');
  });

  it('한국 날짜 · 해피코인 받기 · 쓰기 · 낙관적 잠금 · love_at', () => {
    expect(body('_nyang_day')).toContain('floor((p_t - 1767193200)::numeric / 86400)::int');
    expect(kstDay(1767193200)).toBe(0);
    expect(kstDay(1767193199)).toBe(-1);
    // 해피코인: 게임 id 'nyang'
    expect(body('_nyang_pay')).toContain("public._grant_sia_coin(p_user, 'nyang', 'care:' || (pr.sia_paid + 1))");
    const cm = body('nyang_commit');
    expect(cm).toContain("public._spend_sia_coin(p_user, p_spend, 'nyang', 'buy:' || (p->>'buySeq'))");
    expect(cm).toContain('perform public._nyang_pay(p_user);');
    expect(cm).toContain("if pr.version <> p_version then raise exception 'conflict'; end if;");
    // love_at(먼저 달성한 순)은 친밀도가 오를 때만 바뀐다
    expect(cm).toContain('love_at = case when excluded.love > o.love then public._nyang_now() else o.love_at end');
  });

  it('놓아주기 (20261218014025): 고양이 줄 지우기 · 자리 옮긴 고양이의 love_at · 앨범 slot 고치기 · 새 프로필 칸', () => {
    const cm = body('nyang_commit');
    // 같은 고양이 = 같은 slot + adopted_at — 상태에 없는 줄은 지운다
    expect(cm).toContain("where (e->>'slot')::smallint = o.slot and (e->>'adoptedAt')::bigint = o.adopted_at and e->>'name' = o.name");
    expect(cm).toMatch(/delete from public\.nyang_cats o where o\.user_id = p_user and not exists/);
    // 앨범: 자리가 바뀐 고양이의 slot · 같이 찍힌 고양이만 고친다
    expect(cm).toContain('on conflict (user_id, id) do update set slot = excluded.slot, mate_slot = excluded.mate_slot');
    // 새 칸: 칸을 모르는 옛 규칙이 보낸 상태면 저장된 값 그대로 · JSON 에 싣는다
    for (const [col, key] of [['release_day', 'releaseDay'], ['released', 'released'], ['keep_room', 'keepRoom'], ['keep_top', 'keepTop']]) {
      expect(cm).toContain(`${col} = coalesce((p->>'${key}')`);
      expect(body('_nyang_json')).toContain(`'${key}', pr.${col}`);
    }
    // 놓아주기는 돈을 다루지 않는다 — 해피코인은 여전히 상점(p_spend)과 _nyang_pay 만
    expect(cm.match(/_spend_sia_coin|_grant_sia_coin/g)).toEqual(['_spend_sia_coin']);
  });

  it('보안: 화면이 부르는 함수만 authenticated 에 열고, 나머지는 막는다', () => {
    for (const f of KEEP) {
      expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\(`));
      if (PUB.includes(f)) {
        expect(sql, f).toMatch(new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to authenticated;`));
        // anon 에도 기본 권한이 남지 않게 (121 · 122 · 047 과 같다)
        expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon;`));
        expect(body(f), f).toContain('security definer set search_path = public');
        expect(body(f), f).toContain('public._nyang_now()');
      } else expect(sql, f).not.toMatch(new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to (authenticated|anon)`));
    }
    for (const t of ['nyang_profiles', 'nyang_cats', 'nyang_pots', 'nyang_album', 'nyang_praises']) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
      expect(sql).toContain(`revoke all on public.${t} from anon, authenticated;`);
    }
    // 서버 시각만 쓴다
    expect(body('_nyang_now')).toContain('extract(epoch from now())');
    // 집사 랭킹: 친밀도 합 → 돌본 날 → 먼저 달성한 순, 친밀도 0 은 빼고 (132 에서 관리자도 넣었다), 읽기만
    const t132 = read('132_admin_in_ranking.sql');
    const v132 = t132.slice(t132.indexOf('create or replace view public.nyang_ranking'), t132.indexOf(';', t132.indexOf('create or replace view public.nyang_ranking')));
    expect(v132).toContain('order by r.love desc, r.care_days desc, r.achieved_at asc nulls last, r.user_id');
    expect(v132).toContain('where r.love > 0');
    expect(v132).not.toContain('is_admin');
    expect(sql).toContain('revoke all on public.nyang_ranking from anon, authenticated;\ngrant select on public.nyang_ranking to anon, authenticated;');
    // 처음에는 닫힘
    expect(sql).toContain("insert into public.app_settings (key, value) values ('game_open:nyang', 'false'::jsonb) on conflict (key) do nothing;");
  });
});

describe('HAPPY WORLD 연결', () => {
  const shared = (f: string) => readFileSync(new URL(`../../../shared/${f}`, import.meta.url), 'utf8');
  it('games.js · presence.js · ranking-dialog.js · deploy.yml · 배경음 폴더에 nyang', () => {
    expect(shared('games.js')).toMatch(/id: 'nyang'[\s\S]*?path: 'games\/nyang\/', image: 'shared\/images\/card-nyang.png', open: false/);
    expect(shared('games.js')).toMatch(/id: 'nyang'[^}]*channels: \['nyang-lobby'\]/);
    expect(readFileSync(new URL('../src/net/world.ts', import.meta.url), 'utf8')).toContain("enterGame('nyang-lobby', user)");
    expect(shared('ranking-dialog.js')).toMatch(/TAB_INFO = \{[^}]*\bnyang: NYANG_INFO/);
    expect(shared('ranking-dialog.js')).toContain("supabase.from('nyang_ranking')");
    expect(shared('audio/bgm/README.md')).toMatch(/\| nyang \| 시아집사 \|[^\n]*instrumental[^\n]*instrumental \|/);
    const deploy = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
    // 테스트 · 빌드는 deploy.yml matrix 가 games/*/package.json 을 저절로 찾는다 (scripts/check-shared.sh 가 확인)
    // 사이트로 복사는 scripts/assemble-site.sh 가 games/*/dist 를 찾아서 한다 → 화면 스모크 테스트 목록에 있는지 본다
    expect(readFileSync(new URL('../../../e2e/tests/games.ts', import.meta.url), 'utf8')).toContain("dir: 'nyang'");
    // 137: 동작은 Edge Function nyang-action (규칙 한 벌) — 배포 단계에 있고, 읽기 · 저장 SQL 은 service_role 만
    expect(deploy).toContain('deploy_fn nyang-action');
    const m137 = readFileSync(new URL('../../../supabase/migrations/137_nyang_action.sql', import.meta.url), 'utf8');
    for (const fn of ['nyang_load(uuid)', 'nyang_commit(uuid, bigint, bigint, jsonb, int, boolean)']) {
      expect(m137).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
      expect(m137).toContain(`grant execute on function public.${fn} to service_role;`);
    }
    expect(m137).not.toMatch(/grant execute on function public\.nyang_(load|commit)[^;]*to authenticated/);
  });
  it('index.html PWA head 블록', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<link rel="manifest" href="../../manifest.webmanifest" vite-ignore />');
    expect(html).toContain('<link rel="apple-touch-icon" href="../../shared/images/app/apple-touch-icon.png" vite-ignore />');
    expect(html).toContain('<script type="module" src="../../shared/pwa.js" vite-ignore></script>');
  });
});
