"""엘리멘탈 소환사 소리 넣기: Scenario 에서 만든 효과음 (mp3 / wav) 을 이 게임의 소리 꼴로 다듬어 public/sfx 에 넣는다.
  py -3 scripts/import-sfx.py <원본 폴더>
원본 이름이 곧 소리 이름이다 (gate_common.mp3 → public/sfx/gate_common.mp3). 아래 SOUNDS 에 있는 이름만 넣는다.
하는 일: 모노 44.1 kHz 로 풀고 → 앞뒤의 조용한 부분 (-48 dB 아래) 을 잘라 내고 → 앞 3ms · 뒤 45ms 를 부드럽게 → 최고 크기를 종류마다 정한 값으로 맞추고
→ make-sfx.py 와 같은 설정 (모노 64 kbps, 꼬리표 없음) 으로 굽는다. 합성한 소리와 같은 자로 재려면: py -3 scripts/make-sfx.py --file public/sfx/gate_hero.mp3
Python + numpy, PATH 의 ffmpeg 가 필요하다. 원본은 저장소에 두지 않는다 (ASSETS.md 의 asset id 로 다시 받는다)."""
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "public" / "sfx"
# 이름 → (최고 크기 dBFS, 가장 긴 길이 초). 크기의 눈금은 make-sfx.py 의 PEAK 와 같다 (화면 소리 -11 · 보상 -6 · 팡파르 -4.5)
SOUNDS = {
    "gate_common": (-7.5, 0.80),
    "gate_hero": (-6.0, 1.05),
    "gate_legend": (-4.5, 1.35),
    "gacha_common": (-8.0, 0.90),
    "gacha_rare": (-6.5, 1.10),
    "gacha_hero": (-6.5, 1.40),
    "gacha_legend": (-4.5, 1.80),
    "tut_step": (-11.0, 0.40),
    "tut_done": (-6.0, 1.20),
}


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<i2").astype(float) / 32768


def encode(x: np.ndarray, path: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "a.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-ac", "1", "-ar", str(SR), "-codec:a", "libmp3lame", "-b:a", "64k",
                        "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-id3v2_version", "0", str(path)], check=True)


def shape(x: np.ndarray, peak_db: float, cap: float) -> np.ndarray:
    top = float(np.max(np.abs(x))) or 1.0
    loud = np.flatnonzero(np.abs(x) > top * 10 ** (-48 / 20))
    x = x[max(0, loud[0] - int(SR * 0.004)) : min(len(x), loud[-1] + int(SR * 0.03))]
    x = x[: int(SR * cap)].copy()
    a, r = int(SR * 0.003), min(len(x) // 3, int(SR * 0.045))
    x[:a] *= np.linspace(0, 1, a)
    x[-r:] *= np.linspace(1, 0, r) ** 2
    return x * (10 ** (peak_db / 20) / (float(np.max(np.abs(x))) or 1.0))


def main() -> int:
    src = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    for p in sorted(list(src.glob("*.mp3")) + list(src.glob("*.wav"))):
        if p.stem not in SOUNDS:
            continue
        peak, cap = SOUNDS[p.stem]
        y = shape(decode(p), peak, cap)
        out = OUT / f"{p.stem}.mp3"
        encode(y, out)
        print(f"{p.stem:<12} {len(y) / SR:5.2f}s  peak {peak:5.1f} dBFS  {out.stat().st_size / 1000:5.1f} KB")
        n += 1
    print(n, "files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
