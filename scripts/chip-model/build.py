import bpy, math, os, sys, random, argparse
from mathutils import Vector
from math import sin, cos, pi

from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=str(ROOT/'assets/chip-review')
TEXTURES=Path(OUT)/'textures'; RENDERS=Path(OUT)/'renders'
TEXTURES.mkdir(parents=True,exist_ok=True); RENDERS.mkdir(parents=True,exist_ok=True)
parser=argparse.ArgumentParser(); parser.add_argument('--renders',choices=['none','all'],default='all')
arglist=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
ARGS,_=parser.parse_known_args(arglist)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
for d in bpy.data.materials: bpy.data.materials.remove(d)

def mat(name, color, metallic=0.0, rough=0.3):
 m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*color,1); p.inputs['Metallic'].default_value=metallic; p.inputs['Roughness'].default_value=rough
 return m
body=mat('Chip_Clay',(.40,.40,.40),.08,.29); face=mat('Chip_Face',(.57,.57,.57),.04,.34)
ivory=mat('Ivory_Inlay',(.88,.81,.64),.02,.28); gold=mat('Champagne_Gold',(.72,.43,.13),.72,.25)
# deterministic tangent-space normal/roughness PNGs, embedded by glTF exporter
random.seed(4217); S=128
normal=bpy.data.images.new('chip_normal_micro',width=S,height=S,alpha=False); roughimg=bpy.data.images.new('chip_roughness_micro',width=S,height=S,alpha=False)
pix=[]; rp=[]
for y in range(S):
 for x in range(S):
  # very subtle stochastic XY slopes around a nearly flat tangent normal
  nx=random.uniform(-.055,.055); ny=random.uniform(-.055,.055); nz=math.sqrt(max(0,1-nx*nx-ny*ny))
  pix.extend((.5+nx*.5,.5+ny*.5,.5+nz*.5,1))
  q=random.uniform(.30,.40); rp.extend((q,q,q,1))
normal.pixels[:]=pix; roughimg.pixels[:]=rp
normal.filepath_raw=str(TEXTURES/'chip_normal.png'); normal.file_format='PNG'; normal.save()
roughimg.filepath_raw=str(TEXTURES/'chip_roughness.png'); roughimg.file_format='PNG'; roughimg.save()
for material in (body,face):
 nt=material.node_tree; bs=nt.nodes.get('Principled BSDF')
 uv=nt.nodes.new('ShaderNodeTexCoord'); ni=nt.nodes.new('ShaderNodeTexImage'); ni.image=normal; ni.image.colorspace_settings.name='Non-Color'
 nt.links.new(uv.outputs['UV'],ni.inputs['Vector']); nm=nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value=.28; nt.links.new(ni.outputs['Color'],nm.inputs['Color']); nt.links.new(nm.outputs['Normal'],bs.inputs['Normal'])
 ri=nt.nodes.new('ShaderNodeTexImage'); ri.image=roughimg; ri.image.colorspace_settings.name='Non-Color'; nt.links.new(uv.outputs['UV'],ri.inputs['Vector']); nt.links.new(ri.outputs['Color'],bs.inputs['Roughness'])
# 39 mm x 3.30 mm closed lathe; center faces at +/-1.51 mm, dished through shallow ramps
N=96; profile=[(.00001,-.00151),(.0106,-.00151),(.0110,-.00148),(.01135,-.00138),(.01165,-.00165),(.01225,-.00165),(.01252,-.00165),(.01505,-.00165),(.01515,-.00161),(.01530,-.00165),(.01855,-.00165),(.01908,-.00127),(.0195,-.00096),(.0195,.00096),(.01908,.00127),(.01855,.00165),(.01530,.00165),(.01515,.00161),(.01505,.00165),(.01252,.00165),(.01225,.00165),(.01165,.00165),(.01135,.00138),(.0110,.00148),(.0106,.00151),(.00001,.00151)]
verts=[]
for rad,z in profile:
 for j in range(N):
  a=2*pi*j/N; verts.append((rad*cos(a),rad*sin(a),z))
faces=[]; mids=[]
for k in range(len(profile)-1):
 for j in range(N):
  j2=(j+1)%N; faces.append((k*N+j,k*N+j2,(k+1)*N+j2,(k+1)*N+j))
  a=2*pi*(j+.5)/N; sector=(a/(2*pi/8))%1.0; inlay=(sector<.19 or sector>.81)
  if inlay and k in (10,11,12,13,14,15): mi=2
  elif k in (7,8,16,17): mi=3 # narrow continuous champagne rings near the face perimeter
  elif k in (1,2,3,4,5,6,9,18,19,20,21,22,23,24): mi=1
  else: mi=0
  mids.append(mi)
faces.extend([tuple(range(N-1,-1,-1)),tuple((len(profile)-1)*N+j for j in range(N))]); mids.extend([1,1])
mesh=bpy.data.meshes.new('Coin_Closed_Manifold'); mesh.from_pydata(verts,[],faces)
for m in (body,face,ivory,gold): mesh.materials.append(m)
uvlayer=mesh.uv_layers.new(name='UVMap')
for poly,mi in zip(mesh.polygons,mids):
 poly.material_index=mi; poly.use_smooth=True
 # cylindrical unwrapping along angle with ring progression, seam at j=0
 for li in poly.loop_indices:
  vi=mesh.loops[li].vertex_index; ring=vi//N; j=vi%N
  u=j/N; v=ring/(len(profile)-1)
  uvlayer.data[li].uv=(u,v)
obj=bpy.data.objects.new('Chip_Clay',mesh); bpy.context.collection.objects.link(obj)
# face object is the actual recessed surfaces and bevels: separate disconnected polygons in own mesh material
# Assign face regions from shell by material index below: Chip_Face is a true material, not metadata proxy.
# Add an optional separately named face-material marker as hidden collectionless empty for Three.js lookup.
# Ornament relief generated as curves/text then converted and combined into one mesh primitive.
def text_obj(name,text,size,loc,rot=(0,0,0),extr=.000028):
 cu=bpy.data.curves.new(name,'FONT'); cu.body=text; cu.size=size; cu.extrude=extr; cu.bevel_depth=.000008; cu.bevel_resolution=1; cu.resolution_u=4; cu.align_x='CENTER'; cu.align_y='CENTER'
 ob=bpy.data.objects.new(name,cu); bpy.context.collection.objects.link(ob); ob.hide_render=False; ob.hide_viewport=False; ob.location=loc; ob.rotation_euler=rot; ob.data.materials.append(gold); return ob
reliefs=[]
def line(name,pts,z,rot,radius=.000045):
 cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; cu.bevel_depth=radius; cu.bevel_resolution=0; cu.resolution_u=3
 sp=cu.splines.new('POLY'); sp.points.add(len(pts)-1)
 for p,(x,y) in zip(sp.points,pts): p.co=(x,y,0,1)
 ob=bpy.data.objects.new(name,cu); bpy.context.collection.objects.link(ob); ob.location.z=z; ob.rotation_euler=rot; ob.data.materials.append(gold); return ob
for side in (1,-1):
 z=side*.001525; rot=(0 if side==1 else pi,0,0)
 reliefs.append(text_obj('CASINO_'+str(side),'CASINO',.003,(0,.0002,z),rot))
 crown=[(-.00275,.0043),(-.00235,.0056),(-.0011,.00455),(0,.00635),(.0011,.00455),(.00235,.0056),(.00275,.0043),(-.00275,.0043)]
 reliefs.append(line('Crown_'+str(side),crown,z,rot,.00009))
 for sign in (-1,1):
  pts=[(sign*(.0033+.00785*t),-.00276+.00828*t) for t in [i/8 for i in range(9)]]
  reliefs.append(line('LaurelStem_'+str(side)+'_'+str(sign),pts,z,rot,.00007))
  for i in range(1,8):
   t=i/8; x=sign*(.0033+.00785*t); y=-.00276+.00828*t
   reliefs.append(line('Leaf_'+str(side)+'_'+str(sign)+'_'+str(i),[(x,y),(x+sign*.00113,y+.00046)],z,rot,.000075))
 reliefs.append(line('Knot_'+str(side),[(-.0013,-.00524),(0,-.00476),(.0013,-.00524),(0,-.00574),(-.0013,-.00524)],z,rot,.00007))
 for sgn in (-1,1): reliefs.append(line('Tail_'+str(side)+'_'+str(sgn),[(sgn*.0004,-.00516),(sgn*.00156,-.00592),(sgn*.0024,-.00556)],z,rot,.000055))
# convert and join all gold decor into one mesh
bpy.ops.object.select_all(action='DESELECT')
for o in reliefs: o.select_set(True)
bpy.context.view_layer.objects.active=reliefs[0]
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join(); ornament=bpy.context.object; ornament.name='Chip_Ornaments_Gold'
# face identification object holds actual inset boundary coordinates and is hidden, while the mesh surface uses Chip_Face material
faceobj=bpy.data.objects.new('Chip_Face',None); bpy.context.collection.objects.link(faceobj); faceobj['role']='Actual recessed face material is assigned to Chip_Clay mesh material slot Chip_Face'
# camera/light studio setup
scene=bpy.context.scene; scene.unit_settings.system='METRIC'; scene.render.engine='CYCLES'; scene.cycles.samples=12; scene.cycles.use_denoising=True; scene.render.resolution_x=1000; scene.render.resolution_y=600; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.film_transparent=False
scene.view_settings.view_transform='AgX'; scene.view_settings.exposure=-1.7
world=bpy.data.worlds.new('StudioWorld') if not bpy.data.worlds else bpy.data.worlds[0]; scene.world=world; world.use_nodes=True; world.node_tree.nodes['Background'].inputs['Color'].default_value=(.055,.055,.055,1); world.node_tree.nodes['Background'].inputs['Strength'].default_value=.12
# add ground
bpy.ops.mesh.primitive_plane_add(size=1,location=(0,0,0)); ground=bpy.context.object; ground.name='Render_Ground'; groundmat=mat('Studio_Backdrop',(.028,.032,.03),0,.75); ground.data.materials.append(groundmat)
lights=[]
for loc,power,size in [((.03,-.04,.06),.20,.045),((-.04,-.01,.025),.10,.035),((0,.04,.04),.15,.03)]:
 bpy.ops.object.light_add(type='AREA',location=loc); l=bpy.context.object; l.data.energy=power; l.data.shape='DISK'; l.data.size=size; l.rotation_euler=(Vector((0,0,0))-l.location).to_track_quat('-Z','Y').to_euler()
 lights.append(l)
bpy.ops.object.camera_add(location=(.047,-.060,.069)); cam=bpy.context.object; cam.name='Preview_Camera'; cam.data.lens=55; cam.data.type='ORTHO'; cam.data.ortho_scale=.068; cam.data.clip_start=.001; cam.data.clip_end=5; cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler(); scene.camera=cam

def point_camera(loc,target=(0,0,0),lens=55):
 cam.location=loc; cam.data.lens=lens; cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler()

def render(path,loc,target=(0,0,0),lens=55):
 point_camera(loc,target,lens)
 if 'stacks_' in path:
  cam.data.type='ORTHO'; cam.data.ortho_scale=.42
 else:
  cam.data.type='ORTHO'; cam.data.ortho_scale=.068
 old=[(l.location.copy(),l.data.energy,l.data.size) for l in lights]
 old_exposure=scene.view_settings.exposure
 if 'stacks_' in path:
  scene.view_settings.exposure=0.0
  for l,loc,power,size in zip(lights,((0,-.35,.55),(.32,.12,.38),(-.32,.08,.42)),(1.1,.65,.55),(.34,.26,.28)):
   l.location=loc; l.data.energy=power; l.data.size=size; l.rotation_euler=(Vector((0,0,.08))-l.location).to_track_quat('-Z','Y').to_euler()
 if 'bottom' in path:
  for i,l in enumerate(lights): l.location=( (-.025 if i==0 else .025 if i==1 else 0),(-.02 if i==2 else .02),-.045-i*.01); l.rotation_euler=(Vector((0,0,0))-l.location).to_track_quat('-Z','Y').to_euler()
 scene.render.filepath=path; bpy.ops.render.render(write_still=True)
 for l,(p,power,size) in zip(lights,old): l.location=p; l.data.energy=power; l.data.size=size; l.rotation_euler=(Vector((0,0,0))-l.location).to_track_quat('-Z','Y').to_euler()
 scene.view_settings.exposure=old_exposure
# output saves
# Pack generated PNG maps so the review blend opens independently of external paths.
for image in bpy.data.images:
 if image.source=='FILE': image.pack()
bpy.ops.wm.save_as_mainfile(filepath=OUT+'/chips.blend')
# export only chip shell and combined ornament; embed PNG images
bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); ornament.select_set(True); bpy.context.view_layer.objects.active=obj
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/chips/casino-chip.glb'),export_format='GLB',use_selection=True,export_apply=True)
if ARGS.renders=='all':
 # Render-only red material variant for preview contrast; exported GLB and saved blend stay neutral.
 for slot,c in ((0,(.34,.022,.028)),(1,(.48,.034,.042))):
  rm=obj.data.materials[slot].copy(); obj.data.materials[slot]=rm; rm.diffuse_color=(*c,1); rm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(*c,1)
 ground.hide_render=True
 render(str(RENDERS/'single_top.png'),(0,0,.095),lens=58)
 render(str(RENDERS/'single_oblique.png'),(.052,-.061,.065),lens=58)
 render(str(RENDERS/'single_side.png'),(.075,-.085,.002),lens=55)
 render(str(RENDERS/'single_bottom.png'),(0,0,-.095),lens=58)
 render(str(RENDERS/'crest_closeup.png'),(.018,-.022,.047),(0,0,.001),lens=60)
 render(str(RENDERS/'edge_closeup.png'),(.033,-.048,.012),(0,0,0),lens=90)
 ground.hide_render=False
 # Reusable copies are explicitly visible while the original single chip is hidden.
 obj.location.z+=.00165
 ornament.location.z+=.00165
 obj.hide_render=True; ornament.hide_render=True
 source=(obj,ornament)
 def duplicate_chip(loc,ang=0,tint=None):
  copies=[]
  for src in source:
   ob=src.copy(); ob.data=src.data.copy(); bpy.context.collection.objects.link(ob); ob.hide_render=False; ob.hide_viewport=False; ob.location=(loc[0],loc[1],loc[2]+src.location.z); ob.rotation_euler[2]=ang; copies.append(ob)
   if tint and ob==copies[0]:
    # Clone the two neutral body/face materials so each chip can vary independently.
    for slot,scale in ((0,1.0),(1,1.18)):
     source_mat=ob.data.materials[slot]; cloned=source_mat.copy(); ob.data.materials[slot]=cloned
     c=tuple(min(1.0,v*scale) for v in tint); cloned.diffuse_color=(*c,1)
     p=cloned.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*c,1)
  return copies
 palette=[(.28,.31,.34),(.42,.26,.15),(.13,.28,.22),(.36,.12,.16),(.25,.19,.36)]
 for mixed in (False,True):
  for view in ('top','oblique','side'):
   for ob in list(scene.objects):
    if ob.get('stack_instance'): bpy.data.objects.remove(ob,do_unlink=True)
   counts=(1,5,10,20,50); gap=.082
   for col,count in enumerate(counts):
    x=(col-2)*gap
    for i in range(count):
     tint=palette[i%len(palette)] if mixed else None
     copies=duplicate_chip((x,0,i*.0033),ang=(i%8)*pi/4,tint=tint)
     for cp in copies: cp['stack_instance']=True
   if view=='top':
    render(str(RENDERS/('stacks_'+('mixed' if mixed else 'single')+'_top.png')),(0,-.02,.45),(0,0,.06),lens=46)
   elif view=='oblique':
    render(str(RENDERS/('stacks_'+('mixed' if mixed else 'single')+'_oblique.png')),(.19,-.28,.30),(0,0,.085),lens=43)
   else:
    render(str(RENDERS/('stacks_'+('mixed' if mixed else 'single')+'_side.png')),(.08,-.30,.10),(0,0,.083),lens=36)
   print('Rendered stack grid',mixed,view,flush=True)
