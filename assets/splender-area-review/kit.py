"""SPLENDER の部屋の3案で共通の部品(砂の地面、レンガの土台、露店など)。"""
import sys, shutil, struct, json
from pathlib import Path
from math import cos, sin, pi, tau, hypot, radians
sys.dont_write_bytecode = True
BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE / "roulette-area-review"))
import light as L
from light import C, R, FLOOR, P, prism, poly
from common import B, load, emit_sections, GOLD, GOLD_DARK, dome, ribbon
import bpy
from mathutils import Vector
OUT = Path(__file__).resolve().parent; C.OUT = OUT
rng = R.Random(7)
GROUND = -.16                     # 砂の高さ(土台の上面からの差)
SAND = (212, 172, 112)
BRICK = ((198, 156, 102), (184, 140, 90), (210, 170, 116), (172, 130, 84))

def tone(c, t):
    """時間帯の色合いを掛ける。t は (R,G,B) の倍率。"""
    return tuple(min(255, int(v * k)) for v, k in zip(c, t))

def rot(x, z, a, dx, dz):
    return (x + dx * cos(a) - dz * sin(a), z + dx * sin(a) + dz * cos(a))

def box(sec, x, z, w, d, h0, h1, color, a=0.0, top=None):
    """底のない箱(三角形10個)。"""
    c = [rot(x, z, a, dx * w / 2, dz * d / 2) for dx, dz in ((-1, -1), (-1, 1), (1, 1), (1, -1))]
    R.face(sec, [P(px, pz, h1) for px, pz in c], top or color)
    for i in range(4):
        (ax, az), (bx, bz) = c[i], c[(i + 1) % 4]
        k = .62 + .28 * (i == 1) + .12 * (i == 0)
        R.face(sec, [P(ax, az, h1), P(ax, az, h0), P(bx, bz, h0), P(bx, bz, h1)], R.scale(color, k))

def sand(light, nx=84, nz=56, x0=-6.5, x1=6.5, z0=-4.6, z1=2.6, path=None):
    """風の模様がある砂。light(x,z) は (R,G,B) の倍率。"""
    def h(x, z): return GROUND + .018 * sin(3.1 * x + 1.7 * sin(1.9 * z)) + .012 * sin(5 * z + x)
    def col(x, z):
        s = .93 + .07 * sin(9 * z + 2.6 * sin(1.3 * x)) + .045 * sin(2.3 * x - 1.1 * z) + rng.uniform(-.006, .006)
        c = R.scale(SAND, s)
        if path: c = path(x, z, c)
        return tone(c, light(x, z))
    for i in range(nx):
        for j in range(nz):
            q = [(x0 + (x1 - x0) * a / nx, z0 + (z1 - z0) * b / nz) for a, b in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))]
            R.face("Floor", [P(x, z, h(x, z)) for x, z in q], [col(x, z) for x, z in q])

def contact(x, z, color):
    """卓の下の影を色に焼き込む。"""
    d = max(abs(x - .1) / 2.75, abs(z) / 1.15)
    return R.scale(color, .52 + .48 * R.smooth(.55, 1.15, d))

def brick(x, z, w, d, h1, light, a=0.0, h0=GROUND - .03, sec="Stage"):
    c = R.scale(rng.choice(BRICK), rng.uniform(.93, 1.05))
    box(sec, x, z, w, d, h0, h1, tone(c, light(x, z)), a, top=tone(contact(x, z, c), light(x, z)))

def awning(x, z, a, w, d, h, c1, c2, light, stripes=7):
    """縞の布の屋根。奥が高く、手前に垂れ飾りが付く。"""
    for i in range(stripes):
        u0, u1 = -w / 2 + w * i / stripes, -w / 2 + w * (i + 1) / stripes
        col = tone(c1 if i % 2 == 0 else c2, light(x, z))
        bk0, bk1 = rot(x, z, a, u0, -d / 2), rot(x, z, a, u1, -d / 2)
        fr0, fr1 = rot(x, z, a, u0, d / 2), rot(x, z, a, u1, d / 2)
        R.face("Stall", [P(*bk0, h + .18), P(*fr0, h), P(*fr1, h), P(*bk1, h + .18)], col)
        mid = rot(x, z, a, (u0 + u1) / 2, d / 2)
        R.face("Stall", [P(*fr0, h), P(*mid, h - .11), P(*fr1, h)], R.scale(col, .82))

def heap(x, z, r, h, y, color, n=8):
    prism("Goods", x, z, r, 0, y, y + h, color, n, cap=False)

def jar(x, z, s, color, light, y=GROUND):
    c = tone(color, light(x, z))
    for r0, r1, a, b in ((.07, .14, 0, .1), (.14, .11, .1, .22), (.11, .045, .22, .28), (.045, .065, .28, .33)):
        prism("Goods", x, z, r0 * s, r1 * s, y + a * s, y + b * s, c, 8, cap=False)
    R.face("Goods", [P(x + .055 * s * cos(tau * i / 8), z + .055 * s * sin(tau * i / 8), y + .325 * s) for i in range(8)], R.scale(c, .3))

def sack(x, z, spice, light, s=1.0):
    prism("Goods", x, z, .12 * s, .14 * s, GROUND, GROUND + .16 * s, tone((150, 112, 72), light(x, z)), 8, cap=False)
    heap(x, z, .135 * s, .12 * s, GROUND + .16 * s, tone(spice, light(x, z)))

def rug(x, z, a, w, d, c1, c2, c3, light, y=GROUND + .035):
    def quad(ww, dd, c, h):
        R.face("Rug", [P(*rot(x, z, a, dx * ww / 2, dz * dd / 2), h) for dx, dz in ((-1, -1), (-1, 1), (1, 1), (1, -1))], tone(c, light(x, z)))
    quad(w, d, c1, y); quad(w * .84, d * .78, c2, y + .002); quad(w * .74, d * .66, c1, y + .004)
    for k in (-.24, 0, .24):
        s = .2 if k == 0 else .11
        R.face("Rug", [P(*rot(x, z, a, dx, dz), y + .006) for dx, dz in ((k * w - s * w / 2, 0), (k * w, s * d * 1.4), (k * w + s * w / 2, 0), (k * w, -s * d * 1.4))], tone(c3, light(x, z)))
    for i in range(int(d / .07)):   # 両端の房
        v = -d / 2 + .035 + .07 * i
        for side in (-1, 1):
            R.face("Rug", [P(*rot(x, z, a, side * w / 2, v), y), P(*rot(x, z, a, side * (w / 2 + .09), v + .012), y), P(*rot(x, z, a, side * w / 2, v + .025), y)], tone(c3, light(x, z)))

SPICES = ((196, 60, 40), (226, 160, 36), (112, 128, 52), (150, 80, 40), (214, 106, 40), (120, 50, 90))

def stall(x, z, a, c1, c2, light, kind="spice", w=1.15, d=.7, h=.72):
    wood = tone((112, 74, 44), light(x, z))
    for dx, dz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        prism("Stall", *rot(x, z, a, dx * w * .47, dz * d * .45), .025, .025, GROUND, h + (.18 if dz < 0 else 0), wood, 4, cap=False)
    box("Stall", *rot(x, z, a, 0, d * .22), w * .9, d * .5, GROUND, .13, wood, a)
    for i in range(5):
        gx, gz = rot(x, z, a, -w * .34 + w * .17 * i, d * .42)
        y = .13
        if kind == "spice":
            prism("Goods", gx, gz, .08, .095, y, y + .05, tone((170, 122, 76), light(x, z)), 8, cap=False)
            heap(gx, gz, .09, .11, y + .05, tone(SPICES[(i + int(x * 3)) % 6], light(x, z)))
        elif kind == "pot":
            jar(gx, gz, .5 + .12 * (i % 2), ((186, 104, 62), (60, 122, 140), (206, 170, 110))[i % 3], light, y)
        else:   # 巻いた布
            box("Goods", gx, gz, .14, .24, y, y + .09, tone(SPICES[(i * 5 + 1) % 6], light(x, z)), a)
    awning(x, z, a, w, d * 1.05, h, c1, c2, light)

def lantern(x, z, h, s=1.0, color=(255, 176, 60)):
    prism("Lamp", x, z, .03 * s, .065 * s, h, h + .07 * s, color, 6, cap=False, glow=(255, 226, 140))
    prism("Lamp", x, z, .065 * s, 0, h + .07 * s, h + .14 * s, (255, 226, 140), 6, glow=color)
    prism("Lamp", x, z, .02 * s, .02 * s, h - .02 * s, h, GOLD_DARK, 6)

def pool(x, z, r, h, color, base):
    """灯りに照らされた地面の色。中心が color、縁が base。"""
    for i in range(14):
        a, b = tau * i / 14, tau * (i + 1) / 14
        R.face("Lamp", [P(x, z, h), P(x + r * cos(b), z + r * sin(b), h), P(x + r * cos(a), z + r * sin(a), h)], [color, base, base])

def palm(x, z, h, light, lean=.15):
    c = tone((134, 94, 56), light(x, z))
    for i in range(6):
        t = i / 6
        prism("Tree", x + lean * t * t, z, .055 - .02 * t, .045 - .02 * t, GROUND + h * t, GROUND + h * (t + 1 / 6), R.scale(c, .9 + .2 * (i % 2)), 6, cap=False)
    tx, ty = x + lean, GROUND + h
    for k in range(8):
        a = tau * k / 8 + .3
        g = tone((74, 128, 60) if k % 2 else (96, 150, 66), light(x, z))
        p1 = (tx + .25 * cos(a), z + .25 * sin(a), ty + .07); p2 = (tx + .6 * cos(a), z + .6 * sin(a), ty - .16)
        n = (-sin(a) * .09, cos(a) * .09)
        R.face("Tree", [P(tx, z, ty), P(p1[0] + n[0], p1[1] + n[1], p1[2]), P(p1[0] - n[0], p1[1] - n[1], p1[2])], g)
        R.face("Tree", [P(p1[0] - n[0], p1[1] - n[1], p1[2]), P(p1[0] + n[0], p1[1] + n[1], p1[2]), P(p2[0], p2[1], p2[2])], R.scale(g, .85))

def camel(x, z, a, light, cloth=(166, 50, 44), s=1.0):
    c = tone((178, 128, 74), light(x, z))
    def at(dx, dz): return rot(x, z, a, dx * s, dz * s)
    for dx in (-.2, .2):
        for dz in (-.08, .08):
            prism("Camel", *at(dx, dz), .025 * s, .04 * s, GROUND, GROUND + .38 * s, c, 5, cap=False)
    box("Camel", *at(0, 0), .56 * s, .24 * s, GROUND + .36 * s, GROUND + .58 * s, c, a)
    for dx in (-.14, .13):
        prism("Camel", *at(dx, 0), .13 * s, .03 * s, GROUND + .58 * s, GROUND + .74 * s, c, 6)
    box("Camel", *at(0, 0), .22 * s, .27 * s, GROUND + .44 * s, GROUND + .61 * s, tone(cloth, light(x, z)), a)
    lo = [(*at(dx, dz), GROUND + h * s) for dx, dz, h in ((.22, -.06, .44), (.3, -.05, .42), (.3, .05, .42), (.22, .06, .44))]
    hi = [(*at(dx, dz), GROUND + h * s) for dx, dz, h in ((.44, -.045, .82), (.53, -.04, .78), (.53, .04, .78), (.44, .045, .82))]
    for i in range(4):
        j = (i + 1) % 4
        flat("Camel", [lo[i], hi[i], hi[j], lo[j]], R.scale(c, .75 + .1 * i))
    box("Camel", *at(.52, 0), .2 * s, .11 * s, GROUND + .73 * s, GROUND + .84 * s, c, a)

def flat(sec, pts, color):
    R.face(sec, [P(x, z, h) for x, z, h in pts], color)

# ---------- 実物の卓を置いて撮る ----------
def mat(name, rgb, rough=.6, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    s = m.node_tree.nodes.get("Principled BSDF")
    s.inputs["Base Color"].default_value = (*[R.linear(v) for v in rgb], 1)
    s.inputs["Roughness"].default_value = rough; s.inputs["Metallic"].default_value = metal
    return m

def slab(x, z, w, d, y, h, m, sides=4, turn=pi / 4):
    r = .5 * (2 ** .5 if sides == 4 else 1)
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=r, depth=h, location=B((x, y + h / 2, z)))
    o = bpy.context.object
    if sides == 4:
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=False)
        from mathutils import Matrix
        o.data.transform(Matrix.Rotation(turn, 4, "Z"))
    o.scale = (w, d, 1); o.data.materials.append(m)

def samples_on_table():
    """カード、貴族、宝石、ベット盤は実行時に描くので、見本を置く。"""
    gold, ivory, felt = mat("gd", (205, 165, 80), .35, .8), mat("iv", (226, 214, 186)), mat("ft", (16, 66, 46), .9)
    gems = [mat(f"g{i}", c, .15, .3) for i, c in enumerate(((235, 240, 250), (30, 70, 190), (20, 140, 80), (180, 24, 40), (40, 36, 44), (215, 170, 60)))]
    for row, (z, n) in enumerate(((.535, 6), (.313, 5), (.091, 4))):
        for i in range(n):
            x = 1.17 + .176 * i
            slab(x, z, .13, .18, .002, .004, ivory); slab(x, z, .11, .12, .006, .002, gems[(i + row * 2) % 5])
        slab(1.025, z, .12, .18, .002, .03 - .006 * row, mat(f"dk{row}", ((40, 110, 70), (190, 150, 60), (50, 70, 150))[row]))
    for i in range(7): slab(1.025 + .212 * i, -.155, .17, .17, .002, .012, gold)
    for i in range(6):
        x = 1.8 if i == 5 else 1.37 + .0746 * i
        for k in range(6): slab(x, -.59 + .032 * k, .062, .028, .012, .06, gems[i], 20)
    red, black, green, line = mat("rd", (142, 26, 30)), mat("bk", (20, 20, 20)), mat("gn", (20, 112, 66)), mat("ln", (220, 200, 140))
    reds = {1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}
    for n in range(1, 37):
        col, r = (n - 1) // 3, 2 - (n - 1) % 3
        x, z = -.52 + .09 * col, -.17 + .12 * r
        slab(x, z, .09, .12, .001, .002, line); slab(x, z, .082, .112, .002, .002, red if n in reds else black)
    slab(-.61, -.05, .075, .36, .002, .002, green)

def render(name, light_rgb, fill_rgb, ambient, sun=2.6, samples=40):
    L.regroup(); emit_sections()
    area = load(OUT / "_area.glb")
    for o in area: o.visible_shadow = False
    glb = OUT / f"{name}.glb"; shutil.copy(OUT / "_area.glb", glb)
    b = glb.read_bytes(); g = json.loads(b[20:20 + struct.unpack_from("<I", b, 12)[0]])
    prims = [p for m in g["meshes"] for p in m["primitives"]]
    tris = sum(g["accessors"][p["indices"]]["count"] // 3 for p in prims)
    stats = f"STATS {name}: tris={tris} MB={len(b)/1e6:.2f} draws={len(prims)} materials={len(g['materials'])}"
    (OUT / "_area.glb").unlink()
    table = load(C.REPO / "public/splender-roulette/table.glb")
    colors = {"SplenderWalnut": ((86, 40, 24), .4, 0), "SplenderMarble": ((24, 20, 20), .3, .05), "SplenderFelt": ((16, 68, 47), .9, 0)}
    for o in table:
        for s in getattr(o, "material_slots", []):
            key = s.material.name.split(".")[0]
            if key in colors:
                rgb, rough, metal = colors[key]; s.material = mat(key + "_p", rgb, rough, metal)
    load(C.REPO / "public/table/dealer-tray.glb", (0, 0, -.06))
    load(C.REPO / "public/roulette/roulette-wheel-jewelry.glb", (-1.67, .074, .1))
    samples_on_table()
    scene = bpy.context.scene
    world = bpy.data.worlds.new("sky"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*ambient, 1)
    for rgb, energy, direction in ((light_rgb, sun, (-2.6, 3.5, 1.8)), (fill_rgb, 1.0, (2.5, 2.2, -2))):
        lamp = bpy.data.lights.new("sun", "SUN"); lamp.energy = energy; lamp.color = rgb; lamp.angle = .2
        o = bpy.data.objects.new("sun", lamp); scene.collection.objects.link(o)
        o.rotation_euler = (-B(direction)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.cameras.new("cam"); cam.sensor_fit = "VERTICAL"
    o = bpy.data.objects.new("cam", cam); scene.collection.objects.link(o); scene.camera = o
    scene.render.engine = "CYCLES"; scene.cycles.samples = samples; scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    def shot(suffix, dist, tilt, target, fov, res):
        t = radians(tilt); cam.angle_y = radians(fov)
        o.location = B((target[0], target[1] + dist * cos(t), target[2] + dist * sin(t)))
        o.rotation_euler = (B(target) - o.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.resolution_x, scene.render.resolution_y = res
        scene.render.filepath = str(OUT / f"{name}{suffix}.png"); bpy.ops.render.render(write_still=True)
    shot("", 8.8, 30, (.1, -.05, -.12), 26.99, (1600, 900))
    shot("_overview", 12.5, 44, (0, -.4, -.7), 30, (1280, 720))
    print(stats)
