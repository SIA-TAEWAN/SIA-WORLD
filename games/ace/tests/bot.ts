// 시험용 봇: 앞을 내다보며 피하는 손가락. 화면 대신 RunReplay 를 직접 돌리고, 넣은 입력을 기기처럼 LogWriter 에 기록한다.
// 결정마다 지금 상태를 JSON 으로 떠서(toJSON → fromJSON — 서버가 조각 사이에 하는 것과 같다) 후보 입력 9개를 몇 스텝씩 미리 돌려 본다.
import { NO_INPUT, type Input } from '../src/game/sim';
import { CONTINUE, LogWriter, RunReplay, SERVER, type RunInfo } from '../../../supabase/functions/_shared/ace/replay.ts';

export interface BotOptions {
  /** 최대 스텝 */
  maxTicks: number;
  /** 게임오버 뒤 이어하기 (아케이드) */
  useContinue?: boolean;
  /** 아케이드: 이 스테이지를 깨면 멈춘다 */
  untilStage?: number;
  /** 몇 스텝마다 고르나 · 얼마나 미리 보나 */
  every?: number;
  look?: number;
  /** 조각을 자르는 길이 (기기처럼) */
  cut?: number;
}

export interface BotRun { chunks: string[]; live: RunReplay }

const KEYS: [number, number][] = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

export function botPlay(info: RunInfo, o: BotOptions): BotRun {
  const live = new RunReplay(info);
  const w = new LogWriter();
  const chunks: string[] = [];
  const every = o.every ?? 6, look = o.look ?? 24, cut = o.cut ?? SERVER.cutTicks;
  const flush = () => { const t = w.take(); if (t.log) chunks.push(t.log); };
  const push = (inp: Input) => {
    w.push(inp);
    const before = live.cleared;
    live.step(inp);
    if (live.cleared !== before) flush();
    else if (w.ticks >= cut) flush();
  };
  let flip = 0;
  while (live.ticks < o.maxTicks) {
    if (o.untilStage && live.cleared >= o.untilStage) break;
    if (!live.canStep) {
      const s = live.sim;
      if (info.mode === 'arcade' && o.useContinue && s && s.state === 'over' && !live.continued) { live.continueRun(); w.mark(CONTINUE); continue; }
      break;
    }
    const json = live.toJSON();
    let best: Input = NO_INPUT, bestScore = -Infinity, bestHurt = true;
    for (const [kx, ky] of KEYS) {
      const inp: Input = { ...NO_INPUT, kx, ky };
      const c = RunReplay.fromJSON(info, json);
      const s0 = c.sim;
      const m0 = s0 ? s0.misses : 0, sh0 = !!s0?.shieldUp;
      let score = 0;
      for (let k = 0; k < look && c.canStep; k++) c.step(k < every ? inp : NO_INPUT);
      const s = c.sim;
      const hurt = !!s && (s.misses > m0 || s.state === 'over' || (sh0 && !s.shieldUp));
      if (s) {
        // 아래쪽 가운데쯤 머물며 가장 가까운 적 밑으로
        const tg = s.target(s.px, s.py);
        score -= Math.abs(s.py - 1040) * 0.5;
        if (tg) score -= Math.abs(s.px - tg.x);
        else score -= Math.abs(s.px - 360) * 0.3;
      }
      if (hurt) score -= 1e6;
      if (score > bestScore) { bestScore = score; best = inp; bestHurt = hurt; }
    }
    flip++;
    for (let k = 0; k < every && live.canStep && live.ticks < o.maxTicks; k++) {
      // 모든 길이 맞는 길이면 폭탄
      const bomb = k === 0 && bestHurt && !!live.sim && live.sim.bombs > 0;
      push({ ...best, bomb, charge: flip % 30 < 20 });
      if (o.untilStage && live.cleared >= o.untilStage) break;
    }
  }
  flush();
  return { chunks, live };
}
