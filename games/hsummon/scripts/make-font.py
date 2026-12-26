#!/usr/bin/env python3
"""엘리멘탈 소환사 글꼴: 주아 (Jua, 배달의민족 · SIL OFL 1.1) 를 이 게임이 쓰는 글자만 골라 두 파일로, 주아에 없는 기호는 작은 파일 하나로 만든다.

    py -3 scripts/make-font.py <Jua-Regular.ttf>      # src/fonts/Jua-core.woff2 · Jua-rest.woff2 · Sym.woff2 를 다시 만든다
    py -3 scripts/make-font.py <Jua-Regular.ttf> --check   # 만들지 않고 글자만 살핀다
    py -3 scripts/make-font.py <Jua-Regular.ttf> --skin    # 엘리멘탈 듀얼 · 키우기가 같이 쓰는 것 (games/idle/src/skin/fonts) 을 만든다

원본: https://github.com/google/fonts/tree/main/ofl/jua (Jua-Regular.ttf, 2.1 MB, 한글 2,367자). pip install fonttools brotli

왜 나누나: 통째 woff2 는 첫 화면에 받기엔 크다. 게임 글 (화면 · 규칙 · 공용 창의 문자열) 에 나오는 한글만 core 에 담아 첫 화면이 그것만 받고,
나머지 한글은 rest 에 둔다 — 닉네임 · 우편 제목처럼 서버에서 오는 글에 core 에 없는 글자가 있을 때에만 브라우저가 받는다
(src/style.css 의 @font-face: core 는 'Jua', rest 는 그 다음 글꼴 'Jua Rest' 이고 unicode-range 가 한글 음절이라 한글이 아닌 글자로는 받지 않는다).
글이 바뀌어 새 글자가 생겨도 화면은 깨지지 않는다 (rest 에서 온다). 다만 한 번 더 받게 되니 글을 많이 고친 뒤에는 이 스크립트를 다시 돌린다.

숫자: 주아의 숫자는 너비가 제각각 (1 = 411, 4 = 628) 이고 고정폭 숫자 기능 (tnum) 이 없다 → 같은 너비의 숫자 글리프를 따로 만들어 tnum 으로 넣는다.
CSS 의 font-variant-numeric: tabular-nums 가 그대로 듣는다 (재화 · 체력 · 남은 시간이 바뀔 때 글자가 흔들리지 않는다).

세로 자리: 주아의 글자는 글자 상자 (위 800 · 아래 200) 의 가운데보다 0.065em 위에 그려져 있어 버튼 · 딱지 안에서 1 ~ 2px 떠 보인다
→ 상자를 그만큼 올려 (위 865 · 아래 135, 높이는 그대로) 글자가 가운데에 오게 한다. 브라우저 · 캔버스 (Phaser) 어디서나 같다.

쉼표: 주아의 쉼표는 글줄 위에 떠 있는 작은 점 (-42 ~ 170) 이라 14px 숫자에서 30,000 이 30.000 으로 읽힌다 → 글줄 아래로 내려 (COMMA_DROP) 쉼표로 보이게 한다. 모양은 그대로.

기호: 주아에는 · × … → ▲ 같은 기호가 없다. 그대로 두면 그 한 글자 때문에 Pretendard 두 파일 (357 kB) 을 받는다
→ 게임 글에 나오는 그런 기호만 Pretendard Bold (games/idle/public/fonts, OFL — 예약된 이름이라 안쪽 이름은 'HS Symbols') 에서 골라 Sym.woff2 로 둔다.
"""
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.ttLib import TTFont

GAME = Path(__file__).resolve().parent.parent
WORLD = GAME.parent.parent
OUT = GAME / 'src' / 'fonts'
# 화면에 나오는 글이 들어 있는 곳: 이 게임의 코드 · 서버와 같이 쓰는 규칙 (이름 · 스킬 · 우편 제목) · 공용 창 (랭킹 · 소리) · 공용 연출
SOURCES = [
    *sorted((GAME / 'src').rglob('*.ts')), GAME / 'index.html',
    *sorted((WORLD / 'supabase/functions/_shared/hsummon').glob('*.ts')),
    WORLD / 'shared/ranking-dialog.js', WORLD / 'shared/sound.js', WORLD / 'games/lib/fx.ts',
]
if '--skin' in sys.argv:     # 같은 크림 스킨을 쓰는 두 게임 (games/idle/src/skin/skin.css) 의 글
    OUT = WORLD / 'games/idle/src/skin/fonts'
    SOURCES = [
        *(f for g in ('idle', 'hduel') for f in sorted((WORLD / 'games' / g / 'src').rglob('*.ts'))), *(WORLD / 'games' / g / 'index.html' for g in ('idle', 'hduel')),
        *(f for g in ('idle', 'hduel') for f in sorted((WORLD / 'supabase/functions/_shared' / g).glob('*.ts'))), WORLD / 'supabase/functions/_shared/missions.ts',
        WORLD / 'shared/ranking-dialog.js', WORLD / 'shared/sound.js', WORLD / 'shared/missions-ui.js',
    ]
SYM_SRC = WORLD / 'games/idle/public/fonts/Pretendard-Bold.woff2'
SYM_EXTRA = '·×…—−←↑→↓▲▼▶◀‘’'      # 글에 아직 없어도 흔히 쓰는 것
VSHIFT = 65
COMMA_DROP = 105
DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
HANGUL = (0xAC00, 0xD7A3)


def strings_of(text: str, html: bool) -> str:
    """주석을 뺀 글: 코드는 문자열 (' " `) 안만, HTML 은 <!-- --> 밖 전부."""
    if html:
        return re.sub(r'<!--.*?-->', '', text, flags=re.S)
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if text.startswith('//', i):
            i = text.find('\n', i) if '\n' in text[i:] else n
        elif text.startswith('/*', i):
            j = text.find('*/', i + 2)
            i = n if j < 0 else j + 2
        elif c in '\'"`':
            j = i + 1
            while j < n and text[j] != c:
                if text[j] == '\\':
                    j += 1
                if c != '`' and text[j] == '\n':
                    break
                j += 1
            out.append(text[i + 1:j])
            i = j + 1
        else:
            i += 1
    return '\n'.join(out)


def used_chars() -> set[int]:
    chars: set[int] = set()
    for f in SOURCES:
        chars |= {ord(ch) for ch in strings_of(f.read_text(encoding='utf-8'), f.suffix == '.html')}
    return chars


def add_tnum(font: TTFont) -> int:
    """같은 너비의 숫자 (가장 넓은 숫자에 맞춰 가운데로) 를 <이름>.tnum 으로 더하고 tnum 기능으로 잇는다."""
    glyf, hmtx = font['glyf'], font['hmtx']
    width = max(hmtx[g][0] for g in DIGITS)
    order = list(font.getGlyphOrder())
    for g in DIGITS:
        adv, lsb = hmtx[g]
        dx = (width - adv) // 2
        src = glyf[g]
        src.expand(glyf)
        new = type(src)()
        new.numberOfContours = src.numberOfContours
        new.coordinates = src.coordinates.copy()
        new.coordinates.translate((dx, 0))
        new.flags = src.flags[:]
        new.endPtsOfContours = list(src.endPtsOfContours)
        new.program = src.program
        new.recalcBounds(glyf)
        glyf.glyphs[g + '.tnum'] = new
        hmtx[g + '.tnum'] = (width, lsb + dx)
        order.append(g + '.tnum')
    font.setGlyphOrder(order)
    glyf.setGlyphOrder(order)
    font['maxp'].numGlyphs = len(order)
    addOpenTypeFeaturesFromString(font, 'feature tnum {\n' + ''.join(f'  sub {g} by {g}.tnum;\n' for g in DIGITS) + '} tnum;\n', tables=['GSUB'])   # GSUB 만: 그냥 두면 원래의 GPOS (자간) 가 지워진다
    return width


def write(font_path: str, name: str, unicodes: set[int]) -> int:
    font = TTFont(font_path, recalcTimestamp=False)   # 같은 원본이면 늘 같은 파일이 나오게
    add_tnum(font)
    if ord(',') in unicodes:
        comma = font['glyf']['comma']
        comma.coordinates.translate((0, -COMMA_DROP))
        comma.recalcBounds(font['glyf'])
    hhea, os2 = font['hhea'], font['OS/2']
    hhea.ascent += VSHIFT; hhea.descent += VSHIFT
    os2.sTypoAscender += VSHIFT; os2.sTypoDescender += VSHIFT
    opt = subset.Options()
    opt.flavor = 'woff2'
    opt.layout_features = ['*']
    opt.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]   # 저작권 · 라이선스 이름표는 남긴다
    opt.notdef_outline = True
    opt.hinting = False
    opt.desubroutinize = True
    s = subset.Subsetter(opt)
    s.populate(unicodes=sorted(unicodes))
    s.subset(font)
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / name
    font.flavor = 'woff2'
    font.save(out)
    return out.stat().st_size


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__)
    src = TTFont(args[0])
    have = set(src.getBestCmap())
    used = used_chars()
    is_h = lambda c: HANGUL[0] <= c <= HANGUL[1]
    core = (used & have) | {c for c in have if not is_h(c)}      # 게임 글의 한글 + 한글이 아닌 글자 전부 (영문 · 숫자 · 자모 · 기호)
    rest = {c for c in have if is_h(c)} - core
    missing = sorted(c for c in used if is_h(c) and c not in have)
    other = sorted(c for c in used if c > 0x7f and not is_h(c) and c not in have)
    print(f'주아: 글자 {len(have)} (한글 {sum(map(is_h, have))})')
    print(f'게임 글의 한글 {sum(map(is_h, used))}자 → core 한글 {sum(map(is_h, core))}자 + 그 밖 {sum(1 for c in core if not is_h(c))}자, rest 한글 {len(rest)}자')
    print('주아에 없는 한글 (다른 글꼴로 보인다):', ''.join(map(chr, missing)) or '없음')
    print('주아에 없는 기호 (다른 글꼴로 보인다):', ' '.join(map(chr, other)) or '없음')
    sym_font = TTFont(SYM_SRC, recalcTimestamp=False)
    sym = {c for c in (set(other) | set(map(ord, SYM_EXTRA))) if c in sym_font.getBestCmap()}
    print('기호 파일에 담는 것:', ' '.join(map(chr, sorted(sym))))
    print('어느 글꼴에도 없는 것 (기기 글꼴 · 그림 문자):', ' '.join(chr(c) for c in other if c not in sym))
    if '--check' in sys.argv:
        return
    for name, chars in (('Jua-core.woff2', core), ('Jua-rest.woff2', rest)):
        print(f'{name}: {write(args[0], name, chars):,} bytes')
    opt = subset.Options()
    opt.flavor = 'woff2'
    opt.layout_features = []
    opt.name_IDs = [0, 13, 14]
    opt.hinting = False
    s = subset.Subsetter(opt)
    s.populate(unicodes=sorted(sym))
    s.subset(sym_font)
    for rec in list(sym_font['name'].names):
        if rec.nameID in (1, 3, 4, 6, 16, 17):
            sym_font['name'].removeNames(nameID=rec.nameID)
    for nid, text in ((1, 'HS Symbols'), (2, 'Bold'), (4, 'HS Symbols Bold'), (6, 'HSSymbols-Bold')):
        sym_font['name'].setName(text, nid, 3, 1, 0x409)
    if 'CFF ' in sym_font:
        cff = sym_font['CFF '].cff
        cff.fontNames = ['HSSymbols-Bold']
        top = cff.topDictIndex[0]
        for k in ('FullName', 'FamilyName'):
            if hasattr(top, k):
                setattr(top, k, 'HS Symbols')
    sym_font.flavor = 'woff2'
    sym_font.save(OUT / 'Sym.woff2')
    print(f'Sym.woff2: {(OUT / "Sym.woff2").stat().st_size:,} bytes')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
