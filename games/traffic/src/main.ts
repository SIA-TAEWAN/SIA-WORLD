// 자리만 잡아 둔 시작 파일: 게임 화면(src/ui/*, style.css)은 다음 단계에서 만든다.
// 서버 통신은 ./net/api.ts (getApi), 규칙은 ./rules.ts 를 쓴다.
import { getApi } from './net/api.ts';
import { LOCAL_COINS, LOCAL_MODE, LOCAL_RESET, LOCAL_STAGE } from './net/local.ts';

const boot = document.getElementById('boot')!;
void getApi(LOCAL_MODE, null, { stage: LOCAL_STAGE, coins: LOCAL_COINS, reset: LOCAL_RESET })
  .then(api => api.state())
  .then(info => { boot.textContent = `시아트래픽 · ${info.stage}판 (화면 준비 중)`; })
  .catch(() => { boot.textContent = '불러오지 못했어요'; });
