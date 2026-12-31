// Player profile, XP/levels, coins, achievements, daily rewards, cosmetics.
import { Store, uid } from '../core/storage';
import { CATALOG, type Category } from './cosmetics';

export type Mode = 'single' | 'local' | 'online' | 'practice' | 'tournament' | 'arena' | 'rival' | 'beat' | 'party';

export interface Profile {
  id: string;
  name: string;
  avatar: string;
  xp: number;
  coins: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
  goalsFor: number;
  goalsAgainst: number;
  owned: string[];
  equipped: Record<Exclude<Category, 'avatar'>, string>;
  achievements: string[];
  daily: { last: string; day: number };
  friends: { id: string; name: string }[];
  rating: number;
}

const FREE = Object.entries(CATALOG).flatMap(([cat, items]) =>
  items.filter((i) => i.price === 0).map((i) => `${cat}:${i.id}`));

const NAMES = ['Volt', 'Nova', 'Pulse', 'Blitz', 'Echo', 'Flux', 'Raze', 'Zero', 'Comet', 'Drift'];

export const profile = new Store<Profile>('profile', {
  id: uid(),
  name: `${NAMES[Math.floor(Math.random() * NAMES.length)]}${Math.floor(100 + Math.random() * 900)}`,
  avatar: 'a1',
  xp: 0,
  coins: 150,
  games: 0, wins: 0, losses: 0, draws: 0,
  streak: 0, bestStreak: 0,
  goalsFor: 0, goalsAgainst: 0,
  owned: FREE,
  equipped: { theme: 'cyber-blue', puck: 'classic', mallet: 'blue', trail: 'neon', goal: 'burst' },
  achievements: [],
  daily: { last: '', day: 0 },
  friends: [],
  rating: 1000,
});

// ---------------------------------------------------------------- levels
export const xpForNext = (level: number) => 100 + (level - 1) * 60;

export function levelInfo(xp: number) {
  let level = 1, rest = xp;
  while (rest >= xpForNext(level)) { rest -= xpForNext(level); level++; }
  return { level, into: rest, need: xpForNext(level), pct: rest / xpForNext(level) };
}

// ---------------------------------------------------------------- achievements
export interface Achievement { id: string; name: string; desc: string; coins: number }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_win', name: 'First Strike', desc: 'Win your first match', coins: 50 },
  { id: 'shutout', name: 'Clean Sheet', desc: 'Win without conceding a goal', coins: 100 },
  { id: 'hard_win', name: 'Hard Hitter', desc: 'Beat the Hard AI', coins: 100 },
  { id: 'expert_win', name: 'Neon Master', desc: 'Beat the Expert AI', coins: 200 },
  { id: 'impossible_win', name: 'The Impossible', desc: 'Beat the Impossible AI', coins: 500 },
  { id: 'streak_5', name: 'On Fire', desc: 'Win 5 matches in a row', coins: 200 },
  { id: 'wins_10', name: 'Ten Down', desc: 'Win 10 matches', coins: 150 },
  { id: 'wins_50', name: 'Arcade Legend', desc: 'Win 50 matches', coins: 400 },
  { id: 'goals_100', name: 'Century', desc: 'Score 100 goals', coins: 250 },
  { id: 'online_1', name: 'Plugged In', desc: 'Finish an online match', coins: 100 },
  { id: 'champion', name: 'Champion', desc: 'Win a tournament', coins: 300 },
  { id: 'level_10', name: 'Veteran', desc: 'Reach level 10', coins: 300 },
  { id: 'style_1000', name: 'Showboat', desc: 'Earn 1,000 style points in one match', coins: 150 },
  { id: 'combo_5', name: 'Combo King', desc: 'Reach a ×5 style combo', coins: 200 },
  { id: 'daily_1', name: 'Trick Shot', desc: 'Solve a Daily Shot', coins: 100 },
  { id: 'daily_ace', name: 'Hole in One', desc: 'Solve a Daily Shot on the first try', coins: 200 },
  { id: 'shadow_win', name: 'Know Thyself', desc: 'Beat your own Shadow', coins: 200 },
  { id: 'arena_win', name: 'Mutant', desc: 'Win an Arena match', coins: 100 },
  { id: 'beat_x4', name: 'In the Pocket', desc: 'Hit a ×4 beat multiplier', coins: 150 },
  { id: 'party_1', name: 'House Party', desc: 'Play a Party match on a big screen', coins: 100 },
];

export interface MatchResult {
  mode: Mode;
  won: boolean | null; // null = draw
  goalsFor: number;
  goalsAgainst: number;
  difficulty?: number; // 0..5
  opponent?: { id: string; name: string };
  rating?: number;
  /** Extra coins (style points, featured arena bonus). */
  bonusCoins?: number;
  /** Multiplier on XP/coins (featured arena = 1.5). */
  boost?: number;
}

export interface Rewards {
  xp: number;
  coins: number;
  levelBefore: number;
  levelAfter: number;
  xpBefore: number;
  unlocked: Achievement[];
}

const WIN_COINS = [10, 20, 35, 50, 80, 120];
const DIFF_XP = [0.6, 0.8, 1, 1.3, 1.6, 2];

export function recordMatch(r: MatchResult): Rewards {
  const p = { ...profile.value };
  const before = levelInfo(p.xp).level;
  const xpBefore = p.xp;
  let xp = 0, coins = 0;

  const counts = r.mode !== 'practice';
  if (counts) {
    p.games++;
    p.goalsFor += r.goalsFor;
    p.goalsAgainst += r.goalsAgainst;
    if (r.won === true) { p.wins++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); }
    else if (r.won === false) { p.losses++; p.streak = 0; }
    else p.draws++;
  }

  const vsAi = r.mode === 'single' || r.mode === 'tournament' || r.mode === 'arena' || r.mode === 'rival' || r.mode === 'beat';
  if (vsAi) {
    const d = r.difficulty ?? 2;
    xp = Math.round((40 + 8 * r.goalsFor + (r.won ? 60 : 0)) * DIFF_XP[d]);
    coins = r.won ? WIN_COINS[d] : 3;
  } else if (r.mode === 'online') {
    xp = r.won ? 90 : 45;
    coins = r.won ? 60 : 10;
  } else if (r.mode === 'local' || r.mode === 'party') {
    xp = 30;
  }
  if (r.boost) { xp = Math.round(xp * r.boost); coins = Math.round(coins * r.boost); }
  coins += r.bonusCoins ?? 0;
  if (r.opponent && !p.friends.some((f) => f.id === r.opponent!.id)) {
    p.friends = [...p.friends, r.opponent].slice(-50);
  }
  if (r.rating) p.rating = r.rating;

  p.xp += xp;
  p.coins += coins;
  profile.set(p);

  // Achievements (local multiplayer doesn't count toward win achievements).
  const unlocked: Achievement[] = [];
  const award = (id: string, cond: boolean) => {
    if (!cond || profile.value.achievements.includes(id)) return;
    const a = ACHIEVEMENTS.find((x) => x.id === id)!;
    unlocked.push(a);
    profile.set({ achievements: [...profile.value.achievements, id], coins: profile.value.coins + a.coins });
  };
  const competitive = vsAi || r.mode === 'online';
  if (competitive && r.won) {
    award('first_win', true);
    award('shutout', r.goalsAgainst === 0);
    award('hard_win', (r.difficulty ?? -1) >= 3);
    award('expert_win', (r.difficulty ?? -1) >= 4);
    award('impossible_win', r.difficulty === 5);
  }
  award('streak_5', profile.value.streak >= 5);
  award('wins_10', profile.value.wins >= 10);
  award('wins_50', profile.value.wins >= 50);
  award('goals_100', profile.value.goalsFor >= 100);
  award('online_1', r.mode === 'online');
  award('level_10', levelInfo(profile.value.xp).level >= 10);

  return {
    xp, coins: coins + unlocked.reduce((s, a) => s + a.coins, 0),
    levelBefore: before, levelAfter: levelInfo(profile.value.xp).level, xpBefore, unlocked,
  };
}

export function awardAchievement(id: string): Achievement | null {
  if (profile.value.achievements.includes(id)) return null;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return null;
  profile.set({ achievements: [...profile.value.achievements, id], coins: profile.value.coins + a.coins });
  return a;
}

export function addCoins(n: number) {
  profile.set({ coins: profile.value.coins + n });
}

// ---------------------------------------------------------------- daily rewards
export const DAILY = [50, 75, 100, 150, 200, 250, 500];
const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function dailyStatus() {
  const { last, day } = profile.value.daily;
  const today = dayKey();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const claimable = last !== today;
  const next = !last ? 0 : last === dayKey(y) ? (day + 1) % 7 : last === today ? day : 0;
  return { claimable, day: claimable ? next : day, amount: DAILY[claimable ? next : day] };
}

export function claimDaily(): number {
  const s = dailyStatus();
  if (!s.claimable) return 0;
  profile.set({ daily: { last: dayKey(), day: s.day }, coins: profile.value.coins + s.amount });
  return s.amount;
}

// ---------------------------------------------------------------- cosmetics
export const owns = (cat: Category, id: string) => profile.value.owned.includes(`${cat}:${id}`);

export function buy(cat: Category, id: string): 'ok' | 'coins' | 'level' {
  const it = CATALOG[cat].find((i) => i.id === id)!;
  if (levelInfo(profile.value.xp).level < it.level) return 'level';
  if (profile.value.coins < it.price) return 'coins';
  profile.set({ coins: profile.value.coins - it.price, owned: [...profile.value.owned, `${cat}:${id}`] });
  return 'ok';
}

export function equip(cat: Category, id: string) {
  if (!owns(cat, id)) return;
  if (cat === 'avatar') profile.set({ avatar: id });
  else profile.set({ equipped: { ...profile.value.equipped, [cat]: id } });
}
