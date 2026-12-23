// 화면에 보이는 게임 이름의 '시아'를 '해피'로: 시아집사 → 해피집사, 시아의탑 → 해피의탑 (auth.js 가 '해피'로 고정해 부른다. 예전에는 내 닉네임이었다).
// HAPPY WORLD · 해피월드 · 해피코인처럼 게임 이름이 아닌 것은 그대로 둔다 (games.js 의 게임 이름만 바꾼다).
// 로그인한 사용자를 알게 되면(auth.js getCurrentUser) 한 번 켠다. 그 뒤에 그려지는 화면도 MutationObserver 로 따라 바꾼다.
// 글자(텍스트 노드)와 문서 제목만 바꾼다 — 입력칸 · 그림 속 글자 · 캔버스에 그린 글자는 그대로.
import { GAMES } from './games.js';

const SUFFIXES = GAMES.map((g) => g.name)
  .filter((n) => n.startsWith('시아') && n.length > 2)
  .map((n) => n.slice(2))
  .sort((a, b) => b.length - a.length);
// 게임 이름은 한글뿐이라 정규식 특수 문자가 없다
const NAME_RE = new RegExp(`시아(${SUFFIXES.join('|')})`, 'g');

/** 게임 이름 하나를 닉네임 이름으로 ('시아집사', '얀별' → '얀별집사'). 닉네임이 없으면 그대로 */
export function brandText(text, nickname) {
  if (!nickname || typeof text !== 'string' || !text.includes('시아')) return text;
  return text.replace(NAME_RE, (_, rest) => nickname + rest);
}

let current = '';
let observer = null;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'NOSCRIPT']);

/** 우리가 바꿔 넣은 글자 (그 글자를 다시 바꾸지 않는다 — 닉네임이 '김시아' · '시아팡팡' 처럼 '시아'나 게임 이름을 품으면
 *  바꾼 글자에 또 게임 이름이 생겨, MutationObserver 가 끝없이 다시 바꾸며 탭이 멈췄다) */
const written = new WeakMap();
function fixNode(node) {
  const v = node.nodeValue;
  if (!v || !v.includes('시아') || written.get(node) === v) return;
  const p = node.parentNode;
  if (p && SKIP.has(p.nodeName)) return;
  // 다른 사람 닉네임처럼 바꾸면 안 되는 글자 (랭킹 · 접속 중 목록 · 자리 이름)
  if (p && p.nodeType === 1 && p.closest('[data-nobrand]')) return;
  const next = brandText(v, current);
  if (next !== v) {
    written.set(node, next);
    node.nodeValue = next;
  }
}
function fixTree(root) {
  if (root.nodeType === 3) return fixNode(root);
  if (root.nodeType !== 1 && root.nodeType !== 9) return;
  if (root.nodeType === 1 && SKIP.has(root.nodeName)) return;
  // 새로 붙은 조각 안에 '시아'가 한 글자도 없으면 걸을 것도 없다 (textContent 는 모든 글자를 합친 것이라 빠뜨리지 않는다 —
  // 화면을 자주 다시 그리는 게임에서 글자 노드를 하나씩 도는 비용을 줄인다)
  if (root.nodeType === 1 && !(root.textContent ?? '').includes('시아')) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) fixNode(n);
}

/** 지금 화면과 앞으로 그려지는 화면의 게임 이름을 닉네임 이름으로 바꾼다 (같은 닉네임이면 한 번만) */
export function applyNicknameBrand(nickname) {
  if (typeof document === 'undefined' || !nickname || nickname === current) return;
  current = nickname;
  fixTree(document);
  if (observer) return;
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') fixNode(m.target);
      else for (const n of m.addedNodes) fixTree(n);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
}
