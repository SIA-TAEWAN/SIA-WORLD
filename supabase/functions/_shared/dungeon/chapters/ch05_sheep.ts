/**
 * 5장 구름 목장 (양) — 5장의 다른 길. 들어올 때 레벨 10, 나갈 때 12 정도.
 * 구간 2 = **승강 구간 (위로)**: 구름 발판을 타고 올라가며 무리 넷 (이 지역의 장치 '구름 위 발판').
 *   사람은 발판에서 떨어지지 않고, 넘어뜨리는 타격으로 가장자리 밖에 민 작은 요괴는 떨어진다 (큰 요괴는 안 떨어짐).
 * 처음 나오는 요괴: 늪 요괴. 보스 구름 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH05_SHEEP: ChapterDef = {
  id: 'sheep',
  no: 5,
  name: '구름 위 목장',
  bg: 'r08',
  bossBg: 'r08',
  targetSec: 450,
  clearXp: 260,
  foeHpPct: 110,
  foeDmgPct: 95,
  intro: ['양 마을 목동: 구름 요괴가 양 떼를 구름 위로 데려가 버렸어요!', '구름 발판을 타고 올라가요. 발판 끝으로 요괴를 밀어 떨어뜨려요!'],
  sections: [
    {
      id: 'pasture',
      name: '무지개 구름 들판',
      length: 2400,
      props: [
        { t: 'hay', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'fence', x: 900, y: 0 },
        { t: 'chest', x: 1400, y: 2, items: ['potion', 'potion', 'dagger5'] },
        { t: 'hay', x: 2000, y: 4, items: ['gold', 'gem'] },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 3, from: 'sides' }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1050, tip: 'foe:slime', spawn: [{ e: 'slime', n: 2, from: 'right', lanes: [1, 3] }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1750, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'caster', n: 1, from: 'back' }, { e: 'goblin', n: 2, from: 'right' }] },
      ],
    },
    {
      id: 'cloudlift',
      name: '올라가는 구름 발판',
      length: 960,
      kind: 'lift',
      dir: 'up',
      props: [],
      waves: [
        { at: 200, tip: 'lift', spawn: [{ e: 'goblin', n: 2, from: 'sides' }, { e: 'rusher', n: 2, from: 'right', lanes: [1, 3] }] },
        { at: 0, delay: 60, spawn: [{ e: 'winged', n: 3, from: 'right', lanes: [0, 2, 4] }, { e: 'goblin', n: 2, from: 'top' }] },
        { at: 0, delay: 60, spawn: [{ e: 'slime', n: 2, from: 'sides' }, { e: 'thrower', n: 2, from: 'top' }] },
        { at: 0, delay: 90, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'top' }] },
      ],
    },
    {
      id: 'skyfarm',
      name: '노을 구름 목장',
      length: 2200,
      props: [
        { t: 'hay', x: 420, y: 3, items: ['gold'] },
        { t: 'barrel', x: 980, y: 0, items: ['rIce'], hidden: true },
        { t: 'chest', x: 1500, y: 2, items: ['armor2', 'potion'], trap: 'boom' },
        { t: 'hay', x: 1900, y: 1, items: ['bigFood'] },
      ],
      waves: [
        { at: 380, spawn: [{ e: 'caster', n: 2, from: 'back' }, { e: 'winged', n: 3, from: 'right' }] },
        { at: 1000, spawn: [{ e: 'slime', n: 3, from: 'sides' }, { e: 'undead', n: 2, from: 'right' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 3, from: 'sides' }, { e: 'caster', n: 1, from: 'back' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 30 }, { from: 'undead', to: 'wraith', pct: 40 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 40 }],
  boss: { e: 'cloudYokai' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    lift: '구름 발판이 올라가요! 넘어뜨리는 공격으로 요괴를 발판 밖으로 밀면 떨어져요',
    'foe:slime': '늪 요괴 — 때리면 갈라져요. 조각까지 다 치워요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 펑! (도적은 따서 열면 안전)',
    boss: '구름 요괴 — 번개 그림자가 보이면 그 자리를 벗어나요 (점프로는 못 피해요)',
    exit: '먹구름 속에서 우르릉 소리가 난다…',
  },
};
