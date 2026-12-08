# Build one judge bust with MPFB and export it as GLB for the web avatar rig.
# Run through build_judges.sh, which sets up Blender, MPFB and the asset packs:
#
#   BLENDER_USER_RESOURCES=... blender --background --python build_judge.py -- <spec.json> <out.glb> [preview.png]
#
# Output contract (frontend/src/features/courtroom-3d/avatar/README.md):
#   single GLB, ARKit-named morph targets, faces +Z, head ~1.8 units tall centred
#   on the origin (the placeholder head's framing), under ~15MB / ~80k triangles.
import bmesh
import bpy
import glob
import json
import math
import os
import sys
from importlib import import_module
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
spec = json.load(open(argv[0]))
out_glb = argv[1]
preview = argv[2] if len(argv) > 2 else None

pkg = [k for k in sys.modules if k.endswith(".mpfb") and k.startswith("bl_ext")][0]
svc = lambda name, cls: getattr(import_module(f"{pkg}.services.{name}"), cls)  # noqa: E731
HumanService = svc("humanservice", "HumanService")
FaceService = svc("faceservice", "FaceService")
ExportService = svc("exportservice", "ExportService")
LocationService = svc("locationservice", "LocationService")
ObjectService = svc("objectservice", "ObjectService")
TargetService = svc("targetservice", "TargetService")

DATA = LocationService.get_user_data()


def asset(subdir, name, ext):
    hits = glob.glob(os.path.join(DATA, subdir, "**", f"{name}.{ext}"), recursive=True)
    if not hits:
        raise SystemExit(f"asset not found: {subdir}/{name}.{ext}")
    return os.path.relpath(hits[0], os.path.join(DATA, subdir))


# --- 1. the human ------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)

info = HumanService._create_default_human_info_dict()
info["phenotype"].update(spec["phenotype"])
info["skin_mhmat"] = asset("skins", spec["skin"], "mhmat")
info["skin_material_type"] = "GAMEENGINE"
info["eyes_material_type"] = "GAMEENGINE"
info["clothes_material_type"] = "GAMEENGINE"
info["alternative_materials"] = {}
info["eyes"] = asset("eyes", "high-poly", "mhclo")
info["eyebrows"] = asset("eyebrows", spec["eyebrows"], "mhclo")
info["eyelashes"] = asset("eyelashes", spec.get("eyelashes", "eyelashes01"), "mhclo")
info["teeth"] = asset("teeth", "teeth_base", "mhclo")
info["tongue"] = asset("tongue", "tongue01", "mhclo")
if spec.get("hair"):
    info["hair"] = asset("hair", spec["hair"], "mhclo")
info["clothes"] = [asset("clothes", c, "mhclo") for c in spec.get("clothes", [])]
# Face-shape modifiers by MPFB target name (data/targets/<group>/), e.g.
# {"target": "head-square", "value": 0.6}. The phenotype alone moves every face
# toward the same average; these are what make one jaw or nose read as its own.
info["targets"] = list(spec.get("targets", []))

settings = HumanService.get_default_deserialization_settings()
settings.update({"subdiv_levels": 0, "override_skin_model": "PRESET", "material_instances": "NEVER"})
basemesh = HumanService.deserialize_from_dict(info, settings)

# --- 2. export copy, in MPFB's own order (exportops/createexportcopy.py) -----
copy = ExportService.create_character_copy(basemesh)
copy = ObjectService.find_object_of_type_amongst_nearest_relatives(copy)
TargetService.bake_targets(copy)  # phenotype into the basis, before face units
# ARKit face units only: speech.ts maps Azure viseme ids onto ARKit shapes, so
# the Microsoft/Oculus viseme packs would only add weight to the file.
FaceService.load_targets(copy, load_microsoft_visemes=False, load_meta_visemes=False, load_arkit_faceunits=True)
FaceService.interpolate_targets(copy)
ExportService.bake_modifiers_remove_helpers(copy, bake_masks=True, bake_subdiv=True, remove_helpers=True, also_proxy=True)

meshes = [o for o in bpy.data.objects if o.type == "MESH" and (o is copy or o.parent is copy)]
for o in list(bpy.data.objects):
    if o not in meshes:
        bpy.data.objects.remove(o, do_unlink=True)

# Unparent and apply transforms so the bust is plain meshes in world space.
for o in meshes:
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = copy
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Keep only basis + ARKit keys (drop any leftover modelling keys).
ARKIT = set(json.load(open(os.path.join(DATA, "packs", "faceunits01.json"))).keys())
for o in meshes:
    keys = o.data.shape_keys
    if not keys:
        continue
    for kb in list(keys.key_blocks)[1:]:
        if kb.name not in ARKIT:
            o.shape_key_remove(kb)

# --- 3. frame the head like the placeholder: 2 units tall, centred, +Z -------
body_top = max(v.co.z for v in copy.data.vertices)
body_bottom = min(v.co.z for v in copy.data.vertices)
body_h = body_top - body_bottom
head_h = body_h * spec.get("head_fraction", 0.13)
head_center_z = body_top - head_h / 2
k = spec.get("head_units", 1.8) / head_h
for o in meshes:
    for v in o.data.vertices:
        v.co = Vector(((v.co.x) * k, (v.co.y) * k, (v.co.z - head_center_z) * k))
    if o.data.shape_keys:
        for kb in o.data.shape_keys.key_blocks:
            for p in kb.data:
                p.co = Vector((p.co.x * k, p.co.y * k, (p.co.z - head_center_z) * k))

# Cut everything below the upper chest. The camera frames down to about -2.
CUT = spec.get("cut_z", -3.0)
for o in list(meshes):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    doomed = [v for v in bm.verts if v.co.z < CUT]
    bmesh.ops.delete(bm, geom=doomed, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    if len(o.data.vertices) == 0:
        meshes.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)

# Fabric and hair should read matte on a bench. Some suit materials ship with
# low roughness and look like vinyl under the rig's key light.
for o in meshes:
    if "high-poly" in o.name:  # eyes keep their wet cornea
        continue
    for slot in o.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                r = node.inputs["Roughness"]
                if not r.is_linked:
                    r.default_value = max(r.default_value, 0.7)
                for name in ("Specular IOR Level", "Specular"):
                    if name in node.inputs and not node.inputs[name].is_linked:
                        node.inputs[name].default_value = min(node.inputs[name].default_value, 0.3)

# Alpha modes for the web. MPFB wires texture alpha into every material, which
# the glTF exporter writes as alphaMode BLEND; three.js then sorts and blends
# the skin, eyes and teeth as if they were glass. Solid parts go OPAQUE; hair,
# brows, lashes and the eyes (whose cornea shell is see-through over the iris) go MASK via a Greater Than node, which the exporter reads as
# an alpha cutoff (TalkingHead's MPFB guide does the same by hand).
CUTOUT = ("eyebrow", "eyelash", "high-poly", spec.get("hair") or "\0")
for o in meshes:
    cutout = any(part in o.name for part in CUTOUT)
    for slot in o.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        tree = mat.node_tree
        for node in tree.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            alpha = node.inputs["Alpha"]
            source = alpha.links[0].from_socket if alpha.is_linked else None
            for link in list(alpha.links):
                tree.links.remove(link)
            if cutout and source is not None:
                clip = tree.nodes.new("ShaderNodeMath")
                clip.operation = "GREATER_THAN"
                clip.inputs[1].default_value = 0.5
                tree.links.new(source, clip.inputs[0])
                tree.links.new(clip.outputs[0], alpha)
            else:
                alpha.default_value = 1.0
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "DITHERED"
        if hasattr(mat, "blend_method"):
            mat.blend_method = "CLIP" if cutout else "OPAQUE"


# Recolouring. The CC0 hair packs come in one or two browns and the suits in
# greys, and a bench of grey-suited, brown-haired judges is why the faces
# looked alike. Recolour the texture itself rather than tinting in the shader:
# the glTF exporter only keeps texture x factor, which can darken a colour but
# never turn a brown grey or a grey suit burgundy.
def _lum(rgb):
    import numpy as np

    return rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def base_colour_images(mat):
    """Image nodes feeding the BSDF's Base Color, not its normal or spec maps."""
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    found, todo = [], [bsdf.inputs["Base Color"]] if bsdf else []
    while todo:
        for link in todo.pop().links:
            node = link.from_node
            if node.type == "TEX_IMAGE" and node.image:
                found.append(node)
            else:
                todo.extend(i for i in node.inputs if i.is_linked)
    return found


def recolour(obj, rgb, select=None, flatten=0.0):
    """Recolour obj's textures toward rgb, keeping their shading.

    select(px) -> bool mask picks which pixels change; default is all of them.
    flatten (0-1) evens out the shading, so a pattern reads as one colour.
    """
    import numpy as np

    target = np.array(rgb, dtype=np.float32)
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        for node in base_colour_images(mat):
            src = node.image
            w, h = src.size
            px = np.empty(w * h * 4, dtype=np.float32)
            src.pixels.foreach_get(px)
            px = px.reshape(-1, 4)
            mask = select(px) if select else np.ones(len(px), dtype=bool)
            mask &= px[:, 3] > 0.5
            if not mask.any():
                continue
            lum = _lum(px[:, :3])
            mean = float(lum[mask].mean()) or 1.0
            shade = (lum[mask] / mean) ** (1.0 - flatten)
            px[mask, :3] = np.clip(target[None, :] * shade[:, None], 0.0, 1.0)
            img = bpy.data.images.new(f"{src.name}-{obj.name}", w, h, alpha=True)
            img.pixels.foreach_set(px.ravel())
            img.pack()
            node.image = img


def fabric_pixels(px):
    """The cloth itself: pixels near the texture's dominant colour.

    Suit textures are atlases of jacket panels plus a white shirt, a patterned
    tie and buttons. The panels cover most of the opaque area, so the median
    colour is the fabric and everything far from it is trim to leave alone.
    """
    import numpy as np

    opaque = px[px[:, 3] > 0.5, :3]
    # Atlas backgrounds are often pure black or white; they are not cloth.
    lum = _lum(opaque)
    body = opaque[(lum > 0.03) & (lum < 0.9)]
    median = np.median(body if len(body) else opaque, axis=0)
    return np.linalg.norm(px[:, :3] - median[None, :], axis=1) < 0.2


def accent_pixels(px):
    """Ties, bow ties and pocket squares: saturated pixels that are not cloth."""
    import numpy as np

    rgb = px[:, :3]
    sat = rgb.max(axis=1) - rgb.min(axis=1)
    # Shirts are bright and ties are not, so lightness keeps a striped shirt out.
    return (sat > 0.12) & (_lum(rgb) < 0.55) & ~fabric_pixels(px)


for o in meshes:
    if spec.get("hair") and spec["hair"] in o.name and spec.get("hair_color"):
        recolour(o, spec["hair_color"])
    if "eyebrow" in o.name and spec.get("brow_color"):
        recolour(o, spec["brow_color"])
    if any(c in o.name for c in spec.get("clothes", [])):
        if spec.get("accent_color"):  # before the fabric, which changes the median
            recolour(o, spec["accent_color"], accent_pixels, flatten=0.7)
        if spec.get("fabric_color"):
            recolour(o, spec["fabric_color"], fabric_pixels)

def eye_landmarks():
    """Centres of the left and right eyeballs, and an eyeball's radius."""
    eyes = next(o for o in meshes if "high-poly" in o.name)
    left = [v.co for v in eyes.data.vertices if v.co.x > 0]
    right = [v.co for v in eyes.data.vertices if v.co.x < 0]
    cl, cr = (sum(vs, Vector()) / len(vs) for vs in (left, right))
    return cl, cr, max((v - cl).length for v in left)


def solid_material(name, rgb, metal=False, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = 1.0 if metal else 0.0
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


# Volume. Scaling the hair out from the skull turns afro01 into a big afro
# without a new asset; nothing else about the hair changes.
if spec.get("hair") and spec.get("hair_scale"):
    hair = next(o for o in meshes if spec["hair"] in o.name)
    sx, sy, sz = spec["hair_scale"] if isinstance(spec["hair_scale"], list) else [spec["hair_scale"]] * 3
    pivot = Vector((0.0, sum(v.co.y for v in copy.data.vertices if v.co.z > 0) / max(1, sum(1 for v in copy.data.vertices if v.co.z > 0)), -0.2))

    def grow(co):
        d = co - pivot
        return pivot + Vector((d.x * sx, d.y * sy, d.z * sz))

    for v in hair.data.vertices:
        v.co = grow(v.co)
    if hair.data.shape_keys:
        for kb in hair.data.shape_keys.key_blocks:
            for pt in kb.data:
                pt.co = grow(pt.co)


# Beard. No CC0 beard ships, so grow one from the face: copy the skin of the
# lower face, keep its ARKit shape keys so it opens with the jaw and follows
# the visemes, and push it out along the skin normal. The landmarks come from
# the shape keys: mouthPucker moves the lips most, mouthSmile pulls the mouth
# corners furthest, and the beard is everything below the nose and in front
# of the ears, minus an ellipse of bare lip.
def build_beard(cfg):
    import numpy as np

    keys = copy.data.shape_keys.key_blocks
    n = len(copy.data.vertices)
    basis = np.empty(n * 3, dtype=np.float32)
    keys[0].data.foreach_get("co", basis)
    basis = basis.reshape(-1, 3)

    def moved(name):
        co = np.empty(n * 3, dtype=np.float32)
        keys[name].data.foreach_get("co", co)
        d = np.linalg.norm(co.reshape(-1, 3) - basis, axis=1)
        return d / (d.max() or 1.0)

    cl, _, eye_r = eye_landmarks()
    x, y, z = basis[:, 0], basis[:, 1], basis[:, 2]
    mouth_z = float(z[moved("mouthPucker") > 0.85].mean())
    mouth_w = float(abs(x[moved("mouthSmileLeft").argmax()]))
    below = z < mouth_z - eye_r * 1.2
    chin_z = float(z[below][y[below].argmin()])

    top_z = mouth_z + eye_r * cfg.get("stache_height", 0.75)
    rise = cfg.get("cheek_rise", 1.2)
    bottom_z = chin_z - eye_r * cfg.get("neck", 1.6)
    back_y = cl.y + eye_r * cfg.get("depth", 4.0)
    lip_w = mouth_w * cfg.get("lip_width", 1.05)
    lip_h = eye_r * cfg.get("lip_height", 0.62)

    bpy.ops.object.select_all(action="DESELECT")
    copy.select_set(True)
    bpy.context.view_layer.objects.active = copy
    bpy.ops.object.duplicate()
    beard = bpy.context.active_object
    beard.name = "Human.beard"

    # Cut the outline with planes rather than deleting whole vertices, which
    # leaves a staircase along the mesh's quads. bisect interpolates the shape
    # keys onto the new vertices, so the cut edge still opens with the jaw.
    bm = bmesh.new()
    bm.from_mesh(beard.data)
    planes = [
        ((0, 0, top_z), (0, 0, 1)),  # moustache line, under the nose
        ((mouth_w, 0, top_z), (-rise, 0, 1)),  # left cheek, rising to the ear
        ((-mouth_w, 0, top_z), (rise, 0, 1)),  # right cheek
        ((0, 0, bottom_z), (0, 0, 1)),  # upper neck
        ((0, back_y, 0), (0, 1, 0)),  # in front of the ears
    ]
    for co, no in planes:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)

    def above(c, plane):
        (px, py, pz), (nx, ny, nz) = plane
        return (c.x - px) * nx + (c.y - py) * ny + (c.z - pz) * nz > 1e-6

    def keep(f):
        c = f.calc_center_median()
        if all(above(c, pl) for pl in planes[:3]):  # above the cheek line
            return False
        if not above(c, planes[3]) or above(c, planes[4]):
            return False
        return (c.x / lip_w) ** 2 + ((c.z - mouth_z) / lip_h) ** 2 >= 1

    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    rim = [v.co.copy() for v in bm.verts if v.is_boundary]
    bm.to_mesh(beard.data)
    bm.free()

    # Thickest at the chin, thinning to nothing at the rim so the beard grows
    # out of the skin rather than sitting on it like a mask.
    m = beard.data
    co = np.array([v.co for v in m.vertices], dtype=np.float32)
    nrm = np.array([v.normal for v in m.vertices], dtype=np.float32)
    rim = np.array(rim, dtype=np.float32)
    to_rim = np.min(np.linalg.norm(co[:, None, :] - rim[None, :, :], axis=2), axis=1)
    fade = np.clip(to_rim / (eye_r * cfg.get("fade", 0.9)), 0.0, 1.0) ** 0.7
    chin = np.array([0.0, co[:, 1].min(), chin_z], dtype=np.float32)
    reach = np.linalg.norm(co - chin, axis=1)
    bulk = 1.0 - 0.5 * (reach / (reach.max() or 1.0))
    push = nrm * (eye_r * cfg.get("thickness", 0.5) * bulk * fade)[:, None]
    for kb in m.shape_keys.key_blocks:
        k = np.empty(len(m.vertices) * 3, dtype=np.float32)
        kb.data.foreach_get("co", k)
        kb.data.foreach_set("co", (k.reshape(-1, 3) + push).ravel())

    # A fine noise texture on the skin's UVs, so it reads as hair, not plastic.
    rng = np.random.default_rng(7)
    size = 256
    noise = sum(
        np.kron(rng.random((size // s, size // s)), np.ones((s, s))) / (i + 1)
        for i, s in enumerate((1, 2, 4, 8))
    )
    noise = 0.72 + 0.4 * (noise - noise.min()) / (np.ptp(noise) or 1.0)
    colour = np.array(cfg.get("color", (0.8, 0.8, 0.8)), dtype=np.float32)
    px = np.ones((size, size, 4), dtype=np.float32)
    px[..., :3] = np.clip(colour[None, None, :] * noise[..., None], 0, 1)
    img = bpy.data.images.new("beard", size, size)
    img.pixels.foreach_set(px.ravel())
    img.pack()
    mat = solid_material("beard", (1, 1, 1), roughness=0.95)
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    m.materials.clear()
    m.materials.append(mat)
    for p in m.polygons:
        p.use_smooth = True
    return beard


if "beard" in spec:
    meshes.append(build_beard(spec["beard"]))


# Earrings: a gold hoop under each lobe. The lobe is the lowest point of the
# ear, and the ear is the widest skin between the eyes and the jaw.
def build_earrings(cfg):
    cl, cr, eye_r = eye_landmarks()
    obj_meshes = []
    for side in (1, -1):
        band = [v.co for v in copy.data.vertices
                if cl.z - eye_r * 5 < v.co.z < cl.z + eye_r and v.co.y > cl.y and v.co.x * side > 0]
        widest = max(abs(v.x) for v in band)
        ear = [v for v in band if abs(v.x) > widest - eye_r * 0.8]
        lobe = min(ear, key=lambda v: v.z)
        r = eye_r * cfg.get("size", 1.1)
        bpy.ops.mesh.primitive_torus_add(
            major_radius=r, minor_radius=eye_r * cfg.get("thickness", 0.14),
            major_segments=32, minor_segments=8,
            location=(lobe.x + side * eye_r * 0.1, lobe.y, lobe.z - r * 0.95),
            rotation=(0, math.radians(90), 0),
        )
        obj_meshes.append(bpy.context.active_object)
    for o in obj_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obj_meshes[0]
    bpy.ops.object.join()
    rings = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    rings.name = "Human.earrings"
    rings.data.materials.append(solid_material("earrings", cfg.get("color", (0.85, 0.62, 0.2)), metal=True, roughness=0.3))
    for p in rings.data.polygons:
        p.use_smooth = True
    return rings


if "earrings" in spec:
    bpy.ops.object.select_all(action="DESELECT")
    meshes.append(build_earrings(spec["earrings"]))


# Jabot: the white lace cascade at a judge's throat. No CC0 suit has one that
# shows over the jacket, so it is built here as frilled tiers hung from the
# front of the collar, each a little wider than the one above.
def build_jabot(cfg):
    cl, _, eye_r = eye_landmarks()
    cloth = next(o for o in meshes if any(c in o.name for c in spec.get("clothes", [])))
    # Hang it a little under the chin: the chin is the front-most skin between
    # the mouth and the neck, and the cloth there is the collar's front.
    chinband = [v.co for v in copy.data.vertices if cl.z - eye_r * 7 < v.co.z < cl.z - eye_r * 4 and abs(v.co.x) < eye_r]
    chin = min(chinband, key=lambda v: v.y)
    z0 = chin.z - eye_r * cfg.get("drop", 2.4)
    collar = [v.co for v in cloth.data.vertices if abs(v.co.x) < eye_r * 0.6 and abs(v.co.z - z0) < eye_r * 1.5]
    y0 = min(v.y for v in collar) - eye_r * 0.1

    bm = bmesh.new()
    tiers = cfg.get("tiers", 5)
    for i in range(tiers):
        rx = eye_r * (0.9 + 0.28 * i)
        rz = eye_r * 0.65
        cz = z0 - i * eye_r * 0.7
        cy = y0 - i * eye_r * 0.06
        centre = bm.verts.new((0.0, cy, cz))
        ring = []
        for k in range(40):
            t = 2 * math.pi * k / 40
            frill = eye_r * 0.12 * math.sin(9 * t)
            ring.append(bm.verts.new((rx * math.cos(t), cy + frill, cz + rz * math.sin(t))))
        for k in range(40):
            bm.faces.new((centre, ring[k], ring[(k + 1) % 40]))
    mesh = bpy.data.meshes.new("jabot")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Human.jabot", mesh)
    bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(solid_material("jabot", cfg.get("color", (0.93, 0.93, 0.9)), roughness=0.8))
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


if "jabot" in spec:
    meshes.append(build_jabot(spec["jabot"]))


# Glasses. No CC0 pack ships any, so they are built here: two rims, a bridge
# and two arms, placed from the eyeballs. They carry no morph targets; a blink
# or a brow raise happens behind them, which is what real glasses do.
def build_glasses(cfg):
    eyes = next(o for o in meshes if "high-poly" in o.name)
    body = copy
    left = [v.co for v in eyes.data.vertices if v.co.x > 0]
    right = [v.co for v in eyes.data.vertices if v.co.x < 0]
    cl, cr = (sum(vs, Vector()) / len(vs) for vs in (left, right))
    eye_r = max((v - cl).length for v in left)
    front = min(v.y for v in left) - eye_r * cfg.get("standoff", 0.9)
    ez = (cl.z + cr.z) / 2
    # Half-width of the skull at eye height, in front of the ears.
    band = [v.co for v in body.data.vertices if abs(v.co.z - ez) < eye_r * 0.6 and v.co.y < cl.y + eye_r * 3]
    half = max(abs(v.x) for v in band) + eye_r * 0.05
    back = cl.y + eye_r * cfg.get("arm_length", 5.0)

    rx = eye_r * cfg.get("width", 1.2)
    rz = eye_r * cfg.get("height", 1.1)
    shape = cfg.get("shape", "round")
    # Superellipse exponent: 2 is an ellipse, higher is a rounded rectangle.
    n = {"round": 2.0, "soft": 3.0, "rect": 5.0}[shape]
    thick = eye_r * cfg.get("thickness", 0.12)

    curve = bpy.data.curves.new("glasses", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = thick
    curve.bevel_resolution = 2
    curve.resolution_u = 2

    def poly(points, cyclic=False):
        s = curve.splines.new("POLY")
        s.points.add(len(points) - 1)
        for p, co in zip(s.points, points):
            p.co = (co[0], co[1], co[2], 1.0)
        s.use_cyclic_u = cyclic

    lens_x = []
    for side, c in ((1, cl), (-1, cr)):
        cx = c.x + side * eye_r * cfg.get("outset", 0.05)
        cz = c.z - eye_r * cfg.get("drop", 0.1)
        lens_x.append(cx)
        ring = []
        for i in range(48):
            t = 2 * math.pi * i / 48
            ct, st = math.cos(t), math.sin(t)
            x = rx * math.copysign(abs(ct) ** (2 / n), ct)
            z = rz * math.copysign(abs(st) ** (2 / n), st)
            ring.append((cx + x, front, cz + z))
        poly(ring, cyclic=True)
        # Arm: straight back from the outer edge of the rim, then along the
        # side of the head. It never reaches wider than the rim, which from
        # the front would read as two horns at the temples.
        hinge = (cx + side * rx, front, cz + rz * 0.35)
        reach = min(abs(hinge[0]), half)
        poly([hinge, (side * reach, front + eye_r * 1.2, hinge[2]), (side * min(half, reach * 1.05), back, hinge[2] - eye_r * 0.4)])
    bridge_z = ez - eye_r * cfg.get("drop", 0.1) + rz * 0.45
    poly([(lens_x[1] + rx * 0.95, front, bridge_z), (0, front - eye_r * 0.08, bridge_z + eye_r * 0.05),
          (lens_x[0] - rx * 0.95, front, bridge_z)])

    tmp = bpy.data.objects.new("glasses-curve", curve)
    bpy.context.scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    obj = bpy.data.objects.new("Human.glasses", mesh)
    bpy.context.scene.collection.objects.link(obj)

    mat = bpy.data.materials.new("glasses")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*cfg.get("color", (0.03, 0.03, 0.03)), 1.0)
    bsdf.inputs["Metallic"].default_value = 1.0 if cfg.get("metal") else 0.0
    bsdf.inputs["Roughness"].default_value = 0.35
    mesh.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


if "glasses" in spec:
    meshes.append(build_glasses(spec["glasses"]))

# MPFB humans face -Y in Blender; the glTF exporter's Y-up conversion turns
# -Y into +Z, which is what the rig expects.
for o in meshes:
    o.name = o.name.replace("_export_copy", "")

tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
print("JUDGE", spec["id"], "meshes", [o.name for o in meshes], "tris", tris,
      "shapekeys", len(copy.data.shape_keys.key_blocks) - 1 if copy.data.shape_keys else 0)

# Set JUDGE_BLEND=/path.blend to keep the built scene for inspection.
if os.environ.get("JUDGE_BLEND"):
    try:  # Blender complains about MPFB's orphaned shape-key datablocks, after saving
        bpy.ops.wm.save_as_mainfile(filepath=os.environ["JUDGE_BLEND"])
    except RuntimeError as err:
        print("JUDGE blend saved with warnings:", err)

# --- 4. export ---------------------------------------------------------------
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    use_selection=True,
    export_animations=False,
    export_morph=True,
    export_morph_normal=False,
    export_apply=False,
    export_image_format="WEBP",
    export_image_quality=80,
)

# --- 5. optional preview render ---------------------------------------------
if preview:
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("cam")
    cam_data.angle = math.radians(28)
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    # three.js camera [0, -0.35, 6.6] looking at -Z == Blender (0, -6.6, -0.35) looking at +Y
    cam.location = (0, -6.6, -0.35)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam
    for loc, energy in (((2.4, -3.6, 3.2), 900), ((-3, -2, 1.2), 350), ((0, 3.5, 1.5), 500)):
        ld = bpy.data.lights.new("l", "AREA")
        ld.energy = energy
        ld.size = 3
        lo = bpy.data.objects.new("l", ld)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 600
    scene.render.resolution_y = 600
    scene.render.filepath = preview
    world = bpy.data.worlds.new("w")
    world.color = (0.93, 0.93, 0.95)
    scene.world = world
    bpy.ops.render.render(write_still=True)
