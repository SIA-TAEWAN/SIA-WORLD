/**
 * 이웃집 구경 · 칭찬 (서버: supabase/migrations/135_nyang_visit.sql 의 nyang_visit · nyang_praise · nyang_praise_inbox · nyang_praise_seen).
 * 화면 없이 돌릴 수 있는 것만: 구경하는 집의 모습 · 칭찬 규칙 · 받은 칭찬 목록 · 알림 글.
 * 테스트 모드(api.ts 의 로컬)와 PGlite 대조(scripts/pg-expect.ts)가 같은 함수를 쓴다. 시각은 nyang 의 다른 값처럼 초.
 */
import { BASE_STYLE, CONST, kstDay, type ColorId, type PersonalityId } from '../data/balance';
import { RuleError, layoutItems, type Cat, type NyangState, type Placed } from './rules';

/** 하루(한국 날짜)에 할 수 있는 칭찬 수 (SQL 의 _nyang_praise_per_day) · 받은 칭찬 목록에 보이는 수 */
export const PRAISE_PER_DAY = 5;
export const PRAISE_LIST_MAX = 20;

export interface HomeCat {
  slot: number;
  name: string;
  color: ColorId;
  pattern: string | null;
  personality: PersonalityId;
  love: number;
}
export interface HomeLayout {
  items: Placed[];
  wall: string;
  floor: string;
  window: string;
  vase: string | null;
}
/** 구경하는 집 (nyang_visit 의 답) */
export interface Home {
  userId: string;
  nickname: string;
  /** 내 집 (칭찬할 수 없다) */
  mine: boolean;
  /** 오늘 내가 이 집을 칭찬했는지 · 오늘 남은 칭찬 · 이 집이 받은 칭찬 수 */
  praised: boolean;
  praiseLeft: number;
  praiseCount: number;
  layout: HomeLayout;
  cats: HomeCat[];
}
/** 칭찬 한 번 (from 이 to 의 집을 day 날 at 에) */
export interface PraiseRec {
  from: string;
  to: string;
  day: number;
  at: number;
}

/** 집의 모습: 거실 배치 · 고양이 (엽전 · 보관함 · 정원 · 돌보기 기록은 빼고) */
export function homeLook(s: NyangState): { layout: HomeLayout; cats: HomeCat[] } {
  const p = s.profile;
  return {
    layout: {
      items: layoutItems(p).map((i) => (i.flip ? { id: i.id, x: i.x, y: i.y, flip: true } : { id: i.id, x: i.x, y: i.y })),
      wall: p.layout.wall ?? BASE_STYLE.wall, floor: p.layout.floor ?? BASE_STYLE.floor, window: p.layout.window ?? BASE_STYLE.window,
      vase: p.layout.vase ?? null,
    },
    cats: [...s.cats].sort((a, b) => a.slot - b.slot).map((c) => ({ slot: c.slot, name: c.name, color: c.color, pattern: c.pattern, personality: c.personality, love: c.love })),
  };
}

/** 칭찬 정보: 오늘 내가 이 집을 칭찬했는지 · 오늘 남은 칭찬 · 이 집이 받은 칭찬 수 */
export function praiseInfo(log: readonly PraiseRec[], me: string, owner: string, t: number) {
  const day = kstDay(t);
  return {
    praised: log.some((x) => x.from === me && x.to === owner && x.day === day),
    praiseLeft: Math.max(0, PRAISE_PER_DAY - log.filter((x) => x.from === me && x.day === day).length),
    praiseCount: log.filter((x) => x.to === owner).length,
  };
}

/** 구경하는 집 한 채 (고양이가 없으면 'no home') */
export function homeOf(s: NyangState | null, owner: string, nickname: string, me: string, log: readonly PraiseRec[], t: number): Home {
  if (!s || !s.cats.length) throw new RuleError('no home');
  return { userId: owner, nickname, mine: owner === me, ...praiseInfo(log, me, owner, t), ...homeLook(s) };
}

/** 칭찬하기: 거절 순서는 SQL 과 같다 ('self' → 'no home' → 'already praised' → 'praise limit'). 새 기록을 돌려준다 */
export function givePraise(log: readonly PraiseRec[], me: string, to: string, hasHome: boolean, t: number): PraiseRec[] {
  if (to === me) throw new RuleError('self');
  if (!hasHome) throw new RuleError('no home');
  const day = kstDay(t);
  if (log.some((x) => x.from === me && x.to === to && x.day === day)) throw new RuleError('already praised');
  if (log.filter((x) => x.from === me && x.day === day).length >= PRAISE_PER_DAY) throw new RuleError('praise limit');
  return [...log, { from: me, to, day, at: t }];
}

export interface PraiseRow {
  /** 칭찬한 사람 (그 집으로 구경 간다) */
  userId: string;
  nickname: string;
  /** 칭찬한 서버 시각 (초) */
  at: number;
  /** 마지막으로 본 뒤에 받은 것 */
  fresh: boolean;
}
export interface PraiseInbox {
  /** 이 목록을 만든 서버 시각 (초). "다 봤음"을 보낼 때 그대로 돌려준다 */
  now: number;
  seenAt: number;
  /** 새로 받은 칭찬 수 · 새로 칭찬한 사람 수 (목록에 다 안 들어온 것까지) */
  fresh: number;
  freshUsers: number;
  /** 최근 것부터 */
  rows: PraiseRow[];
}

/** 받은 칭찬 목록 (SQL 의 nyang_praise_inbox 와 같은 모양 · 순서: 시각 내림차순 → 준 사람) */
export function inboxOf(log: readonly PraiseRec[], me: string, seenAt: number, t: number, nick: (id: string) => string): PraiseInbox {
  const mine = log.filter((x) => x.to === me);
  const fresh = mine.filter((x) => x.at > seenAt);
  const rows = [...mine]
    .sort((a, b) => b.at - a.at || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    .slice(0, PRAISE_LIST_MAX)
    .map((x) => ({ userId: x.from, nickname: nick(x.from), at: x.at, fresh: x.at > seenAt }));
  return { now: t, seenAt, fresh: fresh.length, freshUsers: new Set(fresh.map((x) => x.from)).size, rows };
}

/** "다 봤음": 뒤로 가지 않고, 지금보다 앞서지도 않는다 (at 이 이상하면 지금) — SQL 의 nyang_praise_seen */
export const seenAfter = (seenAt: number, at: number | null, t: number) =>
  Math.max(seenAt, at != null && Number.isFinite(at) && at >= 0 && at <= 1e11 ? Math.min(t, Math.floor(at)) : t);

export interface PraiseNotice {
  text: string;
  /** 한 사람이면 그 사람의 집으로 바로 간다. 여러 사람이면 null → 받은 칭찬 목록 */
  visit: string | null;
  count: number;
}
/** 들어왔을 때의 알림: 마지막으로 본 뒤 새로 받은 칭찬을 한 줄로 (없으면 null) */
export function praiseNotice(inbox: PraiseInbox | null): PraiseNotice | null {
  if (!inbox || inbox.fresh <= 0) return null;
  const first = inbox.rows.find((r) => r.fresh);
  if (!first) return null;
  const who = first.nickname || '이웃';
  if (inbox.freshUsers <= 1) return { text: inbox.fresh > 1 ? `${who} 님이 ${inbox.fresh}번 칭찬했어요` : `${who} 님이 칭찬했어요`, visit: first.userId, count: inbox.fresh };
  return { text: `${who} 님 외 ${inbox.freshUsers - 1}명이 칭찬했어요`, visit: null, count: inbox.fresh };
}

/** 얼마나 전인지 (초): 방금 · 5분 전 · 3시간 전 · 2일 전 */
export function agoText(at: number, t: number): string {
  const sec = Math.max(0, Math.floor(t - at));
  if (sec < 60) return '방금';
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}시간 전`;
  return `${Math.floor(sec / 86400)}일 전`;
}

/**
 * 구경하는 고양이의 화면용 기록: 모습 · 성격 · 친밀도만 받았으니 돌보기는 구경을 시작한 때(t) 모두 채운 것으로 둔다
 * (배고픔 · 감기 같은 상태는 남의 집에서 보이지 않는다 — 고양이 머리(behavior.ts)가 평소 행동만 고른다)
 */
export function homeCat(c: HomeCat, t: number): Cat {
  return {
    slot: c.slot, name: c.name, color: c.color, pattern: c.pattern, personality: c.personality, adoptedAt: t, calcAt: t,
    fedAt: t, fedAmount: CONST.max, waterAt: t, poopBase: 0, poopAt: t, moodVal: CONST.max, moodAt: t, love: c.love,
    sickAt: null, cureAt: null, wellAt: 0, petDay: -1, petLove: 0, petAt: 0, playAt: 0, playToy: null, playDay: -1, playLove: 0, brushDay: -1,
    churuDay: -1, churuN: 0, presentAt: t, present: null, seen: [], treatDay: -1, treatN: 0, nipAt: 0,
  };
}
