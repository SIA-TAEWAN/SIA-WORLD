#!/usr/bin/env python3
"""PRD '예상 진행' 표를 만든 성장 계산 (개발 전 초안).

    python3 games/idle/scripts/pace.py

게임 규칙(_shared/idle)이 생기면 그 규칙으로 도는 계산으로 바꾸고 이 파일은 지운다.
빠진 것: 치명타 · 펫 · 환생 선택 보너스 · 기사가 쓰러지는 경우.
"""

# 엘리멘탈 나이츠 game/data/balance.json 의 exp (레벨 1 → 2 부터)
EXP = [
    170, 470, 900, 1470, 2170, 3000, 3970, 5070, 6300, 7670, 8850, 10100, 11600, 13100, 14800, 16700, 18800,
    21000, 23500, 26100, 29000, 32200, 35600, 39400, 43500, 47900, 52700, 57900, 63600, 69700, 76400, 83600,
    91400, 99900, 109000, 119000, 130000, 141000, 154000, 167000, 188000, 212000, 239000, 269000, 304000,
    343000, 388000, 440000, 499000, 568000, 615000, 665000, 719000, 778000, 841000, 908000, 981000, 1060000,
    1140000, 1240000, 1330000, 1440000, 1550000, 1670000, 1800000, 1940000, 2090000, 2260000, 2430000,
    2620000, 2820000, 3030000, 3260000, 3510000, 3780000, 4070000, 4370000, 4700000, 5060000, 5430000,
    6150000, 6980000, 7940000, 9060000, 10400000, 11900000, 13800000, 16100000, 18800000, 22200000, 23900000,
    25600000, 27500000, 29500000, 31700000, 34000000, 36400000, 39100000,
]

ELEMENT = {'fire': 1.3, 'wind': 1.15, 'water': 0.85, 'earth': 0.85}
STRONG = {'fire': 'wind', 'wind': 'earth', 'earth': 'water', 'water': 'fire'}
JOIN = ['fire', 'wind', 'water', 'earth']  # 합류 순서 (첫 기사 + 5 · 10 · 15스테이지)
# 10스테이지마다의 원소 (120스테이지에서 되풀이)
BANDS = ['wind', 'wind', 'earth', 'earth', 'water', 'water', 'fire', 'fire', 'wind', 'water', 'fire', 'earth']

KILLS = 15          # 스테이지마다 잡을 수
BOSS_SEC = 30
TRAIN_COST = 160    # 공격 · 체력에 골드를 반씩 = 80 의 두 배
GEAR_PER_TIER = 0.3 # 장비 공격 합: 단계마다 +30% (희귀 · 강화 +4~5 쯤)


def hp(s): return 80 * 1.15 ** (s - 1)
def gold(s): return 5 * 1.09 ** (s - 1)
def is_boss(s): return s % 10 == 0
def boss_hp(s): return hp(s) * (40 if s % 20 == 0 else 20)


def simulate(days=90, online_min=30, visits=2, cap_h=12, rebirth=True):
    st = dict(level=1, exp=0.0, gold=0.0, train=0, stage=1, best=1, stones=0, kills=0.0)
    first, levels, births = {}, [], []
    last_up = last_birth_stage = 0

    def power():
        have = JOIN[:1 + sum(st['best'] > n for n in (5, 10, 15))]
        foe = BANDS[(st['stage'] - 1) % 120 // 10]
        total = sum(ELEMENT[k] * (1.2 if STRONG[k] == foe else 0.8 if STRONG[foe] == k else 1) for k in have)
        lead = 1.3 if any(STRONG[k] == foe for k in have) else 1
        lv = st['level']
        job = 1 if lv < 10 else 1.6 if lv < 50 else 2.2 if lv < 80 else 3
        return (12 + 4 * lv) * job * total * lead * 1.04 ** st['train'] * (1 + GEAR_PER_TIER * st['best'] / 10) * 2 ** st['stones']

    def hunt(sec, rate=1.0):
        s = st['stage']
        n = min(0.8, 1 / (1.25 + hp(s) / power())) * rate * sec
        st['gold'] += n * gold(s)
        st['exp'] += n * (6 + 4 * min(s, 120))
        while st['level'] < 99 and st['exp'] >= EXP[st['level'] - 1]:
            st['exp'] -= EXP[st['level'] - 1]
            st['level'] += 1
        while st['gold'] >= TRAIN_COST * 1.1 ** st['train']:
            st['gold'] -= TRAIN_COST * 1.1 ** st['train']
            st['train'] += 1
        return n

    def beat_boss(): return boss_hp(st['stage']) / power() <= BOSS_SEC

    for day in range(days):
        for _ in range(visits):
            left = (60 if day == 0 else online_min) * 60 / visits  # 첫날은 1시간
            while left > 0:
                left -= 10
                st['kills'] += hunt(10)
                if st['kills'] >= KILLS:
                    if not is_boss(st['stage']) or beat_boss():
                        st['stage'] += 1
                    st['kills'] = 0
                    if st['stage'] > st['best']:
                        st['best'], last_up = st['stage'], day
                        if (st['best'] - 1) % 20 == 0:
                            first[st['best'] - 1] = day + 1
            # 하루 넘게 막혀 있고, 지난 환생보다 10스테이지 더 갔으면 환생
            cleared = st['stage'] - 1
            if rebirth and cleared >= 60 and cleared >= last_birth_stage + 10 and day - last_up >= 1:
                births.append(day + 1)
                last_birth_stage = cleared
                st.update(stones=st['stones'] + 1, stage=max(1, (st['best'] - 1) // 20 * 10 + 1), train=0, gold=0.0, kills=0.0)
                for _ in range(30):  # 환생 뒤 5분 더 사냥
                    st['kills'] += hunt(10)
                    while st['kills'] >= KILLS:
                        if is_boss(st['stage']) and not beat_boss():
                            st['kills'] = 0
                            break
                        st['stage'] += 1
                        st['kills'] -= KILLS
                st['best'] = max(st['best'], st['stage'])
            hunt(min(cap_h, 24 / visits - online_min / 60 / visits) * 3600, 0.5)
        levels.append(st['level'])
    return first, levels, births


if __name__ == '__main__':
    for name, opt in [
        ('하루 2번, 모두 30분', {}),
        ('하루 2번, 모두 10분', dict(online_min=10)),
        ('하루 1번, 10분', dict(online_min=10, visits=1)),
        ('환생을 안 함, 30분', dict(rebirth=False)),
    ]:
        first, levels, births = simulate(**opt)
        days = ' · '.join(f'{s}: {first[s]}일' if s in first else f'{s}: 못 깸' for s in (40, 60, 80, 100, 120))
        lv = ' · '.join(f'Lv{n} {next((i + 1 for i, v in enumerate(levels) if v >= n), "-")}일' for n in (10, 50, 80, 99))
        print(f'{name} | {days} | 환생 {len(births)}번 | {lv}')
