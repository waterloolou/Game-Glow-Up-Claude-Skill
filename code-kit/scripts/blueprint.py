#!/usr/bin/env python3
"""Measure a picture, plan in numbers, build, then let numbers judge the result.

  python blueprint.py measure side.png --long 62            what the picture really says, in cm, and whether it can be trusted
  python blueprint.py trace side.png --color "#8a4b2a"      outline of one colored area, ready to paste into parts.json
  python blueprint.py check parts.json                      floating parts and wrong totals, before anything is modelled
  python blueprint.py draw parts.json plan.png --side side.png --front front.png      the plan laid over the pictures
  blender -b -P blueprint.py -- build parts.json out.blend [--parts folder]           builds it; folder/NAME.py replaces a plain part
  blender -b -P blueprint.py -- judge out.blend parts.json --side side.png            gaps, sizes, outline: where it is off and by how much
  python blueprint.py compare mine.png side.png --size 62,34 the same outline check for two flat pictures, such as a Three.js silhouette
(with the bpy package, plain `python blueprint.py build ...` works too)

parts.json, all in cm. x: left to right. y: front (0) to back. z: floor (0) up. Side pictures have the front on the LEFT.
{"name": "lantern", "size": [18, 18, 34], "parts": [
  {"name": "base", "from": [0,0,0], "to": [18,18,3], "shape": "cylinder", "axis": "z", "color": "#444444", "material": "metal"},
  {"name": "glass", "on": "base", "from": [3,3,3], "to": [15,15,24], "shape": "cylinder", "axis": "z"},
  {"name": "foot", "on": "base", "mirror": true, ...},                    the same again on the other side
  {"name": "grip", "on": "glass", "from": [..], "to": [..], "outline": [[y,z], ...]} ]}      side outline, as wide as from/to in x
shape: box, cylinder, ball, cone, tube (a ring: "wall" cm thick) or an outline. "round": edge rounding in cm.
Needs numpy, Pillow, scipy. MIT licence.
"""

import argparse, json, math, sys
from pathlib import Path
import numpy as np

VIEWS = {"side": (1, 2), "front": (0, 2), "top": (0, 1)}


# ---- pictures ------------------------------------------------------------
def outline_of(path, flip=False):
    """True where the object is. Uses transparency, or whatever differs from the border color."""
    from PIL import Image
    from scipy import ndimage as nd

    im = Image.open(path).convert("RGBA")
    im.thumbnail((1600, 1600))
    A = np.asarray(im).astype(float)
    if A[..., 3].min() < 40:
        m = A[..., 3] > 127
    else:
        edge = np.concatenate([A[0], A[-1], A[:, 0], A[:, -1]])[:, :3]
        m = abs(A[..., :3] - np.median(edge, 0)).max(-1) > 22
    m = nd.binary_opening(m, iterations=1)
    lab, n = nd.label(m)
    if not n:
        sys.exit(f"{path}: nothing found. Use a plain background")
    big = nd.sum(m, lab, range(1, n + 1))
    m = np.isin(lab, 1 + np.flatnonzero(big > big.max() * 0.01))
    return (m[:, ::-1] if flip else m), A[..., :3]


def crop(m):
    r, c = np.flatnonzero(m.any(1)), np.flatnonzero(m.any(0))
    return m[r[0] : r[-1] + 1, c[0] : c[-1] + 1], (c[0], r[0])


def profile(m, n=12):
    """Lowest and highest point at n places along the length, as shares of the whole."""
    m, _ = crop(m)
    h, w = m.shape
    out = []
    for i in range(n):
        c = m[:, min(w - 1, int((i + 0.5) * w / n))]
        k = np.flatnonzero(c)
        out.append((1 - (k[-1] + 1) / h, 1 - k[0] / h, c.mean()) if len(k) else (0, 0, 0))
    return np.array(out)


def measure(path, long=None):
    m, rgb = outline_of(path)
    c, (x0, y0) = crop(m)
    h, w = c.shape
    warn = []
    k = (long or 100) / w
    unit = "cm" if long else "% of the length"
    if x0 == 0 or y0 == 0 or x0 + w >= m.shape[1] or y0 + h >= m.shape[0]:
        warn.append("it touches the edge of the picture, so part of it may be cut off")
    if max(w, h) < 300:
        warn.append("small picture: measurements are only good to about " + f"{100 / max(w, h):.1f}%")
    near = rgb[m]
    grad = np.ptp(np.percentile(near, [5, 95], 0), 0).max()
    low = c[-max(2, h // 50) :].any(0)
    idx = np.flatnonzero(low)
    soft = (abs(rgb - np.median(np.concatenate([rgb[0], rgb[-1]]), 0)).max(-1) > 6) & ~m
    if soft.mean() > 0.03:
        warn.append(
            "a soft shadow or a busy background: ask for a plain white one, or the outline will be too big"
        )
    print(f"{path}: {w * k:.1f} long, {h * k:.1f} high ({unit}); fills {c.mean():.0%} of its box")
    P = profile(m)
    print(
        "along the length:",
        "  ".join(
            f"{(i + .5) / 12 * w * k:.0f}: {a * h * k:.1f} to {b * h * k:.1f}"
            for i, (a, b, _) in enumerate(P)
        ),
    )
    print("touches the floor from", ", ".join(f"{a * k:.1f} to {b * k:.1f}" for a, b in _runs(low)))
    for s in warn:
        print("CAREFUL:", s)
    print(
        "A picture with perspective cannot be measured. Circles must look round and far parts must not shrink."
    )
    return dict(length=w * k, height=h * k, fill=float(c.mean()), warnings=warn)


def _runs(b):
    d = np.flatnonzero(np.diff(np.r_[0, b.astype(int), 0]))
    return list(zip(d[::2], d[1::2]))


def _simplify(p, tol):
    if len(p) < 3:
        return p
    a, b = p[0], p[-1]
    d = b - a
    q = p - a
    L = np.hypot(*d)
    far = abs(d[0] * q[:, 1] - d[1] * q[:, 0]) / L if L > 1e-9 else np.hypot(*q.T)
    i = int(far.argmax())
    return (
        np.vstack([_simplify(p[: i + 1], tol)[:-1], _simplify(p[i:], tol)])
        if far[i] > tol
        else np.array([a, b])
    )


def trace(path, color, size, tol=0.6, near=40):
    """Outline of the biggest area of one color, in cm, using the whole object as the ruler. size: (along, high)."""
    from scipy import ndimage as nd

    m, rgb = outline_of(path)
    c, (x0, y0) = crop(m)
    h, w = c.shape
    t = np.array([int(color[i : i + 2], 16) for i in (1, 3, 5)])
    a = (abs(rgb - t).max(-1) < near) & m
    lab, n = nd.label(nd.binary_opening(a))
    if not n:
        sys.exit(f"no area near {color}")
    a = nd.binary_fill_holes(lab == 1 + np.argmax(nd.sum(a, lab, range(1, n + 1))))
    a = np.pad(a, 1)
    ys, xs = np.nonzero(a)
    y, x = ys[0], xs[ys == ys[0]][0]
    start = (y, x)
    pts = [(x, y)]
    N = [(0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)]
    d = 0
    for _ in range(a.size):
        for k in range(8):
            e = (d + 6 + k) % 8
            v, u = y + N[e][0], x + N[e][1]
            if a[v, u]:
                y, x, d = v, u, e
                break
        pts.append((x, y))
        if (y, x) == start and len(pts) > 3:
            break
    p = np.array(pts, float)
    k = int(np.hypot(*(p - p[0]).T).argmax())
    p = np.vstack([_simplify(p[: k + 1], tol * w / 100)[:-1], _simplify(p[k:], tol * w / 100)[:-1]])
    return [
        [round((u - 1 + 0.5 - x0) / w * size[0], 2), round((1 - (v - 1 + 0.5 - y0) / h) * size[1], 2)]
        for u, v in p
    ]


# ---- the plan ------------------------------------------------------------
def load(path):
    d = json.loads(Path(path).read_text())
    out = []
    for p in d["parts"]:
        out.append(p)
        if p.get("mirror"):
            W = d["size"][0]
            q = json.loads(json.dumps(p))
            q["name"] += " right"
            q["from"][0], q["to"][0] = W - p["to"][0], W - p["from"][0]
            q["flip"] = True
            out.append(q)
    return d, out


def check(path):
    d, P = load(path)
    bad, look = [], []
    by = {p["name"]: p for p in P}
    W = np.array(d["size"], float)
    if len(by) != len(P):
        bad.append("two parts share a name")
    if not [p for p in P if not p.get("on")]:
        bad.append('no first part. One part must have no "on"')
    for p in P:
        n = p["name"]
        a, b = np.array(p["from"], float), np.array(p["to"], float)
        if (b <= a).any():
            bad.append(f'{n}: "to" must be larger than "from" in every direction')
            continue
        if (a < -0.05).any() or (b > W + 0.05).any():
            bad.append(f"{n}: sticks out of the total size by {max((-a).max(), (b - W).max()):.1f} cm")
        if "outline" in p:
            o = np.array(p["outline"], float)
            off = max(abs(o.min(0) - a[1:]).max(), abs(o.max(0) - b[1:]).max())
            if off > 0.3:
                bad.append(f"{n}: its outline and its from/to disagree by {off:.1f} cm")
        if p.get("on"):
            q = by.get(p["on"] + (" right" if p.get("flip") and p["on"] + " right" in by else ""))
            if not q:
                bad.append(f"{n}: sits on \"{p['on']}\", which does not exist")
                continue
            gap = np.maximum(np.maximum(a - np.array(q["to"], float), np.array(q["from"], float) - b), 0)
            if gap.max() > 0.01:
                bad.append(
                    f"{n}: floats {np.linalg.norm(gap):.1f} cm away from {q['name']} ({', '.join(f'{v:.1f} in {c}' for c, v in zip('xyz', gap) if v > .01)})"
                )
        seen, r = set(), p
        while r.get("on") in by and r["name"] not in seen:
            seen.add(r["name"])
            r = by[r["on"]]
        if r["name"] in seen:
            bad.append(f"{n}: the parts hold each other in a circle")
    roots = [p["name"] for p in P if not p.get("on")]
    if len(roots) > 1:
        bad.append("more than one part is held by nothing: " + ", ".join(roots))
    if P and not bad:
        lo = np.min([p["from"] for p in P], 0)
        hi = np.max([p["to"] for p in P], 0)
        for c, a, b, w in zip("xyz", lo, hi, W):
            if abs(a) > 0.2 or abs(b - w) > 0.2:
                bad.append(f"in {c} the parts reach from {a:g} to {b:g}, but the size says 0 to {w:g}")
        if len({p.get("color") for p in P}) > 5:
            look.append("more than five colors: fewer usually looks better")
        if all(p.get("shape", "box") in ("box", "cylinder") and "outline" not in p for p in P) and len(P) > 3:
            look.append("only boxes and pipes. Trace at least the parts that make the shape recognisable")
    return bad, look


def _shape2d(p, view):
    i, j = VIEWS[view]
    a, b = p["from"], p["to"]
    if view == "side" and "outline" in p:
        return "poly", [tuple(q) for q in p["outline"]]
    s, ax = p.get("shape", "box"), "xyz".index(p.get("axis", "z"))
    flat = ax not in (i, j)
    if s == "ball" or (s in ("cylinder", "tube") and flat) or (s == "cone" and flat):
        return "oval", (a[i], a[j], b[i], b[j])
    if s == "cone":
        t = p.get("tip", 0)
        m = (a[i] + b[i]) / 2
        if ax == j:
            r = (b[i] - a[i]) / 2
            return "poly", [(a[i], a[j]), (b[i], a[j]), (m + r * t, b[j]), (m - r * t, b[j])]
    return "box", (a[i], a[j], b[i], b[j])


def plan_mask(P, view, size, px=900):
    from PIL import Image, ImageDraw

    i, j = VIEWS[view]
    k = px / max(size[i], size[j])
    H = round(size[j] * k)
    im = Image.new("1", (round(size[i] * k) + 1, H + 1))
    d = ImageDraw.Draw(im)
    for p in P:
        _paint(d, p, view, lambda u, v: (u * k, H - v * k), fill=1)
    return np.asarray(im)


def _paint(d, p, view, T, **kw):
    kind, v = _shape2d(p, view)
    if kind == "poly":
        d.polygon([T(*q) for q in v], **kw)
        return
    (a, b), (c, e) = T(v[0], v[3]), T(v[2], v[1])
    getattr(d, "ellipse" if kind == "oval" else "rectangle")([a, b, c, e], **kw)


def draw(path, dest, pics):
    """The plan over each picture. Wrong numbers show here, where a fix costs one line."""
    from PIL import Image, ImageDraw, ImageFont

    d, P = load(path)
    S = d["size"]
    tiles = []
    font = ImageFont.load_default(15)
    for view, (i, j) in VIEWS.items():
        k = 560 / max(S[i], S[j])
        pad = 46
        W, H = round(S[i] * k) + pad * 2, round(S[j] * k) + pad * 2 + 20
        im = Image.new("RGB", (W, H), "white")
        T = lambda u, v: (pad + u * k, H - pad - v * k)
        note = ""
        if pics.get(view):
            m, rgb = outline_of(pics[view])
            c, (x0, y0) = crop(m)
            h, w = c.shape
            ref = Image.fromarray(rgb[y0 : y0 + h, x0 : x0 + w].astype("u1")).resize(
                (max(1, round(S[i] * k)), max(1, round(S[j] * k)))
            )
            im.paste(
                Image.blend(ref, Image.new("RGB", ref.size, "white"), 0.45), tuple(map(round, T(0, S[j])))
            )
            r = score(plan_mask(P, view, S), m, (S[i], S[j]))
            note = f"  {r['match']:.0%} match"
            [print(view + ":", s) for s in r["worst"]]
            if abs(w / h - S[i] / S[j]) > 0.04 * w / h:
                print(
                    f"{view}: the picture is {w / h:.2f} times as long as it is high, the plan says {S[i] / S[j]:.2f}"
                )
        a = ImageDraw.Draw(im, "RGBA")
        hue = [(214, 76, 50), (30, 110, 190), (40, 140, 80), (190, 120, 10), (130, 70, 170), (20, 140, 150)]
        for n, p in enumerate(P):
            _paint(a, p, view, T, fill=hue[n % 6] + (28,), outline=hue[n % 6] + (255,))
        for n, p in enumerate(P):
            if not p.get("flip"):
                a.text(
                    T((p["from"][i] + p["to"][i]) / 2, (p["from"][j] + p["to"][j]) / 2),
                    str(n + 1),
                    fill="black",
                    font=font,
                    anchor="mm",
                    stroke_width=3,
                    stroke_fill="white",
                )
        a.text((8, 6), f"{view}  {S[i]:g} x {S[j]:g} cm{note}", fill="black", font=font)
        tiles.append(im)
    key = [f"{n + 1} {p['name']}" for n, p in enumerate(P) if not p.get("flip")]
    W = sum(t.width for t in tiles) + 220
    out = Image.new("RGB", (W, max(max(t.height for t in tiles), 30 + 20 * len(key))), "white")
    x = 0
    for t in tiles:
        out.paste(t, (x, 0))
        x += t.width
    [ImageDraw.Draw(out).text((x + 10, 10 + 20 * n), s, fill="black", font=font) for n, s in enumerate(key)]
    out.save(dest)
    print("wrote", dest)


def score(mine, ref, cm=None):
    """Compare two outlines of the same view. Says where, which way and how much, not just a mark."""
    from PIL import Image

    a, b = crop(mine)[0], crop(ref)[0]
    n = 400
    h = max(40, round(n * b.shape[0] / b.shape[1]))
    R = lambda m: np.asarray(Image.fromarray(m).resize((n, h), 0))
    A, B = R(a), R(b)
    match = (A & B).sum() / max(1, (A | B).sum())
    pa, pb = profile(A, 24), profile(B, 24)
    L, H = cm or (100, 100)
    u = "cm" if cm else "%"
    faults = []
    for k in range(24):
        for side, name in ((0, "bottom"), (1, "top")):
            e = (pa[k][side] - pb[k][side]) * H
            if abs(e) > 0.025 * H:
                faults.append(
                    (
                        abs(e),
                        (k + 0.5) / 24 * L,
                        f"at {(k + .5) / 24 * L:.0f} {u} from the left, the {name} edge is {abs(e):.1f} {u} too {'high' if e > 0 else 'low'}",
                    )
                )
    if abs(a.shape[1] / a.shape[0] / (b.shape[1] / b.shape[0]) - 1) > 0.03:
        faults.append(
            (
                99,
                0,
                f"the whole is {abs(a.shape[1] / a.shape[0] / (b.shape[1] / b.shape[0]) - 1):.0%} too {'long' if a.shape[1] / a.shape[0] > b.shape[1] / b.shape[0] else 'short'} for its height",
            )
        )
    fill = A.mean() / B.mean()
    worst = []
    for e in sorted(faults, reverse=True):
        if all(abs(e[1] - w[1]) > L * 0.1 or "whole" in w[2] + e[2] for w in worst):
            worst.append(e)
    if not 0.92 < fill < 1.08:
        worst.append(
            (
                0,
                0,
                f"it looks {'heavier' if fill > 1 else 'thinner'} than the picture: {fill:.2f} times as much filled",
            )
        )
    return dict(match=float(match), fill=float(fill), worst=[w[2] for w in worst[:5]])


# ---- Blender -------------------------------------------------------------
def build(path, dest, folder=None):
    import bpy, importlib.util, warnings

    warnings.filterwarnings("ignore", category=DeprecationWarning)
    d, P = load(path)
    bad, _ = check(path)
    if bad:
        sys.exit("Fix the plan first:\n  " + "\n  ".join(bad))
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    W = np.array(d["size"], float)
    made, own = {}, []
    for p in P:
        a, b = np.array(p["from"], float), np.array(p["to"], float)
        mid = (a + b) / 2
        s = b - a
        name = p["name"][:-6] if p.get("flip") else p["name"]
        f = Path(folder or "-") / f"{name.replace(' ', '_')}.py"
        if f.exists():
            spec = importlib.util.spec_from_file_location("part", f)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            o = mod.build(p, d)
            own.append(p["name"])  # returns an object in cm, in the same places as the plan
            if p.get("flip"):
                o.scale.x = -1
                o.location.x = W[0] - o.location.x
        else:
            o = _plain(bpy, p, mid, s)
        o.name = p["name"]
        made[o.name] = o
        if p.get("color") and not o.data.materials:
            key = f"{p.get('material', 'plain')} {p['color']}"
            m = bpy.data.materials.get(key) or bpy.data.materials.new(key)
            m.use_nodes = True
            I = m.node_tree.nodes["Principled BSDF"].inputs
            I[0].default_value = tuple((int(p["color"][i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)) + (
                1,
            )
            I["Metallic"].default_value = p.get("material") == "metal"
            I["Roughness"].default_value = {"metal": 0.35, "glass": 0.05, "rubber": 0.7}.get(
                p.get("material"), 0.55
            )
            o.data.materials.append(m)
    bpy.context.view_layer.update()
    from mathutils import Matrix, Vector

    T = Matrix.Scale(0.01, 4) @ Matrix.Translation(
        Vector((-W[0] / 2, -W[1] / 2, 0))
    )  # cm to metres, standing on the floor, middle at zero
    for p in P:  # pivot at the middle of the part, then hang it on its parent
        o = made[p["name"]]
        w = T @ o.matrix_world
        o.data.transform(w)
        if w.determinant() < 0:
            o.data.flip_normals()
        c = T @ Vector((np.array(p["from"]) + np.array(p["to"])) / 2)
        c = T @ Vector(p["pivot"]) if p.get("pivot") else c
        o.data.transform(Matrix.Translation(-c))
        o.matrix_world = Matrix.Translation(c)
    for p in P:
        if p.get("on"):
            q = made[p["on"] + (" right" if p.get("flip") and p["on"] + " right" in made else "")]
            o = made[p["name"]]
            w = o.matrix_world.copy()
            o.parent = q
            bpy.context.view_layer.update()
            o.matrix_world = w
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(dest).resolve()))
    print(f"built {len(P)} parts, {len(own)} finished by hand ({', '.join(own) or 'none'}), rest plain")


def _plain(bpy, p, mid, s):
    import bmesh
    from mathutils import Matrix, Vector

    bm = bmesh.new()
    sh, ax = p.get("shape", "box"), "xyz".index(p.get("axis", "z"))
    turn = (Matrix.Rotation(math.pi / 2, 4, "Y"), Matrix.Rotation(-math.pi / 2, 4, "X"), Matrix())[ax]
    if "outline" in p:
        V = [bm.verts.new((p["from"][0], y, z)) for y, z in p["outline"]]
        f = bm.faces.new(V)
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(
            bm, verts=[v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(s[0], 0, 0)
        )
    else:
        if sh == "box":
            bmesh.ops.create_cube(bm, size=1)
        elif sh == "ball":
            bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=0.5)
        elif sh == "tube":
            n = 40
            l = [s[i] for i in range(3) if i != ax]
            w = p.get("wall", min(l) * 0.1) / min(l)
            R = [
                [
                    bm.verts.new((r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z))
                    for k in range(n)
                ]
                for r, z in ((0.5, -0.5), (0.5, 0.5), (0.5 - w, 0.5), (0.5 - w, -0.5))
            ]
            for a, b in zip(R, R[1:] + R[:1]):
                [bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])) for k in range(n)]
            bm.transform(turn)
        else:
            bmesh.ops.create_cone(
                bm,
                cap_ends=True,
                segments=40,
                radius1=0.5,
                radius2=0.5 if sh == "cylinder" else 0.5 * p.get("tip", 0),
                depth=1,
            )
            bm.transform(turn)
        bm.transform(Matrix.Translation(Vector(mid)) @ Matrix.Diagonal((*map(float, s), 1)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    r = p.get("round", min(s) * 0.06)
    if r:
        e = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(35)]
        if e:
            bmesh.ops.bevel(
                bm,
                geom=e,
                offset=min(r, min(s) * 0.24),
                segments=3,
                affect="EDGES",
                profile=0.5,
                clamp_overlap=True,
            )
    me = bpy.data.meshes.new(p["name"])
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o = bpy.data.objects.new(p["name"], me)
    bpy.context.scene.collection.objects.link(o)
    me.set_sharp_from_angle(angle=math.radians(40))
    return o


def _solid_mask(objs, view, lo, hi, px=700):
    """Flat outline of the real model, drawn from its triangles. No lights or camera to get wrong."""
    import bpy
    from PIL import Image, ImageDraw

    i, j = VIEWS[view]
    k = px / max(hi[i] - lo[i], hi[j] - lo[j])
    H = round((hi[j] - lo[j]) * k)
    im = Image.new("1", (round((hi[i] - lo[i]) * k) + 1, H + 1))
    d = ImageDraw.Draw(im)
    for V, F in objs:
        q = np.stack([(V[:, i] - lo[i]) * k, H - (V[:, j] - lo[j]) * k], 1)
        for f in F:
            d.polygon([tuple(q[v]) for v in f], fill=1)
    return np.asarray(im)


def judge(blend, path, pics, log=None):
    import bpy
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector

    if str(blend).endswith(".blend"):
        bpy.ops.wm.open_mainfile(filepath=str(Path(blend).resolve()))
    else:
        [bpy.data.objects.remove(o) for o in list(bpy.data.objects)]
        bpy.ops.import_scene.gltf(filepath=str(blend))
    d, P = load(path)
    W = np.array(d["size"], float)
    dg = bpy.context.evaluated_depsgraph_get()
    M, bad = {}, []
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        e = o.evaluated_get(dg)
        m = e.to_mesh()
        m.calc_loop_triangles()
        V = np.array([e.matrix_world @ v.co for v in m.vertices]) * 100
        V[:, 0] += W[0] / 2
        V[:, 1] += W[1] / 2
        M[o.name] = (V, np.array([t.vertices[:] for t in m.loop_triangles]))
        e.to_mesh_clear()
    tris = sum(len(f) for _, f in M.values())
    for p in P:
        if p["name"] not in M:
            bad.append(f"{p['name']} is missing")
            continue
        V, F = M[p["name"]]
        off = np.r_[V.min(0) - p["from"], V.max(0) - p["to"]]
        k = int(abs(off).argmax())
        if abs(off[k]) > max(0.3, 0.02 * max(W)):
            bad.append(
                f"{p['name']}: reaches {abs(off[k]):.1f} cm {'past' if (off[k] > 0) == (k > 2) else 'short of'} the plan at its {['left', 'front', 'bottom', 'right', 'back', 'top'][k]}"
            )
        q = p.get("on") and (p["on"] + (" right" if p.get("flip") and p["on"] + " right" in M else ""))
        if q in M:
            a, b = (
                BVHTree.FromPolygons([Vector(v) for v in M[n][0]], [tuple(map(int, f)) for f in M[n][1]])
                for n in (p["name"], q)
            )
            if not a.overlap(b):
                gap = min(
                    min(b.find_nearest(Vector(v))[3] for v in V[:: max(1, len(V) // 1500)]),
                    min(a.find_nearest(Vector(v))[3] for v in M[q][0][:: max(1, len(M[q][0]) // 1500)]),
                )
                inside = (V.min(0) > M[q][0].min(0)).all() and (V.max(0) < M[q][0].max(0)).all()
                if gap > 0.05 and not inside:
                    bad.append(f"{p['name']} floats {gap * 10:.1f} mm from {q}")
    lo = np.min([v.min(0) for v, _ in M.values()], 0)
    hi = np.max([v.max(0) for v, _ in M.values()], 0)
    marks = {}
    print(
        "size",
        " x ".join(f"{v:.1f}" for v in hi - lo),
        "cm, plan",
        " x ".join(f"{v:g}" for v in W),
        f"| {tris} triangles",
    )
    if d.get("triangles") and tris > d["triangles"]:
        bad.append(f"{tris} triangles, the limit is {d['triangles']}")
    for view, pic in pics.items():
        if pic:
            i, j = VIEWS[view]
            r = score(_solid_mask(M.values(), view, lo, hi), outline_of(pic)[0], (W[i], W[j]))
            marks[view] = round(r["match"], 3)
            print(f"{view}: {r['match']:.0%} match")
            bad += [f"{view}: {s}" for s in r["worst"]]
    for s in bad[:5]:
        print("FIX ", s)
    if len(bad) > 5:
        print(f"and {len(bad) - 5} smaller ones. Fix these five first")
    f = Path(log or Path(path).with_suffix(".rounds.json"))
    H = json.loads(f.read_text()) if f.exists() else []
    H.append(dict(faults=len(bad), **marks))
    f.write_text(json.dumps(H))
    best = lambda h: (-h["faults"], sum(v for k, v in h.items() if k != "faults"))
    if not bad:
        print("ok")
    elif len(H) >= 3 and best(H[-1]) <= best(H[-2]):
        print(
            f"Round {len(H)} is no better than the last. STOP and show the user, or change the plan instead of the model"
        )
    return bad


if __name__ == "__main__":
    A = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("do", choices=["measure", "trace", "check", "draw", "build", "judge", "compare"])
    p.add_argument("file")
    p.add_argument("out", nargs="?")
    for v in (*VIEWS, "color", "parts"):
        p.add_argument("--" + v)
    p.add_argument("--long", type=float)
    p.add_argument("--size", help="trace: length,height of the whole in cm")
    o = p.parse_args(A)
    pics = {v: getattr(o, v) for v in VIEWS}
    if o.do == "measure":
        measure(o.file, o.long)
    elif o.do == "trace":
        print(
            json.dumps(
                trace(
                    o.file,
                    o.color or sys.exit("give --color"),
                    [float(v) for v in (o.size or sys.exit("give --size length,height")).split(",")],
                )
            )
        )
    elif o.do == "check":
        bad, look = check(o.file)
        [print("FIX ", s) for s in bad]
        [print("LOOK", s) for s in look]
        print("ok" if not bad else f"{len(bad)} to fix before modelling")
        sys.exit(bool(bad))
    elif o.do == "compare":
        r = score(
            outline_of(o.file)[0],
            outline_of(o.out)[0],
            [float(v) for v in o.size.split(",")] if o.size else None,
        )
        print(f"{r['match']:.0%} match")
        [print("FIX ", s) for s in r["worst"]]
        sys.exit(bool(r["worst"]))
    elif o.do == "draw":
        draw(o.file, o.out or "plan.png", pics)
    elif o.do == "build":
        build(o.file, o.out or "model.blend", o.parts)
    else:
        sys.exit(bool(judge(o.file, o.out or sys.exit("give parts.json"), pics)))
