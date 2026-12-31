"""Card faces for GRAND SEVEN (issue #203). bpy 5.3.0, requirements.txt.

Run from the repository root:
  python scripts/grand-seven-model/cards.py            # public/grand-seven/faces/*.webp
  python scripts/grand-seven-model/table.py            # public/grand-seven/{table,card}.glb
  python scripts/grand-seven-model/table.py --render   # also preview renders (a few minutes)
  python scripts/grand-seven-model/room.py             # public/grand-seven/room.glb
Run cards.py first: table.py reads the faces.
"""
from math import cos, pi, sin
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
from draw import *

OUT = Path(__file__).resolve().parents[2] / "public/grand-seven/faces"
GAME_NAME = "GRAND SEVEN"          # ゲームの正式名称。ここを変えて作り直せる
W, H = 630, 880
IVORY, PAPER, GOLD, GOLD_HI, DARK = "#F4EEDF", "#EAE1CA", "#A9812F", "#E3C578", "#1B1712"
SERIF = "CormorantSC-Bold.ttf"
NUMBERS = [  # 数字, 英語名, 宝石の色, 薄い色
    ("ZERO", "#4B4A52", "#D9D7DA"), ("ONE", "#7A5A3A", "#E5D9C8"), ("TWO", "#4F7A2F", "#DCE5C6"),
    ("THREE", "#A2214B", "#EFD2D8"), ("FOUR", "#0F6E86", "#CCE1E3"), ("FIVE", "#17734A", "#CDE4D4"),
    ("SIX", "#6B2C86", "#E0D2E6"), ("SEVEN", "#B0701A", "#F1E0BC"), ("EIGHT", "#1F5F5B", "#CFE0DC"),
    ("NINE", "#B4511F", "#F0D8C6"), ("TEN", "#9C1C22", "#EFCFCB"), ("ELEVEN", "#1D4D9B", "#CFDAEC"),
    ("TWELVE", "#3A2E63", "#D8D3E4"), ("THIRTEEN", "#151515", "#D6D2C8"),
]


def frame(ground, rule, fill=None):
    poly([(-W / 2, -H / 2), (W / 2, -H / 2), (W / 2, H / 2), (-W / 2, H / 2)], ground)
    line(chamfer(W - 44, H - 44, 56), 9, rule)
    line(chamfer(W - 72, H - 72, 50), 2.5, rule)
    if fill:
        poly(chamfer(W - 96, H - 96, 42), fill)


def corners(label, color, size=60):
    for sign in (1, -1):
        text(label, size, color, -sign * 206, sign * 334, max_width=92, angle=0 if sign > 0 else pi, bold=.2)


def rays(cx, cy, r0, r1, count, width, color):
    for i in range(count):
        a = pi / 2 + i * 2 * pi / count
        line([(cx + r0 * cos(a), cy + r0 * sin(a)), (cx + r1 * cos(a), cy + r1 * sin(a))], width, color, False)


def nameplate(label, y, fg, bg, rule, h=74, size=34, width=318):
    poly(chamfer(width, h, 22, 0, y), bg)
    line(chamfer(width, h, 22, 0, y), 4, rule)
    text(label, size, fg, 0, y, max_width=width - 46, font=SERIF, bold=.4)


def number_card(n):
    name, jewel, tint = NUMBERS[n]
    frame(IVORY, GOLD)
    poly(star(236, 152, cy=28), tint)
    line(star(236, 152, cy=28), 3, GOLD)
    poly(circle(172, cy=28), IVORY)
    line(circle(172, cy=28), 5, GOLD)
    line(circle(160, cy=28), 2, jewel)
    for dx, dy, c in ((7, -7, GOLD_HI), (0, 0, jewel)):
        text(str(n), 214, c, dx, 28 + dy, max_width=250, bold=.3)
    corners(str(n), jewel)
    nameplate(name, -292, jewel, PAPER, GOLD)
    for i in range(7):                       # 7枚そろえる目印
        poly(star(9, 4, cx=-96 + i * 32, cy=306), jewel if i == 3 else GOLD)


def plus_card(label, caption, ground, deep):
    frame(ground, GOLD_HI, deep)
    rays(0, 40, 190, 262, 28, 4, GOLD)
    poly(circle(178, cy=40), ground)
    line(circle(178, cy=40), 7, GOLD_HI)
    line(circle(160, cy=40), 2, GOLD_HI)
    text(label, 156, IVORY, 0, 40, max_width=270, bold=.3)
    corners(label, GOLD_HI, 50)
    nameplate(caption, -292, DARK, GOLD_HI, IVORY)
    text("SCORE BONUS", 26, GOLD_HI, 0, 322, font=SERIF, bold=.2)


def action_card(title, ground, deep, icon):
    frame(ground, GOLD_HI, deep)
    poly(circle(196, cy=80), ground)
    line(circle(196, cy=80), 7, GOLD_HI)
    rays(0, 80, 206, 232, 56, 3, GOLD)
    icon(0, 80)
    nameplate(title, -232, DARK, GOLD_HI, IVORY, h=112, size=46, width=490)
    for sign in (1, -1):
        poly(star(22, 10, cx=-sign * 216, cy=sign * 338), GOLD_HI)


def icon_return(x, y):                       # SECOND CHANCE: 戻る矢印と星
    line(circle(112, x, y, 60, -pi * .2, pi * 1.45), 26, IVORY, False)
    a = pi * 1.45
    px, py = x + 112 * cos(a), y + 112 * sin(a)
    tx, ty = -sin(a), cos(a)
    poly([(px + tx * 62, py + ty * 62), (px + cos(a) * 40, py + sin(a) * 40), (px - cos(a) * 40, py - sin(a) * 40)], IVORY)
    poly(star(58, 26, cx=x, cy=y), GOLD_HI)


def icon_snow(x, y):                         # FREEZE: 雪の結晶
    for i in range(6):
        a = pi / 2 + i * pi / 3
        ux, uy = cos(a), sin(a)
        line([(x, y), (x + ux * 138, y + uy * 138)], 16, IVORY, False)
        for d, l in ((66, 40), (104, 28)):
            bx, by = x + ux * d, y + uy * d
            for s in (1, -1):
                line([(bx, by), (bx + cos(a + s * pi / 4) * l, by + sin(a + s * pi / 4) * l)], 12, IVORY, False)
    poly(star(34, 30, points=6, cx=x, cy=y), GOLD_HI)


def icon_three(x, y):                        # FLIP THREE: 3枚のカード
    for i, a in ((-1, .28), (1, -.28), (0, 0)):
        cx, cy = x + i * 76, y - abs(i) * 22
        def turn(pts):
            return [(cx + (px - cx) * cos(a) - (py - cy) * sin(a), cy + (px - cx) * sin(a) + (py - cy) * cos(a)) for px, py in pts]
        card = turn(chamfer(108, 164, 14, cx, cy))
        poly(card, IVORY)
        line(card, 6, GOLD)
        poly(turn(star(30, 13, cx=cx, cy=cy)), "#4A2A72")


def back():
    frame("#0C3B2C", GOLD_HI, "#0F4A37")
    for i in range(-7, 8):                   # ひし形の格子
        for j in range(-10, 11):
            if (i + j) % 2 == 0 and abs(i * 36) <= 234 and abs(j * 36) <= 340:
                line([(i * 36, j * 36 + 30), (i * 36 + 30, j * 36), (i * 36, j * 36 - 30), (i * 36 - 30, j * 36)], 2, "#2F7157")
    poly(circle(196), "#0C3B2C")
    line(circle(196), 7, GOLD_HI)
    line(circle(180), 2, GOLD_HI)
    poly(star(170, 92), GOLD)
    line(star(170, 92), 3, GOLD_HI)
    poly(circle(78), "#0C3B2C")
    line(circle(78), 4, GOLD_HI)
    text("7", 92, IVORY, 0, -2, bold=.3)
    nameplate(GAME_NAME, -300, GOLD_HI, "#0C3B2C", GOLD_HI, size=34, width=440)
    nameplate(GAME_NAME, 300, GOLD_HI, "#0C3B2C", GOLD_HI, size=34, width=440)


FACES = {f"n{n:02d}": (lambda n=n: number_card(n)) for n in range(14)}
for value in (2, 4, 6, 8, 10):
    FACES[f"plus{value:02d}"] = lambda v=value: plus_card(f"+{v}", f"ADD {v}", "#7C4A12", "#8E5718")
FACES["times2"] = lambda: plus_card("×2", "DOUBLE", "#171310", "#241D17")
FACES["second"] = lambda: action_card("SECOND CHANCE", "#7E1426", "#94192F", icon_return)
FACES["freeze"] = lambda: action_card("FREEZE", "#10365F", "#154373", icon_snow)
FACES["three"] = lambda: action_card("FLIP THREE", "#3E2064", "#4A2A72", icon_three)
FACES["back"] = back

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for key, draw in FACES.items():
        if len(sys.argv) > 1 and key not in sys.argv[1:]:
            continue
        reset()
        draw()
        bake(OUT / f"{key}.webp", W, H, format="WEBP", quality=90)
