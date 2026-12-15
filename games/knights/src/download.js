// 게임 파일(.wasm · .pck)을 이 기기에 한 번만 받아 둔다. Cache Storage 의 칸 'knights-files' 에 넣고, 주소(해시 이름)가 바뀌면 새로 받고 예전 것은 지운다.
// 서비스 워커(sw.js)의 칸과 따로 두는 까닭: 그 칸은 사이트를 배포할 때마다 바뀌어, 오랜만에 온 사람은 안 바뀐 게임을 또 받게 된다.
const BOX = 'knights-files';
const STALL_MS = 20000; // 이만큼 한 바이트도 안 오면 끊긴 것으로 본다 (신호가 약하면 브라우저가 오류 없이 계속 기다린다)

/**
 * @param {{url: string, size: number, wire: number, type: string}[]} files size 푼 크기, wire 실제로 받는 크기 (gzip)
 * @param {{caches?: CacheStorage, fetch?: typeof fetch}} env 시험에서 바꿔 끼우는 자리
 */
export function createStore(files, env = globalThis) {
  const real = env.fetch.bind(env);
  const memory = new Map(); // 저장 공간을 못 쓰는 브라우저(비공개 창 등): 이번 한 번만 메모리에
  const open = async () => (env.caches ? env.caches.open(BOX).catch(() => null) : null);
  const total = files.reduce((n, f) => n + f.wire, 0);

  async function get(url) {
    if (memory.has(url)) return new Response(memory.get(url), { headers: { 'content-type': memory.get(url).type } });
    return (await (await open())?.match(url)) ?? null;
  }

  async function has() {
    try {
      for (const f of files) if (!(await get(f.url))) return false;
      return true;
    } catch {
      return false;
    }
  }

  /** 파일 하나: 흘려보내며 센다. 덜 받았으면 실패 (잘린 파일을 남기지 않는다) */
  async function stream(f, onBytes) {
    const stop = new AbortController();
    let timer = 0;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(new Error('멈춤')), env.stallMs ?? STALL_MS);
    };
    alive();
    let res;
    try {
      res = await real(f.url, { signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(`파일 ${res.status}`);
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
    let n = 0;
    const count = new TransformStream({
      transform(chunk, out) {
        alive();
        n += chunk.byteLength;
        onBytes(n);
        out.enqueue(chunk);
      },
      flush() {
        clearTimeout(timer);
        if (n !== f.size) throw new Error(`크기가 달라요 ${n} / ${f.size}`);
      },
    });
    return new Response(res.body.pipeThrough(count, { signal: stop.signal }), { headers: { 'content-type': f.type } });
  }

  async function download(onProgress) {
    const box = await open();
    let done = 0;
    for (const f of files) {
      const step = (n) => onProgress(done + Math.min(1, n / f.size) * f.wire);
      if (!(await get(f.url))) {
        let kept = false;
        if (box) {
          try {
            await box.put(f.url, await stream(f, step));
            kept = true;
          } catch (e) {
            await box.delete(f.url).catch(() => false);
            if (e?.name !== 'QuotaExceededError') throw e;
          }
        }
        if (!kept) memory.set(f.url, new Blob([await (await stream(f, step)).arrayBuffer()], { type: f.type }));
      }
      done += f.wire;
      onProgress(done);
    }
    const now = new Set(files.map((f) => f.url));
    if (box) for (const r of await box.keys()) if (!now.has(r.url)) await box.delete(r);
  }

  /** 엔진은 스스로 fetch 로 파일을 읽는다 → 그 두 주소만 받아 둔 것으로 답한다 */
  function serve() {
    const mine = new Set(files.map((f) => f.url));
    env.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : (input.url ?? String(input)), env.location?.href).href;
      const hit = mine.has(url) ? await get(url).catch(() => null) : null;
      return hit ?? real(input, init);
    };
  }

  return { total, has, download, serve };
}
