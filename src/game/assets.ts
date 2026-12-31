// Image preloading + cached runtime tinting of the white glow assets.

export const IMAGE_FILES = {
  table: 'arena/hockey-table.png',
  border: 'arena/arena-border.png',
  centerCircle: 'arena/center-circle.png',
  goalGlow: 'arena/goal-glow.png',
  spark: 'particles/spark.png',
  trail: 'particles/puck-trail.png',
  wave: 'particles/energy-wave.png',
  explosion: 'particles/goal-explosion.png',
  sparks: 'particles/collision-sparks.png',
  firework: 'particles/victory-fireworks.png',
} as const;
export type ImageKey = keyof typeof IMAGE_FILES;

const PUCK_SKINS = ['classic', 'plasma', 'toxic', 'gold', 'void', 'ice'];
const MALLET_SKINS = ['blue', 'pink', 'ion', 'volt', 'chrome', 'inferno', 'galaxy', 'solar'];

/** Default skins use the canonical sprite files; the rest live in sprites/skins/. */
export function spritePath(kind: 'puck' | 'mallet', id: string) {
  if (kind === 'puck') return id === 'classic' ? 'sprites/puck.png' : `sprites/skins/puck-${id}.png`;
  if (id === 'blue' || id === 'pink') return `sprites/${id}-mallet.png`;
  return `sprites/skins/mallet-${id}.png`;
}

/** Sprite geometry from scripts/gen_art.py (art-meta.json). */
export const ART = {
  sprite: 256,
  puckBody: 78,
  malletBody: 92,
  table: [750, 1200] as const,
  borderPad: 40,
  centerRing: 200,
  centerSize: 512,
};

const images = new Map<string, HTMLImageElement>();

function loadImage(path: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Missing image ${path}`));
    img.src = `assets/${path}`;
  });
}

export function allImagePaths() {
  return [
    ...Object.values(IMAGE_FILES),
    ...PUCK_SKINS.map((s) => spritePath('puck', s)),
    ...MALLET_SKINS.map((s) => spritePath('mallet', s)),
    'backgrounds/main-menu-bg.webp',
    'backgrounds/game-background.webp',
  ];
}

export async function preloadImages(onProgress?: () => void) {
  await Promise.all(allImagePaths().map(async (p) => {
    images.set(p, await loadImage(p));
    onProgress?.();
  }));
}

export function img(key: ImageKey): HTMLImageElement {
  return images.get(IMAGE_FILES[key])!;
}
export const puckImg = (skin: string) => images.get(spritePath('puck', skin)) ?? images.get(spritePath('puck', 'classic'))!;
export const malletImg = (skin: string) => images.get(spritePath('mallet', skin)) ?? images.get(spritePath('mallet', 'blue'))!;

const tintCache = new Map<string, HTMLCanvasElement>();

/** Colourise a white glow sprite, keeping a hot white core. Cached. */
export function tinted(key: ImageKey, color: string, core = 0.35): HTMLCanvasElement {
  const id = `${key}|${color}|${core}`;
  let c = tintCache.get(id);
  if (c) return c;
  const src = img(key);
  c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  if (core > 0) {
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = core;
    g.drawImage(src, 0, 0);
  }
  tintCache.set(id, c);
  return c;
}
