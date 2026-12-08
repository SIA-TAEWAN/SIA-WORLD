// 121_ace.sql · 180_ace_verify.sql 과 클라이언트가 같은 규칙을 쓰는지 (한계값 · 기체 해금 · 고양이 게임 목록 · 규칙 판본) + 테스트 모드 API 흐름
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIMITS, SHIP_BY_STAGE, VERIFY, createLocalApi, type Store } from '../src/net/api';
import { SHIPS, SHIP_ORDER } from '../src/data/ships';
import { ACE_RULES, type RunInfo } from '../../../supabase/functions/_shared/ace/replay.ts';
import { botPlay } from './bot';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SQL = readFileSync(ROOT + 'supabase/migrations/121_ace.sql', 'utf8');
// 121 뒤에 다시 정의한 파일 (마지막 정의가 이긴다)
const LATER = ['124_review_1127d_sql.sql', '133_review_1130c.sql'].map(f => readFileSync(ROOT + 'supabase/migrations/' + f, 'utf8'));
const last = (fn: string) => [...LATER].reverse().find(t => t.includes(`function public.${fn}(`)) ?? SQL;
const CHARS = readFileSync(ROOT + 'shared/characters.js', 'utf8');
const VSQL = readFileSync(ROOT + 'supabase/migrations/180_ace_verify.sql', 'utf8');
// _ace_rules 는 규칙을 바꿀 때마다 새 마이그레이션에서 다시 정의한다 → 파일 이름 순으로 마지막 정의
const MIG = ROOT + 'supabase/migrations/';
const RULES_SQL = readdirSync(MIG).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(MIG + f, 'utf8'))
  .filter(t => /function public\._ace_rules\(\) returns int/.test(t)).at(-1)!;

describe('121_ace.sql 과 같은 규칙', () => {
  it('_ace_const = LIMITS', () => {
    const m = last('_ace_const').match(/_ace_const\(\)[\s\S]*?select '(\{[^']+\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(LIMITS);
  });

  it('기체 해금 스테이지 = ships.ts 의 unlock', () => {
    const m = SQL.match(/_ace_ship_unlock[\s\S]*?select case p_ship([\s\S]*?)else null end/);
    const table: Record<string, number> = {};
    for (const [, id, n] of m![1].matchAll(/when '(\w+)' then (-?\d+)/g)) table[id] = Number(n);
    for (const id of SHIP_ORDER) {
      const u = SHIPS[id].unlock;
      expect(table[id], id).toBe(u === 'buy' ? -1 : u);
    }
  });

  it('180: _ace_verify_const = VERIFY, _ace_rules = ACE_RULES, 기기 숫자를 믿던 함수는 지운다', () => {
    expect(JSON.parse(VSQL.match(/_ace_verify_const\(\)[\s\S]*?select '(\{[^']+\})'::jsonb/)![1])).toEqual(VERIFY);
    expect(Number(RULES_SQL.match(/_ace_rules\(\) returns int language sql immutable as \$\$ select (\d+)/)![1])).toBe(ACE_RULES);
    expect(VSQL).toMatch(/drop function if exists public\.ace_clear\(uuid, int\)/);
    expect(VSQL).toMatch(/drop function if exists public\.ace_finish\(uuid, int, int, int, int, int, boolean\)/);
    expect(VSQL).toMatch(/grant execute on function public\.ace_finish_verified\([^)]*\) to service_role/);
    expect(VSQL).not.toMatch(/ace_finish_verified\([^)]*\) to authenticated/);
  });

  it('스테이지 n 클리어로 열리는 기체 목록이 같다 (121 ace_clear · 180 ace_finish_verified)', () => {
    expect(VSQL.match(/unnest\(array\[([^\]]+)\]\)/)![1].split(',').map(s => s.trim().replace(/'/g, ''))).toEqual(SHIP_BY_STAGE);
    const m = SQL.match(/unnest\(array\[([^\]]+)\]\)/);
    expect(m![1].split(',').map(s => s.trim().replace(/'/g, ''))).toEqual(SHIP_BY_STAGE);
    SHIP_BY_STAGE.forEach((id, i) => expect(SHIPS[id].unlock).toBe(i + 1));
  });

  it("고양이를 살 수 있는 게임 목록에 'ace' (SQL · shared/characters.js 둘 다)", () => {
    // 121 뒤 게임(152 시아산책 …)도 목록을 다시 정의한다: 가장 늦은 마이그레이션의 정의와 비교
    const MIG = ROOT + 'supabase/migrations/';
    const latestGames = readdirSync(MIG).filter(f => /^\d+_.*\.sql$/.test(f)).sort()
      .map(f => readFileSync(MIG + f, 'utf8').match(/function public\._character_games\(\)[\s\S]*?array\[([^\]]+)\]/)?.[1])
      .filter((v): v is string => !!v).pop()!;
    const js = CHARS.match(/CHARACTER_GAMES = \[([^\]]+)\]/)![1];
    const list = (s: string) => s.split(',').map(v => v.trim().replace(/'/g, ''));
    expect(list(SQL.match(/_character_games\(\)[\s\S]*?array\[([^\]]+)\]/)![1])).toContain('ace');
    expect(list(latestGames)).toContain('ace');
    expect(list(js)).toEqual(list(latestGames));
  });
});

describe('테스트 모드 API (서버와 같은 흐름)', () => {
  const mem = (): Store => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

  it('잠긴 기체 · 모드는 거절, 다시 돌려 본 스테이지 클리어로 기체가 열리고, 판 끝에 해피코인 +1', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    await expect(api.start('arcade', 'normal', 'tiger', 1)).rejects.toThrow('locked ship');
    await expect(api.start('rush', 'normal', 'dragon', 1)).rejects.toThrow('locked mode');
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.25); // 테스트 모드 씨앗 (봇이 이 씨앗으로 스테이지 1 을 깬다)
    const { run, seed } = await api.start('arcade', 'normal', 'dragon', 1);
    const info: RunInfo = { mode: 'arcade', seed, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
    const bot = botPlay(info, { maxTicks: 60 * 60 * 6, untilStage: 1, every: 8, useContinue: true });
    const res = bot.live.result();
    expect(res.cleared).toBe(1);
    // 게임 시간이 실제 지난 시간보다 길면 거절
    await expect(api.chunk(run, 0, bot.chunks[0], false)).rejects.toThrow('too fast');
    t = (res.ticks / 60) * 1000;
    const a = await api.chunk(run, 0, bot.chunks[0], false);
    expect(a).toMatchObject({ seq: 1, cleared: 1, unlocked: ['tiger'], gotCoin: false });
    expect(a.result?.score).toBe(res.score);
    // 같은 seq 를 다시 보내면 stale
    await expect(api.chunk(run, 0, bot.chunks[0], false)).rejects.toThrow('stale seq');
    const f = await api.chunk(run, 1, '', true);
    // 해피코인 = 판 +1 + 하루 미션 보상 (스테이지 1 판으로 깬 미션이 있으면)
    expect(f).toMatchObject({ final: true, gotCoin: true, siaCoins: 101 + (f.missions?.gained ?? 0), best: res.rankScore });
    expect(f.missions?.list.length).toBe(3);
    const s = await api.state();
    expect([s.cleared, s.best.normal]).toEqual([1, res.rankScore]);
    await expect(api.start('arcade', 'normal', 'tiger', 1)).resolves.toBeTruthy();
  }, 60_000);

  it('클리어 둘을 묶은 조각이면 그 사이 기체를 모두 알린다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.25);
    const { run, seed } = await api.start('arcade', 'normal', 'dragon', 1);
    const info: RunInfo = { mode: 'arcade', seed, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
    const bot = botPlay(info, { maxTicks: 60 * 60 * 12, untilStage: 2, every: 8, useContinue: true });
    expect(bot.live.result().cleared).toBe(2);
    t = (bot.live.ticks / 60) * 1000;
    const a = await api.chunk(run, 0, bot.chunks.join(','), false);
    expect(a).toMatchObject({ cleared: 2, unlocked: ['tiger', 'rabbit'] });
    expect((await api.chunk(run, 1, '', false)).unlocked).toEqual([]);
  }, 120_000);

  it('지어낸 기록은 거절되거나 서버가 센 낮은 점수만 남는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    const { run } = await api.start('arcade', 'normal', 'dragon', 1);
    t = 600_000;
    await expect(api.chunk(run, 0, 'garbage', true)).rejects.toThrow('bad log');
    // 아무 입력 없이 10분 — 맞아서 끝나 그 뒤 스텝이 있으면 거절
    await expect(api.chunk(run, 0, '0*' + (36000).toString(36), true)).rejects.toThrow('bad log');
    // 싸우는 중에 끝내면 기록 · 해피코인 없음
    const r = await api.chunk(run, 0, '0*' + (600).toString(36), true);
    expect(r).toMatchObject({ final: true, gotCoin: false, best: 0 });
    expect(r.result?.playing).toBe(true);
    expect((await api.state()).best.normal).toBe(0);
  });
});
