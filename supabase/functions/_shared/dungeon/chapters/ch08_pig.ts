/**
 * 8장 요괴 궁궐 (돼지) — 최종 장. 들어올 때 레벨 17, 끝날 때 18~19.
 * 구간 3 = 보스 앞 복도: **깨어나는 석상** 넷 (기믹 풀이 없음, 전투만) → 끝의 **큰 계단 (위로)** 을 올라 보스방 (층 넘어가기).
 * **보스 연전** (중간 회복 없음): 요괴 왕 → 쓰러지면 쉬지 않고 그림자 용 (그림자 — 성스러운 무기 ×1.5).
 * 그림자 용을 쓰러뜨리면 엔딩 (chapters/endings.ts — 지나온 길로 그림이 바뀜).
 */
import type { ChapterDef } from './types.ts';

export const CH08_PIG: ChapterDef = {
  id: 'pig',
  no: 8,
  name: '요괴 궁궐',
  bg: 'r12',
  bossBg: 'b12',
  targetSec: 540,
  clearXp: 100,
  foeHpPct: 125,
  foeDmgPct: 110,
  intro: ['돼지 마을 촌장: 저기가 요괴 왕의 궁궐이오. 십이지 땅을 빼앗은 요괴들의 우두머리라오.', '왕 뒤에는 더 무서운 그림자가 있다는 소문이… 부디 무사히 돌아오시오!'],
  sections: [
    {
      id: 'court',
      name: '버려진 잔치 마당',
      length: 2400,
      props: [
        { t: 'jar', x: 400, y: 1, items: ['gold', 'gem'] },
        { t: 'chest', x: 1450, y: 2, items: ['potion', 'potion', 'dart3'] },
        { t: 'jar', x: 2050, y: 4, items: ['bigGold'], hidden: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 2, from: 'sides' }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1050, spawn: [{ e: 'shadow', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1750, spawn: [{ e: 'brute', n: 1, from: 'right', lanes: [1] }, { e: 'club', n: 1, from: 'left', lanes: [3] }, { e: 'bomber', n: 2, from: 'back' }] },
      ],
    },
    {
      id: 'hall',
      name: '어둠의 회랑',
      length: 2400,
      dark: 40,
      props: [
        { t: 'barrel', x: 500, y: 3, items: ['gold'] },
        { t: 'chest', x: 1250, y: 1, items: ['rBolt', 'bigPotion'], trap: 'boom' },
        { t: 'barrel', x: 2000, y: 0, items: ['rIce'], hidden: true },
      ],
      waves: [
        { at: 400, alert: true, spawn: [{ e: 'undead', n: 3, from: 'top' }, { e: 'caster', n: 2, from: 'back' }] },
        { at: 1050, spawn: [{ e: 'slime', n: 3, from: 'sides' }, { e: 'shadow', n: 1, from: 'right', lanes: [2] }] },
        { at: 1750, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'shield', n: 2, from: 'sides' }, { e: 'goblin', n: 2, from: 'left' }] },
      ],
    },
    {
      id: 'corridor',
      name: '붉은 성벽 복도',
      length: 2400,
      dark: 55,
      exit: 'stairsUp',
      props: [
        { t: 'jar', x: 360, y: 1, items: ['gold', 'gold'] },
        { t: 'chest', x: 2000, y: 2, items: ['potion', 'potion', 'rHeal'] },
      ],
      puzzle: { x: 760, cols: 9, statues: [], plates: [], wake: [[1, 1], [3, 3], [6, 0], [8, 4]], unlock: [] },
      waves: [
        { at: 400, spawn: [{ e: 'shadow', n: 2, from: 'right', lanes: [1, 3] }, { e: 'caster', n: 1, from: 'back' }] },
        { at: 1500, alert: true, spawn: [{ e: 'winged', n: 3, from: 'top', lanes: [0, 2, 4] }, { e: 'wraith', n: 2, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 40 }, { from: 'undead', to: 'wraith', pct: 40 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 40 }],
  boss: { e: 'yokaiKing' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    'foe:statueFoe': '석상 요괴 — 느리지만 단단해요. 등 뒤를 치면 큰 피해!',
    'foe:shadow': '그림자 무사 — 앞에서 치면 막고 반격해요! 등 뒤나 점프 공격, 주문으로',
    'foe:slime': '늪 요괴 — 때리면 갈라져요. 조각까지 다 치워요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 펑! (도적은 따서 열면 안전)',
    boss: '요괴 왕 — 마지막 싸움! 왕을 쓰러뜨려도 끝이 아닐지도…',
    bossNext: '그림자 용이 나타났다! 성스러운 빛이 잘 들어요',
    exit: '큰 계단 위에서 왕좌가 기다린다…',
  },
};
