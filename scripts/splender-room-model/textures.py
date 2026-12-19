"""Generate the room's repeatable surface textures with Pillow 13.0."""
from math import cos, sin, tau
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[2] / "public/splender-roulette/room"
OUT.mkdir(parents=True, exist_ok=True)
SIZE = 512


def finish(image, name):
    image.save(OUT / (name + ".webp"), quality=87, method=6)


def surface(kind):
    rnd = Random(631)
    image = Image.new("RGB", (SIZE, SIZE))
    pixels = image.load()
    for y in range(SIZE):
        for x in range(SIZE):
            u, v = x / SIZE * tau, y / SIZE * tau
            grit = rnd.uniform(-4.0, 4.0)
            if kind == "walnut":
                ripple = 5.9 * sin(17 * u + .75 * sin(2 * v) + .78 * sin(3 * v + u))
                fibers = 6.7 * sin(49 * u + sin(v) + .9 * sin(2 * v))
                grain = ripple + fibers + grit
                rgb = (76 + grain, 34 + grain * .61, 20 + grain * .39)
            elif kind == "stone":
                veins = 10 * max(0, 1 - 6 * abs(sin(4 * u + 3 * v + .75 * sin(u) + .6 * sin(2 * v))))
                grain = grit + 7.5 * cos(u + v) + veins
                rgb = (49 + grain, 39 + grain, 34 + grain)
            else:
                grain = grit + 4.0 * cos(4 * u) * sin(v) + 3.0 * sin(28 * v)
                rgb = (23 + grain, 51 + grain, 48 + grain)
            pixels[x, y] = tuple(int(value) for value in rgb)
    finish(image, kind)


def carpet():
    colour = (31, 67, 60)
    image = Image.new("RGB", (SIZE, SIZE), colour)
    brush = ImageDraw.Draw(image)
    gold = (124, 91, 50)
    dark = (18, 45, 44)

    def medallion(cx, cy, radius):
        lobes = [(cx + radius * (.83 + .17 * cos(tau * i / 16)) * cos(tau * i / 128),
                  cy + radius * (.83 + .17 * cos(tau * i / 16)) * sin(tau * i / 128))
                 for i in range(128)]
        brush.polygon(lobes, fill=dark, outline=gold, width=7)
        for step in range(8):
            angle = step * tau / 8
            direction = (cos(angle), sin(angle))
            stem = [(cx + direction[0] * j, cy + direction[1] * j)
                    for j in (15, 37, 61)]
            brush.line(stem, fill=gold, width=3)
            for i in (33, 49):
                for flip in (-1, 1):
                    x = cx + direction[0] * i + direction[1] * 8 * flip
                    y = cy + direction[1] * i - direction[0] * 8 * flip
                    brush.ellipse((x-5, y-7, x+5, y+7), fill=(110, 100, 61))
        brush.regular_polygon((cx, cy, 17), 8, rotation=22, fill=(130, 98, 54), outline=dark)

    for cx, cy in ((256, 256), (0, 0), (512, 0), (0, 512), (512, 512)):
        diamond = [(cx, cy - 240), (cx + 240, cy), (cx, cy + 240), (cx - 240, cy)]
        brush.line([*diamond, diamond[0]], fill=(105, 84, 49), width=7)
        medallion(cx, cy, 120)
    for cx, cy in ((128, 128), (384, 128), (128, 384), (384, 384)):
        brush.regular_polygon((cx, cy, 27), 4, fill=(94, 75, 46), outline=gold, width=3)
        brush.regular_polygon((cx, cy, 10), 4, fill=dark)
    image = image.filter(ImageFilter.GaussianBlur(.65))
    pixels = image.load()
    rnd = Random(587)
    for y in range(SIZE):
        for x in range(SIZE):
            d = rnd.randint(-6, 6) + (x % 3) - (y % 3)
            pixels[x, y] = tuple(max(0, min(255, channel + d)) for channel in pixels[x, y])
    finish(image, "carpet")


def ornament():
    image = Image.new("RGB", (512, 96), (43, 23, 13))
    brush = ImageDraw.Draw(image)
    gold = (157, 114, 56)
    wash = (120, 76, 36)
    for y in (8, 87):
        brush.line((0, y, 512, y), fill=wash, width=3)
    for offset in range(0, 513, 64):
        for sign in (-1, 1):
            brush.line([(offset + i, 48 + sign * 22 * sin(i * tau / 64)) for i in range(65)], fill=gold, width=2)
        brush.regular_polygon((offset, 48, 9), 4, fill=wash, outline=gold)
    finish(image, "ornament")


for name in ("walnut", "stone", "panel"):
    surface(name)
carpet()
ornament()
