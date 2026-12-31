// 게임 완성본(릴리스 파일)을 받는다. GitHub 가 잠깐 흔들려도 배포가 통째로 멈추지 않게 세 번까지 다시 해 본다.
// 쓰는 곳: fetch-build.mjs · shared/godot-page/build.mjs · games/knights/scripts/build.mjs · games/christmas/build.mjs
/**
 * @param {string} url 받을 주소
 * @param {string} what 오류 글에 쓸 이름
 * @param {number} wait 첫 다시 하기까지 기다릴 시간(ms), 그다음은 두 배
 */
export async function download(url, what, wait = 5000) {
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (t === 3) throw new Error(`${what}을 받지 못했어요 (${e.message}) ${url}`);
      await new Promise((r) => setTimeout(r, wait * t));
    }
  }
}
