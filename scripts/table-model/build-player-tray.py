#!/usr/bin/env python3
"""Build the four-bay player tray dividers with the table's existing bpy 5.3.0 toolchain."""
import json
from pathlib import Path

import bpy

root = Path(__file__).resolve().parents[2]
table = json.loads((root / "src/games/common/scene/table-layout.json").read_text())
layout = json.loads((root / "src/games/common/scene/player-tray-layout.json").read_text())
tray = table["anchors"]["playerTray"]
inset = table["traySlotInset"]
left = tray["x"] - tray["width"] / 2 + inset
width = (tray["width"] - 2 * inset) / layout["bayCount"]

bpy.ops.wm.read_factory_settings(use_empty=True)
brass = bpy.data.materials.new("Restrained satin brass")
brass.use_nodes = True
shader = brass.node_tree.nodes.get("Principled BSDF")
shader.inputs["Base Color"].default_value = (0.52, 0.31, 0.095, 1)
shader.inputs["Roughness"].default_value = 0.25
shader.inputs["Metallic"].default_value = 0.82

for bay in range(1, layout["bayCount"]):
    bpy.ops.mesh.primitive_cube_add(
        size=1, location=(left + bay * width, -tray["z"], table["traySurfaceY"] + 0.010)
    )
    divider = bpy.context.object
    divider.scale = (0.003, tray["depth"] - 0.022, 0.010)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    divider.data.materials.append(brass)
    bevel = divider.modifiers.new("Eased edges", "BEVEL")
    bevel.width = 0.001
    bpy.ops.object.modifier_apply(modifier=bevel.name)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.join()
bpy.context.object.name = "Player tray denomination dividers"
bpy.ops.export_scene.gltf(
    filepath=str(root / "public/table/player-tray-dividers.glb"), export_format="GLB", export_yup=True
)
