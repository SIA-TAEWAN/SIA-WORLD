/**
 * 6장 장터 지붕 (닭) — 6장의 다른 길. 들어올 때 레벨 12, 나갈 때 15 정도.
 * 이 지역의 장치는 **지붕 위 추격**: 구간 1 · 2 는 무리와 싸우지 않는 동안 화면이 저절로 오른쪽으로 간다 (scroll).
 *   뒤처지면 화면 왼쪽 끝에 밀려 따라온다 — 지붕 위 요괴는 위(top)에서 뛰어내리고 뒤(left)에서도 쫓아온다.
 * 처음 나오는 요괴: 그림자 무사. 보스 번개 닭 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH06_ROOSTER: ChapterDef = {
  id: 'rooster',
  no: 6,
  name: '노을 장터 지붕',
  bg: 'r10',
  bossBg: 'r10',
  targetSec: 480,
  clearXp: 1150,
  foeHpPct: 115,
  foeDmgPct: 90,
  intro: ['닭 마을 장사꾼: 번개 닭 요괴가 장터 지붕 위로 달아났어요!', '지붕 위로 쫓아가요! 멈추지 말고 달려요!'],
  sections: [
    {
      id: 'roof1',
      name: '장터 기와지붕',
      length: 2600,
      scroll: 14,
      props: [
        { t: 'jar', x: 420, y: 1, items: ['food', 'gold'] },
        { t: 'barrel', x: 1100, y: 4, items: ['gold', 'gem'] },
        { t: 'chest', x: 1600, y: 2, items: ['potion', 'potion', 'hammer2'] },
        { t: 'jar', x: 2300, y: 0, items: ['bigGold'], hidden: true },
      ],
      waves: [
        { at: 460, tip: 'chase', alert: true, spawn: [{ e: 'goblin', n: 3, from: 'top' }, { e: 'goblin', n: 2, from: 'left' }] },
        { at: 1150, spawn: [{ e: 'winged', n: 2, from: 'right' }, { e: 'caster', n: 1, from: 'back' }, { e: 'shield', n: 2, from: 'right', lanes: [1, 3] }] },
        { at: 1900, tip: 'foe:shadow', spawn: [{ e: 'shadow', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'left' }] },
      ],
    },
    {
      id: 'roof2',
      name: '노을 지붕길',
      length: 2600,
      scroll: 16,
      props: [
        { t: 'jar', x: 500, y: 3, items: ['gold'] },
        { t: 'cart', x: 1200, y: 0, items: ['oil2'] },
        { t: 'chest', x: 1850, y: 4, items: ['rBless', 'bigPotion'], trap: 'boom' },
      ],
      waves: [
        { at: 460, alert: true, spawn: [{ e: 'undead', n: 2, from: 'top' }, { e: 'wraith', n: 1, from: 'right', lanes: [2] }, { e: 'bomber', n: 2, from: 'back' }] },
        { at: 1150, spawn: [{ e: 'slime', n: 2, from: 'sides' }, { e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'winged', n: 1, from: 'right' }] },
        { at: 1900, alert: true, spawn: [{ e: 'shadow', n: 1, from: 'left', lanes: [2] }, { e: 'goblin', n: 4, from: 'top' }] },
      ],
    },
    {
      id: 'tower',
      name: '닭 우는 망루 성벽',
      length: 2200,
      props: [
        { t: 'jar', x: 420, y: 1, items: ['gold', 'gold'] },
        { t: 'barrel', x: 1050, y: 3, items: ['feather'], hidden: true },
        { t: 'chest', x: 1500, y: 2, items: ['potion', 'rFireball', 'dart3'] },
      ],
      waves: [
        { at: 380, spawn: [{ e: 'caster', n: 2, from: 'back' }, { e: 'winged', n: 3, from: 'right' }] },
        { at: 1000, spawn: [{ e: 'shadow', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'thrower', n: 1, from: 'back' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }, { e: 'slime', n: 1, from: 'right' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 30 }, { from: 'undead', to: 'wraith', pct: 40 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 40 }],
  boss: { e: 'thunderRooster' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    chase: '지붕 위 추격! 화면이 저절로 가요 — 뒤처지지 말고 달려요',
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
    boss: '번개 닭 요괴 — 번개 그림자가 보이면 그 자리를 벗어나요! 날개를 펼치면 점프',
    exit: '망루 꼭대기에서 꼬끼오— 번개가 친다!',
  },
};
