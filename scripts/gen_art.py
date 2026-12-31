"""Generate NEON STRIKE's original art (CC0, made for this project).

Sprites are rendered with numpy as premultiplied float RGBA and saved as
transparent PNGs. Glow/overlay assets are white so the game can tint them per
table theme at runtime. Run: python3 scripts/gen_art.py
"""
import json
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets')
random.seed(7)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def grid(S):
    y, x = np.mgrid[0:S, 0:S] + 0.5
    c = S / 2
    return x - c, y - c


def blank(w, h=None):
    return np.zeros((h or w, w, 4))


def over(dst, rgb, a):
    """Normal blend of colour rgb (vec or HxWx3) with coverage a (HxW)."""
    a = np.clip(a, 0, 1)
    rgb = np.broadcast_to(rgb, dst[..., :3].shape)
    dst[..., :3] = rgb * a[..., None] + dst[..., :3] * (1 - a[..., None])
    dst[..., 3] = a + dst[..., 3] * (1 - a)


def glow(dst, rgb, a):
    """Additive light: adds colour, alpha via screen."""
    a = np.clip(a, 0, 1)
    dst[..., :3] = np.clip(dst[..., :3] + np.asarray(rgb) * a[..., None], 0, None)
    dst[..., 3] = a + dst[..., 3] * (1 - a)


def disk(r, radius):
    return np.clip(radius - r + 0.5, 0, 1)


def ring(r, radius, width):
    return np.clip(width / 2 - np.abs(r - radius) + 0.5, 0, 1)


def save(arr, path):
    a = np.clip(arr[..., 3:4], 0, 1)
    rgb = np.where(a > 1e-4, arr[..., :3] / np.maximum(a, 1e-4), 0)
    out = np.concatenate([np.clip(rgb, 0, 1), a], axis=-1)
    img = Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    img.save(full, optimize=True)
    return img


# ---------------------------------------------------------------- puck / mallets
SPRITE = 256
PUCK_BODY = 78  # body radius inside a 256 sprite (rest is glow)
MALLET_BODY = 92


def puck(color, accent, path, core='#141b2e'):
    x, y = grid(SPRITE)
    r = np.hypot(x, y)
    c, ac = hexrgb(color), hexrgb(accent)
    img = blank(SPRITE)
    # outer glow halo
    glow(img, c, 0.85 * np.exp(-((np.maximum(r - PUCK_BODY, 0)) / 22) ** 2) * (r > PUCK_BODY - 2))
    # metallic body (radial gradient + brushed rings)
    t = np.clip(r / PUCK_BODY, 0, 1)
    body = hexrgb(core) * (1.25 - 0.55 * t)[..., None] + 0.04 * np.sin(r * 1.3)[..., None]
    over(img, body, disk(r, PUCK_BODY))
    # neon rim + inner ring + core
    glow(img, c * 1.2, ring(r, PUCK_BODY - 5, 7))
    glow(img, np.ones(3), ring(r, PUCK_BODY - 5, 2) * 0.7)
    glow(img, c, 0.5 * np.exp(-((r - (PUCK_BODY - 5)) / 9) ** 2) * (r < PUCK_BODY))
    glow(img, ac, ring(r, PUCK_BODY * 0.52, 3.5) * 0.9)
    # hex core
    ang = np.arctan2(y, x)
    hexr = PUCK_BODY * 0.26 / np.cos(((ang + math.pi / 6) % (math.pi / 3)) - math.pi / 6)
    over(img, hexrgb('#0b0f1c'), disk(r, 1e9) * np.clip(hexr - r + 0.5, 0, 1))
    glow(img, ac, np.clip(1.6 - np.abs(r - hexr), 0, 1) * 0.95)
    glow(img, ac, 0.35 * np.exp(-(r / 12) ** 2))
    # specular highlight
    hl = np.exp(-(((x + 26) / 30) ** 2 + ((y + 30) / 18) ** 2)) * 0.35 * (r < PUCK_BODY - 6)
    glow(img, np.ones(3), hl)
    return save(img, path)


def mallet(color, path, metal='#20283c'):
    x, y = grid(SPRITE)
    r = np.hypot(x, y)
    c = hexrgb(color)
    img = blank(SPRITE)
    # drop shadow
    rs = np.hypot(x - 6, y - 12)
    over(img, np.zeros(3), 0.55 * np.clip(1 - (rs - MALLET_BODY + 10) / 26, 0, 1))
    # glow halo
    glow(img, c, 0.8 * np.exp(-((np.maximum(r - MALLET_BODY, 0)) / 24) ** 2) * (r > MALLET_BODY - 2))
    # base dish
    t = np.clip(r / MALLET_BODY, 0, 1)
    base = hexrgb('#0a0e1a') * (1.0 + 0.6 * t)[..., None] + c * (0.10 * t ** 3)[..., None]
    over(img, base, disk(r, MALLET_BODY))
    glow(img, c * 1.25, ring(r, MALLET_BODY - 6, 9))
    glow(img, np.ones(3), ring(r, MALLET_BODY - 6, 2.5) * 0.75)
    glow(img, c, 0.55 * np.exp(-((r - (MALLET_BODY - 6)) / 12) ** 2) * (r < MALLET_BODY))
    # segmented energy ring
    ang = np.arctan2(y, x)
    seg = (np.sin(ang * 12) > -0.2).astype(float)
    glow(img, c, ring(r, MALLET_BODY * 0.72, 4) * seg * 0.85)
    # raised knob: metallic, lit from top-left
    K = MALLET_BODY * 0.46
    lx, ly = -0.55, -0.7
    nz = np.sqrt(np.clip(1 - (r / K) ** 2, 0, 1))
    shade = np.clip((x / K) * lx + (y / K) * ly + nz * 0.6, 0, 1.4)
    knob = hexrgb(metal) * (0.55 + 0.9 * shade)[..., None]
    over(img, np.zeros(3), 0.5 * disk(np.hypot(x - 3, y - 6), K + 3))
    over(img, knob, disk(r, K))
    glow(img, c, ring(r, K, 3.5) * 0.9)
    glow(img, np.ones(3), np.exp(-(((x + K * 0.35) / (K * 0.35)) ** 2 + ((y + K * 0.42) / (K * 0.22)) ** 2)) * 0.55)
    glow(img, c * 1.2, disk(r, 7) * 0.9)
    return save(img, path)


PUCKS = {
    'classic': ('#00E5FF', '#A020F0'),
    'plasma': ('#FF2BD6', '#00E5FF'),
    'toxic': ('#39FF88', '#00BFFF'),
    'gold': ('#FFC83D', '#FF6B2B'),
    'void': ('#A020F0', '#FF2BD6'),
    'ice': ('#BDF4FF', '#00BFFF'),
}
MALLETS = {
    'blue': '#00BFFF', 'pink': '#FF2BD6', 'ion': '#00E5FF', 'volt': '#39FF88',
    'chrome': '#E8F1FF', 'inferno': '#FF6B2B', 'galaxy': '#A020F0', 'solar': '#FFC83D',
}

# Defaults get the canonical names; other cosmetic skins go in sprites/skins/.
for k, (c, a) in PUCKS.items():
    puck(c, a, 'sprites/puck.png' if k == 'classic' else f'sprites/skins/puck-{k}.png')
for k, c in MALLETS.items():
    mallet(c, f'sprites/{k}-mallet.png' if k in ('blue', 'pink') else f'sprites/skins/mallet-{k}.png')

# ---------------------------------------------------------------- particles (white)


def soft_dot(S, core, path):
    x, y = grid(S)
    r = np.hypot(x, y) / (S / 2)
    img = blank(S)
    glow(img, np.ones(3), np.exp(-(r / 0.42) ** 2) * 0.8)
    glow(img, np.ones(3), np.exp(-(r / core) ** 2))
    save(img, path)


soft_dot(64, 0.12, 'particles/spark.png')
soft_dot(128, 0.05, 'particles/puck-trail.png')

# energy wave ring
S = 256
x, y = grid(S)
r = np.hypot(x, y)
img = blank(S)
glow(img, np.ones(3), np.exp(-((r - 104) / 7) ** 2))
glow(img, np.ones(3), 0.35 * np.exp(-((r - 96) / 18) ** 2) * (r < 104))
save(img, 'particles/energy-wave.png')

# goal explosion: starburst + ring
img = blank(S)
ang = np.arctan2(y, x)
rays = np.clip(np.cos(ang * 9) ** 40 + np.cos(ang * 7 + 0.7) ** 60 * 0.7, 0, 1)
glow(img, np.ones(3), rays * np.exp(-(r / 110) ** 2) * (r < 126))
glow(img, np.ones(3), np.exp(-(r / 34) ** 2))
glow(img, np.ones(3), 0.6 * np.exp(-((r - 80) / 10) ** 2))
save(img, 'particles/goal-explosion.png')

# collision sparks: 4-frame sheet (128px cells), star flash shrinking
F = 128
sheet = blank(F * 4, F)
x, y = grid(F)
r = np.hypot(x, y)
ang = np.arctan2(y, x)
for i in range(4):
    k = 1 - i * 0.24
    cell = blank(F)
    star = np.clip(np.abs(np.cos(ang * 2)) ** 30 + np.abs(np.cos(ang * 2 + math.pi / 4)) ** 50 * 0.6, 0, 1)
    glow(cell, np.ones(3), star * np.exp(-(r / (54 * k)) ** 2))
    glow(cell, np.ones(3), np.exp(-(r / (10 * k)) ** 2) * k)
    sheet[:, i * F:(i + 1) * F] = cell
save(sheet, 'particles/collision-sparks.png')

# victory firework burst
img = blank(S)
x, y = grid(S)
r = np.hypot(x, y)
ang = np.arctan2(y, x)
for i in range(18):
    a0 = i * math.tau / 18
    d = np.abs(np.angle(np.exp(1j * (ang - a0))))
    glow(img, np.ones(3), np.exp(-(d * r / 2.2) ** 2) * np.exp(-((r - 90) / 34) ** 2))
glow(img, np.ones(3), np.exp(-(r / 16) ** 2))
save(img, 'particles/victory-fireworks.png')

# ---------------------------------------------------------------- arena
TW, TH = 750, 1200  # table art at 0.75 px per table unit
U = TW / 1000

# glass surface with air holes + fine grid (neutral; zones tinted at runtime)
surf = Image.new('RGBA', (TW, TH))
arr = np.zeros((TH, TW, 4))
yy, xx = np.mgrid[0:TH, 0:TW]
g = (yy / TH)
base = hexrgb('#070B1C')[None, None] * (1 - g[..., None]) + hexrgb('#0A1129')[None, None] * g[..., None]
sheen = 0.03 * np.exp(-(((xx - yy * 0.5) - 200) / 220) ** 2)
arr[..., :3] = base + sheen[..., None]
arr[..., 3] = 1
gridl = ((xx % (50 * U) < 1.0) | (yy % (50 * U) < 1.0)).astype(float) * 0.035
arr[..., :3] += gridl[..., None]
hx = (xx % (40 * U)) - 20 * U
hy = (yy % (40 * U)) - 20 * U
holes = np.clip(1.6 - np.hypot(hx, hy), 0, 1)
arr[..., :3] = arr[..., :3] * (1 - holes[..., None] * 0.6) + holes[..., None] * 0.02
save(arr, 'arena/hockey-table.png')

# arena border glow (white, matches table aspect, gaps at goal mouths)
PAD = 40
bw, bh = TW + PAD * 2, TH + PAD * 2
layer = Image.new('L', (bw, bh), 0)
d = ImageDraw.Draw(layer)
gx0 = PAD + int((1000 - 330) / 2 * U)
gx1 = PAD + int((1000 + 330) / 2 * U)
rad = int(36 * U)
d.rounded_rectangle([PAD, PAD, PAD + TW, PAD + TH], radius=rad, outline=255, width=5)
d.rectangle([gx0, PAD - 8, gx1, PAD + 8], fill=0)
d.rectangle([gx0, PAD + TH - 8, gx1, PAD + TH + 8], fill=0)
core = np.asarray(layer, dtype=float) / 255
blur = np.asarray(layer.filter(ImageFilter.GaussianBlur(10)), dtype=float) / 255
blur2 = np.asarray(layer.filter(ImageFilter.GaussianBlur(22)), dtype=float) / 255
img = blank(bw, bh)
glow(img, np.ones(3), np.clip(blur2 * 2.2, 0, 1) * 0.7)
glow(img, np.ones(3), np.clip(blur * 2.5, 0, 1))
glow(img, np.ones(3), core)
save(img, 'arena/arena-border.png')

# centre circle (radius 150 TU) + line, white
S = 512
x, y = grid(S)
r = np.hypot(x, y)
img = blank(S)
glow(img, np.ones(3), 0.45 * np.exp(-((r - 200) / 14) ** 2))
glow(img, np.ones(3), ring(r, 200, 4))
glow(img, np.ones(3), 0.9 * np.exp(-(r / 14) ** 2))
save(img, 'arena/center-circle.png')

# goal glow (elliptical light pool)
img = blank(512, 256)
yy, xx = np.mgrid[0:256, 0:512] + 0.5
e = ((xx - 256) / 230) ** 2 + ((yy - 128) / 100) ** 2
glow(img, np.ones(3), np.exp(-e * 2.6) * 0.9)
save(img, 'arena/goal-glow.png')

# ---------------------------------------------------------------- backgrounds (webp)


def background(path, w, h, floor=True, nebula=1.0):
    img = Image.new('RGB', (w, h), '#050611')
    px = np.zeros((h, w, 3))
    yy, xx = np.mgrid[0:h, 0:w]
    t = yy / h
    px[:] = hexrgb('#050611') * (1 - t[..., None]) + hexrgb('#080D20') * t[..., None]
    for (cx, cy, rr, col, a) in [
        (0.15, 0.18, 0.45, '#A020F0', 0.22), (0.9, 0.35, 0.4, '#FF2BD6', 0.14),
        (0.5, 0.72, 0.55, '#00BFFF', 0.12), (0.8, 0.9, 0.3, '#00E5FF', 0.08),
    ]:
        dd = ((xx / w - cx) ** 2 + ((yy / h - cy) * h / w) ** 2) / rr ** 2
        px += hexrgb(col) * (np.exp(-dd * 3) * a * nebula)[..., None]
    for _ in range(int(w * h / 4000)):
        sx, sy = random.randrange(w), random.randrange(int(h * (0.62 if floor else 1)))
        b = random.random() ** 3
        px[sy, sx] += b * 0.9
    if floor:
        hz = int(h * 0.64)
        layer = Image.new('L', (w, h), 0)
        d = ImageDraw.Draw(layer)
        vx = w / 2
        for i in range(-14, 15):
            d.line([(vx + i * 8, hz), (vx + i * w * 0.22, h)], fill=120, width=2)
        k = 0
        while True:
            yline = hz + (h - hz) * (k / 14) ** 2
            if yline > h:
                break
            d.line([(0, yline), (w, yline)], fill=110, width=2)
            k += 1
        la = np.asarray(layer.filter(ImageFilter.GaussianBlur(1.2)), dtype=float) / 255
        fade = np.clip((yy - hz) / (h - hz), 0, 1) ** 0.8
        px += hexrgb('#00E5FF') * (la * fade * 0.55)[..., None]
        horizon = np.exp(-((yy - hz) / 10) ** 2) * 0.5 + np.exp(-((yy - hz) / 60) ** 2) * 0.18
        px += hexrgb('#FF2BD6') * horizon[..., None]
    out = Image.fromarray((np.clip(px, 0, 1) * 255).astype(np.uint8))
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    out.save(full, 'WEBP', quality=82, method=6)


background('backgrounds/main-menu-bg.webp', 1080, 1920, floor=True)
background('backgrounds/game-background.webp', 1080, 1920, floor=False, nebula=0.6)

# ---------------------------------------------------------------- avatars (SVG)
AV = [
    ('a1', '#00E5FF', '#A020F0', 'visor'), ('a2', '#FF2BD6', '#00BFFF', 'mask'),
    ('a3', '#39FF88', '#00BFFF', 'cyclops'), ('a4', '#A020F0', '#FF2BD6', 'visor'),
    ('a5', '#FFC83D', '#FF2BD6', 'mask'), ('a6', '#00BFFF', '#39FF88', 'cyclops'),
    ('a7', '#FF6B2B', '#FFC83D', 'visor'), ('a8', '#E8F1FF', '#00E5FF', 'mask'),
    ('a9', '#FF2BD6', '#39FF88', 'cyclops'), ('a10', '#00E5FF', '#FFC83D', 'crown'),
]
for name, c1, c2, kind in AV:
    eyes = {
        'visor': f'<rect x="26" y="44" width="48" height="12" rx="6" fill="{c1}"/><rect x="30" y="47" width="40" height="3" rx="1.5" fill="#fff" opacity=".8"/>',
        'mask': f'<path d="M26 46 L44 42 L47 52 L30 54Z" fill="{c1}"/><path d="M74 46 L56 42 L53 52 L70 54Z" fill="{c1}"/>',
        'cyclops': f'<circle cx="50" cy="49" r="9" fill="{c1}"/><circle cx="50" cy="49" r="4" fill="#fff"/>',
        'crown': f'<rect x="28" y="45" width="44" height="9" rx="4.5" fill="{c1}"/><path d="M32 30 L40 37 L50 26 L60 37 L68 30 L66 38 L34 38Z" fill="{c2}"/>',
    }[kind]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><radialGradient id="g" cx="40%" cy="32%" r="75%"><stop offset="0" stop-color="#2a3350"/><stop offset="1" stop-color="#0a0e1c"/></radialGradient>
<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{c2}" stop-opacity=".9"/><stop offset="1" stop-color="{c1}" stop-opacity=".6"/></linearGradient></defs>
<circle cx="50" cy="50" r="48" fill="#080D20" stroke="{c1}" stroke-width="3"/>
<path d="M50 18 C30 18 22 33 22 50 C22 66 32 80 50 80 C68 80 78 66 78 50 C78 33 70 18 50 18Z" fill="url(#g)" stroke="url(#h)" stroke-width="2.5"/>
{eyes}
<path d="M38 68 H62" stroke="{c2}" stroke-width="3" stroke-linecap="round" opacity=".85"/>
<path d="M22 50 H14 M78 50 H86" stroke="{c1}" stroke-width="3" stroke-linecap="round"/>
</svg>'''
    p = os.path.join(ROOT, 'ui', 'avatars', f'{name}.svg')
    with open(p, 'w') as f:
        f.write(svg)

# ---------------------------------------------------------------- logo + app icons
logo = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<defs>
<linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00E5FF"/><stop offset=".55" stop-color="#A020F0"/><stop offset="1" stop-color="#FF2BD6"/></linearGradient>
<radialGradient id="c" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#243052"/><stop offset="1" stop-color="#070b18"/></radialGradient>
</defs>
<circle cx="60" cy="60" r="50" fill="url(#c)" stroke="url(#r)" stroke-width="7"/>
<circle cx="60" cy="60" r="30" fill="none" stroke="#00E5FF" stroke-opacity=".55" stroke-width="2"/>
<path d="M68 22 L44 64 H60 L50 98 L80 52 H63 Z" fill="#fff" stroke="#00E5FF" stroke-width="2.5" stroke-linejoin="round"/>
</svg>'''
with open(os.path.join(ROOT, 'ui', 'logo.svg'), 'w') as f:
    f.write(logo)

pk = Image.open(os.path.join(ROOT, 'sprites', 'puck.png'))
for size in (192, 512):
    bg = Image.new('RGBA', (size, size), '#050611')
    g2 = pk.resize((int(size * 1.25), int(size * 1.25)), Image.LANCZOS)
    off = (size - g2.width) // 2
    bg.alpha_composite(g2, (off, off))
    bg.save(os.path.join(ROOT, '..', f'icon-{size}.png'))

meta = {'sprite': SPRITE, 'puckBody': PUCK_BODY, 'malletBody': MALLET_BODY,
        'table': [TW, TH], 'borderPad': PAD, 'centerCircle': {'size': 512, 'ring': 200}}
with open(os.path.join(os.path.dirname(__file__), 'art-meta.json'), 'w') as f:
    json.dump(meta, f, indent=1)
print('art done')
