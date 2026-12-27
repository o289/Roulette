"""Build the dedicated Splender Roulette tabletop with bpy 5.3.0."""
from math import cos, pi, sin
from pathlib import Path
import json

import bpy

ROOT = Path(__file__).resolve().parents[2]
D = json.loads((ROOT / "src/games/splender-roulette/splender-table-layout.json").read_text())
o = D["outline"]
L, R, H, C = o["leftAnchor"], o["right"], o["halfDepth"], o["rightCorner"]

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness, metalness=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Metallic"].default_value = metalness
    return m


wood = material("SplenderWalnut", (.068, .019, .009), .28, .06)
recess = material("SplenderRecess", (.025, .010, .006), .30, .12)
gold = material("SplenderBrass", (.72, .38, .09), .28, .88)
felt = material("SplenderFelt", (.005, .062, .030), .90)
marble = material("SplenderMarble", (.023, .019, .016), .31, .08)
tray = material("SplenderTray", (.025, .014, .011), .44, .15)


def arc(x, y, radius, start, end, steps):
    return [(x + radius * cos(a), y + radius * sin(a))
            for i in range(steps + 1)
            for a in [start + (end - start) * i / steps]]


def outline(inset=0):
    return (arc(L, 0, H - inset, pi / 2, 3 * pi / 2, 34)
            + arc(R - C, -H + C, C - inset, -pi / 2, 0, 7)
            + arc(R - C, H - C, C - inset, 0, pi / 2, 7))


def mesh(name, vertices, faces, materials, indices=None):
    mesh_data = bpy.data.meshes.new(name)
    mesh_data.from_pydata(vertices, [], faces)
    for m in materials:
        mesh_data.materials.append(m)
    if indices:
        for polygon, index in zip(mesh_data.polygons, indices):
            polygon.material_index = index
    uv = mesh_data.uv_layers.new(name="SurfaceUV")
    for loop in mesh_data.loops:
        co = mesh_data.vertices[loop.vertex_index].co
        is_cap = abs(mesh_data.polygons[0].normal.z) > 0.8
        uv.data[loop.index].uv = (co.x / 2.4, (co.y + co.z * .45) / (1.72 if is_cap else 1.32))
    mesh_data.update()
    item = bpy.data.objects.new(name, mesh_data)
    bpy.context.collection.objects.link(item)
    return item


def band(name, profile, materials, offsets, cap=False):
    paths = [outline(inset) for inset, _z in profile]
    n = len(paths[0])
    verts = [(x, y, profile[row][1]) for row, path in enumerate(paths) for x, y in path]
    faces = [(row*n+j, row*n+(j+1)%n, (row+1)*n+(j+1)%n, (row+1)*n+j)
             for row in range(len(profile)-1) for j in range(n)]
    indices = [m for m in offsets for _j in range(n)]
    if cap:
        faces.append(tuple(range((len(profile)-1)*n,len(profile)*n)))
        indices.append(0)
        faces.append(tuple(range(n-1,-1,-1)))
        indices.append(0)
    return mesh(name, verts, faces, materials, indices)


def clip_x(polygon, boundary, left):
    clipped = []
    for i, end in enumerate(polygon):
        start = polygon[i-1]
        inside = (end[0] <= boundary) if left else (end[0] >= boundary)
        was_inside = (start[0] <= boundary) if left else (start[0] >= boundary)
        if inside != was_inside:
            t = (boundary - start[0])/(end[0] - start[0])
            clipped.append((boundary, start[1] + (end[1] - start[1])*t))
        if inside:
            clipped.append(end)
    return clipped


def top(name, material, left):
    path = clip_x(outline(.102), o["marketStart"], left)
    mesh(name, [(x, y, 0) for x,y in path], [tuple(range(len(path)))], [material])


def box(name, x, y, z, sx, sy, sz, material, bevel=.006):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x,y,z))
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = (sx,sy,sz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new("Edge", "BEVEL")
        mod.width, mod.segments = bevel, 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.append(material)
    return obj


def line(name, points, radius=.008, material=gold):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", radius, 2
    spline = cu.splines.new("POLY")
    spline.points.add(len(points)-1)
    for point, v in zip(spline.points, points):
        point.co = (*v, 1)
    obj = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")


band("Walnut Apron", [(0.04,-.42),(.031,-.39),(.005,-.15),(0,-.12),(.02,-.035),(.04,.015)],
     [wood,gold,recess], [1,2,1,0,0])
band("Cocktail Rail", [(0,-.115),(0,-.055),(.009,-.048),(.013,.036),(.024,.058),(.076,.061),(.088,.052),(.102,.045),(.102,-.012)],
     [wood,gold], [1,1,0,0,0,1,0,1])
band("Lower Gilt Rail", [(.026,-.399),(.023,-.394),(.024,-.383),(.030,-.379)], [gold], [0,0,0])
top("Billiard Felt", felt, True)
top("Market Slab", marble, False)
box("Market Divider", o["marketStart"], 0, .003, .019, (H-.10)*2, .007, gold, .002)

for x in (-1.34, .35, 1.87):
    for y in (-.40,.40):
        box("Walnut Pedestal", x,y,-.574,.26,.29,.425,recess,.026)
        box("Brass Shoe", x,y,-.766,.31,.34,.072,gold,.016)
        for dx in [-.077, 0, .077]:
            line("Pedestal Flute", [(x+dx,y-.146,-.747),(x+dx,y-.146,-.427)], .007)

for x in (-1.30, -.06, 1.25, 2.04):
    for side in (-1,1):
        y = side * .806
        for prong in range(-4,5):
            line("Fan Inlay", [
                (x + prong * .011,y,-.372),
                (x + prong * .022,y,-.277),
                (x + prong * .046,y,-.183),
            ], .0055 if prong else .009)
        line("Fascia Border", [(x-.27,y,-.32),(x-.20,y,-.36),(x+.20,y,-.36),(x+.27,y,-.32)], .005)

g = D["gems"]
for x, count, name in [(g["firstX"],5,"Standard"),(g["wildX"],1,"Wild")]:
    width = g["width"] + (count-1)*g["pitch"]
    center = x + (count-1)*g["pitch"]/2
    y = -g["z"]
    box(name+" Gem Tray Bed",center,y,g["baseY"]/2,width,g["depth"],g["baseY"],tray,.007)
    for edge in [-1,1]:
        box(name+" Tray Rim",center,y+edge*g["depth"]/2,.022,width+.016,.013,.037,gold,.004)
        box(name+" Tray Rim",center+edge*width/2,y,.022,.013,g["depth"],.037,gold,.004)
    for i in range(1,count):
        # 仕切りは縦置きコインの中心より高く立て、仕切りの間隔はコイン1枚分の幅にする。
        box("Gem Bay Partition",x+(i-.5)*g["pitch"],y,g["baseY"]/2+g["partitionHeight"]/2,g["pitch"]-g["width"],g["depth"],g["partitionHeight"],gold,.0008)

# Keep the exported table as one mesh with a small set of material draw calls.
bpy.ops.object.select_all(action="SELECT")
bpy.context.view_layer.objects.active = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
bpy.ops.object.join()
current = bpy.context.object
current.name = "Splender Table"
bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/splender-roulette/table.glb"), export_format="GLB")
