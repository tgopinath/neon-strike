// Player colour palettes, including colour-blind-safe options. Everything
// that colours "you" vs "opponent" reads from here.
import { settings, type Palette } from './settings';

export interface PlayerPalette {
  id: Palette;
  name: string;
  desc: string;
  p1: string; // bottom / you / blue team
  p2: string; // top / opponent / pink team
  /** Mallet sprite to force for each side, or null to keep cosmetics. */
  skins: [string | null, string];
}

export const PALETTES: PlayerPalette[] = [
  { id: 'neon', name: 'Neon', desc: 'Blue vs pink (default)', p1: '#00BFFF', p2: '#FF2BD6', skins: [null, 'pink'] },
  { id: 'safe', name: 'Blue / Orange', desc: 'Safe for red–green colour blindness', p1: '#3D8BFF', p2: '#FF9F1C', skins: ['blue', 'inferno'] },
  { id: 'tritan', name: 'Cyan / Red', desc: 'Safe for blue–yellow colour blindness', p1: '#2EE6D6', p2: '#FF4D6D', skins: ['ion', 'pink'] },
  { id: 'contrast', name: 'High contrast', desc: 'White vs yellow, strongest separation', p1: '#FFFFFF', p2: '#FFD400', skins: ['chrome', 'solar'] },
];

export function palette(): PlayerPalette {
  return PALETTES.find((p) => p.id === settings.value.palette) ?? PALETTES[0];
}

/** Push the palette into CSS custom properties (--p1, --p2). */
export function applyPaletteCss() {
  const p = palette();
  const r = document.documentElement.style;
  r.setProperty('--p1', p.p1);
  r.setProperty('--p2', p.p2);
}
