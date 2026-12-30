"""Table, felt layout (bet board) and demo scene for the seven-card game. bpy 5.3.0."""
from math import cos, pi, sin, copysign
from pathlib import Path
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
A, B, N = 1.9, 1.1, 3.4                       # フェルトの半幅・半奥行き・角の丸み
CW, CL, CT = .126, .176, .0012                # テーブル上のカードの寸法
SEATS_X, PITCH = (-1.1, 0.0, 1.1), .14
ROW_NUM, ROW_SP, BET_Y, BET_R = -.243, -.447, -.695, .095
PX = 1000                                     # フェルトの絵の 1 単位あたりの画素数
TW, TH = 3900, 2300
LINE, DIM = "#D9B96C", "#8FB39A"


# ---------- BETボード(フェルトに印刷する枠線) ----------
def felt_texture():
    reset()
    poly([(-TW / 2, -TH / 2), (TW / 2, -TH / 2), (TW / 2, TH / 2), (-TW / 2, TH / 2)], "#0C4A33")

    def ring(inset, width, color):
        pts = [(x * PX, y * PX) for x, y in outline(-inset, 240)]
        line(pts, width, color)
    ring(.05, 7, LINE)
    ring(.066, 2.5, LINE)

    for seat, (cx, side) in enumerate([(x, 1) for x in SEATS_X] + [(x, -1) for x in reversed(SEATS_X)]):
        angle = 0 if side > 0 else pi
        cx_b = cx * side                     # 上側の席は 180 度回して描く

        def at(x, y):
            return ((cx_b + x) * PX * side, y * PX * side)

        def box(x, y, w, h, width=4, color=LINE):
            line(chamfer(w * PX, h * PX, 20, *at(x, y)), width, color)

        for i in range(7):
            x = (i - 3) * PITCH
            box(x, ROW_NUM, CW + .008, CL + .008, 6 if i == 6 else 3.5, "#F2D891" if i == 6 else LINE)
            if i < 6:
                text(str(i + 1), 40, DIM, *at(x, ROW_NUM), angle=angle)
        poly(star(44, 20, cx=at(6 * PITCH / 2, ROW_NUM)[0], cy=at(3 * PITCH, ROW_NUM)[1], turn=pi / 2 * side), "#F2D891")

        box(-1.5 * PITCH, ROW_SP, 4 * PITCH - .006, CL + .008)
        text("BONUS", 30, DIM, *at(-1.5 * PITCH, ROW_SP), font=SERIF, angle=angle)
        for slot, labels in ((2, ("SECOND", "CHANCE")), (3, ("ACTION",))):
            box(slot * PITCH, ROW_SP, CW + .008, CL + .008)
            for k, word in enumerate(labels):
                dy = (len(labels) - 1) * .014 - k * .028
                text(word, 17, DIM, *at(slot * PITCH, ROW_SP + dy), font=SERIF, angle=angle)

        line(circle(BET_R * PX, *at(0, BET_Y)), 7, LINE)
        line(circle((BET_R - .014) * PX, *at(0, BET_Y)), 2.5, LINE)
        text("BET", 34, LINE, *at(0, BET_Y - BET_R - .032), font=SERIF, angle=angle, bold=.4)
        for s in (-1, 1):
            line([at(s * (BET_R + .02), BET_Y), at(s * .42, BET_Y)], 2.5, LINE, False)
            poly(star(15, 7, cx=at(s * .44, BET_Y)[0], cy=at(s * .44, BET_Y)[1]), LINE)
        text(f"PLAYER {seat + 1}", 30, DIM, *at(0, -.89), font=SERIF, angle=angle)

    for x, label in ((-.19, "DECK"), (.19, "DISCARD")):
        line(chamfer((CW + .03) * PX, (CL + .03) * PX, 22, x * PX, 0), 4, LINE)
        text(label, 24, DIM, x * PX, 0, font=SERIF)
    for side in (1, -1):
        cx = -1.02 * side
        text(GAME_NAME, 62, LINE, cx * PX, 0, font=SERIF, angle=0 if side > 0 else pi, bold=.4)
        for dx in (-.4, .4):
            poly(star(26, 11, cx=(cx + dx) * PX, cy=0), LINE)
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
    rgb_ = np.array([.13, .055, .028]) + t * np.array([.15, .085, .04])
    img = bpy.data.images.new("walnut", w, h, alpha=True)
    img.pixels.foreach_set(np.dstack([rgb_, np.ones((h, w))]).astype(np.float32).ravel())
    img.filepath_raw = str(REVIEW / "walnut.png"); img.file_format = "PNG"; img.save()


# ---------- 3D ----------
def outline(offset=0.0, count=160):
    pts = []
    for i in range(count):
        t = 2 * pi * i / count
        pts.append((copysign(abs(cos(t)) ** (2 / N), cos(t)) * (A + offset),
                    copysign(abs(sin(t)) ** (2 / N), sin(t)) * (B + offset)))
    return pts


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
    for r in range(len(profile) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((r * n + j, (r + 1) * n + j, (r + 1) * n + k, r * n + k))
            u0, u1 = j / n * 8, (j + 1) / n * 8
            v0, v1 = r / (len(profile) - 1), (r + 1) / (len(profile) - 1)
            uvs.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
    if cap_bottom:
        faces.append(tuple(range((len(profile) - 1) * n, len(profile) * n))[::-1])
        uvs.append([(0, 0)] * n)
    o = obj(name, verts, faces, [material], uvs=uvs, smooth=True)
    o.data.set_sharp_from_angle(angle=pi / 4)
    return o


def box(name, size, pos, material, bevel=.006, rot=0.0):
    w, d, h = (s / 2 for s in size)
    v = [(x, y, z) for z in (-h, h) for y in (-d, d) for x in (-w, w)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    o = obj(name, v, f, [material], uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]] * 6)
    o.location, o.rotation_euler.z = pos, rot
    if bevel:
        mod = o.modifiers.new("b", "BEVEL")
        mod.width, mod.segments = bevel, 3
    return o


def card_mesh(face, pos=(0, 0, 0), rot=0.0, name="PlayingCard", w=CW, length=CL, thick=CT):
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
    front = mat("CardFront", image=FACE / f"{face}.png", rough=.62)
    back = mat("CardBack", image=FACE / "back.png", rough=.55)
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
    sweep("TrimInner", [(-.004, 0), (0, .012), (.014, .012), (.018, 0)], brass)
    arm = [(.018 + .075 - .075 * cos(a), .012 + .05 * sin(a)) for a in (pi * i / 14 for i in range(15))]
    sweep("Armrest", arm, leather)
    sweep("TrimOuter", [(.168, .012), (.172, .022), (.186, .022), (.19, .008)], brass)
    sweep("Apron", [(.19, .008), (.215, -.012), (.212, -.04), (.19, -.06), (.185, -.15), (.15, -.17)], walnut, True)
    sweep("ApronInlay", [(.1868, -.112), (.1895, -.116), (.1868, -.12)], brass)
    for x in (-1.15, 1.15):
        box("Column", (.3, .42, .5), (x, 0, -.42), walnut, .06)
        box("Collar", (.34, .46, .025), (x, 0, -.2), brass, .008)
        box("Foot", (.52, .9, .07), (x, 0, -.7), walnut, .03)
    # 山札の受け(シュー)と捨て札の受け
    for x, name in ((-.19, "Shoe"), (.19, "DiscardTray")):
        box(f"{name}Base", (CW + .022, CL + .022, .008), (x, 0, .004), walnut, .003)
        for s in (-1, 1):
            box(f"{name}Side", (.007, CL + .022, .05 if name == "Shoe" else .024),
                (x + s * (CW / 2 + .0075), 0, .029 if name == "Shoe" else .016), walnut, .003)
        box(f"{name}Stop", (CW + .022, .007, .034 if name == "Shoe" else .024),
            (x, CL / 2 + .0075, .021 if name == "Shoe" else .016), brass, .002)


def chips(x, y, count, tone=0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(CHIP))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
    dia = max(p.x for p in pts) - min(p.x for p in pts)
    tall = max(p.z for p in pts) - min(p.z for p in pts)
    low = min(p.z for p in pts)
    s = .082 / dia
    root = bpy.data.objects.new("chip", None); bpy.context.collection.objects.link(root)
    for o in new:
        if o.parent is None:
            o.parent = root
    for i in range(count):
        r = root if i == 0 else root.copy()
        if i:
            bpy.context.collection.objects.link(r)
            for o in new:
                c = o.copy(); bpy.context.collection.objects.link(c)
                if o.parent == root:
                    c.parent = r
        r.scale = (s, s, s)
        r.location = (x + .0012 * sin(i * 2.3), y + .0012 * cos(i * 1.7), i * tall * s - low * s + .0005)
        r.rotation_euler.z = i * .7


def demo():
    """見本の盤面:下中央の席が遊んでいる途中。"""
    def num(seat_x, side, i, face):
        card_mesh(face, ((seat_x + (i - 3) * PITCH * side), ROW_NUM * side, .0006), 0 if side > 0 else pi)
    for i, face in enumerate(["n03", "n12", "n07", "n10", "n05"]):
        num(0, 1, i, face)
    for k, face in enumerate(["plus04", "times2"]):
        card_mesh(face, ((-2.5 + 1.0 * k) * PITCH, ROW_SP, .0008 + .0016 * k))
    card_mesh("second", (2 * PITCH, ROW_SP, .0006))
    for seat_x, side, faces in ((-1.1, 1, ["n09", "n04"]), (1.1, 1, ["n11", "n01", "n08"]),
                                (-1.1, -1, ["n06", "n02"]), (0, -1, ["n12"]), (1.1, -1, ["n13", "n00", "n05", "n09"])):
        for i, face in enumerate(faces):
            num(seat_x, side, i, face)
    card_mesh("freeze", (1.1 + 3 * PITCH, ROW_SP, .0006))
    card_mesh("three", (-1.1 - 3 * PITCH, -ROW_SP, .0006), pi)
    for i in range(16):
        card_mesh("back", (-.19, .001 * sin(i), .0085 + i * .0021), thick=.0019)
    for i in range(4):
        card_mesh("back", (.19, .002 * cos(i * 2), .0085 + i * .0021), .05 * sin(i * 3), thick=.0019)
    for side in (1, -1):
        for n, x in enumerate(SEATS_X):
            chips(x * side, BET_Y * side, (5, 8, 3)[(n + (side < 0)) % 3])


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


def shot(name, pos, target, lens=50, ortho=None, size=(1920, 1080)):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    if ortho:
        cam.type, cam.ortho_scale = "ORTHO", ortho
    o = bpy.data.objects.new(name, cam); scene.collection.objects.link(o)
    o.location = pos
    o.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = str(REVIEW / f"{name}.png")
    bpy.ops.render.render(write_still=True)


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
        shot("board-top", (0, 0, 5), (0, 0, 0), ortho=4.45, size=(1920, 1200))
        shot("table-angle", (0, -3.5, 2.75), (0, -.08, -.14), lens=46)
        shot("seat-close", (0, -1.72, 1.12), (0, -.40, 0), lens=44)
    reset()
    card_mesh("n07", name="PlayingCard", w=.063, length=.088, thick=.00059)
    bpy.ops.export_scene.gltf(filepath=str(OUT / "card.glb"), export_format="GLB")
