/**
 * 2장 대나무숲 (호랑이) — 2장의 다른 길 (외양간과 난이도 · 길이를 맞춤). 들어올 때 레벨 3, 나갈 때 5 정도.
 * 이 지역의 장치는 **숲 속 매복**: 무리가 대나무 위에서 떨어지고(top) 지나온 뒤쪽(left)에서도 덮친다.
 * 나오는 요괴는 외양간과 같은 무리 (졸개 · 돌던지기 · 방패 · 방망이 · 대장). 보스 구미호.
 * 데이터 모양은 types.ts 맨 위 설명.
 */
import type { ChapterDef } from './types.ts';

export const CH02_TIGER: ChapterDef = {
  id: 'tiger',
  no: 2,
  name: '도깨비불 대숲',
  bg: 'r03',
  bossBg: 'r03',
  targetSec: 420,
  clearXp: 60,
  foeDmgPct: 65,
  intro: ['호랑이 마을 나무꾼: 대나무숲에 들어간 사람들이 돌아오질 않아요!', '숲 깊은 곳 여우 굴에 꼬리가 아홉인 여우가 산대요… 위를 잘 보세요!'],
  sections: [
    {
      id: 'grove',
      name: '햇살 대숲 입구',
      length: 2400,
      props: [
        { t: 'barrel', x: 360, y: 1, items: ['food', 'gold'] },
        { t: 'jar', x: 980, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1450, y: 2, items: ['potion', 'potion', 'dagger5'] },
        { t: 'barrel', x: 2050, y: 0, items: ['food'] },
      ],
      waves: [
        { at: 420, tip: 'ambush', spawn: [{ e: 'goblin', n: 2, from: 'right' }, { e: 'goblin', n: 2, from: 'left' }] },
        { at: 1000, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'top' }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 2, from: 'left', lanes: [2, 4] }] },
      ],
    },
    {
      id: 'deep',
      name: '도깨비불 숲',
      length: 2400,
      depth: 120,
      dark: 25,
      props: [
        { t: 'jar', x: 500, y: 3, items: ['gold'] },
        { t: 'barrel', x: 1180, y: 1, items: ['pouch'], hidden: true },
        { t: 'barrel', x: 1240, y: 3, items: ['food'] },
        { t: 'chest', x: 1900, y: 2, items: ['weapon1', 'potion'], trap: 'boom' },
      ],
      waves: [
        { at: 400, alert: true, spawn: [{ e: 'goblin', n: 2, from: 'top' }, { e: 'rusher', n: 2, from: 'left', lanes: [1, 3] }] },
        { at: 1050, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'thrower', n: 2, from: 'left' }] },
        { at: 1700, alert: true, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'goblin', n: 3, from: 'top' }] },
      ],
    },
    {
      id: 'den',
      name: '여우 굴 어귀',
      length: 2200,
      props: [
        { t: 'jar', x: 420, y: 0, items: ['gold', 'gold'] },
        { t: 'cart', x: 1200, y: 4, items: ['oil2'] },
        { t: 'chest', x: 1900, y: 2, items: ['potion', 'rHeal'] },
      ],
      waves: [
        { at: 380, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'left' }, { e: 'goblin', n: 2, from: 'right' }] },
        { at: 1000, spawn: [{ e: 'club', n: 2, from: 'sides', lanes: [1, 3] }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 4, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 20 }, { from: 'thrower', to: 'bomber', pct: 25 }],
  boss: { e: 'gumiho' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    ambush: '대숲은 매복! 위에서 떨어지고, 지나온 뒤에서도 덮쳐요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서! 공격하는 틈도 노려요',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 펑! (도적은 따서 열면 안전)',
    boss: '구미호 — 사라지면 등 뒤를 조심! 여우불은 점프로 넘어요',
    exit: '굴 안에서 여우 울음소리가…',
  },
};
