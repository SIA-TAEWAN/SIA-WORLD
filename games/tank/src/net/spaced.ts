/**
 * 간격을 두고 다시 하기 (서버를 다시 읽는 일 등).
 * 돌려받은 함수를 부르면 run() 을 한다. gapMs 안에 또 부르면 버리지 않고, 남은 시간 뒤에 한 번만 한다
 * — 마지막으로 부른 뒤에 생긴 변화를 놓치지 않게 (예: 다른 탭에서 바꾸고 막 돌아왔을 때).
 * ok() 가 false 면 (앞의 것이 실패해서 아직 가진 것이 없으면) 간격을 두지 않고 바로 한다.
 */
export function spaced(run: () => void, gapMs: number, ok: () => boolean = () => true, now: () => number = Date.now): () => void {
  let last = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const go = () => {
    last = now();
    run();
  };
  return () => {
    if (timer !== null) return; // 이미 예약해 두었다
    const wait = gapMs - (now() - last);
    if (wait <= 0 || !ok()) return go();
    timer = setTimeout(() => {
      timer = null;
      go();
    }, wait);
  };
}
