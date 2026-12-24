// 로비의 해피코인 보상 자리: 주말 이벤트 배너(shared/weekend.js) + 카지노 주간리그 배너 · 상금 알림(shared/league.js —
// 본 로비에서는 league.js 의 LEAGUE_SHOWN 이 false 라 배너 · 알림 · 관리자 줄이 비어 있다. 카드 페이지 cards/ 가 league.js 로 직접 그린다)
// + 퍼즐 주간리그 배너 · 상금 알림(shared/puzzle-league.js)
// + 오늘의 도전 1위 보상 알림(shared/daily-top.js).
// 출석 카드는 지갑과 같이 받으므로 로비가 shared/attendance.js 로 따로 그린다.
// index.html 은 출석(claim_attendance)이 끝난 뒤 mountRewards 를 부른다 — 주말 보상이 돌려주는 해피코인 수가 출석 코인까지 들어간 값이 되게.
// 로비를 다시 보일 때마다 다시 불러도 된다 (앞의 것을 지우고 새로 그린다).
import { mountCommunityEvent } from './community-event.js';
import { localDailyDay } from './daily.js';
import { mountDuel } from './duel.js';
import { dailyTopNotice, loadDailyTopNotices } from './daily-top.js';
import { coinGiftNotice, loadCoinGiftNotices } from './coin-gift.js';
import { leagueBanner, leagueNotice, loadLeague, loadLeagueNotices, mountLeagueAdmin } from './league.js';
import { loadPuzzleLeague, loadPuzzleLeagueNotices, mountPuzzleLeagueAdmin, puzzleLeagueBanner, puzzleLeagueNotice } from './puzzle-league.js';
import { loadWeekend, mountWeekendAdmin, weekendBanner } from './weekend.js';

let seq = 0;
let timer = 0;
/** 서버가 본 것으로 적고 돌려준 주간리그 상금 알림 (사람 id → 목록). 1위 보상 알림과 같은 까닭으로 모아 둔다 */
const keptLeague = new Map();
/** 퍼즐 주간리그 상금 알림 (같은 까닭으로 모아 둔다) */
const keptPuzzle = new Map();
/** 관리자 자리 안의 칸 셋 (주말 이벤트 · 카지노 주간리그 · 퍼즐 주간리그). 각 모듈이 자기 칸을 비우고 다시 그린다 */
function adminParts(adminSlot) {
  if (!adminSlot) return [null, null, null];
  let wk = adminSlot.querySelector(':scope > [data-admin="weekend"]');
  let lg = adminSlot.querySelector(':scope > [data-admin="league"]');
  let pl = adminSlot.querySelector(':scope > [data-admin="pleague"]');
  if (!wk || !lg || !pl) {
    wk = document.createElement('div');
    lg = document.createElement('div');
    pl = document.createElement('div');
    wk.dataset.admin = 'weekend';
    lg.dataset.admin = 'league';
    pl.dataset.admin = 'pleague';
    adminSlot.replaceChildren(wk, lg, pl);
  }
  return [wk, lg, pl];
}
/**
 * 서버가 '본 것' 으로 적고 돌려준 1위 보상 알림 (사람 id → 목록). 다시 그릴 때(bfcache 복귀 · 응답이 늦어 버린 경우)도
 * 이 페이지에 있는 동안은 계속 보이게 여기 모아 둔다 — 서버는 한 번만 돌려주므로 버리면 다시 볼 수 없다.
 */
const kept = new Map();
/** 아직 화면에 남겨 둘 관리자 선물 알림 (계정마다. 서버는 한 번만 준다) */
const keptGifts = new Map();

/** 보상 자리를 비운다 (로그아웃 등) */
export function clearRewards(slot, adminSlot, noticeSlot, duelSlot) {
  seq++;
  clearInterval(timer);
  timer = 0;
  slot?.replaceChildren();
  adminSlot?.replaceChildren();
  noticeSlot?.replaceChildren();
  duelSlot?.replaceChildren();
}

/**
 * slot: 이벤트 · 리그 배너를 넣을 자리 (로비의 '이벤트·출석' 칸), noticeSlot: 한 번만 오는 알림 자리 (접지 않고 늘 보인다),
 * duelSlot: 도전장 카드 자리 ('친구' 칸), adminSlot: 관리자 설정 줄을 넣을 자리 (관리자만),
 * user: { userId, isAdmin }, onCoins(n): 보상을 받아 해피코인이 바뀌었을 때 (로비 지갑 숫자 고치기)
 */
export async function mountRewards({ slot, noticeSlot, duelSlot, adminSlot, user, onCoins }) {
  clearRewards(slot, adminSlot, noticeSlot, duelSlot);
  const my = seq;
  const current = () => my === seq;
  const community = mountCommunityEvent({ isCurrent: current, onCoins }); // 함께 이벤트 카드 (shared/community-event.js)
  const [wkAdmin, lgAdmin, plAdmin] = adminParts(adminSlot);
  void mountWeekendAdmin(wkAdmin, !!user?.isAdmin, current);
  void mountLeagueAdmin(lgAdmin, !!user?.isAdmin, current);
  void mountPuzzleLeagueAdmin(plAdmin, !!user?.isAdmin, current);
  const key = user?.userId ?? '';
  const [ev, fresh, lg, lgFresh, pl, plFresh, giftFresh] = await Promise.all([
    loadWeekend(), loadDailyTopNotices(), loadLeague(), loadLeagueNotices(), loadPuzzleLeague(), loadPuzzleLeagueNotices(),
    user ? loadCoinGiftNotices() : [],
  ]);
  const gifts = [...(keptGifts.get(key) ?? []), ...giftFresh]; // 관리자가 보낸 해피코인 (shared/coin-gift.js)
  if (key) keptGifts.set(key, gifts);
  const notes = [...(kept.get(key) ?? []), ...fresh];
  if (key) kept.set(key, notes);
  const lgNotes = [...(keptLeague.get(key) ?? []), ...lgFresh];
  if (key) keptLeague.set(key, lgNotes);
  const plNotes = [...(keptPuzzle.get(key) ?? []), ...plFresh];
  if (key) keptPuzzle.set(key, plNotes);
  if (!current() || !slot) return;
  const today = localDailyDay();
  const banner = weekendBanner(ev, { isAdmin: !!user?.isAdmin });
  const league = leagueBanner(lg, { isAdmin: !!user?.isAdmin });
  const puzzle = puzzleLeagueBanner(pl, { isAdmin: !!user?.isAdmin });
  noticeSlot?.replaceChildren(
    ...gifts.map((r) => coinGiftNotice(r)),
    ...lgNotes.map((r) => leagueNotice(r)),
    ...plNotes.map((r) => puzzleLeagueNotice(r)),
    ...notes.map((r) => dailyTopNotice(r, today)),
  );
  slot.replaceChildren(
    community,
    ...(banner ? [banner.el] : []),
    ...(league ? [league.el] : []),
    ...(puzzle ? [puzzle.el] : []),
  );
  void mountDuel(duelSlot, { user, current, noticeSlot }); // 도전장 카드 · 결과 알림 (shared/duel.js)
  // 1분마다 남은 시간을 고친다. 주말 · 리그 주가 끝나면 배너는 스스로 거두고(tick() = false), 다 없으면 멈춘다
  if (banner || league || puzzle) {
    let week = banner;
    let lg = league;
    let pz = puzzle;
    timer = window.setInterval(() => {
      if (week && !week.tick()) week = null;
      if (lg && !lg.tick()) lg = null;
      if (pz && !pz.tick()) pz = null;
      if (!week && !lg && !pz) { clearInterval(timer); timer = 0; }
    }, 60_000);
  }
  // 주말 보상을 방금 받았으면 지갑 숫자를 서버 값으로 (1위 보상은 밤사이 이미 지갑에 들어가 있다)
  if (ev?.granted === true && Number.isFinite(Number(ev.siaCoins))) onCoins?.(Number(ev.siaCoins));
}
