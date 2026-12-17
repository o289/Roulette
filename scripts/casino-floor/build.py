#!/usr/bin/env python3
"""Build the static shared casino floor for the first-person lobby."""
from pathlib import Path
from array import array
import math
import random
import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
BLEND = ROOT / 'assets/casino-floor/casino-floor.blend'
PREVIEW = ROOT / 'assets/casino-floor/casino-floor-preview.png'
TEXTURES = ROOT / 'assets/casino-floor/textures'
GLB = ROOT / 'public/casino/shared-floor.glb'
for path in (BLEND.parent, TEXTURES, GLB.parent):
    path.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = False
scene.render.resolution_x = 1440
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.render.film_transparent = False

def texture(name, size, pixel):
    image = bpy.data.images.new(name, width=size, height=size, alpha=True)
    values = array('f')
    random.seed(name)
    for y in range(size):
        for x in range(size):
            rgb = pixel(x / size, y / size, random.random() - .5)
            values.extend((*rgb, 1.0))
    image.pixels.foreach_set(values)
    image.filepath_raw = str(TEXTURES / f'{name.lower().replace(" ", "-")}.png')
    image.file_format = 'PNG'
    image.save()
    image.pack()
    return image

def material(name, color, metallic=0, roughness=.6, image=None, emission=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    if image:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        uv = mat.node_tree.nodes.new('ShaderNodeTexCoord')
        mapping = mat.node_tree.nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value = (3, 3, 3)
        mat.node_tree.links.new(uv.outputs['UV'], mapping.inputs['Vector'])
        mat.node_tree.links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
        mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    if emission:
        emission_color = shader.inputs.get('Emission Color') or shader.inputs.get('Emission')
        if emission_color: emission_color.default_value = (*emission, 1)
        strength = shader.inputs.get('Emission Strength')
        if strength: strength.default_value = 1.0
    return mat

def marble_pixel(u, v, noise):
    wave = math.sin(u * 18 + math.sin(v * 17) * 2.2 + math.sin(u * 51 + v * 14) * .35)
    vein = abs(wave + noise * .17)
    base = .62 + math.sin(u * 7 + v * 11) * .035 + noise * .02
    if vein < .075: return (.29 + base * .24, .20 + base * .20, .13 + base * .15)
    return (base, base * .89, base * .72)

marble_image = texture('Warm Marble Veins', 256, marble_pixel)
patterns = [
    ('Roulette Damask', (.22,.018,.034), (.72,.46,.16), 0),
    ('Emerald Scroll', (.018,.19,.11), (.74,.50,.19), 1),
    ('Black Gold Geometry', (.035,.033,.032), (.72,.49,.18), 2),
    ('Royal Purple Medallion', (.12,.045,.19), (.76,.55,.2), 3),
    ('Navy Silver Lattice', (.018,.055,.12), (.56,.62,.68), 4),
    ('Dark Bronze Arabesque', (.16,.075,.035), (.64,.37,.15), 5),
]
def carpet_pixel(base, gold, design):
    def sample(u,v,noise):
        x=(u-.5)*2; y=(v-.5)*2
        radius=math.hypot(x,y)
        angle=math.atan2(y,x)
        if design%3==0:
            line=min(abs(radius-.34),abs(radius-.68),abs(math.sin(angle*4)*radius-.12))
            motif=line<.035 or abs(abs(x)+abs(y)-.42)<.022
        elif design%3==1:
            motif=abs(math.sin((x+y)*10))<.08 or abs(math.sin((x-y)*10))<.08
            motif=motif and .18<radius<.9
        else:
            motif=abs(math.cos(angle*6+radius*12))<.06 and .2<radius<.88
            motif=motif or abs(radius-.26)<.028 or abs(radius-.76)<.025
        grain=noise*.025
        return tuple(max(0,min(1,(gold[i] if motif else base[i])+grain)) for i in range(3))
    return sample

M={
    'marble': material('Warm veined marble',(.58,.47,.34),.12,.24,marble_image),
    'walnut': material('Smoked walnut',(.12,.041,.018),.12,.31),
    'walnut_light': material('Figured walnut edge',(.24,.092,.038),.14,.3),
    'brass': material('Satin brass',(.55,.34,.12),.78,.24),
    'brass_hi': material('Polished brass',(.82,.59,.22),.84,.2),
    'black': material('Black enamel',(.018,.018,.02),.42,.24),
    'felt_green': material('Roulette felt',(.018,.17,.095),0,.9),
    'felt_red': material('Roulette ruby felt',(.28,.015,.036),0,.9),
    'felt_black': material('Blackjack felt',(.012,.046,.036),0,.94),
    'felt_purple': material('Baccarat felt',(.09,.035,.16),0,.94),
    'felt_blue': material('Craps felt',(.012,.038,.11),0,.94),
    'felt_brown': material('Poker felt',(.12,.048,.022),0,.94),
    'fabric': material('Bordeaux leather upholstery',(.19,.018,.036),0,.74),
    'leaves': material('Deep green leaves',(.035,.18,.082),0,.88),
    'glass': material('Amber luminous glass',(.88,.47,.11),.05,.22,emission=(1,.45,.12)),
    'screen': material('Signage black glass',(.006,.008,.01),.22,.16),
}
for name, base, gold, idx in patterns:
    image=texture(name,128,carpet_pixel(base,gold,idx))
    M[f'carpet_{idx}']=material(name,base,0,.91,image)

def set_mat(obj, mat):
    if mat: obj.data.materials.append(mat)
    return obj

def box(name, center, size, mat, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj=bpy.context.object; obj.name=name
    obj.dimensions=size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    set_mat(obj,mat)
    if bevel:
        modifier=obj.modifiers.new('Soft finished edges','BEVEL'); modifier.width=bevel; modifier.segments=2
        obj.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    return obj

def cylinder(name, center, radius, depth, mat, vertices=24, top=None, axis='Y'):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=radius if top is None else top, depth=depth, location=center)
    obj=bpy.context.object; obj.name=name; set_mat(obj,mat)
    if axis=='Y': obj.rotation_euler[0]=math.pi/2
    elif axis=='X': obj.rotation_euler[1]=math.pi/2
    for face in obj.data.polygons: face.use_smooth=True
    return obj

def sphere(name, center, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=radius, location=center)
    obj=bpy.context.object; obj.name=name; set_mat(obj,mat)
    for face in obj.data.polygons: face.use_smooth=True
    return obj

def torus(name, center, major, minor, mat):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=24, minor_segments=6, location=center, rotation=(math.pi/2,0,0))
    obj=bpy.context.object; obj.name=name; set_mat(obj,mat)
    for face in obj.data.polygons: face.use_smooth=True
    return obj

def rug(name, x, z, color_index, width=5.5, depth=5.5):
    box(name+' backing',(x,-.045,z),(width,.07,depth),M['walnut_dark'] if 'walnut_dark' in M else M['walnut'])
    box(name+' patterned wool',(x,-.003,z),(width-.22,.018,depth-.22),M[f'carpet_{color_index}'])
    for xx in (x-width/2+0.12,x+width/2-0.12): box(name+' brass side inlay',(xx,.01,z),(.035,.025,depth-.22),M['brass'])
    for zz in (z-depth/2+0.12,z+depth/2-0.12): box(name+' brass end inlay',(x,.01,zz),(width-.22,.025,.035),M['brass'])

# One continuous main hall, with three paired game salons and a lounge at its far end.
box('Continuous marble hall slab',(0,-.12,-1.0),(20,.24,34.0),M['marble'])
box('Central marble corridor',(0,.012,-1.0),(4.9,.024,33.5),M['marble'])
for x in (-2.54,2.54): box('Corridor brass border',(x,.032,-1.0),(.045,.028,33.1),M['brass_hi'])
for side,x in [('west',-6.35),('east',6.35)]:
    for idx,z in enumerate((6.0,0.0,-6.0)):
        rug(f'{side} salon {idx}',x,z,idx if side=='west' else idx+3)

# Walnut perimeter walls and stepped coffer ceiling; the central lane remains open to all salons.
for side,x in [('west',-9.75),('east',9.75)]:
    box(side+' walnut perimeter wall',(x,1.75,-1.0),(.3,3.5,32.5),M['walnut'])
    for z in (12,8,4,0,-4,-8,-12,-15):
        box(side+' wall inset panel',(x+(.17 if x<0 else -.17),1.65,z),(.06,1.8,2.6),M['walnut_light'],.04)
        box(side+' panel brass pinstripe',(x+(.22 if x<0 else -.22),1.65,z),(.025,1.55,2.35),M['brass'])
for y, width, depth, mat in [(3.65,20,34,M['walnut']), (3.54,17.4,31.5,M['walnut_light']), (3.43,14.5,28,M['walnut'])]:
    box(f'Stepped ceiling coffer {y}',(0,y,-1.0),(width,.16,depth),mat)
for x in (-8.8,-3.0,3.0,8.8):
    box('Ceiling inset linear light',(x,3.31,-1.0),(.16,.025,29.5),M['glass'])
    box('Ceiling brass trim',(x+(.16 if x<0 else -.16),3.32,-1.0),(.04,.04,30),M['brass'])
for z in (9,3,-3,-9,-14):
    box('Cross coffer beam',(0,3.35,z),(19.3,.2,.18),M['walnut_light'])
    box('Cross coffer brass line',(0,3.23,z),(18.8,.03,.026),M['brass_hi'])

# Open decorative columns visually divide salons without blocking sight lines.
for z in (9,3,-3,-9):
    for x in (-2.62,2.62):
        box(f'Marble salon pier {x} {z}',(x,1.3,z),(.36,2.6,.42),M['marble'],.045)
        for y in (.12,.38,2.35,2.53): box('Brass pier collar',(x,y,z),(.49,.065,.55),M['brass'],.025)
        box('Pier capital',(x,2.67,z),(.58,.18,.66),M['brass_hi'],.035)
        box('Pier plinth',(x,.09,z),(.56,.18,.65),M['brass'],.035)

# Modern geometric ceiling fixtures, with emissive diffuser panels instead of many dynamic lights.
for z in (8.2,2.1,-4.1,-10.2):
    for x in (-1.0,1.0):
        box('Brass geometric ceiling fixture',(x,3.08,z),(.66,.08,.66),M['brass'])
        box('Warm diffusing glass',(x,3.025,z),(.46,.035,.46),M['glass'],.045)

def game_table(name,x,z,kind,mat,rotation=0):
    table=box(name+' carved walnut apron',(x,.84,z),(2.35,.25,1.25),M['walnut'],.12); table.rotation_euler[1]=rotation
    top=box(name+' inset felt',(x,1.0,z),(2.12,.055,1.04),mat,.18); top.rotation_euler[1]=rotation
    box(name+' brass rail',(x,1.045,z),(2.26,.045,1.18),M['brass_hi'],.19).rotation_euler[1]=rotation
    for dx in (-.83,.83):
        for dz in (-.34,.34): box(name+' brass table leg',(x+dx,.43,z+dz),(.12,.68,.12),M['brass'],.035)
    # Chairs are placed on the player side and remain scenic, without collision or seat behavior.
    for dx in (-.72,0,.72):
        cx=x+dx; cz=z+.96
        box(name+' upholstered chair seat',(cx,.48,cz),(.48,.14,.46),M['fabric'],.11)
        box(name+' upholstered chair back',(cx,.82,cz+.19),(.48,.62,.14),M['fabric'],.09)
        for ox in (-.15,.15): box(name+' chair brass foot',(cx+ox,.22,cz+ox),(.045,.48,.045),M['brass'],.015)
    return table

areas=[
    ('ROULETTE',-6.35,6.0,'roulette',M['felt_green']),
    ('SPLENDER ROULETTE',-6.35,0.0,'roulette',M['felt_red']),
    ('CRAPS',-6.35,-6.0,'craps',M['felt_blue']),
    ('BLACKJACK',6.35,6.0,'blackjack',M['felt_black']),
    ('BACCARAT',6.35,0.0,'baccarat',M['felt_purple']),
    ('POKER',6.35,-6.0,'poker',M['felt_brown']),
]
for title,x,z,kind,felt in areas:
    # Three distinct table layouts reinforce each game's silhouette.
    if kind=='craps':
        for dx in (-.85,.85): game_table(title,x+dx,z,kind,felt,math.pi/2)
    elif kind=='roulette' and title!='ROULETTE':
        for dz in (-.85,.85): game_table(title,x,z+dz,kind,felt)
    elif kind!='roulette':
        game_table(title,x,z-.72,kind,felt)
        game_table(title,x,z+1.05,kind,felt,0)
    # The gold-enameled entrance sign frame is positioned beside the salon opening.
    sx=x+(2.45 if x<0 else -2.45)
    sign_z=z+(.95 if x>0 else -.55)
    box(title+' signage walnut frame',(sx,1.62,sign_z),(.16,1.9,1.38),M['walnut'],.06)
    box(title+' signage brass surround',(sx+(-.1 if x<0 else .1),1.62,sign_z),(.045,1.66,1.18),M['brass_hi'],.025)
    box(title+' signage display',(sx+(-.13 if x<0 else .13),1.62,sign_z),(.025,1.52,1.04),M['screen'],.018)
    for dz in (-.22,.22):
        box(title+' threshold brass post',(x+(2.42 if x<0 else -2.42),.72,z+dz),(.13,1.44,.13),M['brass'],.045)
    if not (kind=='roulette' and title=='ROULETTE'):
        # Subtle red velvet rope marks upcoming salons without obstructing the open view.
        for dz in (-.7,.7): cylinder(title+' velvet rope',(x+(2.6 if x<0 else -2.6),.7,z+dz),.035,1.05,M['fabric'],8,axis='Z')

# Lounge at the far end, with a low sofa, side tables, planters, and warm architectural lighting.
box('Lounge inset carpet',(0,.015,-16.6),(11,.035,3.7),M['carpet_0'])
for x in (-3.4,3.4):
    box('Lounge settee base',(x,.34,-16.3),(2.3,.48,.75),M['walnut'],.12)
    box('Lounge settee seat',(x,.65,-16.4),(2.18,.2,.78),M['fabric'],.14)
    box('Lounge settee back',(x,1.05,-16.75),(2.18,.85,.22),M['fabric'],.12)
    for dx in (-1,1): box('Lounge armrest',(x+dx, .82,-16.35),(.25,.5,.88),M['fabric'],.1)
    cylinder('Lounge brass side table',(x*1.55,.52,-16.2),.36,.1,M['walnut_light'])
    torus('Lounge table brass lip',(x*1.55,.59,-16.2),.32,.025,M['brass'])
for x in (-8.8,8.8):
    cylinder('Marble planter',(x,.38,-15.7),.42,.72,M['marble'],16,.34)
    cylinder('Plant trunk',(x,1.25,-15.7),.075,1.0,M['walnut'],10,.04)
    for i in range(8):
        angle=math.tau*i/8
        leaf=box('Broad palm frond',(x+math.cos(angle)*.52,1.85,-15.7+math.sin(angle)*.52),(.86,.04,.18),M['leaves'],.08)
        leaf.rotation_euler[1]=-angle
box('Lounge rear wall',(0,1.8,-18.0),(19.5,3.6,.22),M['walnut'])
for x in (-8,-4,0,4,8):
    box('Lounge wall brass inlay',(x,1.75,-17.86),(.035,2.7,.035),M['brass'])

# Procedural scenic lamps: emissive glass is independent from the few static preview lights.
for x,z in ((-8.9,11),(8.9,11),(-8.9,-1),(8.9,-1),(-8.9,-12),(8.9,-12)):
    box('Wall sconce brass base',(x,2.0,z),(.18,.42,.22),M['brass'],.04)
    sphere('Wall sconce warm diffuser',(x+(.13 if x<0 else -.13),2.15,z),.12,M['glass'])

# Import the existing roulette table GLB once for a near-field scenic display model.
roulette_path=ROOT/'public/table/casino-table.glb'
if roulette_path.exists():
    before=set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(roulette_path))
    imported=[obj for obj in set(scene.objects)-before if obj.parent is None]
    group=bpy.data.objects.new('Existing roulette table • scenery only',None); scene.collection.objects.link(group)
    group.rotation_euler[0]=-math.pi/2
    group.location=(-6.35,.80,6.0)
    for obj in imported:
        obj.parent=group
        obj.matrix_parent_inverse=Matrix.Identity(4)
        obj.name='Scenic roulette • '+obj.name

# Preview camera and lights are saved in the editable source only.
world=bpy.data.worlds.new('Casino floor preview world') if not bpy.data.worlds else bpy.data.worlds[0]
scene.world=world; world.use_nodes=True
world.node_tree.nodes['Background'].inputs['Color'].default_value=(.055,.045,.032,1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value=.45
bpy.ops.object.light_add(type='AREA',location=(-4,4,7)); key=bpy.context.object; key.name='Preview warm key'; key.data.energy=1150; key.data.shape='DISK'; key.data.size=7
bpy.ops.object.light_add(type='AREA',location=(5,3,-6)); fill=bpy.context.object; fill.name='Preview warm fill'; fill.data.energy=780; fill.data.color=(1,.78,.52); fill.data.size=6
bpy.ops.object.camera_add(location=(0,1.62,11.8)); cam=bpy.context.object; cam.name='First person corridor preview'; cam.data.lens=28
cam.rotation_euler=(-math.radians(6),0,0); scene.camera=cam
scene.render.filepath=str(PREVIEW)
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND))

# Apply transforms and bevels for export, keeping the editable .blend parts intact.
objects=[obj for obj in scene.objects if obj.type=='MESH' and obj.name not in ('') and not obj.name.startswith('Preview')]
bpy.ops.object.select_all(action='DESELECT')
for obj in objects: obj.select_set(True)
bpy.context.view_layer.objects.active=objects[0]
bpy.ops.object.convert(target='MESH')
# Join static geometry by material to keep draw calls low while preserving material/texture zones.
objects=[obj for obj in scene.objects if obj.type=='MESH' and not obj.name.startswith('Preview')]
by_material={}
for obj in objects:
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True); bpy.context.view_layer.objects.active=obj
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    mat_name=obj.data.materials[0].name if obj.data.materials else 'unassigned'
    by_material.setdefault(mat_name,[]).append(obj)
for name, group in by_material.items():
    bpy.ops.object.select_all(action='DESELECT')
    for obj in group: obj.select_set(True)
    bpy.context.view_layer.objects.active=group[0]
    if len(group)>1: bpy.ops.object.join()
    group[0].name=f'Casino floor | {name}'
bpy.ops.object.select_all(action='DESELECT')
export=[obj for obj in scene.objects if obj.type=='MESH' and not obj.name.startswith('Preview')]
for obj in export: obj.select_set(True)
bpy.context.view_layer.objects.active=export[0]
bpy.ops.export_scene.gltf(filepath=str(GLB),export_format='GLB',use_selection=True,export_apply=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',export_image_format='AUTO',export_yup=False)
print(f'Wrote {GLB} ({GLB.stat().st_size} bytes) from {BLEND}')
