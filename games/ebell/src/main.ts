import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스(피해 숫자 · 머리 위 표시 · 바닥 그림)를 되살린다 (맨 처음에)
import './style.css';
import { initSfx, sfx } from '../../edungeon/src/sfx';
import { ApiError, LOCAL_MODE, getApi, type Info } from './net/api.ts';
import { enterLobby, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden'); document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><br/><button id="retry" type="button" style="font:inherit;padding:.5em 1.2em;border-radius:.7em;border:2px solid #7a5318;background:#ffd77a;color:#2a1c08">다시 시도</button> <a href="${worldHome()}" style="color:#ffd77a;margin-left:.6em">로비로</a></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}
async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  const soundP = loadSound().catch(() => null), apiP = getApi().catch(() => null), fontP = Promise.race([document.fonts.load("16px 'Jua'"), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  void mountLandscape();
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      user = await auth.requireLogin(); // 로그인 안 했으면 로그인 화면으로 갔다가 돌아온다
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch { return failed('HAPPY WORLD에 연결하지 못했어요.'); }
  const api = await apiP; if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  let info: Info; try { info = await api.info(); await fontP; } catch (e) { return failed(e instanceof ApiError && /game closed/.test(e.message) ? '지금은 닫혀 있는 게임이에요.' : '멈춘 종을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'); }
  if (!Array.isArray(info.slots)) info.slots = []; if (!Array.isArray(info.times)) info.times = [];
  const sound = await soundP; if (!LOCAL_MODE) void enterLobby(user);
  initSfx(sound as Parameters<typeof initSfx>[0]);
  document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('button, a.btn') && !(e.target.closest('button') as HTMLButtonElement | null)?.disabled) sfx('tap'); }, true);
  document.querySelector('#app')!.classList.remove('hidden');
  startApp({ api, info, sound, admin: !!user.isAdmin, openRanking: () => { if (!LOCAL_MODE) void openWorldRanking(user.userId); } });
  boot.classList.add('hidden');
}
start().catch((e) => { console.error(e); failed('멈춘 종을 시작하지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'); });
