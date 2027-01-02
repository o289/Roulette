"""案I: 夜のランタン市。円弧の土台、灯りの綱、露店が扇形に囲む。"""
from kit import *
from math import atan2
LAMPS = [(-3.55, -1.55), (-2.3, -2.2), (-.8, -2.45), (1.0, -2.45), (2.5, -2.2), (3.7, -1.55), (-3.75, .85), (3.9, .85)]
NIGHT, WARM = (.42, .48, .76), (1.18, .88, .58)
def light(x, z):
    g = max(max(0, 1 - hypot(x - a, z - b) / 1.7) for a, b in LAMPS + [(0, .2), (-2.1, 1.0), (2.3, 1.0), (.1, 1.5)])
    return tuple(n + (w - n) * g ** 1.3 for n, w in zip(NIGHT, WARM))
sand(light)
# レンガの土台: 横長の楕円を、同心の輪で敷く
RX, RZ = 2.95, 1.38
def oval(inset, t): return (.1 + (RX - inset) * cos(t), (RZ - inset) * sin(t))
poly("Stage", [oval(.14, tau * i / 48) for i in range(48)], -.012, tone((138, 104, 72), light(0, 0)))
for ring in range(11):
    ins = ring * .122 + .062
    rx, rz = RX - ins, RZ - ins
    n = max(8, int(pi * (3 * (rx + rz) - hypot(rx, rz) * 2) / .27))
    for i in range(n):
        t = tau * (i + .5 * (ring % 2)) / n
        x, z = oval(ins, t)
        tx, tz = -rx * sin(t), rz * cos(t)
        brick(x, z, hypot(tx, tz) * tau / n - .012, .122, .04 if ring == 0 else 0, light, atan2(tz, tx))
poly("Stage", [oval(1.2, tau * i / 16) for i in range(16)], -.003, tone((178, 134, 88), light(0, 0)))
INDIGO, CRIMSON, EMERALD, SAFFRON, CREAM = (60, 58, 150), (176, 44, 52), (28, 128, 100), (214, 140, 30), (232, 206, 160)
for x, z, a, c, kind in ((-2.95, -1.95, .35, CRIMSON, "spice"), (-1.55, -2.5, .12, INDIGO, "cloth"), (1.75, -2.5, -.12, EMERALD, "pot"),
                         (3.15, -1.95, -.35, SAFFRON, "spice"), (-4.0, -.15, pi * .46, EMERALD, "pot"), (4.15, -.15, -pi * .46, INDIGO, "cloth")):
    stall(x, z, a, c, CREAM, light, kind)
    lx, lz = rot(x, z, a, 0, .45)
    lantern(lx, lz, .5, .9); pool(lx, lz, .5, GROUND + .05, tone(SAND, (1.15, .8, .45)), tone(SAND, light(lx, lz)))
# 灯りの綱(奥を横切る)
def string(a, b, h, sag, n):
    pts = [(a[0] + (b[0] - a[0]) * i / n, h - sag * sin(pi * i / n), a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
    ribbon("Lamp", [P(x, z, y) for x, y, z in pts], .012, (70, 48, 40))
    for i, (x, y, z) in enumerate(pts[1:-1]):
        lantern(x, z, y - .15, .7, ((255, 150, 40), (236, 66, 48), (60, 170, 150))[i % 3])
for a, b in (((-4.3, -1.9), (-1.6, -2.1)), ((-1.6, -2.1), (1.8, -2.1)), ((1.8, -2.1), (4.5, -1.9))):
    string(a, b, 1.0, .22, 9)
    prism("Lamp", *a, .03, .025, GROUND, 1.02, (96, 66, 46), 6)
prism("Lamp", 4.5, -1.9, .03, .025, GROUND, 1.02, (96, 66, 46), 6)
rug(.1, -1.82, 0, 1.3, .6, CRIMSON, CREAM, (36, 48, 110), light)
for x, z in ((-3.75, .85), (3.9, .85), (-.95, -1.85), (1.15, -1.85)):
    prism("Lamp", x, z, .11, .07, GROUND, GROUND + .14, tone((150, 110, 74), light(x, z)), 8)
    lantern(x, z, GROUND + .15, 1.7)
for x in (-3.6, -2.3, -.9, .95, 2.35, 3.65):     # 奥の家並みと丸屋根
    h = .22 + .14 * (int(x * 5) % 3)
    box("Wall", x, -3.5, 1.1, .55, GROUND, h, (82, 66, 92))
    for k in (-.28, 0, .28):
        flat("Wall", [(x + k - .06, -3.2, h - .3), (x + k + .06, -3.2, h - .3), (x + k + .06, -3.2, h - .17), (x + k, -3.2, h - .11), (x + k - .06, -3.2, h - .17)], (255, 180, 70))
    if int(x * 3) % 2: dome("Wall", x, h + .8, -3.55, .32, .36, .28, (76, 116, 176), (40, 56, 110), 10, 4)
for i, (x, z) in enumerate(((-3.2, -1.1), (-3.38, -.95), (3.35, -1.05), (3.55, -.92), (-3.05, 1.35), (3.25, 1.35))):
    if i % 2: sack(x, z, SPICES[i], light)
    else: jar(x, z, 1.2, (150, 92, 70), light)
palm(-4.7, -2.4, 1.15, light, .2); palm(4.85, -2.35, 1.1, light, -.2)
render("I_night", (1, .78, .5), (.35, .45, .9), (.1, .11, .2), 2.6)
