/**
 * 6장 산속 사원 (원숭이) — 6장의 한 길 (장터 지붕과 난이도를 맞춤). 들어올 때 레벨 12, 나갈 때 15 정도.
 * **층 넘어가기 (위로)**: 탑을 한 층씩 — 구간 1 → 2 → 3 사이 계단 두 번, 꼭대기가 보스방.
 * 2층 **석상 기믹**: 석상 둘을 발판 둘에 밀면 봉인된 숨은 방 보물 = **성검** (집는 직업의 성스러운 무기, 저주받았으면 그 자리에서 풀림,
 *   이미 성스러우면 큰 금화). 혼자 · 둘이 모두 하나뿐 (먼저 집는 사람 것). 둘이 하기는 석상 · 발판이 하나씩 더.
 * 처음 나오는 요괴: 그림자 무사. 보스 손오공 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH06_MONKEY: ChapterDef = {
  id: 'monkey',
  no: 6,
  name: '산속 사원',
  bg: 'r09',
  bossBg: 'r09',
  targetSec: 480,
  clearXp: 1150,
  foeHpPct: 150,
  foeDmgPct: 145,
  intro: ['원숭이 스님: 손오공 요괴가 탑 꼭대기에서 사원을 어지럽히고 있어요.', '2층에는 오래된 석상이 지키는 보물이 있다지요. 석상을 발판에 올려 보세요.'],
  sections: [
    {
      id: 'floor1',
      name: '탑 1층',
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
      name: '탑 2층 (석상 방)',
      length: 2600,
      exit: 'stairsUp',
      dark: 15,
      props: [
        { t: 'jar', x: 380, y: 3, items: ['gold'] },
        { t: 'bell', x: 1000, y: 0 },
        { t: 'chest', x: 1560, y: 0, items: ['holy'], sealed: true },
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
        { at: 420, spawn: [{ e: 'undead', n: 3, from: 'right' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'club', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 2150, spawn: [{ e: 'shadow', n: 1, from: 'right', lanes: [2] }, { e: 'slime', n: 2, from: 'sides' }] },
      ],
      exitTip: 'stairs',
    },
    {
      id: 'floor3',
      name: '탑 꼭대기 층',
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
  boss: { e: 'monkeyKing' },
  tips: {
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
