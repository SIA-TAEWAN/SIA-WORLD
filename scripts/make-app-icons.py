"""HAPPY WORLD 앱 아이콘 만들기 (PWA 설치 아이콘·홈 화면 아이콘·로비 favicon).

다시 만들 때:  python scripts/make-app-icons.py   (저장소 최상위에서, Pillow 필요)

그림: 엘리멘탈 나이츠 여자 기사 넷(바람 · 불 · 물 · 땅)이 하늘 · 해 앞에 나란히 선 그림
(2026-12-18 고양이 → 기사, 인스타그램 프로필과 같은 그림).
원본은 Scenario(model_openai-gpt-image-2-5-sunburst, 참고 그림 = 게임의 여자 기사 넷)로 뽑은 그림 아래쪽에
노란 'HAPPY WORLD' 띠를 얹은 art/app/knights-src.png (1024x1024).
외곽선 색은 shared/theme.css 값 그대로 쓴다 (DESIGN.md: 굵은 갈색 외곽선).

만드는 파일 (shared/images/app/):
  icon-192.png, icon-512.png       둥근 네모 + 굵은 외곽선, 모서리는 투명 (purpose: any)
  icon-maskable-512.png            꽉 찬 바탕, 기사 넷은 가운데 안전 영역(지름 80%) 안 (purpose: maskable)
  apple-touch-icon.png (180)       꽉 찬 바탕 (iOS 가 모서리를 알아서 둥글게 깎는다)
  favicon-32.png, favicon-48.png   로비 탭 아이콘
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art" / "app" / "knights-src.png"
OUT = ROOT / "shared" / "images" / "app"

# shared/theme.css
SKY_TOP = (0x4A, 0xA8, 0xFF)
OUTLINE = (0x2A, 0x1A, 0x10)

# 원본(1024x1024)에서 쓸 정사각형: 기사 넷은 x 110~945, y 215~830 에 있다
BOX_ANY = (0, 0, 1024, 1024)       # 둥근 네모 아이콘: 전체 (외곽선이 가장자리를 덮는다)
BOX_APPLE = (40, 34, 1016, 1010)  # iOS: 모서리가 깎여도 기사가 남게 조금 넓게
BOX_MASK = (0, 0, 1024, 1024)     # 꽉 찬 아이콘: 전체 (기사 넷이 가운데 지름 80% 원 안)

WORK = 1024  # 크게 그린 뒤 줄인다 (가장자리를 매끄럽게)


def scene(size: int, box: tuple) -> Image.Image:
    """꽉 찬 정사각형 그림: 원본의 box 부분"""
    return Image.open(SRC).convert("RGBA").crop(box).resize((size, size), Image.LANCZOS)


def rounded_mask(size: int, inset: float, radius: float) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    a = size * inset
    ImageDraw.Draw(m).rounded_rectangle([a, a, size - a, size - a], radius=size * radius, fill=255)
    return m


def icon_any() -> Image.Image:
    """둥근 네모 + 굵은 외곽선 (모서리 투명)"""
    S = WORK
    inset = 0.035
    radius = 0.22
    line = round(S * 0.04)
    pic = scene(S, BOX_ANY)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(pic, (0, 0), rounded_mask(S, inset, radius))
    a = S * inset
    ImageDraw.Draw(out).rounded_rectangle(
        [a, a, S - a, S - a], radius=S * radius, outline=OUTLINE + (255,), width=line,
    )
    return out


def icon_full(box: tuple, fit: float = 1.0) -> Image.Image:
    """꽉 찬 바탕 (maskable·apple). 외곽선은 플랫폼 마스크에 잘리므로 그리지 않는다.
    fit < 1: 그림을 그만큼 줄여 가운데 두고, 둘레는 같은 그림을 흐리게 키워 채운다 (원으로 깎여도 글자가 남게)"""
    pic = scene(WORK, box)
    if fit >= 1.0:
        return pic
    out = pic.filter(ImageFilter.GaussianBlur(WORK * 0.04))
    n = round(WORK * fit)
    small = pic.resize((n, n), Image.LANCZOS)
    # 줄인 그림의 가장자리를 부드럽게 녹인다
    m = Image.new("L", (n, n), 0)
    e = round(n * 0.05)
    ImageDraw.Draw(m).rounded_rectangle([e, e, n - e, n - e], radius=e * 3, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(e * 0.6))
    out.paste(small, ((WORK - n) // 2, (WORK - n) // 2), m)
    return out


def save(img: Image.Image, name: str, size: int, opaque: bool = False) -> None:
    out = img.resize((size, size), Image.LANCZOS)
    if opaque:
        bg = Image.new("RGB", out.size, SKY_TOP)
        bg.paste(out, (0, 0), out)
        out = bg
    out.save(OUT / name, optimize=True)
    print(f"{name} {size}x{size}")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    any_ = icon_any()
    save(any_, "icon-192.png", 192)
    save(any_, "icon-512.png", 512)
    save(any_, "favicon-48.png", 48)
    save(any_, "favicon-32.png", 32)
    # maskable: 안전 영역은 가운데 지름 80% 원 → 기사 넷과 글자 띠가 그 안에 들어가게 줄인다
    save(icon_full(BOX_MASK, fit=0.72), "icon-maskable-512.png", 512, opaque=True)
    save(icon_full(BOX_APPLE), "apple-touch-icon.png", 180, opaque=True)


if __name__ == "__main__":
    main()
