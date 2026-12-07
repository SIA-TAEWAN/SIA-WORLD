// 오늘의 도전 1위 보상 알림: 하루가 끝나면(00:10 KST, pg_cron) 게임마다 그날 1위에게 시아코인 50개.
// SQL 20261207020550_daily_top_reward.sql — daily_top_notices() 가 아직 안 본 보상을 돌려주고 본 것으로 적는다 (한 번만 보인다).
// 로비는 shared/rewards.js 가 이 모듈로 알림을 붙인다.
import { supabase } from './supabase.js';
import { GAMES } from './games.js';

/** 1위 보상 (SQL _daily_top_coins 와 같다) */
export const DAILY_TOP_COINS = 50;

/** 오늘의 도전 게임 이름(daily.js DAILY_GAMES) → games.js 의 게임 id (다른 것만) */
const DAILY_TO_GAME = { running: 'race' };

/** 오늘의 도전 게임 이름의 게임 (games.js 항목) */
export const dailyGame = (daily) => GAMES.find((g) => g.id === (DAILY_TO_GAME[daily] ?? daily)) ?? null;

/** 아직 안 본 1위 보상 [{ game, day, coins, score }]. 못 읽으면 [] */
export async function loadDailyTopNotices() {
  try {
    const { data, error } = await supabase.rpc('daily_top_notices');
    return !error && Array.isArray(data) ? data.filter((r) => r && typeof r.game === 'string' && typeof r.day === 'string') : [];
  } catch {
    return [];
  }
}

/** '어제' · '12월 5일' (today = 'YYYY-MM-DD' 한국 날짜) */
export function dayWord(day, today) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  if (typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today)) {
    const [y, m, d] = today.split('-').map(Number);
    if (new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10) === day) return '어제';
  }
  return `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
}

/** 알림 한 줄 (로비 .notice 모양). 게임 이름은 그냥 글자로 (shared/brand.js 가 닉네임으로 바꾼다) */
export function dailyTopNotice(r, today) {
  const g = dailyGame(r.game);
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  div.append(`🏆 ${dayWord(r.day, today)} ${g?.name ?? r.game} 오늘의 도전 1위!`);
  const small = document.createElement('small');
  small.textContent = `🌟 1위 보상 시아코인 +${Number(r.coins) || DAILY_TOP_COINS}`;
  div.append(small);
  return div;
}
