/**
 * 3장 바람의 전쟁 (과거, 100년 전). 구역 8개: 3-1 … 3-8.
 * 실피는 3-1 에서 npc 로 처음 만나고 3-8 outro 에서 합류한다 (join:silphy + fix:none).
 * 여기서 켜는 분기 값: sapling (3-1 묘목 → 4-1 나무다리), time_jar (3-1 항아리에 넣어 둔 동전 → 4-1 에서 꺼낸다).
 */
import type { Chapter, Face, Say } from './types.ts';

/** 틈의 기사가 건네는 말: a 가 앞에 나와 있을 때 who 가 말한다 */
const bark = (at: number, a: string, who: string, face: Face, text: string): { at: number; if: string[]; lines: Say[] } => ({ at, if: [`a:${a}`], lines: [[who, face, text]] });

export const ch3: Chapter = {
  n: 3,
  name: '바람의 전쟁',
  blurb: '백 년 전 루멘. 하늘에서는 비공정이 싸우고, 광장에서는 축제를 준비한다.',
  zones: [
    {
      id: '3-1', name: '백 년 전 루멘', era: 'past', kind: 'town', theme: 'lumen', w: 56, lv: 9, intro: 'intro',
      things: [
        { id: 'save', t: 'save', x: 6, z: -3 },
        {
          id: 'ehrin', t: 'npc', x: 10, z: -2, look: 'knight:wind:f', name: '에어린', if: ['!ch:3'],
          talk: [{ if: ['z:3-4'], scene: 'ehrin_2' }, { scene: 'ehrin_1' }],
        },
        {
          id: 'ehrin_spot', t: 'search', x: 10, z: -2.4, look: 'shrine', name: '종탑 앞 꽃', if: ['ch:3'],
          say: [
            ['narr', 'calm', '누가 꽃을 놓고 갔다.\n배달 끈으로 묶여 있다.'],
            ['silphy', 'calm', '…'],
            ['kai', 'sad', '실피.'],
            ['silphy', 'smile', '매듭이 엉망이네요.\n제가 묶은 거 맞아요.'],
          ],
        },
        {
          id: 'guard', t: 'npc', x: 14, z: -3.2, look: 'knight:fire:m', name: '종탑 경비병',
          talk: [{ if: ['ch:3'], scene: 'guard_2' }, { scene: 'guard_1' }],
        },
        {
          id: 'granny', t: 'npc', x: 20, z: 3, look: 'merchant', name: '묘목 할머니',
          talk: [{ if: ['f:sapling'], scene: 'granny_2' }, { scene: 'granny_1' }],
        },
        {
          id: 'fest', t: 'npc', x: 26, z: -2.6, look: 'clerk', name: '축제 위원',
          talk: [{ if: ['ch:3'], scene: 'fest_2' }, { scene: 'fest_1' }],
        },
        {
          id: 'smith', t: 'npc', x: 31, z: -3, look: 'smith', name: '대장장이',
          talk: [{ if: ['ch:3'], scene: 'smith_2' }, { scene: 'smith_1' }],
        },
        {
          id: 'cat', t: 'npc', x: 38, z: 2.6, look: 'cat', name: '부두 고양이',
          talk: [{ if: ['z:3-2'], scene: 'cat_2' }, { scene: 'cat_1' }],
        },
        {
          id: 'clerk', t: 'npc', x: 44, z: -3, look: 'clerk', name: '부두 접수원',
          talk: [{ if: ['ch:3'], scene: 'clerk_3' }, { if: ['z:3-3'], scene: 'clerk_2' }, { scene: 'clerk_1' }],
        },
        {
          id: 'porter', t: 'npc', x: 47, z: 3, look: 'merchant', name: '짐꾼',
          talk: [{ if: ['ch:3'], scene: 'porter_2' }, { scene: 'porter_1' }],
        },
        {
          id: 'silphy', t: 'npc', x: 51, z: 0, look: 'knight:wind:f', name: '배달부', if: ['!z:3-2'],
          talk: [{ if: ['f:sapling'], scene: 'silphy_b' }, { scene: 'silphy_a' }],
        },
        // 뒤질 곳
        {
          id: 'jar', t: 'search', x: 8, z: 3.3, look: 'pot', name: '금 간 항아리', give: ['flag:time_jar'],
          say: [
            ['rina', 'calm', '벽 틈에 낀 항아리네.\n아무도 안 건드릴 자리야.'],
            ['kai', 'smile', '동전 넣어 두자.\n백 년 뒤에 꺼내 보게.'],
            ['rina', 'smile', '이자가 붙으면 좋겠다.'],
          ],
        },
        {
          id: 'shrine', t: 'search', x: 12, z: 3.5, look: 'shrine', name: '작은 사당', give: ['give:gold:40'],
          say: [
            ['rina', 'calm', '종 모양 사당이야.\n누가 동전을 올려 뒀네.'],
            ['kai', 'calm', '가져가도 돼?'],
            ['rina', 'smile', '소원 하나 빌고 가져가.'],
          ],
        },
        {
          id: 'board', t: 'search', x: 17, z: -3.6, look: 'board', name: '알림판', give: ['note:n3_notice'],
          say: [
            ['narr', 'calm', '축제 알림이 붙어 있다.'],
            ['kai', 'calm', '글씨체가 백 년 전이네.'],
            ['rina', 'smile', '글씨체는 그대로야.\n네가 못 읽는 거지.'],
          ],
        },
        {
          id: 'sapling', t: 'search', x: 23, z: 3.3, look: 'pot', name: '빈 화단', give: ['flag:sapling'],
          say: [
            ['kai', 'smile', '여기다 심으면 되지?\n흙이 따뜻하네.'],
            ['rina', 'calm', '똑바로 세워. 기울었어.'],
            ['kai', 'calm', '나무는 알아서 서.'],
          ],
          owner: { npc: 'granny', say: [['묘목 할머니', 'smile', '물은 내가 줄게.\n고마워, 젊은이.']] },
        },
        {
          id: 'books', t: 'search', x: 28, z: -3.8, look: 'books', name: '위원회 책장', give: ['note:n3_ledger'],
          say: [
            ['narr', 'calm', '축제 위원회의 장부다.\n올해 칸이 채워져 있다.'],
            ['rina', 'sad', '…에어린. 부두 배달소.'],
          ],
          owner: { npc: 'fest', say: [['축제 위원', 'shock', '그건 보시면 안 되는데…\n뭐, 다 아는 얘기니까요.']] },
        },
        {
          id: 'anvilbox', t: 'search', x: 33, z: -3.5, look: 'anvil', name: '모루 옆 자투리', give: ['give:ore:2'],
          say: [['kai', 'calm', '쇠 조각이 남아 있다.\n산 모양 도장이 찍혔네.']],
          owner: { npc: 'smith', say: [['대장장이', 'calm', '자투리는 가져가.\n도장값은 안 받을게.']] },
        },
        {
          id: 'stall', t: 'search', x: 36, z: -3.4, look: 'stall', name: '가판대', give: ['give:potion'],
          say: [
            ['kai', 'calm', '주인 없는 가판대다.\n물약 하나가 굴러다녀.'],
            ['rina', 'calm', '돈은 놓고 가.'],
            ['kai', 'shock', '백 년 뒤 돈인데?'],
            ['rina', 'calm', '그래도 놓고 가.'],
          ],
        },
        {
          id: 'barrel', t: 'search', x: 41, z: 3.5, look: 'barrel', name: '통',
          say: [['kai', 'sad', '빈 통이다.\n생선 냄새만 들었네.']],
        },
        {
          id: 'drawer', t: 'search', x: 45.5, z: -3.7, look: 'crate', name: '접수대 서랍', give: ['note:n3_fines'],
          say: [
            ['narr', 'calm', '벌금 고지서 묶음이다.\n이름이 전부 같다.'],
            ['kai', 'smile', '실피, 실피, 실피…\n누군지 몰라도 빠르네.'],
          ],
          owner: { npc: 'clerk', say: [['부두 접수원', 'angry', '본인한테 좀 전해 주세요.\n열두 장째예요.']] },
        },
        {
          id: 'bag', t: 'search', x: 53, z: -3.4, look: 'chest0', name: '배달 상자', give: ['note:n3_ehrin'],
          say: [['narr', 'calm', '배달 상자가 열려 있다.\n맨 위에 쪽지가 있다.']],
          owner: { npc: 'silphy', say: [['silphy', 'angry', '남의 상자를 왜 봐요!\n…그 쪽지는 제 거예요.']] },
        },
      ],
    },
    {
      id: '3-2', name: '비공정 부두', era: 'past', kind: 'field', theme: 'airship', w: 64, lv: 10, intro: 'dock',
      waves: [
        { at: 8, foes: [['wolf', 13, -1], ['wolf', 15, 2], ['hare', 18, 0]] },
        { at: 24, foes: [['wolf', 29, 1], ['icegolem', 31, -1], ['sylph', 33, -2], ['hare', 35, 2]] },
        { at: 40, foes: [['wolf', 45, -2], ['wolf', 46, 2], ['icegolem', 48, 0], ['sylph', 51, 1]] },
      ],
      things: [
        {
          id: 'crate', t: 'search', x: 21, z: -3.6, look: 'crate', name: '화물 상자', give: ['give:ore:1'],
          say: [['kai', 'calm', '나사가 한 줌 들었다.\n비공정에서 빠진 건가.'], ['rina', 'calm', '그럼 저 배는 타지 말자.']],
        },
        {
          id: 'barrel', t: 'search', x: 38, z: 3.6, look: 'barrel', name: '보급 통', give: ['give:potion'],
          say: [['rina', 'calm', '군용 보급품이야.\n물약이 하나 남았어.']],
        },
        {
          id: 'tank', t: 'gate', x: 58, z: -3.6, look: 'barrel', name: '새는 물탱크', need: 'rina', give: ['give:gold:60'],
          say: [['rina', 'calm', '새는 물을 얼리면\n발판이 되겠네.'], ['kai', 'smile', '위에 주머니 있어!\n누가 숨겨 놨나 봐.']],
        },
      ],
      barks: [
        bark(6, 'kai', 'rina', 'calm', '눈 늑대는 달려들기 전에\n한 번 웅크려.'),
        bark(6, 'rina', 'kai', 'calm', '웅크리면 옆으로 미끄러져!\n내가 봤어!'),
        bark(26, 'kai', 'rina', 'calm', '얼음 골렘은 앞이 단단해.\n위에서 찍어.'),
        bark(26, 'rina', 'kai', 'shock', '위에서 찍어! 창으로!\n…창으로 그게 돼?'),
        bark(44, 'kai', 'rina', 'smile', '아까 그 배달부,\n거짓말 못하는 얼굴이더라.'),
        bark(44, 'rina', 'kai', 'angry', '조각 처음 듣는다더니!\n나 속았어!'),
      ],
    },
    {
      id: '3-3', name: '불타는 갑판', era: 'past', kind: 'field', theme: 'airship', w: 70, lv: 11, intro: 'deck',
      waves: [
        { at: 8, foes: [['fboar', 13, 0], ['wolf', 15, -2], ['imp', 17, 2]] },
        { at: 22, foes: [['lava', 27, 0], ['wolf', 28, 2], ['flizard', 31, -2], ['flizard', 33, 2]] },
        { at: 38, foes: [['fboar', 43, -1], ['fboar', 44, 2], ['lava', 46, 0], ['imp', 48, -2], ['hare', 50, 1]] },
        { at: 54, foes: [['wolf', 59, -2], ['fboar', 60, 1], ['sylph', 62, -1], ['imp', 63, 2], ['flizard', 66, 0]] },
      ],
      things: [
        {
          id: 'crate', t: 'search', x: 19, z: 3.6, look: 'crate', name: '그을린 상자',
          say: [['kai', 'sad', '다 탔어. 재밖에 없네.'], ['rina', 'calm', '네가 태운 건 아니니까\n그런 얼굴 하지 마.']],
        },
        {
          id: 'rack', t: 'search', x: 51, z: -3.6, look: 'rack', name: '무기 걸이', give: ['give:gold:80'],
          say: [['kai', 'calm', '무기는 다 가져갔고\n월급 주머니만 남았어.'], ['rina', 'calm', '급하게 내렸나 보네.']],
        },
        {
          id: 'net', t: 'gate', x: 35, z: -3.7, look: 'crate', name: '기름 묻은 그물', need: 'kai', give: ['give:ore:2'],
          say: [['kai', 'smile', '그물은 태우면 되지.\n안에 상자가 있어.'], ['rina', 'calm', '배가 이미 타고 있는데\n더 태운다고.']],
        },
      ],
      barks: [
        bark(6, 'kai', 'rina', 'calm', '불끼리는 잘 안 통해.\n힘들면 나랑 바꿔.'),
        bark(6, 'rina', 'kai', 'smile', '불타는 놈들은 너한테 약해.\n다 얼려 버려!'),
        bark(36, 'kai', 'rina', 'calm', '배가 기울어.\n오른쪽으로 계속 가.'),
        bark(36, 'rina', 'kai', 'calm', '이 배 누가 몰던 거지.\n사람은 다 내렸나?'),
        bark(56, 'kai', 'rina', 'calm', '구름 다리가 보여.\n배달부도 저기 있어.'),
        bark(56, 'rina', 'kai', 'smile', '저기 뛰는 거 배달부지?\n진짜 빠르네.'),
      ],
    },
    {
      id: '3-4', name: '구름 다리', era: 'past', kind: 'field', theme: 'skyfort', w: 72, lv: 12, intro: 'bridge',
      waves: [
        { at: 8, foes: [['wolf', 13, -1], ['wolf', 14, 2], ['sylph', 16, -2], ['hare', 18, 0]] },
        { at: 22, foes: [['icegolem', 27, 0], ['wolf', 28, -2], ['wolf', 29, 2], ['sylph', 31, 1], ['hare', 33, -1]] },
        { at: 42, foes: [['wolf', 47, -2], ['wolf', 48, 2], ['sylph', 49, 0], ['sylph', 51, -1], ['hare', 53, 1]] },
        { at: 56, foes: [['icegolem', 61, -1], ['icegolem', 62, 2], ['wolf', 63, 0], ['hare', 66, -2], ['hare', 67, 2]] },
      ],
      things: [
        { id: 'save', t: 'save', x: 38, z: -3 },
        {
          id: 'chest', t: 'search', x: 20, z: 3.6, look: 'chest0', name: '보초의 궤짝', give: ['give:potion'],
          say: [['kai', 'calm', '보초가 두고 간 궤짝이다.\n물약이랑… 먹다 만 빵.'], ['rina', 'calm', '빵은 놔둬.']],
        },
        {
          id: 'rail', t: 'search', x: 40, z: 3.7, look: 'crate', name: '부서진 난간',
          say: [['kai', 'shock', '난간이 없어. 아래가 그냥\n구름이야.'], ['rina', 'calm', '그럼 왜 들여다봐.']],
        },
        {
          id: 'gap', t: 'gate', x: 60, z: -3.8, look: 'crystal', name: '벌어진 틈', need: 'silphy', give: ['give:gold:120', 'give:ore:2'],
          say: [['silphy', 'smile', '이 정도는 한 걸음이죠.\n배달부 지름길이에요.'], ['kai', 'shock', '저길 건넌다고?']],
        },
      ],
      barks: [
        bark(20, 'kai', 'rina', 'calm', '다리가 흔들려.\n뛰지 마.'),
        bark(20, 'rina', 'kai', 'sad', '아래 봤어? 보지 마.\n나 봤는데 후회 중이야.'),
        bark(50, 'kai', 'rina', 'sad', '에어린이라는 사람,\n아까 종탑 앞에 있었지.'),
        bark(50, 'rina', 'kai', 'angry', '언니를 종에 올린다고?\n말이 돼, 그게?'),
        bark(50, 'silphy', 'kai', 'calm', '실피, 다리에서 뛰지 마.\n…아니다. 뛰어도 돼.'),
      ],
    },
    {
      id: '3-5', name: '하늘 요새 외벽', era: 'past', kind: 'dungeon', theme: 'skyfort', w: 74, lv: 12, intro: 'wall',
      waves: [
        { at: 8, foes: [['wolf', 13, -1], ['wolf', 14, 2], ['icegolem', 16, 0], ['sylph', 17, -2], ['hare', 19, 2]] },
        { at: 24, foes: [['sylph', 29, -2], ['sylph', 30, 2], ['hare', 33, 0], ['hare', 34, -3], ['wolf', 31, 0]] },
        { at: 40, foes: [['icegolem', 45, -1], ['icegolem', 46, 2], ['wolf', 47, 0], ['wolf', 48, -3], ['sylph', 50, 1], ['hare', 52, -1]] },
        { at: 56, foes: [['wolf', 61, -2], ['wolf', 62, 2], ['icegolem', 63, 0], ['sylph', 65, -1], ['sylph', 66, 2], ['hare', 68, 0]] },
      ],
      things: [
        {
          id: 'crystal', t: 'search', x: 36, z: -3.7, look: 'crystal', name: '바람 맺힌 수정', give: ['give:acc:air'],
          say: [
            ['narr', 'calm', '수정 틈에 깃털 귀걸이가\n끼어 있다. 가볍다.'],
            ['kai', 'smile', '이거 끼면 더 높이 뛸 것\n같은데.'],
            ['rina', 'calm', '기분 탓이야. 그래도 껴.'],
          ],
        },
        {
          id: 'pot', t: 'search', x: 54, z: 3.6, look: 'pot', name: '빗물 항아리',
          say: [['rina', 'calm', '구름 물을 받는 항아리네.\n비어 있어.'], ['kai', 'calm', '구름 위라 비가 안 오잖아.'], ['rina', 'smile', '…그러네.']],
        },
      ],
      barks: [
        bark(12, 'kai', 'rina', 'calm', '바람 정령은 떠 있어.\n뛰어서 쳐.'),
        bark(12, 'rina', 'kai', 'shock', '토끼가 뿔을 쏴!\n뛰어넘어!'),
        bark(44, 'kai', 'rina', 'calm', '종소리 아직 안 났어.\n아직이야.'),
        bark(44, 'rina', 'kai', 'angry', '정오 전에 가야 돼.\n빨리, 더 빨리.'),
      ],
    },
    {
      id: '3-6', name: '요새 무기고', era: 'past', kind: 'dungeon', theme: 'skyfort', w: 76, lv: 13,
      waves: [
        { at: 8, foes: [['icegolem', 13, 0], ['icegolem', 14, -3], ['wolf', 15, 2], ['hare', 18, -1], ['hare', 19, 2]] },
        { at: 24, foes: [['wolf', 29, -2], ['wolf', 30, 0], ['wolf', 31, 2], ['sylph', 33, -1], ['sylph', 34, 1], ['icegolem', 35, 3]] },
        { at: 40, foes: [['icegolem', 45, -1], ['icegolem', 46, 2], ['hare', 49, -3], ['hare', 50, 0], ['hare', 51, 3], ['sylph', 48, 1]] },
        { at: 57, foes: [['wolf', 62, -2], ['wolf', 63, 2], ['icegolem', 64, 0], ['sylph', 66, -2], ['sylph', 67, 2], ['hare', 69, 0]] },
      ],
      things: [
        {
          id: 'rack', t: 'search', x: 21, z: -3.7, look: 'rack', name: '무기 걸이', give: ['give:ore:2'],
          say: [['kai', 'calm', '창이 백 자루는 되겠다.\n하나 가져갈래?'], ['rina', 'calm', '내 건 있어.\n날 조각이나 챙겨.']],
        },
        {
          id: 'books', t: 'search', x: 38, z: -3.8, look: 'books', name: '명령서 선반', give: ['note:n3_order'],
          say: [['narr', 'calm', '명령서가 꽂혀 있다.\n맨 끝 줄에 밑줄이 세 번.'], ['kai', 'smile', '창문 얘기야.\n누가 엄청 혼났나 봐.']],
        },
        {
          id: 'chest', t: 'search', x: 54, z: 3.6, look: 'chest1', name: '빈 조각 보관함', give: ['give:acc:cross'],
          say: [
            ['narr', 'calm', '조각이 있던 자리다.\n옆의 시계가 멈춰 있다.'],
            ['rina', 'calm', '바늘 두 개가 엇갈린 채야.\n…이건 가져가자.'],
            ['kai', 'calm', '조각은 배달부가\n들고 갔고.'],
          ],
        },
        {
          id: 'torch', t: 'gate', x: 71, z: -3.7, look: 'fire', name: '꺼진 횃불', need: 'kai', give: ['give:gold:100'],
          say: [['kai', 'smile', '불 붙이니까 벽이 열려.\n비밀 금고다!'], ['rina', 'calm', '군대 돈이야.'], ['kai', 'calm', '백 년 전 군대잖아.']],
        },
      ],
      barks: [
        bark(10, 'kai', 'rina', 'calm', '조각이 여기 있었나 봐.\n내 것도 떨려.'),
        bark(10, 'rina', 'kai', 'calm', '시계가 다 느려.\n여기 뒀던 거 맞네.'),
        bark(48, 'kai', 'rina', 'calm', '카이. 아까 얼굴 얘기,\n신경 쓰지 마.'),
        bark(48, 'rina', 'kai', 'calm', '리나, 너 아까부터\n말이 없다. 높아서 그래?'),
      ],
    },
    {
      id: '3-7', name: '요새 꼭대기', era: 'past', kind: 'dungeon', theme: 'skyfort', w: 80, lv: 14, outro: 'top',
      waves: [
        { at: 8, foes: [['wolf', 13, -1], ['wolf', 14, 2], ['sylph', 16, -2], ['sylph', 17, 1], ['hare', 19, 0]] },
        { at: 22, foes: [['icegolem', 27, 0], ['icegolem', 28, -3], ['wolf', 29, 2], ['sylph', 31, -1], ['hare', 33, 1], ['hare', 34, -2]] },
        { at: 36, foes: [['wolf', 41, -2], ['wolf', 42, 0], ['wolf', 43, 2], ['sylph', 45, -1], ['sylph', 46, 1], ['icegolem', 47, 3]] },
        { at: 50, foes: [['icegolem', 55, -1], ['icegolem', 56, 2], ['wolf', 57, 0], ['sylph', 58, -3], ['sylph', 59, 3], ['hare', 61, -1], ['hare', 62, 1]] },
        { at: 63, foes: [['wolf', 67, -2], ['wolf', 68, 2], ['wolf', 69, 0], ['icegolem', 70, -3], ['sylph', 71, 1], ['sylph', 72, -1], ['hare', 74, 2]] },
      ],
      things: [
        {
          id: 'crate', t: 'search', x: 20, z: 3.6, look: 'crate', name: '보초의 상자', give: ['give:potion'],
          say: [['kai', 'calm', '물약이다. 그리고 쪽지.\n"창문 닫았음. 진짜임."'], ['rina', 'smile', '…안 닫았네.']],
        },
        {
          id: 'feather', t: 'search', x: 48, z: -3.7, look: 'bones', name: '깃털 더미',
          say: [['kai', 'shock', '깃털 하나가 내 키만 해.'], ['rina', 'calm', '재 보지 말고 가자.']],
        },
        { id: 'save', t: 'save', x: 77, z: -3 },
      ],
      barks: [
        bark(15, 'kai', 'rina', 'calm', '깃털이 날려.\n둥지가 가까워.'),
        bark(15, 'rina', 'kai', 'shock', '방금 그림자 지나갔어.\n엄청 큰 거.'),
        bark(60, 'kai', 'rina', 'sad', '축제 음악이 들려.\n…우리 축제랑 같은 곡이야.'),
        bark(60, 'rina', 'kai', 'calm', '저 노래 알아.\n백 년 동안 안 바꿨네.'),
      ],
    },
    { id: '3-8', name: '폭풍의 둥지', era: 'past', kind: 'boss', theme: 'skyfort', w: 26, lv: 15, boss: 'griffon', intro: 'boss_in', outro: 'boss_out' },
  ],
  scenes: {
    intro: {
      skip: '시간문을 지나 백 년 전의 루멘에 닿았다. 하늘에는 비공정이, 광장에는 축제 깃발이 걸려 있다.',
      steps: [
        ['narr', 'calm', '시간문 너머.\n백 년 전의 루멘.'],
        ['kai', 'shock', '광장이다. 우리 광장.\n분수 자리도 똑같아.'],
        ['rina', 'calm', '종탑이 새 거네.\n금 간 데가 하나도 없어.'],
        ['kai', 'shock', '저 위에 뜬 건 뭐야?\n배가 왜 하늘에 있어.'],
        ['rina', 'calm', '비공정. 책에서 봤어.\n이때는 하늘에서 싸웠대.'],
        ['kai', 'calm', '전쟁 중인데\n깃발은 축제 깃발이네.'],
        ['rina', 'sad', '…이때도 축제를 했구나.'],
        ['kai', 'calm', '뭐라고?'],
        ['rina', 'smile', '아니야. 조각부터 찾자.\n바람 조각이 이 근처야.'],
        ['kai', 'calm', '어떻게 알아?'],
        ['rina', 'calm', '네 가슴에 박힌 게\n아까부터 떨리잖아.'],
        ['kai', 'shock', '아, 이게 그거였어?\n배고픈 줄 알았지.'],
        ['rina', 'calm', '…배도 고픈 거 아니야?'],
        ['kai', 'smile', '그것도 맞아.'],
        ['narr', 'calm', '부두 쪽에서 종이 울린다.\n작은 배달 종이다.'],
        ['kai', 'calm', '사람들한테 물어보자.\n백 년 전 사람들한테.'],
        ['rina', 'calm', '백 년 뒤에서 왔다는 말은\n하지 말고.'],
        ['kai', 'smile', '왜? 재밌잖아.'],
        ['rina', 'calm', '재밌으니까 하지 마.'],
      ],
    },
    silphy_a: {
      skip: '바쁜 배달부는 조각 이야기를 듣자 잠깐 말이 없었다.',
      steps: [
        ['silphy', 'smile', '비켜요 비켜! 배달이요!\n…어, 손님이세요?'],
        ['kai', 'calm', '손님 아닌데.'],
        ['silphy', 'calm', '그럼 왜 길을 막아요.\n손님도 아니면서.'],
        ['rina', 'calm', '바람 조각을 찾고 있어.\n혹시 들은 거 있어?'],
        ['silphy', 'shock', '…'],
        ['silphy', 'smile', '조각? 처음 듣는데요!\n저 바빠요! 정오 전까지!'],
        ['kai', 'calm', '방금 한참 조용했는데.'],
        ['silphy', 'smile', '숨 쉰 거예요.\n배달부도 숨은 쉬어요.'],
      ],
    },
    silphy_b: {
      skip: '배달부는 백 년 뒤에도 배달이 밀려 있을 거라고 했다.',
      steps: [
        ['silphy', 'smile', '아까 나무 심던 분들이죠?\n전쟁 중에 나무라니.'],
        ['kai', 'calm', '할머니가 시켜서.'],
        ['silphy', 'smile', '좋네요. 백 년 뒤엔\n제 배 묶어 둘 만하겠다.'],
        ['rina', 'calm', '…백 년 뒤에도 배달해?'],
        ['silphy', 'calm', '밀린 게 그쯤 돼요.'],
      ],
    },
    ehrin_1: {
      skip: '종탑 앞의 에어린은 오늘 마을을 한 바퀴 돌며 인사하는 중이라고 했다.',
      steps: [
        ['에어린', 'smile', '처음 보는 얼굴이네.\n축제 보러 왔어?'],
        ['kai', 'calm', '어… 비슷해요.\n아까 그 배달부 아니에요?'],
        ['에어린', 'smile', '그건 동생. 내가 언니.\n걔가 더 시끄럽지?'],
        ['rina', 'calm', '종탑 앞에서 뭐 해?'],
        ['에어린', 'calm', '인사. 오늘은 한 바퀴\n다 돌아야 해서.'],
        ['rina', 'sad', '…'],
        ['에어린', 'smile', '너도 그런 얼굴이네.\n인사 다 하고 온 얼굴.'],
        ['kai', 'calm', '무슨 얼굴?'],
        ['rina', 'calm', '피곤한 얼굴이래. 가자.'],
      ],
    },
    ehrin_2: {
      skip: '에어린은 동생이 조각을 훔친 것도, 부두 끝에 배를 대 놓은 것도 알고 있었다.',
      steps: [
        ['kai', 'angry', '동생이 조각 훔쳤어요.\n당신 구하려고요.'],
        ['에어린', 'smile', '알지. 걔는 숨기는 걸\n세상에서 제일 못해.'],
        ['rina', 'calm', '안 도망가?'],
        ['에어린', 'calm', '배는 걔가 대 놨더라.\n부두 맨 끝에. 티 나게.'],
        ['에어린', 'smile', '실피 만나면 전해 줘.\n찬장에 빵 있다고.'],
      ],
    },
    guard_1: {
      skip: '종탑에는 정오까지 종지기만 올라갈 수 있다.',
      steps: [
        ['종탑 경비병', 'calm', '종탑은 정오까지 출입 금지.\n종지기만 올라갑니다.'],
        ['kai', 'calm', '종지기가 누군데요?'],
        ['종탑 경비병', 'calm', '올해 뽑힌 분이요.\n영광스러운 자리죠.'],
        ['rina', 'calm', '내려오는 건 언제야?'],
        ['종탑 경비병', 'shock', '…그런 건 안 물어봅니다.\n보통은요.'],
      ],
    },
    guard_2: {
      skip: '경비병은 에어린이 혼자 걸어 올라갔다고 했다.',
      steps: [
        ['종탑 경비병', 'sad', '혼자 걸어 올라가셨어요.\n제가 문을 열어 드렸고요.'],
        ['kai', 'angry', '왜 안 막았어요.'],
        ['종탑 경비병', 'sad', '인사를 하시더라고요.\n수고한다고. 저한테.'],
      ],
    },
    granny_1: {
      skip: '할머니가 수로 옆 빈 화단에 묘목을 심어 달라고 한다.',
      steps: [
        ['묘목 할머니', 'smile', '젊은이, 손 좀 빌려 줘.\n허리가 말을 안 들어.'],
        ['kai', 'calm', '뭘 하면 돼요?'],
        ['묘목 할머니', 'calm', '저 화단에 묘목 하나만.\n수로 옆 빈자리 말이야.'],
        ['rina', 'calm', '전쟁 중인데 나무를 심어?'],
        ['묘목 할머니', 'smile', '전쟁은 금방 끝나.\n나무는 오래 걸리고.'],
      ],
    },
    granny_2: {
      skip: '묘목은 백 년쯤 지나면 수로를 건너고도 남을 만큼 자란다고 한다.',
      steps: [
        ['묘목 할머니', 'smile', '잘 심었네. 뿌리가\n수로 쪽으로 뻗을 거야.'],
        ['kai', 'calm', '얼마나 커요?'],
        ['묘목 할머니', 'calm', '백 년쯤 지나면\n수로를 건너고도 남지.'],
        ['kai', 'smile', '그건 제가 확인해 볼게요.'],
        ['묘목 할머니', 'smile', '농담도 잘하네.'],
      ],
    },
    fest_1: {
      skip: '축제는 종이 백 년을 또 버틴 것을 축하하는 자리다.',
      steps: [
        ['축제 위원', 'smile', '축제 깃발 하나 받아요.\n전쟁 중에도 할 건 해야죠.'],
        ['kai', 'calm', '뭘 축하하는 건데요?'],
        ['축제 위원', 'smile', '종이 백 년을 또 버틴 거요.\n종지기님 덕분에.'],
        ['rina', 'calm', '종지기 가족한테는\n뭘 줘?'],
        ['축제 위원', 'shock', '밀가루 석 자루랑…\n그걸 어떻게 아세요?'],
      ],
    },
    fest_2: {
      skip: '축제 위원은 백 년 뒤에도 축제가 열릴 거라고 믿는다.',
      steps: [
        ['축제 위원', 'smile', '올해 축제도 잘 끝났어요.\n백 년 뒤에도 하겠죠?'],
        ['kai', 'angry', '…하긴 하더라고요.'],
        ['축제 위원', 'shock', '네?'],
        ['rina', 'calm', '깃발 고마웠어.'],
      ],
    },
    smith_1: {
      skip: '대장장이는 자기가 만든 물건마다 산 모양 도장을 찍는다.',
      steps: [
        ['대장장이', 'calm', '비공정 나사 깎는 중이야.\n말 걸면 하나 삐뚤어져.'],
        ['kai', 'calm', '그 망치 자국은 뭐예요?\n산 모양 같은데.'],
        ['대장장이', 'smile', '우리 집 표시야.\n내 물건엔 다 찍어.'],
        ['rina', 'calm', '오래 쓰라고?'],
        ['대장장이', 'calm', '고장 나면 찾아오라고.\n누가 만들었는지 알게.'],
      ],
    },
    smith_2: {
      skip: '종 받침도 이 대장간에서 만든 것이었다.',
      steps: [
        ['대장장이', 'sad', '정오 종 들었지.\n저 종 받침도 우리 집 거야.'],
        ['kai', 'sad', '…'],
        ['대장장이', 'sad', '튼튼하게 만든 걸\n처음으로 후회했어.'],
      ],
    },
    cat_1: {
      skip: '귀 끝만 하얀 부두 고양이다.',
      steps: [
        ['부두 고양이', 'calm', '야옹.'],
        ['kai', 'smile', '귀 끝만 하얗네.\n백 년 전 고양이다.'],
        ['rina', 'calm', '고양이는 원래\n백 년 동안 안 변해.'],
      ],
    },
    cat_2: {
      skip: '고양이가 늑대 냄새를 싫어한다.',
      steps: [
        ['부두 고양이', 'angry', '캬악.'],
        ['kai', 'shock', '왜? 나 뭐 했어?'],
        ['rina', 'smile', '늑대 냄새 나나 봐.\n부두에서 묻혀 왔잖아.'],
      ],
    },
    clerk_1: {
      skip: '하늘 요새로 가는 배는 군용뿐이고, 민간인은 구름 다리로 걸어간다.',
      steps: [
        ['부두 접수원', 'calm', '배 타려면 줄 서세요.\n군용은 저쪽, 배달은 이쪽.'],
        ['kai', 'calm', '하늘 요새 가는 배는요?'],
        ['부두 접수원', 'calm', '군용이죠. 민간인은\n구름 다리로 걸어가요.'],
        ['kai', 'shock', '걸어서 하늘을 가요?'],
        ['부두 접수원', 'calm', '다리가 있으니까요.\n떨어지면 접수는 취소예요.'],
      ],
    },
    clerk_2: {
      skip: '접수원이 갑판의 불을 두 사람 탓으로 적으려 한다.',
      steps: [
        ['부두 접수원', 'angry', '갑판에 불낸 분들이죠?'],
        ['kai', 'shock', '불은 원래 나 있었어요!'],
        ['부두 접수원', 'calm', '다들 그렇게 말해요.\n서명은 여기에.'],
        ['rina', 'calm', '내가 할게. 넌 글씨가…'],
      ],
    },
    clerk_3: {
      skip: '접수원에게 정오의 종은 올해도 무사히 넘어간 일이다.',
      steps: [
        ['부두 접수원', 'calm', '정오 종 들었어요?\n올해도 무사히 넘어갔네요.'],
        ['kai', 'angry', '무사히요?'],
        ['부두 접수원', 'calm', '네. 다음 줄.'],
      ],
    },
    porter_1: {
      skip: '짐꾼이 요새로 가는 상자를 지키고 있다.',
      steps: [
        ['짐꾼', 'calm', '요새로 가는 상자야.\n건드리면 내 월급이 깎여.'],
        ['kai', 'calm', '뭐가 들었는데요?'],
        ['짐꾼', 'calm', '몰라. 무거운 건 대포알,\n가벼운 건 높은 분 간식.'],
      ],
    },
    porter_2: {
      skip: '그리폰이 떨어진 뒤 요새 쪽이 조용해졌다.',
      steps: [
        ['짐꾼', 'shock', '그리폰이 떨어졌다며?\n요새 쪽이 조용해졌어.'],
        ['kai', 'smile', '좀 시끄러웠죠.'],
        ['짐꾼', 'calm', '덕분에 오늘 배달은 쉰다.\n고맙다고 해야 하나.'],
      ],
    },
    dock: {
      skip: '배달부가 조각을 들고 달아나고, 쫓던 병사들이 눈 늑대를 풀었다.',
      steps: [
        ['narr', 'calm', '부두 끝. 배달선 한 척이\n밧줄을 풀고 있다.'],
        ['요새 병사', 'angry', '거기 서! 조각 내놔!'],
        ['silphy', 'smile', '못 서요! 배달 중이라!'],
        ['kai', 'shock', '아까 그 배달부잖아.\n방금 조각이랬지?'],
        ['rina', 'calm', '처음 듣는다더니.'],
        ['silphy', 'smile', '아, 아까 그분들!\n비켜요, 늑대 풀렸어요!'],
        ['kai', 'calm', '늑대?'],
        ['요새 병사', 'angry', '눈 늑대 풀어! 다 잡아!'],
        ['rina', 'calm', '…우리까지 포함인가 봐.'],
        ['kai', 'smile', '잘됐네. 몸 좀 풀자.'],
        ['silphy', 'smile', '그럼 수고하세요!\n저는 위로 갑니다!'],
        ['kai', 'angry', '야! 같이 가!'],
      ],
    },
    deck: {
      skip: '불타는 군함을 건너야 구름 다리로 갈 수 있다.',
      steps: [
        ['narr', 'calm', '군함 한 척이 불타며\n부두로 기울어 온다.'],
        ['kai', 'calm', '저 배 건너면 구름 다리야.\n배달부도 저리로 갔어.'],
        ['rina', 'calm', '불타는 배를 건너자고?'],
        ['kai', 'smile', '불은 내 전공이잖아.'],
        ['rina', 'calm', '네 전공은 지르는 쪽이지\n끄는 쪽이 아니야.'],
        ['kai', 'calm', '그럼 끄는 건 네가 해.'],
        ['rina', 'smile', '…그래서 내가 있는 거구나.'],
        ['narr', 'calm', '갑판 위로 불꽃 임프가\n날아오른다.'],
      ],
    },
    bridge: {
      skip: '배달부 실피는 종지기로 뽑힌 언니 에어린을 살리려고 조각을 훔쳤다. 종지기는 종탑에 오르면 내려오지 않는다.',
      steps: [
        ['narr', 'calm', '구름 다리 한가운데.\n배달부가 숨을 고르고 있다.'],
        ['kai', 'calm', '잡았다. 조각 얘기 좀 하자.'],
        ['silphy', 'smile', '손님, 배달은 접수대에서…'],
        ['rina', 'calm', '그 조각, 왜 훔쳤어?'],
        ['silphy', 'smile', '훔치다니요. 빌린 거죠.\n정오까지만.'],
        ['kai', 'calm', '정오에 뭐가 있는데.'],
        ['silphy', 'calm', '종이 울리잖아요.\n올해 종지기가 올라가고.'],
        ['silphy', 'calm', '이 조각 옆에선\n시계가 느려지거든요.'],
        ['silphy', 'smile', '그럼 종탑에 갖다 두면\n정오가 안 오겠죠? 천재죠?'],
        ['kai', 'calm', '종지기가 올라가면 안 돼?'],
        ['silphy', 'calm', '올라가면 안 내려와요.\n백 년에 한 명. 다들 알아요.'],
        ['kai', 'shock', '안 내려온다고?\n그걸 축제라고 해?'],
        ['rina', 'sad', '…'],
        ['silphy', 'calm', '올해는 우리 언니예요.\n에어린. 저보다 조용한 사람.'],
        ['kai', 'angry', '그럼 종탑으로 가야지!\n왜 요새로 왔어!'],
        ['silphy', 'shock', '쫓기다 보니 위로 왔죠!\n저도 지금 알았어요!'],
        ['rina', 'calm', '정오까지 얼마 안 남았어.\n조각은 우리도 필요하고.'],
        ['silphy', 'calm', '드릴게요. 정오 지나면.\n언니만 내려오면 다 드려요.'],
        ['narr', 'calm', '요새 쪽에서\n큰 날개 소리가 난다.'],
        ['silphy', 'shock', '…아, 저 소리 싫은데.\n먼저 갑니다! 따라오세요!'],
        ['kai', 'angry', '또 도망가!'],
        ['rina', 'calm', '따라오라잖아. 가자.'],
      ],
    },
    wall: {
      skip: '요새 바깥벽을 오른다. 카이가 백 년에 한 명이라는 말을 리나에게 묻는다.',
      steps: [
        ['narr', 'calm', '하늘 요새의 바깥벽.\n발밑이 전부 구름이다.'],
        ['kai', 'calm', '아래 보지 마.'],
        ['rina', 'calm', '안 봤어.'],
        ['kai', 'sad', '나한테 한 말이야.'],
        ['rina', 'smile', '…'],
        ['kai', 'calm', '백 년에 한 명이라는 거,\n우리 때도 그래?'],
        ['rina', 'calm', '우리 때는 그런 말\n들어 본 적 없잖아.'],
        ['kai', 'calm', '그렇지? 옛날 일이지?'],
        ['rina', 'calm', '올라가자. 정오 전에.'],
      ],
    },
    top: {
      skip: '열린 창문으로 들어온 그리폰이 조각 든 가방을 둥지로 물고 갔다.',
      steps: [
        ['narr', 'calm', '요새 꼭대기. 창문 하나가\n활짝 열려 있다.'],
        ['silphy', 'shock', '제 가방! 물고 갔어요!\n조각 든 가방!'],
        ['kai', 'calm', '누가?'],
        ['silphy', 'angry', '그리폰이요! 저 위 둥지!\n창문 닫으랬는데 누가!'],
        ['rina', 'calm', '네가 연 거 아니야?'],
        ['silphy', 'sad', '…들어올 때 열긴 했죠.'],
        ['narr', 'calm', '아래에서 축제 음악이\n희미하게 올라온다.'],
        ['silphy', 'calm', '정오까지 얼마 남았어요?'],
        ['rina', 'calm', '얼마 안 남았어.'],
        ['silphy', 'calm', '그럼 빨리 가요.\n농담은 올라가서 할게요.'],
      ],
    },
    boss_in: {
      skip: '폭풍의 둥지. 조각 든 가방이 그리폰의 발톱에 걸려 있다.',
      steps: [
        ['narr', 'calm', '폭풍의 둥지. 가방이\n그리폰의 발톱에 걸려 있다.'],
        ['silphy', 'shock', '저기! 제 가방!'],
        ['kai', 'calm', '내가 주의 끌게. 넌 가방.'],
        ['silphy', 'smile', '좋아요! …어, 잠깐,\n날개 편다, 편다!'],
        ['narr', 'calm', '폭풍 그리폰이 날아오른다.\n발밑의 구름이 갈라진다.'],
        ['rina', 'calm', '땅에 안 내려와.\n뛰어서 때려야 해.'],
        ['kai', 'smile', '뛰는 건 자신 있어.'],
        ['rina', 'calm', '착지는?'],
        ['kai', 'calm', '그건 네가 얼려 줘.'],
        ['silphy', 'shock', '둘이 원래 이래요?\n싸우기 전에 이렇게 길어요?'],
        ['rina', 'smile', '오늘은 짧은 편이야.'],
        ['kai', 'angry', '간다!'],
      ],
    },
    boss_out: {
      skip: '그리폰을 쓰러뜨렸지만 정오의 종이 먼저 울렸다. 에어린은 스스로 종탑에 올랐다. 실피가 이유를 알려고 함께한다. 바람 조각을 얻었다.',
      steps: [
        ['narr', 'calm', '그리폰이 구름 아래로\n가라앉는다.'],
        ['silphy', 'smile', '가방! 조각! 됐다!\n이제 종탑까지 뛰면…'],
        ['narr', 'calm', '댕.'],
        ['narr', 'calm', '아래에서 종이 울린다.\n열두 번.'],
        ['silphy', 'shock', '…'],
        ['kai', 'sad', '실피.'],
        ['silphy', 'calm', '아직 열한 번이에요.\n제가 셌어요.'],
        ['rina', 'sad', '열두 번이었어.'],
        ['narr', 'calm', '조각이 실피의 손에서\n바람 소리를 낸다.'],
        ['silphy', 'calm', '배를 대 놨어요. 부두 맨 끝에.\n밧줄도 풀어 놓고.'],
        ['silphy', 'calm', '언니가 그걸 못 봤을 리가\n없는데.'],
        ['kai', 'angry', '끌려간 거야. 분명히.'],
        ['요새 병사', 'sad', '…아닙니다. 혼자 걸어\n올라가셨답니다.'],
        ['요새 병사', 'sad', '문 앞에서 인사까지\n하셨다고…'],
        ['silphy', 'sad', '…'],
        ['kai', 'sad', '왜. 도망칠 수 있었는데.'],
        ['rina', 'sad', '…이유가 있었겠지.'],
        ['kai', 'calm', '넌 알 것 같아?'],
        ['rina', 'calm', '몰라. 그러니까\n물어보러 가야지.'],
        ['silphy', 'calm', '물어볼 수 있어요?\n이미 올라갔는데.'],
        ['rina', 'calm', '우린 시간을 건너다녀.\n조각을 다 모으면, 어쩌면.'],
        ['silphy', 'smile', '…배달부 필요해요?\n빠르고, 벌금도 많은데.'],
        ['kai', 'smile', '벌금은 네가 내.'],
        ['silphy', 'smile', '그건 언니가… 아.'],
        ['silphy', 'calm', '…제가 낼게요. 이제.'],
        { do: ['join:silphy', 'fix:none'] },
        ['narr', 'calm', '바람 조각을 얻었다.\n실피가 함께한다.'],
      ],
    },
  },
  notes: [
    {
      id: 'n3_notice', name: '백 년 축제 알림',
      text: '알림. 정오의 종이 백 번째 해를 맞습니다. 전쟁 중에도 축제는 엽니다. 정오에는 모두 광장에 모여 종지기님께 손을 흔들어 주세요. 종지기님은 손을 흔들어 답하지 않아도 됩니다. — 축제 위원회',
    },
    {
      id: 'n3_ledger', name: '축제 위원회 장부',
      text: '올해의 종지기: 에어린 (부두 배달소, 동생 하나). 가족에게: 밀가루 석 자루, 감사패 하나. 비고: 본인이 먼저 물었다. 동생은 뽑힐 수 없는지. 뽑힐 수 없다고 답했다. 사실인지는 나도 모른다.',
    },
    {
      id: 'n3_fines', name: '과속 벌금 고지서',
      text: '부두 안 과속 12회. 화물 위 착지 4회. 접수대 위 착지 1회. 납부자: 실피 (부두 배달소). 메모: 벌금은 매번 언니가 대신 냈음. 다음 달부터는 본인에게 받을 것.',
    },
    {
      id: 'n3_ehrin', name: '찬장 쪽지',
      text: '실피. 찬장에 빵 있어. 한 번에 다 먹지 말 것. 배 밧줄은 네가 묶은 대로 뒀어. 매듭은 여전히 엉망이더라. — 언니',
    },
    {
      id: 'n3_order', name: '요새 명령서',
      text: '하늘에서 떨어진 빛나는 조각은 무기고에 둔다. 조각 근처에서는 시계가 느려지니 보초는 둘씩 선다. 둥지의 그리폰이 조각 쪽으로 자꾸 내려온다. 쫓지 말고 창문을 닫을 것. 추신: 어젯밤 창문을 닫지 않은 자를 찾는다.',
    },
  ],
};
