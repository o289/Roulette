"""Half-round (D shaped) table, felt layout and demo scene for GRAND SEVEN. bpy 5.3.0.

配置の値は卓の座標(m)で書く。x は右、y はディーラーの直線の縁を 0 としてプレイヤー側へ増える。
Blender の座標へは world() で移す(原点は布の中央、プレイヤーは -Y 側)。
"""
from math import cos, pi, radians, sin
from pathlib import Path
import json
import sys
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from draw import *
from mathutils import Vector
from cards import GAME_NAME, SERIF

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/grand-seven"                # ゲームが読む出力
REVIEW = ROOT / "assets/grand-seven-review"      # 絵の元と確認用の画像
FACE = OUT / "faces"
CHIP = ROOT / "public/chips/casino-chip.glb"
FAT = "AbrilFatface-Regular.ttf"

# カードや席の置き場の値は、画面と同じ JSON から読む。
LAYOUT = json.loads((ROOT / "src/games/grand-seven/scene/grand-seven-layout.json").read_text())
HALF_W, DEPTH, SIDE_END = 2.05, LAYOUT["depth"], .22  # 布の半幅・奥行き・直線の辺の終わり
CENTER_Y = DEPTH / 2
CW, CL, CT = (LAYOUT["card"][k] for k in ("width", "length", "thickness"))  # テーブル上のカードの寸法
CHIP_DIA = LAYOUT["chipDiameter"]
SEATS = tuple(LAYOUT["seatAngles"])              # 左から PLAYER 1〜6 の席の角度
ELLIPSE = LAYOUT["seatEllipse"]
NUM_STEP, SPECIAL_Y, SPECIAL_X, BONUS_SHIFT = (LAYOUT[k] for k in ("numberStep", "specialY", "specialX", "stackShift"))
BET_X, BET_Y, BET_R = LAYOUT["betX"], LAYOUT["betY"], .066
DEALER_Y, DEALER_STEP, DEALER_SIDE = (LAYOUT["dealer"][k] for k in ("y", "step", "side"))
PILE_Y = LAYOUT["piles"]["y"]
PILES = {name: (LAYOUT["piles"][key], text) for name, key, text in (
    ("DealerShoe", "dealerDeck", "DEALER DECK"), ("PlayerShoe", "playerDeck", "PLAYER DECK"),
    ("DiscardTray", "discard", "DISCARD"))}
HOLDER_W, HOLDER_L = .191, .255
HOLDER_RIM, HOLDER_WALL = .007, .008             # 受けの真鍮の縁と、木の壁の太さ
TRAY_W, TRAY_Y, TRAY_L = (LAYOUT["tray"][k] for k in ("width", "y", "length"))
SLOTS, SLOT_X, SLOT_PITCH, SLOT_W = (LAYOUT["tray"][k] for k in ("slots", "slotX", "slotPitch", "slotWidth"))
PX = 990                                         # フェルトの絵の 1m あたりの画素数
TW, TH = 4096, 2048
FELT, FRAME, LINE, YELLOW, NOTE = "#10603F", "#0E5437", "#F3EFE2", "#EFD25A", "#CFE0D3"


def world(x, y, z=0.0):
    return (x, CENTER_Y - y, z)


def seat_point(angle, lx=0.0, ly=0.0):
    """席の中の位置(lx は右、ly は手前)を卓の座標へ移す。"""
    t = radians(angle - 90)
    x = ELLIPSE["radiusX"] * cos(radians(angle))
    y = ELLIPSE["centerY"] + ELLIPSE["radiusY"] * sin(radians(angle))
    return (x + lx * cos(t) - ly * sin(t), y + lx * sin(t) + ly * cos(t))


# ---------- BETボード(フェルトに印刷する枠線) ----------
def px(x, y):
    return (x * PX, (CENTER_Y - y) * PX)


def rounded(cx, cy, w, h, r):
    pts = []
    for index, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(7):
            a = (index + step / 6) * pi / 2
            pts.append((cx + sx * (w / 2 - r) + r * cos(a), cy + sy * (h / 2 - r) + r * sin(a)))
    return pts


def dashed(points, width, color):
    """卓の座標で閉じた形を、破線で描く。"""
    on, off = .023, .014
    left, draw = on, True
    for (ax, ay), (bx, by) in zip(points, points[1:] + points[:1]):
        length, done = ((bx - ax) ** 2 + (by - ay) ** 2) ** .5, 0.0
        while length - done > 1e-6:
            step = min(left, length - done)
            if draw:
                line([px(ax + (bx - ax) * d / length, ay + (by - ay) * d / length) for d in (done, done + step)],
                     width * PX, color, False)
            done, left = done + step, left - step
            if left <= 1e-6:
                draw = not draw
                left = on if draw else off


def words(value, size, color, x, y, spacing=1.0):
    label(value, size * PX, color, *px(x, y), SERIF, spacing=spacing)


def arc_words(value, radius_x, radius_y, size, color, spacing):
    """ディーラーを中心にした楕円の弧(158度〜22度)に沿って、中央寄せで文字を置く。"""
    ts = [radians(158 - (158 - 22) * i / 400) for i in range(401)]
    pts = [(radius_x * cos(t), .14 + radius_y * sin(t)) for t in ts]
    lengths = [0.0]
    for a, b in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** .5)

    def bend(u, w):
        s = lengths[-1] * PX / 2 + u
        i = min(max(int(np.searchsorted(lengths, s / PX)) - 1, 0), len(pts) - 2)
        k = (s / PX - lengths[i]) / (lengths[i + 1] - lengths[i])
        a, b = px(*pts[i]), px(*pts[i + 1])
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = (dx * dx + dy * dy) ** .5
        return (a[0] + dx * k - dy / d * w, a[1] + dy * k + dx / d * w)

    label(value, size * PX, color, 0, 0, SERIF, spacing=spacing, bend=bend)


def seat_layout(number, angle):
    turn = -radians(angle - 90)

    def at(lx, ly):
        return px(*seat_point(angle, lx, ly))

    def shape(points, width, color, fill=None):
        pts = [at(*p) for p in points]
        if fill:
            poly(pts, fill)
        line(pts, width * PX, color)

    def write(value, size, color, lx, ly, font=SERIF):
        label(value, size * PX, color, *at(lx, ly), font, turn)

    left = -3 * NUM_STEP
    # 数字カード置き場 7枠(重ねて置く)。右端の「7」は6枚目に隠れない
    width = 6 * NUM_STEP + CW + .032
    shape(rounded(0, 0, width, CL + .032, .023), .0068, LINE, FRAME)
    for k in range(1, 7):
        x = left - CW / 2 + k * NUM_STEP
        line([at(x, CL / 2 - .009), at(x, CL / 2 + .016)], .0045 * PX, LINE, False)
    write("7", .05, YELLOW, left + 6 * NUM_STEP + CW / 2 - .018, CL * .1, FAT)
    # 上段: BONUS / SECOND CHANCE / ACTION(枠の内側は約130×180mm)
    for offset, names in ((-SPECIAL_X, ("BONUS",)), (0, ("2nd", "CHANCE")), (SPECIAL_X, ("ACTION",))):
        shape(rounded(offset, SPECIAL_Y, CW + .009, .184, .014), .0045, "#C6D2C2")
        for j, name in enumerate(names):
            write(name, .0295, LINE, offset, SPECIAL_Y + .009 + (j - (len(names) - 1) / 2) * .034)
    # BET と 追加BET
    line(circle(BET_R * PX, *at(-BET_X, BET_Y)), .0068 * PX, LINE)
    write("BET", .0295, LINE, -BET_X, BET_Y + .009)
    shape([(BET_X, BET_Y - .075), (BET_X + .075, BET_Y), (BET_X, BET_Y + .075), (BET_X - .075, BET_Y)], .0068, YELLOW)
    write("ADD", .0273, YELLOW, BET_X, BET_Y + .009)
    write(f"PLAYER {number}", .0386, YELLOW, 0, .305)


def felt_texture():
    reset()
    poly([(-TW / 2, -TH / 2), (TW / 2, -TH / 2), (TW / 2, TH / 2), (-TW / 2, TH / 2)], FELT)
    for number, angle in enumerate(SEATS, 1):
        seat_layout(number, angle)

    # ディーラーのカード置き場(数字7枠)と BONUS・SECOND CHANCE の枠
    for k in range(7):
        line([px(*p) for p in rounded((k - 3) * DEALER_STEP, DEALER_Y, CW + .018, CL + .018, .018)],
             .0068 * PX, YELLOW if k < 2 else LINE)
    for x, names in ((-DEALER_SIDE, ("BONUS",)), (DEALER_SIDE, ("2nd", "CHANCE"))):
        dashed(rounded(x, DEALER_Y, CW + .018, CL + .018, .018), .0068, LINE)
        for j, name in enumerate(names):
            words(name, .032, LINE, x, DEALER_Y + .011 + (j - (len(names) - 1) / 2) * .036)
    words("DEALER", .045, LINE, 0, .525, spacing=1.514)     # 字間はデザイン案の幅に合わせた値
    for x, name in PILES.values():
        words(name, .032, LINE, x, PILE_Y + .177)
    arc_words(f"{GAME_NAME} PAYS DOUBLE", .98, .66, .0955, YELLOW, 1.076)
    arc_words("Dealer must draw to 4 cards and stand on 30 or more · Six cards always draws",
              1.12, .79, .05, NOTE, 1.143)
    arc_words(f"DEALER\u2019S {GAME_NAME} BEATS ALL BUT YOURS", 1.22, .95, .068, YELLOW, 1.108)

    bake(REVIEW / "felt.png", TW, TH, 16)
    img = bpy.data.images.load(str(REVIEW / "felt.png"))   # 布の細かな目を足す
    a = np.empty(TW * TH * 4, np.float32); img.pixels.foreach_get(a)
    a = a.reshape(TH, TW, 4)
    noise = np.random.default_rng(7).normal(0, .018, (TH // 2, TW // 2)).repeat(2, 0).repeat(2, 1)
    a[..., :3] = np.clip(a[..., :3] * (1 + noise[..., None] * 3), 0, 1)
    img.pixels.foreach_set(a.ravel()); img.filepath_raw = str(REVIEW / "felt.png"); img.file_format = "PNG"; img.save()


def walnut_texture():
    w, h = 1024, 256
    rng = np.random.default_rng(3)
    y, x = np.mgrid[0:h, 0:w]
    warp = sum(np.sin(x / w * 2 * pi * f + p) * amp for f, p, amp in ((1, .4, 14), (3, 2.1, 6), (7, 4.0, 2)))
    grain = np.zeros((h, w))
    for f, amp in ((9, .5), (23, .3), (61, .2)):
        grain += amp * np.sin((y + warp) / h * 2 * pi * f + rng.uniform(0, 6))
    t = np.clip(.5 + grain * .5 + rng.normal(0, .05, (h, w)), 0, 1)[..., None]
    rgb_ = np.array([.2, .05, .038]) + t * np.array([.16, .056, .034])      # 赤みのある木
    img = bpy.data.images.new("walnut", w, h, alpha=True)
    img.pixels.foreach_set(np.dstack([rgb_, np.ones((h, w))]).astype(np.float32).ravel())
    img.filepath_raw = str(REVIEW / "walnut.png"); img.file_format = "PNG"; img.save()


# ---------- 3D ----------
def outline(offset=0.0):
    """D形の輪郭(Blender の XY、反時計回り)。直線の縁側の張り出しは offset の 0.4 倍。"""
    count = 40
    w, far, back = HALF_W + offset, DEPTH + offset, -.4 * offset

    def segment(a, b, n=count // 2):
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]

    def curve(p0, p1, p2, p3):
        return [tuple((1 - t) ** 3 * p0[i] + 3 * (1 - t) ** 2 * t * p1[i] + 3 * (1 - t) * t * t * p2[i] + t ** 3 * p3[i]
                      for i in range(2)) for t in (j / count for j in range(count))]

    bend_y, bend_x = 1.32 + .7 * offset, 1.13 + .55 * offset
    pts = segment((-w, back), (w, back), count) + segment((w, back), (w, SIDE_END))
    pts += curve((w, SIDE_END), (w, bend_y), (bend_x, far), (0, far))
    pts += curve((0, far), (-bend_x, far), (-w, bend_y), (-w, SIDE_END))
    pts += segment((-w, SIDE_END), (-w, back))
    return [world(x, y)[:2] for x, y in reversed(pts)]


def mat(name, color=None, rough=.5, metal=0.0, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Specular IOR Level"].default_value = .12 if image and rough > .8 else .5
    if image:
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(str(image), check_existing=True)
        m.node_tree.links.new(node.outputs[0], p.inputs["Base Color"])
    else:
        p.inputs["Base Color"].default_value = (*rgb(color), 1)
    return m


def obj(name, verts, faces, mats, indices=None, uvs=None, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for m in mats:
        mesh.materials.append(m)
    for i, poly_ in enumerate(mesh.polygons):
        poly_.material_index = indices[i] if indices else 0
        poly_.use_smooth = smooth
    if uvs:
        layer = mesh.uv_layers.new(name="UV")
        k = 0
        for face in uvs:
            for uv in face:
                layer.data[k].uv = uv
                k += 1
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    return o


def sweep(name, profile, material, cap_bottom=False):
    """profile: [(outward offset, z)] swept around the table outline."""
    rings = [outline(o) for o, _ in profile]
    n = len(rings[0])
    verts = [(x, y, profile[r][1]) for r, ring in enumerate(rings) for x, y in ring]
    faces, uvs = [], []
    lengths = [0.0]                               # 木目が伸びないように、周の長さで U を割る
    for j in range(n):
        lengths.append(lengths[-1] + (Vector(rings[0][(j + 1) % n]) - Vector(rings[0][j])).length)
    for r in range(len(profile) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((r * n + j, (r + 1) * n + j, (r + 1) * n + k, r * n + k))
            u0, u1 = lengths[j] / lengths[-1] * 8, lengths[j + 1] / lengths[-1] * 8
            v0, v1 = r / (len(profile) - 1), (r + 1) / (len(profile) - 1)
            uvs.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
    if cap_bottom:
        faces.append(tuple(range((len(profile) - 1) * n, len(profile) * n))[::-1])
        uvs.append([(0, 0)] * n)
    o = obj(name, verts, faces, [material], uvs=uvs, smooth=True)
    o.data.set_sharp_from_angle(angle=pi / 4)
    return o


def box(name, size, pos, material, bevel=.006):
    w, d, h = (s / 2 for s in size)
    v = [(x, y, z) for z in (-h, h) for y in (-d, d) for x in (-w, w)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    o = obj(name, v, f, [material], uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]] * 6)
    o.location = pos
    if bevel:
        mod = o.modifiers.new("b", "BEVEL")
        mod.width, mod.segments = bevel, 3
    return o


def card_mesh(face, pos=(0, 0, 0), rot=0.0, name="PlayingCard", w=CW, length=CL, thick=CT, painted=True):
    corner = w * .07
    pts = []
    for index, (x, y) in enumerate([(w / 2 - corner, length / 2 - corner), (-w / 2 + corner, length / 2 - corner),
                                    (-w / 2 + corner, -length / 2 + corner), (w / 2 - corner, -length / 2 + corner)]):
        for step in range(9):
            a = (index + step / 8) * pi / 2
            pts.append((x + corner * cos(a), y + corner * sin(a)))
    n = len(pts)
    verts = [(x, y, z) for z in (0, thick) for x, y in pts]
    faces = [tuple(range(n, 2 * n)), tuple(reversed(range(n)))]
    faces += [(j, (j + 1) % n, (j + 1) % n + n, j + n) for j in range(n)]
    uvs = [[(x / w + .5, y / length + .5) for x, y in pts],
           [(-x / w + .5, y / length + .5) for x, y in reversed(pts)]] + [[(0, 0)] * 4] * n
    # painted=False は形だけ(絵はゲームが絵ごとに1つ読んで貼る)。
    front = mat("CardFront", "#FFFFFF", rough=.62) if not painted else mat("CardFront", image=FACE / f"{face}.webp", rough=.62)
    back = mat("CardBack", "#FFFFFF", rough=.55) if not painted else mat("CardBack", image=FACE / "back.webp", rough=.55)
    edge = mat("CardEdge", "#D9CBA6", rough=.5)
    o = obj(name, verts, faces, [front, back, edge], [0, 1] + [2] * n, uvs)
    o.location, o.rotation_euler.z = pos, rot
    return o


def build_table():
    walnut = mat("Walnut", image=REVIEW / "walnut.png", rough=.3)
    brass = mat("Brass", "#C9A253", rough=.26, metal=1.0)
    leather = mat("Leather", "#241310", rough=.42)
    pts = outline(0)
    obj("Felt", [(x, y, 0) for x, y in pts], [tuple(range(len(pts)))],
        [mat("Felt", image=REVIEW / "felt.png", rough=.93)],
        uvs=[[(x * PX / TW + .5, y * PX / TH + .5) for x, y in pts]])
    sweep("TrimInner", [(-.008, 0), (-.004, .012), (.01, .012), (.014, 0)], brass)
    arm = [(.06 - .047 * cos(a), .008 + .044 * sin(a)) for a in (pi * i / 14 for i in range(15))]
    sweep("Armrest", arm, leather)
    sweep("TrimOuter", [(.105, .008), (.108, .022), (.118, .022), (.122, .008)], brass)
    sweep("Apron", [(.122, .008), (.158, .008), (.17, -.004), (.168, -.03), (.152, -.055), (.148, -.15), (.11, -.17)],
          walnut, True)
    sweep("ApronInlay", [(.149, -.112), (.1525, -.116), (.149, -.12)], brass)
    for x in (-1.1, 1.1):
        for name, size, z, material, bevel in (("Column", (.3, .42, .5), -.42, walnut, .06),
                                               ("Collar", (.34, .46, .025), -.2, brass, .008),
                                               ("Foot", (.52, .9, .07), -.7, walnut, .03)):
            box(name, size, world(x, .75, z), material, bevel)
    build_holders(walnut, brass)
    build_tray()


def ring(name, center, outer, inner, height, material):
    """中が抜けた角丸の枠。outer と inner は (幅, 奥行き, 角の半径)。"""
    loops = [rounded(*center, *shape) for shape in (outer, inner)]
    n = len(loops[0])
    verts = [(x, y, z) for z in (0, height) for pts in loops for x, y in pts]
    faces = []
    for j in range(n):
        o0, o1 = j, (j + 1) % n
        i0, i1 = o0 + n, o1 + n
        up = 2 * n
        faces += [(o0 + up, o1 + up, i1 + up, i0 + up), (o0, i0, i1, o1),
                  (o0, o1, o1 + up, o0 + up), (i1, i0, i0 + up, i1 + up)]
    o = obj(name, verts, faces, [material], smooth=True)
    o.data.set_sharp_from_angle(angle=pi / 4)
    return o


def build_holders(walnut, brass):
    """ディーラー用・プレイヤー用の山札の受けと、捨て札の受け。真鍮の縁の内側に、部品を重ねずに並べる。"""
    inner_w, inner_l = HOLDER_W - 2 * HOLDER_RIM, HOLDER_L - 2 * HOLDER_RIM
    floor_w = inner_w - 2 * HOLDER_WALL
    far = PILE_Y - inner_l / 2                                    # ディーラー側の内側の端
    for name, (x, _) in PILES.items():
        tall = .03 if name == "DiscardTray" else .05
        ring(f"{name}Rim", world(x, PILE_Y)[:2], (HOLDER_W, HOLDER_L, .018), (inner_w, inner_l, .0005), .012, brass)
        for s in (-1, 1):
            box(f"{name}Side", (HOLDER_WALL, inner_l, tall),
                world(x + s * (inner_w - HOLDER_WALL) / 2, PILE_Y, tall / 2), walnut, .003)
        box(f"{name}Stop", (floor_w, HOLDER_WALL, tall * .7), world(x, far + HOLDER_WALL / 2, tall * .35), brass, .002)
        box(f"{name}Base", (floor_w, inner_l - HOLDER_WALL, .008),
            world(x, PILE_Y + HOLDER_WALL / 2, .004), walnut, 0)


def build_tray():
    """ディーラーのチップトレー。チップは入れない(ゲーム側で置く)。"""
    silver = mat("TraySilver", "#D8D5CC", rough=.3, metal=.9)
    floor = mat("TrayFloor", "#8E8B84", rough=.5, metal=.4)
    mid = TRAY_Y + TRAY_L / 2
    inner_w, inner_l = TRAY_W - .044, TRAY_L - .028
    before = set(bpy.data.objects)
    box("TrayBase", (inner_w, inner_l, .004), world(0, mid, .002), silver, 0)
    ring("TrayRim", world(0, mid)[:2], (TRAY_W, TRAY_L, .023), (inner_w, inner_l, .006), .026, silver)
    for i in range(SLOTS):
        box("TraySlot", (SLOT_W, TRAY_L - .03, .001), world(SLOT_X + SLOT_W / 2 + i * SLOT_PITCH, mid, .0045), floor, 0)
    for i in range(1, SLOTS):
        box("TrayDivider", (.006, inner_l, .016),
            world(SLOT_X + i * SLOT_PITCH - (SLOT_PITCH - SLOT_W) / 2, mid, .012), silver, .002)
    parts = [o for o in bpy.data.objects if o not in before]
    groups = [[o for o in parts if o.data.materials[0] == m] for m in (silver, floor)]
    for group, name in zip(groups, ("Tray", "TrayFloor")):    # 描画の回数を減らすためにまとめる
        join(group, name)


def join(objects, name):
    """ベベルを確定してから、1つのメッシュにまとめる。"""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = name


# ---------- 確認画像の見本(GLB には入れない) ----------
DECK_SHOWN, DISCARD_SHOWN, TRAY_SHOWN = 12, 6, 10   # 見せる枚数の上限
# (数字, 上段の特殊カード, BETの枚数, 追加BETの枚数)
STATE = (((9, 4), (), 3, 0), ((3, 12, 7, 10, 5, 1), ("plus04", "times2"), 4, 6), ((11,), ("second",), 2, 0),
         ((8, 2, 13), ("freeze",), 5, 0), ((6, 0, 12, 9), ("plus06",), 3, 0), ((), (), 3, 0))
TRAY_COLORS = ["#46B7C9"] * 3 + ["#9C1C22"] * 3 + ["#B4511F", "#D8B23A", "#D8B23A", "#7C3E8E", "#9C1C22"]


def chip_loader():
    """今あるチップのモデルを読み込み、色を付けた複製を置く関数を返す。色はゲームと同じく後から乗せる。"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(CHIP))
    parts = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in parts for c in o.bound_box]
    scale = CHIP_DIA / (max(p.x for p in pts) - min(p.x for p in pts))
    thick = (max(p.z for p in pts) - min(p.z for p in pts)) * scale
    sources = [(o.data, o.matrix_world.copy()) for o in parts]
    for o in parts:
        bpy.data.objects.remove(o)
    tints = {}

    def tinted(material, color):
        if material.name.split(".")[0] not in ("Chip_Clay", "Chip_Face"):
            return material
        if (material.name, color) not in tints:
            copy = material.copy()
            bsdf = copy.node_tree.nodes["Principled BSDF"]
            bsdf.inputs["Base Color"].default_value = (*rgb(color), 1)
            tints[material.name, color] = copy
        return tints[material.name, color]

    def place(pos, color, upright=False, yaw=0.0):
        root = bpy.data.objects.new("chip", None)
        bpy.context.collection.objects.link(root)
        root.location, root.scale = pos, (scale,) * 3
        root.rotation_euler = (pi / 2 if upright else 0, 0, yaw)
        for data, matrix in sources:
            o = bpy.data.objects.new("chipPart", data)
            bpy.context.collection.objects.link(o)
            o.parent, o.matrix_basis = root, matrix
            for slot in o.material_slots:
                material = slot.material
                slot.link, slot.material = "OBJECT", tinted(material, color)

    return place, thick


def pile(x, y, count, shown):
    """山札。何枚あっても、見せるのは shown 枚まで。"""
    for i in range(min(count, shown)):
        card_mesh("back", world(x, y + .002 * sin(i * 2), .008 + i * .0021), .03 * sin(i * 3), thick=.0019)


def demo():
    """デザイン案の見本の盤面:左から2番目の席が6枚そろえたところ。"""
    place, thick = chip_loader()

    def chips(x, y, count, color):
        for i in range(count):
            place(world(x + .0012 * sin(i * 2.3), y + .0012 * cos(i * 1.7), thick * (i + .5) + .0005), color,
                  yaw=i * .7)

    for angle, (numbers, specials, bet, add) in zip(SEATS, STATE):
        turn = -radians(angle - 90)

        def put(face, lx, ly, level):
            card_mesh(face, world(*seat_point(angle, lx, ly), .0006 + level * .0014), turn)

        for k, n in enumerate(numbers):
            put(f"n{n:02d}", (k - 3) * NUM_STEP, 0, k)
        bonus = [f for f in specials if f.startswith(("plus", "times"))]
        for k, face in enumerate(bonus):
            put(face, -SPECIAL_X - (len(bonus) - 1 - k) * BONUS_SHIFT, SPECIAL_Y, k)
        if "second" in specials:
            put("second", 0, SPECIAL_Y, 0)
        for face in ("freeze", "three"):
            if face in specials:
                put(face, SPECIAL_X, SPECIAL_Y, 0)
        chips(*seat_point(angle, -BET_X, BET_Y), bet, "#A2214B")
        chips(*seat_point(angle, BET_X, BET_Y), add, "#1D4D9B")
    for face, x in (("n10", -3 * DEALER_STEP), ("back", -2 * DEALER_STEP), ("plus04", -DEALER_SIDE)):
        card_mesh(face, world(x, DEALER_Y, .0006))
    pile(PILES["DealerShoe"][0], PILE_Y, 40, DECK_SHOWN)
    pile(PILES["PlayerShoe"][0], PILE_Y, 107, DECK_SHOWN)
    pile(PILES["DiscardTray"][0], PILE_Y, 6, DISCARD_SHOWN)
    for i, color in enumerate(TRAY_COLORS):
        for k in range(TRAY_SHOWN):
            place(world(SLOT_X + SLOT_W / 2 + i * SLOT_PITCH, TRAY_Y + TRAY_L - .03 - k * thick * 1.04,
                        .005 + CHIP_DIA / 2), color, upright=True, yaw=0)


def studio():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("room"); scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*rgb("#1A1412"), 1)
    bg.inputs[1].default_value = 1.0
    for loc, color, power, size in (((0, -.2, 2.3), (1, .93, .82), 40, 2.2), ((-2.4, -1.4, 1.5), (1, .86, .66), 22, 1.0),
                                    ((2.4, 1.5, 1.4), (.82, .88, 1), 20, 1.0)):
        light = bpy.data.lights.new("a", "AREA")
        light.energy, light.color, light.size = power, color, size
        o = bpy.data.objects.new("a", light); scene.collection.objects.link(o)
        o.location = loc
        o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()


def shot(name, pos, target, lens=50, ortho=None, size=(1920, 1080), shift_y=0.0):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new(name)
    cam.lens, cam.shift_y = lens, shift_y
    if ortho:
        cam.type, cam.ortho_scale = "ORTHO", ortho
    o = bpy.data.objects.new(name, cam); scene.collection.objects.link(o)
    o.location = pos
    o.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = str(REVIEW / f"{name}.png")
    bpy.ops.render.render(write_still=True)


def design_shot(name, pivot, scale, tilt, top, seat_angle=90):
    """デザイン案の画面(1280x720、CSS の perspective(1500px) rotateX)と同じ見え方で撮る。

    pivot は画面の上端中央にくる点(seat_angle の席を正面に向けた後の卓の座標)、
    scale はそこでの 1m の画素数、top は画面上の高さ。
    """
    turn = radians(90 - seat_angle)
    cx, cy = seat_point(seat_angle)
    dx, dy = pivot[0] - cx, pivot[1] - cy
    point = Vector(world(cx + dx * cos(turn) + dy * sin(turn), cy - dx * sin(turn) + dy * cos(turn)))
    lean = radians(tilt)
    back = Vector((sin(turn) * sin(lean), -cos(turn) * sin(lean), cos(lean)))
    shot(name, point + back * (1500 / scale), point, lens=1500 * 36 / 1280, shift_y=-(360 - top) / 1280)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    REVIEW.mkdir(parents=True, exist_ok=True)
    felt_texture()
    reset()
    walnut_texture()
    build_table()
    bpy.ops.export_scene.gltf(filepath=str(OUT / "table.glb"), export_format="GLB", export_apply=True,
                              export_image_format="JPEG", export_jpeg_quality=92)
    if "--render" in sys.argv:
        demo()
        studio()
        top_y = (580 - 90) / 440                  # デザイン案の真上図と同じ範囲
        shot("board-top", world(0, top_y, 5), world(0, top_y), ortho=2000 / 440, size=(2000, 1160))
        design_shot("table-angle", (0, -90 / 440), 220, 30, 60)
        x, y = seat_point(SEATS[1])
        design_shot("seat-close", (x, y - .55 * 470 / 440), 440 * 980 / 800, 24, 70, SEATS[1])
    reset()
    card_mesh("n07", name="PlayingCard", painted=False)
    bpy.ops.export_scene.gltf(filepath=str(OUT / "card.glb"), export_format="GLB")
