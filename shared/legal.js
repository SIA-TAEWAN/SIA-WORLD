// 이용약관 · 개인정보 처리방침 (legal/index.html).
//
// 본문은 운영자가 준 글만 넣는다: legal/terms.txt · legal/privacy.txt. 여기서 글을 지어내지 않는다.
// 글이 없는 문서(파일이 없거나 비어 있다)는 어디에도 링크를 달지 않는다 — 로비 · 로그인 화면은 legalDocs() 가 돌려준 것만 보여 준다.
//
// 글 쓰는 법 (legal/*.txt, UTF-8):
//   '# 제목'      큰 제목
//   '## 제목'     작은 제목
//   '- 항목'      목록 (이어진 줄끼리 한 목록)
//   빈 줄         문단을 나눈다. 빈 줄 없이 이어진 줄은 한 문단이고 줄바꿈은 그대로 보인다
// 그 밖의 글자는 쓴 그대로 나온다 (HTML 태그를 써도 글자로 보인다 — textContent 로만 넣는다).

/** @typedef {{ id: string, title: string }} LegalDoc */

/** @type {LegalDoc[]} */
export const LEGAL_DOCS = [
  { id: 'terms', title: '이용약관' },
  { id: 'privacy', title: '개인정보 처리방침' },
];

/** 이보다 짧은 글은 아직 없는 것으로 친다 (빈 파일 · 줄바꿈만 있는 파일 · 자리만 잡아 둔 한 줄) */
export const LEGAL_MIN_CHARS = 20;

/** 사이트 뿌리 (…/SIA-WORLD/): 이 모듈이 있는 shared/ 의 한 칸 위 */
const ROOT = new URL('../', import.meta.url);

/** @param {string} id */
export const legalHref = (id) => new URL(`legal/?doc=${encodeURIComponent(id)}`, ROOT).href;

/** @param {string | null | undefined} id */
export const legalDoc = (id) => LEGAL_DOCS.find((d) => d.id === id) ?? null;

/** @type {Map<string, Promise<string>>} */
const texts = new Map();

/**
 * 문서의 글. 없음 · 비어 있음 · 너무 짧음 · 실패 → '' (던지지 않는다)
 * @param {string} id
 * @returns {Promise<string>}
 */
export function loadLegalText(id) {
  if (!legalDoc(id)) return Promise.resolve('');
  let p = texts.get(id);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(new URL(`legal/${id}.txt`, ROOT), { cache: 'no-cache' });
        if (!res.ok) return '';
        // 없는 파일에 HTML(404 화면 · 다른 페이지)을 돌려주는 서버가 있다: 글 파일이 아니면 없는 것으로 친다
        const type = res.headers.get('content-type') ?? '';
        if (type && !/^text\/plain\b/i.test(type)) return '';
        const text = (await res.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
        return text.length >= LEGAL_MIN_CHARS ? text : '';
      } catch {
        return '';
      }
    })();
    texts.set(id, p);
  }
  return p;
}

/**
 * 글이 있는 문서만 (순서는 LEGAL_DOCS)
 * @returns {Promise<LegalDoc[]>}
 */
export async function legalDocs() {
  const has = await Promise.all(LEGAL_DOCS.map((d) => loadLegalText(d.id)));
  return LEGAL_DOCS.filter((_, i) => has[i] !== '');
}

/**
 * 글 → 묶음 목록 (순수 함수: 화면 없이 확인할 수 있다)
 * @param {string} text
 * @returns {({ t: 'h1' | 'h2' | 'p', text: string } | { t: 'ul', items: string[] })[]}
 */
export function parseLegalText(text) {
  /** @type {({ t: 'h1' | 'h2' | 'p', text: string } | { t: 'ul', items: string[] })[]} */
  const out = [];
  /** @type {string[]} */
  let para = [];
  /** @type {string[]} */
  let items = [];
  const flush = () => {
    if (para.length) out.push({ t: 'p', text: para.join('\n') });
    if (items.length) out.push({ t: 'ul', items });
    para = [];
    items = [];
  };
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = /^(#{1,2})\s+(.*\S)\s*$/.exec(line);
    if (h) {
      flush();
      out.push({ t: h[1].length === 1 ? 'h1' : 'h2', text: h[2] });
      continue;
    }
    const li = /^\s*-\s+(.*\S)\s*$/.exec(line);
    if (li) {
      if (para.length) flush();
      items.push(li[1]);
      continue;
    }
    if (items.length) flush();
    para.push(line.trim());
  }
  flush();
  return out;
}

/**
 * 글을 root 안에 그린다. 모든 글자는 textContent 로만 넣는다.
 * @param {HTMLElement} root
 * @param {string} text
 */
export function renderLegalText(root, text) {
  root.replaceChildren();
  for (const b of parseLegalText(text)) {
    if (b.t === 'ul') {
      const ul = document.createElement('ul');
      for (const it of b.items) {
        const li = document.createElement('li');
        li.textContent = it;
        ul.append(li);
      }
      root.append(ul);
    } else {
      const el = document.createElement(b.t === 'h1' ? 'h2' : b.t === 'h2' ? 'h3' : 'p');
      el.textContent = b.text;
      root.append(el);
    }
  }
}

/**
 * legal/index.html 이 부른다: 주소의 ?doc= 문서를 그린다 (없는 이름이면 글이 있는 첫 문서, 그것도 없으면 '준비 중').
 * @param {{ title: HTMLElement, body: HTMLElement, tabs: HTMLElement, empty: HTMLElement }} els
 */
export async function mountLegalPage(els) {
  const docs = await legalDocs();
  const asked = legalDoc(new URLSearchParams(location.search).get('doc'));
  const doc = (asked && docs.find((d) => d.id === asked.id)) || (asked ? null : docs[0] ?? null);
  // 위쪽 고르기: 글이 있는 문서가 둘 이상일 때만
  els.tabs.replaceChildren();
  if (docs.length > 1) {
    for (const d of docs) {
      const a = document.createElement('a');
      a.href = legalHref(d.id);
      a.textContent = d.title;
      if (doc && d.id === doc.id) a.setAttribute('aria-current', 'page');
      els.tabs.append(a);
    }
  }
  els.tabs.hidden = docs.length <= 1;
  const title = (doc ?? asked)?.title ?? '약관 · 정책';
  els.title.textContent = title;
  document.title = `${title} · HAPPY WORLD`;
  if (!doc) {
    els.body.replaceChildren();
    els.body.hidden = true;
    els.empty.hidden = false;
    return;
  }
  els.empty.hidden = true;
  els.body.hidden = false;
  renderLegalText(els.body, await loadLegalText(doc.id));
}

/**
 * 글이 있는 문서의 링크를 el 안에 단다. 하나도 없으면 아무것도 달지 않고 el 을 숨긴 채 둔다.
 * @param {HTMLElement | null} el
 * @returns {Promise<number>} 단 링크 수
 */
export async function mountLegalLinks(el) {
  if (!el) return 0;
  const docs = await legalDocs();
  el.replaceChildren();
  for (const d of docs) {
    const a = document.createElement('a');
    a.href = legalHref(d.id);
    a.textContent = d.title;
    el.append(a);
  }
  el.hidden = docs.length === 0;
  return docs.length;
}
