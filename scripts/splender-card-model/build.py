"""Rebuild the card model and transparent gemstone illustrations (bpy 5.3.0)."""
from math import cos, pi, sin, copysign
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2] / "public/splender-roulette"
WIDTH, LENGTH, THICKNESS, CORNER = .063, .088, .00059, .0035

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness, metal=0.0, transmission=0.0, ior=1.5):
    surface = bpy.data.materials.new(name)
    surface.use_nodes = True
    shader = surface.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Transmission Weight"].default_value = transmission
    shader.inputs["IOR"].default_value = ior
    return surface


def model(name, vertices, faces, materials):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for surface in materials:
        mesh.materials.append(surface)
    mesh.update()
    result = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(result)
    return result


def make_plate(name, size, surfaces, destination):
    width, length, thickness, corner = size
    corners = [
        (width / 2 - corner, length / 2 - corner),
        (-width / 2 + corner, length / 2 - corner),
        (-width / 2 + corner, -length / 2 + corner),
        (width / 2 - corner, -length / 2 + corner),
    ]
    points = []
    for index, (x, y) in enumerate(corners):
        for step in range(9):
            angle = (index + step / 8) * pi / 2
            points.append((x + corner * cos(angle), y + corner * sin(angle)))
    n = len(points)
    vertices = [(x, y, z) for z in (0, thickness) for x, y in points]
    faces = [tuple(range(n, 2 * n)), tuple(reversed(range(n)))]
    faces.extend((j, (j + 1) % n, (j + 1) % n + n, j + n) for j in range(n))
    card = model(name, vertices, faces, surfaces)
    card.data.polygons[1].material_index = 1
    for polygon in card.data.polygons[2:]:
        polygon.material_index = 2
    uv = card.data.uv_layers.new(name="CardUV")
    for polygon in card.data.polygons:
        for loop in polygon.loop_indices:
            x, y, _z = card.data.vertices[card.data.loops[loop].vertex_index].co
            uv.data[loop].uv = (x / width + .5, (-y if polygon.index == 1 else y) / length + .5)
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(destination), export_format="GLB")
    bpy.data.objects.remove(card, do_unlink=True)


def make_card():
    make_plate("PlayingCard", (WIDTH, LENGTH, THICKNESS, CORNER), [
        material("CardFront", (.55, .42, .25), .61),
        material("CardBack", (.05, .10, .07), .57),
        material("CardEdge", (.68, .36, .08), .34, .65),
    ], ROOT / "cards/card.glb")


def make_noble():
    make_plate("NobleTile", (.055, .055, .0024, .004), [
        material("NobleFront", (.58, .45, .29), .64),
        material("NobleBack", (.018, .033, .068), .48),
        material("NobleEdge", (.68, .38, .094), .31, .82),
    ], ROOT / "nobles/tile.glb")


def diamond_outline(angle):
    # Trillion cut: the intersections of evenly sampled rays with the three sides.
    corners = [(cos(pi / 2 + i * 2 * pi / 3), sin(pi / 2 + i * 2 * pi / 3)) for i in range(3)]
    ray = (cos(angle), sin(angle))
    distances = []
    for i, (x, y) in enumerate(corners):
        xx, yy = corners[(i + 1) % 3]
        normal = (yy - y, x - xx)
        dot = normal[0] * ray[0] + normal[1] * ray[1]
        if dot > 0:
            distances.append((normal[0] * x + normal[1] * y) / dot)
    distance = min(distances)
    return ray[0] * distance, ray[1] * distance


def gem(name, color, exponent, aspect, ior, transmission, rotation):
    surface = material(name, color, .075 if name != "onyx" else .15, .065, transmission, ior)
    count = 24
    profile = [
        (.084, -.32, 0), (.47, -.19, .5), (.95, -.057, 0), (1., .019, 0),
        (.91, .13, .5), (.65, .24, 0), (.44, .28, .5),
    ]
    vertices = []
    for radius, z, offset in profile:
        for j in range(count):
            angle = (j + offset) * 2 * pi / count
            if name == "diamond":
                x, y = diamond_outline(angle)
            else:
                x = copysign(abs(cos(angle)) ** (2 / exponent), cos(angle))
                y = copysign(abs(sin(angle)) ** (2 / exponent), sin(angle))
            vertices.append((x * radius, y * radius * aspect, z))
    faces = [tuple(reversed(range(count)))]
    for row in range(len(profile) - 1):
        for j in range(count):
            k = (j + 1) % count
            a, b = row * count + j, row * count + k
            c, d = (row + 1) * count + k, (row + 1) * count + j
            faces.extend([(a, b, d), (b, c, d)] if row % 2 else [(a, b, c), (a, c, d)])
    faces.append(tuple(range(len(vertices) - count, len(vertices))))
    gem = model(name, vertices, faces, [surface])
    gem.rotation_euler = (0.08, -.20, rotation)
    return gem


def render_icons():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 192
    scene.world = bpy.data.worlds.new("Gemstone studio")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (.28, .30, .34, 1)
    background.inputs[1].default_value = .7
    for location, color, power, size in [
        ((-1.0, -.8, 2.2), (1, .91, .79), 290, 1.2),
        ((1.8, 1.3, 2.1), (.79, .88, 1), 240, .8),
        ((-.9, 1.4, .7), (1, .89, .64), 140, .52),
        ((.3, -1, -1.8), (.92, .97, 1), 200, 1.8),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy, light.data.color, light.data.size = power, color, size
        light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.camera_add(location=(.42, -1.3, 3.8))
    scene.camera = bpy.context.object
    direction = Vector((0, 0, .01)) - scene.camera.location
    scene.camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 2.63
    output = ROOT / "gems"
    output.mkdir(parents=True, exist_ok=True)
    specs = [
        ("emerald", (.008, .29, .038), 4.0, .70, 1.57, .80, -.30),
        ("diamond", (.98, .99, 1), 2.0, .94, 2.42, .91, .05),
        ("sapphire", (.006, .052, .57), 2.0, .73, 1.77, .83, .39),
        ("onyx", (.010, .008, .006), 4.7, .67, 1.54, .16, -.29),
        ("ruby", (.55, .008, .036), 3.0, .85, 1.77, .78, .29),
        ("wild", (.89, .43, .007), 2.25, .84, 1.56, .83, -.35),
    ]
    for spec in specs:
        jewel = gem(*spec)
        scene.render.filepath = str(output / f"{spec[0]}.png")
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(jewel, do_unlink=True)


if "--noble" in sys.argv:
    make_noble()
else:
    make_card()
    if "--icons" in sys.argv:
        render_icons()
