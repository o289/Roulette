"""案G: 昼の市場通り。長方形の土台(平敷き)、左右と奥に露店が並ぶ。"""
from kit import *
def light(x, z): return tuple(k * (1.03 - .12 * R.smooth(3.6, 6.2, abs(x))) for k in (1.04, 1.0, .94))
sand(light)
# レンガの土台: 互い違いに敷いた長方形
bw, bd = .3, .15
for row in range(-9, 10):
    z = row * bd
    for col in range(-11, 12):
        x = .1 + col * bw + (row % 2) * bw / 2
        if abs(x - .1) > 2.85 or abs(z) > 1.28: continue
        edge = abs(x - .1) > 2.6 or abs(z) > 1.12
        brick(x, z, bw - .014, bd - .012, .045 if edge else 0, light)
RED, CREAM, TEAL, BLUE, YEL = (176, 52, 40), (238, 220, 180), (30, 126, 128), (44, 74, 140), (212, 150, 44)
for i, (x, c1, kind) in enumerate(((-2.85, RED, "spice"), (-1.45, TEAL, "pot"), (1.5, BLUE, "cloth"), (2.9, YEL, "spice"))):
    stall(x, -2.15, 0, c1, CREAM, light, kind)
for x, z, a, c1, kind in ((-3.75, -.75, pi * .42, YEL, "cloth"), (-3.75, .65, pi * .5, BLUE, "pot"), (3.85, -.75, -pi * .42, RED, "pot"), (3.85, .65, -pi * .5, TEAL, "spice")):
    stall(x, z, a, c1, CREAM, light, kind)
rug(0, -1.88, 0, 1.25, .72, RED, CREAM, (40, 60, 110), light)
for i, (x, z) in enumerate(((-.72, -2.45), (-.48, -2.6), (.55, -2.5), (.78, -2.35), (-2.15, -1.7), (2.2, -1.72))):
    jar(x, z, .9 + .25 * (i % 3), (184, 100, 58) if i % 2 else (52, 112, 134), light)
for i, (x, z) in enumerate(((3.2, -1.45), (3.48, -1.52), (3.34, -1.22), (-3.15, -1.5), (-3.42, -1.35), (-3.1, 1.4), (3.2, 1.4))):
    sack(x, z, SPICES[i % 6], light)
for x in (-3.4, -2.2, -.9, .9, 2.2, 3.4):        # 奥の日干しレンガの壁と家並み
    h = .34 + .16 * (int(x * 7) % 3)
    box("Wall", x, -3.35, 1.15, .6, GROUND, h, (196, 150, 100))
    for k in (-.3, .3): box("Wall", x + k, -3.04, .18, .02, GROUND, h * .6, (96, 62, 40))
    if abs(x) > 2: dome("Wall", x, h + .8, -3.4, .3, .3, .28, (70, 160, 160), (38, 110, 130), 10, 4)
palm(-4.5, -2.1, 1.1, light); palm(4.55, -2.0, 1.2, light, -.15); palm(-4.25, 1.55, .8, light)
render("G_day", (1, .93, .8), (.65, .76, .95), (.42, .38, .32), 3.2)
