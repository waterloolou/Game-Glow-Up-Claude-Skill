"""Makes a model ready for a game, in Blender or with `pip install bpy`.

    blender -b -P blender_tools.py -- in.glb out.glb --tris 8000 --size 1.8 --lods 3 --collider --preview look.png

Fixes scale, pivot and normals, bakes nothing away silently, writes one GLB per level of detail and a report.
--bake high.glb   takes the fine detail of a heavy model and stores it as a normal map (needs Cycles).
--clay            preview in plain grey, to judge the shape alone.
"""

import argparse, math, os, sys
import bpy
from mathutils import Vector


def args():
    a = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("out")
    p.add_argument("--tris", type=int, default=0)
    p.add_argument("--size", type=float, default=0, help="largest side in metres")
    p.add_argument("--lods", type=int, default=1)
    p.add_argument("--collider", action="store_true")
    p.add_argument("--bevel", type=float, default=0)
    p.add_argument("--bake")
    p.add_argument("--texture", type=int, default=1024)
    p.add_argument("--preview")
    p.add_argument("--clay", action="store_true")
    return p.parse_args(a)


def load(path):
    before = set(bpy.data.objects)
    ext = path.lower().rsplit(".", 1)[-1]
    {
        "glb": bpy.ops.import_scene.gltf,
        "gltf": bpy.ops.import_scene.gltf,
        "fbx": bpy.ops.import_scene.fbx,
        "obj": bpy.ops.wm.obj_import,
        "stl": bpy.ops.wm.stl_import,
    }[ext](filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def tris(objs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)


def only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    [o.select_set(True) for o in objs]
    bpy.context.view_layer.objects.active = objs[0]


def bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    return Vector(min(p[i] for p in pts) for i in range(3)), Vector(max(p[i] for p in pts) for i in range(3))


def clean(o, bevel):
    """Welds doubles, points faces outward, smooths round parts and keeps hard edges."""
    import bmesh

    b = bmesh.new()
    b.from_mesh(o.data)
    n = len(b.verts)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(b, dist=1e-6, edges=b.edges)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    holes = sum(e.is_boundary for e in b.edges)
    for e in b.edges:
        e.smooth = len(e.link_faces) != 2 or e.calc_face_angle(0) < math.radians(40)
    for f in b.faces:
        f.smooth = True
    welded = n - len(b.verts)
    b.to_mesh(o.data)
    b.free()
    if bevel:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 2, "ANGLE", math.radians(40)
        only([o])
        bpy.ops.object.modifier_apply(modifier=m.name)
    if not o.data.uv_layers:
        only([o])
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
        bpy.ops.object.mode_set(mode="OBJECT")
    return welded, holes


def bake(low, high, size):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 8
    img = bpy.data.images.new("normal", size, size)
    img.colorspace_settings.name = "Non-Color"
    for o in low:
        if not o.data.materials:
            o.data.materials.append(bpy.data.materials.new("mat"))
        for mat in o.data.materials:
            mat.use_nodes = True
            nt = mat.node_tree
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = img
            nt.nodes.active = t
            mat["kit"] = t.name
    diag = (bounds(low)[1] - bounds(low)[0]).length
    first = True
    for o in low:
        only(high + [o])
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(
            type="NORMAL",
            use_selected_to_active=True,
            cage_extrusion=diag * 0.02,
            max_ray_distance=diag * 0.05,
            margin=8,
            use_clear=first,
        )
        first = False
    for o in low:
        for mat in o.data.materials:
            nt = mat.node_tree
            b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if b and not b.inputs["Normal"].is_linked:
                n = nt.nodes.new("ShaderNodeNormalMap")
                nt.links.new(nt.nodes[mat["kit"]].outputs["Color"], n.inputs["Color"])
                nt.links.new(n.outputs["Normal"], b.inputs["Normal"])
    img.pack()


def preview(objs, path, clay):
    sc = bpy.context.scene
    lo, hi = bounds(objs)
    mid, r = (lo + hi) / 2, (hi - lo).length / 2
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    cam.data.lens = 60
    d = Vector((1, -1.5, 0.6)).normalized()
    cam.location = mid + d * r * 3.9
    cam.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    cam.data.clip_end = r * 50
    sc.camera = cam
    for name, power, size, at in [
        ("key", 60, 2, (2.2, -1.6, 2.4)),
        ("fill", 12, 4, (-3, -2, 1)),
        ("rim", 45, 1.5, (-1.5, 2.6, 2.2)),
    ]:
        l = bpy.data.lights.new(name, "AREA")
        l.energy = power * r * r * 3
        l.size = size * r
        o = bpy.data.objects.new(name, l)
        o.location = mid + Vector(at) * r * 1.4
        o.rotation_euler = (o.location - mid).to_track_quat("Z", "Y").to_euler()
        sc.collection.objects.link(o)
    if clay:
        sc.view_layers[0].material_override = m = bpy.data.materials.new("clay")
        m.diffuse_color = (0.6, 0.6, 0.6, 1)
    w = sc.world or bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg and setattr(bg.inputs[0], "default_value", (0.05, 0.055, 0.065, 1))
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 32
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 900, 700
    sc.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)
    sc.view_layers[0].material_override = None


def main():
    a = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = load(a.src)
    mesh = [o for o in objs if o.type == "MESH"]
    rigged = any(o.type == "ARMATURE" for o in objs)
    if not mesh:
        sys.exit("No mesh found in " + a.src)
    start = tris(mesh)
    lo, hi = bounds(mesh)
    roots = [o for o in objs if o.parent is None]
    k = a.size / max(hi - lo) if a.size else 1
    base = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in roots:
        o.location = (o.location - base) * k
        o.scale *= k  # stands on the floor, centred
    if not rigged:
        only(mesh)
        bpy.ops.object.make_single_user(object=True, obdata=True)
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    weld = holes = 0
    if not rigged:
        for o in mesh:
            w, h = clean(o, a.bevel)
            weld += w
            holes += h
    keep = [o for o in objs if o.name in bpy.data.objects and (o.type == "MESH" or rigged)]

    def reduce(target):
        now = tris(mesh)
        if target and now > target:
            for o in mesh:
                if o.data.shape_keys:
                    continue
                m = o.modifiers.new("less", "DECIMATE")
                m.ratio = target / now
                m.use_collapse_triangulate = True
                only([o])
                while o.modifiers[0] != m:
                    bpy.ops.object.modifier_move_up(modifier=m.name)
                bpy.ops.object.modifier_apply(modifier=m.name)

    reduce(a.tris)
    if a.bake:
        high = [o for o in load(a.bake) if o.type == "MESH"]
        l2, h2 = bounds(high)
        k2 = max(bounds(mesh)[1] - bounds(mesh)[0]) / max(h2 - l2)
        b2 = Vector(((l2.x + h2.x) / 2, (l2.y + h2.y) / 2, l2.z))
        for o in high:
            if o.parent is None:
                o.location = (o.location - b2) * k2
                o.scale *= k2
        bpy.context.view_layer.update()
        bake(mesh, high, a.texture)
        [bpy.data.objects.remove(o) for o in high]
    if a.preview:
        preview(mesh, a.preview, a.clay)
    stem = a.out.rsplit(".", 1)[0]
    first = tris(mesh)
    for i in range(max(1, a.lods)):
        if i:
            reduce(int(first * 0.4**i))
        path = a.out if i == 0 else f"{stem}_lod{i}.glb"
        only(keep)
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False)
        print(f"{path}: {tris(mesh)} triangles")
    if a.collider:
        only(mesh)
        bpy.ops.object.duplicate()
        d = list(bpy.context.selected_objects)
        only(d)
        len(d) > 1 and bpy.ops.object.join()
        c = bpy.context.view_layer.objects.active
        import bmesh

        b = bmesh.new()
        b.from_mesh(c.data)
        r = bmesh.ops.convex_hull(b, input=b.verts)
        bmesh.ops.delete(
            b,
            geom=[g for g in {*r["geom_interior"], *r["geom_unused"]} if isinstance(g, bmesh.types.BMVert)],
            context="VERTS",
        )
        b.to_mesh(c.data)
        b.free()
        c.data.materials.clear()
        m = c.modifiers.new("less", "DECIMATE")
        m.ratio = min(1, 200 / max(1, tris([c])))
        bpy.ops.object.modifier_apply(modifier=m.name)
        bpy.ops.export_scene.gltf(filepath=f"{stem}_collider.glb", export_format="GLB", use_selection=True)
        print(f"{stem}_collider.glb: {tris([c])} triangles")
        bpy.data.objects.remove(c)
    lo, hi = bounds(mesh)
    print(
        f"was {start} triangles; size {tuple(round(v, 3) for v in hi - lo)} m (x, depth, up); {weld} doubles welded; {holes} open edges{' - check for holes' if holes else ''}; {len({m.name for o in mesh for m in o.data.materials if m})} materials{'; rigged, so shape and weights were left alone' if rigged else ''}"
    )


main()
