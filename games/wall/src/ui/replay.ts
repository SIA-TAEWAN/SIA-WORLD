/**
 * 다시 보기 화면 (기보): 끝난 판을 처음부터 수마다 보여 준다. 보기만 한다.
 *
 * 이 파일이 가져오는 것은 규칙 · 다시 두기 계산(../replay) · 판 그리기(board) · 얼굴(faces)뿐이다.
 * 서버 연결 모듈도 판 화면(app.ts)도 가져오지 않으므로, 여기서는 수를 보내거나 판을 끝내거나
 * 결과 창 · 재대결 · 미션 · 기기 저장에 닿을 길이 없다 (tests/replay.test.ts 가 이 파일의 글과 가져오기를 지킨다).
 * 화면에 올리는 쪽(app.ts showReplay)이 먼저 앞 화면을 치우므로 (setScreen) 판 화면의 시계 · 읽기 · 알림도 꺼져 있다.
 *
 * 판은 buildReplay 가 규칙으로 다시 둬서 저장된 판과 같다고 확인한 것만 쓴다. 아니면 '이 판은 다시 볼 수 없어요'.
 * 조작: 처음 · 한 수 뒤로 · 자동 재생/멈춤 · 한 수 앞으로 · 끝 · 속도(1× → 2× → 4×) · 나가기. 글쇠: ← → 스페이스 Home End.
 */
import { territory, type Seat, type State } from '../../../../supabase/functions/_shared/wall/rules.ts';
import {
  REPLAY_LABEL, REPLAY_REFUSED, buildReplay, control, endText, moveAt, startCursor, stepDelay, type Control, type ReplaySource,
} from '../replay';
import { boardSvg, type Marks } from './board';
import { MY_FACE, avatar, oppFace, type Side } from './faces';

export interface ReplayHooks {
  /** [나가기]를 눌렀다 (화면을 바꾸는 것은 부른 쪽이 한다) */
  onExit(): void;
  /** 효과음 (없어도 된다) */
  sfx?(name: string): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 한 수의 움직임(말 미끄러지기 · 벽 쿵)을 보여 줄 만한 가장 짧은 시간 (ms). 이보다 빠른 자동 재생(4×)은 판만 바꾼다 */
const LIVELY_MS = 500;

// 조작 버튼 그림: ⏮ ◀ ▶ ⏸ ▶| ⏭ 를 SVG 로 (글자로 쓰면 기기마다 일부만 그림 글자로 바뀌어 모양이 섞인다)
const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  first: icon('<rect x="3" y="5" width="3.2" height="14" rx="1"/><path d="M13.5 5v14l-7-7z"/><path d="M21 5v14l-7-7z"/>'),
  prev: icon('<path d="M17.5 4.5v15l-11-7.5z"/>'),
  play: icon('<path d="M7 4.5v15l11.5-7.5z"/>'),
  pause: icon('<rect x="5.5" y="4.5" width="4.6" height="15" rx="1.4"/><rect x="13.9" y="4.5" width="4.6" height="15" rx="1.4"/>'),
  next: icon('<path d="M5 4.5v15l11-7.5z"/><rect x="17" y="4.5" width="3.2" height="15" rx="1"/>'),
  last: icon('<path d="M3 5v14l7-7z"/><path d="M10.5 5v14l7-7z"/><rect x="17.8" y="5" width="3.2" height="14" rx="1"/>'),
};
const KEYS: Record<string, Control> = { ArrowLeft: 'prev', ArrowRight: 'next', ' ': 'toggle', Home: 'first', End: 'end' };

/**
 * root 안에 다시 보기 화면을 올린다. 돌려준 함수 = 끄기 (시계 · 글쇠 듣기를 거둔다 — 화면을 바꿀 때 부른다).
 */
export function mountReplay(root: HTMLElement, src: ReplaySource, hooks: ReplayHooks): () => void {
  const rp = buildReplay(src.state);
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const top = `<header class="top rp-top"><button class="btn small" id="rpExit">나가기</button><span class="me rp-label">${REPLAY_LABEL}</span>${
    rp ? '<button class="btn small" id="rpSpeed"></button>' : '<span class="rp-gap"></span>'}</header>`;
  if (!rp) {
    root.classList.add('refused');
    root.innerHTML = `${top}<div class="panel rp-refused"><p>${REPLAY_REFUSED}</p></div>`;
    q('#rpExit').addEventListener('click', () => hooks.onExit());
    return () => undefined;
  }

  const frames = rp.frames;
  const last = frames.length - 1;
  // 내 자리가 아래 (파랑). 구경하는 판은 방장 자리에서 본다
  const me: Seat = src.me === 1 ? 1 : 0;
  const opp: Seat = me === 0 ? 1 : 0;
  const faces: NonNullable<Marks['faces']> = [MY_FACE, oppFace(src.id)];
  const end = endText(rp.result, src.names, src.me);
  let cur = startCursor(last);
  let timer = 0;
  let shakeTimer = 0;
  let stopped = false;
  let shownPlaying: boolean | null = null;

  const btn = (id: string, label: string, pic: string, cls = '') =>
    `<button class="btn${cls}" id="${id}" aria-label="${label}" title="${label}">${pic}</button>`;
  root.innerHTML = `${top}
    <div class="pbar theirs" id="rpOpp"></div>
    <div class="board-wrap" id="rpBoard"></div>
    <div class="pbar mine" id="rpMe"></div>
    <div class="rp-status">
      <div class="rp-count"><b id="rpCount"></b><i class="gauge"><u id="rpBar"></u></i></div>
      <p class="rp-end off" id="rpEnd" data-nobrand aria-live="polite"><b>${rp.result.winner === null ? '🤝' : '🏆'} ${esc(end.head)}</b><span>${esc(end.how)}</span></p>
    </div>
    <div class="rp-ctrl">${btn('rpFirst', '처음', ICON.first)}${btn('rpPrev', '한 수 뒤로', ICON.prev)}${btn('rpPlay', '자동 재생', ICON.play, ' primary')}${
      btn('rpNext', '한 수 앞으로', ICON.next)}${btn('rpLast', '끝', ICON.last)}</div>`;
  const board = q('#rpBoard');

  function bar(s: State, seat: Seat, atEnd: boolean): string {
    const sd: Side = seat === me ? 'mine' : 'theirs';
    const first = s.first === seat ? '<span class="tag first">1번</span>' : '<span class="tag">2번</span>';
    const brk = s.opts.breaker ? `<span class="tag brk ${s.breakUsed[seat] ? 'used' : ''}">🔨${s.breakUsed[seat] ? ' 씀' : ' 1'}</span>` : '';
    const won = atEnd && rp!.result.winner === seat ? '<span class="tag won">승</span>' : '';
    return `${avatar(faces[seat === me ? 0 : 1], sd)}<span class="who"><b data-nobrand>${esc(src.names[seat])}</b><span class="tags">${first}${brk}${won}</span></span>
      <span class="score ${sd}"><em>땅</em><b>${s.phase === 'place' ? 0 : territory(s).score[seat]}</b></span>`;
  }

  /** 벽이 내려앉을 때 · 부서질 때 판이 한 번 흔들린다 (판 화면과 같은 한 번짜리 움직임) */
  function shake(hard: boolean) {
    clearTimeout(shakeTimer);
    board.classList.remove('thud', 'hard');
    void board.offsetWidth;
    board.classList.add('thud');
    board.classList.toggle('hard', hard);
    shakeTimer = window.setTimeout(() => board.classList.remove('thud', 'hard'), 620);
  }

  /** 지금 자리를 그린다. from = 바로 앞에 보이던 수 번호 (처음 그릴 때 null) — 한 수 앞으로 왔을 때만 그 수의 움직임을 보여 준다 */
  function paint(from: number | null) {
    const s = frames[cur.i];
    const atEnd = cur.i === last;
    if (from !== cur.i) {
      const mv = from !== null && cur.i === from + 1 ? moveAt(rp!, cur.i) : null;
      const marks: Marks = { faces };
      const lively = !!mv && !calm() && (!cur.playing || stepDelay(cur.speed) >= LIVELY_MS);
      if (mv && lively) {
        const prev = frames[cur.i - 1];
        marks.animate = true;
        if (mv.k === 'move' && mv.b !== undefined) {
          const was = prev.walls[mv.b];
          marks.fxBreak = { e: mv.b, owner: was ? (was - 1 === me ? 'mine' : 'theirs') : null };
        }
        // 이 수로 새로 주인이 정해진 칸
        const before = territory(prev).owner;
        marks.claimed = s.phase === 'place' ? [] : territory(s).owner.flatMap((o, c) => (o >= 0 && before[c] < 0 ? [c] : []));
      }
      board.innerHTML = boardSvg(s, me, marks);
      if (mv && lively && mv.k === 'move') shake(mv.b !== undefined);
      if (mv) hooks.sfx?.(mv.k === 'place' ? 'click' : 'chip');
    }
    const turn = atEnd || s.phase === 'end' ? null : s.turn;
    const meBar = q('#rpMe'), oppBar = q('#rpOpp');
    meBar.innerHTML = bar(s, me, atEnd);
    oppBar.innerHTML = bar(s, opp, atEnd);
    meBar.classList.toggle('turn', turn === me);
    oppBar.classList.toggle('turn', turn === opp);
    q('#rpCount').textContent = `${cur.i} / ${last}수`;
    q('#rpBar').style.width = `${last ? (cur.i / last) * 100 : 100}%`;
    q('#rpEnd').classList.toggle('off', !atEnd);
    q<HTMLButtonElement>('#rpFirst').disabled = q<HTMLButtonElement>('#rpPrev').disabled = cur.i === 0;
    q<HTMLButtonElement>('#rpNext').disabled = q<HTMLButtonElement>('#rpLast').disabled = atEnd;
    const play = q<HTMLButtonElement>('#rpPlay');
    play.disabled = last === 0;
    if (shownPlaying !== cur.playing) {
      shownPlaying = cur.playing;
      play.innerHTML = cur.playing ? ICON.pause : ICON.play;
      const label = cur.playing ? '멈춤' : '자동 재생';
      play.setAttribute('aria-label', label);
      play.title = label;
      play.setAttribute('aria-pressed', String(cur.playing));
    }
    const speed = q('#rpSpeed');
    speed.textContent = `${cur.speed}×`;
    speed.setAttribute('aria-label', `재생 속도 ${cur.speed}배`);
  }

  /** 조작 하나: 자리를 옮기고 그린 뒤, 자동 재생 중이면 다음 걸음을 예약한다 */
  function step(a: Control) {
    if (stopped) return;
    if (!root.isConnected) return stop();
    const from = cur.i;
    cur = control(cur, last, a);
    clearTimeout(timer);
    if (a === 'speed') hooks.sfx?.('toggle');
    paint(from);
    if (cur.playing) timer = window.setTimeout(() => step('tick'), stepDelay(cur.speed));
  }

  const onKey = (e: KeyboardEvent) => {
    const a = KEYS[e.key];
    if (!a || e.altKey || e.ctrlKey || e.metaKey) return;
    // 버튼에 초점이 있을 때의 스페이스는 그 버튼이 받는다
    if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    step(a);
  };
  // 탭이 가려지면 자동 재생을 멈춘다 (돌아왔을 때 지나가 있지 않게)
  const onVis = () => {
    if (document.hidden && cur.playing) step('toggle');
  };
  function stop() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(shakeTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
  }

  const wire = (id: string, a: Control) => q(`#${id}`).addEventListener('click', () => step(a));
  wire('rpFirst', 'first');
  wire('rpPrev', 'prev');
  wire('rpPlay', 'toggle');
  wire('rpNext', 'next');
  wire('rpLast', 'end');
  wire('rpSpeed', 'speed');
  q('#rpExit').addEventListener('click', () => {
    stop();
    hooks.onExit();
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);

  paint(null);
  // 빈 판을 잠깐 보여 준 뒤 첫 수부터
  if (cur.playing) timer = window.setTimeout(() => step('tick'), Math.min(700, stepDelay(cur.speed)));
  return stop;
}
