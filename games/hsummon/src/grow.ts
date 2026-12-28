/**
 * 처음 온 사람에게 '레벨을 올릴 때' 를 알려 주는 표시 (화면 쪽 안내일 뿐, 규칙이 아니다).
 * 1지역을 다 깨기 전까지만: 팀의 캐릭터가 다음에 깰 스테이지의 권장 레벨보다 낮고, 지금 가진 골드 · 물약으로 한 레벨을 올릴 수 있을 때.
 * 그 뒤에는 재화가 늘 남아 표시가 꺼지지 않으므로 보여 주지 않는다 (받을 것이 있을 때만 켜지는 빨간 점의 뜻을 지킨다).
 */
import { K, stageLevel } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { lvCost } from '../../../supabase/functions/_shared/hsummon/rules.ts';

interface GrowChar { u: number; lv: number; st: number }
interface GrowState { stars: readonly number[]; team: readonly number[]; chars: readonly GrowChar[]; gold: number; exp: number }
/** 안내를 보여 주는 동안: 첫 판을 이긴 뒤부터 1-10 을 깨기 전까지 */
export const GROW_UNTIL = 10;
/** 지금 가진 것으로 한 레벨을 올릴 수 있나 (규칙의 level 과 같은 조건) */
export function canLevel(s: GrowState, ch: GrowChar): boolean {
  if (ch.lv >= K.lvCap[ch.st - 1]) return false;
  const c = lvCost(ch.lv + 1);
  return s.gold >= c.gold && s.exp >= c.exp;
}
/** 레벨을 올리라고 알려 줄 팀 캐릭터들 (u). 없으면 빈 집합 */
export function growNudge(s: GrowState): Set<number> {
  const out = new Set<number>();
  if (!(s.stars[0] > 0) || s.stars[GROW_UNTIL - 1] > 0) return out;
  const next = s.stars.findIndex((x) => !(x > 0));
  const want = stageLevel(next < 0 ? GROW_UNTIL - 1 : next);
  for (const u of s.team) { const ch = u ? s.chars.find((c) => c.u === u) : undefined; if (ch && ch.lv < want && canLevel(s, ch)) out.add(u); }
  return out;
}
