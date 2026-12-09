#!/usr/bin/env python3
"""Build the color/denomination insert with bpy 5.3.0 on Python 3.13."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[2]
d = json.loads((root / "src/game/scene/dealer-tray-layout.json").read_text())
cx, cz, width, depth = (d[k] for k in ("centerX", "centerZ", "width", "depth"))
floor, labels, border = (d[k] for k in ("floorY", "labelWidth", "border"))
column_width = (width - 2 * border - labels) / d["columns"]
row_depth = (depth - 2 * border) / d["rows"]
left = cx - width / 2 + border + labels

bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, roughness, metalness=0):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    surface = result.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Roughness"].default_value = roughness
    surface.inputs["Metallic"].default_value = metalness
    return result

wood = material("Dealer walnut", (0.083, 0.027, 0.012), 0.34)
felt = material("Dealer green felt", (0.021, 0.059, 0.035), 0.92)
brass = material("Dealer satin brass", (0.45, 0.26, 0.083), 0.36, 0.6)
lettering = material("Dealer label ink", (0.63, 0.47, 0.24), 0.78)

def box(name, x, z, y, sx, sz, sy, mat, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (sx, sz, sy)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Eased edges", "BEVEL")
        mod.width = bevel
        mod.segments = 1
    return obj

box("Walnut tray base", cx, cz, 0.005, width, depth, 0.014, wood, 0.003)
box("Denomination strip", left - labels / 2, cz, floor, labels - 0.005, depth - 2*border, 0.005, wood, 0.002)
for row, value in enumerate(("1,000", "100", "10", "1")):
    z = cz - depth / 2 + border + (row + 0.5) * row_depth
    bpy.ops.object.text_add(location=(left - labels / 2, -z, floor + 0.0027))
    text = bpy.context.object
    text.name = "Denomination " + value
    text.data.body = value
    text.data.size = 0.015
    text.data.align_x = "CENTER"
    text.data.align_y = "CENTER"
    text.data.resolution_u = 3
    text.data.materials.append(lettering)
    bpy.ops.object.convert(target="MESH")
    for col in range(d["columns"]):
        x = left + (col + 0.5) * column_width
        box(f"Slot {col + 1}-{value}", x, z, floor - 0.001,
            column_width - 0.0035, row_depth - 0.0035, 0.002, felt, 0.0008)
for col in range(d["columns"] + 1):
    x = left + col * column_width
    box("Color divider", x, cz, floor + 0.002, 0.0024, depth - border, 0.005, brass, 0.0005)
for row in range(d["rows"] + 1):
    z = cz - depth / 2 + border + row * row_depth
    box("Denomination divider", left + d["columns"] * column_width / 2, z, floor + 0.002,
        d["columns"] * column_width, 0.0024, 0.005, brass, 0.0005)
for side in (-1, 1):
    box("Tray outer trim", cx + side * (width / 2 - 0.003), cz, floor + 0.003, 0.005, depth, 0.008, brass, 0.001)
    box("Tray outer trim", cx, cz + side * (depth / 2 - 0.003), floor + 0.003, width, 0.005, 0.008, brass, 0.001)

# Apply the eased edges and merge by material so only four meshes are drawn.
for mat in (wood, felt, brass, lettering):
    objects = [ob for ob in bpy.context.scene.objects if ob.type == "MESH" and ob.data.materials[0] == mat]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        bpy.context.view_layer.objects.active = obj
        for modifier in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    bpy.context.object.name = mat.name

asset = root / "public/table/dealer-tray.glb"
bpy.ops.export_scene.gltf(filepath=str(asset), export_format="GLB", export_yup=True)

if "--preview" in sys.argv:
    target = Vector((cx, -cz, 0))
    bpy.ops.object.camera_add(location=(cx, -cz - 0.36, 1.0))
    camera = bpy.context.object
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 1.47
    scene = bpy.context.scene
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.render.resolution_x, scene.render.resolution_y = 1000, 450
    scene.render.resolution_percentage = 100
    for x, power in ((cx - 0.4, 65), (cx + 0.55, 40)):
        bpy.ops.object.light_add(type="AREA", location=(x, -cz - 0.25, 0.8))
        light = bpy.context.object
        light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()
        light.data.energy = power
        light.data.shape = "DISK"
        light.data.size = 0.6
    scene.render.filepath = sys.argv[sys.argv.index("--preview") + 1]
    bpy.ops.render.render(write_still=True)
