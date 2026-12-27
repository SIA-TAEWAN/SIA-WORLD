/** 6장 죄수의 증언 (과거): 리나가 말을 끊은 채 감옥으로 내려가고, 고백 뒤에 벨리온을 풀어 주어 증언을 듣는다 */
import type { Chapter } from './types.ts';

export const ch6: Chapter = {
  n: 6,
  name: '죄수의 증언',
  blurb: '백 년 전의 지하 감옥에 봉인을 아는 죄수가 있다.',
  zones: [
    {
      id: '6-1', name: '백 년 전 왕성 거리', era: 'past', kind: 'town', theme: 'lumen', w: 56, lv: 26,
      intro: 'intro',
      things: [
        {
          id: 'breadman', t: 'npc', x: 9, z: -3, look: 'merchant', name: '빵 굽는 사람',
          talk: [{ if: ['f:era_bread'], scene: 'bread_3' }, { if: ['f:confess'], scene: 'bread_2' }, { scene: 'bread_1' }],
        },
        {
          id: 'breadcat', t: 'npc', x: 12, z: -1.5, look: 'cat', name: '빵집 고양이',
          talk: [{ if: ['f:confess'], scene: 'cat_2' }, { scene: 'cat_1' }],
        },
        {
          id: 'fiddler', t: 'npc', x: 21, z: 2.5, look: 'knight:wind:m', name: '거리 악사',
          talk: [{ if: ['f:era_song'], scene: 'fid_3' }, { if: ['f:confess'], scene: 'fid_2' }, { scene: 'fid_1' }],
        },
        {
          id: 'washer', t: 'npc', x: 29, z: -3.5, look: 'clerk', name: '빨래하는 할머니',
          talk: [{ if: ['f:confess'], scene: 'wash_2' }, { scene: 'wash_1' }],
        },
        {
          id: 'poster', t: 'npc', x: 37, z: -3, look: 'smith', name: '벽보 붙이는 사람',
          talk: [{ if: ['k:belion'], scene: 'post_2' }, { scene: 'post_1' }],
        },
        {
          id: 'gateguard', t: 'npc', x: 47, z: 1.5, look: 'knight:earth:m', name: '왕성 경비병',
          talk: [{ if: ['k:belion'], scene: 'guard_2' }, { scene: 'guard_1' }],
        },
        {
          id: 'flour', t: 'search', x: 7, z: -4, look: 'barrel', name: '밀가루 통', give: ['give:potion'],
          say: [['kai', 'calm', '통 뒤에 물약이 있네.\n밀가루 범벅이지만.']],
          owner: { npc: 'breadman', say: [['빵 굽는 사람', 'smile', '그거 내 감기약인데.\n…가져가. 싸운 얼굴이니까.']] },
        },
        {
          id: 'under', t: 'search', x: 15, z: 3.5, look: 'stall', name: '가판대 밑', give: ['give:gold:60'],
          say: [['narr', 'calm', '굴러 들어간 동전이\n먼지와 함께 모여 있다.']],
        },
        {
          id: 'case', t: 'search', x: 22.5, z: 3.5, look: 'crate', name: '악기 상자',
          say: [['kai', 'sad', '동전 세 개.\n…이건 못 가져가겠다.']],
          owner: { npc: 'fiddler', say: [['거리 악사', 'smile', '세 개인 줄은 나도 알아.\n세어 줘서 고마워.']] },
        },
        {
          id: 'fountain', t: 'search', x: 26, z: 0.5, look: 'shrine', name: '분수대 돌', give: ['flag:kai_scratch'],
          say: [
            ['kai', 'calm', '여기 이름 새겨도 되나.\n…새겼다. "카이 다녀감".'],
            ['narr', 'calm', '백 년 뒤에도 남을지는\n가 봐야 안다.'],
          ],
        },
        {
          id: 'line', t: 'search', x: 31.5, z: -4.2, look: 'rack', name: '옆집 빨랫줄',
          say: [['narr', 'calm', '기사 망토 하나가 다 말랐다.\n아무도 걷으러 오지 않는다.']],
          owner: { npc: 'washer', say: [['빨래하는 할머니', 'sad', '놔 둬. 걷으면 진짜\n끝난 것 같잖아.']] },
        },
        {
          id: 'wanted', t: 'search', x: 38.5, z: -4.2, look: 'board', name: '벽보', give: ['note:n6_wanted'],
          say: [['narr', 'calm', '풀이 덜 마른 벽보다.\n얼굴 그림이 꽤 잘생겼다.']],
          owner: { npc: 'poster', say: [['벽보 붙이는 사람', 'angry', '떼지는 마! 읽기만 해.\n한 장에 풀이 얼만데.']] },
        },
        {
          id: 'cart', t: 'search', x: 34, z: 3.5, look: 'books', name: '책 수레', give: ['give:ore:2'],
          say: [['narr', 'calm', '책은 전부 빈 표지뿐이다.\n받침으로 괸 돌이 광석이다.']],
        },
        {
          id: 'jar', t: 'search', x: 42, z: 4, look: 'pot', name: '우물가 항아리',
          say: [['kai', 'calm', '물만 있네.\n…얼굴이 비친다. 못생겼다.']],
        },
        {
          id: 'inn', t: 'search', x: 43, z: -4, look: 'chest0', name: '여관 침대 밑', give: ['give:acc:cool'],
          say: [['narr', 'calm', '모래가 다 내려온 모래시계다.\n뒤집어도 서두르지 않는다.']],
        },
        {
          id: 'desk', t: 'search', x: 49, z: 3.5, look: 'crate', name: '초소 서랍', give: ['give:gold:80'],
          say: [['narr', 'calm', '감옥 근무표 밑에\n동전 주머니가 있다.']],
          owner: { npc: 'gateguard', say: [['왕성 경비병', 'calm', '그거 내 야식비야.\n…서로 못 본 걸로 하자.']] },
        },
        { id: 'save', t: 'save', x: 52, z: -2.5 },
      ],
      barks: [
        { at: 18, if: ['!f:confess'], lines: [['kai', 'calm', '빵 냄새 좋다.\n…그렇다고. 혼잣말이야.']] },
        { at: 40, if: ['!f:confess'], lines: [['kai', 'sad', '사람 많은 데서\n혼자 걷는 건 처음이네.']] },
      ],
    },
    {
      id: '6-2', name: '감옥 문', era: 'past', kind: 'dungeon', theme: 'prison', w: 64, lv: 27,
      waves: [
        { at: 10, foes: [['hound', 14, -2], ['hound', 14, 2], ['armor', 17, 0], ['pumpkin', 21, -3], ['eye', 19, 3]] },
        { at: 28, foes: [['armor', 32, -2], ['armor', 32, 2], ['pumpkin', 37, 0], ['eye', 35, -3], ['hound', 39, 3]] },
        { at: 46, foes: [['grave', 50, 0], ['hound', 52, -3], ['hound', 52, 3], ['pumpkin', 56, -2], ['pumpkin', 56, 2], ['eye', 54, 0]] },
      ],
      things: [
        {
          id: 'book', t: 'search', x: 6, z: -4, look: 'books', name: '면회 장부',
          say: [['kai', 'calm', '면회 온 사람 칸이\n몇 년째 비어 있네.']],
        },
        {
          id: 'locker', t: 'search', x: 43, z: 4, look: 'shield', name: '간수 방패 걸이', give: ['give:ore:2'],
          say: [['kai', 'calm', '방패 뒤에 광석을 숨겼네.\n간수도 딴 주머니가 있구나.']],
        },
      ],
      barks: [
        { at: 8, lines: [['kai', 'calm', '감옥 문이 열려 있네.\n들어오라는 건가.']] },
        { at: 26, lines: [['kai', 'calm', '리나, 저거 방패 든 놈이지?\n…대답 안 해도 알아.']] },
        { at: 44, lines: [['kai', 'sad', '혼자 싸우니까 조용하다.\n칼 소리만 크네.']] },
      ],
    },
    {
      id: '6-3', name: '윗 감방', era: 'past', kind: 'dungeon', theme: 'prison', w: 70, lv: 27,
      outro: 'confess',
      waves: [
        { at: 10, foes: [['hound', 14, -3], ['hound', 14, 3], ['pumpkin', 19, 0], ['eye', 17, -2], ['armor', 21, 2]] },
        { at: 26, foes: [['armor', 30, -2], ['armor', 30, 2], ['eye', 33, -4], ['eye', 33, 4], ['pumpkin', 36, 0], ['hound', 34, 0]] },
        { at: 42, foes: [['grave', 46, -2], ['grave', 46, 2], ['hound', 49, 0], ['pumpkin', 52, -3], ['pumpkin', 52, 3], ['eye', 50, 0]] },
        { at: 56, foes: [['hound', 60, -3], ['hound', 60, 0], ['hound', 60, 3], ['armor', 63, -1], ['grave', 63, 2], ['pumpkin', 67, 0], ['eye', 65, -3]] },
      ],
      things: [
        {
          id: 'bunk', t: 'search', x: 23, z: -4, look: 'crate', name: '빈 감방 침대 밑', give: ['give:potion'],
          say: [['kai', 'calm', '누가 물약을 숨겨 놨네.\n나가면 마시려고 했나.']],
        },
        {
          id: 'bowl', t: 'search', x: 40, z: 4, look: 'pot', name: '밥그릇',
          say: [['kai', 'sad', '비었다. 두 개가 포개져 있네.\n…둘이 나눠 먹었나 봐.']],
        },
      ],
      barks: [
        { at: 8, lines: [['kai', 'calm', '여기 사람들은 뭘 했을까.\n넌 뭘 숨겼고.']] },
        { at: 24, lines: [['kai', 'calm', '아까 그 빵 맛있더라.\n겉은 딱딱한데 속이…']] },
        { at: 40, lines: [['kai', 'calm', '…듣고 있지? 그럼\n빵 얘기 계속한다.']] },
        { at: 54, lines: [['kai', 'sad', '돌아봐도 없는 건 같은데\n오늘은 진짜 없는 것 같네.']] },
      ],
    },
    {
      id: '6-4', name: '기록 보관소', era: 'past', kind: 'dungeon', theme: 'prison', w: 76, lv: 28,
      waves: [
        { at: 10, foes: [['eye', 14, -3], ['eye', 14, 3], ['pumpkin', 20, 0], ['armor', 17, -1], ['hound', 18, 2]] },
        { at: 26, foes: [['armor', 30, -2], ['armor', 30, 2], ['grave', 33, 0], ['pumpkin', 37, -3], ['pumpkin', 37, 3], ['eye', 35, 0]] },
        { at: 44, foes: [['hound', 48, -3], ['hound', 48, 3], ['hound', 50, 0], ['grave', 52, -2], ['armor', 52, 2], ['eye', 54, -4], ['eye', 54, 4]] },
        { at: 60, foes: [['grave', 64, -2], ['grave', 64, 2], ['armor', 66, 0], ['pumpkin', 71, -3], ['pumpkin', 71, 3], ['eye', 68, -1], ['hound', 69, 1]] },
      ],
      things: [
        {
          id: 'leak', t: 'gate', x: 23, z: 4, look: 'crystal', name: '새는 물길', need: 'rina', give: ['give:gold:120'],
          say: [['rina', 'calm', '얼리니까 건너갈 만하네.\n…압수한 돈을 여기 뒀구나.']],
        },
        { id: 'save', t: 'save', x: 40, z: -3.5 },
        {
          id: 'seized', t: 'search', x: 42, z: 4, look: 'rack', name: '압수품 선반', give: ['weapon:gron'],
          say: [
            ['gron', 'shock', '…우리 집 도끼다.'],
            ['silphy', 'smile', '백 년 전에 뺏긴 걸\n백 년 뒤 손자가 찾아가네.'],
            ['gron', 'calm', '손자의 손자다.\n잘 쓰겠다.'],
          ],
        },
        {
          id: 'ledger', t: 'search', x: 58, z: -4, look: 'books', name: '두꺼운 명부', give: ['note:n6_ledger'],
          say: [['narr', 'calm', '백 년에 한 줄씩 적힌 명부다.\n줄마다 이름은 하나뿐이다.']],
        },
        {
          id: 'ashes', t: 'search', x: 73, z: 3.5, look: 'forge', name: '식은 화덕', give: ['give:ore:2'],
          say: [['narr', 'calm', '종이 재가 무릎까지 쌓였다.\n책등의 쇠 장식만 남았다.']],
        },
      ],
      barks: [
        { at: 8, if: ['a:kai'], lines: [['rina', 'calm', '먼지 냄새. 여긴 사람보다\n종이가 많이 갇혔네.']] },
        { at: 8, if: ['a:rina'], lines: [['kai', 'calm', '글자 많은 데는 네가 봐.\n난 적만 볼게.']] },
        { at: 34, if: ['a:kai'], lines: [['rina', 'calm', '아직 화났어?']] },
        { at: 34, if: ['a:rina'], lines: [['kai', 'angry', '아직 화났어. 조금.\n싸우는 데는 지장 없어.']] },
        { at: 34, if: ['a:gron'], lines: [['silphy', 'smile', '아저씨, 저 선반 도끼 봐!\n아저씨랑 얼굴이 닮았어!']] },
        { at: 34, if: ['a:silphy'], lines: [['gron', 'calm', '…저 도끼. 낯이 익다.']] },
        { at: 56, if: ['a:kai'], lines: [['rina', 'sad', '명부에 이름이 많네.\n다 한 명씩이야.']] },
        { at: 56, if: ['a:rina'], lines: [['kai', 'angry', '네 이름 거기 적혀 있으면\n내가 지울 거야.']] },
      ],
    },
    {
      id: '6-5', name: '아랫 감방', era: 'past', kind: 'dungeon', theme: 'prison', w: 80, lv: 29,
      waves: [
        { at: 10, foes: [['hound', 14, -3], ['hound', 14, 3], ['armor', 17, 0], ['pumpkin', 21, -2], ['pumpkin', 21, 2], ['eye', 19, 0]] },
        { at: 28, foes: [['grave', 32, -2], ['grave', 32, 2], ['eye', 35, -4], ['eye', 35, 4], ['hound', 37, 0], ['pumpkin', 39, 0]] },
        { at: 46, foes: [['armor', 50, -3], ['armor', 50, 0], ['armor', 50, 3], ['pumpkin', 56, -2], ['pumpkin', 56, 2], ['eye', 53, -1], ['hound', 54, 1]] },
        { at: 62, foes: [['hound', 66, -3], ['hound', 66, 3], ['hound', 68, 0], ['grave', 70, -2], ['grave', 70, 2], ['pumpkin', 74, 0], ['eye', 72, -4], ['eye', 72, 4]] },
      ],
      things: [
        {
          id: 'scratch', t: 'search', x: 25, z: -4, look: 'board', name: '감방 벽 글씨', give: ['note:n6_wall'],
          say: [['narr', 'calm', '손톱으로 판 글씨다.\n같은 문장이 세 가지 글씨체다.']],
        },
        {
          id: 'blanket', t: 'search', x: 44, z: 4, look: 'chest0', name: '개어 둔 담요 밑', give: ['give:acc:veil'],
          say: [['narr', 'calm', '얇은 장막 조각이다. 누가\n창살 틈을 가리려던 것 같다.']],
        },
        {
          id: 'tray', t: 'search', x: 60, z: -4, look: 'barrel', name: '배식 통',
          say: [['narr', 'calm', '죽이 식어 있다.\n숟가락이 세 개 꽂혀 있다.']],
        },
      ],
      barks: [
        { at: 8, if: ['a:kai'], lines: [['rina', 'calm', '감방마다 사람이 있어.\n죄목 칸은 비어 있고.']] },
        { at: 8, if: ['a:rina'], lines: [['kai', 'calm', '저 사람들 뭘 잘못했대?\n도둑 얼굴은 아닌데.']] },
        { at: 30, if: ['a:kai'], lines: [['rina', 'calm', '자물쇠가 녹슬었어.\n오래 안 열었다는 거야.']] },
        { at: 30, if: ['a:rina'], lines: [['kai', 'sad', '나중에 다시 오자.\n그냥은 못 지나가겠어.']] },
        { at: 60, if: ['a:silphy'], lines: [['gron', 'sad', '…벽에 이름이 많다.']] },
        { at: 60, if: ['a:gron'], lines: [['silphy', 'sad', '여긴 농담이 안 나오네.\n나 고장 났나 봐.']] },
      ],
    },
    {
      id: '6-6', name: '그림자 통로', era: 'past', kind: 'dungeon', theme: 'prison', w: 84, lv: 30,
      waves: [
        { at: 8, foes: [['eye', 12, -3], ['eye', 12, 3], ['hound', 15, 0], ['hound', 17, -2], ['pumpkin', 19, 2], ['armor', 16, 2]] },
        { at: 24, foes: [['grave', 28, -2], ['grave', 28, 2], ['armor', 30, 0], ['pumpkin', 34, -3], ['pumpkin', 34, 3], ['eye', 32, -4], ['eye', 32, 4]] },
        { at: 40, foes: [['hound', 44, -3], ['hound', 44, 0], ['hound', 44, 3], ['grave', 47, -1], ['armor', 47, 2], ['pumpkin', 50, 0], ['eye', 49, -4]] },
        { at: 54, foes: [['armor', 58, -3], ['armor', 58, 3], ['grave', 59, 0], ['pumpkin', 64, -2], ['pumpkin', 64, 2], ['eye', 61, -4], ['eye', 61, 4], ['hound', 62, 0]] },
        { at: 68, foes: [['grave', 72, -3], ['grave', 72, 0], ['grave', 72, 3], ['hound', 75, -2], ['hound', 75, 2], ['pumpkin', 79, 0], ['eye', 77, -4], ['eye', 77, 4]] },
      ],
      things: [
        {
          id: 'lamp', t: 'search', x: 22, z: 4, look: 'fire', name: '꺼진 등불', give: ['give:potion'],
          say: [['narr', 'calm', '등잔 받침에 물약이 끼어 있다.\n불은 붙여도 금방 꺼진다.']],
        },
        {
          id: 'shade', t: 'gate', x: 39, z: -4, look: 'crystal', name: '그림자 벽', need: 'belion', give: ['give:ore:3', 'give:gold:200'],
          say: [['belion', 'smile', '간수들 비상금 창고야.\n삼 년간 벽 너머로 세는 소리만 들었지.']],
        },
        {
          id: 'chains', t: 'search', x: 66, z: -4, look: 'bones', name: '풀린 쇠사슬', give: ['give:ore:2'],
          say: [['narr', 'calm', '끊긴 게 아니라 풀려 있다.\n쇠고리 몇 개는 쓸 만하다.']],
        },
      ],
      barks: [
        { at: 6, if: ['a:kai'], lines: [['rina', 'calm', '그림자가 벽보다 진해.\n벽이 아니라 문 같아.']] },
        { at: 6, if: ['a:rina'], lines: [['kai', 'shock', '저 벽, 손이 들어가!\n…안 빠지면 어쩌지.']] },
        { at: 38, if: ['a:kai'], lines: [['rina', 'calm', '막을 거라고 했지.\n어떻게 막을지도 정했어?']] },
        { at: 38, if: ['a:rina'], lines: [['kai', 'calm', '방법은 밑에서 물어볼 거야.\n넌 그때까지 다치지나 마.']] },
        { at: 66, if: ['a:kai'], lines: [['rina', 'calm', '거의 다 왔어.\n촛불 냄새가 나.']] },
        { at: 66, if: ['a:rina'], lines: [['kai', 'calm', '밑에서 누가 중얼거려.\n강의하는 것 같은데?']] },
      ],
    },
    {
      id: '6-7', name: '벨리온의 독방', era: 'past', kind: 'town', theme: 'prison', w: 36, lv: 30,
      intro: 'cell_in', outro: 'cell_out',
      things: [
        {
          id: 'sleepy', t: 'npc', x: 6, z: -3, look: 'knight:earth:m', name: '조는 간수',
          talk: [{ if: ['k:belion'], scene: 'sleep_2' }, { scene: 'sleep_1' }],
        },
        {
          id: 'rookie', t: 'npc', x: 11, z: 3, look: 'clerk', name: '신참 간수',
          talk: [{ if: ['k:belion'], scene: 'rook_2' }, { scene: 'rook_1' }],
        },
        {
          id: 'oldman', t: 'npc', x: 16, z: -3.5, look: 'merchant', name: '옆방 노인',
          talk: [{ if: ['k:belion'], scene: 'old_2' }, { scene: 'old_1' }],
        },
        {
          id: 'hummer', t: 'npc', x: 21, z: 3.5, look: 'knight:wind:m', name: '흥얼거리는 죄수',
          talk: [{ if: ['f:era_song'], scene: 'hum_2' }, { scene: 'hum_1' }],
        },
        {
          id: 'belion', t: 'npc', x: 27, z: -3.5, look: 'knight:dark:m', name: '벨리온', if: ['!k:belion'],
          talk: [{ scene: 'belion_free' }],
        },
        {
          id: 'drawer', t: 'search', x: 4.5, z: -4.2, look: 'crate', name: '간수 책상 서랍', give: ['give:gold:90'],
          say: [['narr', 'calm', '근무 일지는 삼 년째 한 줄이다.\n"이상 없음." 그 밑에 동전이 있다.']],
          owner: { npc: 'sleepy', say: [['조는 간수', 'calm', '쿨… 그건 내 거… 쿨….\n내일 찾아야지….']] },
        },
        {
          id: 'trunk', t: 'search', x: 9, z: -4, look: 'chest0', name: '압수품 궤짝', give: ['give:potion'],
          say: [['narr', 'calm', '물약 병에 꼬리표가 달렸다.\n"증거물. 맛있어 보임."']],
          owner: { npc: 'rookie', say: [['신참 간수', 'shock', '저는 못 봤어요!\n꼬리표도 제가 쓴 거 아니에요!']] },
        },
        {
          id: 'water', t: 'search', x: 14, z: 4, look: 'pot', name: '물 항아리',
          say: [['narr', 'calm', '바닥에 물이 조금 남았다.\n촛불이 그 안에서도 탄다.']],
        },
        {
          id: 'empty', t: 'search', x: 19, z: -4.2, look: 'bones', name: '빈 독방', give: ['give:ore:2'],
          say: [['narr', 'calm', '문이 열린 채 비어 있다.\n벽의 쇠고리만 반짝인다.']],
        },
        {
          id: 'wall', t: 'search', x: 25, z: -4.3, look: 'board', name: '독방 벽의 글씨', give: ['note:n6_belion'],
          say: [['narr', 'calm', '벽 한 면이 글씨로 덮였다.\n강의 차례까지 매겨져 있다.']],
        },
        {
          id: 'pile', t: 'search', x: 29.5, z: 4, look: 'books', name: '읽다 만 책 더미', give: ['give:gold:60'],
          say: [['narr', 'calm', '간수용 요리책뿐이다. 책갈피로\n누가 은화를 끼워 두었다.']],
        },
        { id: 'save', t: 'save', x: 32, z: 2.5 },
      ],
    },
    {
      id: '6-8', name: '심판의 방', era: 'past', kind: 'boss', theme: 'prison', w: 26, lv: 31, boss: 'judge',
      intro: 'judge_in', outro: 'judge_out',
    },
  ],
  scenes: {
    intro: {
      skip: '백 년 전 왕성 거리. 카이가 캐묻자 리나가 말을 끊는다. 카이는 혼자 감옥으로 간다.',
      steps: [
        ['narr', 'calm', '백 년 전. 왕성 아래 거리.\n빵 굽는 냄새가 난다.'],
        ['kai', 'calm', '리나. 이제 얘기해.'],
        ['kai', 'calm', '내가 뭘 잃는다는 거야.'],
        ['rina', 'calm', '여기 감옥에 기록이 있대.\n봉인을 아는 죄수도.'],
        ['kai', 'angry', '말 돌리지 말고.'],
        ['rina', 'calm', '…거기 가면 알게 돼.'],
        ['kai', 'angry', '네 입으로 듣고 싶다고.'],
        ['narr', 'calm', '틈이 조용해진다.'],
        ['kai', 'calm', '리나?'],
        ['kai', 'calm', '…야.'],
        ['silphy', 'sad', '카이. 지금은 좀 놔 둬.'],
        ['kai', 'calm', '넌 알아?'],
        ['silphy', 'sad', '…….'],
        ['kai', 'angry', '다들 왜 이래. 됐어.\n혼자 가.'],
        { do: ['fix:kai'] },
        ['narr', 'calm', '틈에서 아무도\n대답하지 않는다.'],
        ['kai', 'sad', '…감옥이 어디야.\n누가 좀 알려 줘.'],
        ['narr', 'calm', '거리의 악사만\n같은 가락을 되풀이한다.'],
      ],
    },
    bread_1: {
      skip: '빵 굽는 사람이 싸운 얼굴이라며 단 빵을 권한다.',
      steps: [
        ['빵 굽는 사람', 'smile', '갓 나온 거야. 하나 줄까?\n굶은 사람 얼굴이라서.'],
        ['kai', 'calm', '굶은 건 아닌데요.'],
        ['빵 굽는 사람', 'calm', '그럼 싸운 얼굴이네.\n그럴 땐 단 걸 먹어야지.'],
        ['kai', 'sad', '…두 개 주세요.\n나중에 줄 사람이 있어서.'],
      ],
    },
    bread_2: {
      skip: '빵 굽는 사람이 얼굴이 폈다고 알아본다.',
      steps: [
        ['빵 굽는 사람', 'smile', '어, 얼굴 폈네. 화해했어?'],
        ['kai', 'calm', '화해는 아니고…\n얘기는 했어요.'],
        ['rina', 'smile', '빵 두 개 샀다며.\n내 건 어디 있어?'],
        ['kai', 'shock', '…오다가 먹었어.'],
      ],
    },
    bread_3: {
      skip: '빵집에 반죽을 배우는 아이가 생겼다.',
      steps: [
        ['빵 굽는 사람', 'smile', '요즘 꼬마 하나가 와서\n반죽을 배워. 손이 야무져.'],
        ['빵 굽는 사람', 'calm', '저런 애가 가게를 차리면\n백 년은 가지.'],
        ['kai', 'smile', '진짜 가요. 제가 봤어요.'],
        ['빵 굽는 사람', 'smile', '말이라도 고맙네.'],
      ],
    },
    cat_1: {
      skip: '고양이가 카이의 발등에 앉는다.',
      steps: [
        ['빵집 고양이', 'calm', '야옹.'],
        ['kai', 'sad', '넌 좋겠다. 말 안 해도\n다들 알아줘서.'],
        ['narr', 'calm', '고양이가 카이 발등에 앉는다.'],
      ],
    },
    cat_2: {
      skip: '고양이가 틈 쪽을 보고 운다.',
      steps: [
        ['빵집 고양이', 'calm', '야옹.'],
        ['rina', 'smile', '얘, 내 쪽을 보고 우는데?'],
        ['kai', 'calm', '고양이는 원래 다 봐.\n빵도 다 보고.'],
      ],
    },
    fid_1: {
      skip: '악사는 마지막 가락을 잊어 앞부분만 되풀이한다.',
      steps: [
        ['거리 악사', 'smile', '듣고 가. 끝은 없지만.'],
        ['kai', 'calm', '끝이 없어요?'],
        ['거리 악사', 'sad', '마지막 가락을 잊어버렸어.\n그래서 앞만 계속 돌려.'],
        ['kai', 'sad', '…저도 요즘 그래요.\n같은 말만 혼자 계속.'],
      ],
    },
    fid_2: {
      skip: '악사가 보이지 않는 리나의 숨소리를 듣는다.',
      steps: [
        ['거리 악사', 'smile', '오늘은 둘이 듣네.\n한 명은 안 보이지만.'],
        ['rina', 'shock', '내가 들려?'],
        ['거리 악사', 'calm', '박자 맞추는 숨소리가 있어.\n악사는 그런 걸 듣지.'],
      ],
    },
    fid_3: {
      skip: '악사의 곡에 끝이 생겼다.',
      steps: [
        ['거리 악사', 'smile', '끝까지 가는 곡이 됐어.\n들을래? 이번엔 끝이 있어.'],
        ['kai', 'smile', '백 년 뒤에도 나와요, 그 곡.'],
        ['거리 악사', 'smile', '듣기 좋은 거짓말이네.\n한 번 더 해 봐.'],
      ],
    },
    wash_1: {
      skip: '종탑에 오른 기사의 집은 아직 빨래를 걷지 않았다.',
      steps: [
        ['빨래하는 할머니', 'calm', '축제 끝나고 다들 늘어졌어.\n백 년에 한 번이라 그런가.'],
        ['빨래하는 할머니', 'sad', '종탑에 오른 기사님 댁은\n아직도 빨래를 안 걷어.'],
        ['kai', 'sad', '…걷어 드릴까요.'],
        ['빨래하는 할머니', 'calm', '놔 둬. 주인이 걷는 거야,\n빨래는.'],
      ],
    },
    wash_2: {
      skip: '할머니는 카이의 한숨이 줄었다고 한다.',
      steps: [
        ['빨래하는 할머니', 'smile', '젊은 사람이 한숨이 줄었네.'],
        ['kai', 'shock', '한숨 쉬었어요, 제가?'],
        ['빨래하는 할머니', 'calm', '아까는 빨래가 날릴 만큼.'],
        ['rina', 'smile', '맞아. 여기까지 바람 불었어.'],
      ],
    },
    post_1: {
      skip: '벽보에는 거짓을 퍼뜨린 법사가 잡혔다고 적혀 있다.',
      steps: [
        ['벽보 붙이는 사람', 'angry', '밟지 마, 풀 안 말랐어.'],
        ['kai', 'calm', '누굴 찾는 거예요?'],
        ['벽보 붙이는 사람', 'calm', '찾는 게 아니라 잡은 거.\n"거짓을 퍼뜨린 법사"래.'],
        ['벽보 붙이는 사람', 'calm', '뭘 퍼뜨렸는지는 안 적혔어.\n난 그게 제일 궁금한데.'],
      ],
    },
    post_2: {
      skip: '벽보 붙이는 사람이 벽보 속 얼굴과 닮은 그림자를 본다.',
      steps: [
        ['벽보 붙이는 사람', 'calm', '벽보 속 사람이랑 닮은\n그림자를 본 것 같은데.'],
        ['belion', 'smile', '그림이 실물보다 낫던데.\n화가한테 고맙다고 전해.'],
        ['벽보 붙이는 사람', 'shock', '…풀 냄새를 너무 맡았나.'],
      ],
    },
    guard_1: {
      skip: '경비병이 감옥 가는 길을 알려 준다. 맨 아래 독방은 면회가 안 된다.',
      steps: [
        ['왕성 경비병', 'calm', '감옥? 저 문 지나서 아래.\n구경할 데는 아닌데.'],
        ['kai', 'calm', '구경 아니에요.\n물어볼 사람이 있어서.'],
        ['왕성 경비병', 'calm', '면회는 안 돼. 맨 아래는 특히.\n입만 열면 반역이라.'],
        ['kai', 'calm', '그럼 귀만 열게요.'],
      ],
    },
    guard_2: {
      skip: '경비병이 감옥의 소란을 묻는다.',
      steps: [
        ['왕성 경비병', 'calm', '밑에서 난리가 났다던데.\n넌 모르는 일이지?'],
        ['belion', 'smile', '모르는 일이야.\n난 원래 없던 사람이거든.'],
        ['왕성 경비병', 'shock', '방금 누가 말했어?'],
      ],
    },
    confess: {
      skip: '리나가 자신이 이번 제물임을 털어놓는다. 카이는 처음으로 화를 내고, 막겠다고 한다.',
      steps: [
        ['narr', 'calm', '감방 복도 끝.\n횃불 하나가 타고 있다.'],
        ['kai', 'calm', '다 잡았다.'],
        ['kai', 'calm', '…대답 없는 줄 알지만\n그냥 말하는 거야.'],
        ['kai', 'calm', '그놈이 널 보면서 그랬지.\n하나를 잃는다고.'],
        ['kai', 'sad', '나 바보 아니거든.\n…조금 느릴 뿐이지.'],
        ['narr', 'calm', '틈에서, 아주 오랜만에\n숨소리가 들린다.'],
        ['rina', 'sad', '알고 있었어. 축제 전부터.'],
        ['kai', 'calm', '왜 말 안 했어.'],
        ['rina', 'sad', '말하면 막을 거잖아.\n…근데 사실, 막아 줬으면 했어.'],
        { do: ['flag:confess'] },
        ['kai', 'angry', '그럼 말을 했어야지!'],
        ['kai', 'angry', '작별 인사는 온 마을에\n다 하고 다녔으면서!'],
        ['rina', 'calm', '너한테만 못 했어.'],
        ['kai', 'angry', '그게 더 나빠!'],
        ['rina', 'calm', '알아.'],
        ['kai', 'calm', '백 년마다 한 명이라며.\n이번이 너고.'],
        ['rina', 'calm', '응.'],
        ['kai', 'angry', '"응"이 뭐야, "응"이.'],
        ['kai', 'angry', '화나. 진짜 화나.\n너한테 화난 건 처음이야.'],
        ['rina', 'smile', '처음이야? 대련 때는?'],
        ['kai', 'angry', '그건 져서 분했던 거고!'],
        ['narr', 'calm', '둘 다 잠깐 말이 없다.'],
        ['kai', 'calm', '…막을 거야.'],
        ['rina', 'calm', '방법이 없으면?'],
        ['kai', 'calm', '있어. 밑에 갇힌 사람이\n안다며. 물어보면 되지.'],
        ['rina', 'calm', '카이. 계속 떠들어 줘서\n고마워. 다 듣고 있었어.'],
        ['kai', 'shock', '다? 빵 얘기도?'],
        ['rina', 'smile', '빵 얘기가 제일 길더라.'],
        { do: ['fix:none'] },
        ['silphy', 'smile', '끝났어? 숨 참느라\n죽는 줄 알았네.'],
        ['gron', 'calm', '…잘했다. 둘 다.'],
      ],
    },
    cell_in: {
      skip: '감옥 맨 아래 독방에 벨리온이 갇혀 있다. 열쇠는 조는 간수의 허리에 있다.',
      steps: [
        ['narr', 'calm', '감옥 맨 아래. 복도 끝\n독방에 촛불이 켜져 있다.'],
        ['belion', 'calm', '발소리가 간수가 아니네.\n간수는 그렇게 안 서둘러.'],
        ['kai', 'calm', '네가 벨리온이야?'],
        ['belion', 'calm', '맞아. 왕국이 인정한\n반역자.'],
        ['rina', 'calm', '봉인의 기록을 읽었다며.'],
        ['belion', 'calm', '읽고, 떠들고, 갇혔지.\n순서대로.'],
        ['kai', 'calm', '꺼내 주면 다 말해 줄 거야?'],
        ['belion', 'smile', '안 꺼내 줘도 말해.\n들을 사람이 없었을 뿐이야.'],
        ['silphy', 'smile', '어, 얘 마음에 든다.'],
        ['belion', 'calm', '고마워.\n난 아직 잘 모르겠어.'],
        ['gron', 'calm', '문이 두껍다.'],
        ['belion', 'calm', '열쇠는 조는 간수 허리에.\n삼 년째 같은 자리야.'],
        ['belion', 'calm', '창살 쪽으로 와.\n소리 지르기 귀찮거든.'],
      ],
    },
    belion_free: {
      skip: '벨리온을 풀어 준다. 봉인은 원래 여러 사람이 시간을 나누는 의식이었다. 벨리온이 함께한다.',
      steps: [
        ['narr', 'calm', '열쇠가 돌아가고\n삼 년 만에 문이 열린다.'],
        ['belion', 'shock', '진짜 여네. 다들 열쇠만\n보고 그냥 가던데.'],
        ['kai', 'calm', '봉인 얘기 해.\n한 명 안 바치는 방법.'],
        ['belion', 'calm', '급하네. 누가 뽑혔어?'],
        ['rina', 'calm', '나.'],
        ['belion', 'calm', '…그래.\n그럼 급할 만하지.'],
        ['belion', 'calm', '결론부터. 원래는\n한 명이 아니었어.'],
        ['kai', 'shock', '뭐?'],
        ['belion', 'calm', '첫 의식은 여럿이 했어.\n각자 시간을 조금씩 나눠서.'],
        ['belion', 'calm', '그러다 누가 계산을 했지.\n한 명이 다 내면 간단하다고.'],
        ['belion', 'angry', '간단하긴 해. 남 일이면.'],
        ['rina', 'calm', '그 기록, 지금 어디 있어?'],
        ['belion', 'calm', '왕국이 태웠어.\n내 머릿속 것만 빼고.'],
        ['belion', 'smile', '그래서 날 못 죽여.\n마지막 사본이거든.'],
        ['kai', 'smile', '그럼 같이 가. 사본이\n걸어 다니면 편하잖아.'],
        ['belion', 'calm', '사람을 책 취급하네.\n…틀린 말은 아니고.'],
        ['belion', 'calm', '하나만 알아 둬. 의식의\n끝 구절은 나도 못 읽었어.'],
        ['belion', 'calm', '그건 신전에 있어.\n봉인 관리자가 쥐고 있지.'],
        ['rina', 'sad', '…관리자.'],
        ['belion', 'calm', '아는 사이야? 안됐네.'],
        { do: ['join:belion'] },
        ['narr', 'calm', '벨리온이 함께한다.\n그림자 벽을 지날 수 있다.'],
        ['belion', 'calm', '나가는 길에 심판관이 있어.\n정면은 안 뚫려.'],
        ['belion', 'smile', '그림자로 뒤를 잡아. 삼 년간\n구경만 한 길이야.'],
      ],
    },
    cell_out: {
      skip: '벨리온과 함께 심판의 방으로 간다.',
      steps: [
        {
          if: ['!k:belion'],
          then: [
            ['narr', 'calm', '지나치려는데 창살 안에서\n헛기침이 들린다.'],
            ['belion', 'calm', '열쇠 보고 그냥 가는 사람,\n너희가 스무 번째야.'],
            ['kai', 'shock', '아, 맞다. 열어 줄게.'],
            ['belion', 'angry', '"아, 맞다"라니.'],
            ['belion', 'calm', '봉인은 원래 여럿이 했어.\n한 명이 아니라.'],
            ['belion', 'calm', '각자 시간을 조금씩 나눴지.\n나머지는 걸으면서 말해 줄게.'],
            { do: ['join:belion'] },
            ['narr', 'calm', '벨리온이 함께한다.\n그림자 벽을 지날 수 있다.'],
          ],
        },
        ['belion', 'calm', '저 문 너머가 심판의 방.\n내 재판도 저기서 했어.'],
        ['kai', 'calm', '판결은?'],
        ['belion', 'calm', '삼 분 만에 나왔지.\n변론은 내가 사십 분 했고.'],
        ['rina', 'smile', '길었네.'],
        ['belion', 'smile', '짧게 한 거야.'],
      ],
    },
    sleep_1: {
      skip: '간수는 자면서 열쇠 자리를 알려 준다.',
      steps: [
        ['조는 간수', 'calm', '쿨… 면회 안 돼… 쿨….'],
        ['kai', 'calm', '자면서 일하네.'],
        ['조는 간수', 'calm', '열쇠 건드리지 마… 쿨….\n왼쪽 허리 거….'],
        ['narr', 'calm', '친절한 잠꼬대다.'],
      ],
    },
    sleep_2: {
      skip: '간수는 벨리온이 조용해졌다며 계속 잔다.',
      steps: [
        ['조는 간수', 'smile', '쿨… 벨리온… 조용하네….\n드디어 철들었나… 쿨….'],
        ['belion', 'smile', '삼 년 만에 듣는 칭찬이야.\n깨우지 마.'],
      ],
    },
    rook_1: {
      skip: '신참 간수는 아무것도 못 본 것으로 하겠다고 한다.',
      steps: [
        ['신참 간수', 'shock', '모, 못 봤어요. 전 아무도\n못 본 거예요.'],
        ['kai', 'calm', '우리 아직 아무것도\n안 했는데요.'],
        ['신참 간수', 'calm', '그러니까 미리 못 본 거예요.\n전 내일 그만두거든요.'],
      ],
    },
    rook_2: {
      skip: '신참 간수가 문을 자기가 연 것으로 하겠다고 한다.',
      steps: [
        ['신참 간수', 'calm', '저 방 문 열린 거,\n제가 연 걸로 할까요?'],
        ['kai', 'shock', '왜요?'],
        ['신참 간수', 'smile', '맞는 일을 한 번은 하고\n그만두고 싶어서요.'],
        ['belion', 'calm', '…이 감옥에서 제일\n멀쩡한 사람이 간수였네.'],
      ],
    },
    old_1: {
      skip: '옆방 노인은 벨리온의 밤 강의를 반쯤 외웠다.',
      steps: [
        ['옆방 노인', 'angry', '저 방 법사? 시끄러워.\n밤마다 벽에 대고 강의를 해.'],
        ['kai', 'calm', '무슨 강의요?'],
        ['옆방 노인', 'calm', '종이 어쩌고, 여럿이 어쩌고.\n덕분에 나도 반은 외웠어.'],
        ['옆방 노인', 'smile', '외운 게 죄면\n난 형이 두 배겠네.'],
      ],
    },
    old_2: {
      skip: '노인은 강의가 없어지니 잠이 안 온다고 한다.',
      steps: [
        ['옆방 노인', 'sad', '조용해지니 잠이 안 와.\n강의가 자장가였나 봐.'],
        ['belion', 'smile', '다음 학기는 휴강이야.\n복습해 둬.'],
      ],
    },
    hum_1: {
      skip: '죄수는 환기구로 내려오는 끝없는 가락에 끝을 지어 부른다.',
      steps: [
        ['흥얼거리는 죄수', 'calm', '위 거리 악사 가락이\n환기구로 내려와.'],
        ['흥얼거리는 죄수', 'calm', '근데 맨날 끝이 없어.\n그래서 내가 지어 불러.'],
        ['kai', 'calm', '끝을 지었어요?'],
        ['흥얼거리는 죄수', 'smile', '스무 가지쯤.\n다 틀렸겠지만.'],
      ],
    },
    hum_2: {
      skip: '죄수가 끝까지 이어진 노래를 들었다.',
      steps: [
        ['흥얼거리는 죄수', 'smile', '오늘은 끝까지 들렸어.\n내가 지은 것보다 낫더라.'],
        ['흥얼거리는 죄수', 'calm', '분하지만, 좋았어.'],
      ],
    },
    judge_in: {
      skip: '감옥의 심판관이 길을 막는다. 정면은 뚫리지 않으니 그림자로 뒤를 잡아야 한다.',
      steps: [
        ['narr', 'calm', '둥근 방. 높은 단 위에\n저울을 든 갑옷이 앉아 있다.'],
        ['감옥의 심판관', 'calm', '죄수 벨리온.\n독방을 벗어났다.'],
        ['belion', 'smile', '보석이야.\n얘들이 대신 냈어.'],
        ['감옥의 심판관', 'calm', '죄목을 더한다.\n탈옥, 그리고 거짓 유포.'],
        ['belion', 'angry', '거짓? 네가 태운 책에\n다 적혀 있던 건데?'],
        ['감옥의 심판관', 'calm', '기록에 없다.\n없는 것은 없던 일이다.'],
        ['kai', 'angry', '태워 놓고 없대!'],
        ['rina', 'calm', '카이. 저 방패 봐.\n앞에는 틈이 없어.'],
        ['belion', 'calm', '말했지. 정면은 안 돼.'],
        ['belion', 'calm', '쟤는 앞만 봐.\n판결문이 앞에 있거든.'],
        ['silphy', 'calm', '그럼 뒤는?'],
        ['belion', 'smile', '뒤는 그림자지.\n내 전공이야.'],
        ['감옥의 심판관', 'calm', '판결한다. 전원,\n처음부터 없던 것으로.'],
        ['kai', 'angry', '그 말 진짜 싫어하거든?'],
        ['gron', 'calm', '뒤다. 잊지 마라.'],
      ],
    },
    judge_out: {
      skip: '심판관의 갑옷은 비어 있었다. 타다 만 종이에 "여섯 갈래"가 적혀 있다. 다음은 시간의 신전이다.',
      steps: [
        ['narr', 'calm', '저울이 바닥에 떨어진다.\n갑옷 안은 비어 있다.'],
        ['belion', 'calm', '역시 비었네.\n판결문만 읽던 통이야.'],
        ['kai', 'shock', '사람이 아니었어?'],
        ['belion', 'calm', '사람이면 망설였겠지.\n그래서 갑옷을 앉혀 둔 거야.'],
        ['narr', 'calm', '단 뒤 벽에 숨은 선반.\n타다 만 종이 한 장이 있다.'],
        { do: ['note:n6_rite'] },
        ['rina', 'calm', '"여섯 갈래가 한 종을…"\n뒤가 탔어.'],
        ['belion', 'calm', '여섯. 속성 수랑 같네.\n우연일 리가 없지.'],
        ['silphy', 'calm', '불, 물, 바람, 땅, 어둠.\n하나 모자라.'],
        ['gron', 'calm', '번개.'],
        ['belion', 'calm', '신전의 그 관리자가 번개야.\n고약한 농담이지.'],
        ['kai', 'calm', '제물 고르는 사람한테\n도와 달라고 해야 돼?'],
        ['rina', 'sad', '나쁜 사람은 아니었어.\n그게 더 어렵지만.'],
        ['kai', 'calm', '갈 거야. 싫다고 하면\n될 때까지 말할 거고.'],
        ['belion', 'smile', '그 방법, 나 써 봤어.\n삼 년 갇혔지.'],
        ['kai', 'smile', '넌 혼자 했잖아.'],
        ['rina', 'smile', '그 말, 요즘 자주 하네.'],
        ['narr', 'calm', '시간문이 열린다.\n다음은 시간의 신전이다.'],
      ],
    },
  },
  notes: [
    {
      id: 'n6_wanted', name: '왕성의 벽보',
      text: '알림.\n거짓을 퍼뜨려 축제를 어지럽힌 법사 벨리온을 붙잡아 지하 독방에 가두었다.\n그가 한 말을 옮기는 자도 같은 죄로 다스린다.\n\n(무슨 말을 했는지는 어디에도 적혀 있지 않다.)',
    },
    {
      id: 'n6_ledger', name: '봉인 명부',
      text: '백 년에 한 줄씩. 줄마다 이름 하나, 그 옆에 "영광".\n\n맨 위 줄만 다르다. 이름이 여럿 적혀 있었던 자리를 칼로 긁어냈다. 긁힌 자국 위에 다른 글씨로 한 사람의 이름만 다시 썼다.\n\n가장 아래 줄: 에어린. 먹이 아직 번들거린다.',
    },
    {
      id: 'n6_wall', name: '감방 벽의 글씨',
      text: '"우리는 아무것도 하지 않았다."\n\n같은 문장이 세 번, 세 가지 글씨체로 적혀 있다. 그 아래에 날짜 대신 금을 그었다. 세 줄이 나란히 간다.\n\n맨 밑에 작은 글씨. "이름을 불러 줄 사람이 있으면 좋겠다."',
    },
    {
      id: 'n6_belion', name: '독방 벽의 강의',
      text: '제1강. 종은 처음부터 한 사람을 먹지 않았다.\n제2강. 나눠 낼 수 있는 것을 한 사람에게 몰아 내게 하는 일을, 왕국은 "영광"이라 부른다.\n제3강. 듣는 사람이 없어도 강의는 한다. 벽은 적어도 졸지 않는다.\n\n(제4강부터는 촛농에 덮였다.)',
    },
    {
      id: 'n6_rite', name: '타다 만 의식문',
      text: '…여섯 갈래가 한 종을 붙들면, 누구도 전부를 내놓지 않아도 된다. 다만 서로를…\n\n(뒤는 타서 없다. 가장자리에 다른 손으로 적은 글씨가 있다.)\n\n"번거롭다. 한 명으로 줄일 것."',
    },
  ],
};
