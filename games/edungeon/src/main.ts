import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스(숫자 · 작은 지도 · 바닥 그림)를 되살린다 (맨 처음에)
import './style.css';
import { ApiError, getApi, type Reply } from './net/api';
import { LOCAL_MODE, opt } from './net/local';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world';
import { OWN, OWN_VOL } from './own';
import { initSfx, ownSfx, sfx } from './sfx';
import { startApp } from './ui/app';
import { G, toast } from './ui/core';
import { setUp } from './ui/together';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden'); document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><br/><button class="btn gold" id="retry" type="button">다시 시도</button> <a class="btn quiet" href="${worldHome()}">로비로</a></div>`; boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}
async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  const soundP = loadSound().catch(() => null), apiP = getApi().catch(() => null), fontP = Promise.race([document.fonts.load("16px 'Jua'"), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      user = await auth.requireLogin(); // 로그인 안 했으면 로그인 화면으로 갔다가 돌아온다
      auth.onSignedOut(() => location.replace(auth.loginUrl())); G.needLogin = () => location.replace(auth.loginUrl());
    }
  } catch { return failed('HAPPY WORLD에 연결하지 못했어요.'); }
  const api = await apiP; if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  let first: Reply; try { first = await api.act('ping'); await fontP; } catch (e) { return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '엘리멘탈 나이츠: 원소의 심연을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'); }
  const sound = await soundP; if (!LOCAL_MODE) void enterLobby(user);
  G.api = api; G.st = first.state; G.admin = LOCAL_MODE ? opt('admin') === '1' : !!user.isAdmin; G.openSound = () => { sound?.openSoundSettings(); };
  G.openRanking = () => { if (LOCAL_MODE) toast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) toast('랭킹을 불러오지 못했어요'); }); };
  document.querySelector('#lobby')!.setAttribute('href', worldHome()); ownSfx(OWN, OWN_VOL); initSfx(sound);
  document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('button, a.btn') && !(e.target.closest('button') as HTMLButtonElement | null)?.disabled) sfx(e.target.closest('.tabs, .slots') ? 'ui_tab' : 'tap'); }, true);
  document.querySelector('#app')!.classList.remove('hidden');
  setUp(user); startApp(); boot.classList.add('hidden'); (window as Window & { __edUp?: boolean }).__edUp = true;
}
start().catch((e) => { console.error(e); failed('엘리멘탈 나이츠: 원소의 심연을 시작하지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'); });
