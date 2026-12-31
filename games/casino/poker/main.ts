/** 세븐포커 화면: 나는 아래, 다른 사람은 왼쪽·위·오른쪽. 4장 받고 1장 버리고 1장 공개 → 4~6구 공개, 7구 히든 */
import { POKER_MANUAL } from '../../lib/manuals.ts';
import { fullHouseCutin, handFxLevel, pokerHint, pokerStory, pokerWeak, potRealWinners, potRefundOf, potRefundOnly, sidePotCount } from '../../lib/extras.ts';
import { FX } from '../../lib/fx.ts';
import { bootGame, esc, sfx, type GameUI, type TableCtx } from '../../lib/shell.ts';
import { chipStack, shortChips, clamp, drawTable, label, nameTag, playingCard, sweepTable, tc, theme, viewSize } from '../../lib/cards.ts';
import type { PokerPrivate, PokerPublic } from '../../../supabase/functions/_shared/poker.ts';
import { pokerRoundStart, rewindPoker } from '../../../supabase/functions/_shared/poker-rewind.ts';

type Ctx = TableCtx<PokerPublic, PokerPrivate>;

const BET: Record<string, string> = { check: '체크', bbing: '삥', call: '콜', ddadang: '따당', half: '하프', die: '다이' };
/** 단계 이름 (phase로 정한다: choose / bet4~bet7 / done) */
const ROUND = (phase: string) => (phase === 'choose' ? '카드 고르기' : phase === 'bet7' ? '7구 (히든)' : /^bet\d$/.test(phase) ? `${phase.slice(3)}구` : '결과');

/** 선택 단계: 버릴 카드 → 공개할 카드 */
let discard: string | null = null;
/** 버리는 연출을 이미 보여 준 카드 */
let thrownShown: string | null = null;
/** 서버에 보낸 고르기 (답이 올 때까지 화면을 그대로 유지) */
let sent: { discard: string; open: string } | null = null;
let roundKey = '';
/** 카드 더미 자리 (판 정리 때 카드를 이리로 모은다) */
let deckPos = { x: 0, y: 0 };
/** 마지막으로 그린 공개 상태 (한 동작씩 되돌려 보여 줄 때 기준) */
let lastPub: PokerPublic | null = null;
/** 말풍선용 짧은 이름 ('AI 어흥이' → '어흥이') */
const short = (n: string) => n.replace(/^AI /, '');

/** 이 자리가 받은 것이 아무도 못 받은 베팅을 돌려받은 것(refund 팟)뿐인가 (재생 중이면 재생해 가는 판 결과로 가른다: 중간 화면의 pub 은 결과가 비어 있다) */
const refunded = (t: Ctx, seat: number) => potRefundOnly(seat, (t.pubNext ?? t.pub)?.summary);

// ── 판 요약 한 줄용 사건 기록: 공개 상태에는 최근 사건만 실리므로 판 동안 모아 둔다 ──
type Ev = PokerPublic['events'][number];
const evLog = new Map<number, Ev>();
let evKey = '';
function noteEvents(t: Ctx) {
  const evs = t.pub?.events ?? [];
  const key = `${t.room.id}:${t.room.round_no}`;
  // 방·판이 바뀌었거나, 같은 번호에 다른 사건이 왔으면(새 판의 사건 번호는 1부터 다시 센다) 새로 모은다
  if (key !== evKey || evs.some((e) => evLog.has(e.id) && evLog.get(e.id)!.t !== e.t)) evLog.clear();
  evKey = key;
  for (const e of evs) evLog.set(e.id, e);
}


const ui: GameUI<PokerPublic, PokerPrivate> = {
  game: 'poker',
  // 자동 시작 스위치 (결과 창 3초 → 판 정리 → 자동 레디)
  autoStart: true,
  title: '세븐포커',
  manual: POKER_MANUAL,
  // 배경음: 7구(히든) 마지막 베팅 동안 긴장 곡.
  // 'showdown' 은 보지 않는다 — 엔진의 showdown() 이 같은 처리 안에서 finish() 로 곧장 'done' 까지 가서 밖에 나오는 상태에는 없다.
  // 끝난 판(result 있음)은 셸이 긴장 곡을 묻지 않는다
  bgmBoss: (pub) => pub.phase === 'bet7',
  icon: '♠️',
  // 카드는 한 장씩 차례로 (lib/fx.ts)
  dealGap: FX.DEAL_GAP,
  back: '',
  backLabel: '해피월드 카지노',
  felt: () => theme().COLOR.skyMid,

  draw(t: Ctx) {
    const { scene } = t;
    const { W, H } = viewSize(scene);
    const p = t.pub;
    lastPub = p;
    noteEvents(t);
    drawTable(scene, 'poker');
    const portrait = H > W * 1.15 || W < 520;
    // 내 카드 크기: 화면 비율에 맞춰 (7장이 한 줄에 들어오게). 다른 사람은 0.6배
    // (낮은 화면에서는 위 줄 이름패와 내 카드 사이에 판돈이 들어갈 틈이 남게 조금 작게)
    const cw = clamp(Math.min(W / 5.8, H / 5.2), 40, 118);
    const nOpp = Math.max(1, (p?.seats.length ?? 4) - 1);
    const oc = portrait ? Math.min(cw * 0.6, W / nOpp / 3.9) : cw * 0.6;
    const chip = clamp(cw * 0.22, 13, 22);
    const midFs = clamp(cw * 0.18, 12, 18);
    // 자리 높이: 판돈 자리를 정하려고 먼저 잰다
    const myY = H - cw * 0.71 - Math.max(46, cw * 0.55);
    // 내 카드 윗변 (올린 카드 기준)
    const myTop = myY - cw * 0.87;
    const kOpp = clamp(cw / 100, 0.75, 1);
    const topY = oc * 0.71 + (portrait ? 16 : 24);
    // 위쪽 자리 이름패 아랫변 (카드 아래 이름패 + 아래 두께)
    const topTagBottom = topY + oc * 0.71 + 44 * kOpp + 3;
    // 판돈 칩 묶음의 위 (칩 더미) · 아래 ('판돈' 글자) 크기
    const potN = p && p.pot >= 10000 ? 4 : p && p.pot >= 1000 ? 3 : 2;
    const potUp = chip * (1 + 0.3 * (potN - 1)) + 2;
    const potDown = chip * 2.3 + 6;
    // 낮은 가로 화면: 위 자리 이름패와 내 카드 사이에 판돈이 들어갈 틈이 없으면 위 자리 이름패를 카드 오른쪽에 붙인다
    const topSide = !portrait && topTagBottom + potUp + potDown > myTop;
    const topBottom = topSide ? topY + Math.max(oc * 0.71, oc * 0.3 + 20 * kOpp + 3) : topTagBottom;
    // 판돈: 위 자리 이름패 아래 · 내 카드 위 (둘 다 안 되면 이름패를 피한다)
    const center = { x: W / 2, y: Math.max(topBottom + potUp, Math.min(H * (portrait ? 0.42 : 0.36), myTop - potDown)) };
    const deck = { x: center.x + cw * 1.15, y: center.y };
    deckPos = deck;
    for (let i = 0; i < 3; i++) playingCard(scene, deck.x + i * 2, deck.y - i * 2, null, oc);
    if (!p) {
      label(scene, W / 2, H / 2, '모두 레디하면 시작해요', clamp(cw * 0.3, 18, 30));
      return;
    }
    // 가운데 판돈
    const potX = center.x - cw * 0.15;
    const potStack = chipStack(scene, potX, center.y, p.pot, `판돈 ${t.fmt(p.pot)}`, chip);
    t.anchor('pot', potX, center.y);
    const midParts = [ROUND(p.phase), p.curBet ? `베팅 ${t.fmt(p.curBet)}` : '', sidePotCount(p.seats) ? `사이드 팟 ${sidePotCount(p.seats)}` : ''].filter(Boolean);
    const midY = center.y + chip * 2.3 + midFs;
    // 가운데 묶음(판돈 · 단계 글자)의 아랫변: 내 카드 위 힌트 · 족보 글자가 여기에 닿으면 이름패로 옮긴다
    let centerBottom = center.y + potDown;
    if (midY + midFs * 0.8 <= myTop) {
      label(scene, center.x, midY, midParts.join(' · '), midFs);
      centerBottom = midY + midFs * 0.8;
    } else {
      // 판돈 아래에 자리가 없다 (낮은 화면: 내 카드 밑에 숨는다) → 판돈 칩 · '판돈' 글자 왼쪽에 줄을 나눠서
      label(scene, potStack.getBounds().x - 8, center.y, midParts.join('\n'), midFs).setOrigin(1, 0.5).setAlign('right');
    }

    // 자리 배치: 내 자리가 아래 가운데
    const order = [...p.seats].sort((a, b) => a.seat - b.seat);
    const myIdx = Math.max(0, order.findIndex((s) => s.seat === t.mySeat));
    const side = Math.max(oc * 2.1, W * 0.16);
    // 가로: 왼쪽·위·오른쪽 / 세로: 위에 한 줄
    const spots: number[][] = portrait
      ? [[W / 2, myY], ...Array.from({ length: nOpp }, (_, j) => [(W * (j + 0.5)) / nOpp, topY])]
      : [
          [W / 2, myY],
          [side, H * 0.36],
          [W / 2, topY],
          [W - side, H * 0.36],
        ];
    const shown = new Map((p.showdown ?? []).map((h) => [h.seat, h]));
    order.forEach((s, i) => {
      const rel = (i - myIdx + order.length) % order.length;
      const [x, y] = spots[!portrait && order.length === 2 && rel === 1 ? 2 : rel];
      const me = s.seat === t.mySeat;
      const sd = shown.get(s.seat);
      let cards: (string | null)[];
      // 고르기를 보낸 뒤 (서버 답을 기다리는 동안): 버린 카드는 빼고 남은 3장만, 공개할 카드는 올려서 보여 준다
      if (me && roundKey !== `${t.room.id}:${t.room.round_no}`) {
        // 방·판이 바뀌면 지난 고르기 기록은 버린다
        roundKey = `${t.room.id}:${t.room.round_no}`;
        sent = null;
        discard = null;
        thrownShown = null;
      }
      // 내 패: 연출 재생 중에 먼저 온 새 패가 있으면 그것으로 (한 동작씩 보여 주는 중간 화면에서 내 카드가 빠지지 않게)
      const pv = me ? (t.privNext ?? t.priv) : null;
      const choosing = me && !sd && p.phase === 'choose' && !!pv?.choices.length;
      // 서버 답(고른 뒤의 내 패)이 왔으면 보낸 기록은 지운다
      if (me && sent && (!pv || !pv.choices.includes(sent.open))) sent = null;
      const gone = choosing ? (sent?.discard ?? discard) : null;
      // 고른 뒤 모두 고르기를 기다리는 중: 남긴 3장 (공개할 카드는 올려서)
      // (앞선 내 패에는 4구 카드까지 들어 있을 수 있다 → 고른 공개 카드 한 장만)
      const waitingOpen = me && !sd && !choosing && p.phase === 'choose' && pv ? pv.open.slice(0, 1) : [];
      if (sd) {
        // 쇼다운 카드는 [비공개 2 · 히든 · 공개 …] 순서로 온다 → 진행 중과 같은 자리(비공개 2 · 공개 · 히든)로 다시 세운다
        // (자리 번호 키로 그리므로 순서가 다르면 이미 보이던 공개 카드가 다른 카드로 뒤집힌다)
        const nHid = sd.cards.length - s.open.length;
        const tailIsOpen = nHid >= 0 && s.open.every((c, i) => sd.cards[nHid + i] === c);
        cards = tailIsOpen ? [...sd.cards.slice(0, Math.min(2, nHid)), ...s.open, ...sd.cards.slice(Math.min(2, nHid), nHid)] : sd.cards;
      }
      else if (me && pv) {
        if (choosing) cards = pv.choices.filter((c) => c !== gone);
        else if (p.phase === 'choose') cards = [...pv.hidden.slice(0, 2), ...pv.open.slice(0, 1)];
        else {
          // 새 패가 아직 안 왔으면 (고르기 직후의 중간 화면) 내가 보낸 고르기로 남은 2장을 안다
          // 시간 초과로 서버가 대신 골랐으면 무엇을 버렸는지 모른다 → 새 패가 올 때까지 내 카드는 그리지 않는다 (뒷면으로 그리면 한 번 더 받는 연출이 나온다)
          const hid: string[] | null = !pv.choices.length ? pv.hidden : sent ? pv.choices.filter((c) => c !== sent!.discard && c !== sent!.open) : null;
          // 히든(7구)은 공개 상태에서 받은 만큼만
          cards = hid ? [...hid.slice(0, 2), ...s.open, ...hid.slice(2, Math.max(2, s.hiddenCount))] : [];
        }
      }
      // 내 패가 아직 안 왔으면 그리지 않는다 (뒷면으로 먼저 받으면 패가 온 뒤 한 번 더 받는 연출이 나온다)
      else if (me && t.privWait) cards = [];
      else cards = [...Array(Math.min(2, s.hiddenCount)).fill(null), ...s.open, ...Array(Math.max(0, s.hiddenCount - 2)).fill(null)];
      const w = me ? cw : oc;
      const gap = w * (me ? 0.72 : 0.4);
      // 쇼다운: 족보를 이룬 5장(서버가 내려 준 best)은 살짝 올리고 나머지 2장은 흐리게
      const best = sd && sd.best.length === 5 ? new Set(sd.best) : null;
      // 카드 고르기 단계: 내 카드를 눌러서 버릴 카드 → 공개할 카드를 고른다 (아래 버튼과 같은 동작)
      // 카드를 다 받은 뒤에 고른다 (t.myTurn: 앞선 연출이 끝난 내 차례)
      const picking = choosing && !s.chosen && !t.busy && t.myTurn && !sent;
      // 버린 카드: 고른 순간 한 번 덱 쪽으로 날아가 사라진다 (남은 카드 중에서 공개할 카드를 고른다)
      if (choosing && gone && thrownShown !== gone) {
        thrownShown = gone;
        const from = t.lastPos(`pk:${gone}`) ?? { x, y };
        const fly = playingCard(scene, from.x, from.y, gone, w, {});
        fly.setDepth(20);
        sfx('fold');
        scene.tweens.add({ targets: fly, x: deck.x, y: deck.y, angle: -25, scale: 0.5, alpha: 0, duration: 420, ease: 'Cubic.easeIn', onComplete: () => fly.destroy() });
      }
      cards.forEach((c, ci) => {
        const isOpen = c !== null && s.open.includes(c);
        const cx = x + (ci - (cards.length - 1) / 2) * gap;
        const opening = (choosing && !!sent && c === sent.open) || (c !== null && waitingOpen.includes(c));
        const card = playingCard(scene, cx, y, c, w, {
          dim: s.folded || (!!best && !!c && !best.has(c)),
          lift: best ? !!c && best.has(c) : (me && !!c && !isOpen && p.phase !== 'choose') || picking || opening,
        });
        if (opening) label(scene, cx, y - w * 0.98, '공개', clamp(w * 0.22, 13, 20), tc('primary'));
        if (me && c) {
          // 내 카드는 카드마다 따라간다: 버리고 고른 뒤 남은 카드가 새 자리로 미끄러져 간다 (순번으로 따라가면 엉뚱한 카드가 뒤집힌다)
          // 제자리는 deal 전에 잰다 (deal은 날아오는 카드를 덱 자리로 옮겨 놓는다)
          const home = { x: card.x, y: card.y };
          const landAt = t.deal(card, `${s.seat}:c:${c}`, c, deck);
          t.track(card, `pk:${c}`, { at: home, still: landAt > 0 || (choosing && !gone), depth: 0 });
        } else t.deal(card, `${s.seat}:${ci}`, c, deck);
        if (picking && c) {
          card.setSize(w, w * 1.42).setInteractive({ useHandCursor: true });
          card.on('pointerdown', () => pickChoice(t, c));
        }
      });
      // 족보 이름은 화면의 카드와 내 패가 같은 때만 (중간 화면에서 아직 안 받은 카드까지 센 족보가 보이지 않게)
      const handNow = pv && !pv.choices.length && pv.hidden.length === s.hiddenCount && pv.open.length === s.open.length ? pv.hand : null;
      const mineHand = me && !sd && handNow && p.phase !== 'choose' ? `내 패 ${handNow}` : '';
      // 진행 중 내 패 옆 한 줄 힌트: 한 장만 더 오면 되는 족보 ('플러시까지 1장'). 화면의 카드와 내 패가 같은 때만
      const hint = me && !sd && !s.folded && handNow && pv && /^bet[4-6]$/.test(p.phase) ? pokerHint([...pv.hidden, ...pv.open]) : null;
      // 낮은 화면: 내 카드 위 힌트가 가운데 판돈 · 'N구 · 베팅' 글자와 겹친다 → 그때는 이름패 아랫줄에 붙인다
      const hintFs = clamp(w * 0.19, 12, 18);
      const hintY = y - w * 1.02;
      const hintInTag = !!hint && hintY - hintFs * 0.8 < centerBottom;
      const fs = clamp(w * (me ? 0.2 : 0.28), 12, 22);
      // 🏆 는 진짜 승자만 (돌려받기만 한 사람은 빼고)
      const won = p.winners.includes(s.seat) && !refunded(t, s.seat);
      // 쇼다운 족보: 카드 위 (내 자리는 판돈 글자와 겹치면 이름패 아랫줄에)
      const sdY = y - w * 0.92;
      const sdInTag = !!sd && me && sdY - fs * 0.7 < centerBottom;
      const handPart = sdInTag ? `${sd.hand}${won ? ' 🏆' : ''}` : mineHand || (s.openLabel ?? '');
      // 올인으로 낸 사람은 마지막 행동이 이미 '올인' 이다 ('올인 · 올인' 이 되지 않게)
      // AI 자리: 방에 이어 온 AI 돈에서 이번 판에 낸 만큼 뺀 값 (판 상태의 stackLeft; 판이 끝나면 정산된 shell seatBank) — 세로 화면에서는 위 이름패들이 겹치지 않게 다른 글이 없을 때만
      // 판이 끝나면 판을 시작할 때 돈(stackLeft + total)에 이번 판 결과를 더한 값 — 자리 줄(seatBank)은 정산 뒤 늦게 와서 잠깐 예전 돈으로 돌아가 보였다
      const settled = p.phase === 'done' && s.stackLeft !== null && p.summary ? s.stackLeft + s.total + (p.summary.deltas[s.seat] ?? 0) : null;
      const bank = t.seatBank(s.seat) === null ? null : s.stackLeft !== null && p.phase !== 'done' ? s.stackLeft : (settled ?? t.seatBank(s.seat));
      const sub = s.excluded ? '이번 판 쉼' : s.folded ? '다이' : ((parts) => (bank === null || (portrait && parts.length) ? parts : [...parts, `칩 ${shortChips(bank)}`]))([s.last, s.allIn && s.last !== '올인' ? '올인' : '', handPart, hintInTag ? `💡 ${hint}` : ''].filter(Boolean) as string[]).join(' · ');
      const k = me ? clamp(cw / 85, 0.85, 1.15) : kOpp;
      // 낮은 가로 화면의 위 자리: 이름패를 카드 오른쪽에 (판돈 자리를 비운다)
      const sideTag = topSide && !me && y === topY;
      const tagY = sideTag ? y + oc * 0.3 : y + w * 0.71 + 24 * k;
      const tagX = sideTag ? Math.min(x + ((cards.length - 1) / 2) * gap + w * 0.5 + 10 + 19 * k, W - 150 * k) : clamp(x - 52 * k, 26, W - 150 * k);
      nameTag(scene, tagX, tagY, t.seatName(s.seat), t.seatAvatar(s.seat), { turn: p.turn === s.seat, me, size: k, sub: sub || undefined });
      t.anchor(`seat:${s.seat}`, x, y - w * 0.72);
      // 위쪽 줄 자리: 한마디 말풍선이 카드를 가리지 않게 이름패 아래에 띄운다
      if (!me && (portrait || y < H * 0.3)) t.anchor(`seat-below:${s.seat}`, sideTag ? tagX + 40 * k : x, tagY + 22 * k);
      if (s.total) {
        // 낸 돈: 카드 오른쪽 위. 오른쪽 끝 자리에서 화면 밖으로 잘리면 안으로 들인다
        // (다른 사람은 마지막 카드의 오른쪽 — 카드 글자는 왼쪽 위라 가리지 않는다 / 내 자리는 카드 윗변 위로)
        const tt = label(scene, x + ((cards.length - 1) / 2) * gap + w * 0.62, y - w * 0.55, `${t.fmt(s.total)}`, fs * 0.85, tc('primary'));
        const inX = W - 18 - tt.width / 2;
        if (tt.x > inX) tt.setPosition(inX, me ? Math.max(tt.height / 2, y - w * 0.87 - tt.height * 0.4) : tt.y);
      }
      if (hint && !hintInTag) label(scene, x, hintY, `💡 ${hint}`, hintFs, tc('primary'));
      // (위 줄 자리: 화면 위로 잘리지 않게)
      if (sd && !sdInTag) label(scene, x, Math.max(sdY, fs * 0.75 + 2), `${sd.hand}${won ? ' 🏆' : ''}`, fs, won ? tc('primary') : tc('white'));
    });
  },

  controls(t: Ctx, el: HTMLElement) {
    const p = t.pub;
    if (!p || t.mySeat === null) return;
    const mine = p.seats.find((s) => s.seat === t.mySeat);
    if (p.phase === 'choose') {
      if (!mine || mine.chosen) {
        el.innerHTML = '<p class="msg">다른 사람이 카드를 고르는 중…</p>';
        discard = null;
        return;
      }
      // 내 패가 아직 안 왔다 (공개 상태가 먼저 도착)
      if (!t.priv?.choices.length) {
        el.innerHTML = '<p class="msg">카드를 나누는 중…</p>';
        discard = null;
        return;
      }
      if (sent) {
        el.innerHTML = '<p class="msg">카드를 골랐어요. 모두 고르면 공개해요…</p>';
        return;
      }
      if (!t.myTurn) {
        el.innerHTML = '<p class="msg">카드를 나누는 중…</p>';
        return;
      }
      const choices = t.priv.choices;
      if (discard && !choices.includes(discard)) discard = null;
      const step = discard ? '공개할 카드를 고르세요' : '버릴 카드를 고르세요';
      el.innerHTML = `<p class="msg">${step}</p><div class="row">${choices
        .filter((c) => c !== discard)
        .map((c) => `<button class="btn big" data-c="${c}" ${t.busy ? 'disabled' : ''}>${cardText(c)}</button>`)
        .join('')}${discard ? '<button class="btn" id="undo">다시 고르기</button>' : ''}</div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => pickChoice(t, b.dataset.c!)));
      el.querySelector('#undo')?.addEventListener('click', () => ((discard = null), (thrownShown = null), t.redraw()));
      return;
    }
    if (t.myTurn && p.turn === t.mySeat) {
      el.innerHTML = `<div class="row">${p.actions
        .map((a) => `<button class="btn big ${a.type === 'die' ? '' : a.type === 'call' || a.type === 'check' ? 'primary' : 'alt'}" data-a="${a.type}" ${t.busy ? 'disabled' : ''}>
          ${BET[a.type]}${a.amount ? ` ${t.fmt(a.amount)}` : ''}${a.allIn ? ' (올인)' : ''}</button>`)
        .join('')}</div><p class="msg">레이즈 ${p.raises}/${p.maxRaises} · 20초가 지나면 체크(안 되면 다이)</p>`;
      // 누른 순간 본 차례: 늦게 닿아 다음 카드 차례가 됐으면 서버가 거절한다
      const seen = { phase: p.phase, curBet: p.curBet };
      el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => void t.act({ type: b.dataset.a, ...seen })));
      return;
    }
    // 내 차례여도 앞선 연출(말풍선·카드 나누기)이 끝나기 전에는 버튼 대신 안내
    el.innerHTML = `<p class="msg">${p.turn === null ? (p.phase === 'done' ? '' : '카드를 나누는 중…') : p.turn === t.mySeat ? '진행 중이에요…' : `<span data-nobrand>${esc(t.seatName(p.turn))}</span> 차례…`}</p>`;
  },

  resultHtml(t: Ctx) {
    const r = t.pub?.summary;
    if (!r) return '<p>판이 끝났어요</p>';
    if (r.cancelled) return '<h3>판이 취소됐어요</h3><p>참가할 수 있는 사람이 2명보다 적었어요</p>';
    const names = new Map((t.pub?.seats ?? []).map((s) => [s.seat, s.name]));
    const real = potRealWinners(r);
    const rows = Object.entries(r.deltas)
      .map(([seat, d]) => {
        const n = Number(seat);
        const hand = r.hands[n]?.name ?? (r.winners.includes(n) && r.uncontested ? '무혈 승리' : '');
        return `<tr><td data-nobrand>${esc(names.get(n) ?? t.seatName(n))}${n === t.resultSeat ? ' (나)' : ''}${real.includes(n) ? ' 🏆' : ''}</td><td>${esc(hand)}</td><td class="${d > 0 ? 'plus' : d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${t.fmt(d)}</td></tr>`;
      })
      .join('');
    // 칩이 모자라 이번 판에서 빠진 자리는 deltas 에 없다 → 따로 보여 준다 (내 자리면 안내 한 줄)
    const excluded = (r.excluded ?? []).filter((n) => !(String(n) in r.deltas));
    const sat = excluded
      .map((n) => `<tr><td data-nobrand>${esc(names.get(n) ?? t.seatName(n))}${n === t.resultSeat ? ' (나)' : ''}</td><td>이번 판 쉼</td><td>${t.fmt(0)}</td></tr>`)
      .join('');
    const satMe = t.resultSeat !== null && excluded.includes(t.resultSeat) ? '<p>이번 판은 쉬었어요</p>' : '';
    // 판 요약 한 줄 ('어흥이의 하프에 2명 다이' · '7구 역전!'): 이번 판의 사건과 결과로 셈한다
    noteEvents(t);
    const w = r.winners[0];
    // 무혈 승리한 사람이 나일 때만 패를 안다 → 원페어 이하였으면 '뻥카'
    const bluff = r.uncontested && w !== undefined && w === t.resultSeat && !!t.priv && !t.priv.choices.length && pokerWeak([...t.priv.hidden, ...t.priv.open]);
    const story = pokerStory({
      events: [...evLog.values()].sort((a, b) => a.id - b.id),
      summary: r,
      showdown: t.pub?.showdown,
      nameOf: (n) => short(names.get(n) ?? t.seatName(n)),
      bluff,
    });
    return `<h3>♠️ 판 결과</h3>${story ? `<p class="story">${esc(story)}</p>` : ''}${satMe}<table>${rows}${sat}</table>`;
  },

  // 판 정리: 모든 카드를 더미로 차례로 모으고 (가까운 카드부터) 판돈 칩을 치운다
  cleanup(t: Ctx) {
    return sweepTable(t.scene, deckPos, { stagger: 40, onStart: (i) => i % 3 === 0 && sfx('deal', { volume: 0.5 }) });
  },

  // 한 동작씩: 내 카드 공개 → 다음 카드 → 다른 사람 베팅 순서로, 앞 동작의 카드 연출이 끝난 뒤에 다음 동작 (판 시작은 예전 방식)
  // (판 시작 묶음은 되돌리지 않는다 → null: 셸이 예전 방식으로 보여 준다)
  rewind: (next, events) => (pokerRoundStart(events) ? null : rewindPoker(next, events, lastPub)),
  // 쇼다운(패 공개 · 족보)은 받던 카드가 다 놓인 뒤에
  waitCards: (ev) => ev.t === 'showdown',

  // 서버 응답에 행동이 여러 개면 하나씩: 말풍선 + 칩 (AI는 0.8초 간격)
  replay(ev, t: Ctx) {
    // 모두 골랐다: 잠깐 알리고 나서 공개 카드를 뒤집는다
    if (ev.t === 'reveal') return { at: 'pot', text: '카드 공개!', sound: 'cutin', gap: 900 };
    if (typeof ev.seat !== 'number') return null;
    if (ev.t === 'choose') return { at: ev.seat, text: `${short(t.seatName(ev.seat))} 골랐어요`, sound: 'tick', gap: 450 };
    const who = short(t.seatName(ev.seat));
    const amount = typeof ev.amount === 'number' ? ev.amount : 0;
    switch (ev.t) {
      case 'ante':
        return { chips: { from: ev.seat, to: 'pot', amount }, gap: 140 };
      case 'check':
      case 'bbing':
      case 'call':
      case 'ddadang':
      case 'half':
        return { at: ev.seat, text: `${who} ${BET[ev.t]}!`, chips: amount ? { from: ev.seat, to: 'pot', amount } : undefined, sound: amount ? undefined : 'tick' };
      case 'die':
        return { at: ev.seat, text: `${who} 다이`, sound: 'fold' };
      case 'allin':
        return { at: ev.seat, text: `${who} 올인!`, gap: 500 };
      case 'win':
        // 아무도 못 받은 베팅(혼자 낸 몫, refund 팟)만 받았으면 이긴 것이 아니다: '돌려받음' 으로, 코인 소리 없이
        if (refunded(t, ev.seat)) return { at: ev.seat, text: `${who} 돌려받음 ${t.fmt(amount)}`, chips: { from: 'pot', to: ev.seat, amount }, gap: 900, after: true };
        {
          // 이기고 아무도 못 받은 베팅도 돌려받았으면 둘을 나눠 적는다
          const back = Math.min(amount, potRefundOf(ev.seat, (t.pubNext ?? t.pub)?.summary));
          const text = back > 0 ? `${who} +${t.fmt(amount - back)} · 돌려받음 ${t.fmt(back)}` : `${who} +${t.fmt(amount)}`;
          // 내가 이겼으면 칩이 닿을 때 별 · 색종이 (풀하우스 이상이면 한 단계 크게).
          // 이긴 판의 컷인('풀하우스!' · '대박 판돈!')이 뜨면 적어도 큰 승리로 — 컷인 쪽(cutinFx)은 'win' 에 이펙트를 내지 않아 한 번만 터진다
          const fx = ev.seat === t.mySeat ? winFx(handFxLevel((t.pubNext ?? t.pub)?.summary?.hands[ev.seat]?.name), !!ui.cutin?.(ev, t)) : undefined;
          return { at: ev.seat, text, chips: { from: 'pot', to: ev.seat, amount }, sound: 'coin', gap: 900, after: true, fx };
        }
      default:
        return null;
    }
  },

  // 컷인 이펙트 세기: 내 컷인만 (상대의 큰 족보는 컷인만, 올인은 아직 이긴 게 아니라 없음). 로열 · 스트레이트 플러시 = 잭팟, 그 밖 = 큰 승리
  // (족보 사건은 쇼다운에 남은 모든 자리에 나온다 → 실제로 이긴 판에서만.
  //  'win' 사건의 이펙트는 칩이 닿을 때 replay 의 fx 가 낸다 → 여기서는 없음: 같은 승리에 두 번 터지지 않게)
  cutinFx: (ev, t: Ctx) => {
    if (ev.t === 'allin' || ev.t === 'win' || ev.seat !== t.mySeat || t.mySeat === null) return null;
    const hand = ev.t === 'royal' || ev.t === 'straight_flush' || ev.t === 'four_kind';
    if (hand && (!(t.pubNext ?? t.pub)?.winners?.includes(t.mySeat) || refunded(t, t.mySeat))) return null;
    return ev.t === 'royal' || ev.t === 'straight_flush' ? 'jackpot' : 'big';
  },

  cutin(ev, t: Ctx) {
    if (ev.t === 'royal') return '로열 스트레이트 플러시!';
    if (ev.t === 'straight_flush') return '스트레이트 플러시!';
    if (ev.t === 'four_kind') return '포카드!';
    // 풀하우스로 이긴 판 (돌려받기만 한 자리는 빼고)
    if (ev.t === 'win' && typeof ev.seat === 'number' && !refunded(t, ev.seat)) {
      const fh = fullHouseCutin((t.pubNext ?? t.pub)?.summary?.hands[ev.seat]?.name);
      if (fh) return fh;
    }
    // 내가 스스로 건 올인만 (앤티만으로 칩이 다 들어간 올인은 빼고)
    if (ev.t === 'allin' && ev.seat === t.mySeat && Number(ev.amount) > (t.pub?.baseUnit ?? 0)) return '올인!';
    // 돌려받은 몫(refund 팟)은 뺀 딴 돈으로만 (돌려받기만 했으면 0)
    if (ev.t === 'win' && typeof ev.amount === 'number' && t.pub && ev.amount - (typeof ev.seat === 'number' ? potRefundOf(ev.seat, (t.pubNext ?? t.pub)?.summary) : 0) >= t.pub.baseUnit * 100) return '대박 판돈!';
    return null;
  },
};

/** 내 승리 이펙트 세기: 족보로 정한 세기, 컷인이 뜨는 승리면 적어도 큰 승리 */
function winFx(lvl: 'win' | 'big' | 'jackpot', cutin: boolean): 'win' | 'big' | 'jackpot' {
  return cutin && lvl === 'win' ? 'big' : lvl;
}

/** 카드 고르기: 첫 번째는 버릴 카드, 두 번째는 공개할 카드 (버린 카드를 다시 누르면 취소) */
function pickChoice(t: Ctx, c: string) {
  if (t.busy) return;
  if (!discard) {
    discard = c;
    thrownShown = null;
    t.redraw();
  } else if (c === discard) {
    discard = null;
    t.redraw();
  } else {
    const d = discard;
    discard = null;
    sent = { discard: d, open: c };
    sfx('flip');
    void t.act({ type: 'choose', discard: d, open: c }).then((ok) => {
      // 서버가 받지 않았으면 다시 고를 수 있게
      if (!ok) {
        sent = null;
        thrownShown = null;
        t.redraw();
      }
    });
  }
}

function cardText(c: string) {
  const sym: Record<string, string> = { S: '♠', D: '◆', H: '♥', C: '♣' };
  const r = c[0] === 'T' ? '10' : c.slice(0, -1);
  return `${r}${sym[c.slice(-1)] ?? ''}`;
}

void bootGame(ui);
