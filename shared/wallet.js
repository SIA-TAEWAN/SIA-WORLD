// HAPPY WORLD 지갑: 카지노 칩 · 맞고 냥.
// 잔액은 서버 함수만 바꾼다. 여기서는 조회와 출석·충전 요청만 한다.
import { isHidden } from './games.js';
import { supabase } from './supabase.js';

export const START_AMOUNT = 10000;
export const REFILL_TO = 10000;
/** 무료 충전 한 번에 더해 주는 금액 */
export const REFILL_AMOUNT = 30000;
/** 하루 무료 충전 횟수 (SQL 20261223080043_refill_5_per_day.sql 과 같다) */
export const REFILLS_PER_DAY = 5;
export const BASE_UNITS = [100, 500, 1000];
export const CURRENCY_NAME = { chips: '칩', nyang: '냥' };
/** 칩 · 냥을 로비에 적어도 되나: 맞고 · 카지노가 둘 다 숨긴 게임(games.js hidden)이면 아니다 (지갑 값 · 출석 지급은 서버에 그대로) */
export const CARD_MONEY_SHOWN = !isHidden('casino') || !isHidden('matgo');

/** 방 최소 입장 금액 = 기본 단위 × 50 */
export const minEntry = (baseUnit) => baseUnit * 50;

export class WalletError extends Error {}

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (/need login/.test(error.message)) throw new WalletError('로그인이 필요해요');
    throw new WalletError('서버와 통신하지 못했어요. 잠시 후 다시 시도해 주세요');
  }
  return data;
}

/**
 * 지갑 확인(없으면 10,000 / 10,000으로 생성)
 * → { chips, nyang, siaCoins, streak, chipsRefillsLeft, nyangRefillsLeft, refillUnlimited }
 *   refillUnlimited: 관리자면 true (무료 충전 횟수 제한 없음, 108_admin_refill.sql)
 *   siaCoins: 해피코인 (게임 한 판을 정상적으로 끝낼 때마다 서버가 1개씩 준다. 033_sia_coin.sql)
 */
export const ensureWallet = () => call('ensure_wallet');

/**
 * 출석 (한국 시간으로 오늘 처음이면 해피코인 10개 + 연속 7일마다 100개, 칩·냥 각 +30,000 — 가입한 날은 칩·냥 빼고). 지갑이 없으면 만든다.
 * 이어서 온 날을 센다 (어제도 받았으면 +1, 아니면 1). SQL 20261207020547_attendance_coins.sql
 * → { granted, siaDaily, siaBonus, siaGot, streak, chips, nyang, siaCoins, chipsRefillsLeft, nyangRefillsLeft }
 *   granted: 칩·냥을 받았나, siaDaily: 오늘 받은 기본 해피코인(10, 이미 받았으면 0), siaBonus: 연속 보너스, siaGot: 둘의 합
 * 로비의 출석 카드는 shared/attendance.js
 */
export const claimAttendance = () => call('claim_attendance');

/**
 * 내 새 계정 보상 잠금 (SQL my_reward_lock): 잠겨 있으면 { plays, needPlays, needDays, unlockAt }, 아니면 null.
 * 로비 🌟 해피코인 칸의 안내 글은 shared/attendance.js rewardLockNotice
 */
export const myRewardLock = () => call('my_reward_lock');

/** 출석하는 날마다 주는 해피코인 (SQL _attendance_daily_coins 와 같다) */
export const ATTEND_DAILY_COINS = 10;
/** 연속 출석 7일째 · 14일째 … 에 더 주는 해피코인 */
export const ATTEND_WEEK_BONUS = 100;

/** 연속 출석 보너스 해피코인: 7일째와 그 뒤 7일마다 100개 (SQL _attendance_bonus 와 같다) */
export function attendanceBonus(streak) {
  const n = Math.floor(Number(streak));
  if (!(n > 0)) return 0;
  return n % 7 === 0 ? ATTEND_WEEK_BONUS : 0;
}

/** 다음 보너스: { days: 며칠 더 오면, coins: 몇 개 } (오늘 받은 것은 빼고 그다음 것) */
export function nextAttendanceBonus(streak) {
  const n = Math.max(0, Math.floor(Number(streak)) || 0);
  for (let d = 1; d <= 7; d++) {
    const coins = attendanceBonus(n + d);
    if (coins > 0) return { days: d, coins };
  }
  return { days: 7, coins: ATTEND_WEEK_BONUS };
}

/**
 * 출석 카드 아래 줄: '🔥 연속 7일째 · 🎁 7일 연속 보너스 +100' / '🔥 연속 4일째 · 3일 더 오면 +100'
 * 연속 일수를 모르면(예전 서버 응답) 빈 글자.
 */
export function attendanceStreakText(w) {
  const n = Math.floor(Number(w?.streak));
  if (!(n > 0)) return '';
  const got = Math.floor(Number(w?.siaBonus)) || 0;
  if (got > 0) return `🔥 연속 ${n}일째 · 🎁 7일 연속 보너스 +${got}`;
  const next = nextAttendanceBonus(n);
  return `🔥 연속 ${n}일째 · ${next.days === 1 ? '내일도 오면' : `${next.days}일 더 오면`} 보너스 +${next.coins}`;
}

/** 무료 충전 버튼을 켤지: 잔액이 최소 입장 금액보다 적고, 채우면 늘어나고, 오늘 횟수가 남았을 때 (관리자는 횟수 제한 없음, 108) */
export function canRefill(wallet, currency, baseUnit) {
  const bal = wallet?.[currency] ?? 0;
  const left = wallet?.[`${currency}RefillsLeft`] ?? 0;
  return bal < minEntry(baseUnit) && bal < REFILL_TO && (left > 0 || wallet?.refillUnlimited === true);
}

/**
 * 무료 충전 (하루 5번, 지금 금액에 30,000을 더함 — 20261223080043_refill_5_per_day.sql)
 * → { ok, reason?: 'enough' | 'limit', chips, nyang, ... }
 */
export const refill = (currency, baseUnit) => call('refill', { p_currency: currency, p_min_required: minEntry(baseUnit) });

/** 랭킹 종류: 단위와 등급 기준 (이 값 이하는 구름) */
export const RANKINGS = {
  casino: { label: '🪙 카지노', unit: '칩', base: START_AMOUNT, note: '보유 칩 순' },
  matgo: { label: '💰 맞고 · 고스톱', unit: '냥', base: START_AMOUNT, note: '보유 냥 순' },
  tank: { label: '💣 탱크', unit: '승', base: 0, note: '대전 승수 순 · AI 보통·어려움 포함 (같으면 승률이 높은 사람이 위)', cloud: '1승도 없으면 구름' },
};

/** 승률 (0~1). 한 판도 안 했으면 0 */
export const winRate = (wins, losses) => (wins + losses > 0 ? wins / (wins + losses) : 0);

/**
 * 시아탱크 대전 랭킹: 승수 많은 순 → 승률 높은 순 → 패가 적은 순.
 * amount는 줄 세우기용 값(승수 + 승률의 절반: 승수가 같으면 승률로 갈리고, 둘 다 같으면 같은 순위), text는 화면에 보일 글자.
 */
async function tankWinRanking(limit) {
  const { data, error } = await supabase
    .from('tank_points_ranking') // 관리자 뺀 뷰 (20261210133708_ranking_no_admin.sql)
    .select('user_id,legacy_id,wins,losses,nickname')
    .order('wins', { ascending: false })
    .order('losses', { ascending: true })
    .limit(Math.max(limit, 1000));
  if (error) throw new WalletError('랭킹을 불러오지 못했어요');
  return (data ?? [])
    .map((r) => {
      const wins = Number(r.wins) || 0;
      const losses = Number(r.losses) || 0;
      return {
        key: r.user_id ?? `legacy:${r.legacy_id}`,
        nickname: r.nickname ?? r.legacy_id ?? '?',
        wins,
        losses,
        amount: wins + winRate(wins, losses) / 2,
        text: `${wins}승 ${losses}패`,
      };
    })
    .sort((a, b) => b.amount - a.amount || a.losses - b.losses);
}

/** 시아탱크 랭킹 (대전 승패 / 백발백중): 가입자는 닉네임, 아직 이어받지 않은 예전 기록은 예전 ID */
async function tankRanking(kind, limit) {
  if (kind !== 'target') return tankWinRanking(limit);
  const table = 'tank_target_ranking'; // 관리자 뺀 뷰
  const col = 'best';
  const { data, error } = await supabase
    .from(table)
    .select(`user_id,legacy_id,${col},nickname`)
    .order(col, { ascending: false })
    .limit(limit);
  if (error) throw new WalletError('랭킹을 불러오지 못했어요');
  return (data ?? []).map((r) => ({
    key: r.user_id ?? `legacy:${r.legacy_id}`,
    nickname: r.nickname ?? r.legacy_id ?? '?',
    amount: Number(r[col]),
  }));
}

/**
 * 랭킹: game = 'casino'(칩) | 'matgo'(냥) | 'tank'(시아탱크 대전 승패) | 'target'(백발백중 최고 점수)
 * → [{ key: userId, nickname, amount, text? }] 높은 순 (text가 있으면 금액 대신 그 글자를 보여 준다)
 */
export async function getRanking(game, limit = 500) {
  if (game === 'tank' || game === 'target') return tankRanking(game, limit);
  const view = game === 'matgo' ? 'matgo_ranking' : 'casino_ranking';
  const { data, error } = await supabase.from(view).select('user_id,nickname,amount').order('amount', { ascending: false }).limit(limit);
  if (error) throw new WalletError('랭킹을 불러오지 못했어요');
  return (data ?? []).map((r) => ({ key: r.user_id, nickname: r.nickname, amount: Number(r.amount) }));
}

export const formatAmount = (n) => Number(n ?? 0).toLocaleString('ko-KR');
