import { settings, type Lang } from './settings';
import { loadText, textLang } from './text';

const en = {
  play: 'Play', multiplayer: 'Multiplayer', tournament: 'Tournament', practice: 'Practice',
  leaderboard: 'Ranks', profile: 'Profile', settings: 'Settings', locker: 'Locker', home: 'Home',
  daily: 'Daily reward', claim: 'Claim', claimed: 'Claimed', level: 'Level', wins: 'Wins',
  coins: 'Coins', vsAi: 'vs Computer', chooseDifficulty: 'Choose difficulty', winScore: 'First to',
  timer: 'Match timer', off: 'Off', suddenDeath: 'Sudden-death overtime', start: 'Start match',
  local: 'Local 2 players', localSub: 'Same device, split screen', online: 'Online',
  quickMatch: 'Quick match', createRoom: 'Create room', joinRoom: 'Join room', roomCode: 'Room code',
  join: 'Join', invite: 'Invite friend', waiting: 'Waiting for opponent…', searching: 'Finding an opponent…',
  cancel: 'Cancel', back: 'Back', resume: 'Resume', restart: 'Restart', quit: 'Quit match',
  paused: 'Paused', victory: 'Victory', defeat: 'Defeat', draw: 'Draw', playAgain: 'Play again',
  mainMenu: 'Main menu', rematch: 'Rematch', goal: 'GOAL', overtime: 'Overtime', nextGoalWins: 'Next goal wins',
  duration: 'Duration', rewards: 'Rewards', sound: 'Sound effects', music: 'Music', volume: 'Master volume',
  sfxVolume: 'Effects volume', musicVolume: 'Music volume', haptics: 'Haptic feedback', graphics: 'Graphics quality',
  handed: 'Controls hand', left: 'Left', right: 'Right', language: 'Language', privacy: 'Privacy policy',
  about: 'About the game', low: 'Low', medium: 'Medium', high: 'High', equip: 'Equip', equipped: 'Equipped',
  buy: 'Buy', locked: 'Locked', achievements: 'Achievements', stats: 'Stats', games: 'Games', losses: 'Losses',
  winRate: 'Win rate', bestStreak: 'Best streak', username: 'Username', global: 'Global', friends: 'Friends',
  weekly: 'Weekly', monthly: 'Monthly', byWinRate: 'Win rate', rating: 'Rating', rank: 'Rank',
  offline: 'Can’t reach the game server', retry: 'Retry', empty: 'No ranked matches yet — play online to get on the board.',
  practiceSub: 'No timer · unlimited play', puckSpeed: 'Puck speed', opponent: 'Opponent', stationary: 'Stationary',
  moving: 'Moving AI', none: 'Empty goal', resetPuck: 'Reset puck', round: 'Round', champion: 'Champion',
  enter: 'Enter tournament', nextRound: 'Next round', eliminated: 'Eliminated', connecting: 'Connecting…',
  reconnecting: 'Connection lost — reconnecting…', opponentLeft: 'Opponent disconnected — waiting', serverUrl: 'Game server',
  you: 'You', copy: 'Copy', copied: 'Copied', share: 'Share', go: 'GO',
  dailyShot: 'Daily Shot', arena: 'Arena', rivals: 'Rivals', beatStrike: 'Beat Strike', party: 'Party',
  tvTable: 'TV Table', controller: 'Controller', palette: 'Colour palette', hapticLevel: 'Haptic strength',
  accessibility: 'Accessibility',
  // home + setup
  tagline: 'Futuristic air hockey', rivalsSub: 'Personalities & your Shadow', beatSub: 'Hit on the beat',
  partySub: 'Phone + Phone · TV', multiSub: 'Local, nearby & online', tournamentSub: 'Knockout · 3 rounds',
  ready: 'ready', comeBack: 'Come back tomorrow', oneShotADay: 'One trick shot a day · 3 tries', triesLeft: 'tries left',
  newTomorrow: 'new puzzle tomorrow', streakWord: 'streak',
  diff0: 'Slow reactions, lots of mistakes', diff1: 'Learns the basics', diff2: 'A fair fight',
  diff3: 'Fast and accurate', diff4: 'Bank shots and pressure', diff5: 'Near-perfect machine',
  p2Label: 'Player 2 (pink, top)', player2: 'Player 2', localHint: 'Each player drags in their own half. The top player’s HUD is flipped to face them.',
  on: 'On',
  // power-ups
  powerups: 'Power-ups', pwBig: 'Big mallet', pwSplit: 'Split puck', pwFreeze: 'Freeze', pwMagnet: 'Magnet',
  pwBigDesc: 'Your mallet grows for 8 s', pwSplitDesc: 'A second puck joins for 10 s',
  pwFreezeDesc: 'Your opponent can’t move for 2 s', pwMagnetDesc: 'Pulls the puck to your mallet in your half for 6 s',
  pwHow: 'Knock the puck into an orb to claim it: the last player to touch the puck gets the power. One power each at a time; a goal ends them all.',
  // leaderboards
  globalBoards: 'Global boards', onlineRanks: 'Online ranks', lbStyle: 'Style', lbStyleSub: 'Most style points in one match',
  lbStreak: 'Win streak', lbStreakSub: 'Most wins in a row', lbRating: 'Online rating', lbRatingSub: 'Elo rating from online matches',
  allTime: 'All time', thisWeek: 'This week', today: 'Today', yourBest: 'Your best', noScores: 'No scores yet. Be the first!',
  boardSoon: 'This global board goes live with the next games-site update. Your best is kept on this device until then.',
  boardsNote: 'Global boards are shared with games.baniantreee.com. Sign in there to show your name.',
  ranksFromOnline: 'Rankings come from online matches.', friendsEmpty: 'Players you meet online appear here.',
  // nearby
  nearby: 'Nearby', nearbySub: 'Two phones, same Wi-Fi · direct link, lowest lag',
  nearbyStep1: 'Both phones on the same Wi-Fi.', nearbyStep2: 'One phone taps Host and shows a QR code.',
  nearbyStep3: 'The other phone scans it (or types the code). The phones then talk directly.',
  hostNearby: 'Host', joinNearby: 'Join with code', nearbyJoinHint: 'Type the 5-letter code shown on the host phone.',
  enterCode: 'Enter the 5-letter code', scanToJoin: 'Scan with the other phone', waitingPhone: 'Waiting for the other phone…',
  linking: 'Linking phones…', linkingSub: 'Setting up a direct link. This takes a few seconds.',
  nearbyFail: 'Couldn’t link the phones', nearbyFailSub: 'Check both phones are on the same Wi-Fi and try again, or play Online instead.',
  nearbyNeedsOnline: 'Nearby needs online play to be set up for the first handshake.',
  machineTranslated: 'Machine translation',
};
export type Key = keyof typeof en;
export type Dict = Partial<Record<Key, string>>;

// Every language except English is machine-written (marked in Settings) and
// loaded on demand, so each one is its own small chunk.
const LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<{ default: Dict }>> = {
  ta: () => import('./locales/ta'), hi: () => import('./locales/hi'), te: () => import('./locales/te'),
  kn: () => import('./locales/kn'), ml: () => import('./locales/ml'), bn: () => import('./locales/bn'),
  mr: () => import('./locales/mr'), es: () => import('./locales/es'), pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'), id: () => import('./locales/id'), ar: () => import('./locales/ar'),
  zh: () => import('./locales/zh'), ja: () => import('./locales/ja'), de: () => import('./locales/de'), ru: () => import('./locales/ru'), ko: () => import('./locales/ko'),
};
const dicts: Partial<Record<Lang, Dict>> = { en };

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' }, { id: 'ta', label: 'தமிழ்' }, { id: 'hi', label: 'हिन्दी' },
  { id: 'te', label: 'తెలుగు' }, { id: 'kn', label: 'ಕನ್ನಡ' }, { id: 'ml', label: 'മലയാളം' },
  { id: 'bn', label: 'বাংলা' }, { id: 'mr', label: 'मराठी' }, { id: 'es', label: 'Español' },
  { id: 'pt', label: 'Português' }, { id: 'fr', label: 'Français' }, { id: 'id', label: 'Bahasa Indonesia' },
  { id: 'ar', label: 'العربية' },
  { id: 'zh', label: '中文' }, { id: 'ja', label: '日本語' }, { id: 'de', label: 'Deutsch' }, { id: 'ru', label: 'Русский' }, { id: 'ko', label: '한국어' },
];
export const RTL_LANGS: Lang[] = ['ar'];
export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.id === v);

/** Sets <html lang/dir> for the current language. */
export function applyLangAttrs(lang: Lang = currentLang()) {
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL_LANGS.includes(lang) ? 'rtl' : 'ltr';
}

export const currentLang = (): Lang => (isLang(settings.value.lang) ? settings.value.lang : 'en');
textLang.get = currentLang;

/** Load a language's strings (no-op if already loaded). Falls back to English on failure. */
export async function loadLang(lang: Lang = currentLang()) {
  if (lang !== 'en' && !dicts[lang]) {
    try {
      const [d] = await Promise.all([LOADERS[lang](), loadText(lang)]);
      dicts[lang] = d.default;
    } catch { /* offline: English */ }
  }
  applyLangAttrs(lang);
}

export function t(key: Key): string {
  return dicts[currentLang()]?.[key] ?? en[key];
}
