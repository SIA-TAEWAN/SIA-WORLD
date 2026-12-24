/**
 * SQL(20261208022333_siege.sql 의 _siege_const)의 숫자가 data.ts 와 같은지 — 엽전 · 판본 · 등급 · 영웅 · 보스가 어긋나지 않게.
 * 같은 함수를 새 마이그레이션에서 다시 정의하면 그 파일(이름순 마지막)을 읽는다.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOSSES, ECON, FOES, HERO_IDS, MAX_HERO_LEVEL, MAX_UPGRADE, REGIONS, REGION_UNLOCK, SIEGE_RULES, SKILL_IDS, START_HEROES, TIERS, TPS, UPGRADE_KEYS,
  endlessCoins, levelCost, soloCoins, upgradeCost,
} from '../src/rules.ts';

const migDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations');
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const latest = (re: RegExp) => {
  const f = files.filter((n) => re.test(readFileSync(join(migDir, n), 'utf8'))).pop();
  if (!f) throw new Error(`정의를 못 찾음: ${re}`);
  return readFileSync(join(migDir, f), 'utf8');
};
const sql = latest(/function public\._siege_const\(\)/);
// 표 · 다른 함수는 저마다 마지막으로 정의한 파일에서
const sqlTable = latest(/create table if not exists public\.siege_profiles/);
const sqlFinish = latest(/function public\.siege_finish_verified\(/);
const sqlLevel = latest(/function public\.siege_level_up\(/);
const sqlUpgrade = latest(/function public\.siege_upgrade\(/);
const sqlSpecial = latest(/function public\.siege_special_verified\(/);
// 필살기 칸의 check 는 칸을 만든 파일에 (_siege_const 만 다시 정의한 뒤 파일에는 없다)
const sqlSkill = latest(/add column if not exists skill text/);
const K = JSON.parse(/function public\._siege_const\(\)[\s\S]*?select '([\s\S]*?)'::jsonb/.exec(sql)![1]);

describe('_siege_const = data.ts', () => {
  it('판본 · 틱', () => {
    expect(K.rules).toBe(SIEGE_RULES);
    expect(K.tps).toBe(TPS);
  });
  it('ECON 전부', () => {
    expect(K.econ).toEqual({ ...ECON });
  });
  it('레벨 · 강화 한도', () => {
    expect(K.maxLevel).toBe(MAX_HERO_LEVEL);
    expect(K.maxUpgrade).toBe(MAX_UPGRADE);
    expect(K.upgradeKeys).toEqual([...UPGRADE_KEYS]);
  });
  it('영웅 · 처음 영웅 · 지역 해금 · 요괴 · 보스 · 지역 수', () => {
    expect(K.heroes).toEqual([...HERO_IDS]);
    expect(K.start).toEqual([...START_HEROES]);
    expect(K.regionUnlock).toEqual(Object.fromEntries(Object.entries(REGION_UNLOCK).map(([k, v]) => [String(k), v])));
    expect(K.foes).toEqual(FOES.map((f) => f.id));
    expect(K.bosses).toEqual(BOSSES.map((b) => b.id));
    expect(K.regions).toBe(REGIONS.length);
  });
  it('등급 (첫 등급 하한 -Infinity = null)', () => {
    expect(K.tiers).toEqual(TIERS.map((t) => ({ id: t.id, name: t.name, min: Number.isFinite(t.min) ? t.min : null })));
  });
  it('프로필 기본값: 처음 영웅 · 덱 3개', () => {
    const tbl = /create table if not exists public\.siege_profiles \(([\s\S]*?)\n\);/.exec(sqlTable)![1];
    expect(tbl).toContain(`array[${START_HEROES.map((h) => `'${h}'`).join(', ')}]`);
    const deck = JSON.stringify([...START_HEROES]);
    expect(tbl).toContain(`'[${deck},${deck},${deck}]'`);
    expect(tbl).toContain(`rating int not null default ${ECON.eloStart}`);
  });
});

/** SQL 의 soloCoins 식을 그대로 옮긴 것 (정수 나눗셈) — 식이 바뀌면 이 시험도 바꾼다 */
const sqlSoloCoins = (win: boolean, region: number, first: boolean, ns: number, coin: number) => {
  const e = K.econ;
  let c = win ? e.winBase + e.winPerRegion * (region - 1) : e.lose;
  if (win && first) c += e.firstBase + e.firstPerRegion * (region - 1);
  if (win) c += e.newStar * ns;
  return Math.trunc((c * (100 + e.coinUpgradePct * coin)) / 100);
};

describe('SQL 식 = data.ts 함수', () => {
  it('soloCoins', () => {
    for (const win of [true, false]) for (let r = 1; r <= 12; r++) for (const f of [true, false]) for (let ns = 0; ns <= 3; ns++) for (let u = 0; u <= 5; u++)
      expect(sqlSoloCoins(win, r, f, win ? ns : 0, u)).toBe(soloCoins(win, r, f, win ? ns : 0, u));
    expect(sqlFinish).toMatch(/\(c \* \(100 \+ \(e->>'coinUpgradePct'\)::int \* coalesce\(\(ru\.upgrades->>'coin'\)::int, 0\)\)\) \/ 100/);
  });
  it('levelCost · upgradeCost', () => {
    for (let l = 1; l < MAX_HERO_LEVEL; l++) expect(K.econ.levelA * l + K.econ.levelB * l * l).toBe(levelCost(l));
    for (let s = 1; s <= MAX_UPGRADE; s++) expect(K.econ.upgradeStep * s).toBe(upgradeCost(s));
    expect(sqlLevel).toContain("cost := (k#>>'{econ,levelA}')::int * l + (k#>>'{econ,levelB}')::int * l * l;");
    expect(sqlUpgrade).toContain("cost := (k#>>'{econ,upgradeStep}')::int * s;");
  });
  it('game_open:siege 는 닫힌 채로 시작', () => {
    expect(sqlTable).toContain("('game_open:siege', 'false'::jsonb)");
  });
  it('성 필살기 목록 · 무한 방어 엽전 식 · 오늘의 도전 엽전', () => {
    expect(K.skills).toEqual([...SKILL_IDS]);
    expect(sqlSkill).toContain(`check (skill in (${SKILL_IDS.map((s) => `'${s}'`).join(', ')}))`);
    // SQL: least(tk / endlessTicksPerCoin, endlessDailyCap − 오늘 받은 것) — data.ts endlessCoins 와 같은 내림 나눗셈
    expect(sqlSpecial).toContain("c := greatest(0, least(tk / (e->>'endlessTicksPerCoin')::int, (e->>'endlessDailyCap')::int - n));");
    for (const t of [0, 199, 200, 3999, 24000]) expect(Math.trunc(t / K.econ.endlessTicksPerCoin)).toBe(endlessCoins(t, ECON.endlessTicksPerCoin));
    expect(sqlSpecial).toContain("c := (e->>'dailyCoins')::int;");
    // 새 방식은 해피코인 · 미션을 주지 않는다
    const body = /function public\.siege_special_verified\([\s\S]*?end \$\$;/.exec(sqlSpecial)![0];
    expect(body).not.toContain('_grant_sia_coin');
    expect(body).not.toContain('_mission_add');
  });
});
