/**
 * 1장 곳간 (쥐) — PRD 「장 상세 — 1장 곳간」. 튜토리얼: 레벨 1로 들어와 3으로 나간다.
 * 나오는 요괴는 도깨비 졸개 · 돌던지기 도깨비뿐, 덫 · 숨은 방 · 석상 없음. 조작 팁을 필요한 자리에서 하나씩.
 * 데이터 모양은 types.ts 맨 위 설명.
 */
import type { ChapterDef } from './types.ts';

export const CH01_RAT: ChapterDef = {
  id: 'rat',
  no: 1,
  name: '곳간 땅굴',
  bg: 'r01',
  bossBg: 'b01',
  targetSec: 360,
  clearXp: 40,
  foeDmgPct: 55,
  intro: ['쥐 마을 촌장: 요괴들이 곳간의 쌀을 몽땅 가져갔다오!', '곳간 안에는 큰 도깨비불이 버티고 있다오… 부탁하오, 모험가님!'],
  sections: [
    {
      id: 'alley',
      name: '해 질 녘 쥐 마을',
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
      name: '곳간 밑 땅굴',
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
        { at: 1900, alert: true, tip: 'mega', spawn: [{ e: 'goblin', n: 3, from: 'sides' }, { e: 'rusher', n: 1, from: 'right', lanes: [2] }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 12 }],
  boss: { e: 'bigWisp' },
  tips: {
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    combo: '조이스틱으로 다가가 ⚔️를 누르고 있으면 3연타 콤보! 요괴는 가까이 가야 덤벼요',
    dash: '💨 대시로 파고들고, 대시 중 ⚔️ — 대시 공격!',
    jump: '⤴️ 점프로 날아오는 밤송이를 넘자',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    break: '부서지는 것은 쳐 보자 — 금화나 물건이 나와요',
    special: '',
    pick: '상자 앞에서 특수 버튼 — 따기 (덫도 풀고 안의 것을 모두)',
    ring: '💎로 쓰고, 링 칸을 눌러 바꾸기 (PC: C 쓰기 · A/S 바꾸기)',
    spell: '링에서 주문을 골라 💎 — 주문을 쓰면 화면이 잠깐 멈춰요',
    upper: '콤보 중 ⤴️ — 올려치고 내려찍기!',
    mega: '둘러싸이면 ⚔️ + ⤴️ 같이 — 메가크래시 (체력을 조금 써요)',
    exit: '곳간 안이 환하다… 도깨비불이다!',
  },
  specialTips: {
    knight: '🛡️ 특수 버튼 — 누르고 있으면 앞에서 오는 공격을 막아요',
    mage: '🔮 특수 버튼 — 마법 구슬! 멀리 날아가고 횟수가 없어요',
    elf: '🏹 특수 버튼 — 화살! 약하지만 횟수가 없어요',
    thief: '🗡️ 특수 버튼 — 단검 던지기! 상자 앞에서는 따기',
    cleric: '☀️ 특수 버튼 — 언데드 없애기! 다른 요괴는 밀려나 잠깐 굳어요',
  },
};
