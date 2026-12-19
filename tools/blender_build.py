# -*- coding: utf-8 -*-
"""Процедурная генерация 32 GLB-деталей конструктора в стиле Borderlands.
Запуск: blender.exe -b --factory-startup -P tools/blender_build.py
Оси Blender: X — вправо, Y — вперёд (дуло), Z — вверх. glTF: Y вверх, дуло в -Z.
Origin каждой модели — в точке крепления к основе (0,0,0).
"""
import bpy, bmesh, math, os, sys, struct, zlib, json, time
import numpy as np
from mathutils import Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'assets', 'models')
TEX = os.path.join(HERE, '_tex')
os.makedirs(OUT, exist_ok=True)
os.makedirs(TEX, exist_ok=True)
PI = math.pi
TS = 128

# ---------------------------------------------------------------- PNG / текстуры
def write_png(path, arr):
    arr = np.ascontiguousarray(arr, dtype=np.uint8)
    h, w, _ = arr.shape
    raw = b''.join(b'\x00' + arr[y].tobytes() for y in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(raw, 9)))
        f.write(chunk(b'IEND', b''))


def vnoise(seed, cells, size=TS):
    rng = np.random.default_rng(seed)
    g = rng.random((cells, cells))
    u = np.arange(size) / size * cells
    i = np.floor(u).astype(int)
    f = u - i
    f = f * f * (3 - 2 * f)
    i1 = (i + 1) % cells
    a = g[i][:, i]; b2 = g[i][:, i1]; c = g[i1][:, i]; d = g[i1][:, i1]
    return (a * (1 - f)[None, :] + b2 * f[None, :]) * (1 - f)[:, None] + (c * (1 - f)[None, :] + d * f[None, :]) * f[:, None]


TEXSETS = {
    'gunmetal': dict(seed=11, base=(60, 66, 78), dark=(20, 22, 26), light=(128, 138, 150), metal=0.95, rough=0.42, rough_var=0.18, pattern='brushed', lines=True),
    'polymer': dict(seed=21, base=(40, 42, 46), dark=(16, 16, 18), light=(86, 88, 92), metal=0.05, rough=0.72, rough_var=0.12, pattern='stipple', lines=True),
    'steel': dict(seed=31, base=(138, 146, 156), dark=(60, 66, 74), light=(210, 216, 222), metal=1.0, rough=0.30, rough_var=0.15, pattern='brushed', lines=False),
    'accent': dict(seed=41, base=(214, 112, 26), dark=(92, 44, 10), light=(246, 168, 60), metal=0.35, rough=0.50, rough_var=0.15, pattern='solid', lines=True),
    'brass': dict(seed=51, base=(196, 158, 62), dark=(110, 84, 26), light=(240, 210, 120), metal=1.0, rough=0.32, rough_var=0.15, pattern='brushed', lines=False),
    'wood': dict(seed=61, base=(124, 74, 36), dark=(62, 34, 15), light=(170, 110, 60), metal=0.0, rough=0.62, rough_var=0.15, pattern='grain', lines=False),
    'red': dict(seed=71, base=(168, 44, 38), dark=(70, 16, 14), light=(220, 90, 70), metal=0.30, rough=0.50, rough_var=0.15, pattern='solid', lines=True),
    'black': dict(seed=81, base=(18, 18, 20), dark=(8, 8, 9), light=(44, 44, 48), metal=0.20, rough=0.65, rough_var=0.10, pattern='solid', lines=False),
    'glass': dict(seed=91, base=(24, 38, 54), dark=(10, 18, 28), light=(70, 110, 140), metal=0.70, rough=0.08, rough_var=0.05, pattern='solid', lines=False),
    'em_cyan': dict(seed=101, base=(14, 34, 42), dark=(6, 14, 18), light=(40, 80, 90), metal=0.20, rough=0.38, rough_var=0.10, pattern='solid', lines=True, emit=(40, 235, 255), emit_strength=5.5, emit_pattern='bars'),
    'em_orange': dict(seed=111, base=(46, 24, 10), dark=(20, 10, 4), light=(90, 50, 20), metal=0.25, rough=0.40, rough_var=0.10, pattern='solid', lines=True, emit=(255, 128, 22), emit_strength=5.5, emit_pattern='bars'),
    'em_red': dict(seed=121, base=(44, 12, 10), dark=(18, 6, 5), light=(90, 30, 24), metal=0.20, rough=0.35, rough_var=0.08, pattern='solid', lines=False, emit=(255, 44, 30), emit_strength=6.0, emit_pattern='dot'),
    'em_green': dict(seed=131, base=(10, 36, 16), dark=(4, 14, 6), light=(30, 80, 40), metal=0.10, rough=0.35, rough_var=0.08, pattern='solid', lines=False, emit=(70, 255, 120), emit_strength=6.0, emit_pattern='dot'),
}


def gen_textures():
    xs = np.arange(TS)[None, :]; ys = np.arange(TS)[:, None]
    for name, cfg in TEXSETS.items():
        seed = cfg['seed']
        base = np.array(cfg['base'], float); dark = np.array(cfg['dark'], float); light = np.array(cfg['light'], float)
        n1 = vnoise(seed, 4); n2 = vnoise(seed + 1, 10); n3 = vnoise(seed + 2, 24)
        pat = cfg['pattern']
        dots = None
        if pat == 'brushed':
            row = vnoise(seed + 7, 24).mean(axis=0, keepdims=True)
            m = 0.80 + 0.22 * n1 + 0.26 * row + 0.10 * (n2 - 0.5)
        elif pat == 'grain':
            wave = 0.5 + 0.5 * np.sin(xs * 0.22 + np.sin(ys * 0.08) * 2.4 + n1 * 3.0)
            m = 0.68 + 0.28 * wave + 0.16 * n2
        elif pat == 'stipple':
            dots = (((xs // 6 + ys // 6) % 2) == 0) & ((xs % 6) < 3) & ((ys % 6) < 3)
            m = 0.82 + 0.12 * n1
        else:
            m = 0.88 + 0.16 * n1 + 0.06 * (n2 - 0.5)
        rgb = base[None, None, :] * m[..., None]
        if dots is not None:
            rgb = np.where(dots[..., None], rgb * 0.72, rgb)
        # царапины/задиры: светлые горизонтальные штрихи
        if cfg.get('rough_var', 0) > 0.1:
            for k in range(5):
                yy = int((37 + k * 23 + seed) % TS)
                x0 = int((11 + k * 29 + seed) % TS); ln = 10 + (k * 7) % 18
                rgb[yy:yy + 1, x0:min(TS, x0 + ln)] = rgb[yy:yy + 1, x0:min(TS, x0 + ln)] * 0.55 + light * 0.45
        lines = np.zeros((TS, TS), bool)
        if cfg.get('lines'):
            lines[:, [31, 32, 95, 96]] = True
            lines[[63, 64], :] = True
            rgb[lines] = rgb[lines] * 0.25 + dark * 0.45
            # заклёпки у панельных швов
            for (rx, ry) in ((20, 58), (20, 70), (105, 58), (105, 70), (46, 63), (82, 63)):
                rgb[ry:ry + 3, rx:rx + 3] = light * 0.9
        alb = np.clip(rgb, 0, 255).astype(np.uint8)

        # normal map из карты высот
        hgt = 0.55 * n1 + 0.30 * n2 + 0.15 * n3
        if dots is not None:
            hgt = hgt - dots * 0.35
        if cfg.get('lines'):
            hgt = hgt - lines * 0.8
        if pat == 'grain':
            hgt = hgt + 0.25 * wave
        dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 5.0
        dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 5.0
        nx, ny, nz = -dx, -dy, np.ones_like(hgt)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        nor = np.stack([(nx / ln * 0.5 + 0.5) * 255, (ny / ln * 0.5 + 0.5) * 255, (nz / ln * 0.5 + 0.5) * 255], -1).astype(np.uint8)

        rough = np.clip(cfg['rough'] + (n2 - 0.5) * cfg.get('rough_var', 0.1) * 2.0 + (n3 - 0.5) * 0.06, 0.04, 1.0)
        if dots is not None:
            rough = np.where(dots, rough * 0.85, rough)
        metal = np.clip(cfg['metal'] + (n3 - 0.5) * 0.10, 0.0, 1.0)
        orm = np.zeros((TS, TS, 3), np.uint8)
        orm[..., 0] = 255
        orm[..., 1] = (rough * 255).astype(np.uint8)
        orm[..., 2] = (metal * 255).astype(np.uint8)

        write_png(os.path.join(TEX, name + '_alb.png'), alb)
        write_png(os.path.join(TEX, name + '_nor.png'), nor)
        write_png(os.path.join(TEX, name + '_orm.png'), orm)

        if cfg.get('emit'):
            col = np.array(cfg['emit'], float)
            if cfg.get('emit_pattern') == 'dot':
                cx = cy = TS / 2; rr = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2)
                mask = (rr < TS * 0.30).astype(float)
                mask = np.clip(mask + 0.15 * (rr < TS * 0.36), 0, 1)
            else:
                bars = ((ys % 18) < 6).astype(float)
                mask = bars * 0.9 + 0.1
            em = np.clip(col[None, None, :] * mask[..., None], 0, 255).astype(np.uint8)
            write_png(os.path.join(TEX, name + '_em.png'), em)


# ---------------------------------------------------------------- материалы
MATS = {}
IMAGES = {}


def get_image(fn, noncol=False):
    key = fn + ('|nc' if noncol else '')
    if key not in IMAGES:
        im = bpy.data.images.load(os.path.join(TEX, fn))
        if noncol:
            im.colorspace_settings.name = 'Non-Color'
        IMAGES[key] = im
    return IMAGES[key]


def build_materials():
    for name, cfg in TEXSETS.items():
        m = bpy.data.materials.new('M_' + name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        L = nt.links
        def img_node(fn, noncol, x, y):
            n = nt.nodes.new('ShaderNodeTexImage'); n.image = get_image(fn, noncol); n.location = (x, y); return n
        alb = img_node(name + '_alb.png', False, -700, 320)
        L.new(alb.outputs['Color'], bsdf.inputs['Base Color'])
        orm = img_node(name + '_orm.png', True, -900, 40)
        sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.location = (-560, 40)
        L.new(orm.outputs['Color'], sep.inputs['Color'])
        L.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        L.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        nor = img_node(name + '_nor.png', True, -900, -280)
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (-560, -280); nm.inputs['Strength'].default_value = 1.0
        L.new(nor.outputs['Color'], nm.inputs['Color'])
        L.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        if cfg.get('emit'):
            em = img_node(name + '_em.png', False, -700, -560)
            L.new(em.outputs['Color'], bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = cfg.get('emit_strength', 4.0)
        m.use_backface_culling = False
        MATS[name] = m


# ---------------------------------------------------------------- геометрия
def bevel_obj(obj, width, segments=1, angle=35):
    if width <= 0:
        return
    md = obj.modifiers.new('bev', 'BEVEL')
    md.width = width
    md.segments = segments
    md.limit_method = 'ANGLE'
    md.angle_limit = math.radians(angle)
    md.miter_outer = 'MITER_SHARP'
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=md.name)


class B:
    def __init__(self, mid):
        self.mid = mid
        self.objs = []

    def _reg(self, ob, mat, bev, angle):
        ob.data.materials.append(MATS[mat])
        if bev > 0:
            bevel_obj(ob, bev, 1, angle)
        self.objs.append(ob)
        return ob

    def box(self, c, s, mat, rot=(0, 0, 0), bev=0.0016, name='box'):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        M = Matrix.Translation(c) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return self._reg(ob, mat, bev, 35)

    def cyl(self, c, r, depth, axis='Y', mat='gunmetal', verts=12, r2=None, rot=(0, 0, 0), bev=0.0012, name='cyl', angle=42):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts,
                              radius1=r, radius2=(r if r2 is None else r2), depth=depth)
        if axis == 'Y':
            A = Matrix.Rotation(-PI / 2, 4, 'X')
        elif axis == 'X':
            A = Matrix.Rotation(PI / 2, 4, 'Y')
        else:
            A = Matrix.Identity(4)
        R = Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ R @ A, verts=bm.verts)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return self._reg(ob, mat, bev, angle)

    def sph(self, c, r, mat, scale=(1, 1, 1), segs=10, rings=6, name='sph'):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
        M = Matrix.Translation(c) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return self._reg(ob, mat, 0, 40)


def finalize(b):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in b.objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = b.objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = b.mid
    ob.data.name = b.mid
    me = ob.data
    # нормали наружу
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    try:
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    except Exception as e:
        print('UV_FAIL', b.mid, e)
        bpy.ops.uv.cube_project(cube_size=0.12)
    bpy.ops.object.mode_set(mode='OBJECT')
    coords = [v.co for v in me.vertices]
    bb_min = [round(min(c[i] for c in coords), 4) for i in range(3)]
    bb_max = [round(max(c[i] for c in coords), 4) for i in range(3)]
    info = {'id': b.mid, 'verts': len(me.vertices), 'polys': len(me.polygons),
            'bbox_blender': [bb_min, bb_max], 'materials': [m.name for m in me.materials]}
    return ob, info


def export_model(ob, info):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    out = os.path.join(OUT, info['id'] + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_animations=False,
                              export_image_format='JPEG', export_image_quality=80, export_materials='EXPORT',
                              export_extras=False, export_texcoords=True, export_normals=True)
    info['bytes'] = os.path.getsize(out)
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return info


# ---------------------------------------------------------------- ОСНОВЫ
FEED_Y = [0.058, 0.092, 0.026]          # Blender Y слотов магазинов -> Three z = -FEED_Y
PORT_XZ = [(0, 0.008), (0.038, 0.008), (-0.038, 0.008), (0, 0.046)]


def body_common(b, style):
    accent = 'brass' if style == 'classic' else ('red' if style == 'futuristic' else 'accent')
    # 4 ствольных порта
    for (x, z) in PORT_XZ:
        b.cyl((x, 0.1125, z), 0.0185, 0.019, 'Y', 'steel', verts=12, bev=0.0016)
        b.cyl((x, 0.1218, z), 0.0148, 0.0055, 'Y', 'black', verts=12, bev=0.0008)
        b.cyl((x, 0.1058, z), 0.0202, 0.0036, 'Y', accent, verts=12, bev=0.0008)
    # приёмники магазинов
    for fy in FEED_Y:
        b.box((0, fy, -0.0375), (0.034, 0.031, 0.019), 'gunmetal', bev=0.0022)
        b.box((0, fy, -0.0463), (0.025, 0.024, 0.004), 'black', bev=0.0006)
        for sx in (1, -1):
            b.box((sx * 0.0182, fy, -0.0365), (0.002, 0.020, 0.010), accent, bev=0.0005)
            b.cyl((sx * 0.0172, fy + 0.010, -0.031), 0.0022, 0.002, 'X', 'steel', verts=8, bev=0.0003)
    # хвостовик рукояти
    b.box((0, -0.054, 0.010), (0.032, 0.038, 0.052), 'gunmetal' if style != 'tactical' else 'polymer', bev=0.003)
    b.box((0, -0.0735, 0.014), (0.026, 0.006, 0.036), 'steel', bev=0.0016)
    # спусковая скоба и крючок
    for sx in (1, -1):
        b.box((sx * 0.0065, -0.013, -0.030), (0.005, 0.044, 0.006), 'gunmetal', bev=0.0015)
        b.box((sx * 0.0065, -0.033, -0.030), (0.005, 0.007, 0.040), 'gunmetal', bev=0.0015)
        b.box((sx * 0.0065, 0.006, -0.030), (0.005, 0.007, 0.040), 'gunmetal', bev=0.0015)
    b.box((0, -0.016, -0.028), (0.006, 0.008, 0.022), 'steel', rot=(math.radians(-14), 0, 0), bev=0.0012)
    # планка прицела
    b.box((0, -0.004, 0.0415), (0.020, 0.112, 0.005), 'steel', bev=0.0012)
    for i in range(9):
        b.box((0, -0.050 + i * 0.012, 0.0442), (0.022, 0.0045, 0.0035), 'polymer', bev=0.0006)


def make_body(mid, style):
    b = B(mid)
    port_accent = 'brass' if style == 'classic' else ('red' if style == 'futuristic' else 'accent')
    if style == 'classic':
        b.box((0, 0, 0.023), (0.036, 0.140, 0.028), 'gunmetal', bev=0.0032)
        b.box((0, 0.010, 0.0395), (0.024, 0.086, 0.006), 'steel', bev=0.002)
        for i in range(7):
            for sx in (1, -1):
                b.box((sx * 0.0125, -0.030 + i * 0.007, 0.0395), (0.0012, 0.003, 0.007), 'polymer', bev=0.0003)
        for sx in (1, -1):
            b.box((sx * 0.0182, -0.020, 0.024), (0.0018, 0.050, 0.006), 'brass', bev=0.0006)
            b.box((sx * 0.0182, 0.040, 0.018), (0.0018, 0.016, 0.004), 'brass', bev=0.0006)
        # округлая задняя часть затвора и курок
        b.cyl((0, -0.067, 0.026), 0.014, 0.036, 'X', 'gunmetal', verts=12, bev=0.002)
        b.box((0, -0.076, 0.031), (0.008, 0.010, 0.018), 'steel', rot=(math.radians(-24), 0, 0), bev=0.0015)
        # ствольный блок классики
        b.box((0, 0.0875, 0.017), (0.114, 0.036, 0.094), 'gunmetal', bev=0.0034)
        for sx in (1, -1):
            b.box((sx * 0.0578, 0.087, 0.030), (0.004, 0.024, 0.046), 'wood', bev=0.0016)
            b.box((sx * 0.0585, 0.087, -0.008), (0.003, 0.030, 0.010), 'brass', bev=0.001)
        b.box((0, 0.080, 0.0648), (0.050, 0.020, 0.004), 'steel', bev=0.001)
        b.box((0, 0.097, 0.0648), (0.020, 0.008, 0.005), 'accent', bev=0.001)
    elif style == 'tactical':
        b.box((0, 0, 0.023), (0.034, 0.140, 0.026), 'polymer', bev=0.003)
        b.box((0, 0.004, 0.0375), (0.038, 0.128, 0.008), 'gunmetal', bev=0.0022)
        for sx in (1, -1):
            b.box((sx * 0.0178, 0.006, 0.024), (0.004, 0.100, 0.014), 'gunmetal', bev=0.0015)
            b.box((sx * 0.0202, 0.010, 0.024), (0.0015, 0.060, 0.005), 'accent', bev=0.0004)
            for i in range(4):
                b.cyl((sx * 0.0205, -0.040 + i * 0.030, 0.016), 0.003, 0.002, 'X', 'steel', verts=8, bev=0.0003)
            # угловатые боковые щитки на блоке
            b.box((sx * 0.0595, 0.084, 0.028), (0.005, 0.036, 0.050), 'polymer', rot=(0, sx * math.radians(-8), 0), bev=0.002)
            b.box((sx * 0.030, 0.106, 0.060), (0.036, 0.018, 0.006), 'gunmetal', rot=(math.radians(18), 0, sx * math.radians(-12)), bev=0.0015)
        # задняя тактическая «пятка»
        b.box((0, -0.073, 0.022), (0.034, 0.012, 0.034), 'polymer', bev=0.003)
        b.box((0, -0.078, 0.004), (0.014, 0.012, 0.016), 'accent', bev=0.002)
        # блок стволов
        b.box((0, 0.0875, 0.017), (0.114, 0.036, 0.092), 'polymer', bev=0.0036)
        b.box((0, 0.076, 0.045), (0.100, 0.014, 0.030), 'gunmetal', bev=0.0025)
        b.box((0, 0.076, -0.012), (0.096, 0.014, 0.030), 'gunmetal', bev=0.0025)
        for sx in (1, -1):
            b.box((sx * 0.050, 0.086, 0.030), (0.010, 0.026, 0.036), 'accent', rot=(0, 0, sx * math.radians(20)), bev=0.002)
            b.box((sx * 0.058, 0.096, -0.010), (0.003, 0.020, 0.012), 'steel', bev=0.001)
        b.box((0, 0.095, 0.0645), (0.040, 0.016, 0.005), 'accent', bev=0.0012)
    else:  # futuristic
        b.box((0, 0, 0.022), (0.030, 0.136, 0.024), 'gunmetal', bev=0.004)
        b.box((0, 0.014, 0.036), (0.042, 0.070, 0.008), 'steel', rot=(math.radians(3), 0, 0), bev=0.0025)
        for sx in (1, -1):
            b.box((sx * 0.019, -0.020, 0.021), (0.006, 0.070, 0.020), 'gunmetal', rot=(0, sx * math.radians(14), 0), bev=0.002)
            b.box((sx * 0.0215, -0.020, 0.021), (0.0015, 0.050, 0.006), 'red', rot=(0, sx * math.radians(14), 0), bev=0.0004)
            b.box((sx * 0.012, 0.040, 0.044), (0.006, 0.030, 0.010), 'steel', bev=0.0012)
        # плавники сверху
        for i in range(3):
            b.box((0, -0.056 + i * 0.018, 0.046), (0.006, 0.006, 0.012), 'steel', rot=(math.radians(-14), 0, 0), bev=0.0008)
        b.box((0, -0.074, 0.020), (0.032, 0.010, 0.046), 'polymer', rot=(math.radians(-8), 0, 0), bev=0.003)
        # блок стволов скошенный
        b.box((0, 0.0875, 0.017), (0.112, 0.036, 0.090), 'gunmetal', bev=0.005)
        b.box((0, 0.077, 0.052), (0.104, 0.016, 0.022), 'steel', rot=(math.radians(-16), 0, 0), bev=0.0025)
        b.box((0, 0.077, -0.018), (0.100, 0.016, 0.022), 'steel', rot=(math.radians(16), 0, 0), bev=0.0025)
        for sx in (1, -1):
            b.box((sx * 0.0575, 0.090, 0.030), (0.004, 0.022, 0.040), 'red', rot=(math.radians(12), 0, 0), bev=0.0015)
            b.box((sx * 0.059, 0.076, -0.008), (0.004, 0.016, 0.020), 'steel', rot=(math.radians(12), 0, 0), bev=0.0012)
            # антенны-направляющие
            b.box((sx * 0.030, 0.100, 0.068), (0.004, 0.022, 0.006), 'steel', rot=(math.radians(-22), 0, 0), bev=0.001)
        b.box((0, 0.095, 0.0655), (0.030, 0.016, 0.004), 'red', bev=0.001)
    body_common(b, style)
    ob, info = finalize(b)
    return export_model(ob, info)


# ---------------------------------------------------------------- СТВОЛЫ
def barrel_base(b, ring_mat='accent', big=False):
    r = 0.0172 if big else 0.0165
    b.cyl((0, 0.0025, 0), r, 0.035, 'Y', 'gunmetal', verts=12, bev=0.0018)
    b.cyl((0, 0.016, 0), r + 0.0014, 0.006, 'Y', ring_mat, verts=12, bev=0.0008)
    b.cyl((0, 0.0245, 0), r + 0.0010, 0.005, 'Y', 'steel', verts=12, bev=0.0008)
    b.cyl((0, -0.012, 0), r - 0.002, 0.006, 'Y', 'black', verts=12, bev=0.0006)


def make_barrel_short(mid='barrel_short'):
    b = B(mid); barrel_base(b)
    b.cyl((0, 0.050, 0), 0.0105, 0.060, 'Y', 'gunmetal', verts=12, bev=0.0012)
    for i in range(3):
        yy = 0.036 + i * 0.014
        b.box((0, yy, 0.0125), (0.020, 0.008, 0.006), 'steel', bev=0.0012)
        for sx in (1, -1):
            b.box((sx * 0.0115, yy, 0), (0.005, 0.008, 0.012), 'steel', bev=0.0012)
            b.box((sx * 0.0125, yy, 0), (0.002, 0.006, 0.007), 'black', bev=0.0004)
    b.cyl((0, 0.083, 0), 0.0140, 0.016, 'Y', 'steel', verts=12, bev=0.0016)
    b.cyl((0, 0.0912, 0), 0.0080, 0.002, 'Y', 'black', verts=12, bev=0.0004)
    for i in range(2):
        b.box((0, 0.079 + i * 0.008, 0.0138), (0.020, 0.0035, 0.005), 'black', bev=0.0005)
    b.box((0, 0.042, -0.0125), (0.016, 0.030, 0.006), 'accent', bev=0.0012)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_long(mid='barrel_long'):
    b = B(mid); barrel_base(b)
    b.cyl((0, 0.108, 0), 0.010, 0.180, 'Y', 'gunmetal', verts=12, bev=0.0012)
    for i in range(3):
        yy = 0.050 + i * 0.046
        b.box((0, yy, 0), (0.031, 0.036, 0.031), 'gunmetal', bev=0.004)
        b.box((0, yy, 0.0158), (0.022, 0.026, 0.004), 'steel', bev=0.0012)
        b.box((0, yy, -0.0158), (0.014, 0.026, 0.006), 'accent', bev=0.0012)
        for sx in (1, -1):
            b.box((sx * 0.0158, yy, 0.004), (0.004, 0.028, 0.008), 'black', bev=0.0006)
            b.box((sx * 0.0162, yy, -0.008), (0.004, 0.028, 0.006), 'black', bev=0.0006)
    b.cyl((0, 0.198, 0), 0.0142, 0.020, 'Y', 'steel', verts=12, bev=0.0016)
    b.cyl((0, 0.2085, 0), 0.0078, 0.002, 'Y', 'black', verts=12, bev=0.0004)
    b.box((0, 0.197, 0.0145), (0.020, 0.012, 0.005), 'accent', bev=0.001)
    b.box((0, 0.176, -0.014), (0.008, 0.020, 0.006), 'steel', bev=0.001)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_suppressor(mid='barrel_suppressor'):
    b = B(mid); barrel_base(b, 'accent')
    b.cyl((0, 0.034, 0), 0.011, 0.030, 'Y', 'gunmetal', verts=12, bev=0.0012)
    b.cyl((0, 0.112, 0), 0.020, 0.142, 'Y', 'gunmetal', verts=14, bev=0.0025)
    for i in range(5):
        yy = 0.056 + i * 0.024
        b.cyl((0, yy, 0), 0.0215, 0.005, 'Y', 'steel', verts=14, bev=0.0008)
    b.cyl((0, 0.078, 0), 0.0208, 0.012, 'Y', 'accent', verts=14, bev=0.001)
    b.cyl((0, 0.180, 0), 0.0212, 0.012, 'Y', 'steel', verts=14, bev=0.0014)
    b.cyl((0, 0.1862, 0), 0.009, 0.002, 'Y', 'black', verts=12, bev=0.0004)
    for sx in (1, -1):
        b.box((sx * 0.0202, 0.150, 0), (0.004, 0.030, 0.010), 'black', bev=0.0006)
    b.box((0, 0.150, 0.0202), (0.016, 0.030, 0.004), 'accent', bev=0.0006)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_shotgun(mid='barrel_shotgun'):
    b = B(mid); barrel_base(b, 'accent')
    b.cyl((0, 0.070, 0.006), 0.015, 0.100, 'Y', 'gunmetal', verts=12, bev=0.0016)
    b.cyl((0, 0.127, 0.006), 0.015, 0.016, 'Y', 'steel', verts=12, r2=0.021, bev=0.0014)
    b.cyl((0, 0.1354, 0.006), 0.0150, 0.003, 'Y', 'black', verts=12, bev=0.0004)
    b.cyl((0, 0.066, -0.026), 0.011, 0.090, 'Y', 'steel', verts=12, bev=0.0014)
    b.cyl((0, 0.112, -0.026), 0.0125, 0.008, 'Y', 'accent', verts=12, bev=0.001)
    # помповый цевьё
    for sx in (1, -1):
        b.box((sx * 0.0175, 0.068, -0.026), (0.007, 0.048, 0.034), 'wood', bev=0.0025)
    b.box((0, 0.068, -0.045), (0.034, 0.048, 0.006), 'wood', bev=0.002)
    for i in range(4):
        b.box((0, 0.050 + i * 0.012, -0.0485), (0.038, 0.004, 0.003), 'polymer', bev=0.0006)
    b.box((0, 0.106, -0.010), (0.038, 0.010, 0.046), 'steel', bev=0.002)
    b.box((0, 0.100, 0.023), (0.026, 0.020, 0.006), 'accent', bev=0.0012)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_elemental(mid='barrel_elemental'):
    b = B(mid); barrel_base(b, 'steel')
    b.cyl((0, 0.076, 0), 0.009, 0.112, 'Y', 'gunmetal', verts=12, bev=0.0012)
    for i in range(6):
        yy = 0.040 + i * 0.019
        if i % 2 == 0:
            b.cyl((0, yy, 0), 0.0165, 0.009, 'Y', 'em_cyan', verts=12, bev=0.0010, angle=50)
        else:
            b.cyl((0, yy, 0), 0.0140, 0.009, 'Y', 'gunmetal', verts=12, bev=0.0008)
    for sx in (1, -1):
        b.box((sx * 0.0145, 0.078, 0), (0.005, 0.078, 0.011), 'steel', bev=0.0012)
        b.box((sx * 0.0150, 0.078, 0), (0.002, 0.060, 0.004), 'em_cyan', bev=0.0004)
    b.cyl((0, 0.130, 0), 0.014, 0.018, 'Y', 'steel', r2=0.0105, verts=12, bev=0.0012)
    b.sph((0, 0.1415, 0), 0.007, 'em_cyan', segs=10, rings=6)
    b.box((0, 0.080, 0.0178), (0.008, 0.064, 0.011), 'accent', bev=0.0014)
    b.box((0, 0.080, -0.0168), (0.012, 0.050, 0.005), 'steel', bev=0.0012)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_cerberus(mid='barrel_legend_cerberus'):
    b = B(mid); barrel_base(b, 'accent', big=True)
    b.box((0, 0.047, 0.004), (0.046, 0.036, 0.040), 'gunmetal', bev=0.004)
    b.box((0, 0.047, 0.0255), (0.030, 0.026, 0.006), 'accent', bev=0.0015)
    for (bx, bz) in ((-0.0155, -0.003), (0.0155, -0.003), (0.0, 0.009)):
        b.cyl((bx, 0.105, bz), 0.0075, 0.100, 'Y', 'gunmetal', verts=10, bev=0.0012)
        for yy in (0.070, 0.094, 0.118):
            b.cyl((bx, yy, bz), 0.0108, 0.007, 'Y', 'em_orange', verts=12, bev=0.0008, angle=50)
        b.cyl((bx, 0.158, bz), 0.0075, 0.016, 'Y', 'steel', r2=0.0112, verts=10, bev=0.0012)
        b.cyl((bx, 0.1664, bz), 0.0078, 0.002, 'Y', 'black', verts=10, bev=0.0004)
        b.box((bx, 0.135, bz + 0.0125), (0.006, 0.020, 0.010), 'accent', bev=0.0012)
    for sx in (1, -1):
        b.box((sx * 0.0245, 0.105, 0.002), (0.005, 0.100, 0.018), 'steel', bev=0.0014)
        b.box((sx * 0.0255, 0.090, 0.002), (0.002, 0.060, 0.005), 'em_orange', bev=0.0004)
    b.box((0, 0.160, 0.026), (0.008, 0.040, 0.014), 'accent', rot=(math.radians(-12), 0, 0), bev=0.002)
    b.sph((0, 0.070, 0.034), 0.008, 'em_orange', segs=10, rings=6)
    ob, info = finalize(b); return export_model(ob, info)


def make_barrel_zeus(mid='barrel_legend_zeus'):
    b = B(mid); barrel_base(b, 'accent', big=True)
    b.cyl((0, 0.120, 0), 0.011, 0.200, 'Y', 'gunmetal', verts=12, bev=0.0014)
    for i in range(8):
        yy = 0.036 + i * 0.022
        b.cyl((0, yy, 0), 0.0166, 0.006, 'Y', 'em_cyan', verts=12, bev=0.0009, angle=50)
        if i < 7:
            b.cyl((0, yy + 0.011, 0), 0.0132, 0.014, 'Y', 'steel', verts=12, bev=0.0010)
    for sx in (1, -1):
        b.box((sx * 0.020, 0.115, 0), (0.006, 0.150, 0.012), 'steel', bev=0.0015)
        b.box((sx * 0.0215, 0.115, 0), (0.003, 0.120, 0.005), 'em_cyan', bev=0.0006)
        b.box((sx * 0.020, 0.190, 0), (0.006, 0.036, 0.014), 'accent', rot=(0, 0, 0), bev=0.0014)
    b.cyl((0, 0.208, 0), 0.015, 0.020, 'Y', 'steel', r2=0.019, verts=12, bev=0.0016)
    b.cyl((0, 0.219, 0), 0.011, 0.004, 'Y', 'black', verts=12, bev=0.0005)
    for (px, pz) in ((0.0, 0.022), (-0.022, -0.006), (0.022, -0.006)):
        b.box((px, 0.206, pz), (0.006, 0.050, 0.006), 'steel', rot=(0, 0, math.atan2(px, pz) if False else 0), bev=0.0012)
        b.sph((px, 0.233, pz), 0.0065, 'em_cyan', segs=8, rings=5)
    b.box((0, 0.120, 0.0205), (0.008, 0.090, 0.008), 'accent', bev=0.0014)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- МАГАЗИНЫ
def mag_neck(b, accent='steel'):
    b.box((0, 0, 0.0015), (0.026, 0.028, 0.029), 'gunmetal', bev=0.002)
    b.box((0, 0, 0.0135), (0.028, 0.030, 0.005), accent, bev=0.001)
    b.box((0, 0, -0.010), (0.029, 0.031, 0.005), 'steel', bev=0.0012)


def make_mag(mid, kind):
    b = B(mid)
    if kind in ('small', 'medium', 'large'):
        depth = {'small': 0.062, 'medium': 0.098, 'large': 0.138}[kind]
        w = {'small': 0.026, 'medium': 0.028, 'large': 0.031}[kind]
        d = {'small': 0.030, 'medium': 0.031, 'large': 0.034}[kind]
        band = {'small': 'brass', 'medium': 'accent', 'large': 'accent'}[kind]
        mag_neck(b)
        b.box((0, 0, -(0.012 + depth) / 2), (w, d, depth - 0.012), 'polymer', bev=0.003)
        b.box((0, 0, -depth - 0.004), (w + 0.006, d + 0.006, 0.010), 'steel', bev=0.0022)
        b.box((0, 0, -depth * 0.44), (w + 0.002, d + 0.002, 0.008), band, bev=0.0012)
        for sx in (1, -1):
            b.box((sx * (w / 2 + 0.0008), 0, -depth * 0.24), (0.002, d * 0.5, 0.006), 'steel', bev=0.0006)
            b.box((sx * (w / 2 + 0.0008), 0, -depth * 0.68), (0.002, d * 0.52, 0.018), 'gunmetal', bev=0.0006)
            b.cyl((sx * (w / 2 + 0.0020), 0, -depth * 0.68), 0.0045, 0.005, 'X', 'brass', verts=8, bev=0.0005)
            b.cyl((sx * (w / 2 + 0.0020), 0, -depth * 0.68 - 0.014), 0.0045, 0.005, 'X', 'brass', verts=8, bev=0.0005)
        b.box((0, d / 2 + 0.001, -(0.012 + depth) / 2), (w * 0.5, 0.003, depth - 0.032), 'gunmetal', bev=0.001)
        if kind == 'large':
            for sx in (1, -1):
                b.box((sx * (w / 2 + 0.002), 0, -depth * 0.80), (0.003, d * 0.3, 0.030), 'gunmetal', bev=0.001)
    else:
        big = kind == 'drum_large'
        r = 0.046 if big else 0.036
        zc = -0.102 if big else -0.080
        dy = 0.023 if big else 0.020
        mag_neck(b)
        b.box((0, 0, -0.040), (0.032, 0.036, 0.050), 'polymer', bev=0.003)
        b.box((0, 0, -0.030), (0.034, 0.038, 0.008), 'accent', bev=0.0014)
        b.cyl((0, 0, zc), r, 0.040, 'Y', 'gunmetal', verts=14, bev=0.0025)
        b.cyl((0, 0, zc), r + 0.0015, 0.008, 'Y', 'accent', verts=14, bev=0.0008)
        for sy in (1, -1):
            b.cyl((0, sy * (dy + 0.001), zc), r * 0.84, 0.005, 'Y', 'polymer', verts=14, bev=0.001)
            b.cyl((0, sy * (dy + 0.004), zc), r * 0.28, 0.004, 'Y', 'accent', verts=12, bev=0.0008)
            b.cyl((0, sy * (dy + 0.004), zc), r * 0.10, 0.006, 'Y', 'steel', verts=10, bev=0.0006)
            for k in range(5):
                a = 2 * PI * k / 5
                b.cyl((math.cos(a) * r * 0.56, sy * (dy + 0.004), zc + math.sin(a) * r * 0.56), 0.0035, 0.005, 'Y', 'brass', verts=8, bev=0.0004)
            # радиальные рёбра на ободе
            for k in range(6):
                a = 2 * PI * k / 6 + 0.3
                b.box((math.cos(a) * (r + 0.001), 0, zc + math.sin(a) * (r + 0.001)), (0.012, 0.016, 0.006), 'gunmetal', rot=(0, -a + PI / 2, 0), bev=0.001)
        b.box((0, 0, zc + r + 0.006), (0.020, 0.016, 0.014), 'steel', bev=0.0015)
    ob, info = finalize(b); return export_model(ob, info)


def make_rev(mid, n):
    b = B(mid)
    R = {6: 0.027, 9: 0.031, 12: 0.035}[n]
    L = {6: 0.034, 9: 0.036, 12: 0.038}[n]
    b.cyl((0, L / 2, 0), R, L, 'Y', 'gunmetal', verts=18, bev=0.002, angle=25)
    b.cyl((0, 0.003, 0), R * 1.04, 0.006, 'Y', 'steel', verts=18, bev=0.0008, angle=25)
    b.cyl((0, L - 0.003, 0), R * 1.04, 0.006, 'Y', 'steel', verts=18, bev=0.0008, angle=25)
    b.cyl((0, L / 2, 0), R + 0.0012, 0.008, 'Y', 'accent', verts=18, bev=0.0008, angle=25)
    rc = R - 0.0105
    for k in range(n):
        a = 2 * PI * k / n
        cx = math.cos(a) * rc; cz = math.sin(a) * rc
        b.cyl((cx, L + 0.0008, cz), 0.0044, 0.0035, 'Y', 'black', verts=8, bev=0.0004)
        if n <= 9:
            b.cyl((cx, L - 0.010, cz), 0.0036, 0.012, 'Y', 'brass', verts=8, bev=0.0004)
    b.cyl((0, L + 0.004, 0), 0.0052, 0.008, 'Y', 'brass', verts=10, bev=0.0008)
    b.cyl((0, -0.0035, 0), R * 0.46, 0.007, 'Y', 'steel', verts=10, bev=0.001)
    b.cyl((0, -0.006, 0), 0.0045, 0.006, 'Y', 'brass', verts=8, bev=0.0006)
    # храповик-звёздочка сзади
    for k in range(6):
        a = 2 * PI * k / 6
        b.box((math.cos(a) * R * 0.62, -0.004, math.sin(a) * R * 0.62), (0.006, 0.006, 0.006), 'steel', rot=(0, -a, 0), bev=0.0008)
    b.box((0, L * 0.5, R + 0.0005), (0.010, L * 0.45, 0.004), 'steel', bev=0.0008)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- БАТАРЕИ
def make_battery(mid, kind):
    b = B(mid)
    if kind in ('small', 'large'):
        h = {'small': 0.060, 'large': 0.098}[kind]
        w = {'small': 0.030, 'large': 0.036}[kind]
        d = {'small': 0.032, 'large': 0.038}[kind]
        b.box((0, 0, 0.002), (0.026, 0.026, 0.028), 'gunmetal', bev=0.002)
        b.box((0, 0, 0.014), (0.028, 0.028, 0.004), 'brass', bev=0.0008)
        b.box((0, 0, -0.010), (0.029, 0.030, 0.006), 'steel', bev=0.0012)
        b.box((0, 0, -(0.010 + h) / 2), (w, d, h - 0.010), 'polymer', bev=0.003)
        for sx in (1, -1):
            for i in range(3 if kind == 'large' else 2):
                b.box((sx * (w / 2 + 0.0008), 0, -0.028 - i * 0.022), (0.0025, d * 0.55, 0.008), 'em_cyan', bev=0.0006)
            b.box((sx * (w / 2 + 0.0018), 0, -(0.010 + h) / 2), (0.002, d * 0.22, h - 0.035), 'gunmetal', bev=0.0008)
        b.box((0, 0, -h - 0.004), (w + 0.004, d + 0.004, 0.010), 'steel', bev=0.002)
        b.box((0, 0, -0.022), (w + 0.002, d + 0.002, 0.007), 'accent', bev=0.0012)
        for sy in (1, -1):
            b.box((0, sy * (d / 2 + 0.001), -(0.010 + h) / 2), (w * 0.35, 0.003, h - 0.040), 'gunmetal', bev=0.001)
    else:
        b.box((0.004, 0, 0), (0.008, 0.046, 0.040), 'gunmetal', bev=0.002)
        b.box((0.010, 0, 0), (0.006, 0.050, 0.044), 'brass', bev=0.001)
        b.box((0.034, 0, 0), (0.048, 0.040, 0.034), 'polymer', bev=0.004)
        for sz in (1, -1):
            b.box((0.036, 0, sz * 0.0175), (0.036, 0.024, 0.0025), 'em_cyan', bev=0.0006)
        for sy in (1, -1):
            b.box((0.036, sy * 0.0205, 0), (0.036, 0.0025, 0.024), 'em_cyan', bev=0.0006)
        b.box((0.060, 0, 0), (0.008, 0.044, 0.038), 'steel', bev=0.002)
        b.box((0.030, 0.022, 0), (0.030, 0.003, 0.012), 'accent', bev=0.0008)
        b.box((0.030, -0.022, 0), (0.030, 0.003, 0.012), 'accent', bev=0.0008)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- РУКОЯТИ
def make_grip(mid, style):
    b = B(mid)
    tilt = {'straight': 12, 'ergo': 21, 'wood': 16, 'tyrant': 16}[style]
    th = math.radians(-tilt)
    L = {'straight': 0.096, 'ergo': 0.100, 'wood': 0.100, 'tyrant': 0.104}[style]
    w = {'straight': 0.030, 'ergo': 0.034, 'wood': 0.030, 'tyrant': 0.036}[style]
    d = {'straight': 0.036, 'ergo': 0.040, 'wood': 0.034, 'tyrant': 0.040}[style]
    dirv = (0.0, math.sin(th), math.cos(th))
    def off(k):
        return (0.0, dirv[1] * k, -0.006 - dirv[2] * k)
    # верхний соединитель
    b.box((0, 0, 0.002), (0.030, 0.034, 0.028), 'gunmetal', bev=0.0024)
    b.box((0, 0, 0.013), (0.032, 0.036, 0.005), 'accent' if style in ('ergo', 'tyrant') else 'steel', bev=0.001)
    c = off(L / 2)
    if style == 'straight':
        b.box(c, (w, d, L), 'polymer', rot=(th, 0, 0), bev=0.004)
        for i in range(5):
            b.box(off(0.022 + i * 0.013), (w + 0.004, d + 0.001, 0.005), 'gunmetal', rot=(th, 0, 0), bev=0.0012)
        b.box(off(L + 0.003), (w + 0.004, d + 0.004, 0.009), 'steel', rot=(th, 0, 0), bev=0.002)
        for sx in (1, -1):
            b.box((sx * (w / 2 + 0.001), dirv[1] * L * 0.55, -0.006 - dirv[2] * L * 0.55), (0.004, 0.012, L * 0.62), 'accent', rot=(th, 0, 0), bev=0.0012)
    elif style == 'ergo':
        b.box(off(L / 2), (w, d, L), 'polymer', rot=(th, 0, 0), bev=0.005)
        # накладка ладони (выпуклая)
        b.box(off(L * 0.62), (w + 0.004, 0.012, L * 0.55), 'polymer', rot=(th, 0, 0), bev=0.004)
        for i in range(3):
            b.box(off(0.024 + i * 0.017), (w + 0.006, 0.006, 0.010), 'gunmetal', rot=(th, 0, 0), bev=0.002)
        b.box(off(L + 0.004), (w + 0.006, d + 0.008, 0.010), 'steel', rot=(th, 0, 0), bev=0.0025)
        for sx in (1, -1):
            b.box((sx * (w / 2 + 0.002), dirv[1] * L * 0.35, -0.006 - dirv[2] * L * 0.35), (0.004, 0.020, L * 0.5), 'accent', rot=(th, 0, 0), bev=0.0015)
            b.cyl((sx * (w / 2 + 0.002), -0.010, 0.004), 0.004, 0.004, 'X', 'brass', verts=8, bev=0.0005)
    elif style == 'wood':
        b.box(off(L / 2), (w - 0.006, d - 0.004, L), 'wood', rot=(th, 0, 0), bev=0.004)
        for sx in (1, -1):
            b.box((sx * (w / 2 - 0.002), dirv[1] * L * 0.5, -0.006 - dirv[2] * L * 0.5), (0.006, d + 0.002, L * 0.92), 'gunmetal', rot=(th, 0, 0), bev=0.002)
            b.cyl((sx * (w / 2 + 0.001), dirv[1] * L * 0.45, -0.006 - dirv[2] * L * 0.45), 0.008, 0.004, 'X', 'brass', verts=10, bev=0.0006)
        b.box(off(L + 0.003), (w + 0.002, d + 0.002, 0.010), 'gunmetal', rot=(th, 0, 0), bev=0.0025)
        b.box(off(0.014), (w + 0.002, d + 0.002, 0.008), 'brass', rot=(th, 0, 0), bev=0.0015)
    else:  # tyrant
        b.box(off(L / 2), (w, d, L), 'gunmetal', rot=(th, 0, 0), bev=0.005)
        b.box(off(L * 0.45), (w + 0.005, d + 0.004, L * 0.42), 'polymer', rot=(th, 0, 0), bev=0.004)
        for i in range(3):
            b.box((0, -0.004, -0.024 - i * 0.020), (w + 0.007, 0.004, 0.008), 'accent', rot=(th, 0, 0), bev=0.0012)
        for sx in (1, -1):
            b.box((sx * (w / 2 + 0.002), dirv[1] * L * 0.42, -0.006 - dirv[2] * L * 0.42), (0.003, 0.010, L * 0.46), 'em_orange', rot=(th, 0, 0), bev=0.0006)
            b.box((sx * (w / 2 + 0.003), dirv[1] * L * 0.80, -0.006 - dirv[2] * L * 0.80), (0.006, 0.022, 0.024), 'steel', rot=(th, 0, 0), bev=0.002)
        b.box(off(L + 0.005), (w + 0.010, d + 0.008, 0.014), 'steel', rot=(th, 0, 0), bev=0.003)
        b.box(off(L + 0.012), (w + 0.002, 0.010, 0.010), 'accent', rot=(th, 0, 0), bev=0.002)
        b.sph((0, -0.020, 0.004), 0.007, 'em_orange', segs=10, rings=6)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- ПРИЦЕЛЫ
def make_sight_iron(mid='sight_iron'):
    b = B(mid)
    b.box((0, 0, 0.005), (0.022, 0.034, 0.010), 'gunmetal', bev=0.002)
    b.box((0, 0, 0.011), (0.024, 0.012, 0.004), 'steel', bev=0.001)
    for sx in (1, -1):
        b.box((sx * 0.007, -0.008, 0.018), (0.005, 0.007, 0.016), 'steel', bev=0.0015)
        b.box((sx * 0.004, 0.010, 0.020), (0.004, 0.009, 0.024), 'gunmetal', bev=0.0012)
    b.box((0, 0.010, 0.034), (0.004, 0.004, 0.005), 'em_green', bev=0.0005)
    b.cyl((0, 0.0, 0.0), 0.0, 0.0, 'Z', 'steel', verts=8, bev=0) if False else None
    ob, info = finalize(b); return export_model(ob, info)


def make_sight_holo(mid='sight_holo'):
    b = B(mid)
    b.box((0, 0, 0.005), (0.028, 0.046, 0.010), 'gunmetal', bev=0.0025)
    b.box((0, 0.0, 0.011), (0.026, 0.020, 0.004), 'steel', bev=0.001)
    b.box((0, -0.016, 0.014), (0.020, 0.012, 0.010), 'polymer', bev=0.002)
    for sx in (1, -1):
        b.box((sx * 0.0175, -0.006, 0.028), (0.005, 0.016, 0.040), 'gunmetal', bev=0.0018)
        b.box((sx * 0.0185, -0.006, 0.030), (0.002, 0.010, 0.028), 'accent', bev=0.0005)
        b.box((sx * 0.008, 0.014, 0.0105), (0.006, 0.008, 0.004), 'steel', bev=0.001)
    b.box((0, -0.006, 0.049), (0.040, 0.016, 0.006), 'gunmetal', bev=0.0018)
    b.box((0, -0.006, 0.0525), (0.022, 0.008, 0.003), 'accent', bev=0.0006)
    b.box((0, -0.006, 0.028), (0.030, 0.002, 0.030), 'glass', bev=0.0002)
    b.box((0, 0.012, 0.015), (0.012, 0.008, 0.007), 'gunmetal', bev=0.001)
    b.sph((0, 0.016, 0.015), 0.0032, 'em_green', segs=8, rings=5)
    ob, info = finalize(b); return export_model(ob, info)


def make_sight_scope(mid='sight_scope'):
    b = B(mid)
    b.box((0, 0, 0.005), (0.024, 0.064, 0.010), 'gunmetal', bev=0.0025)
    for yy in (-0.026, 0.026):
        b.box((0, yy, 0.014), (0.018, 0.012, 0.012), 'steel', bev=0.002)
    cz = 0.036
    b.cyl((0, 0, cz), 0.014, 0.096, 'Y', 'gunmetal', verts=14, bev=0.002, angle=25)
    b.cyl((0, 0.058, cz), 0.014, 0.022, 'Y', 'gunmetal', r2=0.021, verts=14, bev=0.0018, angle=25)
    b.cyl((0, -0.052, cz), 0.018, 0.014, 'Y', 'polymer', verts=14, bev=0.002, angle=25)
    b.cyl((0, 0.0695, cz), 0.019, 0.003, 'Y', 'glass', verts=14, bev=0.0006)
    b.cyl((0, 0.0705, cz), 0.0212, 0.004, 'Y', 'em_cyan', verts=14, bev=0.0006, angle=50)
    b.cyl((0, -0.0595, cz), 0.015, 0.003, 'Y', 'glass', verts=14, bev=0.0006)
    b.cyl((0, 0.012, cz), 0.0152, 0.008, 'Y', 'accent', verts=14, bev=0.001, angle=25)
    b.cyl((0, 0.0, cz + 0.016), 0.006, 0.012, 'Z', 'brass', verts=10, bev=0.001)
    b.cyl((0.016, 0.0, cz), 0.005, 0.010, 'X', 'brass', verts=10, bev=0.001)
    for yy in (-0.034, 0.034):
        b.box((0, yy, 0.022), (0.032, 0.010, 0.014), 'steel', bev=0.002)
    ob, info = finalize(b); return export_model(ob, info)


def make_sight_omen(mid='sight_legend_omen'):
    b = B(mid)
    b.box((0, 0, 0.005), (0.032, 0.060, 0.010), 'gunmetal', bev=0.0025)
    b.box((0, 0, 0.011), (0.030, 0.030, 0.005), 'steel', bev=0.001)
    cz = 0.034
    # два кольца-объектива в тандеме
    for yy, rr in ((0.010, 0.024), (-0.022, 0.019)):
        b.cyl((0, yy, cz), rr, 0.010, 'Y', 'gunmetal', verts=14, bev=0.002, angle=25)
        b.cyl((0, yy + 0.006, cz), rr - 0.004, 0.003, 'Y', 'glass', verts=14, bev=0.0006)
        b.cyl((0, yy + 0.008, cz), rr, 0.003, 'Y', 'em_orange', verts=14, bev=0.0006, angle=50)
    for sx in (1, -1):
        b.box((sx * 0.020, -0.006, cz), (0.005, 0.060, 0.007), 'steel', bev=0.0015)
        b.box((sx * 0.0215, -0.006, cz), (0.002, 0.040, 0.003), 'em_orange', bev=0.0004)
        b.box((sx * 0.014, -0.006, cz + 0.021), (0.006, 0.048, 0.005), 'gunmetal', bev=0.0012)
    b.box((0, -0.006, cz + 0.025), (0.034, 0.052, 0.006), 'gunmetal', bev=0.002)
    b.box((0, -0.006, cz + 0.029), (0.024, 0.030, 0.004), 'accent', bev=0.001)
    b.sph((0, 0.010, cz), 0.005, 'em_orange', segs=10, rings=6)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- ОБВЕС
def make_acc_laser(mid='acc_laser'):
    b = B(mid)
    b.box((-0.011, 0.006, 0), (0.008, 0.026, 0.022), 'steel', bev=0.002)
    b.box((0.002, 0.010, 0), (0.018, 0.056, 0.022), 'gunmetal', bev=0.003)
    b.box((0.002, 0.010, 0.0115), (0.012, 0.040, 0.004), 'accent', bev=0.001)
    b.cyl((0.002, 0.042, 0), 0.0065, 0.010, 'Y', 'steel', verts=10, bev=0.0012)
    b.cyl((0.002, 0.046, 0), 0.0052, 0.004, 'Y', 'em_red', verts=10, bev=0.0005, angle=50)
    b.box((0.002, -0.006, -0.008), (0.014, 0.012, 0.008), 'polymer', bev=0.002)
    b.box((0.002, 0.020, 0.0112), (0.006, 0.014, 0.003), 'steel', bev=0.0008)
    ob, info = finalize(b); return export_model(ob, info)


def make_acc_launcher(mid='acc_launcher'):
    b = B(mid)
    b.box((0, 0.006, -0.005), (0.030, 0.076, 0.010), 'gunmetal', bev=0.0025)
    b.box((0, -0.004, -0.026), (0.040, 0.030, 0.038), 'polymer', bev=0.0035)
    b.cyl((0, 0.040, -0.028), 0.016, 0.086, 'Y', 'gunmetal', verts=12, bev=0.002)
    b.cyl((0, 0.088, -0.028), 0.016, 0.014, 'Y', 'steel', r2=0.0195, verts=12, bev=0.0015)
    b.cyl((0, 0.0946, -0.028), 0.0125, 0.003, 'Y', 'black', verts=12, bev=0.0005)
    b.cyl((0, 0.034, -0.028), 0.017, 0.008, 'Y', 'accent', verts=12, bev=0.0012)
    b.box((0, 0.040, -0.0115), (0.016, 0.060, 0.006), 'steel', bev=0.0015)
    b.box((0.0, -0.012, -0.044), (0.010, 0.012, 0.014), 'steel', rot=(math.radians(-16), 0, 0), bev=0.0015)
    for sx in (1, -1):
        b.box((sx * 0.007, 0.006, -0.050), (0.005, 0.060, 0.006), 'gunmetal', bev=0.0015)
        b.cyl((sx * 0.020, 0.030, -0.026), 0.004, 0.006, 'X', 'brass', verts=8, bev=0.0005)
    ob, info = finalize(b); return export_model(ob, info)


def make_acc_rage(mid='acc_legend_rage'):
    b = B(mid)
    b.box((0, 0.010, -0.005), (0.032, 0.088, 0.010), 'gunmetal', bev=0.0025)
    b.box((0, 0.022, -0.022), (0.036, 0.094, 0.028), 'gunmetal', bev=0.004)
    b.box((0, 0.022, -0.0075), (0.024, 0.060, 0.005), 'accent', bev=0.0015)
    b.box((0, -0.028, -0.024), (0.038, 0.034, 0.030), 'polymer', bev=0.0035)
    for sx in (1, -1):
        b.box((sx * 0.0182, 0.024, -0.022), (0.0025, 0.074, 0.010), 'em_orange', bev=0.0006)
        b.box((sx * 0.012, 0.070, -0.012), (0.008, 0.036, 0.010), 'steel', bev=0.0015)
        b.cyl((sx * 0.012, 0.090, -0.012), 0.0048, 0.006, 'Y', 'em_red', verts=10, bev=0.0006, angle=50)
    b.cyl((0, 0.052, -0.032), 0.0145, 0.036, 'Y', 'gunmetal', verts=12, bev=0.0018)
    b.cyl((0, 0.072, -0.032), 0.0145, 0.010, 'Y', 'steel', r2=0.018, verts=12, bev=0.0014)
    b.box((0, 0.024, -0.0385), (0.014, 0.060, 0.006), 'em_orange', bev=0.0012)
    b.sph((0, 0.024, -0.020), 0.007, 'em_orange', segs=10, rings=6)
    ob, info = finalize(b); return export_model(ob, info)


# ---------------------------------------------------------------- СБОРКА
def main():
    t0 = time.time()
    gen_textures()
    build_materials()
    manifest = []
    jobs = [
        lambda: make_body('body_classic', 'classic'),
        lambda: make_body('body_tactical', 'tactical'),
        lambda: make_body('body_futuristic', 'futuristic'),
        make_barrel_short, make_barrel_long, make_barrel_suppressor, make_barrel_shotgun,
        make_barrel_elemental, make_barrel_cerberus, make_barrel_zeus,
        lambda: make_mag('mag_small', 'small'), lambda: make_mag('mag_medium', 'medium'),
        lambda: make_mag('mag_large', 'large'), lambda: make_mag('mag_drum_small', 'drum_small'),
        lambda: make_mag('mag_drum_large', 'drum_large'),
        lambda: make_rev('drum_6', 6), lambda: make_rev('drum_9', 9), lambda: make_rev('drum_12', 12),
        lambda: make_battery('battery_small', 'small'), lambda: make_battery('battery_large', 'large'),
        lambda: make_battery('battery_magnetic', 'magnetic'),
        lambda: make_grip('grip_straight', 'straight'), lambda: make_grip('grip_ergo', 'ergo'),
        lambda: make_grip('grip_wood', 'wood'), lambda: make_grip('grip_legend_tyrant', 'tyrant'),
        make_sight_iron, make_sight_holo, make_sight_scope, make_sight_omen,
        make_acc_laser, make_acc_launcher, make_acc_rage,
    ]
    for fn in jobs:
        try:
            info = fn()
            manifest.append(info)
            print('MODEL_OK', info['id'], info['polys'], info['bytes'])
        except Exception as e:
            import traceback
            print('MODEL_FAIL', getattr(fn, '__name__', '?'), e)
            traceback.print_exc()
            raise
    with open(os.path.join(ROOT, 'assets', 'models_manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    total = sum(m['bytes'] for m in manifest)
    print('ALL_DONE', len(manifest), 'models', total, 'bytes', round(time.time() - t0, 1), 's')


if __name__ == '__main__':
    main()
