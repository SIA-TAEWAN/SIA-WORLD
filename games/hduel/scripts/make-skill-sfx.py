"""캐릭터마다의 기술 소리 53종 (sk_<캐릭터>.mp3): 엘리멘탈 게임들이 이미 가진 소리를 겹치고, 짧은 생물 소리 27개 (Scenario) 만 보탠다.
  py -3 scripts/make-skill-sfx.py <생물 소리 폴더> <elemental-knights/game/audio/sfx> [이름 …]
20종 (엘리멘탈 듀얼의 유닛) 은 games/hduel/public/sfx, 나머지 33종은 games/hsummon/public/sfx 에 넣는다 — 소환사는 두 곳을 다 읽는다.
한 소리 = 그 속성의 기술 소리 (밑) + 몸이 내는 소리 (앞). 재료의 앞말:
  s: 속성 기술 소리 (키우기 4원소 · 듀얼 5원소 · 소환사의 빛)   b: 엘리멘탈 벨트의 타격 · 발소리   k: 엘리멘탈 나이츠의 소리   a: Scenario 의 생물 소리
층 = (재료, 시작 초, 반음, 크기 dB). 겹친 뒤 앞뒤의 조용한 곳을 자르고 1초 안에서 줄이고, 5 kHz 위를 조금 눌러 (자동 전투에서 귀가 피곤하지 않게) 들리는 크기를 똑같이 맞춘다.
Python + numpy, PATH 의 ffmpeg. 생물 소리의 원본은 저장소에 두지 않는다 (ASSETS.md 의 asset id)."""
import importlib.util
import sys
from pathlib import Path

import numpy as np

GAMES = Path(__file__).resolve().parents[2]
_s = importlib.util.spec_from_file_location("imp", GAMES / "hsummon/scripts/import-sfx.py")
imp = importlib.util.module_from_spec(_s)
_s.loader.exec_module(imp)
SR = imp.SR
LOUD = -17.0  # 가장 큰 0.1초의 RMS (dBFS)
TOP = -3.0  # 최고 크기의 상한
CAP = 1.0

E = {  # 속성 → 소리 (4원소는 원작)
    **{k: GAMES / f"idle/public/sfx/skill_{k}.mp3" for k in ("fire", "water", "wind", "earth")},
    **{k: GAMES / f"hduel/public/sfx/skill_{k}.mp3" for k in ("lightning", "nature", "poison", "gravity", "dark")},
    "light": GAMES / "hsummon/public/sfx/skill_light.mp3",  # 듀얼의 빛 소리는 높은 소리뿐이라 자주 나면 귀가 피곤하다
}
DUEL = "k_fire k_water k_wind k_earth k_lightning k_nature k_poison k_gravity k_light k_dark b_slime b_treant b_serpent b_sphinx b_dragon b_fallen b_tower b_giant b_guardian b_sky".split()
R: dict[str, list[tuple]] = {
    # 기사 열: 무기 소리 + 제 원소
    "k_fire": [("b:hit_sword", 0, 0, 0), ("s:fire", 0.05, 0, 0)],
    "k_water": [("b:foot_water", 0, 3, -3), ("s:water", 0.04, 2, 0)],
    "k_wind": [("b:hit_dagger", 0, 2, -2), ("b:hit_dagger", 0.11, 5, -3), ("s:wind", 0.03, 2, 0)],
    "k_earth": [("b:hit_hammer", 0, -2, 0), ("s:earth", 0.06, 0, 0)],
    "k_lightning": [("b:hit_spear", 0, 2, -2), ("s:lightning", 0.05, 0, 0)],
    "k_nature": [("b:hit_bow", 0, 0, 0), ("s:nature", 0.10, 0, -1)],
    "k_poison": [("b:hit_dagger", 0, -2, -2), ("s:poison", 0.06, 0, 0)],
    "k_gravity": [("b:hit_hammer", 0.12, -5, -3), ("s:gravity", 0, 0, 0)],
    "k_light": [("b:hit_staff", 0, 3, -4), ("s:light", 0.05, 0, 0)],
    "k_dark": [("b:hit_sword", 0, -4, -1), ("s:dark", 0.05, 0, 0)],
    # 보스 열셋: 덩치만큼 낮게
    "b_slime": [("a:slime", 0, -5, 0), ("s:water", 0.10, -3, -3)],
    "b_treant": [("a:tree", 0, -3, 0), ("s:nature", 0.12, -4, -3)],
    "b_serpent": [("a:snake", 0, -2, 0), ("s:poison", 0.14, -4, -2)],
    "b_sphinx": [("a:growl", 0, 0, 0), ("s:fire", 0.12, -3, -2)],
    "b_dragon": [("a:dragon", 0, 0, 0), ("a:ice", 0.22, 0, -7)],
    "b_fallen": [("a:roar", 0, 0, 0), ("b:hit_sword", 0.10, -7, -2), ("s:dark", 0.12, -3, -4)],
    "b_tower": [("b:hit_hammer", 0, -8, 0), ("b:foot_stone", 0.10, -7, -3), ("s:earth", 0.08, -5, -2)],
    "b_giant": [("a:crystal", 0, -3, 0), ("s:lightning", 0.08, -4, -2)],
    "b_guardian": [("b:foot_stone", 0, -9, 0), ("b:foot_metal", 0.05, -6, -5), ("s:light", 0.10, -4, -1)],
    "b_sky": [("s:gravity", 0, -4, 0), ("a:crystal", 0.24, 2, -8)],
    "b_kraken": [("a:tentacle", 0, -4, 0), ("s:water", 0.12, -6, -3)],
    "b_queen": [("a:bloom", 0, -3, 0), ("s:nature", 0.16, -1, -5)],
    "b_shade": [("a:crystal", 0, -7, -2), ("s:dark", 0.04, 3, 0)],
    # 몬스터 서른
    "m_slime": [("a:slime", 0, 3, 0), ("s:water", 0.08, 6, -7)],
    "m_rabbit": [("a:hop", 0, 0, 0), ("s:wind", 0.12, 6, -5)],
    "m_bee": [("a:bee", 0, 0, 0), ("b:hit_dagger", 0.30, 7, -5)],
    "m_mushroom": [("a:spore", 0, 0, 0), ("s:poison", 0.12, 5, -7)],
    "m_treant": [("a:tree", 0, 4, 0), ("s:nature", 0.10, 3, -5)],
    "m_boar": [("a:boar", 0, 0, 0), ("b:hit_hammer", 0.28, 1, -2), ("s:earth", 0.28, 4, -7)],
    "m_bat": [("a:bat", 0, 0, 0), ("s:dark", 0.10, 7, -7)],
    "m_spider": [("a:web", 0, 0, 0), ("s:poison", 0.16, 8, -9)],
    "m_droplet": [("b:foot_water", 0, 7, -1), ("b:foot_water", 0.13, 11, -4), ("s:water", 0.05, 8, -4)],
    "m_scorpion": [("b:hit_spear", 0, 6, 0), ("s:lightning", 0.05, 5, -3)],
    "m_sand_lizard": [("a:sand", 0, 0, 0), ("s:earth", 0.14, 7, -8)],
    "m_mummy": [("a:wrap", 0, 0, 0), ("s:light", 0.18, 4, -8)],
    "m_snow_wolf": [("a:wolf", 0, 0, 0), ("s:wind", 0.12, -4, -7)],
    "m_ice_golem": [("a:ice", 0, -3, 0), ("b:hit_hammer", 0.10, -3, -4)],
    "m_yeti": [("a:snowball", 0, 0, 0), ("s:light", 0.20, -7, -10)],
    "m_lava_slime": [("a:slime", 0, -1, -2), ("s:fire", 0.08, -5, 0)],
    "m_fire_lizard": [("a:flame", 0, 0, 0), ("s:fire", 0.15, 4, -7)],
    "m_imp": [("a:imp", 0, 0, 0), ("s:fire", 0.16, 7, -5)],
    "m_armor": [("b:foot_metal", 0, -2, 0), ("b:foot_metal", 0.09, -5, -2), ("s:gravity", 0.06, 4, -4)],
    "m_doll": [("a:doll", 0, 0, 0), ("s:lightning", 0.18, 8, -6)],
    "m_crow": [("a:crow", 0, 0, 0), ("s:dark", 0.14, 5, -7)],
    "m_crab": [("a:bubble", 0, 0, 0), ("s:water", 0.12, 4, -8)],
    "m_jelly": [("a:tentacle", 0, 5, -2), ("s:lightning", 0.06, 3, -1)],
    "m_puffer": [("a:bubble", 0, -6, -2), ("b:hit_spear", 0.12, 4, -2), ("s:poison", 0.12, 2, -4)],
    "m_fairy": [("a:bloom", 0, 4, 0), ("s:nature", 0.12, 7, -8)],
    "m_sylph": [("k:jump", 0, 5, -4), ("s:wind", 0, 7, 0)],
    "m_deer": [("a:chime", 0, 0, 0), ("s:light", 0.10, 6, -6)],
    "m_prism": [("a:crystal", 0, 3, 0), ("b:foot_stone", 0.06, -3, -3), ("s:earth", 0.06, 2, -7)],
    "m_wisp": [("a:wisp", 0, 0, 0), ("s:gravity", 0.10, 8, -8)],
    "m_shadow": [("b:hit_bow", 0, -4, 0), ("s:dark", 0.12, 2, -3)],
}


def pitch(x: np.ndarray, semi: float) -> np.ndarray:
    k = 2 ** (semi / 12)
    return np.interp(np.arange(0, len(x) - 1, k), np.arange(len(x)), x)


def loud(x: np.ndarray) -> float:
    """가장 큰 0.1초의 RMS (dBFS)"""
    n = int(SR * 0.1)
    c = np.concatenate([[0], np.cumsum(x**2)])
    p = (c[n:] - c[:-n]) / n if len(x) > n else np.array([np.mean(x**2)])
    return 10 * np.log10(float(p.max()) + 1e-12)


def trim(x: np.ndarray) -> np.ndarray:
    on = np.flatnonzero(np.abs(x) > np.max(np.abs(x)) * 10 ** (-36 / 20))
    return x[max(0, on[0] - int(SR * 0.004)) :]


def soften(x: np.ndarray) -> np.ndarray:
    """150 Hz 아래로 갈수록 줄이고 (휴대폰에서 안 들리고 크기만 먹는다) 5 kHz 위는 조금 누른다"""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.clip((f - 40) / 110, 0.05, 1) * (1 - 0.55 * np.clip((f - 5000) / 4000, 0, 1))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def build(name: str, src: dict[str, Path]) -> np.ndarray:
    out = np.zeros(int(SR * 3))
    for ref, at, semi, db in R[name]:
        kind, n = ref.split(":")
        p = E[n] if kind == "s" else src[kind] / f"{n}.{'wav' if kind == 'k' else 'mp3'}"
        x = soften(pitch(trim(imp.decode(p)), semi))
        x = x * 10 ** ((-18 + db - loud(x)) / 20)
        i = int(SR * at)
        x = x[: len(out) - i]
        out[i : i + len(x)] += x
    x = imp.shape(out, -6, CAP)
    r = min(len(x) // 2, int(SR * 0.22))
    x[-r:] *= np.linspace(1, 0, r)
    x = x * 10 ** ((LOUD - loud(x)) / 20)
    lim = 10 ** (TOP / 20)
    return np.tanh(x / lim) * lim if np.max(np.abs(x)) > lim else x


def main() -> int:
    src = {"a": Path(sys.argv[1]), "k": Path(sys.argv[2]), "b": GAMES / "ebell/src/art/sfx"}
    n = 0
    for name in sys.argv[3:] or R:
        if any(r[0].startswith("a:") and not (src["a"] / f"{r[0][2:]}.mp3").exists() for r in R[name]):
            print(name, "- 생물 소리가 아직 없다")
            continue
        y = build(name, src)
        out = GAMES / ("hduel" if name in DUEL else "hsummon") / "public/sfx" / f"sk_{name}.mp3"
        imp.encode(y, out)
        n += 1
        print(f"{name:<14} {len(y) / SR:.2f}s  peak {20 * np.log10(np.max(np.abs(y))):6.1f}  loud {loud(y):6.1f}  {out.stat().st_size / 1000:.1f} KB")
    print(n, "files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
