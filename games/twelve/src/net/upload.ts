import { REPLAY, type InputLog } from '../game/replay';
import { ApiError, type TwelveApi } from './api';

/**
 * 맵 한 판의 입력을 뒤에서 조금씩 보낸다 (twelve-action run_chunk). 서버는 받은 만큼 전투를 다시 돌려 두어서,
 * 판이 길어도 끝(finish)에 남은 입력만 돌리면 된다 (Edge Function CPU 한도 — replay.ts).
 * 보내는 동안에도 전투는 기기에서 그대로 돈다 (기다리지 않는다). 통신 실패는 조금 뒤 다시, 거절(ApiError)은 그만 보낸다 —
 * 남은 입력은 끝에 api.finish 가 조각으로 나눠 보낸다.
 */
export class Uploader {
  /** 서버가 받은 간격 수 */
  sent = 0;
  /** 서버가 거절했다 (그 뒤로는 보내지 않는다 — 끝에 finish 가 같은 까닭으로 거절된다) */
  refused = '';
  private busy: Promise<void> | null = null;
  private wait = 0;

  constructor(
    private api: TwelveApi,
    private run: string,
    private rec: InputLog,
    private size: number = REPLAY.chunkTicks,
    private clock: () => number = () => performance.now(),
  ) {}

  /** 간격마다 부른다: 한 조각이 찼고 보내는 중이 아니면 보낸다 */
  tick() {
    if (this.busy || this.refused || this.rec.ticks - this.sent < this.size || this.clock() < this.wait) return;
    const from = this.sent;
    this.busy = this.api
      .chunk(this.run, from, this.rec.encode(from, from + this.size))
      .then((t) => {
        if (t > this.sent) this.sent = t;
      })
      .catch((e) => {
        if (e instanceof ApiError) this.refused = e.message;
        // 통신 실패: 10초 뒤 다시 (그사이 쌓인 것은 다음 조각 · 끝에 간다)
        else this.wait = this.clock() + 10_000;
      })
      .finally(() => (this.busy = null));
  }

  /** 보내는 중인 조각이 끝날 때까지 (끝을 보내기 전에) */
  async settle() {
    await this.busy;
  }
}
