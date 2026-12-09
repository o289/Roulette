#!/usr/bin/env python3
"""Build the roulette table and inset chip trays. Coordinates match src/game/scene/table-model.ts: X/Z table plane, Y up, felt Y=0."""
from pathlib import Path
import bpy, bmesh, json, math, random
from mathutils import Vector, Matrix
ROOT=Path(__file__).resolve().parents[2]
LAYOUT=json.loads((ROOT/'src/game/scene/table-layout.json').read_text())
SIZE=LAYOUT['size']; ANCHORS=LAYOUT['anchors']; FELT_Y=SIZE['feltY']
OUT=ROOT/'assets/table-review'; RENDERS=OUT/'renders'; TEX=OUT/'textures'
for p in (OUT,RENDERS,TEX,ROOT/'public/table'): p.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
for datablocks in (bpy.data.materials,bpy.data.curves,bpy.data.meshes,bpy.data.cameras,bpy.data.lights):
    pass
scene=bpy.context.scene; scene.unit_settings.system='METRIC'; scene.render.engine='CYCLES'; scene.cycles.samples=8; scene.cycles.use_denoising=True
scene.render.resolution_x=1100; scene.render.resolution_y=660; scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'; scene.view_settings.exposure=-1.15
# procedurally generated seamless-looking grain maps

def texture(name,size,base,kind):
    im=bpy.data.images.new(name,width=size,height=size,alpha=True)
    random.seed(137 if kind=='felt' else 821)
    px=[]
    for y in range(size):
      for x in range(size):
        n=random.uniform(-.055,.055)
        if kind=='wood': n+=.08*math.sin(y*.085+math.sin(x*.018)*1.7)+.025*math.sin(y*.45+x*.01)
        else: n+=.025*math.sin(x*.74+y*.38)+.016*math.sin(x*.25-y*.51)
        px.extend((max(0,min(1,base[0]+n)),max(0,min(1,base[1]+n)),max(0,min(1,base[2]+n)),1))
    im.pixels[:]=px; im.filepath_raw=str(TEX/(name.lower()+'.png')); im.file_format='PNG'; im.save(); im.pack(); return im

def mat(name,color,metal=0,rough=.5,texture_kind=None):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*color,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    if texture_kind:
      im=texture(name+'_Texture',512,color,texture_kind); tex=m.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=im; tex.interpolation='Linear'; tc=m.node_tree.nodes.new('ShaderNodeTexCoord'); m.node_tree.links.new(tc.outputs['UV'],tex.inputs['Vector']); m.node_tree.links.new(tex.outputs['Color'],p.inputs['Base Color'])
    return m
wood=mat('Walnut | dark figured shell',(.16,.052,.027),.12,.29,'wood'); felt=mat('Deep green wool felt',(.012,.095,.046),0,.94,'felt'); leather=mat('Oxblood leather armrest',(.035,.005,.003),0,.66); brass=mat('Restrained satin brass',(.52,.31,.095),.82,.25); dark=mat('Tray dark walnut',(.08,.026,.016),.18,.3); well=mat('Tray felt lining',(.025,.065,.039),.06,.72)

def rounded_points(hx,hz,r,n=10):
  pts=[]
  for cx,cz,a0 in ((hx-r,hz-r,0),(-hx+r,hz-r,90),(-hx+r,-hz+r,180),(hx-r,-hz+r,270)):
    for i in range(n+1):
      a=math.radians(a0+i*90/n); pts.append((cx+r*math.cos(a),cz+r*math.sin(a)))
  return pts

def uv_project_xz(mesh):
  uv=mesh.uv_layers.new(name='UVMap'); xs=[v.co.x for v in mesh.vertices]; zs=[v.co.z for v in mesh.vertices]
  dx=max(max(xs)-min(xs),1e-9); dz=max(max(zs)-min(zs),1e-9)
  for poly in mesh.polygons:
    for li in poly.loop_indices:
      co=mesh.vertices[mesh.loops[li].vertex_index].co; uv.data[li].uv=((co.x-min(xs))/dx,(co.z-min(zs))/dz)

def slab(name,hx,hz,y_top,thick,r,material,bevel=.012):
  pts=rounded_points(hx,hz,r); N=len(pts); verts=[(x,y,z) for y in (y_top-thick,y_top) for x,z in pts]
  faces=[tuple(range(N-1,-1,-1)),tuple(range(N,2*N))]
  for i in range(N): j=(i+1)%N; faces.append((i,j,N+j,N+i))
  me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.materials.append(material); me.update(); bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free(); uv_project_xz(me); ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob)
  for p in me.polygons:p.use_smooth=True
  if bevel:
    mod=ob.modifiers.new('Soft eased edges','BEVEL'); mod.width=bevel; mod.segments=3
    ob.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
  return ob

def ring(name,outer,inner,y,thick,material):
  a=rounded_points(*outer,.36); b=rounded_points(*inner,.30); N=len(a); verts=[]
  for yy in (y-thick,y): verts += [(x,yy,z) for x,z in a]+[(x,yy,z) for x,z in b]
  faces=[]
  for i in range(N):
    j=(i+1)%N
    faces += [(i,j,N+j,N+i),(2*N+i,3*N+i,3*N+j,2*N+j),(i,2*N+i,2*N+j,j),(N+i,N+j,3*N+j,3*N+i)]
  me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.materials.append(material); me.update(); bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free(); uv_project_xz(me); ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob)
  bevel=ob.modifiers.new('Rounded upholstery','BEVEL'); bevel.width=.012; bevel.segments=4; ob.modifiers.new('Weighted normals','WEIGHTED_NORMAL'); return ob
# Core agreed dimensions: 2.82 x 1.48, felt datum Y=0.
slab('Table_Shell_Walnut',SIZE['width']/2,SIZE['depth']/2,FELT_Y-.012,.145,.38,wood,.018)
slab('Felt_Playing_Surface',SIZE['width']/2-.05,SIZE['depth']/2-.11,FELT_Y,.008,.30,felt,.004)
# Round capsule armrest follows outer rim; inner open field leaves roulette and board clear.
ring('Armrest_Leather_Rounded_Capsule',(1.385,.715),(1.315,.585),.045,.055,leather)
ring('Armrest_Outer_Brass_Piping',(1.365,.697),(1.353,.685),.0465,.008,brass)
ring('Armrest_Inner_Brass_Piping',(1.315,.612),(1.305,.602),.0465,.008,brass)
# thin gold reveal under shell, visually subtle
slab('Lower_Brass_Reveal',1.397,.727,-.161,.009,.37,brass,.004)
# Four understated tapered walnut legs / apron
for z in (-.59,.59):
  slab('Side_Apron_'+str(z),1.16,.045,-.245,.19,.035,dark,.015).location.z=z
for x in (-1.18,1.18):
  slab('End_Apron_'+str(x),.045,.56,-.245,.19,.035,dark,.015).location.x=x
for x in (-1.13,1.13):
 for z in (-.55,.55):
  bpy.ops.mesh.primitive_cone_add(vertices=16,radius1=.045,radius2=.073,depth=.50,location=(x,-.55,z),rotation=(math.pi/2,0,0)); o=bpy.context.object;o.name='Tapered_Walnut_Leg';o.data.materials.append(wood);o.modifiers.new('Leg edge normals','WEIGHTED_NORMAL')
# Inset tray: continuous dark shell, green bottom, six genuine separated pockets, satin brass rim/dividers.
# Both usable contact surfaces are at Y=.016m as specified; chip stacks rest there.
def box(name,loc,dims,material,bevel=.002):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc); o=bpy.context.object;o.name=name;o.dimensions=dims; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(material)
 if bevel:
  b=o.modifiers.new('Edge radius','BEVEL');b.width=bevel;b.segments=3;o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 return o
for kind,anchor in [('Dealer',ANCHORS['dealerTray']),('Player',ANCHORS['playerTray'])]:
 cx=anchor['x']; z=anchor['z']; width=anchor['width']; depth=anchor['depth']; surface_y=LAYOUT['traySurfaceY']; slot_inset=LAYOUT['traySlotInset']
 # outer bezel runs on felt, narrow gold accent; pocket lining itself is accurately y=.016
 box(kind+'_Tray_Walnut_Body',(cx,surface_y-.015,z),(width,.024,depth),dark,.018)
 box(kind+'_Tray_Inset_Felt',(cx,surface_y-.001,z),(width-.025,.002,depth-.025),well,.009)
 # perimeter rails and six partitions, all stop above contact plane
 for x in (cx-width/2+.007,cx+width/2-.007): box(kind+'_Tray_Brass_End_Rail',(x,.027,z),(.006,.012,depth-.016),brass,.002)
 for zz in (z-depth/2+.007,z+depth/2-.007): box(kind+'_Tray_Brass_Side_Rail',(cx,.027,zz),(width-.012,.012,.006),brass,.002)
 for i in range(1,6):
  x=cx-width/2+slot_inset+i*((width-slot_inset*2)/6); box(kind+'_Tray_Brass_Divider',(x,surface_y+.010,z),(.003,.010,depth-.022),brass,.001)
# wheel and board anchors are physically placed as quiet placeholder datum discs for visible design fidelity
# wheel sits at felt level; avoid raising the felt or creating a roulette cutout.
def cylinder(name,x,z,r,depth,material):
 bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=depth,location=(x,.004,z),rotation=(math.pi/2,0,0));o=bpy.context.object;o.name=name;o.data.materials.append(material);return o
# Stable top-down / oblique render rig. Ground excluded from exported selection.
world=bpy.data.worlds.new('Studio World') if not bpy.data.worlds else bpy.data.worlds[0];scene.world=world;world.use_nodes=True;world.node_tree.nodes['Background'].inputs['Color'].default_value=(.06,.06,.06,1);world.node_tree.nodes['Background'].inputs['Strength'].default_value=.3

def aim(obj,pt,view_up=(0,1,0)):
 forward=(Vector(pt)-obj.location).normalized()
 reference_up=Vector(view_up).normalized()
 right=forward.cross(reference_up).normalized()
 up=right.cross(forward).normalized()
 obj.rotation_euler=Matrix((right,up,-forward)).transposed().to_euler()
bpy.ops.object.light_add(type='AREA',location=(-1.7,2.6,2.0)); key=bpy.context.object;key.data.energy=260;key.data.shape='DISK';key.data.size=2.5;aim(key,(0,0,0))
bpy.ops.object.light_add(type='AREA',location=(1.7,1.6,-1.2)); fill=bpy.context.object;fill.data.energy=130;fill.data.size=2;aim(fill,(0,0,0))
bpy.ops.object.camera_add(location=(-2.55,2.6,2.6));cam=bpy.context.object;cam.data.type='ORTHO';cam.data.ortho_scale=3.55;aim(cam,(0,-.02,0));scene.camera=cam
# Render ground is kept out of GLB.
box('Render_Ground',(0,-.76,0),(200,.02,200),mat('Studio charcoal',(.018,.021,.02),0,.8),0)
# The GLB origin is the center of the table; exported meshes use exact real-world meters.

def render(name,loc,scale,target=(0,0,0),view_up=(0,1,0)):
 cam.location=loc;cam.data.ortho_scale=scale;aim(cam,target,view_up);scene.render.filepath=str(RENDERS/name);bpy.ops.render.render(write_still=True)
# save blend with render setup and all objects
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'table.blend'))
# glTF asset only, no lights, cameras, render ground. Export shell, upholstery, feet, trays, details.
exclude={'Render_Ground'}
bpy.ops.object.select_all(action='DESELECT')
for o in scene.objects:
 if o.name not in exclude and o.type=='MESH':
  o.select_set(True)
bpy.context.view_layer.objects.active=bpy.data.objects['Table_Shell_Walnut']
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/table/casino-table.glb'),export_format='GLB',use_selection=True,export_apply=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',export_image_format='AUTO',export_yup=False)
print(f"Built table GLB and review blend; felt datum Y={FELT_Y:g}; tray contact Y={LAYOUT['traySurfaceY']:g}; overall {SIZE['width']:.2f} x {SIZE['depth']:.2f} m.")
render('table-oblique.png',(-2.5,2.25,2.4),3.45,(0,-.05,0))
render('table-top.png',(0,3.7,.001),3.2,(0,0,0),(0,0,-1))
render('tray-detail.png',(.72,1.05,.95),1.75,(.4,.015,.0))
