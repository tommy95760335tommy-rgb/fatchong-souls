"""Build all 3D .glb models for 'Ashen Sanctum: Soul of FatChong' in headless Blender 4.0.2:
  1. public/models/fatchong.glb       — Real pet chinchilla FatChong (unclothed, pure fluff)
                                        gripping the Ironbound Applewood Greatsword with both paws
  2. public/models/boss_gundyr.glb    — Ash Judge Gundyr (4.1m towering mossy iron stag-knight + halberd)
  3. public/models/hollow_soldier.glb — Withered Hollow Soldier (2.1m gaunt hollow + rusted sword)
  4. public/models/bonfire.glb        — Ashen Dust-Bath Bonfire (stone dust basin + coiled sword)

All children are placed cleanly in LOCAL coordinates relative to their parent pivots.
Also renders Cycles CPU turnaround previews (use_denoising=False) into assets-src/renders/.
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
OUT_MODELS = os.path.join(REPO_ROOT, "public", "models")
OUT_RENDERS = os.path.join(SCRIPT_DIR, "renders")
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_RENDERS, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def attach(obj, parent, local_loc=(0, 0, 0), local_rot=(0, 0, 0)):
    """Attach object to parent using pure local transform (no stale matrix_world bugs)."""
    if parent is not None:
        obj.parent = parent
    obj.location = local_loc
    obj.rotation_euler = Euler(local_rot, "XYZ")
    return obj


def make_image_material(
    name: str,
    diffuse_path: str,
    normal_path: str | None = None,
    rough_path: str | None = None,
    roughness: float = 0.85,
    metallic: float = 0.0,
    normal_strength: float = 0.75,
    sheen: float = 0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if sheen > 0 and "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen

    img_node = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(diffuse_path)
    img.pack()
    img_node.image = img
    nt.links.new(img_node.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_path and os.path.exists(rough_path):
        r_img_node = nt.nodes.new("ShaderNodeTexImage")
        r_img = bpy.data.images.load(rough_path)
        r_img.colorspace_settings.name = "Non-Color"
        r_img.pack()
        r_img_node.image = r_img
        nt.links.new(r_img_node.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_path and os.path.exists(normal_path):
        n_img_node = nt.nodes.new("ShaderNodeTexImage")
        n_img = bpy.data.images.load(normal_path)
        n_img.colorspace_settings.name = "Non-Color"
        n_img.pack()
        n_img_node.image = n_img
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(n_img_node.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_pbr_material(
    name: str,
    color: tuple[float, float, float],
    roughness: float = 0.6,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def assign_cylindrical_uv(obj, z_min: float, z_max: float, center_y: float = 0.0):
    bpy.context.view_layer.update()
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    z_span = max(z_max - z_min, 1e-4)
    for face in bm.faces:
        us = []
        vs = []
        for loop in face.loops:
            co = obj.matrix_world @ loop.vert.co
            angle = math.atan2(co.x, -(co.y - center_y))
            u = 0.5 + angle / (2.0 * math.pi)
            v = max(0.005, min(0.995, (co.z - z_min) / z_span))
            us.append(u)
            vs.append(v)
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for loop, u, v in zip(face.loops, us, vs):
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


def add_empty(name: str, loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    empty = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(empty)
    return attach(empty, parent, loc, rot)


def create_sphere(name: str, radius: float, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), segs=28, rings=20, mat=None, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def create_cylinder(name: str, radius: float, depth: float, loc=(0, 0, 0), rot=(0, 0, 0), verts=18, mat=None, parent=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def create_cone(name: str, r1: float, r2: float, depth: float, loc=(0, 0, 0), rot=(0, 0, 0), verts=16, mat=None, parent=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def create_box(name: str, size=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, mat=None, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def create_tube(name: str, points_radii: list[tuple[Vector, float]], n_rad=14, mat=None, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), stretch_up=1.0, uv_map=False):
    bm = bmesh.new()
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    uv_layer = bm.loops.layers.uv.verify() if uv_map else None

    rings = []
    for i, (pt, rad) in enumerate(points_radii):
        if i == 0:
            tang = (points_radii[1][0] - pt).normalized()
        elif i == len(points_radii) - 1:
            tang = (pt - points_radii[i - 1][0]).normalized()
        else:
            tang = (points_radii[i + 1][0] - points_radii[i - 1][0]).normalized()
        ref = Vector((1, 0, 0)) if abs(tang.x) < 0.85 else Vector((0, 1, 0))
        right = tang.cross(ref).normalized()
        up = right.cross(tang).normalized()
        ring = []
        for k in range(n_rad):
            a = k * 2.0 * math.pi / n_rad
            offset = (right * math.cos(a) + up * math.sin(a) * stretch_up) * rad
            ring.append(bm.verts.new(pt + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        v0 = i / (len(rings) - 1)
        v1 = (i + 1) / (len(rings) - 1)
        for k in range(n_rad):
            kn = (k + 1) % n_rad
            f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
            if uv_layer is not None:
                u0 = k / n_rad
                u1 = (k + 1) / n_rad
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)

    tip = bm.verts.new(points_radii[-1][0])
    for k in range(n_rad):
        kn = (k + 1) % n_rad
        f = bm.faces.new((rings[-1][k], rings[-1][kn], tip))
        if uv_layer is not None:
            for loop in f.loops:
                loop[uv_layer].uv = (0.5, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def render_preview(filepath: str, cam_loc, look_at, res=(720, 720), samples=24):
    scene = bpy.context.scene
    bpy.ops.object.light_add(type="AREA", location=(cam_loc[0] + 2.5, cam_loc[1] - 1.5, cam_loc[2] + 2.8))
    key = bpy.context.active_object
    key.data.energy = 280
    key.data.size = 3.0
    key.rotation_euler = (Vector(look_at) - key.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(cam_loc[0] - 3.0, cam_loc[1] + 2.0, cam_loc[2] + 1.5))
    rim = bpy.context.active_object
    rim.data.energy = 170
    rim.data.color = (1.0, 0.78, 0.55)
    rim.data.size = 2.5
    rim.rotation_euler = (Vector(look_at) - rim.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(0, -3.5, 1.2))
    fill = bpy.context.active_object
    fill.data.energy = 95
    fill.data.color = (0.78, 0.86, 1.0)
    fill.data.size = 4.0
    fill.rotation_euler = (Vector(look_at) - fill.location).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.09, 0.10, 0.12, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.active_object
    cam.data.lens = 42
    cam.rotation_euler = (Vector(look_at) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.samples = samples
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    for obj in [key, rim, fill, cam]:
        bpy.data.objects.remove(obj, do_unlink=True)


# =============================================================================
# 1. FATCHONG (REAL PET CHINCHILLA — UNCLOTHED, BOTH PAWS GRIPPING GREATSWORD)
# =============================================================================
def build_fatchong():
    reset_scene()
    root = add_empty("FatChong_Root", (0, 0, 0))

    mat_fur = make_image_material(
        "FatChong_Fur",
        os.path.join(TEX_DIR, "fatchong_fur.png"),
        normal_path=os.path.join(TEX_DIR, "fatchong_fur_normal.png"),
        roughness=0.90,
        normal_strength=0.65,
        sheen=0.0,
    )
    mat_tail = make_image_material(
        "FatChong_TailFur",
        os.path.join(TEX_DIR, "fatchong_tail.png"),
        normal_path=os.path.join(TEX_DIR, "fatchong_tail_normal.png"),
        roughness=0.92,
        normal_strength=0.70,
        sheen=0.0,
    )
    mat_ear_outer = make_pbr_material("Ear_Outer", (0.28, 0.25, 0.25), roughness=0.80)
    mat_ear_inner = make_pbr_material("Ear_Inner", (0.58, 0.46, 0.47), roughness=0.70)
    mat_eye = make_pbr_material("Eye_Gloss", (0.012, 0.012, 0.015), roughness=0.02, metallic=0.08)
    mat_eye_spec = make_pbr_material("Eye_Spec", (1.0, 1.0, 1.0), roughness=0.08, emission=(1, 1, 1), emission_strength=1.1)
    mat_nose = make_pbr_material("Nose_PinkGrey", (0.60, 0.44, 0.45), roughness=0.52)
    mat_paw = make_pbr_material("Paw_Skin", (0.68, 0.58, 0.58), roughness=0.66)
    mat_whisker = make_pbr_material("Whisker_Dark", (0.12, 0.12, 0.13), roughness=0.45)

    # Greatsword materials
    mat_wood = make_image_material(
        "Applewood_Hilt",
        os.path.join(TEX_DIR, "applewood.png"),
        normal_path=os.path.join(TEX_DIR, "applewood_normal.png"),
        roughness=0.74,
        normal_strength=0.85,
    )
    mat_blade = make_image_material(
        "DarkIron_Blade",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        rough_path=os.path.join(TEX_DIR, "dark_iron_moss_rough.png"),
        metallic=0.88,
        normal_strength=0.80,
    )
    mat_edge = make_pbr_material("Blade_Edge", (0.68, 0.70, 0.74), roughness=0.20, metallic=0.95)
    mat_ember = make_pbr_material("Ember_Rune", (1.0, 0.45, 0.12), roughness=0.25, emission=(1.0, 0.42, 0.08), emission_strength=6.2)
    mat_leather = make_pbr_material("Leather_Wrap", (0.16, 0.10, 0.08), roughness=0.84)

    # --- Body Pivot (sits snugly right on top of hind feet!) ---
    body_pivot = add_empty("Body_Pivot", (0, 0, 0.04), parent=root)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=32, radius=1.0, location=(0, 0, 0))
    body = bpy.context.active_object
    body.name = "FatChong_Body"
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        pear = 1.0 - 0.28 * max(0.0, z) + 0.16 * math.exp(-((z + 0.34) / 0.45) ** 2)
        rx = 0.38 * pear
        ry = 0.37 * pear
        rz = 0.41
        y_shift = 0.055 * math.exp(-((z + 0.25) / 0.45) ** 2)
        new_z = z * rz
        if new_z < -0.32:
            new_z = -0.32 + (new_z + 0.32) * 0.35
        fluff = 1.0 + 0.018 * math.sin(x * 11.0 + z * 9.0) * math.cos(y * 10.0)
        v.co = Vector((x * rx * fluff, y * ry * fluff + y_shift, new_z))
    bm.to_mesh(body.data)
    bm.free()
    set_smooth(body)
    body.data.materials.append(mat_fur)
    attach(body, body_pivot, (0, 0, 0.39))

    # --- Head Pivot (nestled seamlessly into plump neck) ---
    head_pivot = add_empty("Head_Pivot", (0, -0.04, 0.72), parent=body_pivot)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=28, radius=1.0, location=(0, 0, 0))
    head = bpy.context.active_object
    head.name = "FatChong_Head"
    bm = bmesh.new()
    bm.from_mesh(head.data)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        cheek_width = 1.0 + 0.15 * math.exp(-((z + 0.18) / 0.42) ** 2)
        rx = 0.275 * cheek_width
        ry = 0.265
        rz = 0.225
        snout = max(0.0, -y) ** 1.5
        new_x = x * rx * (1.0 - 0.34 * snout)
        new_y = y * ry - 0.088 * snout * math.exp(-((z + 0.12) / 0.55) ** 2)
        new_z = z * rz * (1.0 - 0.16 * snout)
        v.co = Vector((new_x, new_y, new_z))
    bm.to_mesh(head.data)
    bm.free()
    set_smooth(head)
    head.data.materials.append(mat_fur)
    attach(head, head_pivot, (0, -0.02, 0.08))

    # Apply seamless cylindrical UV to body & head
    assign_cylindrical_uv(body, z_min=0.05, z_max=1.06, center_y=0.0)
    assign_cylindrical_uv(head, z_min=0.05, z_max=1.06, center_y=-0.04)

    # --- Big Wide Rounded Chinchilla Ears (Matching FatChong's signature rounded oval ears!) ---
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        ear_pivot = add_empty(
            f"Ear_{side}_Pivot",
            loc=(sign * 0.175, 0.01, 0.21),
            rot=(math.radians(-14), math.radians(sign * -40), math.radians(sign * -18)),
            parent=head_pivot,
        )
        # Outer ear cup
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=18, radius=1.0, location=(0, 0, 0))
        ear = bpy.context.active_object
        ear.name = f"Ear_{side}"
        bm = bmesh.new()
        bm.from_mesh(ear.data)
        for v in bm.verts:
            x, y, z = v.co.x, v.co.y, v.co.z
            # Wide, plump rounded chinchilla ear (like a soft leaf/oval paddle)
            w_mod = 0.90 + 0.28 * max(0.0, z)
            ex = x * 0.135 * w_mod
            ez = (z + 0.78) * 0.142
            cup = 0.046 * (x * x + (z * 0.65) ** 2)
            ey = y * 0.020 - cup
            v.co = Vector((ex, ey, ez))
        bm.to_mesh(ear.data)
        bm.free()
        set_smooth(ear)
        ear.data.materials.append(mat_ear_outer)
        attach(ear, ear_pivot, (0, 0, 0))

        # Dusty pink-grey inner ear
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=1.0, location=(0, 0, 0))
        inner = bpy.context.active_object
        inner.name = f"Ear_{side}_Inner"
        bm = bmesh.new()
        bm.from_mesh(inner.data)
        for v in bm.verts:
            x, y, z = v.co.x, v.co.y, v.co.z
            w_mod = 0.86 + 0.25 * max(0.0, z)
            ex = x * 0.105 * w_mod
            ez = (z + 0.78) * 0.115
            cup = 0.040 * (x * x + (z * 0.65) ** 2)
            ey = y * 0.010 - cup - 0.015
            v.co = Vector((ex, ey, ez))
        bm.to_mesh(inner.data)
        bm.free()
        set_smooth(inner)
        inner.data.materials.append(mat_ear_inner)
        attach(inner, ear_pivot, (0, 0, 0))

    # --- Large Glossy Round Bead Eyes + Catchlights ---
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        eye = create_sphere(
            f"Eye_{side}",
            radius=0.056,
            loc=(sign * 0.125, -0.235, 0.115),
            scale=(0.94, 0.76, 1.06),
            segs=22,
            rings=16,
            mat=mat_eye,
            parent=head_pivot,
        )
        create_sphere(
            f"EyeSpec_{side}",
            radius=0.014,
            loc=(sign * -0.010, -0.038, 0.018),
            segs=10,
            rings=8,
            mat=mat_eye_spec,
            parent=eye,
        )

    # --- Cute Small Pink-Grey Nose ---
    create_sphere(
        "Nose",
        radius=0.036,
        loc=(0, -0.345, 0.035),
        scale=(1.18, 0.72, 0.78),
        segs=16,
        rings=12,
        mat=mat_nose,
        parent=head_pivot,
    )

    # --- Long Sweeping Dark Chinchilla Whiskers (14 whiskers) ---
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        for idx, (dz, dy, pitch, yaw, length) in enumerate([
            (0.022, -0.30, 8, 16, 0.28),
            (0.013, -0.31, 3, 26, 0.35),
            (0.004, -0.315, -2, 34, 0.38),
            (-0.004, -0.31, -8, 24, 0.34),
            (-0.013, -0.305, -14, 14, 0.28),
            (0.017, -0.29, 12, 42, 0.30),
            (-0.009, -0.295, -10, 44, 0.29),
        ]):
            pts = []
            for s in range(7):
                t = s / 6.0
                r = 0.0024 * (1.0 - 0.68 * t)
                wx = sign * (0.048 + t * length * math.cos(math.radians(yaw)))
                wy = dy + t * length * math.sin(math.radians(yaw)) * 0.55
                wz = 0.035 + dz + t * length * math.sin(math.radians(pitch)) - 0.048 * (t ** 2)
                pts.append((Vector((wx, wy, wz)), r))
            create_tube(f"Whisker_{side}_{idx}", pts, n_rad=5, mat=mat_whisker, parent=head_pivot)

    # --- Silky-Smooth Fluffy Upward-Curling Chinchilla Tail (16 smooth spine samples) ---
    tail_pivot = add_empty("Tail_Pivot", (0, 0.30, 0.16), parent=body_pivot)
    tail_pts = []
    for i in range(16):
        t = i / 15.0
        # Smooth upward J-curl curving back (+Y) and soaring up (+Z)
        ty = 0.02 + 0.44 * math.sin(t * math.pi * 0.72) + 0.06 * t
        tz = -0.02 - 0.06 * math.sin(t * math.pi) + 0.56 * (t ** 1.85)
        rad = 0.072 + 0.056 * math.sin(t * math.pi * 0.85)
        if i == 15:
            rad = 0.018
        tail_pts.append((Vector((0, ty, tz)), rad))
    create_tube("FatChong_Tail", tail_pts, n_rad=20, mat=mat_tail, parent=tail_pivot, stretch_up=1.22, uv_map=True)

    # --- Hind Feet (Snugly planted right beneath FatChong's fluffy bottom at Z=0!) ---
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        foot_pivot = add_empty(f"Foot_{side}_Pivot", (sign * 0.17, -0.04, 0.04), parent=root)
        create_sphere(
            f"Foot_{side}",
            radius=0.068,
            loc=(0, -0.08, -0.005),
            rot=(0, 0, math.radians(sign * -14)),
            scale=(0.86, 1.85, 0.50),
            segs=16,
            rings=12,
            mat=mat_paw,
            parent=foot_pivot,
        )
        for ti, dx in enumerate([-0.026, 0.0, 0.026]):
            create_sphere(
                f"FootToe_{side}_{ti}",
                radius=0.017,
                loc=(dx + sign * 0.02, -0.19, -0.018),
                scale=(0.85, 1.35, 0.72),
                segs=10,
                rings=8,
                mat=mat_paw,
                parent=foot_pivot,
            )

    # --- Weapon Pivot in FRONT of FatChong's Chest (Both Paws Gripping the Greatsword!) ---
    weapon_pivot = add_empty("Weapon_Pivot", (0.0, -0.35, 0.44), parent=body_pivot)
    # Diagonal heroic two-handed greatsword stance (angled cleanly out to FatChong's right shoulder, ZERO clipping!)
    sword_holder = add_empty(
        "Greatsword_Holder",
        loc=(-0.10, -0.15, 0.01),
        rot=(math.radians(14), math.radians(-40), math.radians(10)),
        parent=weapon_pivot,
    )

    # Cute tiny paws wrapped RIGHT AROUND the leather hilt!
    for side, sign, pz in [("L", 1.0, 0.055), ("R", -1.0, -0.045)]:
        paw = create_sphere(
            f"Paw_{side}",
            radius=0.046,
            loc=(sign * 0.036, 0.018, pz),
            scale=(1.15, 1.15, 0.88),
            segs=16,
            rings=12,
            mat=mat_paw,
            parent=sword_holder,
        )
        for fi, fz in enumerate([-0.014, 0.0, 0.014]):
            create_sphere(
                f"PawFinger_{side}_{fi}",
                radius=0.014,
                loc=(-sign * 0.024, -0.028, fz),
                scale=(1.2, 0.9, 0.8),
                segs=8,
                rings=6,
                mat=mat_paw,
                parent=paw,
            )

    # Ironbound Applewood Greatsword (built purely in sword_holder local space!)
    create_sphere("Sword_Pommel", radius=0.056, loc=(0, 0, -0.26), scale=(1.0, 1.0, 1.25), segs=16, rings=12, mat=mat_blade, parent=sword_holder)
    create_cylinder("Sword_Grip", radius=0.030, depth=0.40, loc=(0, 0, -0.04), verts=16, mat=mat_wood, parent=sword_holder)
    for wz in [-0.14, -0.07, 0.0, 0.07]:
        create_cylinder(f"GripWrap_{wz}", radius=0.033, depth=0.025, loc=(0, 0, wz), verts=16, mat=mat_leather, parent=sword_holder)

    # Heavy forged dark iron & applewood crossguard
    create_box("Sword_Guard_Center", size=(0.44, 0.085, 0.095), loc=(0, 0, 0.19), bevel=0.015, mat=mat_blade, parent=sword_holder)
    create_box("Sword_Guard_WingL", size=(0.15, 0.06, 0.065), loc=(0.24, 0, 0.22), rot=(0, math.radians(-22), 0), bevel=0.01, mat=mat_wood, parent=sword_holder)
    create_box("Sword_Guard_WingR", size=(0.15, 0.06, 0.065), loc=(-0.24, 0, 0.22), rot=(0, math.radians(22), 0), bevel=0.01, mat=mat_wood, parent=sword_holder)

    # Broad sculpted diamond-section Greatsword Blade
    bm = bmesh.new()
    blade_mesh = bpy.data.meshes.new("Sword_Blade")
    blade_obj = bpy.data.objects.new("Sword_Blade", blade_mesh)
    bpy.context.scene.collection.objects.link(blade_obj)
    sections = [
        (0.22, 0.130, 0.034),
        (0.55, 0.122, 0.030),
        (1.05, 0.108, 0.025),
        (1.48, 0.084, 0.019),
        (1.74, 0.038, 0.010),
        (1.92, 0.002, 0.002),
    ]
    b_rings = []
    for bz, half_w, half_t in sections:
        b_rings.append((
            bm.verts.new(Vector((-half_w, 0.0, bz))),
            bm.verts.new(Vector((0.0, -half_t, bz))),
            bm.verts.new(Vector((half_w, 0.0, bz))),
            bm.verts.new(Vector((0.0, half_t, bz))),
        ))
    for i in range(len(b_rings) - 1):
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((b_rings[i][k], b_rings[i][kn], b_rings[i + 1][kn], b_rings[i + 1][k]))
    bm.faces.new(b_rings[0][::-1])
    bm.to_mesh(blade_mesh)
    bm.free()
    blade_obj.data.materials.append(mat_blade)
    attach(blade_obj, sword_holder, (0, 0, 0))

    create_box("Sword_Ember_Fuller", size=(0.028, 0.064, 1.18), loc=(0, 0, 0.86), bevel=0.004, mat=mat_ember, parent=sword_holder)
    create_box("Sword_Ridge", size=(0.018, 0.046, 0.30), loc=(0, 0, 0.35), bevel=0.004, mat=mat_edge, parent=sword_holder)

    # Render front-3/4 and back-3/4 turnarounds!
    bpy.context.view_layer.update()
    render_preview(os.path.join(OUT_RENDERS, "fatchong_front.png"), cam_loc=(1.45, -2.55, 1.05), look_at=(0.0, 0.0, 0.65))
    render_preview(os.path.join(OUT_RENDERS, "fatchong_back.png"), cam_loc=(-1.55, 2.35, 1.10), look_at=(0.0, 0.05, 0.62))

    out_path = os.path.join(OUT_MODELS, "fatchong.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_tangents=True)
    print("Exported:", out_path)


# =============================================================================
# 2. BOSS: ASH JUDGE GUNDYR (4.1m Towering Mossy Iron Stag-Knight + Halberd)
# =============================================================================
def build_boss_gundyr():
    reset_scene()
    root = add_empty("Boss_Root", (0, 0, 0))

    mat_armor = make_image_material(
        "Boss_Armor",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        rough_path=os.path.join(TEX_DIR, "dark_iron_moss_rough.png"),
        metallic=0.86,
        normal_strength=0.90,
    )
    mat_dark = make_pbr_material("Boss_Undercloth", (0.08, 0.06, 0.06), roughness=0.94)
    mat_cape = make_pbr_material("Boss_Cape", (0.20, 0.06, 0.06), roughness=0.92)
    mat_antler = make_image_material(
        "Boss_Antler",
        os.path.join(TEX_DIR, "applewood.png"),
        normal_path=os.path.join(TEX_DIR, "applewood_normal.png"),
        roughness=0.84,
        normal_strength=0.9,
    )
    mat_ember = make_pbr_material("Boss_EmberCore", (1.0, 0.25, 0.05), roughness=0.22, emission=(1.0, 0.28, 0.04), emission_strength=6.8)
    mat_steel = make_pbr_material("Boss_HalberdSteel", (0.58, 0.60, 0.65), roughness=0.22, metallic=0.95)

    # Legs (pure local coords relative to Leg_Pivot!)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        leg = add_empty(f"Leg_{side}_Pivot", (sign * 0.42, 0, 1.56), parent=root)
        create_cone(f"Thigh_{side}", 0.21, 0.26, 0.86, loc=(0, 0, -0.38), mat=mat_armor, parent=leg)
        create_sphere(f"Knee_{side}", 0.22, loc=(0, -0.07, -0.78), mat=mat_armor, parent=leg)
        create_cone(f"Shin_{side}", 0.17, 0.22, 0.80, loc=(0, 0.03, -1.16), mat=mat_armor, parent=leg)
        create_box(f"Boot_{side}", (0.34, 0.56, 0.22), loc=(0, -0.08, -1.45), bevel=0.04, mat=mat_armor, parent=leg)

    # Torso Pivot at waist (z = 1.58)
    torso_pivot = add_empty("Torso_Pivot", (0, 0, 1.58), parent=root)
    create_cylinder("Waist", 0.50, 0.48, loc=(0, 0, 0.18), mat=mat_dark, parent=torso_pivot)
    # Tattered weathered dark-crimson knight cape draping down Gundyr's back!
    create_box("Boss_Cape_Main", (1.35, 0.09, 2.35), loc=(0, 0.64, 0.28), rot=(math.radians(11), 0, 0), bevel=0.02, mat=mat_cape, parent=torso_pivot)
    create_box("Boss_Cape_TailL", (0.42, 0.07, 1.65), loc=(0.56, 0.72, -0.15), rot=(math.radians(15), 0, math.radians(-8)), bevel=0.015, mat=mat_cape, parent=torso_pivot)
    create_box("Boss_Cape_TailR", (0.42, 0.07, 1.65), loc=(-0.56, 0.72, -0.15), rot=(math.radians(15), 0, math.radians(8)), bevel=0.015, mat=mat_cape, parent=torso_pivot)

    for k in range(8):
        a = k * 2 * math.pi / 8
        create_box(
            f"Fauld_{k}",
            (0.32, 0.08, 0.74),
            loc=(math.sin(a) * 0.52, -math.cos(a) * 0.50, -0.08),
            rot=(math.radians(9), 0, a),
            bevel=0.02,
            mat=mat_armor,
            parent=torso_pivot,
        )

    # Sculpted Gothic Cuirass & Ribbed Breastplate
    create_cone("Ribcage", 0.54, 0.78, 1.10, loc=(0, 0, 0.78), mat=mat_armor, parent=torso_pivot)
    create_sphere("Chest_Plate", 0.76, loc=(0, -0.06, 0.96), scale=(1.12, 0.78, 0.92), mat=mat_armor, parent=torso_pivot)
    # Jagged glowing ember chest fissure
    create_box("Ember_Scar_Main", (0.12, 0.14, 0.62), loc=(0, -0.60, 0.96), rot=(0, math.radians(14), 0), bevel=0.02, mat=mat_ember, parent=torso_pivot)
    create_box("Ember_Scar_Cross", (0.42, 0.12, 0.10), loc=(0, -0.61, 1.02), rot=(0, math.radians(-18), 0), bevel=0.02, mat=mat_ember, parent=torso_pivot)

    # Massive Layered Gothic Pauldrons
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(
            f"Pauldron_{side}",
            0.52,
            loc=(sign * 0.98, 0.0, 1.24),
            scale=(1.15, 0.94, 0.80),
            mat=mat_armor,
            parent=torso_pivot,
        )
        create_cone(
            f"PauldronSpike_{side}",
            0.12, 0.01, 0.48,
            loc=(sign * 1.18, 0.0, 1.62),
            rot=(0, math.radians(sign * -26), 0),
            mat=mat_armor,
            parent=torso_pivot,
        )

    # Head & Gothic Crested Helm + Connected Curved Stag Antlers!
    head_pivot = add_empty("Head_Pivot", (0, -0.04, 1.56), parent=torso_pivot)
    create_cylinder("Neck", 0.24, 0.30, loc=(0, 0, 0.08), mat=mat_dark, parent=head_pivot)
    create_sphere("Helm_Base", 0.34, loc=(0, -0.02, 0.36), scale=(0.86, 1.02, 1.20), mat=mat_armor, parent=head_pivot)
    create_box("Helm_Crest", (0.08, 0.54, 0.26), loc=(0, 0.02, 0.68), bevel=0.02, mat=mat_armor, parent=head_pivot)
    create_box("Helm_Visor", (0.44, 0.24, 0.12), loc=(0, -0.24, 0.36), bevel=0.02, mat=mat_dark, parent=head_pivot)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(f"BossEye_{side}", 0.048, loc=(sign * 0.11, -0.33, 0.37), mat=mat_ember, parent=head_pivot)
        antler_main = [
            (Vector((sign * 0.18, 0.0, 0.54)), 0.052),
            (Vector((sign * 0.36, 0.03, 0.78)), 0.040),
            (Vector((sign * 0.54, 0.02, 1.04)), 0.028),
            (Vector((sign * 0.62, -0.05, 1.28)), 0.012),
        ]
        create_tube(f"AntlerMain_{side}", antler_main, n_rad=10, mat=mat_antler, parent=head_pivot)
        antler_tine1 = [
            (Vector((sign * 0.36, 0.03, 0.78)), 0.034),
            (Vector((sign * 0.32, -0.14, 1.02)), 0.020),
            (Vector((sign * 0.28, -0.22, 1.18)), 0.008),
        ]
        create_tube(f"AntlerTine1_{side}", antler_tine1, n_rad=8, mat=mat_antler, parent=head_pivot)
        antler_tine2 = [
            (Vector((sign * 0.48, 0.03, 0.96)), 0.026),
            (Vector((sign * 0.68, 0.08, 1.14)), 0.015),
            (Vector((sign * 0.78, 0.06, 1.24)), 0.007),
        ]
        create_tube(f"AntlerTine2_{side}", antler_tine2, n_rad=8, mat=mat_antler, parent=head_pivot)

    # Left Arm
    left_arm = add_empty("LeftArm_Pivot", (0.98, 0, 1.12), parent=torso_pivot)
    create_cylinder("LeftUpperArm", 0.19, 0.80, loc=(0.06, 0, -0.36), rot=(0, math.radians(-8), 0), mat=mat_armor, parent=left_arm)
    create_sphere("LeftElbow", 0.19, loc=(0.11, 0, -0.76), mat=mat_armor, parent=left_arm)
    create_cylinder("LeftForearm", 0.17, 0.76, loc=(0.11, -0.18, -1.08), rot=(math.radians(28), 0, 0), mat=mat_armor, parent=left_arm)
    create_sphere("LeftGauntlet", 0.21, loc=(0.11, -0.36, -1.42), mat=mat_armor, parent=left_arm)

    # Right Arm + Giant 4.6m Poleaxe / Halberd
    right_arm = add_empty("RightArm_Pivot", (-0.98, 0, 1.12), parent=torso_pivot)
    create_cylinder("RightUpperArm", 0.19, 0.80, loc=(-0.06, 0, -0.36), rot=(0, math.radians(8), 0), mat=mat_armor, parent=right_arm)
    create_sphere("RightElbow", 0.19, loc=(-0.11, 0, -0.76), mat=mat_armor, parent=right_arm)
    create_cylinder("RightForearm", 0.17, 0.76, loc=(-0.11, -0.20, -1.06), rot=(math.radians(32), 0, 0), mat=mat_armor, parent=right_arm)
    create_sphere("RightGauntlet", 0.22, loc=(-0.11, -0.40, -1.38), mat=mat_armor, parent=right_arm)

    halberd = add_empty(
        "Halberd_Pivot",
        loc=(-0.11, -0.40, -1.38),
        rot=(math.radians(24), math.radians(-12), 0),
        parent=right_arm,
    )
    create_cylinder("Halberd_Shaft", 0.055, 4.4, loc=(0, 0, 1.10), verts=14, mat=mat_antler, parent=halberd)
    create_cylinder("Halberd_Collar", 0.095, 0.28, loc=(0, 0, 2.95), verts=14, mat=mat_ember, parent=halberd)
    create_box("Halberd_AxeBlade", (0.075, 0.78, 0.96), loc=(0, -0.36, 3.28), bevel=0.02, mat=mat_steel, parent=halberd)
    create_box("Halberd_BackSpike", (0.065, 0.44, 0.16), loc=(0, 0.24, 3.38), bevel=0.02, mat=mat_armor, parent=halberd)
    create_cone("Halberd_TopSpear", 0.10, 0.008, 0.86, loc=(0, 0, 3.92), mat=mat_steel, parent=halberd)

    bpy.context.view_layer.update()
    render_preview(os.path.join(OUT_RENDERS, "boss_gundyr.png"), cam_loc=(3.8, -6.4, 2.8), look_at=(0.0, 0.0, 2.1), res=(640, 640), samples=18)

    out_path = os.path.join(OUT_MODELS, "boss_gundyr.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True)
    print("Exported:", out_path)


# =============================================================================
# 3. WITHERED HOLLOW SOLDIER (2.1m Patrolling Enemy)
# =============================================================================
def build_hollow_soldier():
    reset_scene()
    root = add_empty("Hollow_Root", (0, 0, 0))
    mat_iron = make_image_material(
        "Hollow_Iron",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        rough_path=os.path.join(TEX_DIR, "dark_iron_moss_rough.png"),
        metallic=0.72,
        normal_strength=0.85,
    )
    mat_cloth = make_pbr_material("Hollow_Cloth", (0.14, 0.12, 0.10), roughness=0.95)
    mat_eye = make_pbr_material("Hollow_Eye", (1.0, 0.65, 0.22), emission=(1.0, 0.60, 0.18), emission_strength=4.5)

    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_cylinder(f"HLeg_{side}", 0.11, 0.92, loc=(sign * 0.20, 0, 0.48), mat=mat_cloth, parent=root)
        create_box(f"HBoot_{side}", (0.18, 0.30, 0.14), loc=(sign * 0.20, -0.05, 0.07), bevel=0.02, mat=mat_iron, parent=root)

    torso = add_empty("Torso_Pivot", (0, 0, 0.92), parent=root)
    create_cylinder("HTorso", 0.26, 0.72, loc=(0, 0, 0.36), mat=mat_iron, parent=torso)
    create_box("HCloak", (0.58, 0.08, 0.85), loc=(0, 0.26, 0.23), rot=(math.radians(10), 0, 0), bevel=0.01, mat=mat_cloth, parent=torso)
    create_sphere("HHelm", 0.20, loc=(0, -0.04, 0.92), scale=(0.9, 1.0, 1.12), mat=mat_iron, parent=torso)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(f"HEye_{side}", 0.028, loc=(sign * 0.065, -0.21, 0.92), mat=mat_eye, parent=torso)

    create_cylinder("HLeftArm", 0.09, 0.65, loc=(0.38, -0.10, 0.33), rot=(math.radians(22), 0, 0), mat=mat_cloth, parent=torso)
    create_box("HShield", (0.10, 0.52, 0.68), loc=(0.46, -0.26, 0.26), bevel=0.02, mat=mat_iron, parent=torso)

    right_arm = add_empty("RightArm_Pivot", (-0.36, 0, 0.60), parent=torso)
    create_cylinder("HRightArm", 0.09, 0.65, loc=(-0.04, -0.12, -0.26), rot=(math.radians(32), 0, 0), mat=mat_cloth, parent=right_arm)
    sword = add_empty("HSword_Pivot", (-0.06, -0.32, -0.50), rot=(math.radians(-78), 0, 0), parent=right_arm)
    create_cylinder("HSwordHilt", 0.026, 0.26, loc=(0, 0, 0.0), mat=mat_cloth, parent=sword)
    create_box("HSwordGuard", (0.26, 0.05, 0.05), loc=(0, 0, 0.14), bevel=0.01, mat=mat_iron, parent=sword)
    create_box("HSwordBlade", (0.075, 0.025, 1.12), loc=(0, 0, 0.72), bevel=0.008, mat=mat_iron, parent=sword)

    out_path = os.path.join(OUT_MODELS, "hollow_soldier.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True)
    print("Exported:", out_path)


# =============================================================================
# 4. ASHEN DUST-BATH BONFIRE (Carved Stone Basin + Volcanic Ash + Coiled Sword)
# =============================================================================
def build_bonfire():
    reset_scene()
    root = add_empty("Bonfire_Root", (0, 0, 0))
    mat_stone = make_image_material(
        "Basin_Stone",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        roughness=0.86,
        metallic=0.14,
        normal_strength=0.95,
    )
    mat_ash = make_pbr_material("Volcanic_Ash", (0.30, 0.29, 0.28), roughness=0.98)
    mat_ember = make_pbr_material("Bonfire_Ember", (1.0, 0.36, 0.05), roughness=0.35, emission=(1.0, 0.38, 0.06), emission_strength=6.8)
    mat_sword = make_pbr_material("Coiled_Sword", (0.22, 0.21, 0.22), roughness=0.30, metallic=0.92)

    create_cylinder("Basin_Base", 0.92, 0.24, loc=(0, 0, 0.12), verts=12, mat=mat_stone, parent=root)
    for k in range(12):
        a = k * 2 * math.pi / 12
        create_box(
            f"BasinRim_{k}",
            (0.46, 0.18, 0.30),
            loc=(math.sin(a) * 0.84, math.cos(a) * 0.84, 0.24),
            rot=(0, 0, -a),
            bevel=0.03,
            mat=mat_stone,
            parent=root,
        )

    create_sphere("Ash_Mound", 0.72, loc=(0, 0, 0.18), scale=(1.0, 1.0, 0.32), segs=24, rings=14, mat=mat_ash, parent=root)
    for idx, (ex, ey, ez, er) in enumerate([
        (0.18, 0.10, 0.32, 0.11),
        (-0.20, 0.15, 0.30, 0.12),
        (0.05, -0.22, 0.31, 0.10),
        (-0.14, -0.14, 0.33, 0.09),
        (0.28, -0.06, 0.26, 0.09),
    ]):
        create_sphere(f"EmberCoal_{idx}", er, loc=(ex, ey, ez), scale=(1.2, 0.9, 0.7), segs=10, rings=8, mat=mat_ember, parent=root)

    cs = add_empty("CoiledSword_Pivot", (0, 0, 0.28), rot=(math.radians(10), math.radians(12), math.radians(20)), parent=root)
    for i in range(12):
        t = i / 11.0
        angle = i * 0.55
        off_x = math.cos(angle) * 0.032 * (1.0 - t * 0.5)
        off_y = math.sin(angle) * 0.032 * (1.0 - t * 0.5)
        create_box(
            f"CoilSeg_{i}",
            (0.065, 0.025, 0.14),
            loc=(off_x, off_y, 0.12 + i * 0.105),
            rot=(0, 0, angle),
            bevel=0.004,
            mat=mat_sword,
            parent=cs,
        )
    create_box("CoiledGuard", (0.48, 0.06, 0.07), loc=(0, 0, 1.38), bevel=0.012, mat=mat_sword, parent=cs)
    create_cylinder("CoiledHilt", 0.030, 0.32, loc=(0, 0, 1.56), mat=mat_sword, parent=cs)
    create_sphere("CoiledPommel", 0.055, loc=(0, 0, 1.74), mat=mat_ember, parent=cs)

    out_path = os.path.join(OUT_MODELS, "bonfire.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True)
    print("Exported:", out_path)


if __name__ == "__main__":
    build_fatchong()
    build_boss_gundyr()
    build_hollow_soldier()
    build_bonfire()
    print("ALL 3D ASSETS REBUILT SUCCESSFULLY!")
