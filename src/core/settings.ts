import { Store } from './storage';

export type Quality = 'low' | 'medium' | 'high';
export type Lang = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'bn' | 'mr' | 'es' | 'pt' | 'fr' | 'id' | 'ar' | 'zh' | 'ja' | 'de' | 'ru' | 'ko';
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

const LANG_IDS: Lang[] = ['en', 'ta', 'hi', 'te', 'kn', 'ml', 'bn', 'mr', 'es', 'pt', 'fr', 'id', 'ar', 'zh', 'ja', 'de', 'ru', 'ko'];
/** The first language the device asks for that the game has; English otherwise. */
function deviceLang(): Lang {
  for (const l of navigator.languages ?? [navigator.language]) {
    const id = l.slice(0, 2).toLowerCase().replace(/^in$/, 'id') as Lang;
    if (LANG_IDS.includes(id)) return id;
  }
  return 'en';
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
  lang: deviceLang(),
  serverUrl: '',
});

/** @deprecated use haptic() from core/haptics — kept for older call sites. */
export { vibrate } from './haptics';
