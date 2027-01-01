import { settings, type Lang } from './settings';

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

const es: Partial<Record<Key, string>> = {
  play: 'Jugar', multiplayer: 'Multijugador', tournament: 'Torneo', practice: 'Práctica', leaderboard: 'Ranking',
  profile: 'Perfil', settings: 'Ajustes', locker: 'Taquilla', home: 'Inicio', daily: 'Premio diario', claim: 'Reclamar',
  claimed: 'Reclamado', level: 'Nivel', wins: 'Victorias', coins: 'Monedas', vsAi: 'contra la CPU',
  chooseDifficulty: 'Elige dificultad', winScore: 'Gana con', timer: 'Tiempo', off: 'No', suddenDeath: 'Muerte súbita',
  start: 'Empezar', local: 'Local 2 jugadores', localSub: 'Mismo dispositivo', online: 'En línea', quickMatch: 'Partida rápida',
  createRoom: 'Crear sala', joinRoom: 'Unirse', roomCode: 'Código', join: 'Unirse', invite: 'Invitar',
  waiting: 'Esperando rival…', searching: 'Buscando rival…', cancel: 'Cancelar', back: 'Atrás', resume: 'Seguir',
  restart: 'Reiniciar', quit: 'Salir', paused: 'Pausa', victory: 'Victoria', defeat: 'Derrota', draw: 'Empate',
  playAgain: 'Otra vez', mainMenu: 'Menú', rematch: 'Revancha', goal: 'GOL', sound: 'Efectos', music: 'Música',
  volume: 'Volumen', haptics: 'Vibración', graphics: 'Gráficos', language: 'Idioma', equip: 'Usar', buy: 'Comprar',
  achievements: 'Logros', stats: 'Estadísticas', rewards: 'Premios', you: 'Tú', go: 'YA',
};
const hi: Partial<Record<Key, string>> = {
  play: 'खेलें', multiplayer: 'मल्टीप्लेयर', tournament: 'टूर्नामेंट', practice: 'अभ्यास', leaderboard: 'रैंक',
  profile: 'प्रोफ़ाइल', settings: 'सेटिंग्स', locker: 'लॉकर', home: 'होम', daily: 'दैनिक इनाम', claim: 'लें',
  claimed: 'मिल गया', level: 'स्तर', wins: 'जीत', coins: 'सिक्के', vsAi: 'कंप्यूटर से', chooseDifficulty: 'कठिनाई चुनें',
  start: 'शुरू करें', local: 'एक डिवाइस पर 2 खिलाड़ी', online: 'ऑनलाइन', quickMatch: 'तुरंत मैच', createRoom: 'रूम बनाएं',
  joinRoom: 'रूम जॉइन', cancel: 'रद्द', back: 'वापस', resume: 'जारी रखें', restart: 'फिर से', quit: 'बाहर',
  paused: 'रुका', victory: 'जीत', defeat: 'हार', draw: 'बराबर', playAgain: 'फिर खेलें', mainMenu: 'मुख्य मेनू',
  goal: 'गोल', sound: 'ध्वनि', music: 'संगीत', language: 'भाषा', rewards: 'इनाम', you: 'आप', go: 'चलो',
};
const ta: Partial<Record<Key, string>> = {
  play: 'விளையாடு', multiplayer: 'பலர் ஆட்டம்', tournament: 'போட்டித் தொடர்', practice: 'பயிற்சி', leaderboard: 'தரவரிசை',
  profile: 'சுயவிவரம்', settings: 'அமைப்புகள்', locker: 'லாக்கர்', home: 'முகப்பு', daily: 'தினசரி பரிசு', claim: 'பெறு',
  claimed: 'பெற்றது', level: 'நிலை', wins: 'வெற்றிகள்', coins: 'நாணயங்கள்', vsAi: 'கணினியுடன்', chooseDifficulty: 'கடினத்தை தேர்வு செய்',
  start: 'தொடங்கு', local: 'ஒரே சாதனத்தில் 2 பேர்', online: 'ஆன்லைன்', quickMatch: 'விரைவு ஆட்டம்', createRoom: 'அறை உருவாக்கு',
  joinRoom: 'அறையில் சேர்', cancel: 'ரத்து', back: 'பின்', resume: 'தொடர்', restart: 'மீண்டும்', quit: 'வெளியேறு',
  paused: 'இடைநிறுத்தம்', victory: 'வெற்றி', defeat: 'தோல்வி', draw: 'சமநிலை', playAgain: 'மீண்டும் ஆடு', mainMenu: 'முதன்மை மெனு',
  goal: 'கோல்', sound: 'ஒலி', music: 'இசை', language: 'மொழி', rewards: 'பரிசுகள்', you: 'நீங்கள்', go: 'போ',
};

const dicts: Record<Lang, Partial<Record<Key, string>>> = { en, es, hi, ta };
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' }, { id: 'es', label: 'Español' },
  { id: 'hi', label: 'हिन्दी' }, { id: 'ta', label: 'தமிழ்' },
];

export function t(key: Key): string {
  return dicts[settings.value.lang][key] ?? en[key];
}
