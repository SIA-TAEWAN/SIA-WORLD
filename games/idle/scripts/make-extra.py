"""Scenario 로 새로 만든 그림 · 소리를 게임에 넣을 크기 · 형식으로 다듬는다 (원작에서 복사하는 copy-art.py 와는 따로).

    python games/idle/scripts/make-extra.py <받아 둔 폴더> [--ffmpeg <ffmpeg 실행 파일>]

받아 둔 폴더 (저장소 밖. asset id 는 ASSETS.md 에 있다):
    rebirth.png pet_grow.png hand.png guide.png st_burn.png st_slow.png st_stun.png st_taunt.png   (1024px PNG, 투명 배경)
    drop.mp3 drop_rare.mp3 bag_full.mp3 merge.mp3                                                   (--ffmpeg 을 줄 때)
    region.wav dungeon.wav                                                                          (--ffmpeg 을 줄 때)

만드는 것:
    public/art/show/*.webp          연출 그림 8장
    public/sfx/idle/*.mp3           이 게임만 쓰는 효과음 4개 (앞뒤 무음을 자르고 크기를 맞춘다, 모노 64k)
    public/bgm/{region,dungeon}/main.mp3   배경음 2곡 (끝 3초를 처음에 겹쳐 되풀이되게, 원작 곡과 같은 -18.5 LUFS 쯤, 96k)

필요: Pillow. 소리는 numpy 와 ffmpeg.
"""
import os
import subprocess
import sys
import wave

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public')


def bbox_crop(im):
    return im.crop(im.getchannel('A').point(lambda v: 255 if v > 10 else 0).getbbox())


def fit(im, w, h, pad=0):
    """비율을 지키며 w×h 칸 한가운데에"""
    im = im.copy()
    im.thumbnail((w - pad * 2, h - pad * 2), Image.LANCZOS)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
    return out


def save(im, name, q=86):
    d = os.path.join(OUT, 'art', 'show')
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, name + '.webp')
    im.save(p, 'WEBP', quality=q, method=6)
    print('%-12s %4dx%-4d %5.1f KB' % (name, im.width, im.height, os.path.getsize(p) / 1024))


def pictures(src):
    op = lambda n: Image.open(os.path.join(src, n + '.png')).convert('RGBA')
    # 환생: 빛기둥. 위쪽 끝이 잘린 듯 보이지 않게 위 14% 를 서서히 지운다
    im = op('rebirth').resize((320, 480), Image.LANCZOS)
    a = im.getchannel('A')
    px = a.load()
    top = int(im.height * 0.14)
    for y in range(top):
        for x in range(im.width):
            px[x, y] = px[x, y] * y // top
    im.putalpha(a)
    save(im, 'rebirth', 82)
    # 펫 성장: 가운데가 빈 화환
    save(fit(bbox_crop(op('pet_grow')), 360, 360), 'pet_grow', 84)
    # 손가락: 손끝이 가로 한가운데에 오게 (코드로 그린 손가락과 같은 48×58 칸의 세 배)
    im = bbox_crop(op('hand'))
    a = im.getchannel('A')
    rows = max(2, im.height // 25)
    xs = [x for y in range(rows) for x in range(im.width) if a.getpixel((x, y)) > 128]
    tip = sum(xs) / len(xs)
    half = max(tip, im.width - tip)
    wide = Image.new('RGBA', (int(half * 2) + 2, im.height), (0, 0, 0, 0))
    wide.paste(im, (int(half - tip) + 1, 0))
    save(fit(wide, 144, 174), 'hand', 90)
    # 안내 정령
    save(fit(bbox_crop(op('guide')), 168, 168), 'guide', 88)
    # 기술 표시 (화상 · 둔화 · 기절 · 도발)
    for n in ('st_burn', 'st_slow', 'st_stun', 'st_taunt'):
        save(fit(bbox_crop(op(n)), 96, 96, 2), n, 88)


def read_audio(ffmpeg, path, sr, ch):
    import numpy as np
    raw = subprocess.run([ffmpeg, '-v', 'error', '-i', path, '-f', 's16le', '-ac', str(ch), '-ar', str(sr), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype='<i2').astype(np.float32).reshape(-1, ch) / 32768


def write_mp3(ffmpeg, x, sr, dst, rate):
    import numpy as np
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + '.wav'
    w = wave.open(tmp, 'wb')
    w.setnchannels(x.shape[1])
    w.setsampwidth(2)
    w.setframerate(sr)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    w.close()
    subprocess.run([ffmpeg, '-y', '-v', 'error', '-i', tmp, '-map_metadata', '-1', '-b:a', '%dk' % rate, dst], check=True)
    os.remove(tmp)
    print('%-28s %5.2f s %6.1f KB' % (os.path.relpath(dst, OUT), len(x) / sr, os.path.getsize(dst) / 1024))


def db(v):
    return 10 ** (v / 20)


def sounds(src, ffmpeg):
    import numpy as np
    sr = 44100
    # 효과음: 앞뒤 무음을 자르고, 원작 소리와 비슷한 크기 (가장 큰 곳 -1.5 dB, 너무 작으면 조금 더 올리고 부드럽게 누른다)
    for n in ('drop', 'drop_rare', 'bag_full', 'merge'):
        x = read_audio(ffmpeg, os.path.join(src, n + '.mp3'), sr, 1)
        loud = np.nonzero(np.abs(x[:, 0]) > np.abs(x).max() * db(-42))[0]
        x = x[max(0, loud[0] - 200): min(len(x), loud[-1] + int(sr * 0.06))]
        x = x / np.abs(x).max() * db(-1.5)
        rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)
        more = min(6.0, max(0.0, -17.0 - rms))
        x = np.tanh(x * db(more)) / np.tanh(db(more)) * db(-1.5) if more > 0 else x
        fade = int(sr * 0.05)
        x[-fade:, 0] *= np.linspace(1, 0, fade)
        x[:60, 0] *= np.linspace(0, 1, 60)
        write_mp3(ffmpeg, x, sr, os.path.join(OUT, 'sfx', 'idle', n + '.mp3'), 64)
    # 배경음: 끝맺는 소리를 잘라 내고 (cut 초까지만), 끝 3초를 처음 3초에 겹쳐 이음매 없이 되풀이되게 한다
    for n, cut, gain in (('region', 57.4, -4.5), ('dungeon', 59.7, -4.5)):
        x = read_audio(ffmpeg, os.path.join(src, n + '.wav'), sr, 2)[: int(cut * sr)]
        k = sr * 3
        t = np.linspace(0, 1, k)[:, None]
        head = x[:k] * np.sin(t * np.pi / 2) + x[-k:] * np.cos(t * np.pi / 2)
        y = np.concatenate([head, x[k:-k]]) * db(gain)
        write_mp3(ffmpeg, y, sr, os.path.join(OUT, 'bgm', n, 'main.mp3'), 96)


def main():
    argv = sys.argv[1:]
    ff = None
    if '--ffmpeg' in argv:
        i = argv.index('--ffmpeg')
        ff = argv[i + 1]
        del argv[i:i + 2]
    if not argv:
        sys.exit('쓰는 법: make-extra.py <받아 둔 폴더> [--ffmpeg <ffmpeg>]')
    src = argv[0]
    if os.path.exists(os.path.join(src, 'rebirth.png')):
        pictures(src)
    if ff:
        sounds(src, ff)


if __name__ == '__main__':
    main()
