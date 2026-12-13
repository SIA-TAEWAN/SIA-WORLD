/**
 * 2장 외양간 (소) — PRD 「장 상세 — 2장 외양간」. 들어올 때 레벨 3~5, 나갈 때 5 정도.
 * 처음 나오는 것: 방패 도깨비 · 방망이 도깨비 · 성난 황소 돌진 (외양간만의 장치) · 숨은 보물 · 덫 상자 · 다락 상자 · 불붙는 건초.
 * 보스 바위 거인 (기사 콤보 약 28번, 등 뒤 약점). 데이터 모양은 types.ts 맨 위 설명.
 */
import type { ChapterDef } from './types.ts';

export const CH02_OX: ChapterDef = {
  id: 'ox',
  no: 2,
  name: '노을 논두렁',
  bg: 'r02',
  bossBg: 'b02',
  targetSec: 420,
  clearXp: 40,
  foeDmgPct: 65,
  intro: ['소 마을 사람: 요괴들이 외양간을 차지해 버렸어요!', '뒤 언덕에는 바위 거인이 산다는데… 조심하세요!'],
  sections: [
    {
      id: 'field',
      name: '노을 논두렁 길',
      length: 2400,
      props: [
        { t: 'hay', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'hay', x: 1100, y: 4, items: ['gold'] },
        { t: 'chest', x: 1500, y: 2, items: ['potion', 'potion', 'dagger5'] },
        { t: 'hay', x: 2050, y: 0, items: ['food', 'gold'] },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 2, from: 'right' }, { e: 'rusher', n: 1, from: 'back' }, { e: 'goblin', n: 1, from: 'left' }] },
        { at: 1000, spawn: [{ e: 'goblin', n: 3, from: 'sides' }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 2, from: 'right', lanes: [2, 4] }] },
      ],
    },
    {
      id: 'yard',
      name: '개울 둑길',
      length: 2400,
      props: [
        { t: 'fence', x: 760, y: 0 },
        { t: 'cart', x: 600, y: 3, items: ['oil2'] },
        { t: 'well', x: 1280, y: 0 },
        { t: 'barrel', x: 1380, y: 0, items: ['gold'] },
        { t: 'barrel', x: 1440, y: 1, items: ['bigGold'], hidden: true },
        { t: 'barrel', x: 1500, y: 0, items: ['gold'] },
        { t: 'chest', x: 2050, y: 3, items: ['armor1', 'potion'], trap: 'gas' },
      ],
      waves: [
        { at: 400, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'door' }, { e: 'bomber', n: 1, from: 'back' }] },
        { at: 1000, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1700, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      bulls: [
        { wave: 0, when: 'clear', delay: 30, lane: 2, from: 'right' },
        { wave: 2, when: 'start', delay: 360, lane: 1, from: 'left' },
        { wave: 2, when: 'start', delay: 900, lane: 3, from: 'right' },
      ],
    },
    {
      id: 'barn',
      name: '무너진 성터 외양간',
      length: 2200,
      depth: 104,
      dark: 45,
      props: [
        { t: 'hay', x: 380, y: 1, fuel: true },
        { t: 'cart', x: 820, y: 2, items: [] },
        { t: 'chest', x: 870, y: 2, alt: 104, items: ['rFireball'] },
        { t: 'hay', x: 1300, y: 3, fuel: true },
        { t: 'hay', x: 1720, y: 1, fuel: true },
      ],
      waves: [
        { at: 360, alert: true, spawn: [{ e: 'goblin', n: 4, from: 'top' }] },
        { at: 1050, spawn: [{ e: 'club', n: 2, from: 'sides', lanes: [1, 3] }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 12 }, { from: 'thrower', to: 'bomber', pct: 15 }],
  boss: { e: 'rockGiant' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서! 공격하는 틈도 노려요',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    bull: '빨간 화살표 줄 — 황소가 달려와요! 요괴를 그 줄로 몰면 이득',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    fuel: '건초에 기름병 · 화염구를 던지면 불이 붙어요 (사람은 안 데어요)',
    loft: '다락 위 상자 — 수레 옆에서 점프하면 높이 뛰어요',
    exit: '언덕에서 땅이 울린다…',
  },
};
