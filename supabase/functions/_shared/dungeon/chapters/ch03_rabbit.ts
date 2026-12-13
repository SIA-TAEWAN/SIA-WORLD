/**
 * 3장 달나라 (토끼) — 3장의 한 길 (동굴과 난이도를 맞춤). 들어올 때 레벨 5, 나갈 때 7 정도.
 * 이 지역의 장치는 **낮은 중력**: 구간 2와 보스방은 중력 55~60% — 점프가 높고 길어 날개 요괴를 잡기 쉽고, 띄운 요괴도 오래 뜬다.
 * 처음 나오는 요괴: 날개 요괴 · 망령. 보스 방아 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH03_RABBIT: ChapterDef = {
  id: 'rabbit',
  no: 3,
  name: '달빛 억새 언덕',
  bg: 'r04',
  bossBg: 'r04',
  targetSec: 420,
  clearXp: 40,
  foeHpPct: 105,
  foeDmgPct: 85,
  bossGravityPct: 60,
  intro: ['달토끼: 요괴들이 달나라 방앗간을 빼앗아 갔어요!', '여기는 몸이 가벼워요. 높이 뛰어서 하늘의 요괴를 잡아요!'],
  sections: [
    {
      id: 'field',
      name: '달빛 억새 들판',
      length: 2400,
      props: [
        { t: 'jar', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'sack', x: 1050, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1500, y: 2, items: ['potion', 'sarrow10', 'rHaste'] },
        { t: 'jar', x: 2100, y: 0, items: ['bigFood'], glint: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 3, from: 'right' }, { e: 'thrower', n: 1, from: 'back' }] },
        { at: 1000, spawn: [{ e: 'winged', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 2, from: 'sides' }] },
        { at: 1750, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'thrower', n: 2, from: 'back' }] },
      ],
    },
    {
      id: 'hill',
      name: '별가루 언덕',
      length: 2400,
      gravityPct: 55,
      props: [
        { t: 'sack', x: 520, y: 3, items: ['gold'] },
        { t: 'barrel', x: 1150, y: 0, items: ['rBless'], hidden: true },
        { t: 'chest', x: 1600, y: 2, alt: 150, items: ['armor1', 'potion'] },
        { t: 'jar', x: 2000, y: 4, items: ['gold', 'gold'] },
      ],
      waves: [
        { at: 400, tip: 'moon', spawn: [{ e: 'winged', n: 3, from: 'right', lanes: [0, 2, 4] }] },
        { at: 1050, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'winged', n: 2, from: 'left', lanes: [1, 3] }] },
        { at: 1750, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'top' }, { e: 'bomber', n: 2, from: 'back' }] },
      ],
    },
    {
      id: 'mill',
      name: '달토끼 사당',
      length: 2200,
      props: [
        { t: 'sack', x: 400, y: 1, items: ['food', 'gold'] },
        { t: 'cart', x: 1100, y: 3, items: ['hammer2'] },
        { t: 'chest', x: 1850, y: 1, items: ['potion', 'rFireball'], trap: 'gas' },
      ],
      waves: [
        { at: 380, tip: 'foe:undead', spawn: [{ e: 'undead', n: 3, from: 'right' }] },
        { at: 1000, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }, { e: 'thrower', n: 1, from: 'back' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 25 }, { from: 'undead', to: 'wraith', pct: 30 }, { from: 'thrower', to: 'bomber', pct: 30 }],
  boss: { e: 'mortar' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    moon: '여기는 몸이 가벼워요 — 점프가 높고 길어요! 하늘의 요괴는 점프 공격으로',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    loft: '높이 떠 있는 상자 — 여기서는 점프가 높아서 닿아요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    boss: '방아 요괴 — 그림자가 보이면 비켜서고, 쿵쿵 울릴 때는 점프!',
    exit: '쿵… 쿵… 방아 찧는 소리가 들린다',
  },
};
