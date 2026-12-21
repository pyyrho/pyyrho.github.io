"""Revolutx companions. Render with Blender 4.3 in background mode.
One transparent orthographic sheet per finish, in two rows of three animals.
Rebuild with blender -b -t 6 -P companions.py -- <output-directory> all 312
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
cell = int(args[2]) if len(args) > 2 else 312
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = int(os.getenv("SAMPLES", "144"))
s.cycles.use_denoising = False
s.cycles.max_bounces = 4
s.cycles.diffuse_bounces = 2
s.cycles.glossy_bounces = 2
s.cycles.sample_clamp_indirect = 3.0
s.render.resolution_x = 3 * cell
s.render.resolution_y = 2 * cell
s.render.resolution_percentage = 100
s.render.film_transparent = True
s.render.image_settings.file_format = "WEBP"
s.render.image_settings.color_mode = "RGBA"
s.render.image_settings.quality = 90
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


def eyes(x, y, z, size=0.139):
    for i in [-1, 1]:
        cx = x * i
        ball((cx, y, z), (size, 0.79 * size, size * 1.10), eye, name="Onyx", detail=1.5)
        ball((cx - 0.26 * size, y - 0.713 * size, z + 0.38 * size), size * 0.22, glint)
        ball((cx + 0.26 * size, y - 0.764 * size, z + 0.06 * size), size * 0.09, glint)


def nose(z, y, c=black, size=0.10):
    ball(
        (0, y, z), (size, 0.69 * size, 0.68 * size), c, p=0.83, taper=-0.25, name="Nose"
    )


def smile(z, y, wide=0.14):
    for i in [-1, 1]:
        stroke(
            [
                (0, y, z),
                (0.48 * wide * i, y - 0.002, z - 0.042),
                (i * wide, y + 0.012, z + 0.012, 0.52),
            ],
            0.017,
            black,
        )


def point_ears(spacing, start, width, height, incline, inside, tip=False):
    for i in [-1, 1]:
        obj = place(
            None, "Ear", (spacing * i, 0, start), frame, (0, incline * i, 12 * i)
        )

        def shape(t, a):
            r = (sin(t * pi) ** 0.59) * (1.39 - 1.16 * t)
            return (width * r * cos(a), width * 0.61 * r * sin(a), height * t)

        tone = mat(coat, shade=dark) if tip else coat
        surface(
            "Pinna",
            shape,
            tone,
            parent=obj,
            n=48,
            h=38,
            paint=(lambda x, y, z: smooth(z / height - 0.71, 0.055)) if tip else None,
        )

        def inner(t, a):
            x, y, z = shape(t, a)
            return (0.63 * x, 0.82 * y - width * 0.182, z * 0.72 + height * 0.127)

        surface("Inner", inner, inside, parent=obj, n=44, h=30)


def fluff(x, y, z, c):
    for i in range(2):
        stroke(
            [
                (x + 0.08 * i, y, z, 0.94),
                (x + 0.08 * i, y - 0.025, z + 0.11, 0.78),
                (x - 0.14 + 0.10 * i, y - 0.04, z + 0.225 - 0.05 * i, 0.04),
            ],
            0.10,
            c,
        )


def collar(colour, r=0.481):
    ball((0, -0.033, 1.003), (r, r, 0.162), colour, p=0.76, name="Collar")
    ball((0, -r - 0.095, 0.910), (0.119, 0.049, 0.124), gold, name="Medal")
    ball((0, -r - 0.153, 0.922), (0.046, 0.012, 0.046), white, rot=(0, 45, 0), p=0.46)


def paws(w=0.29, coatfoot=None):
    for i in [-1, 1]:
        ball((0.42 * i, 0.08, 0.315), (0.256, 0.405, 0.296), coat, name="Haunch")
        ball((w * i, -0.31, 0.427), (0.204, 0.221, 0.345), coat, rot=(-13, 0, 0))
        ball(
            (w * i, -0.436, 0.127),
            (0.225, 0.267, 0.189),
            coatfoot or white,
            rot=(0, 0, i * 7),
            p=0.83,
            name="Paw",
        )


def mammal():
    ball(
        (0, 0.025, 0.678),
        (0.56, 0.494, 0.584),
        coat,
        taper=0.16,
        name="Body",
        detail=1.5,
    )
    ball((0, -0.226, 0.631), (0.43, 0.296, 0.481), white)
    paws()


def dog():
    global frame
    stroke(
        [
            (0.30, 0.2, 0.35, 0.92),
            (0.72, 0.22, 0.49, 0.84),
            (0.966, 0.20, 0.885, 0.62),
            (0.91, 0.155, 0.986, 0.45),
            (0.865, 0.142, 0.995, 0.03),
        ],
        0.16,
        coat,
    )
    mammal()
    collar("20A5A8")
    frame = place(None, "Puppy head", (0, -0.112, 1.666), frame, (4, -6, 8))
    blaze = lambda x, y, z: smooth(
        max(0.116 + 0.23 * max(0, 0.3 - z) - abs(x), -0.13 - z - 0.39 * x * x), 0.045
    )
    ball(
        (0, 0, 0),
        (0.836, 0.672, 0.706),
        mat(coat, shade=white),
        p=0.9,
        paint=blaze,
        detail=4,
        taper=0.03,
    )
    for i in [-1, 1]:
        ball(
            (0.761 * i, -0.025, 0.054),
            (0.252, 0.315, 0.584),
            dark,
            rot=(7, (-20 if i < 0 else -14) * i, i * 14),
            p=0.93,
            taper=0.20,
            name="Silky ear",
        )
        ball(
            (i * 0.364, -0.559, 0.251),
            (0.111, 0.055, 0.053),
            lightcoat,
            rot=(0, i * 9, i * 22),
        )
        ball((i * 0.138, -0.634, -0.196), (0.219, 0.157, 0.184), white)
    eyes(0.366, -0.611, 0.006, 0.14)
    ball((0, -0.752, -0.334), (0.138, 0.046, 0.118), black)
    ball((0, -0.771, -0.394), (0.09, 0.045, 0.098), pink)
    stroke([(0, -0.814, -0.368), (0, -0.816, -0.425, 0.15)], 0.009, "B03755")
    nose(-0.12, -0.792, black, 0.128)
    for i in (-1, 1):
        stroke(
            [
                (0, -0.79, -0.207),
                (0.105 * i, -0.796, -0.275),
                (0.224 * i, -0.775, -0.228, 0.33),
            ],
            0.014,
            black,
        )

    fluff(0, 0.016, 0.586, coat)


def cat():
    global frame
    stroke(
        [
            (0.16, 0.16, 0.338),
            (0.701, 0.34, 0.395),
            (0.929, 0.267, 0.768),
            (0.931, 0.155, 1.16, 0.89),
        ],
        0.122,
        coat,
    )
    ball((0.929, 0.152, 1.156), (0.111, 0.113, 0.177), white, rot=(-20, 0, 0))
    mammal()
    collar("F5645D")
    frame = place(None, "Kitten head", (0, -0.111, 1.631), frame, (2, 5, 9))
    point_ears(0.535, 0.21, 0.361, 0.712, 16, "FD8D8A")

    def pattern(x, y, z):
        d = abs(x)
        mid = 0.091 * (0.49 + z) - d
        side = 0.064 - abs(d - (0.24 + 0.14 * (z - 0.48)))
        return smooth(
            max(
                min(mid, z - 0.285),
                min(side, z - 0.369),
                min(0.048 - abs(z + 0.016), d - 0.601),
                min(0.04 - abs(z + 0.153), d - 0.638),
            ),
            0.042,
        )

    ball(
        (0, 0, 0),
        (0.85, 0.653, 0.686),
        mat(coat, shade=dark),
        p=0.915,
        paint=pattern,
        detail=5,
        taper=0.122,
    )
    for i in [-1, 1]:
        ball((i * 0.114, -0.625, -0.162), (0.184, 0.088, 0.144), white)
        ball(
            (i * 0.492, -0.543, -0.148),
            (0.089, 0.025, 0.043),
            blush,
            rot=(0, 0, i * 25),
        )
        for n in range(2):
            stroke(
                [
                    (0.59 * i, -0.485, -0.18 - 0.063 * n, 0.82),
                    (0.79 * i, -0.459, -0.15 - 0.11 * n),
                    (0.98 * i, -0.43, -0.107 - 0.19 * n, 0.25),
                ],
                0.013,
                "F8EDD6",
            )
    eyes(0.349, -0.606, 0.006, 0.133)
    nose(-0.104, -0.714, "F36770", 0.077)
    smile(-0.166, -0.715, 0.109)


def parrot():
    global frame
    for k, col in enumerate(["165BAD", "13BC8C", "FED544"]):
        ball(
            (0.39 + 0.05 * k, 0.61, 0.431 + 0.04 * k),
            (0.154, 0.713, 0.118),
            col,
            rot=(34 - 6 * k, 0, -26 - 11 * k),
            taper=0.16,
        )
    ball((0, 0.038, 0.878), (0.639, 0.553, 0.749), coat, taper=0.035)
    ball((-0.023, -0.24, 0.838), (0.525, 0.369, 0.644), "FFB31E", p=0.97)
    for i in [-1, 1]:
        ball(
            (0.542 * i, 0.092, 0.965),
            (0.226, 0.382, 0.515),
            "1277CD",
            (32, -8 * i, i * 10),
        )
        ball((0.544 * i, 0.038, 1.065), (0.244, 0.372, 0.412), coat, (24, 0, i * 9))
        for t in range(2):
            ball(
                (0.716 * i, 0.042 + 0.125 * t, 0.918),
                (0.083, 0.113, 0.321),
                lightcoat,
                (28, 0, i * 12),
            )
        ball((i * 0.249, -0.136, 0.189), (0.215, 0.249, 0.134), "F7981D")
        for j in [-1, 0, 1]:
            ball(
                (i * 0.249 + j * 0.121, -0.331, 0.159),
                (0.088, 0.166, 0.111),
                "FFAD22",
                rot=(0, 0, j * 11),
            )
    frame = place(None, "Parrot head", (0, -0.12, 1.762), frame, (0, -5, 6))
    ball((0, 0, 0), (0.772, 0.674, 0.714), coat, p=0.95, detail=2, taper=0.064)
    for i in [-1, 1]:
        ball(
            (0.347 * i, -0.411, -0.063),
            (0.351, 0.273, 0.39),
            white,
            rot=(0, 0, 33 * i),
            p=0.959,
        )
    eyes(0.384, -0.653, 0.023, 0.14)
    ball((0, -0.737, -0.212), (0.168, 0.125, 0.102), "B0481B")

    # Rounded, hooked upper mandible
    def beak(t, a):
        r = sin(t * pi) ** 0.59 * (0.5 + 0.83 * t)
        return (
            0.242 * r * cos(a),
            -0.914 + 0.235 * t + 0.235 * r * sin(a),
            -0.265 + 0.424 * t,
        )

    surface("Bill", beak, "FF9510", n=57, h=28)
    for i in range(3):
        ball(
            (0.12 * i - 0.155, -0.028 + i * 0.075, 0.689 - i * 0.018),
            (0.145, 0.16, 0.315 - i * 0.039),
            ("EE5754", "FF8B3C", "FFCD36")[i],
            rot=(-31, -14 + i * 19, 0),
            taper=0.375,
        )


def fox():
    global frame
    tail = place(None, "Brush", (0.345, 0.319, 0.324), frame, (7, 34, 0))

    def tuft(t, a):
        w = 0.35 * (sin(t * pi) ** 0.79)
        return (w * cos(a) + 0.063 * sin(t * pi * 1.52), w * sin(a), 1.416 * t)

    surface(
        "Tail",
        tuft,
        mat(coat, shade=white),
        parent=tail,
        paint=lambda x, y, z: smooth(z - 0.927 + 0.094 * x, 0.027),
        n=54,
        h=70,
    )
    ball((0, 0.053, 0.657), (0.56, 0.454, 0.593), coat, taper=0.21)
    ball((0, -0.3, 0.679), (0.417, 0.238, 0.477), white, taper=-0.24)
    paws(0.243, dark)
    collar("256E76", 0.465)
    frame = place(None, "Fox head", (0, -0.088, 1.642), frame, (3, -7, 2))
    point_ears(0.471, 0.2, 0.329, 0.791, 24, "572C2C", True)

    def shape(t, a):
        f = pi * (t - 0.5)
        return (
            0.839 * cos(f) * (1 - 0.219 * sin(f)) * cos(a),
            0.664 * cos(f) * sin(a),
            0.676 * sin(f),
        )

    def border(x, y, z):
        return smooth(-z - 0.025 - 0.198 * sin(abs(x) * 5.18), 0.04)

    surface("Fox cheeks", shape, mat(coat, shade=white), paint=border, n=140, h=105)
    for i in [-1, 1]:
        ball(
            (i * 0.349, -0.549, 0.215),
            (0.095, 0.052, 0.036),
            lightcoat,
            rot=(0, i * 13, i * 20),
        )
    ball((0, -0.567, -0.19), (0.296, 0.232, 0.208), white)
    eyes(0.349, -0.59, 0.016, 0.123)
    nose(-0.128, -0.804, black, 0.123)
    smile(-0.222, -0.811, 0.116)


def bunny():
    global frame
    ball((0.603, 0.31, 0.457), 0.259, white)
    ball((0, 0.051, 0.725), (0.595, 0.536, 0.691), coat, taper=0.169)
    ball((0, -0.211, 0.642), (0.45, 0.361, 0.511), white)
    for i in [-1, 1]:
        ball((0.397 * i, -0.38, 0.262), (0.287, 0.244, 0.255), coat, p=0.856)
        ball((0.409 * i, -0.597, 0.257), (0.149, 0.05, 0.139), "FEB5AE")
        ball((i * 0.293, -0.49, 0.788), (0.194, 0.203, 0.32), coat, (11, -i * 28, 0))
    ball((0, -0.472, 1.07), (0.488, 0.131, 0.127), "FE9291")
    carrot = place(None, "Carrot", (0.012, -0.588, 0.736), frame, (0, 29, 0))
    ball((0, 0, 0), (0.167, 0.156, 0.318), "FC741C", parent=carrot, taper=-0.36)
    for i in [-1, 0, 1]:
        ball(
            (0.077 * i, 0.008, 0.328),
            (0.063, 0.057, 0.132),
            "5BBD52",
            (6, 27 * i, 0),
            parent=carrot,
        )
    for i in [-1, 1]:
        ball(
            (i * 0.198, -0.62, 0.77), (0.123, 0.126, 0.185), coat, rot=(10, -i * 28, 0)
        )
    frame = place(None, "Rabbit head", (0, -0.122, 1.723), frame, (2, 6, 6))
    for i in [-1, 1]:
        ear = place(
            None,
            "Velvet ear",
            (0.364 * i, 0.017, 0.74),
            frame,
            (0, i * (11 if i < 0 else 22), i * 8),
        )
        ball((0, 0, 0.0), (0.244, 0.182, 0.579), coat, parent=ear)
        ball((0, -0.105, 0.019), (0.161, 0.097, 0.425), "FFA0A8", parent=ear)
    ball((0, 0, 0), (0.863, 0.68, 0.70), coat, p=0.942, taper=0.124, detail=2)
    eyes(0.366, -0.639, -0.015, 0.117)
    nose(-0.104, -0.698, "BD515E", 0.073)
    smile(-0.151, -0.685, 0.095)
    for i in [-1, 1]:
        ball(
            (0.507 * i, -0.561, -0.182),
            (0.112, 0.026, 0.061),
            "FE9591",
            rot=(0, 0, i * 26),
        )


def penguin():
    global frame
    ball((0, 0, 0.851), (0.671, 0.547, 0.712), coat)
    ball((0, -0.258, 0.746), (0.569, 0.37, 0.57), white)
    for i in [-1, 1]:
        ball(
            (i * 0.329, -0.248, 0.173),
            (0.273, 0.33, 0.136),
            "FF9D21",
            rot=(0, 0, i * 18),
            p=0.90,
        )
        ball(
            (i * 0.702, 0.0, 0.844),
            (0.153, 0.255, 0.516),
            coat,
            rot=(8, (-24 if i < 0 else -55) * i, 0),
        )
    ball((0, -0.041, 1.197), (0.66, 0.601, 0.179), "37B0C8", p=0.736)
    ball(
        (0.301, -0.553, 0.965), (0.133, 0.084, 0.344), "38BECD", rot=(0, -23, 0), p=0.7
    )
    frame = place(None, "Penguin head", (0, -0.086, 1.855), frame, (3, 5, 12))
    ball((0, 0, 0), (0.799, 0.686, 0.732), coat, detail=2, p=0.945, taper=0.085)
    for i in [-1, 1]:
        ball(
            (i * 0.232, -0.435, -0.059),
            (0.443, 0.249, 0.468),
            white,
            rot=(0, 0, i * 24),
        )
        ball(
            (i * 0.46, -0.632, -0.156), (0.086, 0.036, 0.052), blush, rot=(0, 0, i * 18)
        )
    eyes(0.324, -0.68, -0.001, 0.133)
    ball((0, -0.737, -0.131), (0.174, 0.193, 0.103), "FF8F0B", p=0.867, taper=-0.18)
    fluff(0.038, -0.057, 0.602, coat)


models = [
    (dog, "E79748", "8D4425", "FFDB92", -18),
    (cat, "AAB1C1", "535D79", "EDF1F6", -12),
    (parrot, "25BD87", "1D8468", "A4DF67", -28),
    (fox, "F97920", "512828", "FFD480", -23),
    (bunny, "FFF5E6", "BA8B82", "FFF7E9", -14),
    (penguin, "243959", "092139", "596E82", -20),
]
for index, (build, main, deep, accent, turn) in enumerate(models):
    coat, dark, lightcoat = (main, 0), (deep, 1), (accent, 2)
    root = place(None, build.__name__, (0, 0, 0), rotation=(-10, 0, turn))
    frame = root
    build()
    bpy.context.view_layer.update()
    positions = [
        obj.matrix_world @ v.co
        for obj in root.children_recursive
        if obj.type == "MESH"
        for v in obj.data.vertices
    ]
    lo, hi = [
        Vector([op(v[k] for v in positions) for k in range(3)]) for op in (min, max)
    ]
    mid = (lo + hi) * 0.5
    scale = 2.55 / max(hi.x - lo.x, hi.z - lo.z)
    root.scale = (scale,) * 3
    root.location = (
        Vector(((index % 3 - 1) * 3, 0, 1.5 - 3 * (index // 3))) - mid * scale
    )
motion = os.getenv("RX_MOTION") == "1"
heads = [(o, o.rotation_euler.copy()) for o in s.objects if o.name.endswith(" head")]
for finish, colors in swatches.items():
    if which not in (finish, "all"):
        continue
    for socket, (base, index) in slots:
        socket.default_value = rgb(base if not colors else colors[index])
    if not motion:
        s.render.filepath = str(out / (finish + ".webp"))
        bpy.ops.render.render(write_still=True)
        continue
    for i, (nod, tilt, turn) in enumerate([(0,0,0),(2,3,-4),(4,6,-9),(5,9,-14),(2,10,-16),(-3,8,-14),(-6,5,-10),(-3,2,-5)]):
        for obj, base in heads:
            obj.rotation_euler = tuple(a+radians(b) for a,b in zip(base,(nod,tilt,turn)))
        s.render.filepath = str(out / (finish + str(i) + ".webp"))
        bpy.ops.render.render(write_still=True)
