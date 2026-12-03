/**
 * 1장 곳간 (쥐) — PRD 「장 상세 — 1장 곳간」. 튜토리얼: 레벨 1로 들어와 3으로 나간다.
 * 숫자는 혼자 기준 (둘이 하기는 무리 수 +30% 올림 · 체력 ×1.5 — 엔진이 맞춘다).
 *
 * x 는 구간 시작부터 px, y 는 줄 번호 0~4 (0 = 맨 뒤). 무리의 at = 앞사람이 이 x 에 오면 화면이 멈추고 나온다.
 * from: 'right' 오른쪽 화면 밖에서 걸어 들어옴 · 'back' 뒤 줄 · 'left' · 'sides' 양쪽 번갈아 · 'door' 곳간 문(화면 오른쪽 뒤)에서 차례로.
 */
import type { ChapterDef } from './types.ts';

export const CH01_RAT: ChapterDef = {
  id: 'rat',
  name: '곳간',
  bg: 'r01',
  bossBg: 'b01',
  targetSec: 360,
  intro: ['쥐 마을 촌장: 요괴들이 곳간의 쌀을 몽땅 가져갔다오!', '곳간 안에는 큰 도깨비불이 버티고 있다오… 부탁하오, 모험가님!'],
  sections: [
    {
      id: 'alley',
      name: '마을 골목',
      length: 2700,
      props: [
        { t: 'sack', x: 420, y: 3, items: ['food', 'gold'] },
        { t: 'sack', x: 1320, y: 0, items: ['gold'] },
        { t: 'sack', x: 2000, y: 4, items: ['food', 'gold'] },
        { t: 'chest', x: 2350, y: 2, items: ['potion', 'dagger5'] },
      ],
      waves: [
        { at: 560, tip: 'combo', spawn: [{ e: 'goblin', n: 2, from: 'right' }] },
        { at: 1180, tip: 'dash', spawn: [{ e: 'goblin', n: 2, from: 'right' }, { e: 'goblin', n: 1, from: 'back' }] },
        { at: 1800, tip: 'jump', after: 'special', spawn: [{ e: 'goblin', n: 3, from: 'right' }, { e: 'thrower', n: 1, from: 'back' }] },
      ],
    },
    {
      id: 'yard',
      name: '곳간 마당',
      length: 2700,
      props: [
        { t: 'jar', x: 300, y: 1, items: ['gold', 'gold'] },
        { t: 'jar', x: 900, y: 4, items: ['gem'] },
        { t: 'cart', x: 1350, y: 2, items: ['dagger5'] },
        { t: 'jar', x: 1650, y: 0, items: ['bigFood'], glint: true },
        { t: 'sack', x: 2150, y: 1, items: ['food'] },
        { t: 'jar', x: 2300, y: 3, items: ['gold', 'gem'] },
      ],
      waves: [
        { at: 480, alert: true, tip: 'spell', spawn: [{ e: 'goblin', n: 4, from: 'door' }] },
        { at: 1150, tip: 'upper', spawn: [{ e: 'goblin', n: 3, from: 'sides' }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1900, alert: true, tip: 'mega', spawn: [{ e: 'goblin', n: 6, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  boss: { e: 'bigWisp', summon: { e: 'wisp', n: 3, times: 2 } },
  tips: {
    combo: '조이스틱으로 다가가 ⚔️를 누르고 있으면 3연타 콤보! 요괴는 가까이 가야 덤벼요',
    dash: '💨 대시로 파고들고, 대시 중 ⚔️ — 대시 공격!',
    jump: '⤴️ 점프로 날아오는 밤송이를 넘자',
    thrower: '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    break: '부서지는 것은 쳐 보자 — 금화나 음식이 나와요',
    special: '',
    ring: '💎로 쓰고, 링 칸을 눌러 바꾸기 (PC: C 쓰기 · A/S 바꾸기)',
    spell: '링에서 주문을 골라 💎 — 주문을 쓰면 화면이 잠깐 멈춰요',
    upper: '콤보 중 ⤴️ — 올려치기!',
    mega: '둘러싸이면 ⚔️ + ⤴️ 같이 — 메가크래시 (체력을 조금 써요)',
    exit: '곳간 안이 환하다… 도깨비불이다!',
  },
  specialTips: {
    knight: '🛡️ 특수 버튼 — 누르고 있으면 앞에서 오는 공격을 막아요',
    mage: '🔮 특수 버튼 — 마법 구슬! 약하지만 횟수가 없어요',
  },
};
