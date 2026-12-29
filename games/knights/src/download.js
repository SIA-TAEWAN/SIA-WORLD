// 게임 파일(.wasm · .pck)을 이 기기에 받아 둔다. Cache Storage 의 칸 'knights-files' 에 조각으로 넣는다.
// 조각 이름은 내용의 해시다: 게임이 새로 나오면 이름이 달라진 조각만 받고, 다 받으면 안 쓰는 조각을 지운다.
// 서비스 워커(sw.js)의 칸과 따로 두는 까닭: 그 칸은 사이트를 배포할 때마다 바뀌어, 오랜만에 온 사람은 안 바뀐 게임을 또 받게 된다.
const BOX = 'knights-files'; // 나이츠의 칸. 다른 Godot 게임(shared/godot-page)은 자기 칸 이름을 넘긴다: 다 받으면 칸 안의 안 쓰는 조각을 지우므로 칸을 같이 쓰면 안 된다
const STALL_MS = 20000; // 이만큼 한 바이트도 안 오면 끊긴 것으로 본다 (신호가 약하면 브라우저가 오류 없이 계속 기다린다)
const AT_ONCE = 6; // 한꺼번에 받는 조각 수

/**
 * @typedef {{url: string, size: number, wire: number}} Part size 푼 크기, wire 실제로 받는 크기 (gzip)
 * @param {{url: string, type: string, parts: Part[]}[]} files url 은 엔진이 읽는 주소, parts 를 차례로 이으면 그 파일이다
 * @param {{caches?: CacheStorage, fetch?: typeof fetch}} env 시험에서 바꿔 끼우는 자리
 * @param {string} name 조각을 넣을 칸
 */
export function createStore(files, env = globalThis, name = BOX) {
  const real = env.fetch.bind(env);
  const memory = new Map(); // 저장 공간을 못 쓰는 브라우저(비공개 창 등): 이번 한 번만 메모리에
  const open = async () => (env.caches ? env.caches.open(name).catch(() => null) : null);
  const parts = new Map(files.flatMap((f) => f.parts).map((p) => [p.url, p])); // 같은 조각은 한 번만

  /** 받을 것: need 바이트 (0 이면 다 있다) · kind 처음(first) / 새 버전(update) / 받다 만 것(rest) */
  async function check() {
    const kept = new Set(memory.keys());
    let old = false;
    try {
      for (const r of (await (await open())?.keys()) ?? []) {
        if (parts.has(r.url)) kept.add(r.url);
        else old = true;
      }
    } catch {
      /* 못 읽으면 없는 것으로 */
    }
    const missing = [...parts.values()].filter((p) => !kept.has(p.url));
    const kind = missing.length === parts.size ? 'first' : old ? 'update' : 'rest';
    return { missing, need: missing.reduce((n, p) => n + p.wire, 0), kind };
  }

  /** 조각 하나: 흘려보내며 센다. 덜 받았으면 실패 (잘린 조각을 남기지 않는다) */
  async function stream(p, onBytes) {
    const stop = new AbortController();
    let timer = 0;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(new Error('멈춤')), env.stallMs ?? STALL_MS);
    };
    alive();
    let res;
    try {
      res = await real(p.url, { signal: stop.signal });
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
        if (n !== p.size) throw new Error(`크기가 달라요 ${n} / ${p.size}`);
      },
    });
    return new Response(res.body.pipeThrough(count, { signal: stop.signal }));
  }

  async function take(p, box, onBytes) {
    if (box) {
      try {
        await box.put(p.url, await stream(p, onBytes));
        return;
      } catch (e) {
        await box.delete(p.url).catch(() => false);
        if (e?.name !== 'QuotaExceededError') throw e;
      }
    }
    memory.set(p.url, await (await stream(p, onBytes)).blob());
  }

  /** 없는 조각만 받는다. onProgress(받은 바이트, 받을 바이트) */
  async function download(onProgress) {
    const box = await open();
    const { missing, need } = await check();
    const got = new Map();
    let shown = 0;
    let failed = null;
    const step = (p, n) => {
      got.set(p.url, Math.min(1, n / p.size) * p.wire);
      let sum = 0;
      for (const v of got.values()) sum += v;
      shown = Math.max(shown, Math.min(need, sum)); // 메모리로 다시 받을 때도 줄어 보이지 않게
      onProgress(shown, need);
    };
    const queue = [...missing];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (queue.length && !failed) {
        const p = queue.shift();
        try {
          await take(p, box, (n) => step(p, n));
        } catch (e) {
          failed ??= e;
        }
      }
    }));
    if (failed) throw failed;
    if (box) for (const r of await box.keys()) if (!parts.has(r.url)) await box.delete(r);
  }

  /** 받아 둔 조각을 이어 파일 하나로 답한다. 빠진 조각이 있으면 오류 → 페이지가 '다시 불러오기'를 보이고, 그때 빠진 것만 받는다 */
  function join(f) {
    let i = 0;
    let reader = null;
    const box = open();
    const body = new ReadableStream({
      async pull(out) {
        for (;;) {
          if (!reader) {
            if (i === f.parts.length) return out.close();
            const { url } = f.parts[i];
            i += 1;
            const part = memory.has(url) ? new Response(memory.get(url)) : await (await box)?.match(url);
            if (!part) throw new Error(`조각이 없어요 ${url}`);
            reader = part.body.getReader();
          }
          const { done, value } = await reader.read();
          if (!done) return out.enqueue(value);
          reader = null;
        }
      },
    });
    return new Response(body, { headers: { 'content-type': f.type } });
  }

  /** 엔진은 스스로 fetch 로 파일을 읽는다 → 그 두 주소만 받아 둔 것으로 답한다 */
  function serve() {
    const mine = new Map(files.map((f) => [f.url, f]));
    env.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : (input.url ?? String(input)), env.location?.href).href;
      return mine.has(url) ? join(mine.get(url)) : real(input, init);
    };
  }

  return { check, download, serve };
}
