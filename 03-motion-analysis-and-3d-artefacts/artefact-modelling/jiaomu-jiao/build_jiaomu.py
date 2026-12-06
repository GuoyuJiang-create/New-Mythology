"""Build reference-based, editable Jiaomu Jiao objects and export GLB."""
from math import cos, pi, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Vector


def material(name, color, metal=0, rough=.3, coat=.15):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shade = mat.node_tree.nodes.get("Principled BSDF")
    shade.inputs["Base Color"].default_value = (*color, 1)
    shade.inputs["Metallic"].default_value = metal
    shade.inputs["Roughness"].default_value = rough
    shade.inputs["Coat Weight"].default_value = coat
    return mat


def mesh(name, vertices, faces, mat, uv=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for poly in data.polygons:
        poly.use_smooth = True
    if uv:
        layer = data.uv_layers.new()
        for loop in data.loops:
            layer.data[loop.index].uv = uv[loop.vertex_index]
    return obj


def tube(name, points, radius, mat, closed=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.use_fill_caps = not closed
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for node, point in zip(spline.points, points):
        node.co = (*point, 1)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def sampled(fn, count=120, end=1):
    return [fn(end * i / count) for i in range(count + 1)]


def box(name, position, dimensions, bevel, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=position)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mod = obj.modifiers.new("Rounded edges", "BEVEL")
    mod.width = bevel
    mod.segments = 4
    obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    obj.data.materials.append(mat)
    return obj


def crown():
    jade = material("Celadon nephrite", (.19, .43, .30), .12, .24, .44)
    dark_jade = material("Dark nephrite", (.054, .17, .115), .18, .27, .36)
    gold = material("Brushed pale gold", (.50, .31, .13), .76, .29)
    band = lambda t: (1.98 * sin(t), .64 * (1 - cos(t)), -1.08 + .16 * abs(sin(t)))
    for z in (-.075, .075):
        tube("Crown band border", sampled(lambda t: (*band(t-1.61)[:2], band(t-1.61)[2] + z),
                                        end=3.22), .032, gold)
    tube("Carved jade band", sampled(lambda t: band(t-1.61), end=3.22), .102, dark_jade)
    for sign, label in ((-1, "Left"), (1, "Right")):
        vertices, faces, uv = [], [], []
        rows, around = 61, 36
        for row in range(rows):
            t = row / (rows - 1)
            center_x = sign * (.77 + 1.45 * t + .37 * sin(pi * t))
            height = -1.02 + 3.0 * t - .10 * t**4
            depth = .12 + .32 * t - .64 * t**2
            width = .032 + .49 * (1 - t)**.72 * (.45 + .62 * sin(pi * min(t + .08, 1))**.7)
            thickness = .018 + .115 * (1 - t)**.66
            for col in range(around):
                a = tau * col / around
                # Corrugation resembles shallow cuts carved in the face of the jade.
                facets = 1 + .095 * cos(7 * a + 2 * t) * sin(pi * t)**.7
                vertices.append((center_x + width * cos(a) * facets,
                                 depth + thickness * sin(a) * facets + .24 * cos(a) * sin(pi * t),
                                 height - .38 * width * cos(a)))
                uv.append((t, col / around))
                if row:
                    nxt = (col + 1) % around
                    base = (row - 1) * around
                    faces.append((base+col, base+nxt, base+around+nxt, base+around+col))
        faces.extend((tuple(reversed(range(around))), tuple(range((rows-1)*around, rows*around))))
        mesh("Jade_Horn_" + label, vertices, faces, jade, uv)
        foot = sign * .76
        tube("Horn socket", sampled(lambda t: (foot + .23 * cos(t), .12 * sin(t) - .015, -1.02),
                                   end=tau)[:-1], .033, gold, True)
    for i in range(7):
        t = (i-3) * .165
        x, y, z = band(t)
        box("Gold band inlay", (x, y-.109, z), (.067, .038, .088), .014, gold)


def instrument():
    wood = material("Smoked walnut", (.093, .042, .020), .03, .41)
    silver = material("Brushed silver", (.58, .64, .63), .87, .26)
    brass = material("Dark brass", (.32, .20, .085), .73, .36)
    profile = [(0, -2.24), (.13, -2.24), (.20, -2.11), (.224, -1.88),
               (.20, -.77), (.26, -.59), (.24, -.45), (0, -.45)]
    lathe("Wooden grip", profile, wood)
    for z in (-2.1, -.7, -.56):
        tube("Silver ferrule", sampled(lambda a: (.225*cos(a), .225*sin(a), z), end=tau)[:-1],
             .035, silver, True)
    center = Vector((0, 0, .75))
    for radius, tilt, thickness in ((1.28, 0, .035), (1.14, .76, .026), (1.02, -1.05, .022)):
        tube("Graduated celestial ring", sampled(lambda a: center +
             Vector((radius*cos(a), radius*sin(a)*sin(tilt), radius*sin(a)*cos(tilt))), end=tau)[:-1],
             thickness, silver, True)
    for i in range(36):
        a = tau*i/36
        tube("Graduation", [(r*cos(a), -.038, .75+r*sin(a)) for r in (1.23, 1.32)], .009, brass)
    tube("Polar axis", [(-.96, -.23, .41), (1.04, .25, 1.10)], .023, brass)
    for point, radius in [((0, 0, .75), .13), ((.63, .15, .97), .070), ((-.57,-.14,.54), .05)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=radius, location=point)
        bpy.context.object.name = "Celestial marker"
        bpy.context.object.data.materials.append(brass)


def shoulder():
    silk = material("Ink blue silk", (.016, .074, .092), .16, .32, .23)
    thread = material("Pale silk embroidery", (.33, .30, .19), .36, .43)
    edge = material("Blue black silk binding", (.038, .11, .118), .11, .43)
    def cloth(a, t):
        scallop = .25*cos(4*a) + .13*cos(8*a)
        radius = .70 + t * (1.63 + scallop)
        return (radius*cos(a), radius*sin(a)*.83,
                1.04 - 1.27*t**1.15 + .16*t*cos(8*a+.5*t) + .14*t*cos(3*a))
    n, m = 144, 30
    vertices = [cloth(tau*i/n, j/m) for j in range(m+1) for i in range(n)]
    faces = [(j*n+i,(j+1)*n+i,(j+1)*n+(i+1)%n,j*n+(i+1)%n)
             for j in range(m) for i in range(n)]
    obj = mesh("Four-lobed silk mantle", vertices, faces, silk)
    shell = obj.modifiers.new("Fabric thickness", "SOLIDIFY")
    shell.thickness = .03
    for t, radius, mat in ((.02,.028, edge), (.91,.012,thread), (.97,.033,edge)):
        tube("Stitched edge", [cloth(tau*i/n, t) for i in range(n)], radius, mat, True)
    for i in range(8):
        angle = tau*i/8
        def sprig(s):
            a = angle + .14*cos(tau*s)*sin(pi*s)
            x, y, z = cloth(a, .27 + .54*s)
            return x, y, z+.016
        tube("Embroidered sprig", sampled(sprig, 36), .008, thread)
        for j in range(3):
            t = .40 + .12*j
            for sign in (-1,1):
                tube("Embroidered stem stitch", sampled(lambda s: tuple(
                    value + (.017 if axis==2 else 0) for axis,value in enumerate(
                        cloth(angle+sign*.12*sin(pi*s), t+.16*s))), 24), .006, thread)


def lathe(name, profile, mat, petals=0):
    n = 144
    vertices = []
    faces = []
    offsets = []
    for j, (r, z) in enumerate(profile):
        offsets.append(len(vertices))
        if r == 0:
            vertices.append((0,0,z))
        else:
            for i in range(n):
                a = tau*i/n
                rad = r*(1+petals*min(1,r/1.8)**2*cos(10*a))
                vertices.append((rad*cos(a), rad*sin(a), z))
        if not j:
            continue
        for i in range(n):
            k = (i+1) % n
            p, q = offsets[-2:]
            if profile[j-1][0] == 0:
                faces.append((p, q+k, q+i))
            elif r == 0:
                faces.append((p+i, p+k, q))
            else:
                faces.append((p+i, p+k, q+k, q+i))
    return mesh(name, vertices, faces, mat)


def dish():
    glaze = material("Longquan glaze", (.205,.37,.263), .03, .19, .48)
    clay = material("Exposed foot ring", (.26,.19,.11), .02,.60)
    profile = [(0,.10),(.71,.10),(.93,.10),(.96,0),(1.04,0),(1.10,.16),(1.36,.23),
               (1.66,.39),(1.93,.60),(2.10,.76),(2.16,.80),(2.18,.84),(2.15,.88),
               (2.09,.87),(2.01,.81),(1.88,.70),(1.65,.54),(1.39,.42),(1.11,.33),(.83,.29),
               (.54,.275),(.31,.272),(0,.272)]
    lathe("Ten-lobed glazed basin", profile, glaze, .026)
    lathe("Unglazed ring", [(.955,.004),(.96,-.006),(1.04,-.006),(1.055,.012),(1.043,.028),(.952,.02),(.955,.004)], clay)


def seal():
    brown = material("Brown bronze", (.26,.16,.077), .69,.44)
    patina = material("Blue-green patina", (.058,.17,.143), .49,.48)
    gold = material("Bronze stamp strokes", (.31,.21,.087), .64,.37)
    box("Cast seal block", (0,0,.24), (2.05,2.05,.48), .075, brown)
    box("Beveled shoulder", (0,0,.52), (1.90,1.90,.18), .058, patina)
    points = sampled(lambda t: (.70*cos(t), .13*sin(2*t), .61+.79*sin(t)), 70, pi)
    tube("Arched bronze knob", points, .147, brown)
    for i in range(5):
        shift = .075*i
        tube("Knob chasing", sampled(lambda t: ((.52+shift)*cos(t), -.111,
             .633+(.53+shift)*sin(t)), 65, pi), .012, patina)
    stroke_sets = [
        [[(-.83,.44),(-.61,.73),(-.33,.73),(-.53,.49)],[(-.82,-.61),(-.70,.42),(-.31,.42),(-.29,-.60)],
         [(-.76,-.05),(-.32,-.05)],[(-.74,-.36),(-.31,-.36)],[(-.53,.40),(-.52,-.58)]],
        [[(.07,.47),(.11,.68),(.78,.68),(.78,.49)],[(.39,.79),(.47,.69)],
         [(.25,.46),(.04,.21)],[(.12,.29),(.12,-.64)],[(.33,.41),(.79,.41)],[(.54,.41),(.48,.20)],
         [(.35,-.62),(.35,.17),(.77,.17),(.77,-.62),(.35,-.62)],[(.35,-.22),(.76,-.22)]],
    ]
    for glyph in stroke_sets:
        for stroke in glyph:
            tube("Mirrored seal lettering", [(-x,y,-.019) for x,y in stroke], .025, gold)
    tube("Seal face perimeter", [(-.91,-.91,-.01),(.91,-.91,-.01),(.91,.91,-.01),(-.91,.91,-.01)],
         .025, gold, True)


def export():
    directory = Path(sys.argv[sys.argv.index("--")+1]).resolve()
    for name, builder in (("jade-crown", crown), ("star-instrument", instrument), ("silk-mantle", shoulder),
                          ("celadon-dish", dish), ("bronze-seal", seal)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        builder()
        bpy.ops.wm.save_as_mainfile(filepath=str(directory / (name + ".blend")), compress=True)
        bpy.ops.export_scene.gltf(filepath=str(directory / (name + ".glb")), export_apply=True)


if __name__ == "__main__":
    export()
