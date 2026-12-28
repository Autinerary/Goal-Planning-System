"""Make the pieces no free asset pack has: locs, a turban and a hijab.

    blender -b --python scripts/avatar3d/make_headwear.py

MakeHuman's packs have none of the three (checked December 2026; its one
community hijab leaves the neck and chest bare), so they are shaped here from
the neutral body. Each is written as an ordinary MakeHuman asset (.mhclo, .obj, .mhmat, .png)
into MPFB's user data, so build.py and thumbs.py treat them like any other.
Vertices follow the body the way every MakeHuman asset's do: three body
vertices, weights and an offset.
"""
import bpy, os, sys, json, math, uuid
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import C, USER, log, build_human, add_piece, find_mhclo, coords, save_png  # noqa: E402

RNG = np.random.default_rng(7)
# The head measurements MakeHuman's own head pieces scale with.
SCALES = {"x_scale": (5399, 11998, 0), "y_scale": (791, 881, 2), "z_scale": (962, 5320, 1)}


class Head:
    """The neutral body, with what's needed to place things around its head."""

    def __init__(self):
        basemesh, rig = build_human()
        self.basemesh = basemesh
        self.H = coords(basemesh)
        me = basemesh.data
        groups = {g.name: g.index for g in basemesh.vertex_groups}
        n = len(me.vertices)
        body = np.zeros(n, bool)
        scalp = np.zeros(n, np.float32)
        for v in me.vertices:
            for g in v.groups:
                if g.group == groups["body"]:
                    body[v.index] = True
                elif g.group == groups["scalp"]:
                    scalp[v.index] = g.weight
        self.scalp = scalp
        tris = []
        for poly in me.polygons:
            vs = list(poly.vertices)
            if all(body[v] for v in vs):
                tris += [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]
        self.tris = np.array(tris, np.int64)
        eyes = next(o for o in rig.children if o.type == "MESH" and "high" in o.name.lower())
        self.eye_z = float(np.mean(coords(eyes)[:, 2]))
        self.top = float(self.H[body, 2].max())
        head = self.H[self.tris].mean(1)[:, 2] > self.eye_z - 0.13
        self.head_tris = self.tris[head]
        self.all = self._tree(self.tris)
        self.head = self._tree(self.head_tris)
        high = self.H[body & (self.H[:, 2] > self.eye_z)]
        self.centre = Vector((0.0, float((high[:, 1].min() + high[:, 1].max()) / 2), self.eye_z + 0.02))

    def _tree(self, tris):
        return BVHTree.FromPolygons([Vector(p) for p in self.H], [tuple(int(i) for i in t) for t in tris]), tris

    def nearest(self, point, tree=None):
        """The closest point on the body: (point, normal, its three vertices, their weights)."""
        bvh, tris = tree or self.all
        loc, normal, face, _ = bvh.find_nearest(point)
        a, b, c = tris[face]
        pa, pb, pc = (Vector(self.H[i]) for i in (a, b, c))
        v0, v1, v2 = pb - pa, pc - pa, loc - pa
        d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
        denom = d00 * d11 - d01 * d01
        if abs(denom) < 1e-14:
            w = np.array((1.0, 0.0, 0.0))
        else:
            v = (d11 * d20 - d01 * d21) / denom
            u = (d00 * d21 - d01 * d20) / denom
            w = np.clip(np.array((1.0 - v - u, v, u)), 0, 1)
            w /= w.sum()
        return loc, normal, (int(a), int(b), int(c)), w


# ---------------------------------------------------------------- writing an asset

def write_asset(head, kind, name, verts, uvs, faces, binding, texture):
    """verts: Nx3 (Blender, metres); uvs: per face corner; binding: per vertex ((a, b, c), weights)."""
    # A vertex no face uses would be dropped on import and put the rest out of step.
    used = sorted({v for face in faces for v in face})
    at = {v: i for i, v in enumerate(used)}
    verts, binding = [verts[v] for v in used], [binding[v] for v in used]
    faces = [tuple(at[v] for v in face) for face in faces]
    folder = os.path.join(USER, kind, name)
    os.makedirs(folder, exist_ok=True)
    scales = {}
    for key, (a, b, axis) in SCALES.items():
        d = abs(head.H[a, axis] - head.H[b, axis])
        if d < 0.02:
            raise RuntimeError(f"{key}: the head measurement is missing")
        scales[key] = (a, b, d * 10)  # MakeHuman units are decimetres
    lines = [
        "# Made by scripts/avatar3d/make_headwear.py",
        f"uuid {uuid.uuid5(uuid.NAMESPACE_URL, 'autinerary/' + name)}",
        "basemesh hm08", "", f"name {name}", f"obj_file {name}.obj",
    ]
    lines += [f"{key} {a} {b} {d:.6f}" for key, (a, b, d) in scales.items()]
    lines += ["z_depth 50", f"material {name}.mhmat", "verts 0"]
    for P, ((a, b, c), w) in zip(verts, binding):
        off = (np.array(P) - (w[0] * head.H[a] + w[1] * head.H[b] + w[2] * head.H[c])) * 10
        # MakeHuman's axes: x, up, towards the front. MPFB reads them back as (x, -front, up).
        lines.append(f"{a:5d} {b:5d} {c:5d} {w[0]:.6f} {w[1]:.6f} {w[2]:.6f} {off[0]:.6f} {off[2]:.6f} {-off[1]:.6f}")
    with open(os.path.join(folder, name + ".mhclo"), "w") as f:
        f.write("\n".join(lines) + "\n")
    obj = [f"o {name}"]
    obj += [f"v {p[0] * 10:.6f} {p[2] * 10:.6f} {-p[1] * 10:.6f}" for p in verts]
    corner = 0
    face_lines = []
    for face in faces:
        refs = []
        for v in face:
            u, t = uvs[corner]
            obj.append(f"vt {u:.5f} {t:.5f}")
            corner += 1
            refs.append(f"{v + 1}/{corner}")
        face_lines.append("f " + " ".join(refs))
    with open(os.path.join(folder, name + ".obj"), "w") as f:
        f.write("\n".join(obj + face_lines) + "\n")
    write_material(folder, name)
    save_png(os.path.join(folder, name + ".png"), texture)
    log("made", kind, name, len(verts), "vertices", len(faces), "faces")


def write_material(folder, name):
    with open(os.path.join(folder, name + ".mhmat"), "w") as f:
        f.write(f"name {name}\ndiffuseColor 1.0 1.0 1.0\ndiffuseTexture {name}.png\ntransparent False\nbackfaceCull False\n")


def rgba(grey):
    g = np.clip(grey, 0, 1).astype(np.float32)
    return np.dstack([g, g, g, np.ones_like(g)])


def smooth_noise(h, w, cell, seed):
    """Value noise that tiles, for cloth and hair texture."""
    r = np.random.default_rng(seed).random((h // cell, w // cell)).astype(np.float32)
    y = np.linspace(0, r.shape[0], h, endpoint=False)
    x = np.linspace(0, r.shape[1], w, endpoint=False)
    y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
    fy, fx = (y - y0)[:, None], (x - x0)[None, :]
    y1, x1 = (y0 + 1) % r.shape[0], (x0 + 1) % r.shape[1]
    top = r[y0][:, x0] * (1 - fx) + r[y0][:, x1] * fx
    bottom = r[y1][:, x0] * (1 - fx) + r[y1][:, x1] * fx
    return top * (1 - fy) + bottom * fy


def cloth(size=512):
    """A plain weave, grey, tiling: the page multiplies in the colour picked."""
    y, x = np.mgrid[0:size, 0:size]
    weave = np.sin(x * math.pi / 2) * np.sin(y * math.pi / 2)
    return rgba(0.93 + 0.025 * weave + 0.07 * (smooth_noise(size, size, 4, 1) - 0.5))


def twist(height=512, width=256):
    """One loc's surface: strands wound around it, tiling along and around."""
    y, x = np.mgrid[0:height, 0:width]
    u, v = x / width, y / height
    wound = np.sin(2 * math.pi * (3 * u + 6 * v + 0.35 * smooth_noise(height, width, 16, 3)))
    fine = smooth_noise(height, width, 4, 4) - 0.5
    return rgba(0.62 + 0.17 * wound + 0.45 * fine + 0.2 * (smooth_noise(height, width, 32, 5) - 0.5))


# ---------------------------------------------------------------- locs

def scalp_points(head, count, gap):
    """Points spread over the scalp, no two closer than gap: where the locs grow."""
    weight = head.scalp[head.tris].mean(1)
    tris = head.tris[weight > 0.55]
    P = head.H[tris]
    area = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)
    area /= area.sum()
    out = []
    for _ in range(count * 60):
        i = RNG.choice(len(tris), p=area)
        a, b = RNG.random(2)
        if a + b > 1:
            a, b = 1 - a, 1 - b
        p = P[i, 0] + a * (P[i, 1] - P[i, 0]) + b * (P[i, 2] - P[i, 0])
        if all(np.linalg.norm(p - q) >= gap for q, _ in out):
            out.append((p, tris[i]))
        if len(out) == count:
            break
    return out


def loc_path(head, root, length, steps):
    """A loc from its root: out from the scalp, then hanging, never through the face or body."""
    centre = head.centre
    _, normal, _, _ = head.nearest(Vector(root), head.head)
    side = 1.0 if root[0] >= 0 else -1.0
    front = max(0.0, min(1.0, (centre.y - root[1]) / 0.08))  # 1 at the hairline, 0 from the crown back
    outward = Vector((root[0], root[1] - centre.y, 0.0))
    outward = outward.normalized() if outward.length > 1e-4 else Vector((side, 0.0, 0.0))
    heading = normal * 0.45 + outward * 0.5
    heading += Vector((side * front * 0.9, front * 0.9, 0.0))  # hairline locs sweep to the sides and back
    heading.normalize()
    p = Vector(root)
    points = [p.copy()]
    ds = length / steps
    for k in range(steps):
        heading = (heading + Vector((0.0, 0.02, -0.34))).normalized()
        q = p + heading * ds
        resting = False
        for _ in range(2):
            loc, n, _, _ = head.nearest(q)
            clear = 0.008 + 0.004 * min(1.0, k / 6)
            if (q - loc).dot(n) < clear:
                q = loc + n * clear
                resting = n.z > 0.62 and q.z < head.eye_z - 0.14  # on a shoulder
        # Keep the face clear: below the hairline, in front of the ears.
        if q.y < centre.y - 0.02 and q.z < head.eye_z + 0.07 and abs(q.x) < 0.092:
            q.x = side * 0.092
        heading = (q - p).normalized() if (q - p).length > 1e-5 else heading
        p = p + heading * ds
        points.append(p.copy())
        if resting and k > steps // 2:  # it ends where it comes to rest, rather than sticking out
            break
    return points


def make_locs(head, sides=7, steps=26):
    verts, uvs, faces, binding = [], [], [], []
    for root, tri in scalp_points(head, 118, 0.0165):
        _, _, ids, w = head.nearest(Vector(root), head.head)
        length = float(RNG.uniform(0.22, 0.29))
        radius = float(RNG.uniform(0.0056, 0.0068))
        phase = float(RNG.uniform(0, 6.28))
        path = loc_path(head, root, length, steps)
        last_k = len(path) - 1
        length *= last_k / steps
        first = len(verts)
        across = None
        for k, p in enumerate(path):
            t = k / last_k
            along = (path[min(k + 1, last_k)] - path[max(k - 1, 0)]).normalized()
            if across is None:
                across = along.orthogonal().normalized()
            across = (across - along * across.dot(along)).normalized()
            up = along.cross(across)
            r = radius * (1 + 0.13 * math.sin(t * 34 + phase) + 0.07 * math.sin(t * 71 + phase * 2))
            r *= min(1.0, 0.75 + t * 2) * (1.0 if t < 0.9 else max(0.45, 1 - (t - 0.9) * 5))
            for s in range(sides):
                a = 2 * math.pi * s / sides + t * 2.2
                verts.append(tuple(p + across * (math.cos(a) * r) + up * (math.sin(a) * r)))
                binding.append((ids, w))
        for k in range(last_k):
            v0, v1 = k * length / last_k * 9, (k + 1) * length / last_k * 9
            for s in range(sides):
                a, b = first + k * sides + s, first + k * sides + (s + 1) % sides
                faces.append((a, b, b + sides, a + sides))
                uvs += [(s / sides, v0), ((s + 1) / sides, v0), ((s + 1) / sides, v1), (s / sides, v1)]
        # A rounded end.
        tip = len(verts)
        verts.append(tuple(path[-1] + (path[-1] - path[-2]).normalized() * radius * 0.6))
        binding.append((ids, w))
        last = first + last_k * sides
        for s in range(sides):
            faces.append((last + s, last + (s + 1) % sides, tip))
            uvs += [(s / sides, 0.0), ((s + 1) / sides, 0.0), ((s + 0.5) / sides, 0.1)]
    # The scalp between the roots, in the hair's own colour, so no skin shows through.
    weight = head.scalp[head.tris].mean(1)
    cap = head.tris[weight > 0.35]
    normals = {}
    at = {}
    for t in cap:
        for i in t:
            if int(i) not in at:
                _, n, _, _ = head.nearest(Vector(head.H[i]), head.head)
                at[int(i)] = len(verts)
                verts.append(tuple(Vector(head.H[i]) + n * 0.0035))
                binding.append(((int(i), int(i), int(i)), np.array((1.0, 0.0, 0.0))))
    for t in cap:
        faces.append(tuple(at[int(i)] for i in t))
        uvs += [(float(head.H[i, 0]) * 9, float(head.H[i, 1]) * 9) for i in t]
    write_asset(head, "hair", "autinerary_locs", verts, uvs, faces, binding, twist())


# ---------------------------------------------------------------- turban

def ramp(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def soften(a, sigma, axis, wrap):
    """A Gaussian blur of a grid along one axis; wrap joins its two ends."""
    reach = int(3 * sigma)
    weights = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    weights /= weights.sum()
    a = np.moveaxis(a, axis, 0)
    padded = np.concatenate([a[-reach:], a, a[:reach]] if wrap else [np.repeat(a[:1], reach, 0), a, np.repeat(a[-1:], reach, 0)])
    out = sum(w * padded[i: i + len(a)] for i, w in enumerate(weights))
    return np.moveaxis(out, 0, axis)


def make_turban(head, around=112, up=56):
    """A wrapped turban: down to the brows in front, over the tops of the ears, low at
    the nape, with its layers crossing in a peak above the forehead."""
    centre = head.centre
    bvh = head.head[0]
    eye = head.eye_z

    def rim_height(theta):  # theta: 0 at the front, pi at the back
        a = abs(theta)
        front, side, back = eye + 0.05, eye - 0.006, eye - 0.04
        if a < math.pi / 2:
            return front + 0.013 * max(0.0, 1 - a / 0.55) + (side - front) * ramp(0.45, math.pi / 2, a)
        return side + (back - side) * ramp(math.pi / 2, math.pi * 0.86, a)

    def ray(theta, elevation):
        flat = Vector((math.sin(theta), -math.cos(theta), 0.0))
        return (flat * math.cos(elevation) + Vector((0, 0, math.sin(elevation)))).normalized()

    def hit_at(d):
        return bvh.ray_cast(centre + d * 0.4, -d)[0]

    def rim_elevation(theta):
        """The elevation whose ray from the head's centre meets the head at the rim's height."""
        lo, hi = -1.2, 1.3
        for _ in range(22):
            mid = (lo + hi) / 2
            hit = hit_at(ray(theta, mid))
            if hit is None or hit.z > rim_height(theta):
                hi = mid
            else:
                lo = mid
        return (lo + hi) / 2

    thetas = [-math.pi + 2 * math.pi * i / around for i in range(around)]
    levels = [k / up for k in range(up)] + [1.0]
    direction = []
    under = np.zeros((len(levels), around))
    for i, theta in enumerate(thetas):
        base = rim_elevation(theta)
        for k, t in enumerate(levels):
            d = ray(theta, base + (math.pi / 2 - base) * t)
            hit = hit_at(d)
            under[k, i] = (hit - centre).length if hit is not None else 0.11
            direction.append(d)
    # What the cloth lies on: the head with its ears rounded over.
    widest = np.max([np.roll(under, n, 1) for n in range(-3, 4)], axis=0)
    widest = np.max([widest[np.clip(np.arange(len(levels)) + n, 0, len(levels) - 1)] for n in range(-2, 3)], axis=0)
    under = np.maximum(soften(soften(widest, 2.2, 1, True), 1.6, 0, False), under)

    def surface(i, k):
        """The point at angle i, k of the way from the rim to the crown."""
        theta, t = thetas[i], levels[k]
        d = direction[i * len(levels) + k]
        front = max(0.0, math.cos(theta)) ** 2
        # Cloth over hair: thin at the edge, full above it, fullest at the top and the front's peak.
        thick = 0.0045 + 0.021 * ramp(0.0, 0.28, t) + 0.016 * ramp(0.25, 0.85, t)
        thick += 0.017 * front * math.exp(-((t - 0.62) / 0.24) ** 2)
        # The layers: each one's lower edge stands proud of the one under it. In
        # front they climb to the middle, making the peak's two sides.
        slant = min(abs(theta), 1.9) / 1.9
        layer = t * 7.0 + slant * 2.3 + (0.35 if theta < 0 else 0.0)
        part = layer - math.floor(layer)
        fold = 0.0042 * (ramp(0.0, 0.16, part) - 0.75 * part) * (1 - ramp(0.82, 1.0, t)) * ramp(0.0, 0.07, t)
        return centre + d * (under[k, i] + thick + fold)

    verts, uvs, faces, binding = [], [], [], []

    def bind(p):
        _, _, ids, w = head.nearest(p, head.head)
        verts.append(tuple(p))
        binding.append((ids, w))

    for k in range(up):
        for i in range(around):
            bind(surface(i, k))
    crown = len(verts)
    bind(surface(around // 2, up))
    for k in range(up - 1):
        for i in range(around):
            a, b = k * around + i, k * around + (i + 1) % around
            faces.append((a, b, b + around, a + around))
            u0, u1, v0, v1 = i / around * 5, (i + 1) / around * 5, k / up * 2, (k + 1) / up * 2
            uvs += [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    last = (up - 1) * around
    for i in range(around):
        faces.append((last + i, last + (i + 1) % around, crown))
        uvs += [(i / around * 5, 1.96), ((i + 1) / around * 5, 1.96), ((i + 0.5) / around * 5, 2.0)]
    # The edge turns in to the head, so nothing shows under it.
    inner = len(verts)
    for i in range(around):
        bind(centre + direction[i * len(levels)] * (under[0, i] - 0.001))
    for i in range(around):
        a, b = inner + i, inner + (i + 1) % around
        faces.append((a, b, (i + 1) % around, i))
        u0, u1 = i / around * 5, (i + 1) / around * 5
        uvs += [(u0, 0.0), (u1, 0.0), (u1, 0.04), (u0, 0.04)]
    write_asset(head, "clothes", "autinerary_turban", verts, uvs, faces, binding, cloth())


# ---------------------------------------------------------------- the hijab

def outer_line(z, r):
    """The line a cloth takes pulled over points (z, r), z rising: straight across
    every hollow (the neck), touching only what sticks out."""
    hull = []
    for x, y in zip(z, r):
        while len(hull) > 1:
            (ax, ay), (bx, by) = hull[-2], hull[-1]
            if (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0:
                hull.pop()
            else:
                break
        hull.append((x, y))
    return np.interp(z, [h[0] for h in hull], [h[1] for h in hull])


def over_the_clothes(head):
    """The upper part of every outfit, to drape over: nothing may poke through."""
    verts, tris = [], []
    for _, _, srcs in C.OUTFITS:
        for src in srcs:
            _, path = find_mhclo(src)
            garment = add_piece(head.basemesh, path, "Clothes")
            P = coords(garment)
            for poly in garment.data.polygons:
                vs = list(poly.vertices)
                if all(P[v, 2] > head.eye_z - 0.45 and abs(P[v, 0]) < 0.25 for v in vs):
                    tris += [(len(verts) + vs[0], len(verts) + vs[k], len(verts) + vs[k + 1]) for k in range(1, len(vs) - 1)]
            verts += [Vector(p) for p in P]
            bpy.data.objects.remove(garment, do_unlink=True)
    return BVHTree.FromPolygons(verts, tris)


def make_hijab(head, around=120):
    """Covers the hair, ears, neck, shoulders and upper chest; the face shows in an
    oval from the hairline to under the chin. Built as rings from the crown down:
    in each direction the cloth is stretched over the head and shoulders, then
    softened, and kept off the body."""
    eye = head.eye_z
    axis_y = head.centre.y
    # What the cloth rests on: head, neck, trunk and the tops of the shoulders.
    trunk = head.tris[np.all(np.abs(head.H[head.tris][:, :, 0]) < 0.25, axis=1)]
    bvh = head._tree(trunk)[0]
    # What it moves with: close to the middle, so raising an arm doesn't drag it.
    neck_tree = head._tree(head.tris[np.all(np.abs(head.H[head.tris][:, :, 0]) < 0.13, axis=1)])
    chest_tree = head._tree(head.tris[np.all(np.abs(head.H[head.tris][:, :, 0]) < 0.165, axis=1)])

    def flat(theta):
        return Vector((math.sin(theta), -math.cos(theta), 0.0))

    clothes = over_the_clothes(head)

    def body_radius(theta, z, dressed=False):
        d = flat(theta)
        origin = Vector((0.0, axis_y, z))
        radius = 0.0
        for surface in (bvh, clothes) if dressed else (bvh,):
            hit = surface.ray_cast(origin + d * 0.6, -d)[0]
            if hit is not None:
                radius = max(radius, (hit - origin).dot(d))
        return radius

    face_mid, face_half, face_wide = eye - 0.018, 0.089, 0.93

    def opening(z):
        u = (z - face_mid) / face_half
        width = face_wide * math.sqrt(1 - u * u) if abs(u) < 1 else 0.0
        return width if width > 0.25 else 0.0  # a sliver of an opening reads as a fault

    hem_front, hem_side, hem_back = eye - 0.33, eye - 0.232, eye - 0.34

    def hem(theta):
        c = math.cos(theta)
        return hem_side + (hem_front - hem_side) * max(0.0, c) ** 2 + (hem_back - hem_side) * max(0.0, -c) ** 2

    top = head.top + 0.011
    low = min(hem_front, hem_back)
    levels, thetas = 88, 96
    zs = [top - (top - low) * k / (levels - 1) for k in range(levels)]
    body = np.zeros((levels, thetas))
    grid = np.zeros((levels, thetas))
    chin = eye - 0.102
    for j in range(thetas):
        theta = 2 * math.pi * j / thetas
        back = (1 - math.cos(theta)) / 2  # 0 front, 1 back: room for hair at the back
        front = math.cos(theta) > math.cos(face_wide)
        over = np.zeros(levels)
        for k, z in enumerate(zs):
            body[k, j] = body_radius(theta, z, dressed=z < chin)
            room = 0.008 + 0.004 * ramp(chin - 0.04, chin - 0.1, z) if z < chin else 0.008  # more over clothes
            over[k] = body[k, j] + room + 0.014 * back * ramp(eye - 0.1, eye + 0.02, z) if body[k, j] > 0 else 0.0
        for k, z in enumerate(zs):
            if top - z < 0.04:  # a rounded crown rather than a point
                over[k] = max(over[k], math.sqrt(max(0.0, 0.07 ** 2 - (0.07 - (top - z)) ** 2)))
        over[0] = 0.0
        over = np.minimum(over, 0.265)
        rising = zs[::-1]
        line = outer_line(rising, over[::-1])[::-1]
        if front:  # under the chin the cloth starts from the chin, not from the nose
            under = [k for k, z in enumerate(zs) if z <= chin]
            line[under] = outer_line([zs[k] for k in under][::-1], over[under][::-1])[::-1]
        for k, z in enumerate(zs):
            # Cloth hangs: below the widest point it closes in only gently.
            closes = 0.75 if front and z > eye - 0.16 else 0.12
            grid[k, j] = line[k] if k == 0 or z > eye else max(line[k], grid[k - 1, j] - closes * (zs[k - 1] - z))

    soft = soften(soften(grid, 3.5, 1, True), 2.0, 0, False)
    # Softening must not sink the cloth into the body.
    grid = np.maximum(soft, np.where(body > 0, body + 0.0065, 0))
    grid = np.maximum(soften(soften(grid, 1.2, 1, True), 0.8, 0, False), np.where(body > 0, body + 0.0055, 0))

    def point(theta, z):
        f = (theta % (2 * math.pi)) / (2 * math.pi) * thetas
        j = int(f)
        a = f - j
        k = min(levels - 2, max(0, int((top - z) / (top - low) * (levels - 1))))
        b = min(1.0, max(0.0, (zs[k] - z) / (zs[k] - zs[k + 1])))
        r = ((grid[k, j % thetas] * (1 - a) + grid[k, (j + 1) % thetas] * a) * (1 - b)
             + (grid[k + 1, j % thetas] * (1 - a) + grid[k + 1, (j + 1) % thetas] * a) * b)
        # Soft folds that deepen as the cloth falls.
        r += 0.0055 * (1 + math.sin(theta * 11 + 1.8 * math.sin(theta * 3))) * ramp(0.0, 0.16, eye - 0.11 - z)
        # Round the face it lies close; the drape starts a few centimetres out.
        away = math.atan2(math.sin(theta), math.cos(theta))
        near = min(math.hypot((abs(away) - opening(y)) * 0.09, z - y) for y in outline)
        if near < 0.05:
            skin = body_radius(theta, z)
            if skin > 0:
                r = min(r, skin + 0.0065 + (r - skin - 0.0065) * ramp(0.0, 0.05, near))
        return Vector((0.0, axis_y, z)) + flat(theta) * r

    outline = [face_mid + face_half * math.cos(math.pi * n / 80) * 0.999 for n in range(81)]
    verts, uvs, faces, binding = [], [], [], []

    def bind(p, tree):
        _, _, ids, w = head.nearest(p, tree)
        verts.append(tuple(p))
        binding.append((ids, w))
        return len(verts) - 1

    rings = []
    for k in range(1, levels):
        z = zs[k]
        gap = opening(z)
        ring = []
        for i in range(around + 1):
            if i == around and gap == 0:
                ring.append(ring[0])  # one seam vertex, so posing can't pull it open
                break
            theta = gap + (2 * math.pi - 2 * gap) * i / around
            zz = max(z, hem(theta))  # each column stops at its own hem
            ring.append(bind(point(theta, zz), neck_tree if zz > eye - 0.14 else chest_tree))
        rings.append(ring)
    apex = bind(Vector((0.0, axis_y, top + 0.004)), neck_tree)
    for i in range(around):
        faces.append((rings[0][i], apex, rings[0][i + 1]))
        uvs += [(i / around * 6, 0.02), ((i + 0.5) / around * 6, 0.0), ((i + 1) / around * 6, 0.02)]
    for k in range(len(rings) - 1):
        for i in range(around):
            a, b, c, d = rings[k][i], rings[k + 1][i], rings[k + 1][i + 1], rings[k][i + 1]
            if np.linalg.norm(np.array(verts[a]) - np.array(verts[b])) < 1e-6 and np.linalg.norm(np.array(verts[d]) - np.array(verts[c])) < 1e-6:
                continue  # past the hem
            faces.append((a, b, c, d))
            u0, u1, v0, v1 = i / around * 6, (i + 1) / around * 6, 0.02 + k / levels * 4, 0.02 + (k + 1) / levels * 4
            uvs += [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
    # A narrow band turning in round the face, so no gap shows at its edge.
    inner = {}
    for k, ring in enumerate(rings):
        if opening(zs[k + 1]) <= 0:
            continue
        for i in (0, around):
            loc, n, ids, w = head.nearest(Vector(verts[ring[i]]), head.head)
            inner[(k, i)] = len(verts)
            verts.append(tuple(loc + n * 0.002))
            binding.append((ids, w))
    for k in range(len(rings) - 1):
        for i in (0, around):
            if (k, i) in inner and (k + 1, i) in inner:
                a, b = rings[k][i], rings[k + 1][i]
                quad = (a, inner[(k, i)], inner[(k + 1, i)], b)
                faces.append(quad if i == 0 else tuple(reversed(quad)))
                uvs += [(0.0, k / levels), (0.05, k / levels), (0.05, (k + 1) / levels), (0.0, (k + 1) / levels)]
    # A ring with no opening meets one with: round that edge off, over the
    # forehead and under the chin, or a point of skin shows.
    for k in range(len(rings) - 1):
        for closed, open_, top_edge in ((k, k + 1, True), (k + 1, k, False)):
            if opening(zs[closed + 1]) > 0 or opening(zs[open_ + 1]) <= 0:
                continue
            z = zs[open_ + 1]
            gap, seam, v = opening(z), rings[closed][0], closed / levels
            between = [bind(point(gap * (1 - n / 4), z), neck_tree) for n in range(1, 8)]
            arc = [rings[open_][0]] + between + [rings[open_][-1]]  # from +gap round to -gap
            back = [inner[(open_, 0)]]
            for p in between:
                loc, n, ids, w = head.nearest(Vector(verts[p]), head.head)
                back.append(len(verts))
                verts.append(tuple(loc + n * 0.002))
                binding.append((ids, w))
            back.append(inner[(open_, around)])
            for n in range(8):
                faces.append((seam, arc[n + 1], arc[n]) if top_edge else (arc[n + 1], seam, arc[n]))
                uvs += [(0.0, v), (0.1, v), (0.2, v)]
                faces.append((arc[n], back[n], back[n + 1], arc[n + 1]) if top_edge else (arc[n + 1], back[n + 1], back[n], arc[n]))
                uvs += [(0.0, v), (0.05, v), (0.05, v + 0.01), (0.0, v + 0.01)]
    write_asset(head, "clothes", "autinerary_hijab", verts, uvs, faces, binding, cloth())


def main():
    head = Head()
    make_locs(head)
    make_turban(head)
    make_hijab(head)
    with open(os.path.join(USER, "packs", "autinerary_headwear.json"), "w") as f:
        json.dump({
            "autinerary_locs": {"author": "Autinerary", "license": "own"},
            "autinerary_turban": {"author": "Autinerary", "license": "own"},
            "autinerary_hijab": {"author": "Autinerary", "license": "own"},
        }, f, indent=1)


main()
