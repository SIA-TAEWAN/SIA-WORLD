/**
 * 4장 재의 시대 (미래, 100년 뒤). 구역 8개: 4-1 … 4-8.
 * 그론은 4-2 에서 npc 로 만나고 4-8 outro 에서 합류한다 (join:gron).
 * 여기서 켜는 분기 값: grave_seen (4-5 리나의 비석), pilot_gift (4-2 조종사네 가게의 첫 덤).
 * 다른 곳에서 켜진 값으로 달라지는 것: sapling · time_jar (3-1) → 4-1, era_bread → 4-1, era_pilot · era_well → 4-2, era_song → 4-3, era_bridge → 4-4.
 */
import type { Chapter, Face, Say } from './types.ts';

/** 틈의 기사가 건네는 말: a 가 앞에 나와 있을 때 who 가 말한다 */
const bark = (at: number, a: string, who: string, face: Face, text: string): { at: number; if: string[]; lines: Say[] } => ({ at, if: [`a:${a}`], lines: [[who, face, text]] });

export const ch4: Chapter = {
  n: 4,
  name: '재의 시대',
  blurb: '백 년 뒤 루멘. 정오가 오지 않는 세상에서 한 사람이 벽을 고친다.',
  zones: [
    {
      id: '4-1', name: '폐허 루멘', era: 'future', kind: 'town', theme: 'ruin', w: 56, lv: 15, intro: 'intro',
      things: [
        { id: 'save', t: 'save', x: 5, z: -3 },
        {
          id: 'kid', t: 'npc', x: 9, z: -2.6, look: 'clerk', name: '재 줍는 아이',
          talk: [{ if: ['ch:4'], scene: 'kid_2' }, { scene: 'kid_1' }],
        },
        {
          id: 'pray', t: 'npc', x: 12, z: 2.8, look: 'clerk', name: '사당지기',
          talk: [{ if: ['k:gron'], scene: 'pray_2' }, { scene: 'pray_1' }],
        },
        {
          id: 'junk', t: 'npc', x: 16, z: -3, look: 'merchant', name: '고물 장수',
          talk: [{ if: ['f:grave_seen'], scene: 'junk_2' }, { scene: 'junk_1' }],
        },
        {
          id: 'treekid', t: 'npc', x: 21, z: 2.6, look: 'clerk', name: '나무 타는 아이', if: ['f:sapling'],
          talk: [{ if: ['ch:4'], scene: 'tree_2' }, { scene: 'tree_1' }],
        },
        {
          id: 'old', t: 'npc', x: 26, z: -2.8, look: 'smith', name: '날 세는 노인',
          talk: [{ if: ['ch:4'], scene: 'old_2' }, { scene: 'old_1' }],
        },
        {
          id: 'baker', t: 'npc', x: 33, z: -3, look: 'merchant', name: '빵집 주인', if: ['f:era_bread'],
          talk: [{ if: ['ch:4'], scene: 'bread_2' }, { scene: 'bread_1' }],
        },
        {
          id: 'cat', t: 'npc', x: 38, z: 2.6, look: 'cat', name: '폐허 고양이',
          talk: [{ if: ['ch:4'], scene: 'cat_2' }, { scene: 'cat_1' }],
        },
        {
          id: 'msg', t: 'npc', x: 49, z: 0.5, look: 'knight:earth:f', name: '벽돌꾼',
          talk: [{ if: ['ch:4'], scene: 'msg_2' }, { scene: 'msg_1' }],
        },
        // 뒤질 곳
        {
          id: 'jar_full', t: 'search', x: 8, z: 3.3, look: 'pot', name: '금 간 항아리', if: ['f:time_jar'], give: ['give:gold:200'],
          say: [
            ['kai', 'shock', '있다! 백 년 전 그 항아리!'],
            ['rina', 'smile', '동전이 늘었네.\n누가 따라 넣었나 봐.'],
            ['silphy', 'smile', '이자예요, 이자.'],
          ],
        },
        {
          id: 'jar_empty', t: 'search', x: 8, z: 3.3, look: 'pot', name: '금 간 항아리', if: ['!f:time_jar'],
          say: [['kai', 'calm', '벽 틈에 낀 빈 항아리다.\n백 년은 비어 있었겠네.'], ['rina', 'calm', '뭐라도 넣어 둘 걸 그랬나.']],
        },
        {
          id: 'fount', t: 'search', x: 10.5, z: -3.6, look: 'altar', name: '분수 받침', give: ['give:acc:guard'],
          say: [
            ['narr', 'calm', '분수 받침 틈에\n종 조각 하나가 끼어 있다.'],
            ['rina', 'calm', '이건 진짜야. 따뜻해.'],
            ['kai', 'calm', '줄에 꿰어서 차자.\n부적처럼.'],
          ],
        },
        {
          id: 'shrine', t: 'search', x: 13.5, z: 3.6, look: 'shrine', name: '작은 사당', give: ['give:gold:50'],
          say: [['kai', 'calm', '동전이 올려져 있어.\n백 년 전에도 그랬는데.']],
          owner: { npc: 'pray', say: [['사당지기', 'calm', '가져가요. 종은\n동전을 안 쓰더라고요.']] },
        },
        {
          id: 'board', t: 'search', x: 18, z: -3.6, look: 'board', name: '알림판', give: ['note:n4_board'],
          say: [
            ['narr', 'calm', '알림판이 반쯤 남았다.\n마지막 축제 알림이다.'],
            ['kai', 'calm', '글씨체가 백 년 뒤네.'],
            ['rina', 'sad', '…글씨체는 그대로야.'],
          ],
        },
        {
          id: 'treebridge', t: 'search', x: 23, z: 3.5, look: 'stub', name: '나무다리', if: ['f:sapling'], give: ['note:n4_tree', 'give:ore:2'],
          say: [
            ['narr', 'calm', '무너진 수로 위로 큰 나무가\n누워 있다. 다리가 됐다.'],
            ['kai', 'shock', '이게 그 묘목이라고?\n내 손가락만 했는데.'],
            ['rina', 'smile', '기울게 심더니\n다리가 됐네.'],
            ['kai', 'smile', '봐. 알아서 선다니까.'],
            ['rina', 'calm', '누웠잖아.'],
          ],
        },
        {
          id: 'canal', t: 'search', x: 23, z: 3.5, look: 'board', name: '끊긴 수로', if: ['!f:sapling'],
          say: [
            ['narr', 'calm', "'건너지 마시오.'\n수로가 통째로 무너졌다."],
            ['kai', 'calm', '건너편에 집이 있는데\n갈 길이 없네.'],
            ['rina', 'calm', '뭐라도 걸쳐 있었으면.'],
          ],
        },
        {
          id: 'books', t: 'search', x: 28.5, z: -3.8, look: 'books', name: '무너진 책장', give: ['note:n4_diary'],
          say: [['narr', 'calm', '재 묻은 일기가 한 권.\n뒤쪽은 전부 빈 종이다.']],
        },
        {
          id: 'anvil', t: 'search', x: 31, z: -3.5, look: 'anvil', name: '대장간 터', give: ['give:ore:2'],
          say: [
            ['kai', 'calm', '모루만 남았네.\n산 모양 도장이 찍혀 있어.'],
            ['silphy', 'calm', '부두 옆 대장간이에요.\n나사 깎던 아저씨네.'],
          ],
        },
        {
          id: 'desk', t: 'search', x: 44, z: -3.6, look: 'stall', name: '부두 접수대',
          say: [
            ['narr', 'calm', "돌판에 글씨가 남았다.\n'실피 — 미납 12건'"],
            ['silphy', 'shock', '백 년이 지났는데요!'],
            ['rina', 'smile', '이자는 안 적혀 있네.\n다행이다.'],
          ],
        },
        {
          id: 'bones', t: 'search', x: 41, z: 3.6, look: 'bones', name: '뼈 무더기',
          say: [['kai', 'calm', '…짐승 뼈야.\n사람 건 아니야.'], ['rina', 'calm', '확인해 줘서 고마워.']],
        },
        {
          id: 'chest', t: 'search', x: 46, z: 3.5, look: 'chest0', name: '재 덮인 궤짝', give: ['give:potion'],
          say: [['silphy', 'smile', '물약이에요! 백 년 됐지만\n병은 멀쩡해요.'], ['kai', 'calm', '네가 먼저 마셔 봐.']],
        },
      ],
    },
    {
      id: '4-2', name: '재의 마을', era: 'future', kind: 'town', theme: 'wall', w: 50, lv: 15, intro: 'village',
      things: [
        { id: 'save', t: 'save', x: 6, z: -3 },
        {
          id: 'elder', t: 'npc', x: 12, z: -3, look: 'merchant', name: '촌장 할머니',
          talk: [{ if: ['ch:4'], scene: 'elder_2' }, { scene: 'elder_1' }],
        },
        {
          id: 'shop', t: 'npc', x: 16, z: 3, look: 'merchant', name: '조종사네 가게', if: ['f:era_pilot'],
          talk: [{ if: ['ch:4'], scene: 'shop_2' }, { scene: 'shop_1' }],
        },
        {
          id: 'wkid', t: 'npc', x: 20, z: -2.8, look: 'clerk', name: '벽 그리는 아이',
          talk: [{ if: ['ch:4'], scene: 'wkid_2' }, { scene: 'wkid_1' }],
        },
        {
          id: 'farm', t: 'npc', x: 24, z: 3, look: 'clerk', name: '밭지기', if: ['f:era_well'],
          talk: [{ if: ['ch:4'], scene: 'farm_2' }, { scene: 'farm_1' }],
        },
        {
          id: 'youth', t: 'npc', x: 28, z: -3, look: 'knight:fire:m', name: '벽돌 청년',
          talk: [{ if: ['ch:4'], scene: 'youth_2' }, { scene: 'youth_1' }],
        },
        {
          id: 'herb', t: 'npc', x: 34, z: 3, look: 'clerk', name: '약초꾼',
          talk: [{ if: ['f:era_well'], scene: 'herb_2' }, { scene: 'herb_1' }],
        },
        {
          id: 'gron', t: 'npc', x: 40, z: -2.4, look: 'knight:earth:m', name: '그론', if: ['!k:gron'],
          talk: [{ if: ['z:4-5'], scene: 'gron_2' }, { scene: 'gron_1' }],
        },
        {
          id: 'keeper', t: 'npc', x: 46, z: 0.5, look: 'knight:earth:m', name: '문지기',
          talk: [{ if: ['ch:4'], scene: 'keeper_2' }, { scene: 'keeper_1' }],
        },
        // 뒤질 곳
        {
          id: 'board', t: 'search', x: 8.5, z: -3.6, look: 'board', name: '마을 알림판',
          say: [['narr', 'calm', "'재가 일면 종을 친다.\n종은 냄비로 대신한다.'"], ['kai', 'smile', '냄비 종이네.']],
        },
        {
          id: 'bricks', t: 'search', x: 10, z: 3.5, look: 'crate', name: '벽돌 더미', give: ['give:ore:2'],
          say: [['kai', 'calm', '벽돌 사이에 쇠가 끼었네.']],
          owner: { npc: 'youth', say: [['벽돌 청년', 'calm', '쇠는 가져가요.\n벽돌은 놓고요.']] },
        },
        {
          id: 'pot', t: 'search', x: 14, z: -3.6, look: 'pot', name: '죽 솥', give: ['give:potion'],
          say: [['silphy', 'smile', '죽이에요. 따뜻해요.'], ['rina', 'calm', '먹지 마.\n스물세 명 몫이야.']],
          owner: { npc: 'elder', say: [['촌장 할머니', 'smile', '한 그릇은 괜찮아.\n손님 몫은 늘 남겨 둬.']] },
        },
        {
          id: 'well', t: 'search', x: 26, z: 3.5, look: 'pot', name: '마르지 않는 우물', if: ['f:era_well'], give: ['give:potion', 'give:ore:1'],
          say: [
            ['narr', 'calm', '두레박에 맑은 물이 찬다.\n돌에 글씨가 새겨져 있다.'],
            ['narr', 'calm', "'비웃어도 판다.'"],
            ['kai', 'smile', '백 년 전 그 영감님이다.'],
          ],
        },
        {
          id: 'barrel', t: 'search', x: 22, z: -3.6, look: 'barrel', name: '빗물 통',
          say: [['kai', 'sad', '재가 둥둥 떠 있어.\n이걸 마신다고?'], ['rina', 'calm', '걸러서 마시겠지.\n…그랬으면 좋겠다.']],
        },
        {
          id: 'rack', t: 'search', x: 30.5, z: -3.6, look: 'rack', name: '무기 걸이',
          say: [['kai', 'calm', '삽, 삽, 삽, 곡괭이.\n무기는 없네.'], ['rina', 'calm', '여기선 이게 무기야.']],
        },
        {
          id: 'tent', t: 'search', x: 31, z: 3.5, look: 'tent', name: '빈 천막', give: ['give:gold:60'],
          say: [['silphy', 'calm', '천막 안에 주머니가 있어요.\n옛날 돈이네요. 제 때 돈.'], ['kai', 'calm', '그럼 네 거네.'], ['silphy', 'smile', '그 논리 좋아요.']],
        },
        {
          id: 'herbs', t: 'search', x: 36.5, z: 3.6, look: 'chest0', name: '약초 상자', give: ['give:potion'],
          say: [['rina', 'calm', '말린 풀이랑 물약 한 병.']],
          owner: { npc: 'herb', say: [['약초꾼', 'smile', '가져가요. 쓴 건\n제가 보장해요.']] },
        },
        {
          id: 'forge', t: 'search', x: 42, z: -3.7, look: 'forge', name: '그론의 화덕', give: ['note:n4_wall'],
          say: [['narr', 'calm', '화덕 옆에 일지가 있다.\n한 줄씩만 적혀 있다.']],
          owner: { npc: 'gron', say: [['gron', 'calm', '…읽어도 된다. 짧다.']] },
        },
        {
          id: 'anvil', t: 'search', x: 44, z: -3.7, look: 'anvil', name: '그론의 모루', give: ['give:acc:dive'],
          say: [['narr', 'calm', '모루 밑에 낡은 징이 있다.\n들기도 힘들다.'], ['kai', 'shock', '이걸 어디다 써!']],
          owner: { npc: 'gron', say: [['gron', 'calm', '가져가. 안 쓴다.']] },
        },
      ],
    },
    {
      id: '4-3', name: '무너진 시장', era: 'future', kind: 'field', theme: 'ruin', w: 66, lv: 16,
      waves: [
        { at: 8, foes: [['hound', 13, -1], ['hound', 14, 2], ['pumpkin', 18, 0], ['eye', 16, -2]] },
        { at: 22, foes: [['hound', 27, 0], ['grave', 28, -2], ['pumpkin', 31, 2], ['pumpkin', 32, -1], ['eye', 30, 1]] },
        { at: 37, foes: [['grave', 42, -1], ['grave', 43, 2], ['hound', 44, 0], ['eye', 46, -2], ['eye', 47, 2]] },
        { at: 51, foes: [['hound', 56, -2], ['hound', 57, 2], ['grave', 58, 0], ['pumpkin', 61, -1], ['pumpkin', 62, 1], ['eye', 60, 3]] },
      ],
      things: [
        {
          id: 'stall', t: 'search', x: 19, z: -3.6, look: 'stall', name: '무너진 가판대', give: ['give:ore:1'],
          say: [['kai', 'calm', '저울추만 남았어.'], ['silphy', 'calm', '여기 과일 가게였어요.\n아저씨가 덤을 잘 줬는데.']],
        },
        {
          id: 'orgel', t: 'search', x: 34, z: 3.6, look: 'shrine', name: '오르골', if: ['f:era_song'], give: ['give:acc:lucky'],
          say: [
            ['narr', 'calm', '재 속에서 가락이 흐른다.\n끝까지, 한 음도 안 빼고.'],
            ['kai', 'smile', '그 악사 노래야.\n마지막 가락까지 있어.'],
            ['rina', 'smile', '백 년을 돌았는데\n태엽이 안 풀렸네.'],
            ['narr', 'calm', '오르골 서랍에서\n브로치 하나가 나왔다.'],
          ],
        },
        {
          id: 'sign', t: 'search', x: 47, z: -3.6, look: 'board', name: '부두 표지판',
          say: [['narr', 'calm', "'비공정 부두 →'\n화살표 끝에 아무것도 없다."], ['silphy', 'calm', '…'], ['silphy', 'smile', '뭐, 주차 걱정은 없네요.']],
        },
        {
          id: 'gap', t: 'gate', x: 63, z: 3.7, look: 'crystal', name: '벌어진 틈', need: 'silphy', give: ['give:gold:100'],
          say: [['silphy', 'smile', '여기 우리 배달소 금고예요.\n틈으로만 들어가요.'], ['kai', 'shock', '금고를 왜 네가 알아.'], ['silphy', 'calm', '제 월급이 저기 있었거든요.']],
        },
      ],
      barks: [
        bark(6, 'kai', 'rina', 'calm', '밤 사냥개는 낮게 달려.\n미끄러져서 뒤로 가.'),
        bark(6, 'rina', 'kai', 'shock', '호박이 뭘 뱉어!\n뛰어넘어!'),
        bark(6, 'silphy', 'kai', 'calm', '여기 시장이었다며.\n뭐 팔던 데야?'),
        bark(36, 'kai', 'rina', 'calm', '묘지 기사는 방패를 들어.\n위에서 내려쳐.'),
        bark(36, 'rina', 'kai', 'calm', '떠다니는 눈은 뛰어서 쳐.\n쳐다보면 기분 나빠.'),
        bark(36, 'silphy', 'rina', 'calm', '실피, 아는 가게 있어?\n…대답 안 해도 돼.'),
      ],
    },
    {
      id: '4-4', name: '잿빛 들판', era: 'future', kind: 'field', theme: 'ruin', w: 72, lv: 17,
      waves: [
        { at: 8, foes: [['hound', 13, -2], ['hound', 14, 0], ['hound', 15, 2], ['eye', 17, -1], ['pumpkin', 19, 1]] },
        { at: 24, foes: [['grave', 29, 0], ['grave', 30, -3], ['hound', 31, 2], ['pumpkin', 34, -1], ['eye', 33, 1]] },
        { at: 41, foes: [['hound', 46, -2], ['hound', 47, 2], ['grave', 48, 0], ['eye', 50, -1], ['eye', 51, 1], ['pumpkin', 53, 3]] },
        { at: 56, foes: [['grave', 61, -1], ['grave', 62, 2], ['hound', 63, 0], ['pumpkin', 66, -2], ['pumpkin', 67, 2], ['eye', 65, 0]] },
      ],
      things: [
        {
          id: 'wreck', t: 'search', x: 22, z: -3.7, look: 'rack', name: '요새 잔해', give: ['note:n4_fort', 'give:ore:2'],
          say: [
            ['narr', 'calm', '들판에 박힌 쇳덩이.\n하늘 요새의 창틀이다.'],
            ['silphy', 'calm', '창문이 닫혀 있어요.\n…이제 와서.'],
          ],
        },
        {
          id: 'floor', t: 'gate', x: 39, z: 3.7, look: 'crystal', name: '금 간 바닥', need: 'gron', give: ['give:ore:3'],
          say: [['gron', 'calm', '밑이 비었다.'], ['narr', 'calm', '망치 한 번에 바닥이 꺼진다.\n요새 창고가 묻혀 있었다.']],
        },
        {
          id: 'wing', t: 'search', x: 54, z: -3.7, look: 'bones', name: '큰 날개뼈',
          say: [['silphy', 'calm', '…그리폰이에요. 날개뼈.'], ['kai', 'calm', '여기까지 떨어졌구나.'], ['silphy', 'smile', '제 가방값은 받은 걸로\n칠게요.']],
        },
        {
          id: 'road', t: 'npc', x: 68, z: -2.4, look: 'merchant', name: '길지기', if: ['f:era_bridge'],
          talk: [{ if: ['ch:4'], scene: 'road_2' }, { scene: 'road_1' }],
        },
      ],
      barks: [
        bark(12, 'kai', 'rina', 'calm', '들판 전체가 재야.\n발자국이 우리 것뿐이네.'),
        bark(12, 'rina', 'kai', 'shock', '저 멀리 박힌 거,\n요새 아니야?'),
        bark(12, 'silphy', 'kai', 'sad', '실피, 저거 하늘 요새지.\n…결국 내려왔네.'),
        bark(45, 'kai', 'rina', 'smile', '그론이라는 사람,\n말은 짧은데 죽은 많이 줘.'),
        bark(45, 'rina', 'kai', 'smile', '그론 아저씨 죽 맛있었지.\n한 그릇 더 달랄걸.'),
        bark(45, 'silphy', 'rina', 'calm', '재는 먹지 마.\n두 번 말했어.'),
      ],
    },
    {
      id: '4-5', name: '묘지 언덕', era: 'future', kind: 'field', theme: 'ruin', w: 74, lv: 18, outro: 'hill',
      waves: [
        { at: 8, foes: [['grave', 13, 0], ['grave', 14, -3], ['hound', 15, 2], ['eye', 17, -1], ['pumpkin', 19, 1]] },
        { at: 22, foes: [['hound', 27, -2], ['hound', 28, 0], ['hound', 29, 2], ['grave', 30, -3], ['eye', 32, 1], ['pumpkin', 34, -1]] },
        { at: 36, foes: [['grave', 41, -1], ['grave', 42, 2], ['pumpkin', 45, -3], ['pumpkin', 46, 0], ['pumpkin', 47, 3], ['eye', 44, 1]] },
        { at: 50, foes: [['grave', 55, 0], ['grave', 56, -3], ['grave', 57, 3], ['hound', 58, -1], ['hound', 59, 1], ['eye', 60, -2], ['eye', 61, 2]] },
      ],
      things: [
        {
          id: 'stones', t: 'search', x: 20, z: -3.7, look: 'grave', name: '이름 없는 비석들',
          say: [
            ['narr', 'calm', '같은 크기의 돌이 줄지어 있다.\n이름은 하나도 없다.'],
            ['silphy', 'calm', '백 년에 하나씩이면…\n언니 것도 여기 있겠네요.'],
            ['kai', 'sad', '어느 건지 모르잖아.'],
            ['silphy', 'smile', '그럼 다 언니 걸로 할게요.\n인사는 많이 할수록 좋죠.'],
          ],
        },
        {
          id: 'spear', t: 'search', x: 62, z: -3.7, look: 'rack', name: '꽂힌 창',
          say: [
            ['narr', 'calm', '언덕 끝에 창 한 자루가\n꽂혀 있다. 녹슬었다.'],
            ['rina', 'calm', '…내 창이랑 길이가 같네.'],
            ['kai', 'calm', '우연이지.'],
            ['rina', 'calm', '응. 우연.'],
          ],
        },
        {
          id: 'grave', t: 'search', x: 66, z: -3.4, look: 'grave', name: '오래된 비석', give: ['flag:grave_seen'],
          say: [
            ['narr', 'calm', '언덕 끝. 비석 하나만\n재가 닦여 있다.'],
            ['narr', 'calm', "'리나'. 그 아래는 비어 있다.\n칼로 새긴 삐뚠 글씨다."],
            ['kai', 'shock', '왜 네 이름만 있지?\n내 이름은?'],
            ['rina', 'smile', '넌 살았나 보네. 다행이다.'],
            ['kai', 'angry', '그게 어떻게 다행이야.'],
            ['narr', 'calm', '리나는 대답하지 않는다.'],
          ],
        },
        { id: 'save', t: 'save', x: 70, z: 3 },
      ],
      barks: [
        bark(14, 'kai', 'rina', 'calm', '비석이 많네.\n전부 손으로 깎았어.'),
        bark(14, 'rina', 'kai', 'calm', '여긴 조용하다.\n적만 없으면 좋겠는데.'),
        bark(14, 'silphy', 'kai', 'calm', '실피. 괜찮아?\n아까부터 농담이 없어.'),
        bark(52, 'kai', 'rina', 'sad', '…카이. 저 끝은\n안 봐도 돼.'),
        bark(52, 'rina', 'kai', 'calm', '언덕 끝에 뭐가 있어.\n하나만 깨끗해.'),
        bark(52, 'silphy', 'rina', 'calm', '끝에 비석 하나가 따로 있네.\n…그냥 지나가도 돼.'),
      ],
    },
    {
      id: '4-6', name: '마지막 성벽 아래', era: 'future', kind: 'dungeon', theme: 'wall', w: 76, lv: 19, intro: 'under',
      waves: [
        { at: 9, foes: [['hound', 14, -2], ['hound', 15, 0], ['hound', 16, 2], ['grave', 17, -3], ['pumpkin', 20, 1], ['eye', 19, -1]] },
        { at: 25, foes: [['grave', 30, -1], ['grave', 31, 2], ['hound', 32, 0], ['eye', 34, -2], ['eye', 35, 2], ['pumpkin', 37, 0]] },
        { at: 41, foes: [['hound', 46, -3], ['hound', 47, 0], ['hound', 48, 3], ['grave', 49, -1], ['grave', 50, 1], ['pumpkin', 53, -2], ['eye', 52, 2]] },
        { at: 57, foes: [['grave', 62, 0], ['grave', 63, -3], ['grave', 64, 3], ['hound', 65, -1], ['hound', 66, 1], ['pumpkin', 69, 0], ['eye', 68, -2]] },
      ],
      things: [
        {
          id: 'crate', t: 'search', x: 23, z: 3.6, look: 'crate', name: '벽돌 상자', give: ['give:potion'],
          say: [['kai', 'calm', '벽돌 사이에 물약이 있어.\n누가 일부러 넣어 뒀네.'], ['rina', 'smile', '산 모양 도장 찍힌 병이야.']],
        },
        {
          id: 'water', t: 'gate', x: 39, z: -3.7, look: 'barrel', name: '고인 물길', need: 'rina', give: ['give:ore:2', 'give:gold:80'],
          say: [['rina', 'calm', '배수로에 물이 고였어.\n얼리면 건널 수 있어.'], ['kai', 'smile', '건너편에 자재 창고다!']],
        },
        {
          id: 'pot', t: 'search', x: 55, z: 3.6, look: 'pot', name: '빈 솥',
          say: [['silphy', 'sad', '죽 솥이에요. 비었어요.'], ['kai', 'calm', '벽 밑에서도 먹였구나.\n혼자 고친다더니.']],
        },
      ],
      barks: [
        bark(10, 'kai', 'rina', 'calm', '재가 사람 흉내를 내.\n흉내일 뿐이야.'),
        bark(10, 'rina', 'kai', 'angry', '수가 많아! 교대해!\n쉬었다 와!'),
        bark(10, 'silphy', 'kai', 'shock', '실피, 벽 타지 마!\n그론이 고친 거야!'),
        bark(50, 'kai', 'rina', 'calm', '그론 씨, 혼자 버티고 있어.\n서두르자.'),
        bark(50, 'rina', 'kai', 'calm', '문 쪽에서 망치 소리 나.\n아직 버티는 거야.'),
        bark(50, 'silphy', 'rina', 'calm', '망치 소리가 느려졌어.\n빨리.'),
      ],
    },
    {
      id: '4-7', name: '성벽 위', era: 'future', kind: 'dungeon', theme: 'wall', w: 80, lv: 20, outro: 'gatefront',
      waves: [
        { at: 8, foes: [['hound', 13, -2], ['hound', 14, 2], ['grave', 15, 0], ['eye', 17, -1], ['eye', 18, 1], ['pumpkin', 20, 0]] },
        { at: 22, foes: [['grave', 27, -1], ['grave', 28, 2], ['hound', 29, 0], ['hound', 30, -3], ['pumpkin', 33, 1], ['pumpkin', 34, -1], ['eye', 32, 3]] },
        { at: 36, foes: [['hound', 41, -3], ['hound', 42, 0], ['hound', 43, 3], ['grave', 44, -1], ['eye', 46, 1], ['eye', 47, -2], ['pumpkin', 48, 2]] },
        { at: 50, foes: [['grave', 55, 0], ['grave', 56, -3], ['grave', 57, 3], ['hound', 58, -1], ['hound', 59, 1], ['pumpkin', 61, -2], ['pumpkin', 62, 2], ['eye', 60, 0]] },
        { at: 63, foes: [['hound', 67, -3], ['hound', 68, 0], ['hound', 69, 3], ['grave', 70, -1], ['grave', 71, 1], ['eye', 72, -2], ['eye', 73, 2], ['pumpkin', 75, 0]] },
      ],
      things: [
        {
          id: 'shield', t: 'search', x: 21, z: -3.7, look: 'shield', name: '방패 걸이', give: ['give:gold:150'],
          say: [['kai', 'calm', '방패 뒤에 주머니가 있어.\n옛날 수비대 월급인가.'], ['rina', 'calm', '받을 사람이 없네.\n벽 고치는 데 쓰자.']],
        },
        {
          id: 'beacon', t: 'search', x: 49, z: 3.7, look: 'fire', name: '꺼진 봉화',
          say: [['kai', 'calm', '봉화대야. 불 붙일까?'], ['rina', 'calm', '볼 사람이 없어.'], ['kai', 'sad', '…그렇네.']],
        },
        { id: 'save', t: 'save', x: 77, z: -3 },
      ],
      barks: [
        bark(10, 'kai', 'rina', 'calm', '벽돌마다 도장이 있어.\n전부 그 사람이 쌓았네.'),
        bark(10, 'rina', 'kai', 'calm', '여기서 마을이 다 보여.\n스물세 명 맞네.'),
        bark(10, 'silphy', 'kai', 'shock', '실피, 여기서 뛰어내리면\n안 돼. 진짜 안 돼.'),
        bark(60, 'kai', 'rina', 'calm', '거인이 문 앞에 있어.\n조각이 거기서 떨려.'),
        bark(60, 'rina', 'kai', 'shock', '저 큰 게 다 재라고?\n다리부터 무너뜨려야겠네.'),
        bark(60, 'silphy', 'kai', 'calm', '실피! 위에서 보면\n다리 약한 데 보여?'),
      ],
    },
    { id: '4-8', name: '성문 앞', era: 'future', kind: 'boss', theme: 'wall', w: 26, lv: 21, boss: 'giant', intro: 'boss_in', outro: 'boss_out' },
  ],
  scenes: {
    intro: {
      skip: '백 년 뒤의 루멘은 재로 덮여 있다. 정오가 오지 않은 지 오래다. 멀리서 망치 소리가 들린다.',
      steps: [
        ['narr', 'calm', '시간문 너머.\n백 년 뒤의 루멘.'],
        ['kai', 'shock', '…여기 광장 맞아?'],
        ['rina', 'calm', '분수 자리야.\n저기 받침만 남았네.'],
        ['silphy', 'calm', '눈이에요? 여름인데.'],
        ['rina', 'calm', '재야. 맛보지 마.'],
        ['silphy', 'sad', '안 먹어요. …쓰네요.'],
        ['kai', 'sad', '종탑이 반밖에 없어.'],
        ['silphy', 'calm', '부두도 없어요.\n배 한 척도 안 보이고.'],
        ['kai', 'calm', '해는 떠 있는데\n왜 이렇게 어둡지.'],
        ['rina', 'sad', '정오가 안 오는 거야.\n아주 오래.'],
        ['kai', 'calm', '우리가 종을 못 고쳐서?'],
        ['rina', 'calm', '…아직 몰라.'],
        ['silphy', 'smile', '백 년 뒤엔 제 벌금도\n없어졌겠죠? 그건 좋네요.'],
        ['kai', 'calm', '넌 이 와중에.'],
        ['silphy', 'calm', '이 와중이니까요.'],
        ['narr', 'calm', '재 사이로 망치 소리가\n멀리서 들린다.'],
        ['kai', 'calm', '사람이 있어. 가 보자.'],
        ['rina', 'calm', '땅 조각도 그쪽이야.'],
      ],
    },
    kid_1: {
      skip: '아이는 재 속에서 쇠를 주워 성벽으로 가져간다.',
      steps: [
        ['재 줍는 아이', 'calm', '재 속에 쇠가 있어요.\n모아 가면 죽을 줘요.'],
        ['kai', 'calm', '누가?'],
        ['재 줍는 아이', 'calm', '성벽 아저씨요. 말은 없는데\n죽은 많이 줘요.'],
        ['silphy', 'smile', '좋은 사람이네.\n말 많고 죽 적은 것보단.'],
      ],
    },
    kid_2: {
      skip: '아이는 이제 벽을 자기들이 본다고 한다.',
      steps: [
        ['재 줍는 아이', 'smile', '아저씨 따라간다면서요.\n벽은 이제 우리가 봐요.'],
        ['kai', 'calm', '할 수 있겠어?'],
        ['재 줍는 아이', 'smile', '쇠는 제가 제일 잘 주워요.'],
      ],
    },
    pray_1: {
      skip: '사당지기는 종이 다시 울려 내일이 오기를 빈다.',
      steps: [
        ['사당지기', 'calm', '종한테 비는 거예요.\n다시 울려 달라고.'],
        ['kai', 'calm', '울리면 뭐가 좋은데요?'],
        ['사당지기', 'calm', '내일이 오죠. 내일이 뭔지는\n잊었지만요.'],
        ['rina', 'sad', '…'],
      ],
    },
    pray_2: {
      skip: '그론이 처음으로 벽을 등졌다는 소문이 돌았다.',
      steps: [
        ['사당지기', 'smile', '그론 씨가 떠났다면서요.\n처음으로 벽을 등졌네요.'],
        ['kai', 'calm', '돌아올 거예요.'],
        ['사당지기', 'smile', '그럼 그것도 빌어 둘게요.'],
      ],
    },
    junk_1: {
      skip: '고물 장수가 가짜 종 조각을 판다.',
      steps: [
        ['고물 장수', 'calm', '종 조각 팔아요. 진짜예요.\n종탑에서 직접 주웠어요.'],
        ['kai', 'shock', '그걸 팔아요?'],
        ['고물 장수', 'calm', '울리지도 않는 종인데요.\n냄비 받침으로 좋아요.'],
        ['rina', 'calm', '…하나만 볼게.\n그냥 쇠네. 다행이다.'],
      ],
    },
    junk_2: {
      skip: '언덕 끝의 비석은 가끔 누가 닦아 놓는다.',
      steps: [
        ['고물 장수', 'calm', '언덕 다녀왔어요?\n그 비석은 안 주워 가요.'],
        ['kai', 'calm', '왜요?'],
        ['고물 장수', 'calm', '가끔 누가 닦아 놓거든요.\n주인 있는 건 안 건드려요.'],
      ],
    },
    tree_1: {
      skip: '백 년 전에 심은 묘목이 무너진 수로를 건너는 하나뿐인 다리가 됐다.',
      steps: [
        ['나무 타는 아이', 'smile', '이 나무요? 다리예요.\n수로 건너는 길은 이거뿐.'],
        ['kai', 'smile', '이거 내가 심었어.'],
        ['나무 타는 아이', 'angry', '거짓말. 백 살 넘은\n나무인데요.'],
        ['rina', 'smile', '기울게 심은 것도 맞아.\n그래서 다리가 됐고.'],
      ],
    },
    tree_2: {
      skip: '수로를 건넌 사람은 나무에 이름을 새긴다.',
      steps: [
        ['나무 타는 아이', 'calm', '나무에 이름 새겨도 돼요.\n건넌 사람은 다 새겨요.'],
        ['kai', 'calm', '난 안 새길래.'],
        ['나무 타는 아이', 'calm', '왜요?'],
        ['kai', 'smile', '심은 사람은 원래 안 새겨.'],
      ],
    },
    old_1: {
      skip: '정오가 오지 않아 하루가 넘어가지 않는다. 노인은 삼십 년째 일흔이다.',
      steps: [
        ['날 세는 노인', 'calm', '오늘이 며칠인지 아나?'],
        ['kai', 'calm', '축제날… 아니, 모르겠어요.'],
        ['날 세는 노인', 'calm', '나도 몰라. 정오가 안 오니\n하루가 안 넘어가.'],
        ['날 세는 노인', 'smile', '덕분에 나는 아직 일흔이야.\n삼십 년째.'],
      ],
    },
    old_2: {
      skip: '거인이 쓰러져도 정오는 오지 않는다.',
      steps: [
        ['날 세는 노인', 'calm', '거인이 쓰러졌다며.\n벽 쪽이 조용하더군.'],
        ['kai', 'smile', '조금 시끄러웠죠.'],
        ['날 세는 노인', 'calm', '그래도 정오는 안 와.\n…올 것 같긴 하고.'],
      ],
    },
    bread_1: {
      skip: '백 년 넘게 이어진 빵집이 빵을 그냥 준다.',
      steps: [
        ['빵집 주인', 'smile', '어서 와요. 빵 가져가요.\n돈은 안 받아요.'],
        ['kai', 'calm', '왜요?'],
        ['빵집 주인', 'smile', '가훈이에요. 배고픈 사람은\n먼저 먹이고 나중에 묻는다.'],
        { do: ['give:potion'] },
        ['rina', 'smile', '좋은 가훈이네.'],
      ],
    },
    bread_2: {
      skip: '빵집 주인이 그론 몫까지 빵을 싸 준다.',
      steps: [
        ['빵집 주인', 'smile', '그론 씨 몫까지 가져가요.\n그 사람은 달라고를 안 해요.'],
        { do: ['give:potion'] },
        ['kai', 'smile', '그건 맞아요.'],
      ],
    },
    cat_1: {
      skip: '귀 끝만 하얀 고양이가 폐허에도 산다.',
      steps: [
        ['폐허 고양이', 'calm', '야옹.'],
        ['silphy', 'shock', '어, 귀 끝이 하얘요.\n부두 고양이랑 똑같네.'],
        ['rina', 'smile', '고양이는 백 년 동안\n안 변한댔잖아.'],
        ['kai', 'calm', '그거 농담 아니었어?'],
      ],
    },
    cat_2: {
      skip: '고양이는 따라오지 않는다. 여기가 집이다.',
      steps: [
        ['폐허 고양이', 'smile', '골골.'],
        ['kai', 'smile', '따라올래?'],
        ['폐허 고양이', 'calm', '…'],
        ['rina', 'calm', '싫대. 여기가 집이래.'],
      ],
    },
    msg_1: {
      skip: '성벽은 그론이 혼자 고친다. 다른 사람이 쌓은 벽은 무너진다.',
      steps: [
        ['벽돌꾼', 'calm', '성벽 가요? 그럼 이것 좀.\n농담이에요. 무거워요.'],
        ['kai', 'calm', '성벽에 누가 있어요?'],
        ['벽돌꾼', 'calm', '그론 씨요. 혼자 고쳐요.\n우린 벽돌만 날라요.'],
        ['silphy', 'calm', '왜 같이 안 고쳐요?'],
        ['벽돌꾼', 'sad', '우리가 쌓으면 무너져서요.\n…그 사람 것만 버텨요.'],
      ],
    },
    msg_2: {
      skip: '벽돌꾼이 쌓은 벽이 처음으로 무너지지 않았다.',
      steps: [
        ['벽돌꾼', 'smile', '오늘 처음으로 내가 쌓은 게\n안 무너졌어요.'],
        ['kai', 'smile', '축하해요.'],
        ['벽돌꾼', 'calm', '내일 무너질 수도 있죠.\n내일이 오면요.'],
      ],
    },
    village: {
      skip: '성벽 아래 마을에서 그론을 만났다. 그는 혼자 벽을 고치고, 일행에게 벽 밖을 맡긴다.',
      steps: [
        ['narr', 'calm', '성벽 아래의 마을.\n지붕마다 재가 쌓였다.'],
        ['narr', 'calm', '벽 위에서 한 남자가\n혼자 돌을 쌓고 있다.'],
        ['kai', 'calm', '저기요! 여기 조각…'],
        ['gron', 'calm', '돌.'],
        ['kai', 'calm', '네?'],
        ['gron', 'calm', '발밑. 밟고 있다.'],
        ['kai', 'shock', '아, 죄송해요.'],
        ['silphy', 'smile', '말 진짜 짧다.\n배달 주소도 저렇게 쓰나.'],
        ['rina', 'calm', '벽을 혼자 고쳐요?'],
        ['gron', 'calm', '응.'],
        ['rina', 'calm', '얼마나 됐어요?'],
        ['gron', 'calm', '오래.'],
        ['kai', 'calm', '저희도 도울게요.'],
        ['gron', 'calm', '…쌓아 봤나.'],
        ['kai', 'smile', '아뇨. 근데 무너뜨리는 건\n많이 해 봤어요.'],
        ['gron', 'calm', '그럼 밖을 맡아.\n재가 일면 온다.'],
        ['silphy', 'calm', '뭐가요?'],
        ['gron', 'calm', '재가.'],
      ],
    },
    elder_1: {
      skip: '마을에는 스물두 명, 그론까지 스물셋이 산다.',
      steps: [
        ['촌장 할머니', 'smile', '손님이 다 오네.\n삼십 년 만인가, 어제인가.'],
        ['kai', 'calm', '여긴 몇 명이나 살아요?'],
        ['촌장 할머니', 'calm', '스물둘. 그론까지 스물셋.\n걔는 자기를 안 세지만.'],
      ],
    },
    elder_2: {
      skip: '촌장은 그론이 벽 말고 다른 것을 보게 되어 기쁘다.',
      steps: [
        ['촌장 할머니', 'smile', '그론을 데려간다고?\n잘됐어. 좀 쉬게 해 줘.'],
        ['kai', 'calm', '쉬진 못할 텐데요.'],
        ['촌장 할머니', 'smile', '벽 말고 다른 걸 보는 게\n걔한텐 쉬는 거야.'],
      ],
    },
    shop_1: {
      skip: '백 년 전에 구한 조종사의 후손이 가게를 한다. 손님에게 덤을 준다.',
      steps: [
        ['조종사네 가게', 'smile', '어서 와요. 하늘 가게예요.\n하늘은 못 가지만요.'],
        ['silphy', 'calm', '간판에 비공정이 있네요.'],
        ['조종사네 가게', 'calm', '할아버지의 할아버지가\n조종사였대요.'],
        ['조종사네 가게', 'smile', '불타는 배에서 누가 꺼내 줬대요.\n그 뒤로 손님한텐 덤을 줘요.'],
        { if: ['!f:pilot_gift'], then: [{ do: ['give:ore:3', 'flag:pilot_gift'] }] },
        { do: ['give:potion'] },
        ['kai', 'smile', '덤이 본품보다 많은데요.'],
      ],
    },
    shop_2: {
      skip: '조종사네 가게가 오늘의 덤을 준다.',
      steps: [
        ['조종사네 가게', 'smile', '성벽이 버텼으니 장사해야죠.\n자, 오늘의 덤.'],
        { if: ['!f:pilot_gift'], then: [{ do: ['give:ore:3', 'flag:pilot_gift'] }] },
        { do: ['give:potion'] },
        ['silphy', 'smile', '여긴 덤만 팔아요?'],
      ],
    },
    wkid_1: {
      skip: '아이가 벽에 해와 하늘을 나는 배를 그렸다.',
      steps: [
        ['벽 그리는 아이', 'smile', '벽에 해 그렸어요.\n진짜 해는 색이 없어서요.'],
        ['silphy', 'calm', '옆에 건 뭐야? 새?'],
        ['벽 그리는 아이', 'calm', '배요. 하늘 나는 배.\n옛날엔 있었대요.'],
        ['silphy', 'smile', '있었지. 엄청 빨랐어.'],
      ],
    },
    wkid_2: {
      skip: '아이는 벌금이 뭔지 모른다.',
      steps: [
        ['벽 그리는 아이', 'shock', '누나 진짜 그 배 탔어요?'],
        ['silphy', 'smile', '몰았지. 벌금도 냈고.'],
        ['벽 그리는 아이', 'calm', '벌금이 뭐예요?'],
        ['silphy', 'calm', '…좋은 세상이네, 여기.'],
      ],
    },
    farm_1: {
      skip: '백 년 전에 판 우물 덕분에 재 속에서 감자가 자란다.',
      steps: [
        ['밭지기', 'smile', '감자예요. 재 속에서\n감자가 난다니 웃기죠.'],
        ['kai', 'calm', '물은 어디서 나요?'],
        ['밭지기', 'calm', '우물이요. 백 년 전에\n어떤 고집쟁이가 팠대요.'],
        ['rina', 'smile', '고집쟁이한테\n고마워해야겠네.'],
      ],
    },
    farm_2: {
      skip: '그론은 감자를 생으로 먹는다.',
      steps: [
        ['밭지기', 'calm', '그론 씨한테 감자 좀 전해요.\n생으로 먹는 사람이에요.'],
        ['kai', 'shock', '생으로요?'],
        ['밭지기', 'calm', '익히라고 하면 "바쁘다." 끝.'],
      ],
    },
    youth_1: {
      skip: '청년은 그론이 왜 혼자 벽을 고치는지 답답해한다.',
      steps: [
        ['벽돌 청년', 'angry', '그론 씨는 왜 혼자 해요?\n나도 팔 있는데.'],
        ['kai', 'calm', '물어봤어요?'],
        ['벽돌 청년', 'angry', '물어봤죠. "무겁다." 끝.'],
        ['rina', 'smile', '걱정한 거네. 한 마디로.'],
      ],
    },
    youth_2: {
      skip: '그론이 도장 찍힌 망치 하나를 청년에게 두고 갔다.',
      steps: [
        ['벽돌 청년', 'smile', '망치 하나 두고 갔어요.\n도장 찍힌 걸로.'],
        ['kai', 'calm', '뭐라고 하면서요?'],
        ['벽돌 청년', 'smile', '"써." 끝.'],
      ],
    },
    herb_1: {
      skip: '재에서 나는 풀은 쓰다.',
      steps: [
        ['약초꾼', 'calm', '재에서도 풀은 나요.\n쓰기만 하지.'],
        ['silphy', 'calm', '먹어 봤어요. 써요.'],
        ['약초꾼', 'shock', '재를 드셨어요?'],
        ['rina', 'calm', '얘는 원래 그래요.'],
      ],
    },
    herb_2: {
      skip: '우물물로 키운 풀은 쓰지 않다.',
      steps: [
        ['약초꾼', 'smile', '우물물로 키우니까\n풀이 안 써요. 좀 싱겁죠.'],
        ['kai', 'calm', '싱거운 게 좋은 거예요?'],
        ['약초꾼', 'smile', '쓴 것만 먹던 사람한텐요.'],
      ],
    },
    gron_1: {
      skip: '그론의 망치에는 백 년 전 부두 대장간과 같은 산 모양 도장이 있다.',
      steps: [
        ['kai', 'calm', '그 망치, 도장이 있네요.\n산 모양.'],
        ['gron', 'calm', '집안 거.'],
        ['silphy', 'shock', '부두 대장간! 나사 아저씨!'],
        ['gron', 'calm', '…모르는 사람이다.'],
        ['silphy', 'smile', '그분은 말 많으셨는데.\n어디서 끊긴 거지.'],
      ],
    },
    gron_2: {
      skip: '언덕의 비석은 그론이 세웠다. 끝의 하나만 원래 있던 것이다.',
      steps: [
        ['gron', 'calm', '언덕 갔다 왔나.'],
        ['kai', 'sad', '…네.'],
        ['gron', 'calm', '끝의 비석은 내가 안 세웠다.\n있던 거다.'],
        ['rina', 'calm', '다른 비석들은요?'],
        ['gron', 'calm', '내가. 전부.'],
      ],
    },
    keeper_1: {
      skip: '문밖은 들판, 그 너머가 언덕이다. 재가 일면 돌아와야 한다.',
      steps: [
        ['문지기', 'calm', '밖은 들판, 그 너머가 언덕.\n재가 일면 돌아와요.'],
        ['kai', 'calm', '재가 일면요?'],
        ['문지기', 'calm', '재가 일어서서 걸어요.\n농담 같죠. 저도 그랬어요.'],
      ],
    },
    keeper_2: {
      skip: '거인이 쓰러진 자리에 풀 한 포기가 났다.',
      steps: [
        ['문지기', 'smile', '성문 앞이 깨끗해요.\n거인 자리에 풀이 났어요.'],
        ['kai', 'shock', '벌써요?'],
        ['문지기', 'smile', '한 포기요.\n다들 구경 가요.'],
      ],
    },
    road_1: {
      skip: '백 년 전에 놓은 다리 덕분에 길이 이어졌다. 다리 너머 끊긴 길 끝에 무언가 산다.',
      steps: [
        ['길지기', 'smile', '이 길, 원래 끊겨 있었대요.\n백 년 전에 다리를 놨죠.'],
        ['길지기', 'calm', '만들던 사람이 관두려는데\n누가 재료를 구해 줬다나.'],
        ['kai', 'smile', '누군지 알 것 같은데요.'],
        ['길지기', 'calm', '다리 너머는 가지 마요.\n끊긴 길 끝에 뭐가 살아요.'],
        ['rina', 'calm', '뭐가?'],
        ['길지기', 'calm', '메아리요. 자기 발소리가\n먼저 걸어온대요.'],
      ],
    },
    road_2: {
      skip: '길지기가 끊긴 길 너머를 시대 지도에 표시해 뒀다.',
      steps: [
        ['길지기', 'calm', '다리 너머요? 지도에\n표시해 놨어요. 가지 말라고.'],
        ['silphy', 'smile', '가지 말라는 표시가\n제일 좋은 길 안내예요.'],
        ['길지기', 'shock', '…그 표시 지울까 봐요.'],
      ],
    },
    hill: {
      skip: '묘지 언덕을 넘었다. 성벽이 보인다.',
      steps: [
        {
          if: ['f:grave_seen'],
          then: [
            ['kai', 'calm', '아까 그 비석. 오래된 거면\n우리 때 얘기잖아.'],
            ['rina', 'calm', '같은 이름일 수도 있지.\n흔한 이름이야.'],
            ['kai', 'angry', '하나도 안 흔해.'],
            ['silphy', 'calm', '…'],
            ['silphy', 'smile', '카이 씨. 저기 성벽 보여요.\n가요. 언덕은 추워요.'],
            ['kai', 'sad', '…종 고치면 저것도\n없던 일이 되는 거지?'],
            ['rina', 'calm', '가자.'],
          ],
          else: [
            ['kai', 'calm', '언덕 끝에 뭐 있었는데.\n비석 같은 거.'],
            ['rina', 'calm', '그냥 지나가자.\n성벽이 먼저야.'],
            ['kai', 'calm', '너 방금 빨리 걸었어.'],
            ['rina', 'smile', '추워서.'],
          ],
        },
      ],
    },
    under: {
      skip: '재가 사람 모양으로 일어선다. 그론은 혼자 문을 지키러 가고, 일행이 성벽 아래를 맡는다.',
      steps: [
        ['narr', 'calm', '성벽 아래. 재가 일어선다.\n사람 모양으로.'],
        ['kai', 'calm', '저게 걸어오는 재구나.'],
        ['gron', 'calm', '문이 뚫리면 끝이다.'],
        ['kai', 'calm', '문은 누가 지켜요?'],
        ['gron', 'calm', '내가.'],
        ['silphy', 'shock', '혼자요? 또요?'],
        ['gron', 'calm', '늘 그랬다.'],
        ['rina', 'calm', '그럼 여긴 우리가 맡을게요.\n문 앞에서 봐요.'],
        ['gron', 'calm', '…늦지 마라.'],
        ['kai', 'smile', '방금 세 글자 넘었어.'],
      ],
    },
    gatefront: {
      skip: '성문 앞에 재가 산처럼 뭉쳐 거인이 됐다. 그론이 혼자 문 앞에 서 있다.',
      steps: [
        ['narr', 'calm', '성벽 위에서 문이 보인다.\n재가 산처럼 뭉치고 있다.'],
        ['silphy', 'shock', '저거 사람 모양이에요.\n엄청 큰 사람.'],
        ['rina', 'calm', '재의 거인.\n땅 조각이 저 안에 있어.'],
        ['kai', 'calm', '그론은?'],
        ['narr', 'calm', '문 앞에 한 사람이 서 있다.\n망치 하나를 들고.'],
        ['kai', 'angry', '진짜 혼자 서 있네!\n뛰어!'],
      ],
    },
    boss_in: {
      skip: '성문 앞. 그론이 문을 막고, 일행이 재의 거인의 다리부터 친다.',
      steps: [
        ['narr', 'calm', '성문 앞. 재의 거인이\n문 위로 팔을 든다.'],
        ['gron', 'calm', '왔나.'],
        ['kai', 'calm', '늦었어요?'],
        ['gron', 'calm', '아니.'],
        ['silphy', 'shock', '저걸 어떻게 쓰러뜨려요?\n머리가 구름에 있는데.'],
        ['gron', 'calm', '다리부터.'],
        ['rina', 'calm', '다리를 무너뜨리면\n몸이 내려오겠네.'],
        ['gron', 'calm', '응.'],
        ['kai', 'smile', '설명 진짜 편하다.\n다리! 그다음 머리! 끝!'],
        ['gron', 'calm', '…문은 내가 막는다.\n너희는 쳐라.'],
        ['narr', 'calm', '거인의 가슴에서\n땅 조각이 누렇게 빛난다.'],
        ['kai', 'angry', '간다!'],
      ],
    },
    boss_out: {
      skip: '재의 거인이 무너졌다. 마을 사람들이 벽을 맡겠다고 나서고, 그론이 함께한다. 땅 조각을 얻었다.',
      steps: [
        ['narr', 'calm', '거인이 무너진다.\n재가 그냥 재로 돌아간다.'],
        ['kai', 'calm', '땅 조각이다.\n…따뜻하네. 흙 같아.'],
        ['rina', 'calm', '그론 씨, 문은요?'],
        ['gron', 'calm', '멀쩡하다.'],
        ['silphy', 'smile', '문 말고 본인이 멀쩡한지\n물은 거 아니에요?'],
        ['gron', 'calm', '나도.'],
        ['narr', 'calm', '마을 사람들이 벽 위에서\n내려다보고 있다.'],
        ['촌장 할머니', 'smile', '그론. 따라가.'],
        ['gron', 'calm', '벽이 있다.'],
        ['촌장 할머니', 'calm', '벽은 우리가 봐. 스물둘이\n쌓으면 하나는 버티겠지.'],
        ['벽돌 청년', 'angry', '맨날 무겁다고만 하고!\n들어 보지도 못하게!'],
        ['gron', 'calm', '…무겁다.'],
        ['벽돌 청년', 'angry', '그러니까 같이 들자고요!'],
        ['gron', 'calm', '…'],
        ['kai', 'calm', '그론. 종을 고치면\n정오가 다시 와요.'],
        ['kai', 'calm', '재도 안 일어나고요.\n벽 고칠 일도 없어져요.'],
        ['gron', 'calm', '일이 없어지나.'],
        ['rina', 'smile', '다른 일이 생기겠죠.\n지붕 고치기라든가.'],
        ['gron', 'smile', '…그건 좋다.'],
        ['gron', 'calm', '망치 하나 두고 간다.\n도장 찍힌 걸로.'],
        ['silphy', 'shock', '오, 방금 길었다!\n두 줄이나 말했어요!'],
        ['gron', 'calm', '가자.'],
        { do: ['join:gron'] },
        ['narr', 'calm', '땅 조각을 얻었다.\n그론이 함께한다.'],
      ],
    },
  },
  notes: [
    {
      id: 'n4_board', name: '마지막 축제 알림',
      text: '알림. 올해는 종에 오를 분이 없습니다. 기사단은 지난겨울 마지막 한 분까지 떠났습니다. 축제는 예정대로 엽니다. 정오에는 광장에 모여 주세요. 종이 울리지 않아도 놀라지 마세요. — 축제 위원회 (위원 한 명)',
    },
    {
      id: 'n4_diary', name: '재 묻은 일기',
      text: '정오가 됐는데 종이 안 울렸다. 다들 조금 기다렸다. 그다음 날도 기다렸다. 그다음 날이 왔는지는 모르겠다. 해가 그 자리에 있다. 종탑 쪽에서 재가 내린다. 옆집 지붕이 어제는 있었는데, 옆집이 원래 있었는지 모르겠다.',
    },
    {
      id: 'n4_tree', name: '나무다리의 이름들',
      text: "수로를 건넌 사람은 나무에 이름을 새긴다. 맨 아래 글씨는 백 년 전 것이다. '물은 내가 줬다 — 묘목 할머니'. 그 위로 이름이 예순 개쯤 있다. 맨 위는 어제 새긴 것이다. '쇠 제일 잘 줍는 사람'.",
    },
    {
      id: 'n4_wall', name: '성벽 일지',
      text: '돌 서른. 무너진 데 둘. / 돌 스물. 무너진 데 넷. / 돌 마흔. 재가 일었다. 문은 버텼다. / 청년이 돕겠다고 했다. 무겁다고 했다. / 사실 무겁지 않다. 무너질 때 밑에 있으면 안 된다. / 돌 서른. 손님 셋. 죽이 모자랐다. 내일 더 끓인다.',
    },
    {
      id: 'n4_fort', name: '요새의 마지막 기록',
      text: '하늘 요새는 종이 멈춘 해에 내려앉았다. 떨어진 것이 아니라 내려앉았다고 적는다. 바람이 먼저 그쳤다. 무기고 창문은 끝까지 닫혀 있었다. 백 년 전 누가 열어 둔 뒤로 규칙이 생겼기 때문이다.',
    },
  ],
};
