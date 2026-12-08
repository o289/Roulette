#!/usr/bin/env python3
"""Generate a low-impact, fully three-dimensional VIP casino set.

Run with the pinned Blender Python API: scripts/casino-background/build.sh.
The scene shares the existing Three.js coordinate system (X/Z floor, Y up),
and the active roulette table is intentionally excluded from the background GLB.
"""
from pathlib import Path
import math
import random
import sys
from array import array
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT_BLEND = ROOT / 'assets/casino-review/vip-casino.blend'
OUT_RENDER = ROOT / 'assets/casino-review/vip-casino-preview.png'
OUT_TEX = ROOT / 'assets/casino-review/textures'
OUT_GLB = ROOT / 'public/casino/vip-casino.glb'
for path in (OUT_BLEND.parent, OUT_TEX, OUT_GLB.parent):
    path.mkdir(parents=True, exist_ok=True)

# Reset the embedded Blender scene; all game assets remain in their source files.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for collection in list(bpy.data.collections):
    if collection.name != 'Collection':
        bpy.data.collections.remove(collection)
root_collection = bpy.data.collections.get('Collection') or bpy.context.scene.collection.children[0]
root_collection.name = 'CASINO BACKGROUND | exportable'
zones = {}
for zone in ('VIP | near', 'ARCH | middle', 'CASINO | far'):
    collection = bpy.data.collections.new(zone)
    bpy.context.scene.collection.children.link(collection)
    zones[zone] = collection

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = 1440
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = -0.5
scene.render.film_transparent = False

def make_texture(name, kind, size=256):
    """Make small deterministic tileable wood or carpet textures with bpy."""
    im = bpy.data.images.new(name, width=size, height=size, alpha=True)
    values = array('f')
    random.seed(3107 if kind == 'carpet' else 821)
    for py in range(size):
        for px in range(size):
            grain = random.random() * .035 - .017
            if kind == 'wood':
                wave = math.sin(py * .085 + math.sin(px * .025) * 1.8) * .045
                wave += math.sin(py * .37 + math.sin(px * .011) * 3.0) * .018
                rgb = (.105 + wave + grain, .035 + wave * .43 + grain, .019 + wave * .2 + grain * .5)
            else:
                u = (px % 64) / 64 - .5
                v = (py % 64) / 64 - .5
                r = math.hypot(u, v)
                diamond = abs(u) + abs(v)
                flower = abs(math.sin(math.atan2(v, u) * 4)) * r
                gold = (abs(diamond - .35) < .019 or abs(flower - .09) < .014 or abs(r - .39) < .012)
                if gold:
                    rgb = (.39 + grain, .265 + grain, .115 + grain * .5)
                elif int(px / 64) % 2 == int(py / 64) % 2:
                    rgb = (.215 + grain, .039 + grain * .35, .066 + grain * .45)
                else:
                    rgb = (.145 + grain, .025 + grain * .25, .044 + grain * .35)
            values.extend((max(0, min(1, rgb[0])), max(0, min(1, rgb[1])), max(0, min(1, rgb[2])), 1.0))
    im.pixels.foreach_set(values)
    im.filepath_raw = str(OUT_TEX / f'{name.lower().replace(" ", "-")}.png')
    im.file_format = 'PNG'
    im.save()
    im.pack()
    return im

wood_image = make_texture('VIP Walnut Grain', 'wood')
carpet_image = make_texture('Oxblood Damask Carpet', 'carpet')

def material(name, color, metallic=0.0, roughness=.5, texture=None, emission=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if texture:
        image_node = nodes.new('ShaderNodeTexImage')
        image_node.image = texture
        coord = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value = (1, 1, 1)
        mat.node_tree.links.new(coord.outputs['UV'], mapping.inputs['Vector'])
        mat.node_tree.links.new(mapping.outputs['Vector'], image_node.inputs['Vector'])
        mat.node_tree.links.new(image_node.outputs['Color'], bsdf.inputs['Base Color'])
    if emission:
        socket = bsdf.inputs.get('Emission Color') or bsdf.inputs.get('Emission')
        if socket:
            socket.default_value = (*emission[0], 1)
        strength = bsdf.inputs.get('Emission Strength')
        if strength:
            strength.default_value = emission[1]
    return mat

M = {
    'walnut': material('Dark figured walnut', (.13,.047,.024), .08,.3,wood_image),
    'walnut_dark': material('Walnut shadow panels', (.055,.018,.012), .1,.36,wood_image),
    'brass': material('Satin brass', (.48,.285,.085), .78,.26),
    'brass_light': material('Polished brass highlights', (.72,.5,.18), .82,.2),
    'marble': material('Warm ivory marble', (.42,.34,.24), .12,.32),
    'carpet': material('Oxblood patterned carpet', (.23,.045,.07), 0,.88,carpet_image),
    'far_carpet': material('Distant burgundy carpet', (.09,.022,.032), 0,.95,carpet_image),
    'velvet': material('Crimson velvet', (.19,.009,.025), 0,.88),
    'velvet_light': material('Velvet fold highlights', (.27,.018,.04), 0,.84),
    'sofa': material('Bordeaux upholstery', (.12,.009,.016), 0,.75),
    'leather': material('Dark leather trim', (.045,.012,.008), 0,.48),
    'green': material('Distant table felt', (.025,.17,.08), 0,.88),
    'slot': material('Slot cabinet lacquer', (.035,.025,.019), .3,.32),
    'slot_glow': material('Warm slot display', (.28,.095,.022), .08,.35, emission=((.32,.08,.018),.7)),
    'slot_purple': material('Muted violet slot display', (.095,.055,.19), .12,.38, emission=((.12,.045,.28),.55)),
    'glass': material('Chandelier crystal', (.7,.55,.28), .45,.19, emission=((.32,.18,.055),.25)),
    'lamp': material('Amber lamp glass', (.75,.43,.12), .05,.25, emission=((1,.36,.055),1.25)),
    'black': material('Matte iron', (.018,.016,.014), .62,.42),
}

def create_mesh(name, verts, faces, mat, zone, smooth=False, uv_scale=.22):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    mesh.update()
    uv = mesh.uv_layers.new(name='UVMap')
    for polygon in mesh.polygons:
        polygon.use_smooth = smooth
        for loop_index in polygon.loop_indices:
            co = mesh.vertices[mesh.loops[loop_index].vertex_index].co
            normal = polygon.normal
            if abs(normal.y) >= abs(normal.x) and abs(normal.y) >= abs(normal.z):
                uv.data[loop_index].uv = (co.x * uv_scale, co.z * uv_scale)
            elif abs(normal.z) >= abs(normal.x):
                uv.data[loop_index].uv = (co.x * uv_scale, co.y * uv_scale)
            else:
                uv.data[loop_index].uv = (co.z * uv_scale, co.y * uv_scale)
    obj = bpy.data.objects.new(name, mesh)
    zones[zone].objects.link(obj)
    return obj

def box(name, center, size, mat, zone, bevel=0):
    x,y,z = center; sx,sy,sz = (v / 2 for v in size)
    verts = [(x+dx*sx,y+dy*sy,z+dz*sz) for dx,dy,dz in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
    faces = [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    ob = create_mesh(name,verts,faces,mat,zone)
    if bevel:
        modifier = ob.modifiers.new('Soft furniture and moulding edges','BEVEL')
        modifier.width = bevel; modifier.segments = 2
        ob.modifiers.new('Weighted cabinet normals','WEIGHTED_NORMAL')
    return ob

def cylinder(name, center, radius, depth, mat, zone, segments=16, radius_top=None):
    x,y,z=center; rt=radius if radius_top is None else radius_top
    verts=[]
    for yy,rr in ((y-depth/2,radius),(y+depth/2,rt)):
        verts.extend((x+math.cos(i*math.tau/segments)*rr,yy,z+math.sin(i*math.tau/segments)*rr) for i in range(segments))
    faces=[tuple(range(segments)),tuple(reversed(range(segments,2*segments)))]
    faces.extend((i,i+segments,(i+1)%segments+segments,(i+1)%segments) for i in range(segments))
    return create_mesh(name,verts,faces,mat,zone,smooth=True)

def sphere(name, center, radius, mat, zone, segments=10, rings=6):
    x,y,z=center; verts=[]; faces=[]
    for r in range(rings+1):
        phi=math.pi*r/rings
        for i in range(segments):
            theta=math.tau*i/segments
            verts.append((x+radius*math.sin(phi)*math.cos(theta),y+radius*math.cos(phi),z+radius*math.sin(phi)*math.sin(theta)))
    for r in range(rings):
        for i in range(segments):
            a=r*segments+i; b=r*segments+(i+1)%segments
            faces.append((a,b,b+segments,a+segments))
    return create_mesh(name,verts,faces,mat,zone,smooth=True)

def torus(name, center, major, minor, mat, zone, axis='Y', major_segments=28, minor_segments=6):
    x,y,z=center; verts=[]; faces=[]
    for i in range(major_segments):
        a=math.tau*i/major_segments
        for j in range(minor_segments):
            b=math.tau*j/minor_segments
            if axis == 'Y':
                verts.append((x+(major+minor*math.cos(b))*math.cos(a),y+minor*math.sin(b),z+(major+minor*math.cos(b))*math.sin(a)))
            else:
                verts.append((x+(major+minor*math.cos(b))*math.cos(a),y+(major+minor*math.cos(b))*math.sin(a),z+minor*math.sin(b)))
    for i in range(major_segments):
        for j in range(minor_segments):
            a=i*minor_segments+j; b=i*minor_segments+(j+1)%minor_segments
            c=((i+1)%major_segments)*minor_segments+(j+1)%minor_segments
            d=((i+1)%major_segments)*minor_segments+j
            faces.append((a,b,c,d))
    return create_mesh(name,verts,faces,mat,zone,smooth=True)

def arch(name, x_center, z, radius, y_spring, rise, mat, zone):
    # A half-round arch band in the vertical X/Y plane, facing the player.
    verts=[]; faces=[]; steps=24; thick=.12
    for rr in (radius,radius-thick):
        for i in range(steps+1):
            a=math.pi*i/steps
            verts.append((x_center+rr*math.cos(a),y_spring+rise*math.sin(a),z))
    n=steps+1
    for i in range(steps): faces.append((i,i+1,n+i+1,n+i))
    mat.use_backface_culling=False
    return create_mesh(name,verts,faces,mat,zone,smooth=False)

def curtain(name, x0, x1, z, y0=-.79, y1=2.04, phase=0):
    verts=[]; faces=[]; nx=20; ny=8
    for j in range(ny+1):
        v=j/ny; y=y0+(y1-y0)*v
        for i in range(nx+1):
            u=i/nx
            left=(x0+x1)/2 < 0
            if left:
                inner_bottom=x0+.24
                inner=x1+(inner_bottom-x1)*(1-v)
                x=x0+(inner-x0)*u
            else:
                inner_bottom=x1-.24
                inner=x0+(inner_bottom-x0)*(1-v)
                x=inner+(x1-inner)*u
            fold=math.sin(u*math.tau*7+phase)*(.08+.035*math.sin(v*math.pi))
            pleat=math.cos(u*math.tau*14+phase)*.026
            verts.append((x,y,z+fold+pleat))
    for j in range(ny):
        for i in range(nx):
            a=j*(nx+1)+i; b=a+1; c=b+nx+1; d=a+nx+1
            faces.append((a,b,c,d))
    return create_mesh(name,verts,faces,M['velvet'], 'ARCH | middle',smooth=True,uv_scale=.5)

def frond(name, base, angle, length, mat, zone):
    # Flat tapered palm frond, curved down in a shallow arc.
    x,y,z=base; verts=[]; faces=[]; steps=7
    dx=math.cos(angle); dz=math.sin(angle)
    for i in range(steps+1):
        t=i/steps; cx=x+dx*length*t; cy=y+.18*math.sin(t*math.pi)-.22*t; cz=z+dz*length*t
        width=.11*(1-t)+.01
        px=-dz*width; pz=dx*width
        verts.extend(((cx+px,cy,cz+pz),(cx-px,cy,cz-pz)))
    for i in range(steps): faces.append((2*i,2*i+1,2*i+3,2*i+2))
    return create_mesh(name,verts,faces,mat,zone,smooth=True)

# Floor: upper datum -0.80m matches the bottom of the existing 2.82 x 1.48m table.
FLOOR_Y=-.81
box('VIP underfloor',(0,FLOOR_Y-.055,-.45),(10,.11,9.2),M['walnut_dark'],'VIP | near')
box('VIP damask carpet',(0,FLOOR_Y+.006,.05),(8.2,.018,6.5),M['carpet'],'VIP | near')
box('Far casino carpet',(0,FLOOR_Y-.005,-8.55),(15,.025,9.2),M['far_carpet'],'CASINO | far')
# Perimeter wall panels in dark walnut with fine brass rails and carved panel framing.
box('Rear walnut wall',(0,1.25,-13.0),(15,4.2,.22),M['walnut'],'CASINO | far')
box('Left VIP wall',(-4.65,.72,-.55),(.22,3.1,8.7),M['walnut'],'VIP | near')
box('Right VIP wall',(4.65,.72,-.55),(.22,3.1,8.7),M['walnut'],'VIP | near')
for x in (-6.0,-4.3,-2.6,-.9,.8,2.5,4.2,5.9):
    box(f'Far wall walnut panel lower {x}',(x,.35,-12.82),(1.55,1.0,.075),M['walnut_dark'],'CASINO | far',.025)
    box(f'Far wall walnut panel upper {x}',(x,1.5,-12.82),(1.55,1.1,.075),M['walnut_dark'],'CASINO | far',.025)
    box(f'Far wall brass waist rail {x}',(x,1.05,-12.75),(1.58,.035,.035),M['brass'],'CASINO | far')
for x in (-4.35,4.35):
    for y in (.05,.8,1.65,2.45):
        box(f'Side wall brass moulding {x} {y}',(x,y,-.2),(.035,.035,8.0),M['brass'],'VIP | near')
# Open ceiling perimeter crown keeps the chandelier visible from the low play camera.
for x in (-4.55,4.55):
    box(f'Ceiling perimeter beam {x}',(x,3.35,-.7),(.24,.18,8.0),M['walnut_dark'],'VIP | near')
    box(f'Ceiling brass line {x}',(x+(.14 if x<0 else -.14),3.27,-.7),(.028,.025,8),M['brass'],'VIP | near')

# Middle boundary: marble piers, satin brass capitals, broad arch, deep red curtains.
for x in (-2.85,2.85):
    box(f'Marble arch pier {x}',(x,.2,-1.85),(.34,2.0,.42),M['marble'],'ARCH | middle',.035)
    for y in (-.45,-.2,.7,1.18):
        box(f'Pier brass collar {x} {y}',(x,y,-1.85),(.42,.07,.5),M['brass'],'ARCH | middle',.018)
    box(f'Pier foot {x}',(x,-.53,-1.85),(.58,.16,.66),M['brass'],'ARCH | middle',.035)
    box(f'Pier capital {x}',(x,1.18,-1.85),(.56,.18,.64),M['brass'],'ARCH | middle',.035)
arch('VIP casino arch gold band',0,-1.82,2.85,1.14,.82,M['brass'],'ARCH | middle')
arch('VIP casino arch inner walnut band',0,-1.88,2.68,1.14,.82,M['walnut_dark'],'ARCH | middle')
box('Curtain header rail',(0,2.02,-1.67),(5.9,.12,.24),M['brass'],'ARCH | middle',.04)
curtain('Left velvet curtain',-2.55,-1.54,-1.55,phase=.2)
curtain('Right velvet curtain',1.54,2.55,-1.55,phase=1.1)
for x,side in ((-2.35,-1),(2.35,1)):
    box('Curtain weighted hem',(x,-.7,-1.52),(.52,.11,.1),M['brass'],'ARCH | middle',.02)
    cylinder('Gold curtain tieback',(x,.38,-1.48),.035,.55,M['brass_light'],'ARCH | middle',8)
    sphere('Gold curtain tassel',(x,.1,-1.45),.075,M['brass_light'],'ARCH | middle',8,5)
    for n in range(7):
        xx=(x-1.0+n*.17) if side<0 else (x+.45-n*.17)
        sphere(f'Curtain pleat jewel {x} {n}',(xx,1.98,-1.67),.028,M['brass_light'],'ARCH | middle',8,4)

# VIP sofas in side bays, below the table sightline; upholstered with walnut feet and brass rails.
def sofa(name,x,z):
    box(name+' base',(x,-.37,z),(1.65,.26,.69),M['walnut_dark'],'VIP | near',.09)
    box(name+' seat',(x,-.18,z+.02),(1.48,.22,.61),M['sofa'],'VIP | near',.1)
    box(name+' back',(x,.15,z-.25),(1.48,.74,.2),M['sofa'],'VIP | near',.085)
    for side in (-1,1):
        box(name+' arm',(x+side*.76,-.02,z+.03),(.19,.51,.72),M['sofa'],'VIP | near',.07)
        box(name+' brass foot',(x+side*.62,-.58,z+side*.2),(.09,.28,.09),M['brass'],'VIP | near',.018)
    for xx in (x-.52,x,x+.52):
        box(name+' cushion seam',(xx,-.05,z+.31),(.018,.018,.36),M['brass'],'VIP | near')
sofa('Left VIP settee',-2.62,.55)
sofa('Right VIP settee',2.62,.55)

def side_table(name,x,z):
    cylinder(name+' pedestal',(x,-.15,z),.055,.56,M['brass'],'VIP | near',12)
    cylinder(name+' round top',(x,.15,z),.36,.08,M['walnut'],'VIP | near',24)
    torus(name+' table piping',(x,.19,z),.34,.014,M['brass'],'VIP | near',major_segments=24)
    cylinder(name+' lamp foot',(x,.25,z),.11,.035,M['brass'],'VIP | near',16)
    cylinder(name+' lamp stem',(x,.43,z),.025,.32,M['brass'],'VIP | near',12)
    sphere(name+' lamp shade',(x,.66,z),.21,M['lamp'],'VIP | near',12,6)
for x in (-2.45,2.45): side_table(f'Brass salon table {x}',x,-.85)

# Palm planters at the curtain line, with restrained low-poly fronds.
for x in (-2.8,2.8):
    cylinder('Marble palm planter',(x,-.42,-2.0),.36,.68,M['marble'],'ARCH | middle',16,.28)
    torus('Planter brass rim',(x,-.09,-2.0),.3,.027,M['brass'],'ARCH | middle')
    cylinder('Palm trunk',(x,.56,-2.0),.07,1.28,M['walnut_dark'],'ARCH | middle',10,.035)
    for i in range(9): frond(f'Palm frond {x} {i}',(x,1.16,-2.0),i*math.tau/9,.85,M['green'],'ARCH | middle')

# Hanging warm chandeliers: simple brass hoops and baked-looking emissive crystal drops.
def chandelier(name,x,y,z,scale=1):
    torus(name+' main hoop',(x,y,z),.66*scale,.045*scale,M['brass_light'],'ARCH | middle',major_segments=32)
    torus(name+' lower hoop',(x,y-.24*scale,z),.48*scale,.034*scale,M['brass'],'ARCH | middle',major_segments=28)
    cylinder(name+' hub',(x,y-.06*scale,z),.12*scale,.32*scale,M['brass'],'ARCH | middle',12)
    for i in range(12):
        a=math.tau*i/12
        px=x+math.cos(a)*.66*scale; pz=z+math.sin(a)*.66*scale
        cylinder(name+' arm',(x+math.cos(a)*.34*scale,y-.02*scale,z+math.sin(a)*.34*scale),.022*scale,.62*scale,M['brass'],'ARCH | middle',8)
        sphere(name+' warm bulb',(px,y-.04*scale,pz),.075*scale,M['lamp'],'ARCH | middle',8,5)
        sphere(name+' crystal drop',(px,y-.30*scale,pz),.052*scale,M['glass'],'ARCH | middle',8,5)
    cylinder(name+' stem',(x,y+.32*scale,z),.035*scale,.72*scale,M['brass'],'ARCH | middle',10)
chandelier('VIP crystal chandelier',0,1.7,-3.0,.9)
chandelier('Casino far chandelier left',-4.1,2.8,-5.7,.72)
chandelier('Casino far chandelier right',4.1,2.8,-9.0,.72)

# Far floor: simplified gaming tables, chairs, and dim slot cabinets, intentionally low detail.
def distant_table(name,x,z):
    cylinder(name+' wood pedestal',(x,-.12,z),.21,.98,M['walnut_dark'],'CASINO | far',12)
    cylinder(name+' wood apron',(x,.35,z),.98,.19,M['walnut'],'CASINO | far',24)
    cylinder(name+' green felt',(x,.46,z),.91,.035,M['green'],'CASINO | far',24)
    torus(name+' brass edge',(x,.49,z),.94,.025,M['brass'],'CASINO | far',major_segments=24)
    for i in range(6):
        a=math.tau*i/6; cx=x+math.cos(a)*1.35; cz=z+math.sin(a)*1.1
        cylinder(name+' chair seat',(cx,-.17,cz),.28,.23,M['sofa'],'CASINO | far',12)
        box(name+' chair back',(cx,-.01,cz-.25),(.52,.52,.12),M['walnut_dark'],'CASINO | far',.06)
for i,(x,z) in enumerate(((-4.3,-5.8),(4.3,-5.8),(-3.6,-8.6),(3.6,-8.6))):
    distant_table(f'Distant casino game table {i}',x,z)

def slot_machine(name,x,z,display_material):
    box(name+' body',(x,.14,z),(.68,1.85,.52),M['slot'],'CASINO | far',.045)
    box(name+' gold bezel',(x,.53,z+.276),(.52,.76,.045),M['brass'],'CASINO | far',.02)
    box(name+' glass screen',(x,.55,z+.302),(.43,.59,.025),display_material,'CASINO | far',.01)
    box(name+' lower control',(x,.04,z+.29),(.5,.2,.04),M['brass'],'CASINO | far',.02)
    for dx in (-.15,0,.15): sphere(name+' button',(x+dx,-.01,z+.33),.038,M['lamp'],'CASINO | far',8,4)
    box(name+' foot',(x,-.82,z),(.58,.12,.5),M['black'],'CASINO | far',.025)
slot_positions=(-5.2,-4.35,-3.5,-2.65,2.65,3.5,4.35,5.2)
for i,x in enumerate(slot_positions):
    display=M['slot_purple'] if i%3==0 else M['slot_glow']
    slot_machine(f'Casino slot cabinet {i}',x,-11.35,display)

# Distant wall pilasters and small repeating brass accents add scale without dense modeling.
for x in (-6,-3,0,3,6):
    box(f'Far floor column {x}',(x,.45,-12.4),(.23,2.45,.27),M['walnut_dark'],'CASINO | far',.025)
    for y in (-.5,.65,1.53): box(f'Far column brass band {x} {y}',(x,y,-12.4),(.33,.055,.36),M['brass'],'CASINO | far',.012)

# Preview camera/light are Blender-only and excluded from the web GLB.
world=bpy.data.worlds.new('VIP Casino world') if not bpy.data.worlds else bpy.data.worlds[0]
scene.world=world; world.use_nodes=True
world.node_tree.nodes['Background'].inputs['Color'].default_value=(.035,.024,.02,1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value=.35
from mathutils import Matrix
def aim_y_up(obj,target):
    forward=(Vector(target)-obj.location).normalized(); reference_up=Vector((0,1,0))
    right=forward.cross(reference_up).normalized(); up=right.cross(forward).normalized()
    obj.rotation_euler=Matrix((right,up,-forward)).transposed().to_euler()
bpy.ops.object.light_add(type='AREA',location=(-2,4,3)); key=bpy.context.object; key.name='Preview warm key'; key.data.energy=950; key.data.shape='DISK'; key.data.size=6; aim_y_up(key,(0,.3,-2))
bpy.ops.object.light_add(type='AREA',location=(1,3,-6)); fill=bpy.context.object; fill.name='Preview casino fill'; fill.data.energy=680; fill.data.color=(1,.66,.34); fill.data.size=5; aim_y_up(fill,(0,.7,-4))
bpy.ops.object.camera_add(location=(0,1.85,4.45)); cam=bpy.context.object; cam.name='Preview low cinematic view'; cam.data.lens=35; aim_y_up(cam,(0,.4,-.6)); scene.camera=cam
# Add actual roulette table only for the Blender reference render, never to the background GLB.
table_path=ROOT/'public/table/casino-table.glb'
try:
    before=set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(table_path))
    imported=list(set(scene.objects)-before)
    roots=[obj for obj in imported if obj.parent is None]
    group=bpy.data.objects.new('Preview only • casino table Y-up placement',None)
    scene.collection.objects.link(group)
    for obj in roots:
        world_matrix=obj.matrix_world.copy(); obj.parent=group; obj.matrix_parent_inverse=Matrix.Identity(4); obj.matrix_world=world_matrix
        obj.name='Preview only • '+obj.name
    group.rotation_euler[0]=-math.pi/2
except Exception as error:
    print('Preview table import skipped:',error)

scene.render.filepath=str(OUT_RENDER)
bpy.ops.render.render(write_still=True)
# Save a fully inspectable source .blend with lights, camera, reference table and all textures packed.
bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))

# Export only three static background collections. Existing table/wheel/board are runtime assets.
for collection in zones.values():
    meshes=[obj for obj in collection.objects if obj.type=='MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes: obj.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active=meshes[0]
        # Convert applies each object's bevel and normal modifiers before joining; the .blend retains source parts.
        bpy.ops.object.convert(target='MESH')
        bpy.ops.object.select_all(action='DESELECT')
        for obj in meshes: obj.select_set(True)
        bpy.context.view_layer.objects.active=meshes[0]
        if len(meshes)>1: bpy.ops.object.join()
        meshes[0].name=collection.name.replace('|','—').strip()+' merged static geometry'
        meshes[0].data.name=meshes[0].name+' mesh'
        meshes[0].select_set(False)








bpy.ops.object.select_all(action='DESELECT')
export_meshes=[obj for collection in zones.values() for obj in collection.objects if obj.type=='MESH']
for obj in export_meshes: obj.select_set(True)
bpy.context.view_layer.objects.active=export_meshes[0]
bpy.ops.export_scene.gltf(filepath=str(OUT_GLB),export_format='GLB',use_selection=True,export_apply=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',export_image_format='AUTO',export_yup=False)
print(f'Wrote {OUT_GLB} ({OUT_GLB.stat().st_size} bytes), {OUT_BLEND}, {OUT_RENDER}')
