"""Render reproducible, offline Blender review images of the integrated roulette table.

All layout anchors, board regions, chip colors, and stack poses are exported from
the runtime TypeScript modules by preview_data.mjs before this script is run.
The resulting images show a static visual arrangement, not a live roulette state.
"""
import bpy
import json
import math
import os
import sys
from mathutils import Vector
from mathutils import Matrix


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
PREVIEW = os.path.join(ROOT, 'assets/table-review/preview')
DATA = '/tmp/roulette-preview-data.json'
TABLE_GLB = os.path.join(ROOT, 'public/table/casino-table.glb')
WHEEL_GLB = os.path.join(ROOT, 'public/roulette/roulette-wheel.glb')
CHIP_GLB = os.path.join(ROOT, 'public/chips/casino-chip.glb')
os.makedirs(PREVIEW, exist_ok=True)
with open(DATA, 'r', encoding='utf8') as f:
    D = json.load(f)


def mat(name, color, metallic=0.0, roughness=0.6):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = roughness
    return m


GOLD = GOLD_LIGHT = GREEN = GREEN_CELL = RED = BLACK = None


def cube(name, loc, scale, material, bevel=0):
    sx, sy, sz = (value / 2 for value in scale)
    vertices = [(-sx,-sy,-sz),(sx,-sy,-sz),(sx,sy,-sz),(-sx,sy,-sz),
                (-sx,-sy,sz),(sx,-sy,sz),(sx,sy,sz),(-sx,sy,sz)]
    faces = [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if bevel:
        mod = obj.modifiers.new('Soft cut edge', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        obj.modifiers.new('Weighted corner normals', 'WEIGHTED_NORMAL')
    return obj


def area_rect(rect):
    W, H = D['boardTextureSize']['width'], D['boardTextureSize']['height']
    size = D['tableAnchors']['board']
    x = size['x'] - size['width'] / 2 + rect['x'] / W * size['width']
    z = -size['depth'] / 2 + rect['y'] / H * size['depth']
    return x, z, rect['width'] / W * size['width'], rect['height'] / H * size['depth']


def rect_center(rect):
    x,z,w,h=area_rect(rect)
    return x+w/2,z+h/2,w,h


def board_text(text, x, z, size, name=None):
    curve = bpy.data.curves.new(name or f'Board text {text}', 'FONT')
    curve.body = text
    curve.size = size
    curve.align_x = 'CENTER'
    curve.align_y = 'CENTER'
    curve.extrude = .00014
    obj = bpy.data.objects.new(name or f'Board text {text}', curve)
    bpy.context.collection.objects.link(obj)
    # Local text +Y maps towards the dealer edge (-Z); face normal points upward.
    obj.rotation_euler = (-math.pi / 2, 0, 0)
    obj.location = (x, .0023, z)
    curve.materials.append(GOLD_LIGHT)
    return obj


def create_board():
    B = D['board']
    A = D['tableAnchors']['board']
    y = .0005
    # The runtime board texture does not print a full perimeter; keep the preview
    # to cell dividers and table-mounted tray furniture only.

    # Number cells use the same row order, dimensions, and European red-number set as source.
    red_numbers = {1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}
    cells = [(B['zero'], '0', GREEN_CELL)]
    for col in range(12):
        for row in range(3):
            number = col*3 + (3-row)
            cells.append(({'x': B['numbers']['x']+col*B['cellWidth'], 'y': B['numbers']['y']+row*B['rowHeight'], 'width': B['cellWidth'], 'height': B['rowHeight']}, str(number), RED if number in red_numbers else BLACK))
    for row in range(3):
        cells.append(({'x': B['payout']['x'], 'y': B['payout']['y']+row*B['rowHeight'], 'width': B['payout']['width'], 'height': B['rowHeight']}, '2 to 1', GREEN_CELL))
    for i, label in enumerate(['1st 12','2nd 12','3rd 12']):
        cells.append(({'x': B['dozens']['x']+i*800, 'y': B['dozens']['y'], 'width':800, 'height':B['dozens']['height']},label,GREEN_CELL))
    for i,label in enumerate(['1 to 18','EVEN','RED','BLACK','ODD','19 to 36']):
        cells.append(({'x':B['outside']['x']+i*400,'y':B['outside']['y'],'width':400,'height':B['outside']['height']},label,GREEN_CELL))

    for index,(r,label,fill) in enumerate(cells):
        x,z,w,h = rect_center(r)
        cube(f'Board cell {label}',(x,.00055,z),(w-.0015,.0001,h-.0015),fill)
        # Hairline inset perimeter approximates the metallic cell stroke on the runtime texture.
        inset=.0035; line=.0013
        for zz in (-h/2+inset,h/2-inset): cube(f'Cell outline {label}',(x,.00072,z+zz),(w-2*inset,line,line),GOLD)
        for xx in (-w/2+inset,w/2-inset): cube(f'Cell outline {label}',(x+xx,.00072,z),(line,line,h-2*inset),GOLD)
        text_size = .048 if label.isdigit() else (.023 if label in ('2 to 1','RED','BLACK') else .028)
        if label in ('RED','BLACK'):
            diamond = cube('Red/black suit diamond', (x,.0008,z),(.036,.0004,.019), RED if label=='RED' else BLACK)
            diamond.rotation_euler[1] = math.pi/4
        else:
            board_text(label,x,z,text_size)


def import_gltf(path, name, offset=(0,0,0), convert_to_y_up=False):
    before=set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new=list(set(bpy.context.scene.objects)-before)
    for obj in new:
        obj.name = f'{name} • {obj.name}'
    roots=[obj for obj in new if obj.parent is None]
    if convert_to_y_up:
        group=bpy.data.objects.new(f'{name} • Three Y-up placement',None)
        bpy.context.collection.objects.link(group)
        for obj in roots:
            world=obj.matrix_world.copy()
            obj.parent=group
            obj.matrix_parent_inverse=Matrix.Identity(4)
            obj.matrix_world=world
        group.rotation_euler[0]=-math.pi/2
        group.location=offset
        new.append(group)
        bpy.context.view_layer.update()
    else:
        for obj in roots:
            obj.location.x += offset[0]
            obj.location.y += offset[1]
            obj.location.z += offset[2]
    return new


def create_chip_prototypes():
    imported=import_gltf(CHIP_GLB,'Casino chip source',convert_to_y_up=True)
    prototypes={}
    # Object names in the source GLB carry the clay body and printed face geometry.
    body=next((o for o in imported if o.type=='MESH' and 'Chip_Clay' in o.name),None)
    face=next((o for o in imported if o.type=='MESH' and 'Chip_Face' in o.name),None)
    ornaments=next((o for o in imported if o.type=='MESH' and 'Ornaments' in o.name),None)
    if not body:
        raise RuntimeError('Casino-chip GLB has no Chip_Clay mesh')
    owners=D['chipOwners']
    for owner, colors in owners.items():
        group=[]
        for src,label in ((body,'clay'),(face,'face'),(ornaments,'gold')):
            if not src: continue
            mesh=src.data.copy()
            mesh.transform(src.matrix_world)
            dims=[max(v.co[i] for v in mesh.vertices)-min(v.co[i] for v in mesh.vertices) for i in range(3)]
            if label=='clay' and not (abs(dims[0]-.039)<.001 and abs(dims[1]-.0033)<.001 and abs(dims[2]-.039)<.001):
                raise RuntimeError(f'Chip GLB basis/size mismatch: {dims}; expected X/Z diameter .039m and Y thickness .0033m')
            obj=bpy.data.objects.new(f'Preview chip source {owner} {label}',mesh)
            bpy.context.collection.objects.link(obj)
            if label=='clay':
                clay=mat(f'Preview chip {owner}',tuple(int(colors['color'][i:i+2],16)/255 for i in (1,3,5)),.07,.28)
                chip_face=mat(f'Preview chip face {owner}',tuple(int(colors['face'][i:i+2],16)/255 for i in (1,3,5)),.1,.37)
                for index,source_mat in enumerate(list(obj.data.materials)):
                    if source_mat and source_mat.name=='Chip_Clay': obj.data.materials[index]=clay
                    elif source_mat and source_mat.name=='Chip_Face': obj.data.materials[index]=chip_face
            elif label=='face':
                m=mat(f'Preview chip face {owner}',tuple(int(colors['face'][i:i+2],16)/255 for i in (1,3,5)),.1,.37)
                obj.data.materials.clear();obj.data.materials.append(m)
            group.append(obj)
        prototypes[owner]=group
    for obj in list(imported):
        if obj.name in bpy.data.objects: bpy.data.objects.remove(obj,do_unlink=True)
    for group in prototypes.values():
        for obj in group: obj.hide_render=True;obj.hide_viewport=True
    return prototypes


def duplicate_chip_stack(prototypes, owner, loc, count, prefix):
    for i in range(count):
        for src in prototypes[owner]:
            obj=src.copy();obj.data=src.data
            bpy.context.collection.objects.link(obj)
            obj.name=f'{prefix} {owner} chip {i+1} • {src.name.rsplit(" ",1)[-1]}'
            obj.hide_render=False;obj.hide_viewport=False
            # Actual chipPose offsets from chip-model.ts; GLB's original plane axes are XY.
            yaw=((i*17)%13-6)*.001
            pose_y=loc[1] + i*D['chipThickness'] + D['chipThickness']/2
            obj.location=(loc[0],pose_y,loc[2])
            obj.rotation_euler=(0,yaw,0)


def place_chips(prototypes):
    for kind in ('dealer','player'):
        z=D['tableAnchors']['dealerTray' if kind=='dealer' else 'playerTray']['z']
        slots=D['traySlots'][kind]
        for i,slot in enumerate(slots):
            owner=slot['owner']; count=3 if kind=='dealer' else 2
            duplicate_chip_stack(prototypes,owner,(slot['x'],D['traySurfaceY'],z),count,f'{kind.title()} tray slot {i+1}')
    B=D['board']; W=D['boardTextureSize']['width']; H=D['boardTextureSize']['height']; A=D['tableAnchors']['board']
    # Chip stacks follow BOARD_BETS.anchor and CHIP_THICKNESS_M/chipPose outputs from source.
    for stack in D['stacks']:
        x=A['x']-A['width']/2 + stack['anchor']['x'] / W * A['width']
        z=-A['depth']/2 + stack['anchor']['y'] / H * A['depth']
        pose=stack['chips'][0]['pose']
        duplicate_chip_stack(prototypes,stack['owner'],(x+pose['x'],.0005,z+pose['z']),len(stack['chips']),f'Bet {stack["betId"]}')


def add_ground_and_lights():
    ground=mat('Preview • charcoal studio',(.018,.022,.019),.06,.82)
    cube('Studio floor',(0,-.84,0),(200,.03,200),ground)
    world=bpy.data.worlds.new('Review studio world') if not bpy.data.worlds else bpy.data.worlds[0]
    bpy.context.scene.world=world;world.use_nodes=True
    world.node_tree.nodes['Background'].inputs['Color'].default_value=(.055,.067,.057,1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value=.32
    for name,loc,energy,size,color in [
      ('Warm key',(-2,3.4,1.3),360,3.0,(1,.79,.55)),
      ('Soft fill',(1.8,2.8,-1.2),220,2.6,(.64,.78,.71)),
      ('Front rim',(0,2.4,3),160,2.0,(1,.88,.69)),
    ]:
        bpy.ops.object.light_add(type='AREA',location=loc)
        light=bpy.context.object;light.name=name;light.data.energy=energy;light.data.shape='DISK';light.data.size=size;light.data.color=color
        light.rotation_euler=(Vector((0,0,0))-light.location).to_track_quat('-Z','Y').to_euler()


def camera_at(name, loc, target, lens=52):
    bpy.ops.object.camera_add(location=loc)
    cam=bpy.context.object;cam.name=name;cam.data.lens=lens
    forward=(Vector(target)-cam.location).normalized()
    reference_up=Vector((0,1,0))
    right=forward.cross(reference_up).normalized()
    image_up=right.cross(forward).normalized()
    cam.rotation_euler=Matrix((right,image_up,-forward)).transposed().to_euler()
    bpy.context.scene.camera=cam
    return cam


def render(path, camera, width, height):
    scene=bpy.context.scene;scene.camera=camera
    scene.render.engine='CYCLES'
    scene.cycles.samples=8 if width < 1200 else 12
    scene.cycles.use_denoising=True
    scene.render.resolution_x=width;scene.render.resolution_y=height;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False
    scene.view_settings.view_transform='AgX'
    scene.render.filepath=path
    bpy.ops.render.render(write_still=True)


def main():
    global GOLD, GOLD_LIGHT, GREEN, GREEN_CELL, RED, BLACK
    bpy.ops.wm.read_factory_settings(use_empty=True)
    GOLD = mat('Preview • brass cell pinlines', (0.63, .39, .12), .74, .3)
    GOLD_LIGHT = mat('Preview • warm label ink', (.91, .79, .56), .05, .52)
    GREEN = mat('Preview • board green', (.018, .105, .065), 0, .83)
    GREEN_CELL = mat('Preview • green betting cells', (.035, .23, .14), .06, .65)
    RED = mat('Preview • red numbers', (.43, .035, .025), .04, .6)
    BLACK = mat('Preview • black numbers', (.014, .021, .02), .04, .58)
    import_gltf(TABLE_GLB,'Integrated casino table',convert_to_y_up=True)
    wheel=import_gltf(WHEEL_GLB,'Roulette wheel',(D['tableAnchors']['wheel']['x'],.074,0),convert_to_y_up=True)
    # Keep GLB world pose and rotor position frozen at its authored static position.
    create_board()
    prototypes=create_chip_prototypes()
    place_chips(prototypes)
    add_ground_and_lights()
    scene=bpy.context.scene
    scene.render.resolution_percentage=100
    scene.render.image_settings.color_mode='RGBA'
    scene.render.image_settings.file_format='PNG'
    scene.render.resolution_percentage=100
    scene.render.engine='CYCLES';scene.cycles.samples=8;scene.cycles.use_denoising=True
    scene.view_settings.view_transform='AgX'
    # Whole-table overhead review: the camera is aligned to the player's/ dealer's actual Z layout.
    cam=camera_at('Offline preview camera • overhead',(0,4.1,.01),(0,0,0),50)
    cam.rotation_euler=(-math.pi/2,0,0)
    cam.data.type='ORTHO';cam.data.ortho_scale=3.22
    if '--quick' in sys.argv:
        render(os.path.join(PREVIEW,'integrated-overhead-quick.png'),cam,1100,625)
        return
    render(os.path.join(PREVIEW,'integrated-overhead.png'),cam,1600,900)
    # High three-quarter view keeps layout readable and shows the furniture silhouette.
    cam=camera_at('Offline preview camera • oblique',(0,2.55,3.35),(0,-.17,0),48)
    cam.data.type='ORTHO';cam.data.ortho_scale=4.0
    render(os.path.join(PREVIEW,'integrated-oblique.png'),cam,1600,1000)
    # Review detail is still a static render; it is not a live app capture.
    cam=camera_at('Offline preview camera • board detail',(.42,1.7,.58),(.4,0,.02),58)
    cam.data.type='ORTHO';cam.data.ortho_scale=1.38
    render(os.path.join(PREVIEW,'board-chips-detail.png'),cam,1200,900)
    scene.render.filepath=os.path.join(PREVIEW,'integrated-overhead.png')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PREVIEW,'integrated-review.blend'))
    print('Saved offline preview renders to',PREVIEW)


if __name__=='__main__':
    main()
