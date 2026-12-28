"""Generate high-resolution PBR textures (Albedo + Tangent-Space Normal + Roughness)
tailored to FatChong's real coat and the Dark Souls 3 dark-fantasy gothic aesthetic:
  - fatchong_fur / fatchong_tail (albedo + normal)
  - dark_iron_moss (weathered Lothric iron + tarnish + moss + rust: albedo/normal/rough)
  - applewood (dark weathered bark: albedo/normal)
  - chainmail (interlocking dark steel mail rings: albedo/normal/rough)
  - tattered_cloth_crimson (frayed dark-crimson Lothric cape cloth: albedo/normal/rough)
  - tattered_cloth_ash (weathered charcoal-taupe ragged linen/mantle: albedo/normal/rough)
  - worn_leather (aged stitched dark leather straps & belts: albedo/normal/rough)
"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT_DIR = os.path.join(os.path.dirname(__file__), "textures")
os.makedirs(OUT_DIR, exist_ok=True)


def value_noise_2d(h: int, w: int, scale_y: int, scale_x: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((scale_y + 1, scale_x + 1), dtype=np.float32)
    grid[-1, :] = grid[0, :]
    grid[:, -1] = grid[:, 0]
    ys = np.linspace(0, scale_y, h, endpoint=False)
    xs = np.linspace(0, scale_x, w, endpoint=False)
    yi = ys.astype(np.int32)
    xi = xs.astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    yf = yf * yf * (3 - 2 * yf)
    xf = xf * xf * (3 - 2 * xf)
    y0 = yi[:, None]
    x0 = xi[None, :]
    c00 = grid[y0, x0]
    c10 = grid[y0, x0 + 1]
    c01 = grid[y0 + 1, x0]
    c11 = grid[y0 + 1, x0 + 1]
    top = c00 * (1 - xf[None, :]) + c10 * xf[None, :]
    bot = c01 * (1 - xf[None, :]) + c11 * xf[None, :]
    return top * (1 - yf[:, None]) + bot * yf[:, None]


def fbm(h: int, w: int, octaves: list[tuple[int, int, float]], seed: int) -> np.ndarray:
    acc = np.zeros((h, w), dtype=np.float32)
    norm = 0.0
    for idx, (sy, sx, amp) in enumerate(octaves):
        acc += amp * value_noise_2d(h, w, sy, sx, seed + idx * 37)
        norm += amp
    return acc / max(norm, 1e-6)


def height_to_normal(height: np.ndarray, strength: float = 2.6) -> Image.Image:
    """Convert grayscale heightfield [0..1] to OpenGL tangent-space RGB normal map."""
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nx = -gx
    ny = gy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def generate_fatchong_fur():
    """High-detail 1024x1024 chinchilla coat albedo + tangent-space fur normal map."""
    H, W = 1024, 1024
    v = np.linspace(1.0, 0.0, H, dtype=np.float32)[:, None]  # 0=bottom, 1=top
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]  # 0.5=front

    du = np.abs(u - 0.5) * 2.0
    front_mask = np.clip(1.0 - du / 0.52, 0.0, 1.0)
    front_mask = front_mask * front_mask * (3.0 - 2.0 * front_mask)

    fine_strands = fbm(H, W, [(44, 240, 0.45), (96, 420, 0.35), (180, 512, 0.20)], seed=101)
    tufts = fbm(H, W, [(20, 28, 0.55), (42, 64, 0.45)], seed=177)
    brindle_wave = fbm(H, W, [(14, 10, 0.5), (28, 22, 0.35), (60, 48, 0.15)], seed=202)
    ripple = 0.5 + 0.5 * np.sin((v * 28.0 + brindle_wave * 3.0) * np.pi)
    ticking = 0.50 * fine_strands + 0.32 * ripple + 0.18 * tufts

    dark_fur = np.array([0.14, 0.145, 0.155], dtype=np.float32)
    mid_fur = np.array([0.45, 0.455, 0.465], dtype=np.float32)
    silver_tip = np.array([0.78, 0.775, 0.765], dtype=np.float32)

    back_darkening = np.clip((du - 0.50) / 0.50, 0.0, 1.0)
    t_coat = np.clip(ticking * 1.15 - back_darkening * 0.25, 0.0, 1.0)

    low_t = np.clip(t_coat * 2.0, 0.0, 1.0)[..., None]
    high_t = np.clip((t_coat - 0.5) * 2.0, 0.0, 1.0)[..., None]
    rgb = dark_fur * (1.0 - low_t) + mid_fur * low_t
    rgb = rgb * (1.0 - high_t * 0.72) + silver_tip * (high_t * 0.72)

    edge_jitter = (fine_strands - 0.5) * 0.10 + (tufts - 0.5) * 0.04
    belly_v = np.clip((0.50 + edge_jitter - v) / 0.11, 0.0, 1.0) * np.clip((v - 0.02) / 0.06, 0.0, 1.0)
    belly_mask = belly_v * np.clip((0.40 + edge_jitter - du) / 0.14, 0.0, 1.0)

    collar_center = 0.54 + 0.03 * np.cos(du * np.pi)
    collar_v = np.exp(-((v - collar_center) / 0.052) ** 2)
    collar_mask = collar_v * np.clip((0.48 + edge_jitter - du) / 0.15, 0.0, 1.0)

    divider_v = np.exp(-((v - 0.44) / 0.026) ** 2) * front_mask
    rgb *= (1.0 - divider_v[..., None] * 0.36)

    cream_white = np.array([0.92, 0.905, 0.875], dtype=np.float32)
    belly_fur = cream_white * (0.88 + 0.12 * fine_strands[..., None])
    white_blend = np.clip(np.maximum(belly_mask * 0.94, collar_mask * 0.88), 0.0, 1.0)[..., None]
    rgb = rgb * (1.0 - white_blend) + belly_fur * white_blend

    cheek_u = np.exp(-((du - 0.16) / 0.10) ** 2)
    cheek_v = np.exp(-((v - 0.72) / 0.065) ** 2)
    brow_u = np.exp(-((du - 0.10) / 0.055) ** 2)
    brow_v = np.exp(-((v - 0.81) / 0.028) ** 2)
    face_hi = np.clip(cheek_u * cheek_v * 0.58 + brow_u * brow_v * 0.72, 0.0, 0.78)[..., None]
    rgb = rgb * (1.0 - face_hi) + np.array([0.87, 0.865, 0.85], dtype=np.float32) * face_hi

    forehead_dark = np.exp(-((du) / 0.075) ** 2) * np.exp(-((v - 0.86) / 0.08) ** 2)
    rgb *= (1.0 - forehead_dark[..., None] * 0.28)

    Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "fatchong_fur.png")
    )

    fur_height = np.clip(0.65 * fine_strands + 0.35 * tufts, 0.0, 1.0)
    height_to_normal(fur_height, strength=3.4).save(os.path.join(OUT_DIR, "fatchong_fur_normal.png"))
    print("Generated fatchong_fur.png & fatchong_fur_normal.png")


def generate_tail_fur():
    H, W = 512, 512
    v = np.linspace(1.0, 0.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
    strands = fbm(H, W, [(24, 140, 0.55), (64, 240, 0.45)], seed=303)
    top_mask = np.exp(-((u - 0.5) / 0.25) ** 2)
    dark = np.array([0.14, 0.145, 0.155], dtype=np.float32)
    light = np.array([0.82, 0.81, 0.78], dtype=np.float32)
    t = np.clip((1.0 - top_mask) * 0.86 + strands * 0.34 - v * 0.10, 0.0, 1.0)[..., None]
    rgb = dark * (1.0 - t) + light * t
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "fatchong_tail.png")
    )
    height_to_normal(strands, strength=3.8).save(os.path.join(OUT_DIR, "fatchong_tail_normal.png"))
    print("Generated fatchong_tail.png & fatchong_tail_normal.png")


def generate_armor_and_wood():
    """Weathered DS3 Lothric hammered dark iron + soot + dried moss + rust."""
    H, W = 512, 512
    hammered = fbm(H, W, [(10, 10, 0.38), (28, 28, 0.34), (80, 80, 0.28)], seed=404)
    scratches = fbm(H, W, [(4, 110, 0.52), (110, 4, 0.48)], seed=412)
    pitting = fbm(H, W, [(48, 48, 0.6), (120, 120, 0.4)], seed=455)
    moss = np.clip((fbm(H, W, [(6, 6, 0.6), (18, 18, 0.4)], seed=505) - 0.59) * 3.8, 0.0, 1.0)
    rust = np.clip((fbm(H, W, [(8, 8, 0.55), (26, 26, 0.45)], seed=523) - 0.60) * 3.5, 0.0, 1.0)

    # Darkened Lothric steel with desaturated bronze-ash patina
    iron_dark = np.array([0.09, 0.095, 0.105], dtype=np.float32)
    iron_light = np.array([0.33, 0.335, 0.35], dtype=np.float32)
    moss_col = np.array([0.13, 0.18, 0.11], dtype=np.float32)
    rust_col = np.array([0.28, 0.14, 0.07], dtype=np.float32)

    metal_t = np.clip(hammered * 0.72 + scratches * 0.32 - (1.0 - pitting) * 0.18, 0.0, 1.0)[..., None]
    rgb = iron_dark * (1.0 - metal_t) + iron_light * metal_t
    rgb = rgb * (1.0 - rust[..., None] * 0.44) + rust_col * (rust[..., None] * 0.44)
    rgb = rgb * (1.0 - moss[..., None] * 0.48) + moss_col * (moss[..., None] * 0.48)

    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "dark_iron_moss.png")
    )
    armor_height = np.clip(hammered * 0.55 + scratches * 0.25 + pitting * 0.20 + moss * 0.30, 0.0, 1.0)
    height_to_normal(armor_height, strength=3.6).save(os.path.join(OUT_DIR, "dark_iron_moss_normal.png"))

    rough = np.clip(0.30 + (1.0 - hammered) * 0.26 + moss * 0.52 + rust * 0.44, 0.22, 0.96)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(0.4)).save(
        os.path.join(OUT_DIR, "dark_iron_moss_rough.png")
    )

    # Applewood bark / dark wood albedo + normal
    wood_n = fbm(H, W, [(6, 48, 0.55), (18, 128, 0.45)], seed=606)
    w_dark = np.array([0.11, 0.065, 0.04], dtype=np.float32)
    w_light = np.array([0.32, 0.19, 0.11], dtype=np.float32)
    w_rgb = w_dark * (1.0 - wood_n[..., None]) + w_light * wood_n[..., None]
    Image.fromarray(np.clip(w_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "applewood.png")
    )
    height_to_normal(wood_n, strength=4.2).save(os.path.join(OUT_DIR, "applewood_normal.png"))
    print("Generated dark_iron_moss & applewood maps")


def generate_chainmail():
    """Interlocking dark weathered steel chainmail PBR maps."""
    H, W = 512, 512
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # 24x24 staggered interlocking rings
    cell_x = 16.0
    cell_y = 12.0
    row = np.floor(yy / cell_y)
    shift = (row % 2) * (cell_x * 0.5)
    lx = ((xx + shift) % cell_x) / cell_x - 0.5
    ly = (yy % cell_y) / cell_y - 0.5
    r1 = np.sqrt((lx * 1.15) ** 2 + (ly * 0.95) ** 2)
    ring1 = np.exp(-((r1 - 0.36) / 0.11) ** 2)

    # Second overlapping ring layer offset by half cell vertically
    ly2 = ((yy + cell_y * 0.5) % cell_y) / cell_y - 0.5
    lx2 = ((xx + ((row + 1) % 2) * (cell_x * 0.5)) % cell_x) / cell_x - 0.5
    r2 = np.sqrt((lx2 * 1.15) ** 2 + (ly2 * 0.95) ** 2)
    ring2 = np.exp(-((r2 - 0.36) / 0.11) ** 2)

    height = np.clip(np.maximum(ring1, ring2 * 0.92), 0.0, 1.0)
    grime = fbm(H, W, [(8, 8, 0.55), (24, 24, 0.45)], seed=707)
    rust = np.clip((fbm(H, W, [(10, 10, 0.6), (30, 30, 0.4)], seed=719) - 0.62) * 3.2, 0.0, 1.0)

    gap_col = np.array([0.04, 0.04, 0.045], dtype=np.float32)
    steel_col = np.array([0.34, 0.35, 0.37], dtype=np.float32)
    rust_col = np.array([0.26, 0.13, 0.07], dtype=np.float32)

    rgb = gap_col * (1.0 - height[..., None]) + steel_col * height[..., None] * (0.72 + 0.28 * grime[..., None])
    rgb = rgb * (1.0 - rust[..., None] * 0.38) + rust_col * (rust[..., None] * 0.38)

    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "chainmail.png")
    )
    height_to_normal(height, strength=4.5).save(os.path.join(OUT_DIR, "chainmail_normal.png"))

    rough = np.clip(0.88 - height * 0.48 + rust * 0.32, 0.28, 0.96)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").save(
        os.path.join(OUT_DIR, "chainmail_rough.png")
    )
    print("Generated chainmail PBR maps")


def generate_cloth_and_leather():
    """Tattered DS3 Lothric crimson cloak, ash-linen mantle, and aged stitched leather."""
    H, W = 512, 512
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Coarse medieval woven burlap/wool weave
    warp = 0.5 + 0.5 * np.sin(u * np.pi * 160.0)
    weft = 0.5 + 0.5 * np.sin(v * np.pi * 160.0)
    weave = 0.55 * warp + 0.45 * weft
    folds = fbm(H, W, [(4, 12, 0.5), (12, 24, 0.35), (32, 48, 0.15)], seed=808)
    soot = np.clip((v - 0.52) * 1.9 + (fbm(H, W, [(8, 8, 0.6), (24, 24, 0.4)], seed=821) - 0.5) * 0.55, 0.0, 1.0)
    cloth_h = np.clip(weave * 0.45 + folds * 0.55, 0.0, 1.0)
    cloth_norm = height_to_normal(cloth_h, strength=2.8)
    cloth_rough = Image.fromarray(np.clip((0.84 + soot * 0.12 - weave * 0.06) * 255, 0, 255).astype(np.uint8), mode="L")

    # 1. Tattered Lothric Crimson Cape (desaturated dried-blood crimson with charcoal ash hem)
    crim_base = np.array([0.24, 0.065, 0.055], dtype=np.float32)
    crim_hi = np.array([0.36, 0.105, 0.085], dtype=np.float32)
    ash_soot = np.array([0.075, 0.070, 0.068], dtype=np.float32)
    c_rgb = crim_base * (1.0 - folds[..., None]) + crim_hi * folds[..., None]
    c_rgb *= (0.86 + 0.18 * weave[..., None])
    c_rgb = c_rgb * (1.0 - soot[..., None] * 0.78) + ash_soot * (soot[..., None] * 0.78)
    # Subtle tarnished gold border stripe near hem
    gold_band = np.exp(-((v - 0.80) / 0.022) ** 2) * (0.45 + 0.55 * weave)
    c_rgb = c_rgb * (1.0 - gold_band[..., None] * 0.65) + np.array([0.38, 0.30, 0.16], dtype=np.float32) * (gold_band[..., None] * 0.65)
    Image.fromarray(np.clip(c_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "tattered_cloth_crimson.png")
    )
    cloth_norm.save(os.path.join(OUT_DIR, "tattered_cloth_crimson_normal.png"))
    cloth_rough.save(os.path.join(OUT_DIR, "tattered_cloth_crimson_rough.png"))

    # 2. Tattered Ash-Charcoal Mantle (Undead Legion / Ashen Knight weathered wool)
    ash_dark = np.array([0.095, 0.092, 0.095], dtype=np.float32)
    ash_mid = np.array([0.21, 0.195, 0.18], dtype=np.float32)
    a_rgb = ash_dark * (1.0 - folds[..., None]) + ash_mid * folds[..., None]
    a_rgb *= (0.84 + 0.22 * weave[..., None])
    a_rgb = a_rgb * (1.0 - soot[..., None] * 0.55) + ash_soot * (soot[..., None] * 0.55)
    # Subtle faded crimson hem trim for FatChong's Ashen Knight cloak
    hem_trim = np.exp(-((v - 0.88) / 0.028) ** 2) * (0.6 + 0.4 * weave)
    a_rgb = a_rgb * (1.0 - hem_trim[..., None] * 0.55) + np.array([0.28, 0.08, 0.07], dtype=np.float32) * (hem_trim[..., None] * 0.55)
    Image.fromarray(np.clip(a_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "tattered_cloth_ash.png")
    )
    cloth_norm.save(os.path.join(OUT_DIR, "tattered_cloth_ash_normal.png"))
    cloth_rough.save(os.path.join(OUT_DIR, "tattered_cloth_ash_rough.png"))

    # 3. Aged Worn Leather (cracked dark brown hide with subtle creases)
    grain = fbm(H, W, [(16, 16, 0.45), (48, 48, 0.35), (110, 110, 0.20)], seed=909)
    creases = fbm(H, W, [(6, 36, 0.6), (24, 80, 0.4)], seed=919)
    l_dark = np.array([0.09, 0.055, 0.038], dtype=np.float32)
    l_light = np.array([0.23, 0.145, 0.095], dtype=np.float32)
    l_rgb = l_dark * (1.0 - grain[..., None]) + l_light * grain[..., None]
    l_rgb *= (0.82 + 0.26 * creases[..., None])
    Image.fromarray(np.clip(l_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "worn_leather.png")
    )
    height_to_normal(np.clip(grain * 0.6 + creases * 0.4, 0.0, 1.0), strength=3.0).save(
        os.path.join(OUT_DIR, "worn_leather_normal.png")
    )
    l_rough = np.clip(0.58 + (1.0 - grain) * 0.26, 0.42, 0.90)
    Image.fromarray((l_rough * 255).astype(np.uint8), mode="L").save(
        os.path.join(OUT_DIR, "worn_leather_rough.png")
    )
    print("Generated tattered_cloth_crimson, tattered_cloth_ash, worn_leather PBR maps")


if __name__ == "__main__":
    generate_fatchong_fur()
    generate_tail_fur()
    generate_armor_and_wood()
    generate_chainmail()
    generate_cloth_and_leather()
