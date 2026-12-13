/**
 * 첫 판 측정: 서툰 사람 봇이 AI 대전(지금 AI, 내가 왼쪽 — aiSetup 과 같다)에서 얼마나 이기고 몇 점이나 내는가.
 *
 *   npm run novice -- 300      # 봇마다 300경기
 *   OLD=tools/_ai_old.ts npm run novice -- 300   # 예전 ai.ts 복사본과 (바꾸기 전 숫자)
 *
 * 사람 흉내 (화면·서버 규칙에는 쓰지 않는다. 결과는 씨앗 고정이라 같은 코드면 늘 같다):
 *  · novice (휴대폰 초보): 공 방향이 바뀐 걸 0.35~0.55초 뒤에 알아채고, 떨어질 곳을 ±70px 틀리게 보며(공이 내려올수록 ±35 까지 줄어든다),
 *    공 '바로 밑'이나 조금 앞뒤 아무 데나 선다(어디로 넘길지 계산 못 함). 점프는 네 번에 한 번, 때도 크게 흔들린다. 손가락이 굼떠 버튼을 0.1초씩 늦게 뗀다.
 *  · clumsy (더 서툰 사람): 0.5~0.7초, ±100px, 점프 거의 안 함.
 *  · decent (보통 사람): 0.25~0.35초, ±35px, 공 뒤 10~30px 에 서고 절반은 뛰어서 친다.
 */
import { NET_X, START_X, TICK_RATE, WIN_SCORE } from '../src/game/constants';
import { makeRng } from '../src/game/rng';
import { createState, step, type Input, type SimState } from '../src/game/sim';
import * as cur from '../src/game/ai';
import { predictArrival } from '../src/game/ai';
import { aiSeedOf } from '../../../supabase/functions/_shared/volleyball/verify.ts';

interface Human {
  react: [number, number];
  err0: number;
  errEnd: number;
  /** 공 뒤(내 벽 쪽)로 설 거리 범위 (음수 = 공 앞, 네트 쪽) */
  stand: [number, number];
  jumpRate: number;
  /** 점프 높이 흔들림 (px) */
  jumpJitter: number;
  /** 버튼을 늦게 떼는 틱 */
  sticky: number;
}
export const HUMANS: Record<string, Human> = {
  novice: { react: [0.35, 0.55], err0: 70, errEnd: 35, stand: [-15, 30], jumpRate: 0.25, jumpJitter: 50, sticky: 6 },
  clumsy: { react: [0.5, 0.7], err0: 100, errEnd: 55, stand: [-25, 30], jumpRate: 0.1, jumpJitter: 60, sticky: 9 },
  decent: { react: [0.25, 0.35], err0: 35, errEnd: 15, stand: [10, 30], jumpRate: 0.5, jumpJitter: 25, sticky: 3 },
};

/** 왼쪽 자리 사람 봇 */
export function human(h: Human, seed: number) {
  const rng = makeRng(seed);
  let lastVx = NaN;
  let lastVy = NaN;
  let noticeAt = -1;
  let seenAt = -1;
  let landX = START_X[0];
  let err = 0;
  let stand = 0;
  let jump = false;
  let jumpDy = 130;
  let hold: 'left' | 'right' | null = null;
  let holdUntil = 0;
  return (s: SimState): Input => {
    const b = s.ball;
    const me = s.players[0];
    const turned = Number.isNaN(lastVx) || Math.abs(b.vx - lastVx) > 0.01 || b.vy - lastVy < 0;
    lastVx = b.vx;
    lastVy = b.vy;
    if (turned && noticeAt < 0) noticeAt = s.tick + Math.round((h.react[0] + rng() * (h.react[1] - h.react[0])) * TICK_RATE);
    if (noticeAt >= 0 && s.tick >= noticeAt) {
      noticeAt = -1;
      seenAt = s.tick;
      err = (rng() * 2 - 1) * h.err0;
      stand = h.stand[0] + rng() * (h.stand[1] - h.stand[0]);
      jump = rng() < h.jumpRate;
      // 규칙 판본 4 (경기장 높이 절반): 점프 높이 범위도 판본 3 (100 ± 흔들림 + 35, 창 ±35) 의 약 절반
      jumpDy = 94 + (rng() * 2 - 1) * h.jumpJitter * 0.45;
    }
    // 내려올수록 오차가 줄어든다 (1초에 걸쳐 errEnd 까지)
    const k = seenAt < 0 ? 1 : Math.max(h.errEnd / h.err0, 1 - (s.tick - seenAt) / TICK_RATE);
    if (seenAt >= 0 && noticeAt < 0) landX = predictArrival(b, s.stage).x + err * k;
    const input: Input = { left: false, right: false, jump: false };
    if (s.phase !== 'play') return input;
    const mine = landX < NET_X;
    const target = mine ? landX - stand : START_X[0];
    const dx = target - me.x;
    let dir: 'left' | 'right' | null = dx < -8 ? 'left' : dx > 8 ? 'right' : null;
    // 손가락이 늦게 떨어진다
    if (!dir && hold && s.tick < holdUntil) dir = hold;
    if (dir && dir !== hold) holdUntil = 0;
    if (dir) {
      hold = dir;
      if (dx < -8 || dx > 8) holdUntil = s.tick + h.sticky;
    } else hold = null;
    if (dir) input[dir] = true;
    const up = me.y - b.y;
    if (mine && jump && me.ground && b.vy > 0 && Math.abs(b.x - me.x) < 60 && up > jumpDy - 16 && up < jumpDy + 16) input.jump = true;
    return input;
  };
}

/** OLD=<예전 ai.ts 복사본> 이면 그 AI 와 붙는다 (바꾸기 전 · 후를 같은 봇으로 견준다) */
const AI: Pick<typeof cur, 'makeAi' | 'aiInput'> = process.env.OLD
  ? await import((await import('node:url')).pathToFileURL((await import('node:path')).resolve(process.env.OLD)).href)
  : cur;

/** 한 경기: 사람 = 왼쪽, AI = 오른쪽 (실제 AI 대전과 같다: makeAi(1, aiSeedOf(seed))) */
export function playVsAi(h: Human, seed: number) {
  const s = createState(seed);
  const me = human(h, seed * 31 + 7);
  // MERCY=<초>,<배> 로 첫 점 봐주기 값을 바꿔 본다 (지금 AI 만)
  const m = process.env.MERCY?.split(',').map(Number);
  const ai = m && !process.env.OLD ? cur.makeAi(1, aiSeedOf(seed), { ...cur.AI_NORMAL, mercyReact: m[0], mercyError: m[1] }) : AI.makeAi(1, aiSeedOf(seed));
  let firstPointTick = -1;
  while (s.phase !== 'over' && s.tick < TICK_RATE * 60 * 10) {
    step(s, [me(s), AI.aiInput(ai as never, s)]);
    if (firstPointTick < 0 && s.score[0] > 0) firstPointTick = s.tick;
  }
  return { won: s.winner === 0, my: s.score[0], their: s.score[1], sec: s.tick / TICK_RATE, firstPointTick };
}

export function measure(h: Human, n: number) {
  let wins = 0;
  let pts = 0;
  let scored = 0;
  let sec = 0;
  for (let i = 0; i < n; i++) {
    const r = playVsAi(h, 1000 + i * 7919);
    if (r.won) wins++;
    pts += r.my;
    if (r.my > 0) scored++;
    sec += r.sec;
  }
  return { win: wins / n, avgPts: pts / n, scored: scored / n, sec: sec / n };
}

// 스크립트로만 돈다 (vite-node 는 argv 에 파일 이름을 남기지 않는다 · 시험에서 불러오면 NOVICE_LIB=1)
if (!process.env.NOVICE_LIB) {
  const n = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 300);
  for (const [name, h] of Object.entries(HUMANS)) {
    const m = measure(h, n);
    console.log(
      `${name.padEnd(7)} 승률 ${(m.win * 100).toFixed(1)}% · 한 경기 평균 득점 ${m.avgPts.toFixed(2)}/${WIN_SCORE} · 1점 이상 낸 경기 ${(m.scored * 100).toFixed(0)}% · 평균 ${m.sec.toFixed(0)}초`,
    );
  }
}
