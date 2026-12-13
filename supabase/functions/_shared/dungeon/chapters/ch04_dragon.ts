/**
 * 4장 용궁 (용) — 두 길이 만나는 중간 보스 장. 들어올 때 레벨 7, 나갈 때 10 정도.
 * 구간 2 = **석상 기믹**: 산호 회랑의 석상 넷 중 둘은 깨어나는 석상 요괴 (도적에게 반짝임), 나머지 둘을 발판에 밀면
 *   봉인된 **장비 상자**가 열린다 (풀지 않아도 길은 막히지 않음). 둘이 하기는 석상 · 발판이 하나씩 더.
 * 처음 나오는 요괴: 요술 요괴. 보스 이무기.
 */
import type { ChapterDef } from './types.ts';

export const CH04_DRAGON: ChapterDef = {
  id: 'dragon',
  no: 4,
  name: '연못 아래 용궁',
  bg: 'r05',
  bossBg: 'b05',
  targetSec: 450,
  clearXp: 450,
  foeHpPct: 110,
  foeDmgPct: 90,
  intro: ['용궁 거북 문지기: 이무기가 용궁을 차지하고 용왕님을 가둬 버렸어요!', '산호 회랑의 석상 가운데 몇은 살아 있는 요괴래요. 조심하세요!'],
  sections: [
    {
      id: 'reef',
      name: '연꽃 연못 정자',
      length: 2400,
      props: [
        { t: 'jar', x: 360, y: 1, items: ['gold', 'food'] },
        { t: 'barrel', x: 1000, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1450, y: 2, items: ['potion', 'potion', 'dart3'] },
        { t: 'jar', x: 2080, y: 0, items: ['bigGem'], hidden: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 3, from: 'right' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1050, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1750, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'caster', n: 1, from: 'back' }, { e: 'goblin', n: 2, from: 'left' }] },
      ],
    },
    {
      id: 'coral',
      name: '산호 동굴',
      length: 2600,
      props: [
        { t: 'jar', x: 420, y: 3, items: ['gold'] },
        { t: 'bell', x: 980, y: 0 },
        { t: 'chest', x: 1520, y: 0, items: ['weapon2', 'bigPotion', 'rIce'], sealed: true },
        { t: 'barrel', x: 2200, y: 4, items: ['food', 'gold'] },
      ],
      puzzle: {
        x: 1060, cols: 7,
        statues: [[1, 1], [3, 3]],
        plates: [[1, 3], [5, 1]],
        wake: [[2, 0], [5, 4]],
        duo: { statues: [[1, 1], [3, 3], [4, 2]], plates: [[1, 3], [5, 1], [6, 2]] },
        unlock: [2],
      },
      waves: [
        { at: 400, tip: 'foe:undead', spawn: [{ e: 'undead', n: 3, from: 'right' }] },
        { at: 1700, spawn: [{ e: 'caster', n: 2, from: 'back' }, { e: 'goblin', n: 3, from: 'sides' }] },
        { at: 2150, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'caster', n: 1, from: 'back' }, { e: 'winged', n: 1, from: 'right' }] },
      ],
    },
    {
      id: 'gate',
      name: '용궁 옛 대문',
      length: 2200,
      dark: 20,
      props: [
        { t: 'jar', x: 400, y: 1, items: ['gold', 'gold'] },
        { t: 'cart', x: 1100, y: 3, items: ['sarrow10'] },
        { t: 'chest', x: 1800, y: 2, items: ['potion', 'feather'], trap: 'gas' },
      ],
      waves: [
        { at: 380, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1000, spawn: [{ e: 'club', n: 1, from: 'left', lanes: [1] }, { e: 'brute', n: 1, from: 'right', lanes: [3] }] },
        { at: 1650, alert: true, spawn: [{ e: 'winged', n: 3, from: 'top', lanes: [0, 2, 4] }, { e: 'undead', n: 3, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 30 }, { from: 'undead', to: 'wraith', pct: 35 }, { from: 'club', to: 'brute', pct: 30 }],
  boss: { e: 'imugi' },
  tips: {
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    statue: '석상을 ⚔️로 밀어 둥근 발판에 올려요 (↑↓ 누르고 치면 앞뒤로) · 막히면 🔔 종을 쳐요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:statueFoe': '석상 요괴 — 느리지만 단단해요. 등 뒤를 치면 큰 피해!',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    boss: '이무기 — 꼬리를 휘두를 때는 점프, 물줄기는 다른 줄로!',
    exit: '대문 너머에서 커다란 비늘이 번뜩인다…',
  },
};
