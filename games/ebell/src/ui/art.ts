/** 아이콘 · 초상: 엘리멘탈 키우기와 엘리멘탈 나이츠: 원소의 심연의 그림을 빌드 때 같이 쓴다. 없으면 글자로 대신한다 */
import { KNIGHT } from '../data/knights.ts';
import type { KnightId } from '../data/types.ts';

const url = (g: Record<string, string>, cut: (k: string) => string): Record<string, string> => Object.fromEntries(Object.entries(g).map(([k, v]) => [cut(k), v]));
const name = (k: string): string => k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.'));
const SK = { ...url(import.meta.glob<string>('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }), name), ...url(import.meta.glob<string>('../../../edungeon/src/art/sk-*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3)) };
const IC = url(import.meta.glob<string>('../../../edungeon/src/art/ic-{sword,great,spear,glaive,twin,dagger,hammer,axe,staff,tome,bow,xbow,potion,key,book,charm,codex,crown}.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3));
const PIC = url(import.meta.glob<string>('../../../edungeon/src/art/pic-hero-*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(9));
const EL = url(import.meta.glob<string>('../../../idle/public/art/icons/el_*.webp', { eager: true, query: '?url', import: 'default' }), (k) => name(k).slice(3));

/** 대화용 인물 그림 (src/art/face/<인물>-<표정>.webp). 원본은 ASSETS.md */
const FACE = url(import.meta.glob<string>('../art/face/*.webp', { eager: true, query: '?url', import: 'default' }), name);
/** 이름에 이 말이 들어 있으면 그 그림을 쓴다 (위에서부터 먼저 맞는 것) */
const FOLK: [RegExp, string][] = [
  [/고양이/, 'cat'], [/에어린/, 'aerin'], [/심판관/, 'judge'], [/아이|꼬마|소년|토토|미로|핀$/, 'child'], [/할머니/, 'granny'], [/할아버지|노인|종지기|석공|순례자|사당지기|죄수|헤론/, 'elder'],
  [/대장장이/, 'smith'], [/경비병|병사|간수|파수꾼|문지기|교관/, 'guard'], [/악사(?! 곁)/, 'bard'], [/조종사(?!네)|청년|기술자|갑판원|심부름꾼/, 'pilot'], [/접수원|다나|여자|베사|벽돌꾼/, 'woman'], [/./, 'merchant'],
];
/** 제 그림이 따로 있는 조연 (그림 npc-<이름>-<표정>). 모델은 갈래의 것을 쓴다 */
const NAMED: [name: RegExp, key: string, era?: string][] = [[/하르트/, 'hart'], [/^거리 악사$/, 'fiddler', 'past'], [/마렌/, 'maren'], [/미라$/, 'mira'], [/종지기 (토벤|할아버지)/, 'toben'], [/^다나$|^감방의 여자$/, 'dana'], [/오렌/, 'oren'], [/^헤론$|^감방의 노인$/, 'heron'], [/^미로$|^빵 든 아이$/, 'miro'], [/빵 굽는 사람/, 'baker'], [/우물 파는 노인/, 'digger'], [/촌장/, 'chief'], [/대련 교관/, 'coach'], [/오르윈/, 'orwin'],
  [/하몬/, 'harmon'], [/토토/, 'toto'], [/베사/, 'besa'], [/다렌/, 'daren'], [/보른/, 'born'], [/니노/, 'nino'], [/^핀$|^감방의 소년$/, 'fin'], [/^빵집 주인$/, 'bakery', 'now'], [/^벽 마을 아이$/, 'wallkid'], [/찻집 할머니/, 'tea'], [/망루 할아버지/, 'watch'], [/루멘의 정원사/, 'gardener'], [/늙은 석공/, 'mason'], [/부두 접수원/, 'dock']];
/** 이름으로 고른 조연의 갈래 (그림 npc-<갈래> · 모델 folk/<갈래>) */
export const folkOf = (who: string): string => FOLK.find(([r]) => r.test(who))![1];
export interface Stand { src: string; /** 표정 그림이 따로 있다 (없으면 표정을 작은 표시로 보여 준다) */ face: boolean; /** 카이는 왼쪽, 나머지는 오른쪽에 서서 마주 본다 */ left: boolean; /** 작은 그림 (고양이): 자막 위에 앉힌다 */ low: boolean }
/** 말하는 사람의 서 있는 그림. bare = 잿빛 기사가 투구를 벗은 뒤 */
export function stand(who: string, face: string, bare = false, era = ''): Stand | null {
  if (who === 'narr') return null;
  const own = NAMED.find(([r, , e]) => r.test(who) && (!e || e === era))?.[1], key = who in KNIGHT ? who : who === 'ashen' ? (bare ? 'ashen' : 'ashen-helm') : own && FACE[`npc-${own}-calm`] ? 'npc-' + own : 'npc-' + folkOf(who);
  const src = FACE[`${key}-${face}`] ?? FACE[`${key}-calm`] ?? FACE[key]; if (!src) return null;
  return { src, face: !!FACE[`${key}-${face}`] || face === 'calm', left: who === 'kai', low: key === 'npc-cat' };
}

/** 도감의 작은 그림 (src/art/mug/<적 · 보스 id>.webp · 인물은 who-<인물 id>.webp). 없으면 null */
const MUG = url(import.meta.glob<string>('../art/mug/*.webp', { eager: true, query: '?url', import: 'default' }), name);
export const mug = (id: string): string | null => MUG[id] ?? null;
/** 장신구 그림 · 조작 버튼 그림 */
const ACC = url(import.meta.glob<string>('../art/acc/*.webp', { eager: true, query: '?url', import: 'default' }), name), BTN = url(import.meta.glob<string>('../art/btn/*.webp', { eager: true, query: '?url', import: 'default' }), name);
export const accPic = (id: string): string | null => ACC[id] ?? null;
export const btnPic = (id: string): string | null => BTN[id] ?? null;
/** 구역의 먼 풍경 그림 (지도 카드에 깐다). 시대마다 따로 있으면 그것을, 없으면 장소의 것을 */
const BACK = url(import.meta.glob<string>('../art/back/*.webp', { eager: true, query: '?url', import: 'default' }), name);
export const backPic = (theme: string, era: string): string | null => BACK[`${theme}-${era}`] ?? BACK[theme] ?? null;
/** 장면 그림 (src/art/scene/*.webp): 장 표지 ch1 … ch8 · 주요 장면 s1 … s8 · 서브 이야기 side-<id> · 엔딩 end-<id> · 첫 화면 title · 보스 마무리 장면 fin-<보스 id> · 보스 연속 도전 rush · rush-done.
 * 주소만 묶인다 — 그림은 화면에 쓰일 때 받는다 */
const SCENE = url(import.meta.glob<string>('../art/scene/*.webp', { eager: true, query: '?url', import: 'default' }), name);
export const scenePic = (k: string): string | null => SCENE[k] ?? null;
/** 장면(sceneKey · 엔딩은 end/<id> · 살펴보는 물건은 t/<구역>/<물건>) 안에서 이 말이 든 줄부터 그림을 화면 가득 깐다. [그림, 말, 세로 초점 %] */
export const CG: Record<string, [pic: string, at: string, y?: number]> = {
  '1/spar_outro': ['s1', '소리 대신 금이 간다', 20], '2/hydra_outro': ['s2', '멈춘 물 위에 문이 선다'], '3/boss_out': ['s3', '혼자 걸어'], 't/4-5/grave': ['s4', ''],
  '5/ashen_out': ['s5', '투구 아래는'], '6/confess': ['s6', '알고 있었어'], '7/boss_out': ['s7', '감긴 활시위'], '8/boss_in': ['s8', '여섯 조각이 함께 울린다', 20],
  // 서브 이야기의 끝 장면
  '5/k_kai_5': ['side-k_kai', '돌아보지 않는다'], 't/2-1/k_rina_s5': ['side-k_rina', '빈칸에 적는다'], '3/k_silphy_4': ['side-k_silphy', '봉투를 뜯는다'], '4/k_gron_4': ['side-k_gron', '나머지도 말해 줘'], '6/k_belion_4': ['side-k_belion', '네가 옳았다'], '1/k_serael_4': ['side-k_serael', '삐뚤어요'],
  '3/e_pilot_3': ['side-e_pilot', '그럼 내려요'], '3/e_well_3': ['side-e_well', '여기 두레박을'], '6/e_bread_3': ['side-e_bread', '화덕 옆에 앉혀 놔'], '6/e_song_3': ['side-e_song', '끊기지 않는다'], '3/e_bridge_3': ['side-e_bridge', '마지막 판자가'], '6/e_prison_3': ['side-e_prison', '눈을 찡그린다'],
  'end/noon': ['end-noon', '정오 직전의 루멘'], 'end/one': ['end-one', '남은 시간 전부'], 'end/ashen': ['end-ashen', '안쪽부터 빛난다'], 'end/six': ['end-six', '틈이 닫힌다'],
};

export const skillIcon = (id: string): string | null => SK[id] ?? null;
export const icon = (id: string): string | null => IC[id] ?? null;
/** 이 게임만의 몸을 가진 기사(src/art/knight/<id>.glb)는 얼굴 그림도 제 것 (src/art/pic/<id>.webp) */
const MYPIC = url(import.meta.glob<string>('../art/pic/*.webp', { eager: true, query: '?url', import: 'default' }), name);
export const portrait = (id: KnightId): string | null => MYPIC[id] ?? PIC[`${KNIGHT[id].elem}-${KNIGHT[id].sex}`] ?? null;
export const portraitOf = (elem: string, sex: string): string | null => PIC[`${elem}-${sex}`] ?? null;
export const elemIcon = (e: string): string | null => EL[e] ?? null;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const img = (src: string | null, alt = ''): string => (src ? `<img src="${src}" alt="${esc(alt)}" draggable="false" />` : '');
