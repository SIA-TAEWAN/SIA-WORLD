/** 거점 사람들과의 대화: 지역을 하나 깰 때마다 새 이야기가 한 번씩. 다 들은 뒤에는 바로 가게가 열린다 */
import { K } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import type { EdState } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import type { NpcId } from '../gfx/models';
import { saveSet, set } from '../settings';
import { sfx } from '../sfx';
import { hideTip } from './guide';
import { $, face, pic } from './core';

export const WHO: Partial<Record<NpcId, [string, string]>> = { smith: ['브론', '대장장이'], shop: ['미루', '상인'], bounty: ['하난', '의뢰관'] };
/** 줄 앞의 > 는 내 말 */
const TALK: Record<string, string[][]> = {
  smith: [
    ['봉인이 깨지던 밤, 화로의 불이 한꺼번에 꺼졌지.', '자네가 온 뒤로 다시 타기 시작했어.', '>그럼 이 불로 무기를 만들어 주세요.', '허, 좋은 눈이군. 두드려 주지!'],
    ['스핑크스의 재로군! 이런 건 처음 만져 봐.', '섞어 두드리면 칼날이 식지 않을 거야.', '>다음은 물에 잠긴 성이래요.', '녹슬지 않게 기름을 듬뿍 발라 두게.'],
    ['내 스승도 심연으로 내려갔어. 서른 해 전에.', '눈보라 골짜기에서 소식이 끊겼지.', '>흔적을 찾으면 알려 드릴게요.', '…고맙네. 망치 하나면 알아볼 수 있어.'],
    ['이 망치! 스승님 것이 맞아.', '골짜기를 지나 탑까지 가셨던 거야.', '>탑의 주인을 만나야겠네요.', '이 망치로 벼린 무기를 들고 가게.'],
    ['탑이 무너지며 별 하나가 더 꺼졌어.', '심연 밑바닥에 별을 먹는 것이 있다더군.', '>그것이 봉인을 깼군요.', '마지막 한 자루야. 온 힘을 다했네.'],
    ['화로가 저절로 타올랐어. 별이 돌아온 게지.', '스승님도 보고 계실 거야.', '>아직 악몽이 남았어요.', '그럼 더 두드려야지! 자, 어디부터?'],
  ],
  shop: [
    ['어서 와요! 심연 앞 유일한 가게, 미루네예요.', '손님이 주워 온 건 뭐든 사 드려요.', '>위험하지 않아요?', '위험하니까 비싸게 팔리죠!'],
    ['사막 물건이 들어왔어요. 모래가 좀 묻었지만.', '참, 상자는 꼭 열어 보세요. 진짜 좋은 건 거기 있어요.', '>고블린이 들고 달아나던데요?', '그 녀석, 우리 가게도 털었어요! 꼭 잡아 줘요.'],
    ['젖은 왕관은 반값이에요. 농담, 농담!', '요즘 다른 기사들도 부쩍 찾아와요.', '>같이 내려갈 동료일까요?', '창고를 함께 쓰면 장비도 나눠 입겠네요.'],
    ['용 비늘이라니! 손이 다 떨리네.', '사실 저, 탑 아래 마을에서 왔어요.', '>돌아가고 싶어요?', '손님이 길을 열어 주면요. 외상도 해 드릴게요. 아니, 그건 안 돼요.'],
    ['우리 마을 종소리가 들렸어요. 정말이에요.', '탑이 멈춘 덕분이에요. 고마워요.', '>이제 밤만 걷어 내면 돼요.', '이 부적, 파는 거 아니에요. 그냥 가져가요.'],
    ['별이 보여요! 오늘은 다 반값… 은 어렵고요.', '악몽에서 온 물건도 받아요. 조금 무섭지만.', '>제일 좋은 걸로 보여 주세요.', '손님한테만 보여 드리는 거예요!'],
  ],
  bounty: [
    ['의뢰관 하난이네. 심연의 일은 다 여기로 모이지.', '날마다 세 가지 일을 맡길 걸세.', '>가장 급한 일은요?', '첫 문을 지키는 스핑크스. 다섯 층 아래에 있네.'],
    ['첫 문이 열렸다는 보고를 받았네. 훌륭해.', '한데 불이 꺼진 자리에 물이 차오르고 있어.', '>가라앉은 성이군요.', '밤마다 노래가 들린다네. 따라 부르진 말게.'],
    ['왕관을 쓴 슬라임이라니, 기록에 없던 일이야.', '누군가 심연의 것들에게 힘을 주고 있어.', '>누가 그런 짓을 하죠?', '아직 모르네. 바람 골짜기의 용이라면 알지도.'],
    ['용이 마지막으로 뭐라 하던가?', '>\'별이 떨어진 곳을 보라\'고요.', '별… 백 년 전 별 하나가 이곳에 떨어졌네.', '탑은 그 구덩이 위에 세워졌지. 내려가 보게.'],
    ['탑의 주인은 문지기였네. 별을 가두던.', '>제가 그 문을 연 건가요?', '아니, 문은 이미 안에서 부서져 있었어.', '이제 끝을 낼 수 있는 건 자네뿐일세.'],
    ['별을 삼킨 자가 쓰러졌다! 온 마을이 울었네.', '>정말 끝난 걸까요?', '심연은 꿈을 꾼다네. 이제 악몽을 꾸겠지.', '쉬었다 가게. 영웅에게도 밤은 필요하니.'],
  ],
};
const stage = (st: EdState): number => Math.min(5, st.cleared[0].filter((n) => n >= K.floors).length);
const key = (st: EdState, id: NpcId): string => `t${st.slot}.${id}.${stage(st)}`;
/** 아직 못 들은 이야기가 있나 */
export const fresh = (st: EdState, id: NpcId): boolean => !!TALK[id] && !set.seen.includes(key(st, id));
/** 지운 캐릭터 칸의 이야기는 처음부터 */
export function forget(slot: number): void { set.seen = set.seen.filter((x) => !x.startsWith(`t${slot}.`)); saveSet(); }

let open = false, timer = 0;
export const talking = (): boolean => open;
export function hush(): void { open = false; clearInterval(timer); $('#dlg').classList.add('hidden'); }
export function chat(st: EdState, id: NpcId, done: () => void): void {
  const L = TALK[id][stage(st)], [name, job] = WHO[id]!, d = $('#dlg'); let i = 0, n = 0; open = true; hideTip(); sfx('ui_open');
  set.seen.push(key(st, id)); saveSet();
  const end = () => { hush(); done(); };
  const line = () => {
    const me = L[i][0] === '>', s = me ? L[i].slice(1) : L[i]; n = 0; clearInterval(timer);
    d.className = me ? 'me' : ''; d.innerHTML = `<div class="dbox"><span class="dpic">${me ? face() : pic('talk-' + id)}</span><div class="grow"><b>${me ? '나' : name}</b>${me ? '' : `<small>${job}</small>`}<p aria-live="polite"></p></div><button class="btn quiet sm" type="button" data-skip>건너뛰기</button><i class="dnext">▼</i></div>`;
    const p = $('p', d); const put = () => { p.textContent = s.slice(0, n); d.classList.toggle('full', n >= s.length); if (n >= s.length) clearInterval(timer); };
    timer = window.setInterval(() => { n++; put(); }, 28); put();
    $('[data-skip]', d).addEventListener('click', (e) => { e.stopPropagation(); end(); });
    d.onclick = () => { if (n < s.length) { n = s.length; put(); } else if (++i < L.length) { sfx('tap'); line(); } else end(); };
  };
  line();
}
/** 보스가 나타나며 하는 말 */
export const BOSS_SAY = ['수수께끼는 끝났다. 재가 되어라!', '왕 앞에서 고개를 숙여라, 꾸르륵!', '네 이름은 바람에 흩어지리라', '돌아가라. 이 아래는 열려선 안 된다', '너의 빛도 삼켜 주마'];
