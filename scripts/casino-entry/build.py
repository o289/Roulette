"""Build the lobby GLBs with Python 3.13, bpy==5.3.0 and numpy==2.5.5.

Blender X spans the entrance, Y points into the building, and Z is height.
glTF exports these as X, -Z, and Y respectively. All dimensions are metres.
Use --preview /path/to/directory to render the two review cameras with Cycles.
"""
import argparse
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector
import numpy as np


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "entry"
GAP = 1.43


def material(name, color, roughness, metallic=0, emission=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if emission:
        shader.inputs["Emission Color"].default_value = (*color, 1)
        shader.inputs["Emission Strength"].default_value = emission
    return mat


def marble_texture():
    size = 256
    y, x = np.mgrid[0:size, 0:size] / size
    ripple = (0.13 * np.sin(2 * pi * (x + y)) +
              0.055 * np.sin(2 * pi * (2 * x - 3 * y)) +
              0.017 * np.sin(2 * pi * (7 * x + 5 * y)))
    stream = x + y + ripple
    primary = np.exp(-54 * np.abs(np.sin(pi * stream)))
    branches = np.exp(-88 * np.abs(np.sin(pi * (3 * stream + .07 * np.cos(2 * pi * x)))))
    mottling = (1 + np.cos(2 * pi * (2 * x - y + ripple))) * .014
    stone = np.stack([.045 + mottling + primary * .15 + branches * .051,
                      .040 + mottling + primary * .104 + branches * .038,
                      .039 + mottling + primary * .076 + branches * .030,
                      np.ones_like(x)], axis=-1)
    img = bpy.data.images.new("Black marble with warm veins", size, size)
    img.pixels.foreach_set(stone.astype(np.float32).ravel())
    img.pack()
    return img


class Mesh:
    def __init__(self, materials, origin=(0, 0, 0)):
        self.materials = materials
        self.origin = Vector(origin)
        self.vertices = []
        self.faces = []
        self.indices = []

    def shape(self, vertices, faces, material_name):
        offset = len(self.vertices)
        self.vertices.extend(Vector(v) - self.origin for v in vertices)
        self.faces.extend(tuple(offset + i for i in f) for f in faces)
        self.indices.extend([self.materials.index(material_name)] * len(faces))

    def box(self, xyz, size, mat, angle=0):
        x, y, z = xyz
        a, b, c = (d / 2 for d in size)
        vertices = [(x + u * cos(angle) - v * sin(angle),
                     y + u * sin(angle) + v * cos(angle), z + w)
                    for u, v, w in [(-a,-b,-c),(a,-b,-c),(a,b,-c),(-a,b,-c),
                                     (-a,-b,c),(a,-b,c),(a,b,c),(-a,b,c)]]
        self.shape(vertices, ((3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)), mat)

    def rod(self, start, end, radius, mat, sides=6):
        start, end = Vector(start), Vector(end)
        along = (end - start).normalized()
        u = along.cross(Vector((0, 0, 1)))
        if u.length < 0.001:
            u = along.cross(Vector((1, 0, 0)))
        u.normalize()
        v = along.cross(u)
        ring = [radius * (cos(2 * pi * i / sides) * u + sin(2 * pi * i / sides) * v) for i in range(sides)]
        sides_faces = [(i, (i+1) % sides, (i+1) % sides + sides, i+sides) for i in range(sides)]
        self.shape([p + d for p in (start, end) for d in ring],
                   sides_faces + [tuple(reversed(range(sides))), tuple(range(sides, sides*2))], mat)

    def path(self, points, radius, mat, sides=4):
        for a, b in zip(points, points[1:]):
            if (Vector(a) - Vector(b)).length > 1e-6:
                self.rod(a, b, radius, mat, sides)

    def panel(self, x, y, z, width, height, line, mat):
        left, right, low, high = x - width / 2, x + width / 2, z - height / 2, z + height / 2
        self.path([(left,y,low),(right,y,low),(right,y,high),(left,y,high),(left,y,low)], line, mat)

    def arc(self, x, y, z, radius, start, end, line, mat, segments=22):
        sides = 8
        vertices = []
        for theta in np.linspace(start, end, segments + 1):
            for j in range(sides):
                angle = j * 2 * pi / sides
                surface = radius + line * cos(angle)
                vertices.append((x + surface*cos(theta), y + line*sin(angle), z + surface*sin(theta)))
        faces = []
        for i in range(segments):
            for j in range(sides):
                a = i*sides+j
                b = i*sides+(j+1) % sides
                faces.append((a,b,b+sides,a+sides))
        self.shape(vertices, faces, mat)

    def gem(self, x, y, z, radius, height, mat):
        ring = [(x + radius*cos(i*pi/4), y + radius*sin(i*pi/4), z) for i in range(8)]
        self.shape(ring + [(x, y, z+height/2),(x, y, z-height/2)],
                   [(i,(i+1)%8,8) for i in range(8)] + [((i+1)%8,i,9) for i in range(8)], mat)

    def finish(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        uv = mesh.uv_layers.new()
        for tag in self.materials:
            mesh.materials.append(bpy.data.materials[tag])
        for polygon, index in zip(mesh.polygons, self.indices):
            polygon.material_index = index
            a, b = sorted(sorted(range(3), key=lambda axis: abs(polygon.normal[axis]))[:2])
            for loop_index in polygon.loop_indices:
                pos = mesh.vertices[mesh.loops[loop_index].vertex_index].co + self.origin
                uv.data[loop_index].uv = (pos[a] * .86, pos[b] * .86)
        obj = bpy.data.objects.new(name, mesh)
        obj.location = self.origin
        bpy.context.collection.objects.link(obj)
        return obj


def materials():
    material("Lacquer", (.016, .012, .011), .32, .08)
    material("Wall", (.037, .027, .023), .69)
    material("Walnut", (.10, .046, .022), .40)
    material("Brass", (.58, .32, .11), .27, .63)
    material("Highlight", (.72, .49, .22), .31, .46)
    material("Porcelain", (.43, .36, .28), .29, .08)
    material("Frosted", (.53, .31, .12), .33, 0, .43)
    material("Warm glass", (.92, .62, .33), .30, .12, 1.9)
    material("Bronze glass", (.44, .23, .09), .22, .60, .08)
    stone = material("Marble", (.12, .10, .08), .31, .08)
    nodes = stone.node_tree.nodes
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = marble_texture()
    stone.node_tree.links.new(texture.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])


SURFACES = ["Lacquer", "Wall", "Walnut", "Brass", "Highlight", "Porcelain",
            "Frosted", "Warm glass", "Bronze glass", "Marble"]


def floor(mesh, start, rows, patterned):
    mesh.box((0, start + rows/2, -.075), (9.8, rows, .15), "Marble")
    for row in range(rows):
        y = start + row + .5
        for col in range(-4, 5):
            finish = "Porcelain" if patterned and (col + row) % 2 == 0 else "Marble"
            mesh.box((col, y, .002), (.982, .982, .004), finish)
            if patterned and col in (-1, 0, 1):
                accent = "Marble" if finish == "Porcelain" else "Highlight"
                mesh.box((col, y, .007), (.54, .54, .003), accent, pi/4)
    for x in (-2.51, 2.51):
        mesh.box((x, start + rows/2, .008), (.025, rows, .003), "Brass")


def door_leaf(sign):
    hinge = sign * GAP
    center = sign * (GAP + .014)/2
    m = Mesh(SURFACES, (hinge, .04, 0))
    width = GAP - .019
    m.box((center, .04, 1.66), (width, .155, 3.27), "Lacquer")
    m.box((center, -.053, 1.62), (width-.16, .041, 2.89), "Wall")
    m.box((center, -.079, 1.63), (width-.22, .016, 2.83), "Lacquer")
    for inset in (.064, .14):
        m.panel(center, -.083, 1.66, width-2*inset, 3.26-2*inset, .014 if inset == .064 else .009, "Brass")
    for radius in (.58, .77, .96, 1.15, 1.32):
        m.arc(0, -.094, 1.68, radius, 0 if sign > 0 else pi/2, pi/2 if sign > 0 else pi, .015, "Highlight")
    for angle in (.27, .57, .89, 1.23):
        points = [(sign*r*cos(angle), -.091, 1.68+r*sin(angle)) for r in (.76, 1.31)]
        m.rod(*points, .009, "Brass")
    for i, thickness in enumerate((.020, .011, .008)):
        rx, rz = .55-i*.105, .57-i*.10
        m.path([(0,-.107,1.19+rz),(sign*rx,-.107,1.19+rz*.55),
                (sign*rx,-.107,1.19-rz*.55),(0,-.107,1.19-rz)], thickness, "Highlight")
    for offset in (.64, .84, 1.04, 1.15):
        m.rod((sign*offset, -.096, .22), (sign*offset, -.096, 1.55), .012, "Brass")
    x = sign*.21
    m.box((x, -.12, 1.34), (.086, .063, .73), "Brass")
    m.rod((x,-.153,1.02),(x,-.153,1.64),.036,"Highlight",10)
    m.finish("DoorLeft" if sign < 0 else "DoorRight")


def door_surround():
    m = Mesh(SURFACES)
    floor(m, -7, 7, True)
    m.box((0,-2.8,4.47), (9.6,5.6,.18), "Wall")
    m.box((0,-.08,3.84), (3.19,.46,1.03), "Lacquer")
    for sign in (-1,1):
        m.box((sign*3.23,0,2.2), (3.58,.52,4.4), "Wall")
        m.box((sign*2.55,-.34,2.12), (1.7,.20,4.15), "Lacquer")
        for x in (1.50, 1.61, 1.72, 2.24, 2.90, 3.31):
            m.box((sign*x,-.464,2.13), (.04,.038,4.22), "Brass")
        m.box((sign*1.49,-.24,1.65), (.11,.31,3.30), "Highlight")
        m.box((sign*2.18,-.49,.18), (.41,.46,.34), "Marble")
        m.rod((sign*2.18,-.57,.35),(sign*2.18,-.57,1.49),.053,"Brass",10)
        m.gem(sign*2.18,-.57,1.58,.145,.36,"Warm glass")
        for i in range(8):
            angle = i*pi/4
            m.rod((sign*2.18,-.57,1.38),
                  (sign*2.18+.161*cos(angle),-.57+.161*sin(angle),1.58),.009,"Brass")
            m.rod((sign*2.18+.161*cos(angle),-.57+.161*sin(angle),1.58),
                  (sign*2.18,-.57,1.78),.009,"Brass")
    m.box((0,-.22,3.35),(3.05,.27,.09),"Highlight")
    m.box((0,-.45,3.83),(3.77,.08,.055),"Brass")
    m.box((0,-.58,4.16),(3.67,.04,.08),"Frosted")
    m.panel(0,-.468,2.16,3.28,4.22,.023,"Brass")
    for radius in (1.47, 1.55, 1.64):
        m.arc(0,-.508,1.96,radius,0,pi,.022,"Highlight",32)
    m.finish("Entrance")


def reception():
    m = Mesh(SURFACES)
    floor(m, 0, 11, False)
    m.box((0,5.4,4.5), (9.5,10.8,.18), "Wall")
    m.box((0,10.57,2.2), (9.4,.18,4.4), "Walnut")
    m.box((0,10.43,2.15), (9.4,.12,4.27), "Wall")
    for sign in (-1, 1):
        m.box((sign*4.55,5.35,2.15), (.24,10.7,4.3), "Wall")
        for z in (.20,1.0,3.83,4.06):
            m.rod((sign*4.39,0,z),(sign*4.39,10.5,z),.031,"Brass")
        for depth in (1.5,4.3,7.15,9.88):
            m.box((sign*4.32,depth,2.15), (.26,.21,4.3), "Marble")
            m.box((sign*4.15,depth,2.16), (.025,.073,4.27), "Frosted")
        for z in (1.26,2.64):
            m.gem(sign*2.86,10.13,z,.16,.32,"Warm glass")
        m.rod((sign*2.86,10.22,1.10),(sign*2.86,10.22,3.35),.035,"Brass")
        m.panel(sign*2.93,10.33,1.87,2.05,3.26,.026,"Brass")
        for i in range(10):
            m.rod((sign*(2.13+i*.16),10.35,.31),(sign*(2.13+i*.16),10.35,3.45),.015,"Walnut")
    for r in (1.26,1.38,1.52):
        m.arc(0,10.29,2.36,r,0,pi,.052,"Brass",32)
        for sign in (-1,1):
            m.rod((sign*r,10.29,.15),(sign*r,10.29,2.36),.051,"Brass")
    outline = [(-1.22,10.31,.135),(1.22,10.31,.135)]
    outline.extend((1.22*cos(t),10.31,2.36+1.22*sin(t)) for t in np.linspace(0, pi, 37))
    m.shape(outline, [tuple(range(len(outline)))], "Bronze glass")
    for i in range(-12,13):
        x = .093*i
        m.path([(x,10.22,1.0),(x*.44,10.22,1.58),
                (x,10.22,2.14),(x*.73,10.22,2.58)], .009, "Highlight")
    for half_width in (1.68, 2.22):
        for sign in (-1, 1):
            m.rod((sign*half_width,1.1,4.28),(sign*half_width,10.5,4.28),.044,"Frosted")
    for i in range(14):
        a = i*2*pi/14
        m.rod((.44*cos(a),9.10+.44*sin(a),4.15),
              (.71*cos(a),9.10+.71*sin(a),3.69),.020,"Highlight")
        for ring in range(3):
            radius = (.74,.51,.29)[ring]
            z = 3.76-ring*.18+sin(i*3+ring)*.045
            m.gem(radius*cos(a),9.10+radius*sin(a),z,.041,.185,"Warm glass")
    m.box((0,8.37,.59),(3.68,1.06,1.13),"Marble")
    m.box((0,8.32,1.19),(3.96,1.25,.15),"Marble")
    m.box((0,8.32,1.107),(3.94,1.23,.036),"Highlight")
    m.box((0,8.33,.085),(3.84,1.12,.145),"Marble")
    m.box((0,7.823,.253),(3.68,.055,.07),"Brass")
    m.box((0,7.813,.36),(3.44,.045,.13),"Frosted")
    for x in np.linspace(-1.67,1.67,44):
        m.rod((x,7.79,.293),(x,7.79,.44),.013,"Brass")
    for sign, name in [(-1,"CreateRoom"),(1,"JoinRoom")]:
        x = sign*.89
        m.box((x,7.805,.78),(1.57,.052,.43),"Lacquer")
        m.panel(x,7.763,.78,1.60,.452,.017,"Brass")
        for suffix, position in [(name+"TopLeft",(x-.762,7.755, .982)),
                                 (name+"BottomRight",(x+.762,7.755,.578))]:
            marker = bpy.data.objects.new(suffix, None)
            marker.location = position
            bpy.context.collection.objects.link(marker)
    m.finish("Reception")


def export(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT / name), export_format="GLB", export_lights=False,
                              export_cameras=False, export_apply=True)


def review(which, destination):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.world = bpy.data.worlds.new("Review ambient")
    scene.world.color = (.29, .21, .16)
    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    camera = bpy.data.objects.new("Review camera", bpy.data.cameras.new("Review camera"))
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    camera.location = (0,-5.65,1.88) if which == "door" else (0,4.45,1.61)
    target = Vector((0,0,1.83) if which == "door" else (0,8,1.61))
    camera.rotation_euler = (target-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.lens = 28
    for sign in (-1,1):
        light = bpy.data.lights.new("Soft warm light", "AREA")
        light.energy = 430
        light.color = (1,.82,.61)
        light.shape = "DISK"
        light.size = 3
        obj = bpy.data.objects.new("Soft warm light", light)
        bpy.context.collection.objects.link(obj)
        obj.location = (sign*2.3, camera.location.y+.8, 3.85)
        obj.rotation_euler = (target-obj.location).to_track_quat("-Z","Y").to_euler()
    destination.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(destination / (which + ".png"))
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", type=Path)
    args = parser.parse_args()
    for file_name, body in [("entrance", door_surround), ("reception", reception)]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        materials()
        body()
        if file_name == "entrance":
            door_leaf(-1)
            door_leaf(1)
        export(file_name + ".glb")
        if args.preview:
            review("door" if file_name == "entrance" else "reception", args.preview)
