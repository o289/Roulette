"""Room around the ROULETTE table ("火山の黒曜石の舞台"). bpy 5.3.0.

座標は画面(three.js)の値で書く。x は右、y は高さ、z は手前(プレイヤー側)。原点は卓の布の中央。
形の部品と出力は GRAND SEVEN の部屋(`scripts/grand-seven-model/room.py`)を使う。
明かりと影は頂点の色に焼き込み、照明を使わない材質1つで出力する。

作り直し(リポジトリの一番上で): python scripts/roulette-room-model/build.py  # public/roulette/room.glb
"""
import importlib.util
import sys
from math import cos, hypot, pi, sin, tau
from pathlib import Path
from random import Random

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("room", REPO / "scripts/grand-seven-model/room.py")
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)

R.OUT = REPO / "public/roulette/room.glb"
FLOOR = R.FLOOR = -.8                                   # ルーレット卓の脚の下端
R.front = lambda z: 1 - .35 * R.smooth(.9, 2.3, z)      # 手前は、下の操作のボタンの後ろになるので暗くする
GOLD, GOLD_DARK = R.GOLD, R.GOLD_DARK

# 床の範囲。卓全体と結果の視点(4:3〜21:9)の画面の四隅が収まる。
LEFT, RIGHT, FAR, NEAR = -9.8, 4.8, -9.2, 1.9
NEAR_LEFT, NEAR_RIGHT, NEAR_FAR, NEAR_NEAR = -4.2, 4.2, -2.9, 1.7   # 卓全体の視点でよく見える所(細かく描く)
LAVA_HEIGHT = -.22                                      # 溶岩の面(床からの高さ)
RX, RZ = 2.3, 1.42                                      # 黒曜石の舞台(16角形)の半径
FIRES = ((-2.18, -.55), (2.18, -.55), (-1.95, .78), (1.95, .78))
RANDOM = Random(44)


def point(x, z, h=0.0):
    return (x, FLOOR + h, z)


# ---------- 溶岩の床 ----------
def river(x, z):
    """いちばん近い溶岩の川までの距離。遠くの川は、粗い格子でも見えるように太くする。"""
    near = min(abs(z - (-1.88 + .2 * sin(2.1 * x))),
               abs(x - (-2.85 + .22 * sin(2.6 * z))),
               abs(x - (2.85 + .22 * sin(2.3 * z + 2))))
    far = min(abs(z - (-4.7 + .5 * sin(.9 * x))),
              abs(z - (-7.2 + .45 * sin(1.2 * x + 2))),
              abs(x - (-5.9 + .5 * sin(1.1 * z))))
    return min(near, .55 * far)


def lava(x, z):
    d = river(x, z)
    color = R.mix((255, 196, 74), (214, 62, 18), R.smooth(0, .17, d))
    color = R.mix(color, (52, 14, 10), R.smooth(.16, .5, d))
    color = R.scale(color, .8)
    swirl = max(0, sin(9 * x + 4 * sin(5 * z))) ** 4 * (1 - R.smooth(0, .2, d))
    return R.mix(color, (255, 226, 130), .45 * swirl)


def lines(start, end, step):
    count = max(1, round((end - start) / step))
    return [start + (end - start) * i / count for i in range(count)]


def floor():
    xs = lines(LEFT, NEAR_LEFT, .34) + lines(NEAR_LEFT, NEAR_RIGHT, .12) + lines(NEAR_RIGHT, RIGHT, .34) + [RIGHT]
    zs = lines(FAR, NEAR_FAR, .34) + lines(NEAR_FAR, NEAR_NEAR, .115) + lines(NEAR_NEAR, NEAR, .2) + [NEAR]
    for x0, x1 in zip(xs, xs[1:]):
        for z0, z1 in zip(zs, zs[1:]):
            corners = ((x0, z0), (x0, z1), (x1, z1), (x1, z0))
            R.face("Floor", [point(x, z, LAVA_HEIGHT) for x, z in corners], [lava(x, z) for x, z in corners])


# ---------- 角柱と舞台 ----------
def prism(section, x, z, r0, r1, h0, h1, color, n=6, turn=0.0, cap=True, glow=None):
    """角柱・角すい。glow を渡すと下から上へ color→glow の色になる。"""
    low = [point(x + r0 * cos(turn + tau * i / n), z + r0 * sin(turn + tau * i / n), h0) for i in range(n)]
    high = [point(x + r1 * cos(turn + tau * i / n), z + r1 * sin(turn + tau * i / n), h1) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        angle = turn + tau * (i + .5) / n
        k = .68 + .42 * max(0, sin(angle)) + .2 * max(0, -cos(angle))
        points = [low[i], high[i], high[j], low[j]] if r1 else [low[i], point(x, z, h1), low[j]]
        if glow:
            colors = [color, glow, glow, color] if r1 else [color, glow, color]
        else:
            colors = R.scale(color, k)
        R.face(section, points, colors)
    if cap and r1:
        R.face(section, high, R.scale(glow or color, 1.18))


def rock_color(x, z):
    color = R.mix((44, 38, 44), (64, 52, 54), RANDOM.random())
    return R.mix(color, (150, 58, 30), .7 * (1 - R.smooth(.2, .5, river(x, z))))


def columns(size, rows, cols, inside, top):
    """玄武岩の六角柱を、蜂の巣の形に並べる。溶岩の川の所は置かない。top は柱の高さを返す。"""
    for row in rows:
        for col in cols:
            x = col * size * 1.732 + (row % 2) * size * .866
            z = row * size * 1.5
            if not inside(x, z) or river(x, z) < .2:
                continue
            h = top(x, z)
            prism("Rock", x, z, size * .95, size * .95, -.24, h, rock_color(x, z), turn=pi / 6)


def rocks():
    near_size, far_size = .17, .34

    def near(x, z):
        return abs(x) <= 3.9 and -2.75 < z < 1.6 and hypot(x / RX, z / RZ) >= 1.0

    def far(x, z):
        covered = abs(x) < 3.9 + far_size * .8 and z > -2.75 - far_size * .8
        return not covered and LEFT < x < RIGHT and FAR < z < NEAR

    columns(near_size, range(-11, 8), range(-14, 15), near, lambda x, z: RANDOM.uniform(-.13, -.01))
    # 遠くは大きい柱で粗く作る。卓全体の視点に入らない奥は、高さをばらつかせて、平らに見えないようにする。
    columns(far_size, range(-19, 5), range(-18, 10), far,
            lambda x, z: RANDOM.uniform(-.13, .28 if z < -4.2 or x < -5 else -.01))


def band(r0, r1, h, color, sides=16, turn=pi / 16):
    """舞台の楕円の帯。r0=0 なら円盤(扇形)。color は色か、(番号, x, z) の関数。"""
    def at(r, i):
        a = turn + tau * i / sides
        return point(RX * r * cos(a), RZ * r * sin(a), h)

    for i in range(sides):
        points = [at(r0, i), at(r0, i + 1), at(r1, i + 1), at(r1, i)] if r0 else [
            point(0, 0, h), at(r1, i + 1), at(r1, i)]
        colors = [color(i, p[0], p[2]) for p in points] if callable(color) else color
        R.face("Stage", points, colors)


def side(h0, h1, s0, s1, color, sides=16, turn=pi / 16):
    for i in range(sides):
        a, b = turn + tau * i / sides, turn + tau * (i + 1) / sides
        points = [point(RX * s * cos(t), RZ * s * sin(t), h)
                  for t, h, s in ((a, h0, s0), (b, h0, s0), (b, h1, s1), (a, h1, s1))]
        R.face("Stage", points, R.scale(color, .7 + .5 * max(0, sin((a + b) / 2))))


def shadow(x, z, color):
    """卓の下の影と、手前の暗さ。"""
    k = .8 * max(0, 1 - hypot(x / 2.0, z / 1.25))
    return R.scale(color, (1 - k) * R.front(z))


def stage():
    band(0, .955, .0, lambda i, x, z: shadow(x, z, (30, 24, 34) if i % 2 else (36, 29, 40)))
    band(.955, 1.0, .01, lambda i, x, z: R.scale(GOLD, .8 + .35 * (i % 2)))
    band(.865, .88, .01, GOLD_DARK)
    for i in range(16):
        a = tau * i / 16 + pi / 16

        def at(r, turn):
            return (RX * r * cos(a + turn), RZ * r * sin(a + turn))

        long = .84 if i % 2 else .7
        color = (196, 84, 34) if i % 2 else GOLD
        corners = [at(.45, 0), at(.56, .07), at(long, 0), at(.56, -.07)]
        R.face("Stage", [point(x, z, .012) for x, z in corners], [shadow(x, z, color) for x, z in corners])
    side(-.22, 0, .97, 1.0, (34, 26, 32))
    side(-.2, -.17, .99, .995, (255, 112, 36))


# ---------- かがり火、結晶、火の粉 ----------
def brazier(x, z):
    prism("Fire", x, z, .14, .07, 0, .1, (46, 38, 42))
    prism("Fire", x, z, .045, .04, .1, .27, GOLD_DARK)
    prism("Fire", x, z, .05, .15, .27, .37, GOLD, 8)
    for dx, dz, h, r in ((0, 0, .27, .085), (.06, .02, .16, .05), (-.055, -.02, .18, .05), (0, .06, .13, .045)):
        prism("Fire", x + dx, z + dz, r, 0, .37, .37 + h, (255, 96, 24), 5, glow=(255, 236, 150))


def shard(x, z, h, r):
    """紫の結晶の群れ。"""
    for k in range(5):
        a = tau * k / 5 + RANDOM.random()
        d = 0 if k == 0 else r * 1.3
        height = h if k == 0 else h * RANDOM.uniform(.3, .65)
        radius = r if k == 0 else r * .6
        cx, cz = x + d * cos(a), z + d * sin(a)
        prism("Shard", cx, cz, radius, radius * .7, -.2, height * .72, (44, 30, 60), 5, a, False)
        prism("Shard", cx, cz, radius * .7, 0, height * .72, height, (96, 66, 132), 5, a)


def embers():
    for _ in range(260):
        x, z, h = RANDOM.uniform(-3.6, 3.6), RANDOM.uniform(-2.5, 1.4), RANDOM.uniform(.02, .55)
        if river(x, z) > .35 or hypot(x / RX, z / RZ) < 1.06:
            continue
        s = RANDOM.uniform(.006, .014)
        R.face("Ember", [point(x - s, z, h), point(x, z - s, h), point(x + s, z, h), point(x, z + s, h)],
               (255, RANDOM.randint(150, 220), 80))


def regroup():
    """描く回数を減らすため、床と舞台以外の面を、置き場所ごとの3つの塊にまとめ直す。"""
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


if __name__ == "__main__":
    floor()
    rocks()
    stage()
    for x, z in FIRES:
        brazier(x, z)
    for x, z, h, r in ((-2.35, -1.38, .7, .14), (2.4, -1.36, .66, .14), (-1.2, -2.3, .55, .11),
                       (1.25, -2.32, .6, .11), (-3.35, .2, .5, .11), (3.35, -.1, .55, .11),
                       # 結果の視点で遠くに見える結晶
                       (-4.6, -3.4, .9, .19), (-2.2, -4.0, .8, .17), (.4, -3.9, .7, .15),
                       (-6.9, -4.3, 1.0, .22), (-4.1, -6.0, 1.1, .24), (-1.0, -6.4, .9, .2),
                       (-7.6, -6.6, 1.2, .26), (-5.0, -1.6, .8, .17)):
        shard(x, z, h, r)
    embers()
    regroup()
    R.export()
