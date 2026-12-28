"""Generate high-resolution procedural PBR textures tailored to FatChong's real coat
and the Dark Souls 3 dark-fantasy gothic aesthetic (using numpy + Pillow).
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
    # Smoothstep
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


def generate_fatchong_fur():
    """Equirectangular-like UV coat map for FatChong's body & head:
    u in [0, 1]: azimuth around vertical axis, where u=0.5 is FRONT (+Z in glTF / -Y in Blender),
                 u=0.0 & 1.0 is BACK.
    v in [0, 1]: height from bottom (0) to top of head (1).
    Matches FatChong_Real_Reference_Sheet_v2.jpg:
      - Standard grey brindle/ticked charcoal & silver fur across back, flanks, and crown
      - Crisp creamy-white belly & horizontal fluffy white chest collar band at the front
      - Subtle pale-silver eyebrow & cheek highlights near the face
    """
    H, W = 1024, 1024
    v = np.linspace(1.0, 0.0, H, dtype=np.float32)[:, None]  # 0=bottom (PNG bottom), 1=top (PNG top)
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]  # 0.5=front

    # Front-ness: 1.0 at exact front (u=0.5), 0.0 at sides/back
    du = np.abs(u - 0.5) * 2.0  # 0 at front, 1 at back
    front_mask = np.clip(1.0 - du / 0.52, 0.0, 1.0)
    front_mask = front_mask * front_mask * (3.0 - 2.0 * front_mask)

    # Fine vertical fur hair strands + chinchilla brindle wavy bands
    fine_strands = fbm(H, W, [(48, 220, 0.55), (96, 360, 0.45)], seed=101)
    brindle_wave = fbm(H, W, [(14, 10, 0.5), (28, 22, 0.35), (60, 48, 0.15)], seed=202)
    # Horizontal subtle ripple bands visible on FatChong's flanks & back
    ripple = 0.5 + 0.5 * np.sin((v * 26.0 + brindle_wave * 2.8) * np.pi)
    ticking = 0.55 * fine_strands + 0.30 * ripple + 0.15 * brindle_wave

    # Base dorsal charcoal-silver coat (rich standard grey chinchilla)
    dark_fur = np.array([0.19, 0.195, 0.205], dtype=np.float32)
    mid_fur = np.array([0.46, 0.465, 0.475], dtype=np.float32)
    silver_tip = np.array([0.74, 0.735, 0.725], dtype=np.float32)

    # Spine is slightly darker charcoal (like back view of FatChong)
    back_darkening = np.clip((du - 0.55) / 0.45, 0.0, 1.0)
    t_coat = np.clip(ticking * 1.12 - back_darkening * 0.22, 0.0, 1.0)

    rgb = np.zeros((H, W, 3), dtype=np.float32)
    low_t = np.clip(t_coat * 2.0, 0.0, 1.0)[..., None]
    high_t = np.clip((t_coat - 0.5) * 2.0, 0.0, 1.0)[..., None]
    rgb = dark_fur * (1.0 - low_t) + mid_fur * low_t
    rgb = rgb * (1.0 - high_t * 0.68) + silver_tip * (high_t * 0.68)

    # Creamy-white belly (lower front, v in 0.04..0.52) with feathered furry edge
    edge_jitter = (fine_strands - 0.5) * 0.09
    belly_v = np.clip((0.50 + edge_jitter - v) / 0.12, 0.0, 1.0) * np.clip((v - 0.03) / 0.06, 0.0, 1.0)
    belly_mask = belly_v * np.clip((0.40 + edge_jitter - du) / 0.14, 0.0, 1.0)

    # Distinct creamy-white chest collar band (FatChong's signature white neck/chest stripe!)
    collar_center = 0.54 + 0.03 * np.cos(du * np.pi)
    collar_v = np.exp(-((v - collar_center) / 0.055) ** 2)
    collar_mask = collar_v * np.clip((0.48 + edge_jitter - du) / 0.15, 0.0, 1.0)

    # Subtle dark grey horizontal divider stripe between collar and belly (visible in front view!)
    divider_v = np.exp(-((v - 0.44) / 0.028) ** 2) * front_mask
    rgb *= (1.0 - divider_v[..., None] * 0.32)

    cream_white = np.array([0.89, 0.875, 0.84], dtype=np.float32)
    belly_fur = cream_white * (0.90 + 0.10 * fine_strands[..., None])
    white_blend = np.clip(np.maximum(belly_mask * 0.92, collar_mask * 0.85), 0.0, 1.0)[..., None]
    rgb = rgb * (1.0 - white_blend) + belly_fur * white_blend

    # Pale silver-white cheek & brow highlights near face (v ~ 0.64..0.82, front)
    cheek_u = np.exp(-((du - 0.16) / 0.10) ** 2)
    cheek_v = np.exp(-((v - 0.72) / 0.065) ** 2)
    brow_u = np.exp(-((du - 0.10) / 0.06) ** 2)
    brow_v = np.exp(-((v - 0.81) / 0.03) ** 2)
    face_hi = np.clip(cheek_u * cheek_v * 0.55 + brow_u * brow_v * 0.65, 0.0, 0.75)[..., None]
    rgb = rgb * (1.0 - face_hi) + np.array([0.84, 0.835, 0.82], dtype=np.float32) * face_hi

    # Subtle darker snout bridge stripe down center of forehead/nose
    forehead_dark = np.exp(-((du) / 0.08) ** 2) * np.exp(-((v - 0.86) / 0.08) ** 2)
    rgb *= (1.0 - forehead_dark[..., None] * 0.25)

    img = Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    img.save(os.path.join(OUT_DIR, "fatchong_fur.png"))

    # Matching fur bump map (fine fur tuft relief)
    bump = np.clip(0.35 + 0.65 * fine_strands, 0.0, 1.0)
    bump_img = Image.fromarray((bump * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(0.5))
    bump_img.save(os.path.join(OUT_DIR, "fatchong_fur_bump.png"))
    print("Generated fatchong_fur.png & fatchong_fur_bump.png")


def generate_tail_fur():
    """Tail fur texture: dark charcoal dorsal crest + plush silver-white fringe."""
    H, W = 512, 512
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]  # 0=base, 1=tip
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]  # 0.5=top crest
    strands = fbm(H, W, [(24, 120, 0.6), (64, 220, 0.4)], seed=303)
    top_mask = np.exp(-((u - 0.5) / 0.26) ** 2)
    dark = np.array([0.18, 0.185, 0.195], dtype=np.float32)
    light = np.array([0.78, 0.77, 0.74], dtype=np.float32)
    t = np.clip((1.0 - top_mask) * 0.85 + strands * 0.35 - v * 0.12, 0.0, 1.0)[..., None]
    rgb = dark * (1.0 - t) + light * t
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "fatchong_tail.png")
    )
    print("Generated fatchong_tail.png")


def generate_armor_and_stone():
    """Weathered dark iron + moss armor texture and gothic stone texture."""
    H, W = 512, 512
    n = fbm(H, W, [(8, 8, 0.45), (24, 24, 0.35), (64, 64, 0.20)], seed=404)
    moss = np.clip((fbm(H, W, [(6, 6, 0.6), (18, 18, 0.4)], seed=505) - 0.56) * 3.5, 0.0, 1.0)
    iron_dark = np.array([0.13, 0.135, 0.15], dtype=np.float32)
    iron_light = np.array([0.32, 0.33, 0.35], dtype=np.float32)
    moss_col = np.array([0.16, 0.23, 0.14], dtype=np.float32)
    rgb = iron_dark * (1.0 - n[..., None]) + iron_light * n[..., None]
    rgb = rgb * (1.0 - moss[..., None] * 0.55) + moss_col * (moss[..., None] * 0.55)
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "dark_iron_moss.png")
    )

    # Applewood bark / dark wood texture for the greatsword hilt & guard
    wood_n = fbm(H, W, [(6, 48, 0.55), (18, 120, 0.45)], seed=606)
    w_dark = np.array([0.14, 0.085, 0.055], dtype=np.float32)
    w_light = np.array([0.34, 0.21, 0.13], dtype=np.float32)
    w_rgb = w_dark * (1.0 - wood_n[..., None]) + w_light * wood_n[..., None]
    Image.fromarray(np.clip(w_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "applewood.png")
    )
    print("Generated dark_iron_moss.png & applewood.png")


if __name__ == "__main__":
    generate_fatchong_fur()
    generate_tail_fur()
    generate_armor_and_stone()
