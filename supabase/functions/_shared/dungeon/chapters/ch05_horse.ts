/**
 * 5장 초원 (말) — 5장의 한 길 (구름 목장과 난이도를 맞춤). 들어올 때 레벨 10, 나갈 때 12 정도.
 * 이 지역의 장치는 **말 탄 요괴 돌진**: 외양간 황소처럼 한 줄에 빨간 화살표 1초 → 말 탄 요괴가 가로질러 달린다.
 * 황소와 달리 요괴 편이라 **사람만** 맞는다. 정해진 때 · 줄 (시드 난수 없음).
 * 처음 나오는 요괴: 늪 요괴. 보스 바람 요괴.
 */
import type { ChapterDef } from './types.ts';

export const CH05_HORSE: ChapterDef = {
  id: 'horse',
  no: 5,
  name: '바람 들판',
  bg: 'r07',
  bossBg: 'r07',
  targetSec: 450,
  clearXp: 260,
  foeHpPct: 110,
  foeDmgPct: 95,
  intro: ['말 마을 목동: 바람 요괴가 초원의 말들을 다 흩어 놓았어요!', '요괴들이 말을 타고 달려와요. 빨간 화살표가 보이면 그 줄에서 비켜요!'],
  sections: [
    {
      id: 'meadow',
      name: '노을 들판',
      length: 2400,
      props: [
        { t: 'hay', x: 380, y: 1, items: ['food', 'gold'] },
        { t: 'hay', x: 1000, y: 4, items: ['gold'] },
        { t: 'chest', x: 1450, y: 2, items: ['potion', 'potion', 'sarrow10'] },
        { t: 'hay', x: 2050, y: 0, items: ['bigFood'], glint: true },
      ],
      waves: [
        { at: 420, spawn: [{ e: 'goblin', n: 4, from: 'sides' }, { e: 'thrower', n: 2, from: 'back' }] },
        { at: 1050, tip: 'foe:slime', spawn: [{ e: 'slime', n: 2, from: 'right', lanes: [1, 3] }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1750, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [2] }, { e: 'shield', n: 2, from: 'sides' }] },
      ],
      bulls: [
        { wave: 0, when: 'clear', delay: 30, lane: 3, from: 'left', rider: true },
        { wave: 2, when: 'start', delay: 420, lane: 1, from: 'right', rider: true },
      ],
    },
    {
      id: 'trail',
      name: '말 달리는 개울길',
      length: 2600,
      props: [
        { t: 'fence', x: 700, y: 0 },
        { t: 'barrel', x: 1000, y: 1, items: ['gold'] },
        { t: 'barrel', x: 1060, y: 3, items: ['rBless'], hidden: true },
        { t: 'cart', x: 1600, y: 4, items: ['hammer2'] },
        { t: 'chest', x: 2150, y: 2, items: ['armor2', 'potion'], trap: 'gas' },
      ],
      waves: [
        { at: 420, alert: true, spawn: [{ e: 'goblin', n: 3, from: 'door' }, { e: 'rusher', n: 2, from: 'right', lanes: [1, 3] }] },
        { at: 1150, spawn: [{ e: 'caster', n: 2, from: 'back' }, { e: 'slime', n: 2, from: 'sides' }] },
        { at: 1850, spawn: [{ e: 'shield', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 3, from: 'sides' }] },
      ],
      bulls: [
        { wave: 0, when: 'clear', delay: 40, lane: 2, from: 'right', rider: true },
        { wave: 1, when: 'start', delay: 360, lane: 0, from: 'left', rider: true },
        { wave: 2, when: 'start', delay: 300, lane: 3, from: 'right', rider: true },
        { wave: 2, when: 'start', delay: 840, lane: 1, from: 'left', rider: true },
      ],
    },
    {
      id: 'ridge',
      name: '바람 언덕 옛 성터',
      length: 2200,
      props: [
        { t: 'jar', x: 420, y: 3, items: ['gold', 'gem'] },
        { t: 'chest', x: 1100, y: 1, items: ['potion', 'rHaste', 'oil2'] },
        { t: 'jar', x: 1850, y: 4, items: ['food'] },
      ],
      waves: [
        { at: 380, spawn: [{ e: 'caster', n: 2, from: 'back' }, { e: 'undead', n: 3, from: 'right' }] },
        { at: 1000, spawn: [{ e: 'slime', n: 3, from: 'sides' }, { e: 'bomber', n: 2, from: 'back' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'goblin', n: 4, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 30 }, { from: 'undead', to: 'wraith', pct: 35 }, { from: 'club', to: 'brute', pct: 40 }, { from: 'thrower', to: 'bomber', pct: 30 }],
  boss: { e: 'windYokai' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:brute': '큰 방망이 도깨비 — 방망이를 높이 들면 땅을 내려쳐요. 점프로 피해요!',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    rider: '빨간 화살표 줄 — 말 탄 요괴가 달려와요! 다른 줄로 비켜요',
    'foe:slime': '늪 요괴 — 때리면 갈라져요. 조각까지 다 치워요',
    'foe:caster': '요술 요괴 — 순간 이동하며 불 · 얼음을 쏴요. 얼음에 맞으면 잠깐 굳어요',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 독 가스! (도적은 따서 열면 안전)',
    boss: '바람 요괴 — 바람에 밀려도 침착하게! 돌진은 옆 줄로 피해요',
    exit: '언덕 위로 회오리바람이 몰아친다…',
  },
};
