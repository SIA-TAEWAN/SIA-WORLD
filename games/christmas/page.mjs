// 게임 빌드의 index.html 에서 우리 페이지에 필요한 것만 꺼내 끼운다: 스타일 · CSS 파일 · 본문. 게임 코드는 main.js 가 로그인 뒤에 불러온다.
export function makePage(template, gameHtml, mainJs) {
  const one = (re, what) => {
    const all = [...gameHtml.matchAll(re)];
    if (all.length !== 1) throw new Error(`게임의 index.html 에서 ${what} 을 하나 찾아야 하는데 ${all.length}개예요`);
    return all[0][1];
  };
  const js = one(/<script type="module"[^>]*\ssrc="\.\/(assets\/[\w.-]+\.js)"[^>]*><\/script>/g, '게임 코드');
  const css = one(/<link rel="stylesheet"[^>]*\shref="\.\/(assets\/[\w.-]+\.css)"[^>]*>/g, 'CSS');
  const style = one(/<style>([\s\S]*?)<\/style>/g, '스타일');
  const body = one(/<body>([\s\S]*?)<\/body>/g, '본문').replace(/<script[\s\S]*?<\/script>/g, '').trim();
  const put = (html, mark, text) => {
    if (html.split(mark).length !== 2) throw new Error(`index.html 에 ${mark} 가 하나 있어야 해요`);
    return html.split(mark).join(text);
  };
  let html = put(template, '<!--GAME_HEAD-->', `<link rel="stylesheet" href="./${css}" />\n    <style>${style}</style>`);
  html = put(html, '<!--GAME_BODY-->', body);
  html = put(html, '__GAME__', js);
  return put(html, './src/main.js', mainJs);
}
