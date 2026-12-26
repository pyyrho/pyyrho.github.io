"""Revolutx companions. Render with Blender 4.3 in background mode.
One transparent orthographic sheet per finish, in two rows of three characters.
Rebuild with blender -b -t 6 -P companions.py -- <output-directory> all 384
"""

import bpy
import math
import sys
import os
from math import sin, cos, pi, radians
from mathutils import Vector, Euler
from pathlib import Path

args = sys.argv[sys.argv.index("--") + 1 :]
out = Path(args[0]).resolve()
out.mkdir(exist_ok=True, parents=True)
which = args[1] if len(args) > 1 else "silver"
cell = int(args[2]) if len(args) > 2 else 384
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = int(os.getenv("SAMPLES", "23"))
s.cycles.use_denoising = False
s.cycles.max_bounces = 2
s.cycles.diffuse_bounces = 1
s.cycles.glossy_bounces = 1
s.cycles.sample_clamp_indirect = 3.0
s.render.resolution_x = 3 * cell
s.render.resolution_y = 2 * cell
s.render.resolution_percentage = 100
s.render.film_transparent = True
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_mode = "RGBA"
s.render.image_settings.compression = 12
s.render.use_persistent_data = True
s.view_settings.view_transform = "AgX"
s.view_settings.look = "AgX - High Contrast"
s.world = bpy.data.worlds.new("Skylight")
s.world.use_nodes = True
s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.65, 0.72, 0.97, 1)
s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.41


def place(data, name, at, parent=None, rotation=(0, 0, 0)):
    obj = bpy.data.objects.new(name, data)
    s.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    obj.location = at
    obj.rotation_euler = Euler(tuple(map(radians, rotation)))
    return obj


camera = bpy.data.cameras.new("Portraits")
camera.type = "ORTHO"
camera.ortho_scale = 9
s.camera = place(camera, "Camera", (0, -35, 0), rotation=(90, 0, 0))


def light(name, loc, power, width, col):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "DISK"
    data.energy = power
    data.size = width
    data.color = col
    obj = place(data, name, loc)
    obj.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()


light("Octabox", (-12, -15, 17), 4600, 13, (1, 0.901, 0.821))
light("Edge", (7, 9, 12), 5450, 10, (0.82, 0.91, 1))
light("Fill", (12, -10, 4), 1340, 12, (0.83, 0.90, 1))
light("Bounce", (0, -12, -4), 480, 10, (1, 0.81, 0.74))


def rgb(code):
    if not isinstance(code, str):
        return code
    return tuple(
        ((int(code[i : i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4)
    ) + (1,)


swatches = {
    "silver": None,
    "caramel": ("EAA230", "764023", "FFD479"),
    "mint": ("4EC5AC", "086857", "AAEFE0"),
    "sky": ("64ADFB", "204D9D", "B5E5FF"),
    "violet": ("AA87F3", "553198", "E1C5FF"),
    "rose": ("FA8395", "B52F54", "FFCFCC"),
    "bronze": ("AF6147", "572D24", "EEB79B"),
    "graphite": ("505969", "151B28", "A9B8C9"),
}
slots = []


def wire(node, color):
    if type(color) == tuple and len(color) == 2:
        slots.append((node, color))
        color = color[0]
    node.default_value = rgb(color)


materials = {}


def mat(c, rough=0.43, metal=0, shade=None, shine=0):
    if not isinstance(c, (tuple, str)):
        return c
    key = (c, rough, metal, shade, shine)
    if key in materials:
        return materials[key]
    m = bpy.data.materials.new(str(c))
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes.get("Principled BSDF")
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    if shine:
        bs.inputs["Emission Color"].default_value = rgb(c)
        bs.inputs["Emission Strength"].default_value = shine
    if shade:
        n = nt.nodes.new("ShaderNodeAttribute")
        n.attribute_name = "border"
        mix = nt.nodes.new("ShaderNodeMixRGB")
        wire(mix.inputs[1], c)
        wire(mix.inputs[2], shade)
        nt.links.new(n.outputs["Fac"], mix.inputs[0])
        nt.links.new(mix.outputs[0], bs.inputs["Base Color"])
    else:
        wire(bs.inputs["Base Color"], c)
    materials[key] = m
    return m


def smooth(v, w=0.028):
    t = max(0, min(1, 0.5 + v / w))
    return t * t * (3 - 2 * t)


def geo(v, f, colour, name, loc, parent, rotation, weights=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    me.materials.append(mat(colour))
    if weights is not None:
        att = me.attributes.new(name="border", type="FLOAT", domain="POINT")
        att.data.foreach_set("value", weights)
    me.polygons.foreach_set("use_smooth", [True] * len(f))
    me.update()
    return place(me, name, loc, parent, rotation)


def surface(
    name, fn, tone, at=(0, 0, 0), rot=(0, 0, 0), parent=None, paint=None, n=32, h=22
):
    v = []
    fs = []
    weights = [] if paint else None
    for k in range(h + 1):
        for j in range(n):
            p = fn((k + 0.0001) / (h + 0.0002), 2 * pi * j / n)
            v.append(p)
            if paint:
                weights.append(paint(*p))
            if k:
                a = (k - 1) * n + j
                b = (k - 1) * n + (j + 1) % n
                fs.append((a, b, b + n, a + n))
    fs.append(tuple(reversed(range(n))))
    fs.append(tuple(range(h * n, h * n + n)))
    return geo(v, fs, tone, name, at, parent or frame, rot, weights)


def sp(x, p):
    return math.copysign(abs(x) ** p, x)


def ball(
    at,
    r,
    c,
    rot=(0, 0, 0),
    name="Round",
    p=1,
    parent=None,
    paint=None,
    detail=1,
    taper=0,
):
    if isinstance(r, (float, int)):
        r = (r, r, r)

    def sphere(z, a):
        t = (z - 0.5) * pi
        w = (cos(t) ** p) * (1 - taper * sin(t))
        return (
            r[0] * w * sp(cos(a), p),
            r[1] * w * sp(sin(a), p),
            r[2] * sp(sin(t), p),
        )

    return surface(
        name, sphere, c, at, rot, parent, paint, int(32 * detail), int(22 * detail)
    )


def stroke(points, r, c, parent=None, name="Curve"):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 10
    curve.bevel_depth = r
    curve.bevel_resolution = 4
    path = curve.splines.new("BEZIER")
    path.bezier_points.add(len(points) - 1)
    for p, loc in zip(path.bezier_points, points):
        p.co = loc[:3]
        p.radius = loc[3] if len(loc) > 3 else 1
        p.handle_left_type = p.handle_right_type = "AUTO"
    curve.materials.append(mat(c))
    return place(curve, name, (0, 0, 0), parent or frame)


white = "FFF3DE"
black = mat("1A1018", 0.34)
pink = "FE7281"
blush = "F88885"
gold = mat("FFBF39", 0.28, 0.57)
eye = mat("130E19", 0.18)
glint = mat("FFFFFF", 0.25, shine=1.8)


# Character rigs. Angles are offsets in degrees around local joints.
poses = []
sides = (-1, 1)
turquoise = mat("5BFFF0", .28, shine=1.25)
sun = mat("FFBA13", .24, shine=.65)


def joint(name, at, parent=None, rot=(0, 0, 0), animate=None):
    ob = place(None, name, at, parent or frame, rot)
    if animate:
        poses.append((ob, animate, Vector(at), Vector(rot)))
    return ob


def pose(t):
    for ob, fn, xyz, angles in poses:
        turn, shift, scale = fn(t)
        ob.rotation_euler = tuple(map(radians, angles + Vector(turn)))
        ob.location = xyz + Vector(shift)
        ob.scale = scale


def motion(x=0, y=0, z=0, dx=0, dy=0, dz=0, size=1):
    return ((x, y, z), (dx, dy, dz), (size,)*3 if isinstance(size, (float,int)) else size)


def peak(t, offset=0, n=3):
    return (.5 + .5*cos(t-offset))**n


def face(parent, x, y, z, r, blink, glow=False, cheeks=True):
    for side in sides:
        pivot = joint("Blink", (side*x, y, z), parent, (0,0,side*18),
                      lambda t: motion(size=(1, 1, 1-.94*peak(t, blink, 110))))
        ball((0,0,0), (r, r*.62, r*1.15), turquoise if glow else eye, parent=pivot)
        if not glow:
            ball((-.29*r,-.55*r,.39*r), r*.23, glint, parent=pivot, detail=.6)
            ball((.34*r,-.57*r,-.17*r), r*.095, glint, parent=pivot, detail=.5)
        if cheeks:
            ball((side*(x+.13), y+.075,z-.15),(.104,.036,.052),blush,
                 rot=(0,0,side*29),parent=parent)


def grin(base, y, z, r=.105):
    stroke([(-r,y,z,.55),(0,y-.012,z-.05),(r,y,z,.55)],.021,black,base)


def gem(parent, loc, color, r, rot=0, n=4):
    verts = [(0,-r*.56,0),(0,r*.47,0)]
    verts += [(r*sin(2*pi*k/n),0,r*1.24*cos(2*pi*k/n)) for k in range(n)]
    faces = [(j,2+i,2+(i+1)%n)[::1-2*j] for i in range(n) for j in range(2)]
    ob = geo(verts,faces,color,"Crystal",loc,parent,(0,rot,0))
    for poly in ob.data.polygons:
        poly.use_smooth = False
    return ob


def charm(parent, pts, thick, color, loc=(0,0,0), rot=0):
    # Raised, bevelled enamel ornaments, wings and lightning.
    n = len(pts)
    verts = [(x,y,z) for y in (-thick,thick) for x,z in pts]
    faces = [tuple(range(n)),tuple(reversed(range(n,2*n)))]
    faces += [(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)]
    ob = geo(verts,faces,color,"Enamel",loc,parent,(0,rot,0))
    bevel = ob.modifiers.new("Rim","BEVEL")
    bevel.width = thick*.78
    bevel.segments = 3
    ob.modifiers.new("Faces","WEIGHTED_NORMAL")
    return ob


def dragon():
    chest = joint("Breath",(0,0,.71),animate=lambda t: motion(x=5*sin(t),dz=.046*sin(t*2)))
    ball((0,0,0),(.55,.49,.60),coat,parent=chest)
    ball((0,-.235,-.02),(.415,.34,.505),"FFDB8D",parent=chest)
    tail = joint("Tail",(.20,.18,-.28),chest,animate=lambda t: motion(y=13*sin(2*t),z=16*cos(t)))
    stroke([(0,0,0),( .56,.15,-.22,.72),(.99,.12,-.08,.4),(1.05,.06,.22,.04)],.23,coat,tail)
    for i in sides:
        wing = joint("Wing",(i*.405,.1,.24),chest,(0,0,i*8),
                     lambda t,i=i: motion(y=i*13*sin(3*t),z=i*28*cos(3*t)))
        sail = joint("Sail",(0,0,0),wing)
        sail.scale.x = i
        charm(sail,[(0,0),(.39,.61),(.96,.76),(.79,.35),(.92,-.07),(.53,.02),(.28,-.21),(.05,-.16)],.052,dark)
        for edge in [[(0,0,0),(.39,0,.61),(.96,0,.76,.14)],
                     [(.39,0,.61),(.79,0,.35,.5),(.92,0,-.07,.1)],
                     [(.39,0,.61),(.53,0,.02,.16)]]:
            stroke(edge,.068,coat,sail)
        ball((i*.345,-.25,.24),(.254,.335,.212),coat,(0,0,14*i),p=.83)
        for k in (-1,1):
            ball((i*.345+k*.08,-.545,.217),(.057,.09,.062),white)
        ball((i*.438,-.345,.115),(.152,.186,.28),coat,(-26,-23*i,0),parent=chest)
    head = joint("Snout",(0,-.11,1.59),rot=(0,0,-9),
                 animate=lambda t: motion(x=-12*peak(t,2.1)+4*sin(2*t),y=6*sin(t+.4),
                                          z=11*cos(t)-7*peak(t,2.3),dz=.045*sin(2*t)))
    ball((0,0,0),(.75,.63,.66),coat,p=.92,parent=head)
    for i in sides:
        stroke([(.415*i,.02,.405),(.548*i,.05,.71,.76),(.574*i,.22,.971,.05)],.154,"FFE5AE",head)
        ball((i*.72,.039,.205),(.122,.17,.33),coat,(0,i*55,0),parent=head,taper=.33)
        ball((i*.71,-.066,.194),(.068,.08,.237),dark,(0,i*55,0),parent=head,taper=.5)
        ball((i*.127,-.528,.32),(.059,.056,.081),lightcoat,parent=head)
    gem(head,(0,-.406,.496),gold,.136)
    face(head,.343,-.551,.022,.131,4.62,cheeks=False)
    ball((0,-.518,-.218),(.447,.343,.25),"FFBA6C",parent=head,p=.865)
    for i in sides:
        ball((i*.141,-.816,-.131),(.045,.023,.036),"753321",parent=head)
    grin(head,-.849,-.259,.134)
    for k in (0,1,2):
        fire = joint("Ember",(0,-.91,-.28),head,
            animate=lambda t,k=k: motion(y=-35+25*sin(t*3),dx=-(.28+k*.22)*peak(t,2.41+.24*k,4),
                         dy=-.23*k,dz=.18*k*peak(t,2.56+.24*k,5),
                         size=max(.001,peak(t,2.42+k*.21,11)*(1.2-.22*k))))
        ball((0,0,0),(.092,.086,.18),sun,parent=fire,taper=.48)


def golem():
    chest = joint("Blocks",(0,0,.94),animate=lambda t: motion(y=3*sin(t),dz=.036*sin(t*2)))
    ball((0,0,0),(.58,.408,.489),dark,p=.39,parent=chest)
    ball((0,-.112,.062),(.63,.398,.395),coat,p=.41,parent=chest)
    gem(chest,(0,-.508,.038),dark,.256)
    core = joint("Core",(0,-.602,.044),chest,animate=lambda t:motion(size=.87+.15*cos(2*t)))
    gem(core,(0,0,0),turquoise,.167)
    for i in sides:
        ball((i*.355,-.04,.264),(.31,.385,.239),coat,(0,0,i*9),p=.39)
        ball((i*.378,.02,.482),(.174,.2,.162),dark,p=.46)
        arm = joint("Fist",(i*.69,.005,.215),chest,(0,-12*i,0),
            lambda t,i=i: motion(x=-24*peak(t,2.8),y=-i*(110*peak(t,2.8,2)+8*sin(3*t)) if i>0 else -i*9*cos(t),
                                  dz=(.15*peak(t,2.8) if i>0 else 0)))
        ball((0,0,0),(.292,.345,.225),lightcoat,p=.5,parent=arm)
        ball((0,0,-.226),(.185,.2,.104),turquoise,p=.65,parent=arm)
        ball((0,0,-.487),(.277,.324,.248),coat,p=.37,parent=arm)
        for k in (-1,0,1):
            ball((k*.15,-.28,-.517),(.076,.083,.141),dark,p=.39,parent=arm)
    head = joint("Guardian",(0,-.028,1.842),rot=(0,0,4),
                 animate=lambda t: motion(x=12*peak(t,2.94),z=9*sin(t),dz=.073*cos(t*2)))
    ball((0,0,0),(.743,.585,.523),coat,p=.414,parent=head)
    ball((0,-.543,-.035),(.58,.094,.26),"172238",parent=head,p=.56)
    face(head,.289,-.633,-.022,.097,1.28,True,False)
    for i in sides:
        ball((i*.318,-.56,.236),(.334,.119,.105),lightcoat,(0,-i*9,0),p=.44,parent=head)
        gem(head,(i*.732,-.085,.011),turquoise,.131)
    for x in (-.5,-.22,.079):
        ball((x,0,.46),(.244,.403,.121),"6CAE42",parent=head)
    leaf = joint("Sapling",(-.253,0,.52),head,animate=lambda t: motion(y=13*sin(t*3)))
    for i in sides:
        ball((i*.119,0,.113),(.092,.11,.196),"A8DE44" if i==1 else "4BB944",
             (0,53*i,0),parent=leaf,taper=.29)
    for i, (x,z) in enumerate([(.32,.55),(.49,.53)]):
        gem(head,(x,0,z),turquoise,.195-i*.07,14+i*26,5)


def cloud():
    mass = joint("Thundercloud",(0,0,1.37),
                 animate=lambda t:motion(z=11*sin(t),y=6*sin(2*t),dz=.105*cos(t)))
    ball((0,0,0),(.948,.686,.696),coat,p=.83,parent=mass)
    for i in sides:
        ball((i*.78,.025,-.106),(.46,.485,.48),coat,parent=mass)
        ball((i*.481,.076,.36),(.455,.474,.459),lightcoat,parent=mass)
        ball((i*.64,.104,-.481),(.305,.41,.246),dark,parent=mass)
        for k in range(2):
            drop = joint("Raindrop",(i*(.718+k*.233),0,-.56),mass,
                animate=lambda t,k=k,i=i:motion(dz=-.71*peak(t*2,i*1.6+k,1),
                            size=.13+.85*sin(t*2-i*1.6-k)**2))
            ball((0,0,0),(.087,.1,.182),"5DDFFF",parent=drop,taper=.38)
    ball((-.085,.037,.54),(.586,.578,.517),lightcoat,parent=mass)
    face(mass,.396,-.639,.026,.145,3.7)
    grin(mass,-.69,-.039)
    for i in sides:
        stroke([(.28*i,-.653,.238),(.415*i,-.616,.285),(.527*i,-.572,.28,.55)],.034,dark,mass)
    bolt = joint("Bolt",(0,-.249,-.496),mass,
                 animate=lambda t:motion(y=11*cos(3*t),size=.66+.49*peak(t*2,2.1,4)))
    charm(bolt,[(-.091,0),(-.306,-.476),(-.049,-.476),(-.234,-.961),(.357,-.298),(.078,-.298),(.268,0)],.085,sun)


def wizard():
    robe = joint("Wisp",(0,0,1.12),animate=lambda t:motion(y=7*sin(t),dz=.12*sin(t*2)))
    ball((0,0,-.235),(.599,.498,.591),coat,parent=robe,taper=.087)
    for i in (-1,0,1):
        flap = joint("Wisp trail",(.342*i,0,-.622),robe,
                     animate=lambda t,i=i: motion(y=17*sin(2*t+i),dz=.116*cos(2*t+i)))
        ball((0,0,-.09),(.213,.279,.29),coat,parent=flap,taper=-.31)
    ball((0,-.02,.114),(.682,.554,.6),dark,parent=robe)
    face(robe,.28,-.53,.117,.113,5.5,True,False)
    ball((0,-.04,-.257),(.623,.585,.135),lightcoat,parent=robe)
    gem(robe,(0,-.63,-.24),gold,.119)
    hat = joint("Velvet",(0,0,.454),robe,(0,-10,0),
                lambda t:motion(x=13*peak(t,1.04),y=5*sin(3*t)))
    ball((0,0,.017),(.973,.813,.128),coat,parent=hat)
    stroke([(0,0,.084),(-.055,0,.37,.836),(-.207,0,.669,.54),(-.53,0,.835,.283),
            (-.787,0,.706,.026)],.607,coat,hat)
    ball((-.046,0,.28),(.574,.59,.146),dark,parent=hat)
    gem(hat,(-.012,-.583,.268),gold,.142)
    ball((-.786,0,.64),.111,sun,parent=hat)
    for i in sides:
        ball((.545*i,-.231,-.32+.126*i),(.168,.165,.26),lightcoat,
             (13,-46*i,0),parent=robe)
    star = joint("Guiding star",(.943,-.43,.12),robe,
                 animate=lambda t:motion(y=72*sin(t),dx=.101*cos(2*t),dz=.219*sin(t*2),size=.87+.16*cos(3*t)))
    charm(star,[(.304*cos(k*pi/5+pi/2)*(1-.48*(k%2)),.304*sin(k*pi/5+pi/2)*(1-.48*(k%2)))
               for k in range(10)],.069,sun)
    for i in sides:
        gem(star,(.334*i,0,.251*i),glint,.05)


def sprout():
    stem = joint("Seed",(0,0,1.15),animate=lambda t: motion(y=6*sin(t),dz=.048*sin(2*t)))
    ball((0,0,-.466),(.463,.391,.559),lightcoat,parent=stem)
    ball((0,-.273,-.486),(.302,.155,.366),white,parent=stem)
    for i in sides:
        ball((i*.287,-.124,.197),(.217,.288,.164),dark)
        hand = joint("Greeting",(i*.398,0,-.229),stem,
                     animate=lambda t,i=i:motion(y=-i*(36+95*peak(t,i*1.5,2)+18*sin(t*5))))
        ball((0,0,-.213),(.138,.147,.283),coat,parent=hand,taper=.18)
    bud = joint("Bud",(0,-.06,.223),stem,animate=lambda t:motion(z=16*sin(t),y=-7*cos(t)))
    ball((0,0,0),(.721,.618,.624),coat,parent=bud)
    ball((0,-.299,-.033),(.622,.416,.503),"FFF0C4",parent=bud)
    face(bud,.27,-.674,-.036,.097,2.82)
    grin(bud,-.716,-.103,.081)
    for i in sides:
        leaf = joint("Leaf",(0,0,.496),bud,
                     animate=lambda t,i=i:motion(y=i*(55+19*sin(3*t+i))))
        ball((0,0,.399),(.248,.137,.493),dark if i==1 else coat,parent=leaf,taper=.235)
        stroke([(0,-.119,0),(0,-.142,.367,.83),(0,-.104,.707,.05)],.023,lightcoat,leaf)
    rosette = joint("Bloom",(-.465,-.406,.384),bud,animate=lambda t:motion(y=40*sin(t)))
    for i in range(5):
        a = i*2*pi/5
        ball((.143*sin(a),0,.143*cos(a)),(.11,.105,.146),"FF8193",(0,math.degrees(a),0),parent=rosette)
    ball((0,-.105,0),.112,sun,parent=rosette)


def slime():
    def hop(t):
        height = peak(t,pi,2)
        squash = (peak(t,1.24,7)+peak(t,5.02,7))*.19-.085*height
        return motion(dz=.47*height,size=(1+squash,1+squash,1-squash))
    gel = joint("Jelly",(0,0,0),animate=hop)
    ball((0,0,.726),(.997,.801,.768),mat(coat,.224),parent=gel,taper=.178,p=.846)
    face(gel,.388,-.756,.74,.121,1.06)
    ball((0,-.81,.652),(.099,.043,.098),black,parent=gel)
    ball((0,-.847,.624),(.065,.009,.047),pink,parent=gel)
    for i in sides:
        ball((i*.778,-.206,.265),(.314,.436,.224),coat,parent=gel)
    ball((-.51,-.477,1.22),(.15,.051,.066),glint,(0,-31,-33),parent=gel)
    crown = joint("Crown",(.09,0,1.413),gel,
                  animate=lambda t: motion(y=10+11*sin(2*t),z=16*cos(t),dz=.251*peak(t,3.64,4)))
    ball((0,0,.069),(.435,.398,.111),gold,parent=crown,p=.53)
    for i in range(6):
        a = pi*i/3
        ball((.36*sin(a),-.35*cos(a),.221),(.148,.099,.228),gold,
             (15,0,60*i),parent=crown,taper=.57)
        ball((.422*sin(a),-.398*cos(a),.432),.064,sun,parent=crown)
    gem(crown,(0,-.41,.132),"EB3D56",.095)
    for i in sides:
        foam = joint("Bubble",(.947*i,0,.88),gel,
                     animate=lambda t,i=i:motion(dz=.36*cos(2*t+i),size=.68+.31*sin(2*t+i)))
        ball((0,0,0),.133,lightcoat,parent=foam)
        ball((-.042,-.111,.058),.031,glint,parent=foam)


models = [
    (dragon, "FA5736", "9D2244", "FFE25E", -9),
    (golem, "617891", "364260", "8DA4B4", -14),
    (cloud, "B2DAFF", "5362B3", "F7FCFF", -11),
    (wizard, "8453DB", "211840", "CC9CFF", -8),
    (sprout, "83D52D", "168955", "CBED67", -10),
    (slime, "25C6C9", "077598", "81F4F5", -10),
]
for index, (build, main, deep, accent, turn) in enumerate(models):
    coat, dark, lightcoat = (main, 0), (deep, 1), (accent, 2)
    root = place(None, build.__name__, (0, 0, 0), rotation=(-10, 0, turn))
    frame = root
    build()
    # Fit the full motion envelope, using evaluated geometry including curves.
    bounds = []
    for i in range(16):
        pose(i*pi/8)
        bpy.context.view_layer.update()
        for obj in root.children_recursive:
            if obj.type in ("MESH","CURVE"):
                bounds.extend(obj.matrix_world @ Vector(v) for v in obj.bound_box)
    lo, hi = [Vector([op(v[k] for v in bounds) for k in range(3)]) for op in (min,max)]
    mid = (lo + hi) * .5
    scale = 2.79 / max(hi.x-lo.x,hi.z-lo.z)
    root.scale = (scale,)*3
    root.location = Vector(((index%3-1)*3,0,1.5-3*(index//3))) - mid*scale


# Render articulated parts once. The browser can composite them at display rate.
import json
orders = [
    ["Tail","Wing","Wing","dragon","Breath","Snout","Blink","Blink","Ember","Ember","Ember"],
    ["golem","Fist","Blocks","Core","Fist","Guardian","Sapling","Blink","Blink"],
    ["Raindrop"]*4+["Bolt","Thundercloud","Blink","Blink"],
    ["Wisp trail"]*3+["Wisp","Blink","Blink","Velvet","Guiding star"],
    ["sprout","Seed","Greeting","Greeting","Leaf","Leaf","Bud","Blink","Blink","Bloom"],
    ["Jelly","Blink","Blink","Crown","Bubble","Bubble"]
]
rigs = []
groups = {}
for j,(fn,*_) in enumerate(models):
    body = bpy.data.objects[fn.__name__]
    candidates = [body] + [obj for obj,*_ in poses if obj in body.children_recursive]
    parts = []
    for label in orders[j]:
        joint_obj = next(o for o in candidates if o.name.split(".")[0] == label)
        parts.append(joint_obj)
        candidates.remove(joint_obj)
    rigs.append(parts)
    for obj in body.children_recursive:
        if obj.type not in ("MESH","CURVE"): continue
        parent = obj.parent
        while parent not in parts:
            parent = parent.parent
        groups[obj] = parts.index(parent)

def neutral():
    pose(0)
    for o, fn, xyz, angles in poses:
        label = o.name.split(".")[0]
        if label in ("Wing","Fist","Crown","Greeting","Guardian","Snout","Bolt","Bud"):
            o.rotation_euler = tuple(map(radians, angles))
        if label == "Ember":
            o.rotation_euler = (0,0,0)
        if label == "Raindrop":
            o.location = xyz
        o.scale = (1,1,1)
    bpy.context.view_layer.update()

def position(o, j):
    m=o.matrix_world
    return ((m.translation.x / 3 + 1.5 - j%3)*cell, (1 - m.translation.z/3 - j//3)*cell)
neutral()
metadata = []
for j, parts in enumerate(rigs):
    metadata.append([dict(name=o.name, origin=position(o,j), keys=[]) for o in parts])
rest = {o:o.matrix_world.inverted() for parts in rigs for o in parts}
for step in range(49):
    pose(2*pi*step/48)
    bpy.context.view_layer.update()
    for j,parts in enumerate(rigs):
        for obj, part in zip(parts,metadata[j]):
            m = obj.matrix_world @ rest[obj]
            angle = math.degrees(math.atan2(-m[2][0],m[0][0]))
            sx,sy = math.hypot(m[0][0],m[2][0]), math.hypot(m[0][2],m[2][2])
            label = obj.name.split(".")[0]
            if label == "Blink":
                sy = obj.scale.z
            if label in ("Snout","Guardian","Bud","Thundercloud"):
                angle += math.degrees(obj.rotation_euler.z)*.19
            part["keys"].append((*position(obj,j), angle, sx,sy))
(out/"rig.json").write_text(json.dumps(metadata))
neutral()
for finish, colors in swatches.items():
    if which not in (finish,"all"): continue
    for socket, (base,index) in slots:
        socket.default_value = rgb(base if not colors else colors[index])
    for i in range(max(map(len,rigs))):
        for ob, group in groups.items():
            ob.hide_render = group!=i
        s.render.filepath = str(out / f"{finish}-{i:02}.png")
        bpy.ops.render.render(write_still=True)
