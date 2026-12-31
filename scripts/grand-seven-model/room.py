"""Room around the GRAND SEVEN table ("月夜の水盤の庭"). bpy 5.3.0.

座標は画面(three.js)の値で書く。x は右、y は高さ、z は手前(プレイヤー側)。原点は卓の布の中央。
明かりと影は頂点の色に焼き込み、照明を使わない材質1つで、まとまりごとに1つの形にして出力する。
色は、画面に出したい色(sRGB、0〜255)で計算し、出力の直前に線形の値にする。

作り直し(リポジトリの一番上で): python scripts/grand-seven-model/room.py  # public/grand-seven/room.glb
"""
from math import atan2, cos, exp, hypot, pi, sin, tau
from pathlib import Path
from random import Random

import bpy

OUT = Path(__file__).resolve().parents[2] / "public/grand-seven/room.glb"
FLOOR = -.735                                   # 卓の脚の下端
LEFT, RIGHT, FAR, NEAR = -5.4, 5.4, -7.7, 3.7   # 床の範囲(3:4〜21:9 の画面の四隅が収まる)
CZ, RX, RZ = .1, 2.6, 1.72                      # 石の舞台(楕円)の中心の z と半径
RIM = .035                                      # 舞台の金の縁の幅の半分
RANDOM = Random(222)

GOLD, GOLD_DARK, GOLD_LIGHT = (201, 163, 86), (141, 108, 48), (226, 190, 112)
BLACK_STONE = (30, 33, 37)
WATER, STAGE = (7, 26, 31), (23, 25, 27)
FLOATING = ((-2.75, -.9), (2.72, -1.05), (1.55, -2.1), (-1.55, -2.15), (2.8, .08), (-2.8, .55))
STONE = ((-1.66, -1.55), (1.66, -1.55))

sections = {}


def mix(base, color, alpha):
    return tuple(b + (c - b) * alpha for b, c in zip(base, color))


def scale(color, k):
    return tuple(min(255, c * k) for c in color)


def smooth(edge0, edge1, value):
    t = min(1, max(0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)


def front(z):
    """手前は、下の操作のボタンの後ろになるので暗くする。"""
    return 1 - .5 * smooth(.6, 2.3, z)


def falloff(x, z, center, radius):
    return max(0, 1 - hypot(x - center[0], z - center[1]) / radius)


def mottle(x, z):
    """石の細かな濃淡(頂点ごと)。"""
    return (sin(x * 61.7 + z * 17.3) * sin(z * 47.9 - x * 23.1) + sin(x * 13.1 - z * 29.7)) / 2


# ---------- 床の色 ----------
def water_color(x, z):
    color = mix(WATER, (150, 190, 220), .3 * falloff(x, z, (-3.6, -2.4), 3.2))
    for spot in FLOATING:
        color = mix(color, (255, 160, 70), .45 * falloff(x, z, spot, .75))
    for spot in STONE:
        color = mix(color, (255, 190, 110), .3 * falloff(x, z, spot, .85))
    return shade_floor(x, z, color)


def stage_color(x, z):
    color = scale(STAGE, 1 + .16 * mottle(x, z))
    # 磨いた石の映り込み: 斜めの淡い帯と、両わきの灯籠の色。
    band = max(exp(-((x + .35 * z - offset) / .16) ** 2) for offset in (-2.05, 1.7))
    color = mix(color, (120, 140, 165), .1 * band)
    for spot in FLOATING + STONE:
        color = mix(color, (255, 170, 85), .17 * falloff(x, z, spot, 1.15))
    color = mix(color, (255, 200, 140), .07 * falloff(x, z, (0, 0), 2.6))
    return shade_floor(x, z, color)


def gold_floor_color(x, z, strength=1.0):
    """舞台の金の縁と線。向きで明るさを変えて、金属に見せる。"""
    angle = atan2((z - CZ) / RZ, x / RX)
    glint = .84 + .3 * max(0, cos(2 * angle + 2.2)) ** 3 + .07 * mottle(x * .4, z * .4)
    # 手前の金は、下の操作のボタンの後ろで目立たないように沈める。
    strength *= 1 - .82 * smooth(.25, 1.15, z)
    return shade_floor(x, z, mix(STAGE, scale(GOLD, glint), strength))


def shade_floor(x, z, color):
    """卓の下の影と、手前の暗さ。"""
    shadow = .85 * max(0, 1 - hypot(x / 2.9, (z - .08) / 1.6))
    return scale(color, (1 - shadow) * front(z))


# ---------- 形を足す ----------
def face(section, points, colors):
    """1つの面を足す。points は面の周の順(材質は両面)、colors は角ごとの色か、面の色。"""
    verts, lookup, faces, corner_colors = sections.setdefault(section, ([], {}, [], []))
    if not isinstance(colors[0], (tuple, list)):
        colors = [colors] * len(points)
    indices = []
    for point in points:
        key = tuple(round(value, 5) for value in point)
        if key not in lookup:
            lookup[key] = len(verts)
            verts.append(key)
        indices.append(lookup[key])
    faces.append(indices)
    corner_colors.extend(colors)


def lit(color, normal, point, gloss=0.0):
    """焼き込みの明かり。上と手前と左を明るくし、磨いた素材には照り返しを足す。"""
    nx, ny, nz = normal
    k = .5 + .55 * max(0, ny) + .28 * max(0, nz) + .2 * max(0, -nx)
    result = scale(color, k * front(point[2]))
    highlight = max(0, -.35 * nx + .8 * ny + .48 * nz) ** 14
    return mix(result, (255, 236, 196), gloss * highlight)


def flat(section, points, color):
    """水や床の上の薄い飾り(上向きの面)。"""
    face(section, points, scale(color, front(sum(p[2] for p in points) / len(points))))


def ring_points(x, z, radius_x, radius_z, y, count, turn=0.0):
    return [(x + radius_x * cos(turn - tau * i / count), y, z + radius_z * sin(turn - tau * i / count))
            for i in range(count)]


def lathe(section, x, z, profile, color, sides, gloss=0.0, turn=0.0, glow=False):
    """profile: [(半径, 床からの高さ)] を下から順に。glow は光る面(高さで色を変える)。"""
    rings = [ring_points(x, z, r, r, FLOOR + h, sides, turn) for r, h in profile]
    for (r0, h0), (r1, h1), low, high in zip(profile, profile[1:], rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            points = [low[i], low[j], high[j], high[i]]
            middle = turn - tau * (i + .5) / sides
            rise, spread = h1 - h0, r0 - r1
            length = hypot(rise, spread) or 1
            normal = (cos(middle) * rise / length, spread / length, sin(middle) * rise / length)
            if glow:
                face(section, points, [color[0], color[0], color[1], color[1]])
            else:
                face(section, points, [lit(color, normal, p, gloss) for p in points])


def disc(section, x, z, radius, height, color, sides, gloss=0.0, turn=0.0):
    points = ring_points(x, z, radius, radius, FLOOR + height, sides, turn)
    face(section, points, [lit(color, (0, 1, 0), p, gloss) for p in points])


def box(section, center, size, color, gloss=0.0, bottom=False):
    cx, cy, cz = center
    w, h, d = (value / 2 for value in size)
    p = [(cx + sx * w, FLOOR + cy + sy * h, cz + sz * d)
         for sy in (-1, 1) for sz in (-1, 1) for sx in (-1, 1)]
    sides = [((4, 6, 7, 5), (0, 1, 0)), ((2, 3, 7, 6), (0, 0, 1)), ((0, 4, 5, 1), (0, 0, -1)),
             ((0, 2, 6, 4), (-1, 0, 0)), ((1, 5, 7, 3), (1, 0, 0))]
    if bottom:
        sides.append(((0, 1, 3, 2), (0, -1, 0)))
    for corners, normal in sides:
        points = [p[i] for i in corners]
        face(section, points, [lit(color, normal, point, gloss) for point in points])


# ---------- 床(舞台と水面を、重ならない1枚の面にする) ----------
def stage_point(angle, grow_x, grow_z):
    return (grow_x * cos(angle), FLOOR, CZ + grow_z * sin(angle))


def floor():
    lines = (.62, .82)
    half = .009
    # 放射状の線(.82 から縁まで)の両端の角度。
    spokes = []
    for i in range(18):
        a = i / 18 * tau
        width = half / hypot(RX * .91 * sin(a), RZ * .91 * cos(a))
        spokes.append((a - width, a + width))
    corners = [atan2((z - CZ) / RZ, x / RX) % tau for x in (LEFT, RIGHT) for z in (FAR, NEAR)]
    angles = sorted([i / 168 * tau for i in range(168)]
                    + [edge % tau for pair in spokes for edge in pair] + corners)
    angles = [a for i, a in enumerate(angles) if i == 0 or a - angles[i - 1] > 1e-4]

    def is_spoke(a0, a1):
        middle = (a0 + a1) / 2
        return any((middle - low) % tau < high - low for low, high in spokes)

    # 内側から外側への楕円の半径と、次の楕円との間の面の種類。
    rings = [(0, 0, "stone")]
    rings += [(RX * f, RZ * f, "stone") for f in (.1, .2, .3, .4, .5)]
    for f, after in ((lines[0], (.72,)), (lines[1], (.88, .94))):
        rings.append((RX * f - half, RZ * f - half, "line"))
        rings.append((RX * f + half, RZ * f + half, "stone"))
        rings += [(RX * a, RZ * a, "stone") for a in after]
    rings += [(RX - RIM, RZ - RIM, "rim"), (RX + RIM, RZ + RIM, None)]

    for i, a0 in enumerate(angles):
        a1 = angles[(i + 1) % len(angles)] + (tau if i + 1 == len(angles) else 0)
        spoke = is_spoke(a0, a1)
        for (x0, z0, kind), (x1, z1, _) in zip(rings, rings[1:]):
            points = [stage_point(a0, x0, z0), stage_point(a1, x0, z0),
                      stage_point(a1, x1, z1), stage_point(a0, x1, z1)]
            if x0 == 0:
                points = points[1:]
            inside_spokes = x0 > RX * lines[1]
            if kind == "rim":
                colors = [gold_floor_color(p[0], p[2]) for p in points]
            elif kind == "line" or (spoke and inside_spokes):
                colors = [gold_floor_color(p[0], p[2], .55) for p in points]
            else:
                colors = [stage_color(p[0], p[2]) for p in points]
            face("Floor", points, colors)

        # 水面: 縁の楕円から、床の端の長方形まで。
        def ray(angle):
            start = stage_point(angle, RX + RIM, RZ + RIM)
            dx, dz = start[0], start[2] - CZ
            reach = min((RIGHT / abs(dx)) if dx else 1e9,
                        ((NEAR - CZ) / dz) if dz > 0 else ((FAR - CZ) / dz) if dz < 0 else 1e9)
            end = (dx * reach, FLOOR, CZ + dz * reach)
            length = hypot(end[0] - start[0], end[2] - start[2])
            band = min(.07, length / 2)
            steps = [0, band] + [band + (length - band) * (k / 30) ** 1.4 for k in range(1, 31)]
            return [(start[0] + (end[0] - start[0]) * d / length, FLOOR,
                     start[2] + (end[2] - start[2]) * d / length) for d in steps]

        low, high = ray(a0), ray(a1)
        for k in range(len(low) - 1):
            points = [low[k], high[k], high[k + 1], low[k + 1]]
            # いちばん内側の帯は、舞台の縁の下の影(舞台に厚みがあるように見せる)。
            colors = [scale(water_color(p[0], p[2]), .35 if k == 0 and j < 2 else 1)
                      for j, p in enumerate(points)]
            face("Floor", points, colors)


def on_stage(x, z, margin=1.04):
    return hypot(x / (RX * margin), (z - CZ) / (RZ * margin)) < 1


def water():
    """水の筋と、灯籠のまわりの波紋。"""
    placed = 0
    while placed < 560:
        x, z = RANDOM.uniform(LEFT + .1, RIGHT - .5), RANDOM.uniform(FAR + .1, NEAR - .1)
        if on_stage(x, z, 1.08) or on_stage(x + .36, z, 1.08):
            continue
        placed += 1
        color = mix(water_color(x + .18, z), (130, 180, 200), RANDOM.uniform(.05, .15))
        points = [(x, z), (x + .18, z - .018), (x + .36, z)]
        for (ax, az), (bx, bz) in zip(points, points[1:]):
            face("Water", [(ax, FLOOR + .0015, az - .006), (ax, FLOOR + .0015, az + .006),
                           (bx, FLOOR + .0015, bz + .006), (bx, FLOOR + .0015, bz - .006)], color)
    for spot in FLOATING:
        for radius in (.21, .31, .43):
            count = 36
            for i in range(count):
                quad = []
                for k, r in ((i, radius - .007), (i + 1, radius - .007), (i + 1, radius + .007), (i, radius + .007)):
                    a = tau * k / count
                    quad.append((spot[0] + r * cos(a), FLOOR + .0018, spot[1] + r * sin(a)))
                middle_x, middle_z = (quad[0][0] + quad[2][0]) / 2, (quad[0][2] + quad[2][2]) / 2
                if not on_stage(middle_x, middle_z, 1.03):
                    face("Water", quad, mix(water_color(middle_x, middle_z), (255, 195, 125), .2))


def koi():
    for x, z, turn, color in ((-2.95, -1.95, .5, (216, 100, 46)), (-2.45, -2.45, .9, (232, 221, 201)),
                              (3.1, -.45, 1.9, (216, 100, 46)), (-3.2, .1, -1.2, (200, 77, 34)),
                              (2.15, -2.55, 2.8, (217, 162, 60))):
        def at(u, v, h=.004):
            return (x + u * cos(turn) - v * sin(turn), FLOOR + h, z + u * sin(turn) + v * cos(turn))

        body = [(.19, 0), (.15, .038), (.06, .058), (-.05, .044), (-.15, .012), (-.15, -.012),
                (-.05, -.044), (.06, -.058), (.15, -.038)]
        flat("Koi", [at(u, v) for u, v in reversed(body)], color)
        flat("Koi", [at(-.14, 0), at(-.28, -.08), at(-.24, 0)], scale(color, .85))
        flat("Koi", [at(-.14, 0), at(-.24, 0), at(-.28, .08)], scale(color, .85))
        for side in (-1, 1):
            fin = [at(.07, side * .045), at(-.01, side * .105), at(.0, side * .04)]
            flat("Koi", fin if side < 0 else fin[::-1], scale(color, .75))
        back = [at(u, v, .006) for u, v in ((.11, 0), (.03, .014), (-.09, 0), (.03, -.014))]
        flat("Koi", back, mix(color, (255, 236, 210), .35))


def lotus():
    pads = ((-3.25, -.6, .2), (-3.55, -.3, .13), (-2.95, -.25, .11), (3.2, -1.34, .19),
            (3.55, -1.09, .12), (.3, -2.3, .17), (.65, -2.45, .11), (-.9, -2.15, .14))
    for x, z, radius in pads:
        green = (46, 106, 74) if radius > .15 else (36, 88, 63)
        start = RANDOM.uniform(0, tau)
        edge = [start + tau * .92 * i / 20 for i in range(21)]
        for i in range(20):
            a0, a1 = edge[i], edge[i + 1]
            points = [(x, FLOOR + .005, z), (x + radius * cos(a1), FLOOR + .003, z + radius * sin(a1)),
                      (x + radius * cos(a0), FLOOR + .003, z + radius * sin(a0))]
            vein = 1.14 if i % 4 == 0 else 1
            colors = [scale(green, 1.25 * front(z)), scale(green, .85 * vein * front(z)),
                      scale(green, .85 * front(z))]
            face("Lily pads", points, colors)
    for x, z in ((-3.25, -.6), (3.2, -1.34), (.3, -2.3)):
        for count, reach, lift, width, turn in ((10, .125, .05, .036, 0), (7, .08, .085, .028, .4)):
            for i in range(count):
                a = tau * i / count + turn
                ux, uz = cos(a), sin(a)
                base = (x + ux * .015, FLOOR + .012, z + uz * .015)
                tip = (x + ux * reach, FLOOR + lift, z + uz * reach)
                sides = [(x + ux * reach * .55 - uz * s * width, FLOOR + lift * .62,
                          z + uz * reach * .55 + ux * s * width) for s in (1, -1)]
                colors = [(190, 108, 132), (232, 168, 184), (250, 214, 222)]
                face("Lotus", [base, sides[0], tip], colors)
                face("Lotus", [base, tip, sides[1]], [colors[0], colors[2], colors[1]])
        lathe("Lotus", x, z, [(.03, .025), (.03, .05)], (255, 205, 100), 8)
        disc("Lotus", x, z, .03, .05, (255, 216, 115), 8)


def maple_leaves():
    """水に散る紅葉。手前(下の操作のボタンの後ろ)には置かない。"""
    placed = 0
    while placed < 34:
        a, r = RANDOM.uniform(0, tau), RANDOM.uniform(1.12, 1.57)
        x, z = 2.7 * cos(a) * r, CZ + 1.8 * sin(a) * r
        # 右奥の一部は、席6の視点でボタンの後ろになる。
        # 灯籠の台に埋まる位置には置かない(距離は、台の端と葉の大きさの和)。
        if any(hypot(x - a, z - b) < .27 for a, b in FLOATING) or any(hypot(x - a, z - b) < .37 for a, b in STONE):
            continue
        if z > .55 or hypot(x - 2.2, z + 1.6) < .4 or on_stage(x, z, 1.08) or x < LEFT + .2 or x > RIGHT - .2:
            continue
        placed += 1
        color = (184, 64, 42) if RANDOM.random() > .4 else (217, 138, 43)
        turn = RANDOM.uniform(0, tau)
        # もみじの形(葉の先の向きを 0 度として、片側の輪郭を鏡写しにする)と、短い軸。
        half = ((0, 1), (17, .42), (44, .9), (68, .36), (102, .7), (128, .26), (158, .34))
        shape = [*half, (180, .16), *((-angle, radius) for angle, radius in reversed(half[1:]))]

        def at(angle, radius, height=.006):
            a = turn + angle * pi / 180
            return (x + radius * cos(a), FLOOR + height, z + radius * sin(a))

        outline = [at(angle, radius * .068) for angle, radius in shape]
        center = at(0, 0, .008)
        for i in range(len(outline)):
            face("Maple leaves", [center, outline[i], outline[(i + 1) % len(outline)]],
                 [scale(color, 1.18), color, color])
        face("Maple leaves", [at(95, .004), at(180, .05), at(-95, .004)], scale(color, .7))


def floating_lanterns():
    paper = ((255, 184, 92), (255, 222, 156))
    for x, z in FLOATING:
        section = "Floating lanterns"
        box(section, (x, .022, z), (.27, .034, .27), (111, 85, 48), .35)
        box(section, (x, .044, z), (.235, .012, .235), GOLD_DARK, .5)
        # 灯りの紙(下が濃く、上が明るい)。
        lathe(section, x, z, [(.123, .05), (.123, .13)], (paper[0], paper[1]), 4, turn=pi / 4, glow=True)
        lathe(section, x, z, [(.123, .13), (.123, .235)], (paper[1], paper[0]), 4, turn=pi / 4, glow=True)
        for dx in (-.087, .087):
            for dz in (-.087, .087):
                box(section, (x + dx, .143, z + dz), (.018, .19, .018), GOLD, .6)
        for offset in (-.087, .087):
            box(section, (x, .24, z + offset), (.196, .018, .022), GOLD_LIGHT, .6)
            box(section, (x + offset, .24, z), (.022, .018, .152), GOLD_LIGHT, .6)
        # 上の開いた口から見える、灯りの芯。
        top = ring_points(x, z, .108, .108, FLOOR + .232, 4, pi / 4)
        center = (x, FLOOR + .232, z)
        for i in range(4):
            face(section, [center, top[i], top[(i + 1) % 4]], [(255, 244, 205), paper[0], paper[0]])


def stone_lanterns():
    """黒い石と金の笠。斜め上から見ても明かりの窓が見えるように、笠は小さく、窓は大きくする。"""
    section = "Stone lanterns"
    for x, z in STONE:
        hexagon = {"sides": 6, "turn": pi / 6}
        lathe(section, x, z, [(.3, 0), (.29, .07), (.2, .11)], BLACK_STONE, gloss=.3, **hexagon)
        disc(section, x, z, .2, .11, BLACK_STONE, 6, .3, pi / 6)
        lathe(section, x, z, [(.105, .11), (.075, .2), (.07, .4), (.095, .46)], BLACK_STONE, 10, .5)
        lathe(section, x, z, [(.095, .46), (.185, .5), (.185, .53)], GOLD, gloss=.6, **hexagon)
        disc(section, x, z, .185, .53, GOLD_DARK, 6, .4, pi / 6)
        # 明かりの窓。
        lathe(section, x, z, [(.14, .53), (.14, .64)], ((255, 170, 74), (255, 232, 170)), 6,
              turn=pi / 6, glow=True)
        lathe(section, x, z, [(.14, .64), (.14, .75)], ((255, 232, 170), (255, 188, 96)), 6,
              turn=pi / 6, glow=True)
        for i in range(6):
            a = pi / 6 - tau * i / 6
            box(section, (x + .14 * cos(a), .64, z + .14 * sin(a)), (.022, .22, .022), GOLD, .6)
        lathe(section, x, z, [(.145, .63), (.145, .65)], GOLD, gloss=.6, **hexagon)
        # 笠と宝珠。
        lathe(section, x, z, [(.16, .75), (.205, .765), (.1, .825), (.035, .85)], GOLD, gloss=.75,
              **hexagon)
        lathe(section, x, z, [(.028, .85), (.045, .876), (.026, .902), (.002, .925)], GOLD_LIGHT, 8, .7)


def bamboo_fence():
    section = "Bamboo fence"
    z = -1.82
    for i in range(-9, 10):
        x = i * .105
        tall = i % 5 == 0
        height = .46 if tall else .36
        color = (146, 124, 58) if tall else (110, 104, 52)
        lathe(section, x, z, [(.032, 0), (.032, height)], color, 8, .25)
        disc(section, x, z, .032, height, scale(color, 1.15), 8)
        for node in (.13, height - .04):
            lathe(section, x, z, [(.0325, node - .008), (.036, node), (.0325, node + .008)],
                  scale(color, .7), 8)
    for height in (.1, .27):
        box(section, (0, height, z + .045), (1.98, .034, .034), (70, 52, 24), .2, bottom=True)
        for i in range(-9, 10, 3):
            box(section, (i * .105, height, z + .05), (.022, .044, .04), GOLD_DARK, .4)


# ---------- 出力 ----------
def linear(value):
    value = min(255, max(0, value)) / 255
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def export():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # 放射の出力は KHR_materials_unlit として出力され、画面は焼き込んだ色をそのまま描く。
    surface = bpy.data.materials.new("Garden baked radiance")
    surface.use_nodes = True
    nodes = surface.node_tree.nodes
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    emission = nodes.new("ShaderNodeBackground")
    colors = nodes.new("ShaderNodeVertexColor")
    colors.layer_name = "Radiance"
    surface.node_tree.links.new(colors.outputs["Color"], emission.inputs["Color"])
    surface.node_tree.links.new(emission.outputs[0], output.inputs["Surface"])

    total = 0
    for name, (verts, _, faces, corner_colors) in sections.items():
        data = bpy.data.meshes.new(name)
        data.from_pydata([(x, -z, y) for x, y, z in verts], [], faces)
        data.materials.append(surface)
        attribute = data.color_attributes.new(name="Radiance", type="BYTE_COLOR", domain="CORNER")
        data.color_attributes.active_color = attribute
        assert len(attribute.data) == len(corner_colors), name
        attribute.data.foreach_set(
            "color", [v for color in corner_colors for v in (*(linear(c) for c in color), 1)])
        data.update()
        data.calc_loop_triangles()
        total += len(data.loop_triangles)
        bpy.context.collection.objects.link(bpy.data.objects.new(name, data))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format="GLB", export_vertex_color="ACTIVE",
        export_normals=False, export_texcoords=False,
    )
    print(f"{OUT}: {total} triangles, {len(sections)} batches, {OUT.stat().st_size} bytes")


if __name__ == "__main__":
    floor()
    water()
    koi()
    lotus()
    maple_leaves()
    floating_lanterns()
    stone_lanterns()
    bamboo_fence()
    export()
