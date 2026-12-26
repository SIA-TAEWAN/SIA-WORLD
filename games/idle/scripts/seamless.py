#!/usr/bin/env python3
"""옆으로 되풀이해 까는 배경 그림의 이음새를 없앤다 (copy-art.py 가 쓴다). 필요: Pillow

원작 그림은 양 끝이 맞지 않는다. 원작 게임은 한 장씩 번갈아 뒤집어 깔아 감추지만, 그러면 해가 둘이 되고 좌우가 똑같은 모양이 생긴다.
여기서는 오른쪽 끝을 왼쪽 끝에 겹쳐 잇는다: 겹친 띠 안에서 두 그림이 가장 비슷한 길을 위에서 아래로 찾아, 그 길에서 넘어간다.
"""
EDGE = 10  # 길은 띠의 양 끝에서 이만큼 (px) 안쪽으로만 지나간다
SAME = 45  # 두 점의 차이(네 값의 거리)가 이보다 작으면 비슷한 곳


def way(cost, lo, hi):
    """cost[y][x] 의 합이 가장 작은 길: 줄마다 x 하나 (한 줄 내려갈 때 옆으로 3칸까지)"""
    best, froms = cost[0], []
    for row in cost[1:]:
        sums, frm = [0.0] * len(row), [0] * len(row)
        for x in range(lo, hi):
            c, frm[x] = min((best[k] + abs(k - x) * 1.2, k) for k in range(max(lo, x - 3), min(hi, x + 4)))
            sums[x] = c + row[x]
        best = sums
        froms.append(frm)
    x = min(range(lo, hi), key=lambda k: best[k])
    out = [x]
    for frm in reversed(froms):
        x = frm[x]
        out.append(x)
    return out[::-1]


def reach(diff, line, step, thin):
    """길에서 한쪽(step)으로 섞을 폭: 두 그림이 비슷하게 이어지는 데까지 (적어도 thin). 이웃한 줄과 고르게 한다"""
    raw = []
    for row, x in zip(diff, line):
        n = 0
        while 0 <= x + step * (n + 1) < len(row) and row[x + step * (n + 1)] < SAME:
            n += 1
        raw.append(n)
    for f in (min, lambda v: sum(v) / len(v)):
        raw = [f(raw[max(0, y - 6):y + 7]) for y in range(len(raw))]
    return [max(thin, min(n, x if step < 0 else len(row) - 1 - x)) for n, x, row in zip(raw, line, diff)]


def join(img, part):
    """오른쪽 끝을 왼쪽 끝에 폭의 part 만큼 겹쳐, 되풀이해도 이어지는 그림을 만든다. 폭은 겹친 만큼 준다"""
    src = img.convert('RGBA').convert('RGBa')  # 투명한 가장자리가 어두워지지 않게 알파를 곱해 둔 값으로 섞는다
    w, h = src.size
    b = round(w * part / 2) * 2
    p = src.load()
    old = [[p[w - b + x, y] for x in range(b)] for y in range(h)]  # 원래 오른쪽 끝
    new = [[p[x, y] for x in range(b)] for y in range(h)]  # 원래 왼쪽 끝
    diff = [[sum((i - j) ** 2 for i, j in zip(*two)) ** 0.5 for two in zip(*rows)] for rows in zip(old, new)]
    # 무늬의 테두리를 가로지르지 않게 두 칸 옆의 차이도 본다
    line = way([[d[x] + 0.5 * (d[max(0, x - 2)] + d[min(b - 1, x + 2)]) + 1.5 for x in range(b)] for d in diff], EDGE, b - EDGE)
    # 하늘처럼 비슷한 곳은 넓게 섞어 색의 경계를 없애고, 무늬가 다른 곳은 좁게 섞어 두 그림이 겹쳐 보이지 않게 한다. 안개 낀 먼 풍경은 조금 넓게
    left, right = (reach(diff, line, step, 4 if img.mode == 'RGBA' else 10) for step in (-1, 1))
    out = src.crop((0, 0, w - b, h))  # 겹친 띠가 새 그림의 왼쪽 끝이 된다: 새 오른쪽 끝은 원래 그림에서 바로 옆 열이라 저절로 이어진다
    o = out.load()
    for y in range(h):
        for x in range(b):
            d = x - line[y]
            t = max(0.0, min(1.0, 0.5 + d / 2 / (left[y] if d < 0 else right[y])))
            t = t * t * (3 - 2 * t)
            o[x, y] = tuple(round(i + (j - i) * t) for i, j in zip(old[y][x], new[y][x]))
    return out.convert('RGBA').convert(img.mode)
