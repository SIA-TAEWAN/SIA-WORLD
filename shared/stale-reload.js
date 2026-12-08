// 배포 뒤 열려 있던 탭: 나중에 받는 묶음(Phaser 판 화면 등, 동적 import)의 옛 해시 주소가 404 가 되면
// 몇 번을 눌러도 '서버에 연결하지 못했어요' 만 나온다 → 새 버전을 받도록 한 번 새로 고친다.
// Vite 는 동적 import 가 실패하면 window 에 'vite:preloadError' 를 보낸다. 게임 main 에서 한 번 부른다 (빌드 때 묶인다).
// 오프라인이면 새로 고치지 않고 (게임의 원래 오류 안내), 30초 안에 또 실패하면 다시 고치지 않는다 (되풀이 막기).
const KEY = 'sia:stale-reload';

export function reloadOnStaleChunk() {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', () => {
    if (navigator.onLine === false) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) || 0); } catch { /* 사파리 비공개 창 */ }
    if (Date.now() - last < 30_000) return;
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* 그대로 */ }
    // preventDefault 는 하지 않는다: import 는 그대로 실패하고 (게임의 오류 처리), 그사이 새로 고친다
    location.reload();
  });
}
