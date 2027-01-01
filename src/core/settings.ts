import { Store } from './storage';

export type Quality = 'low' | 'medium' | 'high';
export type Lang = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'bn' | 'mr' | 'es' | 'pt' | 'fr' | 'id' | 'ar';
export type Palette = 'neon' | 'safe' | 'tritan' | 'contrast';
export type HapticLevel = 'light' | 'strong';

export interface Settings {
  sfx: boolean;
  music: boolean;
  master: number; // 0..1
  sfxVolume: number;
  musicVolume: number;
  haptics: boolean;
  hapticLevel: HapticLevel;
  palette: Palette;
  quality: Quality;
  handed: 'right' | 'left';
  lang: Lang;
  serverUrl: string; // optional override for the multiplayer server
}

export const settings = new Store<Settings>('settings', {
  sfx: true,
  music: true,
  master: 0.9,
  sfxVolume: 0.9,
  musicVolume: 0.5,
  haptics: true,
  hapticLevel: 'strong',
  palette: 'neon',
  quality: matchMedia('(max-width: 600px)').matches ? 'medium' : 'high',
  handed: 'right',
  lang: 'en',
  serverUrl: '',
});

/** @deprecated use haptic() from core/haptics — kept for older call sites. */
export { vibrate } from './haptics';
