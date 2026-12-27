/**
 * 2장 멈춘 하루 (현재): 굳어 버린 루멘 → 지하 수로 → 수로의 히드라 → 물 조각과 시간문.
 * 2-1 은 1-1 과 같은 자리다: 사람들은 멈춰 있고(still), 1장에서 주인이 지키던 명부 · 궤짝을 이제 열 수 있다.
 * 카이는 종을 고치면 모두 돌아온다고 믿고, 리나는 끝까지 대답하지 않는다.
 */
import type { Chapter } from './types.ts';

export const ch2: Chapter = {
  n: 2,
  name: '멈춘 하루',
  blurb: '굳어 버린 마을 아래, 수로에서 파란 빛이 숨을 쉰다.',
  zones: [
    {
      id: '2-1', name: '멈춘 광장', era: 'now', kind: 'town', theme: 'lumen', w: 50, lv: 4,
      intro: 'intro',
      things: [
        { id: 'save', t: 'save', x: 4, z: -3 },
        {
          id: 'mira', t: 'npc', x: 7, z: -3.5, look: 'clerk', name: '접수원 미라', still: true,
          say: [['kai', 'sad', '미라는 도장 찍다 멈췄네.\n일하다 멈추다니 불쌍해.'], ['rina', 'calm', '책 돌려주길 잘했다.\n연체료가 영원할 뻔했어.']],
        },
        {
          id: 'harmon', t: 'npc', x: 21, z: -3, look: 'smith', name: '대장장이 하몬', still: true,
          say: [['kai', 'calm', '아저씨, 망치 든 채야.\n팔 아프겠다.'], ['rina', 'sad', '…끈 값을 못 드렸네.\n십 년짜리였는데.']],
        },
        {
          id: 'oren', t: 'npc', x: 29, z: 3, look: 'merchant', name: '꽃집 할머니 오렌', still: true,
          say: [['rina', 'calm', '할머니. 화분 쪽지는\n잊어버리셔도 돼요.'], ['kai', 'calm', '무슨 쪽지?'], ['rina', 'calm', '혼잣말이야.']],
        },
        {
          id: 'toto', t: 'npc', x: 33, z: -2, look: 'knight:lightning:m', name: '후배 토토', still: true,
          say: [['kai', 'smile', '토토, 찌르기 자세네.\n네가 알려 준 거지?'], ['rina', 'calm', '응. 팔꿈치가 벌어졌어.\n…다음에 고쳐 줘야겠다.']],
        },
        {
          id: 'cat', t: 'npc', x: 39, z: 2, look: 'cat', name: '고양이 종이', still: true,
          say: [['kai', 'shock', '종이가 뛰다가 떴어.\n고양이가 하늘에 있어.'], ['rina', 'smile', '내려 주지 마. 돌아오면\n자기가 놀랄 거야.']],
        },
        {
          id: 'toben', t: 'npc', x: 45, z: -2, look: 'knight:earth:m', name: '종지기 토벤', still: true,
          say: [['kai', 'calm', '할아버지는 아직 하품 중이고.'], ['rina', 'calm', '…도시락은 다 드셨네.\n다행이다.']],
        },
        {
          id: 's_books', t: 'search', x: 9.5, z: -4, look: 'books', name: '접수대 명부', give: ['note:n2_roll'],
          say: [['kai', 'calm', '미라가 못 보게 하던 명부다.\n열쇠가 미라 손에 있어. …본다?'], ['rina', 'calm', '봐. 어차피 내 이름이야.']],
        },
        {
          id: 's_board', t: 'search', x: 12, z: -4, look: 'board', name: '알림판',
          say: [['kai', 'calm', '순서표는 그대로야.\n정오 다음 칸이 비어 있어.'], ['rina', 'calm', '원래 비어 있었어.']],
        },
        {
          id: 's_crate', t: 'search', x: 16, z: 4, look: 'crate', name: '보급 상자', give: ['give:potion'],
          say: [['kai', 'smile', '아침엔 하나였는데 또 있네.'], ['rina', 'calm', '정식 기사 몫이야. 내 거.\n너 써.']],
        },
        {
          id: 's_safe', t: 'search', x: 19, z: -4, look: 'chest1', name: '대장간 금고', give: ['give:gold:100'],
          say: [['kai', 'calm', '아저씨, 금고 열어 두셨네.\n…빌려요. 꼭 갚을게요.'], ['rina', 'calm', '적는 건 내가 할게.\n네 글씨는 못 읽어.']],
        },
        {
          id: 's_rack', t: 'search', x: 23, z: -4, look: 'rack', name: '무기 걸이', give: ['give:ore:2'],
          say: [['kai', 'calm', '손 벤다고 못 만지게 하던\n쪽이다. 광석이 있네.'], ['rina', 'calm', '날 쪽은 잡지 마.\n아저씨 대신 말해 주는 거야.']],
        },
        {
          id: 's_barrel', t: 'search', x: 27, z: 4, look: 'barrel', name: '사과 통', give: ['give:potion'],
          say: [['kai', 'shock', '사과가 통 위에 떠 있어.\n굴러떨어지다 멈췄나 봐.'], ['rina', 'smile', '밑에 하나 더 숨겨 놨어.\n네가 또 뒤질 줄 알았거든.']],
        },
        {
          id: 's_pot', t: 'search', x: 31, z: 4, look: 'pot', name: '꽃 항아리',
          say: [['rina', 'calm', '꽃은 두자. 멈춘 동안은\n안 시들 테니까.']],
        },
        {
          id: 's_stall', t: 'search', x: 36, z: -4, look: 'stall', name: '빈 가판대', give: ['give:gold:60'],
          say: [['kai', 'calm', '주인은 끝내 안 돌아왔네.\n돈 통이 그대로야.'], ['rina', 'calm', '육십. 적었어.']],
        },
        {
          id: 's_chest', t: 'search', x: 47, z: -4, look: 'chest0', name: '종지기의 궤짝', give: ['note:n2_keeper'],
          say: [['kai', 'calm', '열쇠가 할아버지 허리에 있어.\n재미없는 일기랬는데.'], ['rina', 'sad', '…그건 혼자 읽어.\n나는 내용을 알 것 같아.']],
        },
      ],
    },
    {
      id: '2-2', name: '멈춘 시장 골목', era: 'now', kind: 'town', theme: 'lumen', w: 55, lv: 4,
      things: [
        {
          id: 'born', t: 'npc', x: 6, z: -3, look: 'merchant', name: '생선 장수 보른', still: true,
          say: [['kai', 'smile', '생선이 공중에 있어.\n던지다 멈췄나 봐.'], ['rina', 'smile', '받는 손님 표정이\n더 볼만해.']],
        },
        {
          id: 'bard', t: 'npc', x: 13, z: 2, look: 'clerk', name: '거리 악사', still: true,
          say: [['kai', 'calm', '악사는 입을 벌린 채야.\n무슨 노래였을까.'], ['rina', 'calm', '축제 노래. 끝 소절이\n제일 좋은데, 못 들었네.']],
        },
        {
          id: 'bakery', t: 'npc', x: 18, z: -3.5, look: 'merchant', name: '빵집 주인', if: ['f:era_bread'],
          talk: [{ if: ['ch:2'], scene: 'bakery_2' }, { scene: 'bakery_1' }],
        },
        {
          id: 'daren', t: 'npc', x: 24, z: -2, look: 'knight:earth:m', name: '경비병 다렌', still: true,
          say: [['kai', 'smile', '다렌 아저씨, 근무 중에\n꼬치 먹다 걸렸네.'], ['rina', 'calm', '못 본 걸로 해 줘.\n축제잖아.']],
        },
        {
          id: 'nino', t: 'npc', x: 31, z: 3.5, look: 'knight:wind:m', name: '숨은 아이 니노', still: true,
          say: [['kai', 'calm', '니노는 숨다가 멈췄어.\n술래가 영영 못 찾겠네.'], ['rina', 'smile', '찾았다, 니노.\n…이따 다시 말해 줄게.']],
        },
        {
          id: 'besa', t: 'npc', x: 38, z: -3, look: 'merchant', name: '여관 주인 베사', still: true,
          say: [['rina', 'calm', '베사 아주머니. 방값은\n책상 위에 뒀어요.'], ['kai', 'calm', '방값? 다음 달 거를 벌써?'], ['rina', 'calm', '…미리 낸 거야.']],
        },
        {
          id: 's_fish', t: 'search', x: 8, z: -4, look: 'barrel', name: '생선 통', give: ['give:potion'],
          say: [['kai', 'calm', '얼음 밑에 물약 병이 있어.\n차게 해서 마시는 건가.'], ['rina', 'calm', '보른 아저씨 해장약이야.\n한 병만.']],
        },
        {
          id: 's_hat', t: 'search', x: 14, z: 3.5, look: 'pot', name: '악사의 모자',
          say: [['kai', 'calm', '동전이 세 닢 들었어.'], ['rina', 'angry', '넣어. 꺼내지 말고.'], ['kai', 'smile', '…한 닢 넣었어. 끝 소절 값.']],
        },
        {
          id: 's_skewer', t: 'search', x: 21, z: 4, look: 'stall', name: '꼬치 가판대', give: ['give:gold:40'],
          say: [['kai', 'sad', '꼬치가 굽다 멈췄어.\n냄새도 멈췄어. 너무해.'], ['rina', 'calm', '아침 안 먹었다며.\n돈 통만 보고 가자.']],
        },
        {
          id: 's_guard', t: 'search', x: 26, z: -4, look: 'crate', name: '초소 상자', give: ['give:potion', 'give:ore:2'],
          say: [['kai', 'calm', '경비대 비상 상자다.\n지금이 비상이지, 뭐.'], ['rina', 'calm', '맞아. 이번엔 안 말릴게.']],
        },
        {
          id: 's_kbed', t: 'search', x: 33, z: -4, look: 'chest0', name: '카이의 침대 밑', give: ['give:gold:50'],
          say: [['rina', 'calm', '네 침대 밑이야. …양말이랑\n금화가 같이 있어.'], ['kai', 'smile', '비상금이야.\n양말은 경비병이고.']],
        },
        {
          id: 's_safe', t: 'search', x: 39, z: -4, look: 'chest1', name: '여관 금고', give: ['give:gold:120'],
          say: [['kai', 'calm', '아주머니가 늘 깔고 앉던\n금고다. 오늘은 서 계시네.'], ['rina', 'calm', '백이십. 베사 아주머니.\n적었어.']],
        },
        {
          id: 's_shelf', t: 'search', x: 41.5, z: -4, look: 'books', name: '여관 책장', give: ['note:n2_canal'],
          say: [['rina', 'calm', '수로 공사 기록이야.\n길 찾을 때 쓰자.'], ['kai', 'calm', '뒤쪽에 이상한 말이 있는데.'], ['rina', 'calm', '…삽 얘기? 나도 봤어.']],
        },
        {
          id: 's_rwardrobe', t: 'search', x: 44, z: 4, look: 'crate', name: '리나의 옷장', give: ['give:acc:rest'],
          say: [['kai', 'shock', '네 방 왜 이렇게 비었어.\n이사 가?'], ['rina', 'calm', '정리 좀 했어.\n그 목걸이는 너 가져.']],
        },
        {
          id: 's_rdesk', t: 'search', x: 46.5, z: 4, look: 'books', name: '리나의 책상 서랍', give: ['note:n2_list'],
          say: [['kai', 'calm', '‘돌려줄 것’ 목록이네.\n전부 줄이 그어져 있어.'], ['rina', 'angry', '남의 서랍을 소리 내서\n읽지 마.']],
        },
        {
          id: 's_well', t: 'search', x: 50, z: -3.5, look: 'shrine', name: '골목 우물', give: ['give:ore:1'],
          say: [['kai', 'calm', '두레박에 광석이 걸려 있어.\n…밑에서 파란 빛이 올라와.'], ['rina', 'calm', '수로랑 이어져 있어.\n입구는 바로 옆이야.']],
        },
        { id: 'save', t: 'save', x: 52, z: 2 },
      ],
    },
    {
      id: '2-3', name: '수로 입구', era: 'now', kind: 'dungeon', theme: 'sewer', w: 60, lv: 5,
      intro: 'sewer_intro',
      waves: [
        { at: 8, foes: [['slime', 14, -2], ['slime', 16, 2], ['slime', 18, 0]] },
        { at: 22, foes: [['slime', 27, -3], ['slime', 28, 3], ['crab', 30, -1], ['crab', 32, 1]] },
        { at: 36, foes: [['slime', 41, 0], ['slime', 43, 3], ['drop', 46, -3], ['drop', 47, 2]] },
        { at: 48, foes: [['crab', 53, -2], ['crab', 54, 2], ['drop', 58, 0], ['puffer', 56, -3], ['puffer', 57, 3]] },
      ],
      barks: [
        { at: 21, if: ['a:kai'], lines: [['rina', 'calm', '소라게 껍데기는 단단해.\n위에서 찍어.']] },
        { at: 21, if: ['a:rina'], lines: [['kai', 'calm', '게딱지는 위에서!\n창으로 콕!']] },
        { at: 35, if: ['a:kai'], lines: [['rina', 'calm', '물의 것들한테 네 불은\n덜 먹혀. 내가 나갈까?']] },
        { at: 35, if: ['a:rina'], lines: [['kai', 'smile', '여기선 네 창이 낫네.\n…나는 응원할게. 크게.']] },
      ],
      things: [
        {
          id: 's_barrel', t: 'search', x: 12, z: -4, look: 'barrel', name: '떠내려온 통', give: ['give:potion'],
          say: [['kai', 'calm', '시장에서 떠내려온 통이야.\n물결 위에 그대로 서 있어.']],
        },
        {
          id: 's_crate', t: 'search', x: 44, z: 4, look: 'crate', name: '공사 상자', give: ['give:ore:1'],
          say: [['rina', 'calm', '수로 고치던 사람들 상자야.\n삽이 다섯 자루 있네.'], ['kai', 'calm', '그게 왜?'], ['rina', 'calm', '…아니야. 광석만 챙기자.']],
        },
      ],
    },
    {
      id: '2-4', name: '고인 물길', era: 'now', kind: 'dungeon', theme: 'sewer', w: 70, lv: 6,
      waves: [
        { at: 8, foes: [['slime', 14, -2], ['slime', 15, 2], ['drop', 19, -3], ['drop', 20, 3]] },
        { at: 23, foes: [['slime', 28, 0], ['crab', 30, -2], ['crab', 31, 2], ['puffer', 33, -3], ['puffer', 34, 3]] },
        { at: 40, foes: [['crab', 45, -1], ['crab', 46, 2], ['drop', 50, -3], ['drop', 51, 0], ['drop', 52, 3]] },
        { at: 54, foes: [['slime', 59, -3], ['slime', 60, 0], ['slime', 61, 3], ['crab', 63, 0], ['puffer', 65, -2], ['puffer', 66, 2]] },
      ],
      barks: [
        { at: 22, if: ['a:kai'], lines: [['rina', 'calm', '복어는 떠서 와.\n부풀기 전에 뛰어서 쳐.']] },
        { at: 22, if: ['a:rina'], lines: [['kai', 'shock', '복어가 부풀면 터져!\n뛰어서 먼저!']] },
        { at: 39, if: ['a:kai'], lines: [['rina', 'calm', '카이. 종 고치면 제일 먼저\n뭐 할 거야?'], ['kai', 'smile', '아침. 아직 못 먹었어.']] },
        { at: 39, if: ['a:rina'], lines: [['kai', 'calm', '리나. 종 고치면 넌\n뭐부터 할래?'], ['rina', 'calm', '…너부터 말해 봐.']] },
      ],
      things: [
        {
          id: 's_pot', t: 'search', x: 18, z: 4, look: 'pot', name: '깨진 항아리',
          say: [['kai', 'calm', '안에 물방울 하나가 떠 있어.\n떨어지다 만 거.'], ['rina', 'calm', '만지지… 벌써 만졌구나.']],
        },
        { id: 'save', t: 'save', x: 36, z: -3 },
        {
          id: 'g_water', t: 'gate', x: 38, z: 4, look: 'crystal', name: '멈춘 물길', need: 'rina', give: ['give:ore:3'],
          say: [['rina', 'calm', '여긴 덜 굳었어. 얼리면\n건널 수 있어.'], ['kai', 'smile', '건너편에 광석 더미다!\n역시 물은 네 담당.']],
        },
        {
          id: 's_bones', t: 'search', x: 57, z: -4, look: 'bones', name: '뼈 무더기', give: ['give:gold:60'],
          say: [['kai', 'shock', '사람 뼈야?'], ['rina', 'calm', '생선 뼈야. 누가 여기서\n몰래 먹고 동전을 흘렸네.']],
        },
      ],
    },
    {
      id: '2-5', name: '수문 방', era: 'now', kind: 'dungeon', theme: 'sewer', w: 70, lv: 7,
      intro: 'gate_room',
      waves: [
        { at: 8, foes: [['crab', 13, -2], ['crab', 14, 2], ['crab', 16, 0], ['drop', 19, -3], ['drop', 20, 3]] },
        { at: 24, foes: [['slime', 29, -3], ['slime', 30, 0], ['slime', 31, 3], ['puffer', 34, -2], ['puffer', 35, 2]] },
        { at: 40, foes: [['crab', 45, -1], ['crab', 46, 2], ['drop', 50, -3], ['drop', 51, 3], ['puffer', 48, -3], ['puffer', 49, 0]] },
        { at: 55, foes: [['slime', 60, -2], ['slime', 61, 2], ['crab', 63, -1], ['crab', 64, 1], ['drop', 67, -3], ['drop', 67, 3]] },
      ],
      barks: [
        { at: 23, if: ['a:kai'], lines: [['rina', 'calm', '슬라임이 셋이면 흘려보내.\n미끄러져서 뒤부터.']] },
        { at: 23, if: ['a:rina'], lines: [['kai', 'calm', '셋이 한꺼번에 온다!\n옆으로 미끄러져!']] },
        { at: 39, if: ['a:kai'], lines: [['rina', 'calm', '숨 가쁘네. 바꿔.\n너 쉬는 것도 싸움이야.']] },
        { at: 39, if: ['a:rina'], lines: [['kai', 'calm', '너 팔 떨려. 바꿔.\n안 보여도 그건 알아.']] },
      ],
      things: [
        {
          id: 's_board', t: 'search', x: 11, z: -4, look: 'board', name: '수문 알림판', give: ['note:n2_gate'],
          say: [['kai', 'calm', '수문지기 메모다.\n‘물뱀 밥 주는 요일’…?'], ['rina', 'calm', '끝까지 읽어. 머리 수가\n적혀 있어.']],
        },
        {
          id: 's_rack', t: 'search', x: 33, z: 4, look: 'rack', name: '갈고리 걸이', give: ['give:ore:2'],
          say: [['kai', 'calm', '수문 여는 갈고리 사이에\n광석이 걸려 있어.']],
        },
        {
          id: 's_chest', t: 'search', x: 52, z: -4, look: 'chest0', name: '수문지기 궤짝', give: ['give:acc:potion'],
          say: [['kai', 'smile', '꿀 병이다! 한 입만…'], ['rina', 'calm', '물약에 타는 거야.\n그냥 먹으면 그냥 꿀이고.'], ['kai', 'smile', '그것도 나쁘지 않은데.']],
        },
      ],
    },
    {
      id: '2-6', name: '깊은 수로', era: 'now', kind: 'dungeon', theme: 'sewer', w: 80, lv: 8,
      waves: [
        { at: 8, foes: [['slime', 13, -2], ['slime', 14, 2], ['crab', 16, 0], ['drop', 19, -3], ['drop', 20, 3]] },
        { at: 22, foes: [['crab', 27, -2], ['crab', 28, 2], ['puffer', 30, -3], ['puffer', 31, 0], ['puffer', 32, 3]] },
        { at: 37, foes: [['slime', 42, -3], ['slime', 43, 0], ['slime', 44, 3], ['crab', 46, 0], ['drop', 48, -2], ['drop', 49, 2]] },
        { at: 52, foes: [['crab', 57, -2], ['crab', 58, 0], ['crab', 59, 2], ['drop', 62, -3], ['drop', 63, 3], ['puffer', 61, 0]] },
        { at: 65, foes: [['slime', 70, -3], ['slime', 71, 3], ['crab', 72, -1], ['crab', 73, 1], ['drop', 76, 0], ['puffer', 74, -3], ['puffer', 75, 3]] },
      ],
      barks: [
        { at: 21, if: ['a:kai'], lines: [['rina', 'calm', '위가 종탑 밑이야.\n수로가 여기만 돌아서 가.']] },
        { at: 21, if: ['a:rina'], lines: [['kai', 'calm', '길이 왜 이렇게 휘었어.\n똑바로 파면 될 걸.'], ['rina', 'calm', '종 밑은 못 판대.']] },
        { at: 51, if: ['a:kai'], lines: [['rina', 'calm', '많다. 큰 거 올 때 바꾸자.\n엇갈리면 숨 돌릴 틈이 나.']] },
        { at: 51, if: ['a:rina'], lines: [['kai', 'calm', '소라게가 집게 들면 불러!\n내가 튀어나갈게!']] },
        { at: 76, if: ['a:kai'], lines: [['rina', 'calm', '저 앞이 수로의 심장이야.\n파란 빛이 숨을 쉬어.']] },
        { at: 76, if: ['a:rina'], lines: [['kai', 'calm', '…안에서 뭐가 숨 쉬고 있어.\n큰 거.']] },
      ],
      things: [
        {
          id: 'g_vine', t: 'gate', x: 24, z: -4, look: 'stub', name: '마른 덩굴', need: 'kai', give: ['give:gold:150'],
          say: [['kai', 'smile', '덩굴은 태우면 되지!\n…뒤에 궤짝이 있었네.'], ['rina', 'calm', '수로에서 불을 쓰는 건\n너밖에 없을 거야.']],
        },
        {
          id: 's_bones', t: 'search', x: 45, z: 4, look: 'bones', name: '젖은 짐 꾸러미', give: ['give:potion'],
          say: [['kai', 'calm', '누가 두고 간 짐이야.\n물약이 하나 남았어.'], ['rina', 'calm', '수문지기 거야. 점심 먹으러\n올라갔다가 멈췄겠지.']],
        },
        {
          id: 's_chest', t: 'search', x: 68, z: -4, look: 'chest1', name: '가라앉은 금 궤짝', give: ['give:ore:3'],
          say: [['kai', 'smile', '물이 굳어서 꺼낼 수 있어!\n멈춘 게 좋을 때도 있네.'], ['rina', 'calm', '…그 말은 여기서만 해.']],
        },
        { id: 'save', t: 'save', x: 78, z: 0 },
      ],
    },
    {
      id: '2-7', name: '수로의 심장', era: 'now', kind: 'boss', theme: 'sewer', w: 26, lv: 9, boss: 'hydra',
      intro: 'hydra_intro', outro: 'hydra_outro',
    },
  ],
  scenes: {
    intro: {
      skip: '정오에서 멈춘 광장. 카이는 종을 고치면 다 돌아오느냐고 묻지만 리나는 대답하지 않는다.',
      steps: [
        ['narr', 'calm', '종탑 아래. 정오에서\n한 발짝도 못 간 광장.'],
        ['kai', 'calm', '…조용하다. 축제가\n이렇게 조용해도 돼?'],
        ['rina', 'calm', '분수 봐. 물방울이\n공중에 걸려 있어.'],
        ['kai', 'calm', '만지면 어떻게 돼?'],
        ['rina', 'calm', '만지지 마.'],
        ['kai', 'smile', '만졌어. 차가워.\n안 떨어져.'],
        ['rina', 'calm', '…말보다 손이 먼저인 거\n언제 고칠래.'],
        ['kai', 'sad', '토토도 멈췄어. 미라도.\n다들 웃다가.'],
        ['rina', 'calm', '웃다가 멈춘 게\n그나마 다행이지.'],
        ['kai', 'calm', '종 고치면 다 돌아와.\n그렇지?'],
        ['rina', 'calm', '수로 입구는 시장 골목\n끝이야. 가자.'],
        ['kai', 'calm', '대답은?'],
        ['rina', 'calm', '가면서 할게.'],
        ['narr', 'calm', '리나는 가면서도\n대답하지 않았다.'],
      ],
    },
    bakery_1: {
      skip: '백 년 된 빵집에서 축제 빵을 하나 얻었다.',
      steps: [
        ['narr', 'calm', '빵집 주인이 빵을 내민 채\n멈춰 있다.'],
        ['kai', 'smile', '‘축제날은 하나씩 그냥’\n이라고 써 있어.'],
        ['rina', 'calm', '그럼 하나씩이야.\n두 개 집지 마.'],
        ['kai', 'shock', '…어떻게 알았어.'],
        { do: ['give:potion'] },
      ],
    },
    bakery_2: {
      skip: '빵집의 빵은 멈춘 채로 아직 따뜻했다.',
      steps: [
        ['kai', 'smile', '빵이 아직 따뜻해.\n멈춰서 안 식나 봐.'],
        ['rina', 'calm', '이 집은 백 년 됐대.\n처음엔 아이 혼자 했다나.'],
        ['kai', 'calm', '그 아이 덕에 아침 먹네.\n잘 먹겠습니다.'],
        { do: ['give:potion'] },
      ],
    },
    sewer_intro: {
      skip: '수로의 물도 멈췄다. 조각의 빛이 닿은 것만 깨어 움직인다.',
      steps: [
        ['kai', 'calm', '물이 안 흘러. 수로인데.'],
        ['rina', 'calm', '흐르다 멈춘 거야.\n밟으면 딱딱할걸.'],
        ['kai', 'smile', '진짜네! 물 위를 걷는\n기사 카이.'],
        ['rina', 'calm', '미끄러우니까 뛰지…'],
        ['kai', 'shock', '으악.'],
        ['rina', 'calm', '…말리는 게 늦었네.'],
        ['kai', 'calm', '근데 저 슬라임은\n왜 움직여?'],
        ['rina', 'calm', '조각 가까이 있어서겠지.\n빛이 닿은 것만 깨어나.'],
        ['kai', 'calm', '그럼 우리도 그런 거네.'],
        ['rina', 'sad', '…응. 우리도.'],
      ],
    },
    gate_room: {
      skip: '수문 방. 수문 아래에서 무언가가 조각을 물고 내려갔다.',
      steps: [
        ['narr', 'calm', '큰 수문이 반쯤 열려 있다.\n쏟아지던 물이 벽처럼 섰다.'],
        ['kai', 'calm', '빛이 수문 밑으로 갔어.\n떨어진 게 아니라 끌려간 것 같은데.'],
        ['rina', 'calm', '바닥에 쓸린 자국이 있어.\n굵어. 내 키만 해.'],
        ['kai', 'smile', '큰 물고기?'],
        ['rina', 'calm', '물고기는 자국을 세 줄로\n안 남겨.'],
        ['kai', 'calm', '…세 마리일 수도 있잖아.'],
        ['rina', 'calm', '그게 더 싫은데.'],
      ],
    },
    hydra_intro: {
      skip: '수로의 심장에서 조각을 삼킨 히드라가 일어섰다.',
      steps: [
        ['narr', 'calm', '수로의 심장. 멈춘 물\n한가운데 조각이 떠 있다.'],
        ['kai', 'smile', '찾았다! 생각보다 쉽…'],
        ['narr', 'calm', '물이 일어선다.\n머리가 하나, 둘, 셋.'],
        ['kai', 'shock', '…쉽다는 말 취소.'],
        ['rina', 'calm', '조각을 삼켰어. 가운데\n머리 목에 빛이 있어.'],
        ['kai', 'calm', '수문지기 메모엔\n머리가 하나랬는데.'],
        ['rina', 'calm', '조각을 먹고 늘었겠지.\n머리마다 색이 달라.'],
        ['rina', 'calm', '싫어하는 것도 다를 거야.\n번갈아 가자.'],
        ['kai', 'calm', '네가 찌르면 내가 베고?'],
        ['rina', 'calm', '네가 베면 내가 찌르고.\n순서는 쟤가 정해 줄 거야.'],
        ['kai', 'calm', '리나, 뒤에 있지?'],
        ['rina', 'calm', '돌아보지 마. 있어.'],
        ['kai', 'smile', '그럼 됐어. 간다!'],
      ],
    },
    hydra_outro: {
      skip: '물 조각을 얻자 리나의 창이 언월도로 바뀌고, 백 년 전과 백 년 뒤로 가는 시간문이 열렸다. 리나는 여전히 대답하지 않는다.',
      steps: [
        ['narr', 'calm', '히드라가 물로 돌아간다.\n파란 조각이 떠오른다.'],
        ['kai', 'smile', '첫 번째! 이제 셋 남았어.'],
        ['narr', 'calm', '조각이 리나의 창에 닿는다.\n창날이 달처럼 휜다.'],
        { do: ['weapon:rina'] },
        ['rina', 'shock', '…창이 변했어. 언월도야.\n교본에서만 봤는데.'],
        ['kai', 'smile', '조각이 널 좋아하나 봐.'],
        ['rina', 'sad', '…그런가 봐. 예전부터.'],
        ['narr', 'calm', '멈춘 물 위에 문이 선다.\n시계 판처럼 둥근 문.'],
        ['kai', 'shock', '문 너머가 루멘인데.\n종탑이 새것 같아.'],
        ['rina', 'calm', '백 년 전이야. 깃발이\n옛 왕실 문장이야.'],
        ['kai', 'calm', '반대쪽은? 저긴…\n왜 다 잿빛이야.'],
        ['rina', 'calm', '…그쪽은 나중에 보자.'],
        ['kai', 'calm', '조각이 시간 속으로\n흩어진 거네. 앞뒤로.'],
        ['kai', 'smile', '다 모으면 종이 울리고,\n다들 돌아오고. 맞지?'],
        ['narr', 'calm', '리나는 언월도를 한 번\n쥐었다 편다.'],
        ['rina', 'calm', '카이. 백 년 전 축제는\n어땠을까.'],
        ['kai', 'angry', '또 말 돌린다.'],
        ['rina', 'smile', '궁금하잖아. 가 보자.'],
        ['kai', 'calm', '…좋아. 근데 대답은\n아직 빚이야.'],
        ['rina', 'calm', '알아. 적어 뒀어.'],
        ['narr', 'calm', '두 사람은 문을 넘는다.\n한 명씩, 번갈아.'],
      ],
    },
  },
  notes: [
    {
      id: 'n2_roll', name: '종 치는 기사 명부',
      text: '백 년에 한 줄씩 적혀 있다.\n\n… 에어린 (바람) — 왕실 인장\n리나 (물) — 왕실 인장\n\n이름 옆에는 모두 같은 글씨로 ‘고른 이: S.’ 라고 적혀 있다.\n종을 친 뒤의 일은 어느 줄에도 없다.',
    },
    {
      id: 'n2_keeper', name: '토벤의 일기',
      text: '축제날 아침.\n리나가 계단 수를 물었다. 365개라고 했다. 웃더라.\n앞 종지기는 내게 내려오는 발소리를 기다리지 말라고 했다.\n\n도시락을 두 개 싸 달라고 하려다 말았다. 하나는 그 애가 내려오면 주려고 했다.',
    },
    {
      id: 'n2_list', name: '리나의 목록',
      text: '돌려줄 것.\n\n미라 — 책 세 권 (줄)\n하몬 아저씨 — 창 손질 값 (줄)\n오렌 할머니 — 화분, 물 주는 날 적어서 (줄)\n토토 — 찌르기, 전부 (줄)\n카이 — \n\n카이 옆은 비어 있다. 여러 번 썼다 지운 자국만 있다.',
    },
    {
      id: 'n2_canal', name: '루멘 수로 공사 기록',
      text: '수로는 종탑 밑을 피해 돌아가게 판다.\n\n종 밑을 파 보던 인부 셋이 다음 날 명부에 없었다.\n도망간 것이 아니다. 명부에는 처음부터 둘이 판 것으로 되어 있었다.\n삽은 다섯 자루였다.',
    },
    {
      id: 'n2_gate', name: '수문지기의 메모',
      text: '수문 아래 물뱀 밥 주는 요일: 월, 목.\n머리는 하나. 사람은 안 문다.\n반짝이는 것을 보면 삼키니 열쇠를 떨어뜨리지 말 것.\n축제날은 폭죽 소리에 예민하니 내려가지 말 것.',
    },
  ],
};
