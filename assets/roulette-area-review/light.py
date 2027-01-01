"""軽量版の共通部品。模様は細かい格子で描かず、面の形そのもので作る。"""
import sys
from pathlib import Path
from math import cos, sin, pi, tau, hypot, exp
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
import common as C
from common import R, FLOOR, GOLD, GOLD_DARK, GOLD_LIGHT, ribbon, ring3d, dome, table_shadow
C.OUT = Path(__file__).resolve().parent

def P(x, z, h=0.0): return (x, FLOOR + h, z)

def grid(x0, x1, z0, z1, nx, nz, color, h=0.0, section="Floor"):
    C.grid(section, x0, x1, z0, z1, nx, nz, color, lambda x, z: FLOOR + h)

def band(section, rx, rz, r0, r1, h, color, sides=64, turn=0.0):
    """楕円の帯。r0=0 なら円盤(扇形)。color は色か、(番号, r, x, z) の関数。"""
    at = lambda r, i: P(rx * r * cos(turn + tau * i / sides), rz * r * sin(turn + tau * i / sides), h)
    for i in range(sides):
        pts = [at(r0, i), at(r0, i + 1), at(r1, i + 1), at(r1, i)] if r0 else [P(0, 0, h), at(r1, i + 1), at(r1, i)]
        cols = [color(i, hypot(p[0] / rx, p[2] / rz), p[0], p[2]) for p in pts] if callable(color) else color
        R.face(section, pts, cols)

def side(section, rx, rz, h0, h1, s0, s1, color, sides=64, turn=0.0):
    for i in range(sides):
        a, b = turn + tau * i / sides, turn + tau * (i + 1) / sides
        pts = [P(rx * s * cos(t), rz * s * sin(t), h) for t, h, s in ((a, h0, s0), (b, h0, s0), (b, h1, s1), (a, h1, s1))]
        R.face(section, pts, R.scale(color, .7 + .5 * max(0, sin((a + b) / 2))))

def poly(section, pts, h, color, shadow=True):
    v = [P(x, z, h) for x, z in pts]
    R.face(section, v, [table_shadow(x, z, color) if shadow else color for x, z in pts])

def prism(section, x, z, r0, r1, h0, h1, color, n=6, turn=0.0, cap=True, glow=None):
    """角柱・角すい。glow を渡すと下から上へ color→glow の色になる。"""
    lo = [P(x + r0 * cos(turn + tau * i / n), z + r0 * sin(turn + tau * i / n), h0) for i in range(n)]
    hi = [P(x + r1 * cos(turn + tau * i / n), z + r1 * sin(turn + tau * i / n), h1) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        a = turn + tau * (i + .5) / n
        k = .68 + .42 * max(0, sin(a)) + .2 * max(0, -cos(a))
        pts = [lo[i], hi[i], hi[j], lo[j]] if r1 else [lo[i], P(x, z, h1), lo[j]]
        if glow: cols = [color, glow, glow, color] if r1 else [color, glow, color]
        else: cols = R.scale(color, k)
        R.face(section, pts, cols)
    if cap and r1:
        R.face(section, hi, R.scale(glow or color, 1.18))

def regroup():
    """描く回数を減らすため、全部の面を置き場所ごとの5つの塊にまとめ直す。"""
    old = list(R.sections.items()); R.sections.clear()
    for name, (verts, _, faces, colors) in old:
        k = 0
        for f in faces:
            pts = [verts[i] for i in f]
            x = sum(p[0] for p in pts) / len(pts); z = sum(p[2] for p in pts) / len(pts)
            part = name if name in ("Floor", "Stage") else "Left" if x < -1.4 else "Right" if x > 1.4 else "Center"
            R.face(part, pts, colors[k:k + len(f)]); k += len(f)

def render(name, sky):
    import shutil, struct, json
    regroup()
    C.render(name, sky)
    glb = C.OUT / f"{name}.glb"; shutil.move(C.OUT / "_area.glb", glb)
    b = glb.read_bytes(); g = json.loads(b[20:20 + struct.unpack_from("<I", b, 12)[0]])
    prims = [p for m in g["meshes"] for p in m["primitives"]]
    tris = sum(g["accessors"][p["indices"]]["count"] // 3 for p in prims)
    print(f"STATS {name}: tris={tris} MB={len(b)/1e6:.2f} draws={len(prims)} materials={len(g['materials'])}")
