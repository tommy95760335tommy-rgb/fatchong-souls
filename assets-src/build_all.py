"""Build all 3D .glb models for 'Ashen Sanctum: Soul of FatChong' in headless Blender 4.0.2:
  1. public/models/fatchong.glb       — Real pet chinchilla FatChong + toggleable Dark Souls 3
                                        Ashen Knight Outfit (Outfit_Pivot: tattered mantle, iron
                                        pauldron, leather cross-belt, mini Estus flask) + Greatsword
  2. public/models/boss_gundyr.glb    — Ash Judge Gundyr (4.1m mossy gothic iron stag-knight,
                                        sculpted iron mask-helm, chainmail skirt, billowing
                                        tattered crimson cape, ornate crescent halberd)
  3. public/models/hollow_soldier.glb — Withered Lothric Hollow Soldier (2.1m cracked sallet helm,
                                        chainmail hauberk, rusted breastplate, tattered ash surcoat,
                                        gothic kite shield, notched rusted broadsword)
  4. public/models/bonfire.glb        — Ashen Dust-Bath Bonfire (carved stone basin, volcanic ash,
                                        charred skulls & ancient bones, twisted coiled sword)

All children are placed cleanly in LOCAL coordinates relative to their parent pivots.
Exports GLB with tangents enabled for zero NaN issues on Apple Silicon / Metal WebGL.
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
    bsdf.inputs["Roughness"].default_value = max(0.12, roughness)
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
    bsdf.inputs["Roughness"].default_value = max(0.10, roughness)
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


def create_torus(name: str, major_r: float, minor_r: float, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), maj_seg=32, min_seg=12, mat=None, parent=None):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=maj_seg,
        minor_segments=min_seg,
        location=(0, 0, 0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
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


def create_tattered_cape(
    name: str,
    width_top: float,
    width_bot: float,
    length: float,
    billow_y: float = 0.25,
    wrap_curve: float = 0.16,
    fold_amp: float = 0.04,
    fold_freq: float = 5.0,
    tatter_amp: float = 0.14,
    thickness: float = 0.024,
    segs_u: int = 16,
    segs_v: int = 12,
    mat=None,
    parent=None,
    loc=(0, 0, 0),
    rot=(0, 0, 0),
):
    """Sculpt a solidified, wave-folded Dark Souls tattered cloth cape/tabard with ragged hem."""
    bm = bmesh.new()
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    uv_layer = bm.loops.layers.uv.verify()

    grid = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        row = []
        w = width_top * (1.0 - v) + width_bot * v
        for iu in range(segs_u + 1):
            u = iu / segs_u
            su = (u - 0.5) * 2.0  # -1..1
            x = su * (w * 0.5)
            # Wrap gently around back & billow backward (+Y)
            wrap = -wrap_curve * (1.0 - v * 0.65) * (su * su)
            fold = fold_amp * (0.25 + 0.75 * v) * math.sin(u * math.pi * fold_freq + v * 1.4)
            y = billow_y * (v ** 1.35) + wrap + fold
            # Jagged ragged torn hem notches near bottom
            tatter = 0.0
            if v > 0.62:
                notch = abs(math.sin(u * math.pi * 6.5 + 0.7)) * 0.65 + abs(math.sin(u * math.pi * 13.0)) * 0.35
                tatter = tatter_amp * ((v - 0.62) / 0.38) * (1.0 - notch)
            z = -v * length + tatter
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        v0 = iv / segs_v
        v1 = (iv + 1) / segs_v
        for iu in range(segs_u):
            u0 = iu / segs_u
            u1 = (iu + 1) / segs_u
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    bm.to_mesh(mesh)
    bm.free()

    # Solidify for clean two-sided cloth silhouette
    solid = obj.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = thickness
    solid.offset = 0.0
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=solid.name)

    set_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    return attach(obj, parent, loc, rot)


def create_kite_shield(name: str, mat_face, mat_rim, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Build a curved Dark Souls gothic pointed kite shield with embossed iron cross rim."""
    holder = add_empty(name, loc, rot, parent=parent)
    bm = bmesh.new()
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    obj = bpy.data.objects.new(f"{name}_Mesh", mesh)
    bpy.context.scene.collection.objects.link(obj)
    uv_layer = bm.loops.layers.uv.verify()

    # Pointed heater/kite profile along Z from top (+0.38) to pointed tip (-0.42)
    profile_rows = [
        (0.38, 0.25),
        (0.24, 0.28),
        (0.06, 0.26),
        (-0.14, 0.20),
        (-0.30, 0.11),
        (-0.44, 0.012),
    ]
    segs_u = 8
    grid = []
    for iz, (pz, half_w) in enumerate(profile_rows):
        row = []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            su = (u - 0.5) * 2.0
            px = su * half_w
            # Convex shield curvature outward along +Y (or local normal)
            py = 0.065 * (1.0 - su * su)
            row.append(bm.verts.new(Vector((px, py, pz))))
        grid.append(row)

    for iz in range(len(profile_rows) - 1):
        v0 = iz / (len(profile_rows) - 1)
        v1 = (iz + 1) / (len(profile_rows) - 1)
        for iu in range(segs_u):
            u0 = iu / segs_u
            u1 = (iu + 1) / segs_u
            f = bm.faces.new((grid[iz][iu], grid[iz][iu + 1], grid[iz + 1][iu + 1], grid[iz + 1][iu]))
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    bm.to_mesh(mesh)
    bm.free()
    solid = obj.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = 0.042
    solid.offset = 0.0
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=solid.name)
    set_smooth(obj)
    obj.data.materials.append(mat_face)
    attach(obj, holder)

    # Raised embossed gothic iron cross & central boss
    create_box(f"{name}_CrossV", (0.045, 0.036, 0.72), loc=(0, 0.072, -0.02), bevel=0.008, mat=mat_rim, parent=holder)
    create_box(f"{name}_CrossH", (0.44, 0.036, 0.045), loc=(0, 0.065, 0.14), bevel=0.008, mat=mat_rim, parent=holder)
    create_sphere(f"{name}_Boss", 0.058, loc=(0, 0.088, 0.14), scale=(1.0, 0.65, 1.0), segs=14, rings=10, mat=mat_rim, parent=holder)
    return holder


def render_preview(filepath: str, cam_loc, look_at, res=(720, 720), samples=24):
    scene = bpy.context.scene
    bpy.ops.object.light_add(type="AREA", location=(cam_loc[0] + 2.5, cam_loc[1] - 1.5, cam_loc[2] + 2.8))
    key = bpy.context.active_object
    key.data.energy = 260
    key.data.color = (0.96, 0.90, 0.82)
    key.data.size = 3.0
    key.rotation_euler = (Vector(look_at) - key.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(cam_loc[0] - 3.0, cam_loc[1] + 2.0, cam_loc[2] + 1.5))
    rim = bpy.context.active_object
    rim.data.energy = 210
    rim.data.color = (1.0, 0.62, 0.30)
    rim.data.size = 2.5
    rim.rotation_euler = (Vector(look_at) - rim.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(0, -3.5, 1.2))
    fill = bpy.context.active_object
    fill.data.energy = 90
    fill.data.color = (0.72, 0.78, 0.88)
    fill.data.size = 4.0
    fill.rotation_euler = (Vector(look_at) - fill.location).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.075, 0.078, 0.088, 1.0)
    bg.inputs["Strength"].default_value = 0.75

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
# 1. FATCHONG (CHINCHILLA + TOGGLEABLE DS3 ASHEN KNIGHT OUTFIT + GREATSWORD)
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
    mat_eye = make_pbr_material("Eye_Gloss", (0.012, 0.012, 0.015), roughness=0.10, metallic=0.08)
    mat_eye_spec = make_pbr_material("Eye_Spec", (1.0, 1.0, 1.0), roughness=0.12, emission=(1, 1, 1), emission_strength=1.1)
    mat_nose = make_pbr_material("Nose_PinkGrey", (0.60, 0.44, 0.45), roughness=0.52)
    mat_paw = make_pbr_material("Paw_Skin", (0.68, 0.58, 0.58), roughness=0.66)
    mat_whisker = make_pbr_material("Whisker_Dark", (0.12, 0.12, 0.13), roughness=0.45)

    # Dark Souls 3 Outfit & Greatsword Materials
    mat_wood = make_image_material(
        "Applewood_Hilt",
        os.path.join(TEX_DIR, "applewood.png"),
        normal_path=os.path.join(TEX_DIR, "applewood_normal.png"),
        roughness=0.76,
        normal_strength=0.85,
    )
    mat_blade = make_image_material(
        "DarkIron_Blade",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        rough_path=os.path.join(TEX_DIR, "dark_iron_moss_rough.png"),
        metallic=0.88,
        normal_strength=0.85,
    )
    mat_edge = make_pbr_material("Blade_Edge", (0.62, 0.63, 0.66), roughness=0.22, metallic=0.95)
    mat_ember = make_pbr_material("Ember_Rune", (1.0, 0.45, 0.12), roughness=0.25, emission=(1.0, 0.42, 0.08), emission_strength=6.2)
    mat_brass = make_pbr_material("Tarnished_Brass", (0.48, 0.36, 0.18), roughness=0.38, metallic=0.88)
    mat_estus_glow = make_pbr_material("Estus_Flask_Glow", (1.0, 0.62, 0.14), roughness=0.20, emission=(1.0, 0.58, 0.10), emission_strength=3.6)

    mat_ash_cloak = make_image_material(
        "Ashen_Knight_Cloak",
        os.path.join(TEX_DIR, "tattered_cloth_ash.png"),
        normal_path=os.path.join(TEX_DIR, "tattered_cloth_ash_normal.png"),
        rough_path=os.path.join(TEX_DIR, "tattered_cloth_ash_rough.png"),
        roughness=0.90,
        metallic=0.0,
        normal_strength=0.85,
    )
    mat_crimson_scarf = make_image_material(
        "Ashen_Knight_Scarf",
        os.path.join(TEX_DIR, "tattered_cloth_crimson.png"),
        normal_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_normal.png"),
        rough_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_rough.png"),
        roughness=0.90,
        metallic=0.0,
        normal_strength=0.80,
    )
    mat_leather = make_image_material(
        "Worn_Leather",
        os.path.join(TEX_DIR, "worn_leather.png"),
        normal_path=os.path.join(TEX_DIR, "worn_leather_normal.png"),
        rough_path=os.path.join(TEX_DIR, "worn_leather_rough.png"),
        roughness=0.72,
        metallic=0.04,
        normal_strength=0.75,
    )

    # --- Body Pivot ---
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

    # --- Head Pivot ---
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

    assign_cylindrical_uv(body, z_min=0.05, z_max=1.06, center_y=0.0)
    assign_cylindrical_uv(head, z_min=0.05, z_max=1.06, center_y=-0.04)

    # --- Big Wide Rounded Chinchilla Ears ---
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        ear_pivot = add_empty(
            f"Ear_{side}_Pivot",
            loc=(sign * 0.175, 0.01, 0.21),
            rot=(math.radians(-14), math.radians(sign * -40), math.radians(sign * -18)),
            parent=head_pivot,
        )
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=18, radius=1.0, location=(0, 0, 0))
        ear = bpy.context.active_object
        ear.name = f"Ear_{side}"
        bm = bmesh.new()
        bm.from_mesh(ear.data)
        for v in bm.verts:
            x, y, z = v.co.x, v.co.y, v.co.z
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

    # --- Silky-Smooth Fluffy Upward-Curling Chinchilla Tail ---
    tail_pivot = add_empty("Tail_Pivot", (0, 0.30, 0.16), parent=body_pivot)
    tail_pts = []
    for i in range(16):
        t = i / 15.0
        ty = 0.02 + 0.44 * math.sin(t * math.pi * 0.72) + 0.06 * t
        tz = -0.02 - 0.06 * math.sin(t * math.pi) + 0.56 * (t ** 1.85)
        rad = 0.072 + 0.056 * math.sin(t * math.pi * 0.85)
        if i == 15:
            rad = 0.018
        tail_pts.append((Vector((0, ty, tz)), rad))
    create_tube("FatChong_Tail", tail_pts, n_rad=20, mat=mat_tail, parent=tail_pivot, stretch_up=1.22, uv_map=True)

    # =========================================================================
    # TOGGLEABLE DARK SOULS 3 ASHEN KNIGHT OUTFIT (Outfit_Pivot — Toggle via C)
    # Keeps FatChong's cute face, ears, white chest collar & curled tail clear!
    # =========================================================================
    outfit_pivot = add_empty("Outfit_Pivot", (0, 0, 0), parent=body_pivot)

    # 1. Weathered Crimson-Charcoal Shoulder Cowl / Scarf Collar (wraps shoulders & upper back, open at white chest)
    create_torus(
        "Outfit_CowlCollar",
        major_r=0.315,
        minor_r=0.058,
        loc=(0.0, 0.01, 0.645),
        rot=(math.radians(14), 0, 0),
        scale=(1.04, 1.08, 0.82),
        maj_seg=32,
        min_seg=12,
        mat=mat_crimson_scarf,
        parent=outfit_pivot,
    )
    # Tarnished brass cloak clasp pin at upper-left chest
    create_sphere("Outfit_ClaspPin", 0.042, loc=(0.18, -0.25, 0.61), scale=(1.1, 0.65, 1.1), segs=16, rings=12, mat=mat_brass, parent=outfit_pivot)
    create_sphere("Outfit_ClaspGem", 0.018, loc=(0.18, -0.275, 0.61), segs=12, rings=8, mat=mat_ember, parent=outfit_pivot)

    # 2. Split Twin-Tail Tattered Ashen Knight Cloak (drapes smoothly left & right of FatChong's curled tail!)
    create_tattered_cape(
        "Outfit_Cape_L",
        width_top=0.30,
        width_bot=0.40,
        length=0.58,
        billow_y=0.24,
        wrap_curve=0.08,
        fold_amp=0.025,
        fold_freq=4.0,
        tatter_amp=0.085,
        thickness=0.016,
        segs_u=12,
        segs_v=10,
        mat=mat_ash_cloak,
        parent=outfit_pivot,
        loc=(0.19, 0.23, 0.66),
        rot=(math.radians(8), math.radians(-10), math.radians(-26)),
    )
    create_tattered_cape(
        "Outfit_Cape_R",
        width_top=0.30,
        width_bot=0.40,
        length=0.58,
        billow_y=0.24,
        wrap_curve=0.08,
        fold_amp=0.025,
        fold_freq=4.0,
        tatter_amp=0.085,
        thickness=0.016,
        segs_u=12,
        segs_v=10,
        mat=mat_ash_cloak,
        parent=outfit_pivot,
        loc=(-0.19, 0.23, 0.66),
        rot=(math.radians(8), math.radians(10), math.radians(26)),
    )
    # Short upper-back hood mantle bridging the shoulders above the tail
    create_tattered_cape(
        "Outfit_ShoulderMantle",
        width_top=0.48,
        width_bot=0.62,
        length=0.28,
        billow_y=0.18,
        wrap_curve=0.14,
        fold_amp=0.020,
        fold_freq=5.0,
        tatter_amp=0.045,
        thickness=0.018,
        segs_u=14,
        segs_v=8,
        mat=mat_crimson_scarf,
        parent=outfit_pivot,
        loc=(0.0, 0.28, 0.675),
        rot=(math.radians(15), 0, 0),
    )

    # 3. Asymmetrical Layered Fluted Iron Pauldron on FatChong's Left Shoulder
    pauldron_piv = add_empty("Outfit_Pauldron_L", (0.33, -0.01, 0.59), rot=(math.radians(6), math.radians(-26), math.radians(-8)), parent=outfit_pivot)
    create_sphere("Outfit_Pauldron_Main", 0.145, loc=(0, 0, 0.02), scale=(1.12, 1.18, 0.66), segs=22, rings=14, mat=mat_blade, parent=pauldron_piv)
    create_sphere("Outfit_Pauldron_Lame", 0.135, loc=(0.045, 0, -0.055), scale=(1.05, 1.10, 0.50), segs=20, rings=12, mat=mat_blade, parent=pauldron_piv)
    create_box("Outfit_Pauldron_Ridge", (0.028, 0.25, 0.042), loc=(0.0, 0.0, 0.10), bevel=0.006, mat=mat_brass, parent=pauldron_piv)
    for rz in [-0.07, 0.0, 0.07]:
        create_sphere(f"Outfit_Rivet_{rz}", 0.012, loc=(0.13, rz, -0.03), segs=8, rings=6, mat=mat_brass, parent=pauldron_piv)

    # 4. Aged Worn Leather Waist Belt + Tarnished Brass Buckle + Hip Mini Estus Flask!
    create_torus(
        "Outfit_WaistBelt",
        major_r=0.412,
        minor_r=0.036,
        loc=(0.0, 0.042, 0.27),
        rot=(math.radians(4), 0, 0),
        scale=(1.02, 1.01, 1.45),
        maj_seg=36,
        min_seg=12,
        mat=mat_leather,
        parent=outfit_pivot,
    )
    # Front-left brass belt buckle (offset slightly left so it doesn't collide with sword pommel)
    create_box("Outfit_BeltBuckle", (0.095, 0.048, 0.092), loc=(0.16, -0.35, 0.265), rot=(0, 0, math.radians(-24)), bevel=0.012, mat=mat_brass, parent=outfit_pivot)
    # Small leather pouch on left hip
    create_box("Outfit_HipPouch", (0.085, 0.12, 0.125), loc=(0.41, 0.05, 0.23), rot=(0, math.radians(-14), 0), bevel=0.018, mat=mat_leather, parent=outfit_pivot)
    create_sphere("Outfit_PouchClasp", 0.018, loc=(0.455, 0.05, 0.23), segs=8, rings=6, mat=mat_brass, parent=outfit_pivot)

    # Diagonal Leather Cross-Baldric Strap (from left pauldron down to right hip)
    create_torus(
        "Outfit_Baldric",
        major_r=0.395,
        minor_r=0.022,
        loc=(0.0, 0.025, 0.45),
        rot=(math.radians(10), math.radians(46), math.radians(-8)),
        scale=(1.02, 1.03, 1.12),
        maj_seg=36,
        min_seg=10,
        mat=mat_leather,
        parent=outfit_pivot,
    )

    # Mini Glowing Golden Timothy Estus Flask strapped to FatChong's Right Hip!
    flask_piv = add_empty("Outfit_MiniEstus", (-0.425, 0.06, 0.23), rot=(math.radians(12), math.radians(18), 0), parent=outfit_pivot)
    create_sphere("MiniEstus_Body", 0.056, loc=(0, 0, -0.03), scale=(1.0, 0.92, 1.15), segs=16, rings=12, mat=mat_estus_glow, parent=flask_piv)
    create_cylinder("MiniEstus_Neck", 0.024, 0.055, loc=(0, 0, 0.045), verts=12, mat=mat_brass, parent=flask_piv)
    create_cylinder("MiniEstus_Cork", 0.028, 0.022, loc=(0, 0, 0.078), verts=12, mat=mat_wood, parent=flask_piv)

    # --- Hind Feet ---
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

    # --- Weapon Pivot in FRONT of FatChong's Chest ---
    weapon_pivot = add_empty("Weapon_Pivot", (0.0, -0.35, 0.44), parent=body_pivot)
    sword_holder = add_empty(
        "Greatsword_Holder",
        loc=(-0.10, -0.15, 0.01),
        rot=(math.radians(14), math.radians(-40), math.radians(10)),
        parent=weapon_pivot,
    )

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

    # Upgraded Ironbound Applewood Greatsword
    create_sphere("Sword_Pommel", radius=0.058, loc=(0, 0, -0.26), scale=(1.0, 1.0, 1.25), segs=16, rings=12, mat=mat_brass, parent=sword_holder)
    create_cylinder("Sword_Grip", radius=0.030, depth=0.40, loc=(0, 0, -0.04), verts=16, mat=mat_wood, parent=sword_holder)
    for wz in [-0.15, -0.08, -0.01, 0.06]:
        create_cylinder(f"GripWrap_{wz}", radius=0.033, depth=0.025, loc=(0, 0, wz), verts=16, mat=mat_leather, parent=sword_holder)

    # Gothic forged dark iron & brass crossguard
    create_box("Sword_Guard_Center", size=(0.46, 0.088, 0.095), loc=(0, 0, 0.19), bevel=0.015, mat=mat_blade, parent=sword_holder)
    create_box("Sword_Guard_WingL", size=(0.16, 0.06, 0.065), loc=(0.26, 0, 0.23), rot=(0, math.radians(-24), 0), bevel=0.01, mat=mat_brass, parent=sword_holder)
    create_box("Sword_Guard_WingR", size=(0.16, 0.06, 0.065), loc=(-0.26, 0, 0.23), rot=(0, math.radians(24), 0), bevel=0.01, mat=mat_brass, parent=sword_holder)
    create_sphere("Sword_Guard_Gem", 0.032, loc=(0, -0.046, 0.19), scale=(1.0, 0.5, 1.3), segs=12, rings=8, mat=mat_ember, parent=sword_holder)

    # Broad sculpted diamond-section Greatsword Blade
    bm = bmesh.new()
    blade_mesh = bpy.data.meshes.new("Sword_Blade")
    blade_obj = bpy.data.objects.new("Sword_Blade", blade_mesh)
    bpy.context.scene.collection.objects.link(blade_obj)
    sections = [
        (0.22, 0.132, 0.035),
        (0.55, 0.124, 0.030),
        (1.05, 0.110, 0.025),
        (1.48, 0.085, 0.019),
        (1.74, 0.038, 0.010),
        (1.94, 0.002, 0.002),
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

    create_box("Sword_Ember_Fuller", size=(0.028, 0.064, 1.20), loc=(0, 0, 0.87), bevel=0.004, mat=mat_ember, parent=sword_holder)
    create_box("Sword_Ridge", size=(0.018, 0.048, 0.32), loc=(0, 0, 0.35), bevel=0.004, mat=mat_edge, parent=sword_holder)

    bpy.context.view_layer.update()
    render_preview(os.path.join(OUT_RENDERS, "fatchong_front.png"), cam_loc=(1.45, -2.55, 1.05), look_at=(0.0, 0.0, 0.65))
    render_preview(os.path.join(OUT_RENDERS, "fatchong_back.png"), cam_loc=(-1.55, 2.35, 1.10), look_at=(0.0, 0.05, 0.62))

    out_path = os.path.join(OUT_MODELS, "fatchong.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_tangents=True)
    print("Exported:", out_path)


# =============================================================================
# 2. BOSS: ASH JUDGE GUNDYR (4.1m Mossy Gothic Iron Knight + Billowing Cape)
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
        normal_strength=0.95,
    )
    mat_chainmail = make_image_material(
        "Boss_Chainmail",
        os.path.join(TEX_DIR, "chainmail.png"),
        normal_path=os.path.join(TEX_DIR, "chainmail_normal.png"),
        rough_path=os.path.join(TEX_DIR, "chainmail_rough.png"),
        metallic=0.78,
        normal_strength=1.0,
    )
    mat_cape = make_image_material(
        "Boss_Cape",
        os.path.join(TEX_DIR, "tattered_cloth_crimson.png"),
        normal_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_normal.png"),
        rough_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_rough.png"),
        roughness=0.90,
        metallic=0.0,
        normal_strength=0.85,
    )
    mat_leather = make_image_material(
        "Boss_Leather",
        os.path.join(TEX_DIR, "worn_leather.png"),
        normal_path=os.path.join(TEX_DIR, "worn_leather_normal.png"),
        rough_path=os.path.join(TEX_DIR, "worn_leather_rough.png"),
        roughness=0.74,
        metallic=0.05,
        normal_strength=0.80,
    )
    mat_dark = make_pbr_material("Boss_Undercloth", (0.06, 0.055, 0.055), roughness=0.94)
    mat_brass = make_pbr_material("Boss_TrimBrass", (0.42, 0.32, 0.16), roughness=0.40, metallic=0.88)
    mat_antler = make_image_material(
        "Boss_Antler",
        os.path.join(TEX_DIR, "applewood.png"),
        normal_path=os.path.join(TEX_DIR, "applewood_normal.png"),
        roughness=0.84,
        normal_strength=0.9,
    )
    # Keep material name "Boss_EmberCore" so BossGundyr.ts pulses Phase 2 embers!
    mat_ember = make_pbr_material("Boss_EmberCore", (1.0, 0.25, 0.05), roughness=0.22, emission=(1.0, 0.28, 0.04), emission_strength=6.8)
    mat_steel = make_pbr_material("Boss_HalberdSteel", (0.54, 0.56, 0.60), roughness=0.24, metallic=0.95)

    # Legs with gothic knee cops & greaves
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        leg = add_empty(f"Leg_{side}_Pivot", (sign * 0.42, 0, 1.56), parent=root)
        create_cone(f"Thigh_{side}", 0.21, 0.26, 0.86, loc=(0, 0, -0.38), mat=mat_armor, parent=leg)
        create_sphere(f"Knee_{side}", 0.23, loc=(0, -0.09, -0.78), scale=(1.0, 1.15, 1.1), mat=mat_armor, parent=leg)
        create_cone(f"KneeSpike_{side}", 0.08, 0.01, 0.24, loc=(0, -0.26, -0.78), rot=(math.radians(90), 0, 0), mat=mat_brass, parent=leg)
        create_cone(f"Shin_{side}", 0.17, 0.22, 0.80, loc=(0, 0.03, -1.16), mat=mat_armor, parent=leg)
        create_box(f"Boot_{side}", (0.34, 0.60, 0.22), loc=(0, -0.10, -1.45), bevel=0.04, mat=mat_armor, parent=leg)

    # Torso Pivot at waist (z = 1.58)
    torso_pivot = add_empty("Torso_Pivot", (0, 0, 1.58), parent=root)
    create_cylinder("Waist_Chainmail", 0.52, 0.54, loc=(0, 0, 0.16), mat=mat_chainmail, parent=torso_pivot)
    create_cone("Chainmail_Skirt", 0.66, 0.52, 0.82, loc=(0, 0, -0.28), verts=24, mat=mat_chainmail, parent=torso_pivot)
    # Heavy leather war-belt & tarnished brass buckle
    create_torus("Boss_WarBelt", major_r=0.55, minor_r=0.075, loc=(0, 0, 0.26), scale=(1.04, 0.96, 1.45), maj_seg=28, min_seg=10, mat=mat_leather, parent=torso_pivot)
    create_box("Boss_BeltBuckle", (0.28, 0.14, 0.24), loc=(0, -0.54, 0.26), bevel=0.03, mat=mat_brass, parent=torso_pivot)

    # Sculpted Billowing Tattered Dark-Crimson Knight Cape (wave-folded cloth + ragged hem!)
    create_tattered_cape(
        "Boss_Cape_Main",
        width_top=1.55,
        width_bot=2.15,
        length=2.75,
        billow_y=0.62,
        wrap_curve=0.28,
        fold_amp=0.11,
        fold_freq=5.0,
        tatter_amp=0.38,
        thickness=0.045,
        segs_u=18,
        segs_v=14,
        mat=mat_cape,
        parent=torso_pivot,
        loc=(0, 0.52, 1.38),
        rot=(math.radians(8), 0, 0),
    )
    # Front tattered crimson surcoat loincloth draping between legs
    create_tattered_cape(
        "Boss_FrontTabard",
        width_top=0.48,
        width_bot=0.56,
        length=1.18,
        billow_y=-0.16,
        wrap_curve=-0.06,
        fold_amp=0.035,
        fold_freq=3.0,
        tatter_amp=0.20,
        thickness=0.032,
        segs_u=10,
        segs_v=8,
        mat=mat_cape,
        parent=torso_pivot,
        loc=(0, -0.55, 0.16),
        rot=(math.radians(-4), 0, 0),
    )

    # 10 Articulated Layered Gothic Fauld Plates
    for k in range(10):
        a = k * 2 * math.pi / 10
        create_box(
            f"Fauld_{k}",
            (0.30, 0.085, 0.78),
            loc=(math.sin(a) * 0.56, -math.cos(a) * 0.54, -0.10),
            rot=(math.radians(10), 0, a),
            bevel=0.02,
            mat=mat_armor,
            parent=torso_pivot,
        )

    # Sculpted Gothic Cuirass, Ribbed Breastplate & Diagonal Cross Straps
    create_cone("Ribcage", 0.55, 0.80, 1.12, loc=(0, 0, 0.78), mat=mat_armor, parent=torso_pivot)
    create_sphere("Chest_Plate", 0.78, loc=(0, -0.06, 0.96), scale=(1.12, 0.78, 0.94), mat=mat_armor, parent=torso_pivot)
    # Ornate bronze-iron gothic gorget collar
    create_torus("Boss_Gorget", major_r=0.44, minor_r=0.095, loc=(0, -0.02, 1.44), rot=(math.radians(8), 0, 0), scale=(1.15, 0.95, 0.90), mat=mat_armor, parent=torso_pivot)
    create_torus("Boss_GorgetRim", major_r=0.47, minor_r=0.032, loc=(0, -0.02, 1.50), rot=(math.radians(8), 0, 0), scale=(1.15, 0.95, 0.90), mat=mat_brass, parent=torso_pivot)

    # Jagged glowing ember chest fissure
    create_box("Ember_Scar_Main", (0.12, 0.16, 0.64), loc=(0, -0.61, 0.96), rot=(0, math.radians(14), 0), bevel=0.02, mat=mat_ember, parent=torso_pivot)
    create_box("Ember_Scar_Cross", (0.44, 0.14, 0.10), loc=(0, -0.62, 1.02), rot=(0, math.radians(-18), 0), bevel=0.02, mat=mat_ember, parent=torso_pivot)

    # Massive Multi-Layered Winged Gothic Pauldrons
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(f"Pauldron_{side}", 0.54, loc=(sign * 0.98, 0.0, 1.24), scale=(1.16, 0.96, 0.80), mat=mat_armor, parent=torso_pivot)
        create_sphere(f"PauldronLame_{side}", 0.44, loc=(sign * 1.08, 0.0, 0.94), scale=(1.08, 0.92, 0.55), mat=mat_armor, parent=torso_pivot)
        create_box(f"PauldronFin_{side}", (0.12, 0.72, 0.24), loc=(sign * 1.02, 0.02, 1.54), rot=(0, math.radians(sign * -18), 0), bevel=0.02, mat=mat_brass, parent=torso_pivot)
        create_cone(
            f"PauldronSpike_{side}",
            0.12, 0.01, 0.54,
            loc=(sign * 1.24, 0.0, 1.66),
            rot=(0, math.radians(sign * -28), 0),
            mat=mat_armor,
            parent=torso_pivot,
        )

    # Head & Solemn Sculpted Iron Face-Mask Crown-Helm + Ancient Stag Antlers
    head_pivot = add_empty("Head_Pivot", (0, -0.04, 1.56), parent=torso_pivot)
    create_cylinder("Neck_Chain", 0.24, 0.30, loc=(0, 0, 0.08), mat=mat_chainmail, parent=head_pivot)
    create_sphere("Helm_Base", 0.35, loc=(0, -0.02, 0.36), scale=(0.86, 1.04, 1.24), mat=mat_armor, parent=head_pivot)
    # Sculpted Gundyr-style iron face mask & gothic crown circlet
    create_box("Helm_FacePlate", (0.34, 0.16, 0.38), loc=(0, -0.26, 0.30), bevel=0.035, mat=mat_armor, parent=head_pivot)
    create_torus("Helm_CrownCirclet", major_r=0.31, minor_r=0.042, loc=(0, -0.02, 0.54), scale=(0.94, 1.08, 1.25), maj_seg=24, min_seg=10, mat=mat_brass, parent=head_pivot)
    for ci in range(6):
        ca = ci * math.pi * 2 / 6
        create_cone(f"Helm_CrownPoint_{ci}", 0.042, 0.006, 0.16, loc=(math.sin(ca) * 0.29, -math.cos(ca) * 0.31 - 0.02, 0.65), mat=mat_brass, parent=head_pivot)
    create_box("Helm_Crest", (0.09, 0.58, 0.30), loc=(0, 0.02, 0.72), bevel=0.02, mat=mat_armor, parent=head_pivot)
    create_box("Helm_VisorSlit", (0.42, 0.20, 0.075), loc=(0, -0.27, 0.38), bevel=0.015, mat=mat_dark, parent=head_pivot)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(f"BossEye_{side}", 0.042, loc=(sign * 0.105, -0.355, 0.38), scale=(1.35, 0.65, 0.48), mat=mat_ember, parent=head_pivot)
        antler_main = [
            (Vector((sign * 0.18, 0.0, 0.54)), 0.056),
            (Vector((sign * 0.38, 0.03, 0.80)), 0.042),
            (Vector((sign * 0.56, 0.02, 1.08)), 0.028),
            (Vector((sign * 0.66, -0.06, 1.34)), 0.012),
        ]
        create_tube(f"AntlerMain_{side}", antler_main, n_rad=10, mat=mat_antler, parent=head_pivot)
        antler_tine1 = [
            (Vector((sign * 0.38, 0.03, 0.80)), 0.036),
            (Vector((sign * 0.34, -0.15, 1.06)), 0.020),
            (Vector((sign * 0.30, -0.24, 1.24)), 0.008),
        ]
        create_tube(f"AntlerTine1_{side}", antler_tine1, n_rad=8, mat=mat_antler, parent=head_pivot)
        antler_tine2 = [
            (Vector((sign * 0.50, 0.03, 0.98)), 0.028),
            (Vector((sign * 0.72, 0.08, 1.18)), 0.015),
            (Vector((sign * 0.82, 0.06, 1.28)), 0.007),
        ]
        create_tube(f"AntlerTine2_{side}", antler_tine2, n_rad=8, mat=mat_antler, parent=head_pivot)

    # Left Arm (Chainmail upper sleeve + heavy plate vambrace + gauntlet)
    left_arm = add_empty("LeftArm_Pivot", (0.98, 0, 1.12), parent=torso_pivot)
    create_cylinder("LeftUpperArm", 0.20, 0.80, loc=(0.06, 0, -0.36), rot=(0, math.radians(-8), 0), mat=mat_chainmail, parent=left_arm)
    create_sphere("LeftElbow", 0.21, loc=(0.11, 0, -0.76), mat=mat_armor, parent=left_arm)
    create_cylinder("LeftForearm", 0.18, 0.76, loc=(0.11, -0.18, -1.08), rot=(math.radians(28), 0, 0), mat=mat_armor, parent=left_arm)
    create_sphere("LeftGauntlet", 0.22, loc=(0.11, -0.36, -1.42), mat=mat_armor, parent=left_arm)

    # Right Arm + Giant 4.6m Ornate Gothic Poleaxe / Halberd
    right_arm = add_empty("RightArm_Pivot", (-0.98, 0, 1.12), parent=torso_pivot)
    create_cylinder("RightUpperArm", 0.20, 0.80, loc=(-0.06, 0, -0.36), rot=(0, math.radians(8), 0), mat=mat_chainmail, parent=right_arm)
    create_sphere("RightElbow", 0.21, loc=(-0.11, 0, -0.76), mat=mat_armor, parent=right_arm)
    create_cylinder("RightForearm", 0.18, 0.76, loc=(-0.11, -0.20, -1.06), rot=(math.radians(32), 0, 0), mat=mat_armor, parent=right_arm)
    create_sphere("RightGauntlet", 0.23, loc=(-0.11, -0.40, -1.38), mat=mat_armor, parent=right_arm)

    halberd = add_empty(
        "Halberd_Pivot",
        loc=(-0.11, -0.40, -1.38),
        rot=(math.radians(24), math.radians(-12), 0),
        parent=right_arm,
    )
    create_cylinder("Halberd_Shaft", 0.055, 4.45, loc=(0, 0, 1.10), verts=14, mat=mat_antler, parent=halberd)
    for bz in [0.2, 1.1, 2.0, 2.75]:
        create_cylinder(f"Halberd_Band_{bz}", 0.068, 0.10, loc=(0, 0, bz), verts=12, mat=mat_brass, parent=halberd)
    create_cylinder("Halberd_Collar", 0.10, 0.30, loc=(0, 0, 2.98), verts=14, mat=mat_ember, parent=halberd)
    create_box("Halberd_AxeBlade", (0.072, 0.84, 1.02), loc=(0, -0.38, 3.30), bevel=0.022, mat=mat_steel, parent=halberd)
    create_box("Halberd_AxeBevel", (0.040, 0.16, 1.06), loc=(0, -0.78, 3.30), bevel=0.012, mat=mat_brass, parent=halberd)
    create_cone("Halberd_BackBeak", 0.11, 0.012, 0.56, loc=(0, 0.30, 3.38), rot=(math.radians(-82), 0, 0), mat=mat_armor, parent=halberd)
    create_cone("Halberd_TopSpear", 0.11, 0.008, 0.92, loc=(0, 0, 3.96), mat=mat_steel, parent=halberd)

    bpy.context.view_layer.update()
    render_preview(os.path.join(OUT_RENDERS, "boss_gundyr.png"), cam_loc=(3.8, -6.4, 2.8), look_at=(0.0, 0.0, 2.1), res=(640, 640), samples=18)

    out_path = os.path.join(OUT_MODELS, "boss_gundyr.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_tangents=True)
    print("Exported:", out_path)


# =============================================================================
# 3. WITHERED LOTHRIC HOLLOW SOLDIER (2.1m Sallet + Chainmail + Surcoat + Kite Shield)
# =============================================================================
def build_hollow_soldier():
    reset_scene()
    root = add_empty("Hollow_Root", (0, 0, 0))

    mat_iron = make_image_material(
        "Hollow_Iron",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        rough_path=os.path.join(TEX_DIR, "dark_iron_moss_rough.png"),
        metallic=0.76,
        normal_strength=0.90,
    )
    mat_chainmail = make_image_material(
        "Hollow_Chainmail",
        os.path.join(TEX_DIR, "chainmail.png"),
        normal_path=os.path.join(TEX_DIR, "chainmail_normal.png"),
        rough_path=os.path.join(TEX_DIR, "chainmail_rough.png"),
        metallic=0.76,
        normal_strength=0.95,
    )
    mat_surcoat = make_image_material(
        "Hollow_Surcoat",
        os.path.join(TEX_DIR, "tattered_cloth_ash.png"),
        normal_path=os.path.join(TEX_DIR, "tattered_cloth_ash_normal.png"),
        rough_path=os.path.join(TEX_DIR, "tattered_cloth_ash_rough.png"),
        roughness=0.92,
        normal_strength=0.80,
    )
    mat_crimson = make_image_material(
        "Hollow_CrimsonRag",
        os.path.join(TEX_DIR, "tattered_cloth_crimson.png"),
        normal_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_normal.png"),
        rough_path=os.path.join(TEX_DIR, "tattered_cloth_crimson_rough.png"),
        roughness=0.92,
        normal_strength=0.75,
    )
    mat_leather = make_image_material(
        "Hollow_Leather",
        os.path.join(TEX_DIR, "worn_leather.png"),
        normal_path=os.path.join(TEX_DIR, "worn_leather_normal.png"),
        rough_path=os.path.join(TEX_DIR, "worn_leather_rough.png"),
        roughness=0.76,
        normal_strength=0.75,
    )
    mat_hollow_skin = make_pbr_material("Hollow_WitheredSkin", (0.10, 0.085, 0.075), roughness=0.92)
    mat_eye = make_pbr_material("Hollow_Eye", (1.0, 0.58, 0.16), emission=(1.0, 0.56, 0.14), emission_strength=4.8)

    # Gaunt Legs with shin wraps, knee guards & rusted sabatons
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_cylinder(f"HThigh_{side}", 0.11, 0.48, loc=(sign * 0.20, 0, 0.72), mat=mat_surcoat, parent=root)
        create_sphere(f"HKnee_{side}", 0.10, loc=(sign * 0.20, -0.04, 0.48), mat=mat_iron, parent=root)
        create_cylinder(f"HShin_{side}", 0.095, 0.42, loc=(sign * 0.20, 0.01, 0.28), mat=mat_leather, parent=root)
        create_box(f"HBoot_{side}", (0.19, 0.34, 0.15), loc=(sign * 0.20, -0.06, 0.075), bevel=0.02, mat=mat_iron, parent=root)

    # Torso Pivot (preserved for HollowEnemy.ts animation!)
    torso = add_empty("Torso_Pivot", (0, 0, 0.92), parent=root)
    # Chainmail hauberk underneath
    create_cylinder("HChainHauberk", 0.26, 0.76, loc=(0, 0, 0.36), mat=mat_chainmail, parent=torso)
    # Battered rusted breastplate over chest
    create_sphere("HBreastplate", 0.31, loc=(0, -0.03, 0.44), scale=(1.04, 0.82, 1.06), mat=mat_iron, parent=torso)
    # Worn leather belt & tarnished iron buckle
    create_torus("HBelt", major_r=0.285, minor_r=0.038, loc=(0, 0, 0.10), scale=(1.02, 0.94, 1.4), maj_seg=24, min_seg=10, mat=mat_leather, parent=torso)
    create_box("HBuckle", (0.11, 0.06, 0.10), loc=(0, -0.28, 0.10), bevel=0.012, mat=mat_iron, parent=torso)

    # Tattered Lothric Shoulder Cloak & Front/Back Surcoat Tabards
    create_tattered_cape(
        "HBackCloak",
        width_top=0.66,
        width_bot=0.82,
        length=1.08,
        billow_y=0.20,
        wrap_curve=0.14,
        fold_amp=0.04,
        fold_freq=4.0,
        tatter_amp=0.18,
        thickness=0.022,
        segs_u=12,
        segs_v=10,
        mat=mat_crimson,
        parent=torso,
        loc=(0, 0.24, 0.68),
        rot=(math.radians(8), 0, 0),
    )
    create_tattered_cape(
        "HFrontTabard",
        width_top=0.34,
        width_bot=0.38,
        length=0.62,
        billow_y=-0.06,
        wrap_curve=-0.04,
        fold_amp=0.02,
        fold_freq=3.0,
        tatter_amp=0.14,
        thickness=0.018,
        segs_u=8,
        segs_v=6,
        mat=mat_surcoat,
        parent=torso,
        loc=(0, -0.27, 0.08),
        rot=(math.radians(-4), 0, 0),
    )

    # Asymmetrical Left Iron Pauldron & Right Layered Shoulder Pad
    create_sphere("HPauldron_L", 0.21, loc=(0.35, 0.0, 0.64), scale=(1.08, 1.0, 0.72), mat=mat_iron, parent=torso)
    create_sphere("HPauldron_R", 0.16, loc=(-0.34, 0.0, 0.63), scale=(1.0, 0.96, 0.65), mat=mat_leather, parent=torso)

    # Cracked Gothic Sallet Helmet + Withered Hollow Face + Glowing Amber Eyes
    create_cylinder("HNeck", 0.11, 0.16, loc=(0, 0, 0.76), mat=mat_chainmail, parent=torso)
    create_sphere("HHeadHollow", 0.165, loc=(0, -0.04, 0.92), scale=(0.86, 0.95, 1.05), mat=mat_hollow_skin, parent=torso)
    # Swept Sallet Helm dome + rear neck lobster tail + arched brow visor revealing glowing eyes
    create_sphere("HSalletDome", 0.215, loc=(0, -0.02, 0.99), scale=(0.94, 1.12, 0.92), mat=mat_iron, parent=torso)
    create_box("HSalletTail", (0.28, 0.26, 0.18), loc=(0, 0.16, 0.88), rot=(math.radians(-24), 0, 0), bevel=0.03, mat=mat_iron, parent=torso)
    create_box("HSalletBrim", (0.28, 0.14, 0.042), loc=(0, -0.17, 1.00), rot=(math.radians(-12), 0, 0), bevel=0.012, mat=mat_iron, parent=torso)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        create_sphere(f"HEye_{side}", 0.026, loc=(sign * 0.058, -0.198, 0.915), scale=(1.15, 0.8, 0.7), mat=mat_eye, parent=torso)

    # Left Arm (Chainmail + Gauntlet) & Curved Gothic Kite Shield
    create_cylinder("HLeftArm", 0.095, 0.64, loc=(0.38, -0.10, 0.36), rot=(math.radians(24), 0, 0), mat=mat_chainmail, parent=torso)
    create_sphere("HLeftGauntlet", 0.105, loc=(0.39, -0.22, 0.14), mat=mat_iron, parent=torso)
    create_kite_shield(
        "HShield",
        mat_face=mat_iron,
        mat_rim=mat_leather,
        parent=torso,
        loc=(0.46, -0.26, 0.26),
        rot=(0, 0, math.radians(-82)),
    )

    # Right Arm Pivot (preserved for HollowEnemy.ts swing animation!) + Notched Rusted Broadsword
    right_arm = add_empty("RightArm_Pivot", (-0.36, 0, 0.60), parent=torso)
    create_cylinder("HRightArm", 0.095, 0.64, loc=(-0.04, -0.12, -0.26), rot=(math.radians(32), 0, 0), mat=mat_chainmail, parent=right_arm)
    create_sphere("HRightGauntlet", 0.105, loc=(-0.06, -0.28, -0.46), mat=mat_iron, parent=right_arm)

    sword = add_empty("HSword_Pivot", (-0.06, -0.32, -0.50), rot=(math.radians(82), 0, 0), parent=right_arm)
    create_sphere("HSwordPommel", 0.042, loc=(0, 0, -0.14), mat=mat_iron, parent=sword)
    create_cylinder("HSwordHilt", 0.026, 0.26, loc=(0, 0, 0.0), mat=mat_leather, parent=sword)
    create_box("HSwordGuard", (0.30, 0.055, 0.055), loc=(0, 0, 0.14), bevel=0.012, mat=mat_iron, parent=sword)
    create_box("HSwordBlade", (0.082, 0.026, 1.15), loc=(0, 0, 0.73), bevel=0.008, mat=mat_iron, parent=sword)

    bpy.context.view_layer.update()
    render_preview(os.path.join(OUT_RENDERS, "hollow_soldier.png"), cam_loc=(1.9, -3.4, 1.55), look_at=(0.0, 0.0, 1.05), res=(640, 640), samples=18)

    out_path = os.path.join(OUT_MODELS, "hollow_soldier.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_tangents=True)
    print("Exported:", out_path)


# =============================================================================
# 4. ASHEN DUST-BATH BONFIRE (Stone Basin + Skulls & Bones + Coiled Sword)
# =============================================================================
def build_bonfire():
    reset_scene()
    root = add_empty("Bonfire_Root", (0, 0, 0))
    mat_stone = make_image_material(
        "Basin_Stone",
        os.path.join(TEX_DIR, "dark_iron_moss.png"),
        normal_path=os.path.join(TEX_DIR, "dark_iron_moss_normal.png"),
        roughness=0.88,
        metallic=0.10,
        normal_strength=0.95,
    )
    mat_ash = make_pbr_material("Volcanic_Ash", (0.24, 0.23, 0.22), roughness=0.98)
    mat_bone = make_pbr_material("Charred_Bone", (0.56, 0.50, 0.42), roughness=0.86)
    mat_bone_dark = make_pbr_material("Skull_Socket", (0.05, 0.04, 0.04), roughness=0.95)
    mat_ember = make_pbr_material("Bonfire_Ember", (1.0, 0.36, 0.05), roughness=0.35, emission=(1.0, 0.38, 0.06), emission_strength=6.8)
    mat_sword = make_pbr_material("Coiled_Sword", (0.20, 0.19, 0.20), roughness=0.32, metallic=0.92)

    create_cylinder("Basin_Base", 0.96, 0.24, loc=(0, 0, 0.12), verts=12, mat=mat_stone, parent=root)
    for k in range(12):
        a = k * 2 * math.pi / 12
        create_box(
            f"BasinRim_{k}",
            (0.48, 0.20, 0.32),
            loc=(math.sin(a) * 0.86, math.cos(a) * 0.86, 0.24),
            rot=(0, 0, -a),
            bevel=0.03,
            mat=mat_stone,
            parent=root,
        )

    create_sphere("Ash_Mound", 0.74, loc=(0, 0, 0.18), scale=(1.0, 1.0, 0.34), segs=24, rings=14, mat=mat_ash, parent=root)

    # Iconic Dark Souls charred bones & weathered skulls nestled in the bonfire ash!
    for idx, (bx, by, bz, rz, ry) in enumerate([
        (0.24, -0.18, 0.30, 0.6, 0.45),
        (-0.28, -0.12, 0.29, -0.8, 0.52),
        (0.10, 0.28, 0.31, 1.9, 0.38),
        (-0.18, 0.24, 0.28, 2.5, 0.48),
        (0.32, 0.08, 0.27, 1.1, 0.60),
    ]):
        create_cylinder(f"BonfireBone_{idx}", 0.032, 0.44, loc=(bx, by, bz), rot=(ry, 0.3, rz), verts=8, mat=mat_bone, parent=root)

    # Two charred skulls resting in the ash pile
    for s_idx, (sx, sy, sz, rot_z) in enumerate([(-0.22, -0.26, 0.34, -0.5), (0.30, 0.18, 0.32, 2.1)]):
        sk = add_empty(f"BonfireSkull_{s_idx}", (sx, sy, sz), rot=(math.radians(-16), 0, rot_z), parent=root)
        create_sphere(f"SkullCranium_{s_idx}", 0.11, loc=(0, 0, 0), scale=(0.92, 1.06, 0.96), segs=14, rings=10, mat=mat_bone, parent=sk)
        create_box(f"SkullJaw_{s_idx}", (0.11, 0.10, 0.07), loc=(0, -0.06, -0.07), bevel=0.015, mat=mat_bone, parent=sk)
        create_sphere(f"SkullEyeL_{s_idx}", 0.028, loc=(0.04, -0.095, 0.01), segs=8, rings=6, mat=mat_bone_dark, parent=sk)
        create_sphere(f"SkullEyeR_{s_idx}", 0.028, loc=(-0.04, -0.095, 0.01), segs=8, rings=6, mat=mat_bone_dark, parent=sk)

    for idx, (ex, ey, ez, er) in enumerate([
        (0.16, 0.10, 0.34, 0.11),
        (-0.18, 0.15, 0.32, 0.12),
        (0.05, -0.20, 0.33, 0.10),
        (-0.12, -0.12, 0.35, 0.09),
        (0.24, -0.06, 0.28, 0.09),
    ]):
        create_sphere(f"EmberCoal_{idx}", er, loc=(ex, ey, ez), scale=(1.2, 0.9, 0.7), segs=10, rings=8, mat=mat_ember, parent=root)

    # Twisted Coiled Sword
    cs = add_empty("CoiledSword_Pivot", (0, 0, 0.28), rot=(math.radians(10), math.radians(12), math.radians(20)), parent=root)
    for i in range(13):
        t = i / 12.0
        angle = i * 0.58
        off_x = math.cos(angle) * 0.036 * (1.0 - t * 0.45)
        off_y = math.sin(angle) * 0.036 * (1.0 - t * 0.45)
        create_box(
            f"CoilSeg_{i}",
            (0.068, 0.026, 0.14),
            loc=(off_x, off_y, 0.12 + i * 0.102),
            rot=(0, 0, angle),
            bevel=0.004,
            mat=mat_sword,
            parent=cs,
        )
    create_box("CoiledGuard", (0.50, 0.062, 0.072), loc=(0, 0, 1.44), bevel=0.012, mat=mat_sword, parent=cs)
    create_cylinder("CoiledHilt", 0.030, 0.34, loc=(0, 0, 1.62), mat=mat_sword, parent=cs)
    create_sphere("CoiledPommel", 0.058, loc=(0, 0, 1.80), mat=mat_ember, parent=cs)

    out_path = os.path.join(OUT_MODELS, "bonfire.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_tangents=True)
    print("Exported:", out_path)


if __name__ == "__main__":
    build_fatchong()
    build_boss_gundyr()
    build_hollow_soldier()
    build_bonfire()
    print("ALL 3D ASSETS REBUILT SUCCESSFULLY!")
