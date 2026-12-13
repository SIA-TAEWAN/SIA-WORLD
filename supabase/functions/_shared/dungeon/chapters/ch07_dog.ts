/**
 * 7장 밤 골목 (개) — 두 길이 다시 만나는 장. 들어올 때 레벨 15, 나갈 때 17 정도.
 * 밤거리라 어둡고 좁은 골목이 많다. 망령 · 그림자 무사 · 요술 요괴가 많아 성직자의 ☀️ 와 성스러운 무기가 빛나는 장.
 * 보스 그림자 요괴(그림자 — 성스러운 무기 · 메이스 ×1.5).
 */
import type { ChapterDef } from './types.ts';

export const CH07_DOG: ChapterDef = {
  id: 'dog',
  no: 7,
  name: '등불 밤골목',
  bg: 'r11',
  bossBg: 'r11',
  targetSec: 480,
  clearXp: 400,
  foeHpPct: 120,
  foeDmgPct: 105,
  intro: ['개 마을 야경꾼: 밤마다 골목에서 그림자가 사람을 쫓아와요!', '등불을 꼭 쥐고 따라오세요. 그림자 요괴의 소굴은 골목 끝이에요.'],
  sections: [
    {
      id: 'street',
      name: '등불 골목',
      length: 2400,
      dark: 40,
      props: [
        { t: 'jar', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'barrel', x: 1000, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1500, y: 2, items: ['potion', 'potion', 'sarrow10'] },
        { t: 'jar', x: 2100, y: 0, items: ['bigFood'], glint: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'undead', n: 2, from: 'sides' }, { e: 'wraith', n: 2, from: 'right', lanes: [1, 3] }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1050, spawn: [{ e: 'shadow', n: 1, from: 'right', lanes: [2] }, { e: 'winged', n: 2, from: 'right' }, { e: 'goblin', n: 2, from: 'left' }] },
        { at: 1750, alert: true, spawn: [{ e: 'undead', n: 3, from: 'top' }, { e: 'thrower', n: 2, from: 'back' }] },
      ],
    },
    {
      id: 'alley',
      name: '돌담 샛길',
      length: 2400,
      depth: 110,
      dark: 55,
      props: [
        { t: 'barrel', x: 500, y: 3, items: ['gold'] },
        { t: 'barrel', x: 1150, y: 1, items: ['rIce'], hidden: true },
        { t: 'chest', x: 1650, y: 2, items: ['armor2', 'bigPotion'], trap: 'gas' },
        { t: 'jar', x: 2100, y: 4, items: ['food', 'gold'] },
      ],
      waves: [
        { at: 400, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'left' }, { e: 'shadow', n: 1, from: 'right', lanes: [2] }] },
        { at: 1050, spawn: [{ e: 'slime', n: 2, from: 'sides' }, { e: 'caster', n: 2, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'brute', n: 1, from: 'right', lanes: [1] }, { e: 'club', n: 1, from: 'left', lanes: [3] }, { e: 'undead', n: 2, from: 'right' }] },
      ],
    },
    {
      id: 'lair',
      name: '그림자 소굴 앞',
      length: 2200,
      dark: 65,
      props: [
        { t: 'jar', x: 420, y: 1, items: ['gold', 'gold'] },
        { t: 'cart', x: 1100, y: 4, items: ['oil2'] },
        { t: 'chest', x: 1500, y: 0, items: ['potion', 'rHeal', 'cloak'] },
      ],
      waves: [
        { at: 380, spawn: [{ e: 'shadow', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1000, alert: true, spawn: [{ e: 'winged', n: 3, from: 'top', lanes: [0, 2, 4] }, { e: 'undead', n: 3, from: 'sides' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'shadow', n: 1, from: 'left', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 35 }, { from: 'undead', to: 'wraith', pct: 40 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 40 }],
  boss: { e: 'shadowBoss' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    'foe:shadow': '그림자 무사 — 앞에서 치면 막고 반격해요! 등 뒤나 점프 공격, 주문으로',
    'foe:slime': '늪 요괴 — 때리면 갈라져요. 조각까지 다 치워요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    boss: '그림자 요괴 — 사라지면 등 뒤를 조심! 어둠 기둥 그림자는 벗어나요',
    exit: '골목 끝의 어둠이 꿈틀거린다…',
  },
};
