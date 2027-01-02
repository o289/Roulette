"""Blender meshes, authored in metres with Z up and zero at +Y."""
from math import cos, hypot, sin, tau

import bpy
from mathutils import Vector


def mesh(name, vertices, faces, material, parent, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    if material:
        data.materials.append(material)
    for polygon in data.polygons:
        polygon.use_smooth = smooth
    return obj


def group(name):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    return obj


def point(radius, angle, height):
    return (radius * sin(angle), radius * cos(angle), height)


def turned(name, profile, material, parent, *, segments=144, closed=False,
           angle_start=0, angle_span=tau, grain="planar"):
    """Sweep a section around the exact rotor origin and unwrap the finish."""
    full = abs(angle_span - tau) < 1e-6
    columns = segments if full else segments + 1
    angles = [angle_start + angle_span * i / segments for i in range(columns)]
    vertices = [point(r, a, h) for r, h in profile for a in angles]
    ring_count = len(profile)
    faces, uv_faces = [], []
    for ring in range(ring_count if closed else ring_count - 1):
        next_ring = (ring + 1) % ring_count
        for col in range(segments):
            next_col = (col + 1) % columns
            indices = (ring*columns+col, ring*columns+next_col,
                       next_ring*columns+next_col, next_ring*columns+col)
            faces.append(indices)
            if grain == "maple":
                # 8枚の扇形を突き板にする。木目は各扇の中心を通る向き。
                sector = col // (segments // 8)
                middle = (sector+.5)*tau/8
                uv_faces.append([(.5+vertices[k][0]*cos(middle)-vertices[k][1]*sin(middle)+sector*.131,
                                  .5+vertices[k][0]*sin(middle)+vertices[k][1]*cos(middle))
                                 for k in indices])
            elif grain == "turned":
                uv_faces.append([(s*3/segments, .5+(vertices[k][2]+hypot(*vertices[k][:2]))*4)
                                 for s, k in zip((col, col+1, col+1, col), indices)])
            else:
                uv_faces.append([(.5+vertices[k][0]/1.02, .5+vertices[k][1]/1.02) for k in indices])
    obj = mesh(name, vertices, faces, material, parent, smooth=full)
    uv = obj.data.uv_layers.new(name="UVMap")
    for polygon, coords in zip(obj.data.polygons, uv_faces):
        for index, value in zip(polygon.loop_indices, coords):
            uv.data[index].uv = value
    return obj


def inlay(name, a, profile, half, material, parent, lift=.00035):
    """A narrow radial strip lying just above a turned profile."""
    points = []
    for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
        for step in range(0 if not points else 1, 5):
            r, h = r0+(r1-r0)*step/4, h0+(h1-h0)*step/4
            for side in (-half, half):
                points.append((r*sin(a)+side*cos(a), r*cos(a)-side*sin(a), h+lift))
    faces = [(i, i+2, i+3, i+1) for i in range(0, len(points)-2, 2)]
    return mesh(name, points, faces, material, parent)


def bead(name, r, h, width, height, material, parent):
    # 面の順序を調整し、縁の上面法線を外向きにする。
    profile = [(r-width*cos(tau*i/10), h+height*sin(tau*i/10)) for i in range(10)]
    return turned(name, profile, material, parent, closed=True)


def axial_detail(name, start, end, section, material, parent, *, segments=24):
    """Turn the handle profile along its own axis, independent of the hub."""
    start, end = Vector(start), Vector(end)
    direction = (end - start).normalized()
    side = direction.cross(Vector((0, 0, 1))).normalized()
    up = direction.cross(side)
    count = segments
    points = [
        start.lerp(end, fraction) + radius*(side*cos(tau*i/count)+up*sin(tau*i/count))
        for fraction, radius in section for i in range(count)
    ]
    faces = [((row+1)*count+i, (row+1)*count+(i+1)%count,
              row*count+(i+1)%count, row*count+i)
             for row in range(len(section)-1) for i in range(count)]
    return mesh(name, points, [face[::-1] for face in faces], material, parent, smooth=True)


def sphere(name, diameter, material, parent, location=(0, 0, 0), segments=48, rings=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings,
                                         radius=diameter/2, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.data.name = name
    obj.parent = parent
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def bevel(obj, width, segments=2):
    mod = obj.modifiers.new(name="Machined edge radius", type="BEVEL")
    mod.width = width
    mod.segments = segments


def sample_height(profile, radius):
    for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
        if radius <= r1:
            return h0 + (h1-h0) * (radius-r0) / (r1-r0)
    return profile[-1][1]


def deflector(name, a, specs, profile, material, parent):
    r, length, width = (specs[k] for k in ("radius", "radialHalf", "widthHalf"))
    footprint = [(0, -length), (.74*width, -.23*length), (width, 0),
                 (.74*width, .26*length), (0, length), (-.74*width, .26*length),
                 (-width, 0), (-.74*width, -.23*length)]
    points = []
    for x, dr in footprint:
        gx = (r+dr)*sin(a)+x*cos(a)
        gy = (r+dr)*cos(a)-x*sin(a)
        points.append((gx, gy, sample_height(profile, hypot(gx, gy))-.0005))
    points += [point(r, a, specs["height"]+specs["topLift"]),
               point(r-.003, a, specs["height"]+.003)]
    faces = [(i, (i+1)%8, 8 if 1 <= i <= 5 else 9) for i in range(8)]
    faces.extend([(1, 8, 9), (6, 9, 8)])
    obj = mesh(name, points, faces, material, parent)
    bevel(obj, .00045)
    return obj


def pocket(name, a, half, specs, material, parent):
    inner, outer, floor = (specs[k] for k in ("innerRadius", "outerRadius", "floorHeight"))
    radii = [(inner+.0005, .005), (inner+.005, .0014), (inner+.010, 0),
             (outer-.007, 0), (outer-.002, .0036), (outer-.0004, .008)]
    across = [(-1, .0040), (-.88, .0016), (-.72, .00025), (0, 0),
              (.72, .00025), (.88, .0016), (1, .0040)]
    points = [
        point(r, a + fraction*(half-.0011/r), floor+rise+edge)
        for r, rise in radii for fraction, edge in across
    ]
    count = len(across)
    faces = [(row*count+i, row*count+i+1, (row+1)*count+i+1, (row+1)*count+i)
             for row in range(len(radii)-1) for i in range(count-1)]
    return mesh(name, points, faces, material, parent, smooth=True)


def fret(name, a, specs, material, parent):
    inner, outer = specs["innerRadius"], specs["outerRadius"]
    floor, crest = specs["floorHeight"], specs["fretHeight"]
    width = specs["fretWidth"]
    radii = [(inner, .009, .83), (inner+.002, .008, 1), (inner+.010, .0015, 1),
             ((inner+outer)/2, 0, .94), (outer-.007, .002, 1),
             (outer-.001, .007, 1), (outer, .007, .85)]
    points = []
    for r, rise, scale in radii:
        w = width*.5*scale
        top = crest+rise
        for tangential, height in [(-w, floor-.002), (w, floor-.002), (w, top-.0012),
                                    (.75*w, top-.0003), (.40*w, top),
                                    (-.40*w, top), (-.75*w, top-.0003), (-w, top-.0012)]:
            points.append(((r)*sin(a)+tangential*cos(a),
                           (r)*cos(a)-tangential*sin(a), height))
    count = 8
    faces = [tuple(reversed(range(count)))]
    faces.extend((row*count+i, row*count+(i+1)%count,
                  (row+1)*count+(i+1)%count, (row+1)*count+i)
                 for row in range(len(radii)-1) for i in range(count))
    faces.append(tuple(range(len(points)-count, len(points))))
    return mesh(name, points, [face[::-1] for face in faces], material, parent, smooth=False)
