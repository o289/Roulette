"""Build the Splender lounge and bake static lighting into vertex colors with bpy 5.3."""
from collections import defaultdict
from math import cos, exp, pi, radians, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[2] / "public/splender-roulette/room/lounge.glb"
HALF_WIDTH, BACK, FRONT, HEIGHT = 4.45, -4.8, 6.05, 3.72
DOWNLIGHTS = [(-3.24, -3.75), (0, -3.68), (3.24, -3.75),
              (-2.52, 0.1), (0, 0.25), (2.52, 0.1), (-3.15, 3.66), (3.15, 3.66)]
CHAIRS = [(-2.95, -.94, 23), (2.94, -1.10, -25), (-2.84, 1.13, 152), (2.84, 1.11, -150)]
RANDOM = Random(9165)

bpy.ops.wm.read_factory_settings(use_empty=True)

# The emission output is exported as KHR_materials_unlit. Three renders the baked colors
# as authored and the room adds no lighting work to the many materials on the table.
surface = bpy.data.materials.new("Lounge baked radiance")
surface.use_nodes = True
nodes = surface.node_tree.nodes
nodes.clear()
output = nodes.new("ShaderNodeOutputMaterial")
emission = nodes.new("ShaderNodeBackground")
colors = nodes.new("ShaderNodeVertexColor")
colors.layer_name = "Radiance"
surface.node_tree.links.new(colors.outputs["Color"], emission.inputs["Color"])
surface.node_tree.links.new(emission.outputs[0], output.inputs["Surface"])
objects = defaultdict(list)


def blender(point):
    x, y, z = point
    return (x, -z, y)


def room(point):
    return (point.x, point.z, -point.y)


def linear(value):
    value /= 255
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def radiance(point, normal, pigment, finish):
    """Evaluate soft lamp pools, plaster bounce, and broad contact shadows offline."""
    x, y, z = point
    nx, ny, nz = normal
    if finish == "lamp":
        return (*[linear(value) for value in pigment], 1)

    upper = max(0, ny)
    down = max(0, -ny)
    warm = 0.0
    for lx, lz in DOWNLIGHTS:
        depth = max(.02, HEIGHT - y)
        distance2 = (lx - x) ** 2 + (lz - z) ** 2
        normal_amount = max(0, nx * (lx - x) + ny * depth + nz * (lz - z))
        angular_distance = distance2 / (depth * depth + .10)
        warm += 1.24 * exp(-angular_distance * 1.32) * normal_amount / (
            (distance2 + depth * depth) ** 1.18 + .28
        )
    # The recessed wall lights create wider, overlapping scallops on the plaster.
    if finish == "plaster" and down < .4:
        if abs(nx) > .7:
            cross = min(abs(z - position) for position in (-3.35, .12, 3.65))
        else:
            cross = min(abs(x - position) for position in (-3.15, 0, 3.15))
        warm += .48 * exp(-((y - 2.42) / .97) ** 2 - (cross / (1.18 - y * .17)) ** 2)
    warm += .17 * exp(-((x - 1.64) ** 2 + (y - 1.36) ** 2 + (z + 4.34) ** 2) / 1.5)
    ambient = .64 + .23 * upper - .14 * down + .13 * min(1, y / 2.25)
    corner = min(HALF_WIDTH - abs(x), z - BACK, FRONT - z)
    occlusion = 1 - .18 * exp(-max(0, corner) / .41)
    if y < .06:
        table = exp(-(abs(x) / 2.44) ** 6 - (abs(z) / .93) ** 4)
        furniture = max(exp(-((x - cx) ** 2 + (z - cz) ** 2) / .31)
                        for cx, cz, _ in CHAIRS)
        bench = exp(-(abs(x + .96) / 2.37) ** 8 - ((z + 4.46) / .49) ** 4)
        occlusion *= 1 - .42 * table - .23 * max(furniture, bench)
    noise = sin(x * 37 + cos(z * 25)) * sin(y * 79 - z * 13)
    if finish == "wood":
        streak = sin(61 * x + 2.1 * sin(5.3 * z)) * cos(z * 1.9)
        occlusion *= 1 + .065 * streak + .028 * noise
    elif finish in ("plaster", "fabric"):
        occlusion *= 1 + noise * .023
    warmth = (1.15, .88, .64)
    return (*[
        min(1, linear(value) * occlusion * (ambient + warm * tint))
        for value, tint in zip(pigment, warmth)
    ], 1)


def prepare(obj, section, pigment, finish, variation=None):
    obj.data.materials.clear()
    obj.data.materials.append(surface)
    mesh = obj.data
    attribute = mesh.color_attributes.new(name="Radiance", type="BYTE_COLOR", domain="CORNER")
    mesh.color_attributes.active_color = attribute
    matrix = obj.matrix_world.copy()
    transform = matrix.to_3x3().inverted().transposed()
    for index, loop in enumerate(mesh.loops):
        point = room(matrix @ mesh.vertices[loop.vertex_index].co)
        normal = room((transform @ mesh.corner_normals[index].vector).normalized())
        material = variation(point, pigment) if variation else pigment
        attribute.data[index].color = radiance(point, normal, material, finish)
    objects[section].append(obj)


def mesh(section, vertices, faces, pigment, finish="matte", *, smooth=False, variation=None):
    data = bpy.data.meshes.new(section)
    data.from_pydata([blender(vertex) for vertex in vertices], [], faces)
    data.update()
    obj = bpy.data.objects.new(section, data)
    bpy.context.collection.objects.link(obj)
    if smooth:
        for polygon in data.polygons:
            polygon.use_smooth = True
    prepare(obj, section, pigment, finish, variation)


def quad(section, origin, width, height, columns, rows, pigment, finish="matte", variation=None):
    origin, width, height = map(Vector, (origin, width, height))
    vertices = [origin + width * (i / columns) + height * (j / rows)
                for j in range(rows + 1) for i in range(columns + 1)]
    stride = columns + 1
    faces = [(k, k + 1, k + stride + 1, k + stride)
             for j in range(rows) for i in range(columns) for k in (j * stride + i,)]
    mesh(section, vertices, faces, pigment, finish, variation=variation)


def box(section, position, size, pigment, finish="matte", radius=0, turn=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=blender(position))
    obj = bpy.context.object
    x, y, z = size
    obj.dimensions = (x, z, y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if radius:
        profile = obj.modifiers.new("Soft upholstery and timber edges", "BEVEL")
        profile.width = radius
        profile.segments = 2
        bpy.ops.object.modifier_apply(modifier=profile.name)
    obj.rotation_euler.z = radians(turn)
    bpy.context.view_layer.update()
    prepare(obj, section, pigment, finish)


def disk(section, position, depth, radius, pigment, finish="matte", top=None, tilt=0):
    bpy.ops.mesh.primitive_cone_add(
        vertices=24, radius1=radius, radius2=radius if top is None else top,
        depth=depth, location=blender(position), rotation=(radians(tilt), 0, 0),
    )
    obj = bpy.context.object
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    prepare(obj, section, pigment, finish)


def architecture():
    plaster, trim, rail = (167, 143, 117), (44, 30, 23), (65, 43, 31)
    span, depth = 2 * HALF_WIDTH, FRONT - BACK
    # Each surface stays separate for Three's mesh-level frustum culling in the close-ups.
    for name, origin, across, length, angle in (
        ("Back plaster", (-HALF_WIDTH, 0, BACK), (span, 0, 0), span, 0),
        ("Front plaster", (HALF_WIDTH, 0, FRONT), (-span, 0, 0), span, 180),
        ("Left plaster", (-HALF_WIDTH, 0, FRONT), (0, 0, -depth), depth, 90),
        ("Right plaster", (HALF_WIDTH, 0, BACK), (0, 0, depth), depth, -90),
    ):
        quad(name, origin, across, (0, HEIGHT, 0), round(length / .16), 22, plaster, "plaster")
        # Low, flat oak wainscot with restrained horizontal cap and thin inset panel reveals.
        p, axis = Vector(origin), Vector(across).normalized()
        inward = axis.cross(Vector((0, 1, 0)))
        panel_origin = p + .012 * inward
        quad("Oak wainscot", panel_origin, across, (0, .91, 0), round(length / .13), 8,
             trim, "wood")
        for level, thickness, protrusion, pigment in ((.075, .15, .036, trim),
                                                        (.91, .095, .053, rail),
                                                        (HEIGHT - .06, .10, .036, rail)):
            center = p + axis * (length / 2) + inward * protrusion + Vector((0, level, 0))
            box("Oak rails", center, (length, thickness, .072), pigment, "wood", .014, angle)
        for i in range(1, round(length / .88)):
            center = p + axis * (length * i / round(length / .88)) + inward * .015
            quad("Panel joints", center - axis * .007 + Vector((0, .13, 0)), axis * .014,
                 (0, .72, 0), 1, 1, (30, 21, 17), "wood")
    quad("Ceiling", (-HALF_WIDTH, HEIGHT, BACK), (span, 0, 0), (0, 0, depth),
         40, 46, (133, 112, 93), "plaster")

    # Offset narrow full-length parquet rows and shade the planks before export.
    quad("Floor base", (-HALF_WIDTH, -.004, FRONT), (span, 0, 0), (0, 0, -depth),
         1, 1, (33, 24, 22), "wood")
    count = 38
    for row in range(count):
        x = -HALF_WIDTH + row * (span / count)
        z = BACK
        while z < FRONT - .006:
            length = min(FRONT - z, RANDOM.uniform(1.38, 3.45))
            value = RANDOM.randint(-4, 6)
            base = (56 + value, 40 + value, 35 + value)
            quad("Dark parquet", (x + .002, 0, z + length - .002), (span / count - .004, 0, 0),
                 (0, 0, -max(.005, length - .004)), 2, max(3, round(length / .15)), base, "wood")
            z += length


def curtain():
    columns, rows = 112, 22
    def fold(u, v):
        rhythm = u * 13 + .058 * sin(v * 4 + u * 4) + .077 * sin(tau * u * 3)
        return tau * rhythm

    vertices = []
    for row in range(rows + 1):
        v = row / rows
        for column in range(columns + 1):
            u = column / columns
            x = 1.83 + u * 2.57
            pleat = fold(u, v)
            z = BACK + .21 + (.069 + .026 * (1 - v)) * sin(pleat) + .021 * sin(2 * pleat)
            y = .055 + 3.49 * v + .028 * (1 - v) ** 5 * cos(pleat)
            vertices.append((x, y, z))
    step = columns + 1
    faces = [(k, k + 1, k + step + 1, k + step)
             for row in range(rows) for column in range(columns) for k in (row * step + column,)]

    def velvet(point, pigment):
        x, y, _ = point
        pleat = fold((x - 1.83) / 2.57, y / 3.49)
        lobe = .78 + .25 * max(0, sin(pleat + .45)) + .13 * sin(pleat + .97)
        return tuple(value * lobe for value in pigment)

    box("Curtain pelmet", (3.12, 3.59, BACK + .177), (2.66, .15, .32),
        (51, 27, 29), "wood", .022)
    mesh("Pleated oxblood velvet", vertices, faces, (108, 30, 42), "fabric",
         smooth=True, variation=velvet)


def seating():
    leather, edge, legs = (56, 40, 32), (43, 30, 26), (46, 33, 27)
    box("Leather banquette", (-.97, .23, -4.33), (4.44, .37, .79), edge, radius=.08)
    box("Leather banquette", (-.97, .07, -4.33), (4.30, .14, .70), legs, "wood", .02)
    for index in range(5):
        x = -.97 + (index - 2) * .853
        box("Banquette upholstery", (x, .43, -4.27), (.84, .16, .77), leather, "fabric", .079)
        box("Banquette upholstery", (x, .76, -4.59), (.84, .65, .26),
            (60, 43, 34), "fabric", .091)
    for x in (-3.21, 1.27):
        box("Leather banquette", (x, .48, -4.35), (.16, .49, .75), edge, radius=.065)

    for index, (x, z, heading) in enumerate(CHAIRS):
        angle = radians(heading)
        section = f"Leather chair {index + 1}"

        def part(dx, y, dz):
            return (x + dx * cos(angle) + dz * sin(angle), y,
                    z - dx * sin(angle) + dz * cos(angle))

        for dx in (-.20, .20):
            for dz in (-.17, .20):
                box(section, part(dx, .20, dz), (.055, .40, .056), legs, "wood", .009, heading)
        box(section, part(0, .405, 0), (.53, .09, .52), edge, "wood", .035, heading)
        box(section, part(0, .46, -.014), (.52, .125, .50), (130, 44, 51), "fabric", .06, heading)
        box(section, part(0, .65, .24), (.49, .38, .13), (114, 36, 48), "fabric", .061, heading)


def gallery():
    # Independent geometric artwork made for the room. The pale mats keep the images restrained.
    def piece(section, center, width, height, angle, variant):
        rotation = radians(angle)
        u = Vector((cos(rotation), 0, -sin(rotation)))
        v = Vector((0, 1, 0))
        n = u.cross(v)
        c = Vector(center)
        box(section, c, (width, height, .065), (42, 31, 27), "wood", .021, angle)
        origin = c - u * (width / 2 - .047) - v * (height / 2 - .047) + n * .036
        w, h = width - .094, height - .094
        quad(section, origin, u * w, v * h, 12, 10, (213, 195, 167), "fabric")
        w, h = w - .22, h - .22
        origin = origin + u * .11 + v * .11 + n * .001
        quad(section, origin, u * w, v * h, 12, 10, (183, 163, 139), "fabric")
        shapes = (
            ((40, 33, 31), ((.06,.08),(.64,.12),(.72,.49),(.51,.80),(.29,.87),(.19,.57),(.04,.54))),
            ((133, 44, 46), ((.55,.01),(.95,.05),(.96,.68),(.81,.76),(.77,.43),(.53,.39))),
            ((222, 205, 182), ((.12,.18),(.62,.28),(.61,.36),(.20,.32))),
            ((104, 58, 51), ((.27,.95),(.70,.80),(.79,.94),(.38,.99))),
        )
        for layer, (pigment, shape) in enumerate(shapes):
            points = [origin + u * (w * (1-x if variant else x)) + v * (h * y) +
                      n * (.002 + layer * .0003) for x, y in shape]
            face = tuple(range(len(points)))
            mesh(section, points, [face[::-1] if variant else face], pigment, "fabric")

    piece("Back abstract painting", (-1.39, 2.00, BACK + .047), 1.43, 1.12, 0, False)
    piece("Left abstract painting", (-HALF_WIDTH + .047, 1.93, -2.71), 1.04, 1.26, 90, True)


def fixtures():
    for x, z in DOWNLIGHTS:
        disk("Recessed downlights", (x, HEIGHT - .014, z), .032, .087, (70, 51, 36))
        disk("Recessed downlights", (x, HEIGHT - .034, z), .009, .066, (255, 226, 174), "lamp")
    x, z = 1.65, -4.27
    disk("Reading lamp", (x, .026, z), .05, .18, (62, 47, 35))
    disk("Reading lamp", (x, .82, z), 1.56, .016, (99, 72, 44))
    disk("Reading lamp", (x, 1.64, z), .27, .227, (169, 119, 68), "fabric", top=.125)
    disk("Reading lamp", (x, 1.509, z), .008, .211, (245, 189, 116), "lamp")


def export():
    total = 0
    for name, group in objects.items():
        bpy.ops.object.select_all(action="DESELECT")
        for obj in group:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        if len(group) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = name
        data = obj.data
        data.calc_loop_triangles()
        total += len(data.loop_triangles)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format="GLB", export_vertex_color="ACTIVE",
        export_normals=False, export_texcoords=False,
    )
    print(f"{OUT}: {total} triangles, {len(objects)} batches")


if __name__ == "__main__":
    architecture()
    curtain()
    seating()
    gallery()
    fixtures()
    export()
