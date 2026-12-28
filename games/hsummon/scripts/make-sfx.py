#!/usr/bin/env python3
"""엘리멘탈 소환사 효과음을 합성해서 public/sfx/*.mp3 로 만든다 (받아 오는 소리 없음 — 모두 여기서 계산한다).

    py -3 scripts/make-sfx.py            # 모두 다시 만든다 + 검사표
    py -3 scripts/make-sfx.py star heal  # 고른 것만
    py -3 scripts/make-sfx.py --check    # 만들지 않고 있는 파일만 검사
    py -3 scripts/make-sfx.py --file ../idle/public/sfx/hit.mp3   # 여기서 만들지 않은 파일을 같은 자로 잰다

필요한 것: Python 3 + numpy, PATH 의 ffmpeg (mp3 로 묶고, 검사할 때 다시 푼다).

소리의 성격: 밝고 부드러운 '귀여운 판타지 모바일 게임'. 사인 · 삼각파를 겹친 종 / 실로폰 소리에 빠른 어택과 지수 감쇠,
짧은 음높이 쓸기, 걸러 낸 잡음, 옅은 잔향. 음은 모두 다장조 5음 (도 레 미 솔 라) 이라 겹쳐 울려도 어울린다.
크기: 화면 소리(ui) 는 작게, 전투 · 보상은 그보다 크게, 어느 것도 -3 dBFS 를 넘지 않는다 (아래 PEAK, 검사에서 확인).
잡음은 씨앗이 정해져 있어 다시 만들어도 같은 소리가 난다.
"""
from __future__ import annotations

import re
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "public" / "sfx"
MAX_BYTES = 40_000
#: 종류마다의 최고 크기 (dBFS). 화면 소리가 가장 작다
PEAK = {"tap": -12.0, "ui": -11.0, "soft": -7.5, "reward": -6.0, "battle": -5.0, "big": -4.5}

# ───────────────────────── 기본 도구 ─────────────────────────
_SEMI = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hz(n: str | float) -> float:
    """'C5' · 'G#4' → Hz (A4 = 440)"""
    if not isinstance(n, str):
        return float(n)
    semi = _SEMI[n[0]] + (1 if "#" in n else 0)
    octave = int(n[-1])
    return 440.0 * 2 ** ((semi - 9) / 12 + (octave - 4))


def tt(dur: float) -> np.ndarray:
    return np.arange(int(SR * dur)) / SR


def ad(dur: float, attack: float, tau: float) -> np.ndarray:
    """빠른 어택 (선형) + 지수 감쇠 (tau 초마다 1/e)"""
    t = tt(dur)
    return np.minimum(t / max(attack, 1e-4), 1.0) * np.exp(-np.maximum(t - attack, 0.0) / tau)


def hann(dur: float) -> np.ndarray:
    n = int(SR * dur)
    return 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / max(1, n - 1))


def swell(dur: float, power: float = 2.0, release: float = 0.05) -> np.ndarray:
    """천천히 커졌다가 끝에서 빨리 빠진다"""
    t = tt(dur)
    up = (t / dur) ** power
    return up * np.minimum(1.0, (dur - t) / release)


def glide(f0: float, f1: float, dur: float, curve: float = 1.0) -> np.ndarray:
    """f0 → f1 로 (지수적으로) 미끄러지는 주파수 줄"""
    x = (tt(dur) / dur) ** curve
    return f0 * (f1 / f0) ** x


def osc(freq, dur: float, kind: str = "sine") -> np.ndarray:
    """freq 는 수 하나 또는 표본마다의 줄. kind: sine · soft (배음 조금) · tri (홀수 배음 다섯)"""
    n = int(SR * dur)
    f = np.full(n, float(freq)) if np.isscalar(freq) else np.asarray(freq, dtype=float)[:n]
    ph = 2 * np.pi * np.cumsum(f) / SR
    if kind == "sine":
        return np.sin(ph)
    if kind == "soft":
        return (np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph)) / 1.38
    if kind == "tri":
        out = np.zeros(n)
        for k, sign in ((1, 1), (3, -1), (5, 1), (7, -1), (9, 1)):
            out += sign * np.sin(k * ph) / (k * k) * (f * k < SR * 0.45)
        return out / 1.1
    raise ValueError(kind)


def _spec_gain(x: np.ndarray, gain) -> np.ndarray:
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X * gain(f), len(x))


def lp(x: np.ndarray, fc: float, order: int = 4) -> np.ndarray:
    return _spec_gain(x, lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order)))


def hp(x: np.ndarray, fc: float, order: int = 4) -> np.ndarray:
    return _spec_gain(x, lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-6)) ** (2 * order)))


def bp(x: np.ndarray, lo: float, hi: float, order: int = 3) -> np.ndarray:
    return hp(lp(x, hi, order), lo, order)


def noise(dur: float, rng: np.random.Generator) -> np.ndarray:
    return rng.uniform(-1, 1, int(SR * dur))


def sweep_noise(dur: float, f0: float, f1: float, rng: np.random.Generator, q: float = 3.0, curve: float = 1.0) -> np.ndarray:
    """지나가는 바람 소리: 잡음을 움직이는 띠 거르개 (상태 변수 거르개) 에 통과시킨다"""
    x = noise(dur, rng)
    fc = np.minimum(glide(f0, f1, dur, curve), SR / 6.5)
    k = 2 * np.sin(np.pi * fc / SR)
    damp = 1 / q
    low = band = 0.0
    out = np.empty_like(x)
    for i in range(len(x)):
        low += k[i] * band
        high = x[i] - low - damp * band
        band += k[i] * high
        out[i] = band
    return out / (np.max(np.abs(out)) + 1e-9)


class Mix:
    """소리 조각을 제자리에 더해 가는 빈 줄"""

    def __init__(self, dur: float):
        self.buf = np.zeros(int(SR * dur))

    def add(self, sig: np.ndarray, at: float = 0.0, gain: float = 1.0) -> "Mix":
        i = int(SR * at)
        if i >= len(self.buf):
            return self
        seg = sig[: len(self.buf) - i]
        self.buf[i : i + len(seg)] += seg * gain
        return self


# ───────────────────────── 악기 ─────────────────────────
def bell(f, dur: float = 0.6, tau: float = 0.25, bright: float = 1.0) -> np.ndarray:
    """첼레스타 / 작은 종: 배음마다 따로 감쇠한다 (높은 배음이 먼저 사라진다)"""
    f = hz(f)
    out = np.zeros(int(SR * dur))
    for ratio, g, k in ((1, 1.0, 1.0), (2, 0.42 * bright, 0.6), (3, 0.2 * bright, 0.4), (4.2, 0.1 * bright, 0.25), (5.4, 0.05 * bright, 0.18)):
        if f * ratio < 15000:
            out += g * osc(f * ratio, dur) * ad(dur, 0.003, tau * k)
    return out / 1.5


def chime(f, dur: float = 0.4, tau: float = 0.12) -> np.ndarray:
    """글로켄슈필처럼 맑은 음: 사인 + 옥타브 위 조금"""
    f = hz(f)
    return (osc(f, dur) * ad(dur, 0.004, tau) + 0.25 * osc(2 * f, dur) * ad(dur, 0.003, tau * 0.5)) / 1.25


def pluck(f, dur: float = 0.3, tau: float = 0.1) -> np.ndarray:
    """마림바: 사인 + 금방 사라지는 4배음"""
    f = hz(f)
    return (osc(f, dur) * ad(dur, 0.003, tau) + 0.35 * osc(4 * f, dur) * ad(dur, 0.002, tau * 0.2)) / 1.2


def horn(f, dur: float, vib: float = 0.004) -> np.ndarray:
    """부드러운 나팔 (팡파르용): 삼각파 + 사인, 어택 15ms, 살짝 떠는 음"""
    f = hz(f)
    t = tt(dur)
    fr = f * (1 + vib * np.sin(2 * np.pi * 5.5 * t) * np.minimum(1, t / 0.15))
    env = np.minimum(t / 0.015, 1) * np.minimum(1, (dur - t) / 0.06) * (0.85 + 0.15 * np.exp(-t / 0.08))
    return (0.6 * osc(fr, dur, "tri") + 0.5 * osc(fr, dur, "soft")) * env


def thump(f0: float, f1: float, tau: float, dur: float | None = None) -> np.ndarray:
    """낮은 쿵: 음이 떨어지는 사인"""
    dur = dur or min(1.0, tau * 6 + 0.02)
    f = glide(f0, f1, dur, 0.5)
    # 배음을 얹는다: 낮은 음만으로는 작은 스피커에서 사라진다
    return (osc(f, dur) + 0.45 * osc(2 * f, dur) * ad(dur, 0.002, tau * 0.6) + 0.2 * osc(3 * f, dur) * ad(dur, 0.002, tau * 0.4)) * ad(dur, 0.004, tau) / 1.4


def click(rng, lo: float = 2000, hi: float = 6000, tau: float = 0.008) -> np.ndarray:
    d = tau * 8 + 0.01
    return bp(noise(d, rng), lo, hi) * ad(d, 0.001, tau)


def air(dur: float, lo: float, hi: float, rng, env: np.ndarray | None = None) -> np.ndarray:
    x = bp(noise(dur, rng), lo, hi)
    x /= np.max(np.abs(x)) + 1e-9
    return x * (hann(dur) if env is None else env)


PENTA_HI = [hz(n) for n in ("C7", "D7", "E7", "G7", "A7", "C8")]


def sparkle(m: Mix, rng, n: int, t0: float, t1: float, gain: float = 0.12) -> None:
    """반짝임: 높은 5음 종을 여기저기에 작게"""
    for _ in range(n):
        f = PENTA_HI[int(rng.integers(len(PENTA_HI)))]
        m.add(bell(f, 0.18, 0.05, 0.6), float(rng.uniform(t0, t1)), gain * float(rng.uniform(0.5, 1)))


def reverb(x: np.ndarray, mix: float = 0.15, decay: float = 0.25, seed: int = 7) -> np.ndarray:
    """옅은 잔향: 지수 감쇠하는 잡음과의 합성곱 (앞 10ms 는 비운다). decay 초 뒤에 약 -35 dB"""
    rng = np.random.default_rng(seed)
    n = int(SR * decay * 1.5)
    ir = lp(rng.normal(0, 1, n) * np.exp(-np.arange(n) / (SR * decay / 4)), 5500, 2)
    ir = np.concatenate([np.zeros(int(SR * 0.01)), ir])
    ir /= np.sqrt(np.sum(ir**2))
    size = len(x) + len(ir)
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)
    dry = np.concatenate([x, np.zeros(size - len(x))])
    return dry + mix * wet


def finish(x: np.ndarray, peak_db: float, cap: float, top: float = 11000.0) -> np.ndarray:
    """끝손질: 너무 낮은 · 높은 소리를 덜고, 정한 길이(cap 초)에서 끝나게 뒤 30% 를 서서히 줄이고, 조용한 꼬리를 자르고, 앞뒤를 살짝 흐리게 한 뒤 최고 크기를 맞춘다"""
    x = x[: int(SR * cap)].copy()
    tail = int(len(x) * 0.3)
    x[-tail:] *= np.cos(np.linspace(0, np.pi / 2, tail)) ** 2
    # 120 Hz 아래는 휴대폰 스피커에서 들리지 않고 크기만 차지한다
    x = lp(hp(x, 120, 2), top, 3)
    peak = np.max(np.abs(x))
    loud = np.nonzero(np.abs(x) > peak * 10 ** (-40 / 20))[0]
    x = x[: min(len(x), loud[-1] + int(SR * 0.05))]
    fi, fo = int(SR * 0.002), min(int(SR * 0.03), len(x) // 4)
    x[:fi] *= np.linspace(0, 1, fi)
    x[-fo:] *= np.linspace(1, 0, fo) ** 2
    return x / np.max(np.abs(x)) * 10 ** (peak_db / 20)


def run(m: Mix, voice, notes, t0: float, step: float, gain: float = 1.0, **kw) -> None:
    for i, n in enumerate(notes):
        m.add(voice(n, **kw), t0 + i * step, gain)


# ───────────────────────── 누르기 · 화면 (tap · ui) ─────────────────────────
# 한 식구: 나무 실로폰 채를 톡 친 것 같은 둥근 '폭' (pok). 사인 하나가 아주 잠깐 음을 미끄러뜨리며 시작하고 (물방울 느낌),
# 조용한 옥타브 위 배음과 금방 사라지는 어긋난 배음 (2.76배 — 나무 느낌) 이 얹힌다. 어택은 4–5ms 로 둥글게 (딱 소리 없음),
# 몸통은 40–90ms, 5 kHz 위는 걸러 낸다. 음은 다장조 5음이라 다른 소리 · 연달아 누를 때와 어울린다.
def adc(dur: float, attack: float, tau: float) -> np.ndarray:
    """둥근 어택 (올림 코사인) + 지수 감쇠"""
    t = tt(dur)
    rise = np.where(t < attack, 0.5 - 0.5 * np.cos(np.pi * t / attack), 1.0)
    return rise * np.exp(-np.maximum(t - attack, 0.0) / tau)


def pok(f, dur: float = 0.14, tau: float = 0.02, bend: float = 1.22, bend_t: float = 0.012, attack: float = 0.0045, p2: float = 0.16, wood: float = 0.06) -> np.ndarray:
    """누르는 소리의 목소리. bend > 1 이면 위에서 내려앉고 ('폭'), < 1 이면 아래에서 올라온다 ('뽁')"""
    f = hz(f)
    fr = f * (1 + (bend - 1) * np.exp(-tt(dur) / bend_t))
    out = osc(fr, dur) * adc(dur, attack, tau)
    out += p2 * osc(2 * fr, dur) * adc(dur, attack, tau * 0.5)
    out += wood * osc(2.76 * fr, dur) * adc(dur, attack, tau * 0.25)
    return out / (1 + p2 + wood)


def tap(rng):
    """여느 버튼: 솔 음의 '폭' 하나"""
    return pok("G5", 0.14, 0.02, 1.22)


def tap_main(rng):
    """금빛 큰 버튼 (전투 시작 · 받기 · 뽑기 · 확인): 낮고 도톰한 '폭' 에 이어 맑은 '딩' (도 → 솔 · 높은 도)"""
    m = Mix(0.36)
    m.add(pok("C5", 0.16, 0.03, 1.3, 0.014, p2=0.28, wood=0.08))
    for n, g, tau in (("C6", 0.5, 0.07), ("G5", 0.3, 0.08)):
        m.add(osc(hz(n), 0.28) * adc(0.28, 0.006, tau), 0.055, g)
    return reverb(m.buf, 0.05, 0.1)


def tap_back(rng):
    """뒤로 · 나가기: 더 낮고 부드럽게, 미 음으로 내려앉는다"""
    return lp(pok("E5", 0.18, 0.028, 1.34, 0.03, 0.006, p2=0.1, wood=0.02), 2500, 2)


def tap_card(rng):
    """카드 · 칸 · 스테이지 고르기: 가볍고 짧은 '틱' (높은 미)"""
    return pok("E6", 0.1, 0.013, 1.12, 0.008, 0.005, p2=0.1, wood=0.04)


def tap_num(rng):
    """숫자 올리고 내리기 · 단계 · 배속: 아래에서 톡 올라오는 '뽁' (라)"""
    return pok("A5", 0.11, 0.015, 0.8, 0.014, 0.004, p2=0.14, wood=0.05)


def ui_tab(rng):
    """탭 넘기기: 누르기보다 밝고 나무 느낌이 짙은 '톡' (높은 도)"""
    return pok("C6", 0.16, 0.024, 1.1, 0.01, 0.0045, p2=0.2, wood=0.14)


def ui_toggle(rng):
    """스위치: '또-독' 두 음이 올라간다 (미 → 라). 끌 때는 재생 속도를 낮춰 더 낮게 들린다"""
    m = Mix(0.2)
    m.add(pok("E5", 0.1, 0.014, 1.15), 0.0, 0.7).add(pok("A5", 0.14, 0.02, 1.15), 0.048)
    return m.buf


def ui_open(rng):
    """창이 뜬다: 솔 → 높은 도로 올라가는 두 '폭'"""
    m = Mix(0.3)
    m.add(pok("G5", 0.2, 0.04, 1.15, wood=0.04), 0.0, 0.7).add(pok("C6", 0.22, 0.055, 1.1, wood=0.04), 0.06)
    return reverb(m.buf, 0.06, 0.1)


def ui_close(rng):
    """창이 닫힌다: 높은 도 → 솔로 내려가는 두 '폭', 조금 더 어둡게"""
    m = Mix(0.28)
    m.add(pok("C6", 0.18, 0.035, 1.1, wood=0.03), 0.0, 0.7).add(pok("G5", 0.2, 0.05, 1.15, wood=0.03), 0.055)
    return lp(reverb(m.buf, 0.05, 0.1), 3000, 2)


def ui_deny(rng):
    """안 돼요: 낮고 둥근 '둡-둡' (솔 → 미). 날카롭지 않게 1.8 kHz 위를 덜어 낸다"""
    m = Mix(0.36)
    for at, n in ((0.0, "G4"), (0.11, "E4")):
        m.add(pok(n, 0.2, 0.055, 0.97, 0.08, 0.007, p2=0.3, wood=0.0), at)
    return lp(m.buf, 1800, 2)


# ───────────────────────── 뽑기 ─────────────────────────
def gacha_pull(rng):
    """뽑기 시작: 솟아오르는 바람 + 올라가는 음 + 끝의 반짝"""
    d = 0.46
    m = Mix(0.8)
    m.add(sweep_noise(d, 300, 4500, rng, 3.0) * swell(d, 1.5, 0.08), 0.0, 0.8)
    m.add(osc(glide(hz("C5"), hz("C7"), d, 1.3), d) * swell(d, 2.0, 0.06), 0.0, 0.22)
    m.add(bell("C7", 0.3, 0.1, 0.7), 0.42, 0.5).add(bell("G6", 0.3, 0.1, 0.7), 0.42, 0.3)
    return reverb(m.buf, 0.15, 0.2)


def gacha_flip(rng):
    """카드 한 장: 스치는 종이 소리 + 작은 실로폰 음 (열 장이면 재생 속도로 음을 조금씩 올린다)"""
    m = Mix(0.2)
    m.add(air(0.07, 2500, 7000, rng, ad(0.07, 0.006, 0.02)), 0.0, 0.45)
    m.add(pluck("C6", 0.16, 0.05), 0.018, 0.8)
    return m.buf


def gacha_common(rng):
    m = Mix(0.6)
    m.add(chime("E5", 0.4, 0.14), 0.0, 0.8).add(chime("G5", 0.45, 0.16), 0.09)
    return reverb(m.buf, 0.12, 0.2)


def gacha_rare(rng):
    m = Mix(0.8)
    run(m, bell, ("C5", "E5", "G5"), 0.0, 0.08, dur=0.6, tau=0.2)
    sparkle(m, rng, 2, 0.2, 0.4)
    return reverb(m.buf, 0.15, 0.22)


def gacha_hero(rng):
    m = Mix(1.1)
    m.add(air(0.25, 2000, 8000, rng, swell(0.25, 1.5, 0.05)), 0.0, 0.08)
    run(m, bell, ("C5", "E5", "G5", "C6"), 0.0, 0.07, dur=0.8, tau=0.28)
    for n in ("C6", "E6", "G6"):
        m.add(chime(n, 0.6, 0.22), 0.28, 0.45)
    sparkle(m, rng, 5, 0.3, 0.75)
    return reverb(m.buf, 0.18, 0.28)


def gacha_legend(rng):
    """전설: 차오르는 바람 → 쿵 → 두 옥타브를 오르는 종 → 반짝이는 큰 화음"""
    m = Mix(2.0)
    m.add(sweep_noise(0.36, 200, 6000, rng, 2.5) * swell(0.36, 2.0, 0.03), 0.0, 0.5)
    m.add(osc(glide(130, 262, 0.36), 0.36, "tri") * swell(0.36, 1.5, 0.03), 0.0, 0.5)
    m.add(thump(170, 80, 0.15), 0.35, 0.9)
    m.add(air(0.6, 4000, 10000, rng, ad(0.6, 0.004, 0.2)), 0.35, 0.22)
    run(m, bell, ("C5", "E5", "G5", "C6", "E6", "G6"), 0.36, 0.06, 0.8, dur=1.0, tau=0.45)
    t = tt(1.0)
    shimmer = 0.8 + 0.2 * np.sin(2 * np.pi * 7 * t)
    for n, g in (("C5", 0.5), ("G5", 0.4), ("C6", 0.5), ("E6", 0.4), ("G6", 0.3), ("C7", 0.2)):
        m.add(osc(hz(n), 1.0, "soft") * np.minimum(t / 0.03, 1) * np.exp(-t / 0.4) * shimmer, 0.74, g * 0.55)
    for n in ("C6", "E6", "G6", "C7"):
        m.add(bell(n, 1.0, 0.5), 0.74, 0.4)
    sparkle(m, rng, 12, 0.5, 1.55, 0.13)
    return reverb(m.buf, 0.25, 0.45)


def gacha_result(rng):
    """결과 창이 뜰 때: 짧은 '짜-잔'"""
    m = Mix(0.6)
    m.add(osc(glide(300, 150, 0.04), 0.04) * hann(0.04), 0.0, 0.3)
    for n in ("G5", "D6"):
        m.add(chime(n, 0.25, 0.08), 0.0, 0.55)
    for n in ("C6", "E6", "G6"):
        m.add(chime(n, 0.45, 0.2), 0.1, 0.6)
    return reverb(m.buf, 0.14, 0.2)


# ───────────────────────── 전투 ─────────────────────────
def victory(rng):
    """승리 팡파르 (약 1.2초): 솔 솔 솔 도— 라 도—— , 3도 아래 화음과 낮은 도"""
    m = Mix(1.45)
    lead = ((0.0, 0.1, "G5"), (0.11, 0.1, "G5"), (0.22, 0.1, "G5"), (0.33, 0.22, "C6"), (0.56, 0.1, "A5"), (0.67, 0.42, "C6"))
    low = ((0.0, 0.1, "E5"), (0.11, 0.1, "E5"), (0.22, 0.1, "E5"), (0.33, 0.22, "G5"), (0.56, 0.1, "E5"), (0.67, 0.42, "G5"))
    for at, d, n in lead:
        m.add(horn(n, d), at, 0.75)
    for at, d, n in low:
        m.add(horn(n, d), at, 0.45)
    for at, d, n in ((0.0, 0.3, "C4"), (0.33, 0.3, "G4"), (0.67, 0.42, "C4")):
        m.add(horn(n, d, 0.0), at, 0.35)
    for n in ("C6", "E6", "G6", "C7"):
        m.add(bell(n, 0.7, 0.3), 0.67, 0.3)
    m.add(bell("C6", 0.4, 0.15), 0.33, 0.3)
    sparkle(m, rng, 7, 0.68, 1.1, 0.1)
    return reverb(m.buf, 0.18, 0.3)


def defeat(rng):
    """패배 (약 1초): 미 레 도 라— 로 내려앉는다. 어둡지만 거칠지 않게"""
    m = Mix(1.3)
    lead = ((0.0, 0.2, "E5"), (0.2, 0.2, "D5"), (0.4, 0.2, "C5"), (0.6, 0.42, "A4"))
    low = ((0.0, 0.2, "C5"), (0.2, 0.2, "A4"), (0.4, 0.2, "G4"), (0.6, 0.42, "E4"))
    for seq, g in ((lead, 0.8), (low, 0.45)):
        for at, d, n in seq:
            t = tt(d + 0.12)
            f = hz(n) * (1 - 0.025 * t / (d + 0.12))
            if d > 0.3:
                f = f * (1 + 0.006 * np.sin(2 * np.pi * 5 * t) * np.minimum(1, t / 0.2))
            env = np.minimum(t / 0.02, 1) * np.exp(-t / (d * 0.9))
            m.add((0.75 * osc(f, d + 0.12) + 0.3 * osc(f, d + 0.12, "tri")) * env, at, g)
    t = tt(1.1)
    m.add(osc(hz("A3"), 1.1, "soft") * np.minimum(t / 0.25, 1) * np.exp(-t / 0.5), 0.05, 0.4)
    return reverb(lp(m.buf, 2600, 2), 0.25, 0.35)


def star(rng):
    """별 도장 하나: 작은 쿵 + 밝은 종 (별마다 재생 속도를 올려 음이 올라간다)"""
    m = Mix(0.4)
    m.add(thump(190, 90, 0.03), 0.0, 0.45)
    m.add(bell("E6", 0.35, 0.11), 0.004).add(bell("G6", 0.3, 0.08), 0.004, 0.3)
    m.add(air(0.06, 6000, 10000, rng, ad(0.06, 0.002, 0.02)), 0.0, 0.12)
    return reverb(m.buf, 0.1, 0.15)


def _shing(m: Mix, at: float, partials, tau: float, gain: float) -> None:
    for i, f in enumerate(partials):
        d = tau * 5
        m.add(osc(f, d) * ad(d, 0.002, tau * (1 - 0.12 * i)), at, gain / (1 + 0.5 * i))


def ult_cutin(rng):
    """아군 필살기 컷인: 휙 지나가는 바람 → 맑은 칼날 소리"""
    m = Mix(0.7)
    m.add(sweep_noise(0.17, 500, 5200, rng, 2.5) * swell(0.17, 1.6, 0.02), 0.0, 0.7)
    _shing(m, 0.16, (2637, 3951, 5274, 6272), 0.16, 0.22)
    m.add(air(0.3, 5000, 9000, rng, ad(0.3, 0.002, 0.08)), 0.16, 0.25)
    m.add(thump(170, 85, 0.09), 0.16, 0.5)
    m.add(bell("E6", 0.4, 0.15, 0.6), 0.17, 0.25)
    return reverb(m.buf, 0.15, 0.22)


def ult_boss(rng):
    """적 필살기 컷인: 더 낮고 무겁게"""
    m = Mix(0.9)
    m.add(sweep_noise(0.26, 200, 2200, rng, 2.5) * swell(0.26, 1.8, 0.02), 0.0, 0.7)
    m.add(np.tanh(2.5 * thump(190, 85, 0.18)), 0.25, 0.8)
    _shing(m, 0.25, (698, 1047, 1480, 2217), 0.22, 0.4)
    m.add(bp(noise(0.5, rng), 150, 900, 2) * ad(0.5, 0.005, 0.18), 0.25, 0.9)
    return reverb(m.buf, 0.18, 0.3)


def boss_charge(rng):
    """보스가 힘을 모은다: 떨면서 올라가는 낮은 음 + 차오르는 바람"""
    d = 0.6
    m = Mix(0.75)
    t = tt(d)
    trem = 0.7 + 0.3 * np.sin(2 * np.pi * 17 * t)
    m.add(osc(glide(131, 392, d, 1.4), d, "tri") * swell(d, 1.2, 0.05) * trem)
    m.add(osc(glide(262, 784, d, 1.4), d, "soft") * swell(d, 2.0, 0.05) * trem, 0.0, 0.45)
    m.add(sweep_noise(d, 400, 3200, rng, 2.0) * swell(d, 2.0, 0.05), 0.0, 0.35)
    return reverb(m.buf, 0.12, 0.2)


def heal(rng):
    """회복: 살랑 올라가는 맑은 음 다섯"""
    m = Mix(0.7)
    run(m, chime, ("C5", "E5", "G5", "C6", "E6"), 0.0, 0.05, dur=0.4, tau=0.16)
    m.add(air(0.45, 4000, 8000, rng), 0.0, 0.06)
    return reverb(m.buf, 0.2, 0.28)


def buff(rng):
    """좋은 효과: 위로 미끄러지는 음 + 반짝"""
    m = Mix(0.45)
    d = 0.16
    m.add(osc(glide(hz("G5"), hz("D6"), d, 0.7), d, "soft") * ad(d, 0.005, 0.1), 0.0, 0.7)
    m.add(bell("D6", 0.3, 0.1), 0.11, 0.7)
    sparkle(m, rng, 1, 0.14, 0.2, 0.1)
    return reverb(m.buf, 0.12, 0.18)


def debuff(rng):
    """나쁜 효과: 흔들리며 내려가는 음"""
    m = Mix(0.45)
    d = 0.3
    t = tt(d)
    f = glide(hz("E5"), hz("A4"), d, 0.8) * (1 + 0.02 * np.sin(2 * np.pi * 24 * t))
    m.add(osc(f, d, "soft") * ad(d, 0.006, 0.11))
    m.add(thump(150, 100, 0.05), 0.0, 0.35)
    return reverb(lp(m.buf, 3000, 2), 0.1, 0.18)


def dot(rng):
    """독 · 화상이 한 번 깎는다: 작은 방울 둘 + 지글"""
    m = Mix(0.2)
    for at, f0, f1, g in ((0.0, 1100, 600, 1.0), (0.06, 900, 500, 0.6)):
        m.add(osc(glide(f0, f1, 0.07, 0.6), 0.07) * ad(0.07, 0.003, 0.022), at, g)
    m.add(air(0.12, 3000, 8000, rng, ad(0.12, 0.003, 0.035)), 0.0, 0.12)
    return m.buf


def shield(rng):
    """보호막: 툭 + 유리처럼 맑은 5도 화음"""
    m = Mix(0.55)
    m.add(thump(210, 120, 0.05), 0.0, 0.5)
    m.add(bell("C5", 0.45, 0.16, 0.8), 0.0, 0.7).add(bell("G5", 0.45, 0.16, 0.8), 0.0, 0.6)
    m.add(bell("C7", 0.15, 0.05, 0.4), 0.0, 0.15)
    m.add(air(0.08, 1000, 3000, rng, ad(0.08, 0.002, 0.025)), 0.0, 0.2)
    return reverb(m.buf, 0.14, 0.2)


def revive(rng):
    """다시 일어남: 한 옥타브 솟는 음 → 밝은 화음"""
    m = Mix(0.9)
    d = 0.26
    m.add(osc(glide(hz("C5"), hz("C6"), d, 0.8), d, "soft") * swell(d, 1.0, 0.04), 0.0, 0.5)
    for n in ("C6", "E6", "G6"):
        m.add(bell(n, 0.6, 0.26), 0.25, 0.55)
    sparkle(m, rng, 4, 0.28, 0.6)
    return reverb(m.buf, 0.2, 0.28)


def skill_lightning(rng):
    """번개: 따닥 튀는 잡음 + 뚝 떨어지는 음 + 낮은 울림"""
    m = Mix(0.65)
    for at, tau, g in ((0.0, 0.02, 1.0), (0.05, 0.015, 0.6), (0.11, 0.03, 0.8), (0.2, 0.02, 0.4)):
        d = tau * 6
        m.add(air(d, 2000, 9000, rng, ad(d, 0.001, tau)), at, 0.5 * g)
    d = 0.2
    m.add(lp(osc(glide(2400, 300, d, 0.5), d, "tri"), 6000) * ad(d, 0.003, 0.07), 0.0, 0.4)
    m.add(bp(noise(0.45, rng), 150, 900, 2) * ad(0.45, 0.01, 0.15), 0.03, 1.0)
    m.add(bell("E6", 0.3, 0.1, 0.5), 0.0, 0.15)
    return reverb(m.buf, 0.15, 0.25)


def skill_nature(rng):
    """자연: 잎이 스치는 소리 + 나무 실로폰 네 음"""
    m = Mix(0.7)
    d = 0.36
    grains = np.interp(np.arange(int(SR * d)), np.linspace(0, SR * d, 30), rng.uniform(0.1, 1, 30))
    m.add(air(d, 3000, 8000, rng, hann(d) * grains), 0.0, 0.2)
    run(m, pluck, ("G4", "C5", "E5", "G5"), 0.0, 0.055, 0.85, dur=0.35, tau=0.12)
    m.add(thump(230, 180, 0.04), 0.0, 0.35)
    return reverb(m.buf, 0.16, 0.22)


def skill_poison(rng):
    """독: 보글보글 올라오는 방울 + 낮게 끓는 소리"""
    m = Mix(0.7)
    at = 0.0
    for i in range(7):
        f = float(rng.uniform(320, 720))
        d = 0.05
        m.add(osc(glide(f, f * 1.7, d, 1.0), d) * hann(d), at, 0.75 - 0.05 * i)
        at += float(rng.uniform(0.04, 0.075))
    t = tt(0.5)
    m.add(osc(165, 0.5, "tri") * (0.6 + 0.4 * np.sin(2 * np.pi * 12 * t)) * ad(0.5, 0.01, 0.2), 0.0, 0.4)
    m.add(air(0.4, 4000, 9000, rng, ad(0.4, 0.01, 0.15)), 0.0, 0.07)
    return reverb(m.buf, 0.14, 0.2)


def skill_gravity(rng):
    """중력: 빨려 내려가는 음 → 묵직한 쿵"""
    m = Mix(0.85)
    d = 0.36
    m.add(osc(glide(1320, 196, d, 0.8), d, "tri") * swell(d, 0.8, 0.03), 0.0, 0.8)
    m.add(bp(noise(d, rng), 200, 1200, 2) * swell(d, 2.0, 0.03), 0.0, 0.5)
    m.add(np.tanh(2.5 * thump(230, 110, 0.14)), 0.35, 0.7)
    m.add(bell("C5", 0.4, 0.14, 0.6), 0.35, 0.4).add(bell("G4", 0.4, 0.14, 0.6), 0.35, 0.4)
    t = tt(0.45)
    for n in ("C4", "G4"):
        m.add(osc(hz(n), 0.45, "tri") * (0.7 + 0.3 * np.sin(2 * np.pi * 9 * t)) * ad(0.45, 0.01, 0.16), 0.35, 0.5)
    return reverb(m.buf, 0.16, 0.28)


def skill_light(rng):
    """빛: 밝은 종 화음 + 위로 흩어지는 반짝임"""
    m = Mix(0.8)
    for n, g in (("C6", 0.7), ("E6", 0.6), ("G6", 0.5)):
        m.add(bell(n, 0.6, 0.24), 0.0, g)
    d = 0.3
    m.add(osc(glide(hz("C6"), hz("C7"), d, 0.8), d) * swell(d, 1.0, 0.06), 0.0, 0.12)
    for i in range(8):
        m.add(bell(PENTA_HI[min(5, i * 5 // 7)], 0.16, 0.045, 0.6), 0.03 + i * 0.045, 0.13)
    m.add(air(0.4, 6000, 11000, rng), 0.0, 0.07)
    return reverb(m.buf, 0.2, 0.28)


def skill_dark(rng):
    """어둠: 낮게 깔리는 두 음 → 툭 → 가라앉는 라 단조 종"""
    m = Mix(0.85)
    d = 0.75
    t = tt(d)
    env = np.minimum(t / 0.28, 1) ** 2 * np.exp(-np.maximum(t - 0.3, 0) / 0.16)
    m.add((osc(220, d, "tri") + osc(224, d, "tri")) * env, 0.0, 0.45)
    m.add(sweep_noise(0.3, 250, 2000, rng, 2.0) * swell(0.3, 2.0, 0.02), 0.0, 0.45)
    m.add(np.tanh(2.0 * thump(180, 90, 0.13)), 0.3, 0.7)
    for n, g in (("A4", 0.7), ("C5", 0.55), ("E5", 0.5)):
        m.add(bell(n, 0.5, 0.2, 0.5), 0.3, g)
    return reverb(lp(m.buf, 3200, 2), 0.18, 0.3)


# ───────────────────────── 보상 · 성장 ─────────────────────────
def get_dia(rng):
    """다이아: 수정처럼 맑은 높은 음 셋"""
    m = Mix(0.55)
    run(m, bell, ("E6", "G6", "C7"), 0.0, 0.045, dur=0.4, tau=0.13, bright=1.2)
    m.add(osc(hz("C8"), 0.1) * ad(0.1, 0.002, 0.03), 0.09, 0.08)
    sparkle(m, rng, 2, 0.12, 0.25, 0.1)
    return reverb(m.buf, 0.15, 0.2)


def get_ticket(rng):
    """뽑기권 · 선택권: 종이 팔락 + 두 음"""
    m = Mix(0.45)
    for at in (0.0, 0.04):
        m.add(air(0.06, 1500, 6000, rng, ad(0.06, 0.002, 0.014)), at, 0.4)
    m.add(chime("G5", 0.25, 0.09), 0.05, 0.8).add(chime("C6", 0.3, 0.11), 0.11)
    return reverb(m.buf, 0.1, 0.16)


def claim(rng):
    """받기 (우편 · 출석 · 도감 · 패스): 톡 + 딩"""
    m = Mix(0.42)
    m.add(osc(glide(500, 250, 0.04), 0.04) * hann(0.04), 0.0, 0.6)
    m.add(chime("C6", 0.3, 0.11), 0.03).add(chime("G6", 0.25, 0.08), 0.03, 0.3)
    return reverb(m.buf, 0.1, 0.16)


def enhance(rng):
    """장비 강화: 모루를 치는 '땅' (어긋난 배음의 쇳소리) + 한 번 더 튀는 작은 소리"""
    m = Mix(0.7)
    m.add(thump(165, 80, 0.04), 0.0, 0.7).add(click(rng, 1000, 5000, 0.008), 0.0, 0.5)
    for at, g in ((0.0, 1.0), (0.12, 0.38)):
        for ratio, pg, tau in ((1, 1.0, 0.2), (2.76, 0.5, 0.13), (5.4, 0.25, 0.07), (8.93, 0.1, 0.045)):
            d = tau * 5
            m.add(osc(1320 * ratio, d) * ad(d, 0.002, tau), at, g * pg * 0.6)
    return reverb(m.buf, 0.15, 0.22)


def promote(rng):
    """진급: 다섯 음을 달려 올라가 화음으로 (레벨업보다 크게)"""
    m = Mix(1.0)
    run(m, chime, ("C5", "D5", "E5", "G5", "A5", "C6"), 0.0, 0.045, 0.8, dur=0.3, tau=0.11)
    for n in ("C6", "E6", "G6"):
        m.add(bell(n, 0.7, 0.32), 0.29, 0.6)
    for n in ("C5", "G5"):
        m.add(horn(n, 0.4), 0.29, 0.28)
    sparkle(m, rng, 4, 0.32, 0.7)
    return reverb(m.buf, 0.18, 0.28)


def awaken(rng):
    """각성 · 초월: 차오름 → 쿵 → 두 옥타브를 달려 오르는 음 → 빛나는 큰 화음"""
    m = Mix(1.5)
    m.add(sweep_noise(0.3, 250, 5000, rng, 2.5) * swell(0.3, 2.0, 0.03), 0.0, 0.45)
    m.add(osc(glide(130, 262, 0.3), 0.3, "tri") * swell(0.3, 1.5, 0.03), 0.0, 0.45)
    m.add(thump(170, 80, 0.14), 0.3, 0.8)
    run(m, chime, ("C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6", "G6", "A6", "C7"), 0.3, 0.04, 0.7, dur=0.3, tau=0.12)
    for n, g in (("C5", 0.35), ("E5", 0.3), ("G5", 0.3), ("C6", 0.3)):
        m.add(horn(n, 0.55), 0.74, g)
    for n in ("C6", "E6", "G6", "C7"):
        m.add(bell(n, 0.8, 0.42), 0.74, 0.45)
    sparkle(m, rng, 10, 0.5, 1.25, 0.12)
    return reverb(m.buf, 0.22, 0.38)


def equip(rng):
    """장착: 툭 끼워지는 소리 + 작은 쇠 딸깍"""
    m = Mix(0.22)
    m.add(thump(240, 140, 0.025), 0.0, 0.7).add(click(rng, 2000, 6000, 0.006), 0.0, 0.4)
    _shing(m, 0.012, (2093, 3322), 0.03, 0.22)
    return m.buf


def sell(rng):
    """내보내기: 동전이 내려가며 짤랑"""
    m = Mix(0.55)
    run(m, bell, ("A6", "G6", "E6", "C6"), 0.0, 0.07, 0.8, dur=0.25, tau=0.06)
    m.add(sweep_noise(0.3, 3000, 600, rng, 2.0) * hann(0.3), 0.0, 0.1)
    return reverb(m.buf, 0.12, 0.18)


def quest(rng):
    """미션 · 업적 완료: 도장 쿵 + '따-딩!'"""
    m = Mix(0.7)
    m.add(thump(200, 100, 0.03), 0.0, 0.5)
    m.add(chime("D6", 0.2, 0.07), 0.0, 0.8)
    m.add(bell("G6", 0.5, 0.22), 0.1).add(bell("C7", 0.4, 0.15), 0.1, 0.3).add(bell("G5", 0.5, 0.2), 0.1, 0.35)
    sparkle(m, rng, 2, 0.15, 0.35, 0.1)
    return reverb(m.buf, 0.15, 0.22)


def region_open(rng):
    """새 지역: 북 → 올라가는 나팔 네 음 → 종이 쏟아지는 큰 화음"""
    m = Mix(1.55)
    m.add(thump(160, 80, 0.17), 0.0, 0.8)
    m.add(air(0.5, 2000, 7000, rng, swell(0.5, 2.0, 0.05)), 0.0, 0.1)
    for i, n in enumerate(("C5", "D5", "E5", "G5")):
        m.add(horn(n, 0.115), i * 0.12, 0.6)
        m.add(horn(("G4", "A4", "C5", "E5")[i], 0.115), i * 0.12, 0.35)
    for n, g in (("C4", 0.35), ("C5", 0.4), ("E5", 0.35), ("G5", 0.35), ("C6", 0.6)):
        m.add(horn(n, 0.6), 0.5, g)
    m.add(thump(150, 75, 0.15), 0.5, 0.6)
    run(m, bell, ("C6", "E6", "G6", "C7"), 0.5, 0.06, 0.45, dur=0.7, tau=0.35)
    sparkle(m, rng, 8, 0.6, 1.2, 0.11)
    return reverb(m.buf, 0.25, 0.38)


def record(rng):
    """탑 최고 층: 빠른 셋잇단 → 미 → 솔—"""
    m = Mix(1.0)
    lead = ((0.0, 0.07, "C6"), (0.09, 0.07, "C6"), (0.18, 0.07, "C6"), (0.27, 0.1, "E6"), (0.38, 0.36, "G6"))
    low = ((0.0, 0.07, "G5"), (0.09, 0.07, "G5"), (0.18, 0.07, "G5"), (0.27, 0.1, "C6"), (0.38, 0.36, "E6"))
    for at, d, n in lead:
        m.add(horn(n, d), at, 0.6)
        m.add(bell(n, d + 0.25, 0.12), at, 0.4)
    for at, d, n in low:
        m.add(horn(n, d), at, 0.35)
    m.add(horn("C5", 0.36, 0.0), 0.38, 0.3)
    sparkle(m, rng, 5, 0.4, 0.75, 0.11)
    return reverb(m.buf, 0.18, 0.28)


def buy(rng):
    """구매: '차-칭'"""
    m = Mix(0.6)
    m.add(click(rng, 1500, 5000, 0.006), 0.0, 0.4).add(pluck("G5", 0.15, 0.04), 0.0, 0.7)
    for n in ("C6", "E6"):
        m.add(bell(n, 0.2, 0.07), 0.07, 0.6)
    for n in ("G6", "C7"):
        m.add(bell(n, 0.4, 0.17, 1.2), 0.16, 0.6)
    m.add(air(0.15, 6000, 10000, rng, ad(0.15, 0.002, 0.045)), 0.16, 0.1)
    return reverb(m.buf, 0.14, 0.2)


#: 이름 → (만드는 함수, 크기 종류, 길이 상한 초)
def hit_snap(rng):
    """타격의 날카로운 층: 짧은 '탁' (원작의 타격음은 낮은 '쿵' 뿐이라 그 위에 얹는다 — src/battle/feel.ts)"""
    m = Mix(0.14)
    m.add(click(rng, 1800, 7000, 0.007), 0.0, 1.0)
    m.add(osc(glide(1500, 520, 0.045, 0.6), 0.045) * ad(0.045, 0.001, 0.012), 0.0, 0.6)
    m.add(bp(noise(0.07, rng), 800, 2600) * ad(0.07, 0.001, 0.018), 0.0, 0.45)
    return m.buf


def hit_weak(rng):
    """약점을 찔렀다: 쨍 하고 갈라지는 소리 + 올라가는 맑은 두 음"""
    m = Mix(0.38)
    m.add(click(rng, 3000, 9000, 0.006), 0.0, 0.8)
    m.add(osc(glide(900, 2000, 0.07, 0.7), 0.07, "soft") * ad(0.07, 0.002, 0.03), 0.0, 0.45)
    m.add(bell("E6", 0.3, 0.09, 1.0), 0.012, 0.8).add(bell("B6", 0.26, 0.07, 0.9), 0.055, 0.6)
    m.add(thump(240, 130, 0.035), 0.0, 0.4)
    return reverb(m.buf, 0.1, 0.16)


def hit_block(rng):
    """막힘 · 저항: 울림 없는 둔탁한 '턱'"""
    m = Mix(0.2)
    m.add(thump(300, 170, 0.03), 0.0, 0.8)
    m.add(bp(noise(0.07, rng), 500, 1900) * ad(0.07, 0.001, 0.018), 0.0, 1.0)
    m.add(pluck("G4", 0.12, 0.03), 0.0, 0.4)
    return lp(m.buf, 2400, 3)


def ko(rng):
    """처치: 묵직한 쿵 + 부서지며 흩어지는 소리 + 작은 반짝임"""
    m = Mix(0.55)
    m.add(thump(170, 60, 0.11), 0.0, 1.0)
    m.add(sweep_noise(0.3, 5200, 700, rng, 2.5, 0.6) * ad(0.3, 0.002, 0.09), 0.01, 0.5)
    m.add(click(rng, 2500, 7000, 0.008), 0.0, 0.5)
    sparkle(m, rng, 4, 0.08, 0.3, 0.1)
    return reverb(m.buf, 0.12, 0.2)


SOUNDS = {
    "tap": (tap, "tap", 0.14), "tap_main": (tap_main, "ui", 0.34), "tap_back": (tap_back, "tap", 0.18), "tap_card": (tap_card, "tap", 0.1), "tap_num": (tap_num, "tap", 0.11),
    "ui_open": (ui_open, "ui", 0.3), "ui_close": (ui_close, "ui", 0.28), "ui_tab": (ui_tab, "ui", 0.16), "ui_toggle": (ui_toggle, "ui", 0.2), "ui_deny": (ui_deny, "ui", 0.36),
    "gacha_pull": (gacha_pull, "reward", 0.8), "gacha_flip": (gacha_flip, "soft", 0.2), "gacha_common": (gacha_common, "soft", 0.6), "gacha_rare": (gacha_rare, "reward", 0.8),
    "gacha_hero": (gacha_hero, "reward", 1.1), "gacha_legend": (gacha_legend, "big", 2.0), "gacha_result": (gacha_result, "soft", 0.6),
    "victory": (victory, "big", 1.3), "defeat": (defeat, "battle", 1.1), "star": (star, "reward", 0.4), "ult_cutin": (ult_cutin, "battle", 0.7), "ult_boss": (ult_boss, "battle", 0.85),
    "boss_charge": (boss_charge, "battle", 0.75), "heal": (heal, "battle", 0.7), "buff": (buff, "battle", 0.5), "debuff": (debuff, "battle", 0.5), "dot": (dot, "battle", 0.2),
    "shield": (shield, "battle", 0.6), "revive": (revive, "battle", 0.9),
    "skill_lightning": (skill_lightning, "battle", 0.7), "skill_nature": (skill_nature, "battle", 0.7), "skill_poison": (skill_poison, "battle", 0.75),
    "skill_gravity": (skill_gravity, "battle", 0.85), "skill_light": (skill_light, "battle", 0.8), "skill_dark": (skill_dark, "battle", 0.85),
    "get_dia": (get_dia, "reward", 0.55), "get_ticket": (get_ticket, "reward", 0.5), "claim": (claim, "soft", 0.45), "enhance": (enhance, "reward", 0.7), "promote": (promote, "reward", 1.0),
    "awaken": (awaken, "big", 1.5), "equip": (equip, "soft", 0.22), "sell": (sell, "soft", 0.6), "quest": (quest, "reward", 0.7), "region_open": (region_open, "big", 1.5),
    "record": (record, "big", 1.0), "buy": (buy, "reward", 0.65),
    # 타격감 (2026-12-28): 타격의 날카로운 층 · 약점 · 막힘 · 처치 — 원작의 타격음 (낮은 쿵) 위에 겹쳐 낸다
    "hit_snap": (hit_snap, "battle", 0.14), "hit_weak": (hit_weak, "battle", 0.4), "hit_block": (hit_block, "battle", 0.2), "ko": (ko, "battle", 0.55),
}


# ───────────────────────── 파일 · 검사 ─────────────────────────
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


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<i2").astype(float) / 32768


def envelope(x: np.ndarray) -> np.ndarray:
    """소리의 겉모양 (해석 신호의 크기) 을 1ms 로 고르게 한 것"""
    n = len(x)
    h = np.zeros(n)
    h[0] = 1
    h[1 : (n + 1) // 2] = 2
    if n % 2 == 0:
        h[n // 2] = 1
    env = np.abs(np.fft.ifft(np.fft.fft(x) * h))
    k = max(1, int(SR * 0.001))
    return np.convolve(env, np.ones(k) / k, "same")


def kweight(x: np.ndarray) -> np.ndarray:
    """귀에 들리는 크기에 가깝게 (ITU-R BS.1770 의 K 가중을 흉내): 1.5 kHz 위를 +4 dB, 38 Hz 아래를 던다"""
    return _spec_gain(x, lambda f: (1 + (10 ** (4 / 20) - 1) * f**2 / (f**2 + 1500.0**2)) / np.sqrt(1 + (38.0 / np.maximum(f, 1e-6)) ** 4))


def measure(path: Path) -> dict:
    """다시 풀어서 잰다: 길이 · 최고 크기 · 평균 크기 · 잘린 표본 · 소리의 무게중심 (Hz) · 맨 처음과 맨 끝 열두 표본의 크기 (틱 소리가 없는지)
    · 어택 (첫 음의 겉모양이 10% → 90% 가 되는 시간, ms) · 몸통 (최고에서 -20 dB 안에 있는 길이, ms) · 꼬리 (최고에서 -40 dB 까지, ms)
    · 5 kHz 위의 에너지 비율 (dB) · 들리는 크기 (K 가중, 가장 큰 0.1초의 평균 — 짧은 소리는 짧은 만큼 작게 잡힌다. LUFS 와 비슷한 눈금)"""
    x = decode(path)
    peak = float(np.max(np.abs(x)))
    spec = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    edge = 12
    env = envelope(x)
    top = float(np.max(env))
    # 어택은 첫 음의 것: 처음 10% 를 넘은 뒤 30ms 안의 최고를 그 음의 꼭대기로 본다 (두 음짜리는 둘째 음이 더 클 수 있다)
    i10 = int(np.argmax(env >= 0.1 * top))
    first = float(np.max(env[i10 : i10 + int(SR * 0.03)]))
    i90 = i10 + int(np.argmax(env[i10:] >= 0.9 * first))
    in20 = np.nonzero(env >= top * 0.1)[0]
    in40 = np.nonzero(env >= top * 0.01)[0]
    k = kweight(x) ** 2
    win = int(SR * 0.1)
    best = float(np.max(np.convolve(k, np.ones(win), "full"))) / win
    return {
        "dur": len(x) / SR, "peak": 20 * np.log10(peak + 1e-12), "rms": 20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-12),
        "clip": int(np.sum(np.abs(x) >= 0.999)), "centroid": float(np.sum(f * spec) / (np.sum(spec) + 1e-12)),
        "edge": 20 * np.log10(max(np.max(np.abs(x[:edge])), np.max(np.abs(x[-edge:]))) + 1e-12), "bytes": path.stat().st_size,
        "attack": (i90 - i10) / SR * 1000, "body": (in20[-1] - in20[0]) / SR * 1000, "tail": (in40[-1] - int(np.argmax(env))) / SR * 1000,
        "hi": 10 * np.log10(float(np.sum(spec[f >= 5000])) / (float(np.sum(spec)) + 1e-12) + 1e-12), "loud": 10 * np.log10(best + 1e-12) - 0.691,
    }


def volumes() -> dict:
    """src/sfx.ts 의 VOL (틀 때의 크기 0–1). 적지 않은 것은 0.5"""
    try:
        src = (OUT.parent.parent / "src" / "sfx.ts").read_text(encoding="utf-8")
        body = re.search(r"const VOL[^=]*=\s*\{(.*?)\};", src, re.S).group(1)
        return {k: float(v) for k, v in re.findall(r"(\w+):\s*([0-9.]+)", body)}
    except (OSError, AttributeError):
        return {}


HEAD = f"{'name':<16} {'kind':<7} {'sec':>5} {'peak':>6} {'rms':>6} {'loud':>6} {'play':>6} {'cent':>6} {'>5k':>6} {'att':>5} {'body':>5} {'tail':>5} {'edge':>6} {'KB':>5}"


def line(name: str, kind: str, s: dict, vol: float) -> str:
    play = s["loud"] + 20 * np.log10(vol)
    return (f"{name:<16} {kind:<7} {s['dur']:5.2f} {s['peak']:6.1f} {s['rms']:6.1f} {s['loud']:6.1f} {play:6.1f} {s['centroid']:6.0f} {s['hi']:6.1f} "
            f"{s['attack']:5.1f} {s['body']:5.0f} {s['tail']:5.0f} {s['edge']:6.1f} {s['bytes'] / 1000:5.1f}")


def check(names) -> bool:
    """검사표. loud = 들리는 크기 (파일), play = 틀 때의 크기 (loud + VOL). att · body · tail 은 ms, >5k 는 5 kHz 위 에너지 (dB)"""
    ok = True
    vol = volumes()
    play: dict[str, list[float]] = {}
    print(HEAD)
    for name in names:
        kind = SOUNDS[name][1]
        path = OUT / f"{name}.mp3"
        if not path.exists():
            print(f"{name:<16} MISSING")
            ok = False
            continue
        s = measure(path)
        v = vol.get(name, 0.5)
        play.setdefault(kind, []).append(s["loud"] + 20 * np.log10(v))
        bad = []
        if s["peak"] > -3.0:
            bad.append("too loud")
        if s["peak"] > PEAK[kind] + 1.6 or s["peak"] < PEAK[kind] - 2.5:
            bad.append("peak off target")
        if s["clip"]:
            bad.append("clipped")
        if s["rms"] < -45:
            bad.append("silent")
        if not 0.08 <= s["dur"] <= SOUNDS[name][2] + 0.06:
            bad.append("length")
        if not 300 <= s["centroid"] <= 6500:
            bad.append("centroid")
        if s["edge"] > s["peak"] - 18:
            bad.append("click at edge")
        if s["bytes"] >= MAX_BYTES:
            bad.append("too big")
        if kind in ("tap", "ui"):
            # 누르는 소리: 딱 소리 없이 (어택 2ms 이상), 둥글게 (무게중심 350–2500 Hz), 5 kHz 위는 거의 없게
            if s["attack"] < 2.0:
                bad.append("attack too fast")
            if not 350 <= s["centroid"] <= 2500:
                bad.append("tap centroid")
            if s["hi"] > -30:
                bad.append("harsh >5k")
        if kind == "tap" and not 30 <= s["body"] <= 100 and name != "tap_main":
            bad.append("tap body")
        ok &= not bad
        print(line(name, kind, s, v), "", "  ".join(bad))
    # 종류끼리: 누르는 소리는 팡파르보다 뚜렷이 작아야 한다 (틀 때의 크기로)
    if play.get("big") and (play.get("tap") or play.get("ui")):
        quiet = max(play.get("tap", []) + play.get("ui", []))
        gap = min(play["big"]) - quiet
        print(f"loudest tap/ui {quiet:.1f}  quietest fanfare {min(play['big']):.1f}  gap {gap:.1f} dB")
        if gap < 6:
            print("tap/ui too close to fanfares")
            ok = False
    for kind, v in play.items():
        print(f"  {kind:<7} play {min(v):6.1f} … {max(v):6.1f}  (n={len(v)})")
    return ok


def files(paths) -> int:
    """--file <mp3>…: 이 스크립트가 만들지 않은 파일을 같은 자로 잰다 (빌려 쓰는 소리와 견줄 때)"""
    vol = volumes()
    print(HEAD)
    for p in paths:
        path = Path(p)
        print(line(path.stem, "file", measure(path), vol.get(path.stem, 0.5)))
    return 0


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--file" in sys.argv:
        return files(args)
    names = args or list(SOUNDS)
    for n in names:
        if n not in SOUNDS:
            print("unknown sound:", n)
            return 2
    if "--check" not in sys.argv:
        OUT.mkdir(parents=True, exist_ok=True)
        # 이름마다 정해진 씨앗: 다시 만들어도 같은 잡음 (누르는 소리 다섯은 잡음을 쓰지 않아 차례에서 뺀다 — 예전 소리의 씨앗이 그대로다)
        seeded = [n for n in SOUNDS if SOUNDS[n][1] != "tap" and n != "tap_main"]
        for name in SOUNDS:
            if name not in names:
                continue
            make, kind, cap = SOUNDS[name]
            seed = 1000 + seeded.index(name) if name in seeded else 900
            encode(finish(make(np.random.default_rng(seed)), PEAK[kind], cap, 5000.0 if kind in ("tap", "ui") else 11000.0), OUT / f"{name}.mp3")
    good = check(names)
    print("OK" if good else "FAILED", f"({len(names)} sounds, {sum((OUT / f'{n}.mp3').stat().st_size for n in names if (OUT / f'{n}.mp3').exists()) / 1000:.0f} KB)")
    return 0 if good else 1


if __name__ == "__main__":
    raise SystemExit(main())
