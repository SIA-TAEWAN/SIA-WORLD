/**
 * 1장 정오의 종 (현재): 축제 아침의 루멘 → 대련 → 종이 깨진다 → 멈춘 시간 속 종탑 → 종지기 골렘.
 * 처음 하는 사람이 설명 없이 끝내도록, 필요한 순간에 리나가 한 줄씩 알려 준다 (barks).
 * 리나가 작별 인사를 건넨 네 사람(미라 · 하몬 · 오렌 · 토토)은 리나의 기사 이야기 '취소된 작별'로 이어진다.
 */
import type { Chapter } from './types.ts';

export const ch1: Chapter = {
  n: 1,
  name: '정오의 종',
  blurb: '축제날 정오, 종이 깨지고 둘만 남았다.',
  zones: [
    {
      id: '1-1', name: '루멘 광장', era: 'now', kind: 'town', theme: 'lumen', w: 50, lv: 1,
      intro: 'intro',
      things: [
        { id: 'save', t: 'save', x: 4, z: -3 },
        {
          id: 'mira', t: 'npc', x: 7, z: -3.5, look: 'clerk', name: '접수원 미라',
          talk: [{ if: ['f:c1_done'], scene: 'mira_3' }, { if: ['f:c1_lunch'], scene: 'mira_2' }, { scene: 'mira_1' }],
        },
        {
          id: 'rina', t: 'npc', x: 14, z: 1, look: 'knight:water:f', name: '리나',
          talk: [{ if: ['f:c1_spear_ok'], scene: 'rina_2' }, { if: ['f:c1_spear'], scene: 'rina_spear' }, { scene: 'rina_1' }],
        },
        {
          id: 'harmon', t: 'npc', x: 21, z: -3, look: 'smith', name: '대장장이 하몬',
          talk: [{ if: ['f:c1_spear_ok'], scene: 'harmon_3' }, { if: ['f:c1_spear'], scene: 'harmon_2' }, { scene: 'harmon_1' }],
        },
        {
          id: 'oren', t: 'npc', x: 29, z: 3, look: 'merchant', name: '꽃집 할머니 오렌',
          talk: [{ if: ['f:c1_done'], scene: 'oren_2' }, { scene: 'oren_1' }],
        },
        {
          id: 'toto', t: 'npc', x: 33, z: -2, look: 'knight:lightning:m', name: '후배 토토',
          talk: [{ if: ['f:c1_done'], scene: 'toto_2' }, { scene: 'toto_1' }],
        },
        {
          id: 'cat', t: 'npc', x: 39, z: 2, look: 'cat', name: '고양이 종이',
          talk: [{ if: ['f:c1_done'], scene: 'cat_2' }, { scene: 'cat_1' }],
        },
        {
          id: 'toben', t: 'npc', x: 45, z: -2, look: 'knight:earth:m', name: '종지기 토벤',
          talk: [{ if: ['f:c1_done'], scene: 'toben_3' }, { if: ['f:c1_lunch'], scene: 'toben_2' }, { scene: 'toben_1' }],
        },
        {
          id: 's_books', t: 'search', x: 9.5, z: -4, look: 'books', name: '접수대 명부',
          say: [['kai', 'calm', '자물쇠가 걸려 있다.\n명부에 왜 자물쇠를 걸지?']],
          owner: { npc: 'mira', say: [['접수원 미라', 'angry', '그건 안 돼. 왕실 인장이\n찍힌 거야.']] },
        },
        {
          id: 's_board', t: 'search', x: 12, z: -4, look: 'board', name: '알림판', give: ['note:n1_festival'],
          say: [['kai', 'calm', '축제 순서표다. 정오에\n종 치기. 리나 이름이 있다.']],
        },
        {
          id: 's_crate', t: 'search', x: 16, z: 4, look: 'crate', name: '보급 상자', give: ['give:potion'],
          say: [['kai', 'smile', '견습 몫 물약이다.\n늦잠 자도 몫은 남아 있네.']],
        },
        {
          id: 's_anvil', t: 'search', x: 19, z: -4, look: 'anvil', name: '모루 밑', give: ['give:gold:20'],
          say: [['kai', 'smile', '모루 밑에 동전이 굴러가 있다.\n주운 사람이 임자지.']],
          owner: { npc: 'harmon', say: [['대장장이 하몬', 'calm', '그건 네 검 고친 값에서\n빼 주마.']] },
        },
        {
          id: 's_rack', t: 'search', x: 23, z: -4, look: 'rack', name: '무기 걸이', give: ['give:ore:1'],
          say: [['kai', 'calm', '걸이 뒤에 쇳덩이가 끼어 있다.']],
          owner: { npc: 'harmon', say: [['대장장이 하몬', 'calm', '손 벤다. 날 쪽은\n잡지 마라.']] },
        },
        {
          id: 's_barrel', t: 'search', x: 27, z: 4, look: 'barrel', name: '사과 통', give: ['give:potion'],
          say: [['kai', 'smile', '사과 사이에 물약 병이 있다.\n누가 숨겨 둔 거야?']],
          owner: { npc: 'oren', say: [['꽃집 할머니 오렌', 'smile', '리나가 넣어 두더라.\n네가 뒤질 거라면서.']] },
        },
        {
          id: 's_pot', t: 'search', x: 31, z: 4, look: 'pot', name: '꽃 항아리',
          say: [['kai', 'calm', '물뿐이다. 꽃 냄새가\n손에 뱄다.']],
          owner: { npc: 'oren', say: [['꽃집 할머니 오렌', 'smile', '거긴 꽃 물이란다.\n마시지는 말고.']] },
        },
        {
          id: 's_stall', t: 'search', x: 36, z: -4, look: 'stall', name: '빈 가판대', give: ['give:gold:30'],
          say: [['kai', 'calm', '주인이 꽃 행진을 보러 갔다.\n바닥에 거스름돈이 떨어져 있다.']],
        },
        {
          id: 's_chest', t: 'search', x: 47, z: -4, look: 'chest0', name: '종지기의 궤짝',
          say: [['kai', 'calm', '잠겨 있다. 열쇠 구멍이\n반들반들하다.']],
          owner: { npc: 'toben', say: [['종지기 토벤', 'calm', '내 일기다. 늙은이 일기는\n재미없어.']] },
        },
      ],
    },
    {
      id: '1-2', name: '대련장 뒷길', era: 'now', kind: 'field', theme: 'lumen', w: 50, lv: 1,
      intro: 'spar_intro', outro: 'spar_outro',
      waves: [
        { at: 7, foes: [['boar', 13, 0]] },
        { at: 20, foes: [['boar', 26, -2], ['boar', 28, 2]] },
        { at: 34, foes: [['boar', 40, -2], ['boar', 42, 2], ['boar', 44, 0]] },
      ],
      barks: [
        { at: 5, lines: [['rina', 'calm', '끊지 말고 세 번 이어서 베.\n세 번째가 제일 세.']] },
        { at: 18, lines: [['rina', 'calm', '달려들기 전에 자세를 잡아.\n그때 옆으로 비켜.']] },
        { at: 32, lines: [['rina', 'calm', '왼발. 또 늦었어.'], ['kai', 'angry', '안 늦었어! 멧돼지가 빨랐어!']] },
      ],
      things: [
        {
          id: 's_rack', t: 'search', x: 10, z: -4, look: 'rack', name: '훈련용 무기 걸이', give: ['give:ore:1'],
          say: [['kai', 'calm', '부러진 목검 밑에\n쇳덩이가 있다.']],
        },
        {
          id: 's_stub', t: 'search', x: 30, z: 4, look: 'stub', name: '그루터기', give: ['give:gold:20'],
          say: [['kai', 'smile', '작년에 내가 숨긴 동전이다.\n숨긴 걸 잊고 있었네.']],
        },
        {
          id: 'g_ditch', t: 'gate', x: 38, z: -4, look: 'shrine', name: '사당 옆 도랑', need: 'rina', give: ['give:ore:2'],
          say: [['rina', 'calm', '얼리면 건널 수 있어.\n사당에 누가 광석을 바쳤네.']],
        },
      ],
    },
    {
      id: '1-3', name: '종탑 입구', era: 'now', kind: 'dungeon', theme: 'tower', w: 60, lv: 2,
      intro: 'tower_intro',
      waves: [
        { at: 8, foes: [['boar', 14, -1], ['boar', 16, 2], ['armor', 18, 0]] },
        { at: 22, foes: [['armor', 28, -2], ['armor', 30, 2], ['boar', 33, 0]] },
        { at: 36, foes: [['boar', 41, 0], ['armor', 43, 1], ['lizard', 46, -3], ['lizard', 47, 3]] },
        { at: 48, foes: [['armor', 53, 0], ['shroom', 54, -2], ['shroom', 56, 2], ['lizard', 58, 0]] },
      ],
      barks: [
        { at: 7, if: ['a:kai'], lines: [['rina', 'calm', '방패 든 갑옷은 앞이 막혔어.\n뛰어서 위에서 내려찍어.']] },
        { at: 7, if: ['a:rina'], lines: [['kai', 'calm', '갑옷은 위가 비었어!\n뛰어서 찍어, 창으로!']] },
        { at: 21, if: ['a:kai'], lines: [['rina', 'calm', '힘들면 불러. 바꿔 줄게.\n쉬는 동안 상처도 아물어.']] },
        { at: 21, if: ['a:rina'], lines: [['kai', 'smile', '지치면 나랑 바꿔.\n나 여기서 좀이 쑤셔.']] },
        { at: 35, if: ['a:kai'], lines: [['rina', 'calm', '쏘는 놈은 뛰어서 넘어.\n모래는 낮게 날아와.']] },
        { at: 35, if: ['a:rina'], lines: [['kai', 'shock', '도마뱀이 모래 뱉는다!\n뛰어넘어!']] },
      ],
      things: [
        { id: 'save', t: 'save', x: 4, z: 3 },
        {
          id: 's_crate', t: 'search', x: 20, z: -4, look: 'crate', name: '종탑 보급 상자', give: ['give:potion'],
          say: [['rina', 'calm', '종지기 할아버지 비상약이야.\n나중에 채워 놓자.']],
        },
        {
          id: 'g_torch', t: 'gate', x: 31, z: -4, look: 'fire', name: '꺼진 횃불', need: 'kai', give: ['give:ore:2'],
          say: [['kai', 'smile', '불 붙이는 건 내 전공이지.\n…벽 틈에 뭐가 반짝인다.']],
        },
        {
          id: 's_chest', t: 'search', x: 44, z: 4, look: 'chest0', name: '낡은 궤짝', give: ['give:acc:slide'],
          say: [['kai', 'smile', '장화다! 바닥이 매끈해.'], ['rina', 'calm', '종탑 청소하던 사람 거야.\n계단에서 타고 내려왔대.']],
        },
        {
          id: 's_wall', t: 'search', x: 55, z: -4, look: 'altar', name: '벽의 글귀', give: ['note:n1_wall'],
          say: [['rina', 'calm', '…옛 글씨야. 읽을 수는 있어.'], ['kai', 'calm', '나는 못 읽어. 읽어 줘.']],
        },
      ],
    },
    {
      id: '1-4', name: '종탑 계단', era: 'now', kind: 'dungeon', theme: 'tower', w: 70, lv: 3,
      intro: 'stairs_intro',
      waves: [
        { at: 8, foes: [['boar', 14, -2], ['boar', 15, 2], ['lizard', 19, -3], ['lizard', 20, 3]] },
        { at: 22, foes: [['armor', 28, -1], ['armor', 29, 2], ['shroom', 32, -3], ['shroom', 33, 3]] },
        { at: 37, foes: [['boar', 42, 0], ['boar', 44, 3], ['armor', 45, -2], ['imp', 47, -3], ['imp', 48, 2]] },
        { at: 52, foes: [['armor', 57, 0], ['boar', 58, -3], ['lizard', 62, 3], ['shroom', 61, -2], ['imp', 63, 0]] },
      ],
      barks: [
        { at: 7, if: ['a:kai'], lines: [['rina', 'calm', '달려드는 건 미끄러져 비켜.\n뛰면서 앞으로 베면 돼.']] },
        { at: 7, if: ['a:rina'], lines: [['kai', 'calm', '멧돼지는 옆으로 흘려!\n미끄러지면 뒤가 보여!']] },
        { at: 36, if: ['a:kai'], lines: [['rina', 'calm', '큰 거 온다 싶으면 날 불러.\n엇갈리면 저쪽이 느려져.']] },
        { at: 36, if: ['a:rina'], lines: [['kai', 'calm', '쟤가 팔 들면 나랑 바꿔!\n딱 그때!']] },
        { at: 51, if: ['a:kai'], lines: [['rina', 'calm', '저 임프, 종탑 것이 아니야.\n어디서 따라 들어왔지?']] },
        { at: 51, if: ['a:rina'], lines: [['kai', 'calm', '임프는 떠 있어. 뛰어서 쳐!\n…근데 쟤 왜 날 닮았냐.']] },
      ],
      things: [
        {
          id: 's_shield', t: 'search', x: 12, z: -4, look: 'shield', name: '방패 걸이', give: ['give:gold:40'],
          say: [['kai', 'calm', '방패 뒤에 동전 주머니가 있다.\n종지기들 간식비인가.']],
        },
        {
          id: 's_books', t: 'search', x: 30, z: 4, look: 'books', name: '종지기 책장', give: ['note:n1_stairs'],
          say: [['kai', 'calm', '근무 일지다. 종지기마다\n글씨가 다르네.'], ['rina', 'calm', '…그건 나중에 읽어.\n지금은 올라가자.']],
        },
        {
          id: 's_pot', t: 'search', x: 40, z: -4, look: 'pot', name: '물 항아리',
          say: [['kai', 'calm', '물이 출렁이다 멈췄다.\n기울여도 안 쏟아진다.']],
        },
        {
          id: 's_chest', t: 'search', x: 50, z: 4, look: 'chest1', name: '금 궤짝', give: ['give:acc:gauge'],
          say: [['rina', 'calm', '종의 시계 장치에서 빠진\n톱니야. 두 개가 맞물려 있어.'], ['kai', 'smile', '우리 같네.']],
        },
        { id: 'save', t: 'save', x: 67, z: 0 },
      ],
    },
    {
      id: '1-5', name: '종 아래', era: 'now', kind: 'boss', theme: 'tower', w: 26, lv: 4, boss: 'golem',
      intro: 'golem_intro', outro: 'golem_outro',
    },
  ],
  scenes: {
    intro: {
      skip: '백 년 축제의 아침. 리나는 정오에 종을 치기로 되어 있고, 카이는 심부름이 밀렸다.',
      steps: [
        { do: ['fix:kai'] },
        ['narr', 'calm', '루멘의 백 년 축제 아침.\n정오까지 세 시간.'],
        ['접수원 미라', 'angry', '카이! 또 늦잠이야?\n견습은 여섯 시 집합이야.'],
        ['kai', 'smile', '눈은 여섯 시에 떴어.\n몸이 늦게 왔을 뿐이야.'],
        ['접수원 미라', 'calm', '그 말, 작년에도 했어.'],
        ['kai', 'smile', '작년에도 통했잖아.'],
        ['접수원 미라', 'calm', '안 통했어. 접수대로 와.\n심부름이 밀렸어.'],
        ['narr', 'calm', '광장 저편에 리나가 있다.\n오늘따라 인사가 길다.'],
        ['rina', 'smile', '하몬 아저씨, 그동안\n창 봐 줘서 고마웠어요.'],
        ['kai', 'calm', '…‘그동안’?\n어디 가는 사람 같네.'],
        ['rina', 'calm', '들었어? 귀는 일찍 일어났네.'],
        ['kai', 'calm', '어디 가?'],
        ['rina', 'calm', '종탑. 정오에 종 치러.\n백 년에 한 번 치는 종.'],
        ['kai', 'smile', '그걸 네가 쳐? 그럼 나는\n맨 앞에서 볼게.'],
        ['rina', 'smile', '…응. 맨 앞에서 봐.'],
        ['rina', 'calm', '그 전에 대련 한 번 하자.\n심부름 끝나면 뒷길로 와.'],
        ['kai', 'smile', '오늘은 내가 이겨.'],
        ['rina', 'smile', '그 말도 작년에 했어.'],
      ],
    },
    mira_1: {
      skip: '미라가 종지기 토벤에게 전할 도시락을 맡겼다.',
      steps: [
        ['접수원 미라', 'calm', '자, 도시락. 종지기\n토벤 할아버지 거야.'],
        ['kai', 'calm', '내 건?'],
        ['접수원 미라', 'calm', '늦잠 잔 사람 건 없어.\n종탑 문 앞에 계실 거야.'],
        { do: ['flag:c1_lunch'] },
      ],
    },
    mira_2: {
      skip: '미라가 도시락이 식는다고 재촉했다.',
      steps: [
        ['접수원 미라', 'calm', '아직 여기 있어?\n도시락 식어.'],
        ['kai', 'smile', '식어도 맛있는 게\n진짜 도시락이야.'],
        ['접수원 미라', 'angry', '가.'],
      ],
    },
    mira_3: {
      skip: '리나가 삼 년 치 빌린 책을 한꺼번에 돌려줬다고 한다.',
      steps: [
        ['접수원 미라', 'smile', '수고했어. 참, 리나가\n빌린 책을 다 돌려줬어.'],
        ['접수원 미라', 'calm', '삼 년 치를 한꺼번에.\n연체료까지 내고 갔어.'],
        ['kai', 'shock', '리나가 연체를 했다고?\n그게 더 놀라운데.'],
        ['접수원 미라', 'calm', '…그러게. 일부러 남겨 둔\n것 같았는데.'],
      ],
    },
    rina_1: {
      skip: '리나가 하몬에게 맡긴 창 이야기를 했다.',
      steps: [
        ['rina', 'calm', '카이. 아침은 먹었어?'],
        ['kai', 'calm', '대련 끝나고 먹을 거야.'],
        ['rina', 'smile', '그럼 오래 걸리겠네.\n네가 질 때까지 하니까.'],
        ['rina', 'calm', '하몬 아저씨한테 가 봐.\n내 창이 거기 있어.'],
      ],
    },
    rina_spear: {
      skip: '리나에게 손질한 창을 전하고 물약을 받았다.',
      steps: [
        ['kai', 'calm', '네 창. 하몬 아저씨가\n손잡이를 새로 감았대.'],
        ['rina', 'calm', '…십 년짜리 끈이네.\n아저씨도 참.'],
        ['kai', 'calm', '좋은 거 아냐?'],
        ['rina', 'smile', '좋은 거지. 아까워서 그래.\n자, 배달 값.'],
        { do: ['give:potion', 'flag:c1_spear_ok'] },
      ],
    },
    rina_2: {
      skip: '리나는 인사할 사람이 생각보다 많다고 했다.',
      steps: [
        ['rina', 'calm', '심부름 다 했어?\n뒷길은 오른쪽 끝이야.'],
        ['kai', 'calm', '너는 뭐 하는데?'],
        ['rina', 'calm', '인사. 생각보다\n사람이 많더라.'],
      ],
    },
    harmon_1: {
      skip: '하몬이 손질을 마친 리나의 창을 맡겼다.',
      steps: [
        ['대장장이 하몬', 'calm', '카이. 네 검, 날이\n또 나갔더라.'],
        ['kai', 'smile', '제가 세게 쳐서요.'],
        ['대장장이 하몬', 'calm', '아무 데나 쳐서다.\n참, 리나 창이 다 됐다.'],
        ['대장장이 하몬', 'calm', '가져다줘라. 손잡이를\n새로 감아 놨다.'],
        { do: ['flag:c1_spear'] },
      ],
    },
    harmon_2: {
      skip: '하몬이 창을 전했는지 물었다.',
      steps: [
        ['대장장이 하몬', 'calm', '창은 전해 줬냐?'],
        ['kai', 'smile', '지금 가요, 지금.'],
      ],
    },
    harmon_3: {
      skip: '리나가 이제 창을 안 맡겨도 된다고 했다는 말에 하몬이 고개를 갸웃했다.',
      steps: [
        ['대장장이 하몬', 'calm', '리나가 뭐라더냐.'],
        ['kai', 'calm', '고맙대요. 이제 안 맡겨도\n된다던데요.'],
        ['대장장이 하몬', 'calm', '…십 년은 쓸 끈으로\n감아 놨는데 말이다.'],
        ['대장장이 하몬', 'smile', '뭐, 오래 쓰면 됐지.'],
      ],
    },
    oren_1: {
      skip: '오렌 할머니가 축제 꽃을 꽂아 줬다.',
      steps: [
        ['꽃집 할머니 오렌', 'smile', '카이구나. 꽃 하나 꽂고\n가렴. 축제잖니.'],
        ['kai', 'calm', '기사는 꽃 안 꽂아요.'],
        ['꽃집 할머니 오렌', 'smile', '리나는 꽂고 갔는데.'],
        ['kai', 'calm', '…하나 주세요.'],
      ],
    },
    oren_2: {
      skip: '리나가 화분을 맡기며 물 주는 날을 일 년 치나 적어 줬다고 한다.',
      steps: [
        ['꽃집 할머니 오렌', 'calm', '리나가 화분을 맡기더라.\n물 주는 날까지 적어서.'],
        ['꽃집 할머니 오렌', 'calm', '쪽지가 일 년 치야.\n어디 멀리 가니?'],
        ['kai', 'smile', '종탑이요. 바로 저기.'],
        ['꽃집 할머니 오렌', 'calm', '그렇지? 그런데 왜\n일 년 치를 적었을까.'],
      ],
    },
    toto_1: {
      skip: '리나가 토토에게 찌르기를 전부 알려 줬다고 한다.',
      steps: [
        ['후배 토토', 'smile', '선배! 리나 선배가\n찌르기 다 알려 줬어요!'],
        ['kai', 'shock', '다? 나한텐 삼 년 걸려\n하나 알려 줬는데.'],
        ['후배 토토', 'calm', '‘다음에’가 없을 수도\n있다면서요.'],
        ['kai', 'calm', '…걔가 그런 말을 해?'],
      ],
    },
    toto_2: {
      skip: '토토가 리나의 말을 전했다. 카이는 왼발이 늦다.',
      steps: [
        ['후배 토토', 'calm', '선배, 왼발이 늦대요.'],
        ['kai', 'angry', '누가.'],
        ['후배 토토', 'calm', '리나 선배가요. 선배한테\n꼭 전하래요.'],
        ['kai', 'calm', '대련 때 직접 말하면 되지.\n왜 너한테 시켜.'],
      ],
    },
    cat_1: {
      skip: '고양이 종이는 졸려 보였다.',
      steps: [
        ['고양이 종이', 'calm', '야옹.'],
        ['kai', 'smile', '너도 늦잠 잤지.\n우린 통하는 게 있어.'],
        ['고양이 종이', 'calm', '…야옹.'],
      ],
    },
    cat_2: {
      skip: '고양이 종이가 종탑 꼭대기를 한참 올려다봤다.',
      steps: [
        ['고양이 종이', 'angry', '야옹!'],
        ['narr', 'calm', '종이는 종탑 꼭대기를\n한참 올려다본다.'],
        ['kai', 'calm', '위에 뭐 있어? 새?'],
        ['고양이 종이', 'calm', '…'],
      ],
    },
    toben_1: {
      skip: '종지기 토벤은 정오까지 종탑 문을 잠가 둔다고 했다.',
      steps: [
        ['종지기 토벤', 'calm', '축제날엔 종탑 문을\n잠근다. 정오까지는.'],
        ['kai', 'calm', '안에 뭐 있어요?'],
        ['종지기 토벤', 'smile', '계단. 아주 많은 계단.'],
      ],
    },
    toben_2: {
      skip: '토벤에게 도시락을 전하고 심부름값을 받았다.',
      steps: [
        ['kai', 'smile', '할아버지, 도시락이요.'],
        ['종지기 토벤', 'smile', '오, 고맙다. 올해는\n입맛이 영 없었는데.'],
        ['kai', 'calm', '축제날인데요?'],
        ['종지기 토벤', 'sad', '…축제날이라 그렇지.\n자, 심부름값이다.'],
        { do: ['give:gold:30', 'flag:c1_done'] },
      ],
    },
    toben_3: {
      skip: '리나가 아침에 종탑 계단 수를 물었다고 한다.',
      steps: [
        ['종지기 토벤', 'calm', '리나가 아침에 와서\n계단 수를 묻더구나.'],
        ['종지기 토벤', 'calm', '삼백예순다섯 개라고\n했더니, 웃더라.'],
        ['kai', 'calm', '많아서요?'],
        ['종지기 토벤', 'sad', '글쎄다. 나는 못 물어봤다.'],
      ],
    },
    spar_intro: {
      skip: '리나는 오늘 대련을 직접 하지 않고, 카이가 혼자 싸우는 것을 지켜보겠다고 했다.',
      steps: [
        ['rina', 'calm', '왔네. 심부름은?'],
        ['kai', 'smile', '다 했어. 거의.'],
        ['rina', 'calm', '거의는 안 한 거야.'],
        ['rina', 'calm', '오늘 대련은 저쪽이야.\n축제 냄새에 멧돼지가 내려왔어.'],
        ['kai', 'calm', '너랑 하는 게 대련이지.\n그건 그냥 일이잖아.'],
        ['rina', 'calm', '일부터 해. 나는 옆에서\n볼 테니까.'],
        ['kai', 'calm', '왜 오늘은 보기만 해?'],
        ['rina', 'calm', '…보고 싶어서. 네가\n혼자서도 되는지.'],
        ['kai', 'smile', '당연히 되지. 봐.'],
        ['rina', 'calm', '하나만. 왼발이 늦어.'],
        ['kai', 'angry', '안 늦어.'],
        ['rina', 'smile', '늦어. 삼 년째.'],
      ],
    },
    spar_outro: {
      skip: '정오 직전, 잿빛 기사가 종을 깼다. 시간이 멈추고, 조각을 맞은 카이와 리나는 한 번에 한 명만 설 수 있게 됐다.',
      steps: [
        ['rina', 'smile', '됐어. 혼자서도 되네.'],
        ['kai', 'calm', '그 말투 뭐야. 졸업식이야?'],
        ['rina', 'calm', '비슷해. …종 칠 시간이다.'],
        ['narr', 'calm', '정오 일 분 전.\n광장이 조용해진다.'],
        ['kai', 'calm', '리나, 종탑 위에\n누가 있어. 벌써.'],
        ['narr', 'calm', '검은 갑옷의 기사가\n종 앞에 서 있다.'],
        ['rina', 'shock', '…저 사람은 명단에 없어.'],
        ['kai', 'angry', '야! 거기서 내려와!'],
        ['narr', 'calm', '잿빛 기사가 검을 든다.\n종이 울리기 직전에.'],
        ['narr', 'calm', '소리 대신 금이 간다.\n시원의 종이 깨진다.'],
        ['narr', 'calm', '새가 하늘에 박힌다.\n분수의 물이 선다.'],
        ['narr', 'calm', '조각 하나가 떨어진다.\n카이와 리나, 둘 사이로.'],
        { do: ['join:rina', 'fix:kai,rina'] },
        ['kai', 'shock', '리나? 어디 있어!'],
        ['rina', 'calm', '네 바로 뒤.\n근데 돌아보면 없어.'],
        ['kai', 'calm', '그럼 안 볼게.\n대신 계속 떠들어.'],
        ['rina', 'smile', '…그건 네가 더 잘하잖아.'],
        ['narr', 'calm', '잿빛 기사가 내려다본다.\n카이를, 오래.'],
        ['ashen', 'calm', '…왼발.'],
        ['kai', 'angry', '뭐? 너 누구야!'],
        ['narr', 'calm', '그는 대답 없이\n종탑 안으로 사라진다.'],
        ['rina', 'calm', '쫓자. 종탑 문이\n열려 있어.'],
        ['kai', 'calm', '넌 어떻게 따라와?'],
        ['rina', 'calm', '모르겠어. 네가 가면\n나도 가 있어.'],
      ],
    },
    tower_intro: {
      skip: '같은 조각이 둘에게 박혀, 한 명이 서면 다른 한 명은 틈으로 빠진다. 둘은 자리를 바꾸는 법을 알아냈다.',
      steps: [
        ['kai', 'sad', '토벤 할아버지도 멈췄어.\n하품하다가.'],
        ['rina', 'calm', '할아버지는 하품이 길어.\n원래도.'],
        ['kai', 'angry', '웃을 때야?'],
        ['rina', 'calm', '웃을 때야. 안 웃으면\n무서워지니까.'],
        ['narr', 'calm', '카이의 손등에서\n종 조각이 빛난다.'],
        ['rina', 'calm', '그 조각, 나한테도 있어.\n같은 조각이 둘로.'],
        ['rina', 'calm', '자리는 하나인가 봐.\n한 명이 서면 한 명은 빠져.'],
        ['kai', 'calm', '그럼 바꿀 수도 있어?'],
        ['rina', 'calm', '해 봐. 내 이름 부르듯이.'],
        ['kai', 'shock', '…됐다! 어, 이번엔\n내가 없네.'],
        ['rina', 'calm', '응. 거기 좁고 조용하지.\n네가 가니까 좀 시끄럽겠다.'],
        ['kai', 'calm', '칭찬이야?'],
        ['rina', 'calm', '가자. 갑옷들이 깼어.\n종을 지키던 것들이야.'],
      ],
    },
    stairs_intro: {
      skip: '종탑 계단은 삼백예순다섯 개다. 리나는 아침에 그 수를 물어봤었다.',
      steps: [
        ['kai', 'calm', '계단이 삼백예순다섯 개래.'],
        ['rina', 'calm', '누가 그래?'],
        ['kai', 'calm', '토벤 할아버지. 네가\n물어봤다며.'],
        ['rina', 'calm', '…별걸 다 전하시네.'],
        ['kai', 'calm', '왜 물어봤어?'],
        ['rina', 'calm', '올라가다 쉬려고.\n몇 번 쉴지 정해 두게.'],
        ['kai', 'smile', '너답다. 난 그냥 뛰어.'],
        ['rina', 'smile', '알아. 그래서 내가 세는 거야.'],
      ],
    },
    golem_intro: {
      skip: '종탑 꼭대기에 잿빛 기사는 없고, 종을 지키던 골렘이 깨어났다.',
      steps: [
        ['narr', 'calm', '종탑 꼭대기. 깨진 종 아래\n돌 거인이 서 있다.'],
        ['kai', 'angry', '그 녀석은 어디 갔어.\n검은 갑옷.'],
        ['rina', 'calm', '없어. 창문도 닫혀 있고.'],
        ['kai', 'calm', '사람이 그냥 없어져?'],
        ['rina', 'calm', '지금 그 말을 나한테 해?'],
        ['kai', 'sad', '…미안.'],
        ['narr', 'calm', '종지기 골렘이 눈을 뜬다.\n방패를 앞으로 세운다.'],
        ['rina', 'calm', '종을 지키는 골렘이야.\n종이 깨졌으니 화났겠지.'],
        ['kai', 'shock', '우리가 깬 게 아닌데!'],
        ['rina', 'calm', '쟤한테 설명할래?\n나는 방패부터 볼게.'],
        ['rina', 'calm', '앞은 안 뚫려. 뛰어서\n방패 위를 찍어.'],
        ['kai', 'calm', '깨지면 그다음은?'],
        ['rina', 'smile', '그다음은 네가 잘하는 거.\n마구 치기.'],
      ],
    },
    golem_outro: {
      skip: '골렘을 쓰러뜨렸다. 종에서 큰 조각 넷이 사라졌고, 하나는 수로 쪽에서 빛난다. 바닥에는 카이의 검과 같은 무늬의 검은 쇳조각이 남아 있었다.',
      steps: [
        ['narr', 'calm', '골렘이 무릎을 꿇는다.\n돌 틈의 빛이 꺼진다.'],
        ['kai', 'sad', '미안. 종은 우리가\n고쳐 놓을게.'],
        ['rina', 'calm', '…카이, 이리 와 봐.\n종 안쪽.'],
        ['narr', 'calm', '종에서 큰 조각 넷이\n사라지고 없다.'],
        ['kai', 'calm', '조각을 다 찾아 붙이면\n다 돌아오는 거지?'],
        ['rina', 'calm', '…종이 울리면, 하루는\n다시 넘어가.'],
        ['kai', 'smile', '그럼 됐네. 찾자.'],
        ['narr', 'calm', '창밖의 루멘은 그림 같다.\n분수도, 깃발도, 사람도.'],
        ['rina', 'calm', '저기. 수로 쪽에\n파란 빛이 있어.'],
        ['kai', 'smile', '조각이다! 하나는 가깝네.'],
        ['rina', 'calm', '카이. 그 기사, 종을 깨고\n우리를 봤어.'],
        ['rina', 'calm', '도망친 게 아니라\n기다린 것 같았어.'],
        ['kai', 'calm', '뭘 기다려.'],
        ['rina', 'calm', '모르지. 넌 왼발이\n왜 늦는지 알아?'],
        ['kai', 'angry', '안 늦는다니까!'],
        ['narr', 'calm', '바닥에 검은 쇳조각 하나.\n카이의 검과 같은 무늬다.'],
        { do: ['note:n1_mark'] },
        ['kai', 'shock', '…이거 내 검이랑\n똑같이 생겼네.'],
        ['rina', 'calm', '같은 대장간 건가 봐.\n내려가자. 계단 세면서.'],
      ],
    },
  },
  notes: [
    {
      id: 'n1_festival', name: '백 년 축제 안내문',
      text: '루멘 백 년 축제 순서.\n열 시 꽃 행진 · 열한 시 기사단 대련 · 정오 종 치기.\n올해 종 치는 기사: 물의 기사 리나.\n\n종 치는 기사에게는 꽃을 건네지 않습니다. 인사만 해 주세요.',
    },
    {
      id: 'n1_wall', name: '종탑 벽의 글귀',
      text: '종이 울려야 하루가 넘어간다.\n종 아래 잠든 것을 깨우지 말라.\n골렘은 종을 지키고, 종은 우리를 지킨다.\n\n(마지막 줄 아래에 누가 손톱으로 긁어 놓았다: 그럼 종은 누가 지키나)',
    },
    {
      id: 'n1_stairs', name: '종지기의 근무 일지',
      text: '계단은 365개.\n종 치는 기사는 혼자 올라간다. 종지기는 문을 잠그고 아래에서 기다린다.\n내려오는 발소리는 기다리지 말 것.\n\n(앞 종지기가 적어 둔 말이다. 이유는 듣지 못했다. — 토벤)',
    },
    {
      id: 'n1_mark', name: '검은 쇳조각',
      text: '잿빛 기사의 갑옷에서 떨어진 조각.\n안쪽에 하몬의 망치 표시가 찍혀 있다. 하지만 하몬은 검은 갑옷을 만든 적이 없다.\n표시는 백 년쯤 쓴 것처럼 닳아 있다.',
    },
  ],
};
