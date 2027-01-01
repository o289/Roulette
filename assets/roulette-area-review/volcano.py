"""案D: 火山の黒曜石の舞台"""
from light import *
rng = R.Random(44)
RX, RZ = 2.3, 1.42
FIRES = ((-2.18, -.55), (2.18, -.55), (-1.95, .78), (1.95, .78))
def river(x, z):
    a = abs(z - (-1.88 + .2 * sin(2.1 * x)))
    b = abs(x - (-2.85 + .22 * sin(2.6 * z)))
    c = abs(x - (2.85 + .22 * sin(2.3 * z + 2)))
    return min(a, b, c)
def lava(x, z):
    d = river(x, z)
    c = R.mix((255, 196, 74), (214, 62, 18), R.smooth(0, .17, d))
    c = R.mix(c, (52, 14, 10), R.smooth(.16, .5, d))
    c = R.scale(c, .8)
    return R.mix(c, (255, 226, 130), .45 * max(0, sin(9 * x + 4 * sin(5 * z))) ** 4 * (1 - R.smooth(0, .2, d)))
grid(-4.2, 4.2, -2.9, 1.7, 70, 40, lava, -.22)
# 玄武岩の六角柱。溶岩の川の所は置かない。
S = .17
for row in range(-11, 8):
    for col in range(-14, 15):
        x = col * S * 1.732 + (row % 2) * S * .866; z = row * S * 1.5
        if abs(x) > 3.9 or not -2.75 < z < 1.6 or hypot(x / RX, z / RZ) < 1.0 or river(x, z) < .2: continue
        h = rng.uniform(-.13, -.01)
        d = river(x, z)
        rock = R.mix((44, 38, 44), (64, 52, 54), rng.random())
        rock = R.mix(rock, (150, 58, 30), .7 * (1 - R.smooth(.2, .5, d)))
        prism("Rock", x, z, S * .95, S * .95, -.24, h, rock, turn=pi / 6)
# 舞台
band("Stage", RX, RZ, 0, .955, .0, lambda i, r, x, z: table_shadow(x, z, (30, 24, 34) if i % 2 else (36, 29, 40)), 16, pi / 16)
band("Stage", RX, RZ, .955, 1.0, .01, lambda i, r, x, z: R.scale(GOLD, .8 + .35 * (i % 2)), 16, pi / 16)
band("Stage", RX, RZ, .865, .88, .01, GOLD_DARK, 16, pi / 16)
for i in range(16):
    a = tau * i / 16 + pi / 16
    at = lambda r, da: (RX * r * cos(a + da), RZ * r * sin(a + da))
    long = .84 if i % 2 else .7
    poly("Stage", [at(.45, 0), at(.56, .07), at(long, 0), at(.56, -.07)], .012, (196, 84, 34) if i % 2 else GOLD)
side("Stage", RX, RZ, -.22, 0, .97, 1.0, (34, 26, 32), 16, pi / 16)
side("Stage", RX, RZ, -.2, -.17, .99, .995, (255, 112, 36), 16, pi / 16)
def brazier(x, z):
    prism("Fire", x, z, .14, .07, 0, .1, (46, 38, 42))
    prism("Fire", x, z, .045, .04, .1, .27, GOLD_DARK)
    prism("Fire", x, z, .05, .15, .27, .37, GOLD, 8)
    for dx, dz, h, r in ((0, 0, .27, .085), (.06, .02, .16, .05), (-.055, -.02, .18, .05), (0, .06, .13, .045)):
        prism("Fire", x + dx, z + dz, r, 0, .37, .37 + h, (255, 96, 24), 5, glow=(255, 236, 150))
for x, z in FIRES: brazier(x, z)
def shard(x, z, h, r):
    for k in range(5):
        a = tau * k / 5 + rng.random()
        d = 0 if k == 0 else r * 1.3
        hh = h if k == 0 else h * rng.uniform(.3, .65); rr = r if k == 0 else r * .6
        cx, cz = x + d * cos(a), z + d * sin(a)
        prism("Shard", cx, cz, rr, rr * .7, -.2, hh * .72, (44, 30, 60), 5, a, False)
        prism("Shard", cx, cz, rr * .7, 0, hh * .72, hh, (96, 66, 132), 5, a)
shard(-2.35, -1.38, .7, .14); shard(2.4, -1.36, .66, .14); shard(-1.2, -2.3, .55, .11); shard(1.25, -2.32, .6, .11)
shard(-3.35, .2, .5, .11); shard(3.35, -.1, .55, .11)
for _ in range(260):   # 火の粉
    x, z, h = rng.uniform(-3.6, 3.6), rng.uniform(-2.5, 1.4), rng.uniform(.02, .55)
    if river(x, z) > .35 or hypot(x / RX, z / RZ) < 1.06: continue
    s = rng.uniform(.006, .014)
    R.face("Ember", [P(x - s, z, h), P(x, z - s, h), P(x + s, z, h), P(x, z + s, h)], (255, rng.randint(150, 220), 80))
render("D_volcano", (26, 10, 12))
