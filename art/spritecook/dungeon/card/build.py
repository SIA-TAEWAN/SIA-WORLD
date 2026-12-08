"""시아던전 로비 카드: 요괴 궁궐 문 그림 (이 폴더의 card-bg.png — bg/build.py 가 만든다, 사이트에는 싣지 않음) 위에 다섯 주인공 (hero/*.webp 의 idle 첫 칸) 을 세운다.

  python art/spritecook/dungeon/card/build.py     → shared/images/card-dungeon.png (640×400, 팔레트 PNG — 다른 카드와 같은 형식)
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[4]
ART = ROOT / 'games/dungeon/public/art'
# 로비 · 게임은 이 PNG 옆의 같은 이름 .webp 를 받는다 → 다시 만들면 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-dungeon.png (scripts/check-webp.mjs 가 확인)
OUT = ROOT / 'shared/images/card-dungeon.png'
# (직업, 발 x, 발 y, 키 px) — 뒤에서 앞 순서. 가운데 기사가 가장 앞 · 크게
PLACE = [('elf', 118, 318, 150), ('thief', 522, 318, 150), ('mage', 226, 338, 166), ('cleric', 414, 338, 166), ('knight', 320, 368, 196)]


def cell(cls: str) -> tuple[Image.Image, int, int]:
    meta = json.loads((ART / 'hero' / f'{cls}.json').read_text(encoding='utf-8'))
    sheet = Image.open(ART / 'hero' / f'{cls}.webp').convert('RGBA')
    fw, fh = meta['fw'], meta['fh']
    i = meta['anims']['idle']['start']
    x, y = (i % meta['cols']) * fw, (i // meta['cols']) * fh
    return sheet.crop((x, y, x + fw, y + fh)), meta['cx'], meta['foot']


def main():
    bg = Image.open(Path(__file__).resolve().parent / 'card-bg.png').convert('RGBA')
    for cls, fx, fy, h in PLACE:
        im, cx, foot = cell(cls)
        box = im.getbbox()
        k = h / (foot - box[1])
        # 시트는 오른쪽을 본다: 오른쪽에 선 둘은 안쪽 (왼쪽) 을 보게 뒤집는다
        flip = fx > 330
        if flip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT); cx = im.width - cx
        im = im.resize((round(im.width * k), round(im.height * k)), Image.NEAREST)
        sh = Image.new('RGBA', bg.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).ellipse((fx - h * 0.3, fy - h * 0.05, fx + h * 0.3, fy + h * 0.05), fill=(30, 16, 40, 110))
        bg.alpha_composite(sh.filter(ImageFilter.GaussianBlur(2)))
        bg.alpha_composite(im, (round(fx - cx * k), round(fy - foot * k)))
    bg.convert('RGB').quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(OUT, optimize=True)
    print(OUT, OUT.stat().st_size)


if __name__ == '__main__':
    main()
