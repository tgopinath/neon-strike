// Baniantree account (games.baniantreee.com). When Neon Strike runs inside the
// games site, the SDK mirrors its achievements as trophies, posts total XP as
// the best score and keeps a small progress snapshot in the player's account.
// On its own the SDK keeps them in this browser. Everything here is optional:
// if the SDK is missing, blocked or offline, the game behaves exactly as before.
import { profile, ACHIEVEMENTS, type Profile } from './profile';

interface BaniantreeSDK {
  ready(): Promise<{ embedded: boolean }>;
  trophy(id: string, title: string, emoji: string): Promise<unknown>;
  score(n: number): Promise<unknown>;
  save(data: unknown): Promise<unknown>;
  load(): Promise<unknown>;
}
const sdk = () => (window as unknown as { Baniantree?: BaniantreeSDK }).Baniantree;

const EMOJI: Record<string, string> = {
  first_win: '🏒', shutout: '🧤', hard_win: '💪', expert_win: '⚡', impossible_win: '👑',
  streak_5: '🔥', wins_10: '🔟', wins_50: '🕹️', goals_100: '💯', online_1: '🌐',
  champion: '🏆', level_10: '🎖️', style_1000: '✨', combo_5: '🎯', daily_1: '🎱',
  daily_ace: '⛳', shadow_win: '👤', arena_win: '🧬', beat_x4: '🎵', party_1: '🎉',
};

const sent = new Set<string>();
let lastXp = 0;
function mirror(p: Profile) {
  try {
    const s = sdk();
    if (!s) return;
    for (const id of p.achievements) {
      if (sent.has(id)) continue;
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (!a) continue;
      sent.add(id);
      s.trophy(id, a.name, EMOJI[id] ?? '🏆').catch(() => {});
    }
    if (p.xp > lastXp) { lastXp = p.xp; s.score(p.xp).catch(() => {}); }
  } catch { /* optional */ }
}

const NUMS = ['xp', 'coins', 'games', 'wins', 'losses', 'draws', 'bestStreak', 'goalsFor', 'goalsAgainst'] as const;
const snapshot = (p: Profile) => ({
  v: 1,
  ...Object.fromEntries(NUMS.map((k) => [k, p[k]])),
  achievements: p.achievements,
  owned: p.owned,
});

let cloudReady = false;
let timer: ReturnType<typeof setTimeout> | undefined;
function cloudSave() {
  if (!cloudReady) return;
  clearTimeout(timer);
  timer = setTimeout(() => { try { sdk()?.save(snapshot(profile.value)).catch(() => {}); } catch { /* optional */ } }, 1500);
}

async function cloudLoad() {
  try {
    const s = sdk();
    if (!s) return;
    mirror(profile.value);
    if (!(await s.ready()).embedded) return;
    const d = (await s.load()) as Record<string, unknown> | null;
    if (d && d.v === 1) {
      const patch: Partial<Profile> = {};
      for (const k of NUMS) {
        const n = d[k];
        if (typeof n === 'number' && Number.isFinite(n) && n > profile.value[k]) patch[k] = n;
      }
      const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
      const ach = Array.isArray(d.achievements) ? d.achievements.filter((x): x is string => typeof x === 'string' && ids.has(x) && !profile.value.achievements.includes(x)) : [];
      if (ach.length) patch.achievements = [...profile.value.achievements, ...ach];
      const own = Array.isArray(d.owned) ? d.owned.filter((x): x is string => typeof x === 'string' && x.length < 64 && !profile.value.owned.includes(x)) : [];
      if (own.length) patch.owned = [...profile.value.owned, ...own];
      if (Object.keys(patch).length) profile.set(patch);
    }
    cloudReady = true;
    cloudSave();
  } catch { /* optional */ }
}

export function initBaniantree() {
  try {
    profile.subscribe((p) => { mirror(p); cloudSave(); });
    if (sdk()) cloudLoad();
    else document.getElementById('btsdk')?.addEventListener('load', cloudLoad);
  } catch { /* optional */ }
}
