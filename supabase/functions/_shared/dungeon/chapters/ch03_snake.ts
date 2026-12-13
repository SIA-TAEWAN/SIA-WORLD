/**
 * 3장 동굴 (뱀) — 3장의 다른 길. 들어올 때 레벨 5, 나갈 때 7 정도.
 * 구간 1 = **승강 구간 (아래로)**: 승강대를 타고 내려가며 무리 셋. 두 번째 무리를 물리친 직후 오른쪽 벽에 **절벽 턱**이 240틱 지나가고,
 *   그때 오른쪽 끝에서 오른쪽으로 점프하면 **저주받은 검의 숨은 방** (힌트: 보랏빛 굴 · 도적에게 반짝임 · 들어가기 대사의 소문. 조작 팁은 없음).
 * 구간 2 = 덫 구간: **불 뿜는 석상** — 석상을 밀어 불 앞에 세우면 막힌다 (발판 퍼즐 없음). 불길 속 보물 상자 · 덫 상자.
 * 구간 3 = 뱀굴 깊은 곳 (좁고 어두움). 처음 나오는 요괴: 날개 요괴 · 망령. 보스 불뱀.
 */
import type { ChapterDef } from './types.ts';

export const CH03_SNAKE: ChapterDef = {
  id: 'snake',
  no: 3,
  name: '불뱀 수정굴',
  bg: 'r06',
  bossBg: 'b06',
  targetSec: 420,
  clearXp: 30,
  foeHpPct: 105,
  foeDmgPct: 85,
  intro: ['뱀 마을 광부: 동굴 깊은 곳에 불뱀이 똬리를 틀었어요…', '그리고 소문인데… 내려가는 길에 벽 쪽을 잘 보라더군요.'],
  sections: [
    {
      id: 'shaft',
      name: '내려가는 승강대',
      length: 960,
      kind: 'lift',
      dir: 'down',
      dark: 35,
      props: [],
      waves: [
        { at: 200, tip: 'lift', spawn: [{ e: 'goblin', n: 3, from: 'top' }] },
        { at: 0, delay: 60, spawn: [{ e: 'winged', n: 2, from: 'right', lanes: [1, 3] }, { e: 'goblin', n: 2, from: 'sides' }] },
        { at: 0, delay: 90, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'thrower', n: 1, from: 'top' }] },
      ],
      ledge: { afterWave: 1, room: ['cursed', 'gold'] },
    },
    {
      id: 'traps',
      name: '용암 수정굴',
      length: 2600,
      dark: 50,
      props: [
        { t: 'jar', x: 300, y: 4, items: ['gold', 'food'] },
        { t: 'fireStatue', x: 820, y: 2, dir: 1, every: 150, range: 360 },
        { t: 'chest', x: 1120, y: 2, items: ['weapon1', 'gem', 'potion'] },
        { t: 'bell', x: 700, y: 0 },
        { t: 'chest', x: 1500, y: 4, items: ['rBolt', 'gold'], trap: 'boom' },
        { t: 'fireStatue', x: 2350, y: 3, dir: -1, every: 180, range: 320 },
        { t: 'jar', x: 2250, y: 0, items: ['bigFood'] },
      ],
      puzzle: { x: 880, cols: 5, statues: [[1, 1]], plates: [], unlock: [] },
      waves: [
        { at: 560, tip: 'foe:undead', spawn: [{ e: 'undead', n: 3, from: 'right' }] },
        { at: 1300, spawn: [{ e: 'rusher', n: 2, from: 'sides', lanes: [1, 3] }, { e: 'goblin', n: 1, from: 'right' }, { e: 'bomber', n: 2, from: 'back' }] },
        { at: 1950, spawn: [{ e: 'club', n: 1, from: 'right', lanes: [1] }, { e: 'undead', n: 2, from: 'left' }] },
      ],
    },
    {
      id: 'nest',
      name: '불뱀 굴 깊은 곳',
      length: 2200,
      depth: 120,
      dark: 60,
      props: [
        { t: 'barrel', x: 450, y: 2, items: ['gold'] },
        { t: 'barrel', x: 1250, y: 4, items: ['pouch'], hidden: true },
        { t: 'chest', x: 1800, y: 3, items: ['potion', 'potion', 'oil2'] },
      ],
      waves: [
        { at: 400, alert: true, spawn: [{ e: 'undead', n: 4, from: 'top' }] },
        { at: 1050, spawn: [{ e: 'shield', n: 2, from: 'sides' }, { e: 'winged', n: 2, from: 'right' }] },
        { at: 1650, spawn: [{ e: 'captain', n: 1, from: 'right', lanes: [2] }, { e: 'undead', n: 3, from: 'sides' }] },
      ],
      exitTip: 'exit',
    },
  ],
  // 변종 섞기 (규칙 19): 판마다 무리가 조금씩 다르게
  mix: [{ from: 'goblin', to: 'rusher', pct: 25 }, { from: 'undead', to: 'wraith', pct: 30 }, { from: 'thrower', to: 'bomber', pct: 30 }],
  boss: { e: 'fireSnake' },
  tips: {
    'foe:bomber': '불씨 도깨비 — 불씨 세 개를 부채꼴로 던져요. 점프로 넘거나 가까이 붙어요',
    'foe:rusher': '돌진 도깨비 — 몸을 낮추면 들이받아요! 줄을 바꾸거나 점프로 피하고, 들이받은 뒤를 노려요',
    'foe:wraith': '푸른 망령 — 사라지면 등 뒤에 나타나요! 뒤를 조심 · 성직자의 ☀️ 에 약해요',
    lift: '승강대가 내려가요! 요괴가 위에서 떨어지니 그림자를 피해요',
    statue: '불 뿜는 석상 — 석상을 ⚔️로 밀어 불 앞에 세우면 막혀요 (↑↓ 누르고 치면 앞뒤로)',
    'foe:winged': '날개 요괴 — 하늘에 떠 있다가 내려와 할퀴어요. 점프 공격으로 잡아요',
    'foe:undead': '망령 — 쓰러져도 한 번 일어나요. 성직자의 ☀️ 에 약해요',
    'foe:thrower': '돌던지기 도깨비 — 멀리서 던져요. 가까이 붙으면 약해요',
    'foe:shield': '방패 도깨비 — 방패는 점프 공격이나 뒤에서!',
    'foe:club': '방망이 도깨비 — 붙잡히면 버튼을 마구 눌러 빠져나와요',
    'foe:captain': '방패 도깨비 대장 — 쓰러뜨리면 남은 졸개는 도망가요',
    trap: '붉은 자물쇠는 덫 상자 — 부수면 펑! (도적은 따서 열면 안전)',
    boss: '불뱀 — 불길이 오는 줄에서 비켜서고, 꼬리를 휘두를 때는 점프!',
    exit: '동굴 끝이 붉게 달아오른다…',
  },
};
