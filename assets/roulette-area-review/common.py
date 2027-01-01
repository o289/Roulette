"""3案で共通の部品。形の部品は GRAND SEVEN の部屋(room.py)を再利用し、実物の卓を置いて撮る。
座標は画面(three.js)の値: x 右、y 高さ、z 手前。"""
import importlib.util, json, sys
from math import cos, sin, pi, tau, hypot, radians, tan
from pathlib import Path
import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("room", REPO / "scripts/grand-seven-model/room.py")
R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)
R.FLOOR = -.8                      # ルーレット卓の脚の下端
R.front = lambda z: 1 - .35 * R.smooth(.9, 2.3, z)
FLOOR = R.FLOOR
TILT, DIST, FOV = 30, 5.75, 26.99   # GRAND SEVEN の全体視点と同じ傾きと画角
TARGET = (0, -.05, .02)

def B(p): return Vector((p[0], -p[2], p[1]))

def grid(section, x0, x1, z0, z1, nx, nz, color, height=lambda x, z: FLOOR):
    for i in range(nx):
        for j in range(nz):
            pts = [(x0 + (x1 - x0) * a / nx, 0, z0 + (z1 - z0) * b / nz)
                   for a, b in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))]
            pts = [(x, height(x, z), z) for x, _, z in pts]
            R.face(section, pts, [color(p[0], p[2]) for p in pts])

def stage(section, rx, rz, color, rings=40, sides=192, y=FLOOR):
    """楕円の舞台。color(x, z, r, a): r は中心0〜縁1。"""
    def at(r, i): return (rx * r * cos(tau * i / sides), y, rz * r * sin(tau * i / sides))
    for k in range(rings):
        r0, r1 = k / rings, (k + 1) / rings
        for i in range(sides):
            pts = [at(r0, i), at(r0, i + 1), at(r1, i + 1), at(r1, i)]
            if k == 0: pts = pts[1:]
            mid = ((r0 + r1) / 2, tau * (i + .5) / sides)
            R.face(section, pts, [color(p[0], p[2], *mid) for p in pts])

def table_shadow(x, z, color):
    s = .8 * max(0, 1 - hypot(x / 2.0, z / 1.25))
    return R.scale(color, (1 - s) * R.front(z))

def emit_sections():
    R.OUT = OUT / "_area.glb"
    R.export()                     # 空の場面にして、舞台の形を作り GLB に出す

def load(path, offset=(0, 0, 0)):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None: o.location += B(offset)
    return new

def board_print():
    """盤の印字はゲームでは実行時に描くので、ここでは見本として簡単に描く。"""
    def mat(name, rgb):
        m = bpy.data.materials.new(name); m.use_nodes = True
        s = m.node_tree.nodes.get("Principled BSDF")
        s.inputs["Base Color"].default_value = (*[R.linear(v) for v in rgb], 1)
        s.inputs["Roughness"].default_value = .8
        return m
    red, black, green, white = (mat("r", (142, 26, 30)), mat("k", (18, 18, 18)),
                                mat("g", (20, 110, 62)), mat("w", (228, 218, 190)))
    def cell(cx, cz, w, d, m, text=None, size=.04):
        for ww, dd, mm, h in ((w, d, white, .0022), (w - .006, d - .006, m, .003)):
            bpy.ops.mesh.primitive_plane_add(size=1, location=B((cx, h, cz)))
            o = bpy.context.object; o.scale = (ww, dd, 1); o.data.materials.append(mm)
        if text:
            c = bpy.data.curves.new("t", "FONT"); c.body = text; c.size = size
            c.align_x, c.align_y = "CENTER", "CENTER"; c.materials.append(white)
            o = bpy.data.objects.new("t", c); o.location = B((cx, .004, cz))
            bpy.context.collection.objects.link(o)
    reds = {1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}
    left, w, d, top = -.24, .103, .125, -.25
    cell(left - .05, top + d, .095, d * 3, green, "0")
    for n in range(1, 37):
        col, row = (n - 1) // 3, 2 - (n - 1) % 3
        cell(left + w * (col + .5), top + d * (row + .0), w, d, red if n in reds else black, str(n))
    felt = mat("f", (13, 82, 52))
    for i, t in enumerate(("1st 12", "2nd 12", "3rd 12")):
        cell(left + w * (2 + 4 * i), top + d * 2.85, w * 4, .09, felt, t, .035)
    for i, t in enumerate(("1-18", "EVEN", "RED", "BLACK", "ODD", "19-36")):
        cell(left + w * (1 + 2 * i), top + d * 2.85 + .09, w * 2, .09, felt, t, .032)

def render(name, sky, samples=48, scale=100):
    emit_sections()
    area = load(OUT / "_area.glb")
    for o in area:
        o.visible_shadow = False
    table = load(REPO / "public/table/casino-table.glb")
    for o in table:
        if o.name.startswith("Dealer_Tray"): o.hide_render = True
    load(REPO / "public/table/dealer-tray.glb")
    load(REPO / "public/roulette/roulette-wheel.glb", (-.85, 0, 0))
    board_print()
    scene = bpy.context.scene
    world = bpy.data.worlds.new("sky"); scene.world = world; world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    back = nodes["Background"]
    # 撮る背景の色は sky、卓を照らす環境光は暖かい弱い光。
    ambient = nodes.new("ShaderNodeBackground"); ambient.inputs[0].default_value = (.22, .2, .19, 1)
    back.inputs[0].default_value = (*[R.linear(v) for v in sky], 1)
    path = nodes.new("ShaderNodeLightPath"); mix = nodes.new("ShaderNodeMixShader")
    links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
    links.new(ambient.outputs[0], mix.inputs[1]); links.new(back.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes["World Output"].inputs["Surface"])
    for rgb, energy, direction in (((1, .84, .62), 3.4, (-2.6, 3.5, 1.8)), ((.65, .74, .9), 1.3, (2.5, 2.2, -2))):
        light = bpy.data.lights.new("sun", "SUN"); light.energy = energy; light.color = rgb; light.angle = .2
        o = bpy.data.objects.new("sun", light); scene.collection.objects.link(o)
        o.rotation_euler = (-B(direction)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.cameras.new("cam"); cam.sensor_fit = "VERTICAL"; cam.angle_y = radians(FOV)
    o = bpy.data.objects.new("cam", cam); scene.collection.objects.link(o); scene.camera = o
    t = radians(TILT)
    o.location = B((TARGET[0], TARGET[1] + DIST * cos(t), TARGET[2] + DIST * sin(t)))
    o.rotation_euler = (B(TARGET) - o.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"; scene.cycles.samples = samples; scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    scene.render.resolution_percentage = scale
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = str(OUT / f"{name}.png")
    bpy.ops.render.render(write_still=True)

# ---------- 3案で共通の形 ----------
GOLD, GOLD_DARK, GOLD_LIGHT = R.GOLD, R.GOLD_DARK, R.GOLD_LIGHT

def dome(section, x, y, z, rx, ry, rz, top, low, sides=20, steps=6, lumpy=0.0):
    """y は床からの高さ。下の色 low から上の色 top へ。"""
    def at(k, i):
        v = (pi / 2) * k / steps; a = -tau * (i % sides) / sides
        g = 1 + lumpy * sin(3 * a + x * 7) * cos(2 * v + z * 5) if k < steps else 1
        return (x + rx * cos(v) * cos(a) * g, FLOOR + y + ry * sin(v) * g, z + rz * cos(v) * sin(a) * g)
    def col(k, i):
        t = (k / steps) ** .8
        light = .9 + .18 * max(0, -cos(tau * i / sides))
        return R.scale(R.mix(low, top, t), light)
    for k in range(steps):
        for i in range(sides):
            ids = [(k, i), (k, i + 1), (k + 1, i + 1), (k + 1, i)]
            if k == steps - 1: ids = ids[:3]     # てっぺんは三角形
            R.face(section, [at(*v) for v in ids], [col(*v) for v in ids])

def ribbon(section, points, width, color, up=(0, 1, 0)):
    """折れ線にそった帯。"""
    for p, q in zip(points, points[1:]):
        d = Vector(q) - Vector(p)
        side = d.cross(Vector(up)).normalized() * width / 2
        R.face(section, [tuple(Vector(p) - side), tuple(Vector(p) + side),
                         tuple(Vector(q) + side), tuple(Vector(q) - side)], color)

def ring3d(section, center, radius, u, v, width, color, count=72):
    """空中の輪(u, v は輪の面の2方向)。細い四角柱でつなぐ。"""
    c, u, v = Vector(center), Vector(u).normalized(), Vector(v).normalized()
    n = u.cross(v)
    def corners(i):
        a = tau * i / count; d = u * cos(a) + v * sin(a)
        return [c + d * (radius + s * width) + n * (t * width) for s, t in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    for i in range(count):
        a, b = corners(i), corners(i + 1)
        for k, shade in enumerate((1.15, .85, .65, .95)):
            j = (k + 1) % 4
            glint = shade * (.85 + .35 * max(0, cos(2 * tau * i / count + 1)) ** 4)
            R.face(section, [tuple(a[k]), tuple(a[j]), tuple(b[j]), tuple(b[k])], R.scale(color, glint))

def inlay(section, x, z, radii, y, color, turn=0.0, shade=True):
    """床の象眼。radii を順に回って星形や多角形を作る。中心から扇形に分け、影に合わせて色を付ける。"""
    n = len(radii)
    pts = [(x + r * cos(turn + tau * i / n), y, z + r * sin(turn + tau * i / n)) for i, r in enumerate(radii)]
    tint = (lambda p: table_shadow(p[0], p[2], color)) if shade else (lambda p: color)
    for i in range(n):
        a, b, c = (x, y, z), pts[i], pts[(i + 1) % n]
        mid = lambda p, q: tuple((s + t) / 2 for s, t in zip(p, q))
        for tri in ((a, mid(a, b), mid(a, c)), (mid(a, b), b, mid(b, c)),
                    (mid(a, c), mid(b, c), c), (mid(a, b), mid(b, c), mid(a, c))):
            R.face(section, list(tri), [tint(p) for p in tri])
def line(section, p, q, width, color, y, steps=24):
    pts = [(p[0] + (q[0] - p[0]) * i / steps, y, p[1] + (q[1] - p[1]) * i / steps) for i in range(steps + 1)]
    for a, b in zip(pts, pts[1:]):
        ribbon(section, [a, b], width, table_shadow((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, color))
