# The graveyard of the horde mat, built as geometry, and the passes the ink is drawn from.
# Run by ink.mjs:  blender -b -P scene.py -- <folder> <desktop|phone> [--ss=2] [--look]
#
# Everything is modelled in metres. One low moon lights it from behind, a little to the left.
# Each pass is one render with every surface emitting one quantity (world position, normal,
# the coordinates the hatching runs along, what kind of thing it is), written as raw floats:
#   pos.f32 aux.f32 (3 floats a pixel), nrm.i8 lnrm.i8 (3 bytes), kind.u8 (2), mask.u8 (3),
#   light.u8 ao.u8 (1), meta.json
# With --look only a small clay render (look.png) is made, to judge the composition.
import bpy, bmesh, math, os, sys, json, random
import numpy as np
from mathutils import Vector, Matrix, noise
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, CUT = argv[0], argv[1]
opts = dict((a[2:].split('=') + ['1'])[:2] for a in argv[2:] if a.startswith('--'))
SS = float(opts.get('ss', 2))
LOOK = 'look' in opts
os.makedirs(OUT, exist_ok=True)

CUTS = {
    # eye, where it looks (azimuth in degrees, 0 = +Y), horizontal field, where the horizon sits (0 top .. 1 bottom)
    'desktop': dict(size=(3840, 690), eye=(0.0, 0.0), height=0.85, az=0.0, hfov=76.0, horizon=0.63),
    # the phone stands further back, in a corner the desktop picture has behind it, and looks over the same graveyard
    'phone': dict(size=(1170, 555), eye=(4.0, -14.0), height=0.8, az=-3.0, hfov=46.0, horizon=0.66),
}
C = CUTS[CUT]
W, H = int(C['size'][0] * SS), int(C['size'][1] * SS)
PXA = 2 * math.tan(math.radians(C['hfov']) / 2) / (C['size'][0] * 2)  # metres a working pixel spans at one metre

GROUND, STONE, WOOD, IRON, GRASS, VOID, WALL, ROUND = 1, 2, 3, 4, 5, 6, 7, 8  # ROUND: stone turned on a lathe
MOON_AZ, MOON_EL_LIGHT = -9.5, 15.0  # where the light comes from

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
UP = Vector((0, 0, 1))


# ---------------------------------------------------------------- ground

PATH = [(-1.0, 4.0), (-0.5, 12.0), (1.5, 22.0), (5.0, 34.0), (9.5, 48.0), (13.0, 62.0), (15.0, 71.0)]
PATH_GATE = [(0.2, 19.0), (3.6, 17.6), (5.4, 14.5), (6.05, 11.75), (8.5, 8.5)]
MOUNDS = []  # grave mounds: x, y, angle, length, width, height


def seg_dist(px, py, pts):
    best = 1e9
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(px - ax - t * dx, py - ay - t * dy))
    return best


def path_at(x, y):
    d = min(seg_dist(x, y, PATH) - 1.25, seg_dist(x, y, PATH_GATE) - 0.9)
    return max(0.0, min(1.0, 0.5 - d / 0.7))


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def ground(x, y, mounds=True):
    n = noise.noise
    h = 0.55 * n(Vector((x / 28, y / 28, 3.1))) + 0.2 * n(Vector((x / 8, y / 8, 7.7))) + 0.05 * n(Vector((x / 2.1, y / 2.1, 1.3)))
    h += 2.6 * smooth(40, 105, y) + 0.9 * smooth(8, 30, abs(x) - 0.25 * max(y, 0.0))  # rises to the back and to the sides
    p = path_at(x, y)
    h -= 0.02 * p + 0.02 * p * n(Vector((x / 0.9, y / 0.9, 5.0)))
    if mounds:
        for mx, my, ma, ml, mw, mh in MOUNDS:
            dx, dy = x - mx, y - my
            if abs(dx) + abs(dy) > 4:
                continue
            u, v = dx * math.cos(ma) + dy * math.sin(ma), -dx * math.sin(ma) + dy * math.cos(ma)
            h += mh * math.exp(-((u / ml) ** 4 + (v / mw) ** 2) * 1.6)
    return h


# ---------------------------------------------------------------- mesh helpers

MAT = {}
for k, name in ((GROUND, 'ground'), (STONE, 'stone'), (WOOD, 'wood'), (IRON, 'iron'), (GRASS, 'grass'), (VOID, 'void'), (WALL, 'wall'), (ROUND, 'round')):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    MAT[k] = m


def finish(name, bm, kind, loc=(0, 0, 0), rot=(0, 0, 0), smooth_faces=False, sharp=40.0):
    bm.normal_update()
    if smooth_faces:
        lim = math.radians(sharp)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal, 0) > lim:
                e.smooth = False
        for f in bm.faces:
            f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    o.location, o.rotation_euler = loc, rot
    scene.collection.objects.link(o)
    me.materials.append(MAT[kind])
    if kind == STONE:
        me.materials.append(MAT[ROUND])  # the faces a lathe made carry the second material
    return o


def box(bm, c, s, top=(1.0, 1.0), m=None):
    """A box standing on c (centre of its base), size s, the top scaled by `top`."""
    x, y, z = s[0] / 2, s[1] / 2, s[2]
    vs = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (-x * top[0], -y * top[1], z), (x * top[0], -y * top[1], z), (x * top[0], y * top[1], z), (-x * top[0], y * top[1], z)]
    v = [bm.verts.new((Vector(p) if m is None else m @ Vector(p)) + Vector(c)) for p in vs]
    fs = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return [bm.faces.new([v[i] for i in f]) for f in fs]


def prism(bm, prof, y0, y1, c=(0, 0, 0)):
    """A profile in XZ (counter-clockwise seen from -Y) pushed from y0 to y1. Returns the front face."""
    c = Vector(c)
    a = [bm.verts.new(c + Vector((x, y0, z))) for x, z in prof]
    b = [bm.verts.new(c + Vector((x, y1, z))) for x, z in prof]
    n = len(prof)
    front = bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[j], a[i], b[i], b[j]))
    return front


def lathe(bm, prof, c=(0, 0, 0), seg=16, turned=False):
    """A profile of (radius, height) turned around Z."""
    c = Vector(c)
    rings = []
    for r, z in prof:
        rings.append([bm.verts.new(c + Vector((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z))) for i in range(seg)] if r > 1e-6 else [bm.verts.new(c + Vector((0, 0, z)))])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j])).material_index = int(turned)
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0])).material_index = int(turned)
            else:
                bm.faces.new((a[i], a[j], b[j], b[i])).material_index = int(turned)


def tube(bm, pts, r, sides=4, closed=False, twist=math.pi / 4):
    """A bar of iron along a line of points."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rr = r if isinstance(r, (list, tuple)) else [r] * n
    rings, nrm = [], None
    for i, p in enumerate(pts):
        a, b = pts[(i - 1) % n] if (closed or i > 0) else p, pts[(i + 1) % n] if (closed or i < n - 1) else p
        t = (b - a).normalized()
        if nrm is None:
            nrm = t.cross(UP if abs(t.z) < 0.95 else Vector((1, 0, 0))).normalized()
        nrm = (nrm - t * nrm.dot(t)).normalized()
        bi = t.cross(nrm)
        rings.append([bm.verts.new(p + rr[i] * (math.cos(twist + 2 * math.pi * k / sides) * nrm + math.sin(twist + 2 * math.pi * k / sides) * bi)) for k in range(sides)])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            l = (k + 1) % sides
            bm.faces.new((a[k], a[l], b[l], b[k]))
    if not closed:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])


def bevel(bm, w=0.012, seg=2):
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=w, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)


def cut(bm, point, normal):
    """Break off what lies beyond a plane and close the wound."""
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(point), plane_no=Vector(normal).normalized(), clear_outer=True)
    edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    if edges:
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


# ---------------------------------------------------------------- gravestones

def slab_profile(kind, w, h, rng):
    x = w / 2
    if kind == 'round':
        return [(-x, 0), (x, 0)] + arc(0, h - x, x, 0, 180, 18)
    if kind == 'shoulder':
        s, r = w * 0.14, x - w * 0.14
        hs = h - r - 0.04
        return [(-x, 0), (x, 0), (x, hs), (x - s, hs)] + arc(0, hs + 0.04, r, 0, 180, 16) + [(-x + s, hs), (-x, hs)]
    if kind == 'gothic':
        r = w * 0.85
        a = math.degrees(math.acos((r - x) / r))
        hs = h - r * math.sin(math.radians(a))
        return [(-x, 0), (x, 0)] + arc(x - r, hs, r, 0, a, 10) + arc(-x + r, hs, r, 180 - a, 180, 10)[1:]
    if kind == 'camber':
        r = w * 1.1
        a = math.degrees(math.asin(x / r))
        return [(-x, 0), (x, 0)] + arc(0, h - r, r, 90 - a, 90 + a, 10)
    if kind == 'ears':  # a round head between two small shoulders, each turned as a quarter circle
        e = w * 0.16
        hs = h - (x - e) - e
        return [(-x, 0), (x, 0), (x, hs)] + arc(x - e, hs, e, 0, 90, 5)[1:] + arc(0, hs + e, x - e, 0, 180, 14)[1:-1] + arc(-x + e, hs, e, 90, 180, 5)
    return [(-x, 0), (x, 0), (x, h - 0.07), (x - 0.07, h), (-x + 0.07, h), (-x, h - 0.07)]


def headstone(rng, kind, w, h, t, panel=True, broken=0.0, chips=2):
    bm = bmesh.new()
    front = prism(bm, slab_profile(kind, w, h, rng), -t / 2, t / 2, (0, 0, -0.35))
    if panel:
        bmesh.ops.inset_region(bm, faces=[front], thickness=w * 0.1, depth=-0.014)
    bevel(bm, 0.008 + 0.006 * rng.random(), 2)
    for _ in range(chips):  # corners knocked off
        sx, top = rng.choice((-1, 1)), rng.random() < 0.6
        p = (sx * (w / 2 - rng.uniform(0.02, 0.07)), 0, (h - 0.38 - rng.uniform(0.0, 0.1)) if top else rng.uniform(0.1, 0.5))
        cut(bm, p, (sx * 1.0, rng.uniform(-0.5, 0.5), rng.uniform(0.3, 1.2) if top else rng.uniform(-0.3, 0.3)))
    if broken:
        z = (h - 0.35) * broken
        cut(bm, (0, 0, z), (rng.uniform(-0.5, 0.5), rng.uniform(-0.3, 0.3), 1))
        cut(bm, (rng.uniform(-0.2, 0.2) * w, 0, z - 0.03), (rng.choice((-1, 1)) * rng.uniform(0.6, 1.1), rng.uniform(-0.4, 0.4), 1))
        cut(bm, (rng.uniform(-0.3, 0.3) * w, 0, z + 0.02), (rng.uniform(-0.4, 0.4), rng.choice((-1, 1)) * 1.2, 1))
    return bm


def cross_profile(w, h, arm, t, flare=0.0):
    """A Latin cross: total width w, height h, arms `arm` thick, crossing at t from the top."""
    a, x, zc = arm / 2, w / 2, h - t
    f = flare
    return [(-a - f, 0), (a + f, 0), (a, zc - a), (x, zc - a - f), (x, zc + a + f), (a, zc + a), (a + f, h), (-a - f, h), (-a, zc + a), (-x, zc + a + f), (-x, zc - a - f), (-a, zc - a)]


def cross(rng, w=0.75, h=1.5, arm=0.2, t=0.14, celtic=False, flare=0.0, steps=2, broken_arm=False):
    bm = bmesh.new()
    z0 = 0.0
    for i in range(steps):
        s = (0.95 - 0.22 * i) * (w + 0.25)
        box(bm, (0, 0, z0 - 0.3 * (i == 0)), (s, s * 0.8, 0.2 + 0.3 * (i == 0)))
        z0 += 0.2
    box(bm, (0, 0, z0), (arm + 0.22, t + 0.2, 0.3), top=(0.75, 0.7))
    z0 += 0.3
    prism(bm, cross_profile(w, h, arm, 0.36 * w + arm / 2, flare), -t / 2, t / 2, (0, 0, z0))
    if celtic:
        zc, r0, r1 = z0 + h - (0.36 * w + arm / 2), w * 0.28, w * 0.39
        n = 28
        ring = [[bm.verts.new((r * math.cos(2 * math.pi * i / n), y, zc + r * math.sin(2 * math.pi * i / n))) for i in range(n)] for r, y in ((r0, -t * 0.32), (r1, -t * 0.32), (r1, t * 0.32), (r0, t * 0.32))]
        for k in range(4):
            a, b = ring[k], ring[(k + 1) % 4]
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((a[j], a[i], b[i], b[j]))
    bevel(bm, 0.01, 2)
    if broken_arm:
        cut(bm, (w * 0.2, 0, z0 + h - 0.4), (1, 0.2, 0.25))
    return bm


def obelisk(rng, h=2.6):
    bm = bmesh.new()
    box(bm, (0, 0, -0.3), (1.05, 1.05, 0.52))
    box(bm, (0, 0, 0.22), (0.86, 0.86, 0.14))
    box(bm, (0, 0, 0.36), (0.7, 0.7, 0.75))
    box(bm, (0, 0, 1.11), (0.84, 0.84, 0.1))
    box(bm, (0, 0, 1.21), (0.74, 0.74, 0.07))
    box(bm, (0, 0, 1.28), (0.46, 0.46, h), top=(0.62, 0.62))
    box(bm, (0, 0, 1.28 + h), (0.285, 0.285, 0.34), top=(0.02, 0.02))
    bevel(bm, 0.012, 2)
    cut(bm, (0.4, -0.4, 0.2), (1, -1, 0.9))
    return bm


def urn_tomb(rng):
    bm = bmesh.new()
    box(bm, (0, 0, -0.3), (0.95, 0.95, 0.5))
    box(bm, (0, 0, 0.2), (0.72, 0.72, 0.95))
    box(bm, (0, 0, 1.15), (0.9, 0.9, 0.09))
    box(bm, (0, 0, 1.24), (0.78, 0.78, 0.08), top=(0.7, 0.7))
    bevel(bm, 0.012, 2)
    lathe(bm, [(0.0, 1.3), (0.16, 1.3), (0.15, 1.36), (0.07, 1.4), (0.06, 1.46), (0.13, 1.52), (0.21, 1.64), (0.23, 1.76), (0.2, 1.86), (0.12, 1.9), (0.14, 1.94), (0.11, 1.97), (0.05, 2.02), (0.035, 2.07), (0.0, 2.09)], seg=20, turned=True)
    return bm


def table_tomb(rng):
    bm = bmesh.new()
    box(bm, (0, 0, -0.3), (2.25, 1.15, 0.42))
    fs = box(bm, (0, 0, 0.12), (1.95, 0.85, 0.62))
    for f in fs[2:]:
        bmesh.ops.inset_region(bm, faces=[f], thickness=0.09, depth=-0.025)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(bm, (sx * 0.96, sy * 0.41, 0.12), (0.16, 0.16, 0.62))
    m = Matrix.Rotation(math.radians(4), 4, 'Z') @ Matrix.Rotation(math.radians(1.8), 4, 'Y')
    box(bm, (0.05, -0.03, 0.75), (2.3, 1.2, 0.11), m=m.to_3x3())
    bevel(bm, 0.014, 2)
    cut(bm, (1.0, -0.5, 0.8), (1, -0.8, 0.4))
    return bm


STONES = []  # (x, y, radius) of what stands, for the grass and the mounds


def stand(name, bm, x, y, rot=0.0, lean=(0.0, 0.0), sink=0.0, mound=None, kind=STONE):
    z = ground(x, y, False) - sink
    o = finish(name, bm, kind, (x, y, z), (math.radians(lean[0]), math.radians(lean[1]), math.radians(rot)), smooth_faces=True)
    STONES.append((x, y, 0.45))
    if mound:
        a = math.radians(rot + 90 + mound[0])
        MOUNDS.append((x + math.cos(a) * 1.25, y + math.sin(a) * 1.25, a, 1.0, 0.42, mound[1]))
    return o


# ---------------------------------------------------------------- trees

SEG = [0.3, 0.26, 0.18, 0.11, 0.075, 0.06]
WIG = [0.05, 0.085, 0.11, 0.15, 0.2, 0.22]
TROP = [0.03, 0.075, 0.05, 0.02, 0.0, 0.0]
ANGLE = [(42, 68), (38, 66), (35, 62), (30, 60), (28, 55), (25, 50)]
SPACE = [0.75, 0.6, 0.34, 0.2, 0.13, 0.1]
EYE = None  # set with the camera


def perp(v):
    return v.cross(UP if abs(v.z) < 0.9 else Vector((1, 0, 0))).normalized()


def turn(v, axis, ang):
    return Matrix.Rotation(ang, 3, axis) @ v


class Tree:
    def __init__(self, seed, base, height, r0, lean=(0.0, 0.0), wind=(0.0, 0.0, 0.0), broken=0.22, first=0.3, fine=1.0, top=5, droop=0.0):
        self.rng = random.Random(seed)
        self.wind, self.broken, self.first, self.fine, self.top, self.droop = Vector(wind), broken, first, fine, top, droop
        self.height = height
        self.branches = []
        self.base = Vector((base[0], base[1], ground(base[0], base[1], False) - 0.25))
        d = Vector((lean[0], lean[1], 1)).normalized()
        self.grow(self.base, d, height, r0, 0, 0.0)

    def minr(self, p):
        return 1.5 * PXA * (p - EYE).length * self.fine

    def grow(self, p, d, L, r, order, u0):
        rng = self.rng
        n = max(2, round(L / SEG[order]))
        step = L / n
        p = p.copy()
        pts, rad = [p.copy()], [r]
        dist, side = 0.0, rng.uniform(0, 6.28)
        snapped = order in (1, 2) and rng.random() < self.broken
        Lb = L * rng.uniform(0.25, 0.6) if snapped else L
        nxt = L * self.first if order == 0 else L * rng.uniform(0.1, 0.28)
        curl = turn(perp(d), d, rng.uniform(0, 6.28)) * rng.uniform(-1, 1) * 0.05 * (order > 0)
        k = math.sqrt(step / SEG[order])
        for i in range(n):
            dist += step
            if dist > Lb + 1e-6:
                break
            t = min(1.0, dist / L)
            nv = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
            sag = -self.droop * t * (order in (1, 2))
            d = (d + nv * WIG[order] * k + UP * (TROP[order] + sag) + curl + self.wind * (0.02 + 0.02 * order)).normalized()
            p = p + d * step
            if order > 0 and p.z < ground(p.x, p.y, False) + 0.25:
                break
            here = r * ((1 - t) ** 0.6 if order > 0 else (1 - 0.82 * t) ** 0.9) if not snapped else r * (1 - 0.35 * t)
            if here < self.minr(p):
                if order < 2 or dist < 0.35 * L:
                    break
                here = self.minr(p)  # a twig keeps the least width that still prints, to its end
            pts.append(p.copy())
            rad.append(here)
            if dist >= nxt and order < self.top and dist < Lb - step * 0.5:
                nxt = dist + SPACE[order] * rng.uniform(0.55, 1.5)
                rc = here * rng.uniform(0.42, 0.72 if order else 0.8)
                if rc < self.minr(p) * 0.8:
                    continue
                side += 2.4 + rng.uniform(-0.7, 0.7)
                ang = math.radians(rng.uniform(*ANGLE[order]))
                axis = turn(perp(d), d, side)
                cd = turn(d, axis, ang)
                Lc = (self.height * rng.uniform(0.42, 0.7) * (1 - 0.45 * t)) if order == 0 else L * rng.uniform(0.48, 0.8) * (1 - 0.5 * t)
                self.grow(p, cd, max(Lc, SEG[min(5, order + 1)] * 2.5), rc, order + 1, u0 + dist)
                d = turn(d, axis, -ang * rng.uniform(0.1, 0.3) * (1.6 if order == 0 and t > 0.45 else 1.0)).normalized()
        if len(pts) > 1:
            self.branches.append((pts, rad, order, u0, snapped))

    def mesh(self, name):
        V, F, UV = [], [], []
        rng = random.Random(7)
        for pts, rad, order, u0, snapped in self.branches:
            # thick limbs are resampled so the bark can have a profile of its own
            rpx = rad[0] / (PXA * (pts[0] - EYE).length)
            if rpx > 10:
                for _ in range(2 if rpx > 40 else 1):  # Chaikin
                    q, rr = [pts[0]], [rad[0]]
                    for a, b, ra, rb in zip(pts, pts[1:], rad, rad[1:]):
                        q += [a.lerp(b, 0.25), a.lerp(b, 0.75)]
                        rr += [ra * 0.75 + rb * 0.25, ra * 0.25 + rb * 0.75]
                    q.append(pts[-1]); rr.append(rad[-1])
                    pts, rad = q, rr
            sides = int(max(4, min(40, rpx * 1.3)))
            n = len(pts)
            ref, u = Vector((0, 1, 0)), u0
            base = len(V)
            circ = 2 * math.pi * rad[0]
            ph = rng.uniform(0, 100)
            for i, p in enumerate(pts):
                t = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
                ref = ref - t * ref.dot(t)
                ref = ref.normalized() if ref.length > 1e-4 else perp(t)
                bi = t.cross(ref)
                if i:
                    u += (p - pts[i - 1]).length
                r = rad[i]
                zrel = p.z - self.base.z
                for s in range(sides + 1):
                    a = 2 * math.pi * s / sides
                    rr = r
                    if order == 0:  # roots spreading at the foot, and the furrows of the bark
                        rr *= 1 + 0.5 * math.exp(-zrel / 0.24) * (1 + 0.45 * math.cos(5 * a + ph)) + 0.2 * math.exp(-zrel / 1.2)
                    if rpx > 10:
                        rr *= 1 + 0.07 * noise.noise(Vector((math.cos(a) * 2.2 + ph, math.sin(a) * 2.2, u * 0.7))) + 0.035 * noise.noise(Vector((math.cos(a) * 7 + ph, math.sin(a) * 7, u * 1.6)))
                    V.append(p + rr * (math.cos(a) * ref + math.sin(a) * bi))
                    UV.append((u, circ * s / sides))
            for i in range(n - 1):
                for s in range(sides):
                    a = base + i * (sides + 1) + s
                    F.append((a, a + 1, a + sides + 2, a + sides + 1))
            # the end: a snapped limb keeps a ragged stump, a twig just closes
            c = len(V)
            tip = pts[-1] + (pts[-1] - pts[-2]).normalized() * rad[-1] * (rng.uniform(0.6, 1.8) if snapped else 0.8)
            V.append(tip + (Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * rad[-1] * 0.5 if snapped else Vector()))
            UV.append((u + rad[-1], 0.0))
            last = base + (n - 1) * (sides + 1)
            for s in range(sides):
                F.append((last + s, last + s + 1, c))
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in V], [], F)
        uvl = me.uv_layers.new(name='UVMap')
        li = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', li)
        uvl.data.foreach_set('uv', np.asarray(UV, np.float32)[li].ravel())
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.update()
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
        me.materials.append(MAT[WOOD])
        return o


# ---------------------------------------------------------------- iron

def spear(bm, p, r, h):
    """The leaf-shaped point of a railing bar."""
    p = Vector(p)
    lathe(bm, [(r * 0.9, 0), (r * 2.4, h * 0.3), (r * 1.3, h * 0.62), (0.0, h)], c=p, seg=4)


def railing(bm, a, b, rng, bar=0.013, h=1.5, leanv=(0.0, 0.0)):
    """A panel of railing from post to post: two rails, bars with points, short dog bars between."""
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    along = (b - a) / L
    up = (UP + Vector((leanv[0], leanv[1], 0))).normalized()
    far = ((a + b) / 2 - EYE).length
    bar = max(bar, 1.6 * PXA * far)
    for z in (0.16, h - 0.22):
        tube(bm, [a + up * z, b + up * z], bar * 1.35, 4)
    tube(bm, [a + up * (h - 0.4), b + up * (h - 0.4)], bar * 1.0, 4)
    gap = 0.135
    if gap / (PXA * far) < 11:  # too far to tell bar from bar
        gap *= math.ceil(11 / (gap / (PXA * far)))
    n = max(2, round(L / gap))
    for i in range(1, n):
        if rng.random() < 0.035:
            continue
        p = a + along * (L * i / n)
        top = h + (0.14 if i % 2 == 0 else 0.0)
        bend = Vector((rng.gauss(0, 0.012), rng.gauss(0, 0.012), 0)) * (4 if rng.random() < 0.06 else 1)
        tube(bm, [p + up * 0.04, p + up * (top * 0.5) + bend, p + up * top + bend * 2.2], bar, 4)
        spear(bm, p + up * top + bend * 2.2, bar, 0.13)
        if gap < 0.2 and i < n:  # dog bar
            q = p + along * (L / n / 2)
            tube(bm, [q + up * 0.04, q + up * 0.52], bar * 0.9, 4)
            spear(bm, q + up * 0.52, bar * 0.9, 0.09)
    for i in range(n):  # a row of rings under the top rail
        if gap > 0.2:
            break
        c = a + along * (L * (i + 0.5) / n) + up * (h - 0.31)
        tube(bm, [c + (along * math.cos(t) + up * math.sin(t)) * 0.058 for t in np.linspace(0, 2 * math.pi, 9)[:-1]], bar * 0.7, 4, closed=True)


def post(bm, p, bar, h=1.78):
    p = Vector(p)
    bar = max(bar, 2.0 * PXA * (p - EYE).length)
    tube(bm, [p - UP * 0.2, p + UP * h], bar, 4)
    lathe(bm, [(bar * 1.6, 0), (bar * 2.2, 0.03), (bar * 1.2, 0.06), (bar * 2.6, 0.13), (bar * 1.4, 0.24), (0, 0.36)], c=p + UP * h, seg=8)


def gate_leaf(bm, hinge, direction, width, rng, sag=0.0):
    """One leaf: stiles, rails, an arched top rising to the meeting stile, bars, scrolls and a row of rings."""
    hinge = Vector(hinge)
    d = Vector((direction[0], direction[1], -sag)).normalized()
    bar = max(0.014, 1.6 * PXA * (hinge - EYE).length)
    P = lambda s, z: hinge + d * s + UP * z
    h0, h1 = 1.4, 1.85
    top = lambda s: h0 + (h1 - h0) * math.sin(0.5 * math.pi * s / width) ** 1.5
    tube(bm, [P(0.04, 0.1), P(0.04, top(0) + 0.25)], bar * 1.9, 4)
    tube(bm, [P(width, 0.1), P(width, top(width) + 0.1)], bar * 1.7, 4)
    for z in (0.14, 0.62, 0.78):
        tube(bm, [P(0.04, z), P(width, z)], bar * 1.4, 4)
    tube(bm, [P(width * i / 10, top(width * i / 10) - 0.22) for i in range(11)], bar * 1.4, 4)
    tube(bm, [P(width * i / 10, top(width * i / 10) - 0.4) for i in range(11)], bar * 1.1, 4)
    n = 9
    for i in range(1, n):
        s = width * i / n
        tube(bm, [P(s, 0.14), P(s, top(s) + (0.1 if i % 2 else 0.0))], bar, 4)
        spear(bm, P(s, top(s) + (0.1 if i % 2 else 0.0)), bar, 0.14)
        c = P(s - width / n / 2, 0.7)
        tube(bm, [c + (d * math.cos(t) + UP * math.sin(t)) * 0.062 for t in np.linspace(0, 2 * math.pi, 9)[:-1]], bar * 0.75, 4, closed=True)
    for i in range(n):  # C scrolls in the lower panel
        s0 = width * (i + 0.5) / n
        for sg in (-1, 1):
            pts = []
            for k in range(15):
                t = k / 14
                r = 0.05 * (1 - 0.72 * t)
                a = sg * (math.pi * 0.5 + t * 3.6 * math.pi * 0.5)
                pts.append(P(s0 + sg * 0.0 + math.cos(a) * r * sg * -1 * 0 + math.sin(a) * r * 0, 0) + d * (math.cos(a) * r) + UP * (0.38 + sg * 0.11 + math.sin(a) * r * -sg + sg * 0.05 * (1 - t)))
            tube(bm, pts, bar * 0.6, 4)


def pier(rng, h=1.9, w=0.62):
    bm = bmesh.new()
    box(bm, (0, 0, -0.3), (w + 0.16, w + 0.16, 0.6))
    box(bm, (0, 0, 0.3), (w, w, h - 0.3))
    box(bm, (0, 0, h), (w + 0.2, w + 0.2, 0.1))
    box(bm, (0, 0, h + 0.1), (w + 0.1, w + 0.1, 0.22), top=(0.3, 0.3))
    bevel(bm, 0.014, 2)
    lathe(bm, [(0.0, h + 0.3), (0.09, h + 0.31), (0.06, h + 0.36), (0.13, h + 0.42), (0.17, h + 0.52), (0.13, h + 0.62), (0.0, h + 0.67)], seg=18, turned=True)
    for z in np.arange(0.62, h - 0.1, 0.34):  # the joints of the courses
        for s in (-1, 1):
            box(bm, (0, s * (w / 2), z), (w + 0.004, 0.006, 0.012))
            box(bm, (s * (w / 2), 0, z), (0.006, w + 0.004, 0.012))
    cut(bm, (w * 0.42, -w * 0.42, h * 0.55), (1, -1, -0.4))
    return bm


# ---------------------------------------------------------------- buildings

def lancet(bm, c, w, h, m, depth=0.03):
    """A pointed opening, as a dark panel standing just proud of the wall."""
    r = w * 0.95
    a = math.degrees(math.acos((r - w / 2) / r))
    hs = h - r * math.sin(math.radians(a))
    prof = [(-w / 2, 0), (w / 2, 0)] + arc(w / 2 - r, hs, r, 0, a, 6) + arc(-w / 2 + r, hs, r, 180 - a, 180, 6)[1:]
    vs = [bm.verts.new(m @ (Vector(c) + Vector((x, -depth, z)))) for x, z in prof]
    bm.faces.new(vs)
    return prof


def chapel():
    """A small chapel: nave under a steep roof, buttresses, a west tower with a spire."""
    stone, void = bmesh.new(), bmesh.new()
    L, Wd, hw, hr = 11.0, 6.2, 4.3, 4.4
    x = Wd / 2
    prism(stone, [(-x, -0.4), (x, -0.4), (x, hw), (0, hw + hr), (-x, hw)], -L / 2, L / 2)
    o = 0.35
    for s in (-1, 1):  # the two slopes of the roof
        vs = [(s * (x + o), hw - o * hr / x), (s * (x + o), hw - o * hr / x + 0.16), (0, hw + hr + 0.16), (0, hw + hr)]
        prism(stone, vs if s > 0 else vs[::-1], -L / 2 - 0.3, L / 2 + 0.3)
    for y in (-L / 2 + 0.3, -L / 6, L / 6, L / 2 - 0.3):  # buttresses
        for s in (-1, 1):
            box(stone, (s * (x + 0.35), y, -0.4), (0.7, 0.6, 2.6))
            box(stone, (s * (x + 0.25), y, 2.2), (0.5, 0.6, 1.2), top=(0.2, 1.0))
    I = Matrix.Identity(4)
    for y in (-L / 3, 0, L / 3):
        for s in (-1, 1):
            m = Matrix.Translation((s * x, y, 0)) @ Matrix.Rotation(-s * math.pi / 2, 4, 'Z')
            lancet(void, (0, 0, 1.4), 0.7, 2.3, m)
    # tower at the west end
    tw, th = 3.0, 8.6
    yc = -L / 2 - tw / 2 + 0.3
    box(stone, (0, yc, -0.4), (tw + 0.3, tw + 0.3, 1.2))
    box(stone, (0, yc, 0.8), (tw, tw, th - 0.8))
    box(stone, (0, yc, th), (tw + 0.3, tw + 0.3, 0.22))
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(stone, (sx * tw / 2, yc + sy * tw / 2, -0.4), (0.7, 0.7, 5.4), top=(0.6, 0.6))
            box(stone, (sx * (tw / 2 - 0.05), yc + sy * (tw / 2 - 0.05), th + 0.22), (0.4, 0.4, 0.9), top=(0.05, 0.05))
    box(stone, (0, yc, th + 0.22), (tw - 0.5, tw - 0.5, 5.2), top=(0.02, 0.02))  # spire
    box(stone, (0, yc, th + 5.3), (0.09, 0.09, 0.9))
    box(stone, (0, yc, th + 5.85), (0.5, 0.09, 0.09))
    for k, ang in enumerate((0, 90, 180, 270)):
        m = Matrix.Translation((0, yc, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z') @ Matrix.Translation((0, -tw / 2, 0))
        lancet(void, (-0.45, 0, 6.0), 0.55, 1.9, m)
        lancet(void, (0.45, 0, 6.0), 0.55, 1.9, m)
        if k == 0:
            lancet(void, (0, 0, -0.1), 1.5, 2.9, m)
            lancet(void, (0, 0, 3.6), 0.6, 1.5, m)
    box(stone, (0, yc - tw / 2 - 0.25, -0.4), (2.6, 0.5, 0.42))
    box(stone, (0, yc - tw / 2 - 0.7, -0.4), (3.2, 0.5, 0.26))
    bmesh.ops.bevel(stone, geom=stone.edges[:], offset=0.03, segments=1, affect='EDGES')
    return stone, void


def mausoleum(rng):
    """A family vault: stepped base, corner pilasters, a pediment over the door, a railed doorway."""
    stone, void, iron = bmesh.new(), bmesh.new(), bmesh.new()
    w, d, h = 3.4, 4.2, 3.0
    box(stone, (0, 0, -0.5), (w + 1.0, d + 1.0, 0.7))
    box(stone, (0, 0, 0.2), (w + 0.5, d + 0.5, 0.2))
    box(stone, (0, 0, 0.4), (w, d, h))
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(stone, (sx * (w / 2 - 0.2), sy * (d / 2 - 0.2), 0.4), (0.55, 0.55, h))
    box(stone, (0, 0, 0.4 + h), (w + 0.3, d + 0.3, 0.3))
    box(stone, (0, 0, 0.7 + h), (w + 0.5, d + 0.5, 0.12))
    prism(stone, [(-w / 2 - 0.3, 0), (w / 2 + 0.3, 0), (0, 1.15)], -d / 2 - 0.3, d / 2 + 0.3, (0, 0, 0.82 + h))
    box(stone, (0, -d / 2 - 0.3, 1.95 + h), (0.1, 0.08, 0.7))
    box(stone, (0, -d / 2 - 0.3, 2.35 + h), (0.42, 0.08, 0.1))
    for sx in (-1, 1):  # the frame of the door
        box(stone, (sx * 0.75, -d / 2 - 0.06, 0.4), (0.22, 0.14, 2.35))
    box(stone, (0, -d / 2 - 0.06, 2.75), (1.9, 0.16, 0.22))
    bmesh.ops.bevel(stone, geom=stone.edges[:], offset=0.02, segments=1, affect='EDGES')
    vs = [void.verts.new(p) for p in ((-0.64, -d / 2 - 0.02, 0.42), (0.64, -d / 2 - 0.02, 0.42), (0.64, -d / 2 - 0.02, 2.75), (-0.64, -d / 2 - 0.02, 2.75))]
    void.faces.new(vs)
    return stone, void, iron


# ---------------------------------------------------------------- the world

def view_x(x, y):
    """Where a point falls across the desktop frieze, 0 left .. 1 right."""
    return 0.5 + (x / max(y, 0.1)) / (2 * math.tan(math.radians(38)))


def build():
    global EYE
    rng = random.Random(11)
    ex, ey = C['eye']
    az = math.radians(C['az'])

    # --- near, left end: a big dead tree, a leaning stone, a cross
    stand('slab-l1', headstone(rng, 'ears', 0.78, 1.5, 0.13, chips=2), -6.05, 9.4, rot=14, lean=(-7, 9), mound=(0, 0.2))
    stand('cross-l1', cross(rng, 0.7, 1.35, 0.19, 0.13, flare=0.03), -6.9, 12.4, rot=8, lean=(3, -5), mound=(10, 0.16))
    stand('slab-l2', headstone(rng, 'gothic', 0.62, 1.15, 0.11, broken=0.0, chips=1), -8.6, 14.5, rot=18, lean=(6, 4))
    stand('table-l', table_tomb(rng), -7.2, 17.5, rot=24)
    stand('slab-l3', headstone(rng, 'round', 0.7, 1.2, 0.12, broken=0.62, chips=0), -3.9, 12.8, rot=10, lean=(-2, -3), mound=(0, 0.18))
    piece = headstone(rng, 'round', 0.7, 0.55, 0.12, panel=False, chips=1)
    stand('slab-l3-top', piece, -3.5, 11.6, rot=62, lean=(-78, 6), sink=-0.38)
    # --- near, right end: a tall ringed cross, stones, the gate
    stand('cross-r1', cross(rng, 0.8, 1.15, 0.2, 0.15, celtic=True, steps=1), 6.75, 9.3, rot=-8, lean=(2, -3), mound=(0, 0.14))
    stand('slab-r1', headstone(rng, 'shoulder', 0.74, 1.3, 0.13, chips=2), 3.0, 9.4, rot=-9, lean=(8, -6), mound=(-8, 0.18))
    # --- middle ground, kept low and sparse across the centre
    stand('obelisk', obelisk(rng, 2.5), -9.8, 24.0, rot=20, lean=(0.5, 1.5))
    rows = [(-16, 19, 'round'), (-13.2, 21.5, 'shoulder'), (-12.4, 28, 'cross'), (-17.5, 30, 'gothic'), (-21, 26, 'round'), (-6.2, 27.5, 'camber'),
            (-4.6, 21.0, 'gothic'), (-8.0, 34, 'round'), (-14.5, 37, 'cross'), (-3.5, 36, 'shoulder'), (-10.5, 43, 'round'), (-20, 41, 'ears'),
            (6.5, 26, 'round'), (9.5, 29, 'ears'), (14.2, 31, 'cross'), (12.0, 36, 'gothic'), (17.5, 38, 'round'), (20.5, 30, 'shoulder'),
            (3.5, 41, 'camber'), (-2.0, 47, 'round'), (16, 46, 'ears'), (22, 44, 'cross'), (-26, 34, 'cross'), (-25, 47, 'round'), (-16, 52, 'gothic'),
            (-7, 55, 'cross'), (2, 58, 'round'), (-12, 62, 'shoulder'), (-22, 60, 'round'), (24, 55, 'round'), (-30, 55, 'ears'), (-4, 66, 'ears'),
            (-18, 70, 'cross'), (-9, 74, 'round'), (-27, 72, 'gothic'), (-34, 44, 'shoulder'), (27, 37, 'gothic'), (30, 48, 'ears')]
    for i, (x, y, kind) in enumerate(rows):
        if path_at(x, y) > 0:
            continue
        r = random.Random(100 + i)
        rot, lean = r.uniform(-14, 22), (r.gauss(0, 5), r.gauss(0, 4))
        if kind == 'cross':
            bm = cross(r, r.uniform(0.6, 0.8), r.uniform(1.1, 1.6), 0.18, 0.13, celtic=r.random() < 0.4, flare=0.02 * (r.random() < 0.5), broken_arm=r.random() < 0.2)
        else:
            bm = headstone(r, kind, r.uniform(0.55, 0.8), r.uniform(0.9, 1.4), r.uniform(0.09, 0.14), broken=r.uniform(0.4, 0.7) if r.random() < 0.15 else 0, chips=r.randint(0, 2))
        stand(f'row-{i}', bm, x, y, rot=rot, lean=lean, mound=(r.uniform(-10, 10), r.uniform(0.1, 0.2)) if y < 45 and r.random() < 0.7 else None)

    # --- the corner the phone looks from
    stand('cross-p', cross(rng, 0.72, 1.5, 0.19, 0.14, flare=0.03), 1.55, -5.8, rot=-10, lean=(4, -6), mound=(0, 0.18))
    stand('urn-p', urn_tomb(rng), 5.8, -6.7, rot=12, lean=(1, -2))
    stand('slab-p1', headstone(rng, 'round', 0.7, 1.2, 0.12, broken=0.5, chips=0), 3.9, -7.3, rot=-6, lean=(3, 2))
    stand('slab-p2', headstone(rng, 'gothic', 0.64, 1.25, 0.12, chips=1), 1.5, -2.2, rot=6, lean=(-6, 5), mound=(0, 0.16))
    stand('slab-p3', headstone(rng, 'ears', 0.7, 1.2, 0.12, chips=1), 6.9, -1.5, rot=-8, lean=(5, -4))
    # --- gate and railings on the right
    g0, g1 = Vector((4.9, 11.3, 0)), Vector((7.2, 12.2, 0))  # the two piers
    # what is left of the railing runs back from the gate to an end pier
    g2 = Vector((3.58, 15.7, 0))
    line = [g1, None, g0, g2]
    stand('pier-end', pier(rng, h=1.5, w=0.5), g2.x, g2.y - 0.3, rot=10)
    for g in (g0, g1):
        stand('pier', pier(rng), g.x, g.y, rot=math.degrees(math.atan2((g1 - g0).y, (g1 - g0).x)))
    ZG = lambda p: Vector((p.x, p.y, ground(p.x, p.y, False)))
    return rng, line, g0, g1, ZG


def after_camera(rng, line, g0, g1, ZG):
    """What needs the eye to be known: how thin a twig, a bar or a blade may get."""
    iron = bmesh.new()
    gdir = (g1 - g0).normalized()
    hw = 0.31 + 0.02
    a, b = ZG(g0 + gdir * hw), ZG(g1 - gdir * hw)
    width = ((b - a).length) / 2 - 0.02
    open_dir = turn(gdir, UP, math.radians(-13))  # one leaf swung in and left there
    gate_leaf(iron, a, (gdir.x, gdir.y) if False else (open_dir.x, open_dir.y), width, rng, sag=0.03)
    ajar = turn(-gdir, UP, math.radians(3))
    gate_leaf(iron, b, (ajar.x, ajar.y), width, rng, sag=0.0)
    r2 = random.Random(5)
    for k in range(len(line) - 1):
        p, q = line[k], line[k + 1]
        if p is None or q is None:
            continue
        L = (q - p).length
        n = max(1, round(L / 2.3))
        for i in range(n):
            s0, s1 = p.lerp(q, i / n), p.lerp(q, (i + 1) / n)
            pa, pb = ZG(s0), ZG(s1)
            if ((pa + pb) / 2 - EYE).length > 44:
                continue
            lean = (r2.gauss(0, 0.02), r2.gauss(0, 0.02)) if r2.random() > 0.12 else (r2.gauss(0, 0.05), r2.gauss(0, 0.05))

            railing(iron, pa, pb, r2, leanv=lean)
            post(iron, pa, 0.024)
            if i == n - 1:
                post(iron, pb, 0.024)
    finish('iron', iron, IRON, smooth_faces=False)

    # trees: seed, base, height, radius at the foot
    trees = [
        dict(seed=3, base=(-6.75, 9.0), height=9.5, r0=0.33, lean=(0.05, 0.02), wind=(0.5, 0, 0), first=0.2, droop=0.035),
        dict(seed=21, base=(-15.3, 22.0), height=10.5, r0=0.4, lean=(0.1, 0), wind=(0.7, -0.1, 0), first=0.26, droop=0.02),
        dict(seed=8, base=(9.5, 11.4),
 height=9.0, r0=0.42, lean=(-0.06, 0.03), wind=(-0.55, 0, 0), first=0.2, droop=0.035),
        dict(seed=13, base=(22.0, 27.0),

 height=10.0, r0=0.38, lean=(-0.12, 0), wind=(-0.7, 0, 0), first=0.25, droop=0.02),
        dict(seed=31, base=(-24.5, 37.0), height=11.5, r0=0.42, lean=(0.08, 0), wind=(0.5, 0, 0), first=0.3),
        dict(seed=17, base=(36.0, 44.0), height=11.0, r0=0.4, lean=(-0.08, 0), wind=(-0.5, 0, 0), first=0.3),
        dict(seed=45, base=(-32.0, 64.0), height=12.0, r0=0.42, wind=(0.3, 0, 0), first=0.3),
        dict(seed=46, base=(31.0, 66.0), height=11.0, r0=0.4, wind=(-0.3, 0, 0), first=0.3),
        dict(seed=47, base=(-47.0, 55.0), height=11.0, r0=0.4, wind=(0.3, 0, 0), first=0.3),
        dict(seed=48, base=(44.0, 52.0), height=12.0, r0=0.42, wind=(-0.3, 0, 0), first=0.3),
    ]
    trees += [
        dict(seed=71, base=(-10.6, 30.5), height=10.5, r0=0.36, lean=(0.1, 0), wind=(0.6, 0, 0), first=0.28, droop=0.02),
        dict(seed=72, base=(30.0, 58.0), height=10.5, r0=0.36, lean=(-0.1, 0), wind=(-0.6, 0, 0), first=0.28, droop=0.02),

        dict(seed=5, base=(0.75, -6.6), height=8.5, r0=0.3, lean=(0.08, 0), wind=(0.6, 0, 0), first=0.22, droop=0.03),
        dict(seed=12, base=(7.6, -4.1), height=9.0, r0=0.32, lean=(-0.08, 0), wind=(-0.6, 0, 0), first=0.22, droop=0.03),
    ]
    r3 = random.Random(9)

    for i in range(22):  # the line of trees beyond the wall
        x = -95 + 190 * (i + r3.uniform(-0.35, 0.35)) / 21
        if -14 < x < 30 and r3.random() < 0.55:
            continue
        trees.append(dict(seed=60 + i, base=(x, r3.uniform(101, 118)), height=r3.uniform(8, 13), r0=r3.uniform(0.3, 0.45), wind=(r3.uniform(-0.3, 0.3), 0, 0), first=0.28))
    for i, t in enumerate(trees):
        tr = Tree(**t)
        tr.mesh(f'tree-{i}')
        STONES.append((t['base'][0], t['base'][1], t['r0'] * 2.2))

    # grass: tufts at the foot of whatever stands, and loose ones thinning with distance
    V, F = [], []
    r4 = random.Random(2)

    def tuft(x, y, blades, hmax, spread):
        d = (Vector((x, y, 0)) - Vector((EYE.x, EYE.y, 0))).length
        if d > 60:
            return
        wmin = 1.7 * PXA * d
        for _ in range(blades):
            a, rr = r4.uniform(0, 6.28), abs(r4.gauss(0, spread))
            bx, by = x + math.cos(a) * rr, y + math.sin(a) * rr
            z = ground(bx, by)
            h = hmax * r4.uniform(0.45, 1.0)
            w = max(wmin, 0.011)
            out = Vector((math.cos(a), math.sin(a), 0)) * r4.uniform(0.1, 0.5) * h
            side = Vector((-(by - EYE.y), bx - EYE.x, 0)).normalized()
            base = len(V)
            for k, (t, ww) in enumerate(((0, 1.0), (0.4, 0.8), (0.75, 0.5), (1.0, 0.0))):
                c = Vector((bx, by, z - 0.03)) + UP * (h * t) + out * (t * t)
                if ww > 0:
                    V.extend((c - side * w * ww, c + side * w * ww))
                else:
                    V.append(c)
            F.extend(((base, base + 1, base + 3, base + 2), (base + 2, base + 3, base + 5, base + 4), (base + 4, base + 5, base + 6)))

    for x, y, rad in STONES:
        for _ in range(7):
            a = r4.uniform(0, 6.28)
            tuft(x + math.cos(a) * rad * r4.uniform(0.7, 1.2), y + math.sin(a) * rad * r4.uniform(0.5, 1.0), r4.randint(5, 9), r4.uniform(0.18, 0.4), 0.07)
    for _ in range(1500):
        d = 5 + 45 * r4.random() ** 1.6
        a = math.radians(C['az']) + math.radians(r4.uniform(-0.6, 0.6) * C['hfov'])
        x, y = EYE.x + d * math.sin(a), EYE.y + d * math.cos(a)
        if path_at(x, y) > 0.2:
            continue
        if noise.noise(Vector((x / 6, y / 6, 9.0))) < 0.05:
            continue
        tuft(x, y, r4.randint(4, 8), r4.uniform(0.12, 0.3), 0.08)
    me = bpy.data.meshes.new('grass')
    me.from_pydata([tuple(v) for v in V], [], F)
    o = bpy.data.objects.new('grass', me)
    scene.collection.objects.link(o)
    me.materials.append(MAT[GRASS])

    # the ground, finer near the eye
    bm = bmesh.new()
    lay = bm.verts.layers.float.new('path')
    na, nd = 420, 300
    grid = []
    for j in range(nd):
        d = 2.5 * (240 / 2.5) ** (j / (nd - 1))
        row = []
        for i in range(na):
            a = math.radians(C['az']) + math.radians((i / (na - 1) - 0.5) * (C['hfov'] + 16))
            x, y = EYE.x + d * math.sin(a), EYE.y + d * math.cos(a)
            v = bm.verts.new((x, y, ground(x, y)))
            v[lay] = path_at(x, y)
            row.append(v)
        grid.append(row)
    for j in range(nd - 1):
        for i in range(na - 1):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new('ground')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('ground', me)
    scene.collection.objects.link(o)
    me.materials.append(MAT[GROUND])


def far_things(rng):
    st, vo = chapel()
    cx, cy = 10.0, 80.0

    z = ground(cx, cy, False)
    rot = (0, 0, math.radians(-38))
    finish('chapel', st, STONE, (cx, cy, z), rot, smooth_faces=False)
    finish('chapel-void', vo, VOID, (cx, cy, z), rot)
    st, vo, ir = mausoleum(rng)
    mx, my = -17.0, 33.5
    z = ground(mx, my, False)
    rot = (0, 0, math.radians(28))
    finish('vault', st, STONE, (mx, my, z), rot)
    finish('vault-void', vo, VOID, (mx, my, z), rot)
    ir.free()
    STONES.append((mx, my, 3.2))
    # the wall at the back, following the ground, with a coping
    bm = bmesh.new()
    xs = np.linspace(-120, 120, 81)
    for a, b in zip(xs, xs[1:]):
        ya, yb = 96 + 3 * math.sin(a / 40), 96 + 3 * math.sin(b / 40)
        za, zb = ground(a, ya, False), ground(b, yb, False)
        for (h0, h1, t) in ((-0.5, 1.9, 0.5), (1.9, 2.12, 0.8)):

            vs = [(a, ya - t / 2, za + h0), (b, yb - t / 2, zb + h0), (b, yb + t / 2, zb + h0), (a, ya + t / 2, za + h0), (a, ya - t / 2, za + h1), (b, yb - t / 2, zb + h1), (b, yb + t / 2, zb + h1), (a, ya + t / 2, za + h1)]
            v = [bm.verts.new(p) for p in vs]
            for f in ((4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6)):
                bm.faces.new([v[i] for i in f])
    for k, a in enumerate(xs[::3]):  # a pier every few yards, standing proud of the wall and above it
        ya = 96 + 3 * math.sin(a / 40)
        box(bm, (a, ya - 0.3, ground(a, ya, False) - 0.5), (1.3, 0.9, 3.0))
        box(bm, (a, ya - 0.3, ground(a, ya, False) + 2.5), (1.7, 1.2, 0.3), top=(0.5, 0.5))
    finish('wall', bm, WALL)



# ---------------------------------------------------------------- camera and passes

rng, line, g0, g1, ZG = build()
far_things(rng)
ex, ey = C['eye']
EYE = Vector((ex, ey, ground(ex, ey) + C['height']))
after_camera(rng, line, g0, g1, ZG)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam)
cam.location = EYE
cam.rotation_euler = (math.pi / 2, 0, -math.radians(C['az']))
cam.data.sensor_fit = 'HORIZONTAL'
cam.data.angle = math.radians(C['hfov'])
cam.data.shift_y = (C['horizon'] - 0.5) * H / W  # the horizon is moved, the verticals stay upright
cam.data.clip_start, cam.data.clip_end = 0.5, 2000
scene.camera = cam
r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100
r.film_transparent = True
r.use_persistent_data = True
r.engine = 'CYCLES'
pref = bpy.context.preferences.addons['cycles'].preferences
try:
    pref.compute_device_type = 'OPTIX'
    pref.get_devices()
    for d in pref.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
except Exception as e:  # no such card: the processor does it, slower
    print('no OptiX:', e)
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 0
scene.world = bpy.data.worlds.new('sky')
scene.world.use_nodes = True
next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs['Strength'].default_value = 0

az, el = math.radians(MOON_AZ), math.radians(MOON_EL_LIGHT)
to_moon = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
sun = bpy.data.objects.new('moon', bpy.data.lights.new('moon', 'SUN'))
scene.collection.objects.link(sun)
sun.data.energy = 3.0
sun.data.angle = math.radians(1.2)
sun.rotation_euler = to_moon.to_track_quat('Z', 'Y').to_euler()


def emit(t, out):
    e = t.nodes.new('ShaderNodeEmission')
    t.links.new(out, e.inputs['Color'])
    return e.outputs[0]


def facing_normal(t):
    g = t.nodes.new('ShaderNodeNewGeometry')
    k = t.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'
    k.inputs[1].default_value, k.inputs[2].default_value = -2, 1
    t.links.new(g.outputs['Backfacing'], k.inputs[0])
    v = t.nodes.new('ShaderNodeVectorMath'); v.operation = 'SCALE'
    t.links.new(g.outputs['Normal'], v.inputs[0])
    t.links.new(k.outputs[0], v.inputs['Scale'])
    return v.outputs[0]


def packed(t, vec, mul, add):
    s = t.nodes.new('ShaderNodeVectorMath'); s.operation = 'MULTIPLY_ADD'
    s.inputs[1].default_value, s.inputs[2].default_value = (mul,) * 3, (add,) * 3
    t.links.new(vec, s.inputs[0])
    return s.outputs[0]


def shader(t, kind, what):
    if what == 'pos':
        g = t.nodes.new('ShaderNodeNewGeometry')
        return emit(t, packed(t, g.outputs['Position'], 1, 500))
    if what == 'nrm':
        return emit(t, packed(t, facing_normal(t), 0.5, 0.5))
    if what == 'lnrm':
        c = t.nodes.new('ShaderNodeTexCoord')  # its Normal output is the normal in the space of the object
        return emit(t, packed(t, c.outputs['Normal'], 0.5, 0.5))

    if what == 'aux':
        if kind == WOOD:
            u = t.nodes.new('ShaderNodeUVMap')
            return emit(t, u.outputs[0])
        if kind == GROUND:
            a = t.nodes.new('ShaderNodeAttribute')
            a.attribute_name = 'path'
            return emit(t, a.outputs['Fac'])
        c = t.nodes.new('ShaderNodeTexCoord')
        return emit(t, packed(t, c.outputs['Object'], 1, 500))
    if what == 'kind':
        c = t.nodes.new('ShaderNodeCombineXYZ')
        c.inputs[0].default_value = kind / 16
        i = t.nodes.new('ShaderNodeObjectInfo')
        t.links.new(i.outputs['Random'], c.inputs[1])
        return emit(t, c.outputs[0])
    if what == 'mask':
        c = t.nodes.new('ShaderNodeCombineXYZ')
        c.inputs[0].default_value, c.inputs[1].default_value, c.inputs[2].default_value = float(kind == WOOD), float(kind in (IRON, VOID)), float(kind == GRASS)
        return emit(t, c.outputs[0])
    if what == 'ao':
        a = t.nodes.new('ShaderNodeAmbientOcclusion')
        a.samples = 8
        a.inputs['Distance'].default_value = 1.2
        return emit(t, a.outputs['AO'])
    d = t.nodes.new('ShaderNodeBsdfDiffuse')
    d.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
    return d.outputs[0]


def render(what, samples, sharp):
    for kind, m in MAT.items():
        t = m.node_tree
        t.nodes.clear()
        o = t.nodes.new('ShaderNodeOutputMaterial')
        t.links.new(shader(t, kind, what), o.inputs['Surface'])
    scene.cycles.samples = samples
    scene.cycles.pixel_filter_type = 'BOX' if sharp else 'BLACKMAN_HARRIS'
    scene.cycles.filter_width = 0.01 if sharp else 1.5
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_mode = 'RGBA'
    r.image_settings.color_depth = '32'
    r.image_settings.exr_codec = 'ZIP'
    f = os.path.join(OUT, what + '.exr')
    r.filepath = f
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(f)
    a = np.empty(W * H * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    os.remove(f)
    return a.reshape(H, W, 4)[::-1]


if LOOK:
    for kind, m in MAT.items():
        t = m.node_tree
        t.nodes.clear()
        o = t.nodes.new('ShaderNodeOutputMaterial')
        t.links.new(shader(t, kind, 'light'), o.inputs['Surface'])
        if kind in (IRON, VOID, WOOD):
            next(n for n in t.nodes if n.type == 'BSDF_DIFFUSE').inputs['Color'].default_value = (0.05, 0.05, 0.05, 1)
    next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs['Strength'].default_value = 0.35
    scene.cycles.samples = 12
    scene.cycles.max_bounces = 1
    r.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    r.image_settings.file_format = 'PNG'
    r.filepath = os.path.join(OUT, f'look-{CUT}.png')
    bpy.ops.render.render(write_still=True)
else:
    a = render('pos', 1, True)
    (a[..., :3] - 500).astype(np.float32).tofile(os.path.join(OUT, 'pos.f32'))
    cover = a[..., 3] > 0.5
    a = render('aux', 1, True)
    k = render('kind', 1, True)
    kind = np.rint(k[..., 0] * 16).astype(np.uint8) * cover
    aux = a[..., :3].copy()
    aux[(kind != WOOD) & (kind != GROUND)] -= 500
    aux.astype(np.float32).tofile(os.path.join(OUT, 'aux.f32'))
    np.stack([kind, np.clip(k[..., 1] * 255, 0, 255).astype(np.uint8)], -1).tofile(os.path.join(OUT, 'kind.u8'))
    for what in ('nrm', 'lnrm'):
        a = render(what, 1, True)
        np.clip(np.rint((a[..., :3] * 2 - 1) * 127), -127, 127).astype(np.int8).tofile(os.path.join(OUT, what + '.i8'))
    a = render('mask', 24, False)
    np.clip(np.rint(a[..., :3] * 255), 0, 255).astype(np.uint8).tofile(os.path.join(OUT, 'mask.u8'))
    a = render('ao', 24, False)
    np.clip(np.rint(a[..., 0] / np.maximum(a[..., 3], 1e-3) * 255), 0, 255).astype(np.uint8).tofile(os.path.join(OUT, 'ao.u8'))
    a = render('light', 24, False)
    np.clip(np.rint(a[..., 0] / np.maximum(a[..., 3], 1e-3) * 255), 0, 255).astype(np.uint8).tofile(os.path.join(OUT, 'light.u8'))
    np.clip(np.rint(a[..., 3] * 255), 0, 255).astype(np.uint8).tofile(os.path.join(OUT, 'cover.u8'))

# where the moon is drawn: lower than the light that stands for it, so it stays in the picture
scene.frame_set(1)
bpy.context.view_layer.update()
far = EYE + Vector((math.sin(az), math.cos(az), 0)) * 1000
mx = world_to_camera_view(scene, cam, far)
json.dump(dict(W=W, H=H, ss=SS, cut=CUT, eye=list(EYE), az=C['az'], hfov=C['hfov'], horizon=C['horizon'], pxa=PXA, to_moon=list(to_moon), moon_x=mx.x), open(os.path.join(OUT, 'meta.json'), 'w'))
print('DONE', CUT, W, H)
