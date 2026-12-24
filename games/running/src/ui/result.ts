import { formatTime, tierOfPlace, type RankedEntry } from '../game/ranking';
import { LOCAL_MODE } from '../net/api';
import { LOCKED_MSG } from '../game/unlock';
import { loadRankIcons, worldDailyRanking } from '../net/world';
import { DAILY_GAME, dailyLabel, dailyMs } from '../game/daily';
import { ghostDiffText, ghostTag, ghostWho } from '../game/ghost';
import { reactionLine, saveBestReaction } from '../game/reaction';
import { LATE_START, addFinish, adviceLines } from '../game/coach';
import type { RaceGame } from '../race/game';
import { zodiacFaceUrl } from '../assets';
import { esc, nav, screen, state, toast } from './app';
import { showRanking } from './menus';
import { sfx } from './sfx';
import { showOutdated } from './outdated';
import { fillResultMissions } from './missions';

/** 결과 화면: 오늘 내 순위(크게), 1~4등, 기록, 개인 최고 기록 갱신 여부, '다시 도전'(바로 다음 판) · '나가기' */
export function showResult(race: RaceGame, results: RankedEntry[]) {
  const me = race.mySlot;
  const mine = results.find((r) => r.slot === me);
  const raced = mine !== undefined;
  // 배지: 이번 판에 내가 한 일 (무결점 완주·부스트 싹쓸이·오뚝이). 실격한 판에는 없다
  const badges = raced && mine.status !== 'foul' ? race.badges(mine.status === 'finish') : [];
  // 고스트와 비교: "1위보다 0.42초 빨랐어요! 🎉" / "1위까지 0.42초" (내 1위 기록의 고스트면 '내 1위 기록').
  // 고스트가 그날 그 자리의 실제 기록과 같은지는 판 전 순위(race.dayBefore)로 본다 — 모르는 동안은 '1위 고스트'·'내 고스트'
  const gh = race.ghost;
  const ghostInfo = gh ? { me: gh.me, dayPlace: gh.dayPlace, nickname: gh.nickname, ms: gh.ghost.ms } : null;
  // 이겼는지도 화면에 보이는 0.01초 기록끼리 (문구가 '똑같아요'인데 이긴 색이 되지 않게)
  const beatGhost = !!gh && mine?.status === 'finish' && Math.floor(mine.timeMs! / 10) < Math.floor(gh.ghost.ms / 10);
  const ghostLine =
    gh && mine?.status === 'finish'
      ? `<p class="ghost-diff ${beatGhost ? 'win' : ''}" id="ghost-diff">👻 ${esc(ghostDiffText(mine.timeMs!, gh.ghost.ms, ghostWho(ghostInfo!, null), formatTime))}</p>`
      : '';
  // 출발 반응: 실격한 판에는 없다. 최고 반응(기기 저장, 운으로 본 0.10초 미만은 빼고)을 갱신했으면 '⚡ 반응 신기록'
  const react = raced && mine.status !== 'foul' ? race.reaction() : null;
  const reactBest = react ? saveBestReaction(state.user.id, react) : false;
  const reactHtml = react
    ? `<p class="react-line g-${react.grade.toLowerCase()}">${esc(reactionLine(react))}${reactBest && react.ms <= LATE_START * 1000 ? ' <span class="react-rec">⚡ 반응 신기록</span>' : ''}</p>`
    : '';
  // 달리기 실력 (규칙 2): 퍼펙트 수 · 최고 속도 단계 · 헛점프. 퍼펙트가 적으면 요령 한 줄
  const sk = raced && mine.status !== 'foul' ? race.skill() : null;
  const skillHtml = sk
    ? `<p class="react-line skill-line">⚡ 퍼펙트 ${sk.perfects}번 · 최고 속도 ${sk.maxCombo}단${sk.wastes ? ` · 헛점프 ${sk.wastes}번` : ''}${
        sk.perfects < 3 ? '<br><small>방해물 바로 앞에서 넘으면 퍼펙트! 이어질수록 빨라져요</small>' : ''
      }</p>`
    : '';
  // 왜 느렸나 (늦은 출발 · 넘어진 횟수와 잃은 시간 · 가장 많이 걸린 방해물 요령 · 미완주 이유)
  const why = raced ? adviceLines(mine.status, race.hits, react?.ms ?? null) : [];
  const whyHtml = why.length ? `<div class="why">${why.map((l) => `<p>${esc(l)}</p>`).join('')}</div>` : '';
  // 처음 온 사람 안내(실격 대신 '아직이에요' 등)는 완주한 판 수로 정한다
  if (raced && mine.status === 'finish') addFinish(state.user.id);
  const root = screen(
    `<div class="result-card">
      <h2>🏁 경기 결과</h2>
      <div class="daily-line" id="daily-line"><span class="tag">오늘의 도전</span><div id="daily-place"></div><div class="week-up" id="week-up" hidden></div></div>
      <p class="mine" id="mine">${
        !mine
          ? ''
          : mine.status === 'finish'
              ? `내 기록 <b id="my-time">${formatTime(mine.timeMs!)}</b>초 <span id="rec">${race.record ? '<span class="soft">기록 확인 중…</span>' : ''}</span>`
              : mine.status === 'foul'
                ? '실격! 출발! 이 뜬 뒤에 눌러요'
                : `미완주 (${Math.floor(mine.x)}m)`
      }</p>
      ${reactHtml}
      ${skillHtml}
      ${whyHtml}
      ${ghostLine}
      <div class="mis-box" id="mis-box"></div>
      ${
        badges.length
          ? `<ul class="badges" aria-label="이번 판 배지">${badges.map((b, i) => `<li class="badge" role="button" tabindex="0" data-desc="${esc(`${b.label}: ${b.desc}`)}" title="${esc(b.desc)}" style="animation-delay:${500 + i * 160}ms"><i aria-hidden="true">${b.icon}</i>${esc(b.label)}</li>`).join('')}</ul>`
          : ''
      }
      <div class="rows">${results
        .map((r, i) => {
          const p = race.roster[r.slot];
          const isMe = r.slot === me;
          const isGhost = p.role === 'ghost' && !!gh;
          const tm =
            r.status === 'finish'
              ? `<span class="tm">${formatTime(r.timeMs!)}초</span>`
              : r.status === 'foul'
                ? '<span class="tm foul">실격</span>'
                : `<span class="tm dnf">미완주 ${Math.floor(r.x)}m</span>`;
          return `<div class="rrow p${r.place} ${isMe ? 'me' : ''} ${isGhost ? 'ghost' : ''}" data-id="${esc(p.id ?? '')}" style="animation-delay:${200 + i * 260}ms"><span class="pl">${r.place}</span>
            <img class="av" src="${zodiacFaceUrl(p.char)}" alt="" /><span class="body"><span class="top"><span class="nm">${esc(isGhost ? gh!.nickname : p.name)}</span>${tm}</span>${
              isGhost ? `<small class="ghost-tag">👻 ${esc(ghostTag(ghostInfo!))}</small>` : ''
            }</span>${
              isMe ? `<span class="tier" data-uid="${esc(p.id ?? '')}"></span>` : isGhost ? `<span class="tier" data-place="${gh!.place ?? 0}"></span>` : ''
            }</div>`;
        })
        .join('')}</div>
      <div class="actions"><button class="btn" id="exit">나가기</button><button class="btn primary" id="again">다시 도전 ▶</button></div>
      <div class="sub"><button class="btn small" id="rank">🏆 랭킹</button></div>
    </div><div class="cheer" id="cheer"></div>`,
    'result',
    // 배경음: 완주하면 등수와 상관없이 승리 곡 (그날 1위 고스트와 같이 달려 1등이 어려워서), 실격·미완주는 패배 곡
    mine?.status === 'finish' ? 'win' : 'lose',
  );
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;

  // 배지를 누르면 무엇을 해서 받았는지 알려 준다 (터치 기기에서는 title 이 보이지 않는다)
  root.querySelectorAll<HTMLElement>('.badge[data-desc]').forEach((el) => {
    const say = () => toast(el.dataset.desc ?? '');
    el.addEventListener('click', say);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        say();
      }
    });
  });

  // 고스트 문구: 판 전 그날 순위를 받으면 '1위 고스트' → '1위' (고스트 기록이 그 자리의 실제 기록일 때만)
  // 고스트 줄의 꼬리표도 같은 순위로 ('내 고스트' → '내 1위 기록 고스트')
  if (ghostInfo && race.dayBefore) {
    const t = mine?.status === 'finish' ? mine.timeMs! : null;
    void race.dayBefore.then((rank) => {
      if (!rank) return;
      const el = root.querySelector('#ghost-diff');
      if (el && t !== null) el.textContent = `👻 ${ghostDiffText(t, gh!.ghost.ms, ghostWho(ghostInfo, rank), formatTime)}`;
      const tag = root.querySelector('.rrow.ghost .ghost-tag');
      if (tag) tag.textContent = `👻 ${ghostTag(ghostInfo, rank)}`;
    });
  }

  // 완주: 내 기록이 0 에서 올라가며 세어지고, 색종이가 조금 떨어진다 (개인 최고 · 오늘의 1위는 아래에서 더 많이)
  if (raced && mine.status === 'finish' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    confetti($('#cheer'), 14, 0.2);
    const el = root.querySelector<HTMLElement>('#my-time');
    const to = mine.timeMs!;
    const t0 = performance.now();
    const tick = (now: number) => {
      if (!el || !el.isConnected) return;
      const k = Math.min(1, (now - t0) / 800);
      el.textContent = formatTime(to * (1 - (1 - k) * (1 - k)));
      if (k < 1) requestAnimationFrame(tick);
      else el.textContent = formatTime(to);
    };
    tick(t0);
  }

  // 순위 발표 소리 (한 줄씩)
  results.forEach((_, i) => sfx('rankShow', { delay: 200 + i * 260, rate: 1.3 - i * 0.1 }));

  // 등급 아이콘 (해·달·별·구름): 내 줄에만, 내 역대 최고 기록 순위로 (1위 해 · 2위 달 · 3위 별 · 그 밖과 순위 없음은 구름).
  // AI 줄에는 없다. 이번 판으로 순위가 바뀌었을 수 있으니 내 기록이 서버에 올라간 뒤(race-finish) 다시 읽는다. 못 읽으면 구름
  // 고스트 줄: 그 사람의 역대 최고 기록 순위 (race_ghost_top 이 준 place) 그대로
  const paintTiers = async () => {
    const icons = await loadRankIcons();
    root.querySelectorAll<HTMLElement>('.tier[data-place]').forEach((el) => (el.innerHTML = icons.tierSvg(tierOfPlace(Number(el.dataset.place) || null), 26)));
    const els = [...root.querySelectorAll<HTMLElement>('.tier[data-uid]')];
    if (!els.length) return;
    await race.record?.catch(() => null);
    const places = (await state.api?.places(els.map((el) => el.dataset.uid ?? '')).catch(() => null)) ?? {};
    const myId = state.user.id;
    if (me >= 0 && race.roster[me]?.id === myId) state.place = places[myId] ?? null;
    els.forEach((el) => (el.innerHTML = icons.tierSvg(tierOfPlace(places[el.dataset.uid ?? '']), 26)));
  };
  void paintTiers().catch(() => undefined);

  // 개인 최고 기록 갱신 여부 (서버 race-finish 가 다시 달려 보고 남긴 결과. 그동안은 '기록 확인 중…')
  if (raced && mine.status === 'finish' && race.record) {
    void race.record.then((rec) => {
      // 탭을 연 뒤 새 규칙이 배포됐다: 결과 화면을 벗어났어도 새로고침 안내는 띄운다
      if (rec.outdated && !LOCAL_MODE) showOutdated();
      // 기기 값은 다른 기기에서 세운 더 빠른 기록을 모른다 — 로비에서 받아 둔 서버 값과 합친다
      const known = [rec.bestMs, state.best].filter((v): v is number => typeof v === 'number');
      const best = known.length ? Math.min(...known) : null;
      if (best !== null) state.best = best;
      const el = root.querySelector('#rec');
      if (!el) return;
      if (rec.improved) {
        el.innerHTML = '<span class="newrec">🎉 개인 최고 기록!</span>';
        sfx('newRecord', { delay: 900 });
        confetti($('#cheer'));
      } else el.innerHTML = best === null ? '' : `<span class="soft">최고 ${formatTime(best)}초</span>`;
      if (!rec.saved && !LOCAL_MODE && rec.outdated) {
        el.insertAdjacentHTML('beforeend', '<br/><span class="soft">새 버전이 나왔어요 — 새로고침해 주세요 (이번 판은 기록되지 않았어요)</span>');
      } else if (!rec.saved && !LOCAL_MODE) el.insertAdjacentHTML('beforeend', `<br/><span class="soft">${rec.locked ? LOCKED_MSG : rec.late ? '달린 시간이 서버 시계와 맞지 않아 기록이 인정되지 않았어요 (달리는 도중 화면을 가리거나 다른 앱으로 가면 그래요)' : '서버에 기록을 올리지 못했어요'}</span>`);
    });
  }

  // 🎯 오늘의 미션: 서버가 이 판을 더한 결과 (이번 판으로 깬 미션이 있으면 카드, 아니면 한 줄)
  if (race.missions) {
    void race.missions.then((v) => {
      const el = root.querySelector<HTMLElement>('#mis-box');
      fillResultMissions(el && el.isConnected ? el : null, v);
    }).catch(() => undefined);
  }

  // 오늘의 도전: 그날 기록에 넣은 뒤 오늘 순위를 보인다 (못 넣었거나 못 읽으면 줄을 숨긴다)
  {
    const line = $('#daily-line');
    const place = $('#daily-place');
    const hide = () => line.classList.add('hidden');
    if (!raced || mine.status !== 'finish') place.innerHTML = '<span class="soft">완주해야 오늘 기록이 남아요</span>';
    else if (LOCAL_MODE) place.innerHTML = '<span class="soft">테스트 모드에서는 순위가 남지 않아요</span>';
    else if (!race.dailySaved) hide();
    else {
      place.innerHTML = '<span class="soft">순위를 확인하는 중…</span>';
      void race.dailySaved
        .then(async (day) => {
          if (!day) {
            // 통신 실패(다시 해 봐도 안 됨)거나 서버가 받지 않았다
            place.innerHTML = '<span class="soft">오늘 기록을 올리지 못했어요</span>';
            return;
          }
          const r = await worldDailyRanking(DAILY_GAME, day);
          const ms = dailyMs(r?.mine);
          if (!r || !r.mine || ms === null) return hide();
          // 기록된 날이 서버의 오늘이 아니면(자정을 넘겨 도착) '오늘' 대신 날짜로
          const past = r.today !== day;
          const when = past ? dailyLabel(day) : '오늘';
          place.innerHTML = `<div class="dp-big">${when} <b>${Number(r.mine.place) || '-'}</b>위</div><div class="soft">${past ? '그날' : '오늘'} 내 최고 ${formatTime(ms)}초 · ${Number(r.total) || 1}명 중</div>`;
          // 고스트(다른 사람)를 이기고 서버 그날 순위가 1위가 됐으면: 👑 오늘의 1위!
          if (beatGhost && !gh!.me && !past && Number(r.mine.place) === 1) crownCut(root, race.ghostSaved);
        })
        .catch(hide);
    }
  }

  // 이번 주 순위: 판 전(경기 화면이 읽어 둔 것)과 오늘 기록이 들어간 뒤를 비교해 오르면 '이번 주 12위 ↑'. 못 읽으면 조용히 숨김
  if (!LOCAL_MODE && raced && mine.status === 'finish' && race.dailySaved && race.weekBefore && state.api) {
    const api = state.api;
    const before = race.weekBefore;
    void race.dailySaved
      .then(async (day) => {
        if (!day) return;
        const [b, a] = await Promise.all([before, api.weeklyPlace()]);
        if (b === undefined || a === undefined || a === null || (b !== null && a >= b)) return;
        const el = root.querySelector<HTMLElement>('#week-up');
        if (!el) return;
        el.innerHTML = `📈 이번 주 <b>${a}</b>위 ↑`;
        el.hidden = false;
      })
      .catch(() => undefined);
  }

  $('#again').addEventListener('click', () => {
    sfx('click');
    // 캐릭터를 다시 고르지 않고 바로 다음 판. 1위가 바뀌었을 수 있으니 고스트는 새로 읽는다
    state.ghostLoad = null;
    state.ghostAfter = race.ghostSaved;
    nav.run();
  });
  $('#exit').addEventListener('click', () => {
    sfx('click');
    state.ghostAfter = race.ghostSaved;
    nav.lobby();
  });
  $('#rank').addEventListener('click', () => void showRanking());
}

/** 👑 오늘의 1위! (고스트를 이기고 서버 그날 순위 1위를 확인한 뒤) */
function crownCut(root: HTMLElement, ghostSaved: Promise<boolean> | null) {
  // 제목 자리를 바꾼다 (낮은 화면에서도 카드 높이가 늘지 않게)
  const h2 = root.querySelector('.result-card h2');
  if (!h2 || h2.classList.contains('crown-cut')) return;
  h2.classList.add('crown-cut');
  h2.innerHTML = '<span aria-hidden="true">👑</span> 오늘의 1위!';
  sfx('newRecord');
  confetti(root.querySelector('#cheer') as HTMLElement);
  // '내 고스트가 달려요' 는 이번 판 고스트가 실제로 올라갔을 때만 (못 올렸으면 다음 판에도 예전 고스트·AI)
  void (ghostSaved ?? Promise.resolve(false))
    .catch(() => false)
    .then((saved) => toast(saved ? '👑 오늘의 1위가 되었어요! 다음 판부터 내 고스트가 달려요' : '👑 오늘의 1위가 되었어요!', 3200));
}

/** 색종이 (DESIGN.md: 승리 = 별·색종이) */
function confetti(box: HTMLElement, n = 36, delay = 0.9) {
  const cols = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.style.left = `${Math.random() * 100}%`;
    el.style.background = cols[i % cols.length];
    el.style.animationDelay = `${delay + Math.random() * 0.8}s`;
    el.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
    box.append(el);
  }
}
