// Cosmetic catalogue. Purely visual — nothing here touches physics or AI.

export type Category = 'theme' | 'puck' | 'mallet' | 'trail' | 'goal' | 'avatar';

export interface Item {
  id: string;
  cat: Category;
  name: string;
  price: number;
  level: number; // minimum player level to buy
  color: string; // swatch / glow colour
  color2?: string;
}

export interface Theme extends Item {
  cat: 'theme';
  primary: string;
  secondary: string;
}

export const THEMES: Theme[] = [
  { id: 'cyber-blue', cat: 'theme', name: 'Cyber Blue', price: 0, level: 1, primary: '#00E5FF', secondary: '#A020F0', color: '#00E5FF', color2: '#A020F0' },
  { id: 'neon-pink', cat: 'theme', name: 'Neon Pink', price: 300, level: 1, primary: '#FF2BD6', secondary: '#A020F0', color: '#FF2BD6', color2: '#A020F0' },
  { id: 'toxic-green', cat: 'theme', name: 'Toxic Green', price: 400, level: 2, primary: '#39FF88', secondary: '#00BFFF', color: '#39FF88', color2: '#00BFFF' },
  { id: 'purple-galaxy', cat: 'theme', name: 'Purple Galaxy', price: 500, level: 3, primary: '#A020F0', secondary: '#FF2BD6', color: '#A020F0', color2: '#FF2BD6' },
  { id: 'fire-red', cat: 'theme', name: 'Fire Red', price: 650, level: 5, primary: '#FF3B3B', secondary: '#FFC83D', color: '#FF3B3B', color2: '#FFC83D' },
  { id: 'arctic-ice', cat: 'theme', name: 'Arctic Ice', price: 800, level: 8, primary: '#BDF4FF', secondary: '#00BFFF', color: '#BDF4FF', color2: '#00BFFF' },
];

export const PUCKS: Item[] = [
  { id: 'classic', cat: 'puck', name: 'Classic Cyan', price: 0, level: 1, color: '#00E5FF' },
  { id: 'plasma', cat: 'puck', name: 'Plasma', price: 200, level: 1, color: '#FF2BD6' },
  { id: 'toxic', cat: 'puck', name: 'Toxic', price: 250, level: 2, color: '#39FF88' },
  { id: 'ice', cat: 'puck', name: 'Ice Core', price: 350, level: 3, color: '#BDF4FF' },
  { id: 'void', cat: 'puck', name: 'Void', price: 400, level: 4, color: '#A020F0' },
  { id: 'gold', cat: 'puck', name: 'Gold Core', price: 600, level: 6, color: '#FFC83D' },
];

export const MALLETS: Item[] = [
  { id: 'blue', cat: 'mallet', name: 'Electric Blue', price: 0, level: 1, color: '#00BFFF' },
  { id: 'ion', cat: 'mallet', name: 'Ion', price: 200, level: 1, color: '#00E5FF' },
  { id: 'volt', cat: 'mallet', name: 'Volt', price: 250, level: 2, color: '#39FF88' },
  { id: 'galaxy', cat: 'mallet', name: 'Galaxy', price: 400, level: 3, color: '#A020F0' },
  { id: 'inferno', cat: 'mallet', name: 'Inferno', price: 400, level: 4, color: '#FF6B2B' },
  { id: 'chrome', cat: 'mallet', name: 'Chrome', price: 500, level: 5, color: '#E8F1FF' },
  { id: 'solar', cat: 'mallet', name: 'Solar', price: 650, level: 7, color: '#FFC83D' },
];

export const TRAILS: Item[] = [
  { id: 'neon', cat: 'trail', name: 'Neon Streak', price: 0, level: 1, color: '#00E5FF' },
  { id: 'comet', cat: 'trail', name: 'Comet', price: 250, level: 2, color: '#FFC83D' },
  { id: 'pixel', cat: 'trail', name: 'Pixel Dust', price: 300, level: 3, color: '#39FF88' },
  { id: 'rainbow', cat: 'trail', name: 'Spectrum', price: 600, level: 5, color: '#FF2BD6', color2: '#00E5FF' },
  { id: 'none', cat: 'trail', name: 'No trail', price: 0, level: 1, color: '#55607a' },
];

export const GOALS: Item[] = [
  { id: 'burst', cat: 'goal', name: 'Neon Burst', price: 0, level: 1, color: '#00E5FF' },
  { id: 'shockwave', cat: 'goal', name: 'Shockwave', price: 300, level: 2, color: '#A020F0' },
  { id: 'glitch', cat: 'goal', name: 'Glitch', price: 400, level: 4, color: '#FF2BD6' },
  { id: 'fireworks', cat: 'goal', name: 'Fireworks', price: 500, level: 5, color: '#FFC83D' },
];

const AVATAR_COLORS = ['#00E5FF', '#FF2BD6', '#39FF88', '#A020F0', '#FFC83D', '#00BFFF', '#FF6B2B', '#E8F1FF', '#FF2BD6', '#00E5FF'];
export const AVATARS: Item[] = AVATAR_COLORS.map((c, i) => ({
  id: `a${i + 1}`, cat: 'avatar', name: `Pilot ${i + 1}`,
  price: i < 3 ? 0 : 100 + (i - 3) * 40, level: i < 6 ? 1 : i - 3, color: c,
}));

export const CATALOG: Record<Category, Item[]> = {
  theme: THEMES, puck: PUCKS, mallet: MALLETS, trail: TRAILS, goal: GOALS, avatar: AVATARS,
};

export const CATEGORY_LABEL: Record<Category, string> = {
  theme: 'Tables', puck: 'Pucks', mallet: 'Mallets', trail: 'Trails', goal: 'Goal FX', avatar: 'Avatars',
};

export function item(cat: Category, id: string): Item {
  return CATALOG[cat].find((i) => i.id === id) ?? CATALOG[cat][0];
}

export function theme(id: string): Theme {
  return (THEMES.find((t) => t.id === id) ?? THEMES[0]) as Theme;
}

export const avatarUrl = (id: string) => `assets/ui/avatars/${/^a\d+$/.test(id) ? id : 'a1'}.svg`;
