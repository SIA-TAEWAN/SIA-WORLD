/**
 * 서버의 규칙 판(RACE_RULES)이 이 탭과 다르다 (탭을 연 뒤 새 규칙이 배포됐다) → 새로고침 안내 창 (한 번만).
 * 맞고의 '게임이 새 버전으로 바뀌었어요' 창(games/lib/shell.ts showOutdated)과 같은 말 · 같은 방식:
 * 캐시에 남은 예전 화면 파일을 다시 받지 않게 주소에 시각을 붙여 새로 연다.
 */
let shown = false;

export function showOutdated(): void {
  if (shown) return;
  shown = true;
  const dim = document.createElement('div');
  dim.className = 'dim';
  dim.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true"><h3>새 버전이 나왔어요</h3>
    <p class="soft" style="text-align:center;margin:0">새로고침해 주세요 · 새로고침하면 다음 판부터 기록돼요</p>
    <div class="actions"><button class="btn primary" data-reload>새로고침</button></div></div>`;
  const b = dim.querySelector<HTMLButtonElement>('[data-reload]')!;
  b.addEventListener('click', () => {
    const u = new URL(location.href);
    u.searchParams.set('v', String(Date.now()));
    location.replace(u.href);
  });
  (document.getElementById('stage') ?? document.body).append(dim);
  b.focus();
}
