"""Builds a whole action shot in Blender from a baked combo: toon character, shape-changing energy weapon, trails, bursts, lock-on camera, EEVEE with bloom.

  node bake-combo.mjs combo.json baked.json --fps 60
  blender -b -P action_scene.py -- baked.json out.blend [--model hero.glb] [--color "#d94be0"] [--size 1920x1080] [--no-toon] [--frames folder] [--still 120 picture.png]

--model takes glb, gltf, vrm, fbx or blend with a rigged person (Mixamo, VRoid, Unreal or Rigify names). Without it a jointed figure stands in.
The weapon is parented to the right hand and its shapes are shape keys, so both can be edited by hand afterwards. Blender 5. MIT licence.
"""

import argparse, json, math, random, re, shutil, sys, tempfile, warnings
from pathlib import Path
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector as V

warnings.filterwarnings("ignore", category=DeprecationWarning)
C = lambda v: V((v[0], -v[2], v[1]))  # combo space (left, up, forward) to Blender (left, back, up)
B = lambda v: C((-v[0], v[1], v[2]))  # a combo direction [right, up, forward]
ax = lambda a, t: Quaternion(C(a), t)
rgb = lambda h: tuple((int(h[i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))
NAMES = {
    "hips": ["hips", "pelvis", "jbipchips"],
    "spine": ["spine", "spine01", "jbipcspine"],
    "chest": [
        "spine2",
        "upperchest",
        "spine03",
        "jbipcupperchest",
        "chest",
        "jbipcchest",
        "spine1",
        "spine02",
    ],
    "neck": ["neck", "neck01", "jbipcneck"],
    "head": ["head", "jbipchead"],
    "arm": ["{s}arm", "upperarm{i}", "{s}upperarm", "jbip{i}upperarm"],
    "fore": ["{s}forearm", "lowerarm{i}", "{s}lowerarm", "jbip{i}lowerarm", "forearm{i}"],
    "hand": ["{s}hand", "hand{i}", "jbip{i}hand"],
    "leg": ["{s}upleg", "thigh{i}", "{s}upperleg", "jbip{i}upperleg"],
    "shin": ["{s}leg", "calf{i}", "{s}lowerleg", "shin{i}", "jbip{i}lowerleg"],
    "foot": ["{s}foot", "foot{i}", "jbip{i}foot"],
}


def find(arm):
    clean = {
        re.sub(r"^mixamorig\d*", "", b.name.lower().split(":")[-1]).translate(
            str.maketrans("", "", " ._-")
        ): b.name
        for b in arm.data.bones
    }
    out, miss = {}, []
    for k, L in NAMES.items():
        for suf, s, i in ((("R", "right", "r"), ("L", "left", "l")) if "{" in L[0] else (("", "", ""),)):
            hit = next((clean[n.format(s=s, i=i)] for n in L if n.format(s=s, i=i) in clean), None)
            if hit:
                out[k + suf] = hit
            elif k not in ("spine", "chest", "neck"):
                miss.append(k + suf)
    if miss:
        sys.exit(
            "Bones not found: "
            + ", ".join(miss)
            + ". Rename them in Blender to Mixamo names, such as RightArm"
        )
    if out.get("chest") == out.get("spine"):
        del out["chest"]
    return out


def mat(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    o = t.nodes.new("ShaderNodeOutputMaterial")
    t.links.new(build(t, lambda n, **k: _node(t, n, **k)), o.inputs[0])
    return m


def _node(t, n, **k):
    x = t.nodes.new("ShaderNode" + n)
    for a, v in k.items():
        if a.startswith("i_"):
            s = x.inputs[int(a[2:])] if a[2:].isdigit() else x.inputs[a[2:].replace("_", " ")]
            if hasattr(v, "is_output"):
                t.links.new(v, s)
            else:
                s.default_value = v
        else:
            setattr(x, a, v)
    return x


def math_(N, op, a, b=0, c=0):
    return N("Math", operation=op, i_0=a, i_1=b, i_2=c).outputs[0]


def figure(tall=1.7):
    k = tall / 1.7
    A = bpy.data.armatures.new("Figure")
    arm = bpy.data.objects.new("Figure", A)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    E = {}

    def b(n, p, h, t):
        e = A.edit_bones.new("mixamorig:" + n)
        e.head = V(h) * k
        e.tail = V(t) * k
        e.parent = E.get(p)
        E[n] = e

    b("Hips", "", (0, 0, 0.94), (0, 0, 1.06))
    b("Spine", "Hips", (0, 0, 1.06), (0, 0, 1.24))
    b("Spine2", "Spine", (0, 0, 1.24), (0, 0, 1.46))
    b("Neck", "Spine2", (0, 0, 1.46), (0, 0, 1.55))
    b("Head", "Neck", (0, 0, 1.55), (0, 0, 1.75))
    for s, x in (("Right", -1), ("Left", 1)):
        b(s + "Arm", "Spine2", (x * 0.19, 0, 1.4), (x * 0.46, 0, 1.4))
        b(s + "ForeArm", s + "Arm", (x * 0.46, 0, 1.4), (x * 0.71, 0, 1.4))
        b(s + "Hand", s + "ForeArm", (x * 0.71, 0, 1.4), (x * 0.82, 0, 1.4))
        b(s + "UpLeg", "Hips", (x * 0.095, 0, 0.89), (x * 0.095, 0, 0.47))
        b(s + "Leg", s + "UpLeg", (x * 0.095, 0, 0.47), (x * 0.095, 0, 0.07))
        b(s + "Foot", s + "Leg", (x * 0.095, 0, 0.07), (x * 0.095, -0.14, 0.02))
    bpy.ops.object.mode_set(mode="OBJECT")
    M = []
    for n, c in (("Figure light", "#e9e6e0"), ("Figure dark", "#23232a")):
        m = bpy.data.materials.new(n)
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (*rgb(c), 1)
        M.append(m)

    def part(bone, at, size, c, kind="ball"):
        if kind == "box":
            bpy.ops.mesh.primitive_cube_add(size=1, location=V(at) * k)
        else:
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, segments=32, ring_count=16, location=V(at) * k)
        o = bpy.context.object
        o.scale = V(size) * k
        bpy.ops.object.transform_apply(location=False, rotation=False)
        bpy.ops.object.shade_smooth() if kind != "box" else None
        o.data.materials.append(M[c])
        o.name = bone
        w = o.matrix_world.copy()
        o.parent = arm
        o.parent_type = "BONE"
        o.parent_bone = "mixamorig:" + bone
        bpy.context.view_layer.update()
        o.matrix_world = w

    part("Hips", (0, 0, 0.94), (0.3, 0.22, 0.23), 1)
    part("Spine", (0, 0, 1.12), (0.21, 0.17, 0.28), 0)
    part("Spine2", (0, 0, 1.33), (0.35, 0.24, 0.34), 0)
    part("Neck", (0, 0, 1.5), (0.09, 0.09, 0.16), 1)
    part("Head", (0, -0.01, 1.66), (0.2, 0.23, 0.27), 0)
    part("Head", (0, -0.1, 1.67), (0.15, 0.05, 0.03), 1, "box")
    for s, x in (("Right", -1), ("Left", 1)):
        part(s + "Arm", (x * 0.325, 0, 1.4), (0.33, 0.11, 0.11), 0)
        part(s + "ForeArm", (x * 0.585, 0, 1.4), (0.31, 0.09, 0.09), 1)
        part(s + "Hand", (x * 0.76, 0, 1.4), (0.13, 0.09, 0.06), 0)
        part(s + "UpLeg", (x * 0.095, 0, 0.68), (0.15, 0.15, 0.5), 0)
        part(s + "Leg", (x * 0.095, 0, 0.27), (0.12, 0.12, 0.48), 1)
        part(s + "Foot", (x * 0.095, -0.05, 0.035), (0.095, 0.24, 0.07), 1, "box")
    return arm


def load(path):
    p = Path(path)
    if p.suffix == ".vrm":
        q = Path(tempfile.mkdtemp()) / "model.glb"
        shutil.copy(p, q)
        p = q  # a VRM is a GLB with extras
    old = set(bpy.data.objects)
    if p.suffix in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(p))
    elif p.suffix == ".fbx":
        (bpy.ops.wm.fbx_import if hasattr(bpy.ops.wm, "fbx_import") else bpy.ops.import_scene.fbx)(
            filepath=str(p)
        )
    elif p.suffix == ".blend":
        with bpy.data.libraries.load(str(p)) as (a, b):
            b.objects = a.objects
        for o in b.objects:
            o and bpy.context.scene.collection.objects.link(o)
    else:
        sys.exit("Use glb, gltf, vrm, fbx or blend")
    new = [o for o in bpy.data.objects if o not in old]
    arms = [o for o in new if o.type == "ARMATURE"]
    if not arms:
        sys.exit("This model has no skeleton. Rig it first, for example with Mixamo")
    a = max(arms, key=lambda o: len(o.data.bones))
    a.animation_data_clear()
    a.data.pose_position = "POSE"
    return a


class Actor:
    """Poses any named skeleton with straight mathematics, so it is quick and does not care which way the bones point."""

    def __init__(s, arm):
        s.arm = arm
        bpy.context.view_layer.update()
        s.W = arm.matrix_world.copy()
        s.b = find(arm)
        s.rest = {b.name: s.W @ b.matrix_local for b in arm.data.bones}
        s.par = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
        s.order = [b.name for b in arm.data.bones]
        H = lambda k: s.rest[s.b[k]].translation
        s.armlen = (H("foreR") - H("armR")).length + (H("handR") - H("foreR")).length
        s.leg = (H("shinR") - H("legR")).length + (H("footR") - H("shinR")).length
        s.floor = min(o.z for o in (s._low(),))
        s.ankle = min(H("footR").z, H("footL").z) - s.floor
        s.hip = H("hips").z - s.floor
        s.tall = (H("head").z - s.floor) * 1.1
        r = H("armR") - H("armL")
        r.z = 0
        r.normalize()
        f = V((0, 0, 1)).cross(r)
        s.face = Quaternion((0, 0, 1), math.atan2(f.x, -f.y))
        s.face0 = s.face.inverted()  # turns the rest pose to face -Y
        need = set(s.b.values())
        for n in list(need):
            while s.par[n]:
                n = s.par[n]
                need.add(n)
        s.chain = [n for n in s.order if n in need]
        for p in arm.pose.bones:
            p.rotation_mode = "QUATERNION"
            p.matrix_basis = Matrix()
        for p in arm.pose.bones:  # fingers close round the grip, palms face down in the rest pose
            n = p.name.lower()
            c = p.bone.children
            if any(w in n for w in ("index", "middle", "ring", "pinky", "little", "thumb")) and p.bone.length:
                d = (
                    s.rest[c[0].name].translation - s.rest[p.name].translation
                    if c
                    else s.rest[p.name].to_quaternion() @ V((0, 1, 0))
                ).normalized()
                q = s.rest[p.name].to_quaternion()
                a = d.cross(V((0, 0, -1)))
                if a.length > 0.2:
                    p.rotation_quaternion = (
                        q.inverted() @ Quaternion(a.normalized(), 0.45 if "thumb" in n else 1.15) @ q
                    )

    def _low(s):
        L = [
            (o.matrix_world @ V(c)).z
            for o in bpy.data.objects
            if o.type == "MESH"
            and (o.parent == s.arm or any(m.type == "ARMATURE" and m.object == s.arm for m in o.modifiers))
            for c in o.bound_box
        ]
        return V((0, 0, min(L) if L else 0))

    def pose(s, f, n):
        P, D, b = {}, {}, s.b
        face = ax((0, 1, 0), f["spin"])
        air = face @ ax((1, 0, 0), f["flip"])
        E = lambda e, q: q @ ax((0, 1, 0), e[1]) @ ax((1, 0, 0), e[0]) @ ax((0, 0, 1), e[2])
        H = s.tall
        out = V((0, -f["z"] * H, 0))
        body = E(f["body"], air)
        chest = E(f["chest"], body)
        cl = lambda v, k: max(-k, min(k, v))
        look = E(
            [cl(f["body"][0] + f["chest"][0], 0.5) * 0.25, cl(f["body"][1] + f["chest"][1], 1) * 0.15, 0], air
        )
        want = {
            "hips": E([f["body"][0] * 0.45, f["body"][1], f["body"][2]], air),
            "spine": body.slerp(chest, 0.5) if "chest" in b else chest,
            "chest": chest,
            "neck": chest.slerp(look, 0.5),
            "head": look,
        }
        byname = {b[k]: k for k in b}
        rot = (
            lambda q, name: (q @ s.face0).to_matrix().to_4x4()
            @ s.rest[name].to_quaternion().to_matrix().to_4x4()
        )

        def carried(name):
            p = s.par[name]
            return P[p] @ s.rest[p].inverted() @ s.rest[name] if p else s.rest[name].copy()

        def put(name, q, at=None):
            m = carried(name)
            loc, _, sc = m.decompose()
            P[name] = Matrix.LocRotScale(at or loc, q, sc)

        def redo():
            for nm in s.chain:
                if nm not in P:
                    P[nm] = carried(nm)

        for nm in s.chain:
            k = byname.get(nm)
            if k in want:
                put(
                    nm,
                    (want[k] @ s.face0) @ s.rest[nm].to_quaternion(),
                    (
                        out + V((0, 0, s.floor + s.hip + f["y"] * H)) + (face @ B(f["hips"])) * s.leg
                        if k == "hips"
                        else None
                    ),
                )
            elif k and k[:-1] in ("arm", "fore", "hand", "leg", "shin", "foot"):
                continue
            else:
                P[nm] = carried(nm)
        hips = P[b["hips"]].translation
        g = {}

        def limb(a, m, e, goal, pole):
            for q in (a, m, e):
                P[b[q]] = carried(b[q])
            A, l1, l2 = (
                P[b[a]].translation.copy(),
                (s.rest[b[m]].translation - s.rest[b[a]].translation).length,
                (s.rest[b[e]].translation - s.rest[b[m]].translation).length,
            )
            d = goal - A
            L = max(abs(l1 - l2) + 1e-4, min((l1 + l2) * 0.999, d.length))
            d.normalize()
            k = (l1 * l1 + L * L - l2 * l2) / (2 * L)
            h = math.sqrt(max(0, l1 * l1 - k * k))
            nrm = (pole - d * pole.dot(d)).normalized()
            mid = A + d * k + nrm * h
            end = A + d * L
            put(b[a], (P[b[m]].translation - A).rotation_difference(mid - A) @ P[b[a]].to_quaternion())
            P[b[m]] = carried(b[m])
            P[b[e]] = P[b[m]] @ s.rest[b[m]].inverted() @ s.rest[b[e]]
            put(
                b[m],
                (P[b[e]].translation - P[b[m]].translation).rotation_difference(end - P[b[m]].translation)
                @ P[b[m]].to_quaternion(),
            )
            P[b[e]] = carried(b[e])

        flying = f["air"] or f["flip"] % (2 * math.pi) > 0.01
        for d, sd in (("R", 1), ("L", -1)):
            goal = (
                hips
                + (air @ B([0, -(s.hip - s.ankle) / s.leg - f["hips"][1], 0])) * s.leg
                + (air @ B(f["F" + d])) * s.leg
                if flying
                else out + V((0, 0, s.floor + s.ankle + f["y"] * H)) + (face @ B(f["F" + d])) * s.leg
            )
            limb("leg" + d, "shin" + d, "foot" + d, goal, air @ B([sd * 0.25, 0.1, 1]))
            put(
                b["foot" + d],
                ((air @ ax((1, 0, 0), 0.5)) if f["air"] else face)
                @ s.face0
                @ s.rest[b["foot" + d]].to_quaternion(),
            )
            limb(
                "arm" + d,
                "fore" + d,
                "hand" + d,
                P_at(carried, b["arm" + d]) + (air @ B(f[d])) * s.armlen,
                air @ B([sd * 0.55, -0.75, -0.5]),
            )
            hd = P[b["hand" + d]].translation
            a = (hd - P[b["fore" + d]].translation).normalized()
            y = (air @ B(f["blade" if d == "R" else "blade2"])).normalized()
            z = a.cross(y)
            z = z.normalized() if z.length > 1e-3 else a.orthogonal().normalized()
            x = y.cross(z)
            g[d] = Matrix.Translation(hd + a * s.armlen * 0.13) @ Matrix((x, y, z)).transposed().to_4x4()
        Wi = s.W.inverted()
        for nm in s.chain:
            if nm not in byname:
                continue
            m = carried(nm).inverted() @ P[nm]
            pb = s.arm.pose.bones[nm]
            pb.rotation_quaternion = m.to_quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=n)
            if byname[nm] == "hips":
                pb.location = m.translation
                pb.keyframe_insert("location", frame=n)
        g["hand"] = {d: P[b["hand" + d]] for d in "RL"}
        g["out"] = out
        g["hips"] = hips.copy()
        return g


def P_at(carried, name):
    return carried(name).translation.copy()


def linear(o):
    for a in (
        o.animation_data,
        (
            getattr(getattr(o.data, "shape_keys", None), "animation_data", None)
            if getattr(o, "data", None)
            else None
        ),
        o.data.animation_data if getattr(o, "data", None) and hasattr(o.data, "animation_data") else None,
    ):
        if a and a.action:
            for l in a.action.layers:
                for st in l.strips:
                    for bag in st.channelbags:
                        for c in bag.fcurves:
                            c.keyframe_points.foreach_set("interpolation", [1] * len(c.keyframe_points))
                            c.update()


def toon(arm, line):
    ink = mat("Ink", lambda t, N: N("Emission", i_0=(0.006, 0.005, 0.01, 1)).outputs[0])
    ink.use_backface_culling = True
    done = {}
    for o in [
        o
        for o in bpy.data.objects
        if o.type == "MESH"
        and (o.parent == arm or any(m.type == "ARMATURE" and m.object == arm for m in o.modifiers))
    ]:
        for i, sl in enumerate(o.material_slots):
            old = sl.material
            if not old:
                continue
            if old.name not in done:
                p = (
                    next((n for n in old.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                    if old.node_tree
                    else None
                )
                col = tuple(p.inputs[0].default_value) if p else (0.8, 0.8, 0.8, 1)
                img = (
                    next(
                        (
                            n.image
                            for n in old.node_tree.nodes
                            if n.type == "TEX_IMAGE"
                            and n.image
                            and any(
                                l.to_socket.name in ("Base Color", "Color", "A", "Color1")
                                for l in n.outputs[0].links
                            )
                        ),
                        None,
                    )
                    if old.node_tree
                    else None
                )

                def build(t, N):
                    base = N("TexImage", image=img) if img else None
                    d = N("ShaderToRGB", i_0=N("BsdfDiffuse", i_0=(1, 1, 1, 1)).outputs[0])
                    r = N("ValToRGB", i_0=d.outputs[0])
                    e = r.color_ramp
                    e.interpolation = "CONSTANT"
                    e.elements[0].color = (0.33, 0.29, 0.46, 1)
                    e.elements[1].position = 0.38
                    e.elements[1].color = (0.72, 0.69, 0.8, 1)
                    q = e.elements.new(0.66)
                    q.color = (1, 1, 1, 1)
                    c = N(
                        "Mix",
                        data_type="RGBA",
                        blend_type="MULTIPLY",
                        i_0=1.0,
                        i_6=base.outputs[0] if base else col,
                        i_7=r.outputs[0],
                    ).outputs[2]
                    out = N("Emission", i_0=c).outputs[0]
                    return (
                        N(
                            "MixShader", i_0=base.outputs[1], i_1=N("BsdfTransparent").outputs[0], i_2=out
                        ).outputs[0]
                        if base
                        else out
                    )

                done[old.name] = mat(old.name + " toon", build)
            sl.material = done[old.name]
        o.data.materials.append(ink)
        m = o.modifiers.new("Ink line", "SOLIDIFY")
        m.thickness = line / max(1e-6, sum(o.matrix_world.to_scale()) / 3)
        m.offset = 1
        m.use_flip_normals = True
        m.use_rim = False
        m.material_offset = len(o.data.materials) - 1
        m.use_quality_normals = True


BLADES = {
    "slim": [
        [0, 0.012, 0.01],
        [0.03, 0.055, 0.02],
        [0.05, 0.02, 0.01],
        [0.3, 0.021, 0.007],
        [0.7, 0.019, 0.006],
        [0.98, 0.014, 0.004],
        [1.04, 0.001, 0.001],
    ],
    "great": [
        [0, 0.03, 0.02],
        [0.04, 0.16, 0.045],
        [0.08, 0.13, 0.03],
        [0.4, 0.15, 0.026],
        [1, 0.16, 0.022],
        [1.42, 0.15, 0.016],
        [1.66, 0.002, 0.001],
    ],
    "twin": [
        [0, 0.012, 0.01],
        [0.02, 0.06, 0.018],
        [0.035, 0.03, 0.01],
        [0.12, 0.034, 0.009],
        [0.24, 0.026, 0.007],
        [0.34, 0.014, 0.004],
        [0.4, 0.001, 0.001],
    ],
}  # the same numbers as kit/action.js
BEND = {"slim": 0.055, "twin": 0.02}


def blade(name, tall, A, K):
    n, S = 28, 8

    def pts(k):
        sh, out = BLADES[k], []
        for i in range(n):
            x = i / (n - 1) * (len(sh) - 1)
            a = min(len(sh) - 2, int(x))
            y, w, d = (p + (q - p) * (x - a) for p, q in zip(sh[a], sh[a + 1]))
            for j in range(S):
                t = j / S * 2 * math.pi
                c, s = math.cos(t), math.sin(t)
                r = 1 / (abs(c) + abs(s))
                out.append(V((c * r * w + BEND.get(k, 0) * (y / sh[-1][0]) ** 2, y, s * r * d)) * tall * 0.6)
        return out

    me = bpy.data.meshes.new(name)
    me.from_pydata(
        pts("slim"),
        [],
        [
            (i * S + j, i * S + (j + 1) % S, (i + 1) * S + (j + 1) % S, (i + 1) * S + j)
            for i in range(n - 1)
            for j in range(S)
        ],
    )
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.shape_key_add(name="slim")
    for k in ("great", "twin"):
        kb = o.shape_key_add(name=k)
        [setattr(kb.data[i], "co", p) for i, p in enumerate(pts(k))]
    e = me.attributes.new("edge", "FLOAT", "POINT")
    e.data.foreach_set("value", [abs(math.cos(j / S * 2 * math.pi)) for _ in range(n) for j in range(S)])

    def build(t, N):
        ed = N("Attribute", attribute_name="edge").outputs[2]
        fr = N("LayerWeight", i_0=0.35).outputs[1]
        tm = N("Value")
        tm.outputs[0].driver_add("default_value").driver.expression = "frame*.06"
        co = N("TexCoord").outputs[3]
        nz = N(
            "TexNoise",
            i_Vector=N("Mapping", i_0=co, i_1=(0, 0, 0)).outputs[0],
            noise_dimensions="4D",
            i_W=tm.outputs[0],
            i_Scale=7,
        ).outputs[0]
        hot = math_(N, "POWER", ed, 4)
        c = N("Mix", data_type="RGBA", i_0=hot, i_6=(*A, 1), i_7=(*K, 1)).outputs[2]
        s = math_(N, "MULTIPLY_ADD", hot, 5, math_(N, "MULTIPLY_ADD", nz, 2.2, 0.3))
        al = math_(
            N,
            "MINIMUM",
            math_(
                N,
                "ADD",
                math_(N, "MULTIPLY_ADD", hot, 0.6, 0.22),
                math_(N, "MULTIPLY_ADD", fr, 0.3, math_(N, "MULTIPLY", nz, 0.3)),
            ),
            0.95,
        )
        return N(
            "MixShader",
            i_0=al,
            i_1=N("BsdfTransparent").outputs[0],
            i_2=N("Emission", i_0=c, i_1=s).outputs[0],
        ).outputs[0]

    m = mat(name + " energy", build)
    m.surface_render_method = "BLENDED"
    m.use_transparency_overlap = False
    me.materials.append(m)
    o.visible_shadow = False
    return o


def glow(name, A, K, strength, soft=None):
    m = mat(
        name,
        lambda t, N: N(
            "MixShader",
            i_0=soft(N) if soft else 1.0,
            i_1=N("BsdfTransparent").outputs[0],
            i_2=N("Emission", i_0=(*[a + (k - a) * 0.45 for a, k in zip(A, K)], 1), i_1=strength).outputs[0],
        ).outputs[0],
    )
    m.surface_render_method = "BLENDED" if soft else "DITHERED"
    return m


def _up(N):  # the noise streams upward with the frame number
    v = N("Value")
    v.outputs[0].driver_add("default_value").driver.expression = "-frame*.09"
    return N("CombineXYZ", i_2=v.outputs[0]).outputs[0]


def key(o, path, frame, value, index=-1):
    setattr(o, path, value) if index < 0 else getattr(o, path).__setitem__(index, value)
    o.keyframe_insert(path, index=index, frame=frame)


def burst(name, at, f0, fps, n, size, m, seed, life=0.6, up=True):
    """Splinters thrown by two shape keys: out, then gone. Nothing is simulated, so it plays the same every time."""
    r = random.Random(seed)
    P, O, G, F = [], [], [], []
    for _ in range(n):
        d = V((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized()
        d.z = abs(d.z) if up else d.z
        L = size * (0.3 + 0.7 * r.random())
        s = 0.012 + 0.022 * r.random()
        q = d.orthogonal().normalized()
        w = d.cross(q)
        b = len(P)
        for a in (d * s * 4, q * s, w * s, -q * s, -w * s, -d * s * 2):
            P.append(a + d * 0.05)
            O.append(d * L + a - V((0, 0, 0.18 * size)))
            G.append(d * L * 1.25 - V((0, 0, 0.5 * size)))
        F += [
            tuple(b + i for i in t)
            for t in ((0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1), (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4))
        ]
    me = bpy.data.meshes.new(name)
    me.from_pydata(P, [], F)
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    o.shape_key_add(name="start")
    for k, L in (("out", O), ("gone", G)):
        kb = o.shape_key_add(name=k)
        [setattr(kb.data[i], "co", p) for i, p in enumerate(L)]
    a, b = o.data.shape_keys.key_blocks["out"], o.data.shape_keys.key_blocks["gone"]
    for i in range(round(life * fps) + 1):
        x = i / (life * fps)
        g = max(0, (x - 0.3) / 0.7) ** 1.5
        a.value = (1 - (1 - x) ** 3) * (1 - g)
        b.value = g
        a.keyframe_insert("value", frame=f0 + i)
        b.keyframe_insert("value", frame=f0 + i)
    show(o, f0, f0 + round(life * fps))
    o.visible_shadow = False
    return o


def show(o, a, b):
    for f, h in ((0, True), (a - 1, True), (a, False), (b, False), (b + 1, True)):
        o.hide_render = o.hide_viewport = h
        o.keyframe_insert("hide_render", frame=f)
        o.keyframe_insert("hide_viewport", frame=f)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("baked")
    p.add_argument("out")
    p.add_argument("--model")
    p.add_argument("--color", default="#d94be0")
    p.add_argument("--size", default="1920x1080")
    p.add_argument("--no-toon", action="store_true")
    p.add_argument("--frames")
    p.add_argument("--still", nargs=2, action="append", default=[])
    o = p.parse_args(argv)
    d = json.loads(Path(o.baked).read_text())
    fps, Fr = d["fps"], d["frames"]
    A = rgb(o.color)
    K = tuple(0.75 + 0.25 * v for v in A)
    sc = bpy.context.scene
    for x in list(bpy.data.objects):
        bpy.data.objects.remove(x)
    sc.render.fps = fps
    sc.frame_start, sc.frame_end = 1, len(Fr)
    sc.render.resolution_x, sc.render.resolution_y = map(int, o.size.split("x"))
    arm = load(o.model) if o.model else figure()
    act = Actor(arm)
    T = act.tall
    if not o.no_toon:
        toon(arm, T * 0.0032)
    R, L = blade("Weapon", T, A, K), blade("Weapon left", T, A, K)
    for w, h in ((R, "handR"), (L, "handL")):
        w.parent = arm
        w.parent_type = "BONE"
        w.parent_bone = act.b[h]
        w.rotation_mode = "QUATERNION"
    # soft contact shadow only: a dark spot that fades as the feet leave the floor
    bpy.ops.mesh.primitive_plane_add(size=2)
    sh = bpy.context.object
    sh.name = "Contact shadow"
    lift = sh.color
    sm = mat(
        "Contact shadow",
        lambda t, N: N(
            "MixShader",
            i_0=math_(
                N,
                "MULTIPLY",
                math_(
                    N,
                    "POWER",
                    N("TexGradient", gradient_type="SPHERICAL", i_0=N("TexCoord").outputs[3]).outputs[1],
                    1.5,
                ),
                N("ObjectInfo").outputs[2],
            ),
            i_1=N("BsdfTransparent").outputs[0],
            i_2=N("Emission", i_0=(0, 0, 0, 1)).outputs[0],
        ).outputs[0],
    )
    sm.surface_render_method = "BLENDED"
    sh.data.materials.append(sm)
    cam = bpy.data.cameras.new("Lock-on")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24
    co = bpy.data.objects.new("Lock-on", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    co.rotation_mode = "QUATERNION"
    rib, last = [], None
    for i, f in enumerate(Fr):
        n = i + 1
        g = act.pose(f, n)
        for w, s in ((R, "R"), (L, "L")):
            pb = act.arm.pose.bones[act.b["hand" + s]]
            W = g["hand"][s] @ Matrix.Translation((0, pb.length, 0))
            m = W.inverted() @ g[s]
            w.location, w.rotation_quaternion, w.scale = m.decompose()
            [w.keyframe_insert(k, frame=n) for k in ("location", "rotation_quaternion", "scale")]
            for k in ("great", "twin"):
                kb = w.data.shape_keys.key_blocks[k]
                kb.value = f["shape"][k]
                kb.keyframe_insert("value", frame=n)
        size = sum(f["shape"][k] * BLADES[k][-1][0] for k in BLADES) * T * 0.6
        rib.append(
            [(g[s] @ V((0, size * 0.35, 0)), g[s] @ V((0, size * 0.97, 0))) for s in "RL"]
            + [f["fast"] > 0.02 and not f["frozen"], f["shape"]["twin"] > 0.5]
        )
        h = max(0, g["hips"].z - act.floor - act.leg * 0.8)
        sh.location = (g["hips"].x, g["hips"].y, act.floor + 0.004)
        r = T * 0.36 * (1 + h * 0.35)
        sh.scale = (r, r, 1)
        sh.color = (1, 1, 1, 0.8 / (1 + h * 1.6))
        [sh.keyframe_insert(k, frame=n) for k in ("location", "scale", "color")]
        c = f["cam"]
        eye, look = C([v * T for v in c["eye"]]), C([v * T for v in c["look"]])
        eye.z += act.floor
        look.z += act.floor
        q = (look - eye).to_track_quat("-Z", "Y") @ Quaternion((0, 0, 1), c["roll"])
        if last and last.dot(q) < 0:
            q.negate()
        last = q.copy()
        co.location = eye
        co.rotation_quaternion = q
        cam.lens = 12 / math.tan(math.radians(c["fov"]) / 2)
        co.keyframe_insert("location", frame=n)
        co.keyframe_insert("rotation_quaternion", frame=n)
        cam.keyframe_insert("lens", frame=n)
    first = next((i for i, f in enumerate(Fr) if f["shape"]["twin"] > 0.02), None)
    L.hide_render = L.hide_viewport = True
    if first is not None:
        for f, h in ((0, True), (first, True), (first + 1, False)):
            L.hide_render = L.hide_viewport = h
            L.keyframe_insert("hide_render", frame=f)
            L.keyframe_insert("hide_viewport", frame=f)
    trails(rib, fps, A, K, T)
    spark = glow("Sparkle", A, K, 9)
    flash_m = glow(
        "Flash",
        A,
        K,
        2.2,
        lambda N: math_(N, "MULTIPLY", math_(N, "POWER", N("LayerWeight", i_0=0.4).outputs[1], 2), 0.6),
    )
    ring_m = glow("Ring", A, K, 2, lambda N: N("ObjectInfo").outputs[2])
    energy = glow(
        "Energy pillar",
        A,
        K,
        2.4,
        lambda N: math_(
            N,
            "MULTIPLY",
            math_(N, "MULTIPLY_ADD", N("LayerWeight", i_0=0.5).outputs[1], -0.8, 0.8),
            N(
                "MapRange",
                i_0=N(
                    "TexNoise",
                    i_Vector=N("Mapping", i_0=N("TexCoord").outputs[3], i_1=_up(N), i_3=(5, 5, 1.2)).outputs[
                        0
                    ],
                    i_Scale=1.6,
                ).outputs[0],
                i_1=0.3,
                i_2=0.6,
                i_3=0.25,
            ).outputs[0],
        ),
    )
    world = studio(sc)
    for k, e in enumerate(d["events"]):
        n = round(e["show"] * fps) + 1
        fr = min(n - 1, len(Fr) - 1)
        tip = rib[fr][0][1]
        base = rib[fr][0][0]
        low = V((tip.x, tip.y, act.floor + 0.02))
        front = V((0, -(Fr[fr]["z"] + 0.55) * T, act.floor + 0.02))
        at = low if e["move"] == "plunge" else front
        P = e.get("power", 0.5)
        if e["type"] == "hit":
            burst(f"Sparkle {k}", base.lerp(tip, 0.75), n, fps, int(20 + 40 * P), 0.7 + P, spark, k, up=False)
            pulse(f"Hit light {k}", base.lerp(tip, 0.75), n, fps, 120 * P, A)
        if e["type"] == "change":
            burst(f"Change {k}", base, n, fps, 90, 1.2, spark, k, 0.75, False)
            pulse(f"Change light {k}", base, n, fps, 90, A)
        if e["type"] == "slam":
            burst(f"Blast {k}", at, n, fps, 130, 2.4, spark, k, 0.9)
            pulse(f"Blast light {k}", at + V((0, 0, 0.5)), n, fps, 700 * P, A)
            sphere(f"Flash {k}", at, n, fps, 0.9 * T * P, flash_m, 0.2)
            ring(f"Ring {k}", at, n, fps, 1.9 * T, ring_m)
            v = world
            for fq, x in (
                (n - 1, 0.0),
                (n, 0.55 * P),
                (n + max(1, round(fps * 0.033)), 0.55 * P),
                (n + max(2, round(fps * 0.1)), 0.0),
            ):
                v.default_value = x
                v.keyframe_insert(
                    "default_value", frame=fq
                )  # the impact frame: the background lights up for a moment
        if e["type"] == "pillar":
            pillar(f"Pillar {k}", low, n, fps, T, energy)
            ring(f"Pillar ring {k}", low, n + round(0.12 * fps), fps, 2.2 * T, ring_m, 0.8)
            pulse(f"Pillar light {k}", low + V((0, 0, 1)), n, fps, 900, A, 0.9)
            burst(f"Pillar sparkle {k}", low, n, fps, 120, 2.6, spark, k + 90, 1)
    for x in bpy.data.objects:
        linear(x)
    k = bpy.data.lights.new("Key", "SUN")
    k.energy = 3
    k.use_shadow = False
    ko = bpy.data.objects.new("Key", k)
    sc.collection.objects.link(ko)
    ko.rotation_euler = (0.9, 0.1, -1.15)
    render(sc)
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(o.out).resolve()))
    print(f'built {len(Fr)} frames, {len(d["events"])} events, character {T:.2f} m')
    for n, f in o.still:
        sc.frame_set(int(n))
        sc.render.filepath = str(Path(f).resolve())
        sc.render.image_settings.file_format = "PNG"
        bpy.ops.render.render(write_still=True)
    if o.frames:
        Path(o.frames).mkdir(parents=True, exist_ok=True)
        sc.render.image_settings.file_format = "PNG"
        sc.render.use_overwrite = False
        sc.render.filepath = str(Path(o.frames).resolve() / "f_")
        bpy.ops.render.render(animation=True)


def trails(rib, fps, A, K, T):
    for h, name in ((0, "Trail"), (1, "Trail left")):
        P, Fc, birth, side = [], [], [], []
        prev = None
        sm = lambda a, b, c, d, u: 0.5 * (
            2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u**3
        )
        for i in range(1, len(rib) - 2):
            if not rib[i][2] or (h and not rib[i][3]):
                prev = None
                continue
            for j in range(4):
                u = j / 4
                q = [rib[i - 1][h], rib[i][h], rib[i + 1][h], rib[i + 2][h]]
                b = len(P)
                P += [sm(*(x[0] for x in q), u), sm(*(x[1] for x in q), u)]
                birth += [i + 1 + u] * 2
                side += [0, 1]
                if prev is not None:
                    Fc.append((prev, prev + 1, b + 1, b))
                prev = b
        if not Fc:
            continue
        me = bpy.data.meshes.new(name)
        me.from_pydata(P, [], Fc)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.visible_shadow = False
        for a, v in (("birth", birth), ("side", side)):
            me.attributes.new(a, "FLOAT", "POINT").data.foreach_set("value", v)

        def build(
            t, N
        ):  # one ribbon for the whole film; each piece shows from the moment the blade was there, then wears away
            now = N("Value")
            now.outputs[0].driver_add("default_value").driver.expression = "frame"
            bt, sd = (N("Attribute", attribute_name=a).outputs[2] for a in ("birth", "side"))
            age = math_(N, "DIVIDE", math_(N, "SUBTRACT", now.outputs[0], bt), fps * 0.38)
            nz = N(
                "TexNoise",
                i_Vector=N(
                    "CombineXYZ", i_0=math_(N, "MULTIPLY", bt, 1.5 / fps), i_1=math_(N, "MULTIPLY", sd, 9.0)
                ).outputs[0],
                i_Scale=2.2,
            ).outputs[0]
            on = math_(N, "MULTIPLY", math_(N, "GREATER_THAN", age, 0), math_(N, "LESS_THAN", age, 1))
            a = math_(
                N,
                "MULTIPLY",
                on,
                math_(
                    N,
                    "MULTIPLY",
                    math_(N, "SUBTRACT", 1, age, 0),
                    N(
                        "MapRange",
                        interpolation_type="SMOOTHSTEP",
                        i_0=math_(N, "MULTIPLY", nz, math_(N, "MULTIPLY_ADD", sd, 0.9, 0.5)),
                        i_1=math_(N, "MULTIPLY_ADD", age, 0.8, 0.1),
                        i_2=math_(N, "MULTIPLY_ADD", age, 0.8, 0.45),
                    ).outputs[0],
                ),
            )
            edge = math_(N, "POWER", sd, 8)
            return N(
                "MixShader",
                i_0=a,
                i_1=N("BsdfTransparent").outputs[0],
                i_2=N(
                    "Emission",
                    i_0=N("Mix", data_type="RGBA", i_0=edge, i_6=(*A, 1), i_7=(*K, 1)).outputs[2],
                    i_1=math_(N, "MULTIPLY_ADD", edge, 3.0, 1.8),
                ).outputs[0],
            ).outputs[0]

        m = mat(name, build)
        m.surface_render_method = "BLENDED"
        me.materials.append(m)


def pulse(name, at, n, fps, e, A, life=0.3):
    l = bpy.data.lights.new(name, "POINT")
    l.color = [0.35 + 0.65 * v for v in A]
    l.shadow_soft_size = 0.3
    l.use_shadow = False
    o = bpy.data.objects.new(name, l)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    for f, v in ((n - 1, 0), (n, e), (n + round(life * fps * 0.4), e * 0.35), (n + round(life * fps), 0)):
        l.energy = v
        l.keyframe_insert("energy", frame=f)


def sphere(name, at, n, fps, r, m, life):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=at)
    o = bpy.context.object
    o.name = name
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    o.visible_shadow = False
    N = max(2, round(life * fps))
    for i in range(N + 1):
        x = i / N
        s = r * (1 - (1 - x) ** 3) * (1 - x**4 * 0.98) + 1e-3
        o.scale = (s, s, s)
        o.keyframe_insert("scale", frame=n + i)
    show(o, n, n + N)


def ring(name, at, n, fps, r, m, life=0.6):
    bpy.ops.mesh.primitive_torus_add(major_radius=1, minor_radius=0.05, major_segments=96, location=at)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(m)
    o.visible_shadow = False
    N = round(life * fps)
    for i in range(N + 1):
        x = i / N
        s = r * (1 - (1 - x) ** 3) + 1e-3
        o.scale = (s, s, r * 0.6 * (1 - x) + 1e-3)
        o.color = (1, 1, 1, 0.85 * (1 - x) ** 1.5)
        o.keyframe_insert("scale", frame=n + i)
        o.keyframe_insert("color", frame=n + i)
    show(o, n, n + N)


def pillar(name, at, n, fps, T, m, life=1.05):
    N = round(life * fps)
    for k, w in (("core", 0.1), ("veil", 0.24)):
        bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=1, vertices=48, end_fill_type="NOTHING")
        o = bpy.context.object
        o.data.transform(Matrix.Translation((0, 0, 0.5)))
        o.location = at
        o.name = f"{name} {k}"
        bpy.ops.object.shade_smooth()
        o.data.materials.append(m)
        o.visible_shadow = False
        for i in range(N + 1):
            x = i / N
            op = min(1, x / 0.1) * (1 - max(0, (x - 0.7) / 0.3)) ** 2
            s = T * (w * op * (1 + 0.1 * math.sin(i * 2.1)) + 0.004)
            o.scale = (s, s, T * 4.5 * min(1, x / 0.06) + 0.01)
            o.keyframe_insert("scale", frame=n + i)
        show(o, n, n + N)


def studio(sc, top="#141417", bottom="#4a4a52"):
    w = bpy.data.worlds.new("Studio")
    w.use_nodes = True
    sc.world = w
    t = w.node_tree
    t.nodes.clear()
    N = lambda n, **k: _node(t, n, **k)
    out = t.nodes.new("ShaderNodeOutputWorld")
    y = N("SeparateXYZ", i_0=N("TexCoord").outputs[5]).outputs[1]
    g = N("Mix", data_type="RGBA", i_0=y, i_6=(*rgb(bottom), 1), i_7=(*rgb(top), 1)).outputs[2]
    hit = N("Value")
    hit.label = "Impact frame"
    g = N("Mix", data_type="RGBA", i_0=hit.outputs[0], i_6=g, i_7=(0.9, 0.86, 0.95, 1)).outputs[2]
    hit.outputs[0].default_value = 0
    t.links.new(
        N(
            "MixShader",
            i_0=N("LightPath").outputs[0],
            i_1=N("Background", i_0=(0.35, 0.34, 0.4, 1)).outputs[0],
            i_2=N("Background", i_0=g).outputs[0],
        ).outputs[0],
        out.inputs[0],
    )
    return hit.outputs[0]


def render(sc):
    r = sc.render
    r.engine = (
        "BLENDER_EEVEE"
        if "BLENDER_EEVEE"
        in str(
            type(r).bl_rna.properties["engine"].enum_items_static_ui.keys()
            if hasattr(type(r).bl_rna.properties["engine"], "enum_items_static_ui")
            else "BLENDER_EEVEE"
        )
        else "BLENDER_EEVEE_NEXT"
    )
    r.resolution_percentage = 100
    sc.view_settings.view_transform = "Standard"
    sc.eevee.taa_render_samples = 32
    r.use_motion_blur = False
    t = bpy.data.node_groups.new("Bloom", "CompositorNodeTree")
    t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    a, g, o = (
        t.nodes.new("CompositorNodeRLayers"),
        t.nodes.new("CompositorNodeGlare"),
        t.nodes.new("NodeGroupOutput"),
    )
    g.inputs["Type"].default_value = "Bloom"
    g.inputs["Threshold"].default_value = 1
    g.inputs["Strength"].default_value = 0.55
    g.inputs["Size"].default_value = 0.5
    t.links.new(a.outputs[0], g.inputs[0])
    t.links.new(g.outputs[0], o.inputs[0])
    sc.compositing_node_group = t  # bloom lives in the compositor since EEVEE lost its own switch


if __name__ == "__main__":
    main()
