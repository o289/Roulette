#!/usr/bin/env python3
"""Build the denomination insert with bpy 5.3.0 on Python 3.13."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[2]
d = json.loads((root / "src/games/common/scene/dealer-tray-layout.json").read_text())
cx, cz, width, depth = (d[k] for k in ("centerX", "centerZ", "width", "depth"))
floor, border, label_depth = (d[k] for k in ("floorY", "border", "labelDepth"))
groups, per_group = d["groups"], d["channelsPerGroup"]
channel_w, divider_w = d["channelWidth"], d["dividerWidth"]
pitch = channel_w + divider_w
group_w = (width - 2 * d["groupInset"]) / groups
left = cx - width / 2 + d["groupInset"]
# 溝は奥行き方向に長い。手前の壁から奥のラベル帯までがコインを並べる長さ。
front = cz + depth / 2 - border
back = cz - depth / 2 + border + label_depth
channel_len = front - back
VALUES = ("1,000", "500", "100", "25", "10", "5", "2.5")
assert per_group == len(VALUES)

def channel_x(group, channel):
    return left + (group + 0.5) * group_w + (channel - (per_group - 1) / 2) * pitch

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
# 奥側の額面ラベル帯。各溝の真後ろに、その溝の額面を印字する。
label_z = cz - depth / 2 + border + label_depth / 2
box("Denomination strip", cx, label_z, floor, width - 2 * border, label_depth - 0.004, 0.005, wood, 0.002)
for group in range(groups):
    for channel, value in enumerate(VALUES):
        x = channel_x(group, channel)
        bpy.ops.object.text_add(location=(x, -label_z, floor + 0.0027))
        text = bpy.context.object
        text.name = "Denomination " + value
        text.data.body = value
        text.data.size = 0.011
        text.data.align_x = "CENTER"
        text.data.align_y = "CENTER"
        text.data.resolution_u = 3
        text.data.materials.append(lettering)
        bpy.ops.object.convert(target="MESH")
        # コインと同じ幅の溝。手前の壁から奥へ長い。
        box(f"Slot {group + 1}-{value}", x, (front + back) / 2, floor - 0.001,
            channel_w, channel_len, 0.002, felt, 0.0008)
    # 各グループの両端と溝の間に、溝幅ぶんだけ離して仕切りを立てる。
    # 仕切りはコインの中心高さまで立ち上げ、縦置きのコインが倒れないようにする。
    for edge in range(per_group + 1):
        x = channel_x(group, 0) - pitch / 2 + edge * pitch
        box("Channel divider", x, (front + back) / 2, floor + 0.009, divider_w, channel_len, 0.018, brass, 0.0005)
for side in (-1, 1):
    box("Tray outer trim", cx + side * (width / 2 - 0.003), cz, floor + 0.003, 0.005, depth, 0.008, brass, 0.001)
    box("Tray outer trim", cx, cz + side * (depth / 2 - 0.003), floor + 0.003, width, 0.005, 0.008, brass, 0.001)

# 面取りを適用して材質ごとに結合し、描画メッシュを4つに抑える。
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
