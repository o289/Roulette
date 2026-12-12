"""Regenerate public/table/dolly.glb with Blender's bpy 5.3.0."""
from math import cos, pi, sin
from pathlib import Path

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
# Radii and heights in meters. The first ring sits on the felt or top coin.
profile = [
    (.0152, 0), (.0166, .0008), (.0170, .0024), (.0170, .039),
    (.0166, .0405), (.0106, .0418), (.0075, .044), (.0070, .047),
]
for step in range(22):
    angle = -pi * .365 + (pi * .365 + pi / 2) * step / 22
    profile.append((.0174 * cos(angle), .065 + .019 * sin(angle)))

segments = 48
vertices = [
    (radius * cos(2 * pi * segment / segments),
     radius * sin(2 * pi * segment / segments), height)
    for radius, height in profile for segment in range(segments)
]
vertices.append((0, 0, .084))
faces = [tuple(reversed(range(segments)))]
for ring in range(len(profile) - 1):
    for segment in range(segments):
        near = ring * segments + segment
        next_near = ring * segments + (segment + 1) % segments
        faces.append((near, next_near, next_near + segments, near + segments))
last_ring = (len(profile) - 1) * segments
for segment in range(segments):
    faces.append((last_ring + segment, last_ring + (segment + 1) % segments, len(vertices) - 1))

mesh = bpy.data.meshes.new("Dolly profile")
mesh.from_pydata(vertices, [], faces)
mesh.update()
for face in mesh.polygons:
    face.use_smooth = face.index > 0
dolly = bpy.data.objects.new("Dolly", mesh)
bpy.context.collection.objects.link(dolly)
acrylic = bpy.data.materials.new("Clear acrylic")
acrylic.use_nodes = True
surface = acrylic.node_tree.nodes.get("Principled BSDF")
surface.inputs["Base Color"].default_value = (1, 1, 1, 1)
surface.inputs["Transmission Weight"].default_value = 1
surface.inputs["IOR"].default_value = 1.49
surface.inputs["Roughness"].default_value = .09
mesh.materials.append(acrylic)
root = Path(__file__).resolve().parents[2]
bpy.ops.export_scene.gltf(filepath=str(root / "public/table/dolly.glb"), export_format="GLB")
