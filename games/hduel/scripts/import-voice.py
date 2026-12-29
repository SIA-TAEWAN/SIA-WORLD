"""안내 목소리 넣기: Scenario 의 말소리 (Gemini TTS, wav) 를 다듬어 public/voice 에 넣는다. 엘리멘탈 듀얼 · 엘리멘탈 소환사가 같이 쓴다.
  py -3 scripts/import-voice.py <원본 폴더> <넣을 폴더>
파일 이름이 곧 줄 이름이다. 모노 44.1 kHz → 앞뒤의 조용한 곳을 잘라 내고 → 말소리 크기 (소리가 있는 곳의 RMS) 를 -19 dBFS, 최고 -2 dBFS 안으로 → 모노 64 kbps (hsummon/scripts/import-sfx.py 와 같은 설정)."""
import importlib.util
import sys
from pathlib import Path

import numpy as np

_s = importlib.util.spec_from_file_location("imp", Path(__file__).resolve().parents[2] / "hsummon/scripts/import-sfx.py")
imp = importlib.util.module_from_spec(_s)
_s.loader.exec_module(imp)


def main() -> int:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    total = 0
    for p in sorted(src.glob("*.wav")):
        x = imp.shape(imp.decode(p), -3, 12)
        n = int(imp.SR * 0.02)
        fr = x[: len(x) // n * n].reshape(-1, n)
        rms = np.sqrt((fr**2).mean(1))
        on = rms > rms.max() * 10 ** (-30 / 20)
        x = x * 10 ** (-19 / 20) / np.sqrt((fr[on] ** 2).mean())
        lim = 10 ** (-2 / 20)
        x = np.where(np.abs(x) > lim * 0.7, np.sign(x) * lim * (0.7 + 0.3 * np.tanh((np.abs(x) / lim - 0.7) / 0.3)), x)
        gap = max((len(g) for g in "".join("1" if v else "0" for v in on).split("1")), default=0) * 0.02
        q = out / f"{p.stem}.mp3"
        imp.encode(x, q)
        total += q.stat().st_size
        print(f"{p.stem:<16} {len(x) / imp.SR:5.2f}s  peak {20 * np.log10(np.abs(x).max()):5.1f}  rms {20 * np.log10(np.sqrt((x**2).mean())):6.1f}  쉼 {gap:.2f}s  {q.stat().st_size / 1000:.1f} KB")
    print(round(total / 1000), "KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
