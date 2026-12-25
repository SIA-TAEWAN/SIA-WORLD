// HAPPY WORLD 업적 · 칭호.
// 업적 조건(통계 키 · 목표)은 서버 한 곳: _ach_defs() (처음 20261207023636_achievements_profile_shop.sql, 최신 정의 20261225041238_hive_achievements.sql).
// 여기는 화면에 보일 이름 · 설명 · 칭호 · 이모지만 (id 는 SQL 과 같아야 한다 — 없으면 화면에서 그 업적을 건너뛴다).
// 서버가 이미 있는 기록 표(출석 · 해피코인 기록 · 게임 기록)에서 계산하므로 게임마다 훅을 넣지 않는다:
//   로비에 들어올 때 checkAchievements() → 새로 깬 업적은 fresh 로 와서 '업적 달성!' 알림을 띄운다.
// 이름 · 설명에는 '시아'를 넣지 않는다 (shared/brand.js 가 게임 이름을 닉네임 이름으로 바꾸는 것과 겹치지 않게).
import { isHidden } from './games.js';
import { supabase } from './supabase.js';

/** id → { emoji, name, desc, title } (title = 그 업적으로 얻는 칭호). game (선택) = 그 게임만의 업적 — 숨긴 게임(games.js hidden)이면 아래에서 목록에서 뺀다 */
const ALL_ACHIEVEMENTS = {
  // 사이트 공통
  days1: { emoji: '🌱', name: '첫 출석', desc: '로비에 처음 들어오기', title: '새내기' },
  days7: { emoji: '📅', name: '일주일 출석', desc: '출석 7일', title: '단골손님' },
  days30: { emoji: '🗓️', name: '한 달 출석', desc: '출석 30일', title: '터줏대감' },
  days100: { emoji: '💯', name: '백일 출석', desc: '출석 100일', title: '백일 개근' },
  streak7: { emoji: '🔥', name: '개근상', desc: '7일 연속 출석', title: '개근왕' },
  coins100: { emoji: '🌟', name: '코인 모으기', desc: '해피코인 100개 받기', title: '코인 모으미' },
  coins1000: { emoji: '💰', name: '코인 부자', desc: '해피코인 1,000개 받기', title: '코인 부자' },
  tried5: { emoji: '🧭', name: '이것저것', desc: '게임 5가지 들어가 보기', title: '호기심쟁이' },
  tried10: { emoji: '🗺️', name: '게임 탐험', desc: '게임 10가지 들어가 보기', title: '게임 탐험가' },
  tried20: { emoji: '🎪', name: '다 해 봤어', desc: '게임 20가지 들어가 보기', title: '만능 재주꾼' },
  plays100: { emoji: '🎮', name: '백 판', desc: '게임 100판 끝내기', title: '열정 게이머' },
  plays1000: { emoji: '🕹️', name: '천 판', desc: '게임 1,000판 끝내기', title: '전설의 게이머' },
  first1: { emoji: '🥇', name: '1등!', desc: '전체랭킹 기준 한 게임에서 1등', title: '챔피언' },
  first3: { emoji: '🏆', name: '3관왕', desc: '세 게임에서 동시에 1등', title: '3관왕' },
  first5: { emoji: '👑', name: '5관왕', desc: '다섯 게임에서 동시에 1등', title: '그랜드 챔피언' },
  shop1: { emoji: '🎀', name: '첫 꾸미기', desc: '꾸미기 상점에서 하나 사기', title: '멋쟁이' },
  shop5: { emoji: '💄', name: '꾸미기 수집', desc: '꾸미기 5개 모으기', title: '패셔니스타' },
  // 게임
  tank_win1: { emoji: '💣', name: '첫 승리', desc: '탱크 대전 1승', title: '신병 포수' },
  tank_win50: { emoji: '🎖️', name: '탱크 50승', desc: '탱크 대전 50승', title: '탱크 장군' },
  matgo10: { emoji: '🎴', name: '맞고 입문', desc: '맞고 10판', title: '화투 새내기', game: 'matgo' },
  matgo100: { emoji: '🌸', name: '맞고 백 판', desc: '맞고 100판', title: '타짜', game: 'matgo' },
  casino10: { emoji: '🎰', name: '카지노 손님', desc: '카지노 10판', title: '카지노 손님', game: 'casino' },
  casino100: { emoji: '🃏', name: '카지노 단골', desc: '카지노 100판', title: '카지노 큰손', game: 'casino' },
  league_win1: { emoji: '🏅', name: '주간리그 우승', desc: '주간리그 1등', title: '주간리그 챔피언' },
  league_top3: { emoji: '🎖️', name: '주간리그 입상', desc: '주간리그 3위 안', title: '리그 입상자' },
  race10: { emoji: '🏁', name: '달리기 시작', desc: '레이스 10번 완주', title: '달리기 선수' },
  race50: { emoji: '👟', name: '레이스 50번', desc: '레이스 50번 완주', title: '마라토너' },
  volley1: { emoji: '🏐', name: '배구 첫 승', desc: '배구 1승', title: '배구 새싹' },
  volley10: { emoji: '🏆', name: '배구 10승', desc: '배구 10승', title: '스파이크 왕' },
  surv1: { emoji: '👹', name: '살아남기', desc: '서바이벌 맵 하나 클리어', title: '생존자' },
  surv4: { emoji: '💪', name: '모든 맵 생존', desc: '서바이벌 맵 4개 모두 클리어', title: '불사신' },
  defense1: { emoji: '🏯', name: '첫 방어', desc: '디펜스 스테이지 1개 클리어', title: '문지기' },
  defense20: { emoji: '🛡️', name: '철벽', desc: '디펜스 스테이지 20개 클리어', title: '철벽 수비' },
  charge1: { emoji: '⚔️', name: '첫 돌격', desc: '돌격대 스테이지 1개 클리어', title: '돌격병' },
  charge10: { emoji: '🚩', name: '돌격 앞으로', desc: '돌격대 스테이지 10개 클리어', title: '돌격 대장' },
  finger1: { emoji: '👆', name: '첫 튕기기', desc: '핑거 스테이지 1개 클리어', title: '튕기기 새싹' },
  finger12: { emoji: '✨', name: '핑거 완주', desc: '핑거 스테이지 12개 클리어', title: '튕기기 달인' },
  twelve10: { emoji: '🗝️', name: '레벨 10', desc: '열두길 레벨 10', title: '길잡이' },
  twelve30: { emoji: '🐉', name: '레벨 30', desc: '열두길 레벨 30', title: '열두길 영웅' },
  tower10: { emoji: '🗼', name: '탑 10층', desc: '탑 10층 오르기', title: '탑 오르미' },
  tower50: { emoji: '🧗', name: '탑 50층', desc: '탑 50층 오르기', title: '구름 위 등반가' },
  tower100: { emoji: '🔮', name: '탑 꼭대기', desc: '탑 100층 오르기', title: '탑의 주인' },
  card1: { emoji: '🃏', name: '첫 클리어', desc: '카드배틀 이야기 모드 한 번 깨기', title: '카드 입문' },
  card5: { emoji: '🎓', name: '숙련 2단계', desc: '카드배틀 숙련 2단계 깨기', title: '카드 마스터' },
  pang10: { emoji: '💖', name: '팡팡 10판', desc: '팡팡 10스테이지 깨기', title: '팡팡 새싹' },
  pang100: { emoji: '💎', name: '팡팡 100판', desc: '팡팡 100스테이지 깨기', title: '팡팡 고수' },
  pang200: { emoji: '🌈', name: '팡팡 완주', desc: '팡팡 200스테이지 깨기', title: '정령의 친구' },
  ace10: { emoji: '✈️', name: '첫 비행', desc: '에이스 10판', title: '비행 소년' },
  ace_rush: { emoji: '🛩️', name: '보스 러시', desc: '에이스 보스 러시 끝까지 깨기', title: '에이스 파일럿' },
  block1000: { emoji: '🧩', name: '블록 1,000점', desc: '블록 1,000점', title: '블록 쌓기' },
  block10000: { emoji: '🧱', name: '블록 10,000점', desc: '블록 10,000점', title: '블록 장인' },
  swipe96: { emoji: '🔢', name: '96 만들기', desc: '스와이프에서 96 만들기', title: '숫자 친구' },
  swipe384: { emoji: '🧮', name: '384 만들기', desc: '스와이프에서 384 만들기', title: '숫자 천재' },
  fruit8: { emoji: '🍎', name: '사과 만들기', desc: '과일에서 사과 만들기', title: '사과 농부' },
  fruit11: { emoji: '🍉', name: '수박 만들기', desc: '과일에서 수박 만들기', title: '수박 장인' },
  box10: { emoji: '📦', name: '상자 10판', desc: '상자 10판 깨기', title: '짐꾼' },
  box100: { emoji: '🚚', name: '상자 100판', desc: '상자 100판 깨기', title: '상자 박사' },
  traffic10: { emoji: '🚦', name: '트래픽 10판', desc: '트래픽 10판 깨기', title: '길 안내원' },
  traffic100: { emoji: '🚓', name: '트래픽 100판', desc: '트래픽 100판 깨기', title: '교통 경찰' },
  wall1: { emoji: '🧱', name: '벽바둑 첫 승', desc: '벽바둑 1승', title: '벽 쌓기' },
  wall10: { emoji: '♟️', name: '벽바둑 10승', desc: '벽바둑 10승', title: '벽바둑 기사' },
  walk10: { emoji: '🚶', name: '산책 10번', desc: '산책 10판', title: '산책 친구' },
  walk50: { emoji: '🌳', name: '산책 50번', desc: '산책 50판', title: '산책 대장' },
  bubble8: { emoji: '🫧', name: '첫 지역', desc: '보글 혼자 8라운드', title: '거품 새싹' },
  bubble48: { emoji: '🌊', name: '보글 48라운드', desc: '보글 혼자 48라운드', title: '거품 대장' },
  war1: { emoji: '🚩', name: '첫 승전', desc: '대전 1:1 1승', title: '소대장' },
  war_hard: { emoji: '🎖️', name: '어려움 승리', desc: '대전 혼자 하기 어려움에서 이기기', title: '명장' },
  dungeon3: { emoji: '🗡️', name: '던전 3장', desc: '던전 혼자 3장까지', title: '모험가' },
  dungeon8: { emoji: '🏰', name: '던전 끝', desc: '던전 혼자 8장까지', title: '던전 정복자' },
  village10: { emoji: '🏡', name: '마을 10레벨', desc: '마을 레벨 10', title: '이장님' },
  village20: { emoji: '🏘️', name: '마을 20레벨', desc: '마을 레벨 20', title: '마을 시장' },
  nyang7: { emoji: '🐱', name: '집사 일주일', desc: '고양이 7일 돌보기', title: '초보 집사' },
  nyang30: { emoji: '🐈', name: '집사 한 달', desc: '고양이 30일 돌보기', title: '베테랑 집사' },
  ov10: { emoji: '🏗️', name: '빌리지 개척', desc: '오픈빌리지 10번 정산', title: '개척자' },
  hive10: { emoji: '🐝', name: '벌집 10판', desc: '벌집 10판 깨기', title: '벌집 새싹' },
  hive60: { emoji: '🍯', name: '벌집 60판', desc: '벌집 60판 깨기', title: '벌집 전술가' },
  hive120: { emoji: '🏵️', name: '벌집 120판', desc: '벌집 120판 깨기', title: '벌집 정복자' },
};

/** 칭호 글자 (업적 id → 칭호). 모르는 id 면 '' */
/**
 * 화면에 보이는 업적: 숨긴 게임(맞고 · 카지노)만의 업적은 뺀다 — 목록 · 진행도 · 달성 알림 · 친구 소식에 나오지 않는다.
 * 서버의 달성 기록(user_achievements)은 그대로 남아, 숨김을 풀면 다시 보인다.
 * @type {Record<string, { emoji: string, name: string, desc: string, title: string, game?: string }>}
 */
export const ACHIEVEMENTS = Object.fromEntries(Object.entries(ALL_ACHIEVEMENTS).filter(([, a]) => !('game' in a && isHidden(a.game))));

/** 빠진 업적의 칭호: 목록에는 안 보이지만 이미 단 칭호는 그대로 보인다 (백발백중은 2026-12-07 에 뺐다. 숨긴 게임의 업적 칭호도 같다) */
const RETIRED_TITLES = /** @type {Record<string, string>} */ ({
  target1000: '명사수',
  ...Object.fromEntries(Object.entries(ALL_ACHIEVEMENTS).filter(([id]) => !(id in ACHIEVEMENTS)).map(([id, a]) => [id, a.title])),
});
export const titleOf = (id) => (id && (ACHIEVEMENTS[id]?.title ?? RETIRED_TITLES[id])) || '';

/**
 * 게임별 기록 (프로필 '기록' 칸): 통계 키 → { game, label, fmt }. 통계는 서버 _ach_stats 와 같은 키.
 * game 은 shared/games.js 의 id (게임 이름은 games.js 에서 — brand.js 가 내 닉네임 이름으로 바꾼다)
 * 주간리그 우승 수(league_wins: 퍼즐 + 예전 카지노 리그)는 게임 하나의 것이 아니라 프로필 위쪽 칸에 따로 보인다 (profile.js)
 */
const n = (v) => Number(v).toLocaleString('ko-KR');
export const RECORDS = /** @type {[string, string, string, (v: number) => string][]} */ ([
  ['tank_wins', 'tank', '💣 대전', (v) => `${n(v)}승`],
  ['race_best_ms', 'race', '🏁 최고 기록', (v) => `${(v / 1000).toFixed(2)}초`],
  ['volley_wins', 'volleyball', '🏐 승수', (v) => `${n(v)}승`],
  ['survival_maps', 'survival', '👹 클리어한 맵', (v) => `${v}/4`],
  ['defense_stars', 'defense', '⭐ 별', (v) => n(v)],
  ['defense_cleared', 'defense', '🏯 클리어', (v) => `${n(v)}스테이지`],
  ['charge_stars', 'charge', '⭐ 별', (v) => n(v)],
  ['charge_cleared', 'charge', '⚔️ 클리어', (v) => `${n(v)}스테이지`],
  ['finger_stars', 'finger', '⭐ 별', (v) => n(v)],
  ['finger_cleared', 'finger', '👆 클리어', (v) => `${n(v)}스테이지`],
  ['twelve_level', 'twelve', '🗝️ 레벨', (v) => `Lv ${v}`],
  ['tower_floor', 'tower', '🗼 최고 층', (v) => `${n(v)}층`],
  ['card_mastery', 'card', '🎓 숙련', (v) => `${v}단계`],
  ['card_clears', 'card', '🃏 깬 횟수', (v) => `${n(v)}번`],
  ['pang_cleared', 'pang', '💖 깬 스테이지', (v) => n(v)],
  ['pang_stars', 'pang', '⭐ 별', (v) => n(v)],
  ['ace_best', 'ace', '✈️ 아케이드 보통', (v) => `${n(v)}점`],
  ['block_best', 'block', '🧩 최고 점수', (v) => `${n(v)}점`],
  ['swipe_best', 'swipe', '🔢 최고 점수', (v) => `${n(v)}점`],
  ['swipe_tile', 'swipe', '🧮 가장 큰 숫자', (v) => n(v)],
  ['fruit_best', 'fruit', '🍉 최고 점수', (v) => `${n(v)}점`],
  ['box_cleared', 'box', '📦 깬 판', (v) => n(v)],
  ['traffic_cleared', 'traffic', '🚦 깬 판', (v) => n(v)],
  ['hive_cleared', 'hive', '🐝 깬 판', (v) => n(v)],
  ['wall_wins', 'wall', '🧱 승수', (v) => `${n(v)}승`],
  ['walk_total', 'walk', '🚶 모험 총점', (v) => `${n(v)}점`],
  ['bubble_best', 'bubble', '🫧 최고 점수', (v) => `${n(v)}점`],
  ['bubble_round', 'bubble', '🌊 라운드', (v) => n(v)],
  ['war_pvp', 'war', '🚩 1:1 승수', (v) => `${n(v)}승`],
  ['dungeon_best', 'dungeon', '🗡️ 최고 점수', (v) => `${n(v)}점`],
  ['dungeon_chapter', 'dungeon', '🏰 도달', (v) => `${v}장`],
  ['village_level', 'village', '🏡 마을 레벨', (v) => `Lv ${v}`],
  ['village_prosperity', 'village', '✨ 번영도', (v) => n(v)],
  ['nyang_days', 'nyang', '🐱 돌본 날', (v) => `${n(v)}일`],
  ['ov_dev', 'openvillage', '🏗️ 발전도', (v) => n(v)],
]).map(([key, game, label, fmt]) => ({ key, game, label, fmt }));

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || fn);
  return data;
}

/**
 * 업적 확인 (로비에 들어올 때). 새로 깬 업적은 서버가 적어 두고 fresh 로 돌려준다.
 * → { fresh: [id], list: [{ id, game, have, need, at }], title, stats, skipped }
 * 서버는 마지막으로 센 지 10분 안이고 그 뒤 내 새 활동(판 · 게임 입장 · 출석 · 상점 · 보상)이 없으면 세지 않는다
 * (skipped: true, fresh · list · stats 는 비어 있다 — 20261207025351_weekend_ach_checks.sql).
 */
export async function checkAchievements() {
  const r = await rpc('check_achievements');
  return {
    fresh: Array.isArray(r?.fresh) ? r.fresh.filter((id) => ACHIEVEMENTS[id]) : [],
    list: Array.isArray(r?.list) ? r.list.filter((a) => ACHIEVEMENTS[a.id]) : [],
    title: typeof r?.title === 'string' ? r.title : null,
    stats: r?.stats && typeof r.stats === 'object' ? r.stats : {},
    skipped: r?.skipped === true,
  };
}

/** 칭호 달기 (깬 업적 id, null 이면 떼기) → 단 칭호 id | null */
export const setTitle = (id) => rpc('set_title', { p_ach: id ?? null });

/** 프로필 대표 캐릭터 바꾸기 (십이지 12 + 열어 둔 고양이) */
export const setProfileCharacter = (id) => rpc('set_profile_character', { p_id: id });
