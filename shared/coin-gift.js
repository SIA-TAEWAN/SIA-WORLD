// 관리자가 보낸 해피코인 알림: SQL 20261217082758_admin_coin_gift.sql — coin_gift_notices() 가 아직 안 본 선물을 돌려주고
// 본 것으로 적는다 (한 번만 보인다). 로비는 shared/rewards.js 가 이 모듈로 알림을 붙인다.
import { supabase } from './supabase.js';

/** 아직 안 본 선물 [{ coins, memo }]. 못 읽으면 [] */
export async function loadCoinGiftNotices() {
  try {
    const { data, error } = await supabase.rpc('coin_gift_notices');
    return !error && Array.isArray(data) ? data.filter((r) => r && Number(r.coins) > 0) : [];
  } catch {
    return [];
  }
}

/** 알림 한 줄 (로비 .notice 모양). 메모는 관리자가 쓴 글이라 글자로만 넣는다 */
export function coinGiftNotice(r) {
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  div.setAttribute('data-nobrand', '');
  div.append(`🎁 운영자가 해피코인 ${Number(r.coins)}개를 보냈어요`);
  const memo = typeof r.memo === 'string' ? r.memo.trim() : '';
  if (memo) {
    const small = document.createElement('small');
    small.textContent = memo;
    div.append(small);
  }
  return div;
}
