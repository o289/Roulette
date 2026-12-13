"""Build the editable scene, the two browser GLBs and the inspection views."""
import argparse
import json
from math import cos, pi, sin, tau
from pathlib import Path
import re

import bpy
import bmesh
from mathutils import Matrix, Vector

from geometry import (axial_detail, bead, bevel, deflector, fret, group, mesh,
                      pocket, point, sphere, turned)
from textures import hdr_environment, wood_maps

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/game/wheel"
DEFAULT_OUTPUT = ROOT / "public" / "roulette"
DEFAULT_REVIEW = ROOT / "assets" / "roulette-review"
SIZE = json.loads((SOURCE / "wheel-geometry.json").read_text())
DATA = (ROOT / "shared/roulette.ts").read_text()


def pocket_order(variant):
    return [int(n) for n in re.search(rf"{variant.upper()}_ORDER = \[([\d,\s]+)\]", DATA)[1].split(",")]


DOUBLE_ZERO = int(re.search(r"DOUBLE_ZERO = (\d+)", DATA)[1])
RED = {int(n) for n in re.search(r"EUROPEAN_RED_NUMBERS = new Set\(\[([\d,\s]+)\]", DATA)[1].split(",")}
JEWELS = {38: ("Ruby", "a71930"), 39: ("Sapphire", "2474b8"), 40: ("Emerald", "23845c"),
          41: ("Amethyst", "8753a5"), 42: ("Topaz", "d68d28"), 43: ("Onyx", "262522")}
assert len(RED) == 18


def linear(channel):
    return channel / 12.92 if channel < .04045 else ((channel+.055)/1.055)**2.4


def paint(name, hexa, metal=0, roughness=.3, coat=0, coat_roughness=.2):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    color = tuple(linear(int(hexa[i:i+2], 16)/255) for i in (0, 2, 4))+(1,)
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Coat Weight"].default_value = coat
    shader.inputs["Coat Roughness"].default_value = coat_roughness
    mat.diffuse_color = color
    return mat


def load_image(path, srgb=True):
    image = bpy.data.images.load(str(path), check_existing=True)
    if not srgb:
        image.colorspace_settings.name = "Non-Color"
    return image


def finish_materials(textures):
    wood = paint("Walnut burl • satin lacquer", "815035", coat=.66, coat_roughness=.15)
    nodes, links = wood.node_tree.nodes, wood.node_tree.links
    shader = nodes.get("Principled BSDF")
    maps = {}
    for key in ("color", "normal", "roughness"):
        node = nodes.new("ShaderNodeTexImage")
        node.label = key
        node.image = load_image(textures / f"walnut-{key}.png", srgb=key == "color")
        maps[key] = node
    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"
    for node in maps.values():
        links.new(uv.outputs["UV"], node.inputs["Vector"])
    normal = nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = .50
    links.new(maps["normal"].outputs["Color"], normal.inputs["Color"])
    links.new(normal.outputs["Normal"], shader.inputs["Normal"])
    links.new(maps["color"].outputs["Color"], shader.inputs["Base Color"])
    links.new(maps["roughness"].outputs["Color"], shader.inputs["Roughness"])
    return {
        "wood": wood,
        "base": paint("Piano black • sealed body", "211410", roughness=.31, coat=.48),
        "track": paint("Garnite-inspired • polished racetrack", "251b18", roughness=.23, coat=.36),
        "gold": paint("Polished gold plate", "d7aa6d", metal=1, roughness=.20),
        "satin": paint("Satin warm metal", "b89768", metal=.94, roughness=.32),
        "black": paint("Ebony numberplate", "171518", roughness=.30, coat=.23),
        "red": paint("Oxblood enamel", "992721", roughness=.33, coat=.27),
        "green": paint("Green single-zero enamel", "1a6243", roughness=.34, coat=.24),
        "ink": paint("Warm ivory numerals", "f8e3bc", roughness=.48),
        "ball": paint("Ivory-white roulette ball", "f7efdc", roughness=.19, coat=.22),
        "jewel_gold": paint("Jewelry pocket • engraved gold", "d6ad68", metal=.86, roughness=.22, coat=.32),
        **{f"jewel_{number}": paint(f"{name} faceted gemstone", color, metal=.13, roughness=.18, coat=.72, coat_roughness=.12)
           for number, (name, color) in JEWELS.items()},
    }


def gem_decal_material(textures):
    """Generate one RGBA atlas of six transparent, faceted gemstone silhouettes."""
    width, height, tile = 192, 128, 64
    palette = ["a71930", "2474b8", "23845c", "8753a5", "d68d28", "262522"]
    pixels = [0.0] * (width * height * 4)

    def rgb(color):
        return tuple(int(color[i:i+2], 16) / 255 for i in (0, 2, 4))

    def inside(px, py, polygon):
        hit = False
        j = len(polygon) - 1
        for i, (x, y) in enumerate(polygon):
            xj, yj = polygon[j]
            if ((y > py) != (yj > py)) and px < (xj-x) * (py-y) / (yj-y) + x:
                hit = not hit
            j = i
        return hit

    facets = [([(12,24),(22,10),(42,10),(52,24)], 1.45), ([(12,24),(52,24),(45,48),(32,59),(19,48)], .62),
              ([(12,24),(22,10),(32,34),(19,48)], .92), ([(22,10),(42,10),(32,34)], 1.65),
              ([(42,10),(52,24),(45,48),(32,34)], 1.12), ([(19,48),(32,34),(45,48),(32,59)], .82)]
    silhouette = [(12,24),(22,10),(42,10),(52,24),(45,48),(32,59),(19,48)]
    for index, base in enumerate(palette):
        ox, oy = (index % 3) * tile, (index // 3) * tile
        for y in range(tile):
            for x in range(tile):
                alpha, color = 0, (0, 0, 0)
                for polygon, factor in facets:
                    if inside(x+.5, y+.5, polygon):
                        alpha = 1
                        color = tuple(max(0, min(1, channel * factor)) for channel in rgb(base))
                if inside(x+.5, y+.5, silhouette) and min(abs(y-10), abs(x-12), abs(x-52), abs(y-59)) < 1.5:
                    alpha = 1
                    color = tuple(channel * .35 for channel in rgb(base))
                at = ((oy+y) * width + ox+x) * 4
                pixels[at:at+4] = [*color, alpha]
    image = bpy.data.images.new("Pocket gemstones • transparent RGBA atlas", width=width, height=height, alpha=True)
    image.pixels.foreach_set(pixels)
    image.filepath_raw = str(textures / "gem-atlas.png")
    image.file_format = "PNG"
    image.save()
    image.pack()
    material = bpy.data.materials.new("Transparent faceted gemstones • pocket decals")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes.get("Principled BSDF")
    shader.inputs["Metallic"].default_value = .08
    shader.inputs["Roughness"].default_value = .22
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    links.new(texture.outputs["Alpha"], shader.inputs["Alpha"])
    material.surface_render_method = "DITHERED"
    return material


def turn_housing(fixed, materials):
    r = SIZE["outerRadius"]
    h = SIZE["trackWallTop"]
    profile = [(0.374, h-.001), (.376, h+.003), (.381, h+.005), (.389, h+.005),
               (.404, h+.001), (.413, h-.004), (.418, h-.010), (r, h-.017),
               (r, .123), (.419, .114), (.415, .107), (.411, .102),
               (.406, .094), (.405, .080), (.402, .076), (.393, .077),
               (.387, .104), (.381, h-.012)]
    turned("Walnut crown and rounded shoulder", profile, materials["wood"], fixed, closed=True, grain="housing")
    skirt = [(.349, .089), (.403, .087), (.411, .080), (.412, .070), (.411, .054),
             (.407, .046), (.405, .024), (.406, .012), (.404, .004), (.398, -.002),
             (.389, -.007), (.387, -.014), (.381, -.019), (.347, -.019)]
    turned("Deep lacquered lower body", skirt, materials["base"], fixed, closed=True)
    plinth = [(.345, .006), (.378, .005), (.386, .000), (.387, -.014),
              (.384, -.020), (.372, -.024), (.367, -.029), (.364, -.066),
              (.358, -.072), (.349, -.074), (.345, -.074)]
    turned("Recessed plinth", plinth, materials["base"], fixed, closed=True)
    bead("Outer metal tramline", .418, h-.010, .00155, .0012, materials["gold"], fixed)
    bead("Shoulder inlay", .411, .102, .002, .00155, materials["gold"], fixed)
    bead("Lower metal binding", .407, .046, .00165, .0031, materials["satin"], fixed)


def turn_track(fixed, materials):
    profile = SIZE["track"]
    # The running surface is the same measured/generated profile used by Rapier.
    # Continue from its final point into the retaining wall; do not add the old
    # backwards (.374, .139) segment, which created a visible/physical mismatch.
    track = [*profile[2:], (profile[-1][0], SIZE["trackWallTop"]), (.378, SIZE["trackWallTop"]+.001),
             (.380, SIZE["trackWallTop"]-.003), (.380, .109), (.358, .104), (.335, .092)]
    turned("Concave running track and retaining wall", track, materials["track"], fixed,
           closed=True, grain="turned")
    bead("Track lip • thin plated trim", .376, SIZE["trackWallTop"], .0015, .0010, materials["satin"], fixed)
    turned("Fixed descending bowl", [*profile[:3], (.338, .104), (.334, .086),
                                     (.322, .047), (.3208, .047)],
           materials["wood"], fixed, closed=True)
    bead("Fixed inner edge", .322, .053, .00085, .00095, materials["satin"], fixed)


def turn_cone(rotor, materials):
    config = SIZE["cone"]
    r0, h0, r1, h1 = (config[k] for k in ("innerRadius", "innerHeight", "outerRadius", "outerHeight"))
    profile = [(r0+(r1-r0)*i/22, h0+(h1-h0)*i/22 + .006*((i/22)**2-i/22))
               for i in range(23)]
    turned("Rotating walnut cone", [*profile, (r1, .038), (.242, .035), (r0, .125)],
           materials["wood"], rotor, closed=True, grain="veneer")
    turned("Inner pocket wall", list(reversed([(r1-.0017, .019), (r1, .020),
                                  (r1, .0492), (r1-.00055, h1),
                                  (r1-.0031, h1+.0012), (r1-.005, .053)])),
           materials["gold"], rotor, closed=True)
    thickness = .0015
    turned("Cast rotor shell", [(.0006, .007), (.291, .007), (.297, .011),
                                (.296, .021), (.288, .021), (.0006, .021)],
           materials["base"], rotor, closed=True)
    bead("Cone bearing trim", .053, .150, thickness, .0018, materials["satin"], rotor)


def engrave(number, angle, radial, base, slope, materials, rotor):
    label = bpy.data.curves.new(f"{number:02d} numeral shape", "FONT")
    label.body = "00" if number == DOUBLE_ZERO else str(number)
    label.align_x = "CENTER"
    label.align_y = "CENTER"
    label.size = .029
    label.resolution_u = 5
    obj = bpy.data.objects.new(f"Numeral {number:02d}", label)
    bpy.context.collection.objects.link(obj)
    obj.parent = rotor
    outward = Vector(point(1, angle, slope)).normalized()
    tangent = Vector(point(1, angle+pi/2, 0))
    normal = tangent.cross(outward)
    basis = Matrix((tangent, outward, normal)).transposed().to_4x4()
    basis.translation = Vector(point(radial, angle, base)) + .00008*normal
    obj.matrix_basis = basis
    obj.data.materials.append(materials["ink"])
    # Convert Bfont outlines before export so all browsers see the same glyphs.
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return bpy.context.object


def turn_number_ring(rotor, materials, order):
    pocket_specs, config = SIZE["pockets"], SIZE["numberRing"]
    inside, h0 = pocket_specs["outerRadius"], pocket_specs["outerLipHeight"]
    outside, h1 = config["outerRadius"], config["outerHeight"]
    stride = tau / len(order)
    slope = (h1-h0)/(outside-inside)
    for index, number in enumerate(order):
        a = index*stride
        color = materials["jewel_gold"] if number in JEWELS else pocket_material(number, materials)
        profile = [(inside+.0008, h0+slope*.0008), (outside-.0007, h1-slope*.0007)]
        turned(f"Number plate {number:02d}", profile, color, rotor,
               segments=8, angle_start=a-stride/2, angle_span=stride)
        if number in JEWELS:
            faceted_jewel(number, a, (inside+outside)/2, (h0+h1)/2, slope, materials["gem_decal"], rotor)
        else:
            engrave(number, a, (inside+outside)/2, (h0+h1)/2, slope, materials, rotor)
    turned("Outer lip and number ring backing",
           [(inside+.002, h0-.003), (outside-.001, h1-.003), (outside, h1-.001),
            (outside, h1-.011), (inside+.002, .016), (inside, .019), (inside, h0-.002)],
           materials["base"], rotor, closed=True)
    turned("Outer radial wall of pockets", [(inside, .021), (inside, h0-.0015),
                                             (inside+.0012, h0), (inside+.0022, h0-.0001),
                                             (inside+.0022, .020)],
           materials["satin"], rotor, closed=True)
    bead("Number ring outer brightwork", outside-.001, h1, .00135, .0013, materials["gold"], rotor)


def pocket_material(number, materials):
    if number in JEWELS:
        return materials["jewel_gold"]
    return materials["green" if number in (0, DOUBLE_ZERO) else "red" if number in RED else "black"]


def faceted_jewel(number, angle, radial, base, slope, material, rotor):
    """Place an RGBA gemstone decal on the sloped golden number plate."""
    tangent = Vector((cos(angle), -sin(angle), 0))
    outward = Vector((sin(angle), cos(angle), slope)).normalized()
    normal = tangent.cross(outward).normalized()
    center = Vector(point(radial, angle, base)) + normal * .00016
    half = .0135
    vertices = [center-tangent*half-outward*half, center+tangent*half-outward*half,
                center+tangent*half+outward*half, center-tangent*half+outward*half]
    obj = mesh(f"{JEWELS[number][0]} transparent pocket decal", vertices, [(0, 1, 2, 3)], material, rotor)
    uv = obj.data.uv_layers.new(name="UVMap")
    col, row = (number-38) % 3, (number-38) // 3
    inset = .02
    u0, u1 = (col+inset)/3, (col+1-inset)/3
    v0, v1 = row/2+inset/2, (row+1)/2-inset/2
    for loop_index, value in zip(obj.data.polygons[0].loop_indices, [(u0,v0),(u1,v0),(u1,v1),(u0,v1)]):
        uv.data[loop_index].uv = value


def turn_turret(rotor, materials):
    # Beaded flange, fluted tapered grip, neck and finial.
    profile = [(.0005,.145), (.044,.145), (.050,.148), (.052,.152), (.052,.156),
               (.049,.160), (.046,.161), (.047,.165), (.044,.170), (.039,.172),
               (.040,.178), (.035,.180), (.028,.185), (.022,.194), (.018,.206),
               (.017,.218), (.0175,.225), (.021,.231), (.028,.234), (.031,.237),
               (.031,.242), (.026,.245), (.018,.249), (.012,.254), (.013,.257),
               (.017,.260), (.019,.265), (.019,.271), (.016,.278), (.010,.283),
               (.004,.285), (.0004,.286)]
    turned("Plated turned turret and finial", list(reversed(profile)), materials["gold"], rotor)
    for i in range(24):
        a = i*tau/24
        axial_detail(f"Turret flute {i+1:02d}", point(.032, a, .186), point(.019, a, .221),
                     [(0,.0001), (.15,.00115), (.72,.001), (1,.0001)], materials["satin"], rotor, segments=8)
    for i in range(4):
        a = i*tau/4+tau/8
        axial_detail(f"French-style arm {i+1}", point(.024, a, .239), point(.135, a, .241),
                     [(0,.007), (.06,.008), (.11,.006), (.25,.0042), (.66,.0031),
                      (.84,.0043), (.90,.0055), (1,.0055)], materials["gold"], rotor)
        sphere(f"Arm end {i+1}", .025, materials["gold"], rotor, point(.139, a, .241), 28, 14)
    bead("Turret foot trim", .047, .164, .0017, .0015, materials["satin"], rotor)


def build(fixed, rotor, ball_root, materials, order):
    turn_housing(fixed, materials)
    yield "01-housing", (0, -.92, .74), (0, 0, .075), 1.02
    turn_track(fixed, materials)
    yield "02-track", (.01,.01,.57), (.14,-.335,.13), .44
    yield "03-bowl", (.04,-.02,.56), (.18,-.27,.10), .39
    stops = SIZE["deflectors"]
    for i in range(stops["count"]):
        deflector(f"Ball stop {i+1:02d}", (i+.5)*tau/stops["count"], stops, SIZE["track"],
                  materials["gold"], fixed)
    yield "04-deflectors", (.06,.02,.60), (.129,-.305,.104), .30
    turn_cone(rotor, materials)
    yield "05-cone", (0, -.60, .48), (0, 0, .08), .62
    turn_number_ring(rotor, materials, order)
    yield "06-number-ring", (0, 0, 1.25), (0, 0, 0), .93
    stride = tau/len(order)
    for i, n in enumerate(order):
        pocket(f"Pocket {n:02d}", i*stride, stride/2, SIZE["pockets"], pocket_material(n, materials), rotor)
    yield "07-pockets", (.21, -.56, .47), (.13, -.23, .031), .30
    for i, n in enumerate(order):
        fret(f"Separator after {n:02d}", (i+.5)*stride, SIZE["pockets"], materials["gold"], rotor)
    yield "08-frets", (.21, -.56, .47), (.13, -.23, .031), .30
    turn_turret(rotor, materials)
    yield "09-turret", (.40, -.57, .49), (0, 0, .189), .39
    sphere("Ivorine • 18 mm", 2*SIZE["ballRadius"], materials["ball"], ball_root)
    ball_root.location = point(.272, 15*stride, SIZE["pockets"]["floorHeight"]+SIZE["ballRadius"])
    yield "10-ball", (-.03,-.05,.55), tuple(ball_root.location), .16


def studio(environment):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_percentage = 100
    scene.unit_settings.system = "METRIC"
    world = bpy.data.worlds.new("Salon lighting • generated HDRI")
    scene.world = world
    world.use_nodes = True
    env = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
    env.image = load_image(environment)
    background = world.node_tree.nodes.get("Background")
    world.node_tree.links.new(env.outputs["Color"], background.inputs["Color"])
    background.inputs["Strength"].default_value = .73
    ground = paint("Studio felt", "082c20", roughness=.92)
    stage = mesh("Studio felt only", [(-5,-5,-.075),(5,-5,-.075),(5,5,-.075),(-5,5,-.075)],
                 [(0,1,2,3)], ground, None)
    light = bpy.data.lights.new("Warm softbox", "AREA")
    light.energy = 38
    light.color = (1, .83, .65)
    light.shape = "RECTANGLE"
    light.size, light.size_y = .65, .26
    box = bpy.data.objects.new(light.name, light)
    bpy.context.collection.objects.link(box)
    box.location = (.98, -.52, 1.10)
    box.rotation_euler = (Vector((0, 0, .08))-box.location).to_track_quat("-Z", "Y").to_euler()
    camera_data = bpy.data.cameras.new("Review camera")
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    bpy.context.collection.objects.link(camera)
    camera.data.type = "ORTHO"
    scene.camera = camera
    return scene, camera, stage


def inspect(scene, camera, folder, view, width, samples):
    name, location, target, span = view
    camera.location = location
    camera.rotation_euler = (Vector(target)-camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = span
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width*.76)
    scene.cycles.samples = samples
    scene.render.filepath = str(folder / f"{name}.png")
    bpy.ops.render.render(write_still=True)


def section(scene, camera, folder, fixed, rotor, ball, width, samples):
    copies = []
    for root in (fixed, rotor):
        for obj in root.children:
            if obj.type != "MESH":
                continue
            copy = obj.copy()
            copy.data = obj.data.copy()
            bpy.context.collection.objects.link(copy)
            copy.parent = None
            copy.matrix_world = obj.matrix_world
            cut = bmesh.new()
            cut.from_mesh(copy.data)
            inverse = copy.matrix_world.inverted()
            bmesh.ops.bisect_plane(cut, geom=list(cut.verts)+list(cut.edges)+list(cut.faces),
                                  dist=1e-6, plane_co=inverse @ Vector((0,0,0)),
                                  plane_no=copy.matrix_world.to_3x3().transposed() @ Vector((0,1,0)),
                                  clear_inner=True)
            cut.to_mesh(copy.data)
            cut.free()
            copies.append((copy, obj))
            obj.hide_render = True
    for obj in ball.children:
        obj.hide_render = True
    try:
        inspect(scene, camera, folder, ("section", (.01,-1.13,.34),(0,0,.09),.96), width, samples)
    finally:
        for copy, original in copies:
            original.hide_render = False
            bpy.data.objects.remove(copy, do_unlink=True)
        for obj in ball.children:
            obj.hide_render = False


def export(path, roots, *, extras=False):
    bpy.ops.object.select_all(action="DESELECT")
    for root in roots:
        root.select_set(True)
        for child in root.children_recursive:
            child.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True,
                              export_apply=True, export_extras=extras, export_yup=True,
                              export_cameras=False, export_lights=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--review", type=Path, default=DEFAULT_REVIEW)
    parser.add_argument("--renders", choices=("none", "final", "all"), default="all")
    parser.add_argument("--width", type=int, default=1200)
    parser.add_argument("--samples", type=int, default=36)
    parser.add_argument("--variant", choices=("european", "american", "jewelry"), default="european")
    options = parser.parse_args()
    order = pocket_order(options.variant)
    pocket_count = {"european": 37, "american": 38, "jewelry": 44}[options.variant]
    assert set(order) == set(range(pocket_count)) and len(order) == len(set(order))

    output, review = options.output.resolve(), options.review.resolve()
    textures, steps = review / "textures", review / "parts"
    for folder in (output, review, textures):
        folder.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.use_file_compression = True
    wood_maps(textures)
    hdr_environment(output / "salon.hdr")
    materials = finish_materials(textures)
    materials["gem_decal"] = gem_decal_material(textures)
    scene, camera, _ = studio(output / "salon.hdr")
    fixed, rotor, ball = map(group, ("WheelFixed", "WheelRotor", "RouletteBall"))
    for view in build(fixed, rotor, ball, materials, order):
        if options.renders == "all":
            steps.mkdir(exist_ok=True)
            inspect(scene, camera, steps, view, min(options.width, 680), min(options.samples, 14))

    view = ("three-quarter", (.27,-.76,.99), (0,0,.085), 1.05)
    camera.location = view[1]
    camera.rotation_euler = (Vector(view[2])-camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = view[3]
    scene.render.resolution_x, scene.render.resolution_y = options.width, round(options.width*.76)
    scene.cycles.samples = options.samples
    bpy.ops.file.pack_all()
    blend_name = "roulette-jewelry.blend" if options.variant == "jewelry" else "roulette.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(review / blend_name))

    wheel_asset = {"european": "roulette-wheel.glb", "american": "roulette-wheel-american.glb",
                   "jewelry": "roulette-wheel-jewelry.glb"}[options.variant]
    export(output / wheel_asset, (fixed, rotor))
    ball.location = (0, 0, 0)
    bpy.context.view_layer.update()
    export(output / "roulette-ball.glb", (ball,))
    ball.location = point(.272, 15*tau/len(order), SIZE["pockets"]["floorHeight"]+SIZE["ballRadius"])
    bpy.context.view_layer.update()

    if options.renders != "none":
        for shot in (
            ("top", (0,0,1.5), (0,0,0), 1.15),
            view,
            ("side", (.08,-1.38,.175), (0,0,.10), .95),
            ("rotor", (.34,-.48,.48), (0,0,.157), .50),
            ("pockets", (.03,-.22,.60), (.148,-.232,.028), .25),
            ("track", (.01,.05,.54), (.16,-.307,.132), .32),
        ):
            inspect(scene, camera, review, shot, options.width, options.samples)
        section(scene, camera, review, fixed, rotor, ball, options.width, options.samples)


if __name__ == "__main__":
    main()
