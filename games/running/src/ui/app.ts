import { isCharId, type ZodiacId } from '../game/constants';
import { isCharOpen } from '../game/unlock';
import type { RankedEntry } from '../game/ranking';
import type { RaceApi } from '../net/api';
import type { GhostRun, SoloSession, SoloStart } from '../net/solo';
import type { RaceGame } from '../race/game';
import { music, type BgmScene } from './music';
import { sfx, sound } from './sfx';

export const app = document.getElementById('app')!;
export const stage = document.getElementById('stage')!;

export const state = {
  /** 로그인한 사용자 (테스트 모드는 탭마다 다른 임시 사용자) */
  user: { id: '', name: '' },
  api: null as RaceApi | null,
  /** 오늘의 도전 판을 여는 곳 (방 키 · GO 요청). 처음 달릴 때 만든다 */
  solo: null as SoloSession | null,
  /** 마지막으로 고른 캐릭터 */
  char: 'tiger' as ZodiacId,
  /** 내 최고 기록 (ms) */
  best: null as number | null,
  /** 내 역대 최고 기록 순위 (race_ranking 의 place). 기록이 없거나 못 읽었으면 null → 등급은 구름 */
  place: null as number | null,
  /** 서버에서 받은 오늘 날짜 ('YYYY-MM-DD'). 못 받았으면 null (테스트 모드는 기기 시계) */
  today: null as string | null,
  /** 그날 1위 고스트 읽기 (로비를 열 때 · '다시 도전' 때 새로 읽는다). day: 읽은 날짜 */
  ghostLoad: null as { day: string; p: Promise<GhostRun | null> } | null,
  /** 방금 판의 내 고스트 올리기 ('다시 도전' 때 이것이 끝난 뒤(최대 1.5초) 고스트를 읽는다: 내가 1위가 됐으면 내 고스트와) */
  ghostAfter: null as Promise<unknown> | null,
  /** 앞 판의 오늘의 도전 기록 올리기 (다음 판은 이것이 끝난 뒤에 판 전 주간 순위를 읽는다: 앞 판 몫이 '이번 주 ↑'에 섞이지 않게) */
  dailyAfter: null as Promise<unknown> | null,
};

/** 화면 이동 (모듈끼리 서로 import하지 않도록 여기에 등록) */
export const nav = {
  /** 첫 화면 (오늘의 도전) */
  lobby: () => {},
  /** 캐릭터 고르기 → 출발 */
  pick: () => {},
  /** 지금 고른 캐릭터로 바로 한 판 (결과 화면의 '다시 도전') */
  run: () => {},
  race: (_start: SoloStart) => {},
  result: (_race: RaceGame, _results: RankedEntry[]) => {},
};

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

let cleanupScreen: (() => void) | null = null;
let lastScreen = '';

/** 화면 바꾸기. bgm: 이 화면의 배경음 장면 (null = 끄기) */
export function screen(html: string, cls: string, bgm: BgmScene | null, cleanup?: () => void): HTMLElement {
  cleanupScreen?.();
  cleanupScreen = cleanup ?? null;
  // 화면이 바뀔 때만 부드럽게 나타난다 (같은 화면을 다시 그릴 때는 그대로)
  const enter = cls === lastScreen ? '' : ' enter';
  lastScreen = cls;
  app.innerHTML = `<div class="screen ${cls}${enter}">${html}</div>`;
  music.play(bgm);
  return app.firstElementChild as HTMLElement;
}

export function toast(msg: string, ms = 2200) {
  stage.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  stage.append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- 마지막으로 고른 캐릭터 (HAPPY WORLD 공용 저장 위치: shared/zodiac.js 와 같은 열쇠) ----------
const charKey = () => `sia-world:avatar:${state.user.id}`;
export function loadChar(): ZodiacId {
  try {
    const v = localStorage.getItem(charKey()) as ZodiacId | null;
    if (isCharId(v) && isCharOpen(v)) return v; // 잠긴 고양이면 기본 캐릭터
  } catch {
    /* 기본값 */
  }
  return 'tiger';
}
export function saveChar(c: ZodiacId) {
  state.char = c;
  try {
    localStorage.setItem(charKey(), c);
  } catch {
    /* 무시 */
  }
}

// ---------- 설정: 배경음·효과음을 따로 켜고 끈다 ----------
export function openSettings() {
  sfx('click');
  const dim = document.createElement('div');
  dim.className = 'dim';
  const paint = () => {
    dim.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="설정">
      <h3>⚙️ 설정</h3>
      <div class="row"><span>🎵 배경음</span><div class="seg" data-k="bgm"><button data-v="1" class="${sound.bgmOn ? 'sel' : ''}">켜기</button><button data-v="0" class="${sound.bgmOn ? '' : 'sel'}">끄기</button></div></div>
      <div class="row"><span>🔊 효과음</span><div class="seg" data-k="sfx"><button data-v="1" class="${sound.sfxOn ? 'sel' : ''}">켜기</button><button data-v="0" class="${sound.sfxOn ? '' : 'sel'}">끄기</button></div></div>
      <div class="actions"><button class="btn primary" data-close>닫기</button></div>
    </div>`;
  };
  paint();
  dim.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el === dim || el.closest('[data-close]')) {
      sfx('click');
      dim.remove();
      return;
    }
    const b = el.closest('.seg button') as HTMLElement | null;
    if (!b) return;
    const on = b.dataset.v === '1';
    if ((b.parentElement as HTMLElement).dataset.k === 'bgm') {
      sound.setBgm(on);
    } else sound.setSfx(on);
    paint();
  });
  stage.append(dim);
}

/** 게임 엔진(Phaser)과 경주 화면을 미리 받아 둔다 */
let enginePromise: Promise<typeof import('./raceView')> | null = null;
/** 이름표 글꼴(Jua): 받을 때까지, 길어도 1.2초 (경기 화면을 그리기 전에. 출발 전에 미리 받아 둔다) */
export function fontsReady(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve();
  return Promise.race([document.fonts.load('16px Jua'), new Promise((r) => setTimeout(r, 1200))]).catch(() => undefined);
}

export function loadEngine() {
  enginePromise ??= import('./raceView');
  enginePromise.catch(() => (enginePromise = null));
  return enginePromise;
}
