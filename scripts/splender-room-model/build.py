"""Export modular Splender Roulette room furniture and architecture with bpy 5.3.0."""
from math import cos, pi, sin
from pathlib import Path

import bpy

OUT = Path(__file__).resolve().parents[2] / "public/splender-roulette/room"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness=.5, metal=0):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    return result


walnut = material("RoomWalnut", (.22, .075, .035), .35)
molding = material("RoomMolding", (.058, .019, .009), .32)
panel = material("RoomPanel", (.018, .067, .059), .65)
gold = material("RoomGold", (.52, .27, .075), .31, .76)
bronze = material("RoomBronze", (.13, .075, .024), .47, .68)
stone = material("RoomStone", (.19, .115, .067), .69)
glass = material("RoomWindowGlass", (.12, .23, .25), .20, .17)
glass_lamp = material("RoomLampGlass", (1, .60, .22), .24)
glass_lamp.node_tree.nodes.get("Principled BSDF").inputs["Emission Color"].default_value = (1, .54, .16, 1)
glass_lamp.node_tree.nodes.get("Principled BSDF").inputs["Emission Strength"].default_value = 1.4
ornament = material("RoomOrnament", (.20, .11, .05), .58)
rug = material("RoomCarpet", (.038, .092, .078), .91)
leaf = material("RoomLeaf", (.032, .126, .051), .54)
leaf_shade = material("RoomLeafShade", (.01, .058, .027), .63)


def point(xyz):
    x, y, z = xyz
    return x, -z, y


def finish(obj, mat):
    obj.data.materials.append(mat)
    return obj


def box(pos, size, mat, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=point(pos))
    obj = bpy.context.object
    x, y, z = size
    obj.dimensions = (x, z, y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        edge = obj.modifiers.new("Rounded edges", "BEVEL")
        edge.width = bevel
        edge.segments = 2
        bpy.ops.object.modifier_apply(modifier=edge.name)
    return finish(obj, mat)


def cone(pos, depth, bottom, top, mat, sides=20):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=bottom, radius2=top, depth=depth, location=point(pos))
    obj = finish(bpy.context.object, mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    return obj


def orb(pos, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=radius, location=point(pos))
    obj = finish(bpy.context.object, mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def tube(vertices, radius, mat, closed=False):
    data = bpy.data.curves.new("Profile", "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = radius
    data.bevel_resolution = 1
    spline = data.splines.new("POLY")
    spline.points.add(len(vertices) - 1)
    for item, vertex in zip(spline.points, vertices):
        item.co = (*point(vertex), 1)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new("Trim", data)
    bpy.context.collection.objects.link(obj)
    finish(obj, mat)
    return obj


def frame(x, y, z, width, height, border, depth, mat):
    for side in (-1, 1):
        box((x + side * (width - border) / 2, y, z), (border, height, depth), mat)
        box((x, y + side * (height - border) / 2, z), (width - border * 2, border, depth), mat)


def arch(x, y, z, width, height, mat, thickness=.025):
    radius = width / 2
    points = [(x - radius, y, z)] + [
        (x + radius * cos(pi - i * pi / 16), y + height - radius + radius * sin(pi - i * pi / 16), z)
        for i in range(17)
    ] + [(x + radius, y, z)]
    tube(points, thickness, mat)


def bay():
    box((0, 3.55, -.12), (2.70, 7.12, .24), panel)
    for y, height, depth, mat in [
        (.10, .20, .15, molding), (.30, .10, .12, walnut), (.83, .15, .18, walnut),
        (2.91, .14, .18, walnut), (3.32, .28, .26, molding), (3.52, .13, .30, walnut),
        (6.69, .20, .26, molding), (6.86, .11, .32, walnut),
    ]:
        box((0, y, depth / 2), (2.70, height, depth), mat)
    for y in (.21, .42, .92, 2.99, 3.20, 3.57, 6.80, 6.92):
        box((0, y, .142), (2.70, .019, .031), bronze)
    for x in (-1.15, 1.15):
        box((x, 3.63, .037), (.16, 6.26, .10), walnut)
        box((x, 3.63, .092), (.022, 6.18, .018), gold)
    for x in (-.61, .61):
        frame(x, .55, .073, 1.03, .39, .085, .14, walnut)
        frame(x, .55, .15, .90, .29, .016, .024, bronze)
    frame(0, 1.92, .065, 2.12, 1.77, .12, .14, walnut)
    frame(0, 1.92, .147, 1.97, 1.62, .023, .026, gold)
    bpy.ops.mesh.primitive_plane_add(size=2, location=point((0, 2.908, .185)), rotation=(pi / 2, 0, 0))
    relief = bpy.context.object
    relief.scale = (1.31, .054, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    finish(relief, ornament)
    arch(0, 3.92, .095, 1.97, 2.47, walnut, .061)
    arch(0, 3.95, .153, 1.86, 2.34, bronze, .019)
    box((0, 3.90, .12), (2.06, .17, .26), walnut, .021)


def column():
    for y, width, depth, mat in [
        (.12, .68, .24, stone), (.28, .61, .12, molding), (.39, .49, .09, walnut),
        (2.84, .47, .14, walnut), (2.98, .61, .13, molding), (3.11, .70, .14, walnut),
    ]:
        box((0, y, 0), (width, depth, width * .79), mat, .018)
    cone((0, 1.62, 0), 2.38, .193, .151, walnut, 24)
    for y, size in [(.46, .20), (.51, .187), (2.57, .156), (2.71, .178), (2.79, .19)]:
        cone((0, y, 0), .028, size, size, gold)
    for i in range(9):
        angle = (i + 1) * pi / 10
        tube([(.193 * cos(angle), .52, .193 * sin(angle)),
              (.157 * cos(angle), 2.58, .157 * sin(angle))], .007, molding)
        tube([(.183 * cos(angle), 2.66, .183 * sin(angle)),
              (.252 * cos(angle), 2.87, .252 * sin(angle))], .022, gold)
    for x in (-.245, .245):
        orb((x, 2.91, .195), .057, gold)


def gallery():
    box((0, -.075, .48), (2.7, .17, 1.16), walnut)
    box((0, -.17, 1.04), (2.7, .17, .16), molding)
    box((0, -.095, 1.139), (2.7, .035, .045), gold)
    for y in (.11, .85):
        box((0, y, .99), (2.70, .056, .088), bronze, .012)
    for x in (-1.31, 1.31):
        box((x, .50, .99), (.08, .95, .093), gold, .012)
        orb((x, .99, .99), .052, gold)
    for i in range(9):
        x = (i - 4) * .287
        for flip in (-1, 1):
            tube([(x + flip * (.09 * sin(k * pi / 7)), .17 + .62 * k / 7, .99)
                  for k in range(8)], .016, gold)
        tube([(x + .10 * cos(j * pi / 8), .47 + .13 * sin(j * pi / 8), .99)
              for j in range(16)], .010, bronze, True)
        orb((x, .47, 1.012), .030, gold)


def window():
    box((0, 1.09, -.027), (1.48, 2.14, .055), glass)
    arch(0, 0, .037, 1.63, 2.44, walnut, .064)
    arch(0, 0, .096, 1.52, 2.35, gold, .014)
    box((0, -.02, .07), (1.77, .12, .22), walnut, .018)
    for x in (-.48, 0, .48):
        box((x, 1.10, .034), (.035, 2.24, .055), bronze)
    for y in (.68, 1.34, 1.98):
        box((0, y, .034), (1.48, .039, .065), bronze)
    tube([(.775 * cos(i * pi / 12), 1.62 + .775 * sin(i * pi / 12), .046)
          for i in range(13)], .025, walnut)


def door():
    frame(0, 1.33, .14, 2.08, 2.66, .14, .22, walnut)
    frame(0, 1.33, .26, 1.91, 2.51, .021, .037, gold)
    for side in (-1, 1):
        x = side * .435
        box((x, 1.32, .155), (.852, 2.48, .18), molding)
        for y, h in ((.55, .77), (1.67, 1.32)):
            box((x, y, .271), (.63, h, .072), walnut, .027)
            frame(x, y, .309, .52, h - .13, .018, .023, bronze)
        orb((side * .111, 1.16, .308), .043, gold)
    tube([(-1.11, 2.69, .29), (0, 3.12, .29), (1.11, 2.69, .29)], .067, walnut)
    tube([(-1.09, 2.70, .35), (0, 3.10, .35), (1.09, 2.70, .35)], .018, gold)
    orb((0, 2.84, .34), .103, bronze)


def ceiling():
    box((0, .08, 0), (10.8, .16, 2.70), molding)
    for x in (-4.08, -2.04, 0, 2.04, 4.08):
        box((x, -.015, 0), (1.85, .13, 2.0), walnut, .035)
        for side in (-1, 1):
            box((x + side * .79, -.101, 0), (.026, .026, 1.84), gold)
            box((x, -.101, side * .91), (1.61, .026, .026), gold)
    box((0, -.18, 1.24), (10.81, .28, .26), walnut, .034)
    box((0, -.33, 1.24), (10.81, .034, .17), bronze)


def chandelier():
    drop = 1.05
    cone((0, -.10, 0), .20, .24, .17, bronze)
    cone((0, -.60 - drop / 2, 0), 1.10 + drop, .031, .026, gold)
    cone((0, -1.19 - drop, 0), .30, .13, .060, gold)
    orb((0, -1.34 - drop, 0), .184, bronze)
    cone((0, -1.66 - drop, 0), .235, .045, .17, gold)
    orb((0, -1.82 - drop, 0), .103, glass_lamp)
    for tier, count, spread in ((0, 8, .89), (1, 5, .56)):
        for index in range(count):
            t = index * 2 * pi / count + tier * .23
            axis_x, axis_z = cos(t), sin(t)
            tube([(axis_x * (.11 + (spread - .11) * j / 12),
                   -1.38 - drop + tier * .35 - .19 * sin(j * pi / 12) + .25 * (j / 12) ** 4,
                   axis_z * (.11 + (spread - .11) * j / 12)) for j in range(13)], .025, gold)
            x, y, z = axis_x * spread, -1.14 - drop + tier * .35, axis_z * spread
            cone((x, y, z), .09, .055, .095, bronze, 14)
            cone((x, y + .123, z), .21, .052, .074, glass_lamp, 12)
            cone((x, y + .241, z), .029, .073, .073, gold, 14)
            tube([(x, y, z), (x, y - .15, z)], .010, gold)
            orb((x, y - .173, z), .040, glass_lamp)


def sconce():
    box((0, 0, .04), (.16, .47, .055), bronze, .024)
    for side in (-1, 1):
        tube([(0, -.13, .09), (side * .065, -.23, .15), (side * .142, -.26, .24),
              (side * .182, -.19, .31), (side * .186, -.05, .34)], .020, gold)
        cone((side * .186, 0, .34), .077, .051, .081, gold, 12)
        cone((side * .186, .112, .34), .171, .047, .069, glass_lamp, 12)
        cone((side * .186, .203, .34), .022, .069, .069, bronze, 12)


def portrait_frame():
    frame(0, 0, .035, .99, 1.28, .077, .07, walnut)
    frame(0, 0, .080, .96, 1.25, .039, .05, gold)
    frame(0, 0, .109, .875, 1.165, .014, .012, bronze)
    for x in (-.455, .455):
        for y in (-.59, .59):
            orb((x, y, .106), .039, gold)


def leaf_mesh(start, t, spread, height, mat):
    axis = (cos(t), sin(t))
    side = (-sin(t), cos(t))
    vertices = []
    for index in range(10):
        ratio = index / 9
        mid = (start[0] + axis[0] * spread * ratio,
               start[1] + height * sin(ratio * pi * .83),
               start[2] + axis[1] * spread * ratio)
        width = .075 * sin(pi * ratio)
        for direction in (-1, 0, 1):
            vertices.append(point((mid[0] + side[0] * width * direction,
                                    mid[1] - abs(direction) * width * .43,
                                    mid[2] + side[1] * width * direction)))
    faces = [(j * 3 + i, j * 3 + i + 1, j * 3 + i + 4, j * 3 + i + 3) for j in range(9) for i in range(2)]
    mesh = bpy.data.meshes.new("Leaf")
    mesh.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new("Palm leaf", mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj, mat)


def plant():
    cone((0, .27, 0), .54, .28, .38, stone, 28)
    cone((0, .51, 0), .082, .378, .40, bronze, 28)
    cone((0, .553, 0), .018, .344, .344, molding, 24)
    for stalk in (-1, 0, 1):
        x, y = stalk * .12, 1.39 + .10 * (stalk + 1)
        tube([(stalk * .036, .54, 0), (x * .6, 1.07, -.05), (x, y, 0)], .035, walnut)
        for i in range(10):
            leaf_mesh((x, y - .035 * (i % 3), 0), i * .65 + stalk * .43,
                      .46 + .075 * (i % 4), .19 + .07 * (i % 3), leaf if i % 2 else leaf_shade)


def cabinet():
    box((0, .54, 0), (1.21, .75, .48), walnut, .033)
    box((0, .95, 0), (1.34, .082, .60), stone, .021)
    frame(0, .54, .25, 1.10, .65, .033, .029, gold)
    for x in (-.52, .52):
        for z in (-.19, .19):
            cone((x, .14, z), .28, .043, .062, bronze)
    for x in (-.32, .32):
        orb((x, .56, .28), .031, gold)
    for idx, (x, radius) in enumerate(((-.35, .13), (.30, .095))):
        cone((x, 1.11, 0), .24, radius * .63, radius, bronze)
        cone((x, 1.26, 0), .12, radius, radius * .48, gold)
        if idx == 0:
            orb((x, 1.37, 0), .064, stone)



def floor():
    for y, width, depth, mat in ((0, 10.8, 14.58, stone), (.004, 9.45, 13.88, rug)):
        bpy.ops.mesh.primitive_plane_add(size=2, location=point((0, y, 0)))
        obj = bpy.context.object
        obj.dimensions = (width, depth, 0)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        finish(obj, mat)
    for x in (-4.78, 4.78):
        box((x, .009, 0), (.042, .011, 13.92), bronze)
    for z in (-6.97, 6.97):
        box((0, .009, z), (9.58, .011, .042), bronze)


def export(name, build):
    build()
    for obj in list(bpy.context.scene.objects):
        if obj.type != "CURVE":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")
    meshes = {}
    for obj in bpy.context.scene.objects:
        meshes.setdefault(obj.data.materials[0].name, []).append(obj)
    for name_in_model, items in meshes.items():
        bpy.ops.object.select_all(action="DESELECT")
        for item in items:
            item.select_set(True)
        bpy.context.view_layer.objects.active = items[0]
        if len(items) > 1:
            bpy.ops.object.join()
        bpy.context.object.name = name_in_model
    bpy.ops.export_scene.gltf(filepath=str(OUT / (name + ".glb")), export_format="GLB")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


for name, build in [
    ("wall-bay", bay), ("column", column), ("balcony", gallery), ("window", window),
    ("door", door), ("ceiling", ceiling), ("chandelier", chandelier), ("sconce", sconce),
    ("frame", portrait_frame), ("plant", plant), ("cabinet", cabinet), ("floor", floor),
]:
    export(name, build)
