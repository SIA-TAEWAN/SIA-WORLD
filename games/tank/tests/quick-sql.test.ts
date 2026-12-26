// 빠른 대전 · 판 상태의 SQL = 기기. CI 는 PGlite 검사(scripts/pg-check.ts)를 돌리지 않으므로, 마이그레이션 글을 읽어 견준다
// (함수가 하는 일은 pg-check 가 본다 — 여기는 두 벌로 적힌 값이 어긋난 채 배포되지 않게 하는 것만. 줄 · 점수의 숫자는 games/war/tests/quick-sql.test.ts 가 견준다)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATCH_STATUS } from '../src/net/backend';
import { ROOM_STALE_MS } from '../src/net/localQuick';
import { CLIENT_VERSION } from '../src/net/room';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
/** 함수의 마지막 정의 (파일 이름 순서 = 적용 순서). args = 인자 목록의 앞부분 (같은 이름의 함수가 여럿일 때) */
function lastDef(fn: string, args = ''): string {
  let body = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8');
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(${args}`, 'g'))].pop();
    if (m) body = t.slice(m.index, t.indexOf('$$;', m.index));
  }
  expect(body, `${fn} 의 정의가 없다`).not.toBe('');
  return body;
}

describe('빠른 대전 · 판 상태: SQL = 기기', () => {
  it('판본: 서버가 받는 판본이 이 빌드의 CLIENT_VERSION 이다 (어긋나면 모든 사람의 찾기가 old rules 로 끝난다)', () => {
    expect(Number(/when 'client' then (\d+)/.exec(lastDef('_tank_const'))?.[1])).toBe(CLIENT_VERSION);
    expect(lastDef('tank_quick')).toContain(`if p_how is null and p_ver is distinct from public._tank_const('client') then raise exception 'old rules'; end if;`);
  });

  it('신호가 끊긴 방: 치우는 것(sweep_rooms) · 하고 있는 판으로 치지 않는 것(_tank_quick_live) · 테스트 모드가 같은 시간을 쓴다', () => {
    const ms = (body: string) => {
      const m = /updated_at [<>] now\(\) - interval '(\d+) (seconds?|minutes?)'/.exec(body)!;
      return Number(m[1]) * (m[2].startsWith('second') ? 1000 : 60_000);
    };
    expect(ms(lastDef('sweep_rooms', 'p_lobby'))).toBe(ROOM_STALE_MS);
    expect(ms(lastDef('_tank_quick_live'))).toBe(ROOM_STALE_MS);
  });

  it('시작: 상대가 아직 찾고 있을 때만 판을 연다 (다시 정의할 때 빠지지 않게 — 하는 일은 pg-check · 테스트 모드는 quick-local.test.ts)', () => {
    const body = lastDef('start_game');
    const at = (s: string) => body.indexOf(s);
    expect(at(`o.touched_at >= t - make_interval(secs => (k->>'staleMs')::numeric / 1000)`)).toBeGreaterThan(at(`pg_advisory_xact_lock(hashtext('quick:tank'))`));
    expect(at(`o.paired_at >= t - make_interval(secs => (k->>'meetMs')::numeric / 1000)`)).toBeGreaterThan(0);
    expect(at(`public._quick_open('tank'`)).toBeGreaterThan(at('o.touched_at'));
  });

  it('방 닫기: 빠른 대전 판이 정해지기 전에는 아무것도 하지 않는다 (상대가 판이 있는 것을 알 수 있게)', () => {
    const body = lastDef('end_game', 'p_id uuid').replace(/\s+/g, ' ');
    const guard = `if r.quick_code is not null and exists (select 1 from public.tank_matches m where m.room_id = r.id and m.game_no = r.game_no and m.state = 'open') then return; end if;`;
    expect(body).toContain(guard);
    expect(body.indexOf(guard)).toBeLessThan(body.indexOf('delete from public.rooms'));
  });

  it('tank_match_status 가 하는 말을 기기가 모두 안다 (모르는 말이면 답이 없는 것이 되어 끝난 판에서 30초를 기다린다)', () => {
    const said = [...lastDef('tank_match_status').matchAll(/(?:return|then|else) '([a-z]+)'/g)].map((x) => x[1]);
    // 판의 상태(state)를 그대로 돌려주는 것: 기록된 판(승패로 바꿔 말한다) · 열린 판(보낸 결과를 본다) 말고 나머지
    const table = files.map((f) => readFileSync(new URL(f, MIG), 'utf8')).find((t) => t.includes('create table if not exists public.tank_matches ('))!;
    const states = /state text not null default 'open' check \(state in \(([^)]*)\)\)/.exec(table)![1].match(/[a-z]+/g)!;
    const all = new Set([...said, ...states.filter((s) => s !== 'recorded')]);
    expect([...all].sort()).toEqual([...MATCH_STATUS].sort());
  });
});
