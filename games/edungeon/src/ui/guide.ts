/** 안내: 처음 겪는 순간에 한 번만, 한두 줄로. 레벨과 이야기에 맞는 칭호 · 거점 사람들의 말 */
import { K, TRAITS, WELL } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import type { Layout } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { abyssOpen, meets, nextNode, statPoints, type EdState } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import type { NpcId } from '../gfx/models';
import { saveSet, set } from '../settings';
import type { World } from '../sim/world.ts';
import { $, draw, gain, icon } from './core';

// ── 칭호 ──
const RANKS: [number, string][] = [[1, '견습 기사'], [10, '원소 기사'], [20, '봉인의 기사'], [30, '심연의 추적자'], [40, '별을 좇는 자'], [50, '심연의 정복자'], [65, '악몽을 걷는 자'], [80, '지옥을 건넌 자'], [99, '원소의 군주']];
export const rankOf = (lv: number): string => RANKS.filter((r) => r[0] <= lv).pop()![1];

// ── 곳의 이름 ── 지역마다 [앞 두 층, 뒤 세 층]
const AREA = [['용암 회랑', '재의 성채'], ['잠긴 성', '산호 정원'], ['눈보라 골짜기', '얼음 동굴'], ['무너진 탑', '뿌리 굴'], ['버려진 묘지', '별무덤']];
const LAY: Record<Layout, string> = { walk: '갈림길', stair: '내리막', loop: '고리 길', star: '네거리', field: '벌판', fork: '쌍갈래', spiral: '소용돌이' };
export const areaName = (region: number, look: number, l: Layout): string => `${AREA[region][look]} · ${LAY[l]}`;

// ── 거점 사람들 ── 깬 지역 수에 따라
const SAY: [NpcId, string][][] = [
  [['smith', '첫 불꽃은 무기에 담는 거야'], ['shop', '살아 돌아오면 값을 쳐 드리죠'], ['bounty', '오늘 의뢰를 보고 가게']],
  [['smith', '불은 껐군. 다음은 물이야'], ['shop', '뽑기 한 번 어때요?'], ['bounty', '가라앉은 성에서 노래가 들린다네']],
  [['smith', '칼날에 서리가 앉았군'], ['shop', '골짜기의 용이 깨어났대요'], ['bounty', '바람이 이름을 부르면 대답하지 말게']],
  [['smith', '땅이 우는 소리가 들려'], ['shop', '거꾸로 박힌 탑이라니, 원'], ['bounty', '탑의 주인은 아직 깨어 있다네']],
  [['smith', '별이 또 하나 꺼졌어'], ['shop', '밤이 길어졌어요. 조심하세요'], ['bounty', '봉인을 깬 것이 거기 있네']],
  [['smith', '자네 전설을 두드려 주지'], ['shop', '악몽에서 온 물건도 받아요'], ['bounty', '심연에는 끝이 없다네']],
];
export const sayOf = (st: EdState): { id: NpcId; text: string } => { const l = SAY[Math.min(SAY.length - 1, st.cleared[0].filter((n) => n >= K.floors).length)], [id, text] = l[(st.tot.floors + st.lv) % l.length]; return { id, text }; };

// ── 처음 한 번 안내 ──
type Tip = [string, string, string];
const ic = (n: string): string => draw(n as never), pic = (n: string): string => icon(n as never);
const TIPS: Record<string, () => Tip> = {
  // 거점
  start: () => [pic('quest'), '봉인이 깨졌다', '심연으로 내려가 첫 문을 여세요'],
  gear: () => [ic('bag'), '더 좋은 장비', '가방에서 한 번에 갈아입을 수 있어요'],
  skill: () => [pic('skill'), '스킬 점수', '스킬 창에서 배우고 키우세요'],
  stat: () => [ic('bag'), '능력치 점수', '가방의 능력치에서 찍으세요'],
  smith: () => [ic('dust'), '대장장이', '골드와 조각으로 무기부터 강화하세요'],
  load: () => [ic('codex'), '스킬 바꿔 끼우기', '여섯 스킬 가운데 골라 끼워요'],
  slot4: () => [ic('codex'), '넷째 스킬 칸', '스킬을 하나 더 쓸 수 있어요'],
  luck: () => [ic('dice'), '상인의 뽑기', '원하는 부위를 골라 뽑아요'],
  codex: () => [ic('codex'), '전설 효과', '추출해 두면 다른 장비에도 새길 수 있어요'],
  slots: () => [ic('chest'), '새 캐릭터', '얼굴을 누르면 만들 수 있어요. 창고는 함께 써요'],
  abyss: () => [ic('key'), '끝없는 심연', '4분 안에 정예를 쓰러뜨리며 깊이 내려가요'],
  farm: () => [ic('chest'), '보스 다시 잡기', '보스마다 잘 주는 장비가 달라요'],
  hard: () => [ic('key'), '악몽', '더 강한 적, 더 좋은 장비'],
  // 던전
  potion: () => [ic('potion'), '체력이 낮아요', '물약을 마시세요'],
  auto: () => [ic('potion'), '자동 물약', '설정에서 바꿀 수 있어요'],
  chest: () => [ic('chest'), '보물상자', '다가가면 열려요'],
  shrine: () => [ic('sh_focus'), '성소', '닿으면 잠시 강해져요'],
  seal: () => [ic('key'), '봉인석', '다가가면 깨져요. 모두 깨면 봉인이 풀려요'],
  gate: () => [ic('sh_focus'), '차원문', '위에 서 있으면 다른 방으로 건너가요'],
  curse: () => [ic('chest'), '저주받은 상자', '다가가면 적이 몰려와요. 물리치면 열려요'],
  shield: () => [ic('sh_ward'), '방패 든 적', '옆이나 뒤에서 치세요'],
  bomb: () => [ic('sh_rage'), '자폭하는 적', '부풀면 물러나세요. 적끼리도 다쳐요'],
  boss: () => [ic('sh_storm'), '빨간 바닥', '물들기 전에 벗어나세요'],
};
/** 정예마다 상대하는 법 (TRAITS 차례) */
const FOE = ['', '빨라요. 다가올 때 스킬을 쓰세요', '단단해요. 부하부터 정리하세요', '발밑 표시를 피하세요. 쓰러질 때도 터져요', '곁의 적이 강해져요. 먼저 잡으세요', '때리면 체력을 채워요. 맞지 마세요', '부하를 계속 불러요. 먼저 잡으세요', '갑자기 옆에 나타나요', '쓰러지면 셋으로 나뉘어요', '사방으로 쏘아요. 사이로 피하세요'];
const seen = (id: string): boolean => set.seen.includes(id);
let until = 0, shown = '';
/** 안내 하나. 이미 봤거나 다른 안내가 떠 있으면 아무 일도 없다 */
export function tip(id: string, secs = 5): boolean {
  if (seen(id) || performance.now() < until) return false;
  const [i, t, d] = id[0] === '!' ? [ic('elite'), `정예: ${TRAITS[Number(id.slice(1))]}`, FOE[Number(id.slice(1))]] : TIPS[id]();
  const g = $('#guide'); g.innerHTML = `<span class="gi">${i}</span><div><b>${t}</b><span>${d}</span></div>`; g.classList.remove('hidden'); shown = id; until = performance.now() + secs * 1000 + 400;
  set.seen.push(id); saveSet(); return true;
}
export function hideTip(): void { $('#guide').classList.add('hidden'); shown = ''; until = 0; }
export function tickTip(): void { if (shown && performance.now() > until - 400) { $('#guide').classList.add('hidden'); shown = ''; } }

/** 거점에 들어설 때: 지금 할 일 하나. 눌러야 할 단추 (강조한다) */
export function townTip(st: EdState): string {
  const L: [string, boolean, string][] = [
    ['start', !st.tot.floors, '#goBtn'], ['skill', nextNode(st) >= 0, '[data-n="skills"]'], ['gear', st.bag.some((x) => meets(st, x) && gain(x).d > 0), '[data-n="bag"]'], ['stat', statPoints(st) > 0, '[data-n="bag"]'],
    ['smith', st.dust >= 5 && st.gold >= 100 && st.lv >= 4, ''], ['luck', st.lv >= 8, ''], ['load', st.lv >= 10, '[data-n="skills"]'], ['slot4', st.lv >= K.slot4, '[data-n="skills"]'], ['codex', st.bag.some((x) => x.g === 4), ''],
    ['slots', st.cleared[0][0] >= K.floors, '#top .face'], ['farm', st.cleared[0][0] >= K.floors, '#goBtn'], ['abyss', abyssOpen(st), '#goBtn'], ['hard', st.cleared[0].every((n) => n >= K.floors), '#goBtn'],
  ];
  const x = L.find(([id, on]) => on && !seen(id)); return x && tip(x[0], 7) ? x[2] : '';
}
/** 던전에서: 처음 만난 것 하나 */
export function fightTip(w: World): void {
  if (shown || w.done || performance.now() < until) return;
  const h = w.hero, near = (o: { x: number; z: number }, r: number) => Math.hypot(o.x - h.x, o.z - h.z) < r;
  if (!set.hpot && h.hp < w.stats.hp * 0.45 && w.pots > 0 && tip('potion')) return;
  if (((set.hpot && w.potCd > 0) || (set.mpot && w.manaCd > 0)) && tip('auto')) return;
  if (w.boss && w.bossSeen && w.tells.some((t) => t.dmg > 0) && tip('boss')) return;
  for (const m of w.mobs) { if (m.st === 'idle' || !near(m, 7)) continue; if (m.trait ? tip('!' + m.trait) : (m.role === 'shield' || m.role === 'bomb') && tip(m.role)) return; }
  for (const o of w.things) if (!o.used && !(o.kind === 'shrine' && o.v === WELL) && near(o, 7) && w.sees(o) && tip(o.curse && o.wave !== 9 ? 'curse' : o.kind)) return;
}
