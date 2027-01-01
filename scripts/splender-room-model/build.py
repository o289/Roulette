"""Room around the SPLENDER ROULETTE table ("シルクロードの商店街"). bpy 5.3.0.

昼の市場通り(day)、夕暮れの隊商宿(dusk)、夜のランタン市(night)の3つを出力する。
座標は画面(three.js)の値で書く。x は右、y は高さ、z は手前(プレイヤー側)。原点は卓の布の中央。
面を足す部品と出力は GRAND SEVEN の部屋(`scripts/grand-seven-model/room.py`)を使う。
明かりと影は頂点の色に焼き込み、照明を使わない材質1つで出力する。
形と色の見本は `assets/splender-area-review/`。

作り直し(リポジトリの一番上で): python scripts/splender-room-model/build.py  # public/splender-roulette/room/
引数に day / dusk / night を渡すと、その部屋だけを作る。
"""
import importlib.util
import sys
from math import atan2, cos, hypot, pi, sin, tau
from pathlib import Path
from random import Random

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("room", REPO / "scripts/grand-seven-model/room.py")
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)

OUT = REPO / "public/splender-roulette/room"
FLOOR = -.8                       # 卓の脚の下端
GROUND = -.16                     # 砂の高さ(土台の上面からの差)
SAND = (212, 172, 112)
BRICK = ((198, 156, 102), (184, 140, 90), (210, 170, 116), (172, 130, 84))
SPICES = ((196, 60, 40), (226, 160, 36), (112, 128, 52), (150, 80, 40), (214, 106, 40), (120, 50, 90))
CREAM = (238, 220, 180)
RANDOM = Random()


# ---------- 面を足す部品 ----------
def P(x, z, h=0.0):
    """h は卓の脚の下端からの高さ。"""
    return (x, FLOOR + h, z)


def flat(section, points, color):
    """(x, z, 高さ) の点で面を足す。"""
    R.face(section, [P(x, z, h) for x, z, h in points], color)


def tone(color, k):
    """時間帯の色合いを掛ける。k は (R,G,B) の倍率。"""
    return tuple(min(255, int(v * m)) for v, m in zip(color, k))


def rot(x, z, a, dx, dz):
    return (x + dx * cos(a) - dz * sin(a), z + dx * sin(a) + dz * cos(a))


def poly(section, points, h, color):
    R.face(section, [P(x, z, h) for x, z in points], color)


def prism(section, x, z, r0, r1, h0, h1, color, n=6, turn=0.0, cap=True, glow=None):
    """角柱・角すい。glow を渡すと下から上へ color→glow の色になる。"""
    low = [P(x + r0 * cos(turn + tau * i / n), z + r0 * sin(turn + tau * i / n), h0) for i in range(n)]
    high = [P(x + r1 * cos(turn + tau * i / n), z + r1 * sin(turn + tau * i / n), h1) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        angle = turn + tau * (i + .5) / n
        k = .68 + .42 * max(0, sin(angle)) + .2 * max(0, -cos(angle))
        points = [low[i], high[i], high[j], low[j]] if r1 else [low[i], P(x, z, h1), low[j]]
        if glow:
            colors = [color, glow, glow, color] if r1 else [color, glow, color]
        else:
            colors = R.scale(color, k)
        R.face(section, points, colors)
    if cap and r1:
        R.face(section, high, R.scale(glow or color, 1.18))


def box(section, x, z, w, d, h0, h1, color, a=0.0, top=None):
    """底のない箱(三角形10個)。"""
    c = [rot(x, z, a, dx * w / 2, dz * d / 2) for dx, dz in ((-1, -1), (-1, 1), (1, 1), (1, -1))]
    R.face(section, [P(px, pz, h1) for px, pz in c], top or color)
    for i in range(4):
        (ax, az), (bx, bz) = c[i], c[(i + 1) % 4]
        k = .62 + .28 * (i == 1) + .12 * (i == 0)
        R.face(section, [P(ax, az, h1), P(ax, az, h0), P(bx, bz, h0), P(bx, bz, h1)], R.scale(color, k))


def dome(section, x, y, z, rx, ry, rz, top, low, sides=10, steps=4):
    """y は床からの高さ。下の色 low から上の色 top へ。"""
    def at(k, i):
        v = (pi / 2) * k / steps
        a = -tau * (i % sides) / sides
        return P(x + rx * cos(v) * cos(a), z + rz * cos(v) * sin(a), y + ry * sin(v))

    def color(k, i):
        shade = .9 + .18 * max(0, -cos(tau * i / sides))
        return R.scale(R.mix(low, top, (k / steps) ** .8), shade)

    for k in range(steps):
        for i in range(sides):
            ids = [(k, i), (k, i + 1), (k + 1, i + 1), (k + 1, i)]
            if k == steps - 1:
                ids = ids[:3]     # てっぺんは三角形
            R.face(section, [at(*v) for v in ids], [color(*v) for v in ids])


# ---------- 砂とレンガ ----------
def span(start, end, count):
    return [start + (end - start) * i / count for i in range(count)]


def sand(light, path=None):
    """風の模様がある砂。卓の近くは細かく、遠くは粗くする。light(x,z) は (R,G,B) の倍率。"""
    xs = span(-8.0, -6.5, 3) + span(-6.5, 6.5, 84) + span(6.5, 8.0, 3) + [8.0]
    zs = span(-6.5, -4.6, 5) + span(-4.6, 2.6, 56) + [2.6, 3.0]

    def corner(x, z):
        h = GROUND + .018 * sin(3.1 * x + 1.7 * sin(1.9 * z)) + .012 * sin(5 * z + x)
        shade = (.93 + .07 * sin(9 * z + 2.6 * sin(1.3 * x)) + .045 * sin(2.3 * x - 1.1 * z)
                 + RANDOM.uniform(-.006, .006))
        color = R.scale(SAND, shade)
        if path:
            color = path(x, z, color)
        return P(x, z, h), tone(color, light(x, z))

    corners = [[corner(x, z) for z in zs] for x in xs]
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            quad = (corners[i][j], corners[i][j + 1], corners[i + 1][j + 1], corners[i + 1][j])
            R.face("Floor", [point for point, _ in quad], [color for _, color in quad])


def contact(x, z, color):
    """卓の下の影を色に焼き込む。"""
    d = max(abs(x - .1) / 2.75, abs(z) / 1.15)
    return R.scale(color, .52 + .48 * R.smooth(.55, 1.15, d))


def brick(x, z, w, d, h1, light, a=0.0, h0=GROUND - .03, section="Stage"):
    color = R.scale(RANDOM.choice(BRICK), RANDOM.uniform(.93, 1.05))
    box(section, x, z, w, d, h0, h1, tone(color, light(x, z)), a, top=tone(contact(x, z, color), light(x, z)))


# ---------- 商店街の物 ----------
def awning(x, z, a, w, d, h, c1, c2, light, stripes=7):
    """縞の布の屋根。奥が高く、手前に垂れ飾りが付く。"""
    for i in range(stripes):
        u0, u1 = -w / 2 + w * i / stripes, -w / 2 + w * (i + 1) / stripes
        color = tone(c1 if i % 2 == 0 else c2, light(x, z))
        back0, back1 = rot(x, z, a, u0, -d / 2), rot(x, z, a, u1, -d / 2)
        front0, front1 = rot(x, z, a, u0, d / 2), rot(x, z, a, u1, d / 2)
        R.face("Stall", [P(*back0, h + .18), P(*front0, h), P(*front1, h), P(*back1, h + .18)], color)
        middle = rot(x, z, a, (u0 + u1) / 2, d / 2)
        R.face("Stall", [P(*front0, h), P(*middle, h - .11), P(*front1, h)], R.scale(color, .82))


def heap(x, z, r, h, y, color, n=8):
    prism("Goods", x, z, r, 0, y, y + h, color, n, cap=False)


def jar(x, z, s, color, light, y=GROUND):
    c = tone(color, light(x, z))
    for r0, r1, a, b in ((.07, .14, 0, .1), (.14, .11, .1, .22), (.11, .045, .22, .28), (.045, .065, .28, .33)):
        prism("Goods", x, z, r0 * s, r1 * s, y + a * s, y + b * s, c, 8, cap=False)
    mouth = [P(x + .055 * s * cos(tau * i / 8), z + .055 * s * sin(tau * i / 8), y + .325 * s) for i in range(8)]
    R.face("Goods", mouth, R.scale(c, .3))


def sack(x, z, spice, light):
    prism("Goods", x, z, .12, .14, GROUND, GROUND + .16, tone((150, 112, 72), light(x, z)), 8, cap=False)
    heap(x, z, .135, .12, GROUND + .16, tone(spice, light(x, z)))


def rug(x, z, a, w, d, c1, c2, c3, light, y=GROUND + .035):
    def quad(ww, dd, color, h):
        corners = ((-1, -1), (-1, 1), (1, 1), (1, -1))
        points = [P(*rot(x, z, a, dx * ww / 2, dz * dd / 2), h) for dx, dz in corners]
        R.face("Rug", points, tone(color, light(x, z)))

    quad(w, d, c1, y)
    quad(w * .84, d * .78, c2, y + .002)
    quad(w * .74, d * .66, c1, y + .004)
    for k in (-.24, 0, .24):
        s = .2 if k == 0 else .11
        diamond = ((k * w - s * w / 2, 0), (k * w, s * d * 1.4), (k * w + s * w / 2, 0), (k * w, -s * d * 1.4))
        R.face("Rug", [P(*rot(x, z, a, dx, dz), y + .006) for dx, dz in diamond], tone(c3, light(x, z)))
    for i in range(int(d / .07)):   # 両端の房
        v = -d / 2 + .035 + .07 * i
        for side in (-1, 1):
            tassel = ((side * w / 2, v), (side * (w / 2 + .09), v + .012), (side * w / 2, v + .025))
            R.face("Rug", [P(*rot(x, z, a, dx, dz), y) for dx, dz in tassel], tone(c3, light(x, z)))


def stall(x, z, a, c1, c2, light, kind="spice", w=1.15, d=.7, h=.72):
    wood = tone((112, 74, 44), light(x, z))
    for dx, dz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        top = h + (.18 if dz < 0 else 0)
        prism("Stall", *rot(x, z, a, dx * w * .47, dz * d * .45), .025, .025, GROUND, top, wood, 4, cap=False)
    box("Stall", *rot(x, z, a, 0, d * .22), w * .9, d * .5, GROUND, .13, wood, a)
    for i in range(5):
        gx, gz = rot(x, z, a, -w * .34 + w * .17 * i, d * .42)
        y = .13
        if kind == "spice":
            prism("Goods", gx, gz, .08, .095, y, y + .05, tone((170, 122, 76), light(x, z)), 8, cap=False)
            heap(gx, gz, .09, .11, y + .05, tone(SPICES[(i + int(x * 3)) % 6], light(x, z)))
        elif kind == "pot":
            color = ((186, 104, 62), (60, 122, 140), (206, 170, 110))[i % 3]
            jar(gx, gz, .5 + .12 * (i % 2), color, light, y)
        else:   # 巻いた布
            box("Goods", gx, gz, .14, .24, y, y + .09, tone(SPICES[(i * 5 + 1) % 6], light(x, z)), a)
    awning(x, z, a, w, d * 1.05, h, c1, c2, light)


def lantern(x, z, h, s=1.0, color=(255, 176, 60)):
    prism("Lamp", x, z, .03 * s, .065 * s, h, h + .07 * s, color, 6, cap=False, glow=(255, 226, 140))
    prism("Lamp", x, z, .065 * s, 0, h + .07 * s, h + .14 * s, (255, 226, 140), 6, glow=color)
    prism("Lamp", x, z, .02 * s, .02 * s, h - .02 * s, h, R.GOLD_DARK, 6)


def pool(x, z, r, h, color, base):
    """灯りに照らされた地面の色。中心が color、縁が base。"""
    for i in range(14):
        a, b = tau * i / 14, tau * (i + 1) / 14
        points = [P(x, z, h), P(x + r * cos(b), z + r * sin(b), h), P(x + r * cos(a), z + r * sin(a), h)]
        R.face("Lamp", points, [color, base, base])


def palm(x, z, h, light, lean=.15):
    trunk = tone((134, 94, 56), light(x, z))
    for i in range(6):
        t = i / 6
        prism("Tree", x + lean * t * t, z, .055 - .02 * t, .045 - .02 * t, GROUND + h * t,
              GROUND + h * (t + 1 / 6), R.scale(trunk, .9 + .2 * (i % 2)), 6, cap=False)
    tx, ty = x + lean, GROUND + h
    for k in range(8):
        a = tau * k / 8 + .3
        leaf = tone((74, 128, 60) if k % 2 else (96, 150, 66), light(x, z))
        mid = (tx + .25 * cos(a), z + .25 * sin(a), ty + .07)
        tip = (tx + .6 * cos(a), z + .6 * sin(a), ty - .16)
        nx, nz = -sin(a) * .09, cos(a) * .09
        left, right = (mid[0] + nx, mid[1] + nz, mid[2]), (mid[0] - nx, mid[1] - nz, mid[2])
        flat("Tree", [(tx, z, ty), left, right], leaf)
        flat("Tree", [right, left, tip], R.scale(leaf, .82))


def camel(x, z, a, light, cloth=(166, 50, 44), s=1.0):
    c = tone((178, 128, 74), light(x, z))

    def at(dx, dz):
        return rot(x, z, a, dx * s, dz * s)

    for dx in (-.2, .2):
        for dz in (-.08, .08):
            prism("Camel", *at(dx, dz), .025 * s, .04 * s, GROUND, GROUND + .38 * s, c, 5, cap=False)
    box("Camel", *at(0, 0), .56 * s, .24 * s, GROUND + .36 * s, GROUND + .58 * s, c, a)
    for dx in (-.14, .13):
        prism("Camel", *at(dx, 0), .13 * s, .03 * s, GROUND + .58 * s, GROUND + .74 * s, c, 6)
    box("Camel", *at(0, 0), .22 * s, .27 * s, GROUND + .44 * s, GROUND + .61 * s, tone(cloth, light(x, z)), a)
    # 首と頭。
    low = [(*at(dx, dz), GROUND + h * s) for dx, dz, h in ((.22, -.06, .44), (.3, -.05, .42), (.3, .05, .42), (.22, .06, .44))]
    high = [(*at(dx, dz), GROUND + h * s) for dx, dz, h in ((.44, -.045, .82), (.53, -.04, .78), (.53, .04, .78), (.44, .045, .82))]
    for i in range(4):
        j = (i + 1) % 4
        flat("Camel", [low[i], high[i], high[j], low[j]], R.scale(c, .75 + .1 * i))
    box("Camel", *at(.52, 0), .2 * s, .11 * s, GROUND + .73 * s, GROUND + .84 * s, c, a)


# ---------- 昼の市場通り ----------
def day():
    def light(x, z):
        return tuple(k * (1.03 - .12 * R.smooth(3.6, 6.2, abs(x))) for k in (1.04, 1.0, .94))

    sand(light)
    # レンガの土台: 互い違いに敷いた長方形
    bw, bd = .3, .15
    for row in range(-9, 10):
        z = row * bd
        for col in range(-11, 12):
            x = .1 + col * bw + (row % 2) * bw / 2
            if abs(x - .1) > 2.85 or abs(z) > 1.28:
                continue
            edge = abs(x - .1) > 2.6 or abs(z) > 1.12
            brick(x, z, bw - .014, bd - .012, .045 if edge else 0, light)
    red, teal, blue, yellow = (176, 52, 40), (30, 126, 128), (44, 74, 140), (212, 150, 44)
    for x, color, kind in ((-2.85, red, "spice"), (-1.45, teal, "pot"), (1.5, blue, "cloth"), (2.9, yellow, "spice")):
        stall(x, -2.15, 0, color, CREAM, light, kind)
    for x, z, a, color, kind in ((-3.75, -.75, pi * .42, yellow, "cloth"), (-3.75, .65, pi * .5, blue, "pot"),
                                 (3.85, -.75, -pi * .42, red, "pot"), (3.85, .65, -pi * .5, teal, "spice")):
        stall(x, z, a, color, CREAM, light, kind)
    rug(0, -1.88, 0, 1.25, .72, red, CREAM, (40, 60, 110), light)
    for i, (x, z) in enumerate(((-.72, -2.45), (-.48, -2.6), (.55, -2.5), (.78, -2.35), (-2.15, -1.7), (2.2, -1.72))):
        jar(x, z, .9 + .25 * (i % 3), (184, 100, 58) if i % 2 else (52, 112, 134), light)
    for i, (x, z) in enumerate(((3.2, -1.45), (3.48, -1.52), (3.34, -1.22), (-3.15, -1.5), (-3.42, -1.35),
                                (-3.1, 1.4), (3.2, 1.4))):
        sack(x, z, SPICES[i % 6], light)
    for x in (-3.4, -2.2, -.9, .9, 2.2, 3.4):        # 奥の日干しレンガの壁と家並み
        h = .34 + .16 * (int(x * 7) % 3)
        box("Wall", x, -3.35, 1.15, .6, GROUND, h, (196, 150, 100))
        for k in (-.3, .3):
            box("Wall", x + k, -3.04, .18, .02, GROUND, h * .6, (96, 62, 40))
        if abs(x) > 2:
            dome("Wall", x, h + .8, -3.4, .3, .3, .28, (70, 160, 160), (38, 110, 130))
    palm(-4.5, -2.1, 1.1, light)
    palm(4.55, -2.0, 1.2, light, -.15)
    palm(-4.25, 1.55, .8, light)


# ---------- 夕暮れの隊商宿 ----------
def dusk():
    def light(x, z):
        k = R.smooth(-5, 5, x)
        return (1.02 - .22 * k, .74 - .14 * k, .58 + .04 * k)

    def road(x, z, color):                          # ラクダが踏み固めた道
        d = abs(z - (1.75 + .15 * sin(x)))
        return R.mix(R.scale(color, .82), color, R.smooth(.15, .5, d))

    sand(light, path=road)

    # レンガの土台: 八角形を、輪の形に積む
    def octagon(inset):
        cx, w, d = .1, 3.05 - inset, 1.42 - inset
        c = min(.55, d * .45)
        return [(cx - w + c, -d), (cx + w - c, -d), (cx + w, -d + c), (cx + w, d - c),
                (cx + w - c, d), (cx - w + c, d), (cx - w, d - c), (cx - w, -d + c)]

    poly("Stage", octagon(.03), -.09, tone((126, 92, 62), light(0, 0)))
    poly("Stage", octagon(.14), -.012, tone((136, 100, 68), light(0, 0)))
    for ring in range(11):
        points = octagon(ring * .124)
        h = -.08 if ring == 0 else (.03 if ring == 2 else 0)
        for i in range(8):
            (ax, az), (bx, bz) = points[i], points[(i + 1) % 8]
            length = hypot(bx - ax, bz - az)
            n = max(1, round(length / .27))
            angle = atan2(bz - az, bx - ax)
            for j in range(n):
                t = (j + .5) / n
                x, z = ax + (bx - ax) * t, az + (bz - az) * t
                brick(x - sin(angle) * .062, z + cos(angle) * .062, length / n - .012, .122, h, light, angle)

    # 奥の門: レンガの柱とアーチ、青いタイルの帯
    def course(x, z, w, d, y, height):
        brick(x, z, w, d, y + height, light, 0, y, "Wall")

    for side in (-1, 1):
        for i in range(9):
            for j in (-.13, .13):
                course(.1 + side * .92 + j, -2.15, .245, .36, GROUND + i * .095, .086)
        for i in range(3):
            course(.1 + side * 1.47, -2.25, .52, .24, GROUND + i * .1, .09)
    for i in range(13):
        a0, a1 = pi * i / 13, pi * (i + 1) / 13
        for r0, r1, color, z in ((.48, .66, (214, 168, 110), -2.0),
                                 (.66, .76, (34, 118, 140) if i % 2 else (28, 82, 128), -1.98),
                                 (.76, .9, (190, 146, 96), -2.02)):
            q = [(.1 + r * cos(t), GROUND + .32 + r * sin(t) * .62) for r, t in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
            R.face("Wall", [P(x, z, y) for x, y in q], tone(color, light(q[0][0], z)))
    for i in range(8):
        tile = ((0, 0), (.08, -.05), (.16, 0), (.08, .05))
        R.face("Wall", [P(-.55 + .165 * i + dx, -1.955, GROUND + .875 + dy) for dx, dy in tile],
               tone((60, 170, 176), light(0, 0)))

    def arch(r, t):
        return (.1 + r * cos(t), GROUND + .32 + r * sin(t) * .62)

    inner = [arch(.5, pi * i / 13) for i in range(14)]
    R.face("Wall", [P(x, -2.12, y) for x, y in [(.58, GROUND)] + inner + [(-.38, GROUND)]], (62, 30, 28))
    for i in range(13):
        (ax, ay), (bx, by) = arch(.9, pi * i / 13), arch(.9, pi * (i + 1) / 13)
        flat("Wall", [(ax, -2.02, ay), (bx, -2.02, by), (bx, -2.3, by), (ax, -2.3, ay)],
             tone((226, 182, 122) if i % 2 else (204, 160, 106), light(0, -2)))
    for side in (-1, 1):
        x = .1 + side * .92
        lantern(x, -1.88, .42, 1.2)
        pool(x, -1.72, .34, GROUND + .045, (255, 170, 80), tone(SAND, light(x, -1.7)))

    red, cream, purple, ochre = (150, 40, 36), (230, 196, 140), (96, 44, 88), (186, 116, 36)
    stall(-2.25, -2.05, .12, red, cream, light, "cloth")
    stall(2.45, -2.05, -.12, purple, cream, light, "spice")
    stall(-3.9, -1.1, pi * .38, ochre, red, light, "pot")
    camel(-3.55, .15, .25, light, s=.85)
    camel(-3.6, 1.15, .1, light, (44, 88, 132), .8)
    camel(3.65, -.75, pi - .3, light, (120, 52, 96), .85)
    camel(3.7, .35, pi - .05, light, (180, 120, 40), .85)
    rug(3.75, 1.25, -.25, .95, .6, (130, 34, 34), (224, 188, 130), (36, 52, 96), light)
    for i, (x, z) in enumerate(((3.2, -1.5), (3.45, -1.38), (3.55, -1.65), (-3.1, -2.0), (-1.45, -2.5), (1.65, -2.55))):
        jar(x, z, 1.0 + .2 * (i % 3), (170, 88, 48), light)
    for i, (x, z) in enumerate(((-3.25, -.45), (-3.4, -.25), (3.2, .85), (3.4, .7))):
        box("Goods", x, z, .25, .22, GROUND, GROUND + .18 + .04 * (i % 2), tone((140, 96, 58), light(x, z)), .3 * i)
    palm(-4.6, -2.3, 1.2, light, .2)
    palm(-3.5, -2.6, .9, light, -.1)
    palm(4.5, -2.15, 1.15, light, -.2)


# ---------- 夜のランタン市 ----------
def night():
    lamps = [(-3.55, -1.55), (-2.3, -2.2), (-.8, -2.45), (1.0, -2.45), (2.5, -2.2), (3.7, -1.55),
             (-3.75, .85), (3.9, .85)]
    lit = lamps + [(0, .2), (-2.1, 1.0), (2.3, 1.0), (.1, 1.5)]

    def light(x, z):
        g = max(max(0, 1 - hypot(x - a, z - b) / 1.7) for a, b in lit)
        return tuple(n + (w - n) * g ** 1.3 for n, w in zip((.42, .48, .76), (1.18, .88, .58)))

    sand(light)
    # レンガの土台: 横長の楕円を、同心の輪で敷く
    rx0, rz0 = 2.95, 1.38

    def oval(inset, t):
        return (.1 + (rx0 - inset) * cos(t), (rz0 - inset) * sin(t))

    poly("Stage", [oval(.14, tau * i / 48) for i in range(48)], -.012, tone((138, 104, 72), light(0, 0)))
    for ring in range(11):
        inset = ring * .122 + .062
        rx, rz = rx0 - inset, rz0 - inset
        n = max(8, int(pi * (3 * (rx + rz) - hypot(rx, rz) * 2) / .27))
        for i in range(n):
            t = tau * (i + .5 * (ring % 2)) / n
            x, z = oval(inset, t)
            tx, tz = -rx * sin(t), rz * cos(t)
            brick(x, z, hypot(tx, tz) * tau / n - .012, .122, .04 if ring == 0 else 0, light, atan2(tz, tx))
    poly("Stage", [oval(1.2, tau * i / 16) for i in range(16)], -.003, tone((178, 134, 88), light(0, 0)))

    indigo, crimson, emerald, saffron = (60, 58, 150), (176, 44, 52), (28, 128, 100), (214, 140, 30)
    cream = (232, 206, 160)
    for x, z, a, color, kind in ((-2.95, -1.95, .35, crimson, "spice"), (-1.55, -2.5, .12, indigo, "cloth"),
                                 (1.75, -2.5, -.12, emerald, "pot"), (3.15, -1.95, -.35, saffron, "spice"),
                                 (-4.0, -.15, pi * .46, emerald, "pot"), (4.15, -.15, -pi * .46, indigo, "cloth")):
        stall(x, z, a, color, cream, light, kind)
        lx, lz = rot(x, z, a, 0, .45)
        lantern(lx, lz, .5, .9)
        pool(lx, lz, .5, GROUND + .05, tone(SAND, (1.15, .8, .45)), tone(SAND, light(lx, lz)))

    # 灯りの綱(奥を横切る)
    def string(a, b, h, sag, n):
        points = [(a[0] + (b[0] - a[0]) * i / n, h - sag * sin(pi * i / n), a[1] + (b[1] - a[1]) * i / n)
                  for i in range(n + 1)]
        ribbon("Lamp", [P(x, z, y) for x, y, z in points], .012, (70, 48, 40))
        for i, (x, y, z) in enumerate(points[1:-1]):
            lantern(x, z, y - .15, .7, ((255, 150, 40), (236, 66, 48), (60, 170, 150))[i % 3])

    for a, b in (((-4.3, -1.9), (-1.6, -2.1)), ((-1.6, -2.1), (1.8, -2.1)), ((1.8, -2.1), (4.5, -1.9))):
        string(a, b, 1.0, .22, 9)
        prism("Lamp", *a, .03, .025, GROUND, 1.02, (96, 66, 46), 6)
    prism("Lamp", 4.5, -1.9, .03, .025, GROUND, 1.02, (96, 66, 46), 6)
    rug(.1, -1.82, 0, 1.3, .6, crimson, cream, (36, 48, 110), light)
    for x, z in ((-3.75, .85), (3.9, .85), (-.95, -1.85), (1.15, -1.85)):
        prism("Lamp", x, z, .11, .07, GROUND, GROUND + .14, tone((150, 110, 74), light(x, z)), 8)
        lantern(x, z, GROUND + .15, 1.7)
    for x in (-3.6, -2.3, -.9, .95, 2.35, 3.65):     # 奥の家並みと丸屋根
        h = .22 + .14 * (int(x * 5) % 3)
        box("Wall", x, -3.5, 1.1, .55, GROUND, h, (82, 66, 92))
        for k in (-.28, 0, .28):
            window = ((-.06, h - .3), (.06, h - .3), (.06, h - .17), (0, h - .11), (-.06, h - .17))
            flat("Wall", [(x + k + dx, -3.2, y) for dx, y in window], (255, 180, 70))
        if int(x * 3) % 2:
            dome("Wall", x, h + .8, -3.55, .32, .36, .28, (76, 116, 176), (40, 56, 110))
    for i, (x, z) in enumerate(((-3.2, -1.1), (-3.38, -.95), (3.35, -1.05), (3.55, -.92), (-3.05, 1.35), (3.25, 1.35))):
        if i % 2:
            sack(x, z, SPICES[i], light)
        else:
            jar(x, z, 1.2, (150, 92, 70), light)
    palm(-4.7, -2.4, 1.15, light, .2)
    palm(4.85, -2.35, 1.1, light, -.2)


def ribbon(section, points, width, color):
    """折れ線にそった、水平に近い帯。"""
    for p, q in zip(points, points[1:]):
        dx, dz = q[0] - p[0], q[2] - p[2]
        length = hypot(dx, dz) or 1
        sx, sz = -dz / length * width / 2, dx / length * width / 2
        R.face(section, [(p[0] - sx, p[1], p[2] - sz), (p[0] + sx, p[1], p[2] + sz),
                         (q[0] + sx, q[1], q[2] + sz), (q[0] - sx, q[1], q[2] - sz)], color)


# ---------- 出力 ----------
def regroup():
    """描く回数を減らすため、床と土台以外の面を、置き場所ごとの3つの塊にまとめ直す。"""
    old = list(R.sections.items())
    R.sections.clear()
    for name, (verts, _, faces, colors) in old:
        k = 0
        for f in faces:
            points = [verts[i] for i in f]
            x = sum(p[0] for p in points) / len(points)
            part = name if name in ("Floor", "Stage") else "Left" if x < -1.4 else "Right" if x > 1.4 else "Center"
            R.face(part, points, colors[k:k + len(f)])
            k += len(f)


ROOMS = {"day": day, "dusk": dusk, "night": night}

if __name__ == "__main__":
    for name in sys.argv[1:] or ROOMS:
        RANDOM.seed(7)
        R.sections.clear()
        ROOMS[name]()
        regroup()
        R.OUT = OUT / f"{name}.glb"
        R.export()
