import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스(HUD · 구름 그림)를 되살린다 (맨 처음에)
/**
 * 해피에이스 3D 시작: 로그인 → 접속 인원(정원) → 기록 불러오기 → 게임 (game.js). 못 이으면 연결 실패 화면.
 * 가로본능: 세로로 들면 '가로로 돌려주세요' 안내 (shared/orientation.js), 출격 버튼 터치 안에서 안드로이드 가로 잠금.
 */
import './style.css';
import { mountSeason } from '../../../shared/season.js';
import { startGame } from './game.js';
import { LOCAL_MODE, TEST_MODE, friendly, getApi } from './net/api.ts';
import { enterLandscape, enterLobby, exitLandscape, hasBgm, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';

if (!TEST_MODE) mountSeason({ zIndex: 20, density: 0.6, when: () => !document.body.classList.contains('in-game') });
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면을 풀어 로비가 다시 세로로 보이게
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);

const $ = (id: string) => document.getElementById(id)!;
const boot = $('boot');
function message(html: string) {
  boot.classList.remove('hidden');
  boot.innerHTML = html;
}
let toastTimer = 0;
function toast(text: string) {
  let t = document.querySelector<HTMLElement>('.toast');
  if (!t) {
    t = document.createElement('div');
    t.className = 'toast';
    document.body.append(t);
  }
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2600);
}

async function start() {
  let user: WorldUser | null = null;
  let api, info;
  // 소리 모듈 · 배경음 확인 · HUD(캔버스) 글꼴은 로그인 · 기록과 같이 받는다 (글꼴은 1.5초만 기다린다 — 늦으면 기본 글꼴로 시작)
  const assets = Promise.all([loadSound().catch(() => null), hasBgm()]);
  const font = Promise.race([
    Promise.resolve(document.fonts?.load('16px Jua', '속도')).catch(() => undefined),
    new Promise<void>((ok) => setTimeout(ok, 1500)),
  ]);
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 접속 인원 채널에 들어가는 동안(구독 + 0.9초) 서버 모듈 · 기록을 같이 받아 둔다.
    // 기록(state)은 읽기만 할 때만 미리 받는다: 못 보낸 결과가 있으면 state() 가 그것부터 보내므로 정원 확인 뒤에 받는다
    const apiP = getApi(user?.userId ?? null);
    const early = apiP.then((a) => (a.hasPending() ? null : a.state()));
    early.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    if (user) {
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 해피에이스 3D에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    api = await apiP;
    info = (await early) ?? (await api.state());
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    $('retry').addEventListener('click', () => location.reload());
    return;
  }
  const [sound, bgm] = await assets;
  await font;
  try {
    startGame({
      api, info, sound, toast, friendly, enterLandscape,
      test: TEST_MODE,
      // 내려받은 곡이 있으면 그 곡, 없으면 전투 중에만 코드로 만든 음악
      music: (scene: string) => { if (bgm) sound?.playBgm('ace3d', scene); },
      synthMusic: () => !bgm && (sound?.isBgmOn() ?? true),
    });
  } catch (e) {
    console.warn(e);
    message(`이 기기에서는 3D 화면을 열지 못했어요.<br/>브라우저를 새로 고치거나 다른 브라우저로 열어 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    return;
  }
  $('setBtn').addEventListener('click', () => sound?.openSoundSettings());
  $('rankBtn').addEventListener('click', async () => {
    if (!user) return toast('테스트 모드에서는 랭킹이 없어요');
    if (!(await openWorldRanking(user.userId))) toast('랭킹을 열지 못했어요');
  });
  boot.classList.add('hidden');
}

void start();
