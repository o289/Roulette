"""Flat 2D drawing with bpy, used to bake card and felt textures."""
from math import cos, pi, sin
from pathlib import Path
import bpy

FONTS = Path(__file__).resolve().parent / "fonts"
# 文字の大きさ 1 で作った文字の、1em にあたる長さ
EM = {"CormorantSC-Bold.ttf": .819, "AbrilFatface-Regular.ttf": .741}
_mats, _z = {}, [0.0]


def rgb(code):
    def lin(v):
        v /= 255
        return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
    return tuple(lin(int(code[i:i + 2], 16)) for i in (1, 3, 5))


def ink(code):
    if code not in _mats:
        m = bpy.data.materials.new("ink" + code)
        m.use_nodes = True
        nodes = m.node_tree.nodes
        nodes.clear()
        e = nodes.new("ShaderNodeEmission")
        e.inputs[0].default_value = (*rgb(code), 1)
        out = nodes.new("ShaderNodeOutputMaterial")
        m.node_tree.links.new(e.outputs[0], out.inputs[0])
        _mats[code] = m
    return _mats[code]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    _z[0] = 0.0


def _link(name, data, material):
    _z[0] += .001
    o = bpy.data.objects.new(name, data)
    data.materials.clear()
    data.materials.append(material)
    o.location.z = _z[0]
    bpy.context.collection.objects.link(o)
    return o


def poly(points, color):
    mesh = bpy.data.meshes.new("poly")
    mesh.from_pydata([(x, y, 0) for x, y in points], [], [tuple(range(len(points)))])
    return _link("poly", mesh, ink(color))


def line(points, width, color, closed=True):
    """Mitred stroke along a path."""
    n, h = len(points), width / 2
    left, right = [], []
    for i, (x, y) in enumerate(points):
        def unit(a, b):
            dx, dy = b[0] - a[0], b[1] - a[1]
            d = (dx * dx + dy * dy) ** .5 or 1
            return -dy / d, dx / d
        a = unit(points[i - 1], points[i]) if closed or i else unit(points[i], points[i + 1])
        b = unit(points[i], points[(i + 1) % n]) if closed or i < n - 1 else a
        mx, my = a[0] + b[0], a[1] + b[1]
        k = h / max((mx * a[0] + my * a[1]), .25)
        left.append((x + mx * k, y + my * k))
        right.append((x - mx * k, y - my * k))
    count = n if closed else n - 1
    verts = [(x, y, 0) for x, y in left + right]
    faces = [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(count)]
    mesh = bpy.data.meshes.new("line")
    mesh.from_pydata(verts, [], faces)
    return _link("line", mesh, ink(color))


def chamfer(w, h, c, cx=0, cy=0):
    """Rectangle with stepped art-deco corners."""
    x, y = w / 2, h / 2
    q = [(x, y - c), (x - c / 2, y - c), (x - c / 2, y - c / 2), (x - c, y - c / 2), (x - c, y)]
    pts = q + [(-a, b) for a, b in reversed(q)] + [(-a, -b) for a, b in q] + [(a, -b) for a, b in reversed(q)]
    return [(cx + a, cy + b) for a, b in pts]


def circle(r, cx=0, cy=0, n=72, start=0.0, end=2 * pi):
    return [(cx + r * cos(start + (end - start) * i / n), cy + r * sin(start + (end - start) * i / n))
            for i in range(n if end - start >= 2 * pi else n + 1)]


def star(outer, inner, points=7, cx=0, cy=0):
    return [(cx + (outer if i % 2 == 0 else inner) * cos(pi / 2 + i * pi / points),
             cy + (outer if i % 2 == 0 else inner) * sin(pi / 2 + i * pi / points))
            for i in range(points * 2)]


def text(value, height, color, x=0, y=0, max_width=None, font="AbrilFatface-Regular.ttf", angle=0, bold=0):
    curve = bpy.data.curves.new("t", "FONT")
    curve.body = value
    curve.font = bpy.data.fonts.load(str(FONTS / font), check_existing=True)
    curve.size = 100
    curve.offset = bold
    temp = bpy.data.objects.new("t", curve)
    bpy.context.collection.objects.link(temp)
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    xs, ys = [v.co.x for v in mesh.vertices], [v.co.y for v in mesh.vertices]
    mx, my = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    s = height / (max(ys) - min(ys))
    sx = min(s, max_width / (max(xs) - min(xs))) if max_width else s
    for v in mesh.vertices:
        v.co.x, v.co.y = (v.co.x - mx) * sx, (v.co.y - my) * s
    o = _link("text", mesh, ink(color))
    o.location.x, o.location.y = x, y
    o.rotation_euler.z = angle
    return o


def label(value, size, color, x, y, font, angle=0, spacing=1.0, bend=None):
    """em の大きさと、ベースラインの中央(x, y)で文字を置く。bend は (u, v) を置き先へ移す関数。"""
    curve = bpy.data.curves.new("t", "FONT")
    curve.body = value
    curve.font = bpy.data.fonts.load(str(FONTS / font), check_existing=True)
    curve.size = size / EM[font]
    curve.space_character = spacing
    temp = bpy.data.objects.new("t", curve)
    bpy.context.collection.objects.link(temp)
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    xs = [v.co.x for v in mesh.vertices]
    mid = (min(xs) + max(xs)) / 2
    for v in mesh.vertices:
        u, w = v.co.x - mid, v.co.y
        if bend:
            v.co.x, v.co.y = bend(u, w)
        else:
            v.co.x, v.co.y = x + u * cos(angle) - w * sin(angle), y + u * sin(angle) + w * cos(angle)
    return _link("text", mesh, ink(color))


def bake(path, width, height, samples=24, format="PNG", quality=90):
    """Render everything drawn so far straight onto a texture."""
    scene = bpy.context.scene
    cam = bpy.data.cameras.new("c")
    cam.type, cam.ortho_scale = "ORTHO", max(width, height)
    cam.clip_end = 10000
    o = bpy.data.objects.new("c", cam)
    o.location.z = 100
    scene.collection.objects.link(o)
    scene.camera = o
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 0
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.image_settings.file_format = format
    scene.render.image_settings.quality = quality
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
