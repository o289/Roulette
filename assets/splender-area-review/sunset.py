"""案H: 夕暮れの隊商宿。八角形の段つき土台、奥に青タイルの門、ラクダの隊列。"""
from kit import *
from math import atan2
def light(x, z):
    k = R.smooth(-5, 5, x)
    return (1.02 - .22 * k, .74 - .14 * k, .58 + .04 * k)
def road(x, z, c):                          # ラクダが踏み固めた道
    d = abs(z - (1.75 + .15 * sin(x)))
    return R.mix(R.scale(c, .82), c, R.smooth(.15, .5, d))
sand(light, path=road)
# レンガの土台: 八角形を、輪の形に積む
def octagon(inset):
    hx, hz = .1, 0
    w, d = 3.05 - inset, 1.42 - inset
    c, k = min(.55, d * .45), 1
    return [(hx - w + c * k, -d), (hx + w - c * k, -d), (hx + w, -d + c * k), (hx + w, d - c * k),
            (hx + w - c * k, d), (hx - w + c * k, d), (hx - w, d - c * k), (hx - w, -d + c * k)]
poly("Stage", octagon(.03), -.09, tone((126, 92, 62), light(0, 0)))
poly("Stage", octagon(.14), -.012, tone((136, 100, 68), light(0, 0)))
for ring in range(11):
    pts = octagon(ring * .124); h = -.08 if ring == 0 else (.03 if ring == 2 else 0)
    for i in range(8):
        (ax, az), (bx, bz) = pts[i], pts[(i + 1) % 8]
        length = hypot(bx - ax, bz - az); n = max(1, round(length / .27))
        ang = atan2(bz - az, bx - ax)
        for j in range(n):
            t = (j + .5) / n
            x, z = ax + (bx - ax) * t, az + (bz - az) * t
            brick(x - sin(ang) * .062, z + cos(ang) * .062, length / n - .012, .122, h, light, ang)
# 奥の門: レンガの柱とアーチ、青いタイルの帯
def course(x, z, w, d, y, hh): brick(x, z, w, d, y + hh, light, 0, y, "Wall")
for side in (-1, 1):
    for i in range(9):
        y = GROUND + i * .095
        for j in (-.13, .13):
            course(.1 + side * .92 + j, -2.15, .245, .36, y, .086)
    for i in range(3):
        course(.1 + side * 1.45 + side * .02, -2.25, .52, .24, GROUND + i * .1, .09)
for i in range(13):
    a0, a1 = pi * i / 13, pi * (i + 1) / 13
    for r0, r1, c, z in ((.48, .66, (214, 168, 110), -2.0), (.66, .76, (34, 118, 140) if i % 2 else (28, 82, 128), -1.98), (.76, .9, (190, 146, 96), -2.02)):
        q = [(.1 + r * cos(t), -.0 + GROUND + .32 + r * sin(t) * .62) for r, t in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
        R.face("Wall", [P(x, z, y) for x, y in q], tone(c, light(x := q[0][0], z)))
for i in range(8):
    R.face("Wall", [P(-.55 + .165 * i + dx, -1.955, GROUND + .875 + dy) for dx, dy in ((0, 0), (.08, -.05), (.16, 0), (.08, .05))], tone((60, 170, 176), light(0, 0)))
def arch(r, t): return (.1 + r * cos(t), GROUND + .32 + r * sin(t) * .62)
inner = [arch(.5, pi * i / 13) for i in range(14)]
R.face("Wall", [P(x, -2.12, y) for x, y in [(.58, GROUND)] + inner + [(-.38, GROUND)]], (62, 30, 28))
for i in range(13):
    (ax, ay), (bx, by) = arch(.9, pi * i / 13), arch(.9, pi * (i + 1) / 13)
    flat("Wall", [(ax, -2.02, ay), (bx, -2.02, by), (bx, -2.3, by), (ax, -2.3, ay)], tone((226, 182, 122) if i % 2 else (204, 160, 106), light(0, -2)))
for side in (-1, 1):
    x = .1 + side * .92
    lantern(x, -1.88, .42, 1.2); pool(x, -1.72, .34, GROUND + .045, (255, 170, 80), tone(SAND, light(x, -1.7)))
RED, CREAM, PURPLE, OCHRE = (150, 40, 36), (230, 196, 140), (96, 44, 88), (186, 116, 36)
stall(-2.25, -2.05, .12, RED, CREAM, light, "cloth"); stall(2.45, -2.05, -.12, PURPLE, CREAM, light, "spice")
stall(-3.9, -1.1, pi * .38, OCHRE, RED, light, "pot")
camel(-3.55, .15, .25, light, s=.85); camel(-3.6, 1.15, .1, light, (44, 88, 132), .8)
camel(3.65, -.75, pi - .3, light, (120, 52, 96), .85); camel(3.7, .35, pi - .05, light, (180, 120, 40), .85)
rug(3.75, 1.25, -.25, .95, .6, (130, 34, 34), (224, 188, 130), (36, 52, 96), light)
for i, (x, z) in enumerate(((3.2, -1.5), (3.45, -1.38), (3.55, -1.65), (-3.1, -2.0), (-1.45, -2.5), (1.65, -2.55))):
    jar(x, z, 1.0 + .2 * (i % 3), (170, 88, 48), light)
for i, (x, z) in enumerate(((-3.25, -.45), (-3.4, -.25), (3.2, .85), (3.4, .7))):
    box("Goods", x, z, .25, .22, GROUND, GROUND + .18 + .04 * (i % 2), tone((140, 96, 58), light(x, z)), .3 * i)
palm(-4.6, -2.3, 1.2, light, .2); palm(-3.5, -2.6, .9, light, -.1); palm(4.5, -2.15, 1.15, light, -.2)
render("H_sunset", (1, .66, .42), (.5, .42, .75), (.3, .2, .2), 3.0)
