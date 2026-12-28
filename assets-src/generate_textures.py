"""Generate high-resolution PBR textures (Albedo + Tangent-Space Normal + Roughness)
tailored to FatChong's real coat and the Dark Souls 3 dark-fantasy gothic aesthetic.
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

    # Multi-scale directional fur strands + micro-tufting
    fine_strands = fbm(H, W, [(44, 240, 0.45), (96, 420, 0.35), (180, 512, 0.20)], seed=101)
    tufts = fbm(H, W, [(20, 28, 0.55), (42, 64, 0.45)], seed=177)
    brindle_wave = fbm(H, W, [(14, 10, 0.5), (28, 22, 0.35), (60, 48, 0.15)], seed=202)
    ripple = 0.5 + 0.5 * np.sin((v * 28.0 + brindle_wave * 3.0) * np.pi)
    ticking = 0.50 * fine_strands + 0.32 * ripple + 0.18 * tufts

    # Rich standard-grey chinchilla coat with crisp silver guard-hair tips & charcoal dorsal spine
    dark_fur = np.array([0.14, 0.145, 0.155], dtype=np.float32)
    mid_fur = np.array([0.45, 0.455, 0.465], dtype=np.float32)
    silver_tip = np.array([0.78, 0.775, 0.765], dtype=np.float32)

    back_darkening = np.clip((du - 0.50) / 0.50, 0.0, 1.0)
    t_coat = np.clip(ticking * 1.15 - back_darkening * 0.25, 0.0, 1.0)

    low_t = np.clip(t_coat * 2.0, 0.0, 1.0)[..., None]
    high_t = np.clip((t_coat - 0.5) * 2.0, 0.0, 1.0)[..., None]
    rgb = dark_fur * (1.0 - low_t) + mid_fur * low_t
    rgb = rgb * (1.0 - high_t * 0.72) + silver_tip * (high_t * 0.72)

    # Creamy-white belly & signature horizontal white chest collar band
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

    # Pale silver eyebrow arcs & soft cheek highlights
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
    """Forged hammered dark iron + moss + rust PBR albedo, normal, and roughness maps."""
    H, W = 512, 512
    hammered = fbm(H, W, [(10, 10, 0.40), (26, 26, 0.35), (72, 72, 0.25)], seed=404)
    scratches = fbm(H, W, [(4, 96, 0.5), (96, 4, 0.5)], seed=412)
    moss = np.clip((fbm(H, W, [(6, 6, 0.6), (18, 18, 0.4)], seed=505) - 0.57) * 3.8, 0.0, 1.0)
    rust = np.clip((fbm(H, W, [(8, 8, 0.55), (24, 24, 0.45)], seed=523) - 0.64) * 3.4, 0.0, 1.0)

    iron_dark = np.array([0.13, 0.14, 0.16], dtype=np.float32)
    iron_light = np.array([0.38, 0.40, 0.44], dtype=np.float32)
    moss_col = np.array([0.15, 0.24, 0.13], dtype=np.float32)
    rust_col = np.array([0.32, 0.16, 0.08], dtype=np.float32)

    metal_t = np.clip(hammered * 0.8 + scratches * 0.25, 0.0, 1.0)[..., None]
    rgb = iron_dark * (1.0 - metal_t) + iron_light * metal_t
    rgb = rgb * (1.0 - rust[..., None] * 0.38) + rust_col * (rust[..., None] * 0.38)
    rgb = rgb * (1.0 - moss[..., None] * 0.52) + moss_col * (moss[..., None] * 0.52)

    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "dark_iron_moss.png")
    )
    armor_height = np.clip(hammered * 0.65 + scratches * 0.25 + moss * 0.35, 0.0, 1.0)
    height_to_normal(armor_height, strength=3.2).save(os.path.join(OUT_DIR, "dark_iron_moss_normal.png"))

    # Roughness: polished bare steel edges (0.28), weathered moss/rust (0.88)
    rough = np.clip(0.32 + (1.0 - hammered) * 0.22 + moss * 0.52 + rust * 0.40, 0.22, 0.96)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(0.4)).save(
        os.path.join(OUT_DIR, "dark_iron_moss_rough.png")
    )

    # Applewood bark / dark wood albedo + normal
    wood_n = fbm(H, W, [(6, 48, 0.55), (18, 128, 0.45)], seed=606)
    w_dark = np.array([0.14, 0.08, 0.05], dtype=np.float32)
    w_light = np.array([0.38, 0.23, 0.14], dtype=np.float32)
    w_rgb = w_dark * (1.0 - wood_n[..., None]) + w_light * wood_n[..., None]
    Image.fromarray(np.clip(w_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "applewood.png")
    )
    height_to_normal(wood_n, strength=4.2).save(os.path.join(OUT_DIR, "applewood_normal.png"))
    print("Generated dark_iron_moss (albedo/normal/rough) & applewood (albedo/normal)")


if __name__ == "__main__":
    generate_fatchong_fur()
    generate_tail_fur()
    generate_armor_and_wood()
