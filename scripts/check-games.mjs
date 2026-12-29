// 새 게임을 넣을 때 빠뜨린 곳 찾기 (check-shared.sh — PR CI · 배포가 같이 돈다). 저장소 맨 위에서:
//   node scripts/check-games.mjs
// 게임 하나의 정보는 shared/games.js 의 GAMES 한 줄에 모은다 (id · 이름 · 주소 · 그림 · channels · tabs · plays).
// 그 줄로 만들 수 없는 것 — 묶음, 랭킹 창의 탭 그리기, game_open 행, E2E 시작 순서, 배경음 폴더, PWA 머리말, 게임 CLAUDE.md —
// 이 다 있는지를 여기서 본다. 빠진 것을 모두 모아 한 번에 알려 준다.
import fs from 'node:fs';

const read = (f) => fs.readFileSync(f, 'utf8');
/** `export const NAME = [ … ];` 를 꺼내 값으로 (games.js 는 Supabase 를 가져와서 Node 에서 그대로 import 할 수 없다) */
function listOf(src, name) {
  const from = src.indexOf(`export const ${name} = [`);
  const to = src.indexOf('\n];', from);
  if (from < 0 || to < 0) throw new Error(`shared/games.js 에서 ${name} 을 찾지 못했어요`);
  return new Function(`return ${src.slice(src.indexOf('[', from), to + 2)}`)();
}
/** `const NAME = { … };` 의 안쪽 글 (첫 번째 것) */
function blockOf(src, name, file) {
  const from = src.indexOf(`const ${name} = {`);
  if (from < 0) throw new Error(`${file} 에서 ${name} 을 찾지 못했어요`);
  let depth = 0;
  for (let i = src.indexOf('{', from); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(from, i + 1);
  }
  throw new Error(`${file} 의 ${name} 이 닫히지 않았어요`);
}
// `key: …` 또는 줄임꼴 `key,`
const hasKey = (block, key) => new RegExp(`(^|[\\s,{])${key}\\s*[:,}]`).test(block);

const gamesJs = read('shared/games.js');
const GAMES = listOf(gamesJs, 'GAMES');
const GROUPS = listOf(gamesJs, 'GROUPS');
const dialog = read('shared/ranking-dialog.js');
const TAB_INFO = blockOf(dialog, 'TAB_INFO', 'ranking-dialog.js');
const BOARDS = blockOf(dialog, 'BOARDS', 'ranking-dialog.js');
const SHOW = blockOf(dialog, 'SHOW', 'ranking-dialog.js');
const WALLET = blockOf(read('shared/wallet.js'), 'RANKINGS', 'wallet.js');
const e2e = read('e2e/tests/games.ts');
const bgmReadme = read('shared/audio/bgm/README.md');
const sql = fs.readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).map((f) => read(`supabase/migrations/${f}`)).join('\n');

/** 폴더 아래 .ts · .js 글 모두 (node_modules 빼고) */
function srcText(dir) {
  let out = '';
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = `${dir}/${e.name}`;
    if (e.isDirectory()) out += e.name === 'node_modules' ? '' : srcText(f);
    else if (/\.(ts|js)$/.test(e.name)) out += read(f) + '\n';
  }
  return out;
}
/** 그림 지키기(shared/gl-guard.js)를 따로 하는 게임 — 시아에이스는 자기 패키지 안에서 고친다 */
const GL_GUARD_OWN = new Set(['ace']);

const errors = [];
const ids = new Set();
const channels = new Map();
for (const g of GAMES) {
  const miss = (what) => errors.push(`${g.id} (${g.name}): ${what}`);
  if (ids.has(g.id)) miss('같은 id 가 두 번 있어요');
  ids.add(g.id);
  const dir = /^games\/([a-z0-9-]+)\/$/.exec(g.path ?? '')?.[1];
  if (!dir) { miss(`path 는 'games/<폴더>/' 모양이어야 해요`); continue; }
  if (typeof g.open !== 'boolean') miss('open (기본 오픈 여부)이 없어요');
  // 숨긴 게임 (hidden: 맞고 · 카지노 — 본 로비에는 없고 cards/ 페이지에서 한다). 묶음 · 탭 · E2E 등 나머지 등록은 다른 게임과 같이 본다
  if (g.hidden !== undefined && g.hidden !== true) miss('hidden 은 true 이거나 없어야 해요');
  if (!fs.existsSync(g.image ?? '')) miss(`로비 카드 그림이 없어요: ${g.image}`);

  // 묶음: 한 곳에만
  const inGroups = GROUPS.filter((c) => c.games.includes(g.id));
  if (inGroups.length !== 1) miss(`GROUPS 의 묶음 하나에 넣어 주세요 (지금 ${inGroups.length}곳)`);

  // 접속 인원 채널: 게임마다 다른 이름
  if (!Array.isArray(g.channels) || !g.channels.length) miss('channels (접속 인원 채널)이 없어요');
  for (const c of g.channels ?? []) {
    if (channels.has(c)) miss(`채널 '${c}' 을 ${channels.get(c)} 도 써요`);
    channels.set(c, g.id);
  }

  // 랭킹 탭: 이름 · 전체랭킹 판 · 그리기 (지갑 랭킹 탭은 wallet.js 의 RANKINGS 가 이름과 그리기를 맡는다)
  for (const tab of g.tabs ?? [g.id]) {
    const wallet = hasKey(WALLET, tab);
    if (!wallet && !hasKey(TAB_INFO, tab)) miss(`ranking-dialog.js 의 TAB_INFO 에 ${tab} 탭이 없어요`);
    if (!wallet && !hasKey(SHOW, tab)) miss(`ranking-dialog.js 의 SHOW 에 ${tab} 탭이 없어요`);
    if (!hasKey(BOARDS, tab)) miss(`ranking-dialog.js 의 BOARDS (전체랭킹)에 ${tab} 탭이 없어요`);
  }

  // 서버: game_open 행
  if (!sql.includes(`game_open:${g.id}`)) miss(`마이그레이션에 app_settings 의 'game_open:${g.id}' 행이 없어요`);

  // E2E 스모크 테스트 목록
  if (!new RegExp(`dir:\\s*'${dir}'`).test(e2e)) miss(`e2e/tests/games.ts 에 dir: '${dir}' 줄이 없어요`);

  // 배경음 폴더 + README 표
  if (!fs.existsSync(`shared/audio/bgm/${dir}`)) miss(`shared/audio/bgm/${dir}/ 폴더가 없어요 (.gitkeep 만 있어도 돼요)`);
  if (!new RegExp(`^\\| ${dir} \\|`, 'm').test(bgmReadme)) miss(`shared/audio/bgm/README.md 표에 ${dir} 줄이 없어요`);

  // 단독 패키지: 게임 CLAUDE.md · PWA 머리말 (맞고 · 카지노는 games/ 패키지 하나라 따로 본다)
  if (fs.existsSync(`games/${dir}/package.json`)) {
    if (!fs.existsSync(`games/${dir}/CLAUDE.md`)) miss(`games/${dir}/CLAUDE.md 가 없어요`);
    // 소스가 비공개 저장소에 있는 게임(release.json 만 있고 index.html 이 없다): 머리말은 완성본을 받을 때 본다 (scripts/fetch-build.mjs)
    if (fs.existsSync(`games/${dir}/release.json`) && !fs.existsSync(`games/${dir}/index.html`)) continue;
    const html = fs.existsSync(`games/${dir}/index.html`) ? read(`games/${dir}/index.html`) : '';
    if (!html.includes('shared/pwa.js') || !html.includes('manifest.webmanifest')) miss(`games/${dir}/index.html 에 PWA 머리말(manifest · shared/pwa.js)이 없어요`);
    // 백그라운드에서 지워진 그림 되살리기 (shared/gl-guard.js): Phaser 게임은 guardGl(game), Canvas 2D 게임은 main.ts 첫 줄에 canvas-guard.js
    if (!GL_GUARD_OWN.has(dir) && fs.existsSync(`games/${dir}/src`)) {
      const src = srcText(`games/${dir}/src`);
      if (/"phaser"\s*:/.test(read(`games/${dir}/package.json`))) {
        if (!/guardGl\(/.test(src)) miss(`Phaser 게임인데 new Phaser.Game 뒤에 guardGl(game) (shared/gl-guard.js) 이 없어요`);
      } else if (/getContext\(\s*['"]2d['"]/.test(src)) {
        const first = (fs.existsSync(`games/${dir}/src/main.ts`) ? read(`games/${dir}/src/main.ts`) : '').split('\n')[0];
        if (!first.includes('shared/canvas-guard.js')) miss(`Canvas 2D 게임인데 src/main.ts 첫 줄이 import '../../../shared/canvas-guard.js' 가 아니에요`);
      }
    }
  }
}

// 거꾸로: 묶음에 적힌 id · 패키지 폴더가 게임 목록에 있는지
for (const c of GROUPS) for (const id of c.games) if (!ids.has(id)) errors.push(`묶음 ${c.name}: 게임 목록에 없는 id '${id}'`);
const dirs = new Set(GAMES.map((g) => g.path.split('/')[1]));
for (const d of fs.readdirSync('games')) {
  if (fs.existsSync(`games/${d}/package.json`) && !dirs.has(d)) errors.push(`games/${d}: 패키지는 있는데 shared/games.js 의 GAMES 에 없어요`);
}

// 숨긴 게임이 있으면 카드 페이지가 있어야 한다 (그 게임들의 로비)
if (GAMES.some((g) => g.hidden) && !fs.existsSync('cards/index.html')) errors.push('숨긴 게임(hidden)이 있는데 cards/index.html 이 없어요');

if (errors.length) {
  console.error(`새 게임 등록에서 빠진 곳 ${errors.length}개:\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`게임 ${GAMES.length}개 등록 확인 (묶음 · 채널 · 랭킹 탭 · game_open · E2E · 배경음 · PWA · CLAUDE.md · 그림 지키기)`);
