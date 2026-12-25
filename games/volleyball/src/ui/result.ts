import type { MatchResult, RecordOutcome } from '../match/game';
import { zodiacFaceUrl } from '../assets';
import { esc, leaveRoom, nav, screen, state } from './app';
import { aiSetup } from './menus';
import { sfx } from './sfx';
import { outcomeText } from '../net/aiRecord';
import { LOCKED_MSG, PVP_PER_DAY, limitCatTail } from '../game/unlock';
import { highlightView } from '../game/highlight';
import { bubble, emoteChips, emoteHub, wireChips } from './emote';
import { fillH2h } from './h2h';
import { mis, missionsAfterMatch, paintResultMissions } from './missions';
import { LOCAL_MODE } from '../net/api';

/**
 * 결과 화면: 승/패, 점수, 하이라이트(최장 랠리·최고 가속·내 터치), 이모티콘, [다시하기] · [로비로].
 * - AI전은 'AI 대전'으로 표시하고 전적 반영 결과를 한 줄로 알린다. 다시하기를 누르면 바로 새 경기.
 * - 온라인: 두 사람 모두 다시하기를 누르면 같은 방에서 바로 재경기. 상대가 나가면 남은 사람은 그 방의 대기 상태로.
 */
export function showResult(result: MatchResult) {
  const { setup, score, winner, reason, leaver } = result;
  const me = setup.mySide;
  /** 내가 나간(끊긴) 경기: 남은 사람이 AI와 마무리한다 → 나는 패배 */
  const iLeft = reason === 'leave' && leaver === me;
  /** 빠지긴 했지만 서버에 '내가 나갔다'를 알리지 않았다: 패배가 아니라 서버 확인(두 기기 기록 · 무효)으로 정해진다 */
  const unsure = iLeft && result.leftUnconfirmed === true;
  /** 상대가 나가서 AI와 마무리한 경기 */
  const vsAi = reason === 'leave' && leaver !== undefined && leaver !== me;
  /** 상대가 나간 경기는 남은 사람의 승리 (AI와 마무리한 점수와 상관없이. 나간 사람이 그것을 서버에 알리면 기록된다) */
  const won = !iLeft && (vsAi || winner === me);
  const online = setup.mode === 'online';
  const room = online ? state.room : null;
  let off: (() => void) | null = null;
  const row = (s: 0 | 1) => {
    const f = setup.fighters[s];
    const ai = reason === 'leave' && leaver === s && !iLeft;
    const w = iLeft ? s !== me : vsAi ? s === me : s === winner;
    return `<div class="vs-side s${s} ${w && !unsure ? 'win' : ''}"><div class="emo-say" id="say${s}"></div><img class="av" src="${zodiacFaceUrl(f.char)}" alt="" />
      <span class="nm" data-nobrand>${ai ? '<i class="ai-tag">AI</i>' : ''}${esc(f.name)}</span><span class="wl">${unsure ? '' : w ? '승' : '패'}</span></div>`;
  };
  const note = !online
    ? won
      ? 'AI 대전은 도중에 나가면 패배로 기록돼요'
      : '💡 공 바로 밑보다 살짝 뒤(내 벽 쪽)에 서서 받으면 네트를 잘 넘어가요'
    : unsure
      ? '상대 기기에서 AI가 내 자리를 이어받았어요 · 결과는 서버 확인으로 정해져요'
      : iLeft
      ? '연결이 끊겨 AI가 대신했어요'
      : vsAi
        ? '상대가 나가서 AI와 마무리했어요 · 이 경기는 승리로 기록돼요'
        : '';
  const hv = result.highlight ? highlightView(result.highlight, me) : null;
  const hl = hv
    ? `<div class="hl" aria-label="하이라이트"><div><small>최장 랠리</small><b>${hv.rally}</b></div><div><small>최고 가속</small><b>${hv.speed}</b></div><div><small>내 터치</small><b>${hv.touches}</b></div></div>`
    : '';
  let offEmote: (() => void) | null = null;
  const root = screen(
    `<div class="result-card ${won ? 'won' : 'lost'}">
      <h2>🏐 경기 결과</h2>
      ${online ? '' : '<p class="kind"><span class="tag">AI 대전</span></p>'}
      <p class="verdict">${won ? '승리!' : unsure ? '경기에서 빠졌어요' : '패배…'}</p>
      <div class="vs">${row(0)}<div class="vs-score"><b>${score[0]}</b><i>:</i><b>${score[1]}</b></div>${row(1)}</div>
      ${hl}
      <p class="soft note" id="note">${note}</p>
      <p class="soft note" id="rec">${online || result.aiRecord ? '기록 확인 중…' : ''}</p>
      <p class="h2h" id="h2h"></p>
      <p class="again-st" id="again-st"></p>
      <div class="actions"><button class="btn" id="exit">로비로</button><button class="btn primary" id="again">다시하기 ▶</button></div>
      <div class="emo-row" id="emo">${emoteChips()}</div>
      <!-- 미션 카드는 버튼 아래: 작은 화면에서 카드가 버튼을 화면 밖으로 밀지 않게 -->
      <div id="missions"></div>
    </div><div class="cheer" id="cheer"></div>`,
    'result',
    won ? 'win' : 'lose',
    () => {
      off?.();
      offEmote?.();
    },
  );
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  sfx(won ? 'win' : 'lose', { delay: 150 });
  if (won) confetti($('#cheer'));
  // 점수 · 하이라이트 숫자가 0에서 올라간다
  root.querySelectorAll<HTMLElement>('.vs-score b').forEach((el) => countUp(el, 500, 250));
  root.querySelectorAll<HTMLElement>('.hl b').forEach((el, i) => countUp(el, 700, 450 + i * 120));

  // 이모티콘: 얼굴 위 말풍선. 온라인은 상대에게도 보낸다 (방에서 나갔으면 내 쪽에만).
  // 한쪽이 나가 AI 가 마무리한 경기(내가 끊겼든 상대가 나갔든)는 주고받지 않는다: 상대 칸은 AI 이거나, 이미 다른 경기를 보고 있다
  const says = [bubble($('#say0')), bubble($('#say1'))] as const;
  const hub = emoteHub({ link: reason === 'leave' ? null : room, myId: state.user.id, oppId: setup.fighters[me === 0 ? 1 : 0].id, mySide: me, show: (s, text) => says[s].say(text) });
  // 결과 카드는 낮은 화면에서 스크롤된다 → 누른 순간이 아니라 눌렀다 뗀 것(click)만 보낸다
  const chips = wireChips($('#emo'), hub, undefined, 'click');
  offEmote = () => {
    chips.dispose();
    hub.dispose();
    says.forEach((b) => b.clear());
  };

  // 🎯 오늘의 미션: 서버가 이 경기를 기록했으면(AI 대전 saved · 온라인 saved, 나간 사람 빼고) 다시 읽어 경기 전 값과 비교한다.
  // 테스트 모드는 끝까지 한 경기를 이 기기에 더한다. 기록되지 않은 경기는 오늘 진행 그대로
  const misBase = mis.today();
  const showMissions = (recorded: boolean) =>
    void missionsAfterMatch(misBase, recorded && !iLeft, score[me], score[me === 0 ? 1 : 0], won).then((v) => paintResultMissions($('#missions'), v));

  if (!online) {
    // AI 대전: 전적 +1 · 해피코인 / 하루 한도 / 기록 실패
    const line = $('#rec');
    void (result.aiRecord ?? Promise.resolve({ state: 'none' as const })).then((o) => {
      if (line.isConnected && result.aiRecord) line.textContent = outcomeText(o);
      showMissions(LOCAL_MODE ? reason === 'normal' : o.state === 'saved');
    });
    $('#again').addEventListener('click', () => {
      sfx('click');
      // AI 대전: 같은 캐릭터로 바로 다시 (상대는 새로 뽑는다)
      nav.match(aiSetup(setup.fighters[me].char));
    });
    $('#exit').addEventListener('click', () => {
      sfx('click');
      nav.lobby();
    });
    return;
  }

  // 내 전적 한 줄 (서버에 결과를 올린 뒤)
  const rec = $('#rec');
  const total = (w?: number, l?: number) => (w === undefined || l === undefined ? '' : `내 전적 <b>${w}승 ${l}패</b>`);
  void (result.record ?? Promise.resolve<RecordOutcome>({ state: 'none' })).then((o) => {
    if (!rec.isConnected) return;
    showMissions(LOCAL_MODE ? reason === 'normal' || vsAi : o.state === 'saved');
    if (o.state === 'saved') rec.innerHTML = total(o.wins, o.losses) || '기록했어요';
    else if (o.state === 'void') rec.innerHTML = `서버에서 경기를 확인하지 못해 기록되지 않았어요${total(o.wins, o.losses) ? ` · ${total(o.wins, o.losses)}` : ''}`;
    else if (o.state === 'waiting') rec.textContent = vsAi ? '상대가 돌아오지 않으면 경기 시작 30분쯤 뒤 승리로 기록돼요 · 로비에 들어오면 확인해요' : '상대 기기의 기록을 기다리는 중이에요 · 확인되면 기록돼요';
    else if (o.state === 'failed') rec.textContent = '기록을 올리지 못했어요';
    else if (o.state === 'left') rec.textContent = '';
    else if (o.state === 'limit') rec.textContent = `오늘 이 상대와는 ${PVP_PER_DAY}판을 채워서 기록되지 않아요${limitCatTail()}`;
    else if (o.state === 'locked') rec.textContent = LOCKED_MSG;
    else rec.textContent = '테스트 모드라 기록되지 않아요';
    // 맞대결 전적: 이 경기가 기록된 뒤에만 읽는다 (방금 경기까지 센 숫자). 기록되지 않은 경기(실패·무효·하루 한도·잠김)에는
    // 방금 경기가 빠진 숫자라 보이지 않는다. 내가 끊긴 경기도 아직 확정 전이라 보이지 않는다
    const opp = setup.fighters[me === 0 ? 1 : 0];
    if (o.state === 'saved' && !iLeft && opp.id) void fillH2h($('#h2h'), { id: opp.id, name: opp.name }, false);
  });

  // ---------- 온라인: 다시하기 = 이 방에서 레디. 둘 다 누르면 방장이 바로 시작을 알린다 ----------
  const btn = $<HTMLButtonElement>('#again');
  const st = $('#again-st');
  const paint = () => {
    if (!room || state.room !== room) {
      st.textContent = '';
      btn.textContent = '로비로 ▶';
      return;
    }
    const opp = room.opponent();
    if (reason === 'leave') {
      // AI와 마무리한(또는 내가 끊겼던) 경기: 바로 재경기할 상대가 없다 → 다시하기 대신 게임방으로
      st.textContent = '';
      btn.textContent = '게임방으로 ▶';
      btn.classList.add('primary');
      return;
    }
    if (!opp) {
      // 상대가 나갔다: 남은 사람은 이 방에서 다음 상대를 기다릴 수 있다
      st.textContent = '상대가 방에서 나갔어요';
      st.className = 'again-st';
      btn.textContent = '게임방으로 ▶';
      btn.classList.add('primary');
      return;
    }
    btn.textContent = room.ready ? '다시하기 취소' : '다시하기 ▶';
    btn.classList.toggle('primary', !room.ready);
    st.className = `again-st ${opp.ready ? 'on' : ''}`;
    st.textContent = opp.ready
      ? room.ready
        ? '곧 시작해요!'
        : `${opp.name} 님이 다시하기를 눌렀어요!`
      : room.ready
        ? `${opp.name} 님을 기다리는 중…`
        : '둘 다 다시하기를 누르면 바로 시작해요';
  };
  if (room) off = room.onChange(paint);
  paint();
  btn.addEventListener('click', () => {
    if (!room || state.room !== room) {
      sfx('click');
      return nav.lobby();
    }
    if (reason === 'leave' || !room.opponent()) {
      sfx('click');
      if (room.ready) room.setReady(false);
      return nav.waiting();
    }
    sfx(room.ready ? 'click' : 'toggle');
    room.setReady(!room.ready);
  });
  $('#exit').addEventListener('click', () => {
    sfx('click');
    leaveRoom();
    nav.lobby();
  });
}

/** 글 안의 첫 숫자를 0에서 그 값까지 올린다 (앞뒤 글자 · 소수 자리는 그대로). 움직임 줄이기 설정이면 그대로 둔다 */
function countUp(el: HTMLElement, ms: number, delay: number) {
  const full = el.textContent ?? '';
  const m = /\d+(\.\d+)?/.exec(full);
  if (!m || !Number(m[0]) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const end = Number(m[0]);
  const dec = m[1] ? m[1].length - 1 : 0;
  const pre = full.slice(0, m.index);
  const post = full.slice(m.index + m[0].length);
  const put = (v: number) => (el.textContent = pre + v.toFixed(dec) + post);
  put(0);
  const t0 = performance.now() + delay;
  const step = (t: number) => {
    if (!el.isConnected) return;
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    if (k >= 1) {
      el.textContent = full;
      el.classList.add('landed');
      return;
    }
    put(end * (1 - (1 - k) ** 3));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** 색종이 (DESIGN.md: 승리 = 별·색종이) */
function confetti(box: HTMLElement) {
  const cols = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
  for (let i = 0; i < 36; i++) {
    const el = document.createElement('i');
    el.style.left = `${Math.random() * 100}%`;
    el.style.background = cols[i % cols.length];
    el.style.animationDelay = `${0.2 + Math.random() * 0.8}s`;
    el.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
    box.append(el);
  }
}
