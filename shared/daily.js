// 오늘의 도전 공통 (레이스·서바이벌·돌격대·핑거·디펜스·카드배틀·블록·스와이프·과일·에이스·산책) — SQL 082_daily.sql (+ 20261207020549_daily_more_games.sql, 에이스·산책은 _daily_games 를 다시 정의한 마이그레이션)
// 하루가 끝나면 그날 1위에게 해피코인 50개 — 화면에 보이는 도전(지금은 레이스, SQL _daily_top_games)만, 3명 이상 겨룬 날만
//   (20261217031117_coin_economy_limits.sql). DAILY_ON 을 켜면 _daily_top_games 도 같이 넓힌다. (20261207020550_daily_top_reward.sql, 로비 알림 shared/daily-top.js)
// 날짜는 서버(한국 시간)에서 받고, 그날의 조건은 날짜 문자열에서 모든 기기가 똑같이 만든다.
// 게임 코드는 런타임 import 로 쓴다: import(new URL('shared/daily.js', root()).href)
import { supabase } from './supabase.js';

/**
 * 오늘의 도전을 화면에 보일지 (2026-12-10 사장님: 하는 사람이 거의 없어 숨김 — 서버 · 기록은 그대로).
 * 다시 켜려면: 여기를 true 로 + shared/theme.css 의 `.daily-entry { display: none }` 한 줄 지우기
 *   + 새 마이그레이션에서 SQL `_daily_top_games()` 를 `_daily_games()` 로 (숨긴 동안은 레이스만 1위 보상을 준다).
 * 시아레이스는 오늘의 도전이 게임 그 자체라 숨기지 않는다 (랭킹 창도 레이스 탭만 보인다).
 */
export const DAILY_ON = false;

export const DAILY_GAMES = ['running', 'survival', 'charge', 'finger', 'defense', 'card', 'block', 'swipe', 'fruit', 'ace', 'walk'];

/** 기기 시계로 만든 한국 날짜 'YYYY-MM-DD' (서버를 못 부를 때만) */
export function localDailyDay(now = Date.now()) {
  const d = new Date(now + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

const TODAY_TIMEOUT_MS = 5000;

/** 서버 기준 오늘 'YYYY-MM-DD'. 5초 안에 못 받거나 실패하면 null. */
export async function dailyTodayStrict() {
  try {
    const call = supabase.rpc('daily_today').then(({ data, error }) => (error || typeof data !== 'string' ? null : data));
    const late = new Promise((done) => setTimeout(() => done(null), TODAY_TIMEOUT_MS));
    return await Promise.race([call, late]);
  } catch {
    return null;
  }
}

/** 서버 기준 오늘 'YYYY-MM-DD'. 실패하면 기기 시계로 (기록이 서버로 가는 판에는 dailyTodayStrict 를 쓸 것). */
export async function dailyToday() {
  return (await dailyTodayStrict()) ?? localDailyDay();
}

/** 32비트 시드 (FNV-1a). 같은 게임·날짜·소금이면 어느 기기에서나 같은 값. */
export function dailySeed(game, day, salt = '') {
  const s = `${game}:${day}:${salt}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 목록에서 그날 하나 고르기 (시드로) */
export function dailyPick(list, game, day, salt = 'pick') {
  if (!list.length) return undefined;
  return list[dailySeed(game, day, salt) % list.length];
}

/**
 * 그날 순위: { day, today, top: [{place, nickname, score, detail, me}], mine: {place, score, detail, plays} | null, total }
 * 실패하면 null.
 */
export async function loadDailyRanking(game, day = null) {
  try {
    const { data, error } = await supabase.rpc('daily_ranking', { p_game: game, p_day: day });
    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
}
