"""Rebuild the common 39 mm x 3.30 mm gemstone chip using bpy 5.3.0."""
from math import cos, pi, sin
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
SECTORS = 48
HEIGHT = 0.0033
RADIUS = 0.0195

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness, metallic=0.0, transmission=0.0, ior=1.5):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Transmission Weight"].default_value = transmission
    shader.inputs["IOR"].default_value = ior
    return result


stone = material("Gemstone", (0.02, 0.34, 0.09), 0.11, transmission=0.74, ior=1.57)
gold = material("Gold", (0.83, 0.53, 0.19), 0.23, metallic=1.0)
backing = material("GemstoneBacking", (0.013, 0.14, 0.041), 0.22, metallic=0.38)


def rings_mesh(name, profile, material_for_face, facets=SECTORS, cap=False, relief=0.0):
    vertices = [
        (radius * cos(angle), radius * sin(angle), z + (relief * (j % 2) if row in (3, 4) else 0))
        for row, (radius, z, offset) in enumerate(profile)
        for j in range(facets)
        for angle in [2 * pi * (j + offset) / facets]
    ]
    faces = []
    materials = []
    for row in range(len(profile) if not cap else len(profile) - 1):
        for j in range(facets):
            next_row = (row + 1) % len(profile)
            next_j = (j + 1) % facets
            a, b = row * facets + j, row * facets + next_j
            c, d = next_row * facets + next_j, next_row * facets + j
            triangles = ((a, b, d), (b, c, d)) if row % 2 == 0 else ((a, b, c), (a, c, d))
            faces.extend(triangles)
            materials.extend([material_for_face(row, j)] * 2)

    if cap:
        faces.extend([tuple(reversed(range(facets))), tuple(range(len(vertices) - facets, len(vertices)))])
        materials.extend([0, 0])

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for item in (stone, gold, backing):
        mesh.materials.append(item)
    for face, index in zip(mesh.polygons, materials):
        face.material_index = index
    mesh.update()
    part = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(part)
    bpy.context.view_layer.objects.active = part
    part.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    part.select_set(False)


# The metal crown and the flat underside carry the stack. The center stays below it.
rings_mesh("FacetedRim", [
    (.0126, 0, 0), (.01835, 0, 0), (.01940, .00035, 0),
    (RADIUS, .00140, .25), (.0194, .00272, 0), (.0188, HEIGHT, 0),
    (.01832, HEIGHT, 0), (.01792, .00306, 0), (.01310, .00306, 0),
    (.01280, HEIGHT, 0), (.01238, HEIGHT, 0), (.01220, .00284, 0),
], lambda row, sector: 1 if row in (5, 6, 8, 9, 10) or (
    row in (2, 3, 4, 7) and sector % 8 in (0, 1, 2)
) else 2 if row in (0, 11) else 0)

rings_mesh("BrilliantCut", [
    (.0030, .00033, 0), (.0096, .00081, .5), (.01250, .00139, 0),
    (.01238, .00172, 0), (.01015, .00227, .5),
    (.00698, .00287, 0), (.00360, .00317, .5),
], lambda _row, _sector: 0, facets=12, cap=True, relief=.00040)

rings_mesh("Reflector", [
    (.01260, 0, 0), (.01260, .00029, 0),
], lambda _row, _sector: 2, facets=48, cap=True)
for face in bpy.data.meshes["Reflector"].polygons:
    face.material_index = 2

output = ROOT / "public/splender-roulette/gem-chip.glb"
output.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB")

# Optional offline rendering of one chip before browser integration.
if "--render" in sys.argv:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.42, .40, .37, 1)
    scene.render.resolution_x, scene.render.resolution_y = 600, 460
    bpy.ops.mesh.primitive_plane_add(size=.4, location=(0, 0, -.00015))
    bpy.context.object.data.materials.append(material("Charcoal", (.045, .035, .03), .30))
    for location, color, power, size in [
        ((-.032, -.045, .064), (1, .83, .58), 1.6, .038),
        ((.039, .025, .050), (.75, .87, 1), 1.8, .026),
        ((-.04, .048, .033), (1, .65, .29), .8, .02),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy, light.data.color, light.data.size = power, color, size
        light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.object.camera_add(location=(.023, -.064, .069))
    scene.camera = bpy.context.object
    scene.camera.rotation_euler = (Vector((0, 0, .001)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera.data.clip_start = .001
    scene.camera.data.type, scene.camera.data.ortho_scale = "ORTHO", .051
    scene.render.filepath = "/tmp/splender-gem-chip-render.png"
    bpy.ops.render.render(write_still=True)
