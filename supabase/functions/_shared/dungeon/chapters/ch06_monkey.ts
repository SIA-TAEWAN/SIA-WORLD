/**
 * 6장 산속 사원 (원숭이) — 6장의 한 길 (장터 지붕과 난이도를 맞춤). 들어올 때 레벨 12, 나갈 때 15 정도.
 * **층 넘어가기 (위로)**: 탑을 한 층씩 — 구간 1 → 2 → 3 사이 계단 두 번, 꼭대기가 보스방.
 * 2층 **석상 기믹**: 석상 둘을 발판 둘에 밀면 봉인된 숨은 방 보물 = 부활 깃털 · 큰 보석 · 큰 포션 (규칙 19 — 예전 성검은 없앰:
 *   성검은 저주받은 무기를 풀어야만 나온다, 사용자 2026-12-13). 둘이 하기는 석상 · 발판이 하나씩 더.
 * 처음 나오는 요괴: 그림자 무사. 보스 손오공 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH06_MONKEY: ChapterDef = {
  id: 'monkey',
  no: 6,
  name: '산사 높은 탑',
  bg: 'r09',
  bossBg: 'r09',
  targetSec: 480,
  clearXp: 1150,
  foeHpPct: 115,
  foeDmgPct: 90,
  intro: ['원숭이 스님: 손오공 요괴가 탑 꼭대기에서 사원을 어지럽히고 있어요.', '탑 속 석상 방에는 오래된 보물이 잠들어 있다지요. 석상을 발판에 올려 보세요.'],
  sections: [
    {
      id: 'floor1',
      name: '산사 앞마당',
      length: 2400,
      exit: 'stairsUp',
      props: [
        { t: 'jar', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'jar', x: 1000, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1500, y: 2, items: ['potion', 'potion', 'dart3'] },
        { t: 'barrel', x: 2000, y: 0, items: ['bigGold'], hidden: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 4, from: 'sides' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1050, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1750, tip: 'foe:shadow', spawn: [{ e: 'shadow', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      exitTip: 'stairs',
    },
    {
      id: 'floor2',
      name: '탑 속 석상 방',
      length: 2600,
      exit: 'stairsUp',
      dark: 15,
      props: [
        { t: 'jar', x: 380, y: 3, items: ['gold'] },
        { t: 'bell', x: 1000, y: 0 },
        { t: 'chest', x: 1560, y: 0, items: ['feather', 'bigGem', 'bigPotion'], sealed: true },
        { t: 'jar', x: 2200, y: 4, items: ['food', 'gold'] },
      ],
      puzzle: {
        x: 1080, cols: 7,
        statues: [[1, 1], [4, 3]],
        plates: [[3, 1], [6, 3]],
        duo: { statues: [[1, 1], [4, 3], [2, 4]], plates: [[3, 1], [6, 3], [5, 4]] },
        unlock: [2],
      },
      waves: [
        { at: 420, spawn: [{ e: 'wraith', n: 2, from: 'right', lanes: [1, 3] }, { e: 'undead', n: 1, from: 'right' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'club', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 2150, spawn: [{ e: 'shadow', n: 1, from: 'right', lanes: [2] }, { e: 'slime', n: 2, from: 'sides' }] },
      ],
      exitTip: 'stairs',
    },
    {
      id: 'floor3',
      name: '탑 꼭대기 법당',
      length: 2200,
      dark: 30,
      props: [
        { t: 'jar', x: 420, y: 1, items: ['gold', 'gold'] },
        { t: 'chest', x: 1150, y: 3, items: ['potion', 'rBolt', 'bigPotion'], trap: 'gas' },
        { t: 'jar', x: 1850, y: 0, items: ['bigFood'] },
      ],
      waves: [
        { at: 380, alert: true, spawn: [{ e: 'winged', n: 3, from: 'top', lanes: [0, 2, 4] }, { e: 'goblin', n: 3, from: 'sides' }] },
        { at: 1000, spawn: [{ e: 'shadow', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'club', n: 1, from: 'left', lanes: [3] }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 30 }, { from: 'undead', to: 'wraith', pct: 40 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 40 }],
  boss: { e: 'monkeyKing' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    stairs: '계단으로 올라가요 — 다음 층으로!',
    statue: '석상을 ⚔️로 밀어 둥근 발판에 올려요 (↑↓ 누르고 치면 앞뒤로) · 막히면 🔔 종을 쳐요',
    'foe:shadow': '그림자 무사 — 앞에서 치면 막고 반격해요! 등 뒤나 점프 공격, 주문으로',
    'foe:slime': '늪 요괴 — 때리면 갈라져요. 조각까지 다 치워요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    boss: '손오공 요괴 — 사라지면 등 뒤를 조심! 여의봉 그림자는 피해요',
    exit: '꼭대기에서 원숭이 웃음소리가 들린다…',
  },
};
