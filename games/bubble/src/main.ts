/**
 * 1단계 확인 화면: 규칙 엔진을 그대로 돌려 칸 · 요괴 · 거품을 네모로 그린다 (서버 · 로그인 없음).
 * 2단계에서 Phaser 화면 (src/scenes) 으로 바꾼다. 주소 ?region=3 으로 시작 지역, ?p=2 로 2인(2P 는 A D W S).
 */
import { BODY, BOSS_BODY, COLS, INPUT, LETTERS, LogWriter, ROWS, TILE, TPS, createGame, roundDef, step, type GameState } from './rules.ts';

const q = new URLSearchParams(location.search);
const region = Math.min(12, Math.max(1, Number(q.get('region')) || 1));
const two = q.get('p') === '2';
const canvas = document.getElementById('board') as HTMLCanvasElement;
const hud = document.getElementById('hud') as HTMLPreElement;
const ctx = canvas.getContext('2d')!;
const PX = canvas.width / (COLS * TILE);

const keys = new Set<string>();
addEventListener('keydown', (e) => { keys.add(e.code); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.code));
const bits = (l: string[], r: string[], j: string[], f: string[]) =>
  (l.some((k) => keys.has(k)) ? INPUT.LEFT : 0) | (r.some((k) => keys.has(k)) ? INPUT.RIGHT : 0) |
  (j.some((k) => keys.has(k)) ? INPUT.JUMP : 0) | (f.some((k) => keys.has(k)) ? INPUT.FIRE : 0);

const ENEMY_COLOR: Record<string, string> = { wisp: '#ff9f43', rock: '#8d6e63', ghost: '#b388ff', spring: '#26c6da', wing: '#f06292', fire: '#ff5252', bottle: '#9ccc65', laser: '#78909c', reaper: '#212121' };

function draw(s: GameState) {
  const def = roundDef(s.round);
  ctx.fillStyle = '#10203a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#4aa8ff';
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (def.rows[r][c] === '#') ctx.fillRect(c * TILE * PX, r * TILE * PX, TILE * PX, TILE * PX);
  const box = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x * PX, y * PX, w * PX, h * PX); };
  const circle = (x: number, y: number, color: string, stroke = false) => {
    ctx.beginPath(); ctx.arc((x + BODY / 2) * PX, (y + BODY / 2) * PX, (BODY / 2) * PX, 0, Math.PI * 2);
    if (stroke) { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); }
  };
  for (const it of s.items) box(it.x, it.y, BODY, BODY, it.kind === 'food' ? '#ffd54f' : '#ffffff');
  for (const e of s.enemies) box(e.x, e.y, BODY, BODY, e.angry && e.type !== 'reaper' ? '#ff1744' : ENEMY_COLOR[e.type]);
  if (s.boss) box(s.boss.x, s.boss.y, BOSS_BODY, BOSS_BODY, s.boss.flash ? '#fff' : '#d500f9');
  for (const b of s.bubbles) {
    if (b.kind === 'trap') { circle(b.x, b.y, ENEMY_COLOR[b.enemy ?? 'wisp']); circle(b.x, b.y, '#bff', true); }
    else if (b.kind === 'letter') { circle(b.x, b.y, '#fff59d'); ctx.fillStyle = '#000'; ctx.fillText(LETTERS[b.letter], (b.x + 150) * PX, (b.y + 330) * PX); }
    else circle(b.x, b.y, b.kind === 'water' ? '#4fc3f7' : b.kind === 'thunder' ? '#ffee58' : b.kind === 'fire' ? '#ff7043' : '#b2ebf2', b.kind === 'empty');
  }
  for (const o of s.shots) box(o.x, o.y, o.w, o.h, '#ff8a65');
  for (const w of s.waters) for (let i = 0; i < w.trail.length; i += 2) box(w.trail[i], w.trail[i + 1], BODY, BODY, 'rgba(79,195,247,.6)');
  for (const b of s.bolts) box(b.x, b.y + 192, BODY, 128, '#ffff00');
  for (const f of s.flames) box(f.x, f.y + (f.falling ? 0 : TILE), f.w, f.falling ? BODY : TILE, '#ff6d00');
  for (const p of s.players) if (p.mode === 'play' && (p.invuln === 0 || (s.tick >> 2) & 1)) box(p.x, p.y, BODY, BODY, p.idx ? '#69f0ae' : '#ffeb3b');
  hud.textContent = `라운드 ${s.round} (${def.region}지역) ${s.phase}${s.hurry ? ' 서둘러!' : ''}\n` +
    s.players.map((p) => `${p.idx + 1}P ${p.score}점 목숨 ${p.lives} 글자 ${LETTERS.filter((_, i) => p.letters & (1 << i)).join('')} ${p.mode}`).join('\n');
}

document.getElementById('startBtn')!.addEventListener('click', () => {
  document.getElementById('home')!.hidden = true;
  canvas.hidden = false;
  const s = createGame({ seed: Date.now() % 100000, startRegion: region, players: two ? [{ character: 'rat' }, { character: 'ox' }] : [{ character: 'rat' }] });
  const log = new LogWriter();
  let acc = 0;
  let last = performance.now();
  const frame = (now: number) => {
    acc += Math.min(250, now - last);
    last = now;
    while (acc >= 1000 / TPS) {
      acc -= 1000 / TPS;
      const inp = [bits(['ArrowLeft'], ['ArrowRight'], ['KeyX', 'ArrowUp'], ['KeyZ', 'Space']), bits(['KeyA'], ['KeyD'], ['KeyW'], ['KeyS'])];
      log.push(inp);
      step(s, inp);
    }
    draw(s);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});
