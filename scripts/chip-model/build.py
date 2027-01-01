"""カジノチップの3Dモデル(public/chips/casino-chip.glb)を作る。

直径39mm・厚さ3.3mmの回転体。本体と面は白にして、色は画面側がチップごと(金額ごと)に付ける。
縁の8か所の象牙色、中央の象牙色の円、金色の輪は、どの金額でも同じ。金額の文字は画面側が描く。
"""
import argparse, math, random, re, sys
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets/chip-review'
TEXTURES = OUT / 'textures'
RENDERS = OUT / 'renders'
TEXTURES.mkdir(parents=True, exist_ok=True)
RENDERS.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument('--renders', choices=['none', 'all'], default='all')
arglist = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ARGS, _ = parser.parse_known_args(arglist)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for d in bpy.data.materials:
    bpy.data.materials.remove(d)


def mat(name, color, metallic=0.0, rough=0.3):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = rough
    return m


body = mat('Chip_Clay', (1, 1, 1), .08, .29)
face = mat('Chip_Face', (1, 1, 1), .04, .34)
ivory = mat('Ivory_Inlay', (.88, .81, .64), .02, .28)
gold = mat('Champagne_Gold', (.72, .43, .13), .72, .25)

# glTF書き出し時に埋め込む、決定論的なタンジェント空間法線/粗さPNG。
random.seed(4217)
S = 128
normal = bpy.data.images.new('chip_normal_micro', width=S, height=S, alpha=False)
roughimg = bpy.data.images.new('chip_roughness_micro', width=S, height=S, alpha=False)
pix = []
rp = []
for y in range(S):
    for x in range(S):
        # ほぼ平坦なタンジェント法線の周囲に、ごく弱い確率的なXY傾斜を加える。
        nx = random.uniform(-.055, .055)
        ny = random.uniform(-.055, .055)
        nz = math.sqrt(max(0, 1 - nx * nx - ny * ny))
        pix.extend((.5 + nx * .5, .5 + ny * .5, .5 + nz * .5, 1))
        q = random.uniform(.30, .40)
        rp.extend((q, q, q, 1))
normal.pixels[:] = pix
roughimg.pixels[:] = rp
normal.filepath_raw = str(TEXTURES / 'chip_normal.png')
normal.file_format = 'PNG'
normal.save()
roughimg.filepath_raw = str(TEXTURES / 'chip_roughness.png')
roughimg.file_format = 'PNG'
roughimg.save()
for material in (body, face):
    nt = material.node_tree
    bs = nt.nodes.get('Principled BSDF')
    uv = nt.nodes.new('ShaderNodeTexCoord')
    ni = nt.nodes.new('ShaderNodeTexImage')
    ni.image = normal
    ni.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(uv.outputs['UV'], ni.inputs['Vector'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = .28
    nt.links.new(ni.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bs.inputs['Normal'])
    ri = nt.nodes.new('ShaderNodeTexImage')
    ri.image = roughimg
    ri.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(uv.outputs['UV'], ri.inputs['Vector'])
    nt.links.new(ri.outputs['Color'], bs.inputs['Roughness'])

# 直径39mm・厚さ3.30mmの閉じた回転体。面の中心は±1.51mmで、浅い傾斜面を介してくぼませる。
N = 96
profile = [(.00001, -.00151), (.0106, -.00151), (.0110, -.00148), (.01135, -.00138), (.01165, -.00165),
           (.01225, -.00165), (.01252, -.00165), (.01505, -.00165), (.01515, -.00161), (.01530, -.00165),
           (.01855, -.00165), (.01908, -.00127), (.0195, -.00096), (.0195, .00096), (.01908, .00127),
           (.01855, .00165), (.01530, .00165), (.01515, .00161), (.01505, .00165), (.01252, .00165),
           (.01225, .00165), (.01165, .00165), (.01135, .00138), (.0110, .00148), (.0106, .00151),
           (.00001, .00151)]
verts = []
for rad, z in profile:
    for j in range(N):
        a = 2 * pi * j / N
        verts.append((rad * cos(a), rad * sin(a), z))
BODY, FACE, IVORY, GOLD = range(4)
faces = []
mids = []
for k in range(len(profile) - 1):
    for j in range(N):
        j2 = (j + 1) % N
        faces.append((k * N + j, k * N + j2, (k + 1) * N + j2, (k + 1) * N + j))
        a = 2 * pi * (j + .5) / N
        sector = (a / (2 * pi / 8)) % 1.0
        if (sector < .19 or sector > .81) and 10 <= k <= 15:
            mi = IVORY  # 縁の8か所
        elif k == 24:
            mi = IVORY  # 上の面の中央の円(直径21.2mm)。金額の文字を載せる。
        elif k in (7, 8, 16, 17, 22, 23):
            mi = GOLD  # 面の外側の細い輪と、中央の円の枠
        elif k in (1, 2, 3, 4, 5, 6, 9, 18, 19, 20, 21):
            mi = FACE
        else:
            mi = BODY
        mids.append(mi)
faces.extend([tuple(range(N - 1, -1, -1)), tuple((len(profile) - 1) * N + j for j in range(N))])
mids.extend([FACE, IVORY])
mesh = bpy.data.meshes.new('Coin_Closed_Manifold')
mesh.from_pydata(verts, [], faces)
for m in (body, face, ivory, gold):
    mesh.materials.append(m)
uvlayer = mesh.uv_layers.new(name='UVMap')
for poly, mi in zip(mesh.polygons, mids):
    poly.material_index = mi
    poly.use_smooth = True
    # 角度方向に円筒展開し、輪ごとに進める。継ぎ目はj=0。
    for li in poly.loop_indices:
        vi = mesh.loops[li].vertex_index
        ring = vi // N
        j = vi % N
        uvlayer.data[li].uv = (j / N, ring / (len(profile) - 1))
obj = bpy.data.objects.new('Chip_Clay', mesh)
bpy.context.collection.objects.link(obj)

# 撮影用カメラとライトを設定する。
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = 1000
scene.render.resolution_y = 600
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = -1.7
world = bpy.data.worlds.new('StudioWorld') if not bpy.data.worlds else bpy.data.worlds[0]
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.055, .055, .055, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .12
# 床を追加する。
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
ground = bpy.context.object
ground.name = 'Render_Ground'
ground.data.materials.append(mat('Studio_Backdrop', (.028, .032, .03), 0, .75))
lights = []
for loc, power, size in [((.03, -.04, .06), .20, .045), ((-.04, -.01, .025), .10, .035), ((0, .04, .04), .15, .03)]:
    bpy.ops.object.light_add(type='AREA', location=loc)
    light = bpy.context.object
    light.data.energy = power
    light.data.shape = 'DISK'
    light.data.size = size
    light.rotation_euler = (Vector((0, 0, 0)) - light.location).to_track_quat('-Z', 'Y').to_euler()
    lights.append(light)
bpy.ops.object.camera_add(location=(.047, -.060, .069))
cam = bpy.context.object
cam.name = 'Preview_Camera'
cam.data.lens = 55
cam.data.type = 'ORTHO'
cam.data.ortho_scale = .068
cam.data.clip_start = .001
cam.data.clip_end = 5
cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam


def point_camera(loc, target=(0, 0, 0), lens=55):
    cam.location = loc
    cam.data.lens = lens
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()


def render(path, loc, target=(0, 0, 0), lens=55):
    point_camera(loc, target, lens)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = .42 if 'stacks_' in path else .068
    old = [(l.location.copy(), l.data.energy, l.data.size) for l in lights]
    old_exposure = scene.view_settings.exposure
    if 'stacks_' in path:
        scene.view_settings.exposure = 0.0
        for l, position, power, size in zip(lights, ((0, -.35, .55), (.32, .12, .38), (-.32, .08, .42)), (1.1, .65, .55), (.34, .26, .28)):
            l.location = position
            l.data.energy = power
            l.data.size = size
            l.rotation_euler = (Vector((0, 0, .08)) - l.location).to_track_quat('-Z', 'Y').to_euler()
    if 'bottom' in path:
        for i, l in enumerate(lights):
            l.location = ((-.025 if i == 0 else .025 if i == 1 else 0), (-.02 if i == 2 else .02), -.045 - i * .01)
            l.rotation_euler = (Vector((0, 0, 0)) - l.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for l, (p, power, size) in zip(lights, old):
        l.location = p
        l.data.energy = power
        l.data.size = size
        l.rotation_euler = (Vector((0, 0, 0)) - l.location).to_track_quat('-Z', 'Y').to_euler()
    scene.view_settings.exposure = old_exposure


def denomination_colors():
    """確認画像の色は、画面と同じ定義(chip-model.ts)から読む。"""
    source = (ROOT / 'shared/games/common/state/chip-model.ts').read_text(encoding='utf-8')
    block = re.search(r'CHIP_DENOMINATION_COLORS[^{]*\{(.*?)\}', source, re.S).group(1)

    def linear(v):
        c = int(v, 16) / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4

    return [tuple(linear(h[i:i + 2]) for i in (0, 2, 4)) for h in re.findall(r'"#([0-9a-fA-F]{6})"', block)]


def tinted(source, color):
    """白い本体と面の材質を複製して、金額の色を掛ける。"""
    for slot in (BODY, FACE):
        cloned = source.data.materials[slot].copy()
        source.data.materials[slot] = cloned
        cloned.diffuse_color = (*color, 1)
        cloned.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*color, 1)


# 出力を保存する。
# 生成したPNGマップを梱包し、外部パスなしで確認用blendを開けるようにする。
for image in bpy.data.images:
    if image.source == 'FILE':
        image.pack()
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'chips.blend'))
# コイン本体だけを書き出し、PNG画像を埋め込む。
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/chips/casino-chip.glb'), export_format='GLB', use_selection=True, export_apply=True)
if ARGS.renders == 'all':
    palette = denomination_colors()
    # 単体の確認画像は5(赤)の色で撮る。書き出すGLBと保存blendは白のまま。
    single = obj.copy()
    single.data = obj.data.copy()
    bpy.context.collection.objects.link(single)
    tinted(single, palette[1])
    obj.hide_render = True
    ground.hide_render = True
    render(str(RENDERS / 'single_top.png'), (0, 0, .095), lens=58)
    render(str(RENDERS / 'single_oblique.png'), (.052, -.061, .065), lens=58)
    render(str(RENDERS / 'single_side.png'), (.075, -.085, .002), lens=55)
    render(str(RENDERS / 'single_bottom.png'), (0, 0, -.095), lens=58)
    render(str(RENDERS / 'crest_closeup.png'), (.018, -.022, .047), (0, 0, .001), lens=60)
    render(str(RENDERS / 'edge_closeup.png'), (.033, -.048, .012), (0, 0, 0), lens=90)
    ground.hide_render = False
    single.hide_render = True

    def duplicate_chip(loc, ang, color):
        ob = obj.copy()
        ob.data = obj.data.copy()
        bpy.context.collection.objects.link(ob)
        ob.hide_render = False
        ob.location = (loc[0], loc[1], loc[2] + .00165)
        ob.rotation_euler[2] = ang
        tinted(ob, color)
        ob['stack_instance'] = True

    for mixed in (False, True):
        for view in ('top', 'oblique', 'side'):
            for ob in list(scene.objects):
                if ob.get('stack_instance'):
                    bpy.data.objects.remove(ob, do_unlink=True)
            # single は金額ごとの1色の山、mixed は色を混ぜた山。
            counts = (1, 3, 5, 8, 10, 15, 20)
            for col, count in enumerate(counts):
                x = (col - 3) * .055
                for i in range(count):
                    color = palette[(i + col) % len(palette)] if mixed else palette[col]
                    duplicate_chip((x, 0, i * .0033), (i % 8) * pi / 4, color)
            name = 'stacks_' + ('mixed' if mixed else 'single') + '_' + view + '.png'
            if view == 'top':
                render(str(RENDERS / name), (0, -.02, .45), (0, 0, .03), lens=46)
            elif view == 'oblique':
                render(str(RENDERS / name), (.19, -.28, .30), (0, 0, .04), lens=43)
            else:
                render(str(RENDERS / name), (.08, -.30, .10), (0, 0, .035), lens=36)
            print('Rendered stack grid', mixed, view, flush=True)
